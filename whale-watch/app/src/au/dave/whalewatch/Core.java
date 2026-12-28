package au.dave.whalewatch;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** The parts of core.js that alerts need while the app is closed. test/parity.js checks the two give the same answers. */
class Core {
    static final long H = 3600000L, D = 24 * H;
    static final double R = Math.PI / 180, FIRST = .04;

    static class Hour { double wind, rain, wave = Double.NaN; Hour(double w, double r) { wind = w; rain = r; } }
    static class Bom { List<double[]> wind = new ArrayList<>(); double wave = Double.NaN; }
    static class Best { long day, from; int rating; double score, wind, rain, wave, view, all; JSONObject site; }

    static double lerp(double[][] t, double x) {
        if (x <= t[0][0]) return t[0][1];
        for (int i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
        return t[t.length - 1][1];
    }

    // ---- local time ----
    static Calendar utc(long t) { Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC")); c.setTimeInMillis(t); return c; }
    static long date(int y, int m, int d) { Calendar c = utc(0); c.set(y, m, d, 0, 0, 0); return c.getTimeInMillis(); }
    static long firstSun(int y, int m) { int d = utc(date(y, m, 1)).get(Calendar.DAY_OF_WEEK) - 1; return date(y, m, 1 + (7 - d) % 7) + 2 * H - 10 * H; }
    static long offset(long t, boolean nsw) {
        if (!nsw) return 10 * H;
        int y = utc(t + 10 * H).get(Calendar.YEAR);
        return t >= firstSun(y, 9) || t < firstSun(y, 3) ? 11 * H : 10 * H;
    }
    static long day(long t, boolean nsw) { return Math.floorDiv(t + offset(t, nsw), D); }
    static long dayStart(long d, boolean nsw) { return d * D - offset(d * D - 10 * H - H, nsw); }

    // ---- whales passing ----
    static double bump(double day, int m, int dd, double before, double after, double top) {
        double x = day - date(utc((long) (day * D)).get(Calendar.YEAR), m, dd) / (double) D;
        return top * Math.exp(-.5 * Math.pow(x / (x < 0 ? before : after), 2));
    }
    static double traffic(long day, double lat) {
        double km = (-27.43 - lat) * 111;
        return Math.min(1, bump(day + km / 135, 6, 4, 17, 21, 1) + bump(day - km / 100, 8, 18, 26, 19, .95));
    }

    // ---- how well you can spot them ----
    static final double[][] WIND = {{7, 1}, {10, .9}, {13, .7}, {16, .5}, {20, .3}, {26, .1}, {34, 0}}, RAIN = {{0, 1}, {.2, .9}, {1, .5}, {3, .2}},
        WAVE = {{1.5, 1}, {2.5, .8}, {4, .5}, {6, .2}}, SUN = {{0, .7}, {10, .8}, {25, 1}};

    /** Sun's height in degrees, then 1 if it's in the east */
    static double[] sun(long t, double lat, double lon) {
        double n = t / (double) D - 10957.5, g = (357.528 + .9856003 * n) * R, l = (280.46 + .9856474 * n) * R + (1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.44 * R;
        double dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), st = ((18.697374558 + 24.06570982441908 * n) % 24) * 15 * R + lon * R, h = st - ra;
        return new double[]{Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(h)) / R, Math.sin(h) < 0 ? 1 : 0};
    }
    static double view(Hour x, double[] sun) {
        return lerp(WIND, x.wind) * lerp(RAIN, x.rain) * (Double.isNaN(x.wave) ? 1 : lerp(WAVE, x.wave)) * (sun[1] == 1 ? lerp(SUN, sun[0]) : 1);
    }
    static int rate(double score, double all) { return all < FIRST ? 0 : score >= .68 ? 4 : score >= .45 ? 3 : score >= .2 ? 2 : 1; }

    static Best dayAt(JSONObject site, long day, Map<Long, Hour> hours, long from) throws Exception {
        double lat = site.getDouble("lat"), lon = site.getDouble("lon"), all = traffic(day, lat), q = (1 - Math.exp(-3.5 * all)) * site.getDouble("near");
        long t0 = dayStart(day, site.getBoolean("nsw"));
        Hour[] x = new Hour[16]; double[] v = new double[16];
        for (int i = 0; i < 16; i++) {
            long t = t0 + (i + 4) * H; Hour a = hours.get(t); double[] s = sun(t + H / 2, lat, lon);
            if (a != null && s[0] > 0 && t + H / 2 > from) { x[i] = a; v[i] = view(a, s); }
        }
        Best b = null;
        for (int i = 0; i + 3 <= 16; i++) {
            if (x[i] == null || x[i + 1] == null || x[i + 2] == null) continue;
            double m = (v[i] + v[i + 1] + v[i + 2]) / 3;
            if (b != null && m <= b.view + 1e-9) continue;
            b = new Best(); b.view = m; b.from = t0 + (i + 4) * H;
            b.wind = (x[i].wind + x[i + 1].wind + x[i + 2].wind) / 3; b.rain = x[i].rain + x[i + 1].rain + x[i + 2].rain; b.wave = (x[i].wave + x[i + 1].wave + x[i + 2].wave) / 3;
        }
        if (b == null) return null;
        b.day = day; b.site = site; b.all = all; b.score = b.view * q; b.rating = rate(b.score, all);
        return b;
    }

    // ---- weather sources ----
    static List<JSONObject> many(String text) throws Exception {
        List<JSONObject> o = new ArrayList<>();
        if (text.trim().startsWith("[")) { JSONArray a = new JSONArray(text); for (int i = 0; i < a.length(); i++) o.add(a.getJSONObject(i)); }
        else o.add(new JSONObject(text));
        return o;
    }
    static List<Map<Long, Hour>> parseOpen(String text) throws Exception {
        List<Map<Long, Hour>> out = new ArrayList<>();
        for (JSONObject p : many(text)) {
            JSONObject h = p.getJSONObject("hourly"); JSONArray t = h.getJSONArray("time"), w = h.getJSONArray("wind_speed_10m"), r = h.getJSONArray("precipitation");
            Map<Long, Hour> m = new TreeMap<>();
            for (int i = 0; i < t.length(); i++) if (!w.isNull(i)) m.put(t.getLong(i) * 1000, new Hour(w.getDouble(i), i + 1 < r.length() ? r.optDouble(i + 1, 0) : 0));
            out.add(m);
        }
        return out;
    }
    static void addMarine(List<Map<Long, Hour>> base, String text) throws Exception {
        List<JSONObject> l = many(text);
        for (int k = 0; k < l.size() && k < base.size(); k++) {
            JSONObject h = l.get(k).getJSONObject("hourly"); JSONArray t = h.getJSONArray("time"), w = h.getJSONArray("wave_height");
            for (int i = 0; i < t.length(); i++) { Hour x = base.get(k).get(t.getLong(i) * 1000); if (x != null && !w.isNull(i)) x.wave = w.getDouble(i); }
        }
    }
    static long iso(String s) { return date(Integer.parseInt(s.substring(0, 4)), Integer.parseInt(s.substring(5, 7)) - 1, Integer.parseInt(s.substring(8, 10))) + Integer.parseInt(s.substring(11, 13)) * H; }
    static Map<Long, Hour> parseMet(String text) throws Exception {
        JSONArray s = new JSONObject(text).getJSONObject("properties").getJSONArray("timeseries"); Map<Long, Hour> o = new TreeMap<>();
        for (int i = 0; i < s.length(); i++) {
            JSONObject a = s.getJSONObject(i), d = a.getJSONObject("data"), b = i + 1 < s.length() ? s.getJSONObject(i + 1) : null; long t = iso(a.getString("time"));
            long n = b == null ? 1 : Math.min(6, (iso(b.getString("time")) - t) / H); double w = metWind(a), w2 = b == null ? w : metWind(b);
            double rain = d.has("next_1_hours") ? d.getJSONObject("next_1_hours").getJSONObject("details").getDouble("precipitation_amount") : d.has("next_6_hours") ? d.getJSONObject("next_6_hours").getJSONObject("details").getDouble("precipitation_amount") / 6 : 0;
            for (long k = 0; k < n; k++) o.put(t + k * H, new Hour(w + (w2 - w) * k / n, rain));
        }
        return o;
    }
    static double metWind(JSONObject a) throws Exception { return a.getJSONObject("data").getJSONObject("instant").getJSONObject("details").getDouble("wind_speed") * 1.94384; }

    // ---- the Bureau's coastal waters sentences ----
    static final Object[][] WHEN = {{"before dawn", 4}, {"early in the morning", 5}, {"early morning", 5}, {"late morning", 10}, {"late in the morning", 10}, {"morning", 8}, {"middle of the day", 11}, {"midday", 11}, {"early afternoon", 13}, {"early in the afternoon", 13}, {"late afternoon", 16}, {"late in the afternoon", 16}, {"afternoon", 14}, {"early evening", 18}, {"late evening", 22}, {"late in the evening", 22}, {"evening", 19}, {"night", 20}};
    static final Pattern KNOTS = Pattern.compile("(below|about|around|up to)?\\s*(\\d+)(?: to (\\d+))? knots"), NUM = Pattern.compile("\\d+(?:\\.\\d+)?");
    static List<double[]> bomWind(String text) {
        List<double[]> out = new ArrayList<>();
        for (String part : text.toLowerCase().replaceAll("(\\d)\\.(\\d)", "$1_$2").split("[,.;]\\s|\\.$|\\b(?:becoming|increasing|decreasing|easing|tending|turning|shifting|then|reaching)\\b")) {
            Matcher m = KNOTS.matcher(part);
            if (!m.find() || part.contains("offshore")) continue;
            double a = Double.parseDouble(m.group(2)), lo = a, hi = m.group(3) != null ? Double.parseDouble(m.group(3)) : a; String w = m.group(1);
            double[] last = out.isEmpty() ? null : out.get(out.size() - 1);
            if ("below".equals(w)) lo = 0; else if ("about".equals(w) || "around".equals(w)) { lo = a - 2; hi = a + 2; } else if ("up to".equals(w)) lo = last != null ? last[1] : a - 5;
            int when = 0; for (Object[] x : WHEN) if (part.contains((String) x[0])) { when = (Integer) x[1]; break; }
            if (last == null) out.add(new double[]{0, lo, hi});
            else if (when > last[0]) out.add(new double[]{when, lo, hi});
            else { last[1] = Math.min(last[1], lo); last[2] = Math.max(last[2], hi); }
        }
        return out;
    }
    static double bomHeight(String text) {
        double top = Double.NaN;
        for (String part : text.toLowerCase().split(",\\s|\\.\\s|\\.$")) {
            if (part.contains("offshore")) continue;
            Matcher m = NUM.matcher(part); double v = Double.NaN; while (m.find()) v = Double.parseDouble(m.group());
            if (!Double.isNaN(v)) { if (part.contains("below")) v *= .8; top = Double.isNaN(top) ? v : Math.max(top, v); }
        }
        return top;
    }
    static String tag(String s, String k) { Matcher m = Pattern.compile("type=\"" + k + "\">([^<]*)<").matcher(s); return m.find() ? m.group(1) : ""; }
    static double zero(double x) { return Double.isNaN(x) ? 0 : x; }
    static Map<Long, Bom> parseBom(String xml, String zone) {
        Map<Long, Bom> out = new HashMap<>(); int i = xml.indexOf("aac=\"" + zone + "\""); if (i < 0) return out;
        Matcher m = Pattern.compile("<forecast-period[^>]*start-time-local=\"(\\d+)-(\\d+)-(\\d+)T[^>]*>(.*?)</forecast-period>", Pattern.DOTALL).matcher(xml.substring(i, xml.indexOf("</area>", i)));
        while (m.find()) {
            String w = tag(m.group(4), "forecast_winds"); if (w.isEmpty()) continue;
            Bom b = new Bom(); b.wind = bomWind(w); double sea = bomHeight(tag(m.group(4), "forecast_seas")), swell = Math.max(zero(bomHeight(tag(m.group(4), "forecast_swell1"))), zero(bomHeight(tag(m.group(4), "forecast_swell2"))));
            if (!Double.isNaN(sea)) b.wave = Math.sqrt(sea * sea + swell * swell);
            out.put(date(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)) - 1, Integer.parseInt(m.group(3))) / D, b);
        }
        return out;
    }
    static Map<Long, Hour> combine(Map<Long, Hour> base, Map<Long, Bom> bom, boolean nsw) {
        Map<Long, Hour> o = new TreeMap<>();
        for (Map.Entry<Long, Hour> e : base.entrySet()) {
            long t = e.getKey(), d = day(t, nsw); Hour x = new Hour(e.getValue().wind, e.getValue().rain); x.wave = e.getValue().wave; Bom b = bom == null ? null : bom.get(d);
            if (b != null) {
                double h = (t - dayStart(d, nsw)) / (double) H; double[] s = null; for (double[] w : b.wind) if (h >= w[0]) s = w;
                if (s != null) x.wind = Math.min(s[2], Math.max(s[1], x.wind));
                if (!Double.isNaN(b.wave)) x.wave = b.wave;
            }
            o.put(t, x);
        }
        return o;
    }

    // ---- words ----
    static final String[] WORDS = {"Not in season", "Poor", "Fair", "Good", "Great"}, DAYS = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
    static int weekday(long day) { return (int) Math.floorMod(day + 4, 7L); }
    static String dayName(long day, long today) { return day == today ? "today" : day == today + 1 ? "tomorrow" : DAYS[weekday(day)]; }
    static String clock(long t, boolean nsw) { long h = Math.floorMod(t + offset(t, nsw), D) / H; return (h % 12 == 0 ? 12 : h % 12) + (h < 12 ? " am" : " pm"); }
    static String describe(Best b) throws Exception {
        boolean nsw = b.site.getBoolean("nsw"); long kmh = Math.round(b.wind * 1.852);
        String s = b.site.getString("name") + ", " + b.site.getString("area") + ", " + clock(b.from, nsw) + " to " + clock(b.from + 3 * H, nsw) + (nsw && offset(b.from, true) != 10 * H ? " NSW time" : "") + ". ";
        s += (b.wind <= 10 ? "Light wind" : b.wind <= 16 ? "Some wind" : "Windy") + ", " + kmh + " km/h";
        if (!Double.isNaN(b.wave)) s += ", waves about " + String.format(java.util.Locale.US, "%.1f", b.wave) + " m";
        return s + (b.rain >= 1 ? ", some rain." : ".");
    }

    static class Note { String title, text; int id; Note(int id, String title, String text) { this.id = id; this.title = title; this.text = text; } }

    /** What to tell the person now. sent remembers what they've been told, by day: a rating, or -1 once a day has been called off. */
    static List<Note> plan(JSONObject cfg, Map<String, Map<Long, Hour>> weather, JSONObject sent, long now) throws Exception {
        List<Note> notes = new ArrayList<>(); long today = day(now, false); int min = cfg.getInt("min"), ahead = cfg.getInt("ahead"); JSONArray sites = cfg.getJSONArray("sites");
        List<Best> fresh = new ArrayList<>(), off = new ArrayList<>();
        for (long d = today; d <= today + 7; d++) {
            Best b = null; int answered = 0;
            for (int i = 0; i < sites.length(); i++) {
                JSONObject s = sites.getJSONObject(i); Map<Long, Hour> w = weather.get(s.getString("id")); if (w == null) continue;
                Best x = dayAt(s, d, w, now); if (x == null) continue;
                answered++; if (b == null || x.score > b.score) b = x;
            }
            if (b == null) continue;
            int told = sent.optInt("" + d, 0), wd = weekday(d);
            if (told > 0) { if (d > today /* today can look bad only because its good hours are over */ && b.rating < 3 && b.rating < told && answered == sites.length()) { off.add(b); sent.put("" + d, -1); } }
            else if (told == 0 && d <= today + ahead && b.rating >= min && ("any".equals(cfg.getString("days")) || wd == 0 || wd == 6)) { fresh.add(b); sent.put("" + d, b.rating); }
        }
        if (!fresh.isEmpty()) {
            StringBuilder t = new StringBuilder(describe(fresh.get(0)));
            for (int i = 1; i < fresh.size(); i++) { String n = dayName(fresh.get(i).day, today); t.append("\n").append(n.substring(0, 1).toUpperCase()).append(n.substring(1)).append(" also looks ").append(WORDS[fresh.get(i).rating].toLowerCase()).append(": ").append(describe(fresh.get(i))); }
            notes.add(new Note(1, WORDS[fresh.get(0).rating] + " whale watching " + dayName(fresh.get(0).day, today), t.toString()));
        }
        for (Best b : off) notes.add(new Note(2, "Whale watching " + dayName(b.day, today) + " no longer looks good", "The forecast has changed. The best now is " + WORDS[b.rating].toLowerCase() + ": " + describe(b)));
        List<String> old = new ArrayList<>(); for (java.util.Iterator<String> it = sent.keys(); it.hasNext(); ) { String k = it.next(); if (Long.parseLong(k) < today) old.add(k); }
        for (String k : old) sent.remove(k);
        return notes;
    }

    /** Whales logged in the last 3 days within 30 km of a chosen lookout, newer than the last one mentioned. */
    static Note sighting(JSONObject cfg, String text, long[] last, long now) throws Exception {
        JSONArray r = new JSONObject(text).getJSONArray("results"), sites = cfg.getJSONArray("sites"); long seen = last[0], today = day(now, false); Note n = null; int count = 0;
        for (int i = 0; i < r.length(); i++) {
            JSONObject o = r.getJSONObject(i); long id = o.getLong("id"); last[0] = Math.max(last[0], id);
            if (seen == 0 || id <= seen || o.isNull("location") || o.isNull("observed_on") || o.optBoolean("obscured")) continue;
            long d = iso(o.getString("observed_on") + "T00") / D; if (today - d > 3) continue;
            String[] ll = o.getString("location").split(","); JSONObject near = null; double best = 30;
            for (int k = 0; k < sites.length(); k++) { double km = km(Double.parseDouble(ll[0]), Double.parseDouble(ll[1]), sites.getJSONObject(k).getDouble("lat"), sites.getJSONObject(k).getDouble("lon")); if (km < best) { best = km; near = sites.getJSONObject(k); } }
            if (near == null) continue;
            count++; if (n == null) n = new Note(3, "Whale seen near " + near.getString("name"), "Logged on iNaturalist " + Math.max(1, Math.round(best)) + " km away, seen " + (d >= today ? "today" : d == today - 1 ? "yesterday" : "on " + DAYS[weekday(d)]) + ".");
        }
        if (count > 1) n.text += " " + (count - 1) + " more near your lookouts.";
        return n;
    }
    static double km(double a, double b, double c, double d) { double x = Math.pow(Math.sin((c - a) * R / 2), 2) + Math.cos(a * R) * Math.cos(c * R) * Math.pow(Math.sin((d - b) * R / 2), 2); return 12742 * Math.asin(Math.sqrt(x)); }
}
