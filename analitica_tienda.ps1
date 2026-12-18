# ============================================================
#  GABY'S FASHION - Analitica para el panel (se corre con el sync)
#
#  SOLO LEE RMS. Calcula los numeros que muestra el panel en "Analitica"
#  y los deja en el archivo PRIVADO de Google (pestania Analitica), junto
#  con la revision de precios (pestania RevisionPrecios) y el estado del
#  sync (pestania SyncEstado).
#
#  Lo carga sincronizar_inventario (1).ps1 con ". .\analitica_tienda.ps1"
#  y usa sus funciones: Write-Log, Get-GoogleAccessToken, Ensure-SheetExists,
#  Set-SheetValues. Este archivo va SIN acentos en el codigo (PowerShell 5.1
#  lee los .ps1 sin BOM como ANSI).
#
#  Supuestos:
#   - Los precios de RMS incluyen el ISV (15%). Para margen y "bajo costo"
#     se compara el costo contra el precio SIN ISV (precio / 1.15).
#   - Las ventas al credito son el pago (Tender) 3, igual que ventas-y-cobros.
#   - Los clientes 55 y 56 son los genericos de mostrador.
# ============================================================

$script:AN_ISV          = 1.15
$script:AN_TENDER_CRED  = 3
$script:AN_GENERICOS    = '55,56'

function Invoke-QueryAn($connStr, $query) {
    $conn = New-Object System.Data.SqlClient.SqlConnection($connStr)
    $conn.Open()
    try {
        $cmd = New-Object System.Data.SqlClient.SqlCommand($query, $conn)
        $cmd.CommandTimeout = 180
        $reader = $cmd.ExecuteReader()
        try {
            $cols  = @(0..($reader.FieldCount - 1) | ForEach-Object { $reader.GetName($_) })
            $filas = New-Object System.Collections.Generic.List[object]
            while ($reader.Read()) {
                $o = [ordered]@{}
                foreach ($c in $cols) {
                    $v = $reader[$c]
                    if ($v -eq [System.DBNull]::Value)  { $o[$c] = $null }
                    elseif ($v -is [datetime])          { $o[$c] = $v.ToString("yyyy-MM-dd") }
                    elseif ($v -is [decimal] -or $v -is [double] -or $v -is [single]) { $o[$c] = [math]::Round([double]$v, 2) }
                    else                                { $o[$c] = $v }
                }
                $filas.Add([pscustomobject]$o)
            }
            return ,$filas.ToArray()
        } finally { $reader.Close() }
    } finally { $conn.Close() }
}

function Get-AnaliticaTienda($connStr) {
    $isv = $script:AN_ISV
    $cred = $script:AN_TENDER_CRED
    $gen = $script:AN_GENERICOS

    # Dia 0 = lunes (1900-01-01 fue lunes), sin depender de SET DATEFIRST.
    $qMensual = @"
SELECT CONVERT(varchar(7), t.Time, 120) AS mes,
       SUM(te.Price * te.Quantity) AS venta,
       SUM(te.Cost  * te.Quantity) AS costo,
       SUM(te.Quantity)            AS unidades,
       COUNT(DISTINCT t.TransactionNumber) AS tickets
FROM TransactionEntry te
JOIN [Transaction] t ON te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID
WHERE t.RecallType = 0 AND t.Time >= DATEADD(month, -24, DATEADD(month, DATEDIFF(month, 0, GETDATE()), 0))
GROUP BY CONVERT(varchar(7), t.Time, 120)
ORDER BY mes
"@

    $qPago = @"
SELECT CONVERT(varchar(7), t.Time, 120) AS mes,
       SUM(CASE WHEN te.TenderID =  $cred THEN te.Amount ELSE 0 END) AS credito,
       SUM(CASE WHEN te.TenderID <> $cred THEN te.Amount ELSE 0 END) AS contado
FROM [Transaction] t
JOIN TenderEntry te ON te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID
WHERE t.Time >= DATEADD(month, -12, DATEADD(month, DATEDIFF(month, 0, GETDATE()), 0))
GROUP BY CONVERT(varchar(7), t.Time, 120)
ORDER BY mes
"@

    $qAbonos = @"
SELECT CONVERT(varchar(7), h.Date, 120) AS mes, ABS(SUM(h.Amount)) AS cobrado
FROM AccountReceivableHistory h
WHERE h.HistoryType = 2 AND h.Date >= DATEADD(month, -12, DATEADD(month, DATEDIFF(month, 0, GETDATE()), 0))
GROUP BY CONVERT(varchar(7), h.Date, 120)
ORDER BY mes
"@

    $qDiaHora = @"
SELECT DATEDIFF(day, '19000101', t.Time) % 7 AS dia,
       DATEPART(hour, t.Time) AS hora,
       SUM(t.Total) AS venta,
       COUNT(*) AS tickets
FROM [Transaction] t
WHERE t.RecallType = 0 AND t.Total > 0 AND t.Time >= DATEADD(day, -365, GETDATE())
GROUP BY DATEDIFF(day, '19000101', t.Time) % 7, DATEPART(hour, t.Time)
"@

    $qCategorias = @"
SELECT ISNULL(d.Name, '(sin categoria)') AS categoria,
       SUM(CASE WHEN t.Time >= DATEADD(day, -90, GETDATE()) THEN te.Price * te.Quantity ELSE 0 END) AS venta90,
       SUM(CASE WHEN t.Time <  DATEADD(day, -90, GETDATE()) THEN te.Price * te.Quantity ELSE 0 END) AS venta90ant,
       SUM(CASE WHEN t.Time >= DATEADD(day, -90, GETDATE()) THEN te.Cost  * te.Quantity ELSE 0 END) AS costo90,
       SUM(CASE WHEN t.Time >= DATEADD(day, -90, GETDATE()) THEN te.Quantity ELSE 0 END) AS unidades90
FROM TransactionEntry te
JOIN [Transaction] t ON te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID
JOIN Item i ON te.ItemID = i.ID
LEFT JOIN Department d ON i.DepartmentID = d.ID
WHERE t.RecallType = 0 AND t.Time >= DATEADD(day, -180, GETDATE())
GROUP BY d.Name
"@

    $qStockCat = @"
SELECT ISNULL(d.Name, '(sin categoria)') AS categoria,
       SUM(i.Quantity) AS unidades,
       SUM(i.Quantity * i.Cost)  AS valor_costo,
       SUM(i.Quantity * i.Price) AS valor_precio,
       COUNT(*) AS codigos
FROM Item i
LEFT JOIN Department d ON i.DepartmentID = d.ID
WHERE i.Inactive = 0 AND i.Quantity > 0
GROUP BY d.Name
"@

    # Un renglon por codigo con existencia o con ventas en el ultimo anio.
    $qProductos = @"
SELECT i.ID, i.ItemLookupCode AS codigo, i.Description AS nombre,
       ISNULL(d.Name, '(sin categoria)') AS categoria,
       CAST(i.Quantity AS float) AS stock, CAST(i.Cost AS float) AS costo, CAST(i.Price AS float) AS precio,
       i.LastReceived AS ingreso, i.LastSold AS ultima_venta,
       ISNULL(v.u30, 0) AS u30, ISNULL(v.u90, 0) AS u90, ISNULL(v.u365, 0) AS u365,
       ISNULL(v.v30, 0) AS v30, ISNULL(v.v90, 0) AS v90
FROM Item i
LEFT JOIN Department d ON i.DepartmentID = d.ID
LEFT JOIN (
    SELECT te.ItemID,
           SUM(CASE WHEN t.Time >= DATEADD(day, -30, GETDATE()) THEN te.Quantity ELSE 0 END) AS u30,
           SUM(CASE WHEN t.Time >= DATEADD(day, -90, GETDATE()) THEN te.Quantity ELSE 0 END) AS u90,
           SUM(te.Quantity) AS u365,
           SUM(CASE WHEN t.Time >= DATEADD(day, -30, GETDATE()) THEN te.Price * te.Quantity ELSE 0 END) AS v30,
           SUM(CASE WHEN t.Time >= DATEADD(day, -90, GETDATE()) THEN te.Price * te.Quantity ELSE 0 END) AS v90
    FROM TransactionEntry te
    JOIN [Transaction] t ON te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID
    WHERE t.RecallType = 0 AND t.Time >= DATEADD(day, -365, GETDATE())
    GROUP BY te.ItemID
) v ON v.ItemID = i.ID
WHERE i.Inactive = 0 AND (i.Quantity > 0 OR v.u365 IS NOT NULL)
"@

    $qClientes = @"
SELECT c.ID,
       LTRIM(RTRIM(CASE WHEN LTRIM(RTRIM(ISNULL(c.FirstName,'') + ' ' + ISNULL(c.LastName,''))) <> ''
                        THEN ISNULL(c.FirstName,'') + ' ' + ISNULL(c.LastName,'')
                        ELSE ISNULL(c.Company,'') END)) AS nombre,
       ISNULL(c.PhoneNumber,'') AS telefono,
       CAST(ISNULL(c.AccountBalance,0) AS float) AS saldo,
       MIN(t.Time) AS primera, MAX(t.Time) AS ultima,
       COUNT(DISTINCT t.TransactionNumber) AS compras,
       SUM(CASE WHEN t.Total > 0 THEN t.Total ELSE 0 END) AS total,
       SUM(CASE WHEN t.Total > 0 AND t.Time >= DATEADD(day, -365, GETDATE()) THEN t.Total ELSE 0 END) AS total365
FROM Customer c
JOIN [Transaction] t ON t.CustomerID = c.ID
WHERE t.RecallType = 0 AND c.ID NOT IN ($gen)
GROUP BY c.ID, c.Company, c.FirstName, c.LastName, c.PhoneNumber, c.AccountBalance
"@

    $qCartera = @"
SELECT c.ID,
       LTRIM(RTRIM(CASE WHEN LTRIM(RTRIM(ISNULL(c.FirstName,'') + ' ' + ISNULL(c.LastName,''))) <> ''
                        THEN ISNULL(c.FirstName,'') + ' ' + ISNULL(c.LastName,'')
                        ELSE ISNULL(c.Company,'') END)) AS nombre,
       ISNULL(c.PhoneNumber,'') AS telefono,
       CAST(c.AccountBalance AS float) AS saldo,
       DATEDIFF(day, MIN(ar.Date), GETDATE()) AS dias_doc_viejo,
       (SELECT DATEDIFF(day, MAX(h.Date), GETDATE())
          FROM AccountReceivableHistory h
          JOIN AccountReceivable a2 ON h.AccountReceivableID = a2.ID
         WHERE a2.CustomerID = c.ID AND h.HistoryType = 2) AS dias_ultimo_abono
FROM Customer c
JOIN AccountReceivable ar ON ar.CustomerID = c.ID AND ar.Balance > 0
WHERE c.AccountBalance > 0
GROUP BY c.ID, c.Company, c.FirstName, c.LastName, c.PhoneNumber, c.AccountBalance
"@

    $qAntiguedad = @"
SELECT SUM(CASE WHEN DATEDIFF(day, ar.Date, GETDATE()) <= 30 THEN ar.Balance ELSE 0 END) AS d0_30,
       SUM(CASE WHEN DATEDIFF(day, ar.Date, GETDATE()) BETWEEN 31 AND 60 THEN ar.Balance ELSE 0 END) AS d31_60,
       SUM(CASE WHEN DATEDIFF(day, ar.Date, GETDATE()) BETWEEN 61 AND 90 THEN ar.Balance ELSE 0 END) AS d61_90,
       SUM(CASE WHEN DATEDIFF(day, ar.Date, GETDATE()) > 90 THEN ar.Balance ELSE 0 END) AS d90_mas
FROM AccountReceivable ar
WHERE ar.Balance > 0
"@

    $qTickets = @"
SELECT SUM(CASE WHEN t.Time >= DATEADD(day, -30, GETDATE()) THEN t.Total ELSE 0 END) AS venta30,
       SUM(CASE WHEN t.Time >= DATEADD(day, -30, GETDATE()) THEN 1 ELSE 0 END) AS tickets30,
       SUM(CASE WHEN t.Time <  DATEADD(day, -30, GETDATE()) AND t.Time >= DATEADD(day, -60, GETDATE()) THEN t.Total ELSE 0 END) AS venta30ant,
       SUM(CASE WHEN t.Time <  DATEADD(day, -30, GETDATE()) AND t.Time >= DATEADD(day, -60, GETDATE()) THEN 1 ELSE 0 END) AS tickets30ant,
       SUM(CASE WHEN t.Time >= DATEADD(day, -395, GETDATE()) AND t.Time < DATEADD(day, -365, GETDATE()) THEN t.Total ELSE 0 END) AS venta30_anio_ant
FROM [Transaction] t
WHERE t.RecallType = 0 AND t.Total > 0 AND t.Time >= DATEADD(day, -400, GETDATE())
"@

    $qCanasta = @"
SELECT TOP 15 ia.Description AS a, ib.Description AS b, COUNT(*) AS veces
FROM TransactionEntry x
JOIN TransactionEntry y ON x.TransactionNumber = y.TransactionNumber AND x.StoreID = y.StoreID AND x.ItemID < y.ItemID
JOIN [Transaction] t ON x.TransactionNumber = t.TransactionNumber AND x.StoreID = t.StoreID
JOIN Item ia ON x.ItemID = ia.ID
JOIN Item ib ON y.ItemID = ib.ID
WHERE t.RecallType = 0 AND t.Time >= DATEADD(day, -365, GETDATE())
GROUP BY ia.Description, ib.Description
HAVING COUNT(*) >= 3
ORDER BY veces DESC
"@

    $mensual   = Invoke-QueryAn $connStr $qMensual
    $pago      = Invoke-QueryAn $connStr $qPago
    $abonos    = Invoke-QueryAn $connStr $qAbonos
    $diaHora   = Invoke-QueryAn $connStr $qDiaHora
    $cats      = Invoke-QueryAn $connStr $qCategorias
    $stockCat  = Invoke-QueryAn $connStr $qStockCat
    $prods     = Invoke-QueryAn $connStr $qProductos
    $clientes  = Invoke-QueryAn $connStr $qClientes
    $cartera   = Invoke-QueryAn $connStr $qCartera
    $antig     = Invoke-QueryAn $connStr $qAntiguedad
    $tickets   = Invoke-QueryAn $connStr $qTickets
    $canasta   = Invoke-QueryAn $connStr $qCanasta

    $hoy = (Get-Date).Date
    $r2 = { param($x) [math]::Round([double]$x, 0) }

    # ---- Productos: muertos, reponer, top, margen ----
    $conStock = @($prods | Where-Object { $_.stock -gt 0 })
    $muertos = New-Object System.Collections.Generic.List[object]
    $reponer = New-Object System.Collections.Generic.List[object]
    $margenBajo = New-Object System.Collections.Generic.List[object]
    foreach ($p in $prods) {
        $neto = [double]$p.precio / $isv
        $margen = if ($neto -gt 0) { ($neto - [double]$p.costo) / $neto * 100 } else { 0 }
        $diasSinVenta = if ($p.ultima_venta) { ($hoy - [datetime]$p.ultima_venta).Days } else { 9999 }
        $diasIngreso  = if ($p.ingreso) { ($hoy - [datetime]$p.ingreso).Days } else { 9999 }
        if ($p.stock -gt 0 -and $p.u365 -le 0 -and $diasIngreso -gt 180) {
            # fi/fv: fecha del ultimo ingreso de stock y de la ultima venta;
            # p/co: precio con ISV y costo por unidad, para calcular promociones.
            $muertos.Add([ordered]@{
                n = $p.nombre; k = [string]$p.codigo; c = $p.categoria; s = [int]$p.stock
                v = (& $r2 ($p.stock * $p.costo)); d = $diasSinVenta; i = $diasIngreso
                fi = $(if ($p.ingreso) { ([datetime]$p.ingreso).ToString("yyyy-MM-dd") } else { "" })
                fv = $(if ($p.ultima_venta) { ([datetime]$p.ultima_venta).ToString("yyyy-MM-dd") } else { "" })
                p = (& $r2 $p.precio); co = [math]::Round([double]$p.costo, 2)
            })
        }
        if ($p.u90 -ge 3) {
            $ritmo = $p.u90 / 90.0
            $cobertura = if ($ritmo -gt 0) { [math]::Round([math]::Max($p.stock, 0) / $ritmo, 0) } else { 999 }
            if ($cobertura -le 21) {
                $reponer.Add([ordered]@{ n = $p.nombre; c = $p.categoria; s = [int][math]::Max($p.stock, 0); u90 = [int]$p.u90; dc = $cobertura })
            }
        }
        if ($p.stock -gt 0 -and $p.precio -gt 0 -and $p.costo -gt 0 -and $margen -lt 25) {
            $margenBajo.Add([ordered]@{ n = $p.nombre; c = $p.categoria; p = (& $r2 $p.precio); co = (& $r2 $p.costo); m = [math]::Round($margen, 1); s = [int]$p.stock })
        }
    }
    $top30 = @($prods | Where-Object { $_.v30 -gt 0 } | Sort-Object v30 -Descending | Select-Object -First 25 |
        ForEach-Object { [ordered]@{ n = $_.nombre; c = $_.categoria; u = [int]$_.u30; v = (& $r2 $_.v30); s = [int][math]::Max($_.stock, 0) } })
    $top90 = @($prods | Where-Object { $_.v90 -gt 0 } | Sort-Object v90 -Descending | Select-Object -First 60 |
        ForEach-Object { [ordered]@{ n = $_.nombre; c = $_.categoria; u = [int]$_.u90; v = (& $r2 $_.v90); s = [int][math]::Max($_.stock, 0) } })

    # Costo de cada codigo en existencia, para avisar en el panel si un
    # descuento lo deja bajo costo (el panel conoce el % vigente).
    $costos = @($conStock | Where-Object { $_.costo -gt 0 } | ForEach-Object {
        [ordered]@{ n = $_.nombre; p = (& $r2 $_.precio); co = (& $r2 $_.costo); s = [int]$_.stock; c = $_.categoria } })

    # ---- Clientes ----
    $activos90 = 0; $nuevos90 = 0; $recurrentes = 0
    $reactivar = New-Object System.Collections.Generic.List[object]
    foreach ($c in $clientes) {
        $dUlt = if ($c.ultima) { ($hoy - [datetime]$c.ultima).Days } else { 9999 }
        $dPri = if ($c.primera) { ($hoy - [datetime]$c.primera).Days } else { 9999 }
        if ($dUlt -le 90) { $activos90++ }
        if ($dPri -le 90) { $nuevos90++ }
        if ($c.compras -ge 3) { $recurrentes++ }
        if ($dUlt -gt 120 -and $dUlt -le 730 -and $c.compras -ge 3 -and $c.saldo -le 0) {
            $reactivar.Add([ordered]@{ n = $c.nombre; t = $c.telefono; d = $dUlt; k = [int]$c.compras; v = (& $r2 $c.total) })
        }
    }
    $mejores = @($clientes | Sort-Object total365 -Descending | Select-Object -First 15 |
        ForEach-Object { [ordered]@{ n = $_.nombre; t = $_.telefono; v = (& $r2 $_.total365); k = [int]$_.compras; s = (& $r2 $_.saldo) } })

    # ---- Cartera ----
    $sinAbonar = @($cartera | Where-Object { $_.saldo -gt 0 -and ($null -eq $_.dias_ultimo_abono -or $_.dias_ultimo_abono -gt 45) } |
        Sort-Object saldo -Descending | Select-Object -First 25 |
        ForEach-Object { [ordered]@{ n = $_.nombre; t = $_.telefono; s = (& $r2 $_.saldo); da = $(if ($null -eq $_.dias_ultimo_abono) { -1 } else { [int]$_.dias_ultimo_abono }); dv = [int]$_.dias_doc_viejo } })

    $a = if ($antig.Count) { $antig[0] } else { $null }

    return [ordered]@{
        generado   = (Get-Date).ToString("yyyy-MM-dd HH:mm")
        supuestos  = [ordered]@{ isv = $isv; tenderCredito = $cred }
        mensual    = @($mensual | ForEach-Object { [ordered]@{ m = $_.mes; v = (& $r2 $_.venta); c = (& $r2 $_.costo); u = [int]$_.unidades; t = [int]$_.tickets } })
        pago       = @($pago | ForEach-Object { [ordered]@{ m = $_.mes; cr = (& $r2 $_.credito); co = (& $r2 $_.contado) } })
        abonos     = @($abonos | ForEach-Object { [ordered]@{ m = $_.mes; v = (& $r2 $_.cobrado) } })
        diaHora    = @($diaHora | ForEach-Object { [ordered]@{ d = [int]$_.dia; h = [int]$_.hora; v = (& $r2 $_.venta); t = [int]$_.tickets } })
        categorias = @($cats | ForEach-Object { [ordered]@{ n = $_.categoria; v = (& $r2 $_.venta90); va = (& $r2 $_.venta90ant); c = (& $r2 $_.costo90); u = [int]$_.unidades90 } })
        stockCat   = @($stockCat | ForEach-Object { [ordered]@{ n = $_.categoria; u = [int]$_.unidades; vc = (& $r2 $_.valor_costo); vp = (& $r2 $_.valor_precio); k = [int]$_.codigos } })
        tickets    = $(if ($tickets.Count) { $t = $tickets[0]; [ordered]@{ v30 = (& $r2 $t.venta30); t30 = [int]$t.tickets30; v30a = (& $r2 $t.venta30ant); t30a = [int]$t.tickets30ant; v30y = (& $r2 $t.venta30_anio_ant) } } else { $null })
        inventario = [ordered]@{
            codigos  = $conStock.Count
            unidades = [int](($conStock | Measure-Object stock -Sum).Sum)
            costo    = (& $r2 (($conStock | ForEach-Object { $_.stock * $_.costo } | Measure-Object -Sum).Sum))
            precio   = (& $r2 (($conStock | ForEach-Object { $_.stock * $_.precio } | Measure-Object -Sum).Sum))
        }
        muertos    = @($muertos | Sort-Object { $_.v } -Descending | Select-Object -First 80)
        muertosTot = [ordered]@{ k = $muertos.Count; v = (& $r2 (($muertos | ForEach-Object { $_.v } | Measure-Object -Sum).Sum)) }
        reponer    = @($reponer | Sort-Object { $_.dc }, { -$_.u90 } | Select-Object -First 30)
        margenBajo = @($margenBajo | Sort-Object { $_.m } | Select-Object -First 40)
        margenBajoTot = $margenBajo.Count
        top30      = $top30
        top90      = $top90
        costos     = $costos
        clientes   = [ordered]@{ total = $clientes.Count; activos90 = $activos90; nuevos90 = $nuevos90; recurrentes = $recurrentes }
        reactivar  = @($reactivar | Sort-Object { $_.v } -Descending | Select-Object -First 25)
        mejores    = $mejores
        cartera    = [ordered]@{
            clientes = $cartera.Count
            saldo    = (& $r2 (($cartera | Measure-Object saldo -Sum).Sum))
            d0_30 = $(if ($a) { & $r2 $a.d0_30 } else { 0 }); d31_60 = $(if ($a) { & $r2 $a.d31_60 } else { 0 })
            d61_90 = $(if ($a) { & $r2 $a.d61_90 } else { 0 }); d90 = $(if ($a) { & $r2 $a.d90_mas } else { 0 })
        }
        sinAbonar  = $sinAbonar
        canasta    = @($canasta | ForEach-Object { [ordered]@{ a = $_.a; b = $_.b; k = [int]$_.veces } })
    }
}

# Escribe un JSON en una pestania del archivo privado, partido en celdas de
# 40 000 caracteres (el limite de Sheets es 50 000 por celda).
function Set-JsonPrivado($token, $tab, $json) {
    Ensure-SheetExists $token $PRIVATE_SHEET_ID $tab
    $vals = New-Object System.Collections.Generic.List[object]
    $vals.Add(@('parte', 'json'))
    $n = 0
    for ($i = 0; $i -lt $json.Length; $i += 40000) {
        $n++
        $vals.Add(@([string]$n, $json.Substring($i, [math]::Min(40000, $json.Length - $i))))
    }
    Set-SheetValues $token $PRIVATE_SHEET_ID $tab $vals.ToArray()
    return $n
}

function Get-TokenPrivado {
    if (-not (Test-Path $SERVICE_ACCOUNT_JSON)) { throw "no se encontro el service account JSON" }
    return Get-GoogleAccessToken $SERVICE_ACCOUNT_JSON "https://www.googleapis.com/auth/spreadsheets"
}

function Sync-AnaliticaTienda($connStr) {
    $t0 = Get-Date
    $datos = Get-AnaliticaTienda $connStr
    $json = $datos | ConvertTo-Json -Depth 6 -Compress
    $token = Get-TokenPrivado
    $partes = Set-JsonPrivado $token 'Analitica' $json
    Write-Log ("Analitica del panel: " + [math]::Round($json.Length / 1024) + " KB en " + $partes + " partes (" + [math]::Round(((Get-Date) - $t0).TotalSeconds) + " s).")
}

# Corre revisar_precios.ps1 (en su propio ambito, no pisa funciones del sync)
# y deja el resultado en la pestania RevisionPrecios.
function Sync-RevisionPrecios {
    $script = Join-Path $PSScriptRoot 'revisar_precios.ps1'
    if (-not (Test-Path $script)) { Write-Log "Aviso: no esta revisar_precios.ps1; se omite la revision."; return }
    $filas = @(& $script -ComoDatos)
    $token = Get-TokenPrivado
    Ensure-SheetExists $token $PRIVATE_SHEET_ID 'RevisionPrecios'
    $vals = New-Object System.Collections.Generic.List[object]
    $vals.Add(@('producto', 'precio_pagina', 'precio_rms', 'costo', 'motivo', 'tipo', 'codigos'))
    foreach ($f in $filas) {
        $vals.Add(@([string]$f.Producto, [string]$f.PrecioPagina, [string]$f.PrecioRMS, [string]$f.Costo, [string]$f.Motivo, [string]$f.Tipo, [string]$f.Codigos))
    }
    Set-SheetValues $token $PRIVATE_SHEET_ID 'RevisionPrecios' $vals.ToArray()
    Write-Log ("Revision de precios: " + $filas.Count + " producto(s) para revisar.")
}

# Estado de esta corrida, para la tarjeta "Estado del sync" del panel.
function Write-SyncEstado([string]$resultado) {
    try {
        $token = Get-TokenPrivado
        Ensure-SheetExists $token $PRIVATE_SHEET_ID 'SyncEstado'
        $log = if ($script:LogCorrida) { ($script:LogCorrida | Select-Object -Last 60) -join "`n" } else { '' }
        $errores = if ($script:LogCorrida) { @($script:LogCorrida | Where-Object { $_ -match 'ERROR' }) } else { @() }
        $vals = @(
            @('clave', 'valor'),
            @('fecha', (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')),
            @('resultado', $resultado),
            @('duracion_seg', [string][math]::Round(((Get-Date) - $script:InicioSync).TotalSeconds)),
            @('errores', [string]$script:SyncErrores),
            @('ultimo_error', $(if ($errores.Count) { [string]$errores[-1] } else { '' })),
            @('productos', [string]$script:ProductosEnviados),
            @('equipo', $env:COMPUTERNAME),
            @('log', $log)
        )
        Set-SheetValues $token $PRIVATE_SHEET_ID 'SyncEstado' $vals
    } catch {
        Write-Log ("Aviso: no se pudo guardar el estado del sync: " + $_)
    }
}
