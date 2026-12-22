# Dashboard feature guide

What each part of the dashboard shows and where the numbers come from. The
[changelog](#changelog) at the bottom lists what changed and when.

The dashboard has four tabs, each answering one question. Press <kbd>1</kbd>–<kbd>4</kbd>
to switch, <kbd>m</kbd> for the map, <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd> (or <kbd>/</kbd>) to search, or
<kbd>?</kbd> for every shortcut. The look and the chart rules are written down in
[`docs/DESIGN.md`](DESIGN.md).

| Tab | The question | What's on it |
|---|---|---|
| **Today** | Where am I in my block, what's this week, how am I doing? | The race masthead and countdown, the season profile, goal / predicted / fitness / load, this week day by day, recent runs, training paces, the plan week by week, key sessions, easy-day discipline |
| **Fitness** | Am I getting fitter, faster, more efficient? | Five sections (volume & load, efficiency, speed, form & conditions, habits) over a chosen timeframe, each chart with a takeaway; race predictions and the pace curve |
| **Records** | What are my bests, streaks and years? | Career figures, bests at every distance, streaks, PR timeline, superlatives, distance and pace distributions, year over year, year in review, month by month |
| **Runs** | Find a run. | Three lenses: **List** (sortable, filterable, with route glyphs and compare), **Calendar** (every day you ran) and **Map** (every route and the map tools) |

---

## Today

Today is one page built around your training block. Without a block it shows this week,
recent runs, weekly mileage and an invitation to plan one.

- **Masthead.** The race name set large, the distance, date and goal pace, a condensed
  countdown, the week and phase, and a sync dot: green when your data is current, amber or
  red when it stops days before today (the tooltip has the sync command).
- **The season.** The whole block drawn like a race-course elevation profile: the plan as a
  gray silhouette, what you've run filled in orange up to today with a "You" marker, the
  phases as an effort-ramp band along the baseline, the race marked at the finish. One line
  above it says how last week went against the plan and when the peak and taper come.
- **Figures.** Goal; predicted time with its 8-week trend; fitness with its 4-week change
  and form; load. (Without a block: this week, the last 30 days, fitness, load.)
- **This week.** A Monday–Sunday strip of ruled columns: each run with its route glyph,
  distance and type (click to open), planned sessions from a coach plan in the days ahead
  (struck through if a day passed without a run), today marked in orange, and a meter
  toward the week's target.
- **Recent runs.** Your last six, each with its route glyph.

### The training block

A training block is a goal race plus the weeks leading to it. Set one up from Today (Edit, or
the palette): race name, distance (5K, 10K, 10 mile, half,
marathon), date and an optional goal time. The block start, starting and peak weekly
mileage and an easy-HR ceiling default from your data and can be changed. The block is
saved in this browser. With the sample (`?sample=1`) a demo block is made up so every card
has something to show.

- **Plan.** Weekly targets ramp from your recent average to the peak at no more than 10%
  a week, with a cutback (80%) every fourth week, two weeks at peak, then a taper (one
  week for 5K to half, two for the marathon) and race week. Phases are Base, Build, Peak,
  Taper and Race. Long runs scale with the week up to a cap for the distance.
- **Readiness.** Goal; predicted time today (from the pipeline's fitness model for
  standard distances, otherwise VDOT from your best recent effort within 4× the distance)
  with its 8-week trend and the gap to goal; fitness with its 4-week change and form;
  load (ACWR) with the week-over-week ramp.
- **Training paces.** Jack Daniels' VDOT paces (easy range, marathon, threshold, interval,
  repetition) for your current fitness and for the fitness your goal implies, plus race
  equivalents from 5K to marathon.
- **The plan week by week** (with progress bars and on-target marks),
  **key sessions** (workouts, long runs and races in the block) and **easy days easy**: the
  share of easy runs whose average HR stayed under your ceiling, with a scatter.

### Coach plan (local mode)

If `coach/plan.json` exists (gitignored; template in `coach/plan.example.json`), the
dashboard reads it. Its `race` is used when you haven't set a block in the browser. Its
`weeks` (by Monday) override the generated targets and add a note per week and a short
line per planned day. Notes show under This week and in the plan table; planned days show
in their calendar cells, struck through if the day passed without a run. `/coach` knows
the format and writes it when you ask for a plan.

## Fitness

- **Sections.** Volume & load, Efficiency, Speed, Form & conditions, Habits. The timeframe
  and a section nav stay pinned under the header; the nav highlights where you are.
- **Takeaways.** Every chart has one line computed from the same timeframe. "Lately" vs.
  "earlier" compares the last few runs in view with the first few. Aerobic efficiency is
  translated into easy pace at your typical easy heart rate, then vs. now. The heat
  takeaway fits easy pace against temperature to give a cost per 10°F. Race times say
  whether the prediction is on track for your block's goal.
- **Race times** draws your best (ink), today's prediction (orange) and your block's goal
  (dashed) when the distance matches.
- **Pace by run type** is small multiples: one panel per type on a shared pace axis.
- **Pace curve** (moved from Records): the fastest pace you've held at every distance,
  last 90 days in orange over all-time in ink.

## Records

Three sections with a pinned nav: **Bests** (career figures and one sentence of
perspective, the fastest time at every distance as a table, streaks), **Moments** (PR
timeline, superlatives, how far and how fast you run) and **Years** (below).

Everything on this tab is calculated in the browser from `summary.points` and the runs
table. None of it needs a pipeline change.

- **Trophy case.** Your fastest time at every best-effort distance from 400 m to the
  marathon, found in the fastest stretch of any run (the same "best efforts" as the run
  detail). Each card also shows the current year's best, or ★ if the all-time record was
  set this year.
- **Streaks.** The current and longest runs of consecutive days, and of consecutive weeks
  with at least one run. Also the longest break and the share of days with a run. A
  streak counts as current if your last run was today or yesterday (for weeks: this week
  or last week).
- **Pace curve.** For each distance, the fastest pace you've held for that distance.
  You can overlay all-time, the last 365 days, the last 90 days, and each calendar year.
  A flat curve means you hold pace well as the distance grows. The gap between the
  "all-time" and "last 90 days" lines shows how far you are from your best shape at each
  distance.
- **PR moments.** Every time a best was lowered, by distance. Bigger stars mean bigger
  improvements. Hover a star to see the old and new times.
- **Superlatives.** Longest run, longest time on feet, most climbing, fastest run of at
  least 5 and at least 10 miles, hardest effort, hottest, coldest, earliest and latest
  start, biggest week and biggest month. The earliest start ignores runs that start
  before 3 am, so a midnight run doesn't count as your earliest.
- **Distance mix.** A histogram of run distances, stacked by run type.
- **Pace vs. distance.** Every run by how far and how fast, colored and shaped by type.

### Years

- **Year over year.** A running total for each calendar year on one shared Jan–Dec axis,
  so you can see whether you're ahead of last year. Switch between miles, hours, climb
  and runs. The headline gives this year's total, the difference from last year at the
  same date, and a straight-line projection to Dec 31. Your first year starts at your
  first run, not on Jan 1.
- **Year in review.** Pick any year to see its totals with changes from the year before.
  For the current year, it's compared with last year up to the same calendar day, so a
  partial year isn't measured against a full one. It also includes a short written
  summary (miles in marathons, favorite day and hour, biggest month, longest run, bests
  set that year), the run-type mix, monthly miles against the previous year, and a
  day-of-week × start-hour heatmap of when you ran.
- **Month by month.** A heatmap with one row per year and one column per month, labeled
  with miles. Months before your first run or after today are left blank rather than
  shown as zero.

## Runs

Three lenses on the same runs, each with its own URL: **List** (`#runs`), **Calendar**
(`#runs/calendar`) and **Map** (`#runs/map`, or press <kbd>m</kbd>).

### List

- Every row starts with the run's **route glyph**, its route drawn small with a dot in the
  run-type color where it started. Hover a row and the glyph traces itself.
- Filter by text (name, notes, or date such as `2025-06`), run type and year. Click a
  column header to sort. An arrow shows the sort column and direction.
- A **Total** row gives the distance, moving time, average pace and time-weighted
  average HR of whatever rows are currently shown. For example, filter to 2025 long runs
  to see those totals.
- **⇄ Compare** turns on selection checkboxes. Pick two runs and a bar appears at the
  bottom with a "Compare →" button.

### Calendar

- **Training calendar.** One grid per year, GitHub style. The **Miles / Time / Climb /
  Effort** buttons change what the shading measures. Colors are scaled to your 98th
  percentile day, so one very long day doesn't make every other day look pale. Click a
  day to open its run.

### Map

Everything from the old Map tab, full-width: every GPS route, the region picker, photo pins,
repeated segments, and the draw-a-segment tool.

- **Map style:** Clean (OpenFreeMap vector tiles, no API key), Streets (OpenStreetMap) or
  Satellite (Esri imagery). The choice applies to every map and is remembered. If vector
  tiles can't load (no WebGL, blocked) the map falls back to Esri gray canvas tiles, then
  OpenStreetMap. Code: `web/basemap.js`.

## Run detail

Opens from any chart dot, table row, calendar day, trophy, photo or search result, as a
sheet that slides in from the right.

- **The bar on top** stays put while you scroll: **‹ ›** (or <kbd>←</kbd> <kbd>→</kbd>) steps
  through your runs in date order, "48 of 50" says where you are, then Compare and close.
- **Cover photo.** A run with photos opens on the first one, the name and date set over it,
  the rest in a filmstrip below. (Photos live with their run; there's no random strip.)
- **Header and stats.** Name, type, weekday, date and start time, the description as prose;
  four primary numbers (distance, moving time, pace, avg HR) and a secondary line (GAP,
  cadence, climb, max HR, effort, temperature, elapsed time when it differs).
- **Context badges** say how the run ranks. For example: "3rd longest run ever", "Most
  climbing ever", "All-time best 5k, 10k", "2026's best Half", or "Faster than 85% of
  similar easy runs". Similar means the same type and within ±50% of the distance.
- **Time in heart-rate zones** comes from the HR stream, using the same zones as the
  Progression chart. Gaps over 30 s (pauses) are capped so they don't inflate a zone.
- **Route coloring.** Color the route by:
  - **Pace**, relative to this run's median. Orange is faster, blue is slower, gray is
    about median.
  - **Heart rate**, in zone colors.
  - **Grade**, in the same colors as the terrain bar: blue is downhill, orange is uphill.
    Steep means 8% or more.

  Coloring uses the full-resolution trajectory (`traj`). Grade uses elevation resampled
  onto that trajectory and measured over about 50 m.
- **Hover sync.** Hovering the pace, HR or elevation chart moves a marker to that point
  on the map.
- **⇄ Compare with…** (or <kbd>c</kbd>) opens the compare picker.

## Compare two runs

Built from [`docs/design/compare-runs.md`](design/compare-runs.md).

- **The picker** ranks every other run. Runs on the same route come first, then runs of
  similar distance, with the same run type as a tiebreak. Route overlap is the share of
  each route's points within 40 m of the other route, taking the smaller of the two
  shares. It's calculated from the map geometry that's already loaded, so no extra files
  are fetched. Type in the search box to find a specific run by name, date or type.
- **The compare view** puts the older run as **A** (orange) and the newer as **B**
  (purple). It shows:
  - a stat table with B − A differences. Green means better (faster, lower HR, higher EF).
  - a **time gap** chart: at equal distance, how far ahead or behind B was. The area is
    shaded in the color of whoever was ahead.
  - pace, heart-rate and elevation overlays.
  - both routes on one map, with markers that follow your hover.
  - mile splits side by side.
  - a **By distance / By time** toggle. By time, the gap becomes "how far apart you'd be
    at the same moment".
  - "change B" to pick a different run for B.

## Search (command palette)

<kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd> or <kbd>/</kbd> from anywhere, or the Search button. Find a run by
name, notes, date (`2026-11`), month (`nov`), weekday (`sat`), type (`long`) or distance
(`10 mi`, `13.1`, `21k`, within 8%), combined freely (`long nov`). It also jumps to tabs
and runs actions: theme, training block, compare, map style, import, shortcuts.

## Look and feel

- Light and dark themes; the first visit follows your OS setting. The toggle switches in
  place (no reload), revealing the new theme as a circle from the button where the browser
  supports view transitions.
- Ink on warm paper, sections divided by hairline rules, Archivo throughout with big
  numbers set condensed, one signal color (orange = you). See [`docs/DESIGN.md`](DESIGN.md).
- Motion orients and never loops, and it all turns off under "reduce motion": the tab
  underline slides, sections rise in, counts tick up, the season and meters fill, glyphs
  trace on hover, the run sheet slides.

## Links and shortcuts

Every view has its own URL, so you can bookmark or reload it, and Back works as you'd
expect:

| URL | View |
|---|---|
| `#today`, `#fitness`, `#records`, `#runs` | a tab (old links like `#home`, `#training`, `#trends`, `#years`, `#map` still land in the right place) |
| `#runs/calendar`, `#runs/map` | a Runs view |
| `#run/<id>` | a run |
| `#compare/<idA>/<idB>` | a comparison |
| `#pick/<id>` | the compare picker for a run |

Back closes an open run or comparison. The ✕ button and <kbd>Esc</kbd> do the same.

| Key | Action |
|---|---|
| <kbd>1</kbd>–<kbd>4</kbd> | switch tab |
| <kbd>m</kbd> | map |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd>, <kbd>/</kbd> | search runs, tabs and actions |
| <kbd>t</kbd> | light / dark |
| <kbd>←</kbd> <kbd>→</kbd> | previous / next run (in a run) |
| <kbd>c</kbd> | compare with… (in a run) |
| <kbd>Esc</kbd> | close |
| <kbd>?</kbd> | shortcut help |

## Where the code lives

| File | Role |
|---|---|
| `web/basemap.js` | Basemaps for every map: keyless vector tiles with raster fallbacks, the style picker, theme swaps. |
| `web/training.js` | Pure training-block math: weekly plan, phases, VDOT and training paces, race projection, plain-English load/form reads. Unit tested. |
| `web/block.js` | Training-block data and the sections built from it (paces, plan table, key sessions, easy discipline), the block dialog, the coach-plan overlay. |
| `web/today.js` | The Today tab: masthead, season profile, figures, this week, recent runs. |
| `web/glyphs.js` | Route glyphs: each run's route drawn small, wherever runs are listed. |
| `web/takeaways.js` | Per-chart takeaways and the pinned section navs. |
| `web/palette.js` | The command palette. |
| `web/analytics.js` | Pure calculations: streaks, best-effort tables, pace curve, PR timeline, superlatives, year-over-year series, year summaries, punch card, HR-zone time, run alignment (`resample`, `alignRuns`), route similarity. No DOM, so it's unit tested in Node. |
| `web/insights.js` | Renders the Records tab (career, bests, streaks, moments, years). |
| `web/compare.js` | The compare picker and compare view. |
| `web/app.js` | Boot, tabs and hash routing, live theme switching, the shared chart look (`baseLayout`, `segBar`, mark helpers), the Fitness charts, the calendar, the runs table, run detail and the map. |
| `tests/web/*.test.js` | Unit tests for `analytics.js` and `training.js`. Run with `node --test` (Node 18 or later, no dependencies). |

**Data contract addition:** each row in `summary.points` now carries `be`, that run's
best efforts as `{label: seconds}`. For example: `{"1 mi": 402.9, "5k": 1317.0}`. Both
pipelines emit it (`pipeline/build.py::_run_points` and `web/build/summary.js::runPoints`).
Builds made before this change don't have it, so the dashboard falls back to
`pr_progression`, which only covers the five race distances. Re-run the pipeline to fill
in every distance.

---

## Changelog

### 2026-12-21: Strava API base URL

- **Live sync:** `pipeline/strava_api.py` tries Strava's new API base
  (`api-v3.strava.com`, live 2027-01-04) first. Until that answers, it falls back to
  `www.strava.com/api/v3`, which keeps working until 2027-06-01. Set `STRAVA_API_BASE`
  to pin one base. OAuth is unchanged.

### 2026-12-03: A design language, four tabs

- **Design language** written down in `docs/DESIGN.md` and applied everywhere: ink on warm
  paper, rules instead of boxes, Archivo with condensed figures, orange only for "you",
  an effort ramp for anything ordered by intensity, five validated run-type colors, no
  emoji.
- **Four tabs instead of seven:** Today (Home + Training, with the season profile),
  Fitness (Trends + pace curve), Records (Records + Years), Runs (list, calendar, map).
- **Every chart on one system:** no dual axes, no donuts, emphasis instead of rainbows,
  small multiples for pace by type, ink trends, 24px bar cap, direct labels.
- **Route glyphs** wherever runs are listed; **photos** as a cover on the run sheet instead
  of a random strip.

### 2026-12-02: Training block, Home, Trends takeaways, a crisper look

- **Map:** keyless vector basemap (OpenFreeMap) replaces CARTO, which now needs a key;
  automatic fallbacks; Clean / Streets / Satellite picker.
- **Look:** new design tokens, Inter type, sliding tab ink, segmented controls, refined
  charts; live light/dark switching with a circular reveal; run detail as a slide-over
  sheet with a fixed action bar.
- **New Training tab:** plan a block to race day and track it (see above), with tested
  math in `web/training.js`.
- **Home** replaces Overview; career totals move to Records.
- **Trends** replaces Progression: sections, pinned nav, a takeaway per chart, goal line
  from the block.
- **Command palette** (Ctrl/⌘ K).
- **Coach plan:** the dashboard shows `coach/plan.json` against what you ran; `/coach`
  writes it.

### 2026-09-29: Records, Years, Compare

- New **Records** tab: trophy case, streaks, pace curve, PR moments, superlatives,
  distance mix, pace vs. distance.
- New **Years** tab: year-over-year running totals with a pace projection, year in
  review, month-by-year heatmap.
- **Overview:** an "at a glance" card (this week / month / year against the previous
  one), and calendar shading by miles, time, climb or effort.
- **Run detail:** older/newer navigation, context badges, time-in-zones bar, route
  colored by pace, HR or grade, and chart-to-map hover sync.
- **Compare two runs:** picker ranked by route overlap, time-gap chart, overlays, side-by-side
  splits, both routes on one map. Implements `docs/design/compare-runs.md`.
- **Runs table:** year filter, totals row, sort arrows, compare mode.
- **App:** URL routing for tabs, runs and comparisons, so Back closes the modal. Also
  keyboard shortcuts with a help dialog, and a phone-width layout for six tabs.
- **Pipeline:** `summary.points[].be` (compact per-run best efforts) in both the Python
  and in-browser builds. The bundled sample was updated to include it.
- **Tests:** the first unit tests (`tests/web/analytics.test.js`) and a GitHub Actions
  workflow that runs them.

## Ideas for next time

These are not built yet. They're roughly ordered by how much they'd add compared with
the effort.

- **Goal debrief.** The Training tab covers the upcoming-goal half of
  `docs/design/goal-tab.md`. Still to do: the post-race debrief (splits vs. even pace,
  fade, projection error) and multiple goals.
- **Shoe / gear mileage.** The export's `Activity Gear` column isn't read yet. Adding it
  would allow a mileage-per-shoe chart with a retirement warning.
- **Weather.** Pace-adjusted-for-heat trends. The data is in the CSV, but only for
  export rows, not API rows.
- **Route "familiarity" map.** Shade each street by how many times you've run it, using
  the same grid hash as route similarity.
- **Printable / shareable year-in-review card.** An image export of the Years tab.
- **Compare more than two runs:** for example, every effort on a repeated segment laid
  over each other on one chart.
