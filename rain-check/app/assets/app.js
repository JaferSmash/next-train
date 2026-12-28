(function () {
  const C = window.Core, H = C.H, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const now = () => window.TEST_NOW || Date.now();
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  // ---- settings, saved on every change ----
  let S = Object.assign({ place: null, past: 24, next: 8, pastCustom: false, nextCustom: false, pastC: 6, nextC: 24, favs: [], range: null }, get('settings', {}));
  const save = () => put('settings', S);
  const pastH = () => S.pastCustom ? S.pastC : S.past, nextH = () => S.nextCustom ? S.nextC : S.next;
  const PAST_MAX = 720, NEXT_MAX = 168;
  const long = () => pastH() > 72 || !!S.range && rangeTimes()[0] < now() - 72 * H; // the gauge feed stops at 3 days, so longer looks need more data

  // ---- network ----
  let fid = 0; const waiting = {};
  function fetchText(url, image) {
    if (!window.Native) return Promise.reject(new Error('Only works in the app'));
    return new Promise((ok, no) => { waiting[++fid] = [ok, no]; image ? window.Native.fetchImage(fid, url) : window.Native.fetch(fid, url); });
  }
  window.onFetch = (id, good, text) => { const w = waiting[id]; delete waiting[id]; if (w) good ? w[0](text) : w[1](new Error(text)); };
  const fetchJson = url => fetchText(url).then(JSON.parse);

  // ---- loading ----
  let D = null, run = 0, pending = 0;
  const empty = p => ({ place: p, at: 0, gauges: [], sources: [], prev: {}, failed: [], radar: null, far: null, air: null, airMet: null, storms: [], path: null, temps: [], grid: {}, long: false, tz: null });
  const same = (a, b) => a && b && C.km(a.lat, a.lon, b.lat, b.lon) < 0.25;
  const cell = p => p.lat.toFixed(1) + ',' + p.lon.toFixed(1);

  function load() {
    const p = S.place; if (!p) return;
    const me = ++run, keep = D && same(D.place, p) ? D : null, N = Object.assign(empty(p), keep ? { tz: keep.tz, grid: keep.grid } : {}, { long: long() });
    if (!keep) D = N;
    const T = now(), ll = 'latitude=' + p.lat.toFixed(4) + '&longitude=' + p.lon.toFixed(4);
    const ids = C.MODELS.map(m => m[0]);
    const add = s => { if (s && (s.rain.length || s.temps.length)) N.sources.push(s); };
    const jobs = [];
    const job = (name, pr) => jobs.push(pr.catch(e => { N.failed.push(name + ' (' + (e && e.message || 'no answer') + ')'); }).then(() => { if (me !== run) return; pending--; if (!keep) draw(); else status(); }));

    // One request for every model. If one model is unavailable the service rejects the lot, so then ask one by one.
    const om = (base, vars, days, take) => {
      const url = m => base + '?' + ll + '&hourly=' + vars + '&models=' + m.join(',') + '&past_days=' + days + '&forecast_days=' + (days === 14 ? 1 : 9) + '&timeformat=unixtime&timezone=auto';
      return fetchJson(url(ids)).then(j => take(j, ids)).catch(e => {
        if (!/HTTP 400/.test(e.message)) throw e;
        return Promise.all(ids.map((id, i) => fetchJson(url([id])).then(j => take(j, [id])).catch(x => { N.failed.push(C.MODELS[i][1] + ' (' + x.message + ')'); })));
      });
    };
    job('Open-Meteo weather models', om('https://api.open-meteo.com/v1/forecast', 'temperature_2m,precipitation,precipitation_probability', N.long ? 31 : 3, (j, m) => {
      if (j.timezone) N.tz = j.timezone;
      N.offset = (j.utc_offset_seconds || 0) * 1000;
      C.parseOpenMeteo(j, m).forEach(add);
    }));
    job('Past forecasts', om('https://previous-runs-api.open-meteo.com/v1/forecast', 'temperature_2m_previous_day1,precipitation_previous_day1', 14, (j, m) => Object.assign(N.prev, C.parsePrevious(j, m))));
    job('MET Norway', fetchJson('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + p.lat.toFixed(3) + '&lon=' + p.lon.toFixed(3)).then(j => { add(C.parseMetNo(j)); N.airMet = C.parseMetAir(j, p.lat, p.lon); N.storms.push(C.metStorms(j)); }));
    job('Storm forecast', om('https://api.open-meteo.com/v1/forecast', 'weather_code,cape,wind_gusts_10m,precipitation', 0, (j, m) => { N.storms.push(...C.parseStorms(j, m)); }));
    job('Humidity and wind', fetchJson('https://api.open-meteo.com/v1/forecast?' + ll + '&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,shortwave_radiation&wind_speed_unit=ms&forecast_days=4&timeformat=unixtime&timezone=auto').then(j => { N.air = C.parseAir(j); }));
    job('World Weather Online', fetchJson('https://wttr.in/' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) + '?format=j1').then(j => { N.wttr = j; }));
    const st = C.states(p.lat, p.lon);
    if (st.length) {
      job('Bureau forecast', bureau(p, T).then(add));
      job('Bureau rain gauges', gauges(p, st, T).then(g => { N.gauges = g; N.temps = C.spotTemps(g, null); return spotModel(p, g).then(m => { N.temps = C.spotTemps(g, m); }).catch(() => { }); }));
      if (C.radarsNear(p.lat, p.lon).length || C.radarsFar(p.lat, p.lon).length) job('Bureau rain radar', radar(p).then(r => { N.radar = r; }, () => farRadar(p).then(r => { N.far = r; })));
      if (loopRadars(p).length) job('Bureau radar loop', radarLoop(p).then(r => { N.path = r; }));
    }
    pending = jobs.length; status();
    Promise.all(jobs).then(() => {
      if (me !== run) return;
      if (N.wttr) { add(C.parseWttr(N.wttr, N.offset === undefined ? -new Date(T).getTimezoneOffset() * 60e3 : N.offset)); delete N.wttr; }
      pending = 0;
      if (!N.sources.length && !N.gauges.length) {
        say(D && D.at ? "Couldn't reach the weather services. These numbers are from " + clock(D.at) + '.' : "Couldn't reach the weather services. Check your internet connection, then tap Refresh.");
        return draw();
      }
      N.sources.filter(s => s.daily).forEach(s => C.shape(s, N.sources));
      N.at = T; learn(N, T); D = N; say(''); put('last', D); fill(); draw(); // fill first, so the maps wait for it instead of fetching the same days
    });
  }

  // The nearest gauges that have reported in the last 3 hours
  async function gauges(p, sts, T) {
    let all = [], err = null;
    for (const s of sts) {
      let c = get('stations_' + s, null);
      if (!c || T - c.at > 30 * 24 * H) {
        try {
          const l = C.parseStations(await fetchText('https://reg.bom.gov.au/fwo/ID' + s + '60920.xml'), s);
          if (l.length) { c = { at: T, l }; put('stations_' + s, c); }
        } catch (e) { err = e; }
      }
      if (c) all = all.concat(c.l);
    }
    const near = all.filter(s => s.rain).map(s => Object.assign({ km: C.km(p.lat, p.lon, s.lat, s.lon) }, s)).filter(s => s.km <= 80).sort((a, b) => a.km - b.km).slice(0, 6);
    const got = await Promise.all(near.map(s => fetchJson('https://reg.bom.gov.au/fwo/ID' + s.state + '60910/ID' + s.state + '60910.' + s.wmo + '.json')
      .then(j => Object.assign({ wmo: s.wmo, name: s.name, km: s.km, lat: s.lat, lon: s.lon }, C.parseGauge(j))).catch(e => { err = e; return null; })));
    if (err && !got.some(Boolean)) throw err;
    return got.filter(g => g && g.rain.length && T - g.lastRain < 3 * H).slice(0, 4);
  }

  // The Bureau's own forecast: the daily one for the nearest town, or the hourly one where the Bureau's app service answers
  async function bureau(p, T) {
    const t = window.BOM_PLACES.map(x => ({ code: x[0], state: x[1], name: x[2], km: C.km(p.lat, p.lon, x[3], x[4]) })).sort((x, y) => x.km - y.km)[0];
    const daily = t.km <= 100 ? fetchText('https://reg.bom.gov.au/fwo/' + C.BOM_FILES[t.state] + '.xml').then(x => C.parseBomDaily(x, t.code)) : Promise.reject(new Error('no town nearby'));
    const hourly = T - get('hourlyRefused', 0) < 7 * 24 * H ? Promise.reject(new Error('refused')) : fetchJson('https://api.weather.bom.gov.au/v1/locations/' + C.geohash(p.lat, p.lon, 6) + '/forecasts/hourly').then(C.parseBomHourly);
    const [d, h] = await Promise.all([daily.catch(e => e), hourly.catch(e => { if (/403/.test(e.message)) put('hourlyRefused', T); return e; })]);
    const good = x => x && x.rain && x.rain.length, s = good(h) ? h : good(d) ? d : null; if (!s) throw d instanceof Error ? d : new Error('no forecast');
    s.note = good(h) ? 'Official, hourly' : `Official, for ${t.name}, ${dist(t.km)} away`;
    if (good(d)) s.days = d.days;
    s.daily = !good(h);
    return s;
  }

  // Model temperatures at the spot and at each gauge, to carry the readings across to the spot
  const spotModel = (p, g) => !g.length ? Promise.resolve(null) : fetchJson('https://api.open-meteo.com/v1/forecast?latitude=' + [p].concat(g).map(x => x.lat.toFixed(4)).join(',') +
    '&longitude=' + [p].concat(g).map(x => x.lon.toFixed(4)).join(',') + '&hourly=temperature_2m&past_days=3&forecast_days=2&timeformat=unixtime')
    .then(j => j.map(x => x.hourly.time.map((t, i) => [t * 1000, C.num(x.hourly.temperature_2m[i])]).filter(v => v[1] !== null)));

  const pictureList = (id, kind) => fetchText('https://reg.bom.gov.au/products/IDR' + id + kind + '.loop.shtml').then(C.radarImages);
  // Reads the Bureau's rainfall pictures at the exact spot. Tries the next radar if the closest is off the air.
  async function radar(p) {
    let err = new Error('no rainfall picture here');
    for (const r of C.radarsNear(p.lat, p.lon).slice(0, 4)) {
      const [x, y] = C.pixel(r, p.lat, p.lon), list = k => pictureList(r.id, k);
      const read = async i => i ? { t: i.t, bin: C.readBin(await square(await fetchText('https://reg.bom.gov.au' + i.path, true).then(b => { maps.keep(i.path, b); return b; }), x, y)) } : null;
      try {
        const [b, c, d] = await Promise.all([list('B'), list('C'), list('D')]);
        const [hour, since, ...days] = await Promise.all([read(b[b.length - 1]), read(c[c.length - 1]).catch(() => null)].concat(d.slice(-7).map(i => read(i).catch(() => ({ t: i.t, bin: null })))));
        if (hour && hour.bin !== null && now() - hour.t < 1.5 * H) return { id: r.id, km: r.km, hour, since: since && since.bin !== null ? since : null, days };
        err = new Error('out of date');
      } catch (e) { err = e; }
    }
    throw err;
  }
  // With no rainfall picture for this spot, the closest radar that can still see it gives how hard it has been raining there lately
  async function farRadar(p) {
    let err = new Error('no radar reaches here');
    for (const r of C.radarsFar(p.lat, p.lon).slice(0, 4)) {
      const [x, y] = C.pixel(r, p.lat, p.lon, 1);
      try {
        const l = (await pictureList(r.id, '2')).slice(-7), last = l[l.length - 1];
        const mm = C.meanRate(await Promise.all(l.map(async i => C.readRate(await square(await fetchText('https://reg.bom.gov.au' + i.path, true), x, y))).map(q => q.catch(() => null))));
        if (mm !== null && now() - last.t < H) return { id: r.id, km: r.km, t: last.t, mm };
        err = new Error('out of date');
      } catch (e) { err = e; }
    }
    throw err;
  }
  // Follows the rain on the closest radar's last half hour of pictures, to see whether it's heading here and when it lands
  const loopRadars = p => C.radarsFar(p.lat, p.lon).filter(r => r.km <= 250).slice(0, 3);
  async function radarLoop(p) {
    let err = new Error('no radar near enough');
    for (const r of loopRadars(p)) {
      const [x, y] = C.pixel(r, p.lat, p.lon, 1);
      try {
        const l = (await pictureList(r.id, '2')).slice(-7);
        const frames = (await Promise.all(l.map(async i => ({ t: i.t, px: await square(await fetchText('https://reg.bom.gov.au' + i.path, true).then(b => { maps.keep(i.path, b); return b; }), x, y, 128) })).map(q => q.catch(() => null)))).filter(Boolean), last = frames[frames.length - 1];
        if (last && now() - last.t < 25 * 60e3) {
          const rates = frames.map(f => [f.t, C.rateAt(f.px, 256)]).filter(f => f[1] !== null); frames.forEach(f => { f.map = C.rainMap(f.px); delete f.px; });
          const path = (r.km <= 150 && C.arrival(frames)) || { t: last.t, lost: true, km: r.km }, rate = rates.length && rates[rates.length - 1][0] === last.t ? rates[rates.length - 1][1] : 0;
          if (rate >= 0.2) { path.at = last.t; if (path.lost) path.next = [{ a: last.t, b: last.t + H / 2, mm: rate / 2 }]; } // raining here now; with no path to follow, assume half an hour more
          return Object.assign(path, { km: r.km, rates, rate });
        }
        err = new Error('out of date');
      } catch (e) { err = e; }
    }
    throw err;
  }
  // Colours around a point: 5 x 5 pixels, or half pixels either side
  function square(b64, x, y, half) {
    return new Promise((ok, no) => {
      const im = new Image(); im.onerror = () => no(new Error('unreadable picture'));
      im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.drawImage(im, 0, 0); ok(half ? g.getImageData(x - half, y - half, 2 * half, 2 * half).data : Array.from(g.getImageData(x - 2, y - 2, 5, 5).data)); };
      im.src = 'data:image/png;base64,' + b64;
    });
  }

  // Older days come from the Bureau's daily rainfall map, one file a day. Days over a week old no longer change, so they're kept.
  const nineAm = t => { const n = dayStart(t) + 9 * H; return n > t ? n - 24 * H : n; };
  async function dayFile(t) {
    const day = fmt(t, { year: 'numeric' }) + fmt(t, { month: '2-digit' }) + fmt(t, { day: '2-digit' });
    return Uint8Array.from(atob(await fetchText('https://reg.bom.gov.au/web03/ncc/www/awap/rainfall/totals/daily/grid/0.05/history/nat/' + day + day + '.grid.Z', true)), c => c.charCodeAt(0));
  }
  let filling = null, left = 0;
  async function fill() {
    const d = D; if (!d || !d.at || !long() || filling === d || !C.states(d.place.lat, d.place.lon).length) return;
    const p = d.place, k = 'map_' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3), kept = C.prune(get(k, {}), now() - 40 * 24 * H);
    for (const t in kept) d.grid[t] = kept[t];
    d.tried = d.tried || {};
    const back = Math.min(now() - (pastH() + 1) * H, S.range ? rangeTimes()[0] : Infinity);
    const need = C.daysMissing(d.radar, d.grid, nineAm(now()), back).filter(t => !d.tried[t]);
    if (!need.length) return draw();
    filling = d; left = need.length; draw();
    const one = async t => {
      d.tried[t] = 1;
      const b = await dayFile(t), v = C.gridRain(b, p.lat, p.lon); maps.keepDay(p, t, b);
      if (v !== null) { d.grid[t] = v; if (now() - t > 7 * 24 * H) kept[t] = v; }
    };
    await Promise.all([0, 1, 2, 3].map(async () => { while (need.length && D === d) { await one(need.shift()).catch(() => { }); left--; if (D === d) draw(); } }));
    if (Object.keys(kept).length) put(k, kept);
    filling = null; if (D === d) put('last', D);
    fill(); // in case more days were asked for meanwhile
  }
  // After the past time changes: fetch more if the new time reaches further back than what's loaded
  let longer = 0;
  function reach() { clearTimeout(longer); longer = 0; if (long() && D && D.at) longer = setTimeout(() => { longer = 0; D.long ? fill() : load(); }, 500); }

  // Remember readings and day-ahead forecasts, then score every source against the nearest gauge.
  function learn(N, T) {
    const old = T - 30 * 24 * H, k = 'notes_' + cell(N.place), notes = get(k, {});
    for (const s of N.sources) if (!N.prev[s.id]) C.note(notes, s, T);
    for (const id in notes) C.prune(notes[id], old);
    put(k, notes);
    const g = N.gauges[0]; let obs;
    if (g) {
      const ok = 'readings_' + g.wmo; obs = C.prune(Object.assign(get(ok, {}), C.hourly(g)), old);
      put(ok, obs); N.checked = { name: g.name, km: g.km };
    } else { obs = C.middle(N.sources, T - 72 * H, T); N.checked = null; }
    for (const s of N.sources) s.acc = C.score(N.prev[s.id] || notes[s.id] || {}, obs);
    N.sources = C.rank(N.sources); N.prev = {};
  }

  // ---- words ----
  const fmt = (t, o) => { try { return new Intl.DateTimeFormat('en-AU', Object.assign({ timeZone: (D && D.tz) || undefined }, o)).format(t); } catch (e) { return new Intl.DateTimeFormat('en-AU', o).format(t); } };
  const clock = t => fmt(t, { hour: 'numeric', minute: '2-digit' });
  const hr = t => fmt(t, { hour: 'numeric' }).replace(/\s/g, '');
  const hrs = n => {
    if (n < 48) return n === 1 ? '1 hour' : n + ' hours';
    const d = Math.floor(n / 24), h = n % 24; return d + ' days' + (h ? ' ' + h + (h === 1 ? ' hour' : ' hours') : '');
  };
  const short = n => n < 48 ? n + ' h' : n % 24 ? Math.floor(n / 24) + ' d ' + n % 24 + ' h' : n / 24 + ' days';
  const deg = v => v === null || v === undefined ? '–' : Math.round(v) + '°';
  const dist = k => k < 10 ? k.toFixed(1) + ' km' : Math.round(k) + ' km';
  const say = t => { $('msg').textContent = t; $('msg').hidden = !t; };
  function dayStart(t) { // midnight at the chosen place
    const p = fmt(t, { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).split(':');
    return Math.floor(t / 60e3) * 60e3 - ((+p[0] % 24) * 60 + +p[1]) * 60e3;
  }

  function status() {
    const p = S.place;
    $('pName').textContent = p ? p.name : 'Choose a location';
    $('pSub').textContent = !p ? 'Tap to search or use GPS' : (p.gps ? 'Where you are. ' : '') + (pending ? 'Updating…' : D && D.at ? 'Updated ' + clock(D.at) : 'Tap to change');
  }

  // ---- drawing ----
  function segment(which, opts, max) {
    const cus = S[which + 'Custom'], v = S[which], el = $(which + 'Seg');
    el.innerHTML = opts.map(o => `<button data-h="${o}" aria-pressed="${!cus && v === o}" class="${!cus && v === o ? 'on' : ''}">${hrs(o)}</button>`).join('') +
      `<button data-h="c" aria-pressed="${cus}" class="${cus ? 'on' : ''}">Custom</button>`;
    el.onclick = e => {
      const h = e.target.dataset.h; if (!h) return;
      S[which + 'Custom'] = h === 'c'; if (h !== 'c') S[which] = +h;
      save(); reach(); draw();
    };
    const box = $(which + 'Cus'); box.hidden = !cus;
    if (!cus || box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const len = S[which + 'C'], unit = len >= 48 ? 24 : 1; // from 2 days up, the box counts days
    const adds = [[4, '+4 h'], [8, '+8 h'], [24, '+24 h']].concat(max > 168 ? [[168, '+7 days']] : []);
    box.innerHTML = `<div class="custom"><button data-d="-1" aria-label="One hour less">−</button><input type="number" inputmode="numeric" min="0" max="${max / unit}" value="${Math.floor(len / unit)}" aria-label="${unit > 1 ? 'Days' : 'Hours'}"><button data-d="1" aria-label="One hour more">+</button><span class="small">${unit > 1 ? '<b>' + (len < 48 ? 'day' : 'days') + (len % 24 ? ' ' + len % 24 + ' h' : '') + '</b>' : 'hours'}, up to ${max / 24} days</span><button class="clr" data-d="0">Clear</button></div>` +
      [1, -1].map(m => `<div class="adds">${adds.map(a => `<button data-d="${m * a[0]}">${m > 0 ? a[1] : a[1].replace('+', '−')}</button>`).join('')}</div>`).join('');
    const inp = box.querySelector('input');
    const set = n => { if (!(n >= 0)) return; S[which + 'C'] = Math.min(max, Math.round(n)); save(); reach(); draw(); };
    box.onclick = e => { const d = e.target.dataset.d; if (d !== undefined) { inp.blur(); set(+d ? Math.max(0, S[which + 'C'] + +d) : 0); } };
    inp.oninput = () => { if (+inp.value > max / unit) inp.value = max / unit; if (inp.value !== '') set(+inp.value * unit); };
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
    inp.onblur = () => setTimeout(draw); // may switch between hours and days
  }

  const farNote = () => pending ? 'Checking rain radar…' : !D.far ? 'No rain radar reaches here.'
    : `The closest radar that can see your spot is ${dist(D.far.km)} away. In the half hour to ${clock(D.far.t)} it saw ${D.far.mm ? `rain of about ${C.mm(D.far.mm)} mm an hour` : 'no rain'} there.${D.far.km > 100 ? ' From that far it can miss light rain.' : ''}`;
  // The live radar loop, while it's recent enough to speak for now
  const loopNow = T => D.path && D.path.rates && T - D.path.t < 25 * 60e3 ? D.path : null;
  const rainingNow = T => { const l = loopNow(T); return l && T - l.t < 15 * 60e3 && l.rate >= 0.2 ? l : null; };
  // Rain at the spot in the last P hours, with what the live radar has seen there added in
  function spotNow(P, T) {
    if (!P) return null;
    const l = loopNow(T), s = C.spotRain(D.radar, D.gauges, P, nineAm(T), D.grid, timing, null, l ? null : D.far), x = l ? C.liveExtra(D.radar, D.gauges, l) : 0;
    if (!s) return l && P === 1 ? { mm: x, lo: x, hi: x, end: l.t, extra: x } : null;
    return x < 0.05 ? s : Object.assign(s, { mm: s.mm + x, end: Math.max(s.end, l.t), extra: x });
  }
  // The forecast, lifted where the live radar has more rain on top of you or about to be than the first hour allows for
  function forecastNow(src, a, b, T) {
    const f = C.forecast(src, a, b), l = loopNow(T); if (!l || a - T > H) return f;
    const e = Math.min(b, T + H), soon = C.radarSoon(l, a, e), had = soon ? C.forecast(src, a, e) : null, more = soon - (had ? had.mm : 0);
    return more < 0.05 ? f : f ? Object.assign(f, { mm: f.mm + more, live: more }) : null;
  }
  const big = (v, wet) => v === null ? '–' : (wet && v < 0.05 ? '<span class="lt">under</span> 0.1' : C.mm(v)) + '<i>mm</i>';
  function draw() {
    status(); favs();
    $('main').hidden = !S.place;
    if (!S.place || !D) return;
    segment('past', [1, 24], PAST_MAX); segment('next', [1, 8], NEXT_MAX);
    const T = now(), P = pastH(), N = nextH(), src = D.sources, none = 'Tap a button above to add time.';

    // past
    const g = D.gauges.map(x => ({ g: x, mm: C.rainIn(x.rain, x.lastRain - P * H, x.lastRain) })).filter(x => x.mm !== null), spot = spotNow(P, T), busy = P > 72 && !spot && (filling === D || pending || longer);
    const est = src.map(s => s.noPast || !P ? null : C.rainIn(s.rain, T - P * H, T)), ei = est.findIndex(v => v !== null);
    $('pastMsg').textContent = !P ? none : busy ? (filling === D ? `Loading older days, ${left} to go…` : 'Loading…') : !spot && ei < 0 ? (pending ? 'Loading…' : 'No rain data for this time.') : '';
    if (!P || busy) {
      $('pastBig').innerHTML = big(null);
      $('pastSub').textContent = !P ? none : filling === D ? `Loading older days, ${left} to go…` : 'Loading…';
    } else if (spot) {
      $('pastBig').innerHTML = big(spot.mm, rainingNow(T));
      const range = spot.hi === 0 ? 'no rain' : `about ${C.mm(spot.lo)} to ${C.mm(spot.hi)} mm`;
      $('pastSub').textContent = (spot.extra || rainingNow(T)) && !spot.map && !spot.lo ? `The live radar has seen rain over your spot that ${D.radar ? "the Bureau's hourly rainfall picture hasn't" : "the rain gauges around you haven't"} caught, so this is estimated from the live radar${D.gauges.length ? ' and the gauges nearby' : ''}, in the ${hrs(P)} to ${clock(spot.end)}.` : spot.map ? `At your spot, in the ${hrs(P)} to ${clock(spot.end)}. ${D.radar ? 'Recent days are from rain radar, about 500 m squares. Older days are' : 'Full days are'} from the Bureau's daily rainfall map, 5 km squares.` + ' Longer totals are estimates.'
        : spot.radar ? `At your spot, in the ${hrs(P)} to ${clock(spot.end)}. ${D.radar.km > 122 ? `The closest rain radar is ${dist(D.radar.km)} away, so it's less exact here. It` : 'Rain radar'} shows ${range} on the 500 m square you're in.`
        : (g.length > 1 ? 'Worked out for your spot from the rain gauges around you' : g.length ? 'From the only gauge nearby' : 'From the closest rain radar') + (spot.far && g.length ? ' and the closest rain radar' : '') + `, in the ${hrs(P)} to ${clock(spot.end)}. ` + farNote();
    } else {
      $('pastBig').innerHTML = big(ei < 0 ? null : est[ei]);
      $('pastSub').textContent = ei < 0 ? (pending ? 'Loading…' : 'No rain data for this time.') : `Estimated by ${src[ei].name}. ${pending ? 'Checking for rain gauges…' : 'No rain gauge nearby has reported. ' + farNote()}`;
    }
    $('gaugeBox').hidden = !g.length;
    $('gauges').innerHTML = g.length ? g.map(x => `<div class="ln"><span>${esc(x.g.name)}, ${dist(x.g.km)}</span><b>${C.mm(x.mm)} mm</b></div>`).join('') : '';

    // next
    const fc = src.map(s => N ? C.rainIn(s.rain, T, T + N * H) : null), f = forecastNow(src, T, T + N * H, T), have = fc.filter(v => v !== null);
    { const l = rainingNow(T), r = l && Math.round(l.rate * 2) / 2; $('nowMsg').hidden = !l; $('nowMsg').textContent = l ? `Raining now, ${l.rate < 2.5 ? 'light' : l.rate < 10 ? 'moderate' : 'heavy'}, about ${r < 1 ? 'half a mm' : (r < 10 ? r : Math.round(r)) + ' mm'} an hour.` : ''; }
    $('nextBig').innerHTML = big(f ? f.mm : null, rainingNow(T)); $('nextMsg').textContent = !N ? none : f || !pending ? '' : 'Loading…';
    if (!f) $('nextSub').textContent = !N ? none : pending ? 'Loading…' : 'No forecast covers this time.';
    else {
      const s = f.from[0], cs = [s].concat(src).map(x => ({ x, c: C.chanceIn(x, T, T + N * H) })).find(x => x.c !== null);
      const lo = C.mm(Math.min(...have)), hi = C.mm(Math.max(...have));
      const last = f.from[f.from.length - 1];
      $('nextSub').innerHTML = (f.live ? `Includes ${C.mm(f.live)} mm the live radar shows over you or on its way in the next hour. ` : '') + (f.split ? `From ${esc(s.name)} until ${esc(fmt(f.split, { weekday: 'long' }))}, then ${esc(last.name)}, which gives only a chance of rain for the rest of today. `
        : s.local ? `From the ${esc(s.name)}, your local forecast. ` : `From ${esc(s.name)}${s.acc ? (D.checked ? ', the most accurate here lately' : ', the closest to the other sources lately') : ''}. `) +
        (have.length > 1 ? (lo === hi ? `All ${have.length} sources say ${lo} mm. ` : `The ${have.length} sources range from ${lo} to ${hi} mm. `) : '') +
        (cs ? `<div class="small">Highest chance in any hour: ${Math.round(cs.c)}%${cs.x === s ? '' : ' (' + esc(cs.x.name) + ')'}</div>` : '');
    }

    days(T, src); heat(T, src); wash(T, src); storm(T, src); rainMaps(src, P, N); ranks(T, src, est, fc, P, N);
  }

  // A model's rain between two times, used only to tell when in a day the measured rain fell
  const timing = (a, b) => { for (const s of D.sources) { const v = s.noPast ? null : C.rainIn(s.rain, a, b); if (v !== null) return v; } return null; };

  // ---- rain between two days, midnight to midnight, past and forecast ----
  const DAY = 24 * H, BACK = 30, AHEAD = 7;
  const dayKey = t => fmt(t, { year: 'numeric' }) + '-' + fmt(t, { month: '2-digit' }) + '-' + fmt(t, { day: '2-digit' });
  const dayNo = k => Date.UTC(+k.slice(0, 4), k.slice(5, 7) - 1, +k.slice(8)) / DAY;
  const keyOf = n => new Date(n * DAY).toISOString().slice(0, 10);
  const midnight = k => dayStart(dayStart(now()) + (dayNo(k) - dayNo(dayKey(now()))) * DAY + 12 * H);
  const rangeTimes = () => [midnight(S.range[0]), midnight(keyOf(dayNo(S.range[1]) + 1))];
  const dayName = (k, o) => new Intl.DateTimeFormat('en-AU', Object.assign({ timeZone: 'UTC', day: 'numeric', month: 'short' }, o || { weekday: 'short' })).format(dayNo(k) * DAY);
  const inReach = k => { const d = dayNo(k) - dayNo(dayKey(now())); return d >= -BACK && d <= AHEAD; };
  function days(T, src) {
    const r = S.range; $('dayPick').textContent = r ? (r[0] === r[1] ? dayName(r[0]) : dayName(r[0]) + ' to ' + dayName(r[1])) : 'Choose days';
    $('daysMore').hidden = !r; $('daysTitle').textContent = $('dayPick').textContent; if (!r) { $('daysBig').innerHTML = $('daysMsg').textContent = $('days').innerHTML = ''; return; }
    let sum = 0, lost = 0, fell = 0, will = 0, est = false; const rows = [], names = [], nine = nineAm(T);
    for (let n = dayNo(r[0]); n <= dayNo(r[1]); n++) {
      const k = keyOf(n), a = midnight(k), b = midnight(keyOf(n + 1)); let past = 0, next = 0;
      if (a < T) {
        const s = C.spotRain(D.radar, D.gauges, 0, nine, D.grid, timing, [a, Math.min(b, T)]), l = b > T && loopNow(T);
        past = s ? s.mm + (l ? C.liveExtra(D.radar, D.gauges, l) : 0) : timing(a, Math.min(b, T)); if (!s && past !== null) est = true;
      }
      if (b > T) {
        const f = forecastNow(src, Math.max(a, T), b, T);
        next = f ? f.mm : null; if (f) for (const s of f.from) if (!names.includes(s.name)) names.push(s.name);
      }
      const v = past === null || next === null ? null : past + next;
      if (v === null) lost++; else { sum += v; fell += past; will += next; }
      rows.push(`<div class="ln"><span>${dayName(k)}${a > T ? ' <span class="small">forecast</span>' : b > T ? ' <span class="small">today, part forecast</span>' : ''}</span><b>${v === null ? '–' : C.mm(v) + ' mm'}</b></div>`);
    }
    const [from, to] = rangeTimes(), wait = from < T && (filling === D || pending || longer), n = rows.length;
    let sub = wait ? (filling === D ? `Loading older days, ${left} to go…` : 'Loading…')
      : lost === n ? 'No rain data for these days.'
        : (from < T && to > T ? `${C.mm(fell)} mm so far and ${C.mm(will)} mm forecast. ` : from < T ? 'Rain at your spot. ' : '') + (names.length ? `Forecast from ${names.join(' and ')}. ` : '') +
          (est ? "Days the Bureau's records don't cover are model estimates. " : '') + (lost ? `${lost} of ${n} days have no data and aren't counted. ` : '') + 'Days run from midnight to midnight.';
    $('daysBig').innerHTML = big(wait || lost === n ? null : sum); $('daysMsg').textContent = wait || lost === n ? sub : '';
    $('days').innerHTML = `<div>${esc(sub)}</div>` + (wait || n < 2 ? '' : `<div class="lines">${rows.join('')}</div>`);
  }
  let pick = [];
  function calendar() {
    const today = dayNo(dayKey(now())), first = keyOf(today - BACK), last = keyOf(today + AHEAD), [a, b] = [pick[0], pick[1] || pick[0]];
    $('dayHint').textContent = !pick.length ? 'Tap the first day. You can go back 30 days and ahead 7.' : pick.length === 1 ? dayName(pick[0]) + '. Tap the last day, or show just this one.' : dayName(a) + ' to ' + dayName(b);
    $('dayShow').disabled = !pick.length;
    let html = '';
    for (let m = first.slice(0, 7); m <= last.slice(0, 7);) {
      const d1 = dayNo(m + '-01'), next = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)), len = next / DAY - d1;
      html += `<h3>${dayName(m + '-01', { day: undefined, month: 'long', year: 'numeric' })}</h3><div class="cal">` + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="small" aria-hidden="true">${x}</span>`).join('') + '<span></span>'.repeat((new Date(d1 * DAY).getUTCDay() + 6) % 7);
      for (let i = 0; i < len; i++) {
        const k = keyOf(d1 + i), on = a && k >= a && k <= b;
        html += `<button data-k="${k}" aria-label="${dayName(k)}" aria-pressed="${!!on}" class="${on ? (k === a || k === b ? 'end' : 'mid') : ''}${d1 + i === today ? ' today' : ''}" ${k < first || k > last ? 'disabled' : ''}>${i + 1}</button>`;
      }
      html += '</div>'; m = next.toISOString().slice(0, 7);
    }
    $('cal').innerHTML = html;
  }
  const closeDays = () => $('dayPage').classList.remove('open');
  $('dayPick').onclick = () => { pick = S.range ? S.range.slice() : []; calendar(); $('dayPage').classList.add('open'); const t = $('cal').querySelector('.end') || $('cal').querySelector('.today'); t.scrollIntoView({ block: 'center' }); };
  $('cal').onclick = e => { const k = e.target.dataset.k; if (!k) return; pick = pick.length === 1 ? (k < pick[0] ? [k, pick[0]] : [pick[0], k]) : [k]; calendar(); };
  $('dayClose').onclick = closeDays;
  $('dayClear').onclick = () => { S.range = null; save(); closeDays(); draw(); };
  $('dayShow').onclick = () => { S.range = [pick[0], pick[1] || pick[0]]; save(); closeDays(); reach(); draw(); };

  // Hour by hour, the first source in the list that has a value
  function mix(T, src) {
    const m = { name: '', temps: [], rain: [] }, h0 = Math.floor(T / H) * H;
    for (let t = h0 - 24 * H; t <= h0 + 25 * H; t += H) {
      const c = src.find(s => C.tempAt(s.temps, t) !== null), r = src.find(s => (t > T || !s.noPast) && C.rainIn(s.rain, t - H, t) !== null);
      if (c) { m.temps.push([t, C.tempAt(c.temps, t)]); if (t === h0) m.name = c.name; }
      if (r) m.rain.push({ a: t - H, b: t, mm: C.rainIn(r.rain, t - H, t) });
    }
    return m.temps.length || m.rain.length ? m : null;
  }
  function heat(T, src) {
    const near = D.gauges.filter(x => x.temps.length), g = D.temps.length ? { temps: D.temps, feels: near[0] ? near[0].feels : null, near } : null, top = mix(T, src), d0 = dayStart(T), d1 = d0 + 24 * H;
    const last = g ? g.temps[g.temps.length - 1] : null, live = last && T - last[0] < 3 * H;
    const cur = live ? last[1] : top ? C.tempAt(top.temps, T, H) : null;
    $('tNow').textContent = cur === null ? '–' : (Math.round(cur * 10) / 10) + '°C';
    $('tSub').textContent = live ? `${near.length > 1 ? `Worked out for your spot from ${near.length} weather stations around you` : `Measured at ${near[0].name}, ${dist(near[0].km)} away`}, at ${clock(last[0])}.` + (g.feels !== null ? ` Feels like ${deg(g.feels)} at ${near[0].name}.` : '') : top ? `Estimated by ${top.name}.` : '';
    $('tMsg').textContent = cur === null && pending ? 'Loading…' : '';
    const past = (g ? g.temps : top ? top.temps : []).filter(x => x[0] >= d0 && x[0] <= T);
    const rest = top ? top.temps.filter(x => x[0] > T && x[0] <= d1) : [];
    const ext = (a, f) => a.length ? a.reduce((m, x) => f(x[1], m[1]) ? x : m) : null;
    const lo = ext(past, (a, b) => a < b), hi = ext(past, (a, b) => a > b), pk = ext(rest, (a, b) => a > b);
    const cellOf = (n, x) => `<div><span class="small">${n}</span><b>${x ? deg(x[1]) : '–'}</b></div>`;
    $('temps').innerHTML = cellOf('Low today', lo) + cellOf('High today', hi) + cellOf('Still to come', pk);
    $('tTimes').textContent = [lo && `Lowest so far today ${deg(lo[1])} at ${clock(lo[0])}`, hi && `highest ${deg(hi[1])} at ${clock(hi[0])}`, pk && `warmest still to come today ${deg(pk[1])} at ${clock(pk[0])}`].filter(Boolean).join(', ') + '.';
    charts(T, g && { temps: g.temps, rainAt: (a, b) => C.blend(D.gauges.map(x => ({ km: x.km, v: C.rainIn(x.rain, a, b) }))) }, top);
  }

  // 24 hours back, 24 hours ahead: temperature and rain on the main screen, rain again with an hourly list behind the two rain numbers. Touch one to read an hour.
  function charts(T, g, top) {
    const h0 = Math.floor(T / H) * H, a = h0 - 23 * H, rows = [], l = loopNow(T), extra = l ? C.liveExtra(D.radar, D.gauges, l) : 0, seen = l && extra >= 0.05 ? C.loopRain(l.rates) : [];
    const live = (a, b) => Math.min(extra, seen.reduce((n, x) => n + x.mm * Math.max(0, Math.min(x.b, b) - Math.max(x.a, a)) / (x.b - x.a), 0)); // rain only the live radar has seen
    for (let t = a; t <= h0 + 24 * H; t += H) {
      const past = t <= T, use = past ? (g || top) : top;
      let r = use ? (use.rainAt ? use.rainAt(t - H, t) : C.rainIn(use.rain, t - H, t)) : null, c = use ? C.tempAt(use.temps, t) : null;
      if (past && g && top && c === null) c = C.tempAt(top.temps, t);
      if (l && t >= h0 && t <= h0 + H) { const v = live(t - H, t) + (past ? 0 : C.radarSoon(l, Math.max(T, t - H), t)); if (v >= 0.05) r = Math.max(r || 0, v); }
      rows.push({ t, r, c, past });
    }
    const cs = rows.map(r => r.c).filter(v => v !== null), rs = rows.map(r => r.r).filter(v => v !== null);
    const W = 360, L = 30, R = 6, X = i => L + (i + 0.5) * (W - L - R) / rows.length, bw = (W - L - R) / rows.length - 2;
    const ni = rows.filter(r => r.past).length, nx = (X(ni - 1) + X(ni)) / 2;
    const ticks = rows.map((r, i) => [r, i]).filter(([r]) => +fmt(r.t, { hour: 'numeric', hourCycle: 'h23' }) % 12 === 0)
      .map(([r, i]) => `<text x="${X(i)}" y="116" text-anchor="${i < 2 ? 'start' : i > rows.length - 3 ? 'end' : 'middle'}">${hr(r.t)}</text>`).join('');
    const grid = (v, y) => `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${L - 5}" y="${y + 4}" text-anchor="end">${v}</text>`;
    const nowL = `<line x1="${nx}" x2="${nx}" y1="6" y2="100" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    const svg = (label, body) => `<svg viewBox="0 0 ${W} 120" role="img" aria-label="${label}">${body}${nowL}${ticks}<line class="cur" y1="6" y2="100" stroke="var(--ink)" visibility="hidden"/></svg>`;
    const hint = '<div class="read small">Touch the chart to read an hour.</div>';
    const list = (head, val) => `<details><summary>Show every hour as a list</summary><table><tr><th>Hour to</th><th>${head}</th></tr>${rows.map(r => `<tr><td>${esc(fmt(r.t, { weekday: 'short' }))} ${hr(r.t)}${r.past ? '' : ' forecast'}</td><td>${val(r)}</td></tr>`).join('')}</table></details>`;
    const rainText = r => r.r === null ? 'no rain data' : C.mm(r.r) + ' mm';
    const show = (id, html, text, span = ' ') => {
      const box = $(id), was = box.querySelector('details'), open = was && was.open; box.innerHTML = html;
      if (open && box.querySelector('details')) box.querySelector('details').open = true;
      const pic = box.querySelector('svg'); if (!pic) return;
      pic.onpointermove = pic.onpointerdown = e => {
        const at = pic.getBoundingClientRect(), i = Math.max(0, Math.min(rows.length - 1, Math.floor(((e.clientX - at.left) * W / at.width - L) / ((W - L - R) / rows.length)))), r = rows[i], l = pic.querySelector('.cur');
        l.setAttribute('x1', X(i)); l.setAttribute('x2', X(i)); l.setAttribute('visibility', 'visible');
        box.querySelector('.read').textContent = `${fmt(r.t, { weekday: 'short' })}${span}${hr(r.t)}: ${text(r)}${r.past ? '' : ' (forecast)'}`;
      };
    };

    const max = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(m => m >= Math.max(0, ...rs)) || 1000, yr = v => 100 - 84 * v / max;
    const bars = rows.map((r, i) => {
      if (!r.r) return ''; const h = Math.max(1.5, 100 - yr(r.r)), q = Math.min(2, h, bw / 2), x = X(i) - bw / 2;
      return `<path d="M${x} 100V${100 - h + q}q0 ${-q} ${q} ${-q}h${bw - 2 * q}q${q} 0 ${q} ${q}V100z" fill="var(${r.past ? '--rain' : '--rain2'})"/>`;
    }).join('');
    const rain = measured => !rs.length ? '' : '<div class="chartTitle">Rain each hour, mm <span class="small">24 hours either side of now</span></div>' +
      svg('Rain each hour', grid(0, 100) + grid(max / 2, yr(max / 2)) + grid(max, yr(max)) + bars) +
      `<div class="key small"><span><i style="background:var(--rain)"></i>${g ? measured : 'Estimated'}</span><span><i style="background:var(--rain2)"></i>Forecast</span></div>` + hint;
    show('rainChart', rain('Measured'), rainText, ', hour to ');
    for (const id of ['pastChart', 'nextChart']) show(id, rs.length ? rain('From gauges around you') + list('Rain', r => r.r === null ? '–' : C.mm(r.r) + ' mm') : '', rainText, ', hour to ');

    const lo = Math.floor((Math.min(...cs) - 1) / 5) * 5, hi = Math.ceil((Math.max(...cs) + 1) / 5) * 5, yt = v => 100 - 84 * (v - lo) / (hi - lo);
    const path = f => { let up = false, d = ''; rows.forEach((r, i) => { if (r.c === null || !f(i)) { up = false; return; } d += (up ? 'L' : 'M') + X(i).toFixed(1) + ' ' + yt(r.c).toFixed(1); up = true; }); return d; };
    show('tempChart', !cs.length ? '' : '<div class="chartTitle">Temperature, °C <span class="small">dashed is forecast</span></div>' +
      svg('Temperature each hour', grid(lo, 100) + grid(hi, 16) + grid((lo + hi) / 2, 58) +
        `<path d="${path(i => i < ni)}" fill="none" stroke="var(--heat)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><path d="${path(i => i >= ni - 1)}" fill="none" stroke="var(--heat)" stroke-width="2" stroke-dasharray="4 4"/>`) + hint, r => deg(r.c));
    show('tempList', !cs.length ? '' : list('Temperature', r => deg(r.c)));
  }

  // ---- rain radar and maps ----
  const maps = window.rainMaps = window.RainMaps({ fetchText, now, get, put, clock, nineAm: t => nineAm(t), dayFile: t => dayFile(t), hrs, day: t => fmt(t, { weekday: 'short', day: 'numeric', month: 'short' }), rainRadar: () => D && D.radar && D.radar.id });
  // The forecast map comes from one model: the best scored of the eight here
  const mapModel = src => (src.find(s => C.MODELS.some(m => m[0] === s.id)) || { id: 'ecmwf_ifs025', name: 'ECMWF' });
  function rainMaps(src, P, N) {
    const m = mapModel(src); $('mapNote').textContent = N ? `The map is ${m.name}'s forecast, so it won't always match the number.` : '';
    if (!D.at || pending || longer || filling === D) return;
    const r = S.range, list = []; if (r) for (let n = dayNo(r[0]); n <= dayNo(r[1]); n++) list.push([midnight(keyOf(n)), midnight(keyOf(n + 1))]);
    maps.update({ place: D.place, P, N, range: r ? rangeTimes() : null, dayList: list, model: m.id, gauges: D.gauges, timing, ready: D.at });
  }

  // ---- storm clock ----
  // Forecasts are hourly, so the countdown runs in minutes, not seconds
  const until = ms => { const m = Math.max(0, Math.round(ms / 60e3)); return m < 60 ? m + ' min' : m < 48 * 60 ? Math.floor(m / 60) + ' h ' + m % 60 + ' min' : Math.floor(m / 1440) + ' days ' + Math.floor(m % 1440 / 60) + ' h'; };
  const LOOK = 3; // days ahead
  function storm(T, src) {
    const path = D.path && !D.path.lost ? D.path : null, c = pending && !D.at ? null : C.stormClock(src, D.storms || [], path, T, T + LOOK * DAY), blank = pending ? 'Loading…' : 'No forecast';
    const none = 'None in sight', dayOf = d => d.a <= T ? 'Today' : fmt(d.a, { weekday: 'long' });
    const row = (name, x, extra, few) => {
      const soon = x && (x.now || x.t - T < 60e3), text = !x ? extra ? extra[0] : none : x.now ? 'Now' : soon ? 'Within the hour' : until(x.t - T);
      const sub = x ? (soon ? '' : (x.radar ? 'about ' : 'from about ') + when(x.radar ? Math.round(x.t / 300e3) * 300e3 : x.t) + ', ') + (x.radar ? (x.now ? 'raining here' : 'heading this way') : x.sure ? 'likely' : 'possible') + (x.why ? ', ' + x.why : '') : extra ? extra[1] : `next ${LOOK} days` + (few ? ', few sources answered' : '');
      return `<div><span>${name}<span>${esc(sub)}</span></span><span><b>${esc(text)}</b></span></div>`;
    };
    const wait = n => `<div><span>${n}</span><span><b>–</b></span></div>`, names = ['First rain', 'Storm', 'Bad weather'];
    if (!c || !c.known && !c.models && !c.seen) { $('clock').innerHTML = names.map(wait).join('') + `<span class="small">${blank}</span>`; $('stormSub').textContent = blank; return; }
    const said = c.said ? [dayOf(c.said), 'possible, from the local forecast, no time given'] : null, gone = ['–', blank];
    $('clock').innerHTML = row(names[0], c.rain, c.known || c.seen ? null : gone) + row(names[1], c.storm, said || (c.models ? null : gone), c.models < 3) + row(names[2], c.bad, said ? [said[0], 'possible storm, no time given'] : c.models ? null : gone, c.models < 3);
    const p = c.seen, radar = !D.path ? (pending ? 'Checking the radar…' : 'No radar close enough to watch rain coming.') : !path ? "The radar is on, but the rain on it is too patchy to follow." : !p ? 'The radar picture is too old to use.'
      : p.dry ? `At ${clock(p.t)} the radar showed no rain within about 130 km.` : p.at === null ? `At ${clock(p.t)} the radar showed rain about, but none heading here in the next hour.`
        : p.at <= p.t ? `At ${clock(p.t)} the radar showed rain over you.` : `At ${clock(p.t)} the radar showed ${p.heavy ? 'heavy rain' : 'rain'} heading here at about ${Math.round(p.speed / 5) * 5} km/h.`;
    const why = (n, x) => x && x.of ? `<div class="ln"><span>${n}, ${esc(when(x.t))}</span><b>${x.hit.length} of ${x.of} sources</b></div>` : '';
    $('stormSub').innerHTML = `<div>${esc(radar)}</div>` + (c.said ? `<div>The Bureau says ${c.said.a <= T ? 'today' : esc(fmt(c.said.a, { weekday: 'long' }))}: ${esc(c.said.words)}</div>` : '') +
      `<div class="lines">${why('Storm', c.storm)}${why('Bad weather', c.bad)}</div>` +
      `<p class="small">Up to an hour ahead, first rain comes from following the radar. Beyond that, times come from hourly forecasts, so they can be out by hours, and storms are the hardest to time. "Possible" is when at least a quarter of the sources agree, and "likely" is when half do. Bad weather means a storm, 4 mm of rain in an hour, or gusts of 60 km/h.</p><p class="small">This isn't a warning service. Check bom.gov.au for warnings.</p>`;
  }
  // Keep the countdown moving, and look at the radar again every 5 minutes while the app is on screen
  let looked = 0;
  setInterval(() => {
    if (document.hidden || !D || !D.at || pending || infoOpen()) return;
    storm(now(), D.sources); maps.live();
    if (now() - D.at > 10 * 60e3 && now() - started > 60e3) return start(); // everything, every 10 minutes
    const d = D; if (now() - looked < 5 * 60e3 || now() - d.at < 5 * 60e3 || !C.states(d.place.lat, d.place.lon).length || !loopRadars(d.place).length) return;
    looked = now(); radarLoop(d.place).then(r => { if (D === d) { d.path = r; if (!document.activeElement || document.activeElement.tagName !== 'INPUT') draw(); } }, () => { });
  }, 20e3);

  // ---- washing ----
  const when = t => t === dayStart(dayStart(now()) + 36 * H) ? 'midnight tonight' : clock(t).replace(':00', '') + (dayStart(t) === dayStart(now()) ? '' : dayStart(t) === dayStart(dayStart(now()) + 36 * H) ? ' tomorrow' : ' on ' + fmt(t, { weekday: 'long' }));
  const half = t => Math.ceil(t / (H / 2)) * H / 2; // drying times are estimates, so round up to the half hour
  function wash(T, src) {
    const g = D.gauges.find(x => x.air && T - x.air.t < 3 * H), last = spotNow(1, T), wet = rainingNow(T) || last && T - last.end < 1.5 * H && last.mm >= 0.2;
    const path = D.path && !D.path.lost && T - D.path.t < 25 * 60e3 ? D.path : null, air = [D.air, D.airMet].find(a => a && a.length), w = pending && !D.at ? null : C.washing(src, air, T, g ? g.air : null, wet, path && path.at);
    $('washBig').textContent = w ? { yes: 'Yes', maybe: 'Maybe', no: 'No' }[w.state] : '–';
    if (!w) { $('washMsg').textContent = pending ? 'Loading…' : 'No humidity or rain forecast right now.'; $('washSub').textContent = $('washMsg').textContent; return; }
    const soon = w.could !== null && w.could - T < H, rain = w.could === null ? '' : w.likely === w.could ? 'rain is likely' : 'rain could start';
    const off = w.could === null ? 'No rain expected in the next 2 days.' : soon ? '' : `Get it off by ${when(w.could)}, when ${rain}.`;
    const dry = w.dry === null ? "It won't dry in the next 2 days." : `Dry by about ${when(half(w.dry))}`;
    $('washMsg').textContent = w.state === 'yes' ? `${dry}. ${off}`
      : (w.dry === null ? dry : `It needs until about ${when(half(w.dry))}` + (soon ? `, and ${rain} within the hour.` : w.state === 'maybe' && w.wet ? ', but it rained in the last hour.' : w.chance ? `, and the local forecast gives a ${w.chance}% chance of rain.` : '.')) + (off ? ' ' + off : '');
    const ln = (a, b) => `<div class="ln"><span>${a}</span><b>${esc(b)}</b></div>`, n = w.now;
    $('washSub').innerHTML = `<div>${esc($('washMsg').textContent)}</div><div class="lines">` +
      ln('Everyday clothes dry by', w.dry === null ? 'Over 2 days' : when(half(w.dry))) + ln('Towels and jeans dry by', w.heavy === null ? 'Over 2 days' : when(half(w.heavy))) +
      ln('Rain could start', w.could === null ? 'Not in 2 days' : soon ? 'Within the hour' : when(w.could)) + ln('Rain likely', w.likely === null ? 'Not in 2 days' : w.likely - T < H ? 'Within the hour' : when(w.likely)) +
      ln('Humidity now', Math.round(n[2]) + '%') + ln('Temperature now', deg(n[1])) + ln('Wind now', Math.round(n[3] * 3.6) + ' km/h') + '</div>' +
      `<p class="small">Drying time is an estimate from humidity, temperature, wind and sun over the coming hours, for spun washing spaced out on an outdoor line. Shade, a sheltered yard or a crowded line will take longer. "Rain could start" is when at least a quarter of the hourly sources have rain. "Likely" is when half do, or a quarter on a day the Bureau gives at least a 50% chance.</p>`;
  }

  const official = (s, T) => !s.days ? '' : s.days.filter(d => d.b > T).slice(0, 3).map((d, i) =>
    `<div>${d.a <= T ? 'Rest of today' : fmt(d.a, { weekday: 'long' })}: ${esc([d.range, d.pop === null ? '' : d.pop + '% chance of rain'].filter(Boolean).join(', '))}. ${esc(d.words)}</div>`).join('') +
    (s.daily ? '<div>The Bureau gives one range for each day, so the numbers above use the middle of it. The other sources decide which hours it falls in.</div>' : '');
  const opened = new Set();
  $('sources').addEventListener('toggle', e => { const k = e.target.dataset.id; if (k) e.target.open ? opened.add(k) : opened.delete(k); }, true);
  function ranks(T, src, est, fc, P, N) {
    $('srcHead').textContent = N ? `Rain in the next ${hrs(N)}. Tap a source for more.` : 'Tap a source for more.';
    const c = D.checked, any = src.some(s => s.acc);
    $('rankNote').textContent = !src.length ? (pending ? 'Loading…' : 'No sources answered.')
      : any && !c ? 'No rain gauge answered, so this is a weaker check. The score out of 100 compares each source\'s forecast from a day earlier with the middle of what all the sources now say happened.'
        : any ? `${!src[0].local ? (src.some(s => s.demoted) ? 'The local forecast has lost first place, because over at least 10 days of checks another source did clearly better. ' : '') : 'Your local forecast, from the Bureau, comes first. It only moves down if at least 10 days of checks show another source doing clearly better. '}Score out of 100: each source's forecast from a day earlier against what the ${c.name} gauge (${dist(c.km)} away) then measured. Rain counts for 70, temperature for 30.`
        : pending ? 'Checking accuracy…' : "The app couldn't check accuracy this time, so apart from any local forecast these are in no particular order.";
    $('sources').innerHTML = src.map((s, i) => {
      const a = s.acc, t = C.tempAt(s.temps, T, 2 * H);
      const why = a ? `${a.wet ? `Right about wet or dry ${Math.round(a.hit * 100)}% of the time. Rain out by ${a.rainErr.toFixed(1)} mm per 3 hours` : 'No rain fell while it was being checked'}. Temperature out by ${a.tempErr.toFixed(1)}°. Checked over ${a.hours} hours.`
        : any ? 'Not scored yet. The app scores it from forecasts it saves each time you open it.' : '';
      return `<details class="src" data-id="${s.id}" ${opened.has(s.id) ? 'open' : ''}><summary class="srcTop"><span class="n">${i + 1}</span><span class="nm">${esc(s.name)}</span><span class="sc">${fc[i] === null ? '–' : C.mm(fc[i]) + ' mm'}</span></summary>
        <div class="srcIn"><div class="small">${esc(s.note)}${a ? `. Score ${a.score}` : ''}</div><div class="vals"><div><span class="small">Last ${short(P)}</span><b>${est[i] === null ? '–' : C.mm(est[i]) + ' mm'}</b></div><div><span class="small">Next ${short(N)}</span><b>${fc[i] === null ? '–' : C.mm(fc[i]) + ' mm'}</b></div><div><span class="small">Now</span><b>${deg(t)}</b></div></div>
        <div class="small">${official(s, T)}${why}</div></div></details>`;
    }).join('') + (D.failed && D.failed.length ? `<p class="small">Didn't answer: ${esc(D.failed.join(', '))}.</p>` : '');
  }

  // ---- favourites: a location plus the rain times ----
  const isOn = f => S.place && (f.place.gps ? S.place.gps : !S.place.gps && same(f.place, S.place)) && f.past === pastH() && f.next === nextH();
  function favs() {
    $('favs').hidden = !S.favs.length;
    $('favs').innerHTML = S.favs.map((f, i) => `<button data-i="${i}" class="${isOn(f) ? 'on' : ''}">${esc(f.name)}</button>`).join('');
  }
  function useFav(f) {
    for (const [k, std] of [['past', [1, 24]], ['next', [1, 8]]]) {
      const c = !std.includes(f[k]); S[k + 'Custom'] = c; S[k + (c ? 'C' : '')] = f[k];
    }
    if (f.place.gps) { save(); reach(); draw(); gps(); } else setPlace(f.place);
  }
  $('favs').onclick = e => { const f = S.favs[e.target.dataset.i]; if (f) useFav(f); };
  function favList() {
    $('favList').innerHTML = S.favs.map((f, i) => `<div class="fv"><div><b>${esc(f.name)}</b><br><span class="small">${f.place.gps ? 'Where I am' : esc(f.place.name)}, last ${short(f.past)}, next ${short(f.next)}</span></div><button data-i="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></div>`).join('');
    $('favAdd').disabled = !S.place; $('favName').value = S.place ? (S.place.gps ? 'Where I am' : S.place.name.split(',')[0]) : '';
  }
  $('favList').onclick = e => { if (e.target.dataset.i !== undefined) { S.favs.splice(+e.target.dataset.i, 1); save(); favList(); favs(); } };
  $('favAdd').onclick = () => {
    if (!S.place) return;
    const n = $('favName').value.trim() || S.place.name, f = { name: n, place: Object.assign({}, S.place), past: pastH(), next: nextH() };
    const i = S.favs.findIndex(x => x.name === n); if (i < 0) S.favs.push(f); else S.favs[i] = f;
    save(); favList(); favs();
  };

  // ---- location ----
  function setPlace(p) { S.place = p; save(); say(''); if (D && !same(D.place, p)) D = null; close(); load(); draw(); }
  let locating = false;
  function gps() {
    if (!window.Native) return say('GPS only works in the app.');
    close(); locating = true; say('Finding where you are…'); window.Native.getLocation();
  }
  window.onLocation = (lat, lon, name) => { if (!locating) return; locating = false; setPlace({ gps: true, lat, lon, name: name || lat.toFixed(3) + ', ' + lon.toFixed(3) }); };
  window.onLocationError = t => { locating = false; say(t + (S.place && D ? ' Still showing ' + S.place.name + '.' : '')); draw(); };
  const open = () => { $('locPage').classList.add('open'); $('q').value = ''; $('hits').innerHTML = ''; favList(); };
  const close = () => $('locPage').classList.remove('open');
  $('place').onclick = open; $('locClose').onclick = close; $('useGps').onclick = gps;
  $('refresh').onclick = () => S.place && S.place.gps ? gps() : S.place ? load() : open();
  let qt = 0, qn = 0, hits = [];
  const showHits = (h, t) => { hits = h; $('hits').innerHTML = h.map((x, i) => `<button class="hit" data-i="${i}"><b>${esc(x.name)}</b><span class="small">${esc(x.sub)}</span></button>`).join('') || `<p class="small">${esc(t || '')}</p>`; };
  $('q').oninput = () => {
    clearTimeout(qt); const q = $('q').value.trim(), me = ++qn, m = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
    if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return showHits([{ name: (+m[1]).toFixed(3) + ', ' + (+m[2]).toFixed(3), sub: 'Use these coordinates', lat: +m[1], lon: +m[2] }]);
    if (q.length < 3) return showHits([]);
    qt = setTimeout(() => fetchJson('https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&name=' + encodeURIComponent(q)).then(j => {
      if (me !== qn) return;
      const r = (j.results || []).map(x => ({ name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude, au: x.country_code === 'AU' }));
      showHits(r.filter(x => x.au).concat(r.filter(x => !x.au)), 'No places found. Check the spelling, or type coordinates.');
    }).catch(() => { if (me === qn) showHits([], "Couldn't search. Check your internet connection."); }), 350);
  };
  $('hits').onclick = e => { const b = e.target.closest('[data-i]'), h = b && hits[b.dataset.i]; if (h) setPlace({ name: h.name, lat: h.lat, lon: h.lon }); };
  // Tapping a number opens the page about it
  const infoOpen = () => [...document.querySelectorAll('.info.open')].pop();
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open]'), c = e.target.closest('[data-close]');
    if (o) { const p = $(o.dataset.open); p.classList.add('open'); p.querySelector('.in').scrollTop = 0; } else if (c) c.closest('.page').classList.remove('open');
  });
  window.onBack = () => { const i = infoOpen(); if (i) { i.classList.remove('open'); return true; } if ($('dayPage').classList.contains('open')) { closeDays(); return true; } if (!$('locPage').classList.contains('open')) return false; close(); return true; };

  // ---- updates ----
  // Android 12 and later: a new version downloads by itself and installs when the app leaves the screen, once the person has
  // allowed installs. Otherwise there's an Update button.
  const NV = window.Native; let upd = null, act = null;
  const banner = (t, b, f) => { $('updTxt').textContent = t; $('updGo').textContent = b || ''; $('updGo').hidden = !b; act = f; $('upd').hidden = !t; };
  function updates() {
    if (!NV) return;
    if (NV.canInstallQuietly() && !NV.canInstall()) return banner('Allow Rain Check to install its own updates. You only need to do this once.', 'Allow', () => NV.allowInstalls());
    if (!upd) return banner('');
    const v = 'Version ' + upd.versionName;
    if (NV.canInstallQuietly() && NV.refused() !== upd.versionCode) { NV.prepareUpdate(upd.file, upd.versionCode); return banner(v + ' will install when you leave the app. ' + (upd.notes || '')); }
    banner(v + ' is ready. ' + (upd.notes || ''), 'Update', () => NV.installUpdate(upd.file));
  }
  window.onUpdateInfo = t => { try { const u = JSON.parse(t); if (u.versionCode > NV.versionCode()) { upd = u; updates(); } } catch (e) { } };
  window.onUpdateProgress = t => { $('updTxt').textContent = t; };
  $('updGo').onclick = () => act && act();

  // ---- start, and refresh when reopened after 10 minutes ----
  const last = get('last', null); if (last && S.place && same(last.place, S.place)) D = Object.assign(empty(last.place), last);
  if (S.range && !S.range.every(inReach)) { S.range = null; save(); }
  let started = 0, checked = 0;
  const check = () => { if (!NV) return; updates(); if (now() - checked > 10 * 60e3) { checked = now(); NV.checkUpdate(); } };
  function start() {
    started = now();
    if (!S.place) return; if (S.place.gps && window.Native) { load(); gps(); } else load();
  }
  window.onShow = () => { check(); if (now() - started > 10 * 60e3) start(); else draw(); };
  draw(); start(); if (!S.place) open();
  check();
})();
