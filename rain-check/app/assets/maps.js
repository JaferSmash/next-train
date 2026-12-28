// The rain radar and the rain maps. Each map is a Bureau background with rain on top and a marker on the chosen place.
// env gives the app's helpers: fetchText, now, get, put, clock, day(t), nineAm, hrs, reach(radar id).
window.RainMaps = env => {
  const C = window.Core, H = C.H, DAY = 24 * H, $ = id => document.getElementById(id), BOM = 'https://reg.bom.gov.au';
  const TOP = 16, FOOT = 496; // the pictures' own captions sit above and below these rows
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- pictures ----
  const raw = new Map(), pics = new Map(); // base64 the app has already fetched, then decoded pictures, by path
  const keep = (path, b64) => { raw.set(path, b64); if (raw.size > 40) raw.delete(raw.keys().next().value); };
  function picture(path) {
    if (!pics.has(path)) {
      if (pics.size > 90) pics.delete(pics.keys().next().value);
      pics.set(path, (raw.has(path) ? Promise.resolve(raw.get(path)) : env.fetchText(BOM + path, true)).then(b64 => new Promise((ok, no) => {
        const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('unreadable picture')); im.src = 'data:image/png;base64,' + b64; raw.delete(path);
      })).catch(e => { pics.delete(path); throw e; }));
    }
    return pics.get(path);
  }
  const list = (id, kind) => env.fetchText(BOM + '/products/IDR' + id + kind + '.loop.shtml').then(C.radarImages);
  const canvas = (w = 512, h = 512) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const bins = async path => { const im = await picture(path); if (!im.bins) { const c = canvas(), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); im.bins = C.allBins(g.getImageData(0, 0, 512, 512).data); } return im.bins; };

  const rates = im => { if (!im.rates) { const c = canvas(), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); im.rates = C.allRates(g.getImageData(0, 0, 512, 512).data); } return im.rates; };

  // The background under a radar's picture. zoom is the Bureau's: 3 reaches 128 km, 2 reaches 256 km, 1 reaches 512 km.
  const SCALE = { 3: 2, 2: 1, 1: 0.5 }, bases = new Map();
  function base(r, zoom) {
    const k = r.id + '_' + zoom + (r.id ? '' : r.lat + ',' + r.lon); if (bases.has(k)) return bases.get(k);
    const part = n => r.id ? picture('/products/radar_transparencies/IDR' + r.id + zoom + '.' + n + '.png').catch(() => null) : Promise.resolve(null);
    const p = Promise.all(['background', 'topography', 'range', 'locations'].map(part)).then(([a, b, rings, names]) => {
      if (r.id && !a) bases.delete(k); // try again next time
      return { under: a ? [a, b].filter(Boolean) : [plain(r, zoom)], over: names ? [rings, names].filter(Boolean) : [towns(r, zoom)] };
    });
    bases.set(k, p); return p;
  }
  function plain() { const c = canvas(), g = c.getContext('2d'); g.fillStyle = '#efe6cf'; g.fillRect(0, 0, 512, 512); return c; }
  function towns(r, zoom) { // where the Bureau has no map, dots for its forecast towns
    const c = canvas(), g = c.getContext('2d'), s = SCALE[zoom]; g.font = '11px sans-serif'; g.fillStyle = '#000';
    for (const t of window.BOM_PLACES || []) { if (C.km(r.lat, r.lon, t[3], t[4]) > 370 / s) continue; const [x, y] = C.pixel(r, t[3], t[4], s); if (x < 4 || y < TOP || x > 440 || y > FOOT) continue; g.fillRect(x - 2, y - 2, 4, 4); g.fillText(t[2], x + 5, y + 4); }
    return c;
  }

  // ---- one map on the screen ----
  const maps = {};
  function make(id, o) {
    const box = $(id), m = maps[id] = Object.assign({ id, box, level: 0, at: -1, frames: [], playing: false, seen: false, key: '' }, o);
    box.className = 'map';
    box.innerHTML = `<canvas width="1024" height="768" role="img" aria-label="${o.label}"></canvas><div class="mapBar"><span class="mapCap small" role="status"></span><button data-m="play" hidden>Play</button><button data-m="in" aria-label="Zoom in">+</button><button data-m="out" aria-label="Zoom out">−</button></div><div class="mapKey small"></div>`;
    box.querySelector('.mapKey').innerHTML = o.key;
    box.onclick = e => {
      const a = e.target.dataset.m; if (!a) return;
      if (a === 'play') { m.playing = !m.playing; if (!m.playing) m.at = -1; m.tick = 0; return paint(m); }
      const l = Math.min(m.levels() - 1, Math.max(0, m.level + (a === 'out' ? 1 : -1))); if (l === m.level) return; m.level = l; m.zoomed ? m.zoomed() : paint(m);
    };
    if (window.IntersectionObserver) new IntersectionObserver(x => { m.near = x[x.length - 1].isIntersecting; if (m.near && m.want) { const w = m.want; m.want = null; w(); } }, { rootMargin: '300px' }).observe(box); else m.near = true;
    return m;
  }
  // Work for a map waits until it's close to being on screen, so the maps nobody scrolls to cost no data
  const when = (m, f) => { if (m.near) { m.want = null; f(); } else m.want = f; };
  const say = (m, t) => { m.box.querySelector('.mapCap').textContent = t; };
  // frame -1 is the total, or for the live radar the latest picture
  let turn = 0;
  async function paint(m) {
    const f = m.at < 0 ? m.total || m.frames[m.frames.length - 1] : m.frames[m.at], cv = m.box.querySelector('canvas');
    const play = m.box.querySelector('[data-m=play]'); play.hidden = m.frames.length < 2; play.textContent = m.playing ? 'Stop' : 'Play';
    m.box.querySelector('[data-m=in]').disabled = m.level === 0; m.box.querySelector('[data-m=out]').disabled = m.level >= m.levels() - 1;
    if (!f) return; m.box.classList.remove('empty');
    const mine = m.turn = ++turn, b = await base(f.r, f.zoom), rain = await f.rain().catch(() => null); if (m.turn !== mine) return;
    if (!rain) { if (!m.playing) say(m, "Couldn't load this map."); return; }
    const s = SCALE[f.zoom], [px, py] = C.pixel(f.r, m.place.lat, m.place.lon, s), near = m.level === 0;
    const w = near ? 320 : 512, h = near ? 240 : FOOT - TOP, x = Math.min(512 - w, Math.max(0, px - w / 2)), y = Math.min(FOOT - h, Math.max(TOP, py - h / 2)), z = 1024 / w;
    if (cv.height !== Math.round(h * z)) cv.height = Math.round(h * z);
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = true; g.setTransform(z, 0, 0, z, -x * z, -y * z); g.fillStyle = '#c4d8e8'; g.fillRect(0, 0, 512, 512);
    b.under.forEach(i => g.drawImage(i, 0, 0)); g.globalAlpha = 0.85; g.drawImage(rain, 0, 0); g.globalAlpha = 1; b.over.forEach(i => g.drawImage(i, 0, 0));
    g.beginPath(); g.arc(px, py, 5, 0, 7); g.fillStyle = '#d5202a'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    say(m, f.label);
  }
  setInterval(() => {
    if (document.hidden || document.querySelector('.page.open')) return;
    for (const id in maps) {
      const m = maps[id]; if (!m.playing || !m.near || m.frames.length < 2) continue;
      if (m.at === m.frames.length - 1 && (m.tick = (m.tick || 0) + 1) < 4) continue; // hold the last picture
      m.tick = 0; m.at = (m.at + 1) % m.frames.length; paint(m);
    }
  }, 450);

  // ---- live radar ----
  const swatch = c => `<i style="background:rgb(${c.join()})"></i>`;
  const live = make('radarMap', { label: 'Live rain radar', key: 'Light ' + C.RATE_COLOURS.map(swatch).join('') + ' Heavy', levels: () => 4, playing: !calm });
  live.zoomed = () => loadLive(true);
  let liveKey = '', liveAt = 0;
  async function loadLive(force) {
    const p = live.place, zoom = [3, 3, 2, 1][live.level], key = p.lat + ',' + p.lon + ',' + zoom;
    if (key === liveKey && !force && env.now() - liveAt < 5 * 60e3) return;
    if (key !== liveKey) { live.frames = []; say(live, 'Loading…'); } liveKey = key; liveAt = env.now();
    let why = 'No rain radar reaches here.';
    // closest radar first. Where its close-up doesn't include the place, step out until one does.
    for (let z = zoom; z >= 1; z--) for (const r of C.radarsAt(p.lat, p.lon, SCALE[z]).slice(0, 3)) {
      try {
        const l = (await list(r.id, z)).slice(-7), last = l[l.length - 1]; if (key !== liveKey) return;
        if (!last || env.now() - last.t > 45 * 60e3) { why = 'The radar is off the air.'; continue; }
        const ok = (await Promise.all(l.map(i => picture(i.path).then(im => ({ r, zoom: z, rain: async () => im, label: env.clock(i.t) + (i === last ? ', latest' : '') }), () => null)))).filter(Boolean);
        if (key !== liveKey) return; if (!ok.length) { why = "Couldn't load the radar."; continue; }
        live.frames = ok; live.at = -1; return paint(live);
      } catch (e) { why = "Couldn't load the radar."; }
    }
    if (key === liveKey) { live.frames = []; live.playing = live.playing && !calm; liveAt = 0; blank(live, why); }
  }
  function blank(m, t) { m.turn = ++turn; m.total = null; m.box.classList.add('empty'); say(m, t); }

  // ---- totals ----
  // The ground a map covers: the closest radar with rainfall pictures, else the closest radar with a map, else just the place
  function ground(p) {
    const a = C.radarsNear(p.lat, p.lon), b = C.radarsAt(p.lat, p.lon, 2);
    const r = a.find(x => x.id === env.rainRadar()) || a[0]; return r ? Object.assign({ pictures: true }, r) : b[0] || { id: '', lat: p.lat, lon: p.lon };
  }
  // The Bureau's 5 km daily map over that ground, kept on the phone because finished days don't change
  function box(r) { const c = Math.cos(r.lat * Math.PI / 180), r0 = Math.floor((-10 - r.lat - 1.25) / 0.05), c0 = Math.floor((r.lon - 1.25 / c - 112) / 0.05); return { r0, c0, h: 52, w: Math.ceil(2.5 / c / 0.05) + 2 }; }
  const areaKey = r => 'area_' + (r.id || r.lat.toFixed(2) + ',' + r.lon.toFixed(2)); let area = { k: '', v: {} };
  function areas(r) {
    const k = areaKey(r); if (area.k === k) return area.v;
    for (let i = localStorage.length - 1; i >= 0; i--) { const n = localStorage.key(i); if (n.startsWith('area_') && n !== k) localStorage.removeItem(n); }
    area = { k, v: C.prune(env.get(k, {}), env.now() - 40 * DAY) }; return area.v;
  }
  const pack = v => { const u = new Uint8Array(new Uint16Array(Array.from(v, x => Math.round(x * 10))).buffer); let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
  const unpack = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return Float32Array.from(new Uint16Array(u.buffer), x => x / 10); };
  function keepDay(p, t, bytes) { if (!C.states(p.lat, p.lon).length) return null; const r = ground(p), b = box(r), v = C.gridArea(bytes, b.r0, b.c0, b.h, b.w); if (!v) return null; const a = areas(r); a[t] = pack(v); if (env.now() - t > 7 * DAY) env.put(area.k, C.prune(Object.assign({}, a), env.now() - 40 * DAY)); return v; }
  const asked = new Map();
  async function dayMap(p, r, t) {
    const a = areas(r); if (a[t]) return unpack(a[t]);
    const k = area.k + t; if (!asked.has(k)) asked.set(k, env.dayFile(t).then(b => keepDay(p, t, b)).catch(e => { setTimeout(() => asked.delete(k), 10 * 60e3); return null; }));
    return asked.get(k);
  }
  // Spreads coarse numbers over the picture: at(lat, lon) is worked out every 8 pixels and blended between
  function spread(out, r, at, f) {
    const n = 65, v = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const [la, lo] = C.unpixel(r, x * 8, y * 8); v[y * n + x] = at(la, lo); }
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) out[y * 512 + x] += f * C.between(v, n, n, x / 8, y / 8);
  }

  // Forecast rain on 11 x 11 points across the map, hour by hour, from one weather model. It goes a day back to fill gaps.
  const N = 11; let model = { k: '' };
  function forecast(r, id) {
    const k = r.lat + ',' + r.lon + ',' + id; if (model.k === k && env.now() - model.at < 60 * 60e3) return model.p;
    const d = 1.2 / Math.cos(r.lat * Math.PI / 180), la = [], lo = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { la.push((r.lat + 1.2 - 2.4 * y / (N - 1)).toFixed(3)); lo.push((r.lon - d + 2 * d * x / (N - 1)).toFixed(3)); }
    const p = env.fetchText('https://api.open-meteo.com/v1/forecast?latitude=' + la.join() + '&longitude=' + lo.join() + '&hourly=precipitation&models=' + id + '&past_days=1&forecast_days=9&timeformat=unixtime').then(JSON.parse).then(j => {
      if (!Array.isArray(j) || j.length !== N * N) throw new Error('no grid');
      const time = j[0].hourly.time.map(t => t * 1000), mm = j.map(q => q.hourly.precipitation);
      return (a, b) => { // rain between two times at a latitude and longitude, or null where the model stops short
        const v = new Float32Array(N * N); let cov = 0; time.forEach((t, i) => { const o = Math.min(t, b) - Math.max(t - H, a); if (o <= 0 || mm[0][i] === null) return; cov += o; for (let q = 0; q < v.length; q++) v[q] += (mm[q][i] || 0) * o / H; });
        return cov < 0.9 * (b - a) ? null : (lat, lon) => C.between(v, N, N, (lon - r.lon + d) / (2 * d) * (N - 1), (r.lat + 1.2 - lat) / 2.4 * (N - 1));
      };
    });
    model = { k, at: env.now(), p }; p.catch(() => { if (model.p === p) model.at = env.now() - 58 * 60e3; }); return p;
  }

  const stock = { k: '' };
  function pictures(r) { // the lists of rainfall pictures up now: B is the last hour, C since 9 am, D the 24 hours to 9 am
    if (!r.pictures) return Promise.resolve({ B: [], C: [], D: [] });
    if (stock.k !== r.id || env.now() - stock.at > 10 * 60e3) { stock.k = r.id; stock.at = env.now(); stock.p = Promise.all(['B', 'C', 'D'].map(k => list(r.id, k).catch(() => []))).then(([B, Cc, D]) => ({ B, C: Cc, D })); }
    return stock.p;
  }
  // Adds up the rain from a to b over the whole map. Returns {rain: canvas, rough, gaps}.
  async function total(p, r, a, b, o) {
    const T = env.now(), out = new Float32Array(512 * 512), s = await pictures(r), nine = env.nineAm(T); let rough = false, gaps = 0;
    const add = async (path, f, minus) => { const v = await bins(path), u = minus ? await bins(minus) : null; for (let i = 0; i < v.length; i++) if (v[i]) out[i] += f * Math.max(0, C.MIDS[v[i]] - (u ? C.MIDS[u[i]] : 0)); };
    const guess = async (x, y) => { rough = true; const at = await forecast(r, o.model).then(m => m(x, y), () => null); at ? spread(out, r, at, 1) : gaps++; };
    const last = s.B[s.B.length - 1], fresh = last && T - last.t < 1.5 * H ? last : null, past = Math.min(b, T);
    // The hourly picture drops light and brand new rain, so where it's empty use what the live radar saw. A map with no such picture uses that alone for short times.
    const seen = async only => {
      const l = (await list(r.id, 3)).slice(-7), v = await Promise.all(l.map(async i => rates(await picture(i.path)))), u = only ? await bins(only) : null; if (l.length < 2 || T - l[l.length - 1].t > 25 * 60e3) return false;
      for (let i = 0; i < out.length; i++) if (!u || !u[i]) { let n = 0, wet = 0; for (const x of v) if (x[i] > 0) { n += x[i]; wet++; } if (wet > 1) out[i] += n / 12; } return true;
    };
    if (b >= T - 5 * 60e3 && a < T && r.id) { if (fresh) await seen(fresh.path).catch(() => 0); else if (T - a <= H + 5 * 60e3 && await seen().catch(() => 0)) { rough = true; a = T; } }
    if (fresh && b >= T - 5 * 60e3 && T - a <= H + 5 * 60e3) await add(fresh.path, 1); // the last hour has a picture of its own
    else if (a < past - 5 * 60e3) {
      if (past > nine) { // since 9 am
        const x = Math.max(a, nine), c = s.C.filter(i => i.t > nine && i.t <= past + 10 * 60e3).pop();
        if (c && fresh) {
          const from = x > nine + 30 * 60e3 ? s.C.filter(i => i.t > nine && Math.abs(i.t - x) <= 35 * 60e3)[0] : null;
          if (x <= nine + 30 * 60e3) await add(c.path, 1); else { rough = true; if (from && from.t < c.t) await add(c.path, 1, from.path); else await add(c.path, C.share(o.gauges, o.timing, nine, c.t, Math.min(x, c.t), c.t)); }
          if (past - c.t > 5 * 60e3) await add(fresh.path, Math.min(1, (past - c.t) / H));
        } else if (fresh && past - nine <= 1.5 * H) await add(fresh.path, Math.min(1, (past - x) / H));
        else await guess(x, past);
      }
      const jobs = [];
      for (let t = nine; t > a; t -= DAY) {
        const x = Math.max(t - DAY, a), y = Math.min(t, past); if (y <= x) continue; const f = C.share(o.gauges, o.timing, t - DAY, t, x, y); if (f < 1) rough = true;
        const d = s.D.find(i => Math.abs(i.t - t) < 2 * H);
        jobs.push(async () => {
          if (d) try { return await add(d.path, f); } catch (e) { }
          const v = await dayMap(p, r, t); if (!v) return x > T - 2 * DAY ? guess(x, y) : void gaps++;
          const q = box(r); spread(out, r, (la, lo) => C.between(v, q.w, q.h, (lo - 112) / 0.05 - q.c0, (-10 - la) / 0.05 - q.r0), f);
        });
      }
      await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await jobs.shift()(); }));
    }
    if (b > T + 60e3) { const at = await forecast(r, o.model).then(m => m(Math.max(a, T), b), () => null); if (at) spread(out, r, at, 1); else gaps++; }
    const c = canvas(), g = c.getContext('2d'), d = g.createImageData(512, 512);
    for (let i = TOP * 512; i < FOOT * 512; i++) { const k = C.colourOf(out[i]); if (k) d.data.set([k[0], k[1], k[2], 255], i * 4); }
    g.putImageData(d, 0, 0); return { rain: c, mm: out, rough, gaps };
  }
  const key = [0, 1, 2, 3, 6, 9, 12, 15].map(i => `<span>${swatch(C.COLOURS[i])}${C.STEPS[i]}</span>`).join('') + '<span>mm or more</span>';
  const sums = { past: make('pastMap', { label: 'Map of rain that fell', key, levels: () => 2 }), next: make('nextMap', { label: 'Map of forecast rain', key, levels: () => 2 }), days: make('daysMap', { label: 'Map of rain between the two days', key, levels: () => 2 }) };
  // steps = [[from, to, label]] for the Play button
  function show(m, p, id, a, b, label, steps, o) {
    m.place = p; const k = [id, p.lat, p.lon, o.model, Math.floor(env.now() / (10 * 60e3)), o.ready].join(); if (k === m.key) return; m.key = k;
    when(m, async () => {
      if (!m.total) say(m, 'Loading…'); const r = ground(p), t = await total(p, r, a, b, o).catch(() => null); if (m.key !== k) return;
      if (!t) return blank(m, "Couldn't load this map."); const parts = steps.length || 1;
      if (t.gaps && t.gaps >= parts) return blank(m, id.startsWith('next') ? 'No forecast map right now.' : 'No rain map for this time.');
      const f = (x, words) => ({ r, zoom: 3, label: words, rain: x });
      m.total = f(async () => t.rain, label + (t.gaps ? ', with some missing' : t.rough ? ', partly estimated' : ''));
      m.frames = steps.map(([x, y, w]) => { let made = null; return f(() => made || (made = total(p, r, x, y, o).then(q => q.gaps ? null : q.rain)), w); });
      if (!m.playing) m.at = -1; paint(m);
    });
  }
  // s = {place, P, N, range: [from, to] or null, model, gauges, timing, ready}
  function update(s) {
    const p = s.place, T = env.now(), nine = env.nineAm(T); if (live.place && (live.place.lat !== p.lat || live.place.lon !== p.lon)) for (const k in sums) { sums[k].total = null; sums[k].frames = []; }
    live.place = p; when(live, () => loadLive());
    const days = (a, b) => { const out = []; for (let t = a; t < b; t += DAY) out.push([t, Math.min(t + DAY, b)]); return out; };
    sums.past.box.hidden = !s.P; sums.next.box.hidden = !s.N; sums.days.box.hidden = !s.range;
    if (s.P) show(sums.past, p, 'past' + s.P, T - s.P * H, T, 'Rain in the last ' + env.hrs(s.P), s.P < 48 ? [] : days(nine - DAY * Math.floor((s.P * H - (T - nine)) / DAY), T).map(([a, b]) => [a, b, b - a < DAY || b === T ? 'Since 9 am today' : '24 hours to 9 am, ' + env.day(b)]), s);
    if (s.N) { const step = s.N <= 12 ? 1 : s.N <= 48 ? 3 : 12, out = []; for (let t = T; t < T + s.N * H - 60e3; t += step * H) { const b = Math.min(t + step * H, T + s.N * H); out.push([t, b, `Forecast, ${env.day(t)} ${env.clock(t)} to ${env.clock(b)}`]); } show(sums.next, p, 'next' + s.N, T, T + s.N * H, 'Forecast, next ' + env.hrs(s.N), out.length > 1 ? out : [], s); }
    if (s.range) { const [a, b] = s.range, l = s.dayList; show(sums.days, p, 'days' + a + ',' + b, a, b, b <= T ? 'Rain on these days' : a >= T ? 'Forecast for these days' : 'Rain so far and forecast', l.length > 1 ? l.map(([x, y]) => [x, y, env.day(x) + (x > T ? ', forecast' : y > T ? ', part forecast' : '')]) : [], s); }
  }
  return { update, keep, keepDay, ground, total,  live: () => { if (live.place) when(live, () => loadLive()); }, maps };
};
