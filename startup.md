# Startup Guide — Superset Calendar Heatmap + GenAI Backend

Quick reference for starting the project, opening the right URLs, and watching logs.

> **First time setting this up on a new machine?** Use `docs/SETUP.md` and
> `scripts/setup-superset-with-plugin.sh` (or `.ps1` on Windows) instead of doing
> the steps below by hand — they automate everything in this file's "First-time
> build" section plus prerequisite installs, plugin registration, and sample data
> loading. This file remains the day-to-day reference once you're set up.

---

## 1. Services overview

| Service          | Container        | Purpose                                                        | Host port |
|------------------|------------------|----------------------------------------------------------------|-----------|
| Superset web UI  | `superset_app`   | Apache Superset (frontend + backend API)                       | `8088`    |
| Init            | `superset_init`  | Runs DB migrations + creates admin user on first boot          | —         |
| Postgres        | `superset_db`    | Superset metadata database (`superset` / `superset` / `superset123`) | `5432` |
| Redis           | `superset_redis` | Cache / queue                                                  | `6379`    |
| GenAI backend   | `superset_backend` | FastAPI that calls Claude (Anthropic) to annotate anomaly days | `8001`    |

> Note: the GenAI backend is exposed on host port **8001** (not 8000) because
> port `8000` is already used by the unrelated `~/Browni_Score/backend` service.

---

## 2. Environment / secrets

Create `.env` in the project root (already exists on this machine):

```bash
ANTHROPIC_API_KEY=sk-ant-your-key-here
```

- `.env` is git-ignored — never commit the key.
- If the key is empty, the backend falls back to **mock annotations** (still demoable).

---

## 3. First-time build (only needed once, or after frontend changes)

```bash
cd ~/ezest-calendar-heatmap/superset-src/superset-frontend

# 1) Install JS deps (npm 12 blocks remote tarballs — flags are required)
npm install --allow-remote=all --allow-git=all

# 2) Build the frontend bundle (outputs to ../superset/static/assets)
npm run build

# 3) Rebuild the Superset image so it bakes in the new assets
cd ~/ezest-calendar-heatmap
docker compose build superset
```

---

## 4. Starting everything

```bash
cd ~/ezest-calendar-heatmap
docker compose up -d
```

Wait for health checks to clear:

```bash
docker compose ps
```

Expected: `superset_app`, `superset_backend`, `superset_db`, `superset_redis`,
`superset_init` all `Up` / `healthy`.

---

## 5. URLs

| What                           | URL                                                        |
|--------------------------------|------------------------------------------------------------|
| **Superset UI (login page)**   | http://localhost:8088                                      |
| Existing chart (slice 2)       | http://localhost:8088/explore/?form_data_key=K6b9M7OUEQk&slice_id=2 |
| GenAI backend health          | http://localhost:8001/health                                |
| GenAI annotate (direct test)  | `POST http://localhost:8001/annotate`                      |
| GenAI via Superset proxy      | `POST http://localhost:8088/ai/annotate` (same origin — used by the chart) |

> Always access Superset via `localhost:8088`. Do **not** use the container's
> internal IP (e.g. `172.x.x.x:8088`) — it is unreachable from the host browser.

### Superset login

```
Username: admin
Password: admin123
```

### Test the GenAI backend

```bash
curl -s http://localhost:8001/health
# {"status":"ok"}

curl -s -X POST http://localhost:8001/annotate \
  -H "Content-Type: application/json" \
  -d '{"date":"2017-11-24","value":8500.0,"metric_mode":"sales","category_breakdown":{"Technology":5000,"Furniture":2500,"Office Supplies":1000},"all_values":[500,600,700,8500,400]}'
# {"annotation":"..."}  -> real Claude text if ANTHROPIC_API_KEY set, else mock
```

---

## 6. Logs

| What to watch                                  | Command                              |
|------------------------------------------------|--------------------------------------|
| GenAI backend (annotate requests + Claude calls) | `docker compose logs -f backend`   |
| Superset app (HTTP requests, chart/data API)  | `docker compose logs -f superset`    |
| DB migrations / admin creation                | `docker compose logs -f superset_init` |
| Postgres                                      | `docker compose logs -f db`          |
| Redis                                         | `docker compose logs -f redis`       |
| All services at once                          | `docker compose logs -f`             |

Backend log lines that show LLM usage:

```
ANNOTATE date=2017-11-24 value=8500.00 => calling Claude API (anthropic)
HTTP Request: POST https://api.anthropic.com/v1/messages "HTTP/1.1 200 OK"
ANNOTATE date=2017-11-24 => Claude HTTP 200
```

---

## 7. Rebuilding after you change plugin code

The chart plugin lives in:
`~/ezest-calendar-heatmap/superset-src/superset-frontend/plugins/plugin-chart-enhanced-calendar/src/`

After editing it:

```bash
cd ~/ezest-calendar-heatmap/superset-src/superset-frontend
npm run build
cd ~/ezest-calendar-heatmap
docker compose build superset && docker compose up -d superset
```

Then hard-refresh the browser: **Ctrl+Shift+R**.

- If you changed the GenAI backend (`backend/main.py`), it hot-reloads
  automatically (uvicorn `--reload` + bind mount) — no rebuild needed.
- If you changed `config/superset_config.py` (e.g. the `/ai/annotate` proxy),
  restart Superset: `docker compose restart superset`.

---

## 8. Stopping everything

```bash
cd ~/ezest-calendar-heatmap
docker compose down
```

To also delete the Postgres data volume (fresh DB):

```bash
docker compose down -v
```

---

## 9. Common issues

- **`ModuleNotFoundError: No module named 'psycopg2'`** — the Dockerfile installs
  it into Superset's venv (`/app/.venv`). If you changed the Dockerfile, rebuild:
  `docker compose build superset_init superset`.
- **`EALLOWREMOTE` on npm install** — use the `--allow-remote=all --allow-git=all` flags.
- **Blank / no AI insights** — check `docker compose logs -f superset_app` and the
  "🤖 AI Insights" panel error banner. The chart calls the same-origin proxy at
  `/ai/annotate`.
- **Port 8000 already in use** — that's the unrelated Browni_Score service; the
  GenAI backend intentionally uses port 8001.