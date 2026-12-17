globalThis.window=globalThis;const fs=require('fs'),vm=require('vm');const A='/home/user/build/app/assets/';
vm.runInThisContext(fs.readFileSync(A+'data.js','utf8'));vm.runInThisContext(fs.readFileSync(A+'core.js','utf8'));
const C=Core,S=C.D.stations;const f=n=>S.findIndex(s=>s[0]===n);const cen=f('Central'),bur=f('Burpengary');
const now=Date.parse('2026-12-17T17:00:00+10:00');const hm=ms=>new Date(ms+36e6).toISOString().slice(11,16);
const t=C.tripsTo(cen,bur,now,2);
if(process.argv[2]==='ids'){const T=C.D.trips[t[0].ti],P=C.D.pats[T[3]];console.log(JSON.stringify({id:T[0],stops:P.map(p=>C.D.plats[p][2]),cen:C.D.plats[P[t[0].k]][2]}));process.exit()}
const rt=C.parseTripUpdates(new Uint8Array(fs.readFileSync('rt.pb')));C.setRealtime(rt);console.log(JSON.stringify(rt).slice(0,300));
for(const x of C.tripsTo(cen,bur,now,2))console.log(x.platCode,hm(x.dep),'ETA',hm(x.arrTo),'live',x.live,'delay',x.delay,'cancel',x.cancel);
