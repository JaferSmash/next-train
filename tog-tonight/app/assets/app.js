(function () {
  const C = window.Core, H = C.H, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const now = () => window.TEST_NOW || Date.now();
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  // ---- settings, saved on every change. bed and off (aircon stops; null is all night) are minutes after the evening's midnight; age is a place in C.AGES; readings are {t, v, err, lat, lon} ----
  let S = Object.assign({ place: null, bed: 19 * 60, aircon: false, set: 24, off: null, age: null, readings: [] }, get('settings', {}));
  const save = () => put('settings', S);
  const WAKE = 6; // the night ends at 6 am
  const here = () => S.readings.filter(r => S.place && C.km(r.lat, r.lon, S.place.lat, S.place.lon) < 1);

  // ---- network ----
  let fid = 0; const waiting = {};
  const fetchText = url => window.Native ? new Promise((ok, no) => { waiting[++fid] = [ok, no]; window.Native.fetch(fid, url); }) : Promise.reject(new Error('Only works in the app'));
  window.onFetch = (id, good, text) => { const w = waiting[id]; delete waiting[id]; if (w) good ? w[0](text) : w[1](new Error(text)); };
  const fetchJson = url => fetchText(url).then(JSON.parse);

  // ---- loading. D is {place, at, tz, readings, model, metno, days, townKm, station, town} ----
  let D = null, run = 0, busy = false;
  const same = (a, b) => a && b && C.km(a.lat, a.lon, b.lat, b.lon) < 1;
  async function stations(p, T) {
    let all = [], err = null;
    for (const s of C.states(p.lat, p.lon)) {
      let c = get('stations_' + s, null);
      if (!c || T - c.at > 30 * 24 * H) {
        try { const l = C.parseStations(await fetchText('https://reg.bom.gov.au/fwo/ID' + s + '60920.xml'), s); if (l.length) { c = { at: T, l }; put('stations_' + s, c); } } catch (e) { err = e; }
      }
      if (c) all = all.concat(c.l);
    }
    const near = all.map(s => Object.assign({ km: C.km(p.lat, p.lon, s.lat, s.lon) }, s)).filter(s => s.km <= 60).sort((a, b) => a.km - b.km).slice(0, 5);
    const got = await Promise.all(near.map(s => fetchJson(`https://reg.bom.gov.au/fwo/ID${s.state}60910/ID${s.state}60910.${s.wmo}.json`).then(j => Object.assign(s, { temps: C.parseReadings(j) })).catch(e => { err = e; return null; })));
    const ok = got.filter(s => s && s.temps.length && T - s.temps[s.temps.length - 1][0] < 3 * H).slice(0, 3);
    if (!ok.length && err) throw err;
    return ok;
  }
  function load() {
    const p = S.place; if (!p) return;
    const me = ++run, T = now(), no = () => null; busy = true; draw();
    const town = window.BOM_PLACES.map(x => ({ code: x[0], state: x[1], name: x[2], lat: x[3], lon: x[4], km: C.km(p.lat, p.lon, x[3], x[4]) })).sort((x, y) => x.km - y.km)[0];
    const local = town.km <= 60;
    const om = pts => fetchJson('https://api.open-meteo.com/v1/forecast?latitude=' + pts.map(x => x.lat.toFixed(4)).join(',') + '&longitude=' + pts.map(x => x.lon.toFixed(4)).join(',') +
      '&hourly=temperature_2m&past_days=3&forecast_days=3&timeformat=unixtime&timezone=auto').then(j => [].concat(j));
    const st = stations(p, T).catch(() => []);
    Promise.all([
      st,
      st.then(s => om([p].concat(local ? [town] : [], s)).then(j => { const x = j.map(C.parseOpenMeteo); return { tz: j[0].timezone, spot: x.shift(), town: local ? x.shift() : null, stations: x }; })).catch(no),
      fetchJson('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + p.lat.toFixed(3) + '&lon=' + p.lon.toFixed(3)).then(C.parseMetNo).catch(no),
      local ? fetchText('https://reg.bom.gov.au/fwo/' + C.BOM_FILES[town.state] + '.xml').then(x => C.parseBomDaily(x, town.code)).catch(() => []) : []
    ]).then(([s, model, metno, days]) => {
      if (me !== run) return; busy = false;
      const N = { place: p, at: T, tz: model && model.tz || (D && same(D.place, p) ? D.tz : null), readings: C.spotReadings(s, model), model, metno, days, townKm: town.km, station: s[0] && { name: s[0].name, km: s[0].km }, town: town.name };
      if (!C.outside(N, T).some(x => x[0] > T)) say(D ? "Couldn't reach the weather services. This is from " + clock(D.at) + '.' : "Couldn't reach the weather services. Check your internet connection, then tap Refresh.");
      else { D = N; put('last', D); say(''); }
      draw();
    });
  }

  // ---- words ----
  const fmt = (t, o) => { try { return new Intl.DateTimeFormat('en-AU', Object.assign({ timeZone: (D && D.tz) || undefined }, o)).format(t); } catch (e) { return new Intl.DateTimeFormat('en-AU', o).format(t); } };
  const clock = t => fmt(t, { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  const about = t => 'about ' + clock(Math.round(t / (H / 2)) * H / 2);
  const deg = v => v === null || v === undefined ? '–' : Math.round(v) + '°';
  const say = t => { $('msg').textContent = t; $('msg').hidden = !t; };
  const lower = s => s[0].toLowerCase() + s.slice(1);
  function dayStart(t) { // midnight at the chosen place
    const p = fmt(t, { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).split(':');
    return Math.floor(t / 60e3) * 60e3 - ((+p[0] % 24) * 60 + +p[1]) * 60e3;
  }
  // The night to show: the rest of this one if it's under way, otherwise the next one
  function night(T) {
    const d0 = dayStart(T), next = dayStart(d0 + 36 * H) + WAKE * H, bed = d0 + S.bed * 60e3;
    if (T < d0 + (WAKE - 1) * H) return { from: T, to: d0 + WAKE * H, live: true, day: dayStart(d0 - 12 * H) };
    return T >= bed ? { from: T, to: next, live: true, day: d0 } : { from: bed, to: next, live: false, day: d0 };
  }

  // ---- the little person, dressed for the row ----
  const head = skin => `<circle cx="60" cy="38" r="26" fill="${skin}"/><path d="M52 14q10-9 14 1" stroke="var(--hair)" stroke-width="4" stroke-linecap="round"/><path d="M44 40q5 5 10 0M66 40q5 5 10 0" stroke="var(--hair)" stroke-width="2.5" stroke-linecap="round"/><path d="M55 50q5 4 10 0" stroke="var(--hair)" stroke-width="2.5" stroke-linecap="round"/>`;
  function figure(look, tog) {
    const suit = look === 'suit' || look === 'puff', skin = 'var(--skin)', cl = 'var(--cloth)', L = (x1, y1, x2, y2, c, w) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
    if (look === 'wrap') return `<svg viewBox="0 0 120 176" fill="none" aria-hidden="true"><path d="M36 74q24-18 48 0c10 24 8 66-10 92q-14 8-28 0c-18-26-20-68-10-92z" fill="${cl}"/><path d="M40 70q34 26 42 62M80 70q-22 14-46 40" stroke="var(--cloth2)" stroke-width="2.5" stroke-linecap="round"/>${head(skin)}</svg>`;
    let s = L(44, 74, 22, 104, skin, 14) + L(76, 74, 98, 104, skin, 14) + L(50, 118, 44, 160, skin, 17) + L(70, 118, 76, 160, skin, 17) + `<rect x="38" y="64" width="44" height="66" rx="18" fill="${skin}"/>`;
    if (look === 'singlet') s += `<path d="M46 62v10q14 14 28 0V62h6q-2 12 4 18v34H36V80q6-6 4-18z" fill="${cl}"/>`;
    if (look === 'undies') s += `<path d="M37 104h46v8l-4 14q-12 0-17 10h-4q-5-10-17-10l-4-14z" fill="${cl}"/><path d="M37 106h46" stroke="var(--cloth2)" stroke-width="4"/>`;
    else if (look === 'nappy' || look === 'singlet') s += '<path d="M37 106h46v8c0 12-12 20-23 20s-23-8-23-20z" fill="var(--nappy)" stroke="var(--edge)" stroke-width="2"/><path d="M39 112h9M72 112h9" stroke="var(--cloth)" stroke-width="4" stroke-linecap="round"/>' + (look === 'nappy' ? '<circle cx="60" cy="100" r="1.6" fill="var(--hair)"/>' : '');
    else if (!suit) {
      const k = look === 'long' ? 1 : .42, e = (a, b) => a + (b - a) * k;
      s += L(44, 74, e(44, 25), e(74, 100), cl, 17) + L(76, 74, e(76, 95), e(74, 100), cl, 17) + L(50, 118, e(50, 45), e(118, 154), cl, 20) + L(70, 118, e(70, 75), e(118, 154), cl, 20) +
        `<rect x="36" y="64" width="48" height="62" rx="16" fill="${cl}"/><path d="M36 102h48" stroke="var(--cloth2)" stroke-width="2"/>` + [76, 86, 96].map(y => `<circle cx="60" cy="${y}" r="2" fill="var(--nappy)"/>`).join('');
    } else {
      const w = look === 'puff' ? 6 : 0;
      s += L(44, 76, 25, 100, cl, 18 + w) + L(76, 76, 95, 100, cl, 18 + w) + `<path d="M40 66h40c6 0 8 6 9 14l7 70c1 12-8 18-18 18H42c-10 0-19-6-18-18l7-70c1-8 3-14 9-14z" fill="${cl}" stroke="${cl}" stroke-width="${w}"/><path d="M60 68v98" stroke="var(--nappy)" stroke-width="2" stroke-dasharray="3 3"/>` +
        `<rect x="40" y="96" width="40" height="26" rx="8" fill="var(--nappy)"/><text x="60" y="115" text-anchor="middle" font-size="18" font-weight="800" fill="#33296f">${tog}</text>` +
        (look === 'puff' ? [86, 134, 150] : [140]).map(y => `<path d="M32 ${y}q14 6 26 0M62 ${y}q14 6 26 0" stroke="var(--cloth2)" stroke-width="2" fill="none"/>`).join('');
    }
    return `<svg viewBox="0 0 120 176" fill="none" aria-hidden="true">${s}${head(skin)}</svg>`;
  }

  // ---- the screen ----
  let out = null;
  function draw() {
    const p = S.place, T = now();
    $('pName').textContent = p ? p.name : 'Choose a location';
    $('pSub').textContent = busy ? 'Updating…' : D && p && same(D.place, p) ? 'Updated ' + clock(D.at) : p ? '' : 'Tap to set';
    const d = D && p && same(D.place, p) ? D : null, W = C.WEAR;
    out = d ? C.outside(d, T) : null;
    settings(T);
    const n = d ? night(T) : null, r = n ? C.tonight({ out, now: T, from: n.from, to: n.to, aircon: S.aircon ? S.set : null, off: S.aircon && S.off !== null ? n.day + S.off * 60e3 : null, readings: here() }) : null;
    $('main').hidden = !r;
    if (!r) { if (d && !busy) say('Not enough weather data for tonight yet. Tap Refresh.'); return; }
    const w = W[r.band], up = W[r.band - 1], ends = S.aircon && S.off !== null, guess = (!S.aircon || ends) && !r.shift.fresh, opts = C.choices(w, S.age), lead = x => lower(C.choices(x, S.age)[0].name);
    $('ageBtn').innerHTML = '<span class="small">Age</span>' + (S.age === null ? 'Set age' : C.AGES[S.age]);
    $('airBtn').innerHTML = '<span class="small">Room</span>' + (S.aircon ? `Aircon ${S.set}°${ends ? ', off ' + offText(T) : ' all night'}` : 'No aircon');
    $('when').textContent = n.live ? 'For the rest of tonight' : 'For bed at ' + clock(n.from);
    const top = opts[0]; $('pic').innerHTML = figure(top.look, top.tog); $('wear').textContent = top.name; $('wear').classList.toggle('longer', top.name.length > 24);
    $('more').textContent = top.more || ''; $('more').hidden = !top.more;
    $('rows').innerHTML = opts.length < 2 ? '' : '<h2>Or any one of these</h2>' + opts.slice(1).map(o => `<div class="opt">${figure(o.look, o.tog)}<div><b>${o.name}</b>${o.more ? `<div class="small">${o.more}</div>` : ''}</div></div>`).join('');
    $('warn').textContent = guess && up ? `The room is a guess. If it's really ${up.from}° or warmer: ${lead(up)}.` : r.band === 0 ? 'Too hot for clothes. Cool the room with a fan or aircon if you can, not blowing straight at them.' + (ends ? ' Leaving the aircon on longer would help.' : '') : '';
    $('rise').hidden = !r.warmer;
    if (r.warmer) $('rise').textContent = `The room starts at ${deg(r.start.room)} but could reach ${deg(r.max.room)}${ends ? ' after the aircon goes off' : ''}, so this is for the warmer part, from about ${clock(Math.round(r.warmer.t / (H / 2)) * H / 2)}. If their tummy feels cool before then, add a layer and take it off later.`;
    $('warn').hidden = !$('warn').textContent;
    const c = r.cooler && W[C.band(r.cooler.room)];
    $('later').hidden = !c;
    if (c) $('later').textContent = `By ${about(r.cooler.t)} the room could be cool enough for something warmer: ${lead(c)}. If their tummy feels cool then, add a layer.`;
    const t3 = (l, v, s) => `<div><span class="small">${l}</span><b>${v}</b><span class="small">${s}</span></div>`;
    $('temps').classList.toggle('four', ends);
    $('temps').innerHTML = t3(n.live ? 'Room now' : 'Room at bedtime', deg(r.start.room), S.aircon && (!ends || r.start.t <= n.day + S.off * 60e3) ? 'aircon or heater' : guess ? 'estimate' : 'from your reading') + t3('Room at coolest', deg(r.min.room), S.aircon && !ends ? 'all night' : about(r.min.t)) + (ends ? t3('Room at warmest', deg(r.max.room), about(r.max.t)) : '') + (() => { const o = r.rows.filter(x => x.out !== null).reduce((a, b) => !a || b.out < a.out ? b : a, null); return t3('Outside low', deg(o && o.out), o ? about(o.t) : ''); })();
    $('roomBtn').textContent = S.aircon ? 'Change aircon, bedtime or age' : 'Enter the room temperature';
    $('roomNote').textContent = ends ? `Assumes the room is ${S.set}° until ${offText(T)}, then mostly back to its usual temperature about three hours later. That speed is a guess, and rooms vary.` : S.aircon ? 'Assumes the room stays at ' + S.set + '° all night.' : r.shift.fresh ? 'Based on your latest thermometer reading.' : r.shift.n ? `Estimated from the weather, then adjusted by your last ${r.shift.n === 1 ? 'reading' : r.shift.n + ' readings'} of this room.` : 'Estimated from the weather for a typical Brisbane house without aircon on. Your room could easily be a few degrees different, so a thermometer reading helps a lot.';
    chart(r);
    $('ladder').innerHTML = '<tr><th>Room</th><th>Any one of these</th></tr>' + W.map((x, i) => `<tr${i === r.band ? ' class="on"' : ''}><td>${i === 0 ? x.from + '° and up' : i === W.length - 1 ? 'Under ' + W[i - 1].from + '°' : x.from + '° to ' + (W[i - 1].from - 1) + '°'}</td><td>${C.choices(x, S.age).map(o => `<div class="any"><b>${o.name}</b>${o.more ? ' <span class="small">' + o.more + '</span>' : ''}</div>`).join('')}</td></tr>`).join('');
    $('how').textContent = (S.aircon && !ends ? 'You said aircon or a heater keeps the room at ' + S.set + '°. ' : (ends ? `You said aircon or a heater keeps the room at ${S.set}° until ${offText(T)}. After that it's estimated. ` : '') + 'Sleep charts go by room temperature, but a forecast is for outside. In 77 Brisbane houses measured for a year, rooms sat close to the average outside temperature of the day in summer, a few degrees above it in winter, and moved only 0.4° for each degree outside. The app applies that to the last 24 hours and tonight\'s forecast, then corrects it with your readings. ') +
      'It dresses for the warmest the room gets tonight. ' + (d.station ? `Outside now comes from Bureau stations, the closest being ${d.station.name}, ${d.station.km.toFixed(0)} km away. ` : '') + (d.days.length ? `Tonight's low follows the Bureau's forecast for ${d.town}.` : '');
  }

  const offText = T => clock(dayStart(T) + S.off * 60e3); // the time of day only

  function chart(r) {
    const R = r.rows, vals = R.flatMap(x => [x.room, x.out]).filter(v => v !== null), lo = Math.floor((Math.min(...vals) - 1) / 2) * 2, hi = Math.ceil((Math.max(...vals) + 1) / 2) * 2;
    if (R.length < 3) { $('chart').innerHTML = ''; return; }
    const W = 360, L = 30, E = 8, x = t => L + (W - L - E) * (t - R[0].t) / (R[R.length - 1].t - R[0].t), y = v => 128 - 116 * (v - lo) / (hi - lo);
    const line = (k, c) => { const q = R.filter(z => z[k] !== null); return `<path d="M${q.map(z => x(z.t).toFixed(1) + ' ' + y(z[k]).toFixed(1)).join('L')}" fill="none" stroke="var(--${c})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; };
    const grid = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${L}" x2="${W - E}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`).join('');
    const ticks = []; for (let t = dayStart(R[0].t); t <= R[R.length - 1].t; t += 3 * H) if (t >= R[0].t) ticks.push(`<text x="${x(t)}" y="146" text-anchor="${x(t) < L + 14 ? 'start' : x(t) > W - E - 14 ? 'end' : 'middle'}">${clock(t)}</text>`);
    $('chart').innerHTML = `<div class="chartTitle">Through the night, °C</div><svg viewBox="0 0 ${W} 150" role="img" aria-label="Room and outside temperature through the night">${grid}${ticks.join('')}${line('out', 'out')}${line('room', 'room')}<line class="cur" y1="12" y2="128" stroke="var(--ink)" visibility="hidden"/></svg>` +
      '<div class="key small"><span><i style="background:var(--room)"></i>Room</span><span><i style="background:var(--out)"></i>Outside</span></div><div class="read small">Touch the chart to read a time.</div>';
    const pic = $('chart').querySelector('svg');
    pic.onpointermove = pic.onpointerdown = e => {
      const b = pic.getBoundingClientRect(), f = ((e.clientX - b.left) * W / b.width - L) / (W - L - E), q = R[Math.max(0, Math.min(R.length - 1, Math.round(f * (R.length - 1))))], l = pic.querySelector('.cur');
      l.setAttribute('x1', x(q.t)); l.setAttribute('x2', x(q.t)); l.setAttribute('visibility', 'visible');
      $('chart').querySelector('.read').textContent = `${clock(q.t)}: room ${deg(q.room)}, outside ${deg(q.out)}`;
    };
  }

  // ---- the bedroom page ----
  const TIPS = [
    'If you wrap them, the wrap counts as a layer. Stop at the first signs of rolling, or at 3 months. For a premature or unwell baby, ask your child health nurse.',
    'Too old to wrap: arms free from now on. Once they pull up to stand, often at 10 to 11 months, it may be time to stop using a sleeping bag. A sleep suit with legs is an option.',
    'No pillow or loose blanket until 2. Once they stand and climb, use a sleep suit with legs rather than a bag.',
    'A light blanket is fine from 2, so a warm suit is optional. For walking around, choose a sleep suit with legs.'];
  let typed = null; // the reading being entered
  function settings(T) {
    const step = (id, text, down, up) => { $(id).innerHTML = `<button data-d="-1" aria-label="${down}">−</button><b>${text}</b><button data-d="1" aria-label="${up}">+</button>`; };
    step('bedStep', clock(dayStart(T) + S.bed * 60e3), 'Earlier', 'Later'); step('acStep', S.set + '°', 'Cooler', 'Warmer'); if (S.off !== null) step('offStep', offText(T), 'Earlier', 'Later');
    $('ages').innerHTML = C.AGES.map((a, i) => `<button data-a="${i}" class="${i === S.age ? 'on' : ''}" aria-pressed="${i === S.age}">${a}</button>`).join('');
    $('ageTip').textContent = $('ageTip2').textContent = S.age === null ? '' : TIPS[S.age]; $('ageTip2').hidden = S.age === null;
    for (const b of $('until').children) { const on = (b.dataset.u === 'off') === (S.off !== null); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    $('offBox').hidden = S.off === null;
    for (const b of $('mode').children) { const on = (b.dataset.m === 'ac') === S.aircon; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    $('acBox').hidden = !S.aircon; $('readBox').hidden = S.aircon || !out;
    if (S.aircon || !out) return;
    const g = C.roomGuess(out, T), sh = C.roomShift(here(), T), v = typed !== null ? typed : g === null ? 24 : Math.round((g + sh.by) * 2) / 2;
    step('readStep', v + '°', 'Half a degree cooler', 'Half a degree warmer'); $('readStep').dataset.v = v;
    $('readSave').textContent = `The room is ${v}° now`; $('readSave').disabled = g === null;
    const l = here().sort((a, b) => b.t - a.t).slice(0, 5);
    $('readList').innerHTML = l.length ? '<h3>Your readings here</h3>' + l.map(r => `<div class="row"><span style="flex:1">${esc(fmt(r.t, { weekday: 'short', day: 'numeric', month: 'short' }))}, ${clock(r.t)}: <b>${r.v}°</b></span><button data-x="${r.t}">Remove</button></div>`).join('') : '';
  }
  const steps = (id, f) => { $(id).onclick = e => { const b = e.target.closest('[data-d]'); if (b) { f(+b.dataset.d); draw(); $(id).querySelector(`[data-d="${b.dataset.d}"]`).focus(); } }; };
  steps('bedStep', d => { S.bed = Math.max(17 * 60, Math.min(22 * 60, S.bed + 30 * d)); save(); });
  steps('acStep', d => { S.set = Math.max(14, Math.min(30, S.set + d)); save(); });
  steps('offStep', d => { S.off = Math.max(18 * 60, Math.min(29.5 * 60, S.off + 30 * d)); save(); });
  $('until').onclick = e => { const b = e.target.closest('[data-u]'); if (b) { S.off = b.dataset.u === 'off' ? (S.off === null ? 21.5 * 60 : S.off) : null; save(); draw(); } };
  $('ages').onclick = e => { const b = e.target.closest('[data-a]'); if (b) { const a = +b.dataset.a; S.age = a === S.age ? null : a; save(); draw(); $('ages').children[a].focus(); } };
  steps('readStep', d => { typed = Math.max(5, Math.min(42, +$('readStep').dataset.v + d / 2)); });
  $('mode').onclick = e => { const b = e.target.closest('[data-m]'); if (b) { S.aircon = b.dataset.m === 'ac'; save(); draw(); } };
  $('readSave').onclick = () => {
    const T = now(), v = +$('readStep').dataset.v, g = C.roomGuess(out, T); if (g === null) return;
    S.readings = S.readings.filter(r => T - r.t < 60 * 24 * H && !(T - r.t < H / 2 && same(r, S.place))).concat({ t: T, v, err: v - g, lat: S.place.lat, lon: S.place.lon });
    typed = null; save(); shut(); draw(); window.scrollTo(0, 0);
  };
  $('readList').onclick = e => { const b = e.target.closest('[data-x]'); if (b) { S.readings = S.readings.filter(r => r.t !== +b.dataset.x); save(); draw(); } };

  // ---- location ----
  const shut = () => { const o = document.querySelector('.page.open'); if (o) { o.classList.remove('open'); typed = null; } return !!o; };
  function show(id) { shut(); $(id).classList.add('open'); $(id).querySelector('.in').scrollTop = 0; if (id === 'locPage') { $('q').value = ''; $('hits').innerHTML = ''; } draw(); }
  document.addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) show(o.dataset.open); else if (e.target.closest('[data-close]')) shut(); });
  window.onBack = shut;
  function setPlace(p) { S.place = p; save(); say(''); if (D && !same(D.place, p)) D = null; load(); }
  let locating = false;
  function gps() {
    if (!window.Native) return say('GPS only works in the app.');
    locating = true; if (!D) say('Finding where you are…'); window.Native.getLocation();
  }
  window.onLocation = (lat, lon, name) => { if (!locating) return; locating = false; setPlace({ gps: true, lat, lon, name: name || lat.toFixed(3) + ', ' + lon.toFixed(3) }); };
  window.onLocationError = t => { locating = false; say(t + (S.place ? ' Using ' + S.place.name + ' for now.' : '')); if (S.place) load(); };
  $('place').onclick = () => show('locPage');
  $('useGps').onclick = () => { shut(); gps(); };
  const refresh = () => S.place && S.place.gps && window.Native ? gps() : S.place ? load() : show('locPage');
  $('refresh').onclick = refresh;
  let qt = 0, qn = 0, hits = [];
  const showHits = (h, t) => { hits = h; $('hits').innerHTML = h.map((x, i) => `<button class="hit" data-i="${i}"><b>${esc(x.name)}</b><span class="small">${esc(x.sub)}</span></button>`).join('') || `<p class="small">${esc(t || '')}</p>`; };
  $('q').oninput = () => {
    clearTimeout(qt); const q = $('q').value.trim(), me = ++qn; if (q.length < 3) return showHits([]);
    qt = setTimeout(() => fetchJson('https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&name=' + encodeURIComponent(q)).then(j => {
      if (me !== qn) return;
      const r = (j.results || []).map(x => ({ name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude, au: x.country_code === 'AU' }));
      showHits(r.filter(x => x.au).concat(r.filter(x => !x.au)), 'No places found. Check the spelling.');
    }).catch(() => { if (me === qn) showHits([], "Couldn't search. Check your internet connection."); }), 350);
  };
  $('hits').onclick = e => { const b = e.target.closest('[data-i]'), h = b && hits[b.dataset.i]; if (h) { shut(); setPlace({ name: h.name, lat: h.lat, lon: h.lon }); } };

  // ---- updates: on Android 12 and later, once the person has allowed installs, a new version downloads by itself and
  // installs when the app leaves the screen. Otherwise there's a button. ----
  const NV = window.Native; let upd = null, act = null, checked = 0;
  const banner = (t, b, f) => { $('updTxt').textContent = t; $('updGo').textContent = b || ''; $('updGo').hidden = !b; act = f; $('upd').hidden = !t; };
  function updates() {
    if (!NV) return;
    if (NV.canInstallQuietly() && !NV.canInstall()) return banner('Allow Tog Tonight to install its own updates. You only need to do this once.', 'Allow', () => NV.allowInstalls());
    if (!upd) return banner('');
    const v = 'Version ' + upd.versionName;
    if (NV.canInstallQuietly() && NV.refused() !== upd.versionCode) { NV.prepareUpdate(upd.file, upd.versionCode); return banner(v + ' will install when you leave the app. ' + (upd.notes || '')); }
    banner(v + ' is ready. ' + (upd.notes || ''), 'Update', () => NV.installUpdate(upd.file));
  }
  window.onUpdateInfo = t => { try { const u = JSON.parse(t); if (u.versionCode > NV.versionCode()) { upd = u; updates(); } } catch (e) { } };
  window.onUpdateProgress = t => { $('updTxt').textContent = t; };
  $('updGo').onclick = () => act && act();

  // ---- start, and refresh when reopened after 10 minutes ----
  const last = get('last', null); if (last && S.place && same(last.place, S.place) && now() - last.at < 24 * H) D = last;
  let started = 0;
  const start = () => { started = now(); if (S.place) { if (S.place.gps) load(); refresh(); } };
  window.onShow = () => { updates(); if (NV && now() - checked > 10 * 60e3) { checked = now(); NV.checkUpdate(); } if (now() - started > 10 * 60e3) start(); else draw(); };
  updates(); if (S.place) start(); else { started = now(); draw(); gps(); }
})();
