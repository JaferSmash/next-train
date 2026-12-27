// Drives the real screens. First run the Java tests with -Dout=<folder>, then: node test/ui.js <folder>. Screenshots go there too.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), assert = require('assert'), dir = process.argv[2];
(async () => {
  const b = await chromium.launch(), url = 'file://' + path.resolve(__dirname, '../app/assets/index.html');
  for (const f of fs.readdirSync(dir).filter(f => /^(yes|maybe|no|windy|live_.*)\.json$/.test(f))) for (const scheme of ['light', 'dark']) {
    const result = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), name = f.replace('.json', '') + '-' + scheme;
    const p = await b.newPage({ viewport: { width: scheme === 'dark' ? 320 : 390, height: 800 }, colorScheme: scheme }), errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(r => {
      window.calls = []; let place = null, on = false; const send = (loading, error = '') => setTimeout(() => onState(JSON.stringify({ loading, error, place: place || undefined, result: on ? r : undefined })), 5);
      window.fail = () => send(false, "Couldn't reach the weather services."); window.badGps = false;
      window.Native = { show: () => send(false), refresh: () => { calls.push('refresh'); send(true); setTimeout(() => { on = true; send(false); }, 30); }, setPlace: (lat, lon, name, gps) => { calls.push(['place', lat, lon, name, gps]); place = { lat, lon, name, gps }; Native.refresh(); },
        getLocation: () => setTimeout(() => badGps ? onLocationError('Location is turned off.') : onLocation(-27.158, 152.957, 'Burpengary'), 10), search: (id, q) => setTimeout(() => onSearch(id, q === 'zzz' ? [] : [{ name: 'Burpengary <b>', sub: 'Queensland, Australia', lat: -27.16, lon: 152.96 }]), 5),
        versionName: () => '1.0', versionCode: () => 1, canPin: () => true, pin: () => calls.push('pin'), checkUpdate: () => calls.push('check'), canInstallQuietly: () => true, canInstall: () => window.allowed, refused: () => 0, allowInstalls: () => { calls.push('allow'); window.allowed = true; onShow(); }, prepareUpdate: (f, v) => calls.push(f + v) };
    }, result);
    await p.goto(url); await p.waitForSelector('#locPage.open'); assert(!await p.isVisible('#main'));
    await p.fill('#q', 'zzz'); await p.waitForSelector('text=No places found'); await p.fill('#q', 'Burp'); await p.click('.hit'); await p.waitForSelector('#main:not([hidden])');
    assert.equal(await p.textContent('#pName'), 'Burpengary <b>');
    await p.click('#place'); await p.click('#useGps'); await p.waitForFunction(() => /Your location.*Updated/.test(document.getElementById('pSub').textContent));
    assert.equal(await p.textContent('#ans'), ['No', 'Maybe', 'Yes'][result.main.level]); assert.equal(await p.locator('#bars i').count(), 24); assert.equal(await p.locator('#nights div').count(), 7);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the width');
    await p.screenshot({ path: path.join(dir, name + '.png'), fullPage: true });
    await p.click('[data-open=usePage]'); assert(await p.isVisible('text=Babies under 3 months')); await p.screenshot({ path: path.join(dir, name + '-use.png') }); assert.equal(await p.evaluate(() => onBack()), true); assert.equal(await p.evaluate(() => onBack()), false);
    await p.click('[data-open=howPage]'); await p.screenshot({ path: path.join(dir, name + '-how.png') }); await p.click('#howPage [data-close]');
    await p.click('#pin'); await p.click('#updGo'); assert(!await p.isVisible('#upd')); await p.evaluate(() => onUpdateInfo('{"versionCode":2,"versionName":"1.1","file":"x.apk"}')); assert(await p.isVisible('text=will install when you leave')); assert(await p.evaluate(() => calls.includes('x.apk2'))); assert.deepEqual(await p.evaluate(() => calls.filter(c => ['pin', 'allow'].includes(c))), ['pin', 'allow']);
    await p.evaluate(() => { badGps = true; }); await p.click('#refresh'); await p.waitForSelector('text=Location is turned off'); assert(await p.isVisible('#hero'));
    await p.evaluate(() => fail()); assert.deepEqual(errs, []); await p.close();
  }
  await b.close(); console.log('screens passed');
})().catch(e => { console.error(e); process.exit(1); });
