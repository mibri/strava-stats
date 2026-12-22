# strava-stats — notes for Claude

Personal running analytics + LLM coach over a Strava export. Single user, runs locally.

## Architecture
- `pipeline/` — Python. `python -m pipeline.build` reads `data/activities.csv` +
  `data/activities/<tracks>`, filters to **runs only**, converts to **imperial
  (miles, min/mile, feet)**, derives metrics, and writes `data/clean/`.
  - `tracks.py` parses `.fit`, `.fit.gz`, `.gpx` into a uniform record stream.
  - `metrics.py` — best efforts, mile splits, stream downsampling, Riegel.
  - `build.py` — orchestrator + run classification + aggregates.
  - `coach_context.py` — writes `coach/coach_context.md`.
  - `strava_api.py` — live sync from the Strava API in the export-compatible layout
    (appends to `activities.csv`, writes GPX w/ HR to `data/activities/`). One-time
    `--auth` flow stores tokens in gitignored `data/strava_config.json`; then
    `python -m pipeline.strava_api --build` pulls new runs and rebuilds. Stdlib-only.
    API rows lack weather + GAP columns (export-only fields) — the pipeline tolerates both.
    API base: tries Strava's new `api-v3.strava.com` (live 2027-01-04) first and falls
    back to `www.strava.com/api/v3` (works until 2027-06-01); `STRAVA_API_BASE` pins one.
- `web/` — static dashboard (vanilla JS + Plotly + Leaflet). `python web/serve.py`
  serves repo root so the page can fetch `../data/clean/*`. No build step.
  - Classic scripts sharing one global scope, loaded in order: `basemap.js` (all map
    tiles: keyless OpenFreeMap vector via MapLibre + raster fallbacks; `addBasemap(map)`)
    → `build/store.js` → `analytics.js` (pure math, `window.Analytics` /
    `module.exports`, unit-tested with `node --test`) → `insights.js` (Records tab) →
    `compare.js` (run-vs-run) → `training.js` (pure block math: plan, VDOT paces,
    projection; tested) → `block.js` (block data, paces/plan/sessions sections, block
    dialog, coach plan overlay) → `glyphs.js` (route glyphs) → `today.js` (Today tab) →
    `takeaways.js` (chart takeaways, section navs) → `palette.js` (⌘K) → `app.js` (boot,
    routing, theme, chart look, Fitness charts, runs, run sheet, map). Earlier files only
    reference later helpers at call time.
  - Tabs: today · fitness · records · runs (runs has list / calendar / map views). Hash
    routing: `#<tab>`, `#runs/calendar`, `#runs/map`, `#run/<id>`, `#compare/<a>/<b>`,
    `#pick/<id>`; old tab names are aliased. Call `openRun(id)` / `openCompare(a, b)` to
    navigate; `route()` renders.
  - **Design language: `docs/DESIGN.md`.** Ink on paper, orange only for "you", the effort
    ramp (`--e1..5`) for intensity, fixed run-type colors (`--t-*`), Archivo, no emoji.
    Charts go through `baseLayout` and the helpers next to it (`dot`, `trendLine`,
    `capGap`, `segBar`, `INK/INK2/INK3/ACC/PAPER`): one y-axis, no donuts, emphasis over
    rainbows. New charts follow the same rules.
  - Theme switches live (`setTheme`): chart colors are `let`s re-read by `readTheme()`;
    the visible tab re-renders and others are marked stale. Read theme colors at render
    time, never cache them in a `const`.
  - The training block is per-browser (`localStorage.block`); `coach/plan.json`
    (gitignored, schema in `coach/plan.example.json`) overlays race + weekly targets.
  - Feature tour + changelog: `docs/FEATURES.md`.
- `coach/` — `goal.md` (hand-edited), `coach_context.md` (generated),
  `plan.json` (written by `/coach`, read by the dashboard; gitignored),
  `conversations/` (coach memory). The `/coach` command is in `.claude/commands/`.

## Conventions
- Units are imperial everywhere user-facing. Pace = seconds/mile internally,
  formatted `m:ss`. Pace charts use a reversed, outlier-clipped axis (`paceAxis`).
- Run types: easy / long / workout / recovery / race. Names are generic ("Morning
  Run"), so classification is **data-driven** (trailing pace baseline + within-run
  surge detection) with name/description keywords as override. See `classify_runs`.
- Stream/detail files are keyed by **Activity ID**, not the track filename (they differ).
- Strava's `Activity Date` is **UTC**; the pipeline localizes each run to its GPS
  start timezone (`localize_dates`, uses `timezonefinder`) so time-of-day is correct
  even on trips. Runs without GPS fall back to the home timezone.
- The athlete trains in multiple cities (SF home + travel). `regions.py` clusters
  routes (~0.7°) and reverse-geocodes each via Nominatim (cached to
  `data/geocode_cache.json`; needs network only on first run). `core` bounds are
  percentile-trimmed for a tight default map view.
- `summary.json` carries everything the dashboard needs: `points` (one rich,
  clickable row per run incl. `ef`, `ef_gap`, `cadence`, `decoup`, and `be` = that
  run's best efforts `{label: seconds}`), `daily_miles`,
  `patterns`, `hr_zones`, `projections` (per-distance race predictions from a rolling
  power-law fitness fit — not single-effort Riegel), `fitness` (CTL/ATL/TSB/ACWR),
  `regions`, `photos`.

## Don't
- Don't add a field to one pipeline only: `summary.json` is produced by both
  `pipeline/build.py` and `web/build/summary.js` (e.g. `points[].be`).
- Don't commit anything under `data/` (private export, gitignored).
- Don't add an in-browser LLM chatbox — the coach intentionally runs via Claude Code
  on the user's subscription (no API key). An in-page chat would require the Anthropic API.
