#!/usr/bin/env bash
# Sets up Apache Superset + the Enhanced Calendar Heatmap plugin + the GenAI backend +
# the Superstore sample dataset. Needs Docker, Git, and Node.js (all auto-installed if
# missing). Debian/Ubuntu Linux only for now; see setup-superset-with-plugin.ps1 for Windows.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=./lib.sh
source "$SCRIPT_DIR/lib.sh"

SUPERSET_SRC_DIR="${SUPERSET_SRC_DIR:-$REPO_ROOT/superset-src}"

echo "Setting up Apache Superset ${SUPERSET_TAG} + the Enhanced Calendar Heatmap plugin + AI backend."
echo "This does more than the vanilla setup and will take longer (frontend build alone can take 10-30 minutes)."

detect_os
ensure_git
ensure_docker
ensure_node

clone_superset "$SUPERSET_SRC_DIR"
install_plugin_into_checkout "$REPO_ROOT" "$SUPERSET_SRC_DIR/superset-frontend"
build_frontend "$SUPERSET_SRC_DIR/superset-frontend"

write_env_file "$REPO_ROOT"

cd "$REPO_ROOT"
log_step "Building the Superset Docker image (bakes in the plugin's compiled assets)"
docker compose build superset_init superset

log_step "Starting all services (Superset, Postgres, Redis, AI backend)"
docker compose up -d

wait_for_healthy superset_app 240 || die "Superset didn't come up in time. Check: docker compose logs superset"

load_sample_data "$REPO_ROOT"

print_next_steps plugin
