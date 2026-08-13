#!/usr/bin/env bash
# Sets up a vanilla Apache Superset instance -- no plugin, no AI backend, no sample data.
# Just Docker required. Debian/Ubuntu Linux only for now; see setup-superset.ps1 for Windows.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=./lib.sh
source "$SCRIPT_DIR/lib.sh"

echo "Setting up a vanilla Apache Superset ${SUPERSET_TAG} instance (no plugin, no AI backend)."

detect_os
ensure_docker

cd "$REPO_ROOT"
log_step "Starting Superset via Docker (using the stock apache/superset:${SUPERSET_TAG} image)"
docker compose -f docker-compose.vanilla.yml up -d

wait_for_healthy superset_app 240 || die "Superset didn't come up in time. Check: docker compose -f docker-compose.vanilla.yml logs superset"

print_next_steps vanilla
