/* Trends tab: one plain-English takeaway per chart, computed from the same data the
 * chart shows (the selected timeframe), plus the sticky section nav.
 *
 * Each card has <p class="takeaway" data-for="<chart id>">; renderTakeaways() fills them
 * after renderProgression() draws the charts. "Lately" vs "earlier" compares the last N
 * runs in the window with the first N (N = up to 8, at most a third of the runs), so the
 * comparison always matches what you're looking at. Loaded before app.js; uses its
 * helpers (state, fmtPace, fmtDur, num, raceDist…) at call time. */

const tkChip = (txt, tone) => `<span class="tk-chip ${tone || "flat"}">${txt}</span>`;
function tk(id, html) {
  const el = document.querySelector(`.takeaway[data-for="${id}"]`);
  if (!el) return;
  el.innerHTML = html || "";
  el.hidden = !html;
}
const signed = (v, d = 0, unit = "") => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${num(Math.abs(v), d)}${unit}`;
const tkSince = (d) => `since ${fmtDate(d).replace(/, \d{4}$/, (m) => (d.slice(0, 4) === anchorDate().slice(0, 4) ? "" : m))}`;

// First-N and last-N slices of a date-sorted list (null when too short to compare).
function splitEnds(list, min = 6) {
  if (list.length < min) return null;
  const n = Math.max(3, Math.min(8, Math.floor(list.length / 3)));
  return { early: list.slice(0, n), late: list.slice(-n), n };
}

function renderTakeaways(pts, weeks, fit) {
  const A = Analytics, T = Training;
  const byDate = (a, b) => (a.date < b.date ? -1 : 1);
  const now = anchorDate();

  // Volume: last 4 full weeks vs the 4 before.
  const full = weeks.filter((w) => w.x < T.mondayOf(now));
  if (full.length >= 4) {
    const avg = (xs) => xs.reduce((s, w) => s + w.miles, 0) / xs.length;
    const l4 = avg(full.slice(-4)), p4 = full.length >= 8 ? avg(full.slice(-8, -4)) : null;
    const big = full.reduce((m, w) => (w.miles > m.miles ? w : m), full[0]);
    const ch = p4 ? ((l4 - p4) / p4) * 100 : null;
    tk("chart-volume", `Averaging <b>${num(l4, 1)} mi a week</b> over the last 4 weeks${ch != null ? ` ${tkChip(`${signed(ch, 0, "%")} vs. the 4 before`, Math.abs(ch) < 5 ? "flat" : ch > 25 ? "warn" : ch > 0 ? "good" : "flat")}` : ""}. Biggest week here: ${num(big.miles, 1)} mi (${fmtDate(big.x)}).`);
  } else tk("chart-volume", "");

  // Fitness / form.
  if (fit.length) {
    const f = fit[fit.length - 1];
    const back = fit.filter((d) => d.date <= T.addDays(f.date, -42));
    const f0 = back.length ? back[back.length - 1] : fit[0];
    const fr = T.formRead(f.tsb), d = f.ctl - f0.ctl;
    tk("chart-fitness", `Fitness <b>${num(f.ctl, 0)}</b> ${tkChip(`${signed(d, 0)} ${tkSince(f0.date)}`, d > 1 ? "good" : d < -3 ? "bad" : "flat")} · form ${f.tsb > 0 ? "+" : ""}${num(f.tsb, 0)}: <b class="tone ${fr.tone}">${fr.label}</b>. ${fr.note}`);
    const ac = fit.filter((x) => x.acwr != null);
    if (ac.length) {
      const last = ac[ac.length - 1], peak = ac.reduce((m, x) => (x.acwr > m.acwr ? x : m), ac[0]);
      const lr = T.loadRead(last.acwr), pr = T.loadRead(peak.acwr);
      tk("chart-acwr", `Now <b>${num(last.acwr, 2)}</b>: <b class="tone ${lr.tone}">${lr.label.toLowerCase()}</b>. Highest in this view ${tkChip(num(peak.acwr, 2), pr.tone)} on ${fmtDate(peak.date)}.`);
    } else tk("chart-acwr", "");
  }

  // Aerobic efficiency, translated into pace at a typical easy heart rate.
  const easy = pts.filter((p) => ["easy", "long", "recovery"].includes(p.type) && p.ef != null && p.hr).sort(byDate);
  const se = splitEnds(easy);
  if (se) {
    const hr = Math.round(A.median(easy.map((p) => p.hr)));
    const e0 = A.median(se.early.map((p) => p.ef)), e1 = A.median(se.late.map((p) => p.ef));
    const pace = (ef) => T.M_PER_MI / (ef * hr);
    const ch = ((e1 - e0) / e0) * 100;
    tk("chart-ef", `At <b>${hr} bpm</b> your easy pace works out to about <b>${fmtPace(pace(e1))}/mi</b> lately vs. ${fmtPace(pace(e0))}/mi early in this view ${tkChip(`${signed(ch, 1, "%")} efficiency`, ch > 1 ? "good" : ch < -1 ? "bad" : "flat")}.`);
  } else tk("chart-ef", "Needs a few more easy runs with heart rate in this timeframe.");

  const hills = pts.filter((p) => p.ef_gap != null && p.elev_pm >= 40).sort(byDate);
  const sh = splitEnds(hills);
  if (sh) {
    const h0 = A.median(sh.early.map((p) => p.ef_gap)), h1 = A.median(sh.late.map((p) => p.ef_gap));
    const ch = ((h1 - h0) / h0) * 100;
    tk("chart-hill", `Climb-adjusted efficiency ${tkChip(signed(ch, 1, "%"), ch > 1 ? "good" : ch < -1 ? "bad" : "flat")} from your first ${sh.n} hilly runs here to your last ${sh.n}.`);
  } else tk("chart-hill", "");

  const longs = pts.filter((p) => p.decoup != null && ["long", "easy"].includes(p.type) && p.dist >= 8).sort(byDate);
  if (longs.length >= 3) {
    const lastN = longs.slice(-5), m = A.median(lastN.map((p) => p.decoup));
    const tone = m < 5 ? "good" : m < 8 ? "warn" : "bad";
    tk("chart-decoup", `Median drift over your last ${lastN.length} long runs: ${tkChip(`${num(m, 1)}%`, tone)} ${m < 5 ? "Solid endurance: heart rate holds steady late in long runs." : m < 8 ? "Building: some drift late in long runs." : "Heart rate climbs a lot late in long runs. Easier long runs and fueling help."}`);
  } else tk("chart-decoup", "");

  // Pace by type: easy pace lately vs early.
  const ez = pts.filter((p) => p.type === "easy" && p.pace_s).sort(byDate);
  const sz = splitEnds(ez);
  if (sz) {
    const p0 = A.median(sz.early.map((p) => p.pace_s)), p1 = A.median(sz.late.map((p) => p.pace_s));
    const d = p0 - p1;
    tk("chart-pace", `Easy runs average <b>${fmtPace(p1)}/mi</b> lately ${Math.abs(d) >= 3 ? tkChip(`${fmtPace(Math.abs(d))} ${d > 0 ? "faster" : "slower"}`, "flat") : tkChip("steady", "flat")} than early in this view. Faster isn't the goal here, easy is.`);
  } else tk("chart-pace", "");

  // Cadence.
  const cad = pts.filter((p) => p.cadence != null).sort(byDate);
  const sc = splitEnds(cad);
  if (sc) {
    const c0 = A.median(sc.early.map((p) => p.cadence)), c1 = A.median(sc.late.map((p) => p.cadence));
    tk("chart-cadence", `<b>${Math.round(c1)} spm</b> lately ${tkChip(signed(c1 - c0, 0, " spm"), "flat")}.`);
  } else tk("chart-cadence", "");

  // Heat: easy-run pace against temperature.
  const hot = pts.filter((p) => p.type === "easy" && p.temp_f != null && p.pace_s);
  const lf = A.linFit(hot.map((p) => p.temp_f), hot.map((p) => p.pace_s));
  const temps = hot.map((p) => p.temp_f);
  if (lf.n >= 10 && Math.max(...temps) - Math.min(...temps) >= 15) {
    const per10 = lf.slope * 10;
    tk("chart-temp", per10 > 2
      ? `Each <b>+10°F</b> costs your easy pace about ${tkChip(`${fmtPace(per10)}/mi`, "warn")}. Judge hot runs by effort, not the watch.`
      : "No clear heat penalty on your easy pace in this view.");
  } else tk("chart-temp", "");

  // When you run.
  const runs = state.runs.filter((r) => inFrame(r.date));
  if (runs.length >= 5) {
    const dows = Array(7).fill(0), hours = Array(24).fill(0);
    runs.forEach((r) => { dows[A.dowOf(r.date)]++; const h = A.hourOf(r.date); if (h != null) hours[h]++; });
    const top = dows.indexOf(Math.max(...dows)), th = hours.indexOf(Math.max(...hours));
    const names = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
    tk("chart-dow", `Most often on <b>${names[top]}</b>, usually heading out around <b>${fmtHour(th)}</b>.`);
  } else tk("chart-dow", "");

  // HR zones (all time) and easy/hard mix (this view).
  const hz = state.summary.hr_zones;
  if (hz && hz.zones) {
    const tot = hz.zones.reduce((s, z) => s + z.time_h, 0) || 1;
    const easyPct = ((hz.zones[0].time_h + hz.zones[1].time_h) / tot) * 100;
    const hardPct = ((hz.zones[3].time_h + (hz.zones[4] ? hz.zones[4].time_h : 0)) / tot) * 100;
    tk("chart-zones", `<b>${num(easyPct, 0)}%</b> of your running is in Z1–Z2 and <b>${num(hardPct, 0)}%</b> in Z4–Z5 (all time).`);
  }
  if (pts.length >= 5) {
    const easyN = pts.filter((p) => ["easy", "long", "recovery"].includes(p.type)).length;
    const pct = (easyN / pts.length) * 100;
    tk("chart-balance", `${tkChip(`${num(pct, 0)}% easy`, pct >= 75 && pct <= 90 ? "good" : "warn")} ${num(100 - pct, 0)}% hard. ${pct >= 75 && pct <= 90 ? "Right around the 80/20 guideline." : pct > 90 ? "Room for a little more quality." : "Heavier on intensity than the 80/20 guideline."}`);
  }
  tkRaces();
}

/** Race-times takeaway follows the selected distance (called from drawRaces too). */
function tkRaces() {
  const T = Training;
  const proj = ((state.summary.projections || {})[raceDist] || []).filter((p) => inFrame(p.date));
  if (!proj.length) { tk("chart-races", ""); return; }
  const last = proj[proj.length - 1];
  const back = proj.filter((p) => p.date <= T.addDays(last.date, -90));
  const p0 = back.length ? back[back.length - 1] : proj[0];
  const d = p0.proj_s - last.proj_s;
  const B = currentBlock();
  const goal = B && B.goalS && B.distance === raceDist ? B.goalS : null;
  tk("chart-races", `Predicted ${raceDist}: <b>${fmtDur(last.proj_s)}</b> (${fmtPace(last.proj_s / ((Analytics.BE_DISTANCES.find((x) => x[0] === raceDist) || [0, 1609.344])[1] / T.M_PER_MI))}/mi)` +
    (Math.abs(d) >= 5 ? ` ${tkChip(`${fmtDur(Math.abs(d))} ${d > 0 ? "faster" : "slower"} ${tkSince(p0.date)}`, d > 0 ? "good" : "bad")}` : "") +
    (goal ? ` · goal ${fmtDur(goal)}: ${last.proj_s <= goal ? `<b class="tone good">on track</b>` : `<b class="tone warn">${fmtDur(last.proj_s - goal)} to find</b>`}` : "") + ".");
}

/* Sticky section nav: smooth-scroll on click; highlight the section in view. */
const secNavReady = new Set();
function setupSectionNav() {
  document.querySelectorAll(".panel .sec-nav").forEach((nav) => wireSectionNav(nav));
}
function wireSectionNav(nav) {
  if (secNavReady.has(nav)) return;
  secNavReady.add(nav);
  const panel = nav.closest(".panel");
  const setHdr = () => {
    const h = document.querySelector("header"), b = document.querySelector(".sample-banner");
    document.documentElement.style.setProperty("--hdr", `${(h ? h.offsetHeight : 56) + (b ? b.offsetHeight : 0)}px`);
  };
  setHdr(); window.addEventListener("resize", setHdr);
  nav.querySelectorAll("a").forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    const t = document.getElementById(a.dataset.sec);
    if (!t) return;
    const top = t.getBoundingClientRect().top + scrollY - (parseInt(getComputedStyle(document.documentElement).getPropertyValue("--hdr")) || 56) - 70;
    window.scrollTo({ top, behavior: reduceMotion() ? "auto" : "smooth" });
  }));
  if (!window.IntersectionObserver) return;
  const vis = new Map();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => vis.set(en.target.id, en.isIntersecting ? en.intersectionRatio : 0));
    let best = null, br = 0;
    vis.forEach((r, id) => { if (r > br) { br = r; best = id; } });
    if (best) nav.querySelectorAll("a").forEach((a) => a.classList.toggle("active", a.dataset.sec === best));
  }, { rootMargin: "-120px 0px -45% 0px", threshold: [0, 0.1, 0.3, 0.6] });
  panel.querySelectorAll(".t-sec").forEach((s) => io.observe(s));
}
