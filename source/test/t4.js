globalThis.window=globalThis;const fs=require('fs'),vm=require('vm');const A='/home/user/build/app/assets/';
vm.runInThisContext(fs.readFileSync(A+'data.js','utf8'));vm.runInThisContext(fs.readFileSync(A+'core.js','utf8'));
const C=Core,S=C.D.stations,H=C.D.heads;const f=n=>S.findIndex(s=>s[0]===n);const hm=ms=>new Date(ms+36e6).toISOString().slice(11,16);
const show=j=>`${hm(j.dep)} P${j.platCode} to ${H[j.dest]} -> ${S[j.via][0]} ${hm(j.arrVia)} (P${j.viaPlatCode}) | ${hm(j.leg2.dep)} P${j.leg2.platCode} to ${H[j.leg2.dest]} -> ${hm(j.arrTo)}`;
let now=Date.parse('2026-12-17T13:45:00+10:00'),t0=Date.now();
for(const [a,b] of [['Burpengary','Cleveland'],['Ferny Grove','Burpengary'],['Kippa-Ring','Burpengary'],['Central','Burpengary']]){
 console.log(a,'->',b,'direct:',C.tripsTo(f(a),f(b),now,2).map(t=>hm(t.dep)).join(','));
 for(const j of C.transfers(f(a),f(b),now,2))console.log('  ',show(j));}
console.log('ms',Date.now()-t0);
const r=C.arriveBy(f('Central'),f('Burpengary'),Date.parse('2026-12-17T18:00:00+10:00'),now);console.log('by18 direct',r.direct.map(t=>hm(t.dep)+'>'+hm(t.arrTo)));
const r2=C.arriveBy(f('Ferny Grove'),f('Burpengary'),Date.parse('2026-12-17T18:00:00+10:00'),now);console.log('FG by18',r2.transfer.map(show));
