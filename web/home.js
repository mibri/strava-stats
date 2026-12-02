/* Home tab: what you'd want to see when you open the dashboard mid-block.
 *   1. A header line: the day, your last run, the block countdown and how fresh the data is.
 *   2. This week, day by day (shared with the Training tab, web/block.js).
 *   3. Recent runs | at a glance + form & load.
 *   4. Weekly mileage, the training calendar, photos.
 * Career totals and fun facts live on the Records tab (renderCareer, called from there).
 * Loaded before app.js; uses its helpers (plot, $, state…) at call time. */

let homeMileageRange = "6M";

function renderHome(quiet) {
  renderHomeHead();
  renderWeekCard($("#home-week"), currentBlock());
  renderRecentRuns();
  renderGlance();
  renderFormCard();
  drawHomeMileage();
  setupCalendarMetric();
  if (!quiet) renderPhotoStrip();
}

// The block or the sync state changed: refresh the bits of Home that depend on them.
window.onBlockChangedHome = () => { renderHomeHead(); renderWeekCard($("#home-week"), currentBlock()); };

function renderHomeHead() {
  const T = Training, today = blockToday(), el = $("#home-head");
  const now = new Date();
  const h = now.getHours();
  const greet = SAMPLE ? "Sample runner" : h < 5 ? "Late night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const dayLabel = `${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][T.dow(today)]}, ${fmtDate(today).replace(/, \d{4}$/, "")}`;
  const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
  const last = sorted[sorted.length - 1];
  const ago = last ? T.dayNum(today) - T.dayNum(last.date) : null;
  const agoTxt = ago == null ? "" : ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`;
  const B = currentBlock();
  const lastData = state.summary.totals.last;
  const lag = T.dayNum(todayStr()) - T.dayNum(lastData);
  const fresh = SAMPLE ? "sample" : lag <= 3 ? "good" : lag <= 14 ? "warn" : "bad";
  const blockChip = B
    ? `<a class="chip chip-block" href="#training" title="Open the Training tab"><span class="chip-dot" style="background:${PHASE_COLORS[(B.weeks[B.cur] || B.weeks[0]).phase]}"></span>
        <b>${escapeHtml(B.name || DIST_NAME[B.distance])}</b>${B.over ? " · done" : ` · ${B.daysLeft} days`}${B.cur >= 0 ? ` · wk ${B.cur + 1}/${B.weeks.length} ${B.weeks[B.cur].phase}` : ""}<span class="chip-go">→</span></a>`
    : `<button class="chip chip-block" data-act="edit"><span class="chip-dot" style="background:var(--accent)"></span>Plan a training block<span class="chip-go">→</span></button>`;
  const syncChip = SAMPLE ? "" : `<span class="chip chip-sync ${fresh}" title="${fresh === "good" ? "Up to date" : "To pull new runs: python -m pipeline.strava_api --build (or re-import your export)"}">
      <span class="chip-dot"></span>${fresh === "good" ? "Synced" : "Data ends"} ${fmtDate(lastData).replace(/, \d{4}$/, "")}</span>`;
  el.innerHTML = `<div>
      <div class="eyebrow">${dayLabel}</div>
      <h1 class="home-title">${greet}</h1>
      ${last ? `<div class="home-sub">Last run <a class="link" data-id="${last.id}">${escapeHtml(last.name)}</a> · ${num(last.distance_mi, 1)} mi ${last.type} at ${fmtPace(last.pace_s)}/mi · ${agoTxt}</div>` : ""}
    </div>
    <div class="home-chips">${blockChip}${syncChip}</div>`;
  el.querySelectorAll("a[data-id]").forEach((a) => (a.onclick = () => openRun(a.dataset.id)));
}

function renderRecentRuns() {
  const el = $("#home-recent");
  const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
  const recent = sorted.slice(-7).reverse();
  const maxEffort = Math.max(1, ...recent.map((r) => r.rel_effort || 0));
  el.innerHTML = `<div class="card-head"><div><h2>Recent runs</h2><p class="hint">Your last ${recent.length}. Click one for the details.</p></div>
      <a class="link" href="#runs">All runs →</a></div>
    <div class="sess-list">${recent.map((r) => `<button class="sess recent" data-id="${r.id}">
      <span class="sess-date">${DOW3[Analytics.dowOf(r.date)]}<b>${+r.date.slice(8, 10)}</b></span>
      <span class="sess-main"><b>${escapeHtml(r.name)}</b><span class="muted">${r.description ? escapeHtml(r.description.slice(0, 70)) : `${fmtDate(r.date)}${r.date.length > 10 ? ` · ${r.date.slice(11, 16)}` : ""}`}</span></span>
      <span class="pill ${r.type}">${r.type}</span>
      <span class="sess-num">${num(r.distance_mi, 1)} mi<small>${fmtPace(r.pace_s)}/mi${r.avg_hr ? ` · ${Math.round(r.avg_hr)} bpm` : ""}</small></span>
      <span class="effort-bar" title="Relative effort ${r.rel_effort ? Math.round(r.rel_effort) : "—"}"><i style="height:${Math.round(((r.rel_effort || 0) / maxEffort) * 100)}%;background:${TYPE_COLORS[r.type] || "#888"}"></i></span>
    </button>`).join("")}</div>`;
  el.querySelectorAll(".sess").forEach((b) => (b.onclick = () => openRun(b.dataset.id)));
}

function renderFormCard() {
  const T = Training, el = $("#home-form");
  const today = blockToday();
  const f = fitnessAt(today);
  if (!f) { el.innerHTML = `<h2>Form &amp; load</h2><p class="hint">Not enough data yet.</p>`; return; }
  const fr = T.formRead(f.tsb), lr = T.loadRead(f.acwr);
  const stale = T.dayNum(today) - T.dayNum(f.date) > 3;
  el.innerHTML = `<div class="card-head"><div><h2>Form &amp; load<span class="info" data-tip="Fitness (CTL) is your 42-day average training load; fatigue (ATL) the 7-day average. Form (TSB) = fitness − fatigue. Load is the acute:chronic ratio, the last 7 days against your 4-week norm.">i</span></h2>
      <p class="hint">${stale ? `As of ${fmtDate(f.date)}.` : "Today."} <a class="link" href="#progression">Trends →</a></p></div></div>
    <div class="form-row">
      <div><div class="tile-lbl">Form</div><div class="form-big tone ${fr.tone}">${fr.label}</div><div class="tile-sub">${fr.note}</div></div>
      <div><div class="tile-lbl">Load</div><div class="form-big tone ${lr.tone}">${lr.label}</div><div class="tile-sub">${lr.note}</div></div>
    </div>
    <div class="form-nums"><span><i style="background:#4f93ff"></i>Fitness <b>${num(f.ctl, 0)}</b></span><span><i style="background:#fc5200"></i>Fatigue <b>${num(f.atl, 0)}</b></span>
      <span><i style="background:#45c08a"></i>Form <b>${f.tsb > 0 ? "+" : ""}${num(f.tsb, 0)}</b></span>${f.acwr != null ? `<span>Load <b>${num(f.acwr, 2)}</b></span>` : ""}</div>
    <div id="chart-homeform" class="chart" style="height:120px"></div>`;
  const fit = (state.summary.fitness || []).filter((d) => d.date <= today && d.date >= T.addDays(today, -84));
  plot("chart-homeform", [
    { type: "scatter", mode: "lines", name: "fitness", x: fit.map((d) => d.date), y: fit.map((d) => d.ctl), line: { color: "#4f93ff", width: 2.5, shape: "spline" }, fill: "tozeroy", fillcolor: "rgba(79,147,255,.08)",
      hovertemplate: "%{x|%b %d}<br>fitness %{y:.0f}<extra></extra>" },
    { type: "scatter", mode: "lines", name: "fatigue", x: fit.map((d) => d.date), y: fit.map((d) => d.atl), line: { color: "#fc5200", width: 1.2, shape: "spline" }, opacity: 0.6,
      hovertemplate: "%{x|%b %d}<br>fatigue %{y:.0f}<extra></extra>" },
  ], { showlegend: false, margin: { l: 4, r: 4, t: 4, b: 18 }, hovermode: "x unified",
    xaxis: { type: "date", showgrid: false, tickformat: "%b %d", nticks: 4 }, yaxis: { visible: false, rangemode: "tozero" } });
}

function drawHomeMileage() {
  const el = $("#home-mi-range");
  const R = [["3M", 13], ["6M", 26], ["1Y", 52], ["All", 0]];
  el.innerHTML = R.map(([l]) => `<button class="${l === homeMileageRange ? "active" : ""}" data-r="${l}">${l}</button>`).join("");
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => { homeMileageRange = b.dataset.r; drawHomeMileage(); }));
  const n = R.find(([l]) => l === homeMileageRange)[1];
  const all = state.summary.weekly || [];
  const w = n ? all.slice(-n) : all;
  const avg = rolling(all.map((d) => d.miles), 4).slice(all.length - w.length);
  const B = currentBlock();
  const planX = [], planY = [];
  $("#home-mi-plan").textContent = B ? " and your block's weekly targets (dashes)" : "";
  if (B) B.weeks.forEach((wk) => { if (wk.start >= (w[0] || {}).x && wk.start <= Training.addDays(blockToday(), 28)) { planX.push(wk.start); planY.push(wk.target_mi); } });
  plot("overview-mileage", [
    { type: "bar", name: "miles", x: w.map((d) => d.x), y: w.map((d) => d.miles), marker: { color: "#fc5200" },
      customdata: w.map((d) => d.runs), hovertemplate: "Week of %{x|%b %d}<br><b>%{y:.1f} mi</b> · %{customdata} runs<extra></extra>" },
    { type: "scatter", mode: "lines", name: "4-week average", x: w.map((d) => d.x), y: avg,
      line: { color: css("--text", "#eceef2"), width: 1.5, shape: "spline" }, opacity: 0.55, hovertemplate: "4-wk avg %{y:.1f} mi<extra></extra>" },
    ...(planX.length ? [{ type: "scatter", mode: "markers", name: "plan", x: planX, y: planY,
      marker: { symbol: "line-ew", size: 16, line: { color: css("--muted", "#8b919c"), width: 2 } }, hovertemplate: "plan %{y} mi<extra></extra>" }] : []),
  ], { yaxis: { title: "miles" }, bargap: 0.35, showlegend: false, hovermode: "x unified",
    xaxis: { type: "date", tickformat: "%b %d" }, margin: { l: 44, r: 12, t: 8, b: 34 } });
}

/* Records tab → Career: lifetime totals (counted up) and fun conversions. */
function renderCareer() {
  const t = state.summary.totals;
  const stats = [
    { target: t.miles, d: 0, unit: "mi", lbl: "Total distance" },
    { target: t.runs, d: 0, unit: "", lbl: "Runs logged" },
    { target: t.hours, d: 0, unit: "h", lbl: "Time on feet" },
    { target: t.elev_ft, d: 0, unit: "ft", lbl: "Elevation climbed" },
    { target: t.calories / 1000, d: 1, unit: "k", lbl: "Calories burned" },
  ];
  $("#hero").innerHTML = stats.map((s) => `<div class="stat"><div class="val"></div><div class="lbl">${s.lbl}</div></div>`).join("");
  $("#hero").querySelectorAll(".stat .val").forEach((el, i) => countUp(el, stats[i].target, stats[i].d, stats[i].unit));
  const fun = [
    { e: "🌍", big: `${t.earth_pct}%`, sub: "of the way around the Earth (24,901 mi)" },
    { e: "🏔️", big: `${t.elev_everest}×`, sub: "the height of Mt. Everest climbed" },
    { e: "🍔", big: `${num(t.calories / 540)}`, sub: "Big Macs worth of calories" },
    { e: "🔁", big: `${num(t.miles / 26.219, 1)}`, sub: "marathons of total distance" },
  ];
  $("#funfacts").innerHTML = fun.map((f) =>
    `<div class="fun"><span class="emoji">${f.e}</span><div><div class="big">${f.big}</div><div class="sub">${f.sub}</div></div></div>`).join("");
  const span = `${fmtDate(t.first)} – ${fmtDate(t.last)}`;
  $("#career-span").textContent = `Everything since your first logged run · ${span}`;
}
