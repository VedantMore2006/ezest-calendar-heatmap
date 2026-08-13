# Manual Setup Guide

This is the no-automation fallback. Use it if `scripts/setup-superset.sh` /
`scripts/setup-superset-with-plugin.sh` (or the `.ps1` versions) don't work for
you, or if you just want to see/control every step yourself. It walks through
exactly what those scripts do, as plain commands.

This doc is self-contained -- you shouldn't need `docs/SETUP.md` alongside it,
though the two describe the same end result.

As with the scripts: **vanilla mode** gets you plain Superset (just Docker
needed). **Plugin mode** gets you Superset + the Enhanced Calendar Heatmap +
AI backend + sample data (needs Docker, Git, and Node.js 20+ too). Pick one.

---

## 0. Install prerequisites

### Docker (both modes)

**Debian/Ubuntu:**
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
sudo usermod -aG docker "$(whoami)"
# log out and back in (or run `newgrp docker`) so the group change takes effect
docker info   # should succeed with no error
```

**Windows:** install Docker Desktop from https://www.docker.com/products/docker-desktop/, launch it from the Start Menu, and wait for "Docker Desktop is running." Docker Desktop requires WSL2, which the installer will offer to set up for you (may require a restart).

### Git (plugin mode only)

**Debian/Ubuntu:** `sudo apt-get update && sudo apt-get install -y git`
**Windows:** https://git-scm.com/download/win

### Node.js 20+ (plugin mode only)

**Debian/Ubuntu:**
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v   # should print v20.x or higher
```
**Windows:** https://nodejs.org/ (download the "20.x LTS" installer)

### Python 3 (plugin mode only, for loading the sample data)

**Debian/Ubuntu:** `sudo apt-get install -y python3 python3-pip`
**Windows:** https://www.python.org/downloads/ (check "Add python.exe to PATH" during install)

---

## 1. Vanilla Superset (no plugin)

From the repo root:

```bash
docker compose -f docker-compose.vanilla.yml up -d
```

This starts 4 containers using the stock `apache/superset:6.0.0` image (no custom build):
- `superset_db` (Postgres, metadata store)
- `superset_redis` (cache/queue)
- `superset_init` (runs DB migrations + creates the `admin` user, then exits successfully)
- `superset_app` (the Superset web UI, port 8088)

Watch it come up:
```bash
docker compose -f docker-compose.vanilla.yml ps
docker compose -f docker-compose.vanilla.yml logs -f superset
```

Wait until `superset_app` shows `healthy` in `docker ps`, or until this succeeds:
```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8088/login/
# should print 200
```

Log in at **http://localhost:8088** with `admin` / `admin123`. You're done -- this is a plain Superset instance. Add your own database connections and datasets from the UI as normal.

To stop: `docker compose -f docker-compose.vanilla.yml down` (add `-v` to also wipe the Postgres volume).

---

## 2. Superset + the Enhanced Calendar Heatmap plugin

### 2.1 Get the Superset source

Superset chart plugins have to be compiled into a Superset frontend build -- there's no runtime plugin loading. So we need an actual Superset source checkout, pinned to the exact version this repo's Docker image is based on (**6.0.0**):

```bash
git clone --branch 6.0.0 --depth 1 https://github.com/apache/superset.git superset-src
```

(If you already have `superset-src/superset-frontend` from a previous attempt, skip this -- don't re-clone.)

### 2.2 Copy the plugin in

```bash
cp -r plugin-chart-enhanced-calendar superset-src/superset-frontend/plugins/plugin-chart-enhanced-calendar
```

### 2.3 Register it as a workspace dependency

Open `superset-src/superset-frontend/package.json`. Find the `"dependencies"` block and add this line (anywhere inside it, order doesn't matter):

```json
"@superset-ui/plugin-chart-enhanced-calendar": "file:./plugins/plugin-chart-enhanced-calendar",
```

Don't forget the trailing comma if it's not the last entry.

### 2.4 Register it in MainPreset.js

Open `superset-src/superset-frontend/src/visualizations/presets/MainPreset.js`.

Find this existing import line:
```js
import CalendarChartPlugin from '@superset-ui/legacy-plugin-chart-calendar';
```
Add a new line directly after it:
```js
import EnhancedCalendarPlugin from '@superset-ui/plugin-chart-enhanced-calendar';
```

Then find this existing line (inside the array of configured plugins):
```js
new CalendarChartPlugin().configure({ key: VizType.Calendar }),
```
Add this block directly after it:
```js
new EnhancedCalendarPlugin().configure({
  key: 'enhanced_calendar',
}),
```

(This is exactly what `scripts/patch-package-json.js` and `scripts/patch-main-preset.js` automate -- if you'd rather not hand-edit, you can run those two scripts against the two files above: `node scripts/patch-package-json.js superset-src/superset-frontend/package.json` and `node scripts/patch-main-preset.js superset-src/superset-frontend/src/visualizations/presets/MainPreset.js`.)

### 2.5 Install and build the frontend

```bash
cd superset-src/superset-frontend
npm install --allow-remote=all --allow-git=all
npm run build
cd ../..
```

`npm run build` takes 10-30 minutes depending on your machine. It outputs the compiled assets to `superset-src/superset/static/assets`, which the Docker image build in the next step copies in.

### 2.6 Set up your API key (optional)

```bash
cp .env.example .env
```
Edit `.env` and set `ANTHROPIC_API_KEY` to a real key if you want live Claude-generated insights. Leave it blank/unset and the AI panels fall back to deterministic mock text -- still fully demoable, just not real AI output.

### 2.7 Build the Docker image and start everything

```bash
docker compose build superset_init superset
docker compose up -d
```

This starts 5 containers: `superset_db`, `superset_redis`, `superset_init`, `superset_app`, and `superset_backend` (the FastAPI service that calls Claude).

Watch it come up:
```bash
docker compose ps
docker compose logs -f superset
```

Wait for `superset_app` to show `healthy`, then confirm:
```bash
curl -s http://localhost:8088/login/ -o /dev/null -w "%{http_code}\n"   # 200
curl -s http://localhost:8001/health                                    # {"status":"ok"}
```

### 2.8 Load the sample data

```bash
python3 -m pip install --user pandas sqlalchemy psycopg2-binary
python3 data/load_data.py
```

This creates a `superstore_data` Postgres database (if it doesn't already exist) and loads `data/superstore.csv` into a `superstore_sales` table.

If you'd rather do this by hand instead of running the script:
```bash
docker exec superset_db psql -U superset -d postgres -c "CREATE DATABASE superstore_data;"
```
Then load the CSV into it however you like (the script uses pandas + SQLAlchemy; you could equally use `psql \copy` after creating the table yourself).

---

## 3. Connect the sample data in Superset (plugin mode)

This part is normal Superset usage -- the same steps for any dataset, done through the UI, not something a script can skip:

1. Open **http://localhost:8088**, log in as `admin` / `admin123`.
2. Gear icon (top right) → **Database Connections** → **+ Database**.
3. Choose **PostgreSQL**, and connect with:
   - Host: `db`
   - Port: `5432`
   - Database name: `superstore_data`
   - Username: `superset`
   - Password: `superset123`

   (Or as a single URI: `postgresql://superset:superset123@db:5432/superstore_data`)
4. **Connect**, then **Finish**.
5. Left nav → **Datasets** → **+ Dataset**.
   - Database: the one you just created.
   - Schema: `public`
   - Table: `superstore_sales`
   - **Create Dataset and Create Chart**.
6. On the visualization-type picker, search for and select **Enhanced Calendar Heatmap**.
7. Set the time column (`order_date`) and a metric under **Chart Options**, then **Create Chart** / **Save**.

You should now see the calendar heatmap with the AI insights sidebar.

---

## 4. Troubleshooting

**`ModuleNotFoundError: No module named 'psycopg2'`**
Superset's Python venv (`/app/.venv`) doesn't have psycopg2. In plugin mode, this is handled by the `Dockerfile` (`RUN /app/.venv/bin/python -m ensurepip --upgrade && /app/.venv/bin/python -m pip install psycopg2-binary`, run as root before switching to the `superset` user). If you're troubleshooting the vanilla compose file instead, the same two commands need to run as root inside the container before `superset` starts -- see `docker-compose.vanilla.yml` for the exact working incantation (it also needs `ensurepip` first, since the base image's venv has no pip preinstalled, and needs to run as `user: root` since the default `superset` user can't write into the venv).

**`superset_app` never becomes healthy**
`docker compose logs superset` (or `-f docker-compose.vanilla.yml logs superset`) will show the real error. Most often it's the psycopg2 issue above, or `db` not being ready yet (rare -- restarting the `superset` container after `db` is up usually fixes it: `docker compose restart superset`).

**`EALLOWREMOTE` or similar during `npm install`**
npm 12+ blocks remote tarball/git dependencies by default, which Superset's frontend workspace needs. Always pass `--allow-remote=all --allow-git=all`.

**Blank / no AI insights in the chart**
Check `docker compose logs backend`. The chart calls a same-origin proxy at `/ai/annotate` and `/ai/annotate-period`, defined as a Flask blueprint in `config/superset_config.py`, which forwards to the FastAPI backend on `http://backend:8000`. If `ANTHROPIC_API_KEY` is unset, mock text is expected, not an error.

**Port already in use (8088 / 8001 / 5432)**
Something else on your machine is bound to that port. Stop it, or change the host-side port in `docker-compose.yml` / `docker-compose.vanilla.yml` (the left side of each `"host:container"` mapping under `ports:`).

**Starting completely over**
```bash
docker compose down -v            # or: docker compose -f docker-compose.vanilla.yml down -v
rm -rf superset-src               # plugin mode only
```
