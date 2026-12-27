(function () {
  const $ = id => document.getElementById(id), NV = window.Native, H = 3600e3, D = 24 * H, now = () => window.TEST_NOW || Date.now();
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const S = Object.assign({ place: null, reach: 100, alerts: { on: false, sites: null, min: 3, days: 'any', ahead: 3, season: true, sightings: false } }, get('settings', {}));
  const save = () => put('settings', S);
  let W = get('weather', null), G = get('sights', null), wErr = '', gErr = '', loading = false, preview = false, pick = null, openSite = null, note = '';

  // ---- words ----
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const today = () => C.day(now(), false), wd = d => new Date(d * D).getUTCDay();
  const dayName = (d, cap) => { const t = today(), s = d === t ? 'today' : d === t + 1 ? 'tomorrow' : DAYS[wd(d)]; return cap ? s[0].toUpperCase() + s.slice(1) : s; };
  const dm = d => { const x = new Date(d * D); return x.getUTCDate() + ' ' + MON[x.getUTCMonth()]; };
  const about = d => { const x = new Date(d * D), n = x.getUTCDate(); return (n <= 10 ? 'early ' : n <= 20 ? 'mid-' : 'late ') + MON[x.getUTCMonth()]; };
  const hour = (t, nsw) => { const h = new Date(t + C.offset(t, nsw)).getUTCHours(); return (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
  const hours = (r, s) => `${hour(r.from, s.nsw)} to ${hour(r.to, s.nsw)}${s.nsw && C.offset(r.from, true) !== 10 * H ? ' NSW time' : ''}`;
  const kmh = kn => Math.round(kn * 1.852) + ' km/h';
  const why = r => { const a = [(r.wind <= 10 ? 'light wind' : r.wind <= 16 ? 'some wind' : r.wind <= 21 ? 'windy' : 'very windy') + ', ' + kmh(r.wind)]; if (r.wave != null) a.push(`waves about ${r.wave.toFixed(1)} m`); if (r.rain >= 1) a.push('some rain'); const s = a.join(', '); return s[0].toUpperCase() + s.slice(1); };
  const dist = s => S.place ? Math.round(C.km(S.place.lat, S.place.lon, s.lat, s.lon)) : null, away = s => S.place ? `${dist(s)} km` + (s.ferry ? ', by ferry' : '') : s.ferry ? 'by ferry' : '';
  const site = id => SITES.find(s => s.id === id), pill = r => `<span class="pill r${r}">${C.WORDS[r]}</span>`;

  // ---- what's worth seeing ----
  const near = () => { const l = SITES.filter(s => !S.place || !S.reach || dist(s) <= S.reach); return S.place ? l.sort((a, b) => dist(a) - dist(b)) : l; };
  const JULY = () => Date.UTC(new Date(today() * D).getUTCFullYear(), 6, 1) / D - today();
  const rate = (s, d, real) => { if (!W) return null; const x = C.combine(W.base[s.w], W.marine && W.marine[s.w], W.bom[s.zone], s.nsw); return C.dayAt(s, d, x, now(), preview && !real ? d + JULY() : 0); };
  let table = null; // {site id: [8 days]}
  const build = () => { table = {}; if (W) for (const s of SITES) table[s.id] = Array.from({ length: 8 }, (_, i) => rate(s, today() + i)); };
  const bestOn = (list, i) => list.map(s => table[s.id] && table[s.id][i]).filter(Boolean).sort((a, b) => b.rating - a.rating || site(a.site).ferry - site(b.site).ferry || b.score - a.score || dist(site(a.site)) - dist(site(b.site)));
  const inSeason = () => preview || SITES.some(s => [0, 7].some(k => C.traffic(today() + k, s.lat).all >= C.FIRST));

  // ---- getting data ----
  let nid = 0; const wait = {};
  window.onFetch = (id, ok, text) => { const w = wait[id]; delete wait[id]; if (w) ok ? w[0](text) : w[1](new Error(text)); };
  const load = url => NV ? new Promise((a, b) => { wait[++nid] = [a, b]; NV.fetch(nid, url); }) : fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
  const json = url => load(url).then(JSON.parse), soft = p => p.catch(() => null);
  async function weather() {
    const u = C.pointUrl(POINTS), files = [...new Set(Object.values(ZONES))];
    const [open, marine, xml] = await Promise.all([soft(json(u[0]).then(C.parseOpen)), soft(json(u[1]).then(C.parseMarine)), Promise.all(files.map(f => soft(load(C.bomUrl(f)))))]);
    const base = open || await Promise.all(POINTS.map(p => json(C.metUrl(p)).then(C.parseMet))), bom = {};
    for (const z in ZONES) { try { bom[z] = C.parseBom(xml[files.indexOf(ZONES[z])], z); } catch (e) { } }
    W = { at: now(), base, marine, bom, from: open ? 'Open-Meteo' : 'MET Norway' }; put('weather', W);
  }
  async function refresh() {
    if (loading) return; loading = true; draw();
    const s = json(C.sightUrl(30)).then(j => { G = { at: now(), list: C.parseSights(j) }; gErr = ''; put('sights', G); }).catch(e => { gErr = e.message; });
    try { await weather(); wErr = ''; } catch (e) { wErr = e.message; }
    await s; loading = false; draw();
  }

  // ---- main screen ----
  function draw() {
    build();
    const on = S.alerts.on; $('bell').className = on ? 'on' : ''; $('bell').setAttribute('aria-label', on ? 'Alerts are on' : 'Alerts are off');
    $('pName').textContent = S.place ? S.place.name || 'Where you are' : 'Set your location';
    $('pSub').textContent = loading ? 'Updating…' : W ? 'Updated ' + (now() - W.at < 60e3 ? 'just now' : now() - W.at < H ? Math.round((now() - W.at) / 60e3) + ' min ago' : now() - W.at < 48 * H ? Math.round((now() - W.at) / H) + ' h ago' : Math.round((now() - W.at) / D) + ' days ago') : 'Lookouts from Noosa to Yamba';
    $('prev').hidden = !preview;
    const m = note || (wErr && !loading ? "Couldn't get the forecast. " + (W ? 'Showing the last one.' : 'Check your internet, then reopen the app.') : ''); $('msg').hidden = !m; $('msg').textContent = m;
    hero(); week(); best(); sights(); social();
    if (openSite) drawSite(); if ($('alertPage').classList.contains('open')) drawAlerts();
  }
  function hero() {
    const l = near(), q = C.season(today(), l.length ? l[0].lat : -27.43), t = today(); let h;
    if (!inSeason()) {
      const n = q.first - t, wk = Math.round(n / 7);
      h = `<h2>Can I see whales now?</h2><div class="big">Not yet</div><div class="lead">The first ones usually pass around ${about(q.first)}, ${n >= 14 ? wk + ' weeks' : n + ' days'} away.</div>
        <p class="small">Humpbacks are feeding near Antarctica over summer. Set alerts now and you'll hear when the season starts and when a good day is coming.</p>
        <div class="links"><button class="primary" data-go="alerts">Set alerts</button><button data-go="preview">Preview a July week</button></div>`;
    } else if (!l.length) h = `<h2>Best in the next 8 days</h2><div class="lead">No lookouts within ${S.reach} km of you.</div><p class="small">Choose a longer distance below.</p>`;
    else {
      const all = [0, 1, 2, 3, 4, 5, 6, 7].map(i => bestOn(l, i)[0]).filter(Boolean).sort((a, b) => b.rating - a.rating || a.day - b.day)[0];
      if (!all) h = `<h2>Best in the next 8 days</h2><div class="lead">${loading ? 'Getting the forecast…' : 'No forecast yet.'}</div>`;
      else { const s = site(all.site); h = `<h2>Best in the next 8 days</h2><div class="big">${C.WORDS[all.rating]}</div><button class="row" style="border:0;padding:0" data-site="${s.id}"><span><b class="lead">${dayName(all.day, 1)}, ${hours(all, s)}</b><b>${s.name}, ${s.area}</b>${[away(s), why(all)].filter(Boolean).join('. ')}</span></button>`; }
    }
    $('hero').innerHTML = h;
  }
  function week() {
    const season = inSeason(), l = near(), t = today(); if (pick != null && (pick < t || pick > t + 7)) pick = null;
    const open = [0, 1, 2, 3, 4, 5, 6, 7].find(i => bestOn(l, i).length), show = pick != null ? pick : t + (open || 0); // after dark, start on tomorrow
    $('week').querySelector('h2').textContent = season ? 'Next 8 days' : 'Lookouts near you';
    $('reach').hidden = !S.place; $('reach').innerHTML = [[50, '50 km'], [100, '100 km'], [200, '200 km'], [0, 'All']].map(r => `<button data-reach="${r[0]}" class="${S.reach === r[0] ? 'on' : ''}" aria-pressed="${S.reach === r[0]}">${r[1]}</button>`).join('');
    $('days').hidden = !season || !W;
    $('days').innerHTML = season && W ? Array.from({ length: 8 }, (_, i) => { const b = bestOn(l, i)[0], d = t + i, r = b ? b.rating : 0; return `<button data-day="${d}" class="r${r} ${d === show ? 'on' : ''}" aria-pressed="${d === show}" aria-label="${dayName(d, 1)}: ${b ? C.WORDS[r] : 'no rating'}">${i ? DAYS[wd(d)].slice(0, 3) : 'Today'}<b>${b ? (r ? C.WORDS[r] : 'None') : '–'}</b></button>`; }).join('') : '';
    const i = show - t, rows = season && W ? l.map(s => ({ s, r: table[s.id][i] })).sort((a, b) => (b.r ? b.r.rating : -1) - (a.r ? a.r.rating : -1) || (a.r && b.r ? a.s.ferry - b.s.ferry || b.r.score - a.r.score : 0)) : l.map(s => ({ s }));
    $('list').innerHTML = (l.length ? '' : `<p>No lookouts within ${S.reach} km. Choose a longer distance.</p>`) + rows.map(({ s, r }) => `<button class="row" data-site="${s.id}"><span><b>${s.name}</b><span class="small">${[s.area, away(s)].filter(Boolean).join(', ')}</span>${r ? `<br>${hours(r, s)}. ${why(r)}` : season && W ? '<br><span class="small">No 3 hours of daylight left</span>' : ''}</span>${r ? pill(r.rating) : ''}</button>`).join('');
  }

  // ---- the season chart ----
  function best() {
    const lat = near()[0] ? near()[0].lat : -27.43, q = C.season(today(), lat), a = q.first - 7, n = Math.ceil((q.last + 7 - a) / 7), wks = Array.from({ length: n }, (_, i) => { const d = a + i * 7; let N = 0, Z = 0; for (let k = 0; k < 7; k++) { const x = C.traffic(d + k, lat); N += x.n / 7; Z += x.s / 7; } return { d, n: N, s: Z }; });
    $('best').innerHTML = `<div class="row" style="border:0;padding-top:0"><span><b>${dm(q.north - 11)} to ${dm(q.north + 11)}</b>Most whales, heading north</span></div><div class="row"><span><b>${dm(q.south - 15)} to ${dm(q.south + 15)}</b>Heading south, mothers and calves often closer to shore</span></div><p class="small">You have a fair chance on a calm day from ${about(q.start)} to ${about(q.end)}. The peak can move by up to two weeks from year to year.</p>`;
    const w = 360, h = 150, b = 126, step = w / n, y = v => v * 112, t = today(), parts = [];
    wks.forEach((x, i) => {
      const X = i * step + 1, bw = step - 2, hn = y(x.n), hs = y(x.s), gap = hn > 2 && hs > 2 ? 2 : 0;
      if (hn > .5) parts.push(`<rect x="${X}" y="${b - hn}" width="${bw}" height="${hn}" rx="2" fill="var(--north)"/>`);
      if (hs > .5) parts.push(`<rect x="${X}" y="${b - hn - gap - hs}" width="${bw}" height="${hs}" rx="2" fill="var(--south)"/>`);
      const m = new Date((x.d + 6) * D); if (m.getUTCDate() <= 7) parts.push(`<text x="${X}" y="144">${MON[m.getUTCMonth()].slice(0, 3)}</text>`);
      parts.push(`<rect data-wk="${i}" x="${i * step}" y="0" width="${step}" height="${b}" fill="transparent"/>`);
    });
    if (t >= a && t < a + n * 7) { const X = (t - a) / 7 * step; parts.push(`<line x1="${X}" x2="${X}" y1="0" y2="${b}" stroke="var(--ink)" stroke-width="1.5"/><text x="${X > w - 50 ? X - 40 : X + 4}" y="10" style="fill:var(--ink)">Today</text>`); }
    $('chart').innerHTML = `<div class="key small"><span><i style="background:var(--north)"></i>Heading north</span><span><i style="background:var(--south)"></i>Heading south</span></div><svg class="ch" viewBox="0 0 ${w} 150" role="img" aria-label="Whales passing each week. Busiest around ${dm(q.north)} and ${dm(q.south)}."><line x1="0" x2="${w}" y1="${b}" y2="${b}" stroke="var(--line)"/>${parts.join('')}</svg><div class="read">Tap a week in ${q.year}</div>`;
    const svg = $('chart').querySelector('svg'), show = e => { const r = svg.getBoundingClientRect(), i = Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * n))), x = wks[i], v = x.n + x.s; $('chart').querySelector('.read').textContent = `Week of ${dm(x.d)}: about ${Math.max(1, Math.round(Math.min(1, v) * 100))}% of the busiest week, ${x.n > x.s * 2 ? 'mostly heading north' : x.s > x.n * 2 ? 'mostly heading south' : 'going both ways'}`; };
    svg.onpointermove = svg.onpointerdown = show;
  }

  // ---- sightings and social pages ----
  const sightRow = o => { let b = null; for (const s of SITES) { const k = C.km(o.lat, o.lon, s.lat, s.lon); if (!b || k < b.k) b = { s, k }; } const n = today() - o.day, when = n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 14 ? n + ' days ago' : dm(o.day) + ' ' + new Date(o.day * D).getUTCFullYear(); return `<button class="row" data-url="${esc(o.url)}"><span><b>${when}${o.t && n < 14 ? ', ' + hour(o.t, b.s.nsw) : ''}</b>${o.vague ? 'Somewhere around ' + b.s.area : b.k < 1.5 ? 'At ' + b.s.name : Math.round(b.k) + ' km from ' + b.s.name}</span></button>`; };
  function sights() {
    const l = G ? G.list : [], n = l.filter(o => today() - o.day <= 7).length;
    $('sights').innerHTML = `<p>${G ? (n ? `<b>${n === 30 ? '30 or more' : n} whale ${n === 1 ? 'sighting' : 'sightings'}</b> logged between Noosa and Yamba in the last 7 days.` : 'No whales logged between Noosa and Yamba in the last 7 days.') + (l.length ? ' Latest:' : '') : loading ? 'Looking for sightings…' : "Couldn't get sightings right now."}</p>${gErr && G && !loading ? '<p class="small">Couldn\'t check for new ones just now.</p>' : ''}` + l.slice(0, 4).map(sightRow).join('') + '<p class="small">Logged by the public on iNaturalist. Not every whale gets logged, and some go up days later.</p>';
  }
  const fb = q => 'https://www.facebook.com/search/posts/?q=' + encodeURIComponent(q), F = 'https://www.facebook.com/', I = 'https://www.instagram.com/';
  const LINKS = [['Sunshine Coast', [['Search Facebook', fb('whales Sunshine Coast')], ['Sunreef', F + 'sunreef'], ['Sunreef Instagram', I + 'sunreef_mooloolaba']]],
    ['Gold Coast', [['Search Facebook', fb('whales Gold Coast')], ['Humpbacks & High-Rises', F + 'HumpbacksandHighrises'], ['Whale Watch Queensland', F + 'WhaleWatchQueensland'], ['Gold Coast Whale Watch', F + 'goldcoastwhalewatch/'], ['Live sightings map', 'https://www.hhr.org.au/research/sighting-maps/']]],
    ['Byron Bay', [['Search Facebook', fb('whales Byron Bay')], ['Blue Bay Whale Watching', F + 'bluebaywhalewatching/'], ['Byron Bay Whale Watching', I + 'byronbaywhalewatching/']]],
    ['Yamba', [['Search Facebook', fb('whales Yamba')], ['Yamba Whale Watch', F + 'p/Yamba-Whale-Watch-100057451869297/']]]];
  const btns = l => `<div class="links">${l.map(x => `<button data-url="${esc(x[1])}">${esc(x[0])}</button>`).join('')}</div>`;
  const social = () => { $('social').innerHTML = LINKS.map(g => `<h3>${g[0]}</h3>${btns(g[1])}`).join('') + `<h3>Saw one?</h3>${btns([['Report it to local researchers', 'https://www.hhr.org.au/report-a-sighting/']])}`; };

  // ---- one lookout ----
  function drawSite() {
    const s = site(openSite), l = table[s.id] || [], q = C.season(today(), s.lat), season = inSeason(), town = s.area.split(',')[0]; $('sName').textContent = s.name;
    const b = W && W.bom[s.zone], texts = b ? Object.keys(b).map(Number).filter(d => d >= today()).sort((x, y) => x - y) : [];
    $('site').innerHTML = `<p>${[s.area, away(s)].filter(Boolean).join(', ')}. ${s.note}</p>${btns([['Map and directions', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.name + ', ' + s.area)}`], ['Facebook posts', fb('whale ' + s.name)], ['Instagram', I + 'explore/tags/' + (town + 'whales').toLowerCase().replace(/[^a-z]/g, '') + '/']])}
      <h3>${season ? 'Next 8 days' : 'Not in season'}</h3>` + (season ? l.map((r, i) => `<div class="row"><span><b>${dayName(today() + i, 1)}</b>${r ? `${hours(r, s)}. ${why(r)}` : 'No forecast, or no 3 hours of daylight left'}</span>${r ? pill(r.rating) : ''}</div>`).join('') || '<p>No forecast yet.</p>' : `<p>First whales here around ${about(q.first)}. Busiest about ${dm(q.north)} heading north, and ${dm(q.south)} heading south.</p>`) +
      (texts.length ? `<h3>Bureau forecast for these waters</h3>` + texts.map(d => `<p><b>${dayName(d, 1)}.</b> ${esc(b[d].text)}</p>`).join('') : '');
  }

  // ---- alerts ----
  const A = () => S.alerts, chosen = () => (A().sites || []).map(site).filter(Boolean);
  function sendAlerts() {
    save(); if (!NV) return;
    const l = chosen(), pts = [...new Set(l.map(s => s.w))], P = pts.map(i => POINTS[i]), u = l.length ? C.pointUrl(P) : ['', ''];
    NV.setAlerts(JSON.stringify({ on: A().on && l.length > 0, min: A().min, days: A().days, ahead: A().ahead, season: A().season, sightings: A().sightings, first: C.season(today(), l.length ? l[0].lat : -27.43).first, openUrl: u[0], marineUrl: u[1], metUrls: P.map(C.metUrl), sightUrl: C.sightUrl(30),
      sites: l.map(s => ({ id: s.id, name: s.name, area: s.area, lat: s.lat, lon: s.lon, near: s.near, nsw: s.nsw, zone: s.zone, bomUrl: C.bomUrl(ZONES[s.zone]), p: pts.indexOf(s.w) })) }));
  }
  function matches() { // the days these settings would pick from the forecast on screen, ignoring the July preview
    const out = []; for (let i = 0; i <= A().ahead; i++) { const d = today() + i; if (A().days === 'weekend' && wd(d) % 6) continue; const b = chosen().map(s => rate(s, d, true)).filter(Boolean).sort((x, y) => y.score - x.score)[0]; if (b && b.rating >= A().min) out.push(b); } return out;
  }
  function drawAlerts() {
    const a = A(), seg = (k, l) => `<div class="seg">${l.map(x => `<button data-set="${k}" data-v="${x[0]}" class="${a[k] === x[0] ? 'on' : ''}" aria-pressed="${a[k] === x[0]}">${x[1]}</button>`).join('')}</div>`, chk = (k, t, sub) => `<label class="row"><span><b>${t}</b><span class="small">${sub}</span></span><input type="checkbox" data-chk="${k}" ${a[k] ? 'checked' : ''}></label>`;
    const m = a.on ? matches() : [], block = NV && a.on && !NV.canNotify(), l = SITES.slice(); if (S.place) l.sort((x, y) => dist(x) - dist(y));
    $('alerts').innerHTML = chk('on', 'Alert me about good whale days', 'Checks the forecast through the day, even when the app is closed.') +
      (block ? '<p>Notifications are off for Whale Watch, so alerts can\'t reach you.</p><button class="primary wide" data-go="notify">Allow notifications</button>' : '') +
      (a.on ? `<p>${!chosen().length ? 'Choose at least one lookout below.' : m.length ? 'Right now this matches: ' + m.map(b => `${dayName(b.day)} at ${site(b.site).name} (${C.WORDS[b.rating].toLowerCase()})`).join(', ') + '.' : C.traffic(today() + 7, chosen()[0].lat).all < C.FIRST ? `Nothing yet. Whales reach here around ${about(C.season(today(), chosen()[0].lat).first)}.` : 'Nothing in the forecast matches right now.'}</p>
        <h3>How good</h3>${seg('min', [[3, 'Good or great'], [4, 'Only great']])}<h3>Which days</h3>${seg('days', [['any', 'Any day'], ['weekend', 'Weekends']])}<h3>How far ahead</h3>${seg('ahead', [[1, '1 day'], [3, '3 days'], [7, '7 days']])}<div class="small">Forecasts get less reliable further out. If a day you were told about turns bad, you'll hear that too.</div>
        <h3>Also tell me when</h3>${chk('season', 'The season is about to start', 'Once a year, about two weeks before the first whales.')}${chk('sightings', 'Someone logs a whale near my lookouts', 'Within 30 km, from iNaturalist.')}
        <h3>Lookouts to watch</h3>${l.map(s => `<label class="row"><span><b>${s.name}</b><span class="small">${[s.area, away(s)].filter(Boolean).join(', ')}</span></span><input type="checkbox" data-pick="${s.id}" ${(a.sites || []).includes(s.id) ? 'checked' : ''}></label>`).join('')}
        <h3>Check it works</h3><button class="wide" data-go="test">Send a test alert</button><p class="small">Alerts come between 7 am and 8 pm. Android decides exactly when to check, so one can be a few hours late.</p>` : '');
  }
  $('alerts').onchange = e => {
    const c = e.target.dataset, a = A();
    if (c.chk) { a[c.chk] = e.target.checked; if (c.chk === 'on' && a.on) { if (!a.sites || !a.sites.length) { const l = near().filter(s => !s.ferry); a.sites = (l.length ? l : SITES).slice(0, S.place ? 5 : 19).map(s => s.id); } if (NV && !NV.canNotify()) NV.askNotify(); } }
    if (c.pick) a.sites = e.target.checked ? [...(a.sites || []), c.pick] : a.sites.filter(x => x !== c.pick);
    sendAlerts(); draw();
  };

  $('about').innerHTML = `<p>Each lookout's day is rated on two things: how many whales are passing, and how easy they are to spot. The rating is for the best 3 daylight hours. It's an estimate, not a promise.</p>
    <h3>How many whales</h3><p>There's no live count of whales along this coast, so this comes from the usual season. Northbound numbers peak in late June to early July at Point Lookout. Southbound numbers at Peregian Beach have moved about three weeks earlier since 2003, to mid-September. The dates come from published surveys; the start and end of the season were set to match about 1,050 humpbacks people have logged here on iNaturalist.</p>
    <h3>How easy to spot</h3><p>Wind matters most, because whitecaps hide the blow. Up to about 15 km/h is ideal and over 35 km/h is hard going. Waves, rain and low morning sun over the water also count against a time. Headlands that stick out get a small boost. The cut-offs are judgement, guided by the conditions whale surveys stop counting in.</p>
    <h3>Weather</h3><p>The Bureau of Meteorology's coastal waters forecast comes first, for about the next 4 days. Hour-by-hour detail and later days come from Open-Meteo, or MET Norway if that doesn't answer.</p>
    <h3>Sightings</h3><p>Facebook and Instagram don't let apps read posts, so those are links. The list in the app is from iNaturalist, where people log wildlife.</p>
    <p class="small">Sources: University of Queensland surveys (Scientific Reports, 2025), Point Lookout and Cape Byron surveys (Journal of Cetacean Research and Management), Bureau of Meteorology, <span>Open-Meteo (CC BY 4.0)</span>, MET Norway, iNaturalist. Not affiliated with any of them. Stay well back from cliff edges and don't use this for boating.</p>`;

  // ---- buttons ----
  const page = (id, on) => { $(id).classList.toggle('open', on); if (on) $(id).firstElementChild.scrollTop = 0; else if (id === 'sitePage') openSite = null; };
  window.onBack = () => { const p = [...document.querySelectorAll('.page.open')].pop(); if (!p) return false; page(p.id, false); return true; };
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('close' in d) return page(b.closest('.page').id, false);
    if (d.site) { openSite = d.site; drawSite(); return page('sitePage', true); }
    if (d.url) return NV ? NV.open(d.url) : window.open(d.url, '_blank');
    if (d.day) { pick = +d.day; return week(); }
    if (d.reach) { S.reach = +d.reach; save(); return draw(); }
    if (d.set) { A()[d.set] = d.set === 'days' ? d.v : +d.v; sendAlerts(); return drawAlerts(); }
    if (d.go === 'alerts') { drawAlerts(); return page('alertPage', true); }
    if (d.go === 'preview') { preview = true; draw(); return scrollTo(0, 0); }
    if (d.go === 'notify') return NV.askNotify();
    if (d.go === 'test') { if (NV) { if (NV.canNotify()) NV.testAlert(); else NV.askNotify(); } }
  });
  $('bell').onclick = () => { drawAlerts(); page('alertPage', true); };
  $('aboutGo').onclick = () => page('aboutPage', true);
  $('prevOff').onclick = () => { preview = false; draw(); };
  $('place').onclick = () => page('locPage', true);

  // ---- location ----
  const setPlace = p => { S.place = p; note = ''; save(); page('locPage', false); draw(); };
  window.onLocation = (lat, lon, name) => setPlace({ lat, lon, name });
  window.onLocationError = m => { $('hits').innerHTML = `<p>${esc(m)}</p>`; };
  window.onNote = m => { note = m; draw(); };
  $('useGps').onclick = () => { $('hits').innerHTML = '<p>Finding you…</p>'; NV ? NV.getLocation() : navigator.geolocation.getCurrentPosition(p => onLocation(p.coords.latitude, p.coords.longitude, ''), () => onLocationError("Couldn't find your location.")); };
  let timer = 0, found = [];
  $('q').oninput = () => { clearTimeout(timer); const q = $('q').value.trim(); if (q.length < 3) { $('hits').innerHTML = ''; return; } timer = setTimeout(async () => {
    try { const j = await json('https://geocoding-api.open-meteo.com/v1/search?count=8&countryCode=AU&name=' + encodeURIComponent(q)); if ($('q').value.trim() !== q) return; found = j.results || []; $('hits').innerHTML = found.map((r, i) => `<button class="row" data-hit="${i}"><span><b>${esc(r.name)}</b><span class="small">${esc(r.admin1 || '')}</span></span></button>`).join('') || '<p>No places found.</p>'; }
    catch (e) { $('hits').innerHTML = "<p>Couldn't search. Check your internet.</p>"; } }, 350); };
  $('hits').onclick = e => { const b = e.target.closest('[data-hit]'); if (b) { const r = found[b.dataset.hit]; setPlace({ lat: r.latitude, lon: r.longitude, name: r.name }); } };

  // ---- updates ----
  let upd = null, act = null;
  const banner = (t, b, f) => { $('upd').hidden = !t; $('updTxt').textContent = t; $('updGo').hidden = !b; $('updGo').textContent = b || ''; act = f; };
  function updates() {
    if (NV.canInstallQuietly() && !NV.canInstall()) return banner('Allow Whale Watch to install its own updates. You only need to do this once.', 'Allow', () => NV.allowInstalls());
    if (!upd) return banner('');
    const v = 'Version ' + upd.versionName;
    if (NV.canInstallQuietly() && NV.refused() !== upd.versionCode) { NV.prepareUpdate(upd.file, upd.versionCode); return banner(v + ' will install when you leave the app. ' + (upd.notes || '')); }
    banner(v + ' is ready. ' + (upd.notes || ''), 'Update', () => NV.installUpdate(upd.file));
  }
  window.onUpdateInfo = t => { try { const u = JSON.parse(t); if (u.versionCode > NV.versionCode()) { upd = u; updates(); } } catch (e) { } };
  window.onUpdateProgress = t => { $('updTxt').textContent = t; };
  $('updGo').onclick = () => act && act();
  let checked = 0;
  const check = () => { if (!NV) return; updates(); if (now() - checked > 10 * 60e3) { checked = now(); NV.checkUpdate(); } };

  window.onShow = () => { check(); if (!W || now() - W.at > 30 * 60e3 || !G || now() - G.at > 30 * 60e3) refresh(); else draw(); };
  if (S.alerts.on) sendAlerts(); // a new version may have better lookouts or addresses
  if (!S.place) page('locPage', true);
  onShow();
})();
