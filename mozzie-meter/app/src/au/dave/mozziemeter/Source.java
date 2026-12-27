package au.dave.mozziemeter;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Downloads the weather. Bureau of Meteorology first, then Open-Meteo, then MET Norway. */
class Source {
    static final long H = Model.H, DAY = Model.DAY;
    static final int DAYS = 32;
    interface Web { byte[] get(String url) throws Exception; }
    static final Web WEB = Source::get;

    static byte[] get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "MozzieMeterPersonal/1.0");
        try {
            int st = c.getResponseCode(); if (st != 200) throw new IOException("HTTP " + st);
            try (InputStream in = c.getInputStream()) { return all(in); }
        } finally { c.disconnect(); }
    }
    static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) o.write(b, 0, n);
        return o.toByteArray();
    }
    static byte[] read(File f) throws IOException { try (InputStream in = new FileInputStream(f)) { return all(in); } }
    static synchronized void write(File f, byte[] b) throws IOException {
        File t = new File(f.getPath() + ".new");
        try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); }
        if (!t.renameTo(f)) throw new IOException("Couldn't save " + f.getName());
    }
    static JSONObject json(byte[] b) throws Exception { return new JSONObject(new String(b, "UTF-8")); }

    static Model.In load(Web web, File dir, double lat, double lon, String name, long now) throws Exception {
        final Model.In in = new Model.In(); in.lat = lat; in.lon = lon; in.name = name; in.at = now;
        ExecutorService ex = Executors.newFixedThreadPool(6);
        try {
            Future<JSONObject> om = ex.submit(() -> json(web.get(String.format(Locale.ENGLISH, "https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f", lat, lon)
                + "&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&wind_speed_unit=ms&past_days=" + DAYS + "&forecast_days=9&timeformat=unixtime&timezone=auto")));
            Future<Seen> obs = ex.submit(() -> station(web, dir, lat, lon, now));
            List<Future<Double>> map = new ArrayList<>(); long[] day = new long[DAYS];
            long end = Math.floorDiv(now - 23 * H, DAY) * DAY + 23 * H; // latest 9 am in Queensland
            boolean au = lat < -10 && lat > -44.5 && lon > 112 && lon < 156;
            for (int i = 0; i < DAYS && au; i++) { final long e = end - i * DAY; day[i] = e; map.add(ex.submit(() -> mapRain(web, dir, e, lat, lon, now))); }

            Exception failed = null;
            try { openMeteo(in, om.get(), now); } catch (Exception e) {
                failed = e;
                try { metNorway(in, json(web.get(String.format(Locale.ENGLISH, "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=%.3f&lon=%.3f", lat, lon))), now); failed = null; } catch (Exception x) { }
            }
            for (int i = 0; i < map.size(); i++) try {
                Double mm = map.get(i).get(); if (mm == null) continue;
                in.rain.put(day[i] - 12 * H, mm); in.mapDays++;
            } catch (Exception e) { }
            if (failed != null) throw new IOException("Couldn't reach the weather services. Check your internet connection, then tap Refresh.");
            if (in.rain.size() < 20) throw new IOException("Couldn't get enough rain records to judge. Tap Refresh to try again.");
            try {
                Seen o = obs.get(); double[] f = o == null ? null : in.weather(Math.max(o.t, in.t[0]), false); // MET Norway starts at the current hour
                if (f != null) { in.obsAt = o.t; in.dTemp = o.temp - f[0]; in.dRh = Double.isNaN(o.rh) ? 0 : o.rh - f[1]; in.dWind = Double.isNaN(o.wind) ? 0 : o.wind - f[2]; in.station = o.name; }
            } catch (Exception e) { }
            return in;
        } finally { ex.shutdownNow(); clean(dir, now); }
    }

    // ---- forecasts ----
    static void openMeteo(Model.In in, JSONObject j, long now) throws Exception {
        JSONObject h = j.getJSONObject("hourly"); JSONArray t = h.getJSONArray("time"), c = h.getJSONArray("temperature_2m"), r = h.getJSONArray("relative_humidity_2m"), w = h.getJSONArray("wind_speed_10m"), p = h.getJSONArray("precipitation");
        in.tz = j.optString("timezone", "");
        List<Integer> keep = new ArrayList<>(); double sum = 0; int n = 0; long end = Math.floorDiv(now - 23 * H, DAY) * DAY + 23 * H; double[] mm = new double[DAYS]; int[] hrs = new int[DAYS];
        for (int i = 0; i < t.length(); i++) {
            long u = t.getLong(i) * 1000;
            if (u <= now && u > now - 14 * DAY && !c.isNull(i)) { sum += c.getDouble(i); n++; }
            int d = (int) Math.floorDiv(end - u, DAY); if (u <= end && d < DAYS && !p.isNull(i)) { mm[d] += p.getDouble(i); hrs[d]++; }
            if (u >= now - 7 * H && !c.isNull(i) && !r.isNull(i) && !w.isNull(i)) keep.add(i);
        }
        if (keep.size() < 24 || n == 0) throw new IOException("Forecast is incomplete");
        in.warmth = sum / n; in.size(keep.size());
        for (int k = 0; k < keep.size(); k++) { int i = keep.get(k); in.t[k] = t.getLong(i) * 1000; in.temp[k] = c.getDouble(i); in.rh[k] = r.getDouble(i); in.wind[k] = w.getDouble(i); in.wet[k] = p.isNull(i) ? 0 : p.getDouble(i); }
        for (int d = 0; d < DAYS; d++) if (hrs[d] == 24) in.rain.put(end - d * DAY - 12 * H, mm[d]); // the Bureau's map replaces these where it answers
    }
    static void metNorway(Model.In in, JSONObject j, long now) throws Exception {
        JSONArray s = j.getJSONObject("properties").getJSONArray("timeseries"); in.size(s.length()); double sum = 0; int n = 0;
        for (int i = 0; i < s.length(); i++) {
            JSONObject x = s.getJSONObject(i), d = x.getJSONObject("data"), v = d.getJSONObject("instant").getJSONObject("details"), one = d.optJSONObject("next_1_hours"), six = d.optJSONObject("next_6_hours");
            in.t[i] = utc(x.getString("time"));
            in.temp[i] = v.getDouble("air_temperature"); in.rh[i] = v.getDouble("relative_humidity"); in.wind[i] = v.getDouble("wind_speed");
            in.wet[i] = one != null ? one.getJSONObject("details").optDouble("precipitation_amount", 0) : six != null ? six.getJSONObject("details").optDouble("precipitation_amount", 0) / 6 : 0;
            if (in.t[i] <= in.t[0] + 3 * DAY) { sum += in.temp[i]; n++; }
        }
        if (n < 24) throw new IOException("Forecast is incomplete");
        in.warmth = sum / n; // it has no past temperatures, so the coming three days stand in
    }

    /** Reads 2026-12-27T12:00:00Z */
    static long utc(String s) { return Tides.day(s.substring(0, 4) + s.substring(5, 7) + s.substring(8, 10)) + (Integer.parseInt(s.substring(11, 13)) * 60 + Integer.parseInt(s.substring(14, 16))) * Model.M; }

    // ---- the Bureau's daily rainfall map: a 5 km grid of Australia, one file a day ----
    static Double mapRain(Web web, File dir, long end, double lat, double lon, long now) throws Exception {
        String d = Model.f(TimeZone.getTimeZone("GMT+10"), "yyyyMMdd", end); File f = new File(dir, "rain_" + d + ".Z");
        // The first days' maps are revised as late gauges report
        boolean old = f.exists() && now - end < 4 * DAY && now - f.lastModified() > 12 * H; byte[] b = null;
        if (!f.exists() || old) try {
            b = web.get("https://reg.bom.gov.au/web03/ncc/www/awap/rainfall/totals/daily/grid/0.05/history/nat/" + d + d + ".grid.Z");
            write(f, b);
        } catch (Exception e) { if (!old && b == null) throw e; }
        if (b == null) b = read(f);
        try { return Grid.at(b, lat, lon); } catch (RuntimeException e) { f.delete(); throw e; }
    }
    static void clean(File dir, long now) {
        File[] l = dir.listFiles(); if (l == null) return;
        String old = "rain_" + Model.f(TimeZone.getTimeZone("GMT+10"), "yyyyMMdd", now - (DAYS + 3) * DAY);
        for (File f : l) if (f.getName().startsWith("rain_") && f.getName().compareTo(old) < 0) f.delete();
    }

    // ---- the nearest Bureau station's latest reading ----
    static class Seen { long t; double temp, rh, wind; String name; }
    static final Object[][] STATES = {{"Q", -29.7, -9.0, 137.5, 154.5}, {"N", -38.0, -27.7, 140.5, 160.0}, {"V", -39.7, -33.5, 140.5, 150.5}, {"S", -38.5, -25.5, 128.5, 141.5},
        {"W", -36.0, -12.0, 112.0, 129.5}, {"D", -26.5, -9.0, 128.5, 138.5}, {"T", -44.5, -39.0, 143.0, 149.0}};
    static Seen station(Web web, File dir, double lat, double lon, long now) throws Exception {
        List<Object[]> all = new ArrayList<>();
        for (Object[] s : STATES) {
            if (lat < (double) s[1] || lat > (double) s[2] || lon < (double) s[3] || lon > (double) s[4]) continue;
            File f = new File(dir, "stations_" + s[0]);
            if (!f.exists() || now - f.lastModified() > 30 * DAY) try { write(f, web.get("https://reg.bom.gov.au/fwo/ID" + s[0] + "60920.xml")); } catch (Exception e) { }
            if (!f.exists()) continue;
            Matcher m = Pattern.compile("<station\\s([^>]*)>").matcher(new String(read(f), "UTF-8"));
            while (m.find()) {
                String a = m.group(1), wmo = attr(a, "wmo-id"), la = attr(a, "lat"), lo = attr(a, "lon"), nm = attr(a, "description");
                if (wmo.isEmpty() || la.isEmpty() || lo.isEmpty()) continue;
                double km = Model.km(lat, lon, Double.parseDouble(la), Double.parseDouble(lo));
                if (km <= 40 && !nm.toUpperCase(Locale.ENGLISH).contains("PORTABLE")) all.add(new Object[]{km, s[0], wmo, nm.isEmpty() ? attr(a, "stn-name") : nm});
            }
        }
        all.sort((x, y) -> Double.compare((double) x[0], (double) y[0]));
        for (int i = 0; i < Math.min(4, all.size()); i++) try { // some stations have no thermometer; portable ones, skipped above, can read degrees out
            Object[] s = all.get(i);
            JSONArray d = json(web.get("https://reg.bom.gov.au/fwo/ID" + s[1] + "60910/ID" + s[1] + "60910." + s[2] + ".json")).getJSONObject("observations").getJSONArray("data");
            for (int k = 0; k < Math.min(4, d.length()); k++) {
                JSONObject r = d.getJSONObject(k); if (r.isNull("air_temp")) continue;
                String u = r.getString("aifstime_utc"); long t = Tides.day(u.substring(0, 8)) + (Integer.parseInt(u.substring(8, 10)) * 60 + Integer.parseInt(u.substring(10, 12))) * Model.M;
                if (now - t > 2 * H) break;
                Seen o = new Seen(); o.t = t; o.temp = r.getDouble("air_temp"); o.rh = r.optDouble("rel_hum", Double.NaN); o.wind = r.optDouble("wind_spd_kmh", Double.NaN) / 3.6;
                o.name = s[3] + ", " + Math.round((double) s[0]) + " km away"; return o;
            }
        } catch (Exception e) { }
        return null;
    }
    static String attr(String s, String k) { Matcher m = Pattern.compile("(?:^|\\s)" + k + "=\"([^\"]*)\"").matcher(s); return m.find() ? m.group(1).trim() : ""; }

    static JSONArray search(Web web, String q) throws Exception {
        JSONArray r = json(web.get("https://geocoding-api.open-meteo.com/v1/search?count=20&language=en&name=" + URLEncoder.encode(q, "UTF-8"))).optJSONArray("results"), au = new JSONArray(), no = new JSONArray();
        for (int i = 0; r != null && i < r.length(); i++) {
            JSONObject x = r.getJSONObject(i); String a = x.optString("admin1", ""), c = x.optString("country", "");
            ("AU".equals(x.optString("country_code")) ? au : no).put(new JSONObject().put("name", x.getString("name")).put("sub", a.isEmpty() ? c : a + ", " + c).put("lat", x.getDouble("latitude")).put("lon", x.getDouble("longitude")));
        }
        for (int i = 0; i < no.length(); i++) au.put(no.get(i));
        return au;
    }
}
