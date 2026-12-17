// Timetable logic. Pure functions, no DOM. Works in the app and in Node for tests.
(function (root) {
  const D = root.DATA;
  const ST = D.stations, PL = D.plats, PATS = D.pats, TMS = D.tms, TR = D.trips;

  // Index: for each station, list of [tripIdx, stopIdx] where the train stops there.
  const byStation = ST.map(() => []);
  TR.forEach((t, ti) => {
    const pat = PATS[t[3]];
    for (let k = 0; k < pat.length; k++) byStation[PL[pat[k]][0]].push(ti, k);
  });
  const stopIdToPlat = {};
  PL.forEach((p, i) => (stopIdToPlat[p[2]] = i));

  // Brisbane is UTC+10 all year (no daylight saving).
  function bris(ms) {
    const d = new Date(ms + 10 * 3600e3);
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
    return { ymd: y * 10000 + m * 100 + day, min: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 };
  }
  function ymdShift(ymd, days) {
    const y = Math.floor(ymd / 10000), m = Math.floor(ymd / 100) % 100, d = ymd % 100;
    const t = new Date(Date.UTC(y, m - 1, d + days));
    return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
  }
  function services(ymd) {
    return new Set(D.dates[String(ymd)] || []);
  }
  // Unix ms of midnight Brisbane for a service date
  function midnight(ymd) {
    const y = Math.floor(ymd / 10000), m = Math.floor(ymd / 100) % 100, d = ymd % 100;
    return Date.UTC(y, m - 1, d) - 10 * 3600e3;
  }

  function dist(aLat, aLon, bLat, bLon) {
    const r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
    return Math.sqrt(x * x + y * y) * 6371e3;
  }
  function nearest(lat, lon) {
    return ST.map((s, i) => ({ i, d: dist(lat, lon, s[1], s[2]) })).sort((a, b) => a.d - b.d);
  }

  // Realtime: map tripId -> {cancel, ups:[{station, plat, arr, dep}]} with times in unix ms
  let RT = { trips: {}, at: 0 };
  function setRealtime(rt) { RT = rt; }

  // Scheduled + live time (ms) at stop k of a trip run on service date ymd
  function stopInfo(ti, k, ymd) {
    const t = TR[ti], pat = PATS[t[3]], off = TMS[t[4]];
    const base = midnight(ymd) + t[5] * 60e3;
    const sArr = base + off[2 * k] * 60e3, sDep = base + off[2 * k + 1] * 60e3;
    let plat = pat[k], arr = sArr, dep = sDep, live = false, cancel = false, delay = 0, late = false;
    let u = RT.trips[t[0]];
    if (u && u.ups.some(x => (x.dep || x.arr) && Math.abs((x.dep || x.arr) - (base + off[2 * (x.k ?? 0) + 1] * 60e3)) > 6 * 3600e3)) u = null;
    if (u) {
      cancel = !!u.cancel;
      const st = PL[pat[k]][0];
      // find exact update at this station, else latest earlier update to carry its delay
      let exact = null, prior = null;
      for (const x of u.ups) if (x.k === k) { exact = x; break; }
      if (!exact) {
        for (const x of u.ups) if (x.k != null && x.k < k && (!prior || x.k > prior.k)) prior = x;
      }
      const src = exact || prior;
      if (src) {
        live = true;
        if (exact && exact.plat != null && PL[exact.plat][0] === st) plat = exact.plat;
        if (exact && exact.arr) arr = exact.arr; else if (src.arrDelay != null) arr = sArr + src.arrDelay * 1e3; else if (src.depDelay != null) arr = sArr + src.depDelay * 1e3;
        if (exact && exact.dep) dep = exact.dep; else if (src.depDelay != null) dep = sDep + src.depDelay * 1e3; else if (src.arrDelay != null) dep = sDep + src.arrDelay * 1e3;
        if (exact && exact.skip) cancel = true;
        delay = Math.round((dep - sDep) / 60e3);
        if (delay > 60) { cancel = true; late = true; }
      }
    }
    return { plat, platCode: PL[plat][1], arr, dep, sArr, sDep, live, cancel, delay, late };
  }

  // Candidate trips through a station, from yesterday's late services and today's.
  function* runsAt(station, nowMs) {
    const today = bris(nowMs).ymd;
    const list = byStation[station];
    for (const ymd of [ymdShift(today, -1), today, ymdShift(today, 1)]) {
      const sv = services(ymd);
      if (!sv.size) continue;
      for (let n = 0; n < list.length; n += 2) {
        const ti = list[n], k = list[n + 1];
        if (sv.has(TR[ti][2])) yield { ti, k, ymd };
      }
    }
  }

  // Next departures from a station, split north/south by where the train ends up.
  function departures(station, nowMs, perDir = 3, horizonMin = 240) {
    const out = [], lat = ST[station][1];
    for (const r of runsAt(station, nowMs)) {
      const pat = PATS[TR[r.ti][3]];
      if (r.k === pat.length - 1) continue; // terminates here
      const a = stopInfo(r.ti, r.k, r.ymd);
      if (a.dep < nowMs - 30e3 || a.sDep > nowMs + horizonMin * 60e3 || a.sDep < nowMs - 3 * 3600e3) continue;
      const last = PL[pat[pat.length - 1]][0];
      const first = PL[pat[0]][0];
      // Short hops into the city (e.g. ending at Roma Street) go by the train's overall direction.
      const near = dist(lat, ST[station][2], ST[last][1], ST[last][2]) < 3000;
      const north = near ? ST[last][1] > ST[first][1] : ST[last][1] > lat;
      out.push({ ...r, ...a, dest: TR[r.ti][6], north, route: D.routes[TR[r.ti][1]] });
    }
    out.sort((a, b) => a.dep - b.dep);
    return { north: out.filter(x => x.north).slice(0, perDir), south: out.filter(x => !x.north).slice(0, perDir) };
  }

  // Next n direct trains from station `from` that stop at station `to`.
  function tripsTo(from, to, nowMs, n = 2, horizonMin = 24 * 60) {
    const res = [];
    for (const r of runsAt(from, nowMs)) {
      const pat = PATS[TR[r.ti][3]];
      let j = -1;
      for (let q = r.k + 1; q < pat.length; q++) if (PL[pat[q]][0] === to) { j = q; break; }
      if (j < 0) continue;
      const a = stopInfo(r.ti, r.k, r.ymd);
      if (a.dep < nowMs - 30e3 || a.sDep > nowMs + horizonMin * 60e3 || a.sDep < nowMs - 3 * 3600e3) continue;
      if (a.cancel) continue; // favourites only list trains you can catch
      const b = stopInfo(r.ti, j, r.ymd);
      res.push({ ...r, ...a, arrTo: b.arr, sArrTo: b.sArr, dest: TR[r.ti][6], route: D.routes[TR[r.ti][1]] });
    }
    res.sort((a, b) => a.dep - b.dep);
    // drop duplicates of same physical trip (shouldn't happen) and keep n
    return res.slice(0, n);
  }

  // ---- Minimal protobuf reader for GTFS-realtime TripUpdates ----
  function reader(buf, pos = 0, end = buf.length) {
    return {
      pos, end,
      more() { return this.pos < this.end; },
      varint() {
        let r = 0n, s = 0n, b;
        do { b = buf[this.pos++]; r |= BigInt(b & 127) << s; s += 7n; } while (b & 128);
        return r;
      },
      skip(wt) {
        if (wt === 0) this.varint();
        else if (wt === 1) this.pos += 8;
        else if (wt === 2) { const l = Number(this.varint()); this.pos += l; }
        else if (wt === 5) this.pos += 4;
        else throw new Error('bad wire type ' + wt);
      },
      sub() { const l = Number(this.varint()); const r = reader(buf, this.pos, this.pos + l); this.pos += l; return r; },
      str() { const l = Number(this.varint()); const s = new TextDecoder().decode(buf.subarray(this.pos, this.pos + l)); this.pos += l; return s; },
    };
  }
  const i32 = v => Number(BigInt.asIntN(32, v));
  const i64 = v => Number(BigInt.asIntN(64, v));
  function fields(r, fn) { while (r.more()) { const tag = Number(r.varint()); fn(tag >> 3, tag & 7, r); } }
  function stEvent(r) { const e = {}; fields(r, (f, w, r) => { if (f === 1 && w === 0) e.delay = i32(r.varint()); else if (f === 2 && w === 0) e.time = i64(r.varint()); else r.skip(w); }); return e; }

  function parseTripUpdates(buf) {
    const trips = {};
    let ts = 0;
    fields(reader(buf), (f, w, r) => {
      if (f === 1 && w === 2) { fields(r.sub(), (f, w, r) => { if (f === 3 && w === 0) ts = i64(r.varint()); else r.skip(w); }); return; }
      if (f !== 2 || w !== 2) return r.skip(w);
      fields(r.sub(), (f, w, r) => { // FeedEntity
        if (f !== 3 || w !== 2) return r.skip(w);
        let tripId = null, cancel = false; const ups = [];
        fields(r.sub(), (f, w, r) => { // TripUpdate
          if (f === 1 && w === 2) fields(r.sub(), (f, w, r) => {
            if (f === 1 && w === 2) tripId = r.str();
            else if (f === 4 && w === 0) cancel = Number(r.varint()) === 3;
            else r.skip(w);
          });
          else if (f === 2 && w === 2) {
            const u = {};
            fields(r.sub(), (f, w, r) => {
              if (f === 1 && w === 0) u.seq = Number(r.varint());
              else if (f === 2 && w === 2) u.a = stEvent(r.sub());
              else if (f === 3 && w === 2) u.d = stEvent(r.sub());
              else if (f === 4 && w === 2) u.stopId = r.str();
              else if (f === 5 && w === 0) u.rel = Number(r.varint());
              else r.skip(w);
            });
            ups.push(u);
          } else r.skip(w);
        });
        if (tripId) trips[tripId] = { cancel, raw: ups };
      });
    });
    // Resolve each update to a position in the trip's stop pattern.
    const tripIdx = indexTrips();
    const out = {};
    for (const id in trips) {
      const ti = tripIdx[id];
      if (ti == null) continue;
      const pat = PATS[TR[ti][3]];
      const ups = trips[id].raw.map(u => {
        const plat = u.stopId != null ? stopIdToPlat[u.stopId] : undefined;
        const station = plat != null ? PL[plat][0] : null;
        let k = null;
        if (station != null) { for (let q = 0; q < pat.length; q++) if (PL[pat[q]][0] === station) { k = q; break; } }
        if (k == null && u.seq != null && u.seq >= 1 && u.seq <= pat.length) k = u.seq - 1;
        return {
          k, station, plat, skip: u.rel === 1,
          arr: u.a && u.a.time ? u.a.time * 1e3 : 0, dep: u.d && u.d.time ? u.d.time * 1e3 : 0,
          arrDelay: u.a && u.a.delay != null ? u.a.delay : null, depDelay: u.d && u.d.delay != null ? u.d.delay : null,
        };
      });
      out[id] = { cancel: trips[id].cancel, ups };
    }
    return { trips: out, at: ts * 1e3 };
  }
  let _ti = null;
  function indexTrips() { if (!_ti) { _ti = {}; TR.forEach((t, i) => (_ti[t[0]] = i)); } return _ti; }


  // ---- Journeys with one change ----
  const MIN_CHANGE = 2 * 60e3, MAX_WAIT = 60 * 60e3;
  // Journeys that need one change. On each first train, change at the first station along
  // its route where a train to `to` can be caught (2 to 60 min later).
  function transfers(from, to, nowMs, n = 2, horizonMin = 180, deadlineMs = Infinity) {
    const cache = {};
    const conns = x => cache[x] || (cache[x] = tripsTo(x, to, nowMs, Infinity, horizonMin + 120));
    const out = [];
    for (const r of runsAt(from, nowMs)) {
      const pat = PATS[TR[r.ti][3]];
      if (r.k === pat.length - 1) continue;
      const a = stopInfo(r.ti, r.k, r.ymd);
      if (a.cancel || a.dep < nowMs - 30e3 || a.sDep > nowMs + horizonMin * 60e3 || a.sDep < nowMs - 3 * 3600e3) continue;
      for (let q = r.k + 1; q < pat.length; q++) {
        const x = PL[pat[q]][0];
        if (x === to || x === from) break;
        const b = stopInfo(r.ti, q, r.ymd);
        const c = conns(x).find(c => c.ti !== r.ti && c.dep >= b.arr + MIN_CHANGE && c.dep <= b.arr + MAX_WAIT);
        if (c) {
          if (c.arrTo <= deadlineMs)
            out.push({ ...r, ...a, dest: TR[r.ti][6], route: D.routes[TR[r.ti][1]], via: x, arrVia: b.arr, viaPlatCode: b.platCode, leg2: c, arrTo: c.arrTo });
          break;
        }
      }
    }
    // One option per connecting train: keep the latest first train that still makes it.
    const best = {};
    for (const j of out) { const key = j.leg2.ti + '/' + j.leg2.ymd; if (!best[key] || j.dep > best[key].dep) best[key] = j; }
    return Object.values(best).sort((a, b) => a.arrTo - b.arrTo || b.dep - a.dep).slice(0, n);
  }

  // Latest ways to reach `to` by `deadlineMs`. Direct trains if any, else one change.
  function arriveBy(from, to, deadlineMs, nowMs, n = 2) {
    const horizon = Math.max(0, (deadlineMs - nowMs) / 60e3);
    const direct = tripsTo(from, to, nowMs, Infinity, horizon).filter(t => !t.cancel && t.arrTo <= deadlineMs);
    if (direct.length) return { direct: direct.slice(-n).reverse(), transfer: [] };
    const tr = transfers(from, to, nowMs, Infinity, horizon, deadlineMs).sort((a, b) => b.dep - a.dep);
    return { direct: [], transfer: tr.slice(0, n) };
  }
  function tripInfo(tripId, ymd, station) {
    const ti = indexTrips()[tripId]; if (ti == null) return null;
    const pat = PATS[TR[ti][3]];
    for (let k = 0; k < pat.length; k++) if (PL[pat[k]][0] === station) return stopInfo(ti, k, ymd);
    return null;
  }

  // ---- Which train am I on? ----
  // Track segments between consecutive stops, built once.
  let SEGS = null;
  function segs() {
    if (SEGS) return SEGS;
    const seen = {}; SEGS = [];
    for (const pat of PATS) for (let k = 0; k + 1 < pat.length; k++) {
      const a = PL[pat[k]][0], b = PL[pat[k + 1]][0], key = a + '>' + b;
      if (!seen[key]) { seen[key] = 1; SEGS.push([a, b]); }
    }
    return SEGS;
  }
  // Position of point p relative to segment a->b: distance (m) and fraction along it.
  function onSeg(lat, lon, a, b) {
    const r = Math.PI / 180, cl = Math.cos(lat * r) * 6371e3 * r, la = 6371e3 * r;
    const ax = (ST[a][2] - lon) * cl, ay = (ST[a][1] - lat) * la, bx = (ST[b][2] - lon) * cl, by = (ST[b][1] - lat) * la;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    let f = -(ax * dx + ay * dy) / L2; f = Math.max(0, Math.min(1, f));
    const px = ax + f * dx, py = ay + f * dy;
    return { d: Math.sqrt(px * px + py * py), f };
  }
  // fixes: recent [{lat, lon, t}] oldest first, spanning at least ~100 m of movement.
  // Returns the best matching train, or null.
  function matchTrain(fixes, nowMs) {
    if (fixes.length < 2) return null;
    const p = fixes[fixes.length - 1], q = fixes[0];
    const moved = dist(q.lat, q.lon, p.lat, p.lon);
    if (moved < 80) return null;
    const near = segs().map(([a, b]) => ({ a, b, ...onSeg(p.lat, p.lon, a, b) })).filter(x => x.d < 500);
    let best = null;
    for (const sg of near) {
      // Direction: must be heading from a toward b.
      if (onSeg(q.lat, q.lon, sg.a, sg.b).f > sg.f + 0.02 && sg.f > 0 && sg.f < 1) continue;
      if (dist(p.lat, p.lon, ST[sg.b][1], ST[sg.b][2]) > dist(q.lat, q.lon, ST[sg.b][1], ST[sg.b][2]) + 20) continue;
      for (const r of runsAt(sg.a, nowMs)) {
        const pat = PATS[TR[r.ti][3]];
        if (r.k + 1 >= pat.length || PL[pat[r.k + 1]][0] !== sg.b) continue;
        const A = stopInfo(r.ti, r.k, r.ymd), B = stopInfo(r.ti, r.k + 1, r.ymd);
        if (A.cancel) continue;
        if (nowMs < A.dep - 3 * 60e3 || nowMs > B.arr + 3 * 60e3) continue;
        const span = Math.max(B.arr - A.dep, 60e3);
        const expect = Math.max(0, Math.min(1, (nowMs - A.dep) / span));
        const score = sg.d / 100 + Math.abs(expect - sg.f) * 4 + Math.max(0, A.dep - nowMs, nowMs - B.arr) / 60e3;
        if (!best || score < best.score) best = { score, ti: r.ti, ymd: r.ymd, k: r.k + 1, seg: sg };
      }
    }
    if (!best || best.score > 6) return null;
    const t = TR[best.ti], pat = PATS[t[3]];
    const ahead = [];
    for (let q2 = best.k; q2 < pat.length; q2++) ahead.push({ station: PL[pat[q2]][0], ...stopInfo(best.ti, q2, best.ymd) });
    return { tripId: t[0], ymd: best.ymd, dest: t[6], route: D.routes[t[1]], startDep: stopInfo(best.ti, 0, best.ymd).dep, ahead, score: best.score };
  }

  root.Core = { D, matchTrain, nearest, departures, tripsTo, transfers, arriveBy, tripInfo, setRealtime, parseTripUpdates, bris, dist };
})(typeof window !== 'undefined' ? window : globalThis);
