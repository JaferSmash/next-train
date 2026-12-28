package au.dave.mozziemeter;
import java.io.*; import java.nio.file.Files; import java.util.*; import org.json.*;
/** Checks the model with made-up weather: java au.dave.mozziemeter.Tests */
public class Tests {
    static final long H = Model.H, D = Model.DAY; static int n = 0;
    static void ok(boolean b, String s) { n++; if (!b) throw new AssertionError(s); }
    static long at(String day, double hour) { return Tides.day(day) + (long) ((hour - 10) * H); } // Queensland time
    static Model.In in(long now, double mmPerDay, double temp, double wind) {
        Model.In i = new Model.In(); i.lat = -27.158; i.lon = 152.957; i.name = "Burpengary"; i.tz = "Australia/Brisbane"; i.at = now; i.warmth = temp; i.size(24 * 9);
        for (int k = 1; k <= 32; k++) i.rain.put(now - k * D, mmPerDay);
        for (int k = 0; k < i.t.length; k++) { i.t[k] = now - 6 * H + k * H; i.temp[k] = temp; i.rh[k] = 75; i.wind[k] = wind; }
        return i;
    }
    static Model.Part evening(Model.In i, long now) { for (Model.Part p : Model.parts(i, now, 2)) if (p.kind == 2) return p; throw new AssertionError(); }
    /** Packs text as a .Z file of 9-bit codes with a "restart the table" code in each group of 8 */
    static byte[] z(String s) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); o.write(0x1f); o.write(0x9d); o.write(0x90);
        for (int i = 0; i < s.length(); i += 7) {
            int m = Math.min(7, s.length() - i); java.math.BigInteger a = java.math.BigInteger.ZERO;
            for (int k = 0; k < m; k++) a = a.or(java.math.BigInteger.valueOf(s.charAt(i + k)).shiftLeft(9 * k)); if (m == 7) { a = a.or(java.math.BigInteger.valueOf(256).shiftLeft(63)); m = 8; }
            for (int k = 0; k < (m * 9 + 7) / 8; k++) o.write(a.shiftRight(8 * k).intValue() & 255);
        }
        return o.toByteArray();
    }
    static String map(double mm) { StringBuilder b = new StringBuilder("a\nb\nc\nd\ne\nf\n"), row = new StringBuilder(); for (int i = 0; i < 886; i++) row.append(' ').append(mm); for (int i = 0; i < 360; i++) b.append(row).append('\n'); return b.toString(); }

    public static void main(String[] a) throws Exception {
        // Sun: Brisbane, 28 Dec 2026. Published times are sunrise 4:54 am, sunset 6:45 pm, give or take a minute or two
        long[] s = Model.sun(at("20261228", 12), -27.47, 153.03);
        ok(Math.abs(s[0] - at("20261228", 4 + 54 / 60.0)) < 4 * Model.M, "sunrise " + new Date(s[0])); ok(Math.abs(s[1] - at("20261228", 18 + 45 / 60.0)) < 4 * Model.M, "sunset " + new Date(s[1]));
        // Tides: the king tides page gives 23 Jan and 5 Jul 2027 as the highest of summer and winter
        for (Object[] x : new Object[][]{{"20270123", 2.81}, {"20270705", 2.80}, {"20261225", 2.78}, {"20271216", 2.69}}) { boolean hit = false; for (int i = 0; i < Tides.time.length; i++) if (Tides.time[i] == Tides.day((String) x[0])) hit = Tides.metres[i] == (double) x[1]; ok(hit, "tide " + x[0]); }
        for (int i = 1; i < Tides.time.length; i++) ok(Tides.time[i] > Tides.time[i - 1], "tides in order");
        ok(Tides.near(-27.158, 152.957) > 0.5 && Tides.near(-27.56, 151.95) == 0 && Tides.near(-33.87, 151.2) == 0, "near the shore");
        // Growing up
        ok(Model.share(3, 8) == 0 && Model.share(12, 8) == 1 && Model.share(30, 8) == 0 && Model.growDays(26) < 9 && Model.growDays(15) > 15, "growing up");

        long noon = at("20260210", 12); // no king tide in the table near this date
        Model.Part wet = evening(in(noon, 8, 25, 1), noon), dry = evening(in(noon, 0, 25, 1), noon), windy = evening(in(noon, 8, 25, 9), noon), cold = evening(in(noon, 8, 13, 1), noon);
        ok(wet.level == 2, "wet warm calm: yes, " + wet.peak); ok(dry.level < 2, "no rain in a month, " + dry.peak); ok(windy.level < 2, "windy, " + windy.peak); ok(cold.level == 0, "cold, " + cold.peak);
        Model.In i = in(noon, 8, 13, 1); ok(Model.advice(i, evening(i, noon), noon).contains("cool") || Model.advice(i, evening(i, noon), noon).contains("many"), Model.advice(i, evening(i, noon), noon));
        i = in(noon, 8, 25, 9); ok(Model.advice(i, evening(i, noon), noon).contains("Wind"), Model.advice(i, evening(i, noon), noon));
        ok(Model.percent(-1) == -1 && Model.percent(0) == 5 && Model.percent(5) == 95 && Model.percent(0.35) == 60 && Model.level(0.35) == 2 && Model.level(0.2) == 1 && Model.level(0.1) == 0, "percent");
        // King tides only count near the shore, about 10 days later
        long jan2 = at("20270103", 12); Model.In coast = in(jan2, 0, 25, 1), inland = in(jan2, 0, 25, 1); inland.lat = -27.56; inland.lon = 151.95;
        ok(Model.numbers(coast, jan2) > 2 * Model.numbers(inland, jan2), "tide counts at the coast"); ok(Model.tidePart(coast, at("20261226", 12))[0] < 0.25, "not a day after");
        ok(Model.ahead(in(at("20261228", 12), 0, 25, 1), at("20261228", 12), TimeZone.getTimeZone("Australia/Brisbane")).contains("king tides"), "sees the wave coming");
        // The big answer: this evening by day, now after dark
        for (double[] h : new double[][]{{9, 2}, {15, 2}, {19, 2}, {23, 3}, {2, 3}, {4.5, 0}}) { long t = at("20270112", h[0]); Model.Part m = Model.main(Model.parts(in(t, 8, 25, 1), t, 8)); ok(m.kind == (int) h[1] && m.set - t < 24 * H, h[0] + " o'clock: " + m.kind); }
        String[][] names = {{"9", "This evening"}, {"19", "This evening"}, {"23", "Right now"}, {"2", "Right now"}, {"4.5", "Right now"}};
        for (String[] x : names) { long t = at("20270112", Double.parseDouble(x[0])); JSONObject o = Model.run(in(t, 8, 25, 1), t); ok(o.getJSONObject("main").getString("name").equals(x[1]), x[0] + " " + o.getJSONObject("main")); ok(o.getJSONArray("rows").length() == 3 && o.getJSONArray("hours").length() == 24 && o.getJSONArray("nights").length() == 7, "whole answer");
 }
        // A saved forecast still answers days later, then says it can't
        i = in(noon, 8, 25, 1); JSONObject o = Model.run(Model.In.of(new JSONObject(i.json().toString())), noon); ok(o.toString().equals(Model.run(i, noon).toString()), "saves and loads"); ok(Model.run(i, noon + 20 * D).getJSONObject("main").getInt("level") == -1, "too old");
        // Station reading fades out over 6 hours
        i.obsAt = noon; i.dWind = 4; ok(Math.abs(i.weather(noon, true)[2] - 5) < 0.01 && Math.abs(i.weather(noon + 3 * H, true)[2] - 3) < 0.01 && Math.abs(i.weather(noon + 7 * H, true)[2] - 1) < 0.01, "station fades");

        // Downloads, with made-up answers
        File dir = Files.createTempDirectory("mm").toFile(); byte[] grid = z(map(4)); final Set<String> down = new HashSet<>(); final int[] maps = {0}; long now = at("20270112", 15);
        Source.Web web = u -> {
            for (String d : down) if (u.contains(d)) throw new IOException("HTTP 503");
            if (u.contains("grid.Z")) { synchronized (maps) { maps[0]++; } return grid; }
            if (u.contains("api.open-meteo")) { JSONArray[] c = new JSONArray[5]; for (int k = 0; k < 5; k++) c[k] = new JSONArray(); for (long t = at("20270112", 0) - 32 * D; t < at("20270112", 0) + 9 * D; t += H) { c[0].put(t / 1000); c[1].put(25); c[2].put(75); c[3].put(2); c[4].put(0.5); }
                return new JSONObject().put("timezone", "Australia/Brisbane").put("hourly", new JSONObject().put("time", c[0]).put("temperature_2m", c[1]).put("relative_humidity_2m", c[2]).put("wind_speed_10m", c[3]).put("precipitation", c[4])).toString().getBytes(); }
            if (u.contains("met.no")) { JSONArray l = new JSONArray(); for (int k = 0; k < 200; k++) l.put(new JSONObject().put("time", Model.f(TimeZone.getTimeZone("UTC"), "yyyy-MM-dd'T'HH:mm:ss'Z'", now + k * H)).put("data", new JSONObject().put("instant", new JSONObject().put("details", new JSONObject().put("air_temperature", 24).put("relative_humidity", 80).put("wind_speed", 2))))); return new JSONObject().put("properties", new JSONObject().put("timeseries", l)).toString().getBytes(); }
            if (u.contains("60920.xml")) return "<station wmo-id=\"1\" lat=\"-27.16\" lon=\"152.96\" description=\"PORTABLE X\"/><station wmo-id=\"95566\" lat=\"-26.96\" lon=\"152.96\" description=\"Beerburrum\">".getBytes();
            if (u.contains("95566.json")) return ("{\"observations\":{\"data\":[{\"aifstime_utc\":\"20270112050000\",\"air_temp\":27.0,\"rel_hum\":60,\"wind_spd_kmh\":18}]}}").getBytes();
            throw new IOException("HTTP 404");
        };
        i = Source.load(web, dir, -27.158, 152.957, "Burpengary", now); ok(i.mapDays == 32 && i.rain.lastEntry().getValue() == 4 && Math.abs(i.warmth - 25) < 0.01, "map wins over the model"); ok(i.station.startsWith("Beerburrum") && Math.abs(i.dTemp - 2) < 0.01 && Math.abs(i.dWind - 3) < 0.01, "station");
        ok(maps[0] == 32, "" + maps[0]); for (File f : dir.listFiles()) f.setLastModified(now);  Source.load(web, dir, -27.158, 152.957, "Burpengary", now); ok(maps[0] == 32, "maps are kept"); 
        down.add("grid.Z"); dir = Files.createTempDirectory("mm").toFile(); i = Source.load(web, dir, -27.158, 152.957, "B", now); ok(i.mapDays == 0 && i.rain.size() >= 30 && i.rain.lastEntry().getValue() == 12, "model fills in: " + i.rain.size());
        down.clear(); down.add("api.open-meteo"); down.add("60920"); dir = Files.createTempDirectory("mm").toFile(); i = Source.load(web, dir, -27.158, 152.957, "B", now); ok(i.warmth == 24 && i.station.isEmpty() && Model.run(i, now).getJSONObject("main").getInt("level") >= 0, "MET Norway fills in");
        down.add("met.no"); try { Source.load(web, dir, -27.158, 152.957, "B", now); ok(false, "should fail"); } catch (IOException e) { ok(e.getMessage().startsWith("Couldn't reach"), e.getMessage()); }
        ok(Grid.at(grid, 10, 150) == null && Grid.at(grid, -27.158, 152.957) == 4, "grid");
        for (int k = 0; k + 3 < a.length; k += 4) ok(Math.abs(Grid.at(Files.readAllBytes(new File(a[k]).toPath()), Double.parseDouble(a[k + 1]), Double.parseDouble(a[k + 2])) - Double.parseDouble(a[k + 3])) < 0.06, "real map " + a[k]);
        // Answers for test/ui.js to draw
        String out = System.getProperty("out");
        if (out != null) for (Object[] x : new Object[][]{{"yes", "20270112", 9.0, 8.0, 25.0, 1.0}, {"maybe", "20270112", 23.0, 1.5, 24.0, 1.5}, {"no", "20260710", 17.5, 1.0, 14.0, 4.0}, {"windy", "20270102", 15.0, 6.0, 26.0, 9.0}}) {
            long t = at((String) x[1], (double) x[2]); Files.write(new File(out, x[0] + ".json").toPath(), Model.run(in(t, (double) x[3], (double) x[4], (double) x[5]), t).toString().getBytes("UTF-8"));
        }
        System.out.println(n + " checks passed");
    }
}
