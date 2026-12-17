globalThis.window=globalThis;const fs=require('fs'),vm=require('vm');const A='/home/user/build/app/assets/';
vm.runInThisContext(fs.readFileSync(A+'data.js','utf8'));vm.runInThisContext(fs.readFileSync(A+'core.js','utf8'));
const C=Core,S=C.D.stations;const f=n=>S.findIndex(s=>s[0]===n);const cen=f('Central'),bur=f('Burpengary');
const hm=ms=>new Date(ms+36e6).toISOString().slice(11,16);
C.setRealtime(C.parseTripUpdates(new Uint8Array(fs.readFileSync('rt.pb'))));
for (const T of ['2026-12-17T17:00:00+10:00','2026-12-18T08:20:00+10:00','2026-12-18T00:30:00+10:00']){const now=Date.parse(T);console.log(T);
for(const x of C.tripsTo(cen,bur,now,3))console.log(' ',x.ymd,x.platCode,hm(x.dep),'ETA',hm(x.arrTo),'live',x.live,'delay',x.delay,x.late);
const d=C.departures(cen,now,3);console.log(' N',d.north.map(x=>hm(x.dep)+'/'+x.ymd+'/'+x.delay).join(' '),' S',d.south.map(x=>hm(x.dep)+'/'+x.ymd).join(' '));}
const d=C.departures(cen,Date.parse('2026-12-18T08:20:00+10:00'),5);console.log(d.north.map(x=>C.D.trips[x.ti][0]+' '+x.platCode+' '+C.D.heads[x.dest]));
const d2=C.departures(cen,Date.parse('2026-12-18T08:20:00+10:00'),6);for(const k of ['north','south'])console.log(k,d2[k].map(x=>C.D.heads[x.dest]).join(', '));
