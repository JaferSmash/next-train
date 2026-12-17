globalThis.window=globalThis;const fs=require('fs'),vm=require('vm');const A='/home/user/build/app/assets/';
vm.runInThisContext(fs.readFileSync(A+'data.js','utf8'));vm.runInThisContext(fs.readFileSync(A+'core.js','utf8'));
const C=Core,S=C.D.stations,H=C.D.heads;const f=n=>S.findIndex(s=>s[0]===n);const hm=ms=>new Date(ms+36e6).toISOString().slice(11,16);
// take the 17:04 Central->Burpengary train; simulate positions between Northgate->Bald Hills region
const now0=Date.parse('2026-12-17T17:00:00+10:00');const t=C.tripsTo(f('Central'),f('Burpengary'),now0,1)[0];
const T=C.D.trips[t.ti],P=C.D.pats[T[3]],O=C.D.tms[T[4]];const base=Date.parse('2026-12-17T00:00:00+10:00')+T[5]*60e3;
console.log('actual',T[0],H[T[6]]);
for(let k=3;k<P.length-1;k+=3){const a=C.D.plats[P[k]][0],b=C.D.plats[P[k+1]][0];const ta=base+O[2*k+1]*60e3,tb=base+O[2*k+2]*60e3;
 const at=fr=>({lat:S[a][1]+(S[b][1]-S[a][1])*fr,lon:S[a][2]+(S[b][2]-S[a][2])*fr});
 const now=ta+(tb-ta)*0.6+90e3;const o=0.0015;const fixes=[{lat:at(0.3).lat+o,lon:at(0.3).lon,t:now-30e3},{lat:at(0.6).lat+o,lon:at(0.6).lon,t:now}];
 const m=C.matchTrain(fixes,now);console.log(S[a][0],'>',S[b][0],hm(now),'=>',m?m.tripId===T[0]?'CORRECT':'wrong '+m.tripId+' '+H[m.dest]:'none',m&&m.score.toFixed(2));}
