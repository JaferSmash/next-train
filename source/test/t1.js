const fs=require('fs'),vm=require('vm');const A='/home/user/build/app/assets/';
globalThis.window=globalThis;
vm.runInThisContext(fs.readFileSync(A+'data.js','utf8'));vm.runInThisContext(fs.readFileSync(A+'core.js','utf8'));
const C=globalThis.Core,S=C.D.stations;const f=n=>S.findIndex(s=>s[0]===n);
const cen=f('Central'),bur=f('Burpengary');console.log(cen,bur,S[cen],S[bur]);
const now=Date.parse('2026-12-17T17:00:00+10:00');const hm=ms=>new Date(ms+36e6).toISOString().slice(11,16);
for(const t of C.tripsTo(cen,bur,now,2))console.log('Next Burpengary train, platform',t.platCode,'departs',hm(t.dep),'ETA',hm(t.arrTo),C.D.heads[t.dest],t.route[0]);
for(const t of C.tripsTo(bur,cen,Date.parse('2026-12-17T06:30:00+10:00'),2))console.log('Next Central train, platform',t.platCode,'departs',hm(t.dep),'ETA',hm(t.arrTo));
const d=C.departures(cen,now);for(const k of['north','south'])for(const t of d[k])console.log(k,hm(t.dep),t.platCode,C.D.heads[t.dest]);
console.log(C.nearest(-27.4658,153.0258).slice(0,3).map(x=>S[x.i][0]+' '+Math.round(x.d)));
// late night across midnight
console.log(C.tripsTo(cen,bur,Date.parse('2026-12-17T23:50:00+10:00'),2).map(t=>hm(t.dep)+'>'+hm(t.arrTo)));
