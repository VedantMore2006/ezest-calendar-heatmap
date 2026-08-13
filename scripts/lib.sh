#!/usr/bin/env bash
# Shared functions for setup-superset.sh and setup-superset-with-plugin.sh.
# Supported: Debian/Ubuntu Linux. Not yet supported: Fedora/RHEL, macOS.
set -euo pipefail

SUPERSET_TAG="6.0.0"
NODE_MAJOR="20"

# ---------- logging ----------
_c_info='\033[1;34m'; _c_ok='\033[1;32m'; _c_warn='\033[1;33m'; _c_err='\033[1;31m'; _c_reset='\033[0m'
log_step() { printf "\n${_c_info}==> %s${_c_reset}\n" "$1"; }
log_ok()   { printf "${_c_ok}   ok:${_c_reset} %s\n" "$1"; }
log_warn() { printf "${_c_warn}   warn:${_c_reset} %s\n" "$1"; }
log_err()  { printf "${_c_err}   error:${_c_reset} %s\n" "$1" >&2; }
die() { log_err "$1"; exit 1; }

# ---------- OS detection ----------
detect_os() {
  if [ "$(uname -s)" != "Linux" ]; then
    die "This script supports Debian/Ubuntu Linux only right now. For Windows, use scripts/setup-superset.ps1 or scripts/setup-superset-with-plugin.ps1."
  fi
  if [ ! -f /etc/os-release ]; then
    die "Cannot detect your Linux distribution (/etc/os-release missing). This script supports Debian/Ubuntu only."
  fi
  . /etc/os-release
  case "${ID:-}" in
    ubuntu|debian) echo "$ID" ;;
    *)
      die "Detected distro '${ID:-unknown}'. This script currently supports Debian/Ubuntu only (Fedora/RHEL support is planned but not yet implemented). Install Docker/Node/Git manually and adapt these scripts if you'd like to proceed anyway."
      ;;
  esac
}

need_sudo() {
  if [ "$(id -u)" -eq 0 ]; then
    SUDO=""
  elif command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    die "This step needs root privileges to install packages, and 'sudo' isn't available. Re-run as root, or install the missing prerequisite yourself and re-run this script."
  fi
}

# ---------- prerequisites ----------
ensure_git() {
  log_step "Checking for git"
  if command -v git >/dev/null 2>&1; then
    log_ok "git $(git --version | awk '{print $3}') found"
    return
  fi
  log_warn "git not found -- installing via apt-get"
  need_sudo
  $SUDO apt-get update -qq
  $SUDO apt-get install -y git
  command -v git >/dev/null 2>&1 || die "git installation failed. Install it manually: https://git-scm.com/download/linux"
  log_ok "git installed"
}

ensure_docker() {
  log_step "Checking for Docker"
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    if docker info >/dev/null 2>&1; then
      log_ok "Docker $(docker --version | awk '{print $3}' | tr -d ',') found and running"
      return
    fi
    log_warn "Docker is installed but the daemon isn't reachable. Trying to start it..."
    need_sudo
    $SUDO systemctl start docker 2>/dev/null || true
    if docker info >/dev/null 2>&1; then
      log_ok "Docker daemon started"
      return
    fi
    die "Docker is installed but the daemon won't start. Check 'sudo systemctl status docker' and your Docker installation."
  fi
  log_warn "Docker (or the compose plugin) not found -- installing via the official Docker convenience script"
  need_sudo
  curl -fsSL https://get.docker.com | $SUDO sh
  command -v docker >/dev/null 2>&1 || die "Docker installation failed. Install manually: https://docs.docker.com/engine/install/"
  $SUDO systemctl enable --now docker 2>/dev/null || true
  if ! docker info >/dev/null 2>&1; then
    $SUDO usermod -aG docker "$(whoami)" 2>/dev/null || true
    log_warn "Docker was installed, but your current shell session doesn't have permission to use it yet."
    log_warn "Log out and back in (or run 'newgrp docker'), then re-run this script."
    exit 1
  fi
  log_ok "Docker installed and running"
}

ensure_node() {
  log_step "Checking for Node.js ${NODE_MAJOR}.x"
  if command -v node >/dev/null 2>&1; then
    local major
    major="$(node -v | sed 's/^v//' | cut -d. -f1)"
    if [ "$major" -ge "$NODE_MAJOR" ]; then
      log_ok "Node $(node -v) found"
      return
    fi
    log_warn "Node $(node -v) found, but ${NODE_MAJOR}.x+ is required -- installing Node ${NODE_MAJOR}.x"
  else
    log_warn "Node.js not found -- installing Node ${NODE_MAJOR}.x via NodeSource"
  fi
  need_sudo
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
  command -v node >/dev/null 2>&1 || die "Node.js installation failed. Install manually: https://nodejs.org/"
  log_ok "Node $(node -v) / npm $(npm -v) installed"
}

# ---------- Superset source ----------
clone_superset() {
  local target_dir="$1"
  log_step "Getting Apache Superset ${SUPERSET_TAG} source into $target_dir"
  if [ -d "$target_dir/superset-frontend" ]; then
    log_ok "Superset source already present at $target_dir -- skipping clone"
    return
  fi
  git clone --branch "$SUPERSET_TAG" --depth 1 https://github.com/apache/superset.git "$target_dir"
  log_ok "Cloned Superset $SUPERSET_TAG"
}

# ---------- plugin registration ----------
install_plugin_into_checkout() {
  local repo_root="$1"
  local frontend_dir="$2"
  local plugin_src="$repo_root/plugin-chart-enhanced-calendar"
  local plugin_dest="$frontend_dir/plugins/plugin-chart-enhanced-calendar"

  log_step "Installing the Enhanced Calendar Heatmap plugin into the Superset checkout"

  rm -rf "$plugin_dest"
  mkdir -p "$frontend_dir/plugins"
  cp -r "$plugin_src" "$plugin_dest"
  log_ok "Copied plugin source into plugins/plugin-chart-enhanced-calendar"

  node "$repo_root/scripts/patch-package-json.js" "$frontend_dir/package.json"
  log_ok "Registered plugin as a workspace dependency in package.json"

  node "$repo_root/scripts/patch-main-preset.js" "$frontend_dir/src/visualizations/presets/MainPreset.js"
  log_ok "Registered plugin in MainPreset.js"
}

build_frontend() {
  local frontend_dir="$1"
  log_step "Installing frontend dependencies (this can take several minutes)"
  ( cd "$frontend_dir" && npm install --allow-remote=all --allow-git=all )
  log_ok "npm install complete"

  log_step "Building the Superset frontend bundle (this can take 10-30 minutes -- go grab a coffee)"
  ( cd "$frontend_dir" && npm run build )
  log_ok "Frontend build complete"
}

# ---------- env / docker ----------
write_env_file() {
  local repo_root="$1"
  if [ -f "$repo_root/.env" ]; then
    log_ok ".env already exists -- leaving it alone"
    return
  fi
  cp "$repo_root/.env.example" "$repo_root/.env"
  log_ok "Created .env from .env.example"
  log_warn "Edit .env to add your ANTHROPIC_API_KEY for real AI insights (optional -- without it, the AI features fall back to mock text)."
}

wait_for_healthy() {
  local container="$1"
  local timeout="${2:-180}"
  local waited=0
  log_step "Waiting for $container to become healthy (timeout ${timeout}s)"
  while [ "$waited" -lt "$timeout" ]; do
    local status
    status="$(docker inspect --format '{{.State.Health.Status}}' "$container" 2>/dev/null || echo "starting")"
    if [ "$status" = "healthy" ]; then
      log_ok "$container is healthy"
      return 0
    fi
    sleep 5
    waited=$((waited + 5))
  done
  log_err "$container did not become healthy within ${timeout}s."
  log_err "Check the logs: docker compose logs $container"
  return 1
}

# ---------- sample data ----------
load_sample_data() {
  local repo_root="$1"
  log_step "Loading the Superstore sample dataset into Postgres"
  if ! command -v python3 >/dev/null 2>&1; then
    log_warn "python3 not found on your machine -- skipping automatic data load."
    log_warn "Install Python 3 + 'pip install pandas sqlalchemy psycopg2-binary' and run: python3 data/load_data.py"
    return
  fi
  ( cd "$repo_root" && python3 -m pip install --quiet --user pandas sqlalchemy psycopg2-binary 2>&1 | grep -v "already satisfied" || true )
  ( cd "$repo_root" && python3 data/load_data.py )
  log_ok "Sample data loaded into the 'superstore_data' Postgres database"
}

print_next_steps() {
  local mode="$1"
  cat <<EOF

================================================================
 Setup complete!
================================================================

 Superset UI:   http://localhost:8088
 Login:         admin / admin123

EOF
  if [ "$mode" = "plugin" ]; then
    cat <<EOF
 AI backend health: http://localhost:8001/health

 Sample data is loaded into the Postgres database 'superstore_data'
 (table: superstore_sales), reachable from inside Superset's containers
 at host 'db', port 5432.

 To see the chart:
   1. In Superset, go to Settings > Database Connections > + Database.
      Choose PostgreSQL and connect to:
        postgresql://superset:superset123@db:5432/superstore_data
   2. Go to Datasets > + Dataset, pick that database, schema 'public',
      table 'superstore_sales'.
   3. Go to Charts > + Chart, pick that dataset, and choose visualization
      type "Enhanced Calendar Heatmap".

 See docs/SETUP.md for the fully detailed, click-by-click version of
 these steps, plus troubleshooting.
EOF
  else
    cat <<EOF
 This is a vanilla Superset instance -- no plugin, no sample data, no AI
 backend. Add your own database connections and datasets from the UI.

 Want the Enhanced Calendar Heatmap plugin + AI insights + sample data
 too? Run: ./scripts/setup-superset-with-plugin.sh
EOF
  fi
  echo
}
