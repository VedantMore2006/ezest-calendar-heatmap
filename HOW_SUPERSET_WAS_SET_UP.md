# How This Superset Instance Was Set Up

A walkthrough of how Superset was actually installed and wired up on this
machine, plus a command-line-only path for doing the equivalent on Windows.

---

## 1. How it was set up here (Linux, Docker)

Everything runs as Docker containers, orchestrated by `docker-compose.yml`.
There are 5 services:

| Container | Image | Role |
|---|---|---|
| `superset_db` | `postgres:15` | Superset's own **metadata** database -- stores users, dashboards, chart definitions, saved queries. Not the analytical data itself. |
| `superset_redis` | `redis:7` | Cache / async query queue. |
| `superset_init` | custom (built from `Dockerfile`) | Runs once: DB migrations + creates the admin user, then exits. |
| `superset_app` | custom (built from `Dockerfile`) | The actual Superset web app, port 8088. |
| `superset_backend` | `python:3.11-slim` | A small FastAPI service that calls Claude (Anthropic) to generate AI insights for the calendar heatmap chart. Separate from Superset itself. |

### The custom image

Superset ships an official image (`apache/superset:6.0.0`), but that image
doesn't know about our custom chart plugin. So `Dockerfile` builds on top of
it:

```dockerfile
FROM apache/superset:6.0.0
USER root
RUN apt-get update && apt-get install -y python3-pip && rm -rf /var/lib/apt/lists/*
RUN /app/.venv/bin/python -m ensurepip --upgrade && \
    /app/.venv/bin/python -m pip install --no-cache-dir psycopg2-binary
COPY superset-src/superset/static/assets /app/superset/static/assets
USER superset
```

Two things happen here worth calling out:
- **`psycopg2` gets installed as root**, into Superset's own Python virtualenv
  (`/app/.venv`) -- the stock image doesn't include a Postgres driver, and the
  non-root `superset` user the container normally runs as can't write into
  that venv itself.
- **The last `COPY`** is the actual plugin delivery mechanism. Chart plugins
  in Superset aren't loaded at runtime -- they're compiled into the frontend
  JS bundle at build time. So separately, a full Superset source checkout
  (`superset-src/`, pinned to git tag `6.0.0` to match the base image
  exactly) had the plugin copied into its `plugins/` folder, got registered
  in two files (`package.json` and `MainPreset.js`), and was built with
  `npm install && npm run build`. That build produces static JS/CSS assets,
  which is what this `COPY` line bakes into the image.

### The two Postgres databases

This is the part that trips people up: there are **two separate databases**
in the same Postgres container, serving completely different purposes.

1. **`superset`** -- Superset's own metadata store, set via
   `config/superset_config.py`:
   ```python
   SQLALCHEMY_DATABASE_URI = "postgresql+psycopg2://superset:superset123@db:5432/superset"
   ```
   This is what Superset itself reads/writes to remember dashboards, chart
   configs, users, etc. It has nothing to do with the actual business data
   being visualized.

2. **`superstore_data`** -- the analytical data being charted. This database
   was created separately (`data/load_data.py` creates it if missing), and
   the Superstore sample CSV was loaded into it as a table called
   `superstore_sales` via pandas (`df.to_sql(...)`).

   Superset doesn't know this database exists until you tell it to, through
   the UI: **Settings → Database Connections → + Database**, connecting to
   `postgresql://superset:superset123@db:5432/superstore_data` (note: host
   `db`, not `localhost` -- that's the Docker-internal network name for the
   Postgres container, resolvable only from *inside* other containers on the
   same Docker network). From there, a **Dataset** gets created pointing at
   the `superstore_sales` table, and that dataset is what charts get built
   against.

So: one DB Superset uses to run itself, a completely separate DB (in the same
Postgres instance, just a different database name) holding the actual data
being analyzed, connected the normal Superset way (UI-driven "Database" +
"Dataset" objects) once both containers are up.

### The AI backend wiring

The calendar heatmap chart's AI insights don't call Claude directly from the
browser (that would leak the API key). Instead:

1. The chart's JS fetches a same-origin path: `/ai/annotate` or
   `/ai/annotate-period`.
2. That path is handled by a Flask blueprint registered directly into
   Superset via `FLASK_APP_MUTATOR` in `config/superset_config.py` -- it's
   just Python code that runs inside the Superset app process itself.
3. That blueprint forwards the request to `http://backend:8000/...` -- the
   FastAPI service in the `superset_backend` container, reachable by its
   Docker Compose service name (`backend`) over the internal network.
4. The FastAPI service holds the `ANTHROPIC_API_KEY` (from `.env`, passed in
   via `docker-compose.yml`) and is the only thing that actually talks to
   Claude's API.

### Bringing it all up

```bash
docker compose build superset_init superset   # bakes in the plugin assets
docker compose up -d                          # starts all 5 containers
```
`superset_init` runs `superset db upgrade && superset fab create-admin ... && superset init`, then exits (this is a one-shot job, not a long-running service). `superset_app` waits on that, then serves the UI on `:8088`.

---

## 2. Doing this on Windows, command-line only

Everything above is just Docker containers, a git clone, and an npm build --
none of it needs a GUI. Docker Desktop still needs to be installed and
launched once (it's the one unavoidable non-CLI step -- there's no way around
having a running Docker daemon on Windows without it), but every step after
that is a terminal command in PowerShell.

### Prerequisites (PowerShell, via winget)

```powershell
winget install --id Docker.DockerDesktop -e
# launch Docker Desktop once from the Start Menu, wait for it to say "running"
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
# open a new terminal so PATH picks up git/node
```

### Get the Superset source and register the plugin

```powershell
git clone --branch 6.0.0 --depth 1 https://github.com/apache/superset.git superset-src
Copy-Item -Recurse plugin-chart-enhanced-calendar superset-src\superset-frontend\plugins\plugin-chart-enhanced-calendar
node scripts\patch-package-json.js superset-src\superset-frontend\package.json
node scripts\patch-main-preset.js superset-src\superset-frontend\src\visualizations\presets\MainPreset.js
```

### Build the frontend

```powershell
cd superset-src\superset-frontend
npm install --allow-remote=all --allow-git=all
npm run build
cd ..\..
```

### Build the image and start everything

```powershell
Copy-Item .env.example .env    # edit .env to add ANTHROPIC_API_KEY, optional
docker compose build superset_init superset
docker compose up -d
```

### Load the sample data

```powershell
python -m pip install pandas sqlalchemy psycopg2-binary
python data\load_data.py
```

Then connect it in the Superset UI exactly as described in section 1 above
(Database Connections → + Database → `postgresql://superset:superset123@db:5432/superstore_data`,
then Datasets → + Dataset).

Everything here is also wrapped into `scripts\setup-superset-with-plugin.ps1`
(and a lighter `scripts\setup-superset.ps1` for plain Superset with no
plugin) if a single command is preferred over typing each step -- see
`docs/SETUP.md` and `docs/MANUAL_SETUP.md` for the fuller reference.
