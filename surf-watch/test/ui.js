// Drives the real screens with made-up data in the services' formats. Run: node test/ui.js <folder for screenshots>
const { chromium } = require('playwright'), path = require('path'), assert = require('assert'), H = 3600e3, dir = process.argv[2] || '.';
const NOW = Date.UTC(2026, 11, 27, 22, 10); // 8:10 am on Monday 28 December in Brisbane
const down = new Set(); let gale = false, warned = false, asked = [];
const day0 = Date.UTC(2026, 11, 27, 14), hourly = n => Array.from({ length: n * 24 }, (_, i) => day0 + i * H), many = u => u.searchParams.get('latitude').split(',');
function answer(u) {
  asked.push(u.href);
  for (const d of down) if (u.href.includes(d)) throw new Error('HTTP 503');
  if (u.host.startsWith('geocoding')) return { results: [{ name: 'Alice Springs', latitude: -23.7, longitude: 133.88, admin1: 'Northern Territory' }] };
  if (u.host.startsWith('router')) { const p = u.pathname.split('/').pop().split(';').map(x => x.split(',').map(Number)); return { code: 'Ok', durations: [p.map(q => 60 * Math.round(10 + 111 * Math.hypot(q[1] - p[0][1], (q[0] - p[0][0]) * .89) * .85))] }; }
  if (u.host.startsWith('marine')) return many(u).map(() => { const t = hourly(4), k = v => t.map(() => v), o = { time: t.map(x => x / 1000) }; for (const [n, v] of [['wave', [1, 9, 100]], ['swell_wave', [.9, 10, 110]], ['secondary_swell_wave', [.3, 6, 60]], ['wind_wave', [.2, 3, 40]]]) ['height', 'period', 'direction'].forEach((x, i) => { o[n + '_' + x] = k(v[i]); }); return { hourly: o }; });
  if (u.host === 'api.open-meteo.com') return many(u).map(() => { const t = hourly(4), sp = x => { const h = (x + 10 * H) / H % 24; return gale ? 42 : h >= 13 && h <= 18 ? 29 : 8; }; return { hourly: { time: t.map(x => x / 1000), wind_speed_10m: t.map(sp), wind_direction_10m: t.map(() => 30), wind_gusts_10m: t.map(x => sp(x) * 1.4) } }; });
  if (u.host === 'api.met.no') return { properties: { timeseries: hourly(4).filter(t => t > NOW - H).map(t => ({ time: new Date(t).toISOString(), data: { instant: { details: { wind_speed: 3, wind_from_direction: 200 } } } })) } };
  if (u.host.startsWith('apps.des')) return 'Wave data\nSite, SiteNumber, Seconds, DateTime, Latitude, Longitude, Hsig, Hmax, Tp, Tz, SST, Direction, Current Speed, Current Direction\n' + [['Caloundra', 54, NOW / 1000 - 1200, 'x', -26.846, 153.155, 1.2, 2, 9, 5, 26, 95, 0, 0], ['Weipa', 2, NOW / 1000 - 1200, 'x', -12.6, 141.6, 1.2, 2, 9, 5, 26, 95, 0, 0]].map(r => r.join(',')).join('\n');
  if (u.pathname.includes('/tides/')) { let o = ''; for (let i = 0; i < 27; i++) o += `<td data-time-utc="${new Date(NOW - 36 * H + i * 6.2 * H).toISOString()}" class="localtime ${i % 2 ? 'high' : 'low'}-tide">x</td><td class="height ${i % 2 ? 'high' : 'low'}-tide">${i % 2 ? 1.8 : .3} m</td>`; return o; }
  if (u.pathname.endsWith('60920.xml')) return [[94569, -26.599, 153.0912, 'Sunshine Coast Airport', gale ? 44 : 28], [94590, -27.26, 153.24, 'Inner Beacon', gale ? 44 : 7], [99496, -27, 153.24, 'North West 10 Beacon', gale ? 44 : 12], [94578, -27.39, 153.13, 'Brisbane Airport', gale ? 44 : 0]].map(s => `<station wmo-id="${s[0]}" lat="${s[1]}" lon="${s[2]}" description="${s[3]}"><period time-utc="${new Date(NOW - 10 * 60e3).toISOString()}"><element type="wind_spd_kmh">${s[4]}</element><element type="wind_dir_deg">30</element><element type="gust_kmh">${s[4] + 8}</element></period></station>`).join('');
  if (/IDQ1060|IDN11100/.test(u.pathname)) return ['QLD_ME001', 'QLD_ME002', 'QLD_ME003', 'QLD_PW014', 'NSW_PW001', 'NSW_PT148'].map(a => `<area aac="${a}"><forecast-period start-time-utc="2026-12-27T14:00:00Z" end-time-utc="2026-12-28T14:00:00Z"><text type="uv_alert">Sun protection 7:30am to 4:00pm, UV Index predicted to reach 14 [Extreme]</text></forecast-period></area>`).join('');
  if (/IDQ11290|IDN11001/.test(u.pathname)) return ['QLD_MW012', 'QLD_MW013', 'NSW_MW008'].map(a => `<area aac="${a}"><forecast-period start-time-utc="2026-12-27T17:00:00Z" end-time-utc="2026-12-28T14:00:00Z"><text type="forecast_winds">Northerly 15 to 20 knots.</text><text type="forecast_seas">Below 1 metre.</text></forecast-period></area>`).join('');
  if (u.pathname.includes('warnings')) return warned ? '<item><title>28/04:36 EST Hazardous Surf Warning for Sunshine Coast</title></item>' : '<item><title>28/04:36 EST Heatwave Warning (QLD)</title></item>';
  throw new Error('HTTP 404');
}
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, colorScheme: scheme, timezoneId: 'Australia/Brisbane' }), p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.exposeFunction('_f', (id, url) => { try { const r = answer(new URL(url)); return [true, typeof r === 'string' ? r : JSON.stringify(r)]; } catch (e) { return [false, e.message]; } });
    await p.addInitScript(n => { window.TEST_NOW = n; window.Native = { fetch: (i, u) => _f(i, u).then(r => onFetch(i, ...r)), getLocation: () => setTimeout(() => window.denied ? onLocationError('Location permission is off.') : onLocation(-27.16, 152.96, 'Burpengary'), 20), checkUpdate: () => { }, versionCode: () => 1, canInstall: () => true, allowInstalls: () => { }, canInstallQuietly: () => !window.oldPhone, refused: () => 0, prepareUpdate: (f, v) => { window.prepared = [f, v]; }, installUpdate: f => { window.tapped = f; }, openUrl: u => { window.opened = u; } }; }, NOW);
    const url = 'file://' + path.resolve(__dirname, '../app/assets/index.html'), T = s => p.innerText(s), ready = () => p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent)), fresh = async () => { asked = []; if (p.url() === 'about:blank') await p.goto(url); await p.evaluate(() => { const s = localStorage.settings; localStorage.clear(); if (s) localStorage.settings = s; }); await p.goto(url); await ready(); };
    const names = () => p.locator('.beach .nm b').allInnerTexts(), cell = (n, i) => p.locator('.beach', { hasText: n }).first().locator('.cell').nth(i).innerText();
    const flat = async w => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.cell b')].every(e => !e.offsetParent || e.scrollWidth <= e.clientWidth + 1)), w + ' overflows ' + await p.evaluate(() => [...document.querySelectorAll('.cell b')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.innerText + e.scrollWidth + '>' + e.clientWidth).slice(0, 4).join()));

    await fresh(); assert.equal(await T('#pName'), 'Burpengary'); assert.equal(await T('#hrs'), '1 hour'); assert(!await p.isVisible('#msg')); assert(!await p.isVisible('#alert')); await flat('main');
    const one = await names(); assert(one.includes('Mooloolaba') && one.includes('Woorim') && !one.includes('Noosa Main Beach'), one.join());
    assert.match(await T('#sum'), /^\d+ of \d+ beaches are windy/); assert.match(await T('#sum'), /Wind picks up/); assert.match(await cell('Mooloolaba', 0), /28[\s\S]*Windy, NE/); assert.match(await cell('Suttons Beach', 1), /Flat/); assert.match(await cell('Kings Beach', 3), /m [↑↓]\n(Coming in, high|Going out, low) \d/); assert.match(await cell('Woorim', 4), /Moderate/);
    await p.screenshot({ path: `${dir}/${scheme}-main.png`, fullPage: true });
    // the buoy lifts the surf near it
    const withBuoy = await cell('Moffat Beach', 1); down.add('apps.des'); await fresh(); assert.notEqual(await cell('Moffat Beach', 1), withBuoy); assert(!await p.isVisible('#msg'), 'a missing buoy is not worth a message'); down.clear(); await fresh();
    // sorting
    await p.click('[data-s=wind]'); const w = (await p.locator('.beach .cell:first-child b').allInnerTexts()).map(parseFloat); assert.deepEqual(w, w.slice().sort((a, b) => a - b)); await p.click('[data-s=surf]'); assert.doesNotMatch(await p.locator('.beach .cell:nth-child(2)').first().innerText(), /Flat/); await p.click('[data-s=near]');
    // later today and tomorrow
    await p.locator('#slide').fill('6'); assert.equal(await T('#whenTxt'), 'Today at 2 pm'); assert.match(await T('#sum'), /^All \d+ beaches look windy/); await p.locator('#slide').fill('24'); assert.equal(await T('#whenTxt'), 'Tomorrow at 8 am'); await p.click('#nowBtn'); assert.equal(await T('#whenTxt'), 'Right now');
    // a wider range only asks for the new places, and is remembered
    asked = []; for (let i = 0; i < 5; i++) await p.click('[data-r="1"]'); await p.waitForTimeout(700); await ready(); const wide = await names(); assert(wide.length > one.length && wide.includes('Lennox Head'), wide.join()); assert(!asked.some(u => u.includes('router')), 'drive times asked twice'); assert(!asked.some(u => u.includes('IDQ60920')), 'Queensland asked twice'); assert.match(await cell('Lennox Head', 3), /NSW/); await flat('wide list');
    // one beach over the border keeps its own time
    await p.locator('.beach', { hasText: 'Lennox Head' }).click(); assert.match(await T('#tideTxt'), /Times here are NSW time/); assert.match(await T('#coast'), /28 to 37 km\/h/); assert.equal(await p.locator('#beachPage svg[role=img]').count(), 3); assert.match(await T('#uvTxt'), /Reaches 14 \(extreme\)/); await p.click('#days [data-d="2"]'); assert.equal(await p.locator('#beachPage svg[role=img]').count(), 3); assert.match(await T('#uvTxt'), /Sun protection from about/);
    await p.locator('#cWind svg').click({ position: { x: 200, y: 60 } }); assert.match(await T('#cWind .read'), /km\/h from the NE, gusts/); await p.click('#go'); assert.match(await p.evaluate(() => opened), /google\.com\/maps\/dir.*-28\.793,153\.594/); await p.click('summary'); assert(await p.locator('#hours tr').count() > 20); await flat('beach'); assert.equal(await p.evaluate(() => onBack()), true); assert.equal(await p.evaluate(() => onBack()), false);
    await p.goto(url); await ready(); assert.equal(await T('#hrs'), '3.5 hours'); for (let i = 0; i < 6; i++) await p.click('[data-r="-1"]'); assert.equal(await T('#hrs'), '30 min'); assert(await p.isDisabled('[data-r="-1"]')); await p.click('[data-r="1"]');
    // backups: driving service, wind forecast
    down.add('router').add('//api.open-meteo.com'); await fresh(); assert.match(await p.locator('.beach .nm').first().innerText(), /about/); assert.match(await T('#sum'), /Least wind/); assert(!await p.isVisible('#msg')); down.clear();
    // some data missing is said, and what's left still shows
    down.add('marine'); await fresh(); assert.match(await T('#msg'), /Couldn't get the waves/); assert.match(await cell('Mooloolaba', 1), /–/); assert.match(await cell('Mooloolaba', 0), /28/); down.clear();
    down.add('/tides/'); await fresh(); assert.match(await T('#msg'), /some tides/); assert.match(await cell('Mooloolaba', 3), /–/); down.clear(); await p.click('#refresh'); await p.waitForFunction(() => document.getElementById('msg').hidden && /m [↑↓]/.test(document.getElementById('list').textContent)); assert.match(await cell('Mooloolaba', 3), /m [↑↓]/);
    // no internet keeps the last answer; with nothing saved it says so
    down.add('https'); await p.click('#refresh'); await p.waitForFunction(() => !document.getElementById('msg').hidden); assert.match(await T('#msg'), /This is from 8:10 am/); assert.match(await cell('Mooloolaba', 0), /28/); await fresh().catch(() => { }); assert.match(await T('#msg'), /Check your internet/); assert(!await p.isVisible('#main')); down.clear();
    // very windy, with a surf warning
    gale = warned = true; await fresh(); assert.match(await T('#sum'), /^All \d+ beaches are windy/); assert.match(await cell('Mooloolaba', 0), /Very windy/); assert.match(await T('#alert'), /hazardous surf warning/); await p.screenshot({ path: `${dir}/${scheme}-gale.png` }); gale = warned = false;
    // far away, updates, location refused on first run
    await p.click('#place'); await p.fill('#q', 'Alice'); await p.click('.hit'); await p.waitForFunction(() => /No beaches near here/.test(document.getElementById('sum').textContent));
    await p.evaluate(() => onUpdateInfo('{"versionCode":2,"versionName":"1.1","file":"x.apk"}')); assert.match(await T('#updTxt'), /1\.1 will install when you leave/); assert.deepEqual(await p.evaluate(() => prepared), ['x.apk', 2]); await p.evaluate(() => { oldPhone = true; onShow(); }); await p.click('#updGo'); assert.equal(await p.evaluate(() => tapped), 'x.apk');
    await p.click('[data-r="1"]'); await p.evaluate(() => localStorage.clear()); await p.addInitScript(() => { window.denied = true; }); await p.goto(url); await p.waitForFunction(() => /permission is off/.test(document.getElementById('msg').textContent)); assert(!await p.isVisible('#main')); assert(!await p.isVisible('#range'));
    assert.deepEqual(errs, []); await ctx.close();
  }
  await b.close(); console.log('ui ok');
})().catch(e => { console.error(e); process.exit(1); });
