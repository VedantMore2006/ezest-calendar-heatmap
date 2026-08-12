# @superset-ui/plugin-chart-enhanced-calendar

Enhanced Calendar Heatmap chart plugin for Apache Superset with:

- **Sales mode** — blue sequential gradient
- **Profit mode** — diverging red (loss) / green (gain) scale
- **Drill-down** — click any day to see the per-category breakdown (Furniture / Technology / Office Supplies)
- **AI annotations** — top-5 anomaly days auto-explained via a GenAI backend (Claude/Anthropic or a mock fallback)
- **Selected-day AI insight** — click a day to get an on-demand business explanation
- **SVG export** button

This directory is the self-contained plugin source. It is a drop-in for
`superset-frontend/plugins/plugin-chart-enhanced-calendar` in any Superset 6.x checkout.

---

## Prerequisites

- A locally built (or cloneable) Apache Superset **6.x** frontend workspace
  (`superset-frontend/`)
- Superset's webpack config aliases `@superset-ui/*` packages to their `src/`
  if they are listed as `file:` dependencies in `superset-frontend/package.json`

---

## Installation (into your own Superset)

Set your current working directory to `superset-frontend`:

```bash
cd <your superset>/superset-frontend
```

### 1. Copy the plugin into the workspace

```bash
cp -r <this repo>/plugin-chart-enhanced-calendar plugins/plugin-chart-enhanced-calendar
```

### 2. Register it as a workspace dependency

Add to `dependencies` in `superset-frontend/package.json` (alphabetical, next to
the other `@superset-ui/plugin-chart-*` entries):

```json
"@superset-ui/plugin-chart-enhanced-calendar": "file:./plugins/plugin-chart-enhanced-calendar",
```

### 3. Install, then build

```bash
npm install --allow-remote=all --allow-git=all   # the allow flags are required on npm >= 12
npm run build
```

### 4. Register the plugin in MainPreset

Edit `src/visualizations/presets/MainPreset.js`:

- **Import** (next to the existing `CalendarChartPlugin` import):

```js
import EnhancedCalendarPlugin from '@superset-ui/plugin-chart-enhanced-calendar';
```

- **Instantiate** (next to `new CalendarChartPlugin().configure(...)`):

```js
new EnhancedCalendarPlugin().configure({ key: 'enhanced_calendar' }),
```

### 5. Restart / rebuild Superset

Rebuild the Superset image (or `npm run build` for a dev server), restart, and
hard-refresh the browser. The chart appears in the Create Chart gallery as
**"Enhanced Calendar Heatmap"**.

---

## Wiring the GenAI annotations backend

The plugin calls a single proxy endpoint, `/ai/annotate`, which must exist on
the **same origin** as the Superset UI. The reference implementation lives in
this repo's `backend/` (FastAPI) and is exposed through a Flask blueprint in
`config/superset_config.py`. Without it, the plugin degrades gracefully
(no AI tooltips, no error screen).

FastAPI backend endpoints:
- `POST /annotate` — accepts `{date, value, metric_mode, category_breakdown, all_values}`,
  returns `{annotation}`. Uses `ANTHROPIC_API_KEY`; falls back to a mock
  annotation if the key is absent or the call fails.
- `GET /health` — liveness check.

### If you run your own backend

Point the proxy at it instead. The plugin fetch is relative (`fetch('/ai/annotate')`),
so it always goes to whatever host serves the Superset page.

---

## Controls (Chart Options panel)

| Control               | Purpose                                           |
|-----------------------|---------------------------------------------------|
| **Metric**            | `sales` (sequential blue) or `profit` (red/green) |
| **Show AI annotations** | Draw ▲▼ markers on top-5 anomaly days (+ AI text) |
| Linear color scheme, cell size, padding, radius, steps, number format, legend, values | Standard calendar styling |

---

## Development

This plugin is developed and built inside a Superset workspace
(`superset-src/superset-frontend/plugins/plugin-chart-enhanced-calendar`).
This directory is the distributable mirror — after changing source in
`superset-src`, keep them in sync:

```bash
SRC=superset-src/superset-frontend/plugins/plugin-chart-enhanced-calendar
cp $SRC/src/index.js $SRC/src/buildQuery.js $SRC/src/transformProps.js \
   $SRC/src/EnhancedCalendar.jsx $SRC/src/controlPanel.ts plugin-chart-enhanced-calendar/src/
```

Then `npm run build` inside the Superset workspace and rebuild the Superset
image as usual.