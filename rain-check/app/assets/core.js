// Rain Check: all the weather maths, with no screen code, so it can be tested in Node.
(function (g) {
  const H = 3600e3;
  const MODELS = [
    ['ecmwf_ifs025', 'ECMWF', 'Europe'],
    ['ukmo_seamless', 'UK Met Office', 'UK'],
    ['gfs_seamless', 'NOAA GFS', 'USA'],
    ['icon_seamless', 'DWD ICON', 'Germany'],
    ['jma_seamless', 'JMA', 'Japan'],
    ['gem_seamless', 'GEM', 'Canada'],
    ['meteofrance_seamless', 'Météo-France', 'France'],
    ['cma_grapes_global', 'CMA GRAPES', 'China']
  ];
  const num = v => (v === null || v === undefined || v === '' || v === '-' || !isFinite(v)) ? null : +v;

  // ---- places ----
  function km(a, b, c, d) {
    const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
  }
  function geohash(lat, lon, n) {
    const A = '0123456789bcdefghjkmnpqrstuvwxyz', la = [-90, 90], lo = [-180, 180];
    let s = '', bit = 0, ch = 0, even = true;
    while (s.length < n) {
      const r = even ? lo : la, v = even ? lon : lat, m = (r[0] + r[1]) / 2;
      ch = ch * 2 + (v >= m ? 1 : 0); r[v >= m ? 0 : 1] = m; even = !even;
      if (++bit === 5) { s += A[ch]; bit = 0; ch = 0; }
    }
    return s;
  }
  // Rough state boxes that overlap at the borders, so a gauge just over the border still counts.
  const STATES = [['Q', -29.7, -9, 137.5, 154.5], ['N', -38, -27.7, 140.5, 160], ['V', -39.7, -33.5, 140.5, 150.5],
    ['S', -38.5, -25.5, 128.5, 141.5], ['W', -36, -12, 112, 129.5], ['D', -26.5, -9, 128.5, 138.5], ['T', -44.5, -39, 143, 149]];
  const states = (lat, lon) => STATES.filter(s => lat >= s[1] && lat <= s[2] && lon >= s[3] && lon <= s[4]).map(s => s[0]);

  // ---- time series: rain is [{a,b,mm}] covering the time a..b; temperature is [[time,°C]] ----
  // Rain inside a window. Null when the data covers less than 90% of it.
  function rainIn(series, from, to) {
    let mm = 0, cov = 0;
    for (const s of series) {
      const o = Math.min(s.b, to) - Math.max(s.a, from);
      if (o > 0 && s.mm !== null) { mm += s.mm * o / (s.b - s.a); cov += o; }
    }
    return cov >= 0.9 * (to - from) ? mm : null;
  }
  function tempAt(series, t, tol) {
    let best = null, d = tol === undefined ? 45 * 60e3 : tol;
    for (const p of series) if (p[1] !== null && Math.abs(p[0] - t) <= d) { d = Math.abs(p[0] - t); best = p[1]; }
    return best;
  }

  // ---- Bureau of Meteorology gauges ----
  function parseStations(xml, state) {
    const out = [], re = /<station\s([^>]*)>([\s\S]*?)<\/station>/g; let m;
    while ((m = re.exec(xml))) {
      const at = {}; m[1].replace(/([\w-]+)="([^"]*)"/g, (_, k, v) => { at[k] = v; });
      const lat = num(at.lat), lon = num(at.lon);
      if (!at['wmo-id'] || lat === null || lon === null) continue;
      out.push({ wmo: at['wmo-id'], name: at.description || at['stn-name'], lat, lon, state, rain: /type="rain/.test(m[2]) });
    }
    return out;
  }
  const stamp = s => Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
  // The Bureau gives a running total that restarts after 9 am local time. Turn it into rain between readings.
  function parseGauge(json) {
    const rows = ((json.observations || {}).data || []).map(r => ({
      t: stamp(r.aifstime_utc), local: stamp(r.aifstime_local || r.local_date_time_full), c: num(r.rain_trace), temp: num(r.air_temp), feels: num(r.apparent_t), rh: num(r.rel_hum), wind: num(r.wind_spd_kmh)
    })).sort((x, y) => x.t - y.t);
    const day = r => Math.floor((r.local - 9 * H - 1) / (24 * H)); // the 9:00 reading closes the previous rain day
    const rain = []; let p = null;
    for (const r of rows) {
      if (r.c === null) continue;
      if (p && r.t > p.t && r.t - p.t <= 3 * H) {
        const mm = day(r) === day(p) ? Math.max(0, r.c - p.c) : r.c;
        rain.push({ a: p.t, b: r.t, mm: Math.round(mm * 10) / 10 });
      }
      p = r;
    }
    const temps = rows.filter(r => r.temp !== null).map(r => [r.t, r.temp]);
    const last = rows.filter(r => r.temp !== null).pop();
    const air = rows.filter(r => r.temp !== null && r.rh !== null).pop();
    return { rain, temps, air: air ? { t: air.t, c: air.temp, rh: air.rh, wind: air.wind === null ? null : air.wind / 3.6 } : null, feels: last ? last.feels : null, last: rows.length ? rows[rows.length - 1].t : 0, lastRain: p ? p.t : 0 };
  }

  // ---- forecast sources; each becomes {id,name,note,rain,temps,chance:[[hourEnd,%]]} ----
  function col(h, v, id, single) { return h[v + '_' + id] || (single ? h[v] : null) || null; }
  function parseOpenMeteo(json, ids) {
    const h = json.hourly || {}, T = (h.time || []).map(t => t * 1000), out = [];
    for (const [id, name, from] of MODELS) {
      if (!ids.includes(id)) continue;
      const one = ids.length === 1, p = col(h, 'precipitation', id, one), c = col(h, 'temperature_2m', id, one), q = col(h, 'precipitation_probability', id, one);
      const rain = p ? T.map((t, i) => ({ a: t - H, b: t, mm: num(p[i]) })).filter(x => x.mm !== null) : [];
      const temps = c ? T.map((t, i) => [t, num(c[i])]).filter(x => x[1] !== null) : [];
      if (rain.length || temps.length)
        out.push({ id, name, note: from, rain, temps, chance: q ? T.map((t, i) => [t, num(q[i])]).filter(x => x[1] !== null) : [] });
    }
    return out;
  }
  // What each model said a day earlier: {id: {hourEnd: [mm, °C]}}
  function parsePrevious(json, ids) {
    const h = json.hourly || {}, out = {};
    for (const id of ids) {
      const p = col(h, 'precipitation_previous_day1', id, ids.length === 1), c = col(h, 'temperature_2m_previous_day1', id, ids.length === 1);
      if (!p && !c) continue;
      const o = {};
      h.time.forEach((t, i) => { const r = p ? num(p[i]) : null, k = c ? num(c[i]) : null; if (r !== null || k !== null) o[t * 1000] = [r, k]; });
      out[id] = o;
    }
    return out;
  }
  function parseBomHourly(json) {
    const rain = [], temps = [], chance = [];
    for (const r of json.data || []) {
      const t = Date.parse(r.time); if (!isFinite(t)) continue;
      if (num(r.temp) !== null) temps.push([t, num(r.temp)]);
      const k = r.rain || {}, am = k.amount || {}, lo = num(am.min), hi = num(am.max);
      const mid = num(k.precipitation_amount_50_percent_chance);
      const mm = mid !== null ? mid : lo === null && hi === null ? null : hi === null ? lo : (lo === null ? hi : (lo + hi) / 2);
      if (mm !== null) rain.push({ a: t, b: t + H, mm });
      if (num(k.chance) !== null) chance.push([t + H, num(k.chance)]);
    }
    return { id: 'bom', name: 'Bureau of Meteorology', note: 'Official Australian forecast', local: true, rain, temps, chance };
  }
  // The Bureau's daily town forecast. It gives a range for each day, such as 0 to 4 mm; this takes the middle and spreads it
  // over the day. A day with no range has at most a 20% chance of rain, so it counts as dry. The rest of today never has a range.
  const BOM_FILES = { Q: 'IDQ11295', N: 'IDN11060', V: 'IDV10753', S: 'IDS10044', W: 'IDW14199', T: 'IDT16710', D: 'IDD10207' };
  function parseBomDaily(xml, code) {
    const i = xml.indexOf('<area aac="' + code + '"'); if (i < 0) return null;
    const area = xml.slice(i, xml.indexOf('</area>', i)), rain = [], temps = [], days = [];
    for (const [, head, body] of area.matchAll(/<forecast-period ([^>]*)>([\s\S]*?)<\/forecast-period>/g)) {
      const at = k => (head.match(new RegExp(k + '="([^"]*)"')) || [])[1], el = k => (body.match(new RegExp('type="' + k + '"[^>]*>([^<]*)<')) || [])[1];
      const a = Date.parse(at('start-time-utc')), b = Date.parse(at('end-time-utc')); if (!(b > a)) continue;
      const range = el('precipitation_range'), pop = num((el('probability_of_precipitation') || '').replace('%', '')), n = range ? range.match(/[\d.]+/g).map(Number) : null;
      const mm = n ? (n[0] + n[n.length - 1]) / 2 : pop !== null && pop <= 20 ? 0 : null;
      if (mm !== null) rain.push({ a, b, mm });
      const lo = num(el('air_temperature_minimum')), hi = num(el('air_temperature_maximum'));
      if (lo !== null) temps.push([b - 19 * H, lo]); // about 5 am
      if (hi !== null) temps.push([b - 10 * H, hi]); // about 2 pm
      days.push({ a, b, range: range || '', pop, words: el('precis') || '' });
    }
    // fill the hours between each low and high with a smooth curve
    const hourlyTemps = []; for (let k = 1; k < temps.length; k++) for (let t = temps[k - 1][0]; t < temps[k][0]; t += H)
      hourlyTemps.push([t, temps[k - 1][1] + (temps[k][1] - temps[k - 1][1]) * (1 - Math.cos(Math.PI * (t - temps[k - 1][0]) / (temps[k][0] - temps[k - 1][0]))) / 2]);
    return { id: 'bom', name: 'Bureau of Meteorology', note: '', local: true, rain, temps: hourlyTemps, chance: [], days, noPast: true };
  }
  function parseMetNo(json) {
    const ts = ((json.properties || {}).timeseries) || [], rain = [], temps = []; let end = 0;
    for (const x of ts) {
      const t = Date.parse(x.time), d = x.data || {};
      const c = num(((d.instant || {}).details || {}).air_temperature); if (c !== null) temps.push([t, c]);
      for (const n of [1, 6]) {
        const mm = d['next_' + n + '_hours'] ? num((d['next_' + n + '_hours'].details || {}).precipitation_amount) : null;
        if (mm !== null && t >= end) { rain.push({ a: t, b: t + n * H, mm }); end = t + n * H; break; }
      }
    }
    return { id: 'metno', name: 'MET Norway (Yr)', note: 'Norway', rain, temps, chance: [] };
  }
  function parseWttr(json, offsetMs) {
    const rain = [], temps = [], chance = [];
    for (const d of json.weather || []) for (const x of d.hourly || []) {
      const t = Date.parse(d.date + 'T00:00:00Z') + (+x.time / 100) * H - offsetMs;
      const mm = num(x.precipMM), c = num(x.tempC), q = num(x.chanceofrain);
      if (mm !== null) rain.push({ a: t, b: t + 3 * H, mm });
      if (c !== null) temps.push([t, c]);
      if (q !== null) chance.push([t + 3 * H, q]);
    }
    return { id: 'wwo', name: 'World Weather Online', note: 'via wttr.in', rain, temps, chance, noPast: true };
  }

  // ---- Bureau rainfall radar: gauge-adjusted rain on a grid of about 500 m, in a 256 km square around each of these radars ----
  const RADARS = [['01', -37.691, 144.946], ['02', -37.852, 144.757], ['03', -34.264, 150.874], ['04', -32.732, 152.025],
    ['06', -28.8, 114.7], ['08', -25.957, 152.577], ['107', -20.751, 143.141], ['17', -17.948, 122.235],
    ['31', -34.95, 117.8], ['32', -33.83, 121.891], ['33', -32.129, 133.696], ['38', -33.097, 119.009],
    ['40', -35.663, 149.511], ['46', -35.331, 138.501], ['48', -30.785, 121.452], ['52', -41.181, 145.578],
    ['58', -31.777, 117.953], ['64', -34.617, 138.469], ['66', -27.718, 153.24], ['70', -32.392, 115.867],
    ['71', -33.701, 151.21], ['74', -18.997, 144.996], ['75', -20.711, 139.555], ['76', -43.112, 147.806],
    ['79', -30.36, 116.292], ['93', -29.969, 146.812], ['94', -33.552, 145.529], ['95', -35.998, 142.013],
    ['96', -32.744, 148.708], ['97', -34.287, 141.598], ['98', -25.696, 149.898]];
  // Radars with no rainfall pictures. They only show how hard it's raining right now.
  const RATE_ONLY = [['07', -15.453, 128.119], ['14', -37.75, 140.78], ['16', -20.372, 118.632], ['19', -16.817, 145.683],
    ['22', -21.117, 149.217], ['23', -23.856, 151.262], ['24', -19.886, 148.075], ['25', -23.817, 133.9],
    ['26', -31.933, 115.967], ['27', -31.157, 136.803], ['28', -29.622, 152.951], ['29', -22.104, 113.998],
    ['36', -16.666, 139.167], ['37', -42.833, 147.51], ['39', -18.231, 127.663], ['42', -14.513, 132.446],
    ['44', -25.03, 128.3], ['49', -36.03, 146.023], ['50', -27.606, 152.54], ['53', -29.5, 149.85],
    ['55', -35.167, 147.467], ['56', -23.43, 144.29], ['63', -12.457, 130.925], ['67', -26.439, 147.349],
    ['68', -37.888, 147.575], ['69', -31.024, 150.192], ['72', -23.55, 148.239], ['77', -11.649, 133.38],
    ['78', -12.666, 141.924], ['106', -19.419, 146.551], ['108', -27.274, 151.993], ['111', -20.992, 116.876],
    ['112', -12.269, 136.82], ['114', -24.888, 113.669]];
  const COLOURS = [[127, 254, 255], [127, 228, 255], [127, 203, 255], [127, 178, 255], [127, 153, 255], [127, 127, 204], [127, 255, 153], [127, 229, 127],
    [127, 204, 127], [255, 228, 127], [255, 203, 127], [255, 178, 127], [255, 127, 127], [229, 127, 127], [204, 127, 127], [255, 64, 64]];
  // Millimetres where each colour starts. The Bureau's legend labels 0.2, 10, 25, 50, 100 and 250;
  // the steps between are estimates checked against gauge totals.
  const STEPS = [0.2, 1, 5, 10, 15, 20, 25, 30, 40, 50, 65, 80, 100, 150, 200, 250, 350];
  const levels = bin => bin ? [STEPS[bin - 1], STEPS[bin]] : [0, 0];
  // Where a place falls on a radar's 512 x 512 picture, radar in the centre. scale is pixels per km: 2 for rainfall pictures, 1 for the wider rain rate ones.
  function pixel(r, lat, lon, scale = 2) {
    const q = Math.PI / 180, a = r.lat * q, b = lat * q, d = (lon - r.lon) * q;
    const c = Math.acos(Math.min(1, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d))), k = scale * 6371 * (c < 1e-9 ? 1 : c / Math.sin(c));
    return [Math.round(256 + k * Math.cos(b) * Math.sin(d)), Math.round(256 - k * (Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)))];
  }
  // The other way: the latitude and longitude of a point on the picture
  function unpixel(r, x, y, scale = 2) {
    const q = Math.PI / 180, a = r.lat * q, e = (x - 256) / scale / 6371, n = (256 - y) / scale / 6371, c = Math.hypot(e, n); if (c < 1e-9) return [r.lat, r.lon];
    return [Math.asin(Math.cos(c) * Math.sin(a) + n * Math.sin(c) * Math.cos(a) / c) / q, r.lon + Math.atan2(e * Math.sin(c), c * Math.cos(a) * Math.cos(c) - n * Math.sin(a) * Math.sin(c)) / q];
  }
  // rgba is the 5 x 5 block around the place. Use the centre, or the closest readable square if a caption covers it.
  function readBin(rgba, colours = COLOURS) {
    const at = i => { const [r, g, b, a] = rgba.slice(i * 4, i * 4 + 4); if (a < 9) return 0; const j = colours.findIndex(c => Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) < 7); return j < 0 ? null : j + 1; };
    const order = [...Array(25).keys()].sort((i, j) => Math.hypot(i % 5 - 2, (i / 5 | 0) - 2) - Math.hypot(j % 5 - 2, (j / 5 | 0) - 2));
    for (const i of order) { const v = at(i); if (v !== null) return v; }
    return null;
  }
  // Whole pictures: every pixel's step on the rainfall scale, the middle of a step in mm, and the colour for an amount
  const binKeys = new Map(COLOURS.map((c, i) => [c[0] << 16 | c[1] << 8 | c[2], i + 1]));
  function allBins(rgba) { const out = new Uint8Array(rgba.length / 4); for (let i = 0; i < out.length; i++) if (rgba[i * 4 + 3] > 8) out[i] = binKeys.get(rgba[i * 4] << 16 | rgba[i * 4 + 1] << 8 | rgba[i * 4 + 2]) || 0; return out; }
  const allRates = rgba => { const out = new Float32Array(rgba.length / 4); for (let i = 0; i < out.length; i++) if (rgba[i * 4 + 3] > 8) { const k = rateKeys.get(rgba[i * 4] << 16 | rgba[i * 4 + 1] << 8 | rgba[i * 4 + 2]); if (k) out[i] = RATES[k - 1]; } return out; };
  const MIDS = [0].concat(COLOURS.map((c, i) => (STEPS[i] + STEPS[i + 1]) / 2));
  const colourOf = mm => { if (mm < STEPS[0]) return null; let i = 0; while (i < COLOURS.length - 1 && mm >= STEPS[i + 1]) i++; return COLOURS[i]; };
  // Radars whose picture includes the place, closest first. The top and bottom strips of a picture are captions.
  const inPicture = (list, lat, lon, scale) => list.map(r => ({ id: r[0], lat: r[1], lon: r[2], km: km(lat, lon, r[1], r[2]) })).sort((x, y) => x.km - y.km)
    .filter(r => { const [x, y] = pixel(r, lat, lon, scale); return r.km < 400 && x >= 2 && x <= 509 && y >= 19 && y <= 491; });
  const radarsAt = (lat, lon, scale) => inPicture(RADARS.concat(RATE_ONLY), lat, lon, scale), radarsNear = (lat, lon) => inPicture(RADARS, lat, lon, 2), radarsFar = (lat, lon) => radarsAt(lat, lon, 1);
  // Rain rate pictures: colours from the Bureau's legend, which names them only light, moderate and heavy. The mm per hour are estimates.
  const RATE_COLOURS = [[245, 245, 255], [180, 180, 255], [120, 120, 255], [20, 20, 255], [0, 216, 195], [0, 150, 144], [0, 102, 102], [255, 255, 0],
    [255, 200, 0], [255, 150, 0], [255, 100, 0], [255, 0, 0], [200, 0, 0], [120, 0, 0], [40, 0, 0]];
  const RATES = [0.2, 0.5, 1.5, 2.5, 4, 6, 10, 15, 20, 35, 50, 80, 120, 200, 300];
  const readRate = rgba => { const b = readBin(rgba, RATE_COLOURS); return b === null ? null : b ? RATES[b - 1] : 0; };
  // Average mm per hour over the pictures still up, about the last half hour. Null if fewer than three can be read.
  const meanRate = v => { const ok = v.filter(x => x !== null); return ok.length < 3 ? null : ok.reduce((a, b) => a + b, 0) / ok.length; };
  const radarImages = html => [...html.matchAll(/theImageNames\[\d+\] = "(\/radar\/IDR\d+[BCD123]\.T\.(\d{12})\.png)"/g)].map(m => ({ path: m[1], t: stamp(m[2]) }));

  // ---- rain at the exact spot ----
  // Several gauges blended, closer ones counting for more
  function blend(items) {
    let n = 0, d = 0;
    for (const x of items) if (x.v !== null) { const w = 1 / Math.max(0.3, x.km) ** 2; n += w * x.v; d += w; }
    return d ? n / d : null;
  }
  const gaugeRain = (gauges, a, b) => blend(gauges.map(g => ({ km: g.km, v: rainIn(g.rain, a, Math.max(a + 1, Math.min(b, g.lastRain))) })));
  const clamp = (v, r) => Math.min(r[1], Math.max(r[0], v));
  // The Bureau's daily rainfall map of Australia is a grid of numbers in a Unix .Z file. This unpacks it only as far as asked.
  function unZ(bytes, done) {
    const max = bytes[2] & 31, block = bytes[2] & 128, out = [], pre = new Uint16Array(1 << max), suf = new Uint8Array(1 << max), stack = [];
    for (let i = 0; i < 256; i++) suf[i] = i;
    let bits = 9, free = block ? 257 : 256, pos = 24, start = 24, old = -1, fin = 0;
    const align = () => { const g = bits * 8, r = (pos - start) % g; if (r) pos += g - r; start = pos; }; // codes come in groups of eight
    while (pos + bits <= bytes.length * 8) {
      if (free > (1 << bits) - 1 && bits < max) { align(); bits++; continue; }
      const k = pos >> 3, code = ((bytes[k] | bytes[k + 1] << 8 | bytes[k + 2] << 16) >>> (pos & 7)) & ((1 << bits) - 1); pos += bits;
      if (code === 256 && block) { align(); bits = 9; free = 256; continue; } // table restarts; the next code fills the unused slot 256
      if (old < 0) { old = fin = code; out.push(code); continue; }
      let c = code; if (c >= free) { stack.push(fin); c = old; }
      while (c >= 256) { stack.push(suf[c]); c = pre[c]; }
      fin = suf[c]; stack.push(fin);
      while (stack.length) { const b = stack.pop(); out.push(b); if (b === 10 && done(out)) return out; }
      if (free < 1 << max) { pre[free] = old; suf[free] = fin; free++; }
      old = code;
    }
    return out;
  }
  // A block of that map, w x h numbers from row r0 (0 is 10 S) and column c0 (0 is 112 E). Sea and gaps are 0.
  function gridArea(bytes, r0, c0, h, w) {
    if (r0 < 0 || c0 < 0 || r0 + h > 691 || c0 + w > 886) return null;
    let lines = 0, from = 0; const out = unZ(bytes, o => { lines++; if (lines === 6 + r0) from = o.length; return lines === 6 + r0 + h; }); if (lines < 6 + r0 + h) return null;
    let text = ''; for (let i = from; i < out.length; i++) text += String.fromCharCode(out[i]);
    const v = new Float32Array(w * h); text.trim().split('\n').forEach((l, y) => l.trim().split(/\s+/).slice(c0, c0 + w).forEach((n, x) => { v[y * w + x] = +n >= 0 && +n < 5000 ? +n : 0; })); return v;
  }
  // Value at a fractional column and row of a block, blending the four around it
  function between(v, w, h, x, y) {
    x = Math.min(w - 1.001, Math.max(0, x)); y = Math.min(h - 1.001, Math.max(0, y)); const i = x | 0, j = y | 0, p = x - i, q = y - j, k = j * w + i;
    return (v[k] * (1 - p) + v[k + 1] * p) * (1 - q) + (v[k + w] * (1 - p) + v[k + w + 1] * p) * q;
  }
  // Rain at a place from that map, blending the four grid points around it. Null off the map.
  function gridRain(bytes, lat, lon) {
    const r = (-10 - lat) / 0.05, c = (lon - 112) / 0.05, r0 = Math.floor(r), c0 = Math.floor(c);
    if (r0 < 0 || r0 > 689 || c0 < 0 || c0 > 884) return null;
    let lines = 0, from = 0;
    const out = unZ(bytes, o => { lines++; if (lines === 6 + r0) from = o.length; return lines === 6 + r0 + 2; });
    if (lines < 6 + r0 + 2) return null;
    let text = ''; for (let i = from; i < out.length; i++) text += String.fromCharCode(out[i]);
    const row = text.trim().split('\n').map(l => l.trim().split(/\s+/).slice(c0, c0 + 2).map(Number)), y = r - r0, x = c - c0;
    if (row.length !== 2 || row.some(l => l.length !== 2 || l.some(v => !(v >= 0 && v < 5000)))) return null;
    return Math.round(10 * ((row[0][0] * (1 - x) + row[0][1] * x) * (1 - y) + (row[1][0] * (1 - x) + row[1][1] * x) * y)) / 10;
  }

  // radar = {hour:{t,bin}, since:{t,bin}, days:[{t,bin}]}: last hour, since 9 am, and full days to 9 am.
  // grid = {time: mm}: full days to 9 am from the daily map, for days the radar pictures don't reach.
  // The radar says how much fell on the spot, as a range. The gauges pick the value inside that range and, when the
  // window covers only part of a day, how much of the day's rain fell in that part. nine is the latest 9 am there.
  const dayBin = (radar, t) => { const d = radar && radar.days.find(x => Math.abs(x.t - t) < 2 * H); return d && d.bin !== null ? d.bin : null; };
  const dayGrid = (grid, t) => { const k = Object.keys(grid || {}).find(k => Math.abs(k - t) < 2 * H); return k === undefined ? null : grid[k]; };
  // Full days the window touches that neither the radar nor the gauges' three days can supply
  function daysMissing(radar, grid, nine, from) {
    const out = []; for (let t = nine; t > from; t -= 24 * H) if (dayBin(radar, t) === null && dayGrid(grid, t) === null) out.push(t);
    return out;
  }
  // How much of the rain in a stretch (p0 to p1) fell between a and b: from the gauges, else a weather model, else by the clock
  function share(gauges, timing, p0, p1, a, b) {
    if (b - a >= p1 - p0) return 1;
    const whole = gaugeRain(gauges, p0, p1), part = gaugeRain(gauges, a, b), tw = timing ? timing(p0, p1) : null, tp = tw ? timing(a, b) : null;
    return whole !== null && part !== null && whole >= 0.2 ? Math.min(1, part / whole) : tp !== null && tw >= 0.2 ? Math.min(1, tp / tw) : (b - a) / (p1 - p0);
  }
  // timing(a, b) is a weather model's rain between two times. It splits a day the gauges no longer cover.
  // span = [from, to] asks for a fixed stretch of the past instead of the last so many hours.
  // far = {t, mm}: what a distant radar says fell in the last hour. It counts like a gauge FAR_KM away.
  const FAR_KM = 20;
  function spotRain(radar, gauges, hours, nine, grid, timing, span, far) {
    if (!hours && !span) return null;
    const live = !!(radar && radar.hour), dist = !live && far && hours === 1 ? far : null, end = live ? radar.hour.t : Math.max(0, ...gauges.map(g => g.lastRain)) || (dist ? dist.t : 0); if (!end) return null;
    const from = span ? span[0] : end - hours * H, to = span ? Math.min(end, span[1]) : end;
    if (to <= from) return null;
    const byGauge = () => { if (span) return null; const v = blend(gauges.map(g => ({ km: g.km, v: rainIn(g.rain, g.lastRain - hours * H, g.lastRain) })).concat(dist ? { km: FAR_KM, v: dist.mm } : [])); return v === null ? null : { mm: v, lo: v, hi: v, end, radar: false, map: false, far: !!dist }; };
    if (!live && !span && hours <= 72) { const v = byGauge(); if (v) return v; }
    let last = [0, 0], hour = 0;
    if (live) {
      last = levels(radar.hour.bin);
      const g1 = blend(gauges.map(g => ({ km: g.km, v: rainIn(g.rain, g.lastRain - H, g.lastRain) })));
      hour = clamp(g1 === null ? (last[0] + last[1]) / 2 : g1, last);
      if (hours === 1) return { mm: hour, lo: last[0], hi: last[1], end, radar: true, map: false };
    }
    if (!nine || end - nine > 25 * H) return byGauge();
    let map = false; const parts = [];
    if (end > nine) {
      const since = live && radar.since && radar.since.t > nine ? radar.since : null, tail = since ? clamp((end - since.t) / H, [0, 1]) : Math.min(1, (end - nine) / H);
      const base = since ? levels(since.bin) : [0, 0], ok = live && (since || end - nine <= 1.5 * H);
      parts.push({ a: nine, b: end, r: ok ? [base[0] + tail * last[0], base[1] + tail * last[1]] : null });
    }
    for (let t = nine; t > from; t -= 24 * H) {
      const bin = dayBin(radar, t), v = bin === null ? dayGrid(grid, t) : null; if (v !== null) map = true;
      parts.push({ a: t - 24 * H, b: t, r: bin !== null ? levels(bin) : v !== null ? [v, v] : null });
    }
    let mm = 0, lo = 0, hi = 0;
    for (const p of parts) {
      const a = Math.max(p.a, from), b = Math.min(p.b, to); if (a >= b) continue;
      const whole = gaugeRain(gauges, p.a, p.b), part = gaugeRain(gauges, a, b), full = b - a >= p.b - p.a;
      if (!p.r) { if (part === null) return byGauge(); mm += part; lo += part; hi += part; continue; }
      const f = share(gauges, timing, p.a, p.b, a, b);
      mm += f * clamp(whole === null ? (p.r[0] + p.r[1]) / 2 : whole, p.r); lo += f * p.r[0]; hi += f * p.r[1];
    }
    if (span) return { mm, lo, hi, end: to, radar: live, map };
    return { mm: Math.max(mm, hour), lo: Math.max(lo, last[0]), hi: Math.max(hi, last[1]), end, radar: live, map };
  }
  // ---- rain the live radar has seen at the spot ----
  // Average mm per hour in the 3 x 3 km around the middle of a w x w cut of a rain rate picture
  function rateAt(rgba, w) {
    let sum = 0, n = 0; const m = w >> 1;
    for (let y = m - 1; y <= m + 1; y++) for (let x = m - 1; x <= m + 1; x++) { const i = (y * w + x) * 4, k = rgba[i + 3] < 9 ? 0 : rateKeys.get(rgba[i] << 16 | rgba[i + 1] << 8 | rgba[i + 2]); if (k === undefined) continue; sum += k ? RATES[k - 1] : 0; n++; }
    return n ? sum / n : null;
  }
  // rates = [[t, mm an hour]] from the loop. Each picture stands for the time until the next, at most 10 minutes.
  const loopRain = rates => rates.map(([t, v], i) => ({ a: t, b: i + 1 < rates.length ? Math.min(rates[i + 1][0], t + H / 6) : t + H / 12, mm: v }))
    .map(x => ({ a: x.a, b: x.b, mm: x.mm * (x.b - x.a) / H }));
  // Rain to add to any total that runs up to now. The hourly rainfall picture comes out late and drops light or brand new
  // rain, and a dry gauge says little about a shower a few km away, so what the live radar saw overhead has to count.
  // It's weighed against gauges as if it were one 3 km away, or further for a distant radar.
  function liveExtra(radar, gauges, loop) {
    if (!loop || loop.rates.length < 2) return 0;
    const all = loopRain(loop.rates), sum = l => l.reduce((n, x) => n + x.mm, 0), b = radar && radar.hour;
    if (b && b.bin) return sum(all.filter(x => x.a >= b.t - 60e3)); // the picture has the rain, so add only what fell since
    const from = all[0].a, to = all[all.length - 1].b, g = gauges.map(x => ({ km: x.km, v: x.lastRain - from >= H / 4 ? rainIn(x.rain, from, Math.min(to, x.lastRain)) : null }));
    const mm = blend(g.concat({ km: Math.max(3, loop.km / 25), v: sum(all) }));
    return Math.max(0, mm - (b ? 0 : blend(g) || 0));
  }
  // Rain between two times in the live radar's hour ahead at the spot; 0 if it has nothing to say
  const radarSoon = (loop, a, b) => ((loop && loop.next) || []).reduce((n, x) => n + x.mm * Math.max(0, Math.min(x.b, b) - Math.max(x.a, a)) / (x.b - x.a), 0);

  // Temperature at the spot: each gauge's reading, shifted by the difference a weather model gives between the
  // gauge and the spot (height, distance from the sea), then blended. model[0] is the spot, model[i+1] is gauge i.
  function spotTemps(gauges, model) {
    const g0 = gauges[0]; if (!g0) return [];
    const at = (s, t) => { for (let i = 1; i < s.length; i++) if (s[i][0] >= t && s[i - 1][0] <= t) return s[i - 1][1] + (s[i][1] - s[i - 1][1]) * (t - s[i - 1][0]) / (s[i][0] - s[i - 1][0]); return null; };
    return g0.temps.map(([t]) => [t, blend(gauges.map((g, i) => {
      const v = tempAt(g.temps, t, 20 * 60e3), a = model ? at(model[0], t) : null, b = model && model[i + 1] ? at(model[i + 1], t) : null;
      return { km: g.km, v: v === null ? null : a !== null && b !== null ? v + a - b : v };
    }))]).filter(x => x[1] !== null);
  }

  // ---- accuracy ----
  // Gauge readings as {hourEnd: [mm, °C]}
  function hourly(gauge) {
    const o = {}; if (!gauge.temps.length && !gauge.rain.length) return o;
    const ts = gauge.temps.map(x => x[0]).concat(gauge.rain.map(x => x.b));
    for (let t = Math.ceil(Math.min(...ts) / H) * H; t <= Math.max(...ts); t += H) {
      const r = rainIn(gauge.rain, t - H, t), c = tempAt(gauge.temps, t, 20 * 60e3);
      if (r !== null || c !== null) o[t] = [r === null ? null : Math.round(r * 100) / 100, c];
    }
    return o;
  }
  // Compares day-ahead forecasts with what the gauge measured. Rain is judged in 3-hour blocks so a
  // shower arriving an hour early isn't counted as two mistakes. Needs at least 24 matched hours.
  function score(pred, obs) {
    const blocks = {}; let n = 0, tn = 0, te = 0;
    for (const k in obs) {
      const o = obs[k], f = pred[k]; if (!f) continue;
      if (o[0] !== null && f[0] !== null) {
        const b = Math.floor((k - H) / (3 * H)), x = blocks[b] || (blocks[b] = [0, 0, 0]);
        x[0] += o[0]; x[1] += f[0]; x[2]++; n++;
      }
      if (o[1] !== null && f[1] !== null) { te += Math.abs(o[1] - f[1]); tn++; }
    }
    const full = Object.values(blocks).filter(b => b[2] === 3);
    if (full.length < 8 || tn < 24) return null;
    let err = 0, tot = 0, hit = 0;
    for (const [o, f] of full) { err += Math.abs(o - f); tot += o + f; if ((o >= 0.2) === (f >= 0.2)) hit++; }
    const tErr = te / tn, rainScore = 1 - err / (tot + 3), tempScore = Math.max(0, 1 - tErr / 6);
    return { score: Math.round(100 * (0.7 * rainScore + 0.3 * tempScore)), exact: 0.7 * rainScore + 0.3 * tempScore,
      rainErr: err / full.length, tempErr: tErr, hit: hit / full.length, hours: n, wet: full.some(b => b[0] >= 0.2) };
  }
  // With no gauge to check against, use the middle value of every source's latest estimate for each past hour.
  function middle(sources, from, to) {
    const med = v => { if (v.length < 3) return null; v.sort((x, y) => x - y); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
    const o = {}, use = sources.filter(s => !s.noPast);
    for (let t = Math.ceil(from / H) * H; t <= to; t += H) {
      const r = med(use.map(s => rainIn(s.rain, t - H, t)).filter(x => x !== null)), c = med(use.map(s => tempAt(s.temps, t)).filter(x => x !== null));
      if (r !== null || c !== null) o[t] = [r, c];
    }
    return o;
  }
  // The local forecast leads. It loses that place only on plenty of evidence: at least 10 days of checks, some with rain,
  // and another source checked over a similar time scoring at least 10 points better. The rest go by score.
  const PROOF = 240;
  function rank(list) {
    const by = list.slice().sort((x, y) => (y.acc ? y.acc.exact : -1) - (x.acc ? x.acc.exact : -1)), l = by.find(s => s.local);
    if (!l) return by;
    const proven = l.acc && l.acc.hours >= PROOF && l.acc.wet && by.some(s => s.acc && s.acc.hours >= PROOF && s.acc.exact - l.acc.exact >= 0.1);
    l.demoted = !!proven;
    return proven ? by : [l].concat(by.filter(s => s !== l));
  }
  // The Bureau's daily amounts say how much, not when. Spread each day's amount over its hours the way the other sources do on average.
  function shape(src, others) {
    const use = others.filter(s => !s.noPast && s.rain.length), out = [];
    for (const d of src.rain) {
      const n = Math.round((d.b - d.a) / H), w = [];
      for (let i = 0; i < n; i++) { const v = use.map(s => rainIn(s.rain, d.a + i * H, d.a + (i + 1) * H)).filter(x => x !== null); w.push(v.length ? v.reduce((x, y) => x + y, 0) / v.length : null); }
      const sum = w.reduce((x, y) => x + y, 0);
      if (n < 2 || w.includes(null) || sum < 0.2) out.push(d); else w.forEach((v, i) => out.push({ a: d.a + i * H, b: d.a + (i + 1) * H, mm: d.mm * v / sum }));
    }
    src.rain = out;
  }
  // Forecast rain from a to b from the first source that has it. Where the leading source starts later (the Bureau gives no
  // amount for the rest of today), the next one fills in up to there.
  function forecast(list, a, b) {
    const s = list[0]; if (!s || b <= a) return null;
    const whole = (x, y) => { const f = list.find(q => rainIn(q.rain, x, y) !== null); return f ? { mm: rainIn(f.rain, x, y), from: [f] } : null; };
    if (rainIn(s.rain, a, b) !== null) return whole(a, b);
    const first = s.rain.find(r => r.b > a);
    if (first && first.a > a && first.a < b && rainIn(s.rain, first.a, b) !== null) {
      const early = whole(a, first.a); if (early) return { mm: early.mm + rainIn(s.rain, first.a, b), from: early.from.concat(s), split: first.a };
    }
    return whole(a, b);
  }
  // Keep a day-ahead note of forecasts from sources with no public archive, so they can be scored later.
  function note(log, src, now) {
    const o = log[src.id] || (log[src.id] = {});
    for (let t = Math.ceil(now / H) * H + 6 * H; t <= now + 30 * H; t += H) {
      const lead = (t - now) / H, old = o[t];
      if (old && Math.abs(old[2] - 24) <= Math.abs(lead - 24)) continue;
      const r = rainIn(src.rain, t - H, t), c = tempAt(src.temps, t);
      if (r !== null || c !== null) o[t] = [r, c, Math.round(lead)];
    }
    return log;
  }
  function prune(o, before) { for (const k in o) if (+k < before) delete o[k]; return o; }
  // Highest chance of rain in any one hour of the window
  function chanceIn(src, from, to) {
    const v = src.chance.filter(c => c[0] > from && c[0] - H < to).map(c => c[1]);
    return v.length ? Math.max(...v) : null;
  }
  // ---- rain on its way, from the radar loop ----
  const CELLS = 128; // the map is 128 x 128 squares of 2 km with the place in the middle
  // rgba is a 256 x 256 cut of a rain rate picture (1 km a pixel) centred on the place. Each square keeps its heaviest colour, 0 to 15.
  const rateKeys = new Map(RATE_COLOURS.map((c, i) => [c[0] << 16 | c[1] << 8 | c[2], i + 1]));
  function rainMap(rgba) {
    const out = new Uint8Array(CELLS * CELLS);
    for (let i = 0, n = 4 * CELLS * CELLS; i < n; i++) {
      if (rgba[i * 4 + 3] < 9) continue;
      const v = rateKeys.get(rgba[i * 4] << 16 | rgba[i * 4 + 1] << 8 | rgba[i * 4 + 2]) || 0, k = (i / (4 * CELLS) | 0) * CELLS + ((i % (2 * CELLS)) >> 1);
      if (v > out[k]) out[k] = v;
    }
    return out;
  }
  // How the rain moved between two maps: the shift that lines them up best, in squares, and how well it does (0 to 1)
  function motion(a, b, most) {
    const wet = []; let aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { if (a[i] > 1) { wet.push(i); aa += a[i] * a[i]; } if (b[i] > 1) bb += b[i] * b[i]; }
    if (wet.length < 12 || !bb) return null;
    let best = null;
    for (let dy = -most; dy <= most; dy++) for (let dx = -most; dx <= most; dx++) {
      if (dx * dx + dy * dy > most * most) continue;
      let sum = 0;
      for (const i of wet) { const x = i % CELLS + dx, y = (i / CELLS | 0) + dy; if (x >= 0 && y >= 0 && x < CELLS && y < CELLS) { const v = b[y * CELLS + x]; if (v > 1) sum += a[i] * v; } }
      const fit = sum / Math.sqrt(aa * bb) - 0.001 * Math.hypot(dx, dy); if (!best || fit > best.fit) best = { dx, dy, fit };
    }
    return best;
  }
  // frames = [{t, map}], oldest first. Carries the latest rain along its recent path and says when it reaches the place.
  // Returns null if the path can't be read, otherwise {t, at, heavy, speed}; at is null if nothing arrives within the hour.
  function arrival(frames, ahead = 60) {
    const z = frames[frames.length - 1], a = frames[0]; if (!z || z.t - a.t < 14 * 60e3) return null;
    const mins = (z.t - a.t) / 60e3, m = motion(a.map, z.map, Math.min(40, Math.ceil(mins * 0.9))), any = z.map.some(v => v > 1);
    if (!any) return { t: z.t, at: null, heavy: false, speed: 0, dry: true };
    if (!m || m.fit < 0.35) return null;
    const mid = CELLS / 2, speed = Math.hypot(m.dx, m.dy) * 2 / mins * 60, next = []; let at = null, heavy = false;
    for (let k = 0; k <= ahead; k += 5) {
      const cx = mid - m.dx * k / mins, cy = mid - m.dy * k / mins, r = 1 + 0.08 * Math.hypot(cx - mid, cy - mid); let n = 0, wet = 0, top = 0, mm = 0;
      for (let y = Math.ceil(cy - r); y <= cy + r; y++) for (let x = Math.ceil(cx - r); x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= CELLS || y >= CELLS || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
        const v = z.map[y * CELLS + x]; n++; mm += v ? RATES[v - 1] : 0; if (v > 1) wet++; if (v > top) top = v;
      }
      if (k < 60) next.push({ a: z.t + k * 60e3, b: z.t + (k + 5) * 60e3, mm: n ? mm / n / 12 : 0 });
      if (n && wet / n >= 0.4) { if (at === null) at = z.t + k * 60e3; if (z.t + k * 60e3 - at <= 20 * 60e3 && top >= 9) heavy = true; }
    }
    return { t: z.t, at, heavy, speed, dry: false, next };
  }

  // ---- storms and bad weather in the forecasts ----
  // Each source becomes {name, hours: [{a, b, mm, storm, gust}]}, gust in km/h or null. A model counts as stormy where it gives
  // a thunderstorm code, or real rain (1.5 mm an hour) falling through air primed for storms (CAPE of 800 or more).
  function parseStorms(json, ids) {
    const h = json.hourly || {}, T = h.time || [];
    return ids.map(id => {
      const single = ids.length === 1, at = (k, i) => num((col(h, k, id, single) || [])[i]);
      return { name: (MODELS.find(m => m[0] === id) || [])[1] || id, hours: T.map((t, i) => {
        const mm = at('precipitation', i), code = at('weather_code', i), cape = at('cape', i); // rain is for the hour before the stamp
        return mm === null && code === null ? null : { a: t * 1000 - H, b: t * 1000, mm: mm || 0, storm: code >= 95 || cape >= 800 && mm >= 1.5, gust: at('wind_gusts_10m', i) };
      }).filter(Boolean) };
    }).filter(s => s.hours.length);
  }
  function metStorms(json) {
    let end = 0; const hours = [];
    for (const x of ((json.properties || {}).timeseries) || []) {
      const a = Date.parse(x.time), d = x.data || {}, n = d.next_1_hours ? 1 : 6, q = d['next_' + n + '_hours']; if (!q || a < end) continue;
      end = a + n * H; hours.push({ a, b: end, mm: (num((q.details || {}).precipitation_amount) || 0) / n, storm: /thunder/.test((q.summary || {}).symbol_code || ''), gust: null });
    }
    return { name: 'MET Norway (Yr)', hours };
  }
  const BAD_RAIN = 4, BAD_GUST = 60; // mm in an hour, km/h
  // First hour where at least a quarter of the sources agree. sure means at least half do, and more than one.
  function firstHour(storms, from, until, test) {
    for (let t = from; t < until; t = (Math.floor(t / H) + 1) * H) {
      const here = storms.map(s => s.hours.find(h => h.a <= t && h.b > t)).filter(Boolean), hit = here.filter(test);
      if (here.length && hit.length / here.length >= 0.25) return { t, sure: hit.length > 1 && hit.length / here.length >= 0.5, hit, of: here.length };
    }
    return null;
  }
  // The storm clock: first rain, first storm and first bad weather. path is what arrival() made of the radar loop, if anything.
  function stormClock(sources, storms, path, from, until) {
    const seen = path && from - path.t < 25 * 60e3 ? path : null, clear = seen && seen.at === null ? Math.max(from, seen.t + 30 * 60e3) : from; // the radar has the say on the next half hour
    const r = rainRisk(sources, clear, until), days = sources.filter(s => s.days).flatMap(s => s.days);
    let rain = r && r.could !== null ? { t: r.could, sure: r.likely === r.could, radar: false } : null;
    if (seen && seen.at !== null) rain = { t: Math.max(from, seen.at), now: seen.at <= seen.t, sure: true, radar: true };
    const storm = firstHour(storms, clear, until, h => h.storm);
    let bad = firstHour(storms, clear, until, h => h.storm || h.mm >= BAD_RAIN || h.gust >= BAD_GUST);
    if (bad) { const n = f => bad.hit.filter(f).length, k = [['a storm', n(h => h.storm)], ['heavy rain', n(h => h.mm >= BAD_RAIN)], ['strong wind', n(h => h.gust >= BAD_GUST)]].sort((x, y) => y[1] - x[1]); bad.why = k[0][0]; }
    if (seen && seen.at !== null && seen.heavy) bad = { t: Math.max(from, seen.at), sure: true, why: 'heavy rain', radar: true };
    const said = days.find(d => d.b > from && d.a < until && /storm|thunder/i.test(d.words)) || null; // the Bureau names a day, not an hour
    return { known: !!r, rain, storm, bad, said, models: storms.length, seen };
  }

  // ---- will the washing dry ----
  // Hours of air: [time, °C, humidity %, wind m/s at 10 m, sun W/m²]
  function parseAir(json) {
    const h = json.hourly || {}, at = (k, i) => num((h[k] || [])[i]);
    return (h.time || []).map((t, i) => [t * 1000, at('temperature_2m', i), at('relative_humidity_2m', i), at('wind_speed_10m', i), at('shortwave_radiation', i)]).filter(x => !x.includes(null));
  }
  // Sine of the sun's height above the horizon
  function sunHeight(t, lat, lon) {
    const q = Math.PI / 180, day = (t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / (24 * H), dec = -23.44 * q * Math.cos(2 * Math.PI * (day + 10) / 365.25), turn = ((t / H) % 24 - 12) * 15 * q + lon * q;
    return Math.sin(lat * q) * Math.sin(dec) + Math.cos(lat * q) * Math.cos(dec) * Math.cos(turn);
  }
  // The same from MET Norway, which gives cloud instead of sun
  function parseMetAir(json, lat, lon) {
    return (((json.properties || {}).timeseries) || []).map(x => {
      const d = (((x.data || {}).instant || {}).details) || {}, t = Date.parse(x.time), cloud = num(d.cloud_area_fraction);
      return [t, num(d.air_temperature), num(d.relative_humidity), num(d.wind_speed), Math.max(0, 990 * sunHeight(t, lat, lon) - 30) * (1 - 0.75 * Math.pow((cloud === null ? 50 : cloud) / 100, 3.4))];
    }).filter(x => !x.includes(null));
  }
  // Air at a time. seen is the nearest station's latest reading: the forecast is shifted to match it, fading out over 6 hours.
  function airAt(air, t, seen) {
    const raw = u => { for (let i = 1; i < air.length; i++) if (air[i][0] >= u && air[i - 1][0] <= u) { const f = (u - air[i - 1][0]) / (air[i][0] - air[i - 1][0]); return air[i].map((v, k) => air[i - 1][k] + f * (v - air[i - 1][k])); } return null; };
    const x = raw(t); if (!x) return null;
    const y = seen && t - seen.t < 6 * H ? raw(Math.max(seen.t, air[0][0])) : null, w = y ? Math.min(1, 1 - (t - seen.t) / (6 * H)) : 0;
    if (y) { x[1] += w * (seen.c - y[1]); x[2] += w * (seen.rh - y[2]); if (seen.wind !== null) x[3] += w * (seen.wind - y[3]); }
    x[2] = Math.min(100, Math.max(1, x[2])); x[3] = Math.max(0, x[3]); return x;
  }
  // Water leaving each square metre of cloth, kg an hour: the Penman equation for a wet sheet with air on both sides. It
  // assumes the line gets half the open wind and the cloth takes in 30% of the sun.
  function drying([, c, rh, wind, sun]) {
    const sat = 610.8 * Math.exp(17.27 * c / (c + 237.3)), slope = 4098 * sat / (c + 237.3) ** 2, air = 2 * (5.7 + 3.8 * Math.min(5, wind / 2));
    return (slope * 0.3 * sun + air * sat * (1 - rh / 100)) / (slope + 66) * 3600 / 2.45e6;
  }
  // Water to lose per square metre, kg. Chosen so drying times match published ones: a load of clothes takes 1 to 2 hours on
  // a sunny summer day, and towels and jeans take 2 to 3 hours then and most of the day in winter.
  const CLOTHES = 0.7, HEAVY = 1.5;
  function dryAt(air, from, water, seen, until) {
    const step = H / 6;
    for (let t = from; t < until; t += step) { const x = airAt(air, t + step / 2, seen); if (!x) return null; water -= drying(x) * step / H; if (water <= 0) return t + step; }
    return null;
  }
  // When rain could start and when it's likely, from how many sources have had 0.3 mm fall by each hour. Rain is possible once a
  // quarter of them do. It's likely once half do, or a quarter on a day the Bureau gives at least a 50% chance.
  function rainRisk(sources, from, until) {
    const use = sources.filter(s => !s.daily && s.rain.length), days = sources.filter(s => s.days).flatMap(s => s.days); let could = null, likely = null;
    const pop = t => { const d = days.find(x => x.a <= t && x.b > t); return d ? d.pop : null; }, sum = new Map();
    let any = false;
    for (let a = from, b; a < until; a = b) {
      b = (Math.floor(a / H) + 1) * H; let n = 0, wet = 0;
      for (const s of use) { const v = rainIn(s.rain, a, b); if (v === null) continue; n++; sum.set(s, (sum.get(s) || 0) + v); if (sum.get(s) >= 0.3) wet++; }
      if (!n) continue; any = true;
      if (could === null && wet / n >= 0.25) could = a;
      if (likely === null && (wet / n >= 0.5 || wet / n >= 0.25 && pop(a) >= 50)) likely = a;
    }
    return any ? { could, likely, days } : null;
  }
  // wet says it rained in the last hour. radarRain is when the radar has rain arriving, if it does.
  function washing(sources, air, from, seen, wet, radarRain) {
    const until = from + 48 * H, r = rainRisk(sources, from, until); if (!r || !air || !airAt(air, from + H / 12, seen)) return null;
    if (radarRain) { r.could = Math.max(from, radarRain); r.likely = r.could; }
    const dry = dryAt(air, from, CLOTHES, seen, until), heavy = dryAt(air, from, HEAVY, seen, until), before = t => dry !== null && (t === null || dry <= t);
    let state = before(r.could) ? 'yes' : before(r.likely) ? 'maybe' : 'no', chance = null;
    if (state === 'yes') { // the hourly sources see no rain in time, but the Bureau or the sky may disagree
      for (const d of r.days) if (d.a < dry && d.b > from && d.pop >= 50) chance = Math.max(chance, d.pop);
      if (chance || wet) state = 'maybe';
    }
    return { state, dry, heavy, could: r.could, likely: r.likely, chance, wet: !!wet, now: airAt(air, from, seen) || airAt(air, from + H / 12, seen) };
  }
  const mm = v => v === null || v === undefined ? '–' : v < 0.05 ? '0' : v < 10 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString();

  g.Core = { H, MODELS, num, km, geohash, states, rainIn, tempAt, parseStations, parseGauge, levels, radarsNear, radarsFar, pixel, readBin, readRate, meanRate, radarImages, blend, unZ, gridRain, daysMissing, spotRain, spotTemps, parseOpenMeteo, parsePrevious,
    parseBomHourly, BOM_FILES, parseBomDaily, parseMetNo, parseWttr, hourly, middle, score, rank, shape, forecast, note, prune, chanceIn, share, unpixel, gridArea, between, allBins, allRates, MIDS, STEPS, COLOURS, RATE_COLOURS, colourOf, inPicture, radarsAt, rainMap, motion, arrival, parseStorms, metStorms, stormClock, parseAir, parseMetAir, sunHeight, drying, dryAt, rainRisk, washing, rateAt, loopRain, liveExtra, radarSoon, mm };
  if (typeof module !== 'undefined') module.exports = g.Core;
})(typeof window !== 'undefined' ? window : globalThis);
