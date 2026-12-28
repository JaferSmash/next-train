package au.dave.mozziemeter;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONObject;

/** Works out how many mosquitoes there are likely to be and how likely they are to bite, hour by hour.
 *  No Android code apart from org.json, so it can be tested on a computer. README.md explains the numbers. */
class Model {
    static final long H = 3600000L, DAY = 24 * H;
    static final int HIGH = 60, SOME_CHANCE = 35; // percent

    /** Everything the model needs. Saved after each download so the widget can redraw without one. */
    static class In {
        double lat, lon; String name = "", tz = ""; long at;
        TreeMap<Long, Double> rain = new TreeMap<>(); // middle of each rain day, mm
        int mapDays;                                  // how many of those came from the Bureau's map
        double warmth;                                // mean temperature lately, °C
        long[] t = {}; double[] temp = {}, rh = {}, wind = {}, wet = {}; // hourly: °C, %, m/s at 10 m, mm in the hour
        long obsAt; double dTemp, dRh, dWind; String station = ""; // how far the nearest station was from the forecast

        JSONObject json() throws Exception {
            JSONObject o = new JSONObject().put("lat", lat).put("lon", lon).put("name", name).put("tz", tz).put("at", at).put("mapDays", mapDays).put("warmth", warmth)
                .put("obsAt", obsAt).put("dTemp", dTemp).put("dRh", dRh).put("dWind", dWind).put("station", station);
            JSONObject r = new JSONObject(); for (Map.Entry<Long, Double> e : rain.entrySet()) r.put("" + e.getKey(), e.getValue());
            JSONArray h = new JSONArray(); for (int i = 0; i < t.length; i++) h.put(new JSONArray().put(t[i]).put(temp[i]).put(rh[i]).put(wind[i]).put(wet[i]));
            return o.put("rain", r).put("hours", h);
        }
        static In of(JSONObject o) throws Exception {
            In n = new In(); n.lat = o.getDouble("lat"); n.lon = o.getDouble("lon"); n.name = o.getString("name"); n.tz = o.getString("tz"); n.at = o.getLong("at"); n.mapDays = o.getInt("mapDays");
            n.warmth = o.getDouble("warmth"); n.obsAt = o.getLong("obsAt"); n.dTemp = o.getDouble("dTemp"); n.dRh = o.getDouble("dRh"); n.dWind = o.getDouble("dWind"); n.station = o.getString("station");
            JSONObject r = o.getJSONObject("rain"); for (java.util.Iterator<String> i = r.keys(); i.hasNext();) { String k = i.next(); n.rain.put(Long.parseLong(k), r.getDouble(k)); }
            JSONArray h = o.getJSONArray("hours"); n.size(h.length());
            for (int i = 0; i < h.length(); i++) { JSONArray x = h.getJSONArray(i); n.t[i] = x.getLong(0); n.temp[i] = x.getDouble(1); n.rh[i] = x.getDouble(2); n.wind[i] = x.getDouble(3); n.wet[i] = x.getDouble(4); }
            return n;
        }
        void size(int k) { t = new long[k]; temp = new double[k]; rh = new double[k]; wind = new double[k]; wet = new double[k]; }
        /** Weather at a time: °C, %, m/s, mm an hour. Null outside the forecast. Without obs, just the forecast. */
        double[] weather(long u, boolean obs) {
            for (int i = 1; i < t.length; i++) if (t[i] >= u && t[i - 1] <= u && t[i] - t[i - 1] <= 6 * H) {
                double f = (double) (u - t[i - 1]) / (t[i] - t[i - 1]), w = obs && obsAt > 0 && u >= obsAt - H ? clamp(1 - (double) (u - obsAt) / (6 * H), 0, 1) : 0;
                return new double[]{mix(temp, i, f) + w * dTemp, clamp(mix(rh, i, f) + w * dRh, 1, 100), Math.max(0, mix(wind, i, f) + w * dWind), wet[i]};
            }
            return null;
        }
        private static double mix(double[] a, int i, double f) { return a[i - 1] + f * (a[i] - a[i - 1]); }
    }

    static double clamp(double v, double lo, double hi) { return Math.max(lo, Math.min(hi, v)); }
    static double km(double a, double b, double c, double d) {
        double r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
        return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
    }

    // ---- how many mosquitoes there are ----
    /** Days from water to a biting mosquito: about 8 in summer, twice that in winter. */
    static double growDays(double warmth) { return 170 / (clamp(warmth, 12, 32) - 5); }
    /** How much water that arrived some days ago counts now: nothing until they grow up, then full for about a week, then they die off. */
    static double share(double daysAgo, double grow) {
        if (daysAgo < grow + 8) return clamp((daysAgo - grow) / 3, 0, 1);
        return clamp((grow + 16 - daysAgo) / 8, 0, 1);
    }
    static double rainPart(In in, long t) {
        double g = growDays(in.warmth), mm = 0;
        for (Map.Entry<Long, Double> e : in.rain.entrySet()) mm += e.getValue() * share((double) (t - e.getKey()) / DAY, g);
        return 1 - Math.exp(-mm / 45);
    }
    /** The strongest king tide's share, and which tide it was */
    static double[] tidePart(In in, long t) {
        double g = growDays(in.warmth), near = Tides.near(in.lat, in.lon), best = 0; int which = -1;
        for (int i = 0; i < Tides.time.length; i++) {
            double v = near * clamp((Tides.metres[i] - 2.35) / 0.35, 0, 1) * share((double) (t - Tides.time[i]) / DAY, g);
            if (v > best) { best = v; which = i; }
        }
        return new double[]{best, which};
    }
    static double numbers(In in, long t) {
        double n = 0.15 + 0.85 * (1 - (1 - 0.9 * rainPart(in, t)) * (1 - 0.9 * tidePart(in, t)[0]));
        return n * clamp((in.warmth - 11) / 12, 0.05, 1);
    }

    // ---- how keen they are to bite ----
    static double warmFactor(double c) { return 1 / (1 + Math.exp(-(c - 17.5) / 1.3)) * clamp((41 - c) / 6, 0.1, 1); }
    /** Wind is measured in the open at 10 m. People outside a house feel about half of it. */
    static double windFactor(double ms) { return clamp(1 - 0.55 * Math.log(1 + ms / 2), 0.08, 1); }
    static double airFactor(double rh, double wet) { return clamp(0.6 + (rh - 40) / 62.5, 0.6, 1) * (wet >= 2 ? 0.4 : 1); }

    /** Sunrise and sunset around noon of a day, as {rise, set} */
    static long[] sun(long noon, double lat, double lon) {
        long[] r = {0, 0}; double was = height(noon - 12 * H, lat, lon);
        for (long t = noon - 12 * H + 120000; t <= noon + 12 * H; t += 120000) {
            double h = height(t, lat, lon);
            if (was < -0.83 && h >= -0.83 && r[0] == 0) r[0] = t;
            if (was >= -0.83 && h < -0.83) r[1] = t;
            was = h;
        }
        if (r[0] == 0 || r[1] == 0) { r[0] = noon - 6 * H; r[1] = noon + 6 * H; } // far north or south
        return r;
    }
    /** The sun's height above the horizon in degrees */
    static double height(long t, double lat, double lon) {
        double q = Math.PI / 180, d = t / (double) DAY - 10957.5, g = (357.529 + 0.98560028 * d) * q, l = 280.459 + 0.98564736 * d;
        double e = (l + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * q, ob = 23.439 * q, dec = Math.asin(Math.sin(ob) * Math.sin(e)), ra = Math.atan2(Math.cos(ob) * Math.sin(e), Math.cos(e));
        double turn = (280.46062 + 360.98564737 * d + lon) * q - ra;
        return Math.asin(Math.sin(lat * q) * Math.sin(dec) + Math.cos(lat * q) * Math.cos(dec) * Math.cos(turn)) / q;
    }

    /** One stretch of the day. kind: 0 around dawn, 1 daytime, 2 evening, 3 late night */
    static class Part {
        int kind; long a, b, rise, set;
        double peak = -1; long from, to; int level = -1; // from and to: when it's at that level
        double[] air; // average °C, %, m/s
    }
    static final long M = 60000L;
    static double hourFactor(Part p, long t, double tide) {
        double day = 0.3 + 0.15 * tide; // saltmarsh mosquitoes bite in daylight too
        if (p.kind == 0) return 0.85;
        if (p.kind == 1) return day;
        if (p.kind == 2) return t < p.set - 15 * M ? day + (1 - day) * clamp((double) (t - (p.set - 45 * M)) / (30 * M), 0, 1) : t < p.set + 2 * H ? 1 : 1 - 0.4 * clamp((double) (t - p.set - 2 * H) / H, 0, 1);
        return 0.6;
    }
    static double risk(In in, Part p, long t) {
        double[] w = in.weather(t, true); if (w == null) return -1;
        return numbers(in, t) * warmFactor(w[0]) * windFactor(w[2]) * airFactor(w[1], w[3]) * hourFactor(p, t, tidePart(in, t)[0]);
    }
    /** Risk as a chance of mozzies, to the nearest 5%. An estimate: the curve isn't fitted to bite or trap counts. -1 if unknown. */
    static int percent(double r) { return r < 0 ? -1 : (int) clamp(Math.round(20 * (1 - Math.exp(-2.6 * r))) * 5, 5, 95); }
    static int level(double r) { int p = percent(r); return p < 0 ? -1 : p >= HIGH ? 2 : p >= SOME_CHANCE ? 1 : 0; }

    static TimeZone zone(In in) { return in.tz.isEmpty() ? TimeZone.getDefault() : TimeZone.getTimeZone(in.tz); }
    static long noon(long t, TimeZone z) { long off = z.getOffset(t); return Math.floorDiv(t + off, DAY) * DAY + 12 * H - off; }

    static List<Part> parts(In in, long now, int days) {
        TimeZone z = zone(in); List<Part> out = new ArrayList<>(); long noon = noon(now, z);
        for (int d = -1; d <= days; d++) {
            long[] s = sun(noon + d * DAY, in.lat, in.lon), n = sun(noon + (d + 1) * DAY, in.lat, in.lon);
            long[] edge = {s[0] - H, s[0] + 45 * M, s[1] - 45 * M, s[1] + 3 * H, n[0] - H};
            for (int k = 0; k < 4; k++) if (edge[k + 1] > now) { Part p = new Part(); p.kind = k; p.a = edge[k]; p.b = edge[k + 1]; p.rise = s[0]; p.set = s[1]; judge(in, p, now); out.add(p); }
        }
        return out;
    }
    /** Judges what's left of the stretch by its worst moment */
    static void judge(In in, Part p, long now) {
        double[] sum = new double[3]; int n = 0; List<double[]> at = new ArrayList<>();
        for (long t = Math.max(now, p.a); t < p.b; t += 10 * M) {
            double r = risk(in, p, t); if (r < 0) continue;
            at.add(new double[]{t, r}); p.peak = Math.max(p.peak, r);
            double[] w = in.weather(t, true); for (int i = 0; i < 3; i++) sum[i] += w[i]; n++;
        }
        if (n == 0) return;
        p.air = new double[]{sum[0] / n, sum[1] / n, sum[2] / n}; p.level = level(p.peak);
        for (double[] x : at) if (level(x[1]) == p.level) { if (p.from == 0) p.from = (long) x[0]; p.to = (long) x[0] + 10 * M; }
    }

    // ---- words ----
    static String f(TimeZone z, String pattern, long t) { SimpleDateFormat s = new SimpleDateFormat(pattern, Locale.ENGLISH); s.setTimeZone(z); return s.format(new Date(t)); }
    static long quarter(long t) { return Math.round(t / (15.0 * M)) * 15 * M; }
    static String clock(TimeZone z, long t) { t = quarter(t); return f(z, f(z, "mm", t).equals("00") ? "h a" : "h:mm a", t).toLowerCase(Locale.ENGLISH); }
    static String partName(Part p, long now, TimeZone z) {
        boolean on = p.a <= now; int day = (int) Math.floorDiv(p.set + z.getOffset(p.set), DAY) - (int) Math.floorDiv(now + z.getOffset(now), DAY);
        String when = day <= 0 ? "" : day == 1 ? "Tomorrow" : f(z, "EEEE", p.set);
        if (p.kind == 3) return on ? "Right now" : day <= 0 ? "Late tonight" : when + " late night";
        if (on && p.kind < 2) return "Right now";
        String k = p.kind == 0 ? "at dawn" : p.kind == 1 ? "in the day" : "evening";
        return day <= 0 ? p.kind == 0 ? "At dawn" : p.kind == 1 ? "Later today" : "This evening" : when + " " + k;
    }
    /** What matters most when the chance is low or middling: 0 numbers, 1 wind, 2 cool, 3 time of day, 4 hot, dry or wet weather */
    static int why(In in, Part p) {
        long mid = (Math.max(p.from, p.a) + p.to) / 2; double c = warmFactor(p.air[0]);
        double[] v = {numbers(in, mid), windFactor(p.air[2]) + 0.1, c + 0.1, p.kind == 1 ? 0.5 : 9, 9};
        if (p.air[0] > 30) { v[4] = v[2]; v[2] = 9; }
        int m = 0; for (int i = 1; i < v.length; i++) if (v[i] < v[m]) m = i;
        return m;
    }
    static final String[] LESS = {"There shouldn't be many mozzies about", "Wind should keep most mozzies off, except in sheltered spots", "It's too cool for most mozzies", "Most mozzies rest during the day", "It's too hot for most mozzies"},
        SOME = {"There should only be a moderate number about", "Wind will keep some of them off", "It's cool enough to slow them down", "Some mozzies bite during the day", "It's hot enough to slow them down"};
    static String advice(In in, Part p, long now) {
        if (p.level < 0) return "No forecast for this time.";
        TimeZone z = zone(in); boolean all = p.from <= Math.max(now, p.a) + 10 * M && p.to >= p.b - 20 * M, begun = p.from <= now + 10 * M;
        if (p.level == 2) return "Put repellent on if you'll be outside " + (begun ? "before " + clock(z, p.to) : "between " + clock(z, p.from) + " and " + clock(z, p.to)) + ".";
        int y = why(in, p); String s = LESS[y];
        if (p.level == 1) return "Repellent is worth it if you'll be sitting outside" + (all || p.kind == 1 ? "" : begun ? " before " + clock(z, p.to) : " between " + clock(z, p.from) + " and " + clock(z, p.to)) + ". " + SOME[y] + ".";
        return s + ".";
    }

    /** The stretch the big answer is about: now if it's dawn, evening or night, otherwise this evening */
    static Part main(List<Part> l) { return l.get(0).kind == 1 ? l.get(1) : l.get(0); }

    static JSONObject row(In in, Part p, long now) throws Exception {
        return new JSONObject().put("name", partName(p, now, zone(in))).put("percent", percent(p.peak)).put("level", p.level).put("advice", advice(in, p, now)).put("a", p.a).put("b", p.b);
    }

    static JSONObject run(In in, long now) throws Exception {
        TimeZone z = zone(in); List<Part> l = parts(in, now, 8); Part m = main(l); JSONObject o = new JSONObject();
        o.put("name", in.name).put("at", in.at).put("updated", clockExact(z, in.at, now)).put("main", row(in, m, now));
        JSONArray rows = new JSONArray(); int n = 0;
        for (Part p : l) if (p != m && n < 3 && !(p.kind == 3 && p.a > now)) { rows.put(row(in, p, now)); n++; }
        o.put("rows", rows);

        JSONArray hours = new JSONArray(); long h0 = Math.floorDiv(now, H) * H; int i = 0;
        for (int k = 0; k < 24; k++) {
            long t = Math.max(now, h0 + k * H + H / 2); while (i < l.size() - 1 && l.get(i).b <= t) i++;
            double r = risk(in, l.get(i), t);
            hours.put(new JSONObject().put("t", f(z, "ha", h0 + k * H).toLowerCase(Locale.ENGLISH)).put("percent", percent(r)).put("level", level(r)));
        }
        o.put("hours", hours);

        JSONArray nights = new JSONArray(); n = 0;
        for (Part p : l) if (p.kind == 2 && p.level >= 0 && n++ < 7) nights.put(new JSONObject().put("day", noon(p.set, z) == noon(now, z) ? "Today" : f(z, "EEE", p.set)).put("level", p.level).put("percent", percent(p.peak)));
        o.put("nights", nights);

        // Why
        Part e = m; long mid = Math.max(now, (e.a + e.b) / 2); double g = growDays(in.warmth), mm = 0, first = 0, last = 0;
        for (Map.Entry<Long, Double> r : in.rain.entrySet()) { double d = (double) (mid - r.getKey()) / DAY; if (share(d, g) >= 0.3) { mm += r.getValue(); last = Math.max(last, d); first = first == 0 ? d : Math.min(first, d); } }
        double num = numbers(in, mid), rp = rainPart(in, mid); double[] tp = tidePart(in, mid);
        o.put("numbers", num >= 0.6 ? 2 : num >= 0.35 ? 1 : 0);
        JSONArray why = new JSONArray();
        if (first > 0) why.put(why("Rain that has hatched them", Math.round(mm) + " mm fell " + Math.round(first) + " to " + Math.round(last) + " days ago, long enough for eggs to become biting mozzies.", rp >= 0.65 ? "Wet" : rp >= 0.35 ? "Some" : "Low", rp >= 0.65 ? 2 : rp >= 0.35 ? 1 : 0));
        double near = Tides.near(in.lat, in.lon);
        if (near > 0) {
            String tide = tp[1] >= 0 && tp[0] >= 0.1 ? f(z, "d MMMM", Tides.time[(int) tp[1]]) + "'s " + String.format(Locale.ENGLISH, "%.1f", Tides.metres[(int) tp[1]]) + " m tide " + (tp[0] >= 0.25 ? "flooded the saltmarsh, and its mozzies are flying now." : "only wet the edge of the saltmarsh, so few of its mozzies are flying.") : now > Tides.END ? "This version's tide table has run out." : "No king tide's mozzies are flying right now.";
            why.put(why("King tides", tide, tp[0] >= 0.6 ? "Lots" : tp[0] >= 0.25 ? "Some" : "Few", tp[0] >= 0.6 ? 2 : tp[0] >= 0.25 ? 1 : 0));
        }
        if (e.air != null) {
            double wf = windFactor(e.air[2]), cf = warmFactor(e.air[0]); int kmh = (int) Math.round(e.air[2] * 3.6);
            why.put(why("Wind", "About " + kmh + " km/h. " + (wf >= 0.6 ? "Too light to bother them." : wf >= 0.35 ? "Enough to keep some off." : "Enough to keep most off. Sheltered spots will be worse."), wf >= 0.6 ? "Calm" : wf >= 0.35 ? "Breezy" : "Windy", wf >= 0.6 ? 2 : wf >= 0.35 ? 1 : 0));
            why.put(why("Warmth", "About " + Math.round(e.air[0]) + "°. " + (cf >= 0.7 ? "Warm enough for them to be busy." : cf >= 0.35 ? e.air[0] > 30 ? "Hot enough to slow them down." : "Cool enough to slow them down." : e.air[0] > 30 ? "Too hot for most." : "Too cool for most."), e.air[0] > 30 && cf < 0.7 ? "Hot" : cf >= 0.7 ? "Warm" : cf >= 0.35 ? "Mild" : "Cool", cf >= 0.7 ? 2 : cf >= 0.35 ? 1 : 0));
        }
        o.put("why", why).put("whyFor", partName(e, now, z)).put("ahead", ahead(in, now, z)).put("mapDays", in.mapDays).put("rainDays", in.rain.size()).put("station", in.station);
        return o;
    }
    private static JSONObject why(String t, String s, String tag, int level) throws Exception { return new JSONObject().put("title", t).put("text", s).put("tag", tag).put("level", level); }
    static String clockExact(TimeZone z, long t, long now) { return f(z, now - t > 18 * H ? "EEE h:mm a" : "h:mm a", t).replace("AM", "am").replace("PM", "pm"); }

    /** What rain already fallen and tides already predicted will do to numbers over the next two weeks */
    static String ahead(In in, long now, TimeZone z) {
        double n0 = numbers(in, now), top = n0; int best = 0;
        for (int d = 1; d <= 14; d++) { double n = numbers(in, now + d * DAY); if (n > top + 0.005) { top = n; best = d; } }
        if (top - n0 >= 0.12) {
            int start = 1; while (numbers(in, now + start * DAY) < n0 + 0.6 * (top - n0)) start++;
            long at = now + start * DAY; double[] t0 = tidePart(in, now), t1 = tidePart(in, now + best * DAY); boolean tide = t1[0] - t0[0] > rainPart(in, now + best * DAY) - rainPart(in, now);
            return "Expect more mozzies from about " + f(z, "EEEE d MMMM", at) + ", " + (tide ? "when the ones hatched by " + (Tides.time[(int) t1[1]] > now ? "the coming" : "the recent") + " king tides start biting." : "when the ones hatched by recent rain start biting.");
        }
        double n6 = numbers(in, now + 6 * DAY);
        if (n0 - n6 >= 0.12) return "Numbers should ease over the next week as the current lot die off.";
        return "";
    }
}
