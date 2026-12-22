/* Route glyphs: every run's route drawn small, as its signature, wherever a run is listed
 * (Today's recent runs and week strip, the runs table, search, key sessions). Ink line,
 * a dot in the run-type color where it started. Runs without GPS get a short dash.
 * Hovering a row traces the route from its start (CSS, .glyph path). Geometry comes from
 * the already-loaded routes.geojson, so nothing extra is fetched. */
const Glyph = (() => {
  const cache = new Map();
  let index = null;
  const coordsOf = (id) => {
    if (!state.routes || !state.routes.features) return null;
    if (!index) index = new Map(state.routes.features.map((f) => [f.properties.id, f.geometry.coordinates]));
    return index.get(id) || null;
  };

  // Fit the route into a size×size box (equirectangular, aspect preserved, centered).
  function geom(id, size) {
    const key = `${id}:${size}`;
    if (cache.has(key)) return cache.get(key);
    const c = coordsOf(id);
    let g = null;
    if (c && c.length > 1) {
      const step = Math.max(1, Math.floor(c.length / 90));
      const pts = c.filter((_, i) => i % step === 0 || i === c.length - 1);
      const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const kx = Math.cos((lat0 * Math.PI) / 180);
      const xs = pts.map((p) => p[0] * kx), ys = pts.map((p) => -p[1]);
      const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
      const span = Math.max(maxx - minx, maxy - miny) || 1e-9;
      const pad = Math.max(2, size * 0.08), S = size - pad * 2;
      const ox = pad + (S - ((maxx - minx) / span) * S) / 2, oy = pad + (S - ((maxy - miny) / span) * S) / 2;
      const P = xs.map((x, i) => [ox + ((x - minx) / span) * S, oy + ((ys[i] - miny) / span) * S]);
      g = { d: P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(""), sx: P[0][0], sy: P[0][1] };
    }
    cache.set(key, g);
    return g;
  }

  /** SVG markup for a run's glyph. */
  function svg(run, size = 36) {
    const g = geom(run.id, size);
    const col = (typeof TYPE_COLORS !== "undefined" && TYPE_COLORS[run.type]) || "currentColor";
    const open = `<svg class="glyph" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">`;
    if (!g) {
      const m = size / 2;
      return `${open}<path d="M${m - size * 0.18},${m}H${m + size * 0.18}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".45"/></svg>`;
    }
    return `${open}<path d="${g.d}" pathLength="1" fill="none" stroke="currentColor" stroke-width="${size > 30 ? 1.6 : 1.4}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="${g.sx.toFixed(1)}" cy="${g.sy.toFixed(1)}" r="${size > 30 ? 2.8 : 2.3}" fill="${col}"/></svg>`;
  }

  // Routes change only on a new import; a theme change only recolors the dot (re-render).
  return { svg, reset: () => { cache.clear(); index = null; } };
})();
