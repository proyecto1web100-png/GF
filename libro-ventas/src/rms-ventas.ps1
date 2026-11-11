# ============================================================
#  Gaby's Fashion - Extractor de ventas para el Libro de Ventas
#  Lee SOLO datos (ningun INSERT/UPDATE/DELETE)
#  Uso: powershell -ExecutionPolicy Bypass -File rms-ventas.ps1 -Desde 2026-11-01 -Hasta 2026-11-30 -Salida cache\ventas.json
# ============================================================
param(
    [Parameter(Mandatory=$true)][string]$Desde,
    [Parameter(Mandatory=$true)][string]$Hasta,
    [string]$Salida = ""
)

$ErrorActionPreference = "Stop"

$raiz = Split-Path $PSScriptRoot -Parent
$cfg  = Get-Content (Join-Path $raiz "config.json") -Raw | ConvertFrom-Json
if ($Salida -eq "") { $Salida = Join-Path $raiz "cache\ventas.json" }

if ($cfg.sql.user -ne "") {
    $connStr = "Server=$($cfg.sql.server);Database=$($cfg.sql.database);User Id=$($cfg.sql.user);Password=$($cfg.sql.password);Connect Timeout=15;"
} else {
    $connStr = "Server=$($cfg.sql.server);Database=$($cfg.sql.database);Integrated Security=True;Connect Timeout=15;"
}

function Invoke-Query($query, $params) {
    $conn = New-Object System.Data.SqlClient.SqlConnection($connStr)
    $conn.Open()
    try {
        $cmd = New-Object System.Data.SqlClient.SqlCommand($query, $conn)
        $cmd.CommandTimeout = 180
        foreach ($k in $params.Keys) { [void]$cmd.Parameters.AddWithValue($k, $params[$k]) }
        $reader = $cmd.ExecuteReader()
        try {
            $cols  = @(0..($reader.FieldCount - 1) | ForEach-Object { $reader.GetName($_) })
            $filas = New-Object System.Collections.Generic.List[object]
            while ($reader.Read()) {
                $o = [ordered]@{}
                foreach ($c in $cols) {
                    $v = $reader[$c]
                    if ($v -eq [System.DBNull]::Value)  { $o[$c] = $null }
                    elseif ($v -is [datetime])          { $o[$c] = $v.ToString("yyyy-MM-ddTHH:mm:ss") }
                    elseif ($v -is [decimal])           { $o[$c] = [double]$v }
                    elseif ($v -is [single] -or $v -is [double]) { $o[$c] = [double]$v }
                    else                                { $o[$c] = $v }
                }
                $filas.Add([pscustomobject]$o)
            }
            return $filas.ToArray()
        } finally { $reader.Close() }
    } finally { $conn.Close() }
}

$p = @{ "@desde" = $Desde; "@hasta" = $Hasta }

# ---- Encabezados de transaccion -------------------------------------------
$qVentas = @"
SELECT
    t.StoreID,
    t.TransactionNumber,
    t.Time,
    t.ReferenceNumber,
    t.Total,
    t.SalesTax,
    t.RecallType,
    t.Status,
    t.CustomerID,
    t.CashierID,
    LTRIM(RTRIM(ISNULL(c.Company, '') + CASE WHEN ISNULL(c.Company,'') <> '' THEN '' ELSE ISNULL(c.FirstName,'') + ' ' + ISNULL(c.LastName,'') END)) AS cliente,
    ISNULL(c.TaxNumber, '')  AS rtn_cliente,
    ISNULL(c.TaxExempt, 0)   AS exonerado,
    ISNULL(ca.Name, '')      AS cajero,
    (SELECT COUNT(*) FROM TransactionEntry te
      WHERE te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID) AS articulos,
    (SELECT ISNULL(SUM(te.Price * te.Quantity), 0) FROM TransactionEntry te
      WHERE te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID AND te.Taxable = 1) AS importe_gravado,
    (SELECT ISNULL(SUM(te.Price * te.Quantity), 0) FROM TransactionEntry te
      WHERE te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID AND te.Taxable = 0) AS importe_exento,
    (SELECT ISNULL(SUM(te.SalesTax), 0) FROM TransactionEntry te
      WHERE te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID) AS impuesto_detalle,
    (SELECT ISNULL(SUM((te.FullPrice - te.Price) * te.Quantity), 0) FROM TransactionEntry te
      WHERE te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID) AS descuento
FROM [Transaction] t
LEFT JOIN Customer c ON c.ID = t.CustomerID
LEFT JOIN Cashier  ca ON ca.ID = t.CashierID
WHERE t.Time >= CAST(@desde AS datetime)
  AND t.Time <  DATEADD(day, 1, CAST(@hasta AS datetime))
ORDER BY t.Time, t.TransactionNumber
"@

# ---- Desglose por tasa de impuesto ----------------------------------------
$qTasas = @"
SELECT
    t.StoreID,
    t.TransactionNumber,
    ISNULL(tx.Code, CASE WHEN te.Taxable = 1 THEN 'SIN-TASA' ELSE 'EXENTO' END) AS codigo_tasa,
    ISNULL(tx.Description, CASE WHEN te.Taxable = 1 THEN 'Sin tasa asignada' ELSE 'Exento' END) AS nombre_tasa,
    CAST(ISNULL(tx.Percentage, 0) AS float) AS porcentaje,
    MAX(CAST(te.Taxable AS int)) AS gravable,
    SUM(te.Price * te.Quantity) AS importe,
    SUM(te.SalesTax)            AS impuesto
FROM [Transaction] t
JOIN TransactionEntry te ON te.TransactionNumber = t.TransactionNumber AND te.StoreID = t.StoreID
LEFT JOIN Item i  ON i.ID  = te.ItemID
LEFT JOIN Tax  tx ON tx.ID = i.TaxID AND te.Taxable = 1
WHERE t.Time >= CAST(@desde AS datetime)
  AND t.Time <  DATEADD(day, 1, CAST(@hasta AS datetime))
GROUP BY t.StoreID, t.TransactionNumber, tx.Code, tx.Description, tx.Percentage, te.Taxable
"@

$qCatalogo = "SELECT ID, Code, Description, CAST(Percentage AS float) AS Percentage FROM Tax ORDER BY Percentage"

$ventas   = Invoke-Query $qVentas   $p
$tasas    = Invoke-Query $qTasas    $p
$catalogo = Invoke-Query $qCatalogo @{}

$resultado = [ordered]@{
    generado  = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ss")
    desde     = $Desde
    hasta     = $Hasta
    servidor  = $cfg.sql.server
    baseDatos = $cfg.sql.database
    catalogoTasas = $catalogo
    ventas    = $ventas
    desglose  = $tasas
}

$dir = Split-Path $Salida -Parent
if (-not (Test-Path $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
$resultado | ConvertTo-Json -Depth 6 -Compress | Set-Content -Path $Salida -Encoding UTF8

Write-Output "OK transacciones=$($ventas.Count) desglose=$($tasas.Count) salida=$Salida"
