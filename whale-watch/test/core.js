// Checks the season, daylight, sentence reading and ratings. Run: node test/core.js
const assert = require('assert'), C = require('../app/assets/core.js'), { SITES, POINTS, ZONES } = require('../app/assets/sites.js'), F = require('./fake.js'), D = 864e5, H = 3600e3, d = (y, m, n) => Date.UTC(y, m - 1, n) / D;
const lat = -27.43, all = (m, n) => C.traffic(d(2027, m, n), lat).all;
// Season: published peaks, both directions equal in early August, more going south after mid-August, none in summer
assert(all(7, 1) > .95 && all(9, 18) > .9 && all(1, 15) < .001 && all(12, 27) < .01);
{ const x = C.traffic(d(2027, 8, 8), lat); assert(Math.abs(x.n - x.s) < .08); const y = C.traffic(d(2027, 8, 20), lat); assert(y.s > y.n * 2); }
const s = C.season(d(2026, 12, 27), lat); assert.equal(s.year, 2027); assert.equal(new Date(s.first * D).getUTCMonth(), 4); assert.equal(new Date(s.last * D).getUTCMonth(), 10); assert.equal(C.season(d(2027, 8, 1), lat).year, 2027);
// Clocks: daylight saving in NSW ran 5 October 2025 to 5 April 2026
assert.equal(C.offset(Date.UTC(2026, 3, 4, 15), true) / H, 11); assert.equal(C.offset(Date.UTC(2026, 3, 4, 17), true) / H, 10); assert.equal(C.offset(Date.UTC(2025, 9, 4, 15), true) / H, 10); assert.equal(C.offset(Date.UTC(2025, 9, 4, 17), true) / H, 11); assert.equal(C.offset(Date.UTC(2026, 0, 1), false) / H, 10);
for (const x of [d(2027, 10, 2), d(2027, 10, 3), d(2027, 10, 4), d(2027, 7, 1), d(2028, 4, 2)]) for (const n of [true, false]) assert.equal(C.day(C.dayStart(x, n), n), x);
// Brisbane sunrise on 1 July is about 6:38 am and sunset about 5:04 pm
assert(C.sun(Date.UTC(2027, 5, 30, 20, 25), -27.47, 153.03).alt < 0 && C.sun(Date.UTC(2027, 5, 30, 20, 55), -27.47, 153.03).alt > 0 && C.sun(Date.UTC(2027, 6, 1, 7, 15), -27.47, 153.03).alt < 0);
assert(C.sun(Date.UTC(2027, 5, 30, 22), -27.47, 153.03).east && !C.sun(Date.UTC(2027, 6, 1, 5), -27.47, 153.03).east);
// Sentences the Bureau used on 27 December 2026
const w = t => JSON.stringify(C.bomWind(t));
assert.equal(w('North to northeasterly 10 to 15 knots becoming variable below 10 knots in the morning then becoming northeasterly 10 to 15 knots in the early afternoon.'), '[[0,10,15],[8,0,10],[13,10,15]]');
assert.equal(w('Northerly 10 to 15 knots, reaching up to 20 knots offshore north of Port Macquarie early in the morning. Winds turning east to northeasterly below 10 knots in the late morning and early afternoon then tending north to northeasterly 10 to 15 knots in the evening.'), '[[0,10,15],[10,0,10],[19,10,15]]');
assert.equal(w('Northerly 10 to 15 knots, reaching up to 20 knots inshore in the evening.'), '[[0,10,15],[19,10,20]]'); assert.equal(w('Northerly 15 to 25 knots.'), '[[0,15,25]]');
assert.equal(C.bomHeight('Around 1 metre inshore, increasing to 1 to 1.5 metres offshore.'), 1); assert.equal(C.bomHeight('1 to 1.5 metres, increasing to 1.5 to 2.5 metres during the afternoon.'), 2.5); assert.equal(C.bomHeight('Below 1 metre.'), .8);
// Ratings
const now = Date.UTC(2027, 6, 2, 0), hrs = (wind, wave, rain) => { const o = {}; for (let t = Math.floor(now / D) * D - D; t < now + 9 * D; t += H) o[t] = { wind, wave, rain: rain || 0 }; return o; }, by = SITES.find(x => x.id === 'byron'), r = (h, day) => C.dayAt(by, day || d(2027, 7, 4), h, now);
assert.equal(r(hrs(6, 1)).rating, 4); assert(r(hrs(17, 1.5)).rating >= 2 && r(hrs(17, 1.5)).rating <= 3); assert.equal(r(hrs(28, 3)).rating, 1); assert(r(hrs(6, 1, 3)).rating < 3); assert.equal(C.dayAt(by, d(2027, 1, 10), Object.fromEntries(Object.entries(hrs(6, 1)).map(([k, v]) => [+k - 173 * D, v])), 0).rating, 0);
{ const x = r(hrs(6, 1)); assert.equal(x.to - x.from, 3 * H); assert(C.sun(x.from, by.lat, by.lon).alt > -1); }
assert.equal(r(hrs(6, 1), d(2027, 9, 1)), null); // no forecast that far out
// The Bureau's range wins over the hourly model, and days it doesn't cover are left alone
{ const bom = C.parseBom(F.bom(now, ['NSW_MW008']), 'NSW_MW008'), o = C.combine(hrs(3, 2), null, bom, true), day = d(2027, 7, 3), at = h => o[C.dayStart(day, true) + h * H]; assert.equal(at(3).wind, 20); assert.equal(at(18).wind, 25); assert(Math.abs(at(9).wave - Math.sqrt(10)) < 1e-9); assert.equal(o[C.dayStart(day + 5, true)].wind, 3); }
// Every lookout has a weather point close by, and all sit between Noosa and Yamba
for (const x of SITES) { const p = POINTS[x.w]; assert(C.km(x.lat, x.lon, p[0], p[1]) < 30, x.id); assert(ZONES[x.zone]); assert(x.lat < -26.3 && x.lat > -29.5); }
assert.equal(C.parseSights(F.sights(now)).length, 4);
console.log('core ok');
