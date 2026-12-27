// The page and the background alerts must agree. Needs a JDK and android-all.jar in $TOOLS. Run: node test/parity.js
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync: run } = require('child_process'), assert = require('assert');
const C = require('../app/assets/core.js'), { SITES, POINTS, ZONES } = require('../app/assets/sites.js'), F = require('./fake.js'), T = process.env.TOOLS || '/tmp/tools', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-'));
const env = Object.assign({}, process.env); delete env.JAVA_TOOL_OPTIONS; delete env._JAVA_OPTIONS;
run('javac', ['-nowarn', '-cp', T + '/android-all.jar', '-d', dir, path.join(__dirname, '../app/src/au/dave/whalewatch/Core.java'), path.join(__dirname, 'Parity.java')], { env, stdio: 'pipe' });
let n = 0;
for (const now of [Date.UTC(2027, 6, 1, 21), Date.UTC(2027, 4, 20, 3), Date.UTC(2027, 8, 29, 22), Date.UTC(2027, 9, 14, 4), Date.UTC(2027, 10, 1, 0), Date.UTC(2026, 11, 27, 12)]) {
  const w = (f, x) => fs.writeFileSync(path.join(dir, f), typeof x === 'string' ? x : JSON.stringify(x)), open = F.open(now, 10), marine = F.marine(now, 10), met = POINTS.map((_, k) => F.met(now, k)), xml = {};
  w('open.json', open); w('marine.json', marine); met.forEach((m, i) => w(`met${i}.json`, m)); w('sights.json', F.sights(now));
  Object.keys(ZONES).forEach((z, i) => { xml[z] = F.bom(now, [z], z[0] === 'N' && C.offset(now, true) > 36e6); w(z + '.xml', xml[z]); });
  w('cfg.json', { now, min: 3, days: 'any', ahead: 3, sites: SITES.map(s => ({ id: s.id, name: s.name, area: s.area, lat: s.lat, lon: s.lon, near: s.near, nsw: s.nsw, zone: s.zone, p: s.w })) });
  const java = JSON.parse(run('java', ['-cp', T + '/android-all.jar' + path.delimiter + dir, 'au.dave.whalewatch.Parity', dir], { env, stdio: ['ignore', 'pipe', 'pipe'] }).toString());
  let i = 0;
  for (const kind of ['open', 'met']) {
    const base = kind === 'open' ? C.parseOpen(open) : met.map(C.parseMet), mar = kind === 'open' ? C.parseMarine(marine) : null, tops = [];
    for (const s of SITES) { const x = C.combine(base[s.w], mar && mar[s.w], C.parseBom(xml[s.zone], s.zone), s.nsw); for (let d = C.day(now), e = d + 8, k = 0; d < e; d++, k++) {
      const r = C.dayAt(s, d, x, now), j = java[i++]; if (!r) { assert.equal(j, 'none'); continue; } if (!tops[k] || r.score > tops[k].score) tops[k] = r;
      const p = j.split(' ').slice(1).map(Number), wave = j.endsWith('-') ? null : p[6]; assert.equal(j.split(' ')[0], s.id); assert.equal(p[0], r.day); assert.equal(p[1], r.rating, j); assert.equal(p[2], r.from, j); assert(Math.abs(p[3] - r.score) < 1e-5, j); assert(Math.abs(p[4] - r.wind) < 1e-3); assert(Math.abs(p[5] - r.rain) < 1e-3); assert(wave == null ? r.wave == null : Math.abs(wave - r.wave) < 1e-3); n++; } }
    const plan = JSON.parse(java[i++].slice(5)), again = JSON.parse(java[i++].slice(5)), gale = JSON.parse(java[i++].slice(5)), after = JSON.parse(java[i++].slice(5)), want = tops.slice(0, 4).filter(r => r && r.rating >= 3);
    assert.equal(plan.length, want.length ? 1 : 0); if (want.length) assert.equal(plan[0].split('\n').length, 1 + want.length);
    assert.equal(again.length, 0, 'told once'); assert.equal(gale.length, want.filter(r => r.day > C.day(now)).length, 'told when it turns bad'); assert.equal(after.length, 0, 'called off once');
    if (kind === 'open') console.log(new Date(now).toISOString().slice(0, 10), plan[0] || 'no alert', gale[0] ? '\n  gale: ' + gale[0].replace('\n', ' ') : '');
  }
  const seen = java.slice(i); assert.match(seen[0], /nothing 903/); assert.match(seen[1], /Whale seen near Burleigh Headland\. .* today\. 1 more near your lookouts\. 903/); assert.match(seen[2], /nothing 903/);
}
fs.rmSync(dir, { recursive: true }); console.log('parity ok,', n, 'ratings');
