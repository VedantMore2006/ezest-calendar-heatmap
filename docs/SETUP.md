# Setup Guide

This repo can set up two different things, depending on what you want:

| Mode | What you get | Prerequisites |
|---|---|---|
| **Vanilla Superset** | A plain Apache Superset 6.0.0 instance. No plugin, no AI backend, no sample data. | Docker only |
| **Superset + plugin** | Superset + the Enhanced Calendar Heatmap chart + the GenAI insights backend + the Superstore sample dataset loaded and ready to connect. | Docker, Git, Node.js 20+ |

Pick vanilla if you just want Superset. Pick the plugin mode if you want to see (or build on top of) the Enhanced Calendar Heatmap.

Both modes are automated by a script. **Setup can take a while** (the plugin mode's frontend build alone is 10-30 minutes) -- that's expected, not a hang. Let it run.

---

## 1. Supported platforms

- **Linux**: Debian and Ubuntu only, right now. Other distros (Fedora, Arch, etc.) aren't supported by the automated script yet -- you'd need to install Docker/Git/Node.js yourself and adapt `scripts/lib.sh`.
- **Windows**: via a native PowerShell script. This path is less battle-tested than the Linux one (the author validated the Linux scripts end-to-end; the Windows scripts mirror the same logic but haven't been run on an actual Windows machine). If something breaks, please report it.
- **macOS**: not supported by either script yet.

---

## 2. Linux (Debian / Ubuntu)

### Vanilla Superset

```bash
git clone <this-repo-url>
cd ezest-calendar-heatmap
./scripts/setup-superset.sh
```

What it does:
1. Checks for Docker; installs it (via the official Docker convenience script) if missing.
2. Starts Postgres, Redis, and Superset using the stock `apache/superset:6.0.0` image -- no build step, nothing else to install.
3. Waits for Superset to report healthy, then prints the login URL.

### Superset + the Enhanced Calendar Heatmap plugin

```bash
git clone <this-repo-url>
cd ezest-calendar-heatmap
./scripts/setup-superset-with-plugin.sh
```

What it does (in order):
1. Checks for Docker, Git, and Node.js 20+; installs any that are missing.
2. Clones `apache/superset` at tag `6.0.0` into `superset-src/` (skipped if already present).
3. Copies the plugin into `superset-src/superset-frontend/plugins/`, and registers it by patching `package.json` and `MainPreset.js` (both patches are idempotent -- safe to re-run).
4. Runs `npm install` and `npm run build` inside the Superset frontend checkout. **This is the slow step** -- 10-30 minutes depending on your machine.
5. Creates `.env` from `.env.example` if you don't already have one (add your `ANTHROPIC_API_KEY` here for real AI-generated insights; without it, the AI panel falls back to deterministic mock text, which still works fine as a demo).
6. Builds the Superset Docker image (bakes in the compiled plugin assets) and starts all services: Postgres, Redis, Superset, and the FastAPI AI backend.
7. Loads the Superstore sample CSV into a `superstore_data` Postgres database (creates the database if it doesn't exist yet; safe to re-run -- it replaces the table each time).
8. Prints next steps.

Re-running either script is safe: every step (cloning, patching, building the image, loading data) detects existing work and skips or safely repeats it.

---

## 3. Windows

Open PowerShell (regular, non-elevated is usually fine, but if an install step fails, right-click PowerShell and "Run as Administrator" and try again).

### Vanilla Superset

```powershell
git clone <this-repo-url>
cd ezest-calendar-heatmap
.\scripts\setup-superset.ps1
```

### Superset + the Enhanced Calendar Heatmap plugin

```powershell
git clone <this-repo-url>
cd ezest-calendar-heatmap
.\scripts\setup-superset-with-plugin.ps1
```

Same steps as the Linux version, using `winget` to install missing prerequisites (Git, Docker Desktop, Node.js). A few Windows-specific notes:

- **Docker Desktop needs a manual first launch.** `winget install` puts it on your machine, but Docker Desktop itself needs to be opened once from the Start Menu to accept its EULA and finish WSL2 setup (it may ask to restart). If the script tells you Docker isn't reachable after installing it, launch Docker Desktop, wait for "Docker Desktop is running," then re-run the script.
- **After installing Git or Node.js**, close and reopen your PowerShell window before re-running the script, so your PATH picks up the new tools.
- If `winget` itself isn't found, install "App Installer" from the Microsoft Store, or install Docker Desktop / Git / Node.js 20+ manually from their official sites and re-run the script (it'll detect them and skip straight past the install steps).

---

## 4. After setup: connecting the sample data (plugin mode only)

The setup script loads the Superstore CSV into Postgres, but Superset itself doesn't know about that database yet -- that part is normal, everyday Superset usage, done the same way for any dataset:

1. Open **http://localhost:8088** and log in with `admin` / `admin123`.
2. Top-right menu (gear icon) → **Database Connections** → **+ Database** (top right).
3. Choose **PostgreSQL**. In the connection form, use:
   - Host: `db`
   - Port: `5432`
   - Database name: `superstore_data`
   - Username: `superset`
   - Password: `superset123`

   (Or paste the full SQLAlchemy URI if the dialog offers a single-field option:
   `postgresql://superset:superset123@db:5432/superstore_data`)
4. Click **Connect**, then **Finish**.
5. Left nav → **Datasets** → **+ Dataset** (top right).
   - Database: the connection you just created.
   - Schema: `public`
   - Table: `superstore_sales`
   - Click **Create Dataset and Create Chart**.
6. On the "choose a visualization type" screen, search for **Enhanced Calendar Heatmap** and select it.
7. Under **Chart Options**, set your date column (`order_date`) and metric, then click **Create Chart** / **Save**.

You should now see the calendar heatmap with AI insights in the sidebar.

---

## 5. Troubleshooting

**"docker: command not found" after the script says it installed Docker (Linux)**
The install succeeded but your current shell doesn't have the updated group membership yet. Log out and back in (or run `newgrp docker`), then re-run the script.

**`ModuleNotFoundError: No module named 'psycopg2'` in Superset's logs**
This means Superset's Python venv (`/app/.venv`) doesn't have psycopg2 installed. In plugin mode this is handled by the Dockerfile; in vanilla mode it's handled by the `ensurepip` + `pip install` step baked into `docker-compose.vanilla.yml`. If you changed either file, re-run the relevant setup script, or rebuild manually: `docker compose build superset_init superset`.

**"Permission denied" installing psycopg2 into the venv**
The Superset container runs as a non-root `superset` user by default, which can't write into `/app/.venv`. Both `docker-compose.vanilla.yml` and the plugin-mode `Dockerfile` explicitly run that install step as root -- if you're editing these files, make sure that's preserved.

**`superset_app did not become healthy within 240s`**
Check the actual error: `docker compose logs superset` (or `docker compose -f docker-compose.vanilla.yml logs superset` in vanilla mode). Common causes: the `db` container isn't ready yet (rare, but re-running the script usually resolves it), or a config typo in `config/superset_config.py` / `config/superset_config_vanilla.py`.

**Blank / no AI insights in the chart**
Check `docker compose logs backend` and the browser console. The chart calls a same-origin proxy at `/ai/annotate` and `/ai/annotate-period`, implemented as a Flask blueprint in `config/superset_config.py`. If `ANTHROPIC_API_KEY` is unset in `.env`, this is expected -- you'll still see mock insights, just not real Claude-generated ones.

**`EALLOWREMOTE` or similar npm errors during `npm install`**
npm 12+ blocks remote tarballs and git dependencies by default; the scripts already pass `--allow-remote=all --allow-git=all`, which is required for Superset's frontend workspace. If you're running `npm install` manually, add those flags.

**Port already in use (8088, 8001, or 5432)**
Something else on your machine is using that port. Stop it, or edit the `ports:` mapping in `docker-compose.yml` / `docker-compose.vanilla.yml` (left side of the `:` is the host port).

**I want to start completely fresh**
```bash
docker compose down -v          # or: docker compose -f docker-compose.vanilla.yml down -v
rm -rf superset-src             # plugin mode only -- re-clones Superset next run
```
`-v` also deletes the Postgres data volume, so you'll lose any dashboards/charts you built.

---

## 6. What's actually happening under the hood

- `docker-compose.yml` / `Dockerfile` -- plugin mode. Builds a custom Superset image on top of `apache/superset:6.0.0` that bakes in the plugin's compiled frontend assets, plus a FastAPI backend service for AI annotations.
- `docker-compose.vanilla.yml` / `config/superset_config_vanilla.py` -- vanilla mode. Uses the stock `apache/superset:6.0.0` image directly, no build step.
- `scripts/lib.sh` / `scripts/lib.ps1` -- shared setup logic (prerequisite checks/installs, cloning, patching, building, waiting for health).
- `scripts/patch-package-json.js` / `scripts/patch-main-preset.js` -- small, idempotent Node scripts that register the plugin in a freshly cloned Superset checkout, so nobody has to hand-edit those files.
- `data/load_data.py` -- loads `data/superstore.csv` into a `superstore_data` Postgres database, creating that database first if it doesn't exist.
