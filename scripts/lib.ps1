# Shared functions for setup-superset.ps1 and setup-superset-with-plugin.ps1.
# Windows only. Requires winget (built into Windows 10 1709+ / Windows 11).
# NOTE: this script has not been run on an actual Windows machine by the author --
# it mirrors the validated Linux (lib.sh) logic step-for-step, but treat it as
# less battle-tested than the bash version. Please report anything that breaks.

$ErrorActionPreference = "Stop"

$Script:SupersetTag = "6.0.0"
$Script:NodeMajor = 20

function Write-StepLog($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-OkLog($msg)   { Write-Host "   ok: $msg" -ForegroundColor Green }
function Write-WarnLog($msg) { Write-Host "   warn: $msg" -ForegroundColor Yellow }
function Write-ErrLog($msg)  { Write-Host "   error: $msg" -ForegroundColor Red }
function Invoke-Fail($msg)   { Write-ErrLog $msg; exit 1 }

function Test-IsWindows {
  if ($PSVersionTable.PSVersion.Major -ge 6 -and -not $IsWindows) {
    Invoke-Fail "This script is for Windows. On Linux/macOS, use scripts/setup-superset.sh or scripts/setup-superset-with-plugin.sh."
  }
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-Winget {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Invoke-Fail "winget was not found. It ships with Windows 10 (1709+) and Windows 11 via 'App Installer' -- install App Installer from the Microsoft Store, then re-run this script. Alternatively, install Docker Desktop, Git, and Node.js ${Script:NodeMajor}.x manually and re-run."
  }
}

function Ensure-Git {
  Write-StepLog "Checking for git"
  if (Get-Command git -ErrorAction SilentlyContinue) {
    Write-OkLog "git found: $(git --version)"
    return
  }
  Write-WarnLog "git not found -- installing via winget"
  Assert-Winget
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Invoke-Fail "git installation failed. Install manually: https://git-scm.com/download/win, then re-run this script (open a new terminal so PATH updates)."
  }
  Write-OkLog "git installed"
}

function Ensure-Docker {
  Write-StepLog "Checking for Docker"
  $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
  if ($dockerCmd) {
    try {
      docker info | Out-Null
      Write-OkLog "Docker found and running"
      return
    } catch {
      Invoke-Fail "Docker is installed but the daemon isn't reachable. Start Docker Desktop from the Start Menu, wait for it to finish starting, then re-run this script."
    }
  }
  Write-WarnLog "Docker not found -- installing Docker Desktop via winget"
  Assert-Winget
  winget install --id Docker.DockerDesktop -e --source winget --accept-package-agreements --accept-source-agreements
  Write-WarnLog "Docker Desktop was installed. It needs to be launched manually at least once to finish setup (accept the EULA, enable WSL2 if prompted, possibly restart)."
  Write-WarnLog "Launch Docker Desktop from the Start Menu, wait until it says 'Docker Desktop is running', then re-run this script."
  exit 1
}

function Ensure-Node {
  Write-StepLog "Checking for Node.js ${Script:NodeMajor}.x"
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCmd) {
    $verOutput = node -v
    $major = [int]($verOutput.TrimStart("v").Split(".")[0])
    if ($major -ge $Script:NodeMajor) {
      Write-OkLog "Node $verOutput found"
      return
    }
    Write-WarnLog "Node $verOutput found, but ${Script:NodeMajor}.x+ is required -- installing a newer version"
  } else {
    Write-WarnLog "Node.js not found -- installing via winget"
  }
  Assert-Winget
  winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
  Write-WarnLog "Node.js was installed or updated. Open a NEW terminal window (so PATH picks up the change) and re-run this script."
  exit 1
}

function Invoke-CloneSuperset($TargetDir) {
  Write-StepLog "Getting Apache Superset $($Script:SupersetTag) source into $TargetDir"
  if (Test-Path (Join-Path $TargetDir "superset-frontend")) {
    Write-OkLog "Superset source already present at $TargetDir -- skipping clone"
    return
  }
  git clone --branch $Script:SupersetTag --depth 1 https://github.com/apache/superset.git $TargetDir
  Write-OkLog "Cloned Superset $($Script:SupersetTag)"
}

function Install-PluginIntoCheckout($RepoRoot, $FrontendDir) {
  Write-StepLog "Installing the Enhanced Calendar Heatmap plugin into the Superset checkout"

  $pluginSrc = Join-Path $RepoRoot "plugin-chart-enhanced-calendar"
  $pluginDest = Join-Path $FrontendDir "plugins\plugin-chart-enhanced-calendar"

  if (Test-Path $pluginDest) { Remove-Item -Recurse -Force $pluginDest }
  New-Item -ItemType Directory -Force -Path (Join-Path $FrontendDir "plugins") | Out-Null
  Copy-Item -Recurse -Force $pluginSrc $pluginDest
  Write-OkLog "Copied plugin source into plugins\plugin-chart-enhanced-calendar"

  node (Join-Path $RepoRoot "scripts\patch-package-json.js") (Join-Path $FrontendDir "package.json")
  Write-OkLog "Registered plugin as a workspace dependency in package.json"

  node (Join-Path $RepoRoot "scripts\patch-main-preset.js") (Join-Path $FrontendDir "src\visualizations\presets\MainPreset.js")
  Write-OkLog "Registered plugin in MainPreset.js"
}

function Build-Frontend($FrontendDir) {
  Write-StepLog "Installing frontend dependencies (this can take several minutes)"
  Push-Location $FrontendDir
  try {
    npm install --allow-remote=all --allow-git=all
    if ($LASTEXITCODE -ne 0) { Invoke-Fail "npm install failed." }
    Write-OkLog "npm install complete"

    Write-StepLog "Building the Superset frontend bundle (this can take 10-30 minutes -- go grab a coffee)"
    npm run build
    if ($LASTEXITCODE -ne 0) { Invoke-Fail "npm run build failed." }
    Write-OkLog "Frontend build complete"
  } finally {
    Pop-Location
  }
}

function Write-EnvFile($RepoRoot) {
  $envPath = Join-Path $RepoRoot ".env"
  $examplePath = Join-Path $RepoRoot ".env.example"
  if (Test-Path $envPath) {
    Write-OkLog ".env already exists -- leaving it alone"
    return
  }
  Copy-Item $examplePath $envPath
  Write-OkLog "Created .env from .env.example"
  Write-WarnLog "Edit .env to add your ANTHROPIC_API_KEY for real AI insights (optional -- without it, the AI features fall back to mock text)."
}

function Wait-Healthy($ContainerName, $TimeoutSeconds = 240) {
  Write-StepLog "Waiting for $ContainerName to become healthy (timeout ${TimeoutSeconds}s)"
  $waited = 0
  while ($waited -lt $TimeoutSeconds) {
    $status = (docker inspect --format "{{.State.Health.Status}}" $ContainerName 2>$null)
    if ($status -eq "healthy") {
      Write-OkLog "$ContainerName is healthy"
      return $true
    }
    Start-Sleep -Seconds 5
    $waited += 5
  }
  Write-ErrLog "$ContainerName did not become healthy within ${TimeoutSeconds}s."
  Write-ErrLog "Check the logs: docker compose logs $ContainerName"
  return $false
}

function Invoke-LoadSampleData($RepoRoot) {
  Write-StepLog "Loading the Superstore sample dataset into Postgres"
  $py = Get-Command python -ErrorAction SilentlyContinue
  if (-not $py) { $py = Get-Command python3 -ErrorAction SilentlyContinue }
  if (-not $py) {
    Write-WarnLog "Python not found on your machine -- skipping automatic data load."
    Write-WarnLog "Install Python 3, run 'pip install pandas sqlalchemy psycopg2-binary', then: python data\load_data.py"
    return
  }
  & $py.Source -m pip install --quiet pandas sqlalchemy psycopg2-binary
  Push-Location $RepoRoot
  try {
    & $py.Source data\load_data.py
  } finally {
    Pop-Location
  }
  Write-OkLog "Sample data loaded into the 'superstore_data' Postgres database"
}

function Write-NextSteps($Mode) {
  Write-Host "`n================================================================"
  Write-Host " Setup complete!"
  Write-Host "================================================================`n"
  Write-Host " Superset UI:   http://localhost:8088"
  Write-Host " Login:         admin / admin123`n"

  if ($Mode -eq "plugin") {
    Write-Host " AI backend health: http://localhost:8001/health`n"
    Write-Host " Sample data is loaded into the Postgres database 'superstore_data'"
    Write-Host " (table: superstore_sales), reachable from inside Superset's containers"
    Write-Host " at host 'db', port 5432.`n"
    Write-Host " To see the chart:"
    Write-Host "   1. In Superset, go to Settings > Database Connections > + Database."
    Write-Host "      Choose PostgreSQL and connect to:"
    Write-Host "        postgresql://superset:superset123@db:5432/superstore_data"
    Write-Host "   2. Go to Datasets > + Dataset, pick that database, schema 'public',"
    Write-Host "      table 'superstore_sales'."
    Write-Host "   3. Go to Charts > + Chart, pick that dataset, and choose visualization"
    Write-Host "      type `"Enhanced Calendar Heatmap`".`n"
    Write-Host " See docs\SETUP.md for the fully detailed, click-by-click version of"
    Write-Host " these steps, plus troubleshooting."
  } else {
    Write-Host " This is a vanilla Superset instance -- no plugin, no sample data, no AI"
    Write-Host " backend. Add your own database connections and datasets from the UI.`n"
    Write-Host " Want the Enhanced Calendar Heatmap plugin + AI insights + sample data"
    Write-Host " too? Run: .\scripts\setup-superset-with-plugin.ps1"
  }
  Write-Host ""
}
