/* Training block: the data behind Today (web/today.js) and the pieces of it that are
 * rendered in their own sections: training paces, the plan week by week, key sessions,
 * easy-day discipline, the settings dialog, and the coach-plan overlay. The numbers come from web/training.js (window.Training);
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
// Sparkline per the design rules: the trend in ink 3, the current value as an orange dot.
function sparkline(vals, { invert = false, color = "var(--faint)" } = {}) {
  const v = vals.filter((x) => x != null && isFinite(x));
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), W = 96, H = 26, span = hi - lo || 1;
  const pts = vals.map((x, i) => (x == null ? null : [(i / (vals.length - 1)) * W, invert ? ((x - lo) / span) * (H - 4) + 2 : H - 2 - ((x - lo) / span) * (H - 4)]))
    .filter(Boolean);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const lastPt = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>
    <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="3" fill="var(--accent)"/></svg>`;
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

/* ---------- charts ---------- */
const weekStatus = (B, i) => {
  const w = B.weeks[i], a = B.actual[i];
  if (w.start > B.today) return "future";
  if (i === B.cur) return "current";
  return a.miles >= w.target_mi * 0.9 ? "hit" : a.miles >= w.target_mi * 0.75 ? "close" : "miss";
};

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
    ${runs.length ? `<div class="run-list">${runs.map((r) => runRow(r)).join("")}</div>` : `<p class="muted">None yet. They'll show up here as you log them.</p>`}`;
  el.querySelectorAll(".run-row").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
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
