// Drives the real screens with made-up weather in the services' formats. Run: node test/ui.js <folder for screenshots>
const { chromium } = require('playwright'), path = require('path'), assert = require('assert'), H = 3600e3, dir = process.argv[2] || '.', off = 10 * H;
let NOW = Date.UTC(2026, 11, 27, 6, 40), base = 26, mode = 'ok'; // 4:40 pm in Brisbane
const temp = t => base + 5 * Math.sin((new Date(t + off).getUTCHours() - 9) / 24 * 2 * Math.PI), f2 = n => String(n).padStart(2, '0');
const st = t => { const d = new Date(t); return d.getUTCFullYear() + f2(d.getUTCMonth() + 1) + f2(d.getUTCDate()) + f2(d.getUTCHours()) + f2(d.getUTCMinutes()) + '00'; };
function answer(u) {
  if (mode === 'down') throw new Error('offline');
  if (u.host.startsWith('geocoding')) return { results: [{ name: 'Burpengary', latitude: -27.16, longitude: 152.96, country_code: 'AU', country: 'Australia', admin1: 'Queensland' }] };
  if (u.host.startsWith('api.open-meteo')) { if (mode === 'limit') throw new Error('HTTP 429'); const T = []; for (let t = Math.floor(NOW / H) * H - 72 * H; t < NOW + 60 * H; t += H) T.push(t); return u.searchParams.get('latitude').split(',').map(() => ({ timezone: 'Australia/Brisbane', hourly: { time: T.map(t => t / 1000), temperature_2m: T.map(t => temp(t) + 1) } })); }
  if (u.host === 'api.met.no') { const s = []; for (let t = Math.ceil(NOW / H) * H; t < NOW + 60 * H; t += H) s.push({ time: new Date(t).toISOString(), data: { instant: { details: { air_temperature: temp(t) } } } }); return { properties: { timeseries: s } }; }
  if (u.pathname.endsWith('60920.xml')) return '<product><station wmo-id="94590" lat="-27.22" lon="153.09" description="Redcliffe"></station><station wmo-id="94576" lat="-27.48" lon="153.04" description="Brisbane"></station></product>';
  if (u.pathname.includes('60910.')) { const d = []; for (let t = Math.floor(NOW / (H / 2)) * H / 2; t > NOW - 72 * H; t -= H / 2) d.push({ aifstime_utc: st(t), air_temp: temp(t) }); return { observations: { data: d } }; }
  if (u.pathname.endsWith('IDQ11295.xml')) return require('fs').readFileSync(path.join(__dirname, '../app/assets/places.js'), 'utf8').match(/QLD_PT\d+/g).map(c => `<area aac="${c}">` + [27, 28, 29].map(d => `<forecast-period end-time-utc="${new Date(Date.UTC(2026, 11, d, 14)).toISOString()}"><element type="air_temperature_minimum" units="Celsius">${base - 5}</element><element type="air_temperature_maximum" units="Celsius">${base + 5}</element></forecast-period>`).join('') + '</area>').join('');
  throw new Error('HTTP 404');
}
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, colorScheme: scheme, deviceScaleFactor: 1, timezoneId: 'UTC' }), p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.exposeFunction('_f', async (id, url) => { try { const r = answer(new URL(url)); return [true, typeof r === 'string' ? r : JSON.stringify(r)]; } catch (e) { return [false, e.message]; } });
    await p.exposeFunction('_now', () => NOW);
    await p.addInitScript(() => { window.Native = { fetch: (i, u) => _f(i, u).then(r => onFetch(i, ...r)), getLocation: () => setTimeout(() => window.denied ? onLocationError('Location permission is off.') : onLocation(-27.16, 152.96, 'Burpengary'), 20), checkUpdate: () => { }, versionCode: () => 1, canInstall: () => !!window.allowed, allowInstalls: () => { window.allowed = true; onShow(); }, canInstallQuietly: () => !window.oldPhone, refused: () => window.no || 0, prepareUpdate: (f, v) => { window.prepared = [f, v]; }, installUpdate: f => { window.tapped = f; } }; });
    const url = 'file://' + path.resolve(__dirname, '../app/assets/index.html'), T = s => p.innerText(s), at = async (n, v, m = 'ok') => { NOW = n; base = v; mode = m; await p.addInitScript(x => { window.TEST_NOW = x; }, n); await p.goto(url); await p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent)); assert(await p.isVisible('#main')); assert(!await p.isVisible('#msg')); };
    const flat = async () => { assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll'); assert(await p.evaluate(() => { const a = document.querySelector('#pic svg').getBoundingClientRect(), b = document.getElementById('wear').getBoundingClientRect(); return a.right <= b.left; }), 'picture and words overlap'); };
    const eve = Date.UTC(2026, 11, 27, 6, 40);

    await at(eve, 23.5); // warm evening
    assert.equal(await T('#wear'), 'Short pyjamas'); assert.equal(await T('#when'), 'For bed at 7 pm'); assert.deepEqual(await p.locator('.opt b').allInnerTexts(), ['Nappy and singlet', 'Nappy and singlet under a light muslin wrap', 'Nappy and a 0.2 tog sleep suit or bag', 'Short-sleeve bodysuit and a 0.2 tog sleep suit or bag']); assert.match(await T('#warn'), /really 27° or warmer: just a nappy/); await flat();
    await p.screenshot({ path: `${dir}/${scheme}-main.png`, fullPage: true });
    await p.click('[data-open=infoPage]'); assert.equal(await p.locator('#ladder tr.on').count(), 1); await flat(); await p.screenshot({ path: `${dir}/${scheme}-info.png` }); assert.equal(await p.evaluate(() => onBack()), true); assert.equal(await p.evaluate(() => onBack()), false);

    // a thermometer reading changes the answer and is remembered
    await p.click('#roomBtn'); await p.screenshot({ path: `${dir}/${scheme}-room.png` });
    for (let i = 0; i < 6; i++) await p.click('#readStep [data-d="1"]'); await p.click('#readSave');
    assert.equal(await T('#wear'), 'Just a nappy'); assert.match(await T('#roomNote'), /latest thermometer reading/); await p.screenshot({ path: `${dir}/${scheme}-hot.png`, fullPage: true });
    await at(eve + 24 * H, 23.5); assert.match(await T('#roomNote'), /adjusted by your last reading/); await p.click('#roomBtn'); await p.click('#readList [data-x]'); assert.equal(await T('#readList'), '');

    // aircon and bedtime
    await p.click('[data-m=ac]'); await p.click('#acStep [data-d="-1"]'); await p.click('#bedStep [data-d="1"]'); await p.click('#roomPage [data-close]');
    assert.equal(await T('#wear'), 'Long-sleeve pyjamas'); assert.equal(await T('#when'), 'For bed at 7:30 pm'); assert(!await p.isVisible('#later')); assert(!await p.isVisible('#warn'));
    // aircon off at 9:30, on a night that's warm without it
    await p.click('#airBtn'); await p.click('[data-u=off]'); assert.equal(await T('#offStep b'), '9:30 pm'); await p.screenshot({ path: `${dir}/${scheme}-setup.png`, fullPage: true });
    await p.click('#ages [data-a="2"]'); await p.click('#roomPage [data-close]'); assert.match(await T('#airBtn'), /Aircon 23°, off 9:30 pm/); assert.match(await T('#ageBtn'), /1 to 2 years/);
    await at(eve + 24 * H, 30); assert.equal(await T('#wear'), 'Just a nappy'); assert.match(await T('#rise'), /starts at 23° but could reach 28° after the aircon goes off/); assert.match(await T('#rows'), /Undies/); assert(!/wrap/.test(await T('#rows'))); await flat(); await p.screenshot({ path: `${dir}/${scheme}-off.png`, fullPage: true });
    await at(Date.UTC(2026, 11, 28, 16, 10), 30); assert(!await p.isVisible('#rise')); assert.match(await T('#temps'), /Room now\s+(2[89]|3\d)°/); // 2:10 am, long after it went off
    await at(eve + 24 * H, 23.5); await p.click('#ageBtn'); await p.click('#ages [data-a="0"]'); await p.click('#mode [data-m=open]'); await p.click('#roomPage [data-close]'); assert.equal(await T('#wear'), 'Short-sleeve bodysuit'); assert.match(await T('#rows'), /under a light muslin wrap/); assert.match(await T('#ageTip2'), /first signs of rolling/); await flat(); await p.screenshot({ path: `${dir}/${scheme}-newborn.png`, fullPage: true });
    await p.evaluate(() => { const s = JSON.parse(localStorage.settings); s.age = null; s.off = null; s.aircon = false; s.bed = 1140; localStorage.settings = JSON.stringify(s); });

    // after bedtime, before dawn, cold, and with the main forecast down
    await at(Date.UTC(2026, 11, 27, 16, 10), 23.5); assert.equal(await T('#when'), 'For the rest of tonight');
    for (const [v, w] of [[17.5, '1.5 tog'], [14.5, '2.5 tog'], [9, '3.5 tog']]) { await at(eve, v); console.log(v, await T('#wear'), '|', (await T('#temps')).replace(/\n/g, ' '), '|', await p.isVisible('#later') ? await T('#later') : ''); await flat(); await p.screenshot({ path: `${dir}/${scheme}-${v}.png`, fullPage: true }); }
    await at(eve, 23.5, 'limit'); assert.equal(await T('#wear'), 'Short pyjamas'); console.log('without Open-Meteo', (await T('#temps')).replace(/\n/g, ' '));
    // no internet: keeps the last answer and says so
    mode = 'down'; await p.click('#refresh'); await p.waitForFunction(() => !document.getElementById('msg').hidden); assert.match(await T('#msg'), /Couldn't reach/); assert.equal(await T('#wear'), 'Short pyjamas'); mode = 'ok';
    // place search, update button, blocked location on first run
    await p.click('#place'); await p.fill('#q', 'Burp'); await p.click('.hit'); await p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent));
    assert.match(await T('#updTxt'), /only need to do this once/); await p.click('#updGo'); assert(!await p.isVisible('#upd'));
    await p.evaluate(() => onUpdateInfo('{"versionCode":2,"versionName":"1.1","file":"x.apk"}')); assert.match(await T('#updTxt'), /1\.1 will install when you leave/); assert(!await p.isVisible('#updGo')); assert.deepEqual(await p.evaluate(() => prepared), ['x.apk', 2]);
    await p.evaluate(() => { no = 2; onShow(); }); await p.click('#updGo'); assert.equal(await p.evaluate(() => tapped), 'x.apk'); // Android refused the quiet install
    await p.evaluate(() => { no = 0; oldPhone = true; onShow(); }); assert.equal(await T('#updGo'), 'Update');
    await p.evaluate(() => localStorage.clear()); await p.addInitScript(() => { window.denied = true; }); await p.goto(url); await p.waitForFunction(() => /permission is off/.test(document.getElementById('msg').textContent)); assert(!await p.isVisible('#main'));
    assert.deepEqual(errs, []); await ctx.close();
  }
  await b.close(); console.log('ui ok');
})().catch(e => { console.error(e); process.exit(1); });
