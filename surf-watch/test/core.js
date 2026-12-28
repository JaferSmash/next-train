// Checks the wave, wind, tide and UV maths. Run: node test/core.js
const C = require('../app/assets/core.js'), assert = require('assert'), H = 3600e3;
global.window = {}; require('../app/assets/beaches.js');
const near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m || ''} ${a} is not within ${e} of ${b}`), T = Date.parse('2026-12-28T00:00:00Z');

// the beach list
for (const b of window.BEACHES) { assert(window.AREAS[b[4]], b[0]); const a = window.AREAS[b[4]]; assert(C.km(b[2], b[3], a[0], a[1]) < 35, b[0] + ' is far from its sea point'); assert(['', 'bay', 'ferry', '4wd'].includes(b[8])); }
assert.equal(new Set(window.BEACHES.map(b => b[0] + b[1])).size, window.BEACHES.length);

// tides, in the form of the Bureau's page
const td = (t, k, h) => `<td data-time-utc="${t}" data-time-local="x" class="localtime ${k}-tide">4:46 am</td></tr><tr><td class="height ${k}-tide">${h} m</td>`;
const tides = C.parseTides(td('2026-12-27T18:46:00Z', 'low', '0.23') + td('2026-12-28T01:33:00Z', 'high', '1.78') + '<td class="localtime">&nbsp;</td>' + td('2026-12-28T08:10:00Z', 'low', '-0.05'));
assert.deepEqual(tides.map(t => [t.h, t.high]), [[0.23, false], [1.78, true], [-0.05, false]]);
near(C.tideAt(tides, tides[0].t).h, 0.23, 1e-9); near(C.tideAt(tides, (tides[0].t + tides[1].t) / 2).h, 1.005, 1e-9);
assert.equal(C.tideAt(tides, T).rising, true); assert.equal(C.tideAt(tides, T + 3 * H).rising, false); assert.equal(C.tideAt(tides, T).next.h, 1.78); assert.equal(C.tideAt(tides, T + 24 * H), null); assert.equal(C.tideAt(undefined, T), null);

// waves
const east = { face: 90, from: 30, to: 150, kind: '' }, north = { face: 10, from: 350, to: 80, kind: '' }, bay = { face: 90, from: 30, to: 150, kind: 'bay' };
near(C.reach(east, 90, 8), 1, 1e-9); assert(C.reach(east, 140, 8) < 0.9); assert(C.reach(north, 140, 8) < 0.4); assert(C.reach(north, 140, 14) > C.reach(north, 140, 7)); assert(C.reach(north, 355, 8) > 0.9);
const row = (h, p, d, chop) => ({ swell: [[h, p, d]], chop: chop || null }), off = { speed: 15, dir: 270 }, on = { speed: 30, dir: 90 };
const s = C.surf(east, row(1, 9, 90), off); near(s.hi, 1.5, 0.05); near(s.lo, 0.9, 0.05); assert.equal(s.state, 'clean'); assert.equal(s.size, 'Medium');
assert.equal(C.surf(east, row(1, 9, 90), on).state, 'messy'); assert(C.surf(east, row(1, 9, 90), on).score < s.score); assert.equal(C.surf(bay, row(1, 9, 90), off).size, 'Flat'); assert.equal(C.surf(east, null, off), null);
assert(C.surf(east, row(1, 9, 90), off, 1.5).hi > s.hi); assert(C.surf(east, row(4, 12, 90), off).score < 1, 'huge surf is not the best surf');
near(C.swell({ swell: [[3, 8, 100], [4, 10, 60]] }).h, 5, 1e-9); assert.equal(C.swell({ swell: [[3, 8, 100], [4, 10, 60]] }).dir, 60);

// buoys: the newest good reading, ignoring missing (-99.9) and old ones
const csv = 'Wave data provided by the State of Queensland\nSite, SiteNumber, Seconds, DateTime, Latitude, Longitude, Hs, Hmax, Tp, Tz, SST, Direction\n' + [['Caloundra', 54, T / 1000 - 3600, 'a', -26.85, 153.15, 0.9, 1.5, 8, 5, 26, 90], ['Caloundra', 54, T / 1000 - 1800, 'b', -26.85, 153.15, 1.1, 2, 9, 5, 26, 95], ['Caloundra', 54, T / 1000 - 600, 'c', -26.85, 153.15, -99.9, -99.9, 9, 5, 26, 95], ['Old', 1, T / 1000 - 90000, 'd', -26, 153, 2, 3, 9, 5, 26, 95]].map(r => r.join(', ')).join('\n');
const B = C.parseBuoys(csv, T); assert.equal(B.length, 1); assert.equal(B[0].h, 1.1); assert.equal(B[0].dir, 95); assert.equal(C.parseBuoys(csv.replace('Hs,', 'Hsig,'), T)[0].h, 1.1); assert.deepEqual(C.parseBuoys('<html>busy</html>', T), []);
near(C.buoyFix({ h: 1.2, model: 1 }, T, T), 1.2, 1e-9); near(C.buoyFix({ h: 1.2, model: 1 }, T + 12 * H, T), 1.1, 1e-9); near(C.buoyFix({ h: 9, model: 1 }, T, T), 1.6, 1e-9); assert.equal(C.buoyFix({ h: 9, model: 0 }, T, T), 1); assert.equal(C.buoyFix(null, T, T), 1);

// wind
const F = [0, 1, 2, 3, 8].map(k => ({ t: T + k * H, speed: 20, dir: 350, gust: 30 })), obs = { t: T, speed: 40, dir: 10, gust: 50 };
near(C.forecastWind([{ t: T, speed: 10, dir: 350, gust: null }, { t: T + H, speed: 10, dir: 10, gust: null }], T + H / 2).dir % 360, 0, 1e-6);
near(C.windAt(F, obs, 5, T, T).speed, 40, 1e-9); near(C.windAt(F, obs, 5, T + 3 * H, T).speed, 30, 1e-9); near(C.windAt(F, obs, 5, T + 6 * H, T).speed, 20, 1e-9); near(C.windAt(F, obs, 30, T, T).speed, 30, 1e-9); near(C.windAt(F, obs, 60, T, T).speed, 20, 1e-9);
near(C.windAt(F, Object.assign({}, obs, { t: T - 5 * H }), 5, T, T).speed, 20, 1e-9, 'old reading'); assert.equal(C.windAt([], obs, 5, T, T).speed, 40); assert.equal(C.windAt([], null, 5, T, T), null); assert.equal(C.windAt([], obs, 5, T + 5 * H, T), null);
assert.deepEqual([5, 10, 20, 25, 40].map(C.windWord), ['Calm', 'Light', 'Breezy', 'Windy', 'Very windy']);
assert.equal(C.compass(359), 'N'); assert.equal(C.compass(-45), 'NW'); assert.equal(C.gap(350, 10), 20);
const st = C.parseStations('<station wmo-id="94569" stn-name="SCA" lat="-26.6" lon="153.09" description="Sunshine Coast Airport"><period index="0" time-utc="2026-12-27T23:50:00+00:00"><element type="wind_dir_deg">132</element><element units="km/h" type="wind_spd_kmh">22</element><element type="gust_kmh">30</element></period></station><station wmo-id="1" lat="1" lon="1"><period time-utc="2026-12-27T23:50:00+00:00"></period></station>');
assert.deepEqual(Object.keys(st), ['94569']); assert.equal(st[94569].speed, 22); assert.equal(st[94569].dir, 132);

// UV: peaks at the Bureau's maximum near solar noon, nothing at night. Protection times should agree with the Bureau's (7:30 am to 4 pm for 14).
let top = [0, 0]; for (let t = T - 10 * H; t < T + 14 * H; t += H / 6) { const v = C.uvAt(t, -26.7, 153.1, 14); if (v > top[1]) top = [t, v]; }
near(top[1], 14, 0.05); near(top[0], Date.parse('2026-12-28T01:50:00Z'), 0.3 * H); assert.equal(C.uvAt(T - 6 * H, -26.7, 153.1, 14), 0); near(C.uvAt(Date.parse('2026-12-27T21:30:00Z'), -26.7, 153.1, 14), 3, 0.9); near(C.uvAt(Date.parse('2026-12-28T06:00:00Z'), -26.7, 153.1, 14), 3, 0.9);
near(C.uvAt(Date.parse('2027-06-21T01:50:00Z'), -26.7, 153.1), 4, 1.2, 'winter');
assert.deepEqual([2.4, 2.6, 7, 10, 10.6].map(C.uvWord), ['Low', 'Moderate', 'High', 'Very high', 'Extreme']);
const xml = '<area aac="A1" description="x"><forecast-period start-time-utc="2026-12-27T14:00:00Z" end-time-utc="2026-12-28T14:00:00Z"><text type="uv_alert">Sun protection 7:30am to 4:00pm, UV Index predicted to reach 14 [Extreme]</text><text type="forecast_winds">Northerly 15 to 20 knots.</text></forecast-period></area><area aac="A2"/>';
const u = C.parseUv(xml, 'A1'); assert.deepEqual([u[0].max, u[0].start, u[0].end], [14, '7:30am', '4:00pm']); assert.deepEqual(C.parseUv(xml, 'ZZ'), []); assert.equal(C.parseCoast(xml, 'A1')[0].winds, 'Northerly 15 to 20 knots.');

// rain and water
const p2 = n => String(n).padStart(2, '0'), stamp = t => { const d = new Date(t); return d.getUTCFullYear() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + '00'; };
// 72 hours of half-hour readings with 2 mm an hour from 40 to 30 hours ago; the running total restarts after 9 am in Brisbane
const gauge = (() => { const L = []; let c = 0; for (let t = T - 72 * H; t <= T; t += H / 2) { const loc = new Date(t + 10 * H); if (loc.getUTCHours() === 9 && loc.getUTCMinutes() === 30) c = 0; if (t > T - 40 * H && t <= T - 30 * H) c += 1; L.push({ name: 'G', aifstime_utc: stamp(t), aifstime_local: stamp(t + 10 * H), rain_trace: c.toFixed(1) }); } return C.parseGauge({ observations: { data: L.reverse() } }); })();
near(C.rainBetween(gauge, [], T - 72 * H, T), 20, 1e-6); near(C.rainBetween(gauge, [], T - 24 * H, T), 0, 1e-6); near(C.rainBetween(gauge, [], T - 35 * H, T), 10, 1e-6);
assert.equal(C.parseGauge({ observations: { data: [{ aifstime_utc: stamp(T), rain_trace: '-' }] } }), null); assert.equal(C.rainBetween(null, [], T - 24 * H, T), null); assert.equal(C.rainBetween(gauge, [], T, T + 24 * H), null);
const model = Array.from({ length: 120 }, (_, i) => [T - 72 * H + i * H, T - 71 * H + i * H, 1]); near(C.rainBetween(null, model, T - 24 * H, T), 24, 1e-6); near(C.rainBetween(gauge, model, T - 12 * H, T + 12 * H), 12, 1e-6, 'measured, then forecast');
const lv = (b, d, t, n) => C.water(b, d, t, n).level, creek = { kind: 'bay' }, mouth = { kind: '', river: true };
assert.deepEqual([[0, 0], [9, 9], [12, 12], [30, 30], [0, 40], [0, 70]].map(r => lv(east, ...r)), [0, 0, 1, 2, 0, 1]); assert.deepEqual([[0, 5], [0, 10], [0, 25]].map(r => lv(creek, ...r)), [0, 1, 2]); assert.deepEqual([[0, 30], [21, 21]].map(r => lv(mouth, ...r)), [1, 2]);
assert.equal(C.water(east, null, null), null); assert.equal(lv(east, 30, 30, { level: 0 }), 0); assert.equal(lv(east, 0, 0, { level: null, failed: true }), 1); assert.equal(lv(east, 0, 0, { level: null }), 0); assert.equal(lv(east, null, null, { level: 2 }), 2);
const site = (f, r) => ({ geometry: { coordinates: [153.36, -29.44] }, properties: { siteName: 'Pippi Beach', pollutionForecast: f, pollutionForecastTimeStamp: '2026-12-28T02:30:00.1933333+00:00', latestResult: 'Good', latestResultRating: 4, latestResultObservationDate: '2026-12-14T11:00:00+11:00' } });
assert.deepEqual(C.parseBeachwatch({ features: ['Unlikely', 'Possible', 'Likely', 'Forecast not available'].map(site) }).map(s => s.level), [0, 1, 2, null]); assert.equal(C.parseBeachwatch({ features: [site('Likely')] })[0].at, Date.parse('2026-12-28T02:30:00.193Z')); assert.deepEqual(C.parseBeachwatch({}), []);

// drive times and warnings
assert.deepEqual(C.parseDrive({ code: 'Ok', durations: [[0, 3000, null]] }, 2), [50, null]); assert.throws(() => C.parseDrive({ code: 'TooBig' }, 2));
near(C.roughDrive(57), 56, 5); near(C.roughDrive(350), 300, 25);
assert.deepEqual(C.surfWarnings('<title>feed</title><item>\n<title>28/04:36 EST Hazardous Surf Warning for Gold Coast</title></item><item><title>28/05:13 EST Marine Wind Warning Summary</title></item><item><title>28/05:13 EST Cancellation of Surf Warning</title></item>'), ['Hazardous Surf Warning for Gold Coast']);
console.log('core ok');
