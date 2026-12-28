// Checks the weather and clothing maths. Run: node test/core.js
const C = require('../app/assets/core.js'), a = require('assert'), H = C.H, near = (x, y, d = .05) => a(Math.abs(x - y) <= d, x + ' is not ' + y);
const T = Date.UTC(2026, 11, 27, 9), flat = (v, from = -60, to = 60) => { const o = []; for (let k = from; k <= to; k++) o.push([T + k * H, typeof v === 'function' ? v(k) : v]); return o; };

// clothing rows change at the published temperatures, on the rounded number the screen shows
const row = c => C.WEAR[C.band(c)].from;
[[35, 27], [27, 27], [26.5, 27], [26.4, 24], [24, 24], [23.4, 20], [20, 20], [19, 18], [18, 18], [17, 16], [16, 16], [15.4, -99], [2, -99]].forEach(([c, f]) => a.strictEqual(row(c), f, c + '°'));
// no option goes above the tog its room range allows, and every tog in a name matches its picture
C.WEAR.forEach((w, i) => w.options.forEach(o => { a(!o.tog || +o.tog <= [.2, .2, 1, 2.5, 2.5, 3.5][i], o.name); a.equal((o.name.match(/[\d.]+(?= tog)/) || [undefined])[0], o.tog); }));

// age: wraps only under 3 months, undies from 1, blankets from 2; every age has a choice in every row and nothing is lost when no age is set
{ const has = (a, re) => C.WEAR.some(w => C.choices(w, a).some(o => re.test(o.name)));
  for (const i of [0, 1, 2, 3]) { a.equal(has(i, /wrap/), i === 0); a.equal(has(i, /Undies/), i >= 2); a.equal(has(i, /blanket/), i === 3); a.equal(has(i, /pyjamas/), i > 0); C.WEAR.forEach(w => a(C.choices(w, i).length)); }
  C.WEAR.forEach(w => a.equal(C.choices(w, null).length, w.options.length)); a.equal(C.choices(C.WEAR[0], null)[1].more, 'For a toddler.'); }

// the room: matches the study's summer and winter middles, moves 0.41° per degree, and refuses without a day of data
near(C.roomGuess(flat(25.9), T), 26.6); near(C.roomGuess(flat(17), T), 19.8);
{ const s = flat(20); s.find(x => x[0] === T - H)[1] = 30; near(C.roomGuess(s, T), 19.8 + (20 + 10 / 24 - 17) * .764 + .41 * (10 - 10 / 24)); }
a.strictEqual(C.roomGuess(flat(20, -10), T), null);

// readings: a fresh one counts alone, older ones average, very old ones drop out
a.deepEqual(C.roomShift([{ t: T - H, err: 3 }, { t: T - 30 * H, err: 1 }], T), { by: 3, n: 1, fresh: true });
near(C.roomShift([{ t: T - 20 * H, err: 3 }, { t: T - 30 * H, err: 1 }, { t: T - 40 * 24 * H, err: 9 }], T).by, 2);

// outside: starts from the last reading, reaches the Bureau's low at 5 am, then keeps that correction
{ const low = T + 10 * H, model = flat(k => 24 - Math.min(10, Math.max(0, k)) * .5), o = C.outside({ readings: [[T - 2 * H, 27], [T, 26]], model: { spot: model, town: model }, days: [{ day: low - 5 * H, low: 21, high: 30 }], townKm: 5 }, T);
  near(C.at(o, T), 26); near(C.at(o, low), 21); near(C.at(o, low + 3 * H), 21); near(C.at(o, T + 5 * H), 21.5 + 2); near(C.at(o, T - 10 * H), 24); }
// a far town's low isn't used with the other forecast, and the Bureau's curve is used when nothing else answers
near(C.at(C.outside({ metno: flat(20, 0), days: [{ day: T + 5 * H, low: 10, high: 30 }], townKm: 50 }, T), T + 10 * H), 20);
near(C.at(C.outside({ days: [{ day: T - 19 * H, low: 10, high: 30 }, { day: T + 5 * H, low: 12, high: 30 }], townKm: 5 }, T), T + 10 * H), 12);

// readings from stations are shifted to the spot
near(C.spotReadings([{ km: 5, temps: flat(20) }], { spot: flat(22), stations: [flat(21)] })[0][1], 21);

// tonight: dresses for the warmest, and says when it gets a row cooler
{ const out = flat(k => k < 2 ? 24 : 15), r = C.tonight({ out, now: T, from: T, to: T + 11 * H, aircon: null, readings: [] });
  a(r.max.room >= r.min.room && r.band === C.band(r.max.room) && r.cooler && r.low > r.band);
  const ac = C.tonight({ out: [], now: T, from: T, to: T + 11 * H, aircon: 22, readings: [{ t: T, err: 9 }] }); a.equal(C.WEAR[ac.band].from, 20); a.equal(ac.cooler, null);
  // aircon off part way: holds, then climbs to the usual room, counting readings, and the outfit is for the warmer part
  const hot = flat(27.5), u = C.roomGuess(hot, T), q = C.tonight({ out: hot, now: T, from: T, to: T + 11 * H, aircon: 23, off: T + 2 * H, readings: [{ t: T - 20 * H, err: 1 }] }), rt = h => q.rows.find(r => r.t === T + h * H).room;
  near(rt(2), 23); near(rt(3.5), u + 1 + (23 - u - 1) / Math.E); near(rt(11), u + 1, .1); a.equal(C.WEAR[q.band].from, 27); a(q.warmer.t > T + 2 * H); a.equal(q.start.room, 23);
  near(C.tonight({ out: hot, now: T, from: T + 8 * H, to: T + 11 * H, aircon: 23, off: T + 2 * H, readings: [] }).start.room, u, .1); // opened long after it went off
  a.equal(C.tonight({ out: [], now: T, from: T, to: T + 11 * H, aircon: 23, off: T + 2 * H, readings: [] }), null);
  a.equal(C.tonight({ out: [], now: T, from: T, to: T + 11 * H, aircon: null, readings: [] }), null); }

a.deepEqual(C.parseBomDaily('<area aac="X"><forecast-period end-time-utc="2026-12-28T14:00:00Z"><element type="air_temperature_minimum" units="Celsius">24</element></forecast-period></area>', 'X'), [{ day: Date.UTC(2026, 11, 27, 14), low: 24, high: null }]);
console.log('core ok');
