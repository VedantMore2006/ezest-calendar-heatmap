# Sets up a vanilla Apache Superset instance -- no plugin, no AI backend, no sample data.
# Just Docker Desktop required. Windows only; see setup-superset.sh for Linux.
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
. (Join-Path $ScriptDir "lib.ps1")

Test-IsWindows
if (-not (Test-IsAdmin)) {
  Write-WarnLog "Not running as Administrator. If Docker Desktop needs to be installed, that step may fail -- if so, right-click PowerShell, choose 'Run as Administrator', and re-run this script."
}

Write-Host "Setting up a vanilla Apache Superset $($Script:SupersetTag) instance (no plugin, no AI backend)."

Ensure-Docker

Push-Location $RepoRoot
try {
  Write-StepLog "Starting Superset via Docker (using the stock apache/superset:$($Script:SupersetTag) image)"
  docker compose -f docker-compose.vanilla.yml up -d
  if ($LASTEXITCODE -ne 0) { Invoke-Fail "docker compose up failed." }

  if (-not (Wait-Healthy "superset_app" 240)) {
    Invoke-Fail "Superset didn't come up in time. Check: docker compose -f docker-compose.vanilla.yml logs superset"
  }

  Write-NextSteps "vanilla"
} finally {
  Pop-Location
}
