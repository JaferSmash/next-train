// Whale and weather maths, with no screens. Core.java repeats the parts the background alerts need; test/parity.js checks the two agree.
(function (G) {
  const H = 3600e3, D = 24 * H, R = Math.PI / 180, C = {};
  const lerp = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const a = t[i - 1], b = t[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return t[t.length - 1][1]; };

  // ---- local time: Queensland is UTC+10; NSW adds an hour from the first Sunday in October to the first Sunday in April ----
  const firstSun = (y, m) => { const d = new Date(Date.UTC(y, m, 1)).getUTCDay(); return Date.UTC(y, m, 1 + (7 - d) % 7, 2) - 10 * H; };
  C.offset = (t, nsw) => { if (!nsw) return 10 * H; const y = new Date(t + 10 * H).getUTCFullYear(); return t >= firstSun(y, 9) || t < firstSun(y, 3) ? 11 * H : 10 * H; };
  C.day = (t, nsw) => Math.floor((t + C.offset(t, nsw)) / D); // days since 1970, local
  C.dayStart = (d, nsw) => { const t = d * D - 10 * H; return d * D - C.offset(t - H, nsw); };

  // ---- how many whales are passing: 0 to 1, where 1 is the busiest week ----
  // Two bumps. North: peak about 4 July. South: peak about 18 September. Peaks are from published surveys; widths were set by eye
  // so the start and end match 1,050 humpbacks logged on iNaturalist between Noosa and Yamba up to 2026.
  C.NORTH = { m: 6, d: 4, before: 17, after: 21, top: 1 }; C.SOUTH = { m: 8, d: 18, before: 26, after: 19, top: .95 };
  const bump = (b, day) => { const y = new Date(day * D).getUTCFullYear(), x = day - Date.UTC(y, b.m, b.d) / D; return b.top * Math.exp(-.5 * (x / (x < 0 ? b.before : b.after)) ** 2); };
  // Days for whales to swim between Point Lookout and here, at about 135 km a day going north and 100 km going south
  C.traffic = (day, lat) => { const km = (-27.43 - lat) * 111, n = bump(C.NORTH, day + km / 135), s = bump(C.SOUTH, day - km / 100); return { n, s, all: Math.min(1, n + s) }; };
  C.SEEN = .15; C.FIRST = .04;
  // Once plenty are passing, more of them adds little: you'd see some either way
  C.chance = all => 1 - Math.exp(-3.5 * all);

  // ---- how well you can spot them ----
  C.WIND = [[7, 1], [10, .9], [13, .7], [16, .5], [20, .3], [26, .1], [34, 0]]; // knots
  C.RAIN = [[0, 1], [.2, .9], [1, .5], [3, .2]]; // mm in the hour
  C.WAVE = [[1.5, 1], [2.5, .8], [4, .5], [6, .2]]; // metres, sea and swell together
  C.SUN = [[0, .7], [10, .8], [25, 1]]; // degrees above the horizon in the east, where the glare is in your eyes
  C.sun = (t, lat, lon) => {
    const n = t / D - 10957.5, g = (357.528 + .9856003 * n) * R, l = (280.46 + .9856474 * n) * R + (1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.44 * R;
    const dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), st = ((18.697374558 + 24.06570982441908 * n) % 24) * 15 * R + lon * R, h = st - ra;
    return { alt: Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(h)) / R, east: Math.sin(h) < 0 };
  };
  C.view = (x, sun) => lerp(C.WIND, x.wind) * lerp(C.RAIN, x.rain) * (x.wave == null ? 1 : lerp(C.WAVE, x.wave)) * (sun.east ? lerp(C.SUN, sun.alt) : 1);

  C.WORDS = ['Not in season', 'Poor', 'Fair', 'Good', 'Great'];
  C.rate = (score, all) => all < C.FIRST ? 0 : score >= .68 ? 4 : score >= .45 ? 3 : score >= .2 ? 2 : 1;

  // Best 3 daylight hours at a lookout on a local day. hours: {ms at the start of the hour: {wind, rain, wave}}
  // whaleDay lets the July preview use July's whales with today's weather.
  C.dayAt = (site, day, hours, from, whaleDay) => {
    const all = C.traffic(whaleDay || day, site.lat).all, q = C.chance(all) * site.near, t0 = C.dayStart(day, site.nsw), run = [];
    for (let h = 4; h < 20; h++) {
      const t = t0 + h * H, x = hours[t], s = C.sun(t + H / 2, site.lat, site.lon);
      run.push(x && s.alt > 0 && t + H / 2 > (from || 0) ? { t, x, v: C.view(x, s) } : null);
    }
    let best = null;
    for (let i = 0; i + 3 <= run.length; i++) { const w = run.slice(i, i + 3); if (w.some(x => !x)) continue; const v = (w[0].v + w[1].v + w[2].v) / 3; if (!best || v > best.v + 1e-9) best = { v, t: w[0].t, w }; }
    if (!best) return null;
    const mean = k => best.w.reduce((s, h) => s + (h.x[k] || 0), 0) / 3, score = best.v * q;
    return { day, site: site.id, all, view: best.v, score, rating: C.rate(score, all), from: best.t, to: best.t + 3 * H, wind: mean('wind'), rain: mean('rain') * 3, wave: best.w[0].x.wave == null ? null : mean('wave') };
  };

  // ---- weather sources ----
  C.pointUrl = P => { const q = 'latitude=' + P.map(p => p[0]) + '&longitude=' + P.map(p => p[1]) + '&timeformat=unixtime&forecast_days=9&timezone=UTC'; return ['https://api.open-meteo.com/v1/forecast?' + q + '&hourly=wind_speed_10m,precipitation&wind_speed_unit=kn&cell_selection=sea', 'https://marine-api.open-meteo.com/v1/marine?' + q + '&hourly=wave_height&cell_selection=sea']; };
  C.metUrl = p => `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${p[0].toFixed(2)}&lon=${p[1].toFixed(2)}`;
  C.bomUrl = id => `https://reg.bom.gov.au/fwo/${id}.xml`;
  // Rain is stamped with the end of its hour, so it's read from the next stamp
  C.parseOpen = j => (Array.isArray(j) ? j : [j]).map(p => { const o = {}, h = p.hourly; h.time.forEach((t, i) => { if (h.wind_speed_10m[i] != null) o[t * 1000] = { wind: h.wind_speed_10m[i], rain: h.precipitation[i + 1] || 0, wave: null }; }); return o; });
  C.parseMarine = j => (Array.isArray(j) ? j : [j]).map(p => { const o = {}, h = p.hourly; h.time.forEach((t, i) => { if (h.wave_height[i] != null) o[t * 1000] = h.wave_height[i]; }); return o; });
  C.parseMet = j => {
    const s = j.properties.timeseries, o = {};
    s.forEach((a, i) => {
      const t = Date.parse(a.time), b = s[i + 1], n = b ? Math.min(6, (Date.parse(b.time) - t) / H) : 1, w = x => x.data.instant.details.wind_speed * 1.94384;
      const r1 = a.data.next_1_hours, r6 = a.data.next_6_hours, rain = r1 ? r1.details.precipitation_amount : r6 ? r6.details.precipitation_amount / 6 : 0;
      for (let k = 0; k < n; k++) o[t + k * H] = { wind: w(a) + (b ? (w(b) - w(a)) * k / n : 0), rain, wave: null };
    });
    return o;
  };

  // ---- the Bureau's coastal waters forecast, which is written in sentences ----
  const WHEN = [['before dawn', 4], ['early in the morning', 5], ['early morning', 5], ['late morning', 10], ['late in the morning', 10], ['morning', 8], ['middle of the day', 11], ['midday', 11], ['early afternoon', 13], ['early in the afternoon', 13], ['late afternoon', 16], ['late in the afternoon', 16], ['afternoon', 14], ['early evening', 18], ['late evening', 22], ['late in the evening', 22], ['evening', 19], ['night', 20]];
  const SPLIT = /[,.;]\s|\.$|\b(?:becoming|increasing|decreasing|easing|tending|turning|shifting|then|reaching)\b/;
  // Wind through the day as [[hour it starts, low, high] in knots]. Offshore-only parts are skipped: you're watching from the beach.
  C.bomWind = text => {
    const out = [];
    for (const part of text.toLowerCase().replace(/(\d)\.(\d)/g, '$1_$2').split(SPLIT)) {
      const m = part.match(/(below|about|around|up to)?\s*(\d+)(?: to (\d+))? knots/); if (!m || /offshore/.test(part)) continue;
      const a = +m[2], when = WHEN.find(w => part.includes(w[0])), last = out[out.length - 1];
      let lo = a, hi = m[3] ? +m[3] : a;
      if (m[1] === 'below') lo = 0; else if (m[1] === 'about' || m[1] === 'around') { lo = a - 2; hi = a + 2; } else if (m[1] === 'up to') lo = last ? last[1] : a - 5;
      if (!last) out.push([0, lo, hi]); // the first wind named holds from the start of the day
      else if (when && when[1] > last[0]) out.push([when[1], lo, hi]);
      else { last[1] = Math.min(last[1], lo); last[2] = Math.max(last[2], hi); }
    }
    return out;
  };
  C.bomHeight = text => {
    let top = null;
    for (const part of (text || '').toLowerCase().split(/,\s|\.\s|\.$/)) { if (/offshore/.test(part)) continue; const n = part.match(/\d+(?:\.\d+)?/g); if (n) top = Math.max(top || 0, /below/.test(part) ? n[n.length - 1] * .8 : +n[n.length - 1]); }
    return top;
  };
  // {local day: {wind, wave, text}} for one district
  C.parseBom = (xml, zone) => {
    const i = xml.indexOf(`aac="${zone}"`); if (i < 0) throw new Error('district missing');
    const a = xml.slice(i, xml.indexOf('</area>', i)), out = {}, re = /<forecast-period[^>]*start-time-local="(\d+)-(\d+)-(\d+)T[^>]*>([\s\S]*?)<\/forecast-period>/g; let m;
    while ((m = re.exec(a))) {
      const get = k => { const x = m[4].match(new RegExp(`type="${k}">([^<]*)<`)); return x ? x[1] : ''; }, winds = get('forecast_winds'); if (!winds) continue;
      const sea = C.bomHeight(get('forecast_seas')), swell = Math.max(C.bomHeight(get('forecast_swell1')) || 0, C.bomHeight(get('forecast_swell2')) || 0);
      out[Date.UTC(+m[1], m[2] - 1, +m[3]) / D] = { wind: C.bomWind(winds), wave: sea == null ? null : Math.sqrt(sea * sea + swell * swell), text: [winds, 'Seas: ' + get('forecast_seas'), get('forecast_swell1') && 'Swell: ' + get('forecast_swell1'), get('forecast_weather')].filter(Boolean).join(' ') };
    }
    if (!Object.keys(out).length) throw new Error('no forecast');
    return out;
  };
  // The Bureau comes first: hourly wind is held inside the range it gives, and its seas are used where it has them
  C.combine = (base, marine, bom, nsw) => {
    const o = {};
    for (const k in base) {
      const t = +k, x = Object.assign({}, base[k]), d = C.day(t, nsw), b = bom && bom[d];
      if (marine && marine[t] != null) x.wave = marine[t];
      if (b) { const h = (t - C.dayStart(d, nsw)) / H; let s = null; for (const w of b.wind) if (h >= w[0]) s = w; if (s) x.wind = Math.min(s[2], Math.max(s[1], x.wind)); if (b.wave != null) x.wave = b.wave; }
      o[t] = x;
    }
    return o;
  };

  C.km = (a, b, c, d) => { const x = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

  // ---- season dates ----
  C.season = (day, lat) => { // the season in progress or the next one
    let y = new Date(day * D).getUTCFullYear(); const find = (y, lim) => { let a = null, b = null; for (let d = Date.UTC(y, 3, 1) / D; d < Date.UTC(y, 11, 31) / D; d++) if (C.traffic(d, lat).all >= lim) { if (a == null) a = d; b = d; } return [a, b]; };
    if (day > find(y, C.FIRST)[1]) y++;
    const f = find(y, C.FIRST), g = find(y, C.SEEN), off = (-27.43 - lat) * 111, peak = (b, k) => Date.UTC(y, b.m, b.d) / D + k;
    return { year: y, first: f[0], last: f[1], start: g[0], end: g[1], north: peak(C.NORTH, -off / 135), south: peak(C.SOUTH, off / 100) };
  };

  // ---- sightings people log on iNaturalist ----
  C.BOX = { s: -29.75, n: -26.2, w: 152.9, e: 154.6 };
  C.sightUrl = n => `https://api.inaturalist.org/v1/observations?taxon_id=41566&swlat=${C.BOX.s}&swlng=${C.BOX.w}&nelat=${C.BOX.n}&nelng=${C.BOX.e}&order_by=observed_on&order=desc&per_page=${n}`;
  C.parseSights = j => j.results.filter(r => r.location && r.observed_on).map(r => { const [lat, lon] = r.location.split(',').map(Number), m = r.time_observed_at ? Date.parse(r.time_observed_at) : null; return { id: r.id, lat, lon, day: Date.parse(r.observed_on + 'T00:00:00Z') / D, t: m || null, place: r.place_guess || '', vague: !!r.obscured || r.public_positional_accuracy > 20000, url: 'https://www.inaturalist.org/observations/' + r.id }; });

  Object.assign(G, C);
})(typeof window !== 'undefined' ? (window.C = {}) : module.exports);
