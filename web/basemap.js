/* Basemaps for every Leaflet map in the dashboard (route map, run detail, compare).
 *
 * No API key needed. CARTO's gray raster tiles started requiring a key in Aug 2026
 * (keyless requests get tiles stamped "API KEY REQUIRED"), so the default is now:
 *
 *   Clean      OpenFreeMap vector tiles (Positron / Dark), drawn by MapLibre GL inside
 *              Leaflet via @maplibre/maplibre-gl-leaflet. Free, no key, no sign-up.
 *              If WebGL is missing or the style can't load, Esri's keyless gray canvas
 *              tiles take over, then plain OpenStreetMap.
 *   Streets    OpenStreetMap's standard raster tiles, quieted by CSS to sit behind routes.
 *   Satellite  Esri World Imagery (keyless).
 *
 * A CARTO key is still honored for "Clean" if you have one: set CARTO_KEY below or run
 * localStorage.setItem("cartoKey", "<key>") in the console.
 *
 * Classic script (no modules): exposes window.Basemap and the addBasemap(map) helper
 * that app.js / compare.js call right after L.map(...). Leaflet maps register themselves
 * so a theme or style change re-skins all of them in place. */
(function () {
  "use strict";
  const CARTO_KEY = "";
  const GL = {
    css: "https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.css",
    js: "https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.js",
    plugin: "https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js",
  };
  const STYLES = [["clean", "Clean"], ["streets", "Streets"], ["satellite", "Satellite"]];
  const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

  const dark = () => document.documentElement.getAttribute("data-theme") !== "light";
  const store = {
    get(k, fb) { try { return localStorage.getItem(k) || fb; } catch (e) { return fb; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
  };
  const cartoKey = () => store.get("cartoKey", CARTO_KEY);
  let style = store.get("basemap", "clean");
  if (!STYLES.some(([k]) => k === style)) style = "clean";

  /* ---------- MapLibre, loaded on first use ---------- */
  let glPromise = null;
  const webgl = () => {
    try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); }
    catch (e) { return false; }
  };
  const script = (src) => new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.async = false; s.onload = ok; s.onerror = () => fail(new Error(`failed to load ${src}`));
    document.head.appendChild(s);
  });
  function loadGL() {
    if (glPromise) return glPromise;
    if (!webgl()) return (glPromise = Promise.reject(new Error("WebGL unavailable")));
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = GL.css;
    document.head.appendChild(link);
    const load = (window.maplibregl ? Promise.resolve() : script(GL.js))
      .then(() => (L.maplibreGL ? null : script(GL.plugin)));
    const timeout = new Promise((_, fail) => setTimeout(() => fail(new Error("MapLibre load timed out")), 15000));
    glPromise = Promise.race([load, timeout]);
    return glPromise;
  }

  /* ---------- layer recipes ---------- */
  // Each "provider" knows how to build a Leaflet layer for the current theme. A style is
  // an ordered fallback chain of providers; a provider that fails hands off to the next.
  const raster = (url, opts, cls) => ({ kind: "raster", url, opts, cls });
  const PROVIDERS = {
    carto: () => raster(
      `https://{s}.basemaps.cartocdn.com/${dark() ? "dark_all" : "light_all"}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey())}`,
      { maxZoom: 19, attribution: `${OSM_ATTR} © CARTO` }),
    vector: () => ({ kind: "vector", url: `https://tiles.openfreemap.org/styles/${dark() ? "dark" : "positron"}` }),
    esriGray: () => raster(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${dark() ? "Dark" : "Light"}_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
      { maxNativeZoom: 16, maxZoom: 19, attribution: "Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors" }),
    osm: () => raster("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM_ATTR }, "osm-tiles"),
    satellite: () => raster(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxNativeZoom: 19, maxZoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community" },
      "sat-tiles"),
  };
  const chainFor = (s) => ({
    clean: [...(cartoKey() ? ["carto"] : []), "vector", "esriGray", "osm"],
    streets: ["osm", "esriGray"],
    satellite: ["satellite", "vector", "esriGray"],
  }[s] || ["vector", "esriGray", "osm"]);

  /* ---------- attaching to maps ---------- */
  const live = new Set();     // { map, layer, step, token }

  function clear(entry) {
    if (entry.layer && entry.map.hasLayer(entry.layer)) entry.map.removeLayer(entry.layer);
    entry.layer = null;
    const c = entry.map.getContainer();
    c.classList.remove("osm-tiles", "sat-tiles", "vector-tiles");
  }

  function apply(entry) {
    clear(entry);
    const token = (entry.token = {});        // invalidates any in-flight async attempt
    const chain = chainFor(style);
    const name = chain[Math.min(entry.step, chain.length - 1)];
    const p = PROVIDERS[name]();
    const next = () => {
      if (entry.token !== token) return;
      if (entry.step < chain.length - 1) { entry.step++; apply(entry); }
    };
    entry.provider = name;
    if (p.kind === "raster") {
      const layer = L.tileLayer(p.url, p.opts);
      // A provider that serves nothing but errors (blocked, offline, key required…)
      // gives way to the next one in the chain.
      let ok = 0, bad = 0;
      layer.on("tileload", () => { ok++; });
      layer.on("tileerror", () => { if (++bad >= 6 && ok === 0) next(); });
      entry.layer = layer.addTo(entry.map);
      if (p.cls) entry.map.getContainer().classList.add(p.cls);
      return;
    }
    // Vector: needs MapLibre (lazy) and a map that already has a view.
    loadGL().then(() => {
      if (entry.token !== token) return;
      entry.map.whenReady(() => {
        if (entry.token !== token) return;
        const layer = L.maplibreGL({ style: p.url, interactive: false });
        let loaded = false;
        layer.addTo(entry.map);
        entry.layer = layer;
        entry.map.getContainer().classList.add("vector-tiles");
        const gl = layer.getMaplibreMap && layer.getMaplibreMap();
        if (!gl) return next();
        gl.on("load", () => { loaded = true; });
        gl.on("error", () => { if (!loaded) next(); });
        setTimeout(() => { if (!loaded && entry.token === token) next(); }, 12000);
      });
    }).catch(next);
  }

  /** Give a Leaflet map the current basemap; it follows later style/theme changes. */
  function addBasemap(map) {
    if (map.attributionControl) map.attributionControl.setPrefix(false);
    const entry = { map, layer: null, step: 0, token: null };
    live.add(entry);
    map.on("unload", () => { entry.token = null; live.delete(entry); });
    apply(entry);
    return entry;
  }

  const restyle = () => live.forEach((e) => { e.step = 0; apply(e); });

  window.Basemap = {
    STYLES,
    get style() { return style; },
    /** Switch every map to another style ("clean" | "streets" | "satellite"). */
    set(s) { if (s === style) return; style = s; store.set("basemap", s); restyle(); },
    /** Re-skin for the current light/dark theme (vector styles swap in place). */
    refreshTheme() {
      live.forEach((e) => {
        const gl = e.layer && e.layer.getMaplibreMap && e.layer.getMaplibreMap();
        if (gl && e.provider === "vector") gl.setStyle(PROVIDERS.vector().url);
        else apply(e);
      });
    },
    /** Warm the MapLibre download so the first map opens with tiles ready. */
    preload() { if (style !== "streets") loadGL().catch(() => {}); },
    providerOf(map) { for (const e of live) if (e.map === map) return e.provider; return null; },
  };
  window.addBasemap = addBasemap;
})();
