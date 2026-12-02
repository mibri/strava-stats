/* Today tab: one page for "where am I, what's this week, how am I doing".
 *
 *   masthead      the race (or "Today"), the countdown, data freshness
 *   season        the block drawn like a race-course profile: plan as a silhouette,
 *                 what you ran filled in orange up to today, phases along the baseline
 *   figures       goal · predicted · fitness · load (or this week / form without a block)
 *   this week     Mon–Sun strip with each run's route glyph, planned sessions, a meter
 *   recent runs   | training paces (block) or weekly mileage (no block)
 *   the plan      week by week; key sessions | easy days easy
 *
 * Block data and the shared sub-renderers (paces, plan table, sessions, easy discipline,
 * the settings dialog) live in web/block.js; numbers in web/training.js. Loaded before
 * app.js; uses its helpers at call time. */

const rgba = (hex, a) => {
  const h = (hex || "#888888").replace("#", "");
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
};
const sdate = (d) => fmtDate(d).replace(/, \d{4}$/, "");
const WEEKDAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

let todayBuilt = false;
function renderToday(quiet) {
  todayBuilt = true;
  const el = $("#today");
  const B = currentBlock();
  el.innerHTML = `
    <div class="masthead" id="t-mast"></div>
    ${B ? `<div class="card season-card">
      <div class="card-head"><div><h2>The season</h2><p class="takeaway" id="t-season-take"></p></div>
        <div class="legend-inline"><span><i class="lg-plan"></i>plan</span><span><i class="lg-you"></i>you</span></div></div>
      <div id="chart-season" class="chart" style="height:250px"></div></div>` : ""}
    <div class="card"><div class="stat-grid kpis" id="t-kpis"></div></div>
    <div class="card" id="t-week"></div>
    <div class="grid-2">
      <div class="card" id="t-recent"></div>
      ${B ? `<div class="card" id="tr-paces"></div>`
        : `<div class="card"><div class="card-head"><div><h2>Weekly mileage</h2><p class="hint">The last 16 weeks, with your 4-week average.</p></div></div>
           <div id="chart-weekly" class="chart wipe" style="height:250px"></div></div>`}
    </div>
    ${B ? `<div class="card" id="tr-plan"></div>
      <div class="grid-2"><div class="card" id="tr-sessions"></div><div class="card" id="tr-easy"></div></div>`
      : `<div class="card setup-cta">
          <h2>Training for something?</h2>
          <p class="hint">Add your goal race and Today becomes a plan: weekly mileage to race day, each week checked against it, training paces from your current fitness, and a predicted finish time.</p>
          <button class="btn-primary" data-act="edit">Plan a training block</button></div>`}`;
  renderMasthead(B);
  if (B) drawSeasonProfile(B);
  renderKpis(B);
  renderWeekStrip($("#t-week"), B);
  renderRecentRuns();
  if (B) { renderPaces(B); renderPlanTable(B); renderSessions(B); renderEasyDiscipline(B); }
  else drawWeekly();
}

/* ---------- masthead ---------- */
function renderMasthead(B) {
  const T = Training, today = blockToday(), el = $("#t-mast");
  const lastData = state.summary.totals.last;
  const lag = T.dayNum(todayStr()) - T.dayNum(lastData);
  const fresh = SAMPLE ? "" : lag <= 3 ? "good" : lag <= 14 ? "warn" : "bad";
  const sync = SAMPLE ? `<span class="sync">sample data</span>`
    : `<span class="sync ${fresh}" title="${fresh === "good" ? "Up to date" : "Pull new runs: python -m pipeline.strava_api --build (or re-import your export)"}"><i></i>${fresh === "good" ? "synced" : "data ends"} ${sdate(lastData)}</span>`;
  const dateLine = `${WEEKDAY[T.dow(today)]}, ${sdate(today)} ${sync}`;
  if (!B) {
    const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
    const last = sorted[sorted.length - 1];
    const ago = last ? T.dayNum(today) - T.dayNum(last.date) : null;
    el.innerHTML = `<div class="mast-left"><div class="mast-date">${dateLine}</div>
        <h1 class="mast-title">Today</h1>
        ${last ? `<div class="mast-sub">Last run <a class="link" data-id="${last.id}">${escapeHtml(last.name)}</a>, ${num(last.distance_mi, 1)} mi ${last.type} at ${fmtPace(last.pace_s)}/mi, ${ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}.</div>` : ""}
      </div>
      <div class="mast-right"><button class="nav-btn" data-act="edit">Plan a training block</button></div>`;
  } else {
    const goalPace = B.goalS ? B.goalS / B.miles : null;
    const w = B.weeks[B.cur];
    const right = B.over
      ? `<div class="figure-xl">Done</div><div class="mast-unit">raced ${sdate(B.date)}</div>`
      : B.daysLeft === 0 ? `<div class="figure-xl">Race day</div><div class="mast-unit">Good luck.</div>`
        : `<div class="figure-xl"><span class="count" data-v="${B.daysLeft}">${B.daysLeft}</span></div>
           <div class="mast-unit">day${B.daysLeft === 1 ? "" : "s"} to go</div>`;
    el.innerHTML = `<div class="mast-left"><div class="mast-date">${dateLine}</div>
        <h1 class="mast-title">${escapeHtml(B.name || `${DIST_NAME[B.distance]} on ${sdate(B.date)}`)}</h1>
        <div class="mast-sub">${DIST_NAME[B.distance] || B.distance} · ${WEEKDAY[T.dow(B.date)]}, ${fmtDate(B.date)}${B.goalS ? ` · goal <b>${fmtDur(B.goalS)}</b> (${fmtPace(goalPace)}/mi)` : ""}
          ${B.demo ? `<span class="muted">· demo block</span>` : B.weeks.some((x) => x.coach) ? `<span class="muted">· plan from your coach</span>` : ""}
          <a class="link mast-edit" data-act="edit">Edit</a></div>
      </div>
      <div class="mast-right">${right}${w ? `<div class="mast-wk">Week ${B.cur + 1} of ${B.weeks.length} · <span style="color:${PHASE_COLORS[w.phase]}">${w.phase}${w.cutback ? ", cutback" : ""}</span></div>` : ""}</div>`;
    el.querySelectorAll(".count").forEach((c) => countUpInt(c, +c.dataset.v));
  }
  el.querySelectorAll("a[data-id]").forEach((a) => (a.onclick = () => openRun(a.dataset.id)));
}

/* ---------- the season: block as a course profile ---------- */
function drawSeasonProfile(B) {
  const T = Training;
  const mid = (w) => T.addDays(w.start, 3);
  const ink3 = css("--faint", "#6f6c65"), accent = css("--accent", "#fc5200"), paper = css("--bg", "#10100e");
  const xs = B.weeks.map(mid);
  const doneIdx = B.weeks.map((w, i) => (w.start <= B.today ? i : -1)).filter((i) => i >= 0);
  const spans = T.phaseSpans(B.weeks);
  const first = B.weeks[0].start, last = T.addDays(B.weeks[B.weeks.length - 1].end, 1);
  const maxY = Math.max(...B.weeks.map((w) => w.target_mi), ...B.actual.map((a) => a.miles)) * 1.18;
  // Phases: a thin effort-ramp band along the baseline, names above it, hairlines between.
  const shapes = spans.map((s) => ({ type: "rect", xref: "x", yref: "paper", x0: s.from, x1: T.addDays(s.to, 1), y0: 0, y1: 0.035,
    fillcolor: PHASE_COLORS[s.phase], line: { width: 0 }, layer: "above" }));
  spans.slice(1).forEach((s) => shapes.push({ type: "line", xref: "x", yref: "paper", x0: s.from, x1: s.from, y0: 0.035, y1: 1,
    line: { color: css("--border-strong", "#35332e"), width: 1 }, layer: "below" }));
  const narrowChart = ($("#chart-season").clientWidth || 900) < 560;   // on phones, only label phases with room
  const ann = spans.filter((s) => s.phase !== "Race" && (!narrowChart || s.weeks >= 3)).map((s) => ({ x: s.from, y: 1, xref: "x", yref: "paper", xanchor: "left", yanchor: "top", xshift: 6, yshift: -2,
    text: s.phase, showarrow: false, font: { size: 11, color: css("--muted", "#a3a098") } }));
  const traces = [
    { type: "scatter", mode: "lines", name: "plan", x: xs, y: B.weeks.map((w) => w.target_mi), fill: "tozeroy",
      line: { color: ink3, width: 1.5, shape: "spline", smoothing: 0.7 }, fillcolor: rgba(ink3, 0.12),
      customdata: B.weeks.map((w) => `${w.phase}${w.cutback ? " · cutback" : ""} · long ${w.long_mi} mi`),
      hovertemplate: "plan <b>%{y} mi</b><br>%{customdata}<extra></extra>" },
  ];
  if (doneIdx.length) {
    traces.push({ type: "scatter", mode: "lines", name: "you", x: doneIdx.map((i) => xs[i]), y: doneIdx.map((i) => B.actual[i].miles),
      fill: "tozeroy", line: { color: accent, width: 2.5, shape: "spline", smoothing: 0.7 }, fillcolor: rgba(accent, 0.16),
      customdata: doneIdx.map((i) => `${B.actual[i].runs} run${B.actual[i].runs === 1 ? "" : "s"}${i === B.cur ? " so far" : ""}`),
      hovertemplate: "you <b>%{y:.1f} mi</b> · %{customdata}<extra></extra>" });
    if (B.cur >= 0) {
      const a = B.actual[B.cur];
      traces.push({ type: "scatter", mode: "markers", x: [xs[B.cur]], y: [a.miles], hoverinfo: "skip", showlegend: false,
        marker: { size: 11, color: accent, line: { color: paper, width: 2.5 } } });
      ann.push({ x: xs[B.cur], y: a.miles, ax: 0, ay: -26, text: `<b>You</b> · ${num(a.miles, 1)} of ${B.weeks[B.cur].target_mi} mi`,
        showarrow: true, arrowcolor: accent, arrowwidth: 1.2, arrowhead: 0, font: { size: 11.5, color: css("--text", "#ecebe6") } });
    }
  }
  shapes.push({ type: "line", xref: "x", yref: "paper", x0: B.date, x1: B.date, y0: 0.035, y1: 0.86, line: { color: css("--text", "#ecebe6"), width: 1.5 } });
  ann.push({ x: B.date, y: 0.86, xref: "x", yref: "paper", xanchor: "right", yanchor: "bottom", xshift: -4, text: `Race · ${sdate(B.date)}`,
    showarrow: false, font: { size: 11, color: css("--text", "#ecebe6") } });
  plot("chart-season", traces, {
    showlegend: false, hovermode: "x unified", shapes, annotations: ann, margin: { l: 40, r: 8, t: 6, b: 28 },
    xaxis: { type: "date", range: [first, last], tickformat: "%b %-d", showgrid: false, hoverformat: "Week of %b %-d" },
    yaxis: { range: [0, maxY], ticksuffix: " mi", nticks: 4 },
  });
  // Takeaway: last full week against the plan, and what's next.
  const lastFull = [...B.weeks.keys()].filter((i) => B.weeks[i].end < B.today).pop();
  const peak = Math.max(...B.weeks.filter((w) => !w.race).map((w) => w.target_mi));
  const peakW = B.weeks.find((w) => w.target_mi === peak);
  const taper = B.weeks.find((w) => w.phase === "Taper");
  let txt = "";
  if (lastFull != null) {
    const a = B.actual[lastFull], w = B.weeks[lastFull], pct = (a.miles / w.target_mi) * 100;
    txt = `Last week: <b>${num(a.miles, 1)}</b> of ${w.target_mi} mi planned ${tkChip(pct >= 90 ? "on target" : pct >= 75 ? "close" : "short", pct >= 90 ? "good" : pct >= 75 ? "warn" : "bad")}. `;
  } else if (B.cur >= 0) txt = `First week of the block. `;
  txt += `The plan peaks at <b>${peak} mi</b> the week of ${sdate(peakW.start)}${taper ? `; taper starts ${sdate(taper.start)}` : ""}.`;
  $("#t-season-take").innerHTML = txt;
}

/* ---------- figures ---------- */
function renderKpis(B) {
  const T = Training, today = blockToday(), el = $("#t-kpis");
  const f = fitnessAt(today), f28 = fitnessAt(T.addDays(today, -28));
  const ctlTrend = (state.summary.fitness || []).filter((d) => d.date <= today && d.date >= T.addDays(today, -56)).filter((_, i, a) => i % 3 === 0 || i === a.length - 1).map((d) => d.ctl);
  const tiles = [];
  if (B) {
    tiles.push(kpi("Goal", B.goalS ? fmtDur(B.goalS) : "—", B.goalS ? `${fmtPace(B.goalS / B.miles)}/mi` : `<a class="link" data-act="edit">add a goal time</a>`));
    const proj = projectionAt(B, today);
    if (proj) {
      const trend = [];
      for (let k = 8; k >= 0; k--) { const p = projectionAt(B, T.addDays(today, -7 * k)); trend.push(p ? p.s : null); }
      const gap = B.goalS ? proj.s - B.goalS : null;
      const old = trend.find((x) => x != null);
      tiles.push(kpi("Predicted today", fmtDur(proj.s),
        (gap == null ? `${fmtPace(proj.s / B.miles)}/mi` : `<span class="tone ${gap <= 0 ? "good" : gap / B.goalS < 0.03 ? "warn" : "bad"}">${gap <= 0 ? `${fmtDur(-gap)} under goal` : `${fmtDur(gap)} to find`}</span>`) +
        (old && Math.abs(old - proj.s) >= 5 ? ` · ${fmtDur(Math.abs(old - proj.s))} ${old > proj.s ? "faster" : "slower"} in 8 wks` : ""),
        sparkline(trend, { invert: true }),
        proj.source === "model" ? "From the pipeline's fitness model: your fastest recent efforts converted to this distance with your personal endurance curve." : `From your best recent effort (${proj.from}), converted with VDOT.`));
    } else tiles.push(kpi("Predicted today", "—", "needs recent GPS runs"));
  } else {
    const ws = T.mondayOf(today);
    const wk = state.runs.filter((r) => r.date.slice(0, 10) >= ws).reduce((s, r) => s + (r.distance_mi || 0), 0);
    const avg = T.recentWeeklyAvg(state.runs, today, 4);
    tiles.push(kpi("This week", `${num(wk, 1)}<span class="unit">mi</span>`, `4-week average ${num(avg, 1)} mi`));
    const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
    const last30 = sorted.filter((r) => T.dayNum(today) - T.dayNum(r.date) < 30);
    tiles.push(kpi("Last 30 days", `${num(last30.reduce((s, r) => s + r.distance_mi, 0), 0)}<span class="unit">mi</span>`, `${last30.length} runs`));
  }
  if (f) {
    const fr = T.formRead(f.tsb), lr = T.loadRead(f.acwr);
    tiles.push(kpi("Fitness", num(f.ctl, 0), `${f28 ? `${f.ctl - f28.ctl >= 0 ? "+" : "−"}${num(Math.abs(f.ctl - f28.ctl), 0)} in 4 wks · ` : ""}form <span class="tone ${fr.tone}">${fr.label.toLowerCase()}</span>`,
      sparkline(ctlTrend), `Fitness (CTL) is your 42-day training load. Form (TSB ${num(f.tsb, 0)}) = fitness − fatigue. ${fr.note}`));
    tiles.push(kpi("Load", f.acwr != null ? num(f.acwr, 2) : "—", `<span class="tone ${lr.tone}">${lr.label}</span>`, "",
      `Acute:chronic workload ratio: the last 7 days against your 4-week norm. ${lr.note}`));
  }
  el.innerHTML = tiles.join("");
}
function kpi(lbl, val, sub, spark = "", tip = "") {
  return `<div class="stat kpi"><div class="lbl">${lbl}${tip ? `<span class="info" data-tip="${escapeHtml(tip)}">i</span>` : ""}</div>
    <div class="kpi-row"><div class="val">${val}</div>${spark}</div><div class="kpi-sub">${sub}</div></div>`;
}

/* ---------- this week ---------- */
function renderWeekStrip(el, B) {
  const T = Training;
  const today = B ? B.today : blockToday();
  const ws = T.mondayOf(today);
  const plan = B && B.cur >= 0 ? B.weeks[B.cur] : null;
  const runs = state.runs.filter((r) => { const d = r.date.slice(0, 10); return d >= ws && d <= T.addDays(ws, 6); })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const done = runs.reduce((s, r) => s + (r.distance_mi || 0), 0);
  const avg4 = T.recentWeeklyAvg(state.runs, today, 4);
  const target = plan ? plan.target_mi : avg4;
  const pct = target ? Math.min(100, (done / target) * 100) : 0;
  const daysLeft = 6 - T.dow(today);
  const left = Math.max(0, (target || 0) - done);
  const longest = runs.reduce((m, r) => (r.distance_mi > (m ? m.distance_mi : 0) ? r : m), null);
  const lastData = state.summary.totals.last;
  const stale = !SAMPLE && T.dayNum(today) - T.dayNum(lastData) > 2;
  const cols = DOW3.map((d, i) => {
    const date = T.addDays(ws, i);
    const dr = runs.filter((r) => r.date.slice(0, 10) === date);
    const planned = plan && plan.days && plan.days[date];
    const cls = date === today ? "today" : date > today ? "future" : "past";
    return `<div class="wk-col ${cls}">
      <div class="wk-h"><span>${d}</span><b>${+date.slice(8)}</b></div>
      ${dr.map((r) => `<button class="wk-item" data-id="${r.id}" title="${escapeHtml(r.name)}">${Glyph.svg(r, 26)}
        <span class="wk-mi"><b>${num(r.distance_mi, 1)}</b> mi</span><span class="pill ${r.type}">${r.type}</span></button>`).join("")}
      ${!dr.length && planned ? `<div class="wk-plan${date < today ? " missed" : ""}" title="${date < today ? "Planned, not run" : "Planned"}">${escapeHtml(planned)}</div>` : ""}
      ${!dr.length && !planned && date < today ? `<div class="wk-rest">rest</div>` : ""}
    </div>`;
  }).join("");
  el.innerHTML = `<div class="card-head">
      <div><h2>This week</h2><p class="hint">${sdate(ws)} – ${sdate(T.addDays(ws, 6))}${plan ? ` · long run planned ${plan.long_mi} mi${longest && longest.distance_mi >= plan.long_mi * 0.9 ? `, <span class="tone good">done</span>` : ""}` : ""}</p></div>
      <div class="wk-meter">
        <div class="wk-fig"><b>${num(done, 1)}</b> <span>of ${num(target, plan ? 1 : 0)} mi${plan ? "" : " (4-wk avg)"}</span></div>
        <div class="meter"><i style="--p:0%" data-p="${pct}%"></i></div>
        <div class="wk-left">${plan ? (left > 0.05 ? `${num(left, 1)} mi to go${daysLeft > 0 ? ` · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : ""}` : `<span class="tone good">target hit</span>`) : `${runs.length} run${runs.length === 1 ? "" : "s"}`}</div>
      </div></div>
    <div class="wk-strip">${cols}</div>
    ${plan && plan.note ? `<p class="wk-note"><span class="muted">Coach</span> ${escapeHtml(plan.note)}</p>` : ""}
    ${stale ? `<p class="wk-note"><span class="tone warn">Your data ends ${fmtDate(lastData)}.</span> Run <code>python -m pipeline.strava_api --build</code> (or re-import) to fill this week in.</p>` : ""}`;
  el.querySelectorAll(".wk-item").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
  const bar = el.querySelector(".meter i");
  if (reduceMotion()) bar.style.setProperty("--p", bar.dataset.p);
  else requestAnimationFrame(() => requestAnimationFrame(() => bar.style.setProperty("--p", bar.dataset.p)));
}

/* ---------- recent runs ---------- */
function runRow(r, { showDesc = true } = {}) {
  return `<button class="run-row" data-id="${r.id}">${Glyph.svg(r, 36)}
    <span class="rr-main"><b>${escapeHtml(r.name)}</b><span class="muted">${DOW3[Analytics.dowOf(r.date)]} ${sdate(r.date)}${showDesc && r.description ? ` · ${escapeHtml(r.description.slice(0, 60))}` : ""}</span></span>
    <span class="pill ${r.type}">${r.type}</span>
    <span class="rr-num"><span><b>${num(r.distance_mi, 1)}</b> mi</span><small>${fmtPace(r.pace_s)}/mi${r.avg_hr ? ` · ${Math.round(r.avg_hr)} bpm` : ""}</small></span></button>`;
}
function renderRecentRuns() {
  const el = $("#t-recent");
  const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
  const recent = sorted.slice(-6).reverse();
  el.innerHTML = `<div class="card-head"><div><h2>Recent runs</h2></div><a class="link" href="#runs">All runs →</a></div>
    <div class="run-list">${recent.map((r) => runRow(r)).join("")}</div>`;
  el.querySelectorAll(".run-row").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
}

/* ---------- weekly mileage (when there's no block) ---------- */
function drawWeekly() {
  const all = state.summary.weekly || [];
  const w = all.slice(-16);
  const avg = rolling(all.map((d) => d.miles), 4).slice(all.length - w.length);
  plot("chart-weekly", [
    { type: "bar", x: w.map((d) => d.x), y: w.map((d) => d.miles), marker: { color: css("--accent", "#fc5200") },
      customdata: w.map((d) => d.runs), hovertemplate: "<b>%{y:.1f} mi</b> · %{customdata} runs<extra></extra>" },
    { type: "scatter", mode: "lines", x: w.map((d) => d.x), y: avg, line: { color: css("--text", "#ecebe6"), width: 2, shape: "spline" },
      hovertemplate: "4-wk avg %{y:.1f} mi<extra></extra>" },
  ], { showlegend: false, bargap: capGap("chart-weekly", w.length), hovermode: "x unified", margin: { l: 40, r: 8, t: 6, b: 28 },
    xaxis: { type: "date", tickformat: "%b %-d", showgrid: false, hoverformat: "Week of %b %-d" }, yaxis: { ticksuffix: " mi", nticks: 4 } });
}

// The block changed (saved, removed, or a coach plan arrived): rebuild Today.
window.onBlockChangedHome = () => renderToday(true);
