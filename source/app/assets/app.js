{
const C = window.Core, D = C.D, ST = D.stations;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byName = n => ST.findIndex(s => s[0] === n);
const hm = ms => new Date(ms + 36e6).toISOString().slice(11, 16);
const native = window.Native || null;
const noop = () => {};
if (native && !native.askNotify) native.askNotify = noop;

function load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

// Favourites are stored by station name so they survive timetable updates.
let favs = load('favs', ['Burpengary', 'Central']);
let current = load('current', null);   // station name
let fromGps = false, gpsDist = null, myPos = null;
let rtOk = false, rtAt = 0;

function station() { const i = current ? byName(current) : -1; return i >= 0 ? i : byName('Central'); }

function minsTxt(ms, now) {
  const m = Math.round((ms - now) / 60e3);
  if (m <= 0) return 'now';
  if (m < 60) return m + ' min';
  return Math.floor(m / 60) + ' h ' + (m % 60) + ' m';
}
function status(t) {
  if (t.late) return `<span class="cx">Over an hour late, probably cancelled</span>`;
  if (t.cancel) return '<span class="cx">Cancelled</span>';
  if (!t.live) return '<span class="small">Scheduled</span>';
  if (t.delay >= 2) return `<span class="lateTxt">${t.delay} min late</span>`;
  if (t.delay <= -2) return `<span class="live">${-t.delay} min early</span>`;
  return '<span class="live">On time</span>';
}

function render() {
  const now = Date.now(), s = station();
  $('stName').textContent = ST[s][0];
  $('where').textContent = fromGps
    ? `Nearest station · ${gpsDist < 1000 ? Math.round(gpsDist) + ' m' : (gpsDist / 1000).toFixed(1) + ' km'} away`
    : 'Chosen station';

  const fl = favs.map(byName).filter(i => i >= 0);
  $('favs').innerHTML = fl.length ? fl.map(f => {
    if (f === s) return `<div class="fav"><h3>${esc(ST[f][0])}</h3><div class="empty">You're here.</div></div>`;
    const ts = C.tripsTo(s, f, now, 2);
    // Only when no direct train leaves in the next 2 hours, show trips with a change.
    if (!ts.length || ts[0].dep > now + 2 * 3600e3) {
      const tr = C.transfers(s, f, now, 2);
      if (tr.length) return `<div class="fav"><h3 data-more="${f}">Next ${esc(ST[f][0])} trip, change trains <span class="chev">›</span></h3>${tr.map(j => xferRow(j, f, now)).join('')}
        ${ts.length ? `<div class="small" style="padding-top:6px">Next direct train ${hm(ts[0].dep)}, arrives ${hm(ts[0].arrTo)}</div>` : ''}</div>`;
    }
    const rows = ts.map(t => tripRow(t, f, now)).join('');
    return `<div class="fav"><h3 data-more="${f}">Next ${esc(ST[f][0])} train <span class="chev">›</span></h3>${rows || '<div class="empty">No train in the next 24 hours, even with a change.</div>'}</div>`;
  }).join('') : '<div class="empty">No stations saved yet. Tap Choose station, then ☆ to add one.</div>';

  $('tapHint').style.display = native ? '' : 'none';
  renderOnTrain();
  renderHome(now, s);
  checkReminders(now);
  renderMore();

  const d = C.departures(s, now, 4);
  const list = a => a.length ? a.map(t => `<div class="dep">
      <div class="t${t.cancel ? ' time gone' : ''}">${hm(t.dep)}</div>
      <div><span class="dot" style="background:#${esc(t.route[2])}"></span>${esc(D.heads[t.dest])}<br><span class="plat">P${esc(t.platCode || '?')}</span> ${status(t)}</div>
      <div class="mins">${minsTxt(t.dep, now)}</div></div>`).join('') : '<div class="empty">No trains in the next 4 hours.</div>';
  $('north').innerHTML = list(d.north);
  $('south').innerHTML = list(d.south);

  const end = D.feed[1], today = C.bris(now).ymd;
  const fmt = x => `${x.slice(6)}/${x.slice(4, 6)}/${x.slice(0, 4)}`;
  let foot = `Timetable valid to ${fmt(end)}. `;
  if (today > +end) foot = `<b class="cx">This timetable ran out on ${fmt(end)}. Times may be wrong. Ask Claude for an updated app.</b> `;
  foot += !native ? 'Live delays need the Android app.' : rtOk ? `Live delays updated ${hm(rtAt)}.` : 'Live delays not available right now, showing timetable times.';
  foot += ' Trips with a change show only when no direct train leaves within 2 hours. Data: Translink (CC BY 4.0).';
  $('foot').innerHTML = foot;
}


// ---- Rows ----
const remKey = (tripId, ymd, st) => tripId + '|' + ymd + '|' + st;
function remTag(tripId, ymd, st) {
  const r = findRem(remKey(tripId, ymd, st));
  return r ? ` <span class="remtag">Reminder ${r.mins} min before</span>` : '';
}
function tapAttrs(t, st, label) {
  if (!native) return '';
  return ` data-rem="${esc(remKey(D.trips[t.ti][0], t.ymd, st))}" data-label="${esc(label)}" role="button" tabindex="0"`;
}
function tripRow(t, f, now) {
  const label = `${ST[f][0]} train, P${t.platCode || '?'}, departs ${hm(t.dep)}`;
  return `<div class="trip"${tapAttrs(t, station(), label)}>
        <div class="time${t.cancel ? ' gone' : ''}">${hm(t.dep)}</div>
        <div><span class="plat">P${esc(t.platCode || '?')}</span> to ${esc(D.heads[t.dest])}<br>
          <span class="small">Arrives ${esc(ST[f][0])}</span> <b>${hm(t.arrTo)}</b> <span class="small">· ${Math.round((t.arrTo - t.dep) / 60e3)} min ride</span><br>${status(t)}${remTag(D.trips[t.ti][0], t.ymd, station())}</div>
        <div class="mins">${minsTxt(t.dep, now)}</div></div>`;
}
function xferRow(j, f, now) {
  const c = j.leg2, wait = Math.round((c.dep - j.arrVia) / 60e3);
  const label = `${ST[f][0]} trip (change at ${ST[j.via][0]}), P${j.platCode || '?'}, departs ${hm(j.dep)}`;
  return `<div class="trip xfer"${tapAttrs(j, station(), label)}>
      <div class="time${j.cancel ? ' gone' : ''}">${hm(j.dep)}</div>
      <div><span class="plat">P${esc(j.platCode || '?')}</span> to ${esc(D.heads[j.dest])}<br>
        <span class="small">Get off at ${esc(ST[j.via][0])}</span> <b>${hm(j.arrVia)}</b><br>${status(j)}${remTag(D.trips[j.ti][0], j.ymd, station())}
        <div class="change">Change at ${esc(ST[j.via][0])} · ${wait} min wait</div>
        <b>${hm(c.dep)}</b> <span class="plat">P${esc(c.platCode || '?')}</span> to ${esc(D.heads[c.dest])}<br>
        <span class="small">Arrives ${esc(ST[f][0])}</span> <b>${hm(j.arrTo)}</b> <span class="small">· ${Math.round((j.arrTo - j.dep) / 60e3)} min total</span><br>${status(c)}</div>
      <div class="mins">${minsTxt(j.dep, now)}</div></div>`;
}

// ---- Get me home by ----
let home = load('home', 'Burpengary'), homeBy = load('homeBy', '18:00');
function homeDeadline(now) {
  const [h, m] = homeBy.split(':').map(Number), b = C.bris(now);
  const y = Math.floor(b.ymd / 10000), mo = Math.floor(b.ymd / 100) % 100, d = b.ymd % 100;
  let t = Date.UTC(y, mo - 1, d, h, m) - 10 * 3600e3;
  if (t < now) t += 24 * 3600e3; // time already passed today: plan for tomorrow
  return t;
}
function renderHome(now, s) {
  $('homeBtn').textContent = home + ' ▾';
  if (!$('homeBy').value) $('homeBy').value = homeBy;
  const h = byName(home), out = $('homeOut');
  if (h < 0) { out.innerHTML = ''; return; }
  if (h === s) { out.innerHTML = '<div class="empty">You\'re already there.</div>'; return; }
  const dl = homeDeadline(now), r = C.arriveBy(s, h, dl, now, 2);
  const tom = C.bris(dl).ymd !== C.bris(now).ymd ? ' tomorrow' : '';
  if (r.direct.length) out.innerHTML = `<div class="leave">Leave ${esc(ST[s][0])} by <b>${hm(r.direct[0].dep)}</b>${tom}</div>` + r.direct.map(t => tripRow(t, h, now)).join('');
  else if (r.transfer.length) out.innerHTML = `<div class="leave">Leave ${esc(ST[s][0])} by <b>${hm(r.transfer[0].dep)}</b>${tom} (one change)</div>` + r.transfer.map(j => xferRow(j, h, now)).join('');
  else out.innerHTML = `<div class="empty">No train gets you to ${esc(home)} by ${esc(homeBy)}${tom}.</div>`;
}
$('homeBtn').addEventListener('click', () => openPicker('home'));
$('homeBy').addEventListener('change', e => { if (e.target.value) { homeBy = e.target.value; save('homeBy', homeBy); render(); } });

// ---- More trains (next 2 hours) ----
let moreTo = null;
function renderMore() {
  if (moreTo == null) return;
  const now = Date.now(), s = station(), f = moreTo;
  $('moreTitle').textContent = `${ST[s][0]} to ${ST[f][0]}, next 2 hours`;
  const ts = C.tripsTo(s, f, now, Infinity, 120);
  let html = ts.map(t => tripRow(t, f, now)).join('');
  if (!ts.length) {
    const tr = C.transfers(s, f, now, Infinity, 120);
    html = tr.length ? '<div class="small">No direct trains, so these need a change.</div>' + tr.map(j => xferRow(j, f, now)).join('')
      : '<div class="empty">No trains in the next 2 hours.</div>';
  }
  $('moreList').innerHTML = html;
}
function openMore(f) { moreTo = f; renderMore(); $('more').classList.add('open'); $('more').scrollTop = 0; }
function closeMore() { moreTo = null; $('more').classList.remove('open'); }
$('favs').addEventListener('click', e => { const h = e.target.closest('[data-more]'); if (h) openMore(+h.dataset.more); });
$('moreClose').addEventListener('click', closeMore);

// ---- Reminders ----
// Each reminder: {key, id, label, mins, dep}. key = tripId|serviceDate|station
let reminders = load('reminders', null);
if (!reminders) { const old = load('reminder', null); reminders = old ? [{ ...old, id: remId(old.key) }] : []; save('reminders', reminders); }
let remMins = load('remMins', 10);
function remId(key) { let h = 7; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return (h & 0x7fffffff) || 1; }
const findRem = key => reminders.find(r => r.key === key);
function schedule(r, note) {
  const at = r.dep - r.mins * 60e3;
  if (at <= Date.now()) native.showNow(r.id, 'Train leaving soon', `${r.label}. ${minsTxt(r.dep, Date.now())} to go.`);
  else native.setReminder(r.id, at, `Train in ${r.mins} min`, `${r.label}.${note || ''}`);
}
function setReminder(key, label, mins) {
  const [tripId, ymd, st] = key.split('|');
  const info = C.tripInfo(tripId, +ymd, +st);
  if (!info) return;
  reminders = reminders.filter(r => r.key !== key);
  const r = { key, id: remId(key), label, mins, dep: info.dep };
  reminders.push(r); save('reminders', reminders);
  schedule(r);
  closeSheet(); render();
}
function removeReminder(key) {
  const r = findRem(key); if (!r) return;
  if (native) native.cancelReminder(r.id);
  reminders = reminders.filter(x => x.key !== key); save('reminders', reminders);
  closeSheet(); render();
}
// While the app is open, move reminders if a train's live time changes; drop ones that have gone.
function checkReminders(now) {
  let changed = false;
  reminders = reminders.filter(r => {
    const [tripId, ymd, st] = r.key.split('|');
    const info = C.tripInfo(tripId, +ymd, +st);
    if (!info || info.dep < now - 60e3) { changed = true; return false; }
    if (Math.abs(info.dep - r.dep) >= 60e3) {
      r.dep = info.dep; changed = true;
      if (native && r.dep - r.mins * 60e3 > now) schedule(r, ` Now departs ${hm(info.dep)}.`);
    }
    return true;
  });
  if (changed) save('reminders', reminders);
  $('remBtn').classList.toggle('on', reminders.length > 0);
  $('remCount').textContent = reminders.length || '';
  $('remBtn').setAttribute('aria-label', `Reminders (${reminders.length})`);
  $('remBtn').style.display = native ? '' : 'none';
  if ($('rems').classList.contains('open')) renderRems();
}
function notifyStatus() { try { return JSON.parse(native.status()); } catch (e) { return null; } }
function renderRems() {
  const st = notifyStatus();
  let warn = '';
  if (st && !st.notify) warn += `<div class="warn">Notifications are turned off for this app, so reminders can't show. <button id="openNotif">Turn on notifications</button></div>`;
  if (st && st.notify && !st.exact) warn += `<div class="warn">Exact alarms are off, so reminders may arrive a few minutes late. <button id="openAlarm">Allow exact alarms</button></div>`;
  const list = reminders.slice().sort((a, b) => a.dep - b.dep).map(r => `<div class="remrow">
      <div><b>${hm(r.dep - r.mins * 60e3)}</b> reminder, ${r.mins} min before<br><span class="small">${esc(r.label)}</span></div>
      <button data-del="${esc(r.key)}">Remove</button></div>`).join('');
  $('remList').innerHTML = warn + (list || '<div class="empty">No reminders set. Tap any train to add one.</div>');
  if ($('openNotif')) $('openNotif').onclick = () => native.openSettings('notify');
  if ($('openAlarm')) $('openAlarm').onclick = () => native.openSettings('alarm');
}
$('remBtn').addEventListener('click', () => { renderRems(); $('rems').classList.add('open'); });
$('remsClose').addEventListener('click', () => $('rems').classList.remove('open'));
$('remList').addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (d) { removeReminder(d.dataset.del); renderRems(); } });

let sheetKey = null;
function openSheet(key, label) {
  sheetKey = key; $('sheetTitle').textContent = label;
  const r = findRem(key);
  // Only offer reminder times that are still ahead of the train leaving.
  const [tripId, ymd, st] = key.split('|'), info = C.tripInfo(tripId, +ymd, +st);
  const left = info ? (info.dep - Date.now()) / 60e3 : 0;
  let want = r ? r.mins : remMins, best = null;
  for (const o of $('remMins').options) { o.disabled = o.hidden = +o.value >= left; if (!o.disabled && (best == null || +o.value <= want)) best = +o.value; }
  const ok = best != null;
  $('remMins').value = ok ? String(best) : '';
  $('remMins').closest('label').style.display = ok ? '' : 'none';
  $('sheetSet').style.display = ok ? '' : 'none';
  $('sheetMsg').textContent = ok ? '' : 'This train leaves too soon for a reminder.';
  $('sheetCancel').style.display = r ? '' : 'none';
  $('sheetSet').textContent = r ? 'Update reminder' : 'Set reminder';
  $('sheet').classList.add('open');
  native.askNotify();
}
function closeSheet() { $('sheet').classList.remove('open'); }
document.addEventListener('click', e => {
  const r = e.target.closest('[data-rem]');
  if (r) openSheet(r.dataset.rem, r.dataset.label);
});
$('remMins').addEventListener('change', e => { remMins = +e.target.value; save('remMins', remMins); });
$('sheetSet').addEventListener('click', () => setReminder(sheetKey, $('sheetTitle').textContent, +$('remMins').value || remMins));
$('sheetCancel').addEventListener('click', () => removeReminder(sheetKey));
$('sheetClose').addEventListener('click', closeSheet);

// ---- Updates ----
let upd = null;
window.onUpdateInfo = txt => {
  try { upd = JSON.parse(txt); } catch (e) { return; }
  const b = $('updBanner');
  if (!native.versionCode || !(upd.versionCode > native.versionCode())) { b.style.display = 'none'; return; }
  b.style.display = '';
  b.innerHTML = `<b>Version ${esc(upd.versionName)} is ready.</b> ${esc(upd.notes || '')}<br><button class="primary" id="updGo">Update now</button> <span class="small" id="updMsg"></span>`;
  $('updGo').onclick = () => { $('updMsg').textContent = 'Starting…'; native.installUpdate(upd.file || 'NextTrain.apk'); };
};
window.onUpdateProgress = msg => { const m = $('updMsg'); if (m) m.textContent = msg; };
function checkUpdate() { if (native && native.checkUpdate) native.checkUpdate(); }

// ---- On a train? ----
let fixes = [], onTrain = null, onTrainSeen = 0;
let dismissed = load('dismissed', {});
window.onMove = (lat, lon, speed, acc, t) => {
  if (acc > 150) return;
  fixes.push({ lat, lon, t, speed });
  fixes = fixes.filter(f => f.t > t - 180e3);
  // Compare with a fix 20 to 90 seconds old.
  const old = fixes.filter(f => f.t <= t - 20e3 && f.t >= t - 90e3)[0];
  if (old) {
    const v = C.dist(old.lat, old.lon, lat, lon) / ((t - old.t) / 1e3);
    if (v > 7 || speed > 7) {   // faster than ~25 km/h
      const m = C.matchTrain([old, { lat, lon, t }], Date.now());
      if (m) { onTrain = m; onTrainSeen = t; }
    }
  }
  renderOnTrain();
};
function renderOnTrain() {
  const box = $('onTrain'), now = Date.now();
  // Keep showing through station stops; drop after 4 min without a match or once the trip ends.
  if (onTrain && (now - onTrainSeen > 4 * 60e3 || onTrain.ahead[onTrain.ahead.length - 1].arr < now - 60e3)) onTrain = null;
  const key = onTrain && onTrain.tripId + '|' + onTrain.ymd;
  if (!onTrain || dismissed[key]) { box.style.display = 'none'; return; }
  const ahead = onTrain.ahead.filter(a => a.arr >= now - 30e3);
  if (!ahead.length) { box.style.display = 'none'; return; }
  const favsAhead = ahead.filter(a => favs.includes(ST[a.station][0]));
  const last = ahead[ahead.length - 1];
  const rows = (favsAhead.length ? favsAhead : [last]).map(a => `<div class="otRow"><div><b>${esc(ST[a.station][0])}</b> <span class="small">P${esc(a.platCode || '?')}</span></div>
      <div class="otT"><b>${minsTxt(a.arr, now)}</b> <span class="small">· ${hm(a.arr)}</span></div></div>`).join('');
  box.style.display = '';
  box.innerHTML = `<button id="otX" aria-label="Hide">✕</button>
    <div class="small">Looks like you're on the</div>
    <div class="otHead">${esc(D.heads[onTrain.dest])} train</div>
    <div class="small">Next stop ${esc(ST[ahead[0].station][0])} ${hm(ahead[0].arr)}${ahead[0].live ? ' · ' + status(ahead[0]).replace(/<[^>]+>/g, '') : ''}</div>
    ${favsAhead.length ? '' : '<div class="small" style="margin-top:6px">None of your stations are on this train. It ends at:</div>'}
    ${rows}`;
  $('otX').onclick = () => {
    dismissed[key] = Date.now();
    for (const k in dismissed) if (dismissed[k] < Date.now() - 86400e3) delete dismissed[k];
    save('dismissed', dismissed); renderOnTrain();
  };
}

// ---- Location ----
window.onLocation = (lat, lon, acc) => {
  myPos = [lat, lon];
  const n = C.nearest(lat, lon)[0];
  current = ST[n.i][0]; fromGps = true; gpsDist = n.d; save('current', current);
  render();
  if ($('picker').classList.contains('open')) renderList();
};
window.onLocationError = msg => {
  $('where').textContent = msg || 'Could not get your location. Choose a station instead.';
};
function locate() {
  $('where').textContent = 'Finding your location…';
  if (native) return native.getLocation();
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition(
    p => window.onLocation(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
    () => window.onLocationError(), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  else window.onLocationError();
}

// ---- Live delays ----
window.onRealtime = b64 => {
  try {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const rt = C.parseTripUpdates(u);
    C.setRealtime(rt); rtOk = true; rtAt = rt.at || Date.now();
  } catch (e) { rtOk = false; }
  render();
};
window.onRealtimeError = () => { rtOk = false; render(); };
function refreshRT() { if (native && !document.hidden) native.fetchRealtime(); }

// ---- Station picker (choose station, or choose home) ----
let pickMode = 'current', pickOrder = [];
function sortPicker() {
  const fv = i => favs.includes(ST[i][0]) ? 0 : 1, dd = i => myPos ? C.dist(myPos[0], myPos[1], ST[i][1], ST[i][2]) : 0;
  pickOrder = ST.map((x, i) => i).sort((a, b) => fv(a) - fv(b) || (myPos ? dd(a) - dd(b) : ST[a][0].localeCompare(ST[b][0])));
}
function renderList() {
  const q = $('q').value.trim().toLowerCase();
  const items = q ? pickOrder.filter(i => ST[i][0].toLowerCase().includes(q)) : pickOrder;
  const sel = pickMode === 'home' ? home : current;
  $('list').innerHTML = items.map(i => {
    const nm = ST[i][0], on = favs.includes(nm);
    const d = myPos ? C.dist(myPos[0], myPos[1], ST[i][1], ST[i][2]) : null;
    return `<div class="st${nm === sel ? ' sel' : ''}"><div class="nm" data-go="${esc(nm)}">${esc(nm)}${d != null ? ` <span class="small">${(d / 1000).toFixed(1)} km</span>` : ''}</div>
      <button class="star${on ? ' on' : ''}" data-star="${esc(nm)}" aria-label="${on ? 'Remove from' : 'Add to'} Your stations">${on ? '★' : '☆'}</button></div>`;
  }).join('');
}
function openPicker(mode) {
  pickMode = mode; $('q').value = ''; sortPicker(); renderList();
  $('pickTitle').textContent = mode === 'home' ? 'Choose your home station.' : 'Tap a name to see its trains.';
  $('picker').classList.add('open'); $('list').scrollTop = 0;
}
$('list').addEventListener('click', e => {
  const go = e.target.closest('[data-go]'), st = e.target.closest('[data-star]');
  if (st) {
    const n = st.dataset.star;
    favs = favs.includes(n) ? favs.filter(x => x !== n) : favs.concat(n);
    save('favs', favs); renderList(); render();   // order stays put until the list is opened again
  } else if (go) {
    if (pickMode === 'home') { home = go.dataset.go; save('home', home); }
    else { current = go.dataset.go; fromGps = false; save('current', current); }
    $('picker').classList.remove('open'); render();
  }
});
$('q').addEventListener('input', renderList);
$('pickBtn').addEventListener('click', () => openPicker('current'));
$('closePick').addEventListener('click', () => $('picker').classList.remove('open'));
$('locBtn').addEventListener('click', locate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { locate(); refreshRT(); render(); checkUpdate(); } });
window.onBack = () => {
  for (const id of ['sheet', 'picker', 'more', 'rems']) if ($(id).classList.contains('open')) { $(id).classList.remove('open'); if (id === 'more') moreTo = null; return true; }
  return false;
};

render();
locate();
refreshRT();
checkUpdate();
setInterval(render, 15000);
setInterval(refreshRT, 30000);
}
