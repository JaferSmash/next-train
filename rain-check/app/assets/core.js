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
      t: stamp(r.aifstime_utc), local: stamp(r.aifstime_local || r.local_date_time_full), c: num(r.rain_trace), temp: num(r.air_temp), feels: num(r.apparent_t)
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
    return { rain, temps, feels: last ? last.feels : null, last: rows.length ? rows[rows.length - 1].t : 0, lastRain: p ? p.t : 0 };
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
    return { id: 'bom', name: 'Bureau of Meteorology', note: 'Official Australian forecast', rain, temps, chance };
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
  const rank = list => list.slice().sort((x, y) => (y.acc ? y.acc.exact : -1) - (x.acc ? x.acc.exact : -1));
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
  const mm = v => v === null || v === undefined ? '–' : v < 0.05 ? '0' : v < 10 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString();

  g.Core = { H, MODELS, num, km, geohash, states, rainIn, tempAt, parseStations, parseGauge, parseOpenMeteo, parsePrevious,
    parseBomHourly, parseMetNo, parseWttr, hourly, middle, score, rank, note, prune, chanceIn, mm };
  if (typeof module !== 'undefined') module.exports = g.Core;
})(typeof window !== 'undefined' ? window : globalThis);
