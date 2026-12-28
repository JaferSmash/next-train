// Drives the real screens with made-up weather. Run: node test/ui.js <folder for screenshots> [summer|july|october]
const { chromium } = require('playwright'), path = require('path'), assert = require('assert'), F = require('./fake.js'), out = process.argv[2] || '.';
let now, mode = 'ok';
const answer = u => {
  if (mode === 'down') throw new Error('offline'); const n = (u.searchParams.get('latitude') || '').split(',').length;
  if (u.host === 'api.open-meteo.com') { if (mode === 'met') throw new Error('HTTP 429'); return F.open(now, n); }
  if (u.host === 'marine-api.open-meteo.com') { if (mode === 'met') throw new Error('HTTP 429'); return F.marine(now, n); }
  if (u.host === 'api.met.no') return F.met(now, 1);
  if (u.pathname.endsWith('IDQ11290.xml')) return F.bom(now, ['QLD_MW012', 'QLD_MW014']); if (u.pathname.endsWith('IDN11001.xml')) return F.bom(now, ['NSW_MW008'], now > Date.UTC(2027, 9, 3) || now < Date.UTC(2027, 3, 1));
  if (u.host === 'api.inaturalist.org') { if (mode === 'met') throw new Error('HTTP 500'); return F.sights(now); }
  if (u.host.startsWith('geocoding')) return { results: [{ name: 'Burpengary', latitude: -27.16, longitude: 152.96, admin1: 'Queensland' }] };
  throw new Error('HTTP 404');
};
(async () => {
  const b = await chromium.launch();
  const only = process.argv[3]; // one of summer, july, october
  for (const [name, scheme, time] of [['summer', 'light', Date.UTC(2026, 11, 27, 1)], ['july', 'light', Date.UTC(2027, 6, 1, 21)], ['october', 'dark', Date.UTC(2027, 9, 13, 22)]].filter(x => !only || x[0] === only)) {
    now = time; mode = 'ok'; const p = await b.newPage({ viewport: { width: 390, height: 800 }, colorScheme: scheme }); p.setDefaultTimeout(8000); const errs = [], T = s => p.innerText(s), shot = (n, full) => p.screenshot({ path: `${out}/${name}-${n}.png`, fullPage: !!full });
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.exposeFunction('_f', async url => { try { const r = answer(new URL(url)); return [true, typeof r === 'string' ? r : JSON.stringify(r)]; } catch (e) { return [false, e.message]; } });
    await p.addInitScript(n => { window.TEST_NOW = n; window.Native = { fetch: (i, u) => _f(u).then(r => onFetch(i, ...r)), getLocation: () => setTimeout(() => onLocation(-27.16, 152.96, 'Burpengary'), 30), open: u => { window.opened = u; }, setAlerts: j => { window.sent = JSON.parse(j); }, canNotify: () => !!window.can, askNotify: () => { window.can = true; onShow(); }, testAlert: () => { window.tested = 1; }, checkUpdate: () => setTimeout(() => onUpdateInfo(JSON.stringify({ versionCode: 9, versionName: '9.9', file: 'x.apk', notes: '' })), 20), versionCode: () => 1, canInstall: () => !!window.allowed, canInstallQuietly: () => true, refused: () => 0, allowInstalls: () => { window.allowed = true; onShow(); }, prepareUpdate: (...a) => { window.prepared = a; } }; }, now);
    await p.goto('file://' + path.resolve(__dirname, '../app/assets/index.html')); await shot('where'); await p.click('#useGps'); await p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent) && document.querySelector('#sights .row'));
    await p.waitForFunction(() => /only need to do this once/.test(document.getElementById('updTxt').textContent)); await p.click('#updGo'); await p.waitForFunction(() => window.prepared); assert.deepEqual(await p.evaluate(() => prepared), ['x.apk', 9]); await p.evaluate(() => { document.getElementById('upd').hidden = true; });
    if (name === 'summer') {
      assert.match(await T('#hero'), /Not yet[\s\S]*late May, 21 weeks/); assert(!await p.isVisible('#days')); await shot('main', 1);
      await p.click('[data-go=preview]'); assert(await p.isVisible('#prev')); assert.match(await T('#hero .big'), /Great|Good/); await p.click('#prevOff'); assert.match(await T('#hero'), /Not yet/);
    } else {
      assert.match(await T('#hero .big'), /Great|Good/); assert.equal(await p.locator('#days button').count(), 8); await shot('main', 1);
      await p.locator('#days button').nth(3).click(); assert.equal(await p.locator('#days button').nth(3).getAttribute('aria-pressed'), 'true');
    }
    const n100 = await p.locator('#list .row').count(); await p.click('[data-reach="50"]'); assert(await p.locator('#list .row').count() < n100); await p.click('[data-reach="0"]'); assert.equal(await p.locator('#list .row').count(), 19); await p.click('[data-reach="100"]');
    await p.hover('#chart svg'); assert.match(await T('#chart .read'), /Week of .* of the busiest week/);
    assert.match(await T('#sights'), /3 whale sightings/); await p.click('#sights .row'); assert.equal(await p.evaluate(() => opened), 'https://www.inaturalist.org/observations/903'); assert(!/undefined|NaN/.test(await T('body')));
    await p.click('[data-reach="0"]'); await p.click('#list [data-site=byron]'); await shot('site'); assert.match(await T('#site'), /Bureau forecast/); if (name === 'october') assert.match(await T('#site'), /NSW time/); await p.click('#site [data-url*=facebook]'); assert.match(await p.evaluate(() => opened), /facebook\.com\/search\/posts\/\?q=whale%20Cape%20Byron/); assert.equal(await p.evaluate(() => onBack()), true); await p.click('[data-reach="100"]');
    await p.click('#bell'); await p.click('[data-chk=on]'); await p.waitForFunction(() => window.sent && sent.on); let s = await p.evaluate(() => sent); assert.equal(s.sites.length, 5); assert(s.sites.every(x => x.bomUrl.endsWith('.xml') && s.metUrls[x.p])); await shot('alerts');
    await p.click('[data-set=days][data-v=weekend]'); await p.click('[data-set=ahead][data-v="7"]'); await p.click('[data-set=min][data-v="4"]'); await p.click('[data-chk=sightings]'); await p.click('[data-pick=byron]'); s = await p.evaluate(() => sent); assert.deepEqual([s.days, s.ahead, s.min, s.sightings, s.sites.length], ['weekend', 7, 4, true, 6]);
    await p.click('[data-go=test]'); assert.equal(await p.evaluate(() => tested), 1); console.log(name, '|', (await T('#hero')).replace(/\n+/g, ' | '), '|', await T('#alerts p')); await p.click('#alertPage [data-close]'); assert.equal(await p.getAttribute('#bell', 'class'), 'on');
    await p.click('#aboutGo'); await shot('about'); await p.click('#aboutPage [data-close]'); await p.click('#place'); await p.fill('#q', 'burpen'); await p.click('#hits [data-hit]'); assert.equal(await T('#pName'), 'Burpengary');
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    mode = 'met'; await p.evaluate(() => { TEST_NOW += 3600e3; onShow(); }); await p.waitForFunction(() => /just now/.test(document.getElementById('pSub').textContent)); assert(!await p.isVisible('#msg')); assert.match(await T('#sights'), /Couldn't check for new ones/);
    mode = 'down'; await p.evaluate(() => { TEST_NOW += 3600e3; onShow(); }); await p.waitForSelector('#msg:not([hidden])'); assert.match(await T('#msg'), /Showing the last one/);
    await p.evaluate(() => { const w = JSON.parse(localStorage.weather); w.at = TEST_NOW - 5 * 3600e3; localStorage.weather = JSON.stringify(w); });
    await p.reload(); await p.waitForSelector('#msg:not([hidden])'); assert.equal(await T('#pName'), 'Burpengary'); assert((await p.evaluate(() => sent)).on);
    await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#locPage [data-close]'); await p.waitForSelector('#msg:not([hidden])'); assert.match(await T('#msg'), /Check your internet/); assert.match(await T('#sights'), /Couldn't get sightings/); if (name !== 'summer') assert.match(await T('#hero'), /No forecast yet/);
    assert.deepEqual(errs, []); await p.close();
  }
  await b.close(); console.log('ui ok');
})().catch(e => { console.error(e); process.exit(1); });
