/* Training tab: your current training block toward a goal race, plus the "This week"
 * card that the Home tab reuses. The numbers come from web/training.js (window.Training);
 * this file only renders. Loaded before app.js and uses its helpers (plot, $, state,
 * fmtPace, fmtDur, openRun…) and insights.js's fmtDate / todayStr / anchorDate at call
 * time.
 *
 * The block itself ({ name, date, distance, goal, start, startMiles, peakMiles, hrCeil })
 * is saved per browser in localStorage. With the bundled sample (?sample=1) a demo block
 * is made up around the sample's dates so every card has something to show. */

// Phases ride the effort ramp (Taper lightest … Race darkest); app.js readTheme() refreshes these.
const PHASE_COLORS = { Taper: "#f19463", Base: "#ec7239", Build: "#dd5416", Peak: "#b0400f", Race: "#7a2c0a" };
const DIST_NAME = { "5k": "5K", "10k": "10K", "10 mi": "10 mile", Half: "Half marathon", Marathon: "Marathon" };
const DIST_ORDER = ["5k", "10k", "10 mi", "Half", "Marathon"];
const DOW3 = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Today" for the block: the real date, except with the sample (its runs are in the past). */
const blockToday = () => (SAMPLE ? anchorDate() : todayStr());

const BlockStore = {
  get() { try { const b = JSON.parse(localStorage.getItem("block") || "null"); return b && b.date && b.distance ? b : null; } catch (e) { return null; } },
  set(b) { try { localStorage.setItem("block", JSON.stringify(b)); } catch (e) { /* storage blocked */ } },
  clear() { try { localStorage.removeItem("block"); } catch (e) { /* storage blocked */ } },
};

// A Sunday about 14 weeks out: a sensible default race date for a new block.
function defaultRaceDate(today) {
  const T = Training, d = T.addDays(today, 98);
  return T.addDays(d, -((T.dow(d) + 1) % 7));
}

function demoBlock() {
  const T = Training, t = blockToday();
  const date = T.addDays(T.mondayOf(t), 7 * 7 + 6);
  const proj = T.projectRace({ points: state.points, projections: state.summary.projections, label: "Half",
    meters: T.RACES.Half.m, asOf: t, beDistances: Analytics.BE_DISTANCES });
  const goal = proj ? fmtDur(Math.round((proj.s * 0.97) / 60) * 60) : "";
  // Base the demo ramp on the sample's recent volume (the weeks before its made-up start
  // are nearly empty, which would make every target tiny).
  const now = Math.max(10, Math.round(T.recentWeeklyAvg(state.runs, t, 4)));
  return { name: "Demo Half (sample)", distance: "Half", date, start: T.addDays(T.mondayOf(t), -42), goal, demo: true,
    startMiles: Math.round(now * 0.75), peakMiles: Math.round(now * 1.2) };
}

/** The block with everything derived from it, or null when none is set up. */
function currentBlock() {
  const T = Training;
  const saved = BlockStore.get() || (window.coachBlock && window.coachBlock()) || (SAMPLE ? demoBlock() : null);
  if (!saved) return null;
  const today = blockToday();
  const start = saved.start || today;
  const startMiles = +saved.startMiles || Math.max(5, Math.round(T.recentWeeklyAvg(state.runs, start, 4)));
  const peakMiles = +saved.peakMiles || T.defaultPeak(saved.distance, startMiles);
  const race = T.RACES[saved.distance] || T.RACES.Half;
  let weeks = T.planWeeks({ start, race: saved.date, distance: saved.distance, startMiles, peakMiles });
  if (window.applyCoachPlan) weeks = window.applyCoachPlan(weeks);
  const actual = T.actualWeeks(state.runs, weeks);
  const cur = weeks.findIndex((w) => today >= w.start && today <= w.end);
  const goalS = T.parseTime(saved.goal);
  const zones = state.summary.hr_zones && state.summary.hr_zones.zones;
  const hrCeil = +saved.hrCeil || (zones && zones[1] && zones[1].hi) || null;
  return {
    ...saved, start, startMiles, peakMiles, meters: race.m, miles: race.m / T.M_PER_MI,
    weeks, actual, cur, today, goalS, hrCeil,
    daysLeft: T.dayNum(saved.date) - T.dayNum(today),
    over: T.dayNum(saved.date) < T.dayNum(today),
  };
}

/* =================== tab =================== */
let trainingBuilt = false;
function renderTraining() {
  trainingBuilt = true;
  const el = $("#training");
  const B = currentBlock();
  if (!B) { el.innerHTML = setupCtaHtml(); wireSetupCta(el); return; }
  el.innerHTML = `
    <div class="card block-hero" id="tr-hero"></div>
    <div class="card" id="tr-week"></div>
    <div class="card">
      <div class="card-head"><div><h2>Weekly mileage vs. plan</h2>
        <p class="hint">Outlined bars are the plan, filled bars what you ran. Shaded bands are the phases.</p></div>
        <div class="legend-inline"><span><i class="lg-plan"></i>plan</span><span><i class="lg-hit"></i>on target</span><span><i class="lg-miss"></i>under</span></div></div>
      <div id="chart-block" class="chart" style="height:300px"></div>
    </div>
    <div class="grid-2">
      <div class="card" id="tr-paces"></div>
      <div class="card"><h2>Long runs</h2><p class="hint">Longest run each week against the plan's long run.</p>
        <div id="chart-long" class="chart" style="height:270px"></div></div>
    </div>
    <div class="card" id="tr-plan"></div>
    <div class="grid-2">
      <div class="card" id="tr-sessions"></div>
      <div class="card" id="tr-easy"></div>
    </div>`;
  renderBlockHero(B);
  renderWeekCard($("#tr-week"), B);
  drawBlockChart(B);
  renderPaces(B);
  drawLongRuns(B);
  renderPlanTable(B);
  renderSessions(B);
  renderEasyDiscipline(B);
}

function setupCtaHtml() {
  return `<div class="card setup-cta">
    <div class="setup-art" aria-hidden="true">
      <svg viewBox="0 0 120 64" width="120" height="64"><path d="M4 56 C 30 56, 34 22, 60 22 S 92 44, 116 8" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-dasharray="4 7"/><circle cx="116" cy="8" r="5" fill="var(--accent)"/><circle cx="4" cy="56" r="4" fill="var(--muted)"/></svg>
    </div>
    <h2>Set up your training block</h2>
    <p class="hint">Tell it your goal race and it plans weekly mileage to race day, tracks each week against the plan, and turns your current fitness into training paces and a predicted finish time.</p>
    <button class="btn-primary" id="setup-block">Set up block</button>
  </div>`;
}
function wireSetupCta(el) { const b = el.querySelector("#setup-block"); if (b) b.onclick = () => openBlockDialog(); }

/* ---------- hero: countdown, phase timeline, readiness ---------- */
function renderBlockHero(B) {
  const T = Training;
  const spans = T.phaseSpans(B.weeks);
  const first = T.dayNum(B.weeks[0].start), last = T.dayNum(B.weeks[B.weeks.length - 1].end) + 1;
  const pct = Math.max(0, Math.min(100, ((T.dayNum(B.today) - first) / (last - first)) * 100));
  const wk = Math.floor(B.daysLeft / 7), dd = B.daysLeft % 7;
  const goalPace = B.goalS ? B.goalS / B.miles : null;
  const raceDow = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][T.dow(B.date)];
  const countdown = B.over
    ? `<div class="bh-days"><span>Done</span></div><div class="muted">raced ${fmtDate(B.date)}</div>`
    : B.daysLeft === 0 ? `<div class="bh-days"><span>Race day</span></div><div class="muted">Good luck.</div>`
      : `<div class="bh-days"><span class="count" data-v="${B.daysLeft}">${B.daysLeft}</span><small>day${B.daysLeft === 1 ? "" : "s"}</small></div>
         <div class="muted">${wk ? `${wk} wk${wk === 1 ? "" : "s"} ` : ""}${dd ? `${dd} d ` : ""}to go</div>`;
  const ticks = B.weeks.map((w, i) => `<span style="left:${((T.dayNum(w.start) - first) / (last - first)) * 100}%"></span>`).join("");
  const el = $("#tr-hero");
  el.innerHTML = `
    <div class="bh-top">
      <div class="bh-id">
        <div class="eyebrow">${B.demo ? "Demo block · " : "Training block · "}${DIST_NAME[B.distance] || B.distance}${B.weeks.some((w) => w.coach) ? ` · <span class="coach-tag" title="Weekly targets from coach/plan.json">coach plan</span>` : ""}</div>
        <h2 class="bh-name">${escapeHtml(B.name || `${DIST_NAME[B.distance]} on ${fmtDate(B.date)}`)}</h2>
        <div class="bh-date">${raceDow}, ${fmtDate(B.date)}${B.goalS ? ` · goal <b>${fmtDur(B.goalS)}</b> <span class="muted">(${fmtPace(goalPace)}/mi)</span>` : ""}</div>
      </div>
      <div class="bh-count">${countdown}</div>
      <button class="nav-btn bh-edit" id="block-edit" title="Edit the training block">Edit block</button>
    </div>
    <div class="timeline" style="--p:0%">
      <div class="tl-track">${spans.map((s) => `<div class="tl-seg" style="flex:${s.weeks};--c:${PHASE_COLORS[s.phase]}" title="${s.phase}: ${fmtDate(s.from)} – ${fmtDate(s.to)}"><span>${s.phase}</span></div>`).join("")}</div>
      <div class="tl-track tl-fill" aria-hidden="true">${spans.map((s) => `<div class="tl-seg" style="flex:${s.weeks};--c:${PHASE_COLORS[s.phase]}"><span>${s.phase}</span></div>`).join("")}</div>
      <div class="tl-ticks">${ticks}</div>
      ${B.over || pct <= 0 ? "" : `<div class="tl-now${pct < 6 ? " at-start" : pct > 94 ? " at-end" : ""}"><span>Today</span></div>`}
    </div>
    <div class="tl-scale"><span>${fmtDate(B.weeks[0].start).replace(/, \d{4}$/, "")}</span>
      <span>${B.cur >= 0 ? `Week ${B.cur + 1} of ${B.weeks.length} · ${B.weeks[B.cur].phase}` : B.over ? `${B.weeks.length} weeks` : `Starts ${fmtDate(B.weeks[0].start)}`}</span>
      <span>${fmtDate(B.date).replace(/, \d{4}$/, "")}</span></div>
    <div class="bh-tiles">${readinessTiles(B).join("")}</div>`;
  el.querySelector("#block-edit").onclick = () => openBlockDialog();
  // Animate: progress fill sweeps to today, countdown counts down to the real number.
  const tl = el.querySelector(".timeline");
  if (reduceMotion()) tl.style.setProperty("--p", `${pct}%`);
  else requestAnimationFrame(() => requestAnimationFrame(() => tl.style.setProperty("--p", `${pct}%`)));
  el.querySelectorAll(".count").forEach((c) => countUpInt(c, +c.dataset.v));
}

function countUpInt(el, target) {
  if (reduceMotion() || !isFinite(target)) { el.textContent = num(target); return; }
  const dur = 700, t0 = performance.now(), ease = (p) => 1 - Math.pow(1 - p, 3);
  requestAnimationFrame(function tick(now) {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = num(Math.round(target * ease(p)));
    if (p < 1) requestAnimationFrame(tick);
  });
}

// A tiny inline sparkline (no axes) for tiles.
function sparkline(vals, { invert = false, color = "var(--accent)" } = {}) {
  const v = vals.filter((x) => x != null && isFinite(x));
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), W = 96, H = 26, span = hi - lo || 1;
  const pts = vals.map((x, i) => (x == null ? null : [(i / (vals.length - 1)) * W, invert ? ((x - lo) / span) * (H - 4) + 2 : H - 2 - ((x - lo) / span) * (H - 4)]))
    .filter(Boolean);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const lastPt = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>
    <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="2.6" fill="${color}"/></svg>`;
}

function projectionAt(B, asOf) {
  return Training.projectRace({ points: state.points, projections: state.summary.projections,
    label: B.distance, meters: B.meters, asOf, beDistances: Analytics.BE_DISTANCES });
}

function fitnessAt(date) {
  const f = state.summary.fitness || [];
  let last = null;
  for (const d of f) { if (d.date <= date) last = d; else break; }
  return last;
}

function readinessTiles(B) {
  const T = Training;
  const tiles = [];
  const proj = projectionAt(B, B.today);
  // 1. Goal
  tiles.push(tileHtml({
    lbl: "Goal", val: B.goalS ? fmtDur(B.goalS) : "—",
    sub: B.goalS ? `${fmtPace(B.goalS / B.miles)}/mi for ${num(B.miles, 1)} mi` : `<a class="link" data-act="edit">Add a goal time</a>`,
  }));
  // 2. Predicted (and its 8-week trend)
  const trend = [];
  for (let k = 8; k >= 0; k--) { const p = projectionAt(B, T.addDays(B.today, -7 * k)); trend.push(p ? p.s : null); }
  if (proj) {
    const gap = B.goalS ? proj.s - B.goalS : null;
    const tone = gap == null ? "" : gap <= 0 ? "good" : gap / B.goalS < 0.03 ? "warn" : "bad";
    const old = trend.find((x) => x != null);
    tiles.push(tileHtml({
      lbl: "Predicted today", val: fmtDur(proj.s), spark: sparkline(trend, { invert: true, color: "var(--good)" }),
      sub: gap == null ? `${fmtPace(proj.s / B.miles)}/mi` :
        `<span class="tone ${tone}">${gap <= 0 ? `${fmtDur(-gap)} under goal` : `${fmtDur(gap)} to find`}</span>` +
        (old && Math.abs(old - proj.s) >= 5 ? ` · <span class="tone ${old > proj.s ? "good" : "bad"}">${fmtDur(Math.abs(old - proj.s))} ${old > proj.s ? "faster" : "slower"}</span> than 8 wks ago` : ""),
      tip: proj.source === "model" ? "From the pipeline's fitness model: your fastest recent efforts converted to this distance with your personal endurance curve." : `From your best recent effort (${proj.from}) converted with VDOT.`,
    }));
  } else tiles.push(tileHtml({ lbl: "Predicted today", val: "—", sub: "Needs a few GPS runs from the last 90 days." }));
  // 3. Fitness + form
  const f = fitnessAt(B.today), f28 = fitnessAt(T.addDays(B.today, -28));
  if (f) {
    const fr = T.formRead(f.tsb);
    const ctlTrend = (state.summary.fitness || []).filter((d) => d.date <= B.today && d.date >= T.addDays(B.today, -56)).map((d) => d.ctl);
    tiles.push(tileHtml({
      lbl: "Fitness", val: num(f.ctl, 0), spark: sparkline(ctlTrend.filter((_, i) => i % 3 === 0 || i === ctlTrend.length - 1), { color: "var(--easy)" }),
      sub: `${f28 ? `${fmtDelta(f.ctl - f28.ctl, 0)} in 4 wks · ` : ""}form <span class="tone ${fr.tone}">${fr.label}</span>`,
      tip: `Fitness (CTL) is your 42-day training load. Form (TSB ${num(f.tsb, 0)}) = fitness − fatigue. ${fr.note}`,
    }));
  }
  // 4. Load this week
  const a = B.actual[B.cur], prev = B.actual[B.cur - 1];
  const lr = T.loadRead(f && f.acwr);
  const ramp = B.cur > 0 && prev ? T.rampRead(a.miles, prev.miles) : null;
  tiles.push(tileHtml({
    lbl: "Load", val: f && f.acwr != null ? num(f.acwr, 2) : "—",
    sub: `<span class="tone ${lr.tone}">${lr.label}</span>${ramp && ramp.pct != null && a.miles > prev.miles ? ` · ${num(ramp.pct, 0)}% over last week` : ""}`,
    tip: `Acute:chronic workload ratio, last 7 days vs. your 4-week norm. ${lr.note}`,
  }));
  return tiles;
}

function tileHtml({ lbl, val, sub, spark = "", tip = "" }) {
  return `<div class="tile">
    <div class="tile-lbl">${lbl}${tip ? `<span class="info" data-tip="${escapeHtml(tip)}">i</span>` : ""}</div>
    <div class="tile-row"><div class="tile-val">${val}</div>${spark}</div>
    <div class="tile-sub">${sub}</div></div>`;
}

/* ---------- this week ---------- */
/** The week card (Mon–Sun) for the week containing B.today. Works without a block too:
 *  pass { today } and it compares with your 4-week average instead of a plan. */
function renderWeekCard(el, B) {
  const T = Training;
  const today = B ? B.today : blockToday();
  const ws = T.mondayOf(today);
  const wkPlan = B && B.cur >= 0 ? B.weeks[B.cur] : null;
  const runs = state.runs.filter((r) => { const d = r.date.slice(0, 10); return d >= ws && d <= T.addDays(ws, 6); })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const done = runs.reduce((s, r) => s + (r.distance_mi || 0), 0);
  const avg4 = T.recentWeeklyAvg(state.runs, today, 4);
  const target = wkPlan ? wkPlan.target_mi : null;
  const ref = target || avg4 || 0;
  const pct = ref ? Math.min(1, done / ref) : 0;
  const daysLeft = 6 - T.dow(today);
  const longest = runs.reduce((m, r) => (r.distance_mi > (m ? m.distance_mi : 0) ? r : m), null);
  const planNote = wkPlan && wkPlan.note ? wkPlan.note : "";
  const lastRun = state.summary.totals.last;
  const stale = !SAMPLE && T.dayNum(today) - T.dayNum(lastRun) > 2;

  const days = DOW3.map((d, i) => {
    const date = T.addDays(ws, i);
    const dr = runs.filter((r) => r.date.slice(0, 10) === date);
    const planned = wkPlan && wkPlan.days && wkPlan.days[date];
    const cls = [date === today ? "today" : "", date > today ? "future" : "", !dr.length && date < today ? "rest" : ""].join(" ");
    return `<div class="wk-day ${cls}">
      <div class="wk-dow">${d} <span>${+date.slice(8)}</span></div>
      <div class="wk-runs">${dr.map((r) => `<button class="wk-run" data-id="${r.id}" style="--c:${TYPE_COLORS[r.type] || "#888"}" title="${escapeHtml(r.name)} · ${r.type}">
          <b>${num(r.distance_mi, 1)}</b><small>mi</small><i>${r.type}</i></button>`).join("") ||
        (planned ? `<div class="wk-planned${date < today ? " missed" : ""}" title="${date < today ? "Planned, not run" : "Planned"}">${escapeHtml(planned)}</div>` : date < today ? `<div class="wk-rest">rest</div>` : "")}</div>
    </div>`;
  }).join("");

  const R = 30, C = 2 * Math.PI * R;
  const left = target ? Math.max(0, target - done) : null;
  el.innerHTML = `
    <div class="wk-head">
      <div>
        <div class="eyebrow">This week${wkPlan ? ` · week ${B.cur + 1} of ${B.weeks.length} · <span style="color:${PHASE_COLORS[wkPlan.phase]}">${wkPlan.phase}${wkPlan.cutback ? " (cutback)" : ""}</span>` : ""}</div>
        <h2 class="wk-title">${fmtDate(ws).replace(/, \d{4}$/, "")} – ${fmtDate(T.addDays(ws, 6)).replace(/, \d{4}$/, "")}</h2>
        <div class="wk-sub">${runs.length} run${runs.length === 1 ? "" : "s"} · ${fmtHM(runs.reduce((s, r) => s + (r.moving_s || 0), 0))}${wkPlan ? ` · long run planned ${wkPlan.long_mi} mi${longest && longest.distance_mi >= wkPlan.long_mi * 0.9 ? ` <span class="tone good">✓ ${num(longest.distance_mi, 1)} done</span>` : ""}` : ""}</div>
      </div>
      <div class="wk-ring" title="${num(done, 1)} of ${num(ref, 1)} mi">
        <svg viewBox="0 0 72 72" width="84" height="84"><circle cx="36" cy="36" r="${R}" class="ring-bg"/>
          <circle cx="36" cy="36" r="${R}" class="ring-fg${done >= ref * 0.98 && ref ? " full" : ""}" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${C * (1 - pct)}" transform="rotate(-90 36 36)"/></svg>
        <div class="ring-txt"><b>${num(done, 1)}</b><small>of ${num(ref, 0)} mi</small></div>
      </div>
    </div>
    <div class="wk-days">${days}</div>
    <div class="wk-foot">${stale ? `<span class="tone warn">Your data ends ${fmtDate(lastRun)}.</span> Sync new runs (<code>python -m pipeline.strava_api --build</code>) to fill this week in. ` : ""}${
      target ? (left > 0.05 ? `<b>${num(left, 1)} mi</b> to go${daysLeft > 0 ? ` over ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : " today"}.` : `<span class="tone good">Week's target hit.</span>`)
        : `Compared with your 4-week average of ${num(avg4, 1)} mi.`}${planNote ? ` <span class="wk-note">Coach: ${escapeHtml(planNote)}</span>` : ""}</div>`;
  el.querySelectorAll(".wk-run").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
  const fg = el.querySelector(".ring-fg");
  if (fg) {
    if (reduceMotion()) fg.style.strokeDashoffset = fg.dataset.off;
    else requestAnimationFrame(() => requestAnimationFrame(() => (fg.style.strokeDashoffset = fg.dataset.off)));
  }
}

/* ---------- charts ---------- */
const weekStatus = (B, i) => {
  const w = B.weeks[i], a = B.actual[i];
  if (w.start > B.today) return "future";
  if (i === B.cur) return "current";
  return a.miles >= w.target_mi * 0.9 ? "hit" : a.miles >= w.target_mi * 0.75 ? "close" : "miss";
};

function phaseShapes(B) {
  const T = Training;
  const spans = T.phaseSpans(B.weeks);
  const shapes = spans.map((s) => ({ type: "rect", xref: "x", yref: "paper", x0: s.from, x1: T.addDays(s.to, 1), y0: 0, y1: 1,
    fillcolor: PHASE_COLORS[s.phase] + "12", line: { width: 0 }, layer: "below" }));
  if (!B.over) shapes.push({ type: "line", xref: "x", yref: "paper", x0: B.today, x1: B.today, y0: 0, y1: 1, line: { color: css("--accent", "#fc5200"), width: 1.5, dash: "dot" } });
  const ann = spans.map((s) => ({ x: T.isoDay((T.dayNum(s.from) + T.dayNum(s.to) + 1) / 2), y: 1, xref: "x", yref: "paper", yanchor: "bottom",
    text: s.phase, showarrow: false, font: { size: 10.5, color: PHASE_COLORS[s.phase] } }));
  return { shapes, ann };
}

function drawBlockChart(B) {
  const T = Training;
  // Six weeks of history before the block for context, then the block.
  const pre = [];
  for (let k = 6; k >= 1; k--) pre.push({ start: T.addDays(B.weeks[0].start, -7 * k), end: T.addDays(B.weeks[0].start, -7 * k + 6) });
  const preAct = T.actualWeeks(state.runs, pre);
  const mid = (w) => T.addDays(w.start, 3);
  const W = 6.2 * 864e5;
  const hitC = "#fc5200", closeC = "#fc8a4f", missC = isLight() ? "#f3b394" : "#7a3a1a", curC = "#fc5200";
  const colors = B.weeks.map((_, i) => ({ hit: hitC, close: closeC, miss: missC, current: curC, future: "rgba(0,0,0,0)" })[weekStatus(B, i)]);
  const { shapes, ann } = phaseShapes(B);
  const traces = [
    { type: "bar", name: "before", x: pre.map(mid), y: preAct.map((a) => a.miles), width: W * 0.62,
      marker: { color: css("--faint", "#5d636e") }, hovertemplate: "Week of %{x|%b %d}<br>%{y:.1f} mi<extra>before the block</extra>" },
    { type: "bar", name: "plan", x: B.weeks.map(mid), y: B.weeks.map((w) => w.target_mi), width: W,
      marker: { color: "rgba(0,0,0,0)", line: { color: css("--muted", "#8b919c"), width: 1.2 } },
      customdata: B.weeks.map((w) => `${w.phase}${w.cutback ? " · cutback" : ""} · long ${w.long_mi} mi${w.note ? `<br>${escapeHtml(w.note).slice(0, 80)}` : ""}`),
      hovertemplate: "Week of %{x|%b %d}<br>plan %{y} mi<br>%{customdata}<extra></extra>" },
    { type: "bar", name: "actual", x: B.weeks.map(mid), y: B.actual.map((a, i) => (B.weeks[i].start > B.today ? null : a.miles)), width: W * 0.62,
      marker: { color: colors, opacity: B.weeks.map((_, i) => (i === B.cur ? 0.75 : 1)) },
      customdata: B.actual.map((a) => `${a.runs} run${a.runs === 1 ? "" : "s"} · longest ${num(a.long, 1)} mi`),
      hovertemplate: "Week of %{x|%b %d}<br><b>%{y:.1f} mi</b><br>%{customdata}<extra></extra>" },
  ];
  plot("chart-block", traces, {
    barmode: "overlay", showlegend: false, shapes, annotations: ann, bargap: 0,
    margin: { l: 44, r: 12, t: 22, b: 34 },
    xaxis: { type: "date", tickformat: "%b %d", showgrid: false },
    yaxis: { title: "miles", rangemode: "tozero" },
  });
}

function drawLongRuns(B) {
  const T = Training;
  const mid = (w) => T.addDays(w.start, 3);
  const { shapes } = phaseShapes(B);
  const past = B.weeks.map((w, i) => (w.start <= B.today ? i : -1)).filter((i) => i >= 0);
  plot("chart-long", [
    { type: "scatter", mode: "lines", name: "plan", x: B.weeks.map(mid), y: B.weeks.map((w) => w.long_mi),
      line: { color: css("--muted", "#8b919c"), width: 1.5, dash: "dot", shape: "hvh" }, hovertemplate: "plan %{y} mi<extra></extra>" },
    { type: "scatter", mode: "lines+markers", name: "longest run", x: past.map((i) => mid(B.weeks[i])), y: past.map((i) => B.actual[i].long),
      line: { color: TYPE_COLORS.long, width: 2.5, shape: "spline", smoothing: 0.5 },
      marker: { size: 8, color: TYPE_COLORS.long, line: { color: css("--bg-elev", "#121419"), width: 2 } },
      customdata: past.map((i) => B.actual[i].long_id), hovertemplate: "%{x|%b %d}<br><b>%{y:.1f} mi</b><extra>longest run</extra>" },
  ], { showlegend: false, shapes, margin: { l: 40, r: 12, t: 10, b: 34 },
    xaxis: { type: "date", tickformat: "%b %d", showgrid: false }, yaxis: { title: "miles", rangemode: "tozero" } }, true);
}

/* ---------- paces ---------- */
function renderPaces(B) {
  const T = Training;
  const proj = projectionAt(B, B.today);
  const vNow = proj && proj.vdot, vGoal = B.goalS ? T.vdot(B.meters, B.goalS) : null;
  const pNow = vNow && T.trainingPaces(vNow), pGoal = vGoal && T.trainingPaces(vGoal);
  const el = $("#tr-paces");
  if (!pNow && !pGoal) {
    el.innerHTML = `<h2>Training paces</h2><p class="hint">Paces come from your predicted race time. They'll appear once there are a few recent GPS runs.</p>`;
    return;
  }
  const rng = (p) => (p ? `${fmtPace(p.easy[0])}–${fmtPace(p.easy[1])}` : "—");
  const rows = [
    ["Easy", "Conversational. Most of your miles, recovery and long runs.", rng(pNow), rng(pGoal), TYPE_COLORS.easy],
    ["Marathon", "Steady, sustainable. Long-run finishes.", pNow && fmtPace(pNow.marathon), pGoal && fmtPace(pGoal.marathon), TYPE_COLORS.long],
    ["Threshold", "Comfortably hard, about 1-hour race effort. Tempos, cruise intervals.", pNow && fmtPace(pNow.threshold), pGoal && fmtPace(pGoal.threshold), "#9b6bff"],
    ["Interval", "Hard 3–5 min reps at about 5K effort, equal jog recovery.", pNow && fmtPace(pNow.interval), pGoal && fmtPace(pGoal.interval), TYPE_COLORS.workout],
    ["Repetition", "Short, fast, relaxed reps (200–400 m) with full recovery.", pNow && fmtPace(pNow.repetition), pGoal && fmtPace(pGoal.repetition), "#e24b4a"],
  ];
  const eq = vNow ? DIST_ORDER.map((d) => `<span class="badge">${DIST_NAME[d].replace(" marathon", "")} <b>${fmtDur(Math.round(T.raceTime(vNow, T.RACES[d].m)))}</b></span>`).join("") : "";
  el.innerHTML = `<h2>Training paces<span class="info" data-tip="Jack Daniels' VDOT system. Your current VDOT comes from your predicted ${DIST_NAME[B.distance] || ""} time; the goal column is the fitness your goal time implies. Train at the current paces and let them move toward the goal ones.">i</span></h2>
    <p class="hint">Per mile. VDOT ${vNow ? `<b>${num(vNow, 1)}</b> now` : ""}${vGoal ? `${vNow ? ", " : ""}<b>${num(vGoal, 1)}</b> at goal` : ""}.</p>
    <table class="pace-table"><thead><tr><th>Pace</th><th class="num">Now</th>${pGoal ? `<th class="num">At goal</th>` : ""}</tr></thead>
    <tbody>${rows.map(([n, d, a, g, c]) => `<tr><td><span class="pace-name"><i style="background:${c}"></i>${n}</span><span class="pace-desc">${d}</span></td>
      <td class="num">${a || "—"}</td>${pGoal ? `<td class="num muted">${g || "—"}</td>` : ""}</tr>`).join("")}</tbody></table>
    ${eq ? `<div class="sub-h" style="margin-top:14px">Race equivalents today</div><div class="eq-row">${eq}</div>` : ""}`;
}

/* ---------- plan table ---------- */
function renderPlanTable(B) {
  const el = $("#tr-plan");
  const ICON = { hit: ["✓", "good", "On target"], close: ["≈", "warn", "Close"], miss: ["✕", "bad", "Under"], current: ["●", "accent", "This week"], future: ["", "", ""] };
  const totPlan = B.weeks.filter((w) => w.end < B.today).reduce((s, w) => s + w.target_mi, 0);
  const totDone = B.actual.filter((_, i) => B.weeks[i].end < B.today).reduce((s, a) => s + a.miles, 0);
  const hits = B.weeks.filter((w, i) => w.end < B.today && weekStatus(B, i) === "hit").length;
  const past = B.weeks.filter((w) => w.end < B.today).length;
  el.innerHTML = `<div class="card-head"><div><h2>The plan, week by week</h2>
      <p class="hint">${past ? `${hits} of ${past} finished weeks on target · ${num(totDone, 0)} of ${num(totPlan, 0)} planned miles so far.` : "Targets ramp at most 10% a week, with a cutback every fourth week, then a taper."}
      Change the start or peak in <a class="link" data-act="edit">Edit block</a>.</p></div></div>
    <div class="table-wrap"><table class="plan-table">
      <thead><tr><th>Week</th><th>Phase</th><th class="num">Plan</th><th>Ran</th><th class="num">Long run</th><th class="num">Runs</th><th></th></tr></thead>
      <tbody>${B.weeks.map((w, i) => {
        const a = B.actual[i], st = weekStatus(B, i), [ic, tone, tt] = ICON[st];
        const fut = st === "future";
        const pct = Math.min(100, (a.miles / (w.target_mi || 1)) * 100);
        return `<tr class="${st}">
          <td><b>${i + 1}</b> <span class="muted">${fmtDate(w.start).replace(/, \d{4}$/, "")}</span></td>
          <td><span class="phase-tag" style="--c:${PHASE_COLORS[w.phase]}">${w.phase}${w.cutback ? " ↓" : ""}</span>${w.note ? ` <span class="muted plan-note" title="${escapeHtml(w.note)}">${escapeHtml(w.note)}</span>` : ""}</td>
          <td class="num">${w.target_mi}</td>
          <td>${fut ? "" : `<div class="mini-bar"><span style="width:${pct}%" class="${st}"></span></div><span class="mini-val">${num(a.miles, 1)}</span>`}</td>
          <td class="num">${fut ? `<span class="muted">${w.long_mi}</span>` : `${a.long_id ? `<a class="link" data-id="${a.long_id}">${num(a.long, 1)}</a>` : "—"} <span class="muted">/ ${w.long_mi}</span>`}</td>
          <td class="num">${fut ? "" : a.runs}</td>
          <td><span class="tone ${tone}" title="${tt}">${ic}</span></td></tr>`;
      }).join("")}</tbody></table></div>`;
  el.querySelectorAll("a[data-id]").forEach((a) => (a.onclick = () => openRun(a.dataset.id)));
}

/* ---------- key sessions + easy discipline ---------- */
function renderSessions(B) {
  const el = $("#tr-sessions");
  const lo = B.weeks[0].start;
  const runs = state.runs.filter((r) => r.date.slice(0, 10) >= lo && ["workout", "long", "race"].includes(r.type))
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  el.innerHTML = `<h2>Key sessions</h2><p class="hint">Workouts, long runs and races since the block started.</p>
    ${runs.length ? `<div class="sess-list">${runs.map((r) => `<button class="sess" data-id="${r.id}">
      <span class="sess-date">${DOW3[Analytics.dowOf(r.date)]}<b>${+r.date.slice(8, 10)}</b></span>
      <span class="sess-main"><b>${escapeHtml(r.name)}</b><span class="muted">${r.description ? escapeHtml(r.description.slice(0, 60)) : fmtDate(r.date)}</span></span>
      <span class="pill ${r.type}">${r.type}</span>
      <span class="sess-num">${num(r.distance_mi, 1)} mi<small>${fmtPace(r.pace_s)}/mi${r.avg_hr ? ` · ${Math.round(r.avg_hr)} bpm` : ""}</small></span>
    </button>`).join("")}</div>` : `<p class="muted">None yet. They'll show up here as you log them.</p>`}`;
  el.querySelectorAll(".sess").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
}

function renderEasyDiscipline(B) {
  const T = Training, el = $("#tr-easy");
  if (!B.hrCeil) { el.innerHTML = `<h2>Easy days easy</h2><p class="hint">Needs heart-rate data.</p>`; return; }
  const from = T.addDays(B.weeks[0].start, -28);
  const easy = state.runs.filter((r) => (r.type === "easy" || r.type === "recovery") && r.avg_hr && r.date.slice(0, 10) >= from)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const inBlock = T.easyDiscipline(state.runs, B.hrCeil, B.weeks[0].start, B.today);
  const last4 = T.easyDiscipline(state.runs, B.hrCeil, T.addDays(B.today, -28), B.today);
  const pct = inBlock || last4;
  el.innerHTML = `<h2>Easy days easy<span class="info" data-tip="Share of easy and recovery runs whose average heart rate stayed at or under your easy ceiling (${B.hrCeil} bpm: the top of zone 2 unless you set one in Edit block). Easy days that drift hard make the hard days less productive.">i</span></h2>
    <p class="hint">${pct ? `<b class="tone ${pct.pct >= 80 ? "good" : pct.pct >= 60 ? "warn" : "bad"}">${num(pct.pct, 0)}%</b> of easy runs ${inBlock ? "this block" : "in the last 4 weeks"} stayed at or under <b>${B.hrCeil} bpm</b> (${pct.under} of ${pct.n}).` : "No easy runs with heart rate yet."}</p>
    <div id="chart-easy" class="chart" style="height:220px"></div>`;
  if (!easy.length) return;
  const under = easy.map((r) => r.avg_hr <= B.hrCeil);
  plot("chart-easy", [{
    type: "scatter", mode: "markers", x: easy.map((r) => r.date.slice(0, 10)), y: easy.map((r) => r.avg_hr),
    marker: { size: 8, color: under.map((u) => (u ? TYPE_COLORS.easy : TYPE_COLORS.workout)), opacity: 0.85, line: { color: css("--bg-elev", "#121419"), width: 1.5 } },
    customdata: easy.map((r) => r.id), text: easy.map((r) => `${fmtDate(r.date)} · ${num(r.distance_mi, 1)} mi · ${fmtPace(r.pace_s)}/mi`),
    hovertemplate: "%{text}<br><b>%{y:.0f} bpm</b><extra></extra>",
  }], { showlegend: false, margin: { l: 40, r: 12, t: 8, b: 30 },
    shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: B.hrCeil, y1: B.hrCeil, line: { color: css("--good", "#3ccf91"), width: 1.5, dash: "dash" } },
      { type: "line", xref: "x", yref: "paper", x0: B.weeks[0].start, x1: B.weeks[0].start, y0: 0, y1: 1, line: { color: css("--faint", "#5d636e"), width: 1, dash: "dot" } }],
    xaxis: { type: "date", tickformat: "%b %d", showgrid: false }, yaxis: { title: "avg HR" } }, true);
}

/* =================== settings dialog =================== */
function openBlockDialog() {
  const T = Training, dlg = $("#block-dlg"), f = $("#block-form");
  const saved = BlockStore.get();
  const B = saved || (window.coachBlock && window.coachBlock()) || {};
  const today = blockToday();
  let dist = B.distance || "Half";
  const autoStart = Math.round(T.recentWeeklyAvg(state.runs, f.start.value || B.start || today, 4));
  f.name.value = B.name && !B.demo ? B.name : "";
  f.date.value = B.date && !B.demo ? B.date : defaultRaceDate(today);
  f.goal.value = B.goal && !B.demo ? B.goal : "";
  f.start.value = B.start && !B.demo ? B.start : today;
  f.startMiles.value = saved && saved.startMiles ? saved.startMiles : "";
  f.peakMiles.value = saved && saved.peakMiles ? saved.peakMiles : "";
  f.hrCeil.value = saved && saved.hrCeil ? saved.hrCeil : "";
  const zones = state.summary.hr_zones && state.summary.hr_zones.zones;
  f.hrCeil.placeholder = zones && zones[1] ? `auto (${zones[1].hi})` : "auto";
  const paintDist = () => {
    $("#bf-dist").innerHTML = DIST_ORDER.map((d) => `<button type="button" class="${d === dist ? "active" : ""}" data-d="${d}">${DIST_NAME[d].replace(" marathon", "")}</button>`).join("");
    $("#bf-dist").querySelectorAll("button").forEach((b) => (b.onclick = () => { dist = b.dataset.d; paintDist(); hints(); }));
  };
  const hints = () => {
    const s = Math.round(T.recentWeeklyAvg(state.runs, f.start.value || today, 4)) || autoStart || 0;
    f.startMiles.placeholder = `auto (${s})`;
    f.peakMiles.placeholder = `auto (${T.defaultPeak(dist, +f.startMiles.value || s || 5)})`;
    const g = T.parseTime(f.goal.value);
    $("#bf-goal-hint").textContent = g ? `${fmtPace(g / (T.RACES[dist].m / T.M_PER_MI))}/mi` : "h:mm:ss";
  };
  paintDist(); hints();
  f.start.oninput = hints; f.startMiles.oninput = hints; f.goal.oninput = hints;
  $("#bf-remove").style.display = saved ? "" : "none";
  const close = () => dlg.classList.add("hidden");
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!f.date.value) { f.date.focus(); return; }
    if (f.goal.value && T.parseTime(f.goal.value) == null) { f.goal.focus(); return; }
    BlockStore.set({ name: f.name.value.trim(), date: f.date.value, distance: dist, goal: f.goal.value.trim(),
      start: f.start.value || today, startMiles: +f.startMiles.value || null, peakMiles: +f.peakMiles.value || null,
      hrCeil: +f.hrCeil.value || null });
    close(); onBlockChanged();
  };
  $("#bf-remove").onclick = () => { BlockStore.clear(); close(); onBlockChanged(); };
  $("#bf-cancel").onclick = close; $("#block-close").onclick = close;
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  dlg.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  dlg.classList.remove("hidden");
  setTimeout(() => (f.name.value ? f.date : f.name).focus(), 30);
}

function onBlockChanged() {
  if (currentTab() === "training") renderTraining(); else trainingBuilt = false;
  if (window.onBlockChangedHome) window.onBlockChangedHome();
}

// Clicks on "edit" links inside rendered cards.
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-act='edit']");
  if (a) { e.preventDefault(); openBlockDialog(); }
});

/* =================== coach plan (local mode) ===================
 * If coach/plan.json exists (written by /coach, gitignored), it can supply the race and
 * per-week targets, notes and day-by-day sessions. Schema: coach/plan.example.json.
 *   - race: used when you haven't set a block in this browser.
 *   - weeks[]: matched to the block's weeks by their Monday; miles / long override the
 *     generated targets, note and days show on This week and in the plan table. */
window.coachBlock = () => {
  const p = state.coachPlan;
  if (!p || !p.race || !p.race.date || !p.race.distance) return null;
  return { ...p.race, fromCoach: true };
};
window.applyCoachPlan = (weeks) => {
  const p = state.coachPlan;
  if (!p || !Array.isArray(p.weeks) || !p.weeks.length) return weeks;
  const byMon = new Map(p.weeks.filter((w) => w && w.start).map((w) => [Training.mondayOf(w.start), w]));
  return weeks.map((w) => {
    const c = byMon.get(w.start);
    if (!c) return w;
    return { ...w, coach: true,
      target_mi: c.miles != null && isFinite(+c.miles) ? +c.miles : w.target_mi,
      long_mi: c.long != null && isFinite(+c.long) ? +c.long : w.long_mi,
      phase: c.phase && PHASE_COLORS[c.phase] ? c.phase : w.phase,
      note: c.note || w.note, days: c.days || w.days };
  });
};
