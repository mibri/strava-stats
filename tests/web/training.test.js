// Unit tests for web/training.js. Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../../web/training.js");
const A = require("../../web/analytics.js");

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} ${a} vs ${b} (±${tol})`);

test("mondayOf / dow use calendar days", () => {
  assert.equal(T.mondayOf("2026-12-02"), "2026-11-30");     // Wed → Mon
  assert.equal(T.mondayOf("2026-12-06 18:00"), "2026-11-30"); // Sun → same week
  assert.equal(T.dow("2027-03-07"), 6);                       // a Sunday
});

test("parseTime accepts h:mm:ss, mm:ss and minutes", () => {
  assert.equal(T.parseTime("1:45:00"), 6300);
  assert.equal(T.parseTime("21:30"), 1290);
  assert.equal(T.parseTime("90"), 5400);
  assert.equal(T.parseTime("abc"), null);
  assert.equal(T.parseTime(""), null);
});

test("VDOT matches Daniels' tables", () => {
  // VDOT 50 ≈ 19:57 5k, 3:10:49 marathon; T 6:51/mi, I 6:20/mi, R ~5:56/mi, E ~8:15–9:03/mi.
  const v = T.vdot(5000, 19 * 60 + 57);
  near(v, 50, 0.3, "vdot");
  near(T.raceTime(50, 42195), 3 * 3600 + 10 * 60 + 49, 90, "marathon");
  const p = T.trainingPaces(50);
  near(p.threshold, 6 * 60 + 51, 4, "T");
  near(p.interval, 6 * 60 + 20, 4, "I");
  near(p.repetition, 5 * 60 + 56, 5, "R");
  near(p.easy[0], 8 * 60 + 14, 8, "E fast");
  near(p.easy[1], 9 * 60 + 4, 8, "E slow");
  near(p.marathon, 7 * 60 + 17, 4, "M");
});

test("raceTime inverts vdot", () => {
  const t = T.raceTime(45.3, 21097.5);
  near(T.vdot(21097.5, t), 45.3, 0.01);
});

test("planWeeks: 14-week half block ramps, cuts back, tapers, ends on race week", () => {
  const w = T.planWeeks({ start: "2026-12-02", race: "2027-03-07", distance: "Half", startMiles: 30, peakMiles: 42 });
  assert.equal(w.length, 14);
  assert.equal(w[0].start, "2026-11-30");
  assert.equal(w[w.length - 1].start, "2027-03-01");
  assert.ok(w[w.length - 1].race);
  assert.equal(w[w.length - 1].phase, "Race");
  assert.equal(w[w.length - 2].phase, "Taper");
  // never more than +10% between consecutive non-cutback build weeks (± rounding)
  const builds = w.filter((x) => !x.cutback && ["Base", "Build", "Peak"].includes(x.phase));
  for (let i = 1; i < builds.length; i++) assert.ok(builds[i].target_mi <= builds[i - 1].target_mi * 1.1 + 0.5, `ramp at ${builds[i].start}`);
  assert.ok(w.some((x) => x.cutback), "has a cutback week");
  const peak = Math.max(...w.map((x) => x.target_mi));
  assert.equal(peak, 42);
  // long runs respect the half's cap and the race week's "long run" is the race
  assert.ok(w.every((x) => x.race || x.long_mi <= T.RACES.Half.longCap));
  assert.equal(w[w.length - 1].long_mi, 13.1);
  // phases appear in order
  const order = [...new Set(w.map((x) => x.phase))];
  assert.deepEqual(order, ["Base", "Build", "Peak", "Taper", "Race"]);
});

test("planWeeks: marathon gets a two-week taper; tiny blocks still work", () => {
  const m = T.planWeeks({ start: "2027-01-04", race: "2027-04-18", distance: "Marathon", startMiles: 35 });
  assert.deepEqual(m.slice(-3).map((x) => x.phase), ["Taper", "Taper", "Race"]);
  const tiny = T.planWeeks({ start: "2027-03-01", race: "2027-03-07", distance: "10k", startMiles: 20 });
  assert.equal(tiny.length, 1);
  assert.equal(tiny[0].phase, "Race");
});

test("phaseSpans groups consecutive weeks", () => {
  const w = T.planWeeks({ start: "2026-12-02", race: "2027-03-07", distance: "Half", startMiles: 30, peakMiles: 42 });
  const spans = T.phaseSpans(w);
  assert.equal(spans.reduce((s, x) => s + x.weeks, 0), w.length);
  assert.equal(spans[0].from, "2026-11-30");
  assert.equal(spans[spans.length - 1].to, "2027-03-07");
});

test("actualWeeks buckets runs by Monday-start week", () => {
  const weeks = [{ start: "2026-11-30", end: "2026-12-06" }, { start: "2026-12-07", end: "2026-12-13" }];
  const runs = [
    { id: "a", date: "2026-11-30 07:00", distance_mi: 5, moving_s: 2700 },
    { id: "b", date: "2026-12-06 09:00", distance_mi: 10, moving_s: 5400 },
    { id: "c", date: "2026-12-07 06:00", distance_mi: 4, moving_s: 2100 },
    { id: "z", date: "2026-11-29 06:00", distance_mi: 8, moving_s: 4000 },
  ];
  const a = T.actualWeeks(runs, weeks);
  assert.equal(a[0].miles, 15);
  assert.equal(a[0].runs, 2);
  assert.equal(a[0].long_id, "b");
  assert.equal(a[1].miles, 4);
});

test("recentWeeklyAvg averages the full weeks before the start week", () => {
  const runs = [
    { date: "2026-11-02", distance_mi: 20 }, { date: "2026-11-10", distance_mi: 20 },
    { date: "2026-11-17", distance_mi: 20 }, { date: "2026-11-24", distance_mi: 20 },
    { date: "2026-12-01", distance_mi: 99 },   // in the start week: ignored
  ];
  assert.equal(T.recentWeeklyAvg(runs, "2026-12-02", 4), 20);
});

test("projectRace prefers the model, falls back to best-effort VDOT within 4×", () => {
  const projections = { Half: [{ date: "2026-11-20", proj_s: 6400 }, { date: "2026-11-28", proj_s: 6300 }] };
  const m = T.projectRace({ projections, label: "Half", meters: 21097.5, asOf: "2026-12-01" });
  assert.equal(m.source, "model");
  assert.equal(m.s, 6300);
  const points = [
    { date: "2026-11-10", be: { "400m": 70, "5k": 1320, "10k": 2760 } },
    { date: "2026-06-01", be: { "10k": 2400 } },                      // too old
  ];
  const e = T.projectRace({ points, label: "Custom", meters: 21097.5, asOf: "2026-12-01", beDistances: A.BE_DISTANCES });
  assert.equal(e.source, "efforts");
  assert.equal(e.from, "10k");                                         // 400 m and 5k are outside 4×
  near(e.s, T.raceTime(T.vdot(10000, 2760), 21097.5), 0.5);
});

test("reads: load, form, ramp, easy discipline", () => {
  assert.equal(T.loadRead(1.0).tone, "good");
  assert.equal(T.loadRead(1.6).label, "Spike");
  assert.equal(T.formRead(-20).label, "Building");
  assert.equal(T.formRead(8).label, "Fresh");
  assert.equal(T.rampRead(33, 30).tone, "good");
  assert.equal(T.rampRead(36, 30).tone, "warn");
  assert.equal(T.rampRead(5, 0).pct, null);
  const runs = [
    { type: "easy", avg_hr: 125, date: "2026-11-01" }, { type: "easy", avg_hr: 140, date: "2026-11-02" },
    { type: "workout", avg_hr: 160, date: "2026-11-03" }, { type: "recovery", avg_hr: 118, date: "2026-11-04" },
  ];
  const d = T.easyDiscipline(runs, 130);
  assert.equal(d.n, 3);
  assert.equal(d.under, 2);
});
