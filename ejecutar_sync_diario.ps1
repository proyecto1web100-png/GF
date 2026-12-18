# ============================================================
#  GABY'S FASHION - Lanzador de la sincronizacion
#  Lo ejecuta la tarea programada: al iniciar sesion y luego cada 2 horas
#  mientras la PC este encendida.
#  Regla: no sincroniza si la ultima sincronizacion BUENA fue hace menos
#  de $HORAS_MINIMAS horas (por si la tarea se dispara dos veces seguidas).
#  Si una sincronizacion falla, la siguiente vuelta lo reintenta.
# ============================================================

$HORAS_MINIMAS = 1.5

$base    = $PSScriptRoot
$stamp   = Join-Path $base "ultima_sync_diaria.txt"
$logFile = Join-Path $base "sync_diario_log.txt"

function Write-DiarioLog($msg) {
    $line = (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + " - " + $msg
    Write-Host $line
    Add-Content -Path $logFile -Value $line
}

# 1) Si la ultima sincronizacion buena fue hace poco, no hacer nada.
#    El archivo guarda fecha y hora ("2026-12-17 14:05:00"). Si trae solo la
#    fecha (version anterior), cuenta como sincronizado a las 00:00 de ese dia.
if (Test-Path $stamp) {
    $ultima = (Get-Content $stamp -TotalCount 1)
    $cuando = [DateTime]::MinValue
    if ($ultima -and [DateTime]::TryParseExact($ultima.Trim(), [string[]]@('yyyy-MM-dd HH:mm:ss', 'yyyy-MM-dd'),
            [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$cuando)) {
        $horas = ((Get-Date) - $cuando).TotalHours
        if ($horas -ge 0 -and $horas -lt $HORAS_MINIMAS) {
            Write-DiarioLog ("Ultima sincronizacion hace " + [math]::Round($horas * 60) + " min. Se omite esta ejecucion.")
            exit 0
        }
    }
}

# 2) Localizar el script de sincronizacion
$candidatos = @(
    (Join-Path $base "sincronizar_inventario.ps1"),
    (Join-Path $base "sincronizar_inventario (1).ps1")
)
$script = $null
foreach ($c in $candidatos) { if (Test-Path -LiteralPath $c) { $script = $c; break } }

if (-not $script) {
    Write-DiarioLog "ERROR: no se encontro sincronizar_inventario.ps1 en $base"
    exit 1
}

# 3) Ejecutar la sincronizacion
Write-DiarioLog ("Iniciando sincronizacion con: " + [IO.Path]::GetFileName($script))
$exit = 0
try {
    & $script
    $exit = $LASTEXITCODE
    if ($null -eq $exit) { $exit = 0 }
} catch {
    Write-DiarioLog ("ERROR al ejecutar la sincronizacion: " + $_)
    $exit = 1
}

# 4) Guardar la hora solo si termino bien.
#    Si fallo, se vuelve a intentar en la siguiente vuelta (2 horas) o al
#    proximo encendido.
if ($exit -eq 0) {
    $ahora = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Set-Content -Path $stamp -Value $ahora -Encoding ASCII
    Write-DiarioLog "Sincronizacion completada a las $ahora."
} else {
    Write-DiarioLog ("La sincronizacion termino con codigo " + $exit + ". Se reintentara en la siguiente vuelta.")
}

exit $exit
