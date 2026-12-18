# ============================================================
#  GABY'S FASHION - Revision de precios: RMS contra la pagina web
#
#  SOLO LEE. No escribe nada en RMS ni en la hoja.
#
#  Compara el precio que tiene cada articulo visible en la pagina (la hoja
#  de Google) con lo que cobraria la caja en RMS hoy, y dice POR QUE no
#  coinciden. Deja el detalle en revision_precios.csv (se abre con Excel).
#
#  Uso (en la PC de la tienda, en la carpeta de los scripts):
#     powershell -ExecutionPolicy Bypass -File .\revisar_precios.ps1
#
#  Ojo: la pagina muestra ademas el 20% del descuento web. Aqui se compara
#  el precio NORMAL de la hoja (antes del 20%), que es el que debe ser igual
#  al de RMS. Aparte avisa si con el descuento web el articulo queda por
#  debajo del costo (precio sin ISV = precio / 1.15).
#
#  -ComoDatos: no imprime ni escribe CSV; devuelve las filas. Asi lo usa
#  el sync (analitica_tienda.ps1) para dejarlo en el panel.
# ============================================================
param([switch]$ComoDatos)

$SQL_SERVER   = "192.168.100.3"
$SQL_DATABASE = "GABY"
$SQL_USER     = ""
$SQL_PASS     = ""
$SHEET_ID     = "1V2p26r-2bUhQOH2_VOBVJ15V-qKrp_MQmPrJ-TZZBDw"
$SALIDA       = Join-Path $PSScriptRoot "revision_precios.csv"

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

# Igual que en sincronizar_inventario: "NiÃ±a" -> "Niña"
$script:Cp1252 = $null
try {
    $script:Cp1252 = [Text.Encoding]::GetEncoding(1252, [Text.EncoderFallback]::ExceptionFallback, [Text.DecoderFallback]::ExceptionFallback)
} catch { }
$script:Utf8Strict = New-Object System.Text.UTF8Encoding($false, $true)
function Repair-Texto([string]$s) {
    if ([string]::IsNullOrEmpty($s) -or -not $script:Cp1252) { return $s }
    for ($v = 0; $v -lt 2; $v++) {
        if ($s -cnotmatch '[\u00C2-\u00C5][\u0080-\u00BF\u0152-\u2122]') { break }
        try { $r = $script:Utf8Strict.GetString($script:Cp1252.GetBytes($s)) } catch { break }
        if ($r -ceq $s) { break }
        $s = $r
    }
    return $s
}

# Clave para juntar nombres: sin mayusculas ni espacios de mas
function Get-Clave([string]$s) {
    return ((Repair-Texto $s) -replace '\s+', ' ').Trim().ToLowerInvariant()
}

# "L. 1,250.00" -> 1250
function ConvertFrom-PrecioTexto($s) {
    $t = ([string]$s) -replace '^[A-Za-z]+\.?\s*', ''
    $t = $t -replace '[^\d.,]', ''
    if ($t -match ',' -and $t -match '\.') { $t = $t -replace ',', '' }
    elseif ($t -match ',') {
        # "1,250" es mil doscientos cincuenta; "12,5" es doce con cincuenta
        if ($t -match ',\d{3}$') { $t = $t -replace ',', '' } else { $t = $t -replace ',', '.' }
    }
    $n = 0.0
    if ([double]::TryParse($t, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return $n }
    return 0.0
}

function Invoke-Query($connStr, $query) {
    $conn = New-Object System.Data.SqlClient.SqlConnection($connStr)
    $conn.Open()
    $rows = [System.Collections.Generic.List[hashtable]]::new()
    try {
        $cmd = New-Object System.Data.SqlClient.SqlCommand($query, $conn)
        $reader = $cmd.ExecuteReader()
        try {
            $cols = @(0..($reader.FieldCount - 1) | ForEach-Object { $reader.GetName($_) })
            while ($reader.Read()) {
                $row = @{}
                foreach ($col in $cols) {
                    $v = $reader[$col]
                    $row[$col] = if ($v -is [System.DBNull]) { $null } else { $v }
                }
                $rows.Add($row)
            }
        } finally { $reader.Close() }
    } finally { $conn.Close() }
    return ,$rows
}

function Get-Hoja([string]$hoja) {
    $url = "https://docs.google.com/spreadsheets/d/$SHEET_ID/gviz/tq?tqx=out:json&headers=1"
    if ($hoja) { $url += "&sheet=" + [Uri]::EscapeDataString($hoja) }
    $wc = New-Object System.Net.WebClient
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $txt = $wc.DownloadString($url)
    $json = $txt.Substring($txt.IndexOf('{'), $txt.LastIndexOf('}') - $txt.IndexOf('{') + 1)
    $tabla = ($json | ConvertFrom-Json).table
    $cols = @($tabla.cols | ForEach-Object { $_.label })
    $filas = foreach ($r in $tabla.rows) {
        $o = [ordered]@{}
        for ($i = 0; $i -lt $cols.Count; $i++) {
            $c = $r.c[$i]
            $o[$cols[$i]] = if ($null -ne $c -and $null -ne $c.v) { [string]$c.v } else { '' }
        }
        $o
    }
    return ,@($filas)
}

$connStr = if ($SQL_USER -ne "") {
    "Server=$SQL_SERVER;Database=$SQL_DATABASE;User Id=$SQL_USER;Password=$SQL_PASS;"
} else {
    "Server=$SQL_SERVER;Database=$SQL_DATABASE;Integrated Security=True;"
}

# En modo datos no se imprime nada (lo usa el sync)
if ($ComoDatos) { function Write-Host { } }

Write-Host "Leyendo RMS..."
# Un renglon por CODIGO activo. precio_caja = lo que cobra la caja hoy:
# el precio de oferta de RMS si la oferta esta vigente, si no el precio normal.
# SaleType en RMS: 0 = sin oferta, 1 = siempre en oferta, 2 = oferta por fechas.
$query = @"
SELECT i.ID,
       i.ItemLookupCode                                   AS codigo,
       i.Description                                      AS nombre,
       i.Price                                            AS precio,
       i.Cost                                             AS costo,
       i.SalePrice                                        AS precio_oferta,
       i.SaleType                                         AS tipo_oferta,
       i.SaleStartDate                                    AS oferta_desde,
       i.SaleEndDate                                      AS oferta_hasta,
       (i.Quantity - ISNULL(i.QuantityCommitted, 0))      AS disponible,
       i.LastReceived                                     AS ultimo_ingreso,
       i.LastUpdated                                      AS ultimo_cambio,
       CASE WHEN i.SalePrice > 0 AND i.SalePrice < i.Price AND
                 (i.SaleType = 1 OR
                  (i.SaleType = 2
                   AND (i.SaleStartDate IS NULL OR i.SaleStartDate < DATEADD(dd, DATEDIFF(dd, 0, GETDATE()) + 1, 0))
                   AND (i.SaleEndDate   IS NULL OR i.SaleEndDate  >= DATEADD(dd, DATEDIFF(dd, 0, GETDATE()), 0))))
            THEN 1 ELSE 0 END                             AS oferta_vigente
FROM Item i
WHERE i.Inactive = 0
"@
$items = Invoke-Query $connStr $query
Write-Host ("  Codigos activos en RMS: " + $items.Count)

$porClave = @{}
foreach ($it in $items) {
    $it.precio_caja = if ($it.oferta_vigente -eq 1) { [double]$it.precio_oferta } else { [double]$it.precio }
    $k = Get-Clave ([string]$it.nombre)
    if (-not $porClave.ContainsKey($k)) { $porClave[$k] = New-Object System.Collections.ArrayList }
    [void]$porClave[$k].Add($it)
}

Write-Host "Leyendo la hoja de la pagina..."
$productos = Get-Hoja ''
$lastSync = $null
# Descuento web vigente (panel -> Config): por defecto 20% activo
$promoActiva = $true
$promoPct = 20.0
try {
    foreach ($f in (Get-Hoja 'Config')) {
        $v = @($f.Values)
        if ($v.Count -lt 2) { continue }
        $d = [DateTime]::MinValue
        if ($v[0] -eq 'lastSync' -and [DateTime]::TryParse(($v[1] -replace 'T', ' '), [ref]$d)) { $lastSync = $d }
        if ($v[0] -eq 'promoWebActiva' -and ([string]$v[1]).ToLower() -in @('false', 'no')) { $promoActiva = $false }
        $n = 0.0
        if ($v[0] -eq 'promoWebPct' -and [double]::TryParse([string]$v[1], [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n) -and $n -gt 0) { $promoPct = $n }
    }
} catch { }
if ($lastSync) { Write-Host ("  Ultima sincronizacion con la pagina: " + $lastSync.ToString("yyyy-MM-dd HH:mm")) }

$inv = [Globalization.CultureInfo]::InvariantCulture
$resultado = New-Object System.Collections.ArrayList
$cuenta = @{}
foreach ($p in $productos) {
    $cant = 0.0
    [void][double]::TryParse($p.cantidad, [Globalization.NumberStyles]::Float, $inv, [ref]$cant)
    if ($cant -lt 1 -or $p.oculto.ToUpper() -eq 'SI') { continue }   # no se ve en la pagina

    $web = ConvertFrom-PrecioTexto $p.precio

    # Regla de codigos del sync: "Nombre - Cod. 9291" es el codigo que
    # termina en 9291; "Nombre" a secas, si hay varios con existencia, es el
    # mas viejo (ID menor).
    $nom = [string]$p.nombre
    $suf = $null
    if ($nom -match '^(.*) - Cod\. (\S+)$') { $nom = $Matches[1]; $suf = $Matches[2] }
    $codigos = $porClave[(Get-Clave $nom)]
    if ($codigos) {
        $conStockTodos = @($codigos | Where-Object { $_.disponible -gt 0 } | Sort-Object { [int]$_.ID })
        if ($suf) {
            $codigos = @($codigos | Where-Object { ([string]$_.codigo).Trim().EndsWith($suf) -or [string]$_.ID -eq $suf })
        } elseif ($conStockTodos.Count -ge 2) {
            $codigos = @($conStockTodos[0])
        }
        if (-not $codigos.Count) { $codigos = $null }
    }

    $motivo = ''
    $tipo = 'precio'
    $rmsTexto = ''
    $codTexto = ''
    $costoTexto = ''

    if (-not $codigos) {
        $motivo = 'No esta activo en RMS con ese nombre (se renombro o desactivo despues del ultimo sync)'
    } else {
        $conStock = @($codigos | Where-Object { $_.disponible -gt 0 })
        $base = if ($conStock.Count) { $conStock } else { @($codigos) }
        $precios = @($base | ForEach-Object { [math]::Round($_.precio_caja, 2) } | Sort-Object -Unique)
        $rmsTexto = ($precios | ForEach-Object { $_.ToString('0.00', $inv) }) -join ' / '
        $codTexto = (@($codigos | ForEach-Object { [string]$_.codigo + ' = ' + ([double]$_.precio_caja).ToString('0.00', $inv) + $(if ($_.oferta_vigente -eq 1) { ' (oferta)' } else { '' }) + ' x' + [int]$_.disponible })) -join ' | '
        $costo = [double](@($base | ForEach-Object { [double]$_.costo } | Measure-Object -Maximum).Maximum)
        if ($costo -gt 0) { $costoTexto = $costo.ToString('0.00', $inv) }

        if ($precios -contains [math]::Round($web, 2) -and $precios.Count -eq 1) {
            $motivo = ''
        } elseif ($precios.Count -gt 1) {
            $motivo = 'Varios codigos con el mismo nombre y distinto precio: la pagina solo puede mostrar uno'
        } elseif (@($base | Where-Object { $_.oferta_vigente -eq 1 }).Count) {
            $motivo = 'Oferta vigente en RMS: la caja cobra el precio de oferta y la pagina el normal'
        } elseif ($lastSync -and @($codigos | Where-Object { $_.ultimo_cambio -and $_.ultimo_cambio -gt $lastSync }).Count) {
            $motivo = 'El precio se cambio en RMS despues del ultimo sync (aun no llega a la pagina)'
        } else {
            $motivo = 'Distinto sin causa clara: revisar a mano'
        }

        # Aparte del precio: con el descuento web, se vende bajo costo?
        if (-not $motivo -and $promoActiva -and $costo -gt 0 -and $web -gt 0) {
            $netoWeb = $web * (1 - $promoPct / 100) / 1.15
            if ($netoWeb -lt $costo) {
                $tipo = 'costo'
                $motivo = 'Con el descuento web (' + $promoPct + '%) se vende por debajo del costo'
            }
        }
    }
    if ($motivo) {
        if (-not $cuenta.ContainsKey($motivo)) { $cuenta[$motivo] = 0 }
        $cuenta[$motivo]++
        [void]$resultado.Add([PSCustomObject]@{
            Producto     = $p.nombre
            PrecioPagina = $web.ToString('0.00', $inv)
            PrecioRMS    = $rmsTexto
            Costo        = $costoTexto
            Motivo       = $motivo
            Tipo         = $tipo
            Codigos      = $codTexto
        })
    }
}

if ($ComoDatos) { return $resultado }

Write-Host ""
if ($resultado.Count -eq 0) {
    Write-Host "Todos los precios visibles en la pagina coinciden con RMS." -ForegroundColor Green
} else {
    Write-Host ("Productos para revisar: " + $resultado.Count) -ForegroundColor Yellow
    foreach ($kv in ($cuenta.GetEnumerator() | Sort-Object Value -Descending)) {
        Write-Host ("  " + $kv.Value + "  " + $kv.Key)
    }
    $resultado | Sort-Object Motivo, Producto | Select-Object Producto,
        @{ n = 'Precio pagina'; e = { $_.PrecioPagina } }, @{ n = 'Precio RMS'; e = { $_.PrecioRMS } }, Costo, Motivo,
        @{ n = 'Codigos en RMS (codigo = precio x existencia)'; e = { $_.Codigos } } |
        Export-Csv -Path $SALIDA -NoTypeInformation -Encoding UTF8 -UseCulture
    Write-Host ""
    Write-Host ("Detalle en: " + $SALIDA)
}
