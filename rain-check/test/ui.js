// Drives the real screens with made-up weather in the services' formats. Run: node test/ui.js <folder for screenshots>
const { chromium } = require('playwright'), path = require('path'), assert = require('assert'), H = 3600e3;
const out = process.argv[2] || '.', NOW = Date.UTC(2026, 11, 27, 7, 40), off = 10 * H;
const truth = t => { const h = new Date(t + off).getUTCHours(), d = Math.floor((t + off) / (24 * H)); return [h >= 14 && h <= 17 && d % 2 === 0 ? [2, 8.4, 3, .6][h - 14] : 0, 24 + 6 * Math.sin((h - 9) / 24 * 2 * Math.PI)]; };
const bias = { ecmwf_ifs025: [1, .5], ukmo_seamless: [.8, 1], gfs_seamless: [2, 2], icon_seamless: [.5, 1.2], jma_seamless: [.2, 2.5], gem_seamless: [1.6, 1.5], meteofrance_seamless: [1.2, .8], cma_grapes_global: [0, 3] };
const f2 = n => String(n).padStart(2, '0'), st = t => { const d = new Date(t); return d.getUTCFullYear() + f2(d.getUTCMonth() + 1) + f2(d.getUTCDate()) + f2(d.getUTCHours()) + f2(d.getUTCMinutes()) + '00'; };
let mode = 'ok', pictures = {}, storms = {}, maps = [];
const map = require('./z.js')('ncols\nnrows\nx\ny\nc\nn\n' + (' 1'.repeat(886) + '\n').repeat(360)).toString('base64');
function answer(u) {
  if (mode === 'down') throw new Error('offline');
  if (mode === 'nogauge' && u.host.includes('bom.gov')) throw new Error('HTTP 403');
  const q = u.searchParams;
  if (u.pathname.includes('.loop.shtml')) { if (mode === 'noradar') throw new Error('HTTP 503'); if (mode === 'far') { if (!/IDR502/.test(u.pathname)) throw new Error('HTTP 404'); return Array.from({ length: 7 }, (_, i) => `theImageNames[${i}] = "/radar/IDR502.T.${st(NOW - (40 - i * 5) * 60e3).slice(0, 12)}.png";`).join('\n'); } if (/IDR662/.test(u.pathname)) return Array.from({ length: 7 }, (_, i) => `theImageNames[${i}] = "/radar/IDR662.T.${st(NOW - (33 - i * 5) * 60e3).slice(0, 12)}.png";`).join('\n'); const k = u.pathname.match(/IDR66([BCD])/); if (!k) throw new Error('HTTP 404'); const end = { B: NOW - 5 * 60e3, C: NOW - 40 * 60e3, D: Date.UTC(2026, 11, 26, 23) }[k[1]], step = { B: 5 * 60e3, C: H, D: 24 * H }[k[1]]; return Array.from({ length: 7 }, (_, i) => `theImageNames[${i}] = "/radar/IDR66${k[1]}.T.${st(end - (6 - i) * step).slice(0, 12)}.png";`).join('\n'); }
  if (u.pathname.endsWith('.grid.Z')) { maps.push(u.pathname.slice(-24, -16)); return map; }
  if (/IDR662\.T/.test(u.pathname)) return storms[u.pathname.slice(-8, -4)];
  if (u.pathname.startsWith('/radar/')) return pictures[mode === 'far' ? 'R' : u.pathname[12]];
  if (q.get('latitude') && q.get('latitude').includes(',')) return q.get('latitude').split(',').map(() => ({ hourly: { time: [NOW / 1000 - 80 * 3600, NOW / 1000 + 7200], temperature_2m: [25, 25] } }));
  if ((q.get('hourly') || '').includes('humidity')) { if (mode === 'noair') throw new Error('HTTP 429'); const T = []; for (let t = Math.floor((NOW + off) / (24 * H)) * 24 * H - off; T.length < 96; t += H) T.push(t); const day = t => Math.max(0, Math.sin((new Date(t + off).getUTCHours() - 6) / 12 * Math.PI)); return { hourly: { time: T.map(t => t / 1000), temperature_2m: T.map(t => truth(t)[1]), relative_humidity_2m: T.map(t => 80 - 30 * day(t)), wind_speed_10m: T.map(() => 3), shortwave_radiation: T.map(t => 800 * day(t)) } }; }
  if ((q.get('hourly') || '').includes('cape')) { const T = [], h = {}; for (let t = Math.floor(NOW / H) * H; t < NOW + 96 * H; t += H) T.push(t); h.time = T.map(t => t / 1000); const m = q.get('models').split(','); for (const id of m) { const s = m.length > 1 ? '_' + id : ''; h['precipitation' + s] = T.map((t, i) => i === 27 ? 6 : 0); h['weather_code' + s] = T.map((t, i) => i === 27 && id < 'h' ? 95 : 1); h['cape' + s] = T.map(() => 100); h['wind_gusts_10m' + s] = T.map(() => 20); } return { hourly: h }; }
  if (u.host.includes('open-meteo') && u.pathname.endsWith('/forecast')) {
    const m = q.get('models').split(','); if (mode === 'badmodel' && m.length > 1) throw new Error('HTTP 400');
    if (mode === 'badmodel' && m[0] === 'cma_grapes_global') throw new Error('HTTP 400');
    const prev = u.host.startsWith('previous'), T = [], h = {}, x = prev ? '_previous_day1' : '';
    for (let t = Math.floor(NOW / H) * H - q.get('past_days') * 24 * H; t < NOW + 7 * 24 * H; t += H) T.push(t); h.time = T.map(t => t / 1000);
    for (const id of m) { const s = m.length > 1 ? '_' + id : '', b = bias[id]; h['precipitation' + x + s] = T.map(t => +(truth(t - H)[0] * b[0]).toFixed(1)); h['temperature_2m' + x + s] = T.map(t => truth(t)[1] + b[1]); if (!prev) h['precipitation_probability' + s] = T.map(t => id === 'gfs_seamless' ? (truth(t - H)[0] ? 70 : 10) : null); }
    return { timezone: 'Australia/Brisbane', utc_offset_seconds: 36000, hourly: h };
  }
  if (u.host.startsWith('geocoding')) return { results: [{ name: 'Brisbane', latitude: -27.47, longitude: 153.03, country_code: 'AU', country: 'Australia', admin1: 'Queensland' }] };
  if (u.pathname.endsWith('60920.xml')) return '<product>' + [['94590', 'Redcliffe', -27.22, 153.09], ['94576', 'Brisbane', -27.48, 153.04], ['95566', 'Beerburrum', -26.96, 152.96]].map(s => `<station wmo-id="${s[0]}" lat="${s[2]}" lon="${s[3]}" description="${s[1]}"><period><level><element type="rainfall" units="mm">0</element></level></period></station>`).join('') + '</product>';
  if (u.pathname.includes('60910.')) { const d = []; for (let t = NOW - 10 * 60e3 - 72 * H; t <= NOW - 10 * 60e3; t += H / 2) { const l = t + off, s = Math.floor((l - 9 * H - 1) / (24 * H)) * 24 * H + 9 * H - off; let c = 0; for (let k = s; k + H <= t + 1; k += H) c += truth(k)[0]; d.unshift({ aifstime_utc: st(t), aifstime_local: st(l), rain_trace: c.toFixed(1), air_temp: +truth(t)[1].toFixed(1), rel_hum: 70, wind_spd_kmh: 9, apparent_t: +(truth(t)[1] + 2).toFixed(1) }); } return { observations: { data: d } }; }
  if (u.pathname.endsWith('IDQ11295.xml')) return `<area aac="QLD_PT001" description="Brisbane">` + [0, 1, 2, 3].map(d => { const a = Date.UTC(2026, 11, 26 + d, 14); return `<forecast-period index="${d}" start-time-utc="${new Date(d ? a : NOW - H).toISOString()}" end-time-utc="${new Date(a + 24 * H).toISOString()}">${d ? '<element type="precipitation_range">1 to 5 mm</element><element type="air_temperature_minimum">22</element><element type="air_temperature_maximum">31</element>' : ''}<text type="precis">Shower or two.</text><text type="probability_of_precipitation">${d ? 60 : 10}%</text></forecast-period>`; }).join('') + '</area>';
  if (u.pathname.endsWith('/forecasts/hourly') && mode !== 'hourly') throw new Error('HTTP 403');
  if (u.pathname.endsWith('/forecasts/hourly')) { const d = []; for (let t = Math.floor(NOW / H) * H; t < NOW + 72 * H; t += H) d.push({ time: new Date(t).toISOString(), temp: Math.round(truth(t)[1]), rain: { chance: 40, amount: { min: 0, max: truth(t)[0] * 2 } } }); return { data: d }; }
  throw new Error('HTTP 503');
}
(async () => {
  const b = await chromium.launch(), art = await b.newPage();
  for (const [k, c] of [['B', 'rgb(127,254,255)'], ['C', 'rgb(127,178,255)'], ['D', 'rgb(127,254,255)'], ['R', 'rgb(120,120,255)']]) pictures[k] = await art.evaluate(c => { const e = document.createElement('canvas'); e.width = e.height = 512; const g = e.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 512, 512); return e.toDataURL().split(',')[1]; }, c);
  for (let i = 0; i < 7; i++) storms[st(NOW - (33 - i * 5) * 60e3).slice(8, 12)] = await art.evaluate(i => { const e = document.createElement('canvas'); e.width = e.height = 512; const g = e.getContext('2d'); for (let y = 0; y < 40; y += 4) for (let x = 0; x < 40; x += 4) { g.fillStyle = (x + y) % 3 ? 'rgb(255,200,0)' : 'rgb(20,20,255)'; g.fillRect(140 + i * 5 + x, 208 + y, 4, 4); } return e.toDataURL().split(',')[1]; }, i);
  for (const [name, scheme] of [['light', 'light'], ['dark', 'dark']]) {
    mode = 'ok';
    const p = await b.newPage({ viewport: { width: 390, height: 800 }, colorScheme: scheme }), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.exposeFunction('_f', async (id, url) => { try { const r = answer(new URL(url)); return [true, typeof r === 'string' ? r : JSON.stringify(r)]; } catch (e) { return [false, e.message]; } });
    await p.addInitScript(n => { window.TEST_NOW = n; window.Native = { fetch: (i, u) => _f(i, u).then(r => onFetch(i, ...r)), fetchImage: (i, u) => _f(i, u).then(r => onFetch(i, ...r)), getLocation: () => setTimeout(() => onLocation(-27.47, 153.03, 'Brisbane'), 50), checkUpdate: () => setTimeout(() => onUpdateInfo(JSON.stringify({ versionCode: 9, versionName: '9.9', file: 'x.apk', notes: '' })), 20), versionCode: () => 1, canInstall: () => !!window.allowed, canInstallQuietly: () => !window.oldPhone, refused: () => window.no || 0, allowInstalls: () => { window.allowed = true; onShow(); }, prepareUpdate: (...a) => { window.prepared = a; }, installUpdate: f => { window.tapped = f; } }; }, NOW);
    const url = 'file://' + path.resolve(__dirname, '../app/assets/index.html'), T = s => p.textContent(s);
    await p.goto(url); await p.screenshot({ path: `${out}/${name}-0.png` });
    await p.waitForFunction(() => /only need to do this once/.test(document.getElementById('updTxt').textContent)); await p.click('#locClose'); await p.click('#updGo');
    assert.match(await T('#updTxt'), /9\.9 will install when you leave/); assert.deepEqual(await p.evaluate(() => prepared), ['x.apk', 9]); assert(!await p.isVisible('#updGo'));
    await p.evaluate(() => { no = 9; onShow(); }); await p.click('#updGo'); assert.equal(await p.evaluate(() => tapped), 'x.apk');
    await p.evaluate(() => { no = 0; oldPhone = true; onShow(); }); assert.equal(await T('#updGo'), 'Update');
    await p.click('#place'); await p.click('#useGps'); await p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent));
    assert.match(await T('#pastSub'), /At your spot, in the 24 hours.*about \d+ to \d+ mm on the 500 m square/); console.log('24h', await T('#pastBig'), '| next', await T('#nextBig'), await T('#nextSub'));
    assert.match(await T('.src'), /^\s*1\s*Bureau of Meteorology/); assert.match(await p.locator('.src').nth(1).textContent(), /^\s*2\s*ECMWF/); assert.match(await T('#nextSub'), /your local forecast/);
    await p.locator('#updGo').evaluate(e => { e.closest('#upd').hidden = true; }); await p.screenshot({ path: `${out}/${name}-main.png`, fullPage: true });
    { const seen = await p.innerText('main'); assert(!/gauge|radar|ECMWF|Bureau|Score/i.test(seen), 'main screen is plain'); }
    await p.click('#pastBig'); assert(await p.isVisible('#pastSub')); assert(!await p.isVisible('#gauges')); await p.screenshot({ path: `${out}/${name}-pastpage.png` }); await p.click('#gaugeBox summary'); assert(await p.isVisible('#gauges')); assert.equal(await p.evaluate(() => onBack()), true); assert(!await p.isVisible('#pastSub'));
    assert.match(await T('#washBig'), /Yes|Maybe|No/); console.log('washing', await T('#washBig'), '|', await T('#washMsg')); await p.click('#washBig'); console.log((await p.innerText('#washSub')).replace(/\n/g, ' ')); assert.match(await T('#washSub'), /Humidity now7\d%/); await p.screenshot({ path: `${out}/${name}-wash.png` }); await p.click('#washPage [data-close]');
    console.log((await p.innerText('#clock')).replace(/\n+/g, ' ')); assert.match(await T('#clock'), /First rain.*heading this way.*\d+ min.*Storm.*(likely|possible).*2\d h \d+ min.*Bad weather.*heavy rain/); await p.click('#clock'); console.log(await p.innerText('#stormSub')); await p.screenshot({ path: `${out}/${name}-storm.png` }); await p.click('#stormPage [data-close]');
    await p.click('#nextBig'); await p.click('#nextPage [data-open]'); await p.click('.src summary'); assert(await p.isVisible('.src .vals')); await p.screenshot({ path: `${out}/${name}-src.png` }); await p.evaluate(() => { onShow(); }); assert(await p.isVisible('.src .vals'), 'stays open after a redraw'); await p.click('.src summary'); await p.evaluate(() => onBack()); assert(await p.isVisible('#nextSub')); await p.click('#nextPage [data-close]'); assert.equal(await p.evaluate(() => onBack()), false);
    await p.click('#pastSeg [data-h=c]'); await p.fill('#pastCus input', '48'); await p.press('#pastCus input', 'Enter'); await p.waitForTimeout(30); assert.match(await T('#pastSub'), /2 days/);
    { const s = await T('#sources'); assert.match(s, /Official, for Brisbane, .* away/); assert.match(s, /Rest of today: 10% chance of rain\. Shower or two\./); assert.match(s, /Monday: 1 to 5 mm, 60% chance/); assert(!/Didn't answer: .*Bureau/.test(s)); }
    const box = async w => (await p.inputValue(`#${w}Cus input`)) + ' ' + (await p.innerText(`#${w}Cus .custom span`)).split(',')[0], type = async (w, v) => { await p.fill(`#${w}Cus input`, v); await p.press(`#${w}Cus input`, 'Enter'); await p.waitForTimeout(30); };
    assert.equal(await box('past'), '2 days'); await type('past', '99'); assert.equal(await box('past'), '30 days'); await type('past', '1'); assert.equal(await box('past'), '24 hours');
    await type('past', '9999'); assert.equal(await box('past'), '30 days'); await type('past', '29'); await p.click('#pastCus [data-d="168"]'); assert.equal(await box('past'), '30 days'); await type('past', '2'); await p.click('#pastCus [data-d="4"]'); assert.equal(await box('past'), '2 days 4 h'); assert.match(await T('#pastSub'), /2 days 4 hours/); await p.screenshot({ path: `${out}/${name}-box.png` });
    await p.click('#pastCus .clr'); assert.match(await T('#pastMsg'), /Tap a button/);
    for (const d of [4, 8, 24, 168, 168, 168, 168]) await p.click(`#pastCus [data-d="${d}"]`); assert.equal(await box('past'), '29 days 12 h');
    await p.click('#pastCus [data-d="24"]'); assert.equal(await box('past'), '30 days');
    await p.waitForFunction(() => /At your spot, in the 30 days/.test(document.getElementById('pastSub').textContent), null, { timeout: 20000 });
    console.log('30 days', await T('#pastBig'), await T('#pastSub'), maps.length, 'maps', maps[0], maps[maps.length - 1]); assert.match(await T('.src .vals'), /Last 30 days/);
    assert(maps.length >= 23 && maps.length <= 25); maps.length = 0; await p.screenshot({ path: `${out}/${name}-30.png` });
    await p.click('#refresh'); await p.waitForTimeout(900); assert(maps.length <= 1, 'maps are kept'); maps.length = 0;
    await type('past', '2'); assert.match(await T('#pastSub'), /in the 2 days/);
    await p.click('#pastCus [data-d="-24"]'); assert.equal(await box('past'), '24 hours'); await p.click('#pastCus [data-d="-168"]'); assert.equal(await box('past'), '0 hours'); await type('past', '48'); await p.screenshot({ path: `${out}/${name}-minus.png` });
    maps.length = 0; await p.click('#dayPick'); await p.screenshot({ path: `${out}/${name}-cal0.png` }); await p.click('[data-k="2026-12-30"]'); await p.click('[data-k="2026-12-05"]'); await p.screenshot({ path: `${out}/${name}-cal.png` }); assert(await p.isDisabled('[data-k="2026-11-26"]')); assert(await p.isEnabled('[data-k="2027-01-03"]')); assert(await p.isDisabled('[data-k="2027-01-04"]'));
    await p.click('#dayShow'); await p.waitForFunction(() => /so far and .* forecast/.test(document.getElementById('days').textContent)); assert.equal(await p.locator('#days .ln').count(), 26); await p.click('#daysBig'); console.log((await p.innerText('#days')).slice(0, 330).replace(/\n/g, ' '));
    await p.screenshot({ path: `${out}/${name}-days.png` }); await p.click('#daysPage [data-close]');
    await p.click('#dayPick'); await p.click('[data-k="2026-11-27"]'); await p.click('#dayShow'); await p.waitForFunction(() => /1/.test(document.querySelector('#daysBig').textContent)); assert(!/estimates/.test(await T('#days'))); console.log('first day', await T('#days'));
    await p.click('#nextSeg [data-h=c]'); await type('next', '500'); assert.equal(await box('next'), '7 days'); await type('next', '1'); await p.click('#nextCus [data-d="1"]'); assert.match(await T('.src .vals'), /Next 25 h/);
    await p.click('#place'); await p.fill('#favName', 'Home'); await p.click('#favAdd'); await p.screenshot({ path: `${out}/${name}-1.png` });
    await p.click('#locClose'); await p.click('#pastSeg [data-h="1"]');
    await p.reload(); await p.waitForFunction(() => /Updated/.test(document.getElementById('pSub').textContent));
    assert.equal(await p.getAttribute('#pastSeg [data-h="1"]', 'aria-pressed'), 'true');
    assert.match(await T('#dayPick'), /27 Nov/); await p.click('#dayPick'); await p.click('#dayClear'); assert.equal(await T('#days'), '');
    await p.click('#favs button'); await p.waitForTimeout(400); assert.match(await T('#pastSub'), /2 days/);
    assert(await p.isVisible('#rainChart svg')); await p.hover('#rainChart svg'); assert.match(await T('#rainChart .read'), /hour to .*(mm|no rain data)/); assert(await p.isVisible('#tempChart svg')); await p.hover('#tempChart svg'); assert.match(await T('#tempChart .read'), /: \d+°/); await p.screenshot({ path: `${out}/${name}-chart.png`, fullPage: true });
    for (const w of ['past', 'next']) { await p.click(`#${w}Big`); await p.hover(`#${w}Chart svg`); assert.match(await T(`#${w}Chart .read`), /mm|no rain data/); await p.screenshot({ path: `${out}/${name}-${w}chart.png` }); await p.click(`#${w}Page [data-close]`); }
    await p.click('#tNow'); await p.click('#tempList summary'); assert(await p.isVisible('#tempList td')); await p.evaluate(() => onShow()); assert(await p.isVisible('#tempList td'), 'list stays open'); await p.screenshot({ path: `${out}/${name}-temp.png` }); await p.click('#tempPage [data-close]');
    await p.screenshot({ path: `${out}/${name}-2.png`, fullPage: true });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll');
    await p.click('#place'); await p.fill('#q', 'brisb'); await p.waitForSelector('.hit'); await p.click('.hit'); await p.waitForTimeout(400); assert.equal(await T('#pName'), 'Brisbane');
    mode = 'hourly'; await p.evaluate(() => localStorage.removeItem('hourlyRefused')); await p.click('#refresh'); await p.waitForTimeout(700); assert.match(await T('#sources'), /Official, hourly/);
    mode = 'noair'; await p.click('#refresh'); await p.waitForTimeout(700); assert.match(await T('#washMsg'), /No humidity/); assert.match(await T('#sources'), /Humidity and wind \(HTTP 429\)/);
    mode = 'badmodel'; await p.click('#refresh'); await p.waitForTimeout(600); assert.equal(await p.locator('.src').count(), 8);
    mode = 'nogauge'; await p.click('#refresh'); await p.waitForTimeout(500); assert.match(await T('#rankNote'), /weaker check/); assert.match(await T('#pastSub'), /Estimated by/); assert.match(await T('#sources'), /Bureau rain gauges \(HTTP 403\)/); assert.match(await T('#nextSub'), /closest to the other/);
    await p.screenshot({ path: `${out}/${name}-3.png` });
    mode = 'ok'; await p.click('#refresh'); await p.waitForTimeout(500);
    mode = 'noradar'; await p.click('#refresh'); await p.waitForTimeout(500); assert.match(await T('#pastSub'), /Worked out for your spot from the rain gauges around you, .*No rain radar reaches here/);
    mode = 'far'; await p.click('#pastSeg [data-h="1"]'); await p.click('#refresh'); await p.waitForTimeout(700); assert.match(await T('#pastSub'), /gauges around you and the closest rain radar, .*see your spot is \d+ km away.*about 1\.5 mm an hour/); console.log(await T('#pastBig'), await T('#pastSub')); mode = 'ok'; await p.click('#refresh'); await p.waitForTimeout(500);
    mode = 'down'; await p.click('#refresh'); await p.waitForTimeout(400); assert.match(await T('#msg'), /These numbers are from/); assert.match(await T('#pastSub'), /At your spot/);
    assert.deepEqual(errs, []); await p.close();
  }
  await b.close(); console.log('screens passed');
})().catch(e => { console.error(e); process.exit(1); });
