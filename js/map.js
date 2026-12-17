/* Sonnenseite - map: swisstopo base maps, place markers coloured by sunshine, the "sea of fog" layer
   (terrain below the fog top, painted from elevation tiles), measured sunshine at stations, webcams,
   your position and the route preview. */
(function () {
  'use strict';
  const SS = window.SS, U = SS.util, E = SS.engine;
  const M = (SS.map = {});
  const WMTS = 'https://wmts.geo.admin.ch/1.0.0/';
  const BASES = {
    grey: { id: 'ch.swisstopo.pixelkarte-grau', cls: 'base-grey' },
    color: { id: 'ch.swisstopo.pixelkarte-farbe', cls: 'base-color' },
    winter: { id: 'ch.swisstopo.pixelkarte-farbe-winter', cls: 'base-color' },
    aerial: { id: 'ch.swisstopo.swissimage' },
  };
  const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  /* elevation tiles, decoded once and shared by the fog layer and the green land layer */
  const elevCache = new Map();
  function loadElev(z, x, y) {
    const key = z + '/' + x + '/' + y;
    if (elevCache.has(key)) return elevCache.get(key);
    const pr = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 256;
          const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
          const d = g.getImageData(0, 0, 256, 256).data, el = new Float32Array(65536);
          for (let i = 0, o = 0; i < 65536; i++, o += 4) el[i] = d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768;
          resolve(el);
        } catch (e) { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = TERRARIUM.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    });
    elevCache.set(key, pr);
    if (elevCache.size > 160) elevCache.delete(elevCache.keys().next().value);
    return pr;
  }
  const ATTR = '&copy; <a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener">swisstopo</a>';
  let map, base, under, fog, green, forest, wind, trails, avalG, winterT, snowshoe, sat, gPlaces, gStations, gWebcams, homeMk, meMk, meCircle, routeLine, handlers = {};
  const markers = {};

  const tileLat = (yn) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * yn))) * 180) / Math.PI;

  /* Canvas tiles are painted a few at a time, within a small time budget per frame, so zooming and panning stay
     smooth while new tiles come in. */
  const paintQ = [];
  let paintRaf = 0;
  function queuePaint(job) { paintQ.push(job); if (!paintRaf) paintRaf = requestAnimationFrame(runPaint); }
  function runPaint() {
    paintRaf = 0;
    const t0 = performance.now();
    while (paintQ.length && performance.now() - t0 < 7) { const j = paintQ.shift(); try { j(); } catch (e) { /* a tile that failed stays empty */ } }
    if (paintQ.length) paintRaf = requestAnimationFrame(runPaint);
  }
  const greenCache = new Map();

  const FogLayer = L.GridLayer.extend({
    options: { minZoom: 7, maxNativeZoom: 11, tileSize: 256, pane: 'fog', updateWhenZooming: false, keepBuffer: 1, bounds: [[44.9, 4.6], [48.7, 11.8]], attribution: 'Terrain: Mapzen' },
    createTile: function (coords, done) {
      const c = L.DomUtil.create('canvas', 'leaflet-tile'), self = this;
      c.width = c.height = 256; c._coords = coords;
      loadElev(coords.z, coords.x, coords.y).then((el) => { c._elev = el; if (el) queuePaint(() => { self.paint(c); done(null, c); }); else done(null, c); });
      return c;
    },
    paint: function (c) {
      const el = c._elev;
      if (!el) return;
      const g = c.getContext('2d'), f = M.fogFn;
      g.clearRect(0, 0, 256, 256);
      if (!f) return;
      const co = c._coords, n = Math.pow(2, co.z);
      const at = (x, y) => f(tileLat(y / n), (x / n) * 360 - 180);
      const t00 = at(co.x, co.y), t10 = at(co.x + 1, co.y), t01 = at(co.x, co.y + 1), t11 = at(co.x + 1, co.y + 1);
      if (t00 <= 0 && t10 <= 0 && t01 <= 0 && t11 <= 0) return;
      const img = g.createImageData(256, 256), d = img.data;
      const dark = SS.app && SS.app.isDark && SS.app.isDark();
      const R = dark ? 206 : 252, G = dark ? 215 : 253, B = dark ? 225 : 255;
      const aRim = dark ? 190 : 225, aMin = dark ? 70 : 105, aMax = dark ? 115 : 155;
      for (let py = 0, i = 0, o = 0; py < 256; py++) {
        const v = (py + 0.5) / 256, tl = t00 + (t01 - t00) * v, tr = t10 + (t11 - t10) * v;
        for (let px = 0; px < 256; px++, i++, o += 4) {
          const dz = tl + (tr - tl) * ((px + 0.5) / 256) - el[i];
          if (dz > 0) {
            d[o] = R; d[o + 1] = G; d[o + 2] = B;
            d[o + 3] = dz < 12 ? aRim : dz < 60 ? aMin + (aMax - aMin) * (dz / 60) : aMax;      /* a stronger rim marks the fog shoreline */
          }
        }
      }
      g.putImageData(img, 0, 0);
    },
    repaint: function () { for (const k in this._tiles) { const el = this._tiles[k].el; queuePaint(() => this.paint(el)); } },
  });

  /* Green land: a light green wash, multiplied over the topographic map, on land below the treeline. It fades out
     between 1600 and 2300 m so rock, scree and glaciers keep their colours, and skips lakes (perfectly flat in the
     elevation model). Forests come on top from the official swissTLM3D forest layer, in darker green. */
  const GreenLayer = L.GridLayer.extend({
    options: { minZoom: 5, maxNativeZoom: 12, tileSize: 256, pane: 'green', updateWhenZooming: false, keepBuffer: 1, bounds: [[44.9, 4.6], [48.7, 11.8]] },
    createTile: function (coords, done) {
      const c = L.DomUtil.create('canvas', 'leaflet-tile'), self = this;
      c.width = c.height = 256; c._key = coords.z + '/' + coords.x + '/' + coords.y;
      loadElev(coords.z, coords.x, coords.y).then((el) => { c._elev = el; if (el) queuePaint(() => { self.paint(c); done(null, c); }); else done(null, c); });
      return c;
    },
    paint: function (c) {
      const el = c._elev, g = c.getContext('2d');
      if (!el) return;
      const dark = SS.app && SS.app.isDark && SS.app.isDark(), ck = c._key + (dark ? 'd' : 'l'), hit = greenCache.get(ck);
      if (hit) { g.putImageData(hit, 0, 0); return; }
      const R = dark ? 176 : 196, G = dark ? 214 : 226, B = dark ? 150 : 158, A = dark ? 205 : 235;
      const img = g.createImageData(256, 256), d = img.data;
      for (let y = 0, i = 0; y < 256; y++) {
        const up = y > 0 ? -256 : 0, dn = y < 255 ? 256 : 0;
        for (let x = 0; x < 256; x++, i++) {
          const h = el[i];
          if (h > 2300) continue;
          const lf = x > 0 ? -1 : 0, rt = x < 255 ? 1 : 0;
          /* water: the elevation model is perfectly flat over lakes (3 by 3 neighbourhood within 0.25 m) */
          let mn = h, mx = h, v;
          v = el[i + up + lf]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + up]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + up + rt]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + lf]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + rt]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + dn + lf]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + dn]; if (v < mn) mn = v; if (v > mx) mx = v;
          v = el[i + dn + rt]; if (v < mn) mn = v; if (v > mx) mx = v;
          if (mx - mn < 0.25) continue;
          const o = i * 4, f = h <= 1600 ? 1 : (2300 - h) / 700;
          d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = Math.round(A * f);
        }
      }
      g.putImageData(img, 0, 0);
      greenCache.set(ck, img);
      if (greenCache.size > 160) greenCache.delete(greenCache.keys().next().value);
    },
    repaint: function () { for (const k in this._tiles) { const el = this._tiles[k].el; queuePaint(() => this.paint(el)); } },
  });

  /* Wind: streaks drift with the forecast wind of the chosen hour, blended between places by distance.
     Faster and darker where it blows harder. With reduced motion, still arrows are drawn instead. */
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const WindLayer = L.Layer.extend({
    onAdd: function (m) {
      this._c = L.DomUtil.create('canvas', 'wind-canvas', m.getPane('wind'));
      this._ctx = this._c.getContext('2d');
      m.on('movestart zoomstart', this._stop, this); m.on('moveend resize', this._later, this);
      this._reset();
    },
    onRemove: function (m) {
      this._stop(); m.off('movestart zoomstart', this._stop, this); m.off('moveend resize', this._later, this);
      L.DomUtil.remove(this._c); this._c = null;
    },
    setField: function (fn) { this._fn = fn; if (this._map) this._reset(); },
    setActive: function (on) { if (this._active === on) return; this._active = on; if (this._map) this._reset(); },
    /* restart a moment after the map stops moving, so new map tiles get drawn first */
    _later: function () { clearTimeout(this._tm); this._tm = setTimeout(() => { if (this._map) this._reset(); }, 350); },
    _stop: function () { clearTimeout(this._tm); cancelAnimationFrame(this._raf); this._raf = 0; if (this._c) this._ctx.clearRect(0, 0, this._c.width, this._c.height); },
    _reset: function () {
      this._stop();
      const m = this._map, size = m.getSize(), c = this._c, dpr = Math.min(1.25, window.devicePixelRatio || 1);
      L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
      c.width = size.x * dpr; c.height = size.y * dpr; c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
      this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!this._fn || this._active === false || !size.x) return;
      const dark = SS.app && SS.app.isDark && SS.app.isDark();
      this._col = dark ? '255,255,255' : '23,36,45';
      const S = 18, gw = Math.ceil(size.x / S) + 1, gh = Math.ceil(size.y / S) + 1, u = new Float32Array(gw * gh), v = new Float32Array(gw * gh), sp = new Float32Array(gw * gh), k = 0.04;
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          const ll = m.containerPointToLatLng([i * S, j * S]), w = this._fn(ll.lat, ll.lng), idx = j * gw + i;
          if (!w) continue;
          const to = ((w.dir + 180) * Math.PI) / 180;          /* the wind blows from dir towards dir + 180 */
          const pxf = w.speed < 0.5 ? 0 : 2 * (0.35 + w.speed * k);      /* pixels per step (30 steps a second): light winds still move visibly */
          u[idx] = Math.sin(to) * pxf; v[idx] = -Math.cos(to) * pxf; sp[idx] = w.speed;
        }
      }
      this._g = { S: S, gw: gw, gh: gh, u: u, v: v, sp: sp, W: size.x, H: size.y };
      if (reduceMotion) { this._arrows(); return; }
      const n = Math.round(Math.min(900, Math.max(200, (size.x * size.y) / 1000)));
      this._p = [];
      for (let q = 0; q < n; q++) this._p.push(this._spawn({}));
      let odd = false;
      const tick = () => { odd = !odd; if (odd) this._step(); this._raf = requestAnimationFrame(tick); };
      this._raf = requestAnimationFrame(tick);
    },
    _spawn: function (p) { const g = this._g; p.x = Math.random() * g.W; p.y = Math.random() * g.H; p.age = Math.floor(Math.random() * 30); p.life = 25 + Math.random() * 30; p.tx = [p.x]; p.ty = [p.y]; return p; },
    _at: function (x, y) {
      const g = this._g, fx = x / g.S, fy = y / g.S, i = Math.floor(fx), j = Math.floor(fy);
      if (i < 0 || j < 0 || i >= g.gw - 1 || j >= g.gh - 1) return null;
      const a = fx - i, b = fy - j, i0 = j * g.gw + i, i1 = i0 + 1, i2 = i0 + g.gw, i3 = i2 + 1;
      const lerp = (A) => (A[i0] * (1 - a) + A[i1] * a) * (1 - b) + (A[i2] * (1 - a) + A[i3] * a) * b;
      return [lerp(g.u), lerp(g.v), lerp(g.sp)];
    },
    /* each streak keeps its last few positions; the canvas is cleared and the short trails drawn again, newer half darker */
    _step: function () {
      const ctx = this._ctx, g = this._g, TR = 7;
      ctx.clearRect(0, 0, g.W, g.H);
      ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const head = [new Path2D(), new Path2D(), new Path2D()], tail = [new Path2D(), new Path2D(), new Path2D()];
      for (let q = 0; q < this._p.length; q++) {
        const p = this._p[q], w = this._at(p.x, p.y);
        if (!w || ++p.age > p.life || w[2] < 0.5) { this._spawn(p); p.age = 0; continue; }
        p.x += w[0]; p.y += w[1];
        p.tx.push(p.x); p.ty.push(p.y);
        if (p.tx.length > TR) { p.tx.shift(); p.ty.shift(); }
        const n = p.tx.length;
        if (n < 2) continue;
        const b = w[2] < 15 ? 0 : w[2] < 35 ? 1 : 2, mid = Math.max(1, n >> 1);
        const T = tail[b], H = head[b];
        T.moveTo(p.tx[0], p.ty[0]); for (let k = 1; k <= mid; k++) T.lineTo(p.tx[k], p.ty[k]);
        H.moveTo(p.tx[mid], p.ty[mid]); for (let k = mid + 1; k < n; k++) H.lineTo(p.tx[k], p.ty[k]);
      }
      const al = [0.5, 0.7, 0.92];
      for (let b = 0; b < 3; b++) {
        ctx.strokeStyle = 'rgba(' + this._col + ',' + (al[b] * 0.4).toFixed(2) + ')'; ctx.stroke(tail[b]);
        ctx.strokeStyle = 'rgba(' + this._col + ',' + al[b] + ')'; ctx.stroke(head[b]);
      }
    },
    _arrows: function () {
      const ctx = this._ctx, g = this._g;
      ctx.strokeStyle = 'rgba(' + this._col + ',0.7)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let y = 24; y < g.H; y += 48) {
        for (let x = 24; x < g.W; x += 48) {
          const w = this._at(x, y);
          if (!w || w[2] < 1) continue;
          const a = Math.atan2(w[1], w[0]), len = Math.min(20, 6 + w[2] * 0.4), ca = Math.cos(a), sa = Math.sin(a);
          const x1 = x - ca * len * 0.5, y1 = y - sa * len * 0.5, x2 = x + ca * len * 0.5, y2 = y + sa * len * 0.5;
          ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
          ctx.lineTo(x2 - Math.cos(a - 0.5) * 5, y2 - Math.sin(a - 0.5) * 5); ctx.moveTo(x2, y2); ctx.lineTo(x2 - Math.cos(a + 0.5) * 5, y2 - Math.sin(a + 0.5) * 5);
        }
      }
      ctx.stroke();
    },
  });

  const underStyle = () => (SS.app && SS.app.isDark && SS.app.isDark() ? 'dark_all' : 'light_all');
  M.refreshTheme = function () { if (wind && map.hasLayer(wind)) wind._reset(); if (fog && map.hasLayer(fog)) fog.repaint(); if (green && map.hasLayer(green)) green.repaint(); };

  M.init = function (h) {
    handlers = h || {};
    /* Switzerland only: you cannot pan away from it or zoom out past the whole country; outside the border fades out */
    const CH = L.latLngBounds([[45.817, 5.956], [47.808, 10.492]]);
    map = L.map('map', { center: [46.82, 8.25], zoom: 8, minZoom: 6, maxZoom: 16, zoomSnap: 0.1, zoomDelta: 0.5, wheelPxPerZoomLevel: 80, wheelDebounceTime: 20, bounceAtZoomLimits: false, zoomControl: false, attributionControl: true, maxBounds: CH.pad(0.06), maxBoundsViscosity: 1 });
    const fitMin = () => { const z = map.getBoundsZoom(CH, false); if (z === z) map.setMinZoom(Math.max(5.5, z)); };
    fitMin(); map.on('resize', fitMin);
    M.leaflet = map;
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.createPane('fog').style.zIndex = 350;
    ['green', 'forest'].forEach((n, k) => { const p = map.createPane(n); p.style.zIndex = 240 + k * 10; p.style.pointerEvents = 'none'; });
    green = new GreenLayer();
    const wp = map.createPane('wind'); wp.style.zIndex = 380; wp.style.pointerEvents = 'none';
    wind = new WindLayer();
    forest = L.tileLayer(WMTS + 'ch.swisstopo.swisstlm3d-wald/default/current/3857/{z}/{x}/{y}.png', { pane: 'forest', opacity: 0.5, maxNativeZoom: 17, maxZoom: 18, bounds: [[45.6, 5.7], [47.95, 10.7]] });
    /* the national map has its own detailed colours close up, so the wash fades as you zoom in */
    const lushFade = () => { const z = map.getZoom(); green.setOpacity(z <= 11 ? 1 : z <= 12 ? 0.7 : z <= 13 ? 0.45 : 0.3); forest.setOpacity(z <= 12 ? 0.5 : 0.35); };
    map.on('zoomend', lushFade); lushFade();
    ['trails', 'aval'].forEach((n, k) => { const p = map.createPane(n); p.style.zIndex = 300 - k * 20; p.style.pointerEvents = 'none'; });
    trails = L.tileLayer(WMTS + 'ch.swisstopo.swisstlm3d-wanderwege/default/current/3857/{z}/{x}/{y}.png', { pane: 'trails', minZoom: 10, maxNativeZoom: 18, maxZoom: 18, bounds: [[45.6, 5.7], [47.95, 10.7]], attribution: 'Hiking trails © swisstopo' });
    avalG = L.layerGroup();
    const tl = (id) => L.tileLayer(WMTS + id + '/default/current/3857/{z}/{x}/{y}.png', { pane: 'trails', minZoom: 10, maxNativeZoom: 18, maxZoom: 18, bounds: [[45.6, 5.7], [47.95, 10.7]], attribution: 'Winter trails © ASTRA, SchweizMobil' });
    winterT = tl('ch.astra.winterwanderwege'); snowshoe = tl('ch.astra.schneeschuhwanderwege');
    const sp = map.createPane('sat'); sp.style.zIndex = 330; sp.style.pointerEvents = 'none';
    sat = L.tileLayer.wms('https://view.eumetsat.int/geoserver/wms', { pane: 'sat', layers: 'mtg_fd:rgb_geocolour', format: 'image/jpeg', transparent: false, version: '1.3.0', opacity: 0.88, tileSize: 512, attribution: 'Satellite © EUMETSAT', time: M.satTime() });
    map.createPane('mask').style.zIndex = 420;
    map.getPane('mask').style.pointerEvents = 'none';
    if (window.SS_BORDER) {
      L.polygon([[[30, -20], [30, 40], [62, 40], [62, -20]], window.SS_BORDER], { pane: 'mask', className: 'ch-mask', stroke: false, interactive: false }).addTo(map);
      L.polygon(window.SS_BORDER, { pane: 'mask', className: 'ch-border', fill: false, weight: 1.6, interactive: false }).addTo(map);
    }
    map.getPane('fog').style.pointerEvents = 'none';
    gPlaces = L.layerGroup().addTo(map); gStations = L.layerGroup(); gWebcams = L.layerGroup();
    fog = new FogLayer(); M._fog = fog;
    E.places.forEach((p) => {
      const mk = L.marker([p.la, p.lo], {
        icon: L.divIcon({ className: '', html: '<div class="mk k-' + p.k + '" data-id="' + p.id + '"><span>' + U.esc(p.n) + '</span></div>', iconSize: [0, 0] }),
        title: p.n + ' · ' + U.fmtAlt(p.e), keyboard: false, zIndexOffset: p.k === 'town' ? 0 : p.e,
      });
      mk.on('click', () => handlers.onPlace && handlers.onPlace(p.id));
      mk.addTo(gPlaces); markers[p.id] = mk;
    });
    const zc = () => { const z = map.getZoom(), c = map.getContainer().classList; c.toggle('z-mid', z >= 10 && z < 12); c.toggle('z-high', z >= 12); };
    map.on('zoomend', zc); zc();
    map.on('click', (e) => handlers.onMapClick && handlers.onMapClick(e.latlng));
  };

  M.setBase = function (name) {
    const b = BASES[name] || BASES.grey;
    if (base) map.removeLayer(base);
    base = L.tileLayer(WMTS + b.id + '/default/current/3857/{z}/{x}/{y}.jpeg', { attribution: ATTR, keepBuffer: 3, maxNativeZoom: 18, maxZoom: 18, className: b.cls || '', bounds: [[44.9, 4.6], [48.7, 11.8]], zIndex: 2 }).addTo(map);
    const lush = name === 'color';
    [green, forest].forEach((l) => { if (!l) return; if (lush && !map.hasLayer(l)) l.addTo(map); if (!lush && map.hasLayer(l)) map.removeLayer(l); });
  };
  M.setLayer = function (name, on) {
    const g = name === 'fog' ? fog : name === 'wind' ? wind : name === 'trails' ? trails : name === 'aval' ? avalG : name === 'winter' ? winterT : name === 'snowshoe' ? snowshoe : name === 'sat' ? sat : name === 'stations' ? gStations : gWebcams;
    if (on && !map.hasLayer(g)) g.addTo(map);
    if (!on && map.hasLayer(g)) map.removeLayer(g);
    if (name === 'webcams' && on && !gWebcams._built) buildWebcams();
  };
  /* avalanche danger regions, coloured by the official scale. list: [{geom, level, name, expected}] */
  /* the newest complete Meteosat image: images arrive about 20 minutes after they are taken, every 10 minutes */
  M.satTime = function () { const t = Math.floor((Date.now() - 25 * 60000) / 600000) * 600000; return new Date(t).toISOString().slice(0, 19) + 'Z'; };
  M.refreshSat = function () { const t = M.satTime(); if (sat && sat.wmsParams.time !== t) sat.setParams({ time: t }); return Date.parse(t); };
  M.setAvalanche = function (list) {
    avalG.clearLayers();
    (list || []).forEach((r) => {
      if (!r.level) return;
      L.geoJSON(r.geom, { pane: 'aval', interactive: false, style: { stroke: true, color: '#7a5a00', weight: 0.6, opacity: 0.5, fillColor: E.AV_COLOR[r.level], fillOpacity: r.level >= 3 ? 0.42 : 0.3 } }).addTo(avalG);
    });
  };
  M.setWind = function (fn) { if (wind) wind.setField(fn); };
  M.setWindActive = function (on) { if (wind) wind.setActive(!!on); };
  M.setFog = function (fn) { M.fogFn = fn; if (map.hasLayer(fog)) fog.repaint(); };

  /* colour every place marker for the selected hour. info(p) -> {sun, state, dim, fav, sel} */
  M.paintPlaces = function (info) {
    E.places.forEach((p) => {
      const el = markers[p.id].getElement();
      if (!el) return;
      const d = el.firstChild, s = info(p);
      d.style.background = s.state === 'night' ? 'var(--night)' : s.state === 'shade' ? 'var(--shade)' : s.state === 'nodata' ? '#c9d1d8' : U.sunColor(s.sun);
      d.classList.toggle('dim', !!s.dim); d.classList.toggle('fav', !!s.fav); d.classList.toggle('sel', !!s.sel);
    });
  };

  M.paintStations = function () {
    gStations.clearLayers();
    if (!E.obs) return;
    E.obs.list.forEach((s) => {
      if (s.sun == null || !s.canSee) return;            /* no reading is possible while the sun is below the station's skyline */
      const mk = L.marker([s.la, s.lo], { icon: L.divIcon({ className: '', html: '<div class="st' + (s.canSee ? '' : ' blind') + '" style="background:' + (s.canSee ? U.sunColor((s.sun / 10) * 0.9) : '#c9d1d8') + '"></div>', iconSize: [0, 0] }), title: s.n, zIndexOffset: -500 });
      mk.bindPopup(() => '<b>' + U.esc(s.n) + '</b><br><span class="muted">MeteoSwiss station · ' + U.fmtAlt(s.e) + '</span><br>'
        + (s.canSee ? 'Sunshine: <b>' + Math.round(s.sun) + ' of 10 min</b>' : 'Sun not visible from here right now')
        + (s.t != null ? '<br>Temperature: ' + U.fmtTemp(s.t) : '') + (s.rh != null ? ' · Humidity: ' + Math.round(s.rh) + '%' : '')
        + (s.w != null ? '<br>Wind: ' + U.fmtWind(s.w) + (s.wd != null ? ' from ' + U.compass(s.wd) : '') : '')
        + '<br><span class="muted">Measured ' + SS.tz.hm(s.ts) + '</span>');
      mk.addTo(gStations);
    });
  };

  function buildWebcams() {
    gWebcams._built = true;
    E.webcams.forEach((w) => {
      const mk = L.marker([w.la, w.lo], { icon: L.divIcon({ className: '', html: '<div class="wc"><svg class="ic"><use href="#i-cam"/></svg></div>', iconSize: [0, 0] }), title: w.n, zIndexOffset: -200 });
      mk.bindPopup(() => '<b>' + U.esc(w.n) + '</b><br><span class="muted">Webcam · ' + U.fmtAlt(w.e) + '</span>'
        + (w.i ? '<img src="' + U.esc(w.i) + '" alt="Latest image from ' + U.esc(w.n) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '<br>')
        + '<a class="pop-btn" href="' + U.esc(w.u) + '" target="_blank" rel="noopener">Open live webcam</a>', { minWidth: 220 });
      mk.addTo(gWebcams);
    });
  }

  M.setHome = function (home) {
    if (homeMk) map.removeLayer(homeMk);
    homeMk = L.marker([home.lat, home.lon], { icon: L.divIcon({ className: '', html: '<div class="homepin"><svg viewBox="0 0 24 24"><use href="#i-pin"/></svg></div>', iconSize: [0, 0] }), title: 'Start: ' + home.name, zIndexOffset: 5000, interactive: false }).addTo(map);
  };
  M.setMe = function (lat, lon, acc) {
    if (!meMk) { meMk = L.marker([lat, lon], { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [0, 0] }), zIndexOffset: 6000, interactive: false }).addTo(map); meCircle = L.circle([lat, lon], { radius: acc || 30, weight: 1, color: '#2B7BD1', fillOpacity: 0.12, interactive: false }).addTo(map); }
    else { meMk.setLatLng([lat, lon]); meCircle.setLatLng([lat, lon]); meCircle.setRadius(acc || 30); }
  };
  M.showRoute = function (line) {
    M.clearRoute();
    routeLine = L.polyline(line, { color: '#2B7BD1', weight: 5, opacity: 0.85, lineCap: 'round' }).addTo(map);
    map.fitBounds(routeLine.getBounds(), { padding: [40, 40] });
  };
  M.clearRoute = function () { if (routeLine) { map.removeLayer(routeLine); routeLine = null; } };
  M.focus = function (p, zoom) { map.setView([p.la, p.lo], Math.max(map.getZoom(), zoom || 11), { animate: true }); };
  M.fitAround = function (home, km) {
    const dLat = km / 111, dLon = km / (111 * Math.cos((home.lat * Math.PI) / 180));
    map.fitBounds([[home.lat - dLat, home.lon - dLon], [home.lat + dLat, home.lon + dLon]]);
  };
  M.popup = function (ll, html, onClick) {
    const div = document.createElement('div');
    div.innerHTML = html;
    if (onClick) div.addEventListener('click', onClick);
    if (!M._pop) M._pop = L.popup({ maxWidth: 270, autoPanPadding: [40, 40] });
    M._pop.setLatLng(ll).setContent(div).openOn(map);
  };
  M.closePopup = function () { if (map) map.closePopup(); };
  M.invalidate = function () { if (map) map.invalidateSize(); };
})();
