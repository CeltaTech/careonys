# La restauración semanal de los respaldos reales.
#
# QUÉ HACE. Cada semana restaura el último respaldo real de cada Prestadora en una base aparte,
# construida desde cero con las migraciones, y la revisa: las mismas filas que el respaldo, ninguna
# referencia rota y la protección por fila encendida en toda tabla. Es la misma restauración que
# corre a mano `backend/scripts/restaurar_respaldo.mjs`, sin `--generar`.
#
# POR QUÉ EN ESTA MÁQUINA Y NO EN GITHUB. Para abrir el respaldo de una Prestadora hace falta la
# clave de esa Prestadora, que la base entrega sólo a la cuenta de la copia de respaldo de esa misma
# Prestadora. Entrar con esas cuentas lo sabe sólo el entorno del backend. Ese entorno no se copia a
# GitHub ni se guarda en ningún archivo: `railway run` lo trae del servidor en el momento y lo
# entrega sólo a este proceso. La base aparte la levanta Docker, que el servidor del backend no
# tiene y esta máquina sí. La prueba con datos de prueba sigue corriendo cada lunes en GitHub
# (`.github/workflows/restauracion-semanal.yml`).
#
# DOCKER. Si Docker estaba cerrado, lo abre y lo vuelve a cerrar al terminar, salga bien o mal. Si
# ya estaba abierto, alguien lo está usando y lo deja como estaba.
#
# LA CONSTANCIA. Cada corrida deja su constancia —fecha, respaldos usados, resultado y cantidades,
# sin ningún dato de nadie— y el registro de la corrida en
# %LOCALAPPDATA%\Careonys\restauraciones\. Si el resultado no es `bien`, avisa en la pantalla.
#
# CÓMO SE INSTALA. Una sola vez, en una ventana de PowerShell:
#   powershell -ExecutionPolicy Bypass -File scripts\restauracion_semanal_real.ps1 -Instalar
# Queda como tarea programada de Windows, los lunes a las 10:00. Si la máquina estaba apagada a esa
# hora, corre apenas se enciende. Necesita la sesión de Railway abierta en esta máquina
# (`railway login`) y el backend enlazado (`railway link`).
param([switch]$Instalar)

$ErrorActionPreference = 'Stop'
$nombreDeLaTarea = 'Careonys - restauracion semanal de los respaldos reales'
$raiz = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $raiz 'backend'
$carpeta = Join-Path $env:LOCALAPPDATA 'Careonys\restauraciones'
$docker = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'

if ($Instalar) {
  $accion = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
  $cuando = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At '10:00'
  $como = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $nombreDeLaTarea -Action $accion -Trigger $cuando -Settings $como -Force | Out-Null
  Write-Output "Tarea instalada: $nombreDeLaTarea"
  exit 0
}

# Los programas de afuera corren por cmd: en PowerShell 5.1, redirigir lo que un programa escribe
# como error lo convierte en una excepción que corta el script aunque el programa salga bien.
function Test-Docker {
  cmd /c 'docker info >nul 2>&1'
  return $LASTEXITCODE -eq 0
}

function Show-Aviso([string]$texto) {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($texto, 'Careonys', 'OK', 'Warning') | Out-Null
}

New-Item -ItemType Directory -Force $carpeta | Out-Null
$sello = Get-Date -Format 'yyyy-MM-dd_HH-mm'
$constancia = Join-Path $carpeta "constancia_$sello.json"
$registro = Join-Path $carpeta "registro_$sello.txt"
$estabaAbierto = Test-Docker
$salida = 1

try {
  if (-not $estabaAbierto) {
    Start-Process $docker
    $espera = 0
    while (-not (Test-Docker)) {
      if ($espera -ge 300) { throw 'Docker no respondió en cinco minutos.' }
      Start-Sleep -Seconds 5
      $espera += 5
    }
  }
  Push-Location $backend
  try {
    cmd /c "railway run node scripts/restaurar_respaldo.mjs --constancia `"$constancia`" > `"$registro`" 2>&1"
    $salida = $LASTEXITCODE
  } finally {
    Pop-Location
  }
} catch {
  Add-Content -Path $registro -Value $_.Exception.Message
  $salida = 1
} finally {
  if (-not $estabaAbierto) {
    Get-Process 'Docker Desktop', 'com.docker.backend' -ErrorAction SilentlyContinue | Stop-Process -Force
  }
}

if ($salida -ne 0) {
  Show-Aviso "La restauración semanal de los respaldos reales no salió bien. Revise el registro en $registro."
}
exit $salida
