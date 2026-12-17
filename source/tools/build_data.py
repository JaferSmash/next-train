import csv, json, sys, collections, datetime, os
d = sys.argv[1]; out = sys.argv[2]
P = lambda f: csv.DictReader(open(os.path.join(d, f), encoding='utf-8-sig'))
routes = {r['route_id']: r for r in P('routes.txt') if r['route_type'] == '2'}
trips = {t['trip_id']: t for t in P('trips.txt') if t['route_id'] in routes}
S = {s['stop_id']: s for s in P('stops.txt')}
st = collections.defaultdict(list)
for r in P('stop_times.txt'):
    if r['trip_id'] in trips:
        st[r['trip_id']].append(r)
def sec(t):
    h, m, s = map(int, t.split(':')); return h*3600+m*60+s
stations, sidx, plats, pidx = [], {}, [], {}
def plat(stop_id):
    if stop_id in pidx: return pidx[stop_id]
    s = S[stop_id]; par = s['parent_station'] or stop_id
    if par not in sidx:
        p = S.get(par, s)
        nm = p['stop_name'].replace(' station', '').strip()
        sidx[par] = len(stations); stations.append([nm, round(float(p['stop_lat']), 6), round(float(p['stop_lon']), 6)])
    pidx[stop_id] = len(plats); plats.append([sidx[par], s['platform_code'] or '', stop_id])
    return pidx[stop_id]
ridx, rlist = {}, []
sv, svl = {}, []
pats, patidx = [], {}
tms, tmidx = [], {}
heads, hidx = [], {}
out_trips = []
for tid, rows in st.items():
    rows.sort(key=lambda r: int(r['stop_sequence']))
    t = trips[tid]; r = routes[t['route_id']]
    if t['route_id'] not in ridx:
        ridx[t['route_id']] = len(rlist); rlist.append([r['route_short_name'], r['route_long_name'], r['route_color']])
    if t['service_id'] not in sv:
        sv[t['service_id']] = len(svl); svl.append(t['service_id'])
    seq = tuple(plat(x['stop_id']) for x in rows)
    if seq not in patidx: patidx[seq] = len(pats); pats.append(list(seq))
    t0 = sec(rows[0]['departure_time'])
    # offsets in minutes: per stop [arr, dep] flattened
    off = []
    for x in rows:
        off += [(sec(x['arrival_time'])-t0)//60, (sec(x['departure_time'])-t0)//60]
    off = tuple(off)
    if off not in tmidx: tmidx[off] = len(tms); tms.append(list(off))
    h = t['trip_headsign'].replace(' station', '')
    if h not in hidx: hidx[h] = len(heads); heads.append(h)
    out_trips.append([tid, ridx[t['route_id']], sv[t['service_id']], patidx[seq], tmidx[off], t0//60, hidx[h]])
# service dates
dates = collections.defaultdict(set)
for c in P('calendar.txt'):
    if c['service_id'] not in sv: continue
    a = datetime.datetime.strptime(c['start_date'], '%Y%m%d').date(); b = datetime.datetime.strptime(c['end_date'], '%Y%m%d').date()
    days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
    while a <= b:
        if c[days[a.weekday()]] == '1': dates[a.strftime('%Y%m%d')].add(sv[c['service_id']])
        a += datetime.timedelta(1)
for c in P('calendar_dates.txt'):
    if c['service_id'] not in sv: continue
    if c['exception_type'] == '1': dates[c['date']].add(sv[c['service_id']])
    else: dates[c['date']].discard(sv[c['service_id']])
fi = next(P('feed_info.txt'))
data = dict(feed=[fi['feed_start_date'], fi['feed_end_date']], built=datetime.date.today().strftime('%Y%m%d'),
            stations=stations, plats=plats, routes=rlist, pats=pats, tms=tms, heads=heads, trips=out_trips,
            dates={k: sorted(v) for k, v in sorted(dates.items())})
json.dump(data, open(out, 'w'), separators=(',', ':'))
print(len(stations), len(plats), len(pats), len(tms), len(out_trips), len(dates), os.path.getsize(out))
