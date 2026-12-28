// Run: node test/core.js
const C = require('../app/assets/core.js'), assert = require('assert'), H = C.H;
const near = (a, b) => assert(Math.abs(a - b) < 1e-9, a + ' vs ' + b);
// partial hours and gaps
const s = [{ a: 0, b: H, mm: 2 }, { a: H, b: 2 * H, mm: 4 }];
near(C.rainIn(s, H / 2, 2 * H), 5); assert.equal(C.rainIn(s, 0, 3 * H), null);
// 9 am reset: the 9:00 reading still belongs to the old day
const row = (l, c, t) => { const u = new Date(Date.UTC(+l.slice(0, 4), l.slice(4, 6) - 1, +l.slice(6, 8), +l.slice(8, 10), +l.slice(10, 12)) - 10 * H); return { aifstime_local: l + '00', aifstime_utc: u.toISOString().replace(/\D/g, '').slice(0, 14), rain_trace: c, air_temp: t, apparent_t: t }; };
const g = C.parseGauge({ observations: { data: [row('202612270930', '0.4', 25), row('202612270900', '12.0', 24), row('202612270830', '10.0', 24), row('202612270800', '10.0', 23), row('202612270730', '-', 23)] } });
assert.deepEqual(g.rain.map(r => r.mm), [0, 2, 0.4]);
near(C.rainIn(g.rain, g.lastRain - H, g.lastRain), 2.4);
// reset to a higher number than before 9 am must not be treated as a difference
const g2 = C.parseGauge({ observations: { data: [row('202612270900', '1.0', 24), row('202612270930', '5.0', 24)] } });
assert.deepEqual(g2.rain.map(r => r.mm), [5]);
assert.equal(C.geohash(-27.4698, 153.0251, 6), 'r7hgdp');
assert.deepEqual(C.states(-27.47, 153.03), ['Q']); assert.deepEqual(C.states(-28.17, 153.54), ['Q', 'N']); assert.deepEqual(C.states(51.5, 0), []);
// single-model answers have no suffix, and null is not zero
const om = C.parseOpenMeteo({ hourly: { time: [3600, 7200], precipitation: [1, null], temperature_2m: [20, 21] } }, ['gfs_seamless'])[0];
assert.equal(om.rain.length, 1); assert.equal(om.temps.length, 2);
// the Bureau's daily forecast: middle of the range, dry when the chance is small, unknown for a likely wet rest-of-today
const per = (a, b, x) => `<forecast-period index="0" start-time-utc="2026-12-${a}:00Z" end-time-utc="2026-12-${b}:00Z">${x}</forecast-period>`, pop = n => `<text type="probability_of_precipitation">${n}%</text>`;
const bd = C.parseBomDaily(`<area aac="A2">x</area><area aac="A1" type="location">${per('27T05:00', '27T14:00', pop(50))}${per('27T14:00', '28T14:00', '<element type="precipitation_range">0 to 4 mm</element><element type="air_temperature_minimum" units="Celsius">20</element><element type="air_temperature_maximum" units="Celsius">30</element>' + pop(60))}${per('28T14:00', '29T14:00', pop(10))}</area>`, 'A1');
assert.deepEqual(bd.rain.map(r => r.mm), [2, 0]); assert.equal(bd.days.length, 3); near(bd.temps[0][1], 20); assert.equal(new Date(bd.temps[0][0]).getUTCHours(), 19); assert.equal(C.parseBomDaily('<a/>', 'A1'), null);
// local first, unless 10 or more days of checks with rain show another source clearly better
const src = (id, exact, hours, more) => ({ id, acc: exact === null ? undefined : { exact, hours, wet: true }, ...more }), L = { local: true }, order = l => C.rank(l).map(x => x.id).join();
assert.equal(order([src('a', .9, 300), src('b', null, 0, L), src('c', .5, 300)]), 'b,a,c'); assert.equal(order([src('a', .9, 300), src('b', .3, 100, L)]), 'b,a');
assert.equal(order([src('a', .9, 300), src('b', .85, 300, L)]), 'b,a'); assert.equal(order([src('a', .9, 300), src('b', .7, 300, L)]), 'a,b');
// the day's amount is kept while the other sources set the hours, and the gap before the local forecast starts is filled in
const day = { rain: [{ a: 0, b: 4 * H, mm: 8 }] }; C.shape(day, [{ rain: [0, 1, 3, 0].map((mm, i) => ({ a: i * H, b: (i + 1) * H, mm })) }]); assert.deepEqual(day.rain.map(r => r.mm), [0, 2, 6, 0]);
const two = [{ name: 'L', rain: [{ a: 2 * H, b: 6 * H, mm: 4 }] }, { name: 'I', rain: [{ a: 0, b: 6 * H, mm: 6 }] }], fcast = (a, b) => { const f = C.forecast(two, a, b); return f && [f.mm, f.from.map(x => x.name).join()]; };
assert.deepEqual(fcast(0, 6 * H), [6, 'I,L']); assert.deepEqual(fcast(3 * H, 5 * H), [2, 'L']); assert.deepEqual(fcast(0, H), [1, 'I']); assert.equal(fcast(5 * H, 9 * H), null);
// 1-hour then 6-hour blocks must not overlap
const mn = C.parseMetNo({ properties: { timeseries: [['2026-12-27T00:00:00Z', 1, 9], ['2026-12-27T01:00:00Z', null, 6], ['2026-12-27T06:00:00Z', null, 5], ['2026-12-27T07:00:00Z', null, 3]].map(([time, a, b]) => ({ time, data: { instant: { details: { air_temperature: 20 } }, ...(a !== null && { next_1_hours: { details: { precipitation_amount: a } } }), next_6_hours: { details: { precipitation_amount: b } } } })) } });
assert.deepEqual(mn.rain.map(r => r.mm), [1, 6, 3]);
// a perfect forecast scores 100 and beats a wrong one; too little data gives no score
const obs = {}, wrong = {}; for (let i = 1; i <= 72; i++) { obs[i * H] = [i % 9 ? 0 : 3, 25]; wrong[i * H] = [i % 7 ? 0 : 6, 28]; }
assert.equal(C.score(obs, obs).score, 100); assert(C.score(wrong, obs).score < 60);
assert.equal(C.score({ [H]: [0, 25] }, obs), null);
assert.deepEqual(C.rank([{ id: 1 }, { id: 2, acc: { exact: .5 } }, { id: 3, acc: { exact: .9 } }]).map(x => x.id), [3, 2, 1]);
// radar: known colours, captions skipped, and places on the picture
const px = (...c) => c.concat(Array(25 - c.length).fill([192, 192, 192, 255])).flat(), mid = c => { const a = Array(25).fill([255, 255, 255, 0]); a[12] = c; return a.flat(); };
assert.equal(C.readBin(mid([127, 178, 255, 255])), 4); assert.equal(C.readBin(mid([192, 192, 192, 255])), 0); assert.equal(C.readBin(px()), null);
assert.equal(C.radarsNear(-16.92, 145.77).length, 0); assert.equal(C.radarsFar(-16.92, 145.77)[0].id, '19'); assert.equal(C.radarsFar(-25.9, 139.35).length, 0); // Cairns has only a rain rate radar, Birdsville none
{ const r = C.radarsNear(-28.6, 152.1)[0]; assert(r.id === '66' && r.km > 140); } assert.deepEqual(C.radarsFar(-31.68, 128.88), []);
{ const r = C.radarsFar(-27.47, 153.03)[0], a = C.pixel(r, -27.47, 153.03), b = C.pixel(r, -27.47, 153.03, 1); assert(Math.abs((a[0] - 256) / 2 - (b[0] - 256)) <= 1 && Math.abs((a[1] - 256) / 2 - (b[1] - 256)) <= 1); }
assert.equal(C.readRate(mid([120, 120, 255, 255])), 1.5); assert.equal(C.readRate(mid([0, 0, 0, 0])), 0); assert.equal(C.meanRate([1, 2, null, 3]), 2); assert.equal(C.meanRate([1, null, null]), null);
const bne = C.radarsNear(-27.47, 153.03)[0]; assert.equal(bne.id, '66'); assert.deepEqual(C.pixel(bne, bne.lat, bne.lon), [256, 256]);
const north = C.pixel(bne, bne.lat + 0.4497, bne.lon); assert(north[0] === 256 && Math.abs(north[1] - 156) <= 1);
// rain at the spot: the gauge picks the value inside the radar's range, and part days follow the gauge's timing
const nine = Date.UTC(2026, 11, 26, 23), hoursTo = (e, n, f) => Array.from({ length: n }, (_, i) => ({ a: e - (n - i) * H, b: e - (n - i - 1) * H, mm: f(e - (n - i - 1) * H) }));
const end = nine + 8 * H, G = [{ km: 5, lastRain: end, rain: hoursTo(end, 80, t => t === end ? 2 : t === nine - H ? 4 : 0) }];
const rad = { hour: { t: end, bin: 3 }, since: { t: end, bin: 3 }, days: [{ t: nine, bin: 4 }, { t: nine - 24 * H, bin: 0 }, { t: nine - 48 * H, bin: 0 }, { t: nine - 72 * H, bin: null }] };
assert.deepEqual([C.spotRain(rad, G, 1, nine).mm, C.spotRain(rad, G, 1, nine).lo], [5, 5]);
near(C.spotRain(rad, G, 24, nine).mm, 15); assert.equal(C.spotRain(rad, G, 8, nine).mm, 5); near(C.spotRain(rad, G, 72, nine).mm, 15);
assert.equal(C.spotRain(null, G, 24).mm, 6); assert.equal(C.spotRain(null, G, 24).radar, false); assert.equal(C.spotRain(null, [], 24), null);
{ const far = { t: end, mm: 3, km: 200 }, only = C.spotRain(null, [], 1, nine, {}, null, null, far); assert(only.far && only.mm === 3 && only.end === end); assert.equal(C.spotRain(null, [], 8, nine, {}, null, null, far), null);
  const both = C.spotRain(null, G, 1, nine, {}, null, null, far); assert(both.far && both.mm > 2 && both.mm < 3); assert.equal(C.spotRain(null, G, 24, nine, {}, null, null, far).mm, 6); assert.equal(C.spotRain(rad, G, 1, nine, {}, null, null, far).mm, 5); }
assert.equal(C.spotRain({ ...rad, hour: null }, G, 24, nine).radar, false);
// 30 days: the daily map fills the days the radar doesn't reach, and a missing day gives no total
const grid = {}; for (let k = 3; k < 31; k++) grid[nine - k * 24 * H] = 1;
assert.deepEqual(C.daysMissing(rad, {}, nine, nine - 120 * H), [nine - 72 * H, nine - 96 * H]);
const month = C.spotRain(rad, G, 720, nine, grid); assert(month.map); near(month.mm, 15 + 26 + 16 / 24);
assert.equal(C.spotRain(rad, G, 720, nine, {}), null); assert.equal(C.spotRain(rad, G, 0, nine, grid), null);
near(C.spotRain(null, G, 720, nine, Object.assign({ [nine]: 4, [nine - 24 * H]: 0, [nine - 48 * H]: 0 }, grid)).mm, 2 + 4 + 26 + 16 / 24);
// a fixed stretch: whole days, a day split by the model's timing, and today up to now
near(C.spotRain(rad, G, 0, nine, grid, null, [nine - 24 * H, nine]).mm, 10); near(C.spotRain(rad, G, 0, nine, grid, null, [nine - 120 * H, nine - 96 * H]).mm, 1);
const late = (a, b) => Math.max(0, Math.min(b, nine - 100 * H) - Math.max(a, nine - 101 * H)) / H * 5;
near(C.spotRain(rad, G, 0, nine, grid, late, [nine - 105 * H, nine - 96 * H]).mm, 1); near(C.spotRain(rad, G, 0, nine, grid, late, [nine - 120 * H, nine - 105 * H]).mm, 0);
near(C.spotRain(rad, G, 0, nine, grid, null, [nine, end + 5 * H]).mm, 5); assert.equal(C.spotRain(rad, G, 0, nine, {}, null, [nine - 120 * H, nine - 96 * H]), null);
// the .Z reader and the map lookup: value rises 1 mm per row and 0.1 mm per column
const Z = require('./z.js'), row9 = r => ' ' + Array.from({ length: 886 }, (_, c) => (r + c / 10).toFixed(1)).join(' ') + '\n';
const file = Z('ncols 886\nnrows 691\nxllcenter 112.0000\nyllcenter -44.5000\ncellsize 0.0500\nnodata_value 99999.90\n' + Array.from({ length: 8 }, (_, r) => row9(r)).join(''));
near(C.gridRain(file, -10.1, 113), 4); near(C.gridRain(file, -10.125, 113), 4.5); assert.equal(C.gridRain(file, 5, 113), null); assert.equal(C.gridRain(file, -20, 113), null);
// temperature carried from a gauge to a spot the model says is 2 degrees cooler
const flat = v => [[0, v], [10 * H, v]]; near(C.spotTemps([{ km: 5, temps: [[H, 25]] }], [flat(20), flat(22)])[0][1], 23);
// washing: published drying times, then rain before and after it's dry
{ const hrs = (c, rh, wind, sun, kg) => kg / C.drying([0, c, rh, wind, sun]);
  assert(hrs(28, 45, 4, 800, 0.7) > 0.8 && hrs(28, 45, 4, 800, 0.7) < 2); assert(hrs(28, 45, 4, 800, 1.5) < 3.5); assert(hrs(12, 65, 3, 300, 1.5) > 6); assert(hrs(23, 98, 1, 0, 0.7) > 48);
  assert(C.sunHeight(Date.UTC(2026, 11, 27, 1, 50), -27.47, 153.03) > 0.99); assert(C.sunHeight(Date.UTC(2026, 11, 27, 13, 50), -27.47, 153.03) < 0);
  const t0 = Date.UTC(2026, 11, 27, 0), air = Array.from({ length: 73 }, (_, i) => [t0 + i * H, 28, 50, 4, 700]), src = (h, x) => Object.assign({ rain: Array.from({ length: 72 }, (_, i) => ({ a: t0 + i * H, b: t0 + (i + 1) * H, mm: i === h ? 2 : 0 })) }, x);
  const go = (list, wet, seen) => C.washing(list, air, t0, seen, wet), none = [src(-1), src(-1), src(-1)];
  let w = go(none); assert.equal(w.state, 'yes'); assert(w.dry > t0 + H && w.dry < t0 + 2.5 * H && w.heavy > w.dry); assert.equal(w.could, null);
  w = go([src(8), src(8), src(-1)]); assert.equal(w.state, 'yes'); assert.equal(w.could, t0 + 8 * H); assert.equal(w.likely, t0 + 8 * H);
  w = go([src(1), src(1), src(6)]); assert.equal(w.state, 'no'); assert.equal(w.could, t0 + H);
  w = go([src(1), src(9), src(9)]); assert.equal(w.state, 'maybe'); assert.equal(w.likely, t0 + 9 * H);
  const bom = pop => ({ daily: true, rain: [], days: [{ a: t0, b: t0 + 24 * H, pop }] });
  assert.equal(go([bom(60)].concat(none)).state, 'maybe'); assert.equal(go([bom(60)].concat(none)).chance, 60); assert.equal(go([bom(20)].concat(none)).state, 'yes');
  assert.equal(go([bom(60), src(1), src(9), src(9)]).state, 'no'); assert.equal(go(none, true).state, 'maybe'); assert.equal(go([]), null); assert.equal(C.washing(none, [], t0), null);
  assert(go(none, false, { t: t0 - H / 2, c: 24, rh: 95, wind: 1 }).dry > go(none).dry, 'a humid station reading slows it');
  const damp = air.map(x => [x[0], 20, 99, 0, 0]); w = C.washing(none, damp, t0); assert.equal(w.state, 'no'); assert.equal(w.dry, null);
  assert.equal(C.parseMetAir({ properties: { timeseries: [{ time: '2026-12-27T02:00:00Z', data: { instant: { details: { air_temperature: 28, relative_humidity: 60, wind_speed: 4, cloud_area_fraction: 100 } } } }] } }, -27.47, 153.03)[0][4] < 300, true); }
// storm clock: rain moving on the radar, then storms in the forecasts
{ const N = 128, t0 = Date.UTC(2026, 11, 27, 3), blob = (x0, y0, v = 9, w = 12) => { const m = new Uint8Array(N * N); for (let y = y0; y < y0 + w; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < N && y < N) m[y * N + x] = v - ((x + y) % 3); return m; };
  const loop = (dx, dy, x, y, v) => Array.from({ length: 7 }, (_, i) => ({ t: t0 + (i - 6) * 5 * 60e3, map: blob(x + Math.round(dx * (i - 6)), y + Math.round(dy * (i - 6)), v) }));
  let a = C.arrival(loop(2, 0, 32, 58)); assert(a.at >= t0 + 45 * 60e3 && a.at <= t0 + 55 * 60e3, 'edge is 40 km away at 48 km/h'); assert(a.heavy); assert(Math.abs(a.speed - 48) < 3);
  a = C.arrival(loop(-2, 0, 32, 58)); assert.equal(a.at, null, 'moving away'); a = C.arrival(loop(2, 0, 32, 20)); assert.equal(a.at, null, 'passes by'); a = C.arrival(loop(0, 1, 58, 58, 4)); assert(a.at === t0 && !a.heavy, 'already here');
  assert(C.arrival(loop(0, 0, 200, 200)).dry); assert.equal(C.arrival(loop(2, 0, 32, 58).slice(-2)), null);
  { const px = new Uint8ClampedArray(256 * 256 * 4), i = (129 * 256 + 131) * 4; px.set([255, 0, 0, 255], i); px.set([1, 2, 3, 255], 0); const m = C.rainMap(px); assert.equal(m[64 * N + 65], 12); assert.equal(m.reduce((p, v) => p + (v > 0), 0), 1); }
  const js = { hourly: { time: [0, 1, 2, 3, 4, 5].map(k => (t0 + k * H) / 1000), precipitation_a: [0, 0, 0, 3, 0, 0], cape_a: [0, 0, 0, 1500, 0, 0], weather_code_a: [0, 0, 0, 65, 0, 0], wind_gusts_10m_a: [10, 10, 70, 10, 10, 10], precipitation_b: [0, 0, 0, 0, 0, 0], weather_code_b: [0, 0, 0, 0, 95, 0] } }, st = C.parseStorms(js, ['a', 'b']);
  const dry = [0, 1].map(() => ({ rain: Array.from({ length: 72 }, (_, i) => ({ a: t0 + i * H, b: t0 + (i + 1) * H, mm: i === 5 ? 2 : 0 })) })), end = t0 + 72 * H;
  let c = C.stormClock(dry, st, null, t0, end); assert.equal(c.rain.t, t0 + 5 * H); assert(c.rain.sure); assert.equal(c.storm.t, t0 + 2 * H); assert.equal(c.bad.t, t0 + H); assert.equal(c.bad.why, 'strong wind');
  c = C.stormClock(dry, st, { t: t0, at: t0 + 20 * 60e3, heavy: true }, t0 + 60e3, end); assert(c.rain.radar && c.rain.t === t0 + 20 * 60e3 && c.bad.why === 'heavy rain'); assert.equal(C.stormClock(dry, st, { t: t0 - H, at: t0, heavy: true }, t0, end).rain.radar, false, 'old radar ignored');
  c = C.stormClock([{ daily: true, rain: [], days: [{ a: t0, b: t0 + 24 * H, words: 'Showers. Possible storm.', pop: 60 }] }].concat(dry), [], null, t0, end); assert(c.said && !c.storm && !c.models);
  assert.equal(C.washing(dry, Array.from({ length: 73 }, (_, i) => [t0 + i * H, 28, 50, 4, 700]), t0, null, false, t0 + 20 * 60e3).state, 'no'); }
// rain maps: points on a picture and back, blocks of the daily map, colours, and splitting a day
{ const r = { lat: -27.718, lon: 153.24 }; for (const [la, lo, s] of [[-27.47, 153.03, 2], [-28.6, 152.3, 2], [-26, 151.5, 1], [-24, 155, 0.5]]) { const [x, y] = C.pixel(r, la, lo, s), [a, b] = C.unpixel(r, x, y, s); assert(C.km(la, lo, a, b) < 0.8 / s, 'there and back'); }
  const rows = Array.from({ length: 12 }, (_, y) => Array.from({ length: 886 }, (_, x) => y * 100 + x).map(v => v === 305 ? -99 : v).join(' ')), z = require('./z.js')('a\nb\nc\nd\ne\nf\n' + rows.join('\n') + '\n');
  const v = C.gridArea(new Uint8Array(z), 2, 3, 3, 4); assert.deepEqual([...v], [203, 204, 205, 206, 303, 304, 0, 306, 403, 404, 405, 406]); assert.equal(C.gridArea(new Uint8Array(z), 689, 0, 5, 5), null);
  near(C.between([0, 10, 20, 30], 2, 2, 0.5, 0.5), 15); assert.equal(C.colourOf(0.1), null); assert.deepEqual(C.colourOf(3), C.COLOURS[1]); assert.deepEqual(C.colourOf(900), C.COLOURS[15]);
  assert.equal(C.allBins(new Uint8ClampedArray([127, 178, 255, 255, 0, 0, 0, 255, 127, 178, 255, 0])).join(), '4,0,0');
  assert.equal(C.share([], null, 0, 24 * H, 0, 6 * H), 0.25); assert.equal(C.share([], (a, b) => b - a > 7 * H ? 4 : 3, 0, 24 * H, 0, 6 * H), 0.75); assert.equal(C.share([], null, 0, H, 0, H), 1); }
// rain the live radar has seen, but the hourly picture and the gauges haven't
{ const t0 = Date.UTC(2026, 11, 28, 9), M = 60e3, loop = (v, km = 10) => ({ t: t0, km, rates: Array.from({ length: 7 }, (_, i) => [t0 - (30 - i * 5) * M, v]) });
  const dry = km => ({ km, lastRain: t0, rain: [{ a: t0 - 24 * H, b: t0, mm: 0 }] }), B = bin => ({ hour: { t: t0 - 5 * M, bin }, km: 10 });
  near(C.loopRain(loop(6).rates).reduce((n, x) => n + x.mm, 0), 3.5); near(C.liveExtra(B(0), [], loop(6)), 3.5);
  const x = C.liveExtra(B(0), [dry(10)], loop(6)); assert(x > 2 && x < 3.5, 'a dry gauge 10 km off only trims it: ' + x); assert(C.liveExtra(B(0), [dry(0.5)], loop(6)) < 0.5, 'a dry gauge at the spot wins');
  assert(C.liveExtra(null, [dry(10)], loop(6)) > 2); assert(C.liveExtra(null, [dry(10)], loop(6, 200)) < C.liveExtra(null, [dry(10)], loop(6)));
  near(C.liveExtra(B(3), [], loop(6)), 1); assert.equal(C.liveExtra(B(0), [dry(10)], loop(0)), 0); assert.equal(C.liveExtra(B(0), [], null), 0);
  near(C.radarSoon({ next: [{ a: t0, b: t0 + H / 2, mm: 3 }] }, t0 + H / 4, t0 + H), 1.5); assert.equal(C.radarSoon(null, t0, t0 + H), 0);
  const px = new Uint8ClampedArray(256 * 256 * 4); assert.equal(C.rateAt(px, 256), 0); for (let y = 127; y < 130; y++) for (let x = 127; x < 130; x++) px.set([...C.RATE_COLOURS[2], 255], (y * 256 + x) * 4); near(C.rateAt(px, 256), 1.5); near(C.allRates(px)[128 * 256 + 128], 1.5); }
console.log('all passed');
