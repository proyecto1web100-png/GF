# ============================================================
#  GABY'S FASHION - Instalador de la tarea "cada 2 horas"
#  Ejecutar UNA sola vez. No necesita ser Administrador.
#
#  Que hace:
#    - Crea la tarea "GabysFashion_Sync_2h" (y quita las anteriores)
#    - Se dispara al iniciar sesion en Windows (al encender la PC),
#      3 minutos despues para que haya red y SQL disponible
#    - Luego se repite cada 2 horas mientras la sesion siga abierta
# ============================================================

$ErrorActionPreference = "Stop"

$taskName   = "GabysFashion_Sync_2h"
$lanzador   = Join-Path $PSScriptRoot "ejecutar_sync_diario.ps1"

if (-not (Test-Path -LiteralPath $lanzador)) {
    Write-Host "ERROR: no se encontro $lanzador" -ForegroundColor Red
    exit 1
}

# Quitar las tareas anteriores, si existen: la primera de cada 2 horas
# (corria el sync directo, sin lanzador) y la de una vez al dia.
foreach ($vieja in @("GabysFashion_Sync", "GabysFashion_Sync_Diario")) {
    if (Get-ScheduledTask -TaskName $vieja -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $vieja -Confirm:$false
        Write-Host "Tarea anterior '$vieja' eliminada."
    }
}

if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "Tarea '$taskName' anterior eliminada."
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $lanzador + '"') `
    -WorkingDirectory $PSScriptRoot

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERDOMAIN\$env:USERNAME
$trigger.Delay = "PT3M"
# Repetir cada 2 horas, sin fin, mientras la sesion siga abierta
$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At (Get-Date) `
    -RepetitionInterval (New-TimeSpan -Hours 2)).Repetition

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Settings $settings -Description "Sincroniza RMS -> Google Sheets al encender la PC y luego cada 2 horas." | Out-Null

Write-Host ""
Write-Host "Tarea programada creada correctamente." -ForegroundColor Green
Write-Host "   Nombre     : $taskName"
Write-Host "   Disparador : al iniciar sesion (3 minutos despues)"
Write-Host "   Frecuencia : cada 2 horas mientras la PC este encendida"
Write-Host "   Lanzador   : $lanzador"
Write-Host ""
Write-Host "Verla en: Programador de tareas de Windows -> Biblioteca -> $taskName"
