# Design language: "split sheet"

The dashboard should feel like a coach's printed split sheet or a race-results page:
paper and ink, precise numerals, rules instead of boxes, and one signal color that
always means **you**. The data is the only loud thing on the page.

This file is the contract. Every view and every chart follows it; when something doesn't,
the view is wrong, not the rule.

## 1. Principles

1. **Ink on paper.** Warm off-white paper in light mode, warm charcoal in dark. Two text
   inks (primary, secondary) and a faint third for tertiary labels. Sections are separated
   by hairline rules and space, not by cards with borders and shadows. A raised surface is
   reserved for things that float over the page: the run sheet, dialogs, the search palette,
   map controls.
2. **One signal color.** Strava orange marks *you, now, actual*: the miles you ran, today,
   the current week, your route. Everything that is context (history, other runs, the plan)
   is ink or gray. If two things on screen are orange, they should both be "you".
3. **Color means effort.** Anything ordered by intensity (heart-rate zones, training phases,
   calendar heat) uses one orange ramp, light to dark. More effort is always darker (in dark
   mode, brighter).
4. **Run type is identity, never decoration.** The five run types have fixed colors (below)
   that always travel with their name: a dot beside "easy", a stripe on a calendar chip, a
   legend on a segmented bar. Never color alone.
5. **Numbers are typography.** Big figures are set condensed, like a race bib; columns of
   numbers are tabular so they align. Labels are sentence case. No emoji.
6. **Fewer, deeper views.** Four tabs, each answering one question. A view earns a chart only
   if the chart says something a sentence can't; every chart carries a one-line takeaway.
7. **Motion explains.** Things move to show where they came from or what changed (the tab
   underline slides, the sheet slides in from the side it lives on, the season profile fills
   to today). Nothing loops, nothing bounces, and "reduce motion" turns it all off.

## 2. Information architecture

| Tab | The question it answers |
|---|---|
| **Today** | Where am I in my block, what's this week, how am I doing? |
| **Fitness** | Am I getting fitter, faster, more efficient? |
| **Records** | What are my bests, streaks and years? |
| **Runs** | Find a run: as a list, on a calendar, or on the map. |

A run opens as a sheet from the right wherever it's clicked. ⌘K / Ctrl+K searches
everything.

## 3. Color

All values are CSS custom properties in `web/styles.css` (light and dark), read by the
charts at render time. Validated with the dataviz skill's `validate_palette.js`.

**Neutrals**

| Role | Light | Dark |
|---|---|---|
| Paper (page) | `#f5f4f0` | `#10100e` |
| Raised surface (sheet, dialog) | `#fcfbf8` | `#181816` |
| Ink | `#171613` | `#ecebe6` |
| Ink 2 (secondary text) | `#5f5c55` | `#a3a098` |
| Ink 3 (tertiary, de-emphasis marks) | `#9a968d` | `#6f6c65` |
| Rule | `#e3e0d8` | `#262521` |

**Signal:** orange `#fc5200` for marks (`#ff6a2b` in dark); `#c43d00` / `#ff8a52` when
orange has to be text.

**Run types (categorical, fixed order recovery → easy → long → workout → race)**

| Type | Light | Dark |
|---|---|---|
| Recovery | `#00b894` aqua | `#00a888` |
| Easy | `#257de0` blue | `#338ced` |
| Long | `#ee7fac` magenta | `#e24d8b` |
| Workout | `#6a4ce2` violet | `#9887ef` |
| Race | `#f2a600` gold | `#d28e05` |

Adjacent-pair checks pass in both modes (worst CVD ΔE 13.1, normal-vision ΔE 19.4). Aqua,
magenta and gold sit under 3:1 on light paper, so type color is never shown without its
name. Scatter plots show at most three types at once (the all-pairs cap); beyond that they
switch to emphasis (one type in color, the rest ink 3).

**Effort ramp (ordinal, one hue)**

| Step | Light | Dark | Used for |
|---|---|---|---|
| 1 | `#f19463` | `#7a3415` | Z1 · Taper |
| 2 | `#ec7239` | `#ad4718` | Z2 · Base |
| 3 | `#dd5416` | `#e05a1c` | Z3 · Build |
| 4 | `#b0400f` | `#ff8247` | Z4 · Peak |
| 5 | `#7a2c0a` | `#ffb48a` | Z5 · Race |

Passes the ordinal checks (monotone lightness, ΔL ≥ 0.06 between steps, light end ≥ 2:1).

**Status:** good `--good`, caution `--warn`, bad `--bad`, only for things that *mean* good or
bad (on target, load spike), always with a word or symbol, never alone.

## 4. Type

One family: **Archivo** (variable width and weight), with system fallbacks.

| Use | Setting |
|---|---|
| Hero figure (one per view) | 56–72px, weight 650, width 75% (condensed), proportional figures |
| Stat values | 28–32px, weight 650, width 80% |
| Page / section titles | 22–28px / 18px, weight 650 |
| Body | 14px, weight 400, line-height 1.5 |
| Labels, axes | 12–13px, ink 2, sentence case |
| Tables, axis ticks, splits | tabular figures |

## 5. Layout

- 1200px max content width (the map uses the full window). 24px gutters, 16px on phones.
- A view is a column of **sections**: title (and controls) on one line, content below,
  a hairline rule between sections. Two sections may sit side by side on wide screens.
- Lists are rows separated by hairlines with a hover tint, not stacks of cards.
- Every run in a list carries its **route glyph**: the route's shape drawn small, in ink,
  with the run's type as a dot. Runs without GPS get a short dash.

## 6. Charts

Plotly, themed in one place (`baseLayout` in `web/app.js`). Every chart follows these:

- **Form first.** A single number is a stat, not a chart. Part-to-whole is a segmented bar,
  never a donut. One series that matters is **emphasis**: it in orange, context in ink 3.
- **One y-axis.** Never two scales on one plot; two measures become two stacked charts.
- **Marks:** lines 2px; markers ≥ 8px with a 2px paper-colored ring; bars ≤ 24px wide with a
  rounded data end; area fills at ~10% opacity.
- **Chrome is recessive:** horizontal hairline gridlines only, no axis lines, no zero lines
  except a real baseline, ticks in ink 2 at 11px, units in the tick or the title rather than
  a rotated axis title.
- **Plan and targets** are drawn as ink outlines or ink step lines, never filled.
- **Trend lines** are ink (2px), not a second color.
- **Labels:** a legend whenever there are two or more series; direct labels on the few
  points that matter (latest value, best, today), never on every point.
- **Hover** shows the date first, then the value in bold; every value is also reachable from a
  table or the run sheet.
- **Takeaway:** each chart has one plain-English line above it, computed from what's plotted.
