/* Command palette: ⌘K / Ctrl+K (or /) from anywhere. Type to find a run by name, notes,
 * date, weekday, month, type or distance ("long nov", "10 mi", "2026-11", "tempo"),
 * jump to a tab, or run an action (theme, training block, map style…).
 * ↑ ↓ to move, Enter to open, Esc to close. Loaded before app.js; uses its helpers at
 * call time. */
(function () {
  const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const DOWS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const TAB_LABEL = { today: "Today", fitness: "Fitness", records: "Records", runs: "Runs" };
  let items = [], sel = 0, index = null;

  const el = () => document.getElementById("palette");
  const isOpen = () => el() && !el().classList.contains("hidden");

  // One searchable string per run, built once.
  function buildIndex() {
    index = state.runs.map((r) => {
      const d = r.date.slice(0, 10), m = +d.slice(5, 7) - 1;
      const hay = [r.name, r.description || "", d, MON[m], DOWS[Analytics.dowOf(d)], r.type,
        `${num(r.distance_mi, 1)}mi`, `${Math.round(r.distance_mi)}mi`].join(" ").toLowerCase();
      return { r, hay };
    }).sort((a, b) => (a.r.date < b.r.date ? 1 : -1));
  }

  function actions() {
    const A = [];
    A.push({ kind: "Action", icon: "◐", label: `Switch to ${document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light"} mode`, keys: "t",
      run: () => window.toggleTheme && window.toggleTheme() });
    A.push({ kind: "Action", icon: "→", label: BlockStore.get() ? "Edit training block" : "Set up a training block", run: () => { go("#today"); setTimeout(openBlockDialog, 50); } });
    A.push({ kind: "Action", icon: "⇄", label: "Compare two runs", run: () => { go("#runs"); setTimeout(() => { if (!$("#runs-table").classList.contains("compare-mode")) $("#cmp-toggle").click(); }, 50); } });
    if (window.Basemap) Basemap.STYLES.forEach(([k, l]) => { if (k !== Basemap.style) A.push({ kind: "Action", icon: "◫", label: `Map style: ${l}`, run: () => { Basemap.set(k); go("#map"); } }); });
    A.push({ kind: "Action", icon: "↻", label: "Import a different export", run: () => { location.href = "import.html"; } });
    A.push({ kind: "Action", icon: "?", label: "Keyboard shortcuts", keys: "?", run: () => $("#help").classList.remove("hidden") });
    return A;
  }

  function search(q) {
    if (!index) buildIndex();
    const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    // Old tab names still find their new home ("trends" → Fitness, "years" → Records…).
    const KW = { today: "home training block plan week", fitness: "trends progression charts efficiency", records: "bests years streaks prs", runs: "list table log" };
    const tabs = TABS.map((t, i) => ({ kind: "Go to", icon: String(i + 1), label: TAB_LABEL[t] || t, kw: KW[t], keys: String(i + 1), run: () => go(`#${t}`) }))
      .concat([{ kind: "Go to", icon: "◫", label: "Map", kw: "routes segments", keys: "m", run: () => go("#runs/map") },
        { kind: "Go to", icon: "▦", label: "Calendar", kw: "heatmap days", run: () => go("#runs/calendar") }]);
    const acts = actions();
    const match = (s) => toks.every((t) => s.toLowerCase().includes(t));
    if (!toks.length) {
      out.push(...index.slice(0, 5).map(runItem), ...tabs, ...acts);
      return out;
    }
    // Distance query like "10 mi" / "10mi" / "13.1": runs within ±8%.
    const dm = q.match(/(\d+(?:\.\d+)?)\s*(mi|miles?|k|km)?\b/i);
    let distMi = null;
    if (dm && (dm[2] || /^\s*\d+(\.\d+)?\s*$/.test(q))) distMi = dm[2] && /^k/i.test(dm[2]) ? +dm[1] / 1.609344 : +dm[1];
    const runs = index.filter(({ r, hay }) => {
      if (distMi && dm[2]) {
        const rest = toks.filter((t) => !/^\d+(\.\d+)?(mi|miles?|k|km)?$/.test(t) && !/^(mi|miles?|k|km)$/.test(t));
        return Math.abs(r.distance_mi - distMi) <= Math.max(0.3, distMi * 0.08) && rest.every((t) => hay.includes(t));
      }
      return toks.every((t) => hay.includes(t));
    });
    out.push(...tabs.filter((t) => match(`${t.label} ${t.kw || ""}`)), ...acts.filter((a) => match(a.label)), ...runs.slice(0, 30).map(runItem));
    return out;
  }

  const runItem = ({ r }) => ({
    kind: "Runs", run: () => openRun(r.id), r,
    label: r.name, icon: "",
  });

  function paint() {
    const list = document.getElementById("pal-list");
    if (!items.length) { list.innerHTML = `<div class="pal-empty">No matches. Try a date (2026-11), a month, a type, or a distance like “10 mi”.</div>`; return; }
    let lastKind = null;
    list.innerHTML = items.map((it, i) => {
      const head = it.kind !== lastKind ? `<div class="pal-group">${it.kind === "Runs" && !document.getElementById("pal-q").value ? "Recent runs" : it.kind}</div>` : "";
      lastKind = it.kind;
      if (it.r) {
        const r = it.r;
        return `${head}<button class="pal-item${i === sel ? " sel" : ""}" data-i="${i}" role="option" aria-selected="${i === sel}">
          <span class="pal-glyph">${Glyph.svg(r, 28)}</span>
          <span class="pal-main"><b>${escapeHtml(r.name)}</b><span class="muted">${fmtDate(r.date)} · ${r.type}${r.description ? ` · ${escapeHtml(r.description.slice(0, 50))}` : ""}</span></span>
          <span class="pal-num">${num(r.distance_mi, 1)} mi<small>${fmtPace(r.pace_s)}/mi</small></span></button>`;
      }
      return `${head}<button class="pal-item${i === sel ? " sel" : ""}" data-i="${i}" role="option" aria-selected="${i === sel}">
        <span class="pal-ic">${it.icon}</span><span class="pal-main"><b>${it.label}</b></span>${it.keys ? `<kbd>${it.keys}</kbd>` : ""}</button>`;
    }).join("");
    list.querySelectorAll(".pal-item").forEach((b) => {
      b.onclick = () => choose(+b.dataset.i);
      b.onmousemove = () => { if (sel !== +b.dataset.i) { sel = +b.dataset.i; mark(); } };
    });
  }
  function mark() {
    document.querySelectorAll("#pal-list .pal-item").forEach((b) => {
      const on = +b.dataset.i === sel;
      b.classList.toggle("sel", on); b.setAttribute("aria-selected", on);
      if (on) b.scrollIntoView({ block: "nearest" });
    });
  }
  function choose(i) { const it = items[i]; if (!it) return; close(); setTimeout(() => it.run(), 10); }

  function open() {
    if (!state.runs.length) return;
    const p = el();
    p.classList.remove("hidden", "closing");
    const q = document.getElementById("pal-q");
    q.value = ""; sel = 0; items = search(""); paint();
    setTimeout(() => q.focus(), 10);
  }
  function close() {
    const p = el();
    if (!p || p.classList.contains("hidden")) return;
    if (reduceMotion()) { p.classList.add("hidden"); return; }
    p.classList.add("closing");
    setTimeout(() => { p.classList.add("hidden"); p.classList.remove("closing"); }, 140);
  }
  window.openPalette = open;

  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); isOpen() ? close() : open(); return; }
    if (isOpen()) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      return;
    }
    const overlay = [...document.querySelectorAll(".modal, .lightbox")].some((m) => !m.classList.contains("hidden"));
    if (e.key === "/" && !typing && !overlay && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); open(); }
  }, true);

  document.addEventListener("DOMContentLoaded", () => {
    const p = el();
    if (!p) return;
    p.addEventListener("click", (e) => { if (e.target === p) close(); });
    document.getElementById("pal-q").addEventListener("input", (e) => { sel = 0; items = search(e.target.value.trim()); paint(); });
    const btn = document.getElementById("search-btn");
    if (btn) btn.onclick = open;
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) document.querySelectorAll(".mod-key").forEach((k) => (k.textContent = "⌘"));
  });
})();
