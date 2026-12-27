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
// 1-hour then 6-hour blocks must not overlap
const mn = C.parseMetNo({ properties: { timeseries: [['2026-12-27T00:00:00Z', 1, 9], ['2026-12-27T01:00:00Z', null, 6], ['2026-12-27T06:00:00Z', null, 5], ['2026-12-27T07:00:00Z', null, 3]].map(([time, a, b]) => ({ time, data: { instant: { details: { air_temperature: 20 } }, ...(a !== null && { next_1_hours: { details: { precipitation_amount: a } } }), next_6_hours: { details: { precipitation_amount: b } } } })) } });
assert.deepEqual(mn.rain.map(r => r.mm), [1, 6, 3]);
// a perfect forecast scores 100 and beats a wrong one; too little data gives no score
const obs = {}, wrong = {}; for (let i = 1; i <= 72; i++) { obs[i * H] = [i % 9 ? 0 : 3, 25]; wrong[i * H] = [i % 7 ? 0 : 6, 28]; }
assert.equal(C.score(obs, obs).score, 100); assert(C.score(wrong, obs).score < 60);
assert.equal(C.score({ [H]: [0, 25] }, obs), null);
assert.deepEqual(C.rank([{ id: 1 }, { id: 2, acc: { exact: .5 } }, { id: 3, acc: { exact: .9 } }]).map(x => x.id), [3, 2, 1]);
console.log('all passed');
