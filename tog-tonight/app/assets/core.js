// Tog Tonight: all the weather and clothing maths, with no screen code, so it can be tested in Node.
(function (g) {
  const H = 3600e3;
  const num = v => (v === null || v === undefined || v === '' || v === '-' || !isFinite(v)) ? null : +v;

  // ---- places ----
  function km(a, b, c, d) {
    const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
  }
  // Rough state boxes that overlap at the borders, so a station just over the border still counts.
  const STATES = [['Q', -29.7, -9, 137.5, 154.5], ['N', -38, -27.7, 140.5, 160], ['V', -39.7, -33.5, 140.5, 150.5],
    ['S', -38.5, -25.5, 128.5, 141.5], ['W', -36, -12, 112, 129.5], ['D', -26.5, -9, 128.5, 138.5], ['T', -44.5, -39, 143, 149]];
  const states = (lat, lon) => STATES.filter(s => lat >= s[1] && lat <= s[2] && lon >= s[3] && lon <= s[4]).map(s => s[0]);

  // ---- temperature series are [[time, °C]] in time order ----
  // The value at a time, drawn straight between neighbours no more than 3 hours apart. Null outside the data.
  function at(s, t) {
    if (!s) return null;
    for (let i = 0; i < s.length; i++) {
      if (s[i][0] === t) return s[i][1];
      if (s[i][0] > t) return i && s[i][0] - s[i - 1][0] <= 3 * H ? s[i - 1][1] + (s[i][1] - s[i - 1][1]) * (t - s[i - 1][0]) / (s[i][0] - s[i - 1][0]) : null;
    }
    return null;
  }

  // ---- services ----
  function parseStations(xml, state) {
    const out = [], re = /<station\s([^>]*)>/g; let m;
    while ((m = re.exec(xml))) {
      const a = {}; m[1].replace(/([\w-]+)="([^"]*)"/g, (_, k, v) => { a[k] = v; });
      const lat = num(a.lat), lon = num(a.lon);
      if (a['wmo-id'] && lat !== null && lon !== null) out.push({ wmo: a['wmo-id'], name: a.description || a['stn-name'], lat, lon, state });
    }
    return out;
  }
  const stamp = s => Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
  const parseReadings = json => ((json.observations || {}).data || []).map(r => [stamp(r.aifstime_utc), num(r.air_temp)]).filter(r => r[1] !== null).sort((x, y) => x[0] - y[0]);
  const parseOpenMeteo = j => j.hourly.time.map((t, i) => [t * 1000, num(j.hourly.temperature_2m[i])]).filter(v => v[1] !== null);
  const parseMetNo = j => (((j.properties || {}).timeseries) || []).map(x => [Date.parse(x.time), num(((x.data.instant || {}).details || {}).air_temperature)]).filter(v => v[1] !== null);
  // The Bureau's daily town forecast: the low (about 5 am) and high (about 2 pm) of each day
  const BOM_FILES = { Q: 'IDQ11295', N: 'IDN11060', V: 'IDV10753', S: 'IDS10044', W: 'IDW14199', T: 'IDT16710', D: 'IDD10207' };
  function parseBomDaily(xml, code) {
    const i = xml.indexOf('<area aac="' + code + '"'); if (i < 0) return [];
    const area = xml.slice(i, xml.indexOf('</area>', i)), out = [];
    for (const [, head, body] of area.matchAll(/<forecast-period ([^>]*)>([\s\S]*?)<\/forecast-period>/g)) {
      const end = Date.parse((head.match(/end-time-utc="([^"]*)"/) || [])[1]), el = k => num((body.match(new RegExp('type="' + k + '"[^>]*>([^<]*)<')) || [])[1]);
      if (isFinite(end)) out.push({ day: end - 24 * H, low: el('air_temperature_minimum'), high: el('air_temperature_maximum') });
    }
    return out;
  }

  // ---- outside temperature at the spot ----
  // Station readings, each shifted by the difference the weather model gives between that station and the spot, closer ones counting for more.
  function spotReadings(stations, model) {
    if (!stations.length) return [];
    return stations[0].temps.map(([t]) => {
      let s = 0, w = 0;
      stations.forEach((x, i) => {
        const v = at(x.temps, t); if (v === null) return;
        const a = model ? at(model.spot, t) : null, b = model ? at(model.stations[i], t) : null, k = 1 / Math.max(1, x.km) ** 2;
        s += k * (a !== null && b !== null ? v + a - b : v); w += k;
      });
      return [t, w ? s / w : null];
    }).filter(x => x[1] !== null);
  }
  // With no hourly forecast: a smooth curve through the Bureau's lows and highs
  function curve(days) {
    const p = [], out = [];
    for (const d of days) { if (d.low !== null) p.push([d.day + 5 * H, d.low]); if (d.high !== null) p.push([d.day + 14 * H, d.high]); }
    for (let k = 1; k < p.length; k++) if (p[k][0] - p[k - 1][0] <= 16 * H) for (let t = p[k - 1][0]; t < p[k][0]; t += H)
      out.push([t, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * (1 - Math.cos(Math.PI * (t - p[k - 1][0]) / (p[k][0] - p[k - 1][0]))) / 2]);
    return out;
  }
  // Hourly outside temperature from readings (past) and forecast (future). The hourly forecast is moved to start from the latest
  // reading and to reach the Bureau's own forecast low, so the local source decides how cold it gets.
  // d: {readings, model:{spot, town}, metno, days, townKm}
  function outside(d, now) {
    const read = d.readings || [], last = read[read.length - 1], days = d.days || [];
    const om = d.model && d.model.spot && d.model.spot.length ? d.model.spot : null;
    const shape = om || (d.metno && d.metno.length ? d.metno : null) || curve(days);
    const low = days.map(x => ({ t: x.day + 5 * H, v: x.low })).find(x => x.v !== null && x.t > now);
    const fix = []; // corrections: [time, °C to add]
    if (last && now - last[0] < 3 * H) { const s = at(shape, Math.max(last[0], shape.length ? shape[0][0] : 0)); if (s !== null) fix.push([last[0], last[1] - s]); }
    if (low && (om ? d.model.town : d.townKm <= 25)) {
      const s = (om ? d.model.town : shape).filter(x => Math.abs(x[0] - low.t) <= 4 * H).map(x => x[1]);
      if (s.length) fix.push([low.t, low.v - Math.min(...s)]);
    }
    const add = t => !fix.length ? 0 : t <= fix[0][0] ? fix[0][1] : t >= fix[fix.length - 1][0] ? fix[fix.length - 1][1] : at2(fix, t);
    const at2 = ([a, b], t) => a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
    const out = [];
    for (let t = Math.floor(now / H) * H - 50 * H; t <= now + 40 * H; t += H) {
      let v = t <= now ? at(read, t) : null;
      if (v === null) { v = at(shape, t); if (v !== null && t > (last ? last[0] : now)) v += add(t); }
      if (v !== null) out.push([t, v]);
    }
    return out;
  }

  // ---- the room ----
  // A year of measurements in 77 Brisbane houses (Asumadu-Sakyi et al., 2019, eprints.qut.edu.au/127450): the middle indoor temperature was
  // 26.6° in summer when it was 25.9° outside and 19.8° in winter when it was 17.0° outside, and indoors moved 0.41° for each
  // degree outside. Here the level follows the last 24 hours outside, and the swing around it follows an hour behind.
  function roomGuess(out, t) {
    let s = 0, n = 0;
    for (let k = 0; k < 24; k++) { const v = at(out, t - k * H); if (v !== null) { s += v; n++; } }
    const o = at(out, t - H); if (n < 18 || o === null) return null;
    const m = s / n; return 19.8 + (m - 17) * (26.6 - 19.8) / (25.9 - 17) + 0.41 * (o - m);
  }
  // How far this room runs from the guess. A reading in the last 12 hours counts alone, otherwise the average of the last 5 in 30 days.
  function roomShift(readings, now) {
    const r = readings.filter(x => x.t <= now && now - x.t < 30 * 24 * H).sort((a, b) => b.t - a.t);
    if (!r.length) return { by: 0, n: 0 };
    if (now - r[0].t < 12 * H) return { by: r[0].err, n: 1, fresh: true };
    const l = r.slice(0, 5); return { by: l.reduce((s, x) => s + x.err, 0) / l.length, n: l.length };
  }

  // ---- what to wear ----
  // Warmest first. "from" is the lowest whole-degree room temperature for the row. Every option in a row suits that room, the first one
  // leading the screen: {look, tog (sleep suit or sleeping bag), name, more}. Sources are in the README. Options with no tog are this app's
  // own reading of "dress your baby as you would dress yourself". "ages" limits an option to some of AGES, and "who" says so while no age is set.
  const OVER = ' tog sleep suit or bag', WEAR = [
    { from: 27, options: [
      { look: 'nappy', name: 'Just a nappy' },
      { look: 'undies', name: 'Undies', ages: [2, 3], who: 'For a toddler.' },
      { look: 'wrap', name: 'Nappy under a light muslin wrap', ages: [0], who: 'Under 3 months.' },
      { look: 'suit', tog: '0.2', name: 'Nappy and a 0.2' + OVER, more: 'The warmest choice, so only if they need one to settle. Check them more often.' }] },
    { from: 24, options: [
      { look: 'short', name: 'Short pyjamas' },
      { look: 'singlet', name: 'Nappy and singlet' },
      { look: 'wrap', name: 'Nappy and singlet under a light muslin wrap', ages: [0], who: 'Under 3 months.' },
      { look: 'suit', tog: '0.2', name: 'Nappy and a 0.2' + OVER },
      { look: 'suit', tog: '0.2', name: 'Short-sleeve bodysuit and a 0.2' + OVER, more: 'Better if the room is nearer 24°.' }] },
    { from: 20, options: [
      { look: 'long', name: 'Long-sleeve pyjamas', more: 'Light cotton.' },
      { look: 'wrap', name: 'Light grow suit under a light muslin wrap', ages: [0], who: 'Under 3 months.' },
      { look: 'suit', tog: '1.0', name: 'Short-sleeve bodysuit and a 1.0' + OVER },
      { look: 'suit', tog: '0.2', name: 'Long-sleeve pyjamas and a 0.2' + OVER },
      { look: 'suit', tog: '1.0', name: 'Long-sleeve pyjamas and a 1.0' + OVER, more: 'Better if the room is nearer 20°.' }] },
    { from: 18, options: [
      { look: 'suit', tog: '1.5', name: 'Long pyjamas, singlet and a 1.5' + OVER },
      { look: 'suit', tog: '2.5', name: 'Long pyjamas and a 2.5' + OVER, more: 'No singlet with this one.' },
      { look: 'long', name: 'Warm long pyjamas and a singlet' }] },
    { from: 16, options: [
      { look: 'suit', tog: '2.5', name: 'Long pyjamas, singlet and a 2.5' + OVER },
      { look: 'long', name: 'Warm long pyjamas, singlet and a thin blanket', ages: [3], who: 'From 2 years.' }] },
    { from: -99, options: [
      { look: 'puff', tog: '3.5', name: 'Warm long pyjamas, singlet and a 3.5' + OVER, more: 'Pyjamas alone are too cold here. Warm the room if you can.' }] }
  ];
  const AGES = ['Under 3 months', '3 to 12 months', '1 to 2 years', '2 years and over'];
  // The options for an age (0 to 3, or null when not set). Newborn clothes go by other names.
  function choices(w, age) {
    return w.options.filter(o => age === null || !o.ages || o.ages.includes(age)).map(o => Object.assign({}, o, {
      name: age !== 0 ? o.name : o.name.replace('Short pyjamas', 'Short-sleeve bodysuit').replace('Long-sleeve pyjamas', 'Long-sleeve grow suit').replace('ong pyjamas', 'ong-sleeve grow suit'),
      more: [age === null && o.who, o.more].filter(Boolean).join(' ')
    }));
  }
  const band = c => WEAR.findIndex(w => Math.round(c) >= w.from);

  // ---- tonight ----
  // o: {out, now, from, to, aircon (°C or null), off (when the aircon stops, or null for all night), readings}. Dresses for the warmest the room gets, because overheating is the bigger danger.
  function tonight(o) {
    const off = o.off === undefined ? null : o.off, shift = o.aircon === null || off !== null ? roomShift(o.readings, o.now) : { by: 0, n: 0 }, rows = [];
    const natural = t => { const g = roomGuess(o.out, t); return g === null ? null : g + shift.by; };
    // Once the aircon stops, the room drifts back to what it would have been without it. How fast is an assumption: two thirds of the way in 90 minutes.
    const room = t => {
      if (o.aircon === null) return natural(t);
      if (off === null || t <= off) return o.aircon;
      const g = natural(t); return g === null ? null : g + (o.aircon - g) * Math.exp(-(t - off) / (1.5 * H));
    };
    for (let t = o.from; t <= o.to; t += H / 2) {
      const g = room(t); if (g !== null) rows.push({ t, room: g, out: at(o.out, t) });
    }
    if (rows.length < Math.max(1, 0.8 * (o.to - o.from) / (H / 2))) return null;
    const start = rows[0], max = rows.reduce((a, b) => b.room > a.room ? b : a), min = rows.reduce((a, b) => b.room < a.room ? b : a);
    const b = band(max.room), low = band(min.room);
    const cooler = low > b ? rows.find(r => r.t >= max.t && band(r.room) > b) : null;
    const warmer = band(start.room) > b ? rows.find(r => band(r.room) === b) : null; // starts cooler than the row it dresses for
    return { rows, warmer, start, max, min, band: b, low, cooler, shift };
  }

  g.Core = { H, km, states, at, parseStations, parseReadings, parseOpenMeteo, parseMetNo, parseBomDaily, BOM_FILES, spotReadings, curve, outside, roomGuess, roomShift, WEAR, AGES, choices, band, tonight };
  if (typeof module !== 'undefined') module.exports = g.Core;
})(typeof window !== 'undefined' ? window : globalThis);
