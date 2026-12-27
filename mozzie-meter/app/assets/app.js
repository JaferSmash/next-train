// Draws the answer. All the working out is in Model.java, so the widget and the app always agree.
(function () {
  const $ = id => document.getElementById(id), NV = window.Native, ANS = ['No', 'Maybe', 'Yes'];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ans = l => l < 0 ? '–' : ANS[l];
  let S = {}, locating = false, note = '';

  function draw() {
    const p = S.place, r = S.result;
    $('pName').textContent = p ? p.name : 'Choose a location';
    $('pSub').textContent = !p ? 'Tap to search or use GPS' : (p.gps ? 'Your location. ' : '') + (S.loading ? 'Updating…' : r ? 'Updated ' + r.updated : '');
    const m = note || S.error || (S.loading && !r ? 'Getting rain, tides and the forecast. The first time takes a little longer.' : '');
    $('msg').textContent = m; $('msg').hidden = !m;
    $('main').hidden = !r; if (!r) return;
    const w = r.main;
    $('hero').className = 'l' + w.level; $('when').textContent = w.name.charAt(0).toLowerCase() + w.name.slice(1); $('ans').textContent = ans(w.level); $('advice').textContent = w.advice;
    $('rows').innerHTML = r.rows.map(x => `<div class="row"><span class="tag l${x.level}">${ans(x.level)}</span><div><b>${esc(x.name)}</b><span class="small">${esc(x.advice)}</span></div></div>`).join('');
    $('ahead').textContent = r.ahead; $('ahead').hidden = !r.ahead;
    $('bars').innerHTML = r.hours.map(h => `<i class="b${h.level}" style="height:${Math.min(100, Math.max(3, h.risk / 0.7 * 100))}%"></i>`).join('');
    $('bars').setAttribute('aria-label', 'Hour by hour: ' + r.hours.map(h => h.t + ' ' + ans(h.level)).join(', '));
    $('ticks').innerHTML = r.hours.filter((h, i) => i % 4 === 0).map(h => `<span>${h.t}</span>`).join('');
    $('nights').innerHTML = r.nights.map(n => `<div>${n.day}<b class="b${n.level}">${ans(n.level)}</b></div>`).join('');
    $('whyHead').textContent = 'Why: ' + r.whyFor.charAt(0).toLowerCase() + r.whyFor.slice(1);
    const T = ['Few', 'Some', 'Lots'];
    $('why').innerHTML = `<div class="row"><span class="tag l${r.numbers}">${T[r.numbers]}</span><div><b>Mozzies about</b><span class="small">An estimate from the rain, tides and warmth below.</span></div></div>` +
      r.why.map(x => `<div class="row"><span class="tag l${x.level}">${esc(x.tag)}</span><div><b>${esc(x.title)}</b><span class="small">${esc(x.text)}</span></div></div>`).join('');
    $('data').textContent = (r.mapDays ? `Rain here comes from the Bureau's 5 km rainfall map for ${r.mapDays} of the last ${r.rainDays} days.` : 'The Bureau\'s rainfall map didn\'t answer, so rain here is a weather model\'s estimate.') + (r.station ? ` The next few hours are adjusted to the latest reading at ${r.station}.` : '');
  }
  window.onState = t => { S = JSON.parse(t); draw(); };

  // ---- location ----
  const open = () => { $('q').value = ''; $('hits').innerHTML = ''; $('locPage').classList.add('open'); }, close = () => document.querySelectorAll('.page.open').forEach(p => p.classList.remove('open'));
  function gps() { close(); locating = true; note = 'Finding where you are…'; draw(); NV.getLocation(); }
  window.onLocation = (lat, lon, name) => { if (!locating) return; locating = false; note = ''; NV.setPlace(lat, lon, name || lat.toFixed(3) + ', ' + lon.toFixed(3), true); };
  window.onLocationError = t => { locating = false; note = t; draw(); if (S.place) NV.refresh(); };
  $('place').onclick = open; $('useGps').onclick = gps;
  $('refresh').onclick = () => { note = ''; !S.place ? open() : S.place.gps ? gps() : NV.refresh(); };
  let qt = 0, qn = 0, hits = [];
  $('q').oninput = () => {
    clearTimeout(qt); const q = $('q').value.trim(), me = ++qn; if (q.length < 3) { $('hits').innerHTML = ''; return; }
    qt = setTimeout(() => NV.search(me, q), 350);
  };
  window.onSearch = (id, l) => {
    if (id !== qn) return; hits = l || [];
    $('hits').innerHTML = hits.map((x, i) => `<button class="hit" data-i="${i}"><b>${esc(x.name)}</b><span class="small">${esc(x.sub)}</span></button>`).join('') || `<p class="small">${l ? 'No places found. Check the spelling.' : "Couldn't search. Check your internet connection."}</p>`;
  };
  $('hits').onclick = e => { const b = e.target.closest('[data-i]'), h = b && hits[b.dataset.i]; if (!h) return; locating = false; note = ''; close(); NV.setPlace(h.lat, h.lon, h.name, false); };
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open]'); if (o) { $(o.dataset.open).classList.add('open'); $(o.dataset.open).querySelector('.in').scrollTop = 0; }
    if (e.target.closest('[data-close]')) close();
  });
  window.onBack = () => { if (!document.querySelector('.page.open')) return false; close(); return true; };
  $('pin').onclick = () => NV.pin();

  // ---- updates: the same way Rain Check does it, plus a line saying which version this is ----
  let upd = null, act = null;
  const banner = (t, b, f) => { $('updTxt').textContent = t; $('updGo').textContent = b || ''; $('updGo').hidden = !b; act = f; $('upd').hidden = !t; };
  function updates() {
    if (NV.canInstallQuietly() && !NV.canInstall()) return banner('Allow Mozzie Meter to install its own updates. You only need to do this once.', 'Allow', () => NV.allowInstalls());
    if (!upd) return banner('');
    const v = 'Version ' + upd.versionName;
    if (NV.canInstallQuietly() && NV.refused() !== upd.versionCode) { NV.prepareUpdate(upd.file, upd.versionCode); return banner(v + ' will install when you leave the app. ' + (upd.notes || '')); }
    banner(v + ' is ready. ' + (upd.notes || ''), 'Update', () => NV.installUpdate(upd.file));
  }
  window.onUpdateInfo = t => { try { const u = JSON.parse(t); if (u.versionCode > NV.versionCode()) { upd = u; updates(); } } catch (e) { } };
  window.onUpdateProgress = t => { $('updTxt').textContent = t; };
  $('updGo').onclick = () => act && act();

  // ---- start, and refresh when reopened after 30 minutes ----
  let started = 0;
  window.onShow = () => {
    $('pin').hidden = !NV.canPin(); updates();
    if (Date.now() - started < 30 * 60e3) return NV.show();
    started = Date.now(); NV.checkUpdate(); NV.show();
    const first = window.onState; // the saved place arrives with the first state
    window.onState = t => { window.onState = first; first(t); if (!S.place) open(); else S.place.gps ? gps() : NV.refresh(); };
  };
  $('ver').textContent = 'Mozzie Meter ' + NV.versionName();
  draw(); window.onShow();
})();
