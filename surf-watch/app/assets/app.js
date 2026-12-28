(function () {
  const C = window.Core, H = C.H, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const now = () => window.TEST_NOW || Date.now();
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const AREA = {}; for (const [k, a] of Object.entries(window.AREAS)) AREA[k] = { lat: a[0], lon: a[1], tide: a[2], tideName: a[3], zone: a[4], uv: a[5], stations: a[6], tz: a[7] ? 'Australia/Sydney' : 'Australia/Brisbane' };
  const BEACHES = window.BEACHES.map((b, i) => ({ i, name: b[0], place: b[1], lat: b[2], lon: b[3], area: b[4], face: b[5], from: b[6], to: b[7], kind: b[8], river: !!b[9], a: AREA[b[4]] }));
  const FERRY = { lat: -27.5245, lon: 153.2845, more: 75 }; // Toondah Harbour, Cleveland, then about 50 minutes on the ferry and 25 across North Stradbroke
  const FAR = 6 * 60; // minutes; further than this from every beach means the app doesn't cover the place

  // ---- settings, saved on every change ----
  let S = Object.assign({ place: null, range: 1, sort: 'near' }, get('settings', {}));
  const save = () => put('settings', S);

  // ---- network ----
  let fid = 0; const waiting = {};
  const fetchText = url => window.Native ? new Promise((ok, no) => { waiting[++fid] = [ok, no]; window.Native.fetch(fid, url); }) : Promise.reject(new Error('Only works in the app'));
  window.onFetch = (id, good, text) => { const w = waiting[id]; delete waiting[id]; if (w) good ? w[0](text) : w[1](new Error(text)); };
  const fetchJson = url => fetchText(url).then(JSON.parse);
  const within = (p, ms) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('slow')), ms))]);

  // ---- drive times, kept for a week for the same spot ----
  let drive = get('drive', null), driving = null;
  const same = (a, b, d) => a && b && C.km(a.lat, a.lon, b.lat, b.lon) < (d || 1);
  function drives(p) {
    if (drive && drive.n === BEACHES.length && same(drive.place, p, 2) && now() - drive.at < 7 * 24 * H) return Promise.resolve();
    if (driving && same(driving.p, p, 2)) return driving.job;
    drive = null;
    // Only beaches that could be within the longest range are asked about
    const L = BEACHES.filter(b => C.km(p.lat, p.lon, b.lat, b.lon) < 500);
    if (!L.length) return Promise.resolve();
    const url = 'https://router.project-osrm.org/table/v1/driving/' + [p].concat(L, FERRY).map(x => x.lon.toFixed(4) + ',' + x.lat.toFixed(4)).join(';') + '?sources=0&annotations=duration';
    const job = within(fetchJson(url), 12000).then(j => { const m = C.parseDrive(j, L.length + 1), port = m[L.length], min = BEACHES.map(() => null); L.forEach((b, i) => { min[b.i] = b.kind !== 'ferry' ? m[i] : port === null ? null : port + FERRY.more; }); drive = { place: p, at: now(), n: BEACHES.length, min }; put('drive', drive); }).catch(() => { }).then(() => { driving = null; });
    driving = { p, job };
    return job;
  }
  const known = b => drive && same(drive.place, S.place, 2) && drive.min[b.i] !== null;
  const minutes = b => known(b) ? drive.min[b.i] : (b.kind === 'ferry' ? C.roughDrive(C.km(S.place.lat, S.place.lon, FERRY.lat, FERRY.lon)) + FERRY.more : C.roughDrive(C.km(S.place.lat, S.place.lon, b.lat, b.lon)));
  const inRange = () => S.place ? BEACHES.filter(b => minutes(b) <= S.range * 60) : [];

  // ---- weather. Each area's data is kept, so changing the range only fetches what's new.
  // D: {at, waves:{area}, wind:{area}, rain:{area} (forecast), gauges:{number}, nsw:[swim sites], tides:{place}, stations, uv:{Q,N}, coast:{Q,N}, buoys, warn} ----
  const blank = () => ({ at: 0, waves: {}, wind: {}, rain: {}, gauges: {}, nsw: [], tides: {}, stations: {}, uv: {}, coast: {}, buoys: [], warn: {} });
  let D = blank(), run = 0, busy = false, stale = false;
  const state = a => a.zone[0]; // Q or N
  const FILES = { Q: { obs: 'IDQ60920', uv: ['IDQ10605', 'IDQ10606'], coast: 'IDQ11290', warn: 'IDZ00056.warnings_qld' }, N: { obs: 'IDN60920', uv: ['IDN11100'], coast: 'IDN11001', warn: 'IDZ00054.warnings_nsw' } };
  const bom = f => fetchText('https://reg.bom.gov.au/fwo/' + f + '.xml');
  async function load() {
    if (!S.place) return;
    const me = ++run, T = now(), p = S.place; busy = true; draw();
    await drives(p); if (me !== run) return; draw();
    const N = stale || T - D.at > 20 * 60e3 ? Object.assign(blank(), { at: T, tides: D.tides }) : D; stale = false;
    const keys = [...new Set(inRange().map(b => b.area))], fresh = N !== D, failed = new Set(), asked = new Set(), jobs = [];
    const job = (what, p2) => jobs.push(p2.catch(() => { failed.add(what); }));
    const need = keys.filter(k => !N.waves[k]), windy = keys.filter(k => !N.wind[k]);
    const at = L => 'latitude=' + L.map(x => x.lat.toFixed(3)).join(',') + '&longitude=' + L.map(x => x.lon.toFixed(3)).join(',');
    const marine = (L, vars, days) => fetchJson('https://marine-api.open-meteo.com/v1/marine?' + at(L) + '&hourly=' + vars.join(',') + '&forecast_days=' + days + '&timeformat=unixtime&timezone=Australia%2FBrisbane').then(j => [].concat(j));
    if (need.length) job('waves', marine(need.map(k => AREA[k]), C.WAVES, 4).then(j => need.forEach((k, i) => { N.waves[k] = C.parseWaves(j[i]); })));
    // Wind is forecast at the first beach of each area, because it changes quickly away from the shore
    const shore = k => BEACHES.find(b => b.area === k);
    if (windy.length) job('wind', fetchJson('https://api.open-meteo.com/v1/forecast?' + at(windy.map(shore)) + '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation&past_days=3&forecast_days=4&timeformat=unixtime&timezone=Australia%2FBrisbane')
      .then(j => [].concat(j).forEach((x, i) => { N.wind[windy[i]] = C.parseWindOM(x).filter(w => w.t > T - 24 * H); N.rain[windy[i]] = C.parseRainOM(x); }))
      .catch(() => Promise.all(windy.map(k => fetchJson('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + shore(k).lat.toFixed(3) + '&lon=' + shore(k).lon.toFixed(3)).then(j => { N.wind[k] = C.parseWindMet(j); N.rain[k] = C.parseRainMet(j); })))));
    for (const a of new Set(keys.map(k => AREA[k]))) {
      const L = N.tides[a.tide]; if (L && L.length && L[0].t < T - 24 * H && L[L.length - 1].t > T + 72 * H || asked.has(a.tide)) continue;
      const d = new Date(T - 38 * H + 10 * H), dd = [d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear()].map(x => String(x).padStart(2, '0')).join('-');
      asked.add(a.tide);
      job('tides', fetchText(`https://reg.bom.gov.au/australia/tides/print.php?aac=${a.tide}&type=tide&date=${dd}&region=${a.tide.slice(0, 3)}&tz=${encodeURIComponent(a.tz)}&days=7`).then(h => { const x = C.parseTides(h); if (!x.length) throw new Error('no tides'); N.tides[a.tide] = x; }));
    }
    for (const s of new Set(keys.map(k => state(AREA[k])))) {
      if (!fresh && N.coast[s]) continue;
      const F = FILES[s], mine = Object.values(AREA).filter(a => state(a) === s);
      job('stations', bom(F.obs).then(x => { const all = C.parseStations(x); mine.forEach(a => a.stations.forEach(w => { if (all[w]) N.stations[w] = all[w]; })); }));
      F.uv.forEach(f => job('uv', bom(f).then(x => mine.forEach(a => { const u = C.parseUv(x, a.uv); if (u.length) N.uv[a.uv] = u; }))));
      job('coast', bom(F.coast).then(x => { N.coast[s] = {}; mine.forEach(a => { N.coast[s][a.zone] = C.parseCoast(x, a.zone); }); }));
      job('warnings', bom(F.warn).then(x => { N.warn[s] = C.surfWarnings(x); }));
    }
    for (const w of new Set(keys.flatMap(k => (window.GAUGES[k] || []).map(x => state(AREA[k]) + x)))) {
      const n = w.slice(1); if (N.gauges[n]) continue;
      const s = n === '94592' ? 'Q' : w[0]; // Coolangatta's gauge serves the Tweed too
      job('gauges', fetchJson(`https://reg.bom.gov.au/fwo/ID${s}60910/ID${s}60910.${n}.json`).then(j => { const x = C.parseGauge(j); if (x) N.gauges[n] = x; }));
    }
    if (keys.some(k => state(AREA[k]) === 'N') && !N.nsw.length) job('nsw', within(fetchJson('https://api.beachwatch.nsw.gov.au/public/sites/geojson'), 15000).then(j => { N.nsw = C.parseBeachwatch(j).filter(x => x.lat > -30.6); }));
    if (fresh && keys.length) job('buoys', within(fetchText('https://apps.des.qld.gov.au/data-sets/waves/wave-7dayopdata.csv').then(c => {
      const L = C.parseBuoys(c, T).filter(b => b.lat < -23.5); if (!L.length) throw new Error('no buoys');
      return marine(L, ['wave_height'], 1).then(j => { L.forEach((b, i) => { const h = j[i].hourly, k = h.time.reduce((a, t, n) => Math.abs(t * 1000 - b.t) < Math.abs(h.time[a] * 1000 - b.t) ? n : a, 0); b.model = h.wave_height[k] || 0; }); N.buoys = L; });
    }), 20000));
    await Promise.all(jobs); if (me !== run) return;
    busy = false;
    if (failed.has('waves') && failed.has('wind') && keys.length) { // nothing useful arrived: keep what was there
      say(D.at ? "Couldn't reach the weather services. This is from " + clock(D.at) + '.' : "Couldn't reach the weather services. Check your internet connection, then tap Refresh.");
    } else {
      // A service that didn't answer this time leaves its last answer in place
      if (fresh) for (const [what, k] of [['waves', 'waves'], ['wind', 'wind'], ['stations', 'stations'], ['uv', 'uv'], ['coast', 'coast'], ['gauges', 'gauges']]) if (failed.has(what)) N[k] = Object.assign({}, D[k], N[k]);
      D = N; put('last', D);
      const words = { waves: 'waves', wind: 'wind forecast', tides: 'some tides' }, w = Object.keys(words).filter(k => failed.has(k)).map(k => words[k]);
      say(w.length ? "Couldn't get the " + w.join(' or ') + ' just now. Tap Refresh to try again.' : '');
    }
    draw();
  }

  // ---- everything about one beach at one time ----
  function buoyFor(b) { return b.kind === 'bay' ? null : D.buoys.map(x => ({ x, km: C.km(b.lat, b.lon, x.lat, x.lon) })).filter(y => y.km < 40 && y.x.lat > b.lat - 0.5).sort((p, q) => p.km - q.km).map(y => Object.assign({ km: y.km }, y.x))[0] || null; }
  function station(b) { for (const w of b.a.stations) { const s = D.stations[w]; if (s && now() - s.t < 2 * H) return Object.assign({ km: C.km(b.lat, b.lon, s.lat, s.lon) }, s); } return null; }
  function uvDay(b, t) { return (D.uv[b.a.uv] || []).find(u => t >= u.from && t < u.to) || null; }
  // How clean the water is likely to be. With two gauges the wetter one counts, because rain anywhere nearby runs into the same water.
  function swimSite(b) { const n = window.SWIM_SITES[b.name + ', ' + b.place] || window.SWIM_SITES[b.name]; return n && state(b.a) === 'N' && D.nsw.find(x => x.name === n && C.km(b.lat, b.lon, x.lat, x.lon) < 3) || null; }
  function waterAt(b, t) {
    const g = (window.GAUGES[b.area] || []).map(w => D.gauges[w]).filter(Boolean), m = D.rain[b.area], s = swimSite(b), T = now();
    const all = (g.length ? g : [null]).map(x => ({ g: x, day: C.rainBetween(x, m, t - 24 * H, t), three: C.rainBetween(x, m, t - 72 * H, t) })).filter(r => r.day !== null && r.three !== null).sort((p, q) => q.three - p.three)[0] || { g: null, day: null, three: null };
    const today = s && s.level !== null && T - s.at < 30 * H && dayKey(t, b.a.tz) === dayKey(T, b.a.tz);
    const w = C.water(b, all.day, all.three, s && { level: today ? s.level : null, failed: s.stars !== null && s.stars > 0 && s.stars <= 2 && T - s.tested < 10 * 24 * H });
    return w && Object.assign(w, { gauge: all.g, site: s });
  }
  function at(b, t) {
    const T = now(), s = station(b), wind = C.windAt(D.wind[b.area], s, s ? s.km : 0, t, T), row = C.nearest(D.waves[b.area], t), fix = C.buoyFix(buoyFor(b), t, T), u = uvDay(b, t);
    return { wind, surf: C.surf(b, row, wind, fix), swell: C.swell(row, fix), tide: C.tideAt(D.tides[b.a.tide], t), uv: C.uvAt(t, b.lat, b.lon, u && u.max), water: waterAt(b, t) };
  }

  // ---- words ----
  const fmt = (t, o, tz) => new Intl.DateTimeFormat('en-AU', Object.assign({ timeZone: tz || 'Australia/Brisbane' }, o)).format(t);
  const home = () => { try { return new Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'Australia/Brisbane'; } };
  const clock = (t, tz) => fmt(t, { hour: 'numeric', minute: '2-digit' }, tz || home()).replace(':00', '').replace(/\s/g, ' ');
  const odd = b => fmt(now(), { hour: 'numeric', minute: '2-digit' }, b.a.tz) !== fmt(now(), { hour: 'numeric', minute: '2-digit' }, home()); // the beach keeps different time
  const local = (t, b) => clock(t, b.a.tz) + (odd(b) ? (b.a.tz === 'Australia/Sydney' ? ' NSW' : ' Qld') : '');
  const dayKey = (t, tz) => fmt(t, { year: 'numeric', month: '2-digit', day: '2-digit' }, tz);
  const long = m => m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : '');
  const drove = b => { const m = known(b) ? minutes(b) : Math.max(5, Math.round(minutes(b) / 5) * 5); return (known(b) ? '' : 'about ') + long(m); };
  const hours = h => h === 0.5 ? '30 min' : h === 1 ? '1 hour' : h + ' hours';
  const say = t => { $('msg').textContent = t; $('msg').hidden = !t; };
  window.onNote = say;
  const m1 = v => v.toFixed(1), height = s => s.hi < 0.3 ? 'Flat' : s.lo === s.hi ? m1(s.hi) + ' m' : m1(s.lo) + '–' + m1(s.hi);
  const arrow = (d, w) => `<svg class="arr" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1L12 12L7 9.2L2 12Z" fill="currentColor" transform="rotate(${Math.round(d + 180)} 7 7)"/></svg>`;
  const called = b => BEACHES.filter(x => x.name === b.name).length > 1 ? b.name + ', ' + b.place : b.name;

  // ---- the five boxes ----
  function cells(b, x) {
    const c = (k, big, sub, cls) => `<div class="cell ${cls || ''}"><i>${k}</i><b>${big}</b><span>${sub}</span></div>`, none = k => c(k, '–', 'no data');
    const w = x.wind, s = x.surf, sw = x.swell, t = x.tide, u = Math.round(x.uv);
    return '<div class="cells">' + [
      w ? c('Wind km/h', Math.round(w.speed) + ' ' + arrow(w.dir), C.windWord(w.speed) + (w.speed >= 3 ? ', ' + C.compass(w.dir) : ''), w.speed >= 38 ? 'bad' : w.speed >= 25 ? 'warn' : '') : none('Wind'),
      s ? c('Surf', height(s), s.hi < 0.3 ? (b.kind === 'bay' ? 'sheltered' : 'no waves') : s.size + (s.state ? ', ' + s.state : '')) : none('Surf'),
      b.kind === 'bay' ? c('Swell', '–', 'none here') : sw ? c('Swell', m1(sw.h) + ' m', Math.round(sw.period) + ' s, ' + C.compass(sw.dir)) : none('Swell'),
      t ? c('Tide', m1(t.h) + ' m ' + (t.rising ? '↑' : '↓'), (t.rising ? 'Coming in, high ' : 'Going out, low ') + local(t.next.t, b)) : none('Tide'),
      c('UV', u, C.uvWord(u), u >= 11 ? 'bad' : u >= 8 ? 'warn' : '')
    ].join('') + '</div>' + waterLine(b, x.water);
  }

  const WATER = ['likely clean', 'could be dirty', 'likely dirty'], mm = v => v < 0.5 ? 'no rain' : Math.round(v) + ' mm of rain';
  function waterLine(b, w) {
    if (!w) return '<div class="water"><b>Water:</b> no data</div>';
    const why = w.by === 'nsw' ? 'NSW pollution forecast' : w.by === 'test' ? 'failed a recent test' : b.kind === 'bay' || w.three >= 25 && w.day < 10 ? mm(w.three) + ' in 3 days' : mm(w.day) + ' in 24 h';
    return `<div class="water ${['', 'warn', 'bad'][w.level]}"><b>Water:</b> ${WATER[w.level]}, ${why}</div>`;
  }

  // ---- the main screen ----
  let ahead = 0; // hours from now
  const chosen = () => ahead ? Math.ceil((now() + 60e3) / H) * H + (ahead - 1) * H : now();
  const whenWords = t => !ahead ? 'Right now' : (dayKey(t, home()) === dayKey(now(), home()) ? 'Today' : dayKey(t, home()) === dayKey(now() + 24 * H, home()) ? 'Tomorrow' : fmt(t, { weekday: 'long' }, home())) + ' at ' + clock(t);
  function draw() {
    const p = S.place, T = chosen();
    $('pName').textContent = p ? p.name : 'Where are you?';
    $('pSub').textContent = busy ? 'Updating…' : p && D.at ? 'Updated ' + clock(D.at) : p ? '' : 'Tap to set';
    $('hrs').textContent = hours(S.range); $('range').hidden = !p;
    $('range').querySelector('[data-r="-1"]').disabled = S.range <= 0.5; $('range').querySelector('[data-r="1"]').disabled = S.range >= 6;
    const L = inRange(), ready = L.some(b => D.waves[b.area] || D.wind[b.area]);
    const warn = [...new Set(L.map(b => state(b.a)))].filter(s => (D.warn[s] || []).length);
    $('alert').hidden = !warn.length; $('alert').textContent = warn.length ? 'The Bureau has a hazardous surf warning out for part of the ' + warn.map(s => s === 'Q' ? 'Queensland' : 'New South Wales').join(' and ') + ' coast. Check it before you go.' : '';
    $('main').hidden = !p || !(ready || !L.length);
    if ($('main').hidden) return;
    $('when').hidden = $('sort').hidden = !L.length;
    if (!L.length) {
      const c = BEACHES.slice().sort((a, b) => minutes(a) - minutes(b))[0], far = minutes(c) > FAR;
      $('sum').innerHTML = far ? '<h1>No beaches near here yet</h1><p>Surf Watch covers Agnes Water in Queensland to Sawtell in New South Wales.</p>' : `<h1>No beaches within ${hours(S.range)}</h1><p>The closest is ${esc(called(c))}, ${drove(c)} away. Tap + to look further.</p>`;
      $('list').innerHTML = ''; return;
    }
    const X = L.map(b => ({ b, m: minutes(b), x: at(b, T) })), W = X.filter(y => y.x.wind), wv = y => y.x.wind ? y.x.wind.speed : 999, sc = y => y.x.surf ? y.x.surf.score : -1;
    const near = (a, b) => a.m - b.m;
    const windy = W.filter(y => y.x.wind.speed >= 25).length, calm = W.slice().sort((a, b) => Math.round(wv(a)) - Math.round(wv(b)) || near(a, b))[0], best = X.slice().sort((a, b) => sc(b) - sc(a) || near(a, b))[0];
    const n = X.length, head = !W.length ? n + (n === 1 ? ' beach' : ' beaches') + ' within ' + hours(S.range) : !windy ? (n === 1 ? 'The one beach in range isn\'t windy' : `None of the ${n} beaches ${ahead ? 'look' : 'are'} windy`) : windy === n ? (n === 1 ? 'The one beach in range is windy' : `All ${n} beaches ${ahead ? 'look' : 'are'} windy`) : `${windy} of ${n} beaches ${windy === 1 ? (ahead ? 'looks' : 'is') : (ahead ? 'look' : 'are')} windy`;
    // The next time today that more of them turn windy
    let turn = '';
    if (!ahead && W.length && windy < n) for (let t = Math.ceil(T / H) * H; dayKey(t, home()) === dayKey(T, home()) && +fmt(t, { hour: 'numeric', hourCycle: 'h23' }, home()) <= 18; t += H) {
      const k = L.filter(b => { const w = at(b, t).wind; return w && w.speed >= 25; }).length;
      if (k > windy && k >= n / 4) { turn = `<p>Wind picks up: ${k === n ? (n === 1 ? 'windy' : 'all windy') : k + ' windy'} by ${clock(t)}</p>`; break; }
    }
    $('sum').innerHTML = `<h1>${head}</h1>` + turn + (calm && n > 1 ? `<p>Least wind: <b>${esc(called(calm.b))}</b>, ${Math.round(calm.x.wind.speed)} km/h</p>` : '') +
      (best && sc(best) > 0 ? `<p>Best surf: <b>${esc(called(best.b))}</b>, ${height(best.x.surf)}${best.x.surf.lo === best.x.surf.hi ? '' : ' m'}${best.x.surf.state ? ' and ' + best.x.surf.state : ''}</p>` : X.some(y => y.x.surf) ? '<p>No surf to speak of at any of them.</p>' : '') + (() => { const Q = X.filter(y => y.x.water), bad = Q.filter(y => y.x.water.level).length; return !Q.length ? '' : `<p>Water: ${!bad ? 'likely clean' + (n > 1 ? ' at all of them' : '') : bad === n ? 'may be dirty' + (n > 1 ? ' at all of them' : '') : 'may be dirty at ' + bad + ' of them'}</p>`; })();
    $('whenTxt').textContent = whenWords(T); $('slide').value = ahead; $('slide').setAttribute('aria-valuetext', whenWords(T)); $('nowBtn').hidden = !ahead; $('hint').hidden = !!ahead;
    for (const b of $('sort').children) { const on = b.dataset.s === S.sort; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    X.sort(S.sort === 'wind' ? (a, b) => Math.round(wv(a)) - Math.round(wv(b)) || near(a, b) : S.sort === 'surf' ? (a, b) => sc(b) - sc(a) || near(a, b) : near);
    $('list').innerHTML = X.map(({ b, x }) => `<button class="beach" data-b="${b.i}"><div class="nm"><span><b>${esc(b.name)}</b> <span class="small">${esc(b.place === b.name ? '' : b.place)}</span></span><span class="small"><span>${drove(b)}${b.kind === 'ferry' ? ' + ferry wait' : b.kind === '4wd' ? ' + sand, 4WD only' : ''}</span></span></div>${cells(b, x)}</button>`).join('');
    const bu = D.buoys.length; $('buoyTxt').textContent = bu ? 'Working now.' : 'Not answering now, so waves are forecast only.';
    $('driveTxt').textContent = L.some(b => !known(b)) ? "It didn't answer, so drive times are rough guesses from distance." : '';
    if (open) page();
  }

  // ---- one beach ----
  let open = null, day = 0;
  function midnight(t, tz) { const p = fmt(t, { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }, tz).split(':'); return Math.floor(t / 60e3) * 60e3 - ((+p[0] % 24) * 60 + +p[1]) * 60e3; }
  function line(id, P, o) { // P: [[time, value]]. o: {from, to, min, step, fmt, name, mark:[time], dots}
    const box = $(id); P = P.filter(q => q[1] !== null);
    if (P.length < 3) { box.innerHTML = '<div class="small">No forecast for this day yet.</div>'; return; }
    const W = 360, L = 30, E = 10, B = 128, top = Math.max(...P.map(q => q[1])), step = o.steps.find(s => top <= s * 3) || o.steps[o.steps.length - 1], hi = step * Math.max(1, Math.ceil(top / step - 1e-9)), lo = Math.min(0, Math.floor(Math.min(...P.map(q => q[1])) / step) * step);
    const x = t => L + (W - L - E) * (t - o.from) / (o.to - o.from), y = v => B - 104 * (v - lo) / (hi - lo);
    let s = ''; for (let v = lo; v <= hi + 1e-9; v += step) s += `<line x1="${L}" x2="${W - E}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${+v.toFixed(1)}</text>`;
    for (let k = 0; k <= 24; k += 6) { const t = o.from + (o.to - o.from) * k / 24; s += `<text x="${x(t)}" y="146" text-anchor="${k ? k === 24 ? 'end' : 'middle' : 'start'}">${clock(t, o.tz)}</text>`; }
    const d = P.map(q => x(q[0]).toFixed(1) + ' ' + y(q[1]).toFixed(1)).join('L');
    s += `<path d="M${d}L${x(P[P.length - 1][0]).toFixed(1)} ${y(lo)}L${x(P[0][0]).toFixed(1)} ${y(lo)}Z" fill="var(--sea)" opacity=".1"/><path d="M${d}" fill="none" stroke="var(--sea)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    for (const q of o.dots || []) s += `<circle cx="${x(q[0])}" cy="${y(q[1])}" r="4" fill="var(--sea)" stroke="var(--bg)" stroke-width="2"/><text class="v" x="${Math.min(W - 26, Math.max(L + 22, x(q[0])))}" y="${y(q[1]) - 9}" text-anchor="middle">${q[2]}</text>`;
    if (o.now >= o.from && o.now < o.to) s += `<line x1="${x(o.now)}" x2="${x(o.now)}" y1="14" y2="${B}" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${Math.min(W - 24, Math.max(L + 14, x(o.now)))}" y="10" text-anchor="middle">now</text>`;
    box.innerHTML = `<svg viewBox="0 0 ${W} 150" role="img" aria-label="${o.name}">${s}<line class="cur" y1="14" y2="${B}" stroke="var(--ink)" visibility="hidden"/></svg><div class="read small">Touch the chart to read a time.</div>`;
    const pic = box.querySelector('svg');
    pic.onpointermove = pic.onpointerdown = e => {
      const r = pic.getBoundingClientRect(), t = o.from + ((e.clientX - r.left) * W / r.width - L) / (W - L - E) * (o.to - o.from), q = P.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a), c = pic.querySelector('.cur');
      c.setAttribute('x1', x(q[0])); c.setAttribute('x2', x(q[0])); c.setAttribute('visibility', 'visible'); box.querySelector('.read').textContent = clock(q[0], o.tz) + ': ' + o.fmt(q);
    };
  }
  function page() {
    const b = open, tz = b.a.tz, T = now(), t0 = chosen(), x = at(b, t0), zone = odd(b) ? (tz === 'Australia/Sydney' ? ' Times here are NSW time.' : ' Times here are Queensland time.') : '';
    $('bName').textContent = b.name; $('bSub').textContent = (b.place === b.name ? '' : b.place + ', ') + drove(b) + ' drive' + (b.kind === 'ferry' ? ' and ferry, plus the wait for it' : b.kind === '4wd' ? ' plus the beach, 4WD only' : '') + '. ' + whenWords(t0) + ':';
    $('bCells').innerHTML = cells(b, x);
    const start = k => midnight(midnight(T, tz) + (k * 24 + 12) * H, tz), from = start(day), to = start(day + 1);
    $('days').innerHTML = [0, 1, 2].map(k => `<button data-d="${k}" class="${k === day ? 'on' : ''}" aria-pressed="${k === day}">${k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : fmt(start(k) + H, { weekday: 'long' }, tz)}</button>`).join('');
    const every = (m, f) => { const o = []; for (let t = from; t <= to; t += m * 60e3) o.push(f(t)); return o; }, K = { from, to, tz, now: T };
    const tides = D.tides[b.a.tide] || [], td = tides.filter(q => q.t >= from && q.t < to);
    $('tideTxt').textContent = td.length ? td.map(q => (q.high ? 'High ' : 'Low ') + clock(q.t, tz) + ' (' + m1(q.h) + ' m)').join(', ') + '. Bureau tide place: ' + b.a.tideName + '.' + zone : '';
    line('cTide', every(20, t => { const q = C.tideAt(tides, t); return [t, q && q.h, q]; }), Object.assign({ name: 'Tide height through the day, metres', steps: [0.5, 1, 2], fmt: q => m1(q[1]) + ' m, ' + (q[2].rising ? 'coming in' : 'going out'), dots: td.map(q => [q.t, q.h, m1(q.h)]) }, K));
    const s = station(b), rows = every(60, t => ({ t, x: at(b, t) }));
    // Hours already gone only have the old forecast, so the charts for wind and surf leave them out
    const live = rows.filter(r => r.t > T - H);
    $('windTxt').textContent = 'km/h. ' + (s ? `${s.name}, ${Math.round(s.km)} km away, measured ${Math.round(s.speed)}${s.speed && s.dir !== null ? ' from the ' + C.compass(s.dir) : ''}${s.gust ? ', gusting ' + Math.round(s.gust) : ''} at ${clock(s.t, tz)}.` : 'No Bureau wind station close by, so this is forecast only.');
    line('cWind', live.map(r => [r.t, r.x.wind && r.x.wind.speed, r.x.wind]), Object.assign({ name: 'Wind speed through the day, kilometres an hour', steps: [10, 20, 30], fmt: q => `${Math.round(q[1])} km/h from the ${C.compass(q[2].dir)}${q[2].gust ? ', gusts ' + Math.round(q[2].gust) : ''}` }, K));
    const bu = buoyFor(b);
    $('surfTxt').textContent = 'Bigger waves, metres. ' + (b.kind === 'bay' ? 'Ocean swell doesn\'t reach here, so waves come from local wind.' : bu ? `The ${bu.name} buoy, ${Math.round(bu.km)} km away, measured ${m1(bu.h)} m at ${clock(bu.t, tz)}.` : 'Forecast only, with no wave buoy reading.');
    line('cSurf', live.map(r => [r.t, r.x.surf && r.x.surf.hi, r.x.surf]), Object.assign({ name: 'Breaking wave height through the day, metres', steps: [0.5, 1, 2, 4], fmt: q => height(q[2]) + (q[2].hi < 0.3 || q[2].lo === q[2].hi ? '' : ' m') + (q[2].state && q[2].hi >= 0.3 ? ', ' + q[2].state : '') }, K));
    const u = uvDay(b, from + 12 * H), uv = every(10, t => [t, C.uvAt(t, b.lat, b.lon, u && u.max)]), top = uv.reduce((a, q) => q[1] > a[1] ? q : a), over = uv.filter(q => q[1] >= 3);
    $('uvTxt').textContent = `Reaches ${Math.round(top[1])} (${C.uvWord(top[1]).toLowerCase()}) around ${clock(Math.round(top[0] / (H / 2)) * H / 2, tz)}. ` + (u && u.start ? `The Bureau says to use sun protection from ${u.start.replace(/ ?([ap]m)/, ' $1').replace(':00', '')} to ${u.end.replace(/ ?([ap]m)/, ' $1').replace(':00', '')}.` : over.length ? `Sun protection from about ${clock(over[0][0], tz)} to ${clock(over[over.length - 1][0], tz)}.` : '');
    $('hours').innerHTML = '<tr><th>Time</th><th>Wind</th><th>Surf</th><th>Tide</th><th>UV</th></tr>' + live.filter(r => r.t < to).map(({ t, x }) => `<tr><td>${clock(t, tz)}</td><td>${x.wind ? Math.round(x.wind.speed) + ' ' + C.compass(x.wind.dir) : '–'}</td><td>${x.surf ? height(x.surf) : '–'}</td><td>${x.tide ? m1(x.tide.h) + (x.tide.rising ? ' in' : ' out') : '–'}</td><td>${Math.round(x.uv)}</td></tr>`).join('');
    const w = x.water, site = w && w.site;
    $('waterTxt').innerHTML = !w ? 'No rain readings just now, so there\'s nothing to go on.' : `<p>${WATER[w.level][0].toUpperCase() + WATER[w.level].slice(1)}.` + (w.day === null ? '' : ` ${mm(w.day)[0].toUpperCase() + mm(w.day).slice(1)} in 24 hours and ${mm(w.three)} in 3 days, ${w.gauge ? 'from the Bureau gauge at ' + esc(w.gauge.name) + (ahead ? ' and the forecast' : '') : 'from the forecast model, with no gauge close by'}.`) + '</p>' +
      (site ? `<p>NSW Beachwatch at ${esc(site.name)}: ${site.level === null ? 'no pollution forecast today' : 'pollution ' + ['unlikely', 'possible', 'likely'][site.level] + ' today'}${site.result && site.tested ? `. Last lab test: ${esc(site.result.toLowerCase())}, ${fmt(site.tested, { day: 'numeric', month: 'long' }, tz)}` : ''}.</p>` : `<p class="small">${state(b.a) === 'Q' ? 'Worked out from rain, not a water test.' : 'NSW Beachwatch has nothing for this beach, so this is worked out from rain.'}</p>`) +
      (w.level ? `<p>Wait at least ${b.kind === 'bay' ? '3 days' : 'a day'} after heavy rain, and stay out of brown water or anywhere near a drain.</p>` : '');
    const c = ((D.coast[state(b.a)] || {})[b.a.zone] || []).find(q => q.to > Math.max(T, from + 6 * H) && q.from < to - H); // today's shrinks as the Bureau updates it
    $('coast').innerHTML = c ? [['Wind', c.winds], ['Seas', c.seas], ['Swell', c.swell], ['Weather', c.weather]].filter(q => q[1]).map(q => `<p><b>${q[0]}:</b> ${esc(q[1]).replace(/(\d+) to (\d+) knots/g, (m, p, q2) => `${m} (${Math.round(p * 1.852)} to ${Math.round(q2 * 1.852)} km/h)`).replace(/about (\d+) knots/g, (m, p) => `${m} (${Math.round(p * 1.852)} km/h)`)}</p>`).join('') : '<p class="small">Nothing for this day.</p>';
  }
  $('list').onclick = e => { const b = e.target.closest('[data-b]'); if (b) { open = BEACHES[+b.dataset.b]; day = Math.max(0, Math.min(2, Math.round((midnight(chosen(), open.a.tz) - midnight(now(), open.a.tz)) / (24 * H)))); show('beachPage'); page(); } };
  $('days').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { day = +b.dataset.d; page(); } };
  $('go').onclick = () => link('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + open.lat + ',' + open.lon);

  // ---- controls ----
  $('slide').oninput = () => { ahead = +$('slide').value; draw(); };
  $('nowBtn').onclick = () => { ahead = 0; draw(); };
  $('sort').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { S.sort = b.dataset.s; save(); draw(); } };
  let rt = 0;
  $('range').onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; S.range = Math.max(0.5, Math.min(6, S.range + b.dataset.r / 2)); save(); draw(); clearTimeout(rt); rt = setTimeout(() => load(), 600); };
  const link = u => window.Native && window.Native.openUrl ? window.Native.openUrl(u) : window.open(u, '_blank');
  const shut = () => { const o = document.querySelector('.page.open'); if (o) o.classList.remove('open'); open = null; return !!o; };
  function show(id) { const keep = open; shut(); if (id === 'beachPage') open = keep; $(id).classList.add('open'); $(id).querySelector('.in').scrollTop = 0; if (id === 'locPage') { $('q').value = ''; $('hits').innerHTML = ''; } }
  document.addEventListener('click', e => { const o = e.target.closest('[data-open]'), u = e.target.closest('[data-url]'); if (u) { e.preventDefault(); link(u.dataset.url); } else if (o) show(o.dataset.open); else if (e.target.closest('[data-close]')) shut(); });
  window.onBack = shut;

  // ---- location ----
  function setPlace(p) { S.place = p; save(); say(''); load(); }
  let locating = false;
  function gps() {
    if (!window.Native) return say('GPS only works in the app.');
    locating = true; if (!D.at) say('Finding where you are…'); window.Native.getLocation();
  }
  window.onLocation = (lat, lon, name) => { if (!locating) return; locating = false; setPlace({ gps: true, lat, lon, name: name || lat.toFixed(3) + ', ' + lon.toFixed(3) }); };
  window.onLocationError = t => { locating = false; say(t + (S.place ? ' Using ' + S.place.name + ' for now.' : '')); if (S.place) load(); };
  $('place').onclick = () => show('locPage');
  $('useGps').onclick = () => { shut(); gps(); };
  $('refresh').onclick = () => { stale = true; refresh(); };
  const refresh = () => S.place && S.place.gps && window.Native ? gps() : S.place ? load() : show('locPage');
  let qt = 0, qn = 0, hits = [];
  const showHits = (h, t) => { hits = h; $('hits').innerHTML = h.map((x, i) => `<button class="hit" data-i="${i}"><b>${esc(x.name)}</b><span class="small">${esc(x.sub)}</span></button>`).join('') || `<p class="small">${esc(t || '')}</p>`; };
  $('q').oninput = () => {
    clearTimeout(qt); const q = $('q').value.trim(), me = ++qn; if (q.length < 3) return showHits([]);
    qt = setTimeout(() => fetchJson('https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&countryCode=AU&name=' + encodeURIComponent(q)).then(j => {
      if (me === qn) showHits((j.results || []).map(x => ({ name: x.name, sub: x.admin1 || '', lat: x.latitude, lon: x.longitude })), 'No places found. Check the spelling.');
    }).catch(() => { if (me === qn) showHits([], "Couldn't search. Check your internet connection."); }), 350);
  };
  $('hits').onclick = e => { const b = e.target.closest('[data-i]'), h = b && hits[b.dataset.i]; if (h) { shut(); setPlace({ name: h.name, lat: h.lat, lon: h.lon }); } };

  // ---- updates: on Android 12 and later, once the person has allowed installs, a new version downloads by itself and
  // installs when the app leaves the screen. Otherwise there's a button. ----
  const NV = window.Native; let upd = null, act = null, checked = 0;
  const banner = (t, b, f) => { $('updTxt').textContent = t; $('updGo').textContent = b || ''; $('updGo').hidden = !b; act = f; $('upd').hidden = !t; };
  function updates() {
    if (!NV) return;
    if (NV.canInstallQuietly() && !NV.canInstall()) return banner('Allow Surf Watch to install its own updates. You only need to do this once.', 'Allow', () => NV.allowInstalls());
    if (!upd) return banner('');
    const v = 'Version ' + upd.versionName;
    if (NV.canInstallQuietly() && NV.refused() !== upd.versionCode) { NV.prepareUpdate(upd.file, upd.versionCode); return banner(v + ' will install when you leave the app. ' + (upd.notes || '')); }
    banner(v + ' is ready. ' + (upd.notes || ''), 'Update', () => NV.installUpdate(upd.file));
  }
  window.onUpdateInfo = t => { try { const u = JSON.parse(t); if (u.versionCode > NV.versionCode()) { upd = u; updates(); } } catch (e) { } };
  window.onUpdateProgress = t => { $('updTxt').textContent = t; };
  $('updGo').onclick = () => act && act();

  // ---- start, and refresh when reopened after 10 minutes ----
  const last = get('last', null); if (last && now() - last.at < 12 * H) D = Object.assign(blank(), last);
  let started = 0;
  const start = () => { started = now(); ahead = 0; if (S.place) { draw(); refresh(); } };
  window.onShow = () => { updates(); if (NV && now() - checked > 10 * 60e3) { checked = now(); NV.checkUpdate(); } if (now() - started > 10 * 60e3) start(); else draw(); };
  updates(); if (S.place) start(); else { started = now(); draw(); gps(); }
})();
