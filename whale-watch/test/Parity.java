package au.dave.whalewatch;
import java.nio.file.*; import java.util.*; import org.json.*;
/** Runs Core.java on the files parity.js made, and prints what it gets. */
public class Parity {
    static String f(String d, String n) throws Exception { return new String(Files.readAllBytes(Paths.get(d, n)), "UTF-8"); }
    public static void main(String[] a) throws Exception {
        JSONObject cfg = new JSONObject(f(a[0], "cfg.json")); long now = cfg.getLong("now"); JSONArray sites = cfg.getJSONArray("sites"), out = new JSONArray();
        for (String kind : new String[]{"open", "met"}) {
            List<Map<Long, Core.Hour>> base = new ArrayList<>();
            if (kind.equals("open")) { base = Core.parseOpen(f(a[0], "open.json")); Core.addMarine(base, f(a[0], "marine.json")); } else for (int i = 0; i < 10; i++) base.add(Core.parseMet(f(a[0], "met" + i + ".json")));
            Map<String, Map<Long, Core.Hour>> w = new HashMap<>();
            for (int i = 0; i < sites.length(); i++) {
                JSONObject s = sites.getJSONObject(i); Map<Long, Core.Hour> x = Core.combine(base.get(s.getInt("p")), Core.parseBom(f(a[0], s.getString("zone") + ".xml"), s.getString("zone")), s.getBoolean("nsw")); w.put(s.getString("id"), x);
                for (long d = Core.day(now, false); d < Core.day(now, false) + 8; d++) { Core.Best b = Core.dayAt(s, d, x, now); out.put(b == null ? "none" : String.format(Locale.US, "%s %d %d %d %.6f %.4f %.4f %s", s.getString("id"), d, b.rating, b.from, b.score, b.wind, b.rain, Double.isNaN(b.wave) ? "-" : String.format(Locale.US, "%.4f", b.wave))); }
            }
            JSONObject sent = new JSONObject();
            for (int k = 0; k < 2; k++) { JSONArray n = new JSONArray(); for (Core.Note x : Core.plan(cfg, w, sent, now)) n.put(x.title + "\n" + x.text); out.put("PLAN " + n); }
            for (Map<Long, Core.Hour> x : w.values()) for (Core.Hour h : x.values()) h.wind = 30; // a gale arrives
            for (int k = 0; k < 2; k++) { JSONArray n = new JSONArray(); for (Core.Note x : Core.plan(cfg, w, sent, now)) n.put(x.title + "\n" + x.text); out.put("GALE " + n); }
        }
        for (long seen : new long[]{0, 800, 903}) { long[] last = {seen}; Core.Note n = Core.sighting(cfg, f(a[0], "sights.json"), last, now); out.put("SEEN " + (n == null ? "nothing" : n.title + ". " + n.text) + " " + last[0]); }
        System.out.println(out);
    }
}
