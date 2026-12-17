/* Sonnenseite - interface rendering: fog brief, ranked list, place details, settings. */
(function () {
  'use strict';
  const SS = window.SS, U = SS.util, T = SS.tz, E = SS.engine, Sun = SS.sun;
  const UI = (SS.ui = {});
  const $ = U.$, esc = U.esc;
  const ic = (n) => '<svg class="ic"><use href="#i-' + n + '"/></svg>';
  const KIND = { peak: 'Summit', hill: 'Viewpoint', village: 'Mountain village', pass: 'Pass', town: 'Town' };
  const ACCESS = { cable: 'cable car', funi: 'funicular', cog: 'mountain railway', walk: 'walk' };
  const CONF = { likely: 'Sun likely', maybe: '50/50', unlikely: 'Sun unlikely' };
  const CONF_LONG = { likely: 'Sun likely: the forecast is clear-cut here.', maybe: '50/50: this spot is close to the top of the fog, or the cloud forecast is borderline. Check the webcam before you go.', unlikely: 'Sun unlikely here on this day.' };
  const CAMWORD = { blue: 'blue sky', fog: 'fog or cloud' };
  const flatHz = new Float32Array(180);
  let toastTimer = null;

  UI.toast = function (msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || 3200);
  };
  UI.banner = function (msg, label, fn) {
    const b = $('#banner');
    if (!msg) { b.hidden = true; return; }
    b.innerHTML = ic('warn') + '<span>' + esc(msg) + '</span>' + (label ? '<button type="button">' + esc(label) + '</button>' : '');
    b.hidden = false;
    if (label) b.querySelector('button').onclick = fn;
  };

  const stateIcon = (o) => (!o || o.state === 'nodata' ? 'cloud' : o.state === 'night' ? 'moon' : o.state === 'shade' ? 'shade' : o.sun >= 0.4 ? 'sun' : o.leff >= 0.6 ? 'fog' : 'cloud');
  const stateBg = (o) => (!o || o.state === 'nodata' ? '#c9d1d8' : o.state === 'night' ? 'var(--night)' : o.state === 'shade' ? 'var(--shade)' : U.sunColor(o.sun));
  const cell = (o, cur) => {
    const cls = (o.state === 'night' ? 'ni' : o.state === 'shade' ? 'sh' : o.state === 'nodata' ? 'na' : '') + (cur ? ' cur' : '');
    return '<i' + (cls ? ' class="' + cls.trim() + '"' : '') + (cls.indexOf('n') === 0 || cls.indexOf('sh') === 0 ? '' : ' style="background:' + U.sunColor(o.sun) + '"') + '></i>';
  };
  function accessText(p, tr) {
    const drive = (tr.exact ? '' : '~') + U.fmtDur(tr.drive);
    if (p.a.length === 3) return drive + ' + ' + p.a[2] + ' min ' + ACCESS[p.a[0]];
    return drive + (p.a[0] === 'train' ? ' by car' : ' by car');
  }
  /* daylight hours (local) for the strip, from the flat-horizon sunrise and sunset at the starting point */
  function lightRange(dayStart) {
    const h = SS.app.home, w = Sun.dayWindow(flatHz, dayStart, h.lat, h.lon);
    if (w.rise == null) return [7, 18];
    return [Math.max(0, T.hour(w.rise)), Math.min(23, T.hour(w.set - 60000))];
  }

  /* ------------------------------------------------------------------ day chips and hour slider */
  UI.renderWhen = function () {
    const A = SS.app, days = E.days(), now = E.now();
    $('#days').innerHTML = days.map((d) => {
      const est = E.atPoint(A.home.lat, A.home.lon, A.home.ele, E.hourIndex(d + 12 * 3600000));
      const sel = d === A.sel.dayStart;
      return '<button type="button" class="day" role="tab" aria-selected="' + sel + '" data-day="' + d + '"><b>' + esc(T.dayLabel(d + 43200000, now)) + '</b><small>' + esc(T.date(d + 43200000).replace(/^\w+ /, '')) + (est && est.sun === est.sun ? ' · ' + (est.sun >= 0.45 ? 'sun' : est.low >= 0.6 ? 'fog' : 'cloud') : '') + '</small></button>';
    }).join('');
    const hr = $('#hour');
    hr.value = String(T.hour(A.sel.atMs));
    $('#hour-label').textContent = T.hm(A.sel.atMs);
    $('#home-name').textContent = A.home.name;
  };

  /* ------------------------------------------------------------------ fog brief */
  function ladderSvg(rows, prof, dayStart) {
    const A = SS.app, W = 400, H = 196, x0 = 44, x1 = 392, y0 = 14, y1 = 164;
    const maxT = Math.min(A.state.maxTravel, 240);
    const pts = rows.filter((r) => r.travel.total === r.travel.total && r.travel.total <= maxT);
    let zMax = 1500;
    pts.forEach((r) => { if (r.p.e > zMax) zMax = r.p.e; });
    zMax = Math.min(3400, Math.ceil((zMax + 100) / 500) * 500);
    const zMin = Math.floor(Math.min(A.home.ele, 400) / 100) * 100 - 100;
    const X = (m) => x0 + (m / maxT) * (x1 - x0), Y = (z) => y1 - ((U.clamp(z, zMin, zMax) - zMin) / (zMax - zMin)) * (y1 - y0);
    let fogLabel = '';
    const edge = (yTop) => { let d = ''; for (let x = x0; x <= x1 + 0.1; x += 6) d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + (yTop + Math.sin((x - x0) / 19) * 2 + Math.sin((x - x0) / 7) * 0.8).toFixed(1); return d; };
    /* the fog sea: filled body plus a drawn shoreline, the app's signature line */
    const wave = (yTop) => 'M' + x0 + ' ' + y1 + 'L' + x0 + ' ' + yTop.toFixed(1) + edge(yTop).replace(/^M/, 'L') + 'L' + x1 + ' ' + y1 + 'Z" fill="url(#fg)"/><path d="' + edge(yTop) + '" fill="none" stroke="var(--fog)" stroke-width="1.4" stroke-linecap="round';
    let s = '<svg class="ladder" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Places by travel time and altitude, with the fog layer">';
    s += '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky-top)"/><stop offset="1" stop-color="var(--sky-low)"/></linearGradient><linearGradient id="fg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--fogsea)" stop-opacity=".96"/><stop offset="1" stop-color="var(--fog)" stop-opacity=".5"/></linearGradient></defs>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + (x1 - x0) + '" height="' + (y1 - y0) + '" fill="url(#sky)" rx="8"/>';
    if (prof.state === 'fog') {
      s += '<path d="' + wave(Y(prof.top)) + '" fill="url(#fg)"/>';
      fogLabel = '<text x="' + (x0 + 6) + '" y="' + (Y(prof.hi) - 5) + '" class="lbl">fog top ' + (U.fmtAltRound(prof.lo) === U.fmtAltRound(prof.hi) ? esc(U.fmtAltRound(prof.lo)) : esc(U.fmtAltRound(prof.lo)) + ' to ' + esc(U.fmtAltRound(prof.hi))) + '</text>';
    } else if (prof.state === 'deck') {
      s += '<path d="' + wave(Y(Math.min(zMax, prof.lo + 150))) + '" fill="url(#fg)"/>';
    }
    for (let z = Math.ceil((zMin + 1) / 500) * 500; z <= zMax; z += 500) s += '<line class="axis" x1="' + x0 + '" x2="' + x1 + '" y1="' + Y(z) + '" y2="' + Y(z) + '" stroke-dasharray="2 4"/><text x="' + (x0 - 5) + '" y="' + (Y(z) + 3.5) + '" text-anchor="end">' + esc(U.units() === 'imperial' ? Math.round(z * 3.28084 / 100) * 100 : z) + '</text>';
    const stepT = maxT > 150 ? 60 : 30;
    for (let m = stepT; m <= maxT; m += stepT) s += '<text x="' + X(m) + '" y="' + (y1 + 13) + '" text-anchor="' + (m + stepT > maxT && X(m) > x1 - 22 ? 'end' : 'middle') + '">' + (m % 60 === 0 ? m / 60 + ' h' : m + ' min') + '</text>';
    s += '<text x="' + x0 + '" y="' + (H - 4) + '">Travel time from ' + esc(A.home.name) + ' →</text><text x="' + x0 + '" y="' + (y0 - 4) + '">' + (U.units() === 'imperial' ? 'ft' : 'm') + '</text>';
    /* points: low sun first so sunny dots end up on top */
    const order = pts.slice().sort((a, b) => (a.now ? a.now.sun || 0 : 0) - (b.now ? b.now.sun || 0 : 0));
    order.forEach((r) => {
      s += '<circle class="pt" data-id="' + r.p.id + '" cx="' + X(r.travel.total).toFixed(1) + '" cy="' + Y(r.p.e).toFixed(1) + '" r="' + (r.p.k === 'town' ? 3.4 : 4.6) + '" fill="' + stateBg(r.now) + '" stroke="var(--surface)" stroke-width="1.2"><title>' + esc(r.p.n + ' · ' + U.fmtAlt(r.p.e)) + '</title></circle>';
    });
    /* label the best few without overlaps */
    const placed = [];
    rows.slice(0, 40).forEach((r) => {
      if (placed.length >= 6 || !(r.travel.total <= maxT) || !r.now || !(r.sunMin >= 45)) return;
      const cx = X(r.travel.total), cy = Y(r.p.e), w = r.p.n.length * 5.6 + 8, right = cx + 8 + w < x1;
      const bx = right ? cx + 7 : cx - 7 - w, by = cy - 6;
      if (placed.some((b) => bx < b[0] + b[2] && bx + w > b[0] && by < b[1] + 13 && by + 13 > b[1])) return;
      placed.push([bx, by, w]);
      s += '<text class="lbl pt" data-id="' + r.p.id + '" x="' + (right ? cx + 8 : cx - 8) + '" y="' + (cy + 3.5) + '"' + (right ? '' : ' text-anchor="end"') + '>' + esc(r.p.n) + '</text>';
    });
    s += fogLabel + '<path d="M' + (x0 - 1) + ' ' + Y(A.home.ele) + 'l-9 -5v10z" fill="var(--sky)"><title>Your starting point</title></path>';
    return s + '</svg>';
  }

  /* your saved places first, with a one-line sun summary each */
  function savedStrip() {
    const A = SS.app, ids = Object.keys(A.state.favs || {}).filter((id) => E.byId[id]);
    if (!ids.length || A.state.favOnly) return '';
    const items = ids.map((id) => { const p = E.byId[id], d = E.day(p.i, A.sel.dayStart, null); return { p: p, d: d }; }).sort((a, b) => b.d.sunAll - a.d.sunAll);
    return '<div class="saved"><h3>' + ic('star') + 'Your places</h3><div class="saved-row">' + items.map((x) => '<button type="button" class="saved-it" data-id="' + x.p.id + '"><b>' + esc(x.p.n) + '</b><small><i class="cdot c-' + x.d.conf + '"></i>' + (x.d.known ? U.fmtSunHours(x.d.sunAll) + ' of sun' : '–') + '</small></button>').join('') + '</div></div>';
  }
  /* Saturday and Sunday side by side: the best trip each day, and how the lowlands around home fare */
  function weekendCard(now) {
    const W = SS.app.weekend;
    if (!W || !W.length) return '';
    const WD = { Sat: 'Saturday', Sun: 'Sunday' };
    return '<div class="weekend"><h3>' + ic('sun') + 'This weekend</h3><div class="we-days' + (W.length === 1 ? ' one' : '') + '">' + W.map((w) => {
      const b = w.best, lab = T.dayStart(now) === w.dayStart ? 'Today' : WD[w.wd] || T.dayLabel(w.dayStart + 43200000, now);
      const home = w.homeSun === w.homeSun ? (w.homeSun >= 180 ? 'Sunny at home too' : w.homeSun >= 60 ? 'Some sun at home' : 'Grey at home') : '';
      return b
        ? '<button type="button" class="we-day" data-day="' + w.dayStart + '" data-open="' + b.p.id + '"><span class="we-lab">' + esc(lab) + ' <small>' + esc(T.date(w.dayStart + 43200000).replace(/^\w+ /, '')) + '</small></span><b>' + esc(b.p.n) + '</b><small>' + U.fmtSunHours(b.sunMin) + ' of sun · ' + CONF[b.day.conf] + (b.travel.total === b.travel.total ? ' · ' + U.fmtDur(b.travel.total) : '') + '</small>' + '</button>'
        : '<button type="button" class="we-day none" data-day="' + w.dayStart + '"><span class="we-lab">' + esc(lab) + '</span><b>No clear sunny trip</b><small>' + (home || 'Check again closer to the day') + '</small></button>';
    }).join('') + '</div></div>';
  }

  UI.renderBrief = function () {
    const A = SS.app, box = $('#brief');
    if (!E.fc) { box.innerHTML = '<div class="brief-head"><div class="eyebrow">Loading forecast</div><h2>Looking for the sun…</h2><p>Fetching the forecast for ' + E.places.length + ' places and the latest MeteoSwiss measurements.</p></div>'; return; }
    const h = E.hourIndex(A.sel.atMs), prof = E.profile(A.home.lat, A.home.lon, h), est = E.atPoint(A.home.lat, A.home.lon, A.home.ele, h);
    const now = E.now(), today = T.dayStart(now) === A.sel.dayStart, live = today && !E.fc.archive && Math.abs(A.sel.atMs - now) < 5400000;
    const dl = T.dayLabel(A.sel.dayStart + 43200000, now);
    const when = T.hm(A.sel.atMs) + (today ? '' : /^(Tomorrow|Yesterday)$/.test(dl) ? ' ' + dl.toLowerCase() : ' on ' + dl);
    let head;
    const chips = [];
    const under = prof.state === 'fog' && A.home.ele < prof.top;
    const range = (pr) => (U.fmtAltRound(pr.lo) === U.fmtAltRound(pr.hi) ? U.fmtAltRound(pr.lo) : U.fmtAltRound(pr.lo).replace(/ (m|ft)$/, '') + '–' + U.fmtAltRound(pr.hi));
    if (prof.state === 'fog') {
      head = 'Fog up to about ' + U.fmtAltRound(prof.top);
      chips.push('<span class="bchip ' + (under ? 'b-under' : 'b-above') + '">' + ic(under ? 'fog' : 'sun') + (under ? 'You are in it' : 'You are above it') + '</span>');
      chips.push('<span class="bchip">Top ' + range(prof) + '</span>');
      /* fog trend: compare with three hours later */
      const h3 = h + 3, p3 = h3 < E.fc.n ? E.profile(A.home.lat, A.home.lon, h3) : null, t3 = T.hm(A.sel.atMs + 3 * 3600000);
      if (p3 && p3.state === 'fog') {
        const dz = p3.top - prof.top;
        chips.push('<span class="bchip b-trend">' + (dz > 120 ? '↑ Rising to ' + U.fmtAltRound(p3.top) + ' by ' + t3 : dz < -120 ? '↓ Sinking to ' + U.fmtAltRound(p3.top) + ' by ' + t3 : '→ Steady until ' + t3) + '</span>');
      } else if (p3 && (p3.state === 'clear' || p3.state === 'patchy')) chips.push('<span class="bchip b-trend">↗ Breaking up by ' + t3 + '</span>');
    } else if (prof.state === 'deck') {
      head = 'Low cloud at every height';
      chips.push('<span class="bchip">No gap up to ' + U.fmtAltRound(prof.lo) + '</span>', '<span class="bchip">Look further away</span>');
    } else if (prof.state === 'patchy') {
      head = 'Patchy low cloud';
      chips.push('<span class="bchip">Sun and grey take turns</span>');
    } else if (prof.state === 'clear') {
      head = est && est.up ? (est.sun >= 0.5 ? 'No fog. The sun is out' : 'No fog, but cloud higher up') : 'No fog tonight';
    } else { head = 'No forecast for this hour'; chips.push('<span class="bchip">Pick another hour</span>'); }
    if (live && E.obs) {
      const op = E.obsProfile(A.home.lat, A.home.lon), t = T.hm(op.ts || E.obs.ts);
      const m = op.state === 'fog' ? 'sun from ' + U.fmtAlt(op.hi) : op.state === 'deck' ? 'grey up to ' + U.fmtAlt(op.lo) : op.state === 'clear' ? 'sunny' : op.state === 'patchy' ? 'mixed' : '';
      if (m) chips.push('<span class="bchip b-meas" title="MeteoSwiss stations nearby"><span class="dot"></span>Measured ' + t + ': ' + m + '</span>');
    }
    const rows = A.ranked || [];
    const best = rows.find((r) => !r.closed && !r.liftClosed && r.day.conf !== 'unlikely' && r.sunMin >= (today ? 45 : 90));
    let bb = '';
    if (best) {
      const tr = best.travel, lb = today ? E.leaveBy(best.day, tr.total, 60) : null;
      const leave = lb && lb.leave > now + 5 * 60000 ? ' · leave by ' + T.hm(Math.floor(lb.leave / 300000) * 300000) : '';
      const wm = E.warmerThanHome(best.p, A.home, h), warmTxt = wm >= 3 ? ' · ' + Math.round(wm) + '° warmer' : '';
      bb = '<button type="button" class="bestbet sign" data-id="' + best.p.id + '"><span class="sign-dest"><b>' + esc(best.p.n) + '</b><small>' + U.fmtAlt(best.p.e) + ' · ' + U.fmtSunHours(best.sunMin) + ' of sun' + warmTxt + leave + '</small></span>' + (tr.total === tr.total ? '<span class="sign-time">' + U.fmtDur(tr.total) + '</span>' : '') + '</button>';
    } else if (rows.length) {
      bb = '<div class="bestbet nosun">' + ic('cloud') + '<span><b>No sun within reach ' + (today ? 'today' : 'that day') + '</b><small>Try another day</small></span></div>';
    }
    const T1 = A.tomorrow;
    const tm = T1 && today ? '<button type="button" class="tomorrow" data-day="' + T1.dayStart + '">' + ic('sun') + '<span><b>Tomorrow: ' + esc(T1.p.n) + '</b><small>' + CONF[T1.conf] + ' · about ' + U.fmtSunHours(T1.sunMin) + ' of sun' + (T1.total === T1.total ? ' · ' + U.fmtDur(T1.total) + ' away' : '') + '</small></span><span class="go">Show</span></button>' : '';
    box.innerHTML = '<div class="brief-head"><div class="eyebrow">' + (E.fc.archive ? 'Replay of ' + esc(T.dateLong(A.sel.atMs)) : live ? 'Right now' : 'Forecast') + ' · ' + esc(A.home.name) + ' ' + U.fmtAlt(A.home.ele) + '</div><h2>' + esc(head) + '</h2>' + (chips.length ? '<div class="bchips">' + chips.join('') + '</div>' : '') + '</div>' + ladderSvg(rows, prof, A.sel.dayStart) + bb + tm + savedStrip() + weekendCard(now);
  };

  /* ------------------------------------------------------------------ list */
  UI.renderList = function () {
    const A = SS.app, ol = $('#results');
    if (!E.fc) { ol.innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>'; return; }
    const rows = A.ranked || [], now = E.now(), today = T.dayStart(now) === A.sel.dayStart;
    const [ha, hb] = lightRange(A.sel.dayStart), curH = T.hour(A.sel.atMs);
    $('#list-title').textContent = today ? 'Where the sun is today' : 'Where the sun is ' + (T.dayLabel(A.sel.dayStart + 43200000, now) === 'Tomorrow' ? 'tomorrow' : 'on ' + T.date(A.sel.dayStart + 43200000));
    if (!rows.length) { ol.innerHTML = '<li class="empty">No places match your filters. Open Filters and widen the travel time or altitude range.</li>'; return; }
    const shown = rows.slice(0, A.listLimit || 40);
    ol.innerHTML = shown.map((r) => {
      const p = r.p, o = r.now, tags = [];
      tags.push('<span class="tag t-conf t-' + r.day.conf + '">' + CONF[r.day.conf] + '</span>');
      if (r.day.fogBelowHours) tags.push('<span class="tag t-above">' + ic('sun') + 'Above the fog</span>');
      if (p.a.length === 3) tags.push('<span class="tag">' + ic(p.a[0] === 'walk' ? 'walk' : p.a[0] === 'cable' ? 'cable' : 'train') + p.a[2] + ' min ' + ACCESS[p.a[0]] + '</span>');
      if (r.closed) tags.push('<span class="tag t-warn">' + ic('warn') + 'Usually closed in winter</span>');
      const av = E.avalMatters(p) ? E.avalFor(p, A.sel.dayStart) : null;
      if (av && av.level >= 3) tags.push('<span class="tag t-warn">' + ic('snow') + 'Avalanche danger ' + av.level + '</span>');
      if (r.day.gust >= 50) tags.push('<span class="tag t-warn">' + ic('gust') + 'Gusts ' + U.fmtWind(r.day.gust) + '</span>');
      if (r.liftClosed) tags.push('<span class="tag t-warn">' + ic('warn') + 'No lift departures in the timetable</span>');
      else if (r.lift && r.lift.n > 0 && r.lift.last) tags.push('<span class="tag t-meas">' + ic('cable') + 'Lift running, last ' + T.hm(r.lift.last) + '</span>');
      const cr = today ? E.camResult(E.bestCam(p)) : null;
      if (cr && cr.ts && Date.now() - cr.ts < 50 * 60000 && CAMWORD[cr.state]) tags.push('<span class="tag t-cam-' + cr.state + '">' + ic('cam') + 'Webcam ' + T.hm(cr.ts) + ': ' + CAMWORD[cr.state] + '</span>');
      if (today && E.obs && !E.fc.archive) { const s = E.nearestStation(p.la, p.lo, p.e, 6, 150); if (s && s.canSee && s.sun >= 7) tags.push('<span class="tag t-meas">Measured sunny nearby</span>'); }
      if (r.day.conf !== 'unlikely' && E.sunsetView(p, A.sel.dayStart)) tags.push('<span class="tag t-eve">' + ic('sun') + 'Sunset view</span>');
      if (A.state.favs[p.id]) tags.push('<span class="tag">' + ic('star') + 'Saved</span>');
      const lead = tags.shift(), shown3 = [lead].concat(tags.filter((t) => t.indexOf('t-warn') >= 0), tags.filter((t) => t.indexOf('t-warn') < 0)).slice(0, 2);
      tags.length = 0; shown3.forEach((t) => tags.push(t));
      let strip = '';
      for (let k = ha; k <= hb; k++) strip += cell(r.day.hours[k], k === curH);
      return '<li><button type="button" class="row' + (r.closed || r.liftClosed ? ' closed' : '') + '" data-id="' + p.id + '">'
        + '<span class="badge-sun" style="background:' + stateBg(o) + '">' + ic(stateIcon(o)) + '</span>'
        + '<span class="row-main"><b>' + esc(p.n) + '</b><small>' + U.fmtAlt(p.e) + ' · ' + esc(p.c) + (r.travel.total === r.travel.total ? ' · ' + (r.travel.exact ? '' : '~') + U.fmtDur(r.travel.total) + (r.travel.mode === 'train' ? ' by train' : '') : '') + '</small></span>'
        + '<span class="row-sun"><b class="num">' + U.fmtSunHours(r.sunMin) + '</b><small>' + (today ? 'sun left' : 'of sun') + '</small></span>'
        + '<span class="strip" title="Hour by hour, ' + ha + ':00 to ' + (hb + 1) + ':00">' + strip + '</span>'
        + (tags.length ? '<span class="tags">' + tags.join('') + '</span>' : '') + '</button></li>';
    }).join('') + (rows.length > shown.length ? '<li><button type="button" class="btn block" id="more">Show ' + Math.min(40, rows.length - shown.length) + ' more places</button></li>' : '');
  };

  UI.renderLegend = function () {
    const satOn = SS.app && SS.app.state.layers.sat;
    $('#legend').innerHTML = (satOn ? '<div class="satnote">Satellite image ' + esc(T.hm(SS.map.refreshSat())) + '</div>' : '') + '<b>Sunshine at ' + esc(T.hm(SS.app.sel.atMs)) + '</b><div class="bar" style="background:linear-gradient(90deg,' + [0, 0.18, 0.36, 0.54, 0.72, 0.9].map(U.sunColor).join(',') + ')"></div><div class="ends"><span>none</span><span>full sun</span></div>';
  };
  UI.renderCredits = function () {
    const fc = E.fc;
    $('#credits').innerHTML = (fc ? 'Forecast: ' + esc((E.MODELS.find((m) => m.id === fc.model) || {}).name || fc.model) + ' via Open-Meteo, loaded ' + T.hm(fc.fetched) + (fc.stale ? ' (could not refresh)' : '') + '. ' : '')
      + (E.obs ? 'Measurements: MeteoSwiss, ' + T.hm(E.obs.ts) + '. ' : '') + 'Travel times: ' + (E.driveSource === 'osrm' ? 'OSRM road routing' : 'estimated from distance') + '. Sunshine is an estimate, not a promise: check the webcam before you leave.';
  };

  /* ------------------------------------------------------------------ place sheet */
  function sunPathSvg(p, dayStart) {
    const W = 400, H = 210, x0 = 8, x1 = 392, y0 = 10, y1 = 178, A0 = 45, A1 = 315, EMAX = 68;
    const X = (az) => x0 + ((az - A0) / (A1 - A0)) * (x1 - x0), Y = (alt) => y1 - (U.clamp(alt, -2, EMAX) / EMAX) * (y1 - y0);
    let s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Sun path over the terrain horizon"><rect x="' + x0 + '" y="' + y0 + '" width="' + (x1 - x0) + '" height="' + (y1 - y0) + '" fill="var(--surface-2)" rx="4"/>';
    for (let a = 15; a <= 60; a += 15) s += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + Y(a) + '" y2="' + Y(a) + '" stroke="var(--line)" stroke-dasharray="2 4"/><text x="' + (x0 + 3) + '" y="' + (Y(a) - 2) + '">' + a + '°</text>';
    const seasonal = (m, d, col) => {
      const y = T.parts(dayStart).y, ds = T.dayStart(Date.UTC(y, m - 1, d, 12));
      const tr = Sun.track(ds, p.la, p.lo, 15).filter((q) => q.az >= A0 && q.az <= A1);
      return tr.length ? '<polyline fill="none" stroke="' + col + '" stroke-width="1" stroke-dasharray="3 3" points="' + tr.map((q) => X(q.az).toFixed(1) + ',' + Y(q.alt).toFixed(1)).join(' ') + '"/>' : '';
    };
    s += seasonal(6, 21, 'var(--muted)') + seasonal(12, 21, 'var(--muted)');
    const tr = Sun.track(dayStart, p.la, p.lo, 5).filter((q) => q.az >= A0 && q.az <= A1);
    let seg = [], vis = null;
    const flush = () => { if (seg.length > 1) s += '<polyline fill="none" stroke="' + (vis ? 'var(--sun)' : 'var(--shade)') + '" stroke-width="' + (vis ? 3.2 : 1.8) + '" stroke-linecap="round" points="' + seg.join(' ') + '"/>'; };
    tr.forEach((q) => {
      const v = q.alt > Math.max(Sun.horizonAt(p.hzArr, q.az), 0), pt = X(q.az).toFixed(1) + ',' + Y(q.alt).toFixed(1);
      if (vis !== null && v !== vis) { seg.push(pt); flush(); seg = []; }
      vis = v; seg.push(pt);
    });
    flush();
    let poly = 'M' + x0 + ' ' + y1;
    for (let az = A0; az <= A1; az += 2) poly += 'L' + X(az).toFixed(1) + ' ' + Y(Math.max(0, Sun.horizonAt(p.hzArr, az))).toFixed(1);
    s += '<path d="' + poly + 'L' + x1 + ' ' + y1 + 'Z" fill="var(--ink)" opacity=".78"/>';
    tr.forEach((q) => {
      const pp = T.parts(q.ms);
      if (pp.min === 0 && pp.h % 2 === 0 && q.alt > 1) s += '<circle cx="' + X(q.az).toFixed(1) + '" cy="' + Y(q.alt).toFixed(1) + '" r="2.6" fill="var(--surface)" stroke="var(--sun-ink)" stroke-width="1.2"/><text x="' + X(q.az).toFixed(1) + '" y="' + (Y(q.alt) - 6).toFixed(1) + '" text-anchor="middle">' + pp.h + '</text>';
    });
    const now = E.now();
    if (T.dayStart(now) === dayStart) { const q = Sun.position(now, p.la, p.lo); if (q.alt > 0 && q.az >= A0 && q.az <= A1) s += '<circle cx="' + X(q.az).toFixed(1) + '" cy="' + Y(q.alt).toFixed(1) + '" r="6" fill="var(--sun)" stroke="var(--surface)" stroke-width="2"/>'; }
    [['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270]].forEach((c) => { s += '<text x="' + X(c[1]) + '" y="' + (y1 + 14) + '" text-anchor="middle">' + c[0] + '</text>'; });
    s += '<text x="' + x1 + '" y="' + (H - 3) + '" text-anchor="end">dashed: 21 June and 21 December</text>';
    return s + '</svg>';
  }

  /* 24-hour sun clock: one segment per hour coloured like the hour strip, noon at the top, the thin outer arc is
     when the terrain lets the sun in, the hand is the chosen time */
  function sunClock(d, dayStart, atMs, win) {
    const C = 75, R = 54, W = 15, R2 = 65, RT = 75, TAU = Math.PI * 2;
    const ang = (hrs) => ((hrs - 12) / 24) * TAU;
    const pt = (r, a) => (C + r * Math.sin(a)).toFixed(1) + ' ' + (C - r * Math.cos(a)).toFixed(1);
    const arc = (r, a0, a1) => 'M' + pt(r, a0) + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > Math.PI ? 1 : 0) + ' 1 ' + pt(r, a1);
    let s = '<svg class="sunclock" viewBox="-8 -8 166 166" role="img" aria-label="Sun through the day: about ' + U.fmtSunHours(d.sunAll) + '">';
    s += '<circle cx="' + C + '" cy="' + C + '" r="' + R + '" fill="none" stroke="var(--line)" stroke-width="' + W + '" opacity=".5"/>';
    d.hours.forEach((o, k) => {
      const col = o.state === 'night' ? 'var(--night)' : o.state === 'shade' ? 'var(--shade)' : o.state === 'nodata' ? '#c9d1d8' : U.sunColor(o.sun);
      s += '<path d="' + arc(R, ang(k) + 0.012, ang(k + 1) - 0.012) + '" stroke="' + col + '" stroke-width="' + W + '" fill="none"/>';
    });
    if (win && win.first != null) s += '<path d="' + arc(R2, ang((win.first - dayStart) / 3600000), ang((win.last - dayStart) / 3600000)) + '" stroke="var(--sun)" stroke-width="3" stroke-linecap="round" fill="none" opacity=".75"><title>Terrain lets the sun in ' + T.hm(win.first) + '–' + T.hm(win.last) + '</title></path>';
    [[0, '0'], [6, '6'], [12, '12'], [18, '18']].forEach((t) => { const a = ang(t[0]); s += '<text x="' + (C + RT * Math.sin(a)).toFixed(1) + '" y="' + (C - RT * Math.cos(a) + 3.5).toFixed(1) + '" text-anchor="middle" class="tk">' + t[1] + '</text>'; });
    const ah = ang((atMs - dayStart) / 3600000);
    s += '<line x1="' + C + '" y1="' + C + '" x2="' + pt(R + W / 2 + 2, ah).split(' ')[0] + '" y2="' + pt(R + W / 2 + 2, ah).split(' ')[1] + '" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" opacity=".55"/>';
    s += '<circle cx="' + C + '" cy="' + C + '" r="' + (R - W / 2 - 3) + '" fill="var(--surface)"/>';
    s += '<text x="' + C + '" y="' + (C + 4) + '" text-anchor="middle" class="big">' + esc(U.fmtSunHours(d.sunAll)) + '</text><text x="' + C + '" y="' + (C + 20) + '" text-anchor="middle" class="lbl">of sun</text>';
    return s + '</svg>';
  }
  const FOODK = { restaurant: 'Restaurant', cafe: 'Café', hut: 'Mountain hut' };
  function fillFood(p) {
    E.food(p).then((list) => {
      const box = document.getElementById('food');
      if (!box || box.dataset.id !== p.id) return;
      box.innerHTML = list.length ? '<ul class="food">' + list.map((f) => '<li><b>' + esc(f.n) + '</b><small>' + FOODK[f.k] + ' · ' + (f.d < 1 && U.units() !== 'imperial' ? Math.max(10, Math.round(f.d * 100) * 10) + ' m' : U.fmtDist(f.d)) + ' away' + (f.oh ? ' · <span class="oh">' + esc(f.oh) + '</span>' : '') + '</small>'
        + (f.w ? '<a href="' + esc(/^https?:/.test(f.w) ? f.w : 'https://' + f.w) + '" target="_blank" rel="noopener">Website</a>' : '') + (f.ph ? '<a href="tel:' + esc(f.ph.replace(/\s/g, '')) + '">Call</a>' : '') + '</li>').join('') + '</ul>'
        : '<p class="muted small">No restaurant or hut is mapped close by. Bring a snack.</p>';
    }).catch(() => { const box = document.getElementById('food'); if (box && box.dataset.id === p.id) box.innerHTML = '<p class="muted small">Could not load places to eat right now.</p>'; });
  }

  UI.openPlace = function (id) {
    const A = SS.app, p = E.byId[id], sh = $('#sheet');
    if (!p) return;
    A.selPlace = id;
    const dayStart = A.sel.dayStart, now = E.now(), today = T.dayStart(now) === dayStart;
    const tr = E.travel(p, dayStart), d = E.day(p.i, dayStart, null), o = E.hour(p.i, E.hourIndex(A.sel.atMs)) || { state: 'nodata' };
    const closed = E.isClosedSeason(p, dayStart), curH = T.hour(A.sel.atMs), fav = !!A.state.favs[p.id];
    const win = d.window, nav = p.nav || [p.la, p.lo, p.n], sp = E.sunSpan(d);
    const warm = E.warmerThanHome(p, A.home, E.hourIndex(A.sel.atMs)), ev = E.sunsetView(p, dayStart), fs = E.fogStat(p);
    /* when to set off: an hour of sun before it goes, after the trip there */
    let leaveTxt = null;
    if (today && sp && tr.total === tr.total && sp.b > now) {
      const lb = E.leaveBy(d, tr.total, 60), arrive = now + tr.total * 60000;
      if (lb.leave > now + 5 * 60000) leaveTxt = ['Leave by', T.hm(Math.floor(lb.leave / 300000) * 300000)];
      else if (arrive < sp.b - 15 * 60000) leaveTxt = ['Leave now', 'for ' + U.fmtDur((sp.b - arrive) / 60000) + ' of sun'];
    }
    let h = '<div class="sheet-bar"><button type="button" class="iconbtn" data-act="close" aria-label="Back to the list">' + ic('back') + '</button><h2>' + esc(p.n) + '</h2>'
      + '<button type="button" class="iconbtn" data-act="share" aria-label="Share this place">' + ic('share') + '</button>'
      + '<button type="button" class="iconbtn" data-act="fav" aria-pressed="' + fav + '" aria-label="' + (fav ? 'Remove from saved places' : 'Save this place') + '">' + ic(fav ? 'star' : 'star-o') + '</button></div><div class="sheet-body">';
    /* hero: tinted with the sky of the chosen hour, a 24-hour sun clock and the essentials */
    const sky = o.state === 'night' ? 'night' : o.state === 'shade' ? 'shade' : o.state === 'nodata' ? 'cloud' : o.sun >= 0.4 ? 'sun' : o.leff >= 0.6 ? 'fog' : 'cloud';
    const chips = ['<span class="chip-c c-' + d.conf + '">' + CONF[d.conf] + '</span>'];
    if (leaveTxt) chips.push('<span class="chip-c c-go">' + ic('go') + leaveTxt[0] + ' ' + leaveTxt[1] + '</span>');
    if (d.fogBelowHours) chips.push('<span class="chip-c">' + ic('sun') + 'Above the fog</span>');
    if (warm >= 2) chips.push('<span class="chip-c">' + Math.round(warm) + '° warmer than ' + esc(A.home.name) + '</span>');
    if (ev) chips.push('<span class="chip-c c-eve">Evening light ' + T.hm(ev.a) + '</span>');
    const mini = [];
    mini.push(['Temperature', d.tMin === d.tMin ? (U.fmtTemp(d.tMin) === U.fmtTemp(d.tMax) ? U.fmtTemp(d.tMin) : U.fmtTemp(d.tMin) + ' to ' + U.fmtTemp(d.tMax)) : '–']);
    if (o.feels === o.feels && o.temp === o.temp && o.temp - o.feels >= 2) mini.push(['Feels like', U.fmtTemp(o.feels)]);
    mini.push(['Wind', typeof o.wind === 'number' && o.wind === o.wind ? '<svg class="ic warrow" style="transform:rotate(' + Math.round(o.wdir + 180) + 'deg)" aria-hidden="true"><use href="#i-wind"/></svg>' + U.fmtWind(o.wind) + ' from ' + U.compass(o.wdir) : '–']);
    if (d.gust >= 30) mini.push(['Gusts', U.fmtWind(d.gust)]);
    if (o.snow === o.snow && o.snow > 0.02) mini.push(['Snow', U.units() === 'imperial' ? Math.round(o.snow * 39.37) + ' in' : Math.round(o.snow * 100) + ' cm']);
    if (fs) mini.push(['On fog days', fs.pct + '% sunny']);
    h += '<div class="card hero2 sky-' + sky + '"><div class="hero2-top"><div class="hero2-id"><h2>' + esc(p.n) + '</h2><div class="sub">' + U.fmtAlt(p.e) + ' · ' + KIND[p.k] + ' · ' + esc(p.c) + '</div></div>'
      + '<div class="hero2-now">' + ic(stateIcon(o)) + '<span><b>' + esc(o.why || '') + '</b><small>' + T.hm(A.sel.atMs) + '</small></span></div></div>'
      + '<div class="hero2-main">' + sunClock(d, dayStart, A.sel.atMs, win) + '<dl class="mini">' + mini.map((m) => '<div><dt>' + m[0] + '</dt><dd>' + m[1] + '</dd></div>').join('') + '</dl></div>'
      + '<div class="chips">' + chips.join('') + '</div>' + (d.conf === 'maybe' ? '<p class="hint">' + ic('cam') + 'Close call: check the webcam.</p>' : '') + '</div>';
    if (closed) h += '<div class="note warn">' + ic('warn') + '<span>Usually closed in winter</span></div>';
    if (E.needsLift(p) && !E.fc.archive) {
      const lf = E.liftFor(p, dayStart), dd = esc(T.date(dayStart + 43200000));
      if (lf && lf.n === 0) h += '<div class="note warn">' + ic('warn') + '<span>No lift departures on ' + dd + '</span></div>';
      else if (lf && lf.n > 0) h += '<div class="note">' + ic('cable') + '<span>Lift running · last <b>' + T.hm(lf.last) + '</b></span></div>';
      else if (!lf) h += '<div class="note">' + ic('cable') + '<span>Checking the lift…</span></div>';
    }
    if (E.avalMatters(p) && !E.fc.archive) {
      const av = E.avalFor(p, dayStart), lang = SS.i18n && SS.i18n.lang === 'de' ? 'de' : 'en';
      const url = lang === 'de' ? 'https://www.slf.ch/de/lawinenbulletin-und-schneesituation/' : 'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/';
      if (av) h += '<div class="note av' + (av.level >= 3 ? ' warn' : '') + '"><span class="avlv" style="background:' + E.AV_COLOR[av.level] + '">' + av.level + '</span><span>Avalanche danger <b>' + E.AV_WORD[av.level].toLowerCase() + '</b>' + (av.expected ? ' (expected)' : '') + (av.level >= 3 ? ' · stay on marked trails' : '') + ' · <a href="' + url + '" target="_blank" rel="noopener">SLF</a></span></div>';
    }
    if (d.hours.some((x) => x.lifted && x.up > 0)) h += '<div class="note">' + ic('fog') + '<span>Right at the fog top: check the webcam</span></div>';
    const tip = SS.i18n && SS.i18n.lang === 'de' && window.SS_TIPS_DE && SS_TIPS_DE[p.id] ? SS_TIPS_DE[p.id] : p.t;
    if (tip) h += '<div class="note">' + ic('pin') + '<span>' + esc(tip) + '</span></div>';
    /* hours */
    h += '<div class="card"><h3>Hour by hour <small>' + esc(T.date(dayStart + 43200000)) + '</small></h3><div class="hours">' + d.hours.map((x, k) => cell(x, k === curH)).join('') + '</div>'
      + '<div class="hourscale">' + [0, 3, 6, 9, 12, 15, 18, 21].map((x) => '<span>' + x + '</span>').join('') + '</div>'
      + '<div class="temps">' + [0, 3, 6, 9, 12, 15, 18, 21].map((x) => '<span>' + U.fmtTemp(d.hours[x].temp) + '</span>').join('') + '</div>'
      + '<div class="winds" title="Wind (' + (U.units() === 'imperial' ? 'mph' : 'km/h') + ')">' + [0, 3, 6, 9, 12, 15, 18, 21].map((x) => { const w = d.hours[x]; return '<span>' + (typeof w.wind === 'number' && w.wind === w.wind ? '<svg class="ic warrow" style="transform:rotate(' + Math.round(w.wdir + 180) + 'deg)" aria-hidden="true"><use href="#i-wind"/></svg>' + Math.round(U.units() === 'imperial' ? w.wind * 0.621371 : w.wind) : '–') + '</span>'; }).join('') + '</div>'
      + '<div class="key"><span><i style="background:' + U.sunColor(0.9) + '"></i>sun</span><span><i style="background:' + U.sunColor(0.35) + '"></i>some sun</span><span><i style="background:' + U.sunColor(0) + '"></i>cloud or fog</span><span><i class="sh"></i>sun behind mountains</span><span><i class="ni"></i>night</span></div></div>';
    /* next days */
    const [ha, hb] = lightRange(dayStart);
    h += '<div class="card"><h3>Coming days</h3><div class="daysmini">' + E.days().map((ds) => {
      const dd = E.day(p.i, ds, null); let st = '';
      for (let k = ha; k <= hb; k++) st += cell(dd.hours[k], false);
      return '<button type="button" class="daymini" data-day="' + ds + '"><span>' + esc(T.dayLabel(ds + 43200000, now)) + '</span><span class="strip">' + st + '</span><b>' + (dd.known ? U.fmtSunHours(dd.sunAll) : '–') + '</b></button>';
    }).join('') + '</div></div>';
    /* webcams */
    const cams = E.webcamsNear(p, 6).slice(0, 6);
    h += '<div class="card"><h3>' + ic('cam') + 'Webcams</h3>';
    if (cams.length) {
      h += '<div class="cams">' + cams.map((w, k) => {
        const res = E.camResult(w), badge = res && res.ts && CAMWORD[res.state] ? '<span class="cambadge c-' + res.state + '">' + (res.state === 'blue' ? 'Blue sky' : 'Fog or cloud') + ' · ' + T.hm(res.ts) + '</span>' : '';
        const inner = '<span class="camimg">' + (w.i ? '<img src="' + esc(w.i) + '" alt="Latest image: ' + esc(w.n) + '" loading="lazy" referrerpolicy="no-referrer">' : '<span class="ph">' + ic('cam') + '</span>') + badge + '</span><b>' + esc(w.n) + '</b><small>' + U.fmtAlt(w.e) + ' · ' + U.fmtDist(w.dist) + ' away</small>';
        return w.f ? '<button type="button" class="cam" data-cam="' + k + '">' + inner + '</button>' : '<a class="cam" href="' + esc(w.u) + '" target="_blank" rel="noopener">' + inner + '</a>';
      }).join('') + '</div>'  + '<div id="camview"></div>';
    } else h += '<p class="muted small">No webcam in the built-in directory near this place.</p>';
    h += '<a class="morelink" href="https://www.google.com/search?q=' + encodeURIComponent('webcam ' + p.n) + '" target="_blank" rel="noopener">More webcams ' + ic('ext') + '</a></div>';
    /* places to eat */
    h += '<div class="card"><h3>' + ic('food') + 'Food and huts</h3><div id="food" data-id="' + p.id + '"><p class="muted small">Loading from OpenStreetMap…</p></div></div>';
    /* getting there */
    const origin = A.home.gps ? '' : '&origin=' + A.home.lat.toFixed(5) + ',' + A.home.lon.toFixed(5);
    const lv = U.wgsToLv95(p.la, p.lo);
    const how = p.a.length === 3 ? accessText(p, tr).replace(' + ', ' by car + ') : 'by car';
    h += '<div class="card"><h3>' + ic('go') + 'Getting there <small>from ' + esc(A.home.name) + '</small></h3>'
      + '<div class="trip"><b>' + (tr.total === tr.total ? (tr.exact ? '' : '~') + U.fmtDur(tr.total) : '–') + '</b><span>' + how + (tr.km ? ' · ' + U.fmtDist(tr.km) : '') + '</span></div>'
      + '<div class="btns"><a class="btn primary" href="https://www.google.com/maps/dir/?api=1' + origin + '&destination=' + nav[0] + ',' + nav[1] + '&travelmode=driving" target="_blank" rel="noopener">' + ic('car') + 'Navigate</a>'
      + '<button type="button" class="btn" data-act="route">' + ic('map') + 'Route</button>'
      + (p.st ? '<button type="button" class="btn" data-act="conn">' + ic('train') + 'Trains</button>' : '') + '</div>'
      + '<details class="more"><summary>More options</summary><div class="btns">'
      + '<a class="btn" href="https://maps.apple.com/?daddr=' + nav[0] + ',' + nav[1] + '&dirflg=d" target="_blank" rel="noopener">Apple Maps</a>'
      + (p.st ? '<a class="btn" href="https://www.sbb.ch/en?nach=' + encodeURIComponent(p.st) + '" target="_blank" rel="noopener">SBB</a>' : '')
      + '<a class="btn" href="https://www.google.com/maps/dir/?api=1' + origin + '&destination=' + p.la + ',' + p.lo + '&travelmode=transit" target="_blank" rel="noopener">Transit</a>'
      + '<a class="btn" href="https://map.geo.admin.ch/?lang=en&topic=ech&bgLayer=ch.swisstopo.pixelkarte-farbe&E=' + lv[0] + '&N=' + lv[1] + '&zoom=7&crosshair=marker" target="_blank" rel="noopener">Hiking map</a></div>'
      + (p.st ? '<p class="muted small">Stop: ' + esc(p.st) + '</p>' : '') + '</details><div id="conns"></div></div>';
    /* sun path */
    h += '<div class="card"><h3>' + ic('shade') + 'Sun and mountains <small>' + esc(T.date(dayStart + 43200000)) + '</small></h3>' + sunPathSvg(p, dayStart)
      + '<p class="muted small" style="margin:8px 0 0">' + (win.first != null ? 'Sun clears the skyline ' + T.hm(win.first) + '–' + T.hm(win.last) : 'Sun stays behind the skyline') + '</p></div>';
    /* measured nearby */
    if (E.obs && !E.fc.archive) {
      const s = E.nearestStation(p.la, p.lo, p.e, 15, 400);
      if (s) h += '<div class="card"><h3>Measured nearby <small>' + T.hm(s.ts || E.obs.ts) + '</small></h3><p style="margin:0">' + esc(s.n) + ' (' + U.fmtAlt(s.e) + ', ' + U.fmtDist(s.dist) + ' away): '
        + (s.sun == null ? '' : s.canSee ? '<b>' + Math.round(s.sun) + ' of the last 10 minutes sunny</b>' : 'the sun is not visible from the station right now') + (s.t != null ? ', ' + U.fmtTemp(s.t) : '') + (s.rh != null ? ', ' + Math.round(s.rh) + '% humidity' : '') + (s.w != null ? ', wind ' + U.fmtWind(s.w) + (s.wd != null ? ' from ' + U.compass(s.wd) : '') : '') + '.</p></div>';
    }
    sh.innerHTML = h + '</div>'; fillFood(p);
    sh.hidden = false; sh.scrollTop = 0;
    sh._cams = cams;
  };
  UI.closeSheet = function () { $('#sheet').hidden = true; SS.app.selPlace = null; };

  UI.showCam = function (w) {
    const v = $('#camview');
    if (!v) return;
    v.innerHTML = '<div class="camview"><iframe src="' + esc(w.u) + '" title="Live webcam ' + esc(w.n) + '" loading="lazy" referrerpolicy="no-referrer" allowfullscreen></iframe><div class="bar"><b>' + esc(w.n) + '</b><a href="' + esc(w.u) + '" target="_blank" rel="noopener">Open in a new tab</a></div></div>';
    v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  UI.showConnections = function (res, err) {
    const c = $('#conns');
    if (!c) return;
    const msg = (t) => '<p class="muted small" style="margin:10px 0 0">' + t + '</p>';
    if (err) { c.innerHTML = msg('Could not load connections: ' + esc(err)); return; }
    if (!res) { c.innerHTML = msg('Loading the next connections…'); return; }
    const list = res.list || [];
    if (!list.length) { c.innerHTML = msg('The timetable shows no connection to ' + esc(res.to) + ' right now.' + (res.fallback ? ' The lift may not be running.' : '')); return; }
    c.innerHTML = (res.fallback ? '<div class="note warn" style="margin-top:10px">' + ic('warn') + '<span>No timetable connection to ' + esc(res.wanted) + ' itself right now, so the lift may not be running. These go to the valley station, ' + esc(res.to) + '.</span></div>' : '')
      + '<div style="margin-top:10px">' + list.map((x) => '<div class="conn"><b>' + T.hm(x.dep) + '</b><span>→ ' + T.hm(x.arr) + '</span><span>' + (x.min != null ? U.fmtDur(x.min) : '') + '</span><small>' + esc(x.from || '') + ' → ' + esc(x.to || '') + ' · ' + (x.transfers ? x.transfers + (x.transfers === 1 ? ' change' : ' changes') : 'direct') + (x.products.length ? ' · ' + esc(x.products.slice(0, 4).join(', ')) : '') + '</small></div>').join('') + '</div>';
  };

  /* ------------------------------------------------------------------ settings sheet */
  /* ------------------------------------------------------------------ first-time intro: three short cards */
  const INTRO_KEY = 'ss.intro.v1';
  const INTRO = [
    {
      t: 'Find the sun above the fog',
      p: 'In winter a lid of fog often sits over Zürich and the lowlands. Just above it the sky is blue. The app works out where that line is and which places rise above it.',
      art: '<svg viewBox="0 0 320 150" aria-hidden="true"><defs><linearGradient id="ia" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky-top)"/><stop offset="1" stop-color="var(--sky-low)"/></linearGradient></defs>'
        + '<rect width="320" height="150" rx="14" fill="url(#ia)"/><circle cx="252" cy="38" r="17" fill="var(--sun)"/>'
        + '<path d="M0 118 60 62l28 22 42-46 46 52 30-20 54 48H0z" fill="var(--ink)" opacity=".72"/>'
        + '<path d="M0 104c26-6 40 6 66 0s40-8 66-2 42 8 66 2 42-8 66 0 32 4 56 0V136a14 14 0 0 1-14 14H14A14 14 0 0 1 0 136z" fill="var(--fogline2)"/>'
        + '<path d="M0 104c26-6 40 6 66 0s40-8 66-2 42 8 66 2 42-8 66 0 32 4 56 0" fill="none" stroke="var(--fog)" stroke-width="2"/>'
        + '<circle cx="130" cy="40" r="6" fill="var(--sun)" stroke="#fff" stroke-width="2"/><circle cx="60" cy="64" r="6" fill="var(--sun)" stroke="#fff" stroke-width="2"/><circle cx="210" cy="128" r="6" fill="#9aa5ae" stroke="#fff" stroke-width="2"/></svg>',
    },
    {
      t: 'Follow the yellow signpost',
      p: 'Yellow marks only one thing: the best trip from your starting point right now, with the travel time. Tap it for webcams, the hour-by-hour forecast and directions.',
      art: '<svg viewBox="0 0 320 150" aria-hidden="true"><rect width="320" height="150" rx="14" fill="var(--surface-2)"/>'
        + '<path d="M28 44h228l28 31-28 31H28z" fill="var(--sign)"/><text x="46" y="72" font-size="20" font-weight="800" fill="var(--sign-ink)">Rigi Kulm</text>'
        + '<text x="46" y="92" font-size="12" fill="var(--sign-ink)" opacity=".8">1,798 m · 5 h of sun</text><text x="250" y="81" font-size="17" font-weight="700" fill="var(--sign-ink)" text-anchor="end">1 h 10</text></svg>',
    },
    {
      t: 'Use the map buttons',
      p: 'Switch the fog and the moving wind lines on or off, and open the layers for satellite images, winter trails and avalanche danger. Tap anywhere on the map for the sun at that spot.',
      art: '<svg viewBox="0 0 320 150" aria-hidden="true"><rect width="320" height="150" rx="14" fill="#cfe3b4"/><path d="M0 92c40-12 70 8 110-4s70-30 110-14 70 10 100 0V150H0z" fill="#a9cc86"/>'
        + '<path d="M20 120c50-30 90 10 140-20" fill="none" stroke="#ffffff" stroke-width="10" opacity=".75" stroke-linecap="round"/>'
        + '<g fill="#17242D"><rect x="232" y="14" width="72" height="26" rx="9"/><rect x="232" y="46" width="72" height="26" rx="9"/><rect x="268" y="78" width="36" height="30" rx="9" fill="#fff"/></g>'
        + '<text x="268" y="31" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">Fog on</text><text x="268" y="63" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">Wind on</text>'
        + '<path d="m286 85 8 4.5-8 4.5-8-4.5zM278 97l8 4.5 8-4.5" fill="none" stroke="#17242D" stroke-width="1.8" stroke-linejoin="round"/>'
        + '<circle cx="96" cy="60" r="16" fill="#fff" opacity=".55"/><circle cx="96" cy="60" r="7" fill="#2F6FB3"/></svg>',
    },
  ];
  UI.showIntro = function (force) {
    if (!force) { try { if (localStorage.getItem(INTRO_KEY)) return; } catch (e) { return; } }
    let k = 0, el = document.getElementById('intro');
    if (!el) { el = document.createElement('div'); el.id = 'intro'; el.className = 'intro'; document.body.appendChild(el); }
    const prev = document.activeElement;
    const done = () => { try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) { /* storage blocked */ } el.remove(); document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); };
    const onKey = (e) => { if (e.key === 'Escape') done(); else if (e.key === 'ArrowRight' && k < INTRO.length - 1) { k++; draw(); } else if (e.key === 'ArrowLeft' && k > 0) { k--; draw(); } };
    const draw = () => {
      const c = INTRO[k], last = k === INTRO.length - 1;
      el.innerHTML = '<div class="intro-card" role="dialog" aria-modal="true" aria-labelledby="intro-t"><div class="intro-art">' + c.art + '</div>'
        + '<h2 id="intro-t">' + c.t + '</h2><p>' + c.p + '</p>'
        + '<div class="intro-dots" aria-hidden="true">' + INTRO.map((x, i) => '<i class="' + (i === k ? 'on' : '') + '"></i>').join('') + '</div>'
        + '<div class="intro-btns"><button type="button" class="btn" data-i="skip">' + (last ? 'Back' : 'Skip') + '</button><button type="button" class="btn primary" data-i="next">' + (last ? 'Start' : 'Next') + '</button></div></div>';
      el.querySelector('[data-i="next"]').focus();
    };
    el.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) { if (e.target === el) done(); return; }
      const last = k === INTRO.length - 1;
      if (b.dataset.i === 'next') { if (last) done(); else { k++; draw(); } }
      else if (last) { k--; draw(); } else done();
    };
    document.addEventListener('keydown', onKey);
    draw();
  };

  UI.openSettings = function () {
    const A = SS.app, s = A.state, sh = $('#settings'), fc = E.fc;
    const kinds = [['peak', 'Summits'], ['hill', 'Viewpoints'], ['village', 'Mountain villages'], ['pass', 'Passes'], ['town', 'Towns']];
    const quick = ['Zürich', 'Rapperswil', 'Wädenswil', 'Winterthur', 'Zug', 'Luzern', 'Bern', 'Basel', 'St. Gallen'];
    sh.innerHTML = '<div class="sheet-bar"><button type="button" class="iconbtn" data-act="close" aria-label="Close settings">' + ic('back') + '</button><h2>Settings and filters</h2></div><div class="sheet-body">'
      + '<div class="card"><h3>' + ic('pin') + 'Starting point</h3><p class="muted small" style="margin:0 0 10px">Now: <b style="color:var(--ink)">' + esc(A.home.name) + '</b>, ' + U.fmtAlt(A.home.ele) + '. Travel times and the fog brief are worked out from here.</p>'
      + '<div class="field"><button type="button" class="btn primary block" data-act="gps">' + ic('locate') + 'Use my position (GPS)</button></div>'
      + '<div class="field"><label for="q">Search a place in Switzerland</label><input id="q" type="text" placeholder="Town, village or postcode" autocomplete="off"><div id="qres"></div></div>'
      + '<div class="field"><span class="lbl">Quick picks</span><div class="btns">' + quick.map((n) => '<button type="button" class="chip" data-home="' + esc(n) + '">' + esc(n) + '</button>').join('') + '</div></div></div>'
      + '<div class="card"><h3>' + ic('car') + 'Trip</h3>'
      + '<div class="field"><label for="s-mode">How you travel</label><select id="s-mode"><option value="car"' + (s.mode !== 'train' ? ' selected' : '') + '>By car</option><option value="train"' + (s.mode === 'train' ? ' selected' : '') + '>By public transport</option></select><small>By public transport, the best-placed spots get real times from the Swiss timetable; the rest are estimates until checked.</small></div>'
      + '<div class="field"><div class="rangehead"><label for="s-travel">Longest trip, one way</label><output id="o-travel">' + U.fmtDur(s.maxTravel) + '</output></div><input id="s-travel" type="range" min="30" max="300" step="15" value="' + s.maxTravel + '"></div>'
      + '<div class="field"><div class="rangehead"><label for="s-rel">Prefer closer places</label><output id="o-rel">' + (s.reluctance <= 0.3 ? 'sun matters most' : s.reluctance >= 1.5 ? 'strongly' : 'balanced') + '</output></div><input id="s-rel" type="range" min="0" max="2" step="0.1" value="' + s.reluctance + '"><small>Used by the "Best trip" order: each extra hour on the road has to earn this many extra hours of sun.</small></div></div>'
      + '<div class="card"><h3>' + ic('peak') + 'Places</h3>'
      + '<div class="field"><div class="rangehead"><label for="s-amin">Lowest altitude</label><output id="o-amin">' + U.fmtAlt(s.altMin) + '</output></div><input id="s-amin" type="range" min="0" max="3000" step="50" value="' + s.altMin + '"></div>'
      + '<div class="field"><div class="rangehead"><label for="s-amax">Highest altitude</label><output id="o-amax">' + U.fmtAlt(s.altMax) + '</output></div><input id="s-amax" type="range" min="500" max="4000" step="50" value="' + s.altMax + '"><small>Useful if you do not want to go high: thin air, cold, or a lift you would rather skip.</small></div>'
      + '<div class="field"><span class="lbl">Kinds of place</span><div class="kinds">' + kinds.map((k) => '<label><input type="checkbox" data-kind="' + k[0] + '"' + (s.kinds[k[0]] ? ' checked' : '') + '>' + k[1] + '</label>').join('') + '</div></div>'
      + '<label class="check"><input type="checkbox" id="s-closed"' + (s.hideClosed ? ' checked' : '') + '> Hide places whose lift or road is usually closed in winter</label>'
      + '<label class="check" style="margin-top:8px"><input type="checkbox" id="s-fav"' + (s.favOnly ? ' checked' : '') + '> Only my saved places</label></div>'
      + '<div class="card"><h3>' + ic('cloud') + 'Forecast</h3>'
      + '<div class="field"><label for="s-model">Weather model</label><select id="s-model">' + E.MODELS.map((m) => '<option value="' + m.id + '"' + (m.id === s.model ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select><small id="model-note">' + esc((E.MODELS.find((m) => m.id === s.model) || {}).note || '') + '</small></div>'
      + '<div class="field"><label for="s-archive">Replay a past day</label><input id="s-archive" type="date" min="2022-01-01" max="' + T.iso(Date.now() - 86400000) + '" value="' + esc(s.archive || '') + '"><small>Loads the archived forecast for that date, for example a classic fog day such as 13 December 2025. Live measurements are hidden while replaying.</small>'
      + (s.archive ? '<button type="button" class="btn" data-act="live" style="margin-top:6px">Back to the live forecast</button>' : '') + '</div>'
      + '<p class="muted small" style="margin:0">' + (fc ? 'Loaded ' + T.hm(fc.fetched) + '. The forecast refreshes by itself after an hour; measurements every 10 minutes.' : '') + '</p></div>'
      + '<div class="card"><h3>Display</h3><div class="two"><div class="field"><label for="s-units">Units</label><select id="s-units"><option value="metric"' + (s.units === 'metric' ? ' selected' : '') + '>Metres, °C, km</option><option value="imperial"' + (s.units === 'imperial' ? ' selected' : '') + '>Feet, °F, miles</option></select></div>'
      + '<div class="field"><label for="s-theme">Theme</label><select id="s-theme"><option value="auto"' + (s.theme === 'auto' ? ' selected' : '') + '>Match device</option><option value="light"' + (s.theme === 'light' ? ' selected' : '') + '>Light</option><option value="dark"' + (s.theme === 'dark' ? ' selected' : '') + '>Dark</option></select></div></div>'
      + '<div class="field"><label for="s-lang">Language</label><select id="s-lang"><option value=""' + (!s.lang ? ' selected' : '') + '>Match device</option><option value="en"' + (s.lang === 'en' ? ' selected' : '') + '>English</option><option value="de"' + (s.lang === 'de' ? ' selected' : '') + '>Deutsch</option></select></div></div>'
      + '<div class="card"><h3>How it works</h3><p class="small muted" style="margin:0 0 8px">For each of ' + E.places.length + ' places the app combines three things: the low, mid and high cloud forecast; the real skyline, so it knows when mountains block the low winter sun; and the height of the fog top, read from how the low cloud changes with altitude across neighbouring places. The conversion from cloud to sunshine was calibrated on MeteoSwiss sunshine measurements.</p>'
      + '<p class="small muted" style="margin:0 0 8px">Near the top of the fog a difference of 100 m decides between grey and blue sky, and no forecast is that precise. That is why the measured sunshine and the webcams are one tap away.</p>'
      + '<p class="small muted" style="margin:0">Data: Open-Meteo (forecast, CC BY 4.0), MeteoSwiss (measurements), swisstopo (maps, place names), OpenStreetMap contributors (webcam locations), OSRM (road routing), transport.opendata.ch (timetable), Mapzen terrain tiles on AWS. Webcam images belong to their operators.</p></div>'
      + '<div class="card"><div class="btns"><button type="button" class="btn" data-act="reset">Reset all settings</button><button type="button" class="btn" data-act="clear">Clear cached data</button><button type="button" class="btn" data-act="intro">Show the intro again</button></div></div></div>';
    sh.hidden = false; sh.scrollTop = 0;
  };
  UI.closeSettings = function () { $('#settings').hidden = true; };
  UI.searchResults = function (list, err) {
    const box = $('#qres');
    if (!box) return;
    if (err) { box.innerHTML = '<small>Search failed: ' + esc(err) + '</small>'; return; }
    if (!list.length) { box.innerHTML = '<small>Nothing found.</small>'; return; }
    box.innerHTML = '<div class="searchres">' + list.map((r, k) => '<button type="button" data-res="' + k + '">' + esc(r.label) + '</button>').join('') + '</div>';
    box._list = list;
  };
})();
