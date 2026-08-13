# Sets up Apache Superset + the Enhanced Calendar Heatmap plugin + the GenAI backend +
# the Superstore sample dataset. Needs Docker Desktop, Git, and Node.js (auto-installed
# via winget if missing). Windows only; see setup-superset-with-plugin.sh for Linux.
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
. (Join-Path $ScriptDir "lib.ps1")

Test-IsWindows
if (-not (Test-IsAdmin)) {
  Write-WarnLog "Not running as Administrator. If Docker Desktop needs to be installed, that step may fail -- if so, right-click PowerShell, choose 'Run as Administrator', and re-run this script."
}

$SupersetSrcDir = Join-Path $RepoRoot "superset-src"

Write-Host "Setting up Apache Superset $($Script:SupersetTag) + the Enhanced Calendar Heatmap plugin + AI backend."
Write-Host "This does more than the vanilla setup and will take longer (frontend build alone can take 10-30 minutes)."

Ensure-Git
Ensure-Docker
Ensure-Node

Invoke-CloneSuperset $SupersetSrcDir
Install-PluginIntoCheckout $RepoRoot (Join-Path $SupersetSrcDir "superset-frontend")
Build-Frontend (Join-Path $SupersetSrcDir "superset-frontend")

Write-EnvFile $RepoRoot

Push-Location $RepoRoot
try {
  Write-StepLog "Building the Superset Docker image (bakes in the plugin's compiled assets)"
  docker compose build superset_init superset
  if ($LASTEXITCODE -ne 0) { Invoke-Fail "docker compose build failed." }

  Write-StepLog "Starting all services (Superset, Postgres, Redis, AI backend)"
  docker compose up -d
  if ($LASTEXITCODE -ne 0) { Invoke-Fail "docker compose up failed." }

  if (-not (Wait-Healthy "superset_app" 240)) {
    Invoke-Fail "Superset didn't come up in time. Check: docker compose logs superset"
  }

  Invoke-LoadSampleData $RepoRoot

  Write-NextSteps "plugin"
} finally {
  Pop-Location
}
