/* Training-block math for the Training and Home tabs. Pure functions over plain data
 * (the runs table, summary.points / projections / fitness), no DOM or Plotly, so it
 * runs in the browser (window.Training) and in Node's test runner (module.exports).
 * Dates are local calendar strings ("YYYY-MM-DD" or "YYYY-MM-DD HH:MM") handled as day
 * numbers, never through the browser's timezone. Weeks start on Monday.
 *
 * What's here:
 *   - RACES: distance presets with taper length and long-run caps.
 *   - planWeeks(): weekly mileage + long-run targets from now to race day: a capped
 *     ramp (≤10%/week) with a cutback every 4th week, then a taper.
 *   - actualWeeks(): what was actually run in each of those weeks.
 *   - VDOT (Jack Daniels' formulas): vdot(), raceTime(), trainingPaces().
 *   - projectRace(): today's predicted time at the goal distance.
 *   - loadRead() / formRead(): plain-English reads of ACWR and TSB. */
(function (root) {
  "use strict";
  const DAY_MS = 864e5;
  const M_PER_MI = 1609.344;

  const dayNum = (s) => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY_MS);
  const isoDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
  const dow = (s) => (((dayNum(s) + 3) % 7) + 7) % 7;          // 0 = Monday … 6 = Sunday
  const mondayOf = (s) => isoDay(dayNum(s) - dow(s));
  const addDays = (s, n) => isoDay(dayNum(s) + n);
  const round05 = (x) => Math.round(x * 2) / 2;

  /* ---------- race presets ---------- */
  // taper: pre-race taper weeks as a fraction of peak volume (race week handled apart).
  // raceWeek: race-week volume besides the race itself, as a fraction of peak.
  // longShare / longCap: long run as a share of the week, and its ceiling (miles).
  const RACES = {
    "5k":       { m: 5000,     taper: [0.85],       raceWeek: 0.5,  longShare: 0.25, longCap: 10, minPeak: 20 },
    "10k":      { m: 10000,    taper: [0.85],       raceWeek: 0.45, longShare: 0.27, longCap: 12, minPeak: 25 },
    "10 mi":    { m: 16093.44, taper: [0.8],        raceWeek: 0.4,  longShare: 0.28, longCap: 13, minPeak: 28 },
    "Half":     { m: 21097.5,  taper: [0.75],       raceWeek: 0.35, longShare: 0.3,  longCap: 14, minPeak: 30 },
    "Marathon": { m: 42195,    taper: [0.8, 0.6],   raceWeek: 0.25, longShare: 0.32, longCap: 20, minPeak: 40 },
  };
  const raceMiles = (label) => (RACES[label] ? RACES[label].m / M_PER_MI : null);

  /** "1:45:00" / "45:30" / "3:45" (h:mm when the first part is < 10 and there are 2 parts
   *  and `hm` is set) → seconds. Returns null for anything unparseable. */
  function parseTime(str) {
    if (str == null) return null;
    const parts = String(str).trim().split(":").map((x) => x.trim());
    if (!parts.length || parts.some((p) => p === "" || isNaN(+p))) return null;
    const n = parts.map(Number);
    if (n.length === 3) return n[0] * 3600 + n[1] * 60 + n[2];
    if (n.length === 2) return n[0] * 60 + n[1];
    if (n.length === 1) return n[0] * 60;
    return null;
  }

  /* ---------- weekly mileage ---------- */
  /** Average weekly miles over the `weeks` full weeks before `beforeDate`'s week. */
  function recentWeeklyAvg(runs, beforeDate, weeks = 4) {
    const w0 = dayNum(mondayOf(beforeDate));
    const lo = w0 - weeks * 7, hi = w0 - 1;
    let mi = 0;
    for (const r of runs) { const d = dayNum(r.date.slice(0, 10)); if (d >= lo && d <= hi) mi += r.distance_mi || 0; }
    return mi / weeks;
  }

  /** Default peak week for a race given where you're starting from. */
  function defaultPeak(distance, startMiles) {
    const p = RACES[distance] || RACES.Half;
    return Math.round(Math.max(startMiles * 1.3, startMiles + 6, p.minPeak));
  }

  /**
   * Week-by-week targets from the block start to race week.
   * opts: { start, race, distance, startMiles, peakMiles }
   * Returns [{ i, start, end, phase, target_mi, long_mi, cutback, race }]
   *  - Ramp from startMiles to peakMiles on non-cutback weeks, never more than +10% on
   *    the previous build week; every 4th week is a cutback at 80%.
   *  - The last two pre-taper weeks (when there's room) are the peak.
   *  - Taper per RACES, then race week = the race + a fraction of peak.
   */
  function planWeeks(opts) {
    const p = RACES[opts.distance] || RACES.Half;
    const w0 = dayNum(mondayOf(opts.start)), wr = dayNum(mondayOf(opts.race));
    const n = Math.max(1, Math.round((wr - w0) / 7) + 1);
    const taper = p.taper.slice(Math.max(0, p.taper.length - Math.max(0, n - 2)));   // short blocks: shorter taper
    const pre = Math.max(0, n - taper.length - 1);
    const start = Math.max(1, opts.startMiles || 0), peak = Math.max(start, opts.peakMiles || defaultPeak(opts.distance, start));
    const rmi = raceMiles(opts.distance) || 13.1;

    // Pre-taper: which weeks are cutbacks (every 4th, but never the last two).
    const isCut = (i) => pre >= 6 && i % 4 === 3 && i < pre - 2;
    const builds = [];
    for (let i = 0; i < pre; i++) if (!isCut(i)) builds.push(i);
    const plateau = Math.min(2, builds.length);
    const climb = builds.length - plateau;          // build weeks that ramp toward peak
    const weeks = [];
    let lastBuild = start;
    for (let i = 0, b = 0; i < pre; i++) {
      let t;
      if (isCut(i)) t = lastBuild * 0.8;
      else {
        // Straight line to the peak at the end of the climb, capped at +10% a week.
        const goal = b < climb ? start + ((peak - start) * (b + 1)) / climb : peak;
        t = Math.min(goal, lastBuild * 1.1);
        lastBuild = t; b++;
      }
      weeks.push({ target_mi: round05(t), cutback: isCut(i) });
    }
    const peakHit = weeks.length ? Math.max(...weeks.map((w) => w.target_mi)) : start;
    taper.forEach((f) => weeks.push({ target_mi: round05(peakHit * f), cutback: false, taper: true }));
    weeks.push({ target_mi: round05(rmi + peakHit * p.raceWeek), cutback: false, race: true });

    // Phases: Base / Build / Peak over the pre-taper weeks, then Taper and Race.
    const baseN = pre >= 6 ? Math.round(pre * 0.4) : pre >= 3 ? 1 : 0;
    const peakN = pre >= 4 ? Math.min(2, pre - baseN) : pre >= 2 ? 1 : 0;
    return weeks.map((w, i) => {
      const phase = w.race ? "Race" : w.taper ? "Taper"
        : i < baseN ? "Base" : i >= pre - peakN ? "Peak" : "Build";
      let long;
      if (w.race) long = Math.round(rmi * 10) / 10;
      else if (w.taper) long = Math.round(Math.min(p.longCap, peakHit * p.longShare) * (w.target_mi / peakHit));
      else long = Math.round(Math.min(p.longCap, w.target_mi * p.longShare));
      return { i, start: isoDay(w0 + i * 7), end: isoDay(w0 + i * 7 + 6), phase,
        target_mi: w.target_mi, long_mi: long, cutback: !!w.cutback, race: !!w.race };
    });
  }

  /** Contiguous phase spans for a timeline: [{ phase, from, to, weeks }]. */
  function phaseSpans(weeks) {
    const out = [];
    for (const w of weeks) {
      const last = out[out.length - 1];
      if (last && last.phase === w.phase) { last.to = w.end; last.weeks++; }
      else out.push({ phase: w.phase, from: w.start, to: w.end, weeks: 1 });
    }
    return out;
  }

  /** Per-week actuals for the given weeks: miles, runs, longest run, time, days run. */
  function actualWeeks(runs, weeks) {
    const idx = new Map(weeks.map((w, i) => [dayNum(w.start), i]));
    const out = weeks.map((w) => ({ start: w.start, miles: 0, runs: 0, long: 0, long_id: null, secs: 0, days: new Set(), ids: [] }));
    for (const r of runs) {
      const d = r.date.slice(0, 10);
      const i = idx.get(dayNum(mondayOf(d)));
      if (i == null) continue;
      const a = out[i];
      a.miles += r.distance_mi || 0; a.runs++; a.secs += r.moving_s || 0; a.days.add(d); a.ids.push(r.id);
      if ((r.distance_mi || 0) > a.long) { a.long = r.distance_mi; a.long_id = r.id; }
    }
    return out.map((a) => ({ ...a, days: a.days.size, miles: Math.round(a.miles * 10) / 10 }));
  }

  /* ---------- VDOT (Daniels & Gilbert) ---------- */
  const vo2At = (v) => -4.6 + 0.182258 * v + 0.000104 * v * v;                 // v in m/min
  const pctMax = (t) => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t); // t in min
  /** VDOT from a race (or race-like effort): meters in seconds. */
  const vdot = (meters, seconds) => {
    if (!(meters > 0 && seconds > 0)) return null;
    const t = seconds / 60;
    return vo2At(meters / t) / pctMax(t);
  };
  /** Equivalent race time (s) at `meters` for a given VDOT (bisection on time). */
  function raceTime(v, meters) {
    if (!(v > 0 && meters > 0)) return null;
    let lo = meters / 1000 * 60 * 1.5, hi = meters / 1000 * 60 * 15;       // 1:30/km … 15:00/km
    for (let k = 0; k < 80; k++) {
      const mid = (lo + hi) / 2;
      if (vdot(meters, mid) > v) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  /** Pace (s/mi) at a fraction of VO2max for this VDOT. */
  function paceAt(v, frac) {
    const c = -4.6 - frac * v, a = 0.000104, b = 0.182258;
    const vel = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);              // m/min
    return (M_PER_MI / vel) * 60;
  }
  /** Daniels training paces in s/mi: easy is a range [fast, slow]. */
  function trainingPaces(v) {
    if (!(v > 0)) return null;
    const I = paceAt(v, 0.975);
    return {
      easy: [paceAt(v, 0.70), paceAt(v, 0.62)],
      marathon: raceTime(v, 42195) / (42195 / M_PER_MI),
      threshold: paceAt(v, 0.88),
      interval: I,
      repetition: I - 6 * (M_PER_MI / 400),
    };
  }

  /* ---------- projection ---------- */
  /**
   * Predicted race time at `meters` as of `asOf`.
   * Prefers the pipeline's fitness model (summary.projections[label]) when the goal is a
   * standard distance; otherwise the best VDOT among best efforts in the last
   * `windowDays`, using only efforts within 4× the distance either way (so a marathon
   * isn't predicted from a 400 m).
   * Returns { s, vdot, source, date } or null.
   */
  function projectRace({ points, projections, label, meters, asOf, windowDays = 90, beDistances }) {
    const series = projections && label && projections[label];
    if (series && series.length) {
      const upto = series.filter((p) => !asOf || p.date <= asOf);
      const last = upto[upto.length - 1];
      if (last && (!asOf || dayNum(asOf) - dayNum(last.date) <= windowDays)) {
        return { s: last.proj_s, vdot: vdot(meters, last.proj_s), source: "model", date: last.date };
      }
    }
    const lo = asOf ? dayNum(asOf) - windowDays : -Infinity, hi = asOf ? dayNum(asOf) : Infinity;
    let best = null;
    for (const p of points || []) {
      if (!p.be) continue;
      const d = dayNum(p.date);
      if (d < lo || d > hi) continue;
      for (const [lab, m] of beDistances || []) {
        const t = p.be[lab];
        if (t == null || m < meters / 4 || m > meters * 4) continue;
        const v = vdot(m, t);
        if (v && (!best || v > best.vdot)) best = { vdot: v, date: p.date, from: lab };
      }
    }
    return best ? { s: raceTime(best.vdot, meters), vdot: best.vdot, source: "efforts", date: best.date, from: best.from } : null;
  }

  /* ---------- plain-English reads ---------- */
  /** Acute:chronic workload ratio → { label, tone, note }. */
  function loadRead(acwr) {
    if (acwr == null || !isFinite(acwr)) return { label: "Not enough data", tone: "flat", note: "Needs about 4 weeks of runs." };
    if (acwr < 0.8) return { label: "Easing off", tone: "flat", note: "This week's load is well under your recent norm." };
    if (acwr <= 1.3) return { label: "Balanced", tone: "good", note: "Load is in the 0.8–1.3 sweet spot." };
    if (acwr <= 1.5) return { label: "Ramping", tone: "warn", note: "Load is climbing faster than usual. Fine for a week, watch the next." };
    return { label: "Spike", tone: "bad", note: "A sharp jump over your norm. This is where overuse injuries start." };
  }
  /** Training stress balance (form) → { label, tone, note }. */
  function formRead(tsb) {
    if (tsb == null || !isFinite(tsb)) return { label: "—", tone: "flat", note: "" };
    if (tsb > 15) return { label: "Very fresh", tone: "flat", note: "Rested. Great for racing; long stretches here lose fitness." };
    if (tsb > 5) return { label: "Fresh", tone: "good", note: "Recovered and ready for a hard session." };
    if (tsb >= -10) return { label: "Neutral", tone: "good", note: "Training and recovery are in balance." };
    if (tsb >= -30) return { label: "Building", tone: "warn", note: "Productive fatigue from a training block. Keep easy days easy." };
    return { label: "Overreaching", tone: "bad", note: "Deep fatigue. Plan a down week soon." };
  }
  /** Week-over-week ramp → { pct, tone }. >10% gets flagged. */
  function rampRead(thisWeek, lastWeek) {
    if (!(lastWeek > 0)) return { pct: null, tone: "flat" };
    const pct = ((thisWeek - lastWeek) / lastWeek) * 100;
    return { pct, tone: pct > 20 ? "bad" : pct > 10 ? "warn" : "good" };
  }

  /** Share of easy/recovery runs with avg HR at or under `ceiling` bpm. */
  function easyDiscipline(runs, ceiling, from, to) {
    const lo = from ? dayNum(from) : -Infinity, hi = to ? dayNum(to) : Infinity;
    const easy = runs.filter((r) => (r.type === "easy" || r.type === "recovery") && r.avg_hr &&
      dayNum(r.date.slice(0, 10)) >= lo && dayNum(r.date.slice(0, 10)) <= hi);
    if (!easy.length) return null;
    const under = easy.filter((r) => r.avg_hr <= ceiling).length;
    return { n: easy.length, under, pct: (under / easy.length) * 100 };
  }

  const api = {
    RACES, M_PER_MI, dayNum, isoDay, dow, mondayOf, addDays, raceMiles, parseTime,
    recentWeeklyAvg, defaultPeak, planWeeks, phaseSpans, actualWeeks,
    vdot, raceTime, paceAt, trainingPaces, projectRace,
    loadRead, formRead, rampRead, easyDiscipline,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Training = api;
})(typeof window !== "undefined" ? window : globalThis);
