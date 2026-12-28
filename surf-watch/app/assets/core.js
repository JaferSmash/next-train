// Surf Watch: all the wave, wind, tide and UV maths, with no screen code, so it can be tested in Node.
(function (g) {
  const H = 3600e3, R = Math.PI / 180;
  const num = v => (v === null || v === undefined || v === '' || v === '-' || !isFinite(v)) ? null : +v;
  function km(a, b, c, d) {
    const x = Math.sin((c - a) * R / 2), y = Math.sin((d - b) * R / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * R) * Math.cos(c * R) * y * y));
  }
  const gap = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180); // degrees between two directions
  const compass = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((d % 360) + 360) % 360 / 45) % 8];

  // ---- drive times ----
  // Used when the driving service doesn't answer: straight-line distance turned into minutes, fitted by eye to a few known drives.
  const roughDrive = d => Math.round(8 + d * 0.85);
  function parseDrive(j, n) { // minutes to each beach, in the order asked
    const row = j.durations && j.durations[0];
    if (j.code !== 'Ok' || !row || row.length !== n + 1) throw new Error('no drive times');
    return row.slice(1).map(s => num(s) === null ? null : Math.round(s / 60));
  }

  // ---- waves ----
  const WAVES = ['wave_height', 'wave_period', 'wave_direction', 'swell_wave_height', 'swell_wave_period', 'swell_wave_direction', 'secondary_swell_wave_height', 'secondary_swell_wave_period',
    'secondary_swell_wave_direction', 'wind_wave_height', 'wind_wave_period', 'wind_wave_direction'];
  // One row an hour: [time, swell parts, wind waves], each part [height m, period s, direction it comes from]
  function parseWaves(j) {
    const h = j.hourly, part = (k, i) => { const p = ['height', 'period', 'direction'].map(x => num(h[k + '_' + x][i])); return p.every(v => v !== null) ? p : null; };
    return h.time.map((t, i) => {
      const total = part('wave', i), s = [part('swell_wave', i), part('secondary_swell_wave', i)].filter(p => p && p[0] >= 0.05), w = part('wind_wave', i);
      return total && { t: t * 1000, total, swell: s.length ? s : w ? [] : [total], chop: w && w[0] >= 0.05 ? w : null };
    }).filter(Boolean);
  }
  const nearest = (rows, t) => { const r = (rows || []).reduce((a, b) => !a || Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, null); return r && Math.abs(r.t - t) <= 1.5 * H ? r : null; };
  // How much of a wave from one direction reaches a beach. Inside its open side it depends on how squarely the wave arrives.
  // Outside, waves still bend around the headland, long ones more, but lose height quickly.
  function reach(b, dir, period) {
    const wide = ((b.to - b.from) % 360 + 360) % 360, into = ((dir - b.from) % 360 + 360) % 360, sq = d => Math.max(0.35, Math.sqrt(Math.max(0, Math.cos(gap(d, b.face) * R))));
    if (into <= wide) return sq(dir);
    const a = gap(dir, b.from), c = gap(dir, b.to);
    return Math.max(0.1, sq(a < c ? b.from : b.to) * Math.exp(-Math.min(a, c) * 9 / (30 * Math.max(4, period))));
  }
  // Breaking waves at the beach. fix scales the forecast to what the nearest wave buoy measures.
  function surf(b, row, wind, fix) {
    if (!row) return null;
    const parts = (b.kind === 'bay' ? [] : row.swell).concat(row.chop ? [row.chop] : []);
    let e = 0, et = 0;
    for (const [h, p, d] of parts) { const x = (h * (fix || 1) * reach(b, d, p)) ** 2; e += x; et += x * p; }
    // Komar and Gaunt (1973): height of the bigger breaking waves from height and period offshore
    const high = e ? 0.39 * 9.81 ** 0.2 * (et / e * e) ** 0.4 : 0;
    const lo = Math.round(high * 6) / 10, hi = Math.round(high * 10) / 10;
    const size = hi < 0.3 ? 'Flat' : hi < 1 ? 'Small' : hi < 1.6 ? 'Medium' : hi < 2.5 ? 'Big' : 'Very big';
    let state = null;
    if (wind) {
      const off = gap(wind.dir, b.face), v = wind.speed;
      state = off > 120 ? (v < 30 ? 'clean' : v < 45 ? 'bumpy' : 'choppy') : off > 60 ? (v < 12 ? 'clean' : v < 20 ? 'bumpy' : v < 35 ? 'choppy' : 'messy') : v < 8 ? 'clean' : v < 15 ? 'bumpy' : v < 25 ? 'choppy' : 'messy';
    }
    const good = { clean: 1, bumpy: 0.75, choppy: 0.45, messy: 0.25 }[state] || 0.5;
    return { lo, hi, size, state, score: (hi < 0.3 ? 0 : hi <= 2 ? hi : Math.max(0.2, 4 - hi)) * good };
  }
  // The swell offshore: its parts added together, with the period and direction of the strongest
  function swell(row, fix) {
    if (!row || !row.swell.length) return null;
    const top = row.swell.reduce((a, b) => b[0] * b[0] * b[1] > a[0] * a[0] * a[1] ? b : a);
    return { h: Math.sqrt(row.swell.reduce((s, p) => s + p[0] * p[0], 0)) * (fix || 1), period: top[1], dir: top[2] };
  }
  // Queensland Government wave buoys: the latest reading at each one
  function parseBuoys(csv, now) {
    const L = csv.split(/\r?\n/).map(l => l.split(',').map(c => c.trim().replace(/^"|"$/g, ''))), at = L.findIndex(l => l.includes('Site') && (l.includes('Hs') || l.includes('Hsig')));
    if (at < 0) return [];
    const c = k => L[at].indexOf(k), best = {}, height = c('Hs') < 0 ? c('Hsig') : c('Hs'); // the file has used both names
    for (const l of L.slice(at + 1)) {
      const t = num(l[c('Seconds')]), h = num(l[height]), lat = num(l[c('Latitude')]), lon = num(l[c('Longitude')]), n = l[c('Site')];
      if (!n || t === null || h === null || h <= 0 || h > 25 || lat === null || lon === null || now - t * 1000 > 4 * H || t * 1000 > now + H) continue;
      const v = k => { const x = c(k) < 0 ? null : num(l[c(k)]); return x === null || x < 0 ? null : x; };
      if (!best[n] || t * 1000 > best[n].t) best[n] = { name: n.replace(/ (Mk|TriAxys)\b.*/, ''), t: t * 1000, h, lat, lon, period: v('Tp'), dir: v('Direction'), sea: v('SST') };
    }
    return Object.values(best);
  }
  // How far to move the wave forecast towards the buoy. Fades out over a day, because a reading now says little about tomorrow.
  const buoyFix = (b, t, now) => !b || !b.model ? 1 : 1 + (Math.min(1.6, Math.max(0.6, b.h / b.model)) - 1) * Math.max(0, 1 - Math.max(0, t - now) / (24 * H));

  // ---- wind, km/h and the direction it comes from ----
  const parseWindOM = j => j.hourly.time.map((t, i) => ({ t: t * 1000, speed: num(j.hourly.wind_speed_10m[i]), dir: num(j.hourly.wind_direction_10m[i]), gust: num(j.hourly.wind_gusts_10m[i]) })).filter(w => w.speed !== null && w.dir !== null);
  const parseWindMet = j => j.properties.timeseries.map(x => { const d = x.data.instant.details; return { t: Date.parse(x.time), speed: num(d.wind_speed) * 3.6, dir: num(d.wind_from_direction), gust: null }; }).filter(w => w.dir !== null);
  const vec = (s, d) => [s * Math.sin(d * R), s * Math.cos(d * R)], unvec = ([x, y]) => ({ speed: Math.hypot(x, y), dir: (Math.atan2(x, y) / R + 360) % 360 });
  function forecastWind(rows, t) {
    for (let i = 0; i < (rows || []).length; i++) {
      const b = rows[i], a = rows[i - 1];
      if (b.t < t) continue;
      if (b.t - t < 60e3 || !a || b.t - a.t > 6.5 * H) return b.t - t <= 1.5 * H ? { speed: b.speed, dir: b.dir, gust: b.gust } : null;
      const f = (t - a.t) / (b.t - a.t), p = vec(a.speed, a.dir), q = vec(b.speed, b.dir), v = unvec([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      return { dir: v.dir, speed: a.speed + (b.speed - a.speed) * f, gust: a.gust === null || b.gust === null ? null : a.gust + (b.gust - a.gust) * f };
    }
    return null;
  }
  // Starts from the Bureau station's reading and eases into the forecast over 6 hours. A station further away counts for less.
  function windAt(rows, obs, away, t, now) {
    const f = forecastWind(rows, t), fresh = obs && now - obs.t < 2 * H;
    if (!fresh) return f;
    const w = Math.max(0, 1 - Math.max(0, t - now) / (6 * H)) * (away <= 10 ? 1 : Math.max(0, 1 - (away - 10) / 40));
    if (!f) return t - now < H ? { speed: obs.speed, dir: obs.dir === null ? 0 : obs.dir, gust: obs.gust, measured: true } : null;
    const o = vec(obs.speed, obs.dir === null ? f.dir : obs.dir), m = vec(f.speed, f.dir), v = unvec([m[0] + (o[0] - m[0]) * w, m[1] + (o[1] - m[1]) * w]);
    return { dir: v.dir, speed: f.speed + (obs.speed - f.speed) * w, gust: f.gust === null ? (w > 0.5 ? obs.gust : null) : f.gust + ((obs.gust === null ? f.gust : obs.gust) - f.gust) * w, measured: w > 0.5 };
  }
  const windWord = v => v < 10 ? 'Calm' : v < 18 ? 'Light' : v < 25 ? 'Breezy' : v < 38 ? 'Windy' : 'Very windy';
  // Latest wind at Bureau stations, from the state's observations file
  function parseStations(xml) {
    const out = {};
    for (const [, head, body] of xml.matchAll(/<station\s([^>]*)>([\s\S]*?)<\/station>/g)) {
      const at = k => (head.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"')) || [])[1], el = k => num((body.match(new RegExp('type="' + k + '"[^>]*>([^<]*)<')) || [])[1]);
      const t = Date.parse((body.match(/<period[^>]*time-utc="([^"]*)"/) || [])[1]), speed = el('wind_spd_kmh');
      if (at('wmo-id') && isFinite(t) && speed !== null) out[at('wmo-id')] = { name: at('description') || at('stn-name'), lat: +at('lat'), lon: +at('lon'), t, speed, dir: speed ? el('wind_dir_deg') : null, gust: el('gust_kmh') };
    }
    return out;
  }

  // ---- tides: highs and lows as {t, h, high} ----
  function parseTides(html) {
    const out = [], re = /data-time-utc="([^"]*)"[^>]*class="[^"]*(high|low)-tide"[\s\S]*?class="height[^"]*">\s*(-?[\d.]+)/g; let m;
    while ((m = re.exec(html))) { const t = Date.parse(m[1]); if (isFinite(t)) out.push({ t, h: +m[3], high: m[2] === 'high' }); }
    return out.sort((a, b) => a.t - b.t);
  }
  function tideAt(L, t) {
    for (let i = 1; i < (L || []).length; i++) {
      const a = L[i - 1], b = L[i];
      if (a.t <= t && t < b.t && b.t - a.t < 14 * H) return { h: a.h + (b.h - a.h) * (1 - Math.cos(Math.PI * (t - a.t) / (b.t - a.t))) / 2, rising: b.h > a.h, next: b, last: a };
    }
    return null;
  }

  // ---- rain and how clean the water is likely to be ----
  const stamp = s => Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
  // A Bureau gauge gives a running total that restarts after 9 am local time. Turned into wet spells [from, to, mm], and the time it covers.
  function parseGauge(j) {
    const rows = ((j.observations || {}).data || []).filter(r => r.aifstime_utc && (r.aifstime_local || r.local_date_time_full)).map(r => ({ t: stamp(r.aifstime_utc), local: stamp(r.aifstime_local || r.local_date_time_full), c: num(r.rain_trace), name: r.name })).filter(r => r.c !== null).sort((a, b) => a.t - b.t);
    if (rows.length < 20) return null;
    const day = r => Math.floor((r.local - 9 * H - 1) / (24 * H)), wet = [];
    for (let i = 1; i < rows.length; i++) { const p = rows[i - 1], r = rows[i], mm = day(r) === day(p) ? r.c - p.c : r.c; if (mm > 0) wet.push([p.t, r.t, Math.round(mm * 10) / 10]); }
    return { name: rows[0].name, from: rows[0].t, to: rows[rows.length - 1].t, wet };
  }
  // Hourly forecast rain as [from, to, mm]
  const parseRainOM = j => (j.hourly.precipitation || []).map((v, i) => [j.hourly.time[i] * 1000 - H, j.hourly.time[i] * 1000, num(v)]).filter(r => r[2] !== null);
  const parseRainMet = j => j.properties.timeseries.map(x => { const t = Date.parse(x.time), a = x.data.next_1_hours, b = x.data.next_6_hours; return a ? [t, t + H, num(a.details.precipitation_amount)] : b ? [t, t + 6 * H, num(b.details.precipitation_amount)] : null; }).filter(r => r && r[2] !== null);
  const sum = (L, a, b) => L.reduce((s, [p, q, mm]) => s + mm * Math.max(0, Math.min(b, q) - Math.max(a, p)) / (q - p), 0), covers = (L, a, b) => L.reduce((s, [p, q]) => s + Math.max(0, Math.min(b, q) - Math.max(a, p)), 0);
  // Rain between two times: measured as far as the gauge goes, forecast for the rest. Null when too much of the time is unknown.
  function rainBetween(gauge, model, a, b) {
    model = model || [];
    const g0 = gauge ? Math.max(a, gauge.from) : b, g1 = gauge ? Math.min(b, gauge.to) : b, some = gauge && g1 > g0;
    if (!some) return covers(model, a, b) >= 0.8 * (b - a) ? sum(model, a, b) : null;
    const known = g1 - g0 + covers(model, a, g0) + covers(model, g1, b);
    return known >= 0.8 * (b - a) ? sum(gauge.wet, g0, g1) + sum(model, a, g0) + sum(model, g1, b) : null;
  }
  // 0 likely clean, 1 could be dirty, 2 likely dirty. Rain washes stormwater and sewage into the sea. Ocean beaches flush in about a day, bays and creeks in about three.
  function water(b, day, three, nsw) {
    let level = null, by = 'rain';
    if (day !== null && three !== null) level = b.kind === 'bay' ? (three >= 20 ? 2 : three >= 8 ? 1 : 0) : day >= (b.river ? 20 : 25) ? 2 : day >= 10 || three >= (b.river ? 25 : 60) ? 1 : 0;
    if (nsw && nsw.level !== null) { level = nsw.level; by = 'nsw'; }
    if (nsw && nsw.failed && level !== 2) { level = 1; by = 'test'; }
    return level === null ? null : { level, by, day, three };
  }
  // NSW Beachwatch: today's pollution forecast and the latest lab test at each swim site
  function parseBeachwatch(j) {
    return (j.features || []).map(f => {
      const p = f.properties || {}, c = (f.geometry || {}).coordinates || [], w = String(p.pollutionForecast || '').toLowerCase();
      return { name: p.siteName, lat: num(c[1]), lon: num(c[0]), level: /unlikely/.test(w) ? 0 : /possible/.test(w) ? 1 : /likely/.test(w) ? 2 : null, at: Date.parse(p.pollutionForecastTimeStamp) || 0, result: p.latestResult || '', stars: num(p.latestResultRating), tested: Date.parse(p.latestResultObservationDate) || 0 };
    }).filter(s => s.name && s.lat !== null && s.lon !== null);
  }

  // ---- UV: the Bureau's forecast maximum for the day, spread over it by the height of the sun. Clear sky, so cloud can only lower it. ----
  function sun(t, lat, lon) { // sine of the sun's height
    const d = t / 864e5 + 2440587.5 - 2451545, M = (357.529 + 0.98560028 * d) * R, q = 280.459 + 0.98564736 * d, L = (q + 1.915 * Math.sin(M) + 0.02 * Math.sin(2 * M)) * R, e = 23.439 * R;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), ha = (18.697374558 + 24.06570982441908 * d) * 15 * R + lon * R - ra;
    return Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(ha);
  }
  const clear = s => s <= 0 ? 0 : 14 * s ** 2.42; // Madronich (2007), with the ozone usual here in summer
  function uvAt(t, lat, lon, max) {
    if (!max) return clear(sun(t, lat, lon));
    const noon = Math.floor((t / H + lon / 15) / 24) * 24 * H + (12 - lon / 15) * H; let top = 0;
    for (let k = -4; k <= 4; k++) top = Math.max(top, clear(sun(noon + k * H / 4, lat, lon)));
    return clear(sun(t, lat, lon)) / top * max;
  }
  const uvWord = v => { v = Math.round(v); return v < 3 ? 'Low' : v < 6 ? 'Moderate' : v < 8 ? 'High' : v < 11 ? 'Very high' : 'Extreme'; };
  const areas = (xml, aac) => { const i = xml.indexOf('<area aac="' + aac + '"'); return i < 0 ? [] : [...xml.slice(i, xml.indexOf('</area>', i)).matchAll(/<forecast-period ([^>]*)>([\s\S]*?)<\/forecast-period>/g)].map(([, h, b]) => ({ from: Date.parse((h.match(/start-time-utc="([^"]*)"/) || [])[1]), to: Date.parse((h.match(/end-time-utc="([^"]*)"/) || [])[1]), text: k => ((b.match(new RegExp('type="' + k + '"[^>]*>([^<]*)<')) || [])[1] || '').trim() })); };
  function parseUv(xml, aac) {
    return areas(xml, aac).map(p => { const s = p.text('uv_alert'), m = s.match(/reach (\d+)/), w = s.match(/(\d+:\d+ ?[ap]m) to +(\d+:\d+ ?[ap]m)/); return m && { from: p.from, to: p.to, max: +m[1], start: w && w[1], end: w && w[2] }; }).filter(Boolean);
  }
  const parseCoast = (xml, aac) => areas(xml, aac).map(p => ({ from: p.from, to: p.to, winds: p.text('forecast_winds'), seas: p.text('forecast_seas'), swell: [p.text('forecast_swell1'), p.text('forecast_swell2')].filter(Boolean).join(' Second swell: '), weather: p.text('forecast_weather') }));
  // Hazardous surf warnings current in a state
  const surfWarnings = xml => [...xml.matchAll(/<item>[\s\S]*?<title>([^<]*)<\/title>/g)].map(m => m[1].replace(/^\s*\d+\/\d+:\d+ \w+ /, '').trim()).filter(t => /surf/i.test(t) && !/cancel/i.test(t));

  const api = { H, km, gap, compass, roughDrive, parseDrive, WAVES, parseWaves, nearest, reach, surf, swell, parseBuoys, buoyFix, parseWindOM, parseWindMet, forecastWind, windAt, windWord, parseStations, parseTides, tideAt, parseGauge, parseRainOM, parseRainMet, rainBetween, water, parseBeachwatch, sun, uvAt, uvWord, parseUv, parseCoast, surfWarnings };
  if (typeof module !== 'undefined') module.exports = api; else g.Core = api;
})(typeof window !== 'undefined' ? window : this);
