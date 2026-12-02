/* Strava Stats dashboard. Reads the pipeline's JSON from ../data/clean/ — or the bundled
 * sample under web/sample/ when opened with ?sample=1 (a no-export demo for new visitors). */
const SAMPLE = new URLSearchParams(location.search).has("sample");
const DATA = SAMPLE ? "sample" : "../data/clean";
const MEDIA = SAMPLE ? "sample/media" : "../data/media";
// Run-type, zone and phase colors live in CSS (docs/DESIGN.md) so they follow the theme;
// readTheme() copies them into these objects, which charts read at render time.
const TYPE_COLORS = { easy: "#257de0", long: "#ee7fac", workout: "#6a4ce2", recovery: "#00b894", race: "#f2a600" };
// Distinct marker shapes so types stay separable where dots overlap.
const TYPE_SYMBOLS = {
  easy: "circle", long: "diamond", workout: "triangle-up",
  recovery: "square", race: "star",
};
const TYPE_GLYPH = { easy: "●", long: "◆", workout: "▲", recovery: "■", race: "★" };
const TYPE_ORDER = ["easy", "long", "workout", "recovery", "race"];
// Theme-aware chart/map colors, read from the active CSS variables (set by the theme
// before this script runs), so charts and tiles match light or dark mode.
const css = (v, fb) => (getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fb);
// `let`, not `const`: switching light/dark re-reads them (readTheme) and re-renders.
let GRID = css("--grid", "#2a313c");
let HOVER_BG = css("--hover-bg", "#1f242d");
let HOVER_FG = css("--hover-fg", "#e7ecf3");
let HOVER_BORDER = css("--hover-border", "#3a424f");
// Basemaps (keyless vector tiles + raster fallbacks) live in basemap.js → addBasemap(map).
const PLOT_FONT = { color: css("--muted", "#8b94a3"), family: "Archivo, -apple-system, Segoe UI, Roboto, sans-serif", size: 11.5 };
function readTheme() {
  Object.keys(TYPE_COLORS).forEach((t) => (TYPE_COLORS[t] = css(`--t-${t}`, TYPE_COLORS[t])));
  ZONE_COLORS.splice(0, 5, ...[1, 2, 3, 4, 5].map((i) => css(`--e${i}`, ZONE_COLORS[i - 1])));
  if (typeof PHASE_COLORS !== "undefined") {
    Object.assign(PHASE_COLORS, { Taper: css("--e1"), Base: css("--e2"), Build: css("--e3"), Peak: css("--e4"), Race: css("--e5") });
  }
  GRID = css("--grid", GRID); HOVER_BG = css("--hover-bg", HOVER_BG);
  HOVER_FG = css("--hover-fg", HOVER_FG); HOVER_BORDER = css("--hover-border", HOVER_BORDER);
  PLOT_FONT.color = css("--muted", PLOT_FONT.color);
}

const state = { runs: [], summary: null, routes: null, points: [],
  sortKey: "date", sortDir: -1, timeframe: "all", dateById: {} };

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const fmtPace = (s) => (s == null || !isFinite(s) ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
// Resolve a "media/<file>" path to an image URL: an object URL from the in-browser
// build (photos cached in IndexedDB), or data/media when running off the Python build.
const mediaUrl = (file) => (state.fromBuild ? (state.photoUrls[file] || "") : `${MEDIA}/${file.replace("media/", "")}`);
const fmtDur = (s) => {
  if (s == null) return "—";
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
};
const num = (n, d = 0) => (n == null || !isFinite(n) ? "—" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
const reduceMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Count a hero number up from 0 to its value on first paint (eased). Tabular figures keep
// the tile from reflowing as digits change. Honors the reduced-motion preference.
function countUp(el, target, decimals, unit) {
  const html = (v) => `${num(v, decimals)}<span class="unit">${unit}</span>`;
  if (reduceMotion() || !isFinite(target)) { el.innerHTML = html(target); return; }
  const dur = 750, t0 = performance.now(), ease = (p) => 1 - Math.pow(1 - p, 3);
  requestAnimationFrame(function tick(now) {
    const p = Math.min(1, (now - t0) / dur);
    el.innerHTML = html(target * ease(p));
    if (p < 1) requestAnimationFrame(tick);
  });
}

function paceAxis(values) {
  const v = values.filter((x) => x != null && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { autorange: "reversed" };
  let lo = v[Math.floor(v.length * 0.02)], hi = v[Math.ceil(v.length * 0.98) - 1];
  if (!(hi > lo)) { hi = v[v.length - 1]; lo = v[0]; }
  const step = [15, 30, 60, 120, 300].find((s) => (hi - lo) / s <= 8) || 600;
  const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
  const tickvals = [], ticktext = [];
  for (let t = start; t <= end; t += step) { tickvals.push(t); ticktext.push(fmtPace(t)); }
  return { range: [end, start], tickvals, ticktext, gridcolor: GRID, zeroline: false };
}

// Shared chart look: hairline grid, no axis lines, small muted ticks, compact titles,
// rounded bars, and a hover card that matches the page surfaces.
// One chart look for the whole app (docs/DESIGN.md §6): horizontal hairline gridlines
// only, no axis lines or zero lines, small ink-2 ticks, compact titles, a top-left legend,
// rounded bar ends, and a hover card that matches the page.
const AXIS = () => ({ gridcolor: GRID, gridwidth: 1, zeroline: false, showline: false, ticks: "", tickfont: { size: 11 },
  title: { font: { size: 11, color: PLOT_FONT.color } }, automargin: true });
const axisWith = (o = {}, isX) => {
  const a = { ...AXIS(), ...(isX ? { showgrid: false } : {}), ...o };
  if (typeof o.title === "string") a.title = { text: o.title, font: { size: 11, color: PLOT_FONT.color } };
  return a;
};
const baseLayout = (over = {}) => {
  const L = {
    paper_bgcolor: "transparent", plot_bgcolor: "transparent",
    font: PLOT_FONT, margin: { l: 52, r: 16, t: 12, b: 36 },
    legend: { orientation: "h", x: 0, xanchor: "left", y: 1.14, font: { size: 11.5, color: css("--muted", "#a3a098") }, itemwidth: 30 },
    hovermode: "closest", barcornerradius: 4,
    hoverlabel: { bgcolor: HOVER_BG, bordercolor: HOVER_BORDER,
      font: { family: PLOT_FONT.family, color: HOVER_FG, size: 12 }, align: "left" },
    ...over,
    xaxis: axisWith(over.xaxis, true), yaxis: axisWith(over.yaxis),
  };
  // Extra axes (small multiples) get the same treatment.
  Object.keys(over).filter((k) => /^[xy]axis\d+$/.test(k)).forEach((k) => (L[k] = axisWith(over[k], k[0] === "x")));
  return L;
};
// Design tokens for traces, read at render time so they follow the theme.
const INK = () => css("--text", "#ecebe6");
const INK2 = () => css("--muted", "#a3a098");
const INK3 = () => css("--faint", "#6f6c65");
const ACC = () => css("--accent", "#fc5200");
const PAPER = () => css("--bg", "#10100e");
const wash = (hex, a = 0.1) => (typeof rgba === "function" ? rgba(hex, a) : hex);
// Markers: >= 8px with a 2px paper-colored ring so they read where they overlap.
const dot = (color, size = 8, extra = {}) => ({ color, size, line: { color: PAPER(), width: 2 }, ...extra });
// Trend line: ink, 2px, gently smoothed.
const trendLine = (color) => ({ color: color || INK(), width: 2, shape: "spline", smoothing: 0.6 });
// Bars never wider than 24px: widen the gap to fit the container (docs/DESIGN.md §6).
const capGap = (id, n, min = 0.35) => {
  const el = document.getElementById(id), w = (el && el.clientWidth) || 900;
  return Math.min(0.85, Math.max(min, 1 - 24 / Math.max(1, (w - 70) / Math.max(1, n))));
};

/* Tall segmented bar: one whole split into parts (<= 6), share printed inside each part
   that has room, legend underneath in block order. Replaces donuts (docs/DESIGN.md §6). */
function segBar(el, parts, { unit = "" } = {}) {
  const tot = parts.reduce((s, p) => s + p.value, 0) || 1;
  el.innerHTML = `<div class="segbar" role="img" aria-label="${parts.map((p) => `${p.label} ${Math.round((p.value / tot) * 100)}%`).join(", ")}">
      ${parts.filter((p) => p.value > 0).map((p) => {
        const pct = (p.value / tot) * 100;
        return `<span style="flex:${p.value};--c:${p.color}" title="${p.label}: ${num(p.value)}${unit} (${Math.round(pct)}%)">${pct >= 9 ? `<b>${Math.round(pct)}%</b>` : ""}</span>`;
      }).join("")}</div>
    <div class="segbar-legend">${parts.filter((p) => p.value > 0).map((p) => `<span><i style="background:${p.color}"></i>${p.label} <b>${num(p.value)}${unit}</b></span>`).join("")}</div>`;
}
const CONFIG = { displayModeBar: false, responsive: true };

/* plot + wire click-to-open-run (points must carry customdata = run id) */
function plot(id, traces, over, clickable) {
  return Plotly.newPlot(id, traces, baseLayout(over), CONFIG).then(() => {
    if (!clickable) return;
    const gd = document.getElementById(id);
    if (gd && gd.on) gd.on("plotly_click", (ev) => {
      const cd = ev.points[0].customdata;
      const rid = Array.isArray(cd) ? cd[0] : cd;
      if (rid != null) openRun(String(rid));
    });
  });
}

function rolling(arr, win) {
  return arr.map((_, i) => {
    const a = arr.slice(Math.max(0, i - win + 1), i + 1).filter((x) => x != null && isFinite(x));
    return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  });
}

/* ---------- boot ---------- */
async function boot() {
  readTheme();                         // pull palette tokens (run types, effort ramp) from CSS
  // Data source: an in-browser build (dropped export, cached in IndexedDB) takes
  // precedence; otherwise fetch the Python pipeline's files from data/clean.
  let build = null;
  if (window.StravaStore && !SAMPLE) { try { build = await window.StravaStore.loadBuild(); } catch (e) { /* none */ } }
  let summary, runs, routes, segments;
  if (build) {
    ({ summary, runs, routes, segments } = build);
  } else {
    try {
      [summary, runs, routes, segments] = await Promise.all([
        fetch(`${DATA}/summary.json`).then((r) => r.json()),
        fetch(`${DATA}/runs.json`).then((r) => r.json()),
        fetch(`${DATA}/routes.geojson`).then((r) => r.json()).catch(() => null),
        fetch(`${DATA}/segments.json`).then((r) => r.json()).catch(() => []),
      ]);
    } catch (e) {
      // No local data and no build → send the user to the importer.
      location.href = "import.html";
      return;
    }
  }
  state.fromBuild = !!build;
  state.summary = summary; state.runs = runs; state.routes = routes; state.points = summary.points || [];
  state.segments = segments || [];

  // For an in-browser build, turn the cached photo blobs into object URLs up front.
  state.photoUrls = {};
  if (build && window.StravaStore) {
    try {
      const blobs = await window.StravaStore.loadAllPhotos();
      for (const f in blobs) state.photoUrls[f] = URL.createObjectURL(blobs[f]);
    } catch (e) { /* photos are optional */ }
  }
  runs.forEach((r) => { const d = r.date.slice(0, 10); if (!state.dateById[d]) state.dateById[d] = r.id; });
  // Local mode: a training plan the coach wrote (coach/plan.json, gitignored). Optional.
  state.coachPlan = SAMPLE ? null : await fetch("../coach/plan.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  renderToday();
  setupTimeframe();
  renderProgression();
  renderRuns();
  setupTabs();
  setupChartReveals();
  setupShortcuts();
  if (SAMPLE) showSampleBanner();
  window.addEventListener("hashchange", route);
  route();
  document.body.dataset.ready = "1";      // lets tests (and you) know boot finished
  // Warm the vector-map library in the background so maps open with tiles ready.
  (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => window.Basemap && Basemap.preload());
}

// Charts start hidden (`chart-pending`, applied before the first paint so there's no
// render-then-blink-out flash) and animate in when their panel is shown — driven by the tab
// switch, not a scroll observer (which fires sluggishly after a display:none→block and would
// leave the panel blank for a beat). Overview re-animates on each visit; progression plays
// exactly once (its reveal class is dropped on animationend so re-showing the tab — which
// restarts CSS animations on display:none→block — can't replay it).
const revealedPanels = new Set();
function setupChartReveals() {
  if (reduceMotion()) return;
  document.querySelectorAll(".chart").forEach((c) => c.classList.add("chart-pending"));
  // Reveal the panel active at load (today) once its hidden state has actually painted.
  requestAnimationFrame(() => requestAnimationFrame(() => revealPanelCharts("today")));
}

function revealPanelCharts(panelId) {
  if (reduceMotion()) return;
  const charts = document.querySelectorAll(`#${panelId} .chart`);
  if (!charts.length) return;
  if (panelId !== "today") {
    if (revealedPanels.has(panelId)) return;
    revealedPanels.add(panelId);
    charts.forEach((el) => {
      el.classList.remove("chart-pending");
      el.classList.add("chart-reveal");
      el.addEventListener("animationend", function off() {
        el.removeEventListener("animationend", off);
        el.classList.remove("chart-reveal");
      });
    });
  } else {
    charts.forEach((el) => {
      el.classList.remove("chart-pending", "chart-reveal");
      void el.offsetWidth;                 // restart the CSS animation on each visit
      el.classList.add("chart-reveal");
    });
  }
}

// Demo banner: make it obvious these aren't your runs, with a one-click path to import.
function showSampleBanner() {
  const b = document.createElement("div");
  b.className = "sample-banner";
  b.innerHTML = `<span><b>Sample data</b> — a fictional runner, so you can explore before importing your own.</span>
    <a class="hdr-btn" href="import.html">↥ Import your Strava export</a>`;
  document.body.prepend(b);
  document.body.classList.add("has-sample-banner");
}

/* ---------- tabs + routing ---------- */
// Every view has a URL: #<tab>, #run/<id>, #compare/<idA>/<idB>. Tabs push history so
// Back walks through them; the run/compare modal is a history entry of its own, so Back
// closes it (and the ✕ button is just "Back" when we opened it).
// Four tabs, one question each (docs/DESIGN.md). Old links keep working via aliases.
const TABS = ["today", "fitness", "records", "runs"];
const TAB_ALIASES = { overview: "today", home: "today", training: "today", trends: "fitness", progression: "fitness", years: "records" };
const RUNS_VIEWS = ["list", "calendar", "map"];
let mapBuilt = false, modalPushed = false;
const currentTab = () => (document.querySelector(".tab.active") || {}).dataset?.tab || "today";

function activateTab(id) {
  const btn = document.querySelector(`.tab[data-tab="${id}"]`);
  if (!btn || btn.classList.contains("active")) return;   // already on this tab — don't re-reveal
  document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
  btn.classList.add("active");
  if (btn.scrollIntoView) btn.scrollIntoView({ block: "nearest", inline: "nearest" });   // phones: tab strip scrolls
  moveInk();
  enterPanel($(`#${id}`));
  // Records / Years render on first visit, once their panel has real width.
  drawCmpBar();
  if (staleTheme.has(id)) { staleTheme.delete(id); rerenderPanel(id); }
  if (id === "records") renderRecords();
  if (id === "runs") setRunsView(state.runsView || "list", true);
  revealPanelCharts(id);
  window.dispatchEvent(new Event("resize"));
}

function go(hash, replace = false) {
  if (replace) { history.replaceState(null, "", hash); route(); }
  else if (location.hash === hash) route();
  else location.hash = hash;                    // → hashchange → route()
}

// Runs has three lenses on the same runs. Each has a URL (#runs, #runs/calendar, #runs/map).
function setRunsView(v, fromTab) {
  if (!RUNS_VIEWS.includes(v)) v = "list";
  state.runsView = v;
  document.querySelectorAll("#runs .runs-view").forEach((el) => el.classList.toggle("hidden", el.dataset.view !== v));
  document.querySelectorAll("#runs-views button").forEach((b) => b.classList.toggle("active", b.dataset.v === v));
  $("#runs").classList.toggle("view-map", v === "map");
  const note = $("#runs-bar-note");
  if (note) note.textContent = v === "list" ? "" : v === "calendar" ? "Every day you ran, shaded by how much. Click a day to open its run." : `${(state.routes && state.routes.features.length) || 0} routes. Click one to open the run.`;
  if (v === "map") {
    if (!mapBuilt) { buildHeatmap(); mapBuilt = true; }
    else if (state.heatmap) state.heatmap.invalidateSize();   // container was hidden: Leaflet's size is stale
  }
  if (v === "calendar" && !state.calBuilt) { state.calBuilt = true; setupCalendarMetric(); }
  drawCmpBar();
  if (!fromTab) window.dispatchEvent(new Event("resize"));
}

function route() {
  const [kind0, a, b] = decodeURIComponent(location.hash.slice(1)).split("/");
  const kind = kind0 === "map" ? "runs" : kind0;
  if (kind0 === "map" || (kind === "runs" && RUNS_VIEWS.includes(a))) state.runsView = kind0 === "map" ? "map" : a;
  else if (kind === "runs") state.runsView = "list";
  if (kind === "run" && a) return renderRun(a);
  if (kind === "compare" && a && b) return renderCompare(a, b);
  if (kind === "pick" && a) { showModal(); return renderComparePicker(a); }
  hideModal();
  modalPushed = false;
  const tab = TAB_ALIASES[kind] || kind;
  if (TABS.includes(tab)) {
    if (tab === "runs" && currentTab() === "runs") setRunsView(state.runsView);
    activateTab(tab);
  }
}

// The active tab sits on a sliding "ink" pill. It glides between tabs; on first paint and
// on resize it jumps (no animation) so it never visibly chases the layout.
function moveInk(instant) {
  const nav = $("#tabs"), btn = nav && nav.querySelector(".tab.active");
  let ink = nav && nav.querySelector(".tab-ink");
  if (!nav || !btn) return;
  if (!ink) { ink = document.createElement("span"); ink.className = "tab-ink no-anim"; nav.prepend(ink); instant = true; }
  if (instant) ink.classList.add("no-anim");
  ink.style.width = `${btn.offsetWidth}px`;
  ink.style.transform = `translateX(${btn.offsetLeft}px)`;
  if (instant) requestAnimationFrame(() => requestAnimationFrame(() => ink.classList.remove("no-anim")));
}

// Cards rise in, lightly staggered, each time a tab is shown.
function enterPanel(panel) {
  panel.classList.add("active");
  if (reduceMotion()) return;
  [...panel.children].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 8)));
  panel.classList.remove("entering");
  void panel.offsetWidth;
  panel.classList.add("entering");
  clearTimeout(panel._enterT);
  panel._enterT = setTimeout(() => panel.classList.remove("entering"), 1000);
}

function setupTabs() {
  moveInk(true);
  window.addEventListener("resize", () => moveInk(true));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveInk(true));
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.onclick = () => { if (!btn.classList.contains("active")) go(`#${btn.dataset.tab}`); };
  });
  // Clicking the logo/wordmark returns to the Overview tab.
  const brand = $("#brand-home");
  const goHome = () => document.querySelector('.tab[data-tab="today"]').click();
  document.querySelectorAll("#runs-views button").forEach((b) => (b.onclick = () => go(b.dataset.v === "list" ? "#runs" : `#runs/${b.dataset.v}`)));
  if (brand) { brand.onclick = goHome; brand.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome(); } }; }
}

/* ---------- light / dark, live ---------- */
// The toggle swaps the theme in place: tokens flip, the visible tab's charts re-render
// with the new colors (other tabs re-render when next shown), maps swap basemap style.
// Where the View Transitions API exists the new theme is revealed as a circle growing
// out of the toggle button.
const staleTheme = new Set();
function rerenderPanel(id) {
  if (id === "today") renderToday(true);
  else if (id === "fitness") renderProgression();
  else if (id === "records" && recordsBuilt) { recordsBuilt = false; yearsBuilt = false; renderRecords(); }
  else if (id === "runs") { drawRows(); if (state.calBuilt) renderCalendar(); }
}
function rethemeAll() {
  readTheme();
  const cur = currentTab();
  TABS.forEach((id) => { if (id !== cur) staleTheme.add(id); });
  rerenderPanel(cur);
  if (!$("#modal").classList.contains("hidden")) route();
  if (window.Basemap) Basemap.refreshTheme();
  // Plotly draws synchronously; give it a tick before the new frame is captured. (Not
  // requestAnimationFrame: rendering is paused inside a view-transition update, so a rAF
  // would stall the transition until the browser's timeout.)
  return new Promise((ok) => setTimeout(ok, 20));
}
function setTheme(next, ev, fromOS) {
  const root = document.documentElement;
  if (!fromOS) try { localStorage.setItem("theme", next); } catch (e) { /* storage blocked */ }
  const apply = () => {
    if (next === "light") root.setAttribute("data-theme", "light"); else root.removeAttribute("data-theme");
    return state.summary ? rethemeAll() : null;
  };
  const from = (ev && ev.currentTarget && ev.currentTarget.getBoundingClientRect ? ev.currentTarget : document.querySelector(".theme-toggle"));
  if (!document.startViewTransition || reduceMotion() || !from) { apply(); return; }
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(apply);
  t.ready.then(() => root.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
    { duration: 650, easing: "cubic-bezier(.2,.8,.2,1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
}
window.setTheme = setTheme;
// Follow the OS setting until the user picks a theme themselves.
if (window.matchMedia) {
  const mq = matchMedia("(prefers-color-scheme: light)");
  const onOS = () => { let saved = null; try { saved = localStorage.getItem("theme"); } catch (e) {} if (!saved) setTheme(mq.matches ? "light" : "dark", null, true); };
  if (mq.addEventListener) mq.addEventListener("change", onOS);
}

/* ---------- keyboard shortcuts ---------- */
function setupShortcuts() {
  const help = $("#help");
  const openHelp = () => help.classList.remove("hidden");
  const closeHelp = () => help.classList.add("hidden");
  $("#help-btn").onclick = openHelp;
  $("#help-close").onclick = closeHelp;
  help.onclick = (e) => { if (e.target === help) closeHelp(); };
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if (!$("#lightbox").classList.contains("hidden")) return;       // lightbox owns the keys
    if (e.key === "Escape") {
      if (!help.classList.contains("hidden")) return closeHelp();
      if (!$("#modal").classList.contains("hidden")) return closeModal();
      return;
    }
    if (typing) return;
    const modalOpen = !$("#modal").classList.contains("hidden") && !$("#modal").classList.contains("closing");
    if (e.key === "?") { e.preventDefault(); return help.classList.contains("hidden") ? openHelp() : closeHelp(); }
    if (modalOpen && state.openRunId && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault(); return stepRun(e.key === "ArrowLeft" ? -1 : 1);
    }
    if (modalOpen && state.openRunId && e.key === "c") return go(`#pick/${state.openRunId}`, true);
    if (modalOpen) return;
    if (/^[1-4]$/.test(e.key)) return go(`#${TABS[+e.key - 1]}`);
    if (e.key === "m") return go("#runs/map");
    if (e.key === "t") return window.toggleTheme && window.toggleTheme();
  });
}

/* ---------- timeframe ---------- */
function setupTimeframe() {
  const opts = [["3M", 3], ["6M", 6], ["1Y", 12], ["All", 0]];
  $("#timeframe-controls").innerHTML = opts.map(([l, m]) =>
    `<button class="${(m === 0 ? "all" : m) == state.timeframe ? "active" : ""}" data-m="${m === 0 ? "all" : m}">${l}</button>`).join("");
  $("#timeframe-controls").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    state.timeframe = b.dataset.m; state.customStart = state.customEnd = null;
    $("#tf-start").value = ""; $("#tf-end").value = "";
    syncTimeframeButtons(); renderProgression();
  }));
  const onDate = () => {
    state.customStart = $("#tf-start").value || null;
    state.customEnd = $("#tf-end").value || null;
    if (state.customStart || state.customEnd) { state.timeframe = null; syncTimeframeButtons(); }
    renderProgression();
  };
  $("#tf-start").onchange = onDate; $("#tf-end").onchange = onDate;
}
function syncTimeframeButtons() {
  $("#timeframe-controls").querySelectorAll("button").forEach((x) =>
    x.classList.toggle("active", x.dataset.m == state.timeframe));
}
function cutoff() {
  if (state.timeframe === "all" || state.timeframe == null) return new Date(0);
  const anchor = new Date(state.summary.totals.last);
  const c = new Date(anchor); c.setMonth(c.getMonth() - Number(state.timeframe)); return c;
}
function inFrame(dateStr) {
  const d = new Date(dateStr);
  if (state.customStart && d < new Date(state.customStart)) return false;
  if (state.customEnd && d > new Date(state.customEnd)) return false;
  if (state.customStart || state.customEnd) return true;
  return d >= cutoff();
}

/* ---------- home: calendar + photos (the rest of Home is in home.js) ---------- */
// The calendar can shade days by miles, time, climb or effort (summed over the day's runs).
const CAL_METRICS = {
  miles: { label: "Miles", hint: "Daily miles", f: (r) => r.distance_mi || 0, fmt: (v) => `${v.toFixed(1)} mi` },
  time: { label: "Time", hint: "Daily time on feet", f: (r) => (r.moving_s || 0) / 60, fmt: (v) => fmtDur(v * 60) },
  climb: { label: "Climb", hint: "Daily elevation gain", f: (r) => r.elev_gain_ft || 0, fmt: (v) => `${num(v)} ft` },
  effort: { label: "Effort", hint: "Daily relative effort", f: (r) => r.rel_effort || 0, fmt: (v) => `effort ${num(v)}` },
};
function setupCalendarMetric() {
  state.calMetric ||= "miles";
  const el = $("#cal-metric");
  el.innerHTML = Object.entries(CAL_METRICS).map(([k, m]) =>
    `<button class="${k === state.calMetric ? "active" : ""}" data-k="${k}">${m.label}</button>`).join("");
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => {
    state.calMetric = b.dataset.k;
    el.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    renderCalendar();
  }));
  renderCalendar();
}

/* GitHub-style daily-mileage calendar — one block per year, newest first (no side-scroll hunt) */
function renderCalendar() {
  const days = state.summary.daily_miles;
  if (!days || !days.length) { $("#calendar").innerHTML = `<span class="muted">No data</span>`; return; }
  const M = CAL_METRICS[state.calMetric || "miles"];
  const byDate = {};
  state.runs.forEach((r) => { const k = r.date.slice(0, 10); byDate[k] = (byDate[k] || 0) + M.f(r); });
  $("#cal-hint").textContent = `${M.hint} — click a day to open the run.`;
  // Scale to the 98th percentile so one monster day doesn't wash out everything else.
  const vals = Object.values(byDate).filter((v) => v > 0).sort((a, b) => a - b);
  const max = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))] : 1;
  // Light mode needs a pale→deep ramp (more miles = darker); the dark-mode ramp goes the
  // other way (more miles = brighter), which would read inverted on a white background.
  // Sequential: the effort ramp, its first step softened toward the paper for "a little".
  const ramp = ["color-mix(in srgb, var(--e1) 45%, var(--bg-elev2))", "var(--e1)", "var(--e3)", "var(--e4)"];
  const color = (mi) => {
    if (mi <= 0) return "var(--bg-elev2)";
    const r = Math.min(1, mi / max);
    return r < 0.25 ? ramp[0] : r < 0.5 ? ramp[1] : r < 0.75 ? ramp[2] : ramp[3];
  };
  const years = [...new Set(days.map((d) => d.date.slice(0, 4)))].sort().reverse();
  const dow = ["M", "", "W", "", "F", "", ""];
  const today = new Date();
  const todayKey = todayStr();

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Sweep timing: each week-column lights up CAL_COL_STEP after the previous, and each
  // year block starts CAL_YEAR_STAGGER after the one above it (newest is on top).
  const CAL_COL_STEP = 9, CAL_YEAR_STAGGER = 110;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const blocks = years.map((yr, yi) => {
    const start = new Date(yr, 0, 1); start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // back to Monday
    const end = new Date(yr, 11, 31); end.setDate(end.getDate() + ((7 - end.getDay()) % 7));        // forward to Sunday
    const cells = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const delay = yi * CAL_YEAR_STAGGER + Math.floor(cells.length / 7) * CAL_COL_STEP; // column = cells/7
      if (d.getFullYear() != yr || d > today) { cells.push(`<div class="cal-cell future" style="--cal-d:${delay}ms"></div>`); continue; }
      const k = iso(d); const mi = byDate[k] || 0;
      const click = state.dateById[k] ? ` data-id="${state.dateById[k]}"` : "";
      cells.push(`<div class="cal-cell${mi > 0 ? " has" : ""}${k === todayKey ? " today" : ""}"${click} title="${k}: ${M.fmt(mi)}" style="--cal-d:${delay}ms;background:${color(mi)}"></div>`);
    }
    const ncols = Math.round(cells.length / 7);
    // place each month label at the week-column where its 1st falls
    const monthCols = MONTHS.map((_, m) => Math.floor((new Date(yr, m, 1) - start) / (7 * 864e5)) + 1);
    return `<div class="cal-year">
      <div class="cal-year-label">${yr}</div>
      <div class="cal-months" style="grid-template-columns:repeat(${ncols},1fr)">${MONTHS.map((m, i) => `<span class="cal-month" style="grid-column:${monthCols[i]}">${m}</span>`).join("")}</div>
      <div class="cal-row"><div class="cal-dow">${dow.map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="cal-grid" style="grid-template-columns:repeat(${ncols},1fr)">${cells.join("")}</div></div>
    </div>`;
  }).join("");

  const calEl = $("#calendar");
  calEl.innerHTML = blocks +
    `<div class="cal-legend">Less ${ramp.map((c) => `<i style="background:${c}"></i>`).join("")} More</div>`;
  calEl.querySelectorAll(".cal-cell.has[data-id]").forEach((c) => (c.onclick = () => openRun(c.dataset.id)));

  // Run the day-by-day sweep only once the calendar is actually on screen (it usually sits
  // below the fold) so the animation isn't wasted before the user scrolls to it. Without
  // the class — or under reduced motion — the cells simply render in place.
  if (window.IntersectionObserver && !reduceMotion()) {
    const io = new IntersectionObserver((entries, obs) => {
      entries.forEach((e) => { if (e.isIntersecting) { calEl.classList.add("cal-in-view"); obs.disconnect(); } });
    }, { threshold: 0.08 });
    io.observe(calEl);
  }
}

function renderPhotoStrip() {
  const photos = state.summary.photos || [];
  if (!photos.length) { $("#photos-card").style.display = "none"; return; }
  const shuffled = [...photos].sort(() => Math.random() - 0.5).slice(0, 30);
  state.lbSet = shuffled;
  $("#photo-strip").innerHTML = shuffled.map((p, i) =>
    `<img src="${mediaUrl(p.file)}" loading="lazy" data-i="${i}" title="${escapeHtml(p.name)} · ${p.date}" />`).join("");
  $("#photo-strip").querySelectorAll("img").forEach((img) =>
    (img.onclick = () => openLightbox(state.lbSet, +img.dataset.i)));
}

/* ---------- lightbox ---------- */
function openLightbox(set, i) {
  state.lbCur = { set, i };
  const p = set[i];
  $("#lb-img").src = mediaUrl(p.file);
  $("#lb-cap").innerHTML = `${escapeHtml(p.name)} · ${p.date} — <a data-id="${p.id}">open run ↗</a>`;
  $("#lb-cap a").onclick = () => { closeLightbox(); openRun(p.id); };
  $("#lightbox").classList.remove("hidden");
}
function lbStep(d) { const c = state.lbCur; if (!c) return; openLightbox(c.set, (c.i + d + c.set.length) % c.set.length); }
function closeLightbox() { $("#lightbox").classList.add("hidden"); state.lbCur = null; }
$("#lb-close").onclick = closeLightbox;
$("#lb-prev").onclick = () => lbStep(-1);
$("#lb-next").onclick = () => lbStep(1);
$("#lightbox").onclick = (e) => { if (e.target.id === "lightbox") closeLightbox(); };
document.addEventListener("keydown", (e) => {
  if ($("#lightbox").classList.contains("hidden")) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") lbStep(-1);
  if (e.key === "ArrowRight") lbStep(1);
});

/* ---------- fitness (formerly progression) ---------- */
function renderProgression() {
  const s = state.summary;
  const pts = state.points.filter((p) => inFrame(p.date));
  const w = s.weekly.filter((d) => inFrame(d.x));
  const fit = s.fitness.filter((d) => inFrame(d.date));
  const dateAxis = { type: "date", tickformat: "%b %-d", hoverformat: "%b %-d, %Y" };

  // Weekly volume: your miles (orange) and the 4-week average (ink).
  plot("chart-volume", [
    { type: "bar", name: "miles", x: w.map((d) => d.x), y: w.map((d) => d.miles), marker: { color: ACC() },
      hovertemplate: "Week of %{x|%b %-d}<br><b>%{y:.1f} mi</b><extra></extra>" },
    { type: "scatter", mode: "lines", name: "4-week average", x: w.map((d) => d.x), y: rolling(w.map((d) => d.miles), 4),
      line: trendLine(), hovertemplate: "4-wk avg %{y:.1f} mi<extra></extra>" },
  ], { bargap: capGap("chart-volume", w.length), xaxis: dateAxis, yaxis: { ticksuffix: " mi", nticks: 5 } });

  drawRaces();

  // Fitness and fatigue share a unit, so one axis; form goes on its own chart below.
  plot("chart-fitness", [
    { type: "scatter", mode: "lines", name: "Fitness (CTL)", x: fit.map((d) => d.date), y: fit.map((d) => d.ctl),
      line: { color: ACC(), width: 2.5 }, fill: "tozeroy", fillcolor: wash(ACC(), 0.08), hovertemplate: "fitness <b>%{y:.0f}</b><extra></extra>" },
    { type: "scatter", mode: "lines", name: "Fatigue (ATL)", x: fit.map((d) => d.date), y: fit.map((d) => d.atl),
      line: { color: INK3(), width: 1.5 }, hovertemplate: "fatigue %{y:.0f}<extra></extra>" },
  ], { hovermode: "x unified", xaxis: dateAxis, yaxis: { nticks: 5 } });
  plot("chart-form", [
    { type: "scatter", mode: "lines", name: "Form (TSB)", x: fit.map((d) => d.date), y: fit.map((d) => d.tsb), fill: "tozeroy",
      line: { color: INK(), width: 1.5 }, fillcolor: wash(INK3(), 0.18), hovertemplate: "%{x|%b %-d}<br>form <b>%{y:.0f}</b><extra></extra>" },
  ], { showlegend: false, margin: { l: 52, r: 16, t: 6, b: 30 }, xaxis: dateAxis, yaxis: { nticks: 4, zeroline: true, zerolinecolor: INK3(), zerolinewidth: 1 },
    shapes: [{ type: "rect", xref: "paper", x0: 0, x1: 1, y0: -30, y1: -10, fillcolor: wash(css("--warn", "#f0b440"), 0.07), line: { width: 0 }, layer: "below" }],
    annotations: [{ xref: "paper", x: 1, y: -10, yanchor: "top", xanchor: "right", text: "building", showarrow: false, font: { size: 10.5, color: INK2() } }] });

  // Load balance (ACWR) with the sweet-spot and spike bands.
  const acwr = fit.filter((d) => d.acwr != null);
  plot("chart-acwr", [
    { type: "scatter", mode: "lines", x: acwr.map((d) => d.date), y: acwr.map((d) => d.acwr),
      line: { color: INK(), width: 2 }, hovertemplate: "%{x|%b %-d}<br>ACWR <b>%{y:.2f}</b><extra></extra>" },
  ], {
    showlegend: false, xaxis: dateAxis,
    shapes: [
      { type: "rect", xref: "paper", x0: 0, x1: 1, y0: 0.8, y1: 1.3, fillcolor: wash(css("--good", "#3ccf91"), 0.1), line: { width: 0 }, layer: "below" },
      { type: "rect", xref: "paper", x0: 0, x1: 1, y0: 1.5, y1: 3, fillcolor: wash(css("--bad", "#f0605a"), 0.08), line: { width: 0 }, layer: "below" },
    ],
    annotations: [
      { xref: "paper", x: 1, y: 1.3, yanchor: "top", xanchor: "right", text: "balanced", showarrow: false, font: { size: 10.5, color: INK2() } },
      { xref: "paper", x: 1, y: 1.5, yanchor: "bottom", xanchor: "right", text: "spike", showarrow: false, font: { size: 10.5, color: INK2() } },
    ],
    yaxis: { range: [0, Math.max(2, ...acwr.map((d) => d.acwr)) + 0.2], nticks: 5 },
  });

  drawEF("chart-ef", pts.filter((p) => ["easy", "long", "recovery"].includes(p.type) && p.ef != null), "ef", "efficiency");
  drawEF("chart-hill", pts.filter((p) => p.ef_gap != null && p.elev_pm >= 40), "ef_gap", "climb-adjusted efficiency");

  state.curPts = pts;
  if (!state.paceControlsBuilt) { setupPaceControls(); state.paceControlsBuilt = true; }
  drawPaceChart();

  // Durability: long-run drift, under 5% shaded as "solid".
  const dec = pts.filter((p) => p.decoup != null && ["long", "easy"].includes(p.type) && p.dist >= 8);
  plot("chart-decoup", [
    { type: "scatter", mode: "markers", name: "long runs", x: dec.map((p) => p.date), y: dec.map((p) => p.decoup),
      marker: dot(INK3(), 9), customdata: dec.map((p) => p.id),
      text: dec.map((p) => `${p.date} · ${p.dist} mi`), hovertemplate: "%{text}<br>drift <b>%{y:.1f}%</b><extra></extra>" },
    { type: "scatter", mode: "lines", name: "trend", x: dec.map((p) => p.date), y: rolling(dec.map((p) => p.decoup), 5), line: trendLine(ACC()), hoverinfo: "skip" },
  ], {
    shapes: [{ type: "rect", xref: "paper", x0: 0, x1: 1, y0: -3, y1: 5, fillcolor: wash(css("--good", "#3ccf91"), 0.09), line: { width: 0 }, layer: "below" }],
    xaxis: dateAxis, yaxis: { ticksuffix: "%", nticks: 5 },
  }, true);

  const cad = pts.filter((p) => p.cadence != null);
  plot("chart-cadence", [
    { type: "scatter", mode: "markers", name: "runs", x: cad.map((p) => p.date), y: cad.map((p) => p.cadence),
      marker: dot(INK3(), 8), customdata: cad.map((p) => p.id),
      text: cad.map((p) => `${p.date} · ${p.dist} mi`), hovertemplate: "%{text}<br><b>%{y:.0f} spm</b><extra></extra>" },
    { type: "scatter", mode: "lines", name: "trend", x: cad.map((p) => p.date), y: rolling(cad.map((p) => p.cadence), 8), line: trendLine(ACC()), hoverinfo: "skip" },
  ], { xaxis: dateAxis, yaxis: { ticksuffix: " spm", nticks: 5 } }, true);

  // Heat: easy runs in their color, everything else in ink 3, with the fitted line.
  const hot = pts.filter((p) => p.temp_f != null && p.pace_s != null);
  const he = hot.filter((p) => p.type === "easy"), ho = hot.filter((p) => p.type !== "easy");
  const lf = Analytics.linFit(he.map((p) => p.temp_f), he.map((p) => p.pace_s));
  const tx = he.map((p) => p.temp_f), tLo = Math.min(...tx), tHi = Math.max(...tx);
  plot("chart-temp", [
    { type: "scatter", mode: "markers", name: "other runs", x: ho.map((p) => p.temp_f), y: ho.map((p) => p.pace_s), marker: dot(INK3(), 7, { opacity: 0.6 }),
      customdata: ho.map((p) => p.id), text: ho.map((p) => `${p.date} · ${p.type} · ${fmtPace(p.pace_s)}/mi`), hovertemplate: "%{text}<br>%{x:.0f}°F<extra></extra>" },
    { type: "scatter", mode: "markers", name: "easy runs", x: tx, y: he.map((p) => p.pace_s), marker: dot(TYPE_COLORS.easy, 9),
      customdata: he.map((p) => p.id), text: he.map((p) => `${p.date} · ${fmtPace(p.pace_s)}/mi`), hovertemplate: "%{text}<br>%{x:.0f}°F<extra></extra>" },
    ...(lf.n >= 6 && tHi > tLo ? [{ type: "scatter", mode: "lines", name: "easy trend", x: [tLo, tHi], y: [lf.intercept + lf.slope * tLo, lf.intercept + lf.slope * tHi],
      line: { color: INK(), width: 2 }, hoverinfo: "skip" }] : []),
  ], { xaxis: { ticksuffix: "°F", showgrid: false }, yaxis: { ...paceAxis(hot.map((p) => p.pace_s)) } }, true);

  drawPatterns();
  drawZones();

  // Easy/hard balance: one whole split by run type, as a segmented bar.
  const counts = {};
  pts.forEach((p) => (counts[p.type] = (counts[p.type] || 0) + 1));
  segBar($("#chart-balance"), TYPE_ORDER_SEG.filter((t) => counts[t]).map((t) => ({ label: t, value: counts[t], color: TYPE_COLORS[t] })), { unit: "" });

  renderTakeaways(pts, w, fit);
  setupSectionNav();
  if (!state.paceCurveBuilt) {   // the pace curve has its own windows, independent of the timeframe
    state.paceCurveBuilt = true;
    setupPaceCurve(state.effortRecs || (state.effortRecs = Analytics.effortsByRun(state.points, state.summary.pr_progression)));
  }
}
// Run types in the validated adjacency order (docs/DESIGN.md §3) for stacked/segmented forms.
const TYPE_ORDER_SEG = ["recovery", "easy", "long", "workout", "race"];

// Efficiency: each run as an ink-3 dot, the trend in orange (the story is the trend).
function drawEF(id, pts, key, label) {
  const y = pts.map((p) => p[key] * 1000);
  plot(id, [
    { type: "scatter", mode: "markers", name: "runs", x: pts.map((p) => p.date), y, marker: dot(INK3(), 8),
      customdata: pts.map((p) => p.id), text: pts.map((p) => `${p.date} · ${p.dist} mi · ${p.hr ? Math.round(p.hr) : "—"} bpm`),
      hovertemplate: `%{text}<br>${label} <b>%{y:.1f}</b><extra></extra>` },
    { type: "scatter", mode: "lines", name: "trend", x: pts.map((p) => p.date), y: rolling(y, 8), line: trendLine(ACC()), hoverinfo: "skip" },
  ], { xaxis: { type: "date", tickformat: "%b %-d" }, yaxis: { nticks: 5 } }, true);
}

// When you run: ink-3 bars with your peak day and hour picked out in orange and labeled.
function drawPatterns() {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dowRuns = Array(7).fill(0), hours = Array(24).fill(0);
  state.runs.filter((r) => inFrame(r.date)).forEach((r) => {
    dowRuns[Analytics.dowOf(r.date)]++;
    const h = Analytics.hourOf(r.date); if (h != null) hours[h]++;
  });
  const emph = (arr) => { const m = Math.max(...arr); return arr.map((v) => (v === m && m > 0 ? ACC() : INK3())); };
  const topLabel = (arr, xs) => { const m = Math.max(...arr), i = arr.indexOf(m); return m ? [{ x: xs[i], y: m, text: `<b>${m}</b>`, showarrow: false, yanchor: "bottom", yshift: 2, font: { size: 11, color: INK() } }] : []; };
  plot("chart-dow", [{ type: "bar", x: names, y: dowRuns, marker: { color: emph(dowRuns) }, hovertemplate: "%{x}<br><b>%{y} runs</b><extra></extra>" }],
    { margin: { l: 36, r: 8, t: 14, b: 28 }, bargap: 0.45, showlegend: false, annotations: topLabel(dowRuns, names), yaxis: { nticks: 4 } });
  const hx = hours.map((_, h) => fmtHour(h));
  plot("chart-hour", [{ type: "bar", x: hx, y: hours, marker: { color: emph(hours) }, hovertemplate: "%{x}<br><b>%{y} runs</b><extra></extra>" }],
    { margin: { l: 36, r: 8, t: 14, b: 28 }, bargap: 0.3, showlegend: false, annotations: topLabel(hours, hx),
      xaxis: { tickvals: hx.filter((_, h) => h % 3 === 0) }, yaxis: { nticks: 4 } });
}

function setupPaceControls() {
  const present = TYPE_ORDER_SEG.filter((t) => state.runs.some((r) => r.type === t));
  if (!state.paceTypes) { state.paceTypes = new Set(present.filter((t) => t !== "race")); state.paceTrend = true; }
  const el = $("#pace-controls");
  el.innerHTML = present.map((t) => {
    const on = state.paceTypes.has(t);
    return `<button class="type-chip ${on ? "on" : ""}" data-t="${t}"><span class="glyph" style="color:${on ? TYPE_COLORS[t] : "var(--faint)"}">●</span>${t}</button>`;
  }).join("") +
    `<label class="trend-toggle"><input type="checkbox" id="pace-trend-cb" ${state.paceTrend ? "checked" : ""}/> trend lines</label>`;
  el.querySelectorAll(".type-chip").forEach((b) => (b.onclick = () => {
    const t = b.dataset.t;
    state.paceTypes.has(t) ? state.paceTypes.delete(t) : state.paceTypes.add(t);
    if (!state.paceTypes.size) state.paceTypes.add(t);
    setupPaceControls(); drawPaceChart();
  }));
  $("#pace-trend-cb").onchange = (e) => { state.paceTrend = e.target.checked; drawPaceChart(); };
}

// Pace by run type as small multiples: one panel per type on a shared pace axis, so five
// types never share one scatter (docs/DESIGN.md §3, the all-pairs cap).
function drawPaceChart() {
  const pts = state.curPts || [];
  const types = TYPE_ORDER_SEG.filter((t) => state.paceTypes.has(t) && pts.some((p) => p.type === t));
  const traces = [], ann = [], over = {};
  const n = Math.max(1, types.length), gap = 0.03, wdt = (1 - gap * (n - 1)) / n;
  const yAx = paceAxis(pts.filter((p) => types.includes(p.type)).map((p) => p.pace_s));
  types.forEach((ty, i) => {
    const p = pts.filter((x) => x.type === ty).sort((a, b) => (a.date < b.date ? -1 : 1));
    const xa = i ? `x${i + 1}` : "x";
    const x0 = i * (wdt + gap);
    over[i ? `xaxis${i + 1}` : "xaxis"] = { domain: [x0, x0 + wdt], type: "date", tickformat: "%b", nticks: 3, anchor: "y" };
    traces.push({ type: "scatter", mode: "markers", xaxis: xa, yaxis: "y", x: p.map((q) => q.date), y: p.map((q) => q.pace_s),
      marker: dot(TYPE_COLORS[ty], 7, { opacity: state.paceTrend ? 0.55 : 0.9 }),
      customdata: p.map((q) => q.id), text: p.map((q) => `${q.date} · ${q.dist} mi · ${fmtPace(q.pace_s)}/mi`), hovertemplate: `%{text}<extra>${ty}</extra>` });
    if (state.paceTrend && p.length >= 4) {
      const win = Math.min(10, Math.max(3, Math.round(p.length / 4)));
      traces.push({ type: "scatter", mode: "lines", xaxis: xa, yaxis: "y", x: p.map((q) => q.date), y: rolling(p.map((q) => q.pace_s), win), line: trendLine(), hoverinfo: "skip" });
    }
    const med = Analytics.median(p.slice(-8).map((q) => q.pace_s));
    ann.push({ xref: "paper", yref: "paper", x: x0, y: 1.02, xanchor: "left", yanchor: "bottom", showarrow: false,
      text: `<b>${ty[0].toUpperCase() + ty.slice(1)}</b>  ${med ? `${fmtPace(med)}/mi lately` : ""}`, font: { size: 11.5, color: INK() } });
  });
  plot("chart-pace", traces, { showlegend: false, annotations: ann, margin: { l: 52, r: 8, t: 26, b: 30 },
    ...over, yaxis: { ...yAx } }, true);
}

let raceDist = null;
function drawRaces() {
  const prog = state.summary.pr_progression || {};
  const proj = state.summary.projections || {};
  const RACE_DISTS = ["1 mi", "5k", "10k", "Half", "Marathon"];
  const dists = RACE_DISTS.filter((d) => (prog[d] && prog[d].length) || (proj[d] && proj[d].length));
  if (!dists.length) return;
  // The goal line and default distance come from your training block, if you have one.
  const B = typeof currentBlock === "function" ? currentBlock() : null;
  if (!raceDist || !dists.includes(raceDist)) raceDist = B && dists.includes(B.distance) ? B.distance : dists.includes("Marathon") ? "Marathon" : dists[dists.length - 1];
  $("#race-controls").innerHTML = dists.map((d) => `<button class="${d === raceDist ? "active" : ""}" data-d="${d}">${d}</button>`).join("");
  $("#race-controls").querySelectorAll("button").forEach((b) => (b.onclick = () => { raceDist = b.dataset.d; drawRaces(); }));

  const efforts = (prog[raceDist] || []).filter((p) => inFrame(p.date));
  let b1 = Infinity; const prLine = [];
  efforts.forEach((p) => { if (p.time_s < b1) { b1 = p.time_s; prLine.push(p); } });
  const projAll = (proj[raceDist] || []).filter((p) => inFrame(p.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const GOAL = B && B.goalS && B.distance === raceDist ? B.goalS : null;
  const traces = [];
  if (efforts.length) {
    traces.push({ type: "scatter", mode: "markers", name: "efforts", x: efforts.map((p) => p.date), y: efforts.map((p) => p.time_s),
      marker: dot(INK3(), 7, { opacity: 0.6 }), customdata: efforts.map((p) => p.id),
      text: efforts.map((p) => `${p.date} · ${p.time}`), hovertemplate: "%{text}<extra></extra>" });
    traces.push({ type: "scatter", mode: "lines+markers", name: "your best", x: prLine.map((p) => p.date), y: prLine.map((p) => p.time_s),
      line: { color: INK(), width: 2, shape: "hv" }, marker: dot(INK(), 8),
      customdata: prLine.map((p) => p.id), text: prLine.map((p) => `best ${p.time}`), hovertemplate: "%{x}<br><b>%{text}</b><extra></extra>" });
  }
  if (projAll.length) {
    traces.push({ type: "scatter", mode: "lines", name: "predicted now", x: projAll.map((p) => p.date), y: projAll.map((p) => p.proj_s),
      line: { color: ACC(), width: 2.5, shape: "spline" },
      text: projAll.map((p) => `predicted ${fmtDur(p.proj_s)}`), hovertemplate: "%{x}<br><b>%{text}</b><extra></extra>" });
  }
  const effSorted = efforts.map((p) => p.time_s).sort((a, b) => a - b);
  const projVals = projAll.map((p) => p.proj_s);
  const lows = [b1, GOAL, ...projVals].filter((x) => x != null && isFinite(x));
  let yLo = Math.min(...lows, ...(effSorted.length ? [effSorted[0]] : []));
  let yHi = Math.max(effSorted.length ? effSorted[Math.floor(effSorted.length * 0.9)] : 0, GOAL || 0, ...projVals);
  yLo *= 0.985; yHi *= 1.02;
  const xsAll = [...efforts.map((p) => p.date), ...projAll.map((p) => p.date)].sort();
  const shapes = [], ann = [];
  if (GOAL && xsAll.length) {
    shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, y0: GOAL, y1: GOAL, line: { color: INK2(), width: 1.5, dash: "dash" } });
    ann.push({ xref: "paper", x: 0, y: GOAL, xanchor: "left", yanchor: "bottom", text: `goal ${fmtDur(GOAL)}`, showarrow: false, font: { size: 11, color: INK2() } });
  }
  if (projAll.length) {
    const L = projAll[projAll.length - 1];
    ann.push({ x: L.date, y: L.proj_s, text: `<b>${fmtDur(L.proj_s)}</b>`, xanchor: "left", xshift: 6, showarrow: false, font: { size: 11.5, color: INK() } });
  }
  const ticks = []; for (let t = Math.ceil(yLo / 300) * 300; t <= yHi; t += (yHi - yLo > 3600 ? 900 : 300)) ticks.push(t);
  if (typeof tkRaces === "function" && document.querySelector('.takeaway[data-for="chart-races"]')) tkRaces();
  plot("chart-races", traces, { shapes, annotations: ann, margin: { l: 60, r: 56, t: 12, b: 36 },
    xaxis: { type: "date", tickformat: "%b %-d" },
    yaxis: { range: [yHi, yLo], tickvals: ticks, ticktext: ticks.map(fmtDur) },
  }, true);
}

// Zones are ordered by effort, so they ride the effort ramp; value printed at each bar tip.
function drawZones() {
  const hz = state.summary.hr_zones;
  if (!hz || !hz.zones) { Plotly.purge("chart-zones"); return; }
  const z = hz.zones;
  plot("chart-zones", [{
    type: "bar", orientation: "h", y: z.map((x) => `${x.zone} ${x.label}`), x: z.map((x) => x.time_h),
    marker: { color: ZONE_COLORS }, customdata: z.map((x) => x.runs), width: 0.55,
    text: z.map((x) => `${x.time_h} h`), textposition: "outside", textfont: { size: 11, color: INK2() }, cliponaxis: false,
    hovertemplate: "%{y}<br><b>%{x:.1f} h</b> · %{customdata} runs<extra></extra>",
  }], { margin: { l: 96, r: 40, t: 8, b: 30 }, showlegend: false,
    xaxis: { ticksuffix: " h", showgrid: true, title: `HR max est. ${hz.hrmax}` }, yaxis: { showgrid: false, autorange: "reversed" } });
}

/* ---------- runs table ---------- */
function renderRuns() {
  const sel = $("#run-type");
  [...new Set(state.runs.map((r) => r.type))].forEach((t) => {
    const o = document.createElement("option"); o.value = t; o.textContent = t; sel.appendChild(o);
  });
  const ysel = $("#run-year");
  [...new Set(state.runs.map((r) => r.date.slice(0, 4)))].sort().reverse().forEach((y) => {
    const o = document.createElement("option"); o.value = y; o.textContent = y; ysel.appendChild(o);
  });
  $("#run-search").oninput = drawRows;
  sel.onchange = drawRows;
  ysel.onchange = drawRows;
  document.querySelectorAll("#runs-table th[data-sort]").forEach((th) => {
    th.onclick = () => {
      const k = th.dataset.sort;
      state.sortDir = state.sortKey === k ? -state.sortDir : (k === "name" || k === "type" ? 1 : -1);
      state.sortKey = k; drawRows();
    };
  });
  // Compare mode: a checkbox column; picking two runs offers "Compare A vs B".
  state.cmpSel = [];
  $("#cmp-toggle").onclick = () => {
    const on = !$("#runs-table").classList.contains("compare-mode");
    $("#runs-table").classList.toggle("compare-mode", on);
    $("#cmp-toggle").classList.toggle("active", on);
    $("#cmp-toggle").setAttribute("aria-pressed", String(on));
    if (!on) state.cmpSel = [];
    drawRows(); drawCmpBar();
  };
  drawRows();
}

function drawCmpBar() {
  const bar = $("#cmp-bar");
  const on = $("#runs-table").classList.contains("compare-mode") && currentTab() === "runs" && (state.runsView || "list") === "list";
  if (!on) { bar.classList.add("hidden"); return; }
  const sel = state.cmpSel.map((id) => state.runs.find((r) => r.id === id)).filter(Boolean);
  const label = (r) => `${escapeHtml(r.name)} <span class="muted">${r.date.slice(0, 10)}</span>`;
  bar.innerHTML = sel.length === 2
    ? `<span>${label(sel[0])} <b>vs</b> ${label(sel[1])}</span><button class="draw-cta" id="cmp-go">Compare →</button><button class="nav-btn" id="cmp-clear">Clear</button>`
    : `<span>${sel.length ? `${label(sel[0])} — pick one more run` : "Pick two runs to compare"}</span>${sel.length ? `<button class="nav-btn" id="cmp-clear">Clear</button>` : ""}`;
  bar.classList.remove("hidden");
  if ($("#cmp-go")) $("#cmp-go").onclick = () => openCompare(sel[0].id, sel[1].id);
  if ($("#cmp-clear")) $("#cmp-clear").onclick = () => { state.cmpSel = []; drawRows(); drawCmpBar(); };
}

function drawRows() {
  const q = $("#run-search").value.toLowerCase();
  const ty = $("#run-type").value;
  const yr = $("#run-year").value;
  let rows = state.runs.filter((r) =>
    (!ty || r.type === ty) && (!yr || r.date.startsWith(yr)) &&
    (!q || (r.name + " " + (r.description || "") + " " + r.date.slice(0, 10)).toLowerCase().includes(q)));
  const k = state.sortKey, dir = state.sortDir;
  rows.sort((a, b) => {
    let x = a[k], y = b[k];
    if (k === "date") { x = a.date; y = b.date; }
    if (typeof x === "string") return x.localeCompare(y) * dir;
    return ((x ?? -Infinity) - (y ?? -Infinity)) * dir;
  });
  document.querySelectorAll("#runs-table th[data-sort]").forEach((th) => {
    th.classList.toggle("sorted", th.dataset.sort === k);
    th.dataset.dir = th.dataset.sort === k ? (dir > 0 ? "asc" : "desc") : "";
  });
  $("#run-count").textContent = `${rows.length} runs`;
  const picked = new Set(state.cmpSel || []);
  $("#runs-table tbody").innerHTML = rows.map((r) => `
    <tr data-id="${r.id}" class="${picked.has(r.id) ? "picked" : ""}">
      <td class="cmp-col"><input type="checkbox" aria-label="select for comparison" ${picked.has(r.id) ? "checked" : ""} /></td>
      <td>${r.date.slice(0, 10)}</td>
      <td>${escapeHtml(r.name)}${r.n_photos ? ` <span class="photo-mark" title="${r.n_photos} photo${r.n_photos === 1 ? "" : "s"}"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>` : ""}${r.exclude_prog ? ` <span class="muted" title="excluded from progression charts">⊘</span>` : ""}${r.description ? ` <span class="muted">· ${escapeHtml(r.description.slice(0, 40))}</span>` : ""}</td>
      <td><span class="pill ${r.type}">${r.type}</span></td>
      <td class="num">${r.distance_mi.toFixed(2)}</td>
      <td class="num">${fmtPace(r.pace_s)}</td>
      <td class="num">${fmtPace(r.gap_pace_s)}</td>
      <td class="num">${r.avg_hr ? Math.round(r.avg_hr) : "—"}</td>
      <td class="num">${num(r.elev_gain_ft)}</td>
      <td class="num">${r.rel_effort ? Math.round(r.rel_effort) : "—"}</td>
    </tr>`).join("");
  // Totals for whatever the filters currently show.
  const mi = rows.reduce((s, r) => s + (r.distance_mi || 0), 0);
  const secs = rows.reduce((s, r) => s + (r.moving_s || 0), 0);
  const ft = rows.reduce((s, r) => s + (r.elev_gain_ft || 0), 0);
  const hrRows = rows.filter((r) => r.avg_hr && r.moving_s);
  const hrW = hrRows.reduce((s, r) => s + r.moving_s, 0);
  const hr = hrW ? hrRows.reduce((s, r) => s + r.avg_hr * r.moving_s, 0) / hrW : null;
  $("#runs-foot").innerHTML = rows.length ? `<tr>
    <td class="cmp-col"></td><td colspan="3"><b>Total</b> <span class="muted">· ${fmtDur(secs)} moving</span></td>
    <td class="num"><b>${num(mi, 1)}</b></td><td class="num">${fmtPace(mi ? secs / mi : null)}</td><td class="num"></td>
    <td class="num">${hr ? Math.round(hr) : "—"}</td><td class="num">${num(ft)}</td><td class="num"></td></tr>` : "";
  const compare = $("#runs-table").classList.contains("compare-mode");
  document.querySelectorAll("#runs-table tbody tr").forEach((tr) => (tr.onclick = () => {
    if (!compare) return openRun(tr.dataset.id);
    const id = tr.dataset.id, sel = state.cmpSel;
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else { sel.push(id); if (sel.length > 2) sel.shift(); }
    drawRows(); drawCmpBar();
  }));
}
const escapeHtml = (s) => (s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- run detail modal ---------- */
// One per-run detail blob ({ stream, best_efforts, photos, ... }), from the in-browser
// build's IndexedDB store or the Python build's streams/<id>.json. Used by both the run
// modal and the drawn-segment matcher.
async function loadStream(id) {
  return state.fromBuild && window.StravaStore
    ? await window.StravaStore.loadStream(id)
    : await fetch(`${DATA}/streams/${id}.json`).then((x) => x.json()).catch(() => null);
}

let detailMap = null;
const ZONE_COLORS = ["#f19463", "#ec7239", "#dd5416", "#b0400f", "#7a2c0a"];   // effort ramp; see readTheme

// Modal plumbing shared by the run view, the compare picker and the compare view.
// The modal is a sheet that slides in from the right and slides back out on close.
let sheetCloseT = null;
function showModal() {
  const m = $("#modal");
  clearTimeout(sheetCloseT);
  m.classList.remove("hidden", "closing");
  document.body.classList.add("sheet-open");
}
function hideModal() {
  const m = $("#modal");
  state.openRunId = null;
  if (m.classList.contains("hidden")) return;
  const done = () => {
    m.classList.add("hidden"); m.classList.remove("closing");
    $("#modal-box").classList.remove("wide");
    $("#sheet-actions").innerHTML = "";
    document.body.classList.remove("sheet-open");
    if (detailMap) { detailMap.remove(); detailMap = null; }
  };
  if (reduceMotion()) return done();
  m.classList.add("closing");
  clearTimeout(sheetCloseT);
  sheetCloseT = setTimeout(done, 250);
}
function closeModal() {
  if (modalPushed) { modalPushed = false; history.back(); }       // we pushed the entry: pop it
  else go(`#${currentTab()}`, true);
}
// Public entry points (charts, tables, the map…) navigate; route() does the rendering.
function openModalRoute(hash) {
  const open = !$("#modal").classList.contains("hidden");
  if (!open) modalPushed = true;
  go(hash, open);            // inside the modal, swap views without stacking history
}
function openRun(id) { openModalRoute(`#run/${id}`); }
function openCompare(a, b) { openModalRoute(`#compare/${a}/${b}`); }

// Chronological neighbours, for ← / → in the run view.
function stepRun(dir) {
  const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
  const i = sorted.findIndex((r) => r.id === state.openRunId);
  const next = sorted[i + dir];
  if (next) openRun(next.id);
}

// "How does this run stack up": all-time and year ranks, best efforts that are
// records, and where the pace sits among runs of the same type.
function runContext(r) {
  const out = [];
  const ord = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]}`;
  const yr = r.date.slice(0, 4);
  const inYear = state.runs.filter((x) => x.date.startsWith(yr));
  const dRank = Analytics.rankOf(r.distance_mi, state.runs.map((x) => x.distance_mi));
  const dRankY = Analytics.rankOf(r.distance_mi, inYear.map((x) => x.distance_mi));
  if (dRank <= 10) out.push(["", dRank === 1 ? "Longest run ever" : `${ord(dRank)} longest run ever`]);
  else if (dRankY <= 3) out.push(["", dRankY === 1 ? `Longest run of ${yr}` : `${ord(dRankY)} longest of ${yr}`]);
  const eRank = Analytics.rankOf(r.elev_gain_ft, state.runs.map((x) => x.elev_gain_ft));
  if (r.elev_gain_ft > 0 && eRank <= 10) out.push(["", eRank === 1 ? "Most climbing ever" : `${ord(eRank)} most climbing ever`]);
  // Best efforts that were all-time or year records when run.
  const recs = state.effortRecs || (state.effortRecs = Analytics.effortsByRun(state.points, state.summary.pr_progression));
  const mine = recs.find((x) => x.id === r.id);
  if (mine) {
    const all = Object.fromEntries(Analytics.paceCurve(recs).map((p) => [p.label, p]));
    const year = Object.fromEntries(Analytics.paceCurve(recs, `${yr}-01-01`, `${yr}-12-31`).map((p) => [p.label, p]));
    const allPR = [], yrPR = [];
    for (const [label] of Analytics.BE_DISTANCES) {
      if (mine.be[label] == null) continue;
      if (all[label] && all[label].id === r.id) allPR.push(label);
      else if (year[label] && year[label].id === r.id) yrPR.push(label);
    }
    if (allPR.length) out.push(["", `All-time best ${allPR.join(", ")}`]);
    if (yrPR.length) out.push(["", `${yr}'s best ${yrPR.join(", ")}`]);
  }
  // Pace percentile among runs of the same type (and similar distance, ±50%).
  const peers = state.runs.filter((x) => x.type === r.type && x.id !== r.id && x.pace_s &&
    x.distance_mi >= r.distance_mi * 0.5 && x.distance_mi <= r.distance_mi * 1.5);
  if (r.pace_s && peers.length >= 8) {
    const slower = peers.filter((x) => x.pace_s > r.pace_s).length / peers.length;
    const pct = Math.round(slower * 100);
    if (pct >= 60) out.push(["", `Faster than ${pct}% of similar ${r.type} runs`]);
    else if (pct <= 25) out.push(["", `Easier than ${100 - pct}% of similar ${r.type} runs`]);
  }
  return out;
}

// Time in each HR zone for this run, as a stacked bar (zones from the summary's max).
function zoneBarHtml(st) {
  const hz = state.summary.hr_zones;
  if (!hz || !hz.zones || !st.hr || !st.t) return "";
  const secs = Analytics.hrZoneTime(st.t, st.hr, hz.zones);
  const tot = secs.reduce((a, b) => a + b, 0);
  if (tot < 60) return "";
  const segs = hz.zones.map((z, i) => {
    const pct = (secs[i] / tot) * 100;
    return pct > 0 ? `<span style="width:${pct}%;background:${ZONE_COLORS[i]}" title="${z.zone} ${z.label}: ${fmtDur(secs[i])} (${Math.round(pct)}%)"></span>` : "";
  }).join("");
  const legend = hz.zones.map((z, i) => secs[i] > 0
    ? `<span><i style="background:${ZONE_COLORS[i]}"></i>${z.zone} ${z.label} <b>${fmtDur(secs[i])}</b></span>` : "").join("");
  return `<div class="fc-card zone-card"><h3>Time in heart-rate zones</h3>
    <div class="zone-bar">${segs}</div><div class="zone-legend">${legend}</div></div>`;
}

/* Route coloring: the track as short segments colored by pace (vs. this run's median:
 * orange = faster, blue = slower), heart-rate zone, or grade (the terrain-bar colors). */
const GRADE_BANDS = [[-Infinity, -8, "#3f72c4", "steep ↓"], [-8, -3, "#6f9fe0", "↓"], [-3, 3, "#8b94a3", "flat"],
  [3, 8, "#fc8a4f", "↑"], [8, Infinity, "#fc5200", "steep ↑"]];
function lerpColor(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
function routeTrack(d) {
  // Prefer the index-aligned trajectory (lat/lon/pace/hr share one index); fall back to
  // the display stream when its latlng lines up with the other arrays.
  const tr = d && d.traj, st = (d && d.stream) || {};
  let pts = null;
  if (tr && tr.lat && tr.lat.length > 1) {
    pts = tr.lat.map((la, i) => ({ ll: [la, tr.lon[i]], dist: tr.dist_mi?.[i], pace: tr.pace_s?.[i], hr: tr.hr?.[i] }));
  } else if (st.latlng && st.latlng.length > 1 && st.dist_mi && st.latlng.length === st.dist_mi.length) {
    pts = st.latlng.map((ll, i) => ({ ll, dist: st.dist_mi[i], pace: st.pace_s?.[i], hr: st.hr?.[i] }));
  }
  if (!pts) return null;
  // Elevation from the display stream, resampled onto the track's distances → grade.
  if (st.elev_ft && st.dist_mi && pts[0].dist != null) {
    const el = Analytics.resample(st.dist_mi, st.elev_ft, pts.map((p) => p.dist));
    pts.forEach((p, i) => (p.elev = el[i]));
    const W = 0.03;                                           // grade over ~50 m
    let j = 0, k = 0;
    for (let i = 0; i < pts.length; i++) {
      while (j < pts.length - 1 && pts[j].dist < pts[i].dist + W) j++;
      while (k < i && pts[k].dist < pts[i].dist - W) k++;
      const a = pts[k], b = pts[j];
      const dd = (b.dist - a.dist) * 5280;
      pts[i].grade = dd > 20 && a.elev != null && b.elev != null ? ((b.elev - a.elev) / dd) * 100 : null;
    }
  }
  // Light smoothing of pace so GPS jitter doesn't paint confetti.
  const sm = rolling(pts.map((p) => p.pace), 7);
  pts.forEach((p, i) => (p.paceS = sm[i]));
  return pts;
}
function colorTrack(pts, metric) {
  if (metric === "pace") {
    const v = pts.map((p) => p.paceS).filter((x) => x != null && isFinite(x)).sort((a, b) => a - b);
    if (v.length < 10) return null;
    const med = v[Math.floor(v.length / 2)];
    const span = Math.max(15, (v[Math.floor(v.length * 0.9)] - v[Math.floor(v.length * 0.1)]) / 2);
    return {
      color: (p) => {
        if (p.paceS == null) return "#8b94a3";
        const t = Math.max(-1, Math.min(1, (med - p.paceS) / span));   // +1 = fast
        return t >= 0 ? lerpColor("#8b94a3", "#fc5200", t) : lerpColor("#8b94a3", "#3f72c4", -t);
      },
      legend: `<span>slower ${fmtPace(med + span)}</span><span class="grad" style="background:linear-gradient(90deg,#3f72c4,#8b94a3,#fc5200)"></span>
        <span>${fmtPace(med - span)} faster</span><span class="muted">· median ${fmtPace(med)}/mi</span>`,
    };
  }
  if (metric === "hr") {
    const z = state.summary.hr_zones && state.summary.hr_zones.zones;
    if (!z || !pts.some((p) => p.hr != null)) return null;
    const zi = (h) => z.findIndex((q) => h >= (q.lo || 0) && (q.hi == null || h < q.hi));
    return {
      color: (p) => (p.hr == null ? "#8b94a3" : ZONE_COLORS[Math.max(0, zi(p.hr))]),
      legend: z.map((q, i) => `<span><i style="background:${ZONE_COLORS[i]}"></i>${q.zone}</span>`).join(""),
    };
  }
  if (metric === "grade") {
    if (!pts.some((p) => p.grade != null)) return null;
    return {
      color: (p) => (p.grade == null ? "#8b94a3" : GRADE_BANDS.find(([lo, hi]) => p.grade >= lo && p.grade < hi)[2]),
      legend: GRADE_BANDS.map(([, , c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join(""),
    };
  }
  return null;
}

async function renderRun(id) {
  const r = state.runs.find((x) => x.id === id);
  if (!r) return;
  state.openRunId = id;
  const d = await loadStream(id);
  if (state.openRunId !== id) return;        // user moved on while this was loading
  const be = d && d.best_efforts || {};
  const beHtml = Object.entries(be).map(([k, v]) => `<span class="be">${k} <b>${v.t}</b></span>`).join("");
  const photos = (d && d.photos) || [];
  const photoSet = photos.map((f) => ({ file: f, name: r.name, date: r.date.slice(0, 10), id: r.id }));
  const photoHtml = photos.length
    ? `<div class="detail-photos">${photos.map((f, i) => `<img src="${mediaUrl(f)}" data-i="${i}" />`).join("")}</div>` : "";
  const st = d && d.stream || {};
  const formClimbHtml = buildFormClimb(d, r);
  const ctx = runContext(r);
  const sorted = state.runsByDate || (state.runsByDate = [...state.runs].sort((a, b) => (a.date < b.date ? -1 : 1)));
  const idx = sorted.findIndex((x) => x.id === id);

  $("#modal-box").classList.remove("wide");
  $("#sheet-actions").innerHTML = `
    <button class="nav-btn icon-btn" id="run-prev" ${idx > 0 ? "" : "disabled"} title="Older run (←)" aria-label="Older run">‹</button>
    <button class="nav-btn icon-btn" id="run-next" ${idx < sorted.length - 1 ? "" : "disabled"} title="Newer run (→)" aria-label="Newer run">›</button>
    <span class="sheet-title">${idx + 1} of ${sorted.length}</span>
    <span class="grow"></span>
    <button class="nav-btn accent" id="run-compare" title="Compare with another run (c)">⇄ Compare</button>`;
  const when = (() => {
    const [d, t] = r.date.split(" ");
    const dow = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][Analytics.dowOf(d)];
    return `${dow}, ${fmtDate(d)}${t ? ` · ${t}` : ""}`;
  })();
  const sec = [
    [fmtPace(r.gap_pace_s), "/mi GAP"], [r.cadence ? Math.round(r.cadence) : null, "spm"],
    [num(r.elev_gain_ft), "ft climb"], [r.max_hr ? Math.round(r.max_hr) : null, "max HR"],
    [r.rel_effort ? Math.round(r.rel_effort) : null, "effort"], [r.temp_f != null ? `${Math.round(r.temp_f)}°F` : null, ""],
    [r.elapsed_s && r.moving_s && r.elapsed_s - r.moving_s > 60 ? fmtDur(r.elapsed_s) : null, "elapsed"],
  ].filter(([v]) => v != null && v !== "—");
  $("#modal-body").innerHTML = `
    <div class="run-head"><div>
      <h2>${escapeHtml(r.name)}</h2>
      <div class="run-meta"><span class="pill ${r.type}">${r.type}</span><span>${when}</span></div>
      ${r.description ? `<p class="run-desc">${escapeHtml(r.description)}</p>` : ""}
    </div></div>
    ${ctx.length ? `<div class="ctx-badges">${ctx.map(([, t]) => `<span class="badge">${t}</span>`).join("")}</div>` : ""}
    <div class="run-primary">
      ${stat(`${r.distance_mi.toFixed(2)}<span class="unit">mi</span>`, "distance")}
      ${stat(fmtDur(r.moving_s), "moving time")}
      ${stat(`${fmtPace(r.pace_s)}<span class="unit">/mi</span>`, "pace")}
      ${stat(r.avg_hr ? `${Math.round(r.avg_hr)}<span class="unit">bpm</span>` : "—", "avg heart rate")}
    </div>
    <div class="run-secondary">${sec.map(([v, l]) => `<span><b>${v}</b>${l}</span>`).join("")}</div>
    ${beHtml ? `<div class="be-grid">${beHtml}</div>` : ""}
    ${formClimbHtml}
    ${zoneBarHtml(st)}
    ${photoHtml}
    <div class="route-head"><div class="pr-controls" id="route-color" style="margin:0"></div><div class="route-legend" id="route-legend"></div></div>
    <div id="detail-map" class="detail-map"></div>
    <div id="detail-streams"></div>
    <div id="detail-splits"></div>`;
  showModal();
  $("#modal-body").scrollTop = 0;
  $("#run-prev").onclick = () => stepRun(-1);
  $("#run-next").onclick = () => stepRun(1);
  $("#run-compare").onclick = () => go(`#pick/${id}`, true);
  $("#modal-body").querySelectorAll(".detail-photos img").forEach((img) =>
    (img.onclick = () => openLightbox(photoSet, +img.dataset.i)));

  // Map, with a route-coloring picker and a marker that follows chart hovers.
  const track = routeTrack(d);
  const routeLL = (st.latlng && st.latlng.length) ? st.latlng : track ? track.map((p) => p.ll) : null;
  let hoverMarker = null, routeLayer = null;
  const METRICS = [["plain", "Route"], ["pace", "Pace"], ["hr", "Heart rate"], ["grade", "Grade"]]
    .filter(([k]) => k === "plain" || (track && colorTrack(track, k)));
  state.routeColor = METRICS.some(([k]) => k === state.routeColor) ? state.routeColor : "plain";
  const drawRoute = () => {
    if (!detailMap) return;
    if (routeLayer) detailMap.removeLayer(routeLayer);
    routeLayer = L.layerGroup().addTo(detailMap);
    const col = state.routeColor !== "plain" && track ? colorTrack(track, state.routeColor) : null;
    $("#route-legend").innerHTML = col ? col.legend : "";
    if (!col) { L.polyline(routeLL, { color: ACC(), weight: 4 }).addTo(routeLayer); return; }
    // Merge consecutive same-color points into one polyline (far fewer layers).
    let cur = null, run = [];
    track.forEach((p, i) => {
      const c = col.color(p);
      if (c !== cur && run.length) { run.push(p.ll); L.polyline(run, { color: cur, weight: 5, opacity: 0.95 }).addTo(routeLayer); run = []; }
      cur = c; run.push(p.ll);
      if (i === track.length - 1 && run.length > 1) L.polyline(run, { color: cur, weight: 5, opacity: 0.95 }).addTo(routeLayer);
    });
  };
  $("#route-color").innerHTML = METRICS.length > 1
    ? METRICS.map(([k, l]) => `<button class="${k === state.routeColor ? "active" : ""}" data-k="${k}">${l}</button>`).join("") : "";
  $("#route-color").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    state.routeColor = b.dataset.k;
    $("#route-color").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    drawRoute();
  }));
  setTimeout(() => {
    if (detailMap) { detailMap.remove(); detailMap = null; }
    const ll = routeLL;
    if (ll && ll.length && document.getElementById("detail-map")) {
      detailMap = L.map("detail-map", { zoomControl: true });
      addBasemap(detailMap);
      detailMap.fitBounds(L.latLngBounds(ll), { padding: [20, 20] });
      drawRoute();
      L.circleMarker(ll[0], { radius: 5, color: PAPER(), weight: 2, fillColor: TYPE_COLORS[r.type] || INK(), fillOpacity: 1 }).addTo(detailMap);
      hoverMarker = L.circleMarker(ll[0], { radius: 7, color: PAPER(), weight: 2.5, fillColor: INK(), fillOpacity: 1 });
    } else if (document.getElementById("detail-map")) {
      $("#detail-map").innerHTML = `<div class="muted" style="padding:40px;text-align:center">No GPS track</div>`;
    }
  }, 60);
  // Chart hover → the matching spot on the route (by distance, else by sample index).
  const placeMarker = (pt) => {
    if (!detailMap || !hoverMarker) return;
    let ll = null;
    if (st.dist_mi && track && track[0].dist != null) {
      const dmi = st.dist_mi[pt.pointIndex];
      let lo = 0, hi = track.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (track[m].dist < dmi) lo = m + 1; else hi = m; }
      ll = track[lo].ll;
    } else if (st.latlng && st.latlng.length === (st.t || []).length) ll = st.latlng[pt.pointIndex];
    if (ll) { hoverMarker.setLatLng(ll); if (!detailMap.hasLayer(hoverMarker)) hoverMarker.addTo(detailMap); }
  };

  const x = st.dist_mi || st.t;
  const xt = st.dist_mi ? "distance (mi)" : "time (s)";
  const traces = [];
  // Pace is "you" (orange); heart rate in ink; elevation as an ink-3 wash.
  if (st.pace_s) traces.push({ key: "pace", y: st.pace_s, color: ACC(), title: "Pace", pace: true });
  if (st.hr) traces.push({ key: "hr", y: st.hr, color: INK(), title: "Heart rate" });
  if (st.elev_ft) traces.push({ key: "elev", y: st.elev_ft, color: INK3(), title: "Elevation", fill: true });
  $("#detail-streams").innerHTML = traces.map((t) => `<div class="card" style="margin:10px 0"><h2 style="font-size:14px">${t.title}</h2><div id="ds-${t.key}" style="height:180px"></div></div>`).join("");
  traces.forEach((t) => {
    const yv = t.pace ? rolling(t.y, 5) : t.y;   // GPS pace is jittery; smooth it lightly for the eye
    plot(`ds-${t.key}`, [{
      type: "scatter", mode: "lines", x, y: yv, line: { color: t.color, width: 2 }, connectgaps: true,
      fill: t.fill ? "tozeroy" : undefined, fillcolor: t.fill ? t.color + "22" : undefined,
      customdata: t.pace ? yv.map(fmtPace) : undefined,
      hovertemplate: t.pace ? "%{customdata}/mi<extra></extra>" : t.key === "hr" ? "%{y:.0f} bpm<extra></extra>" : "%{y:.0f} ft<extra></extra>",
    }], { margin: { l: 50, r: 16, t: 6, b: 30 }, xaxis: { title: xt, gridcolor: GRID },
        yaxis: t.pace ? paceAxis(t.y) : { gridcolor: GRID }, height: 180, hovermode: "x" }).then(() => {
      const gd = document.getElementById(`ds-${t.key}`);
      if (gd && gd.on) gd.on("plotly_hover", (ev) => placeMarker(ev.points[0]));
    });
  });

  if (d && d.splits && d.splits.length) {
    const max = Math.max(...d.splits.map((s) => s.pace_s || 0));
    const min = Math.min(...d.splits.filter((s) => s.pace_s).map((s) => s.pace_s));
    $("#detail-splits").innerHTML = `<div class="card"><h2 style="font-size:14px">Mile splits</h2>
      <table><thead><tr><th>Mile</th><th class="num">Pace</th><th>—</th><th class="num">HR</th><th class="num">Elev</th></tr></thead>
      <tbody>${d.splits.map((s) => {
        const pct = s.pace_s ? 30 + 70 * (max - s.pace_s) / (max - min || 1) : 0;
        return `<tr><td>${s.mile}</td><td class="num">${fmtPace(s.pace_s)}</td>
          <td style="width:40%"><div style="background:#fc5200;height:8px;border-radius:4px;width:${pct}%"></div></td>
          <td class="num">${s.hr ? Math.round(s.hr) : "—"}</td>
          <td class="num">${s.elev_ft != null ? (s.elev_ft > 0 ? "+" : "") + Math.round(s.elev_ft) : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  }
}
const stat = (v, l) => `<div class="stat"><div class="val">${v}</div><div class="lbl">${l}</div></div>`;

// Form (stride length / cadence / within-run stride fade) + Climbing (VAM, steepest
// grade, time on terrain) detail cards for the run modal. Derived in the pipeline from
// the GPS/cadence/elevation streams; absent for treadmill or no-elevation runs, in which
// case the relevant card is omitted.
function buildFormClimb(d, r) {
  const stride = (d && d.stride) || {}, climb = (d && d.climb) || {};
  const hasForm = stride.stride_ft != null;
  const hasClimb = climb.vam_ft_hr != null || (climb.grade_bands && climb.grade_bands.some((b) => b.pct > 0));
  if (!hasForm && !hasClimb) return "";

  const fade = stride.stride_fade_pct;
  const fadeColor = fade == null ? "" : fade <= -3 ? "var(--long)" : fade >= 1 ? "var(--recovery)" : "";
  // Per-sample cadence is only in some streams, so the fade tile is shown when available.
  const fadeTile = fade == null ? ""
    : `<div class="stat"><div class="val" style="color:${fadeColor}">${fade > 0 ? "+" : ""}${fade}%</div><div class="lbl">stride vs. start</div></div>`;
  const formCard = hasForm ? `<div class="fc-card"><h3>Form</h3>
    <div class="fc-stats">
      ${stat(stride.stride_ft.toFixed(2), "ft / stride")}
      ${stat(stride.cadence_spm != null ? Math.round(stride.cadence_spm) : "—", "spm cadence")}
      ${fadeTile}
    </div>
    <p class="hint" style="margin:10px 0 0">Average distance per step at your cadence.${fade != null ? " “Vs. start” compares your last quarter of the run to your first — negative means your stride shortened as you tired." : ""}</p>
  </div>` : "";

  // grade-distribution bar (steep↓ ↓ flat ↑ steep↑) by share of distance
  const bandColors = ["#3f72c4", "#6f9fe0", "#8b94a3", "#fc8a4f", "#fc5200"];
  const bands = (climb.grade_bands || []);
  const terrain = bands.map((b, i) => b.pct > 0
    ? `<span style="width:${b.pct}%;background:${bandColors[i]}" title="${b.label}: ${b.pct}%"></span>` : "").join("");
  const climbCard = hasClimb ? `<div class="fc-card"><h3>Climbing</h3>
    <div class="fc-stats">
      ${stat(climb.vam_ft_hr != null ? num(climb.vam_ft_hr) : "—", "ft/hr climbing")}
      ${stat(climb.steepest_grade != null ? climb.steepest_grade + "%" : "—", "steepest ⅒-mi")}
      ${stat(climb.pct_climb != null ? Math.round(climb.pct_climb) + "%" : "—", "time climbing")}
    </div>
    ${terrain ? `<div class="terrain-bar">${terrain}</div>
      <div class="terrain-legend"><span><i style="background:#3f72c4"></i>downhill</span><span><i style="background:#8b94a3"></i>flat</span><span><i style="background:#fc5200"></i>uphill</span></div>` : ""}
  </div>` : "";

  return `<div class="form-climb">${formCard}${climbCard}</div>`;
}
$("#modal-close").onclick = closeModal;
$("#modal").onclick = (e) => { if (e.target.id === "modal") closeModal(); };

/* ---------- heatmap ---------- */
function buildHeatmap() {
  if (!state.routes || !state.routes.features.length) {
    $("#heatmap").innerHTML = `<div class="muted" style="padding:40px">No GPS routes found.</div>`; return;
  }
  $("#route-count").textContent = state.routes.features.length;
  const map = L.map("heatmap");
  state.heatmap = map;   // kept so tab-return can invalidateSize without a blank flash
  addBasemap(map);
  setupBasemapPicker();
  // The results column narrows/widens the map; keep Leaflet's view in sync with its box.
  if (window.ResizeObserver) {
    new ResizeObserver(() => requestAnimationFrame(() => map.invalidateSize({ animate: false })))
      .observe(map.getContainer());
  }

  const all = [], plById = {};
  state.routes.features.forEach((f) => {
    const latlng = f.geometry.coordinates.map(([lo, la]) => [la, lo]);
    const pl = L.polyline(latlng, { color: "#fc5200", weight: 2, opacity: 0.3 }).addTo(map);
    // Hover/click stay live except during the actual paint gesture (armed). After a
    // segment is drawn the map is handed back, so matches remain clickable.
    pl.on("mouseover", () => { if (!armed) pl.setStyle({ opacity: 1, weight: 4 }); });
    pl.on("mouseout", () => { if (!armed) pl.setStyle(pl._rest || { opacity: 0.3, weight: 2 }); });
    pl.on("click", () => { if (!armed && !suppressClick) openRun(f.properties.id); });
    pl._rid = f.properties.id;
    all.push(pl);
    plById[f.properties.id] = pl;
  });

  const fit = (b) => setTimeout(() => { map.invalidateSize(); map.fitBounds(b, { padding: [30, 30] }); }, 80);
  const regions = state.summary.regions || [];
  const buttons = [{ label: `Everywhere <span class="muted">${all.length}</span>`, bounds: L.featureGroup(all).getBounds() }]
    .concat(regions.slice(0, 9).map((rg, i) => ({
      label: `${rg.name.split(",")[0]}${i === 0 ? ' <span class="muted">home</span>' : ""} <span class="muted">${rg.count}</span>`,
      // default view uses the trimmed "core" bounds so it sits tight on the city
      bounds: L.latLngBounds(rg.core || rg.bounds),
    })));

  $("#region-controls").innerHTML = buttons.map((b, i) =>
    `<button class="${i === 1 ? "active" : ""}" data-i="${i}">${b.label}</button>`).join("");
  $("#region-controls").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    $("#region-controls").querySelectorAll("button").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    fit(buttons[+b.dataset.i].bounds);
  }));

  // Photo pins. The export strips photo EXIF (no real coords), so we spread each
  // run's photos evenly ALONG its route rather than stacking them all at the start.
  let photoLayer = null;
  const routeById = {};
  state.routes.features.forEach((f) => { routeById[f.properties.id] = f.geometry.coordinates; });
  $("#toggle-photos").onclick = () => {
    const btn = $("#toggle-photos");
    if (photoLayer) { map.removeLayer(photoLayer); photoLayer = null; btn.classList.remove("active"); btn.setAttribute("aria-pressed", "false"); return; }
    photoLayer = L.layerGroup();
    const byRun = {};
    (state.summary.photos || []).forEach((p) => { (byRun[p.id] ||= []).push(p); });
    Object.entries(byRun).forEach(([rid, ps]) => {
      const route = routeById[rid]; if (!route || !route.length) return;
      ps.forEach((p, i) => {
        const frac = (i + 0.5) / ps.length;               // spread along the route
        const c = route[Math.floor(frac * (route.length - 1))];
        const thumb = mediaUrl(p.file);
        const icon = L.divIcon({ className: "", html: `<img src="${thumb}" style="width:34px;height:34px;border-radius:6px;border:2px solid #fc5200;object-fit:cover">`, iconSize: [34, 34] });
        L.marker([c[1], c[0]], { icon }).on("click", () => openLightbox(ps, i)).addTo(photoLayer);
      });
    });
    photoLayer.addTo(map);
    btn.classList.add("active"); btn.setAttribute("aria-pressed", "true");
  };

  // Repeated-segments overlay. Dims the orange heatmap and draws each detected
  // corridor colored by its EF trend; click one to open its trend panel.
  const TREND_COLOR = { improving: css("--good"), declining: css("--bad"), flat: INK3() };
  let segLayer = null;
  $("#toggle-segments").onclick = () => {
    const btn = $("#toggle-segments");
    if (segLayer) {
      map.removeLayer(segLayer); segLayer = null;
      all.forEach((pl) => pl.setStyle({ opacity: 0.3 }));
      $("#segment-panel").innerHTML = "";
      btn.classList.remove("active"); btn.setAttribute("aria-pressed", "false");
      return;
    }
    const segs = state.segments || [];
    if (!segs.length) { btn.disabled = true; btn.title = "No repeated segments found"; return; }
    all.forEach((pl) => pl.setStyle({ opacity: 0.05 }));
    segLayer = L.layerGroup();
    segs.forEach((s) => {
      const col = TREND_COLOR[s.trend.label] || "#7f8a99";
      const pl = L.polyline(s.polyline, { color: col, weight: 5, opacity: 0.85 }).addTo(segLayer);
      pl.on("mouseover", () => pl.setStyle({ weight: 9 }));
      pl.on("mouseout", () => pl.setStyle({ weight: 5 }));
      pl.on("click", () => showSegmentPanel(s));
      pl.bindTooltip(`${s.name} · ${s.n_runs}×`, { sticky: true });
    });
    segLayer.addTo(map);
    btn.classList.add("active"); btn.setAttribute("aria-pressed", "true");
  };

  // ---- Draw-a-segment: paint a corridor, see every run that ran it ----
  // Interaction model: the Draw toggle opens a *session* (controls visible). Within it the
  // map stays fully pannable/zoomable; only the single painting gesture is "armed" (drag
  // captured instead of panning). After a stroke the map hands control back so you can pan
  // to inspect; "New segment" re-arms. Routes are never hidden — matches are highlighted
  // once the stroke is measured.
  const DRAW_TREND = { improving: css("--good"), declining: css("--bad"), flat: INK3() };
  const drawBtn = $("#toggle-draw");
  const drawCtl = $("#draw-controls");
  const widthInput = $("#draw-width");
  const widthVal = $("#draw-width-val");
  const drawHint = $("#draw-hint");
  const widthM = () => +widthInput.value;
  let session = false, armed = false, drawing = false, directional = true, suppressClick = false;
  let stroke = null, raw = null, drawLayer = null, livePoly = null, liveCase = null;

  // Metric ±halfW buffer of the stroke, in lat/lon (so it stays correct at every zoom).
  const bufferPolygon = (latlngs, halfW) => {
    const coslat = Math.cos((latlngs[0][0] * Math.PI) / 180);
    const toM = ([la, lo]) => [lo * SEG_MPD_LAT * coslat, la * SEG_MPD_LAT];
    const toLL = ([x, y]) => [y / SEG_MPD_LAT, x / (SEG_MPD_LAT * coslat)];
    const P = latlngs.map(toM), lft = [], rgt = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1;
      const nx = (-ty / tl) * halfW, ny = (tx / tl) * halfW;   // left normal × halfW
      lft.push([P[i][0] + nx, P[i][1] + ny]);
      rgt.push([P[i][0] - nx, P[i][1] - ny]);
    }
    return lft.concat(rgt.reverse()).map(toLL);
  };

  // Highlight the runs that matched; dim the rest. `_rest` records each route's resting
  // style so the hover handlers can restore it (matched stays bold, others stay dim).
  const DIM = { color: "#fc5200", opacity: 0.06, weight: 1.5 };
  const LIT = { color: "#fc5200", opacity: 0.9, weight: 3.5 };
  const BASE = { color: "#fc5200", opacity: 0.3, weight: 2 };
  const highlightMatches = (ids) => {
    const set = new Set(ids);
    all.forEach((pl) => {
      const id = pl._rid;
      const rest = set.has(id) ? LIT : DIM;
      pl._matched = set.has(id); pl._rest = rest; pl.setStyle(rest);
    });
  };
  const clearHighlights = () => all.forEach((pl) => { pl._matched = false; pl._rest = BASE; pl.setStyle(BASE); });

  const setHint = (msg) => { if (drawHint) drawHint.textContent = msg; };
  const arm = () => { armed = true; map.dragging.disable(); map.getContainer().classList.add("drawing"); setHint("Drag across the map to paint a segment."); };
  const disarm = () => { armed = false; map.dragging.enable(); map.getContainer().classList.remove("drawing"); };

  const clearDraw = () => {
    if (drawLayer) { map.removeLayer(drawLayer); drawLayer = null; }
    stroke = null; raw = null; livePoly = null; liveCase = null;
    $("#segment-panel").innerHTML = "";
    clearHighlights();
  };

  const renderDraw = () => {
    if (!stroke || stroke.length < 2 || !raw) return;
    const cl = buildCenterline(stroke);
    const seg = aggregateDrawn(raw.efforts, Math.round((cl.total / SEG_MI_M) * 100) / 100, segDirLabel(stroke), directional);
    const col = DRAW_TREND[seg.trend.label] || "#8b94a3";
    if (drawLayer) map.removeLayer(drawLayer);
    drawLayer = L.layerGroup().addTo(map);
    // Buffer fill + a dark casing under a bright core so the stroke reads on any basemap.
    L.polygon(bufferPolygon(stroke, widthM() / 2), { color: col, weight: 1, opacity: 0.4, fillColor: col, fillOpacity: 0.1, interactive: false }).addTo(drawLayer);
    L.polyline(stroke, { color: "#0b0d11", weight: 8, opacity: 0.55, lineCap: "round", interactive: false }).addTo(drawLayer);
    L.polyline(stroke, { color: col, weight: 4, opacity: 1, lineCap: "round", interactive: false }).addTo(drawLayer);
    L.circleMarker(stroke[0], { radius: 7, color: "#0b0d11", weight: 3, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(drawLayer)
      .bindTooltip("A", { permanent: true, direction: "center", className: "seg-ab" });
    // Direction arrowhead, placed at the segment's midpoint (by arc length) and pointing
    // along the local heading there. Only in directional mode (it would be misleading in
    // "either way", which counts both directions equally).
    if (directional) {
      const mid = cl.total / 2;
      let k = 1;
      while (k < cl.cum.length - 1 && cl.cum[k] < mid) k++;
      const segLen = (cl.cum[k] - cl.cum[k - 1]) || 1;
      const f = Math.max(0, Math.min(1, (mid - cl.cum[k - 1]) / segLen));
      const a = stroke[k - 1], b = stroke[k];
      const pt = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
      // Compass bearing, clockwise from north. The SVG arrow points north (up) by default,
      // so rotating it by the bearing aims it along the drawn direction.
      const ang = (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
      const arrow = L.divIcon({ className: "seg-arrow", iconSize: [34, 34], iconAnchor: [17, 17],
        html: `<svg width="34" height="34" viewBox="0 0 34 34" style="transform:rotate(${ang}deg)"><path d="M17 28 L17 8 M17 8 L10 16 M17 8 L24 16" stroke="${col}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none" style="filter:drop-shadow(0 0 2px #0b0d11)"/></svg>` });
      L.marker(pt, { icon: arrow, interactive: false }).addTo(drawLayer);
    }
    if (seg.n_runs) {
      showSegmentPanel(seg);
      highlightMatches([...new Set(seg.efforts.map((e) => e.id))]);
    } else {
      $("#segment-panel").innerHTML = `<div class="card seg-card"><button class="seg-close" id="seg-close">✕</button>
        <h2>Drawn segment</h2><p class="hint">No runs cover this stretch${directional ? " in this direction" : ""}. Try a wider brush, a different section, or “Either way”.</p></div>`;
      $("#seg-close").onclick = () => { $("#segment-panel").innerHTML = ""; };
      clearHighlights();
    }
  };

  const runMatch = async () => {
    if (!stroke || stroke.length < 2) return;
    $("#segment-panel").innerHTML = `<div class="card seg-card"><p class="hint">Matching runs…</p></div>`;
    raw = await matchDrawnEfforts(buildCenterline(stroke), widthM());
    renderDraw();
  };

  const startSession = () => {
    if (segLayer) $("#toggle-segments").onclick();    // can't show both overlays at once
    session = true;
    drawBtn.classList.add("active"); drawBtn.setAttribute("aria-pressed", "true");
    drawCtl.classList.remove("hidden");
    arm();                                            // ready to paint immediately
  };
  const endSession = () => {
    session = false; drawing = false;
    drawBtn.classList.remove("active"); drawBtn.setAttribute("aria-pressed", "false");
    drawCtl.classList.add("hidden");
    disarm();
    clearDraw();
  };
  drawBtn.onclick = () => (session ? endSession() : startSession());

  map.on("mousedown", (e) => {
    if (!armed) return;
    drawing = true;
    clearDraw();
    stroke = [[e.latlng.lat, e.latlng.lng]];
    drawLayer = L.layerGroup().addTo(map);
    liveCase = L.polyline(stroke, { color: "#0b0d11", weight: 8, opacity: 0.5, lineCap: "round", interactive: false }).addTo(drawLayer);
    livePoly = L.polyline(stroke, { color: "#ffd23f", weight: 4, opacity: 1, lineCap: "round", interactive: false }).addTo(drawLayer);
  });
  map.on("mousemove", (e) => {
    if (!armed || !drawing) return;
    const last = stroke[stroke.length - 1];
    const dM = Math.hypot((e.latlng.lat - last[0]) * SEG_MPD_LAT, (e.latlng.lng - last[1]) * SEG_MPD_LAT * Math.cos((last[0] * Math.PI) / 180));
    if (dM < 5) return;                               // ~5 m sampling, keeps the stroke light
    stroke.push([e.latlng.lat, e.latlng.lng]);
    livePoly.setLatLngs(stroke); liveCase.setLatLngs(stroke);
  });
  map.on("mouseup", () => {
    if (!armed || !drawing) return;
    drawing = false;
    if (!stroke || stroke.length < 2 || buildCenterline(stroke).total < 30) { clearDraw(); return; }
    // The browser fires a click on the route under the cursor right after this mouseup
    // (mousedown+mouseup on one element). Swallow that one click so finishing a stroke
    // doesn't open a run; it resets on the next tick, before any real later click.
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    disarm();                                         // hand the map back so you can pan to inspect
    setHint("Adjust the brush or direction below, or draw a new one.");
    runMatch();
  });

  widthInput.oninput = () => { widthVal.textContent = `${widthM()} m`; };
  widthInput.onchange = () => { if (stroke && stroke.length >= 2) runMatch(); };
  drawCtl.querySelectorAll(".draw-dir button").forEach((b) => (b.onclick = () => {
    drawCtl.querySelectorAll(".draw-dir button").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    directional = b.dataset.dir === "1";
    if (raw) renderDraw();
  }));
  $("#draw-new").onclick = () => { clearDraw(); arm(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && session) endSession(); });

  // Initial view: fit without a zoom animation so each route path sits at its final
  // projection, then "draw" the runs in from start to end (first map open only).
  setTimeout(() => {
    map.invalidateSize();
    map.fitBounds((buttons[1] || buttons[0]).bounds, { padding: [30, 30], animate: false });
    requestAnimationFrame(() => animateRoutesDraw(map, all));
  }, 90);
}

// Clean / Streets / Satellite. The choice applies to every map (route map, run detail,
// compare) and is remembered per browser.
function setupBasemapPicker() {
  const el = $("#basemap-style");
  if (!el || !window.Basemap) return;
  const draw = () => {
    el.innerHTML = Basemap.STYLES.map(([k, l]) =>
      `<button type="button" class="${k === Basemap.style ? "active" : ""}" data-k="${k}" aria-pressed="${k === Basemap.style}">${l}</button>`).join("");
    el.querySelectorAll("button").forEach((b) => (b.onclick = () => { Basemap.set(b.dataset.k); draw(); }));
  };
  draw();
}

// First-load flourish: draw each route from start→end by easing its SVG path's
// stroke-dashoffset to zero. Guards keep it robust: skipped under reduced motion or when
// the path isn't SVG; the dash styling is stripped on completion so later zooms render
// solid lines; and any zoom/pan mid-draw finalizes immediately (a fixed dash length would
// otherwise smear once Leaflet re-projects the path at a new zoom).
function animateRoutesDraw(map, plines) {
  if (reduceMotion()) return;
  const dateById = {};
  state.runs.forEach((r) => { dateById[r.id] = r.date || ""; });
  const items = [];
  plines.forEach((pl) => {
    const path = pl.getElement && pl.getElement();
    if (!path || !path.getTotalLength) return;
    let len; try { len = path.getTotalLength(); } catch (e) { return; }
    if (!len) return;
    path.style.transition = "none";
    path.style.strokeDasharray = String(len);
    path.style.strokeDashoffset = String(len);
    items.push({ path, date: dateById[pl._rid] || "" });
  });
  if (!items.length) return;
  // Draw oldest → newest so you watch the map fill in chronologically. The stagger budget
  // is fixed (~1s total) regardless of run count, so a long history still cascades briskly.
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const step = Math.min(22, 1000 / items.length);

  let done = false;
  const finish = () => {
    if (done) return; done = true;
    items.forEach(({ path }) => { path.style.transition = ""; path.style.strokeDasharray = ""; path.style.strokeDashoffset = ""; });
    map.off("zoomstart movestart", finish);
  };
  map.on("zoomstart movestart", finish);

  map.getContainer().getBoundingClientRect();   // one reflow to lock in the dashed start state
  requestAnimationFrame(() => {
    items.forEach((it, rank) => {
      it.path.style.transition = `stroke-dashoffset .85s ease ${Math.round(rank * step)}ms`;
      it.path.style.strokeDashoffset = "0";
    });
    const last = items[items.length - 1].path;   // newest route finishes last
    last.addEventListener("transitionend", function end() { last.removeEventListener("transitionend", end); finish(); });
  });
}

/* ---------- drawn-segment matcher ----------
 * Match every run against a hand-drawn corridor. The drawn stroke is the centerline;
 * a run point is "inside" if its perpendicular distance to that centerline <= half the
 * brush width. Projecting each inside-point onto the centerline gives its arc-length
 * position s (0=start A, 1=end B); a run "did" the segment if it covers >= SEG_COVER of
 * that length without turning around. This is the same coverage/turnaround logic as the
 * auto-miner (web/build/segments.js) but projected onto the *drawn* path instead of a
 * fitted straight axis, so the stroke may curve. */
const SEG_MPD_LAT = 111320.0;      // meters per degree latitude
const SEG_COVER = 0.8;             // an effort must span >= 80% of the drawn length
const SEG_GAP_PTS = 8;             // bridge this many off-corridor points within one pass
const SEG_DIR8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const SEG_MI_M = 1609.344;

// Pre-project the drawn stroke into local east/north meters and accumulate arc length.
function buildCenterline(latlngs) {
  if (!latlngs || latlngs.length < 2) return null;
  const coslat = Math.cos((latlngs[0][0] * Math.PI) / 180);
  const ex = (lo) => lo * SEG_MPD_LAT * coslat;
  const ny = (la) => la * SEG_MPD_LAT;
  const pts = latlngs.map(([la, lo]) => [ex(lo), ny(la)]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  let minLa = Infinity, maxLa = -Infinity, minLo = Infinity, maxLo = -Infinity;
  for (const [la, lo] of latlngs) { if (la < minLa) minLa = la; if (la > maxLa) maxLa = la; if (lo < minLo) minLo = lo; if (lo > maxLo) maxLo = lo; }
  return { pts, cum, total, coslat, ex, ny, bbox: { minLa, maxLa, minLo, maxLo } };
}

// Nearest point on the centerline to a meter-coord (px,py): perpendicular distance + s.
function projectToCenterline(cl, px, py) {
  let bestD = Infinity, bestS = 0;
  for (let i = 0; i < cl.pts.length - 1; i++) {
    const ax = cl.pts[i][0], ay = cl.pts[i][1];
    const dx = cl.pts[i + 1][0] - ax, dy = cl.pts[i + 1][1] - ay;
    const seg2 = dx * dx + dy * dy;
    let t = seg2 ? ((px - ax) * dx + (py - ay) * dy) / seg2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < bestD) { bestD = d; bestS = cl.total ? (cl.cum[i] + t * Math.sqrt(seg2)) / cl.total : 0; }
  }
  return { d: bestD, s: bestS };
}

// Clean traversals of the corridor by one run's track ([[lat,lon],...]); returns legs of
// {lo, hi, dir} index spans (dir +1 = toward B). One-way = 1 leg, out-and-back = 2.
function matchTrack(cl, track, halfW) {
  const pad = halfW / SEG_MPD_LAT + 1e-4, padLo = halfW / (SEG_MPD_LAT * cl.coslat) + 1e-4;
  let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity;
  for (const [la, ln] of track) { if (la < lo) lo = la; if (la > hi) hi = la; if (ln < wlo) wlo = ln; if (ln > whi) whi = ln; }
  if (hi < cl.bbox.minLa - pad || lo > cl.bbox.maxLa + pad || whi < cl.bbox.minLo - padLo || wlo > cl.bbox.maxLo + padLo) return [];

  const inside = [];
  for (let i = 0; i < track.length; i++) {
    const pr = projectToCenterline(cl, cl.ex(track[i][1]), cl.ny(track[i][0]));
    if (pr.d <= halfW) inside.push({ i, s: pr.s });
  }
  if (inside.length < 2) return [];

  const groups = [];
  let cur = [inside[0]];
  for (let k = 1; k < inside.length; k++) {
    if (inside[k].i - cur[cur.length - 1].i <= SEG_GAP_PTS) cur.push(inside[k]);
    else { groups.push(cur); cur = [inside[k]]; }
  }
  groups.push(cur);

  const legs = [];
  for (const g of groups) {
    if (g.length < 2) continue;
    const sv = g.map((p) => p.s);
    const argmax = sv.indexOf(Math.max(...sv)), argmin = sv.indexOf(Math.min(...sv));
    const extMax = argmax !== 0 && argmax !== sv.length - 1 ? argmax : null;
    const extMin = argmin !== 0 && argmin !== sv.length - 1 ? argmin : null;
    const turn = extMax != null ? extMax : extMin;        // interior extreme = turnaround
    const spans = turn ? [[0, turn], [turn, g.length - 1]] : [[0, g.length - 1]];
    for (const [a, b] of spans) {
      if (Math.abs(sv[b] - sv[a]) < SEG_COVER) continue;  // covers < 80% of the drawn length
      legs.push({ lo: g[a].i, hi: g[b].i, dir: sv[b] > sv[a] ? 1 : -1 });
    }
  }
  return legs;
}

// Distance/pace/HR/EF for one leg, read from the run's index-aligned stream arrays.
function effortFromLeg(st, leg) {
  if (!st.t || leg.hi >= st.t.length || !st.dist_mi) return null;
  const dt = st.t[leg.hi] - st.t[leg.lo];
  const dmi = st.dist_mi[leg.hi] - st.dist_mi[leg.lo];
  if (!(dt > 0) || !(dmi > 0)) return null;
  let sum = 0, n = 0;
  for (let i = leg.lo; i <= leg.hi; i++) if (st.hr && st.hr[i] != null) { sum += st.hr[i]; n++; }
  const hr = n ? sum / n : null;
  return {
    time_s: Math.round(dt * 10) / 10, pace_s: Math.round((dt / dmi) * 10) / 10,
    hr: hr ? Math.round(hr * 10) / 10 : null,
    ef: hr ? Math.round(((dmi * SEG_MI_M) / dt / hr) * 1e5) / 1e5 : null,
    dir: leg.dir,
  };
}

// Linear EF-vs-time fit → label (mirrors trend() in web/build/segments.js).
function segTrend(efforts) {
  const pts = efforts.filter((e) => e.ef != null).map((e) => [e.ord, e.ef]);
  if (pts.length < 4) return { label: "flat", slope: null };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  const slope = den ? num / den : 0;
  const span = Math.max(...xs) - Math.min(...xs);
  const rel = span && my ? (slope * span) / my : 0;
  return { label: rel > 0.03 ? "improving" : rel < -0.03 ? "declining" : "flat", slope };
}

function segDirLabel(latlngs) {
  const [la0, lo0] = latlngs[0], [la1, lo1] = latlngs[latlngs.length - 1];
  const dy = la1 - la0, dx = (lo1 - lo0) * Math.cos((la0 * Math.PI) / 180);
  const bearing = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  return SEG_DIR8[Math.floor((bearing + 22.5) / 45) % 8];
}

// Phase 1 (bbox prefilter on already-loaded routes) + phase 2 (fetch the index-aligned
// trajectory for candidates and run the authoritative matcher on it). Matching on `traj`
// — whose lat/lon/t/dist_mi/hr share one index — is what lets us read the time/HR over an
// arbitrary stretch of route; the display `stream.latlng` is sampled separately and cannot
// be indexed that way (that mismatch silently dropped most runs before). Returns the raw
// per-leg efforts plus the set of matched run ids; direction aggregation is deferred to
// aggregateDrawn so the Directional/Either-way toggle never re-fetches.
async function matchDrawnEfforts(cl, widthM) {
  const halfW = widthM / 2;
  const pad = halfW / SEG_MPD_LAT + 2e-4, padLo = halfW / (SEG_MPD_LAT * cl.coslat) + 2e-4;

  // Phase 1: which runs' bounding boxes come near the corridor at all (cheap; no fetch).
  const candidates = [];
  for (const f of state.routes.features) {
    let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity;
    for (const [ln, la] of f.geometry.coordinates) {
      if (la < lo) lo = la; if (la > hi) hi = la; if (ln < wlo) wlo = ln; if (ln > whi) whi = ln;
    }
    if (hi < cl.bbox.minLa - pad || lo > cl.bbox.maxLa + pad ||
        whi < cl.bbox.minLo - padLo || wlo > cl.bbox.maxLo + padLo) continue;
    candidates.push(f.properties.id);
  }

  // Phase 2: fetch the trajectory for each candidate and match + measure on it.
  const efforts = [], matchedIds = new Set();
  await Promise.all(candidates.map(async (id) => {
    const d = await loadStream(id);
    const tr = d && d.traj;
    if (!tr || !tr.lat || tr.lat.length < 2 || !tr.t || !tr.dist_mi) return;
    const track = tr.lat.map((la, i) => [la, tr.lon[i]]);
    const legs = matchTrack(cl, track, halfW);
    if (!legs.length) return;
    matchedIds.add(id);
    const run = state.runs.find((r) => r.id === id) || {};
    const date = (run.date || "").slice(0, 10);
    const ord = date ? Math.floor(Date.parse(date) / 864e5) : 0;
    for (const leg of legs) {
      const e = effortFromLeg(tr, leg);   // tr.t/dist_mi/hr are index-aligned with tr.lat/lon
      if (e) efforts.push({ id, date, type: run.type || "easy", ord, ...e });
    }
  }));
  return { efforts, matchedIds };
}

// Shape raw efforts into the seg object showSegmentPanel expects. Directional keeps only
// the drawn A→B direction; "either way" keeps both (an out-and-back contributes two).
function aggregateDrawn(raw, lengthMi, dirLabel, directional) {
  const kept = (directional ? raw.filter((e) => e.dir > 0) : raw)
    .slice()
    .sort((a, b) => a.ord - b.ord || (a.date < b.date ? -1 : 1));
  const efforts = kept.map((e) => ({ id: e.id, date: e.date, type: e.type, time_s: e.time_s, pace_s: e.pace_s, hr: e.hr, ef: e.ef }));
  return {
    name: "Drawn segment", length_mi: lengthMi, dir_label: dirLabel,
    n_runs: efforts.length, trend: segTrend(kept), efforts, reverse: null,
  };
}

// Trend panel for one segment: EF headline + pace & HR below, each effort a dot
// colored by run type (click a dot to open that run). If the segment was also run
// the other way, a direction toggle flips between the two (grade differs, so they
// trend separately).
const SEG_TREND = { improving: ["▲ improving", "var(--good)"], declining: ["▼ declining", "var(--bad)"], flat: ["▬ flat", "var(--muted)"] };

function showSegmentPanel(seg) {
  const panel = $("#segment-panel");
  // Both directions share one geometry; build a pickable list (primary first).
  const dirs = [{ dir_label: seg.dir_label, n_runs: seg.n_runs, trend: seg.trend, efforts: seg.efforts }];
  if (seg.reverse) dirs.push(seg.reverse);

  const toggle = dirs.length > 1
    ? `<div class="pr-controls seg-dirs">${dirs.map((d, i) =>
        `<button class="${i === 0 ? "active" : ""}" data-d="${i}">${d.dir_label} (${d.n_runs}×)</button>`).join("")}</div>`
    : "";
  panel.innerHTML = `<div class="card seg-card">
    <button class="seg-close" id="seg-close">✕</button>
    <h2>${escapeHtml(seg.name)}</h2>
    <p class="hint" id="seg-sub"></p>
    ${toggle}
    <div class="seg-stats" id="seg-stats"></div>
    <div id="seg-ef" style="height:210px"></div>
    <div class="seg-mini">
      <div><h3>Pace</h3><div id="seg-pace" style="height:160px"></div></div>
      <div><h3>Heart rate</h3><div id="seg-hr" style="height:160px"></div></div>
    </div>
    <p class="hint">Each dot is one pass; the line is the trend. Click a dot to open that run.</p>
  </div>`;
  $("#seg-close").onclick = () => { panel.innerHTML = ""; };

  const render = (d) => {
    const efs = d.efforts;
    const [tlabel, tcolor] = SEG_TREND[d.trend.label] || SEG_TREND.flat;
    $("#seg-sub").innerHTML = `${seg.length_mi} mi · heading ${d.dir_label} · run ${d.n_runs}× · efficiency
      <span style="color:${tcolor};font-weight:600">${tlabel}</span>`;

    // Summary strip: the segment "PR" plus typical pace/effort across all efforts.
    const med = (a) => { const s = a.filter((x) => x != null).sort((p, q) => p - q);
      return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
    const best = efs.reduce((b, e) => (e.time_s != null && (!b || e.time_s < b.time_s) ? e : b), null);
    const medPace = med(efs.map((e) => e.pace_s));
    const avgHr = med(efs.map((e) => e.hr));
    $("#seg-stats").innerHTML = [
      stat(d.n_runs, "efforts"),
      stat(best ? fmtDur(best.time_s) : "—", best ? `best · ${best.date.slice(5)}` : "best"),
      stat(medPace ? `${fmtPace(medPace)}` : "—", "median pace"),
      stat(avgHr ? Math.round(avgHr) : "—", "median HR"),
    ].join("");
    const x = efs.map((e) => e.date);
    const customdata = efs.map((e) => e.id);
    const marker = () => ({
      size: 9, color: INK3(), line: { width: 2, color: PAPER() },
    });
    const dots = (y, fmt) => ({
      type: "scatter", mode: "markers", x, y, marker: marker(), customdata,
      text: efs.map((e, i) => `${e.date} · ${e.type} · ${fmt(e, i)}`), hovertemplate: "%{text}<extra></extra>",
    });

    const efy = efs.map((e) => e.ef);
    plot("seg-ef", [
      dots(efy, (e) => `EF ${e.ef != null ? e.ef.toFixed(4) : "—"}`),
      { type: "scatter", mode: "lines", x, y: rolling(efy, 5), line: trendLine(ACC()), hoverinfo: "skip", showlegend: false },
    ], { margin: { l: 56, r: 16, t: 8, b: 34 }, xaxis: { gridcolor: GRID },
         yaxis: { title: "EF (speed ÷ HR)", gridcolor: GRID }, height: 210 }, true);

    const py = efs.map((e) => e.pace_s);
    plot("seg-pace", [dots(py, (e) => `${fmtPace(e.pace_s)}/mi`)],
      { margin: { l: 52, r: 12, t: 6, b: 30 }, xaxis: { gridcolor: GRID }, yaxis: paceAxis(py), height: 160 }, true);

    const hy = efs.map((e) => e.hr);
    plot("seg-hr", [dots(hy, (e) => `${e.hr != null ? Math.round(e.hr) : "—"} bpm`)],
      { margin: { l: 46, r: 12, t: 6, b: 30 }, xaxis: { gridcolor: GRID }, yaxis: { gridcolor: GRID }, height: 160 }, true);
  };

  panel.querySelectorAll(".seg-dirs button").forEach((b) => (b.onclick = () => {
    panel.querySelectorAll(".seg-dirs button").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    render(dirs[+b.dataset.d]);
  }));
  render(dirs[0]);
}

// Info-icon tooltips: hover works via CSS; click toggles for touch devices.
document.addEventListener("click", (e) => {
  const info = e.target.closest(".info");
  document.querySelectorAll(".info.show").forEach((i) => { if (i !== info) i.classList.remove("show"); });
  if (info) { info.classList.toggle("show"); e.stopPropagation(); }
});

boot();
