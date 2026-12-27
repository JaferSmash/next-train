package au.dave.mozziemeter;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import org.json.JSONObject;

/** The chosen place and the last weather downloaded for it, shared by the app and the widget. */
class Store {
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("app", 0); }
    static JSONObject place(Context c) {
        String s = prefs(c).getString("place", null);
        try { return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }
    static void setPlace(Context c, double lat, double lon, String name, boolean gps) {
        try { prefs(c).edit().putString("place", new JSONObject().put("lat", lat).put("lon", lon).put("name", name).put("gps", gps).toString()).commit(); } catch (Exception e) { }
    }
    static boolean near(JSONObject p, Model.In in) { return Model.km(p.optDouble("lat"), p.optDouble("lon"), in.lat, in.lon) < 2; }
    private static File file(Context c) { return new File(c.getFilesDir(), "weather.json"); }

    /** Null if nothing has been downloaded for this place yet */
    static Model.In inputs(Context c) {
        JSONObject p = place(c); File f = file(c); if (p == null || !f.exists()) return null;
        try { Model.In in = Model.In.of(Source.json(Source.read(f))); if (!near(p, in)) return null; in.name = p.optString("name"); return in; } catch (Exception e) { return null; }
    }
    static void load(Context c) throws Exception {
        JSONObject p = place(c); if (p == null) return;
        Model.In in = Source.load(Source.WEB, c.getFilesDir(), p.getDouble("lat"), p.getDouble("lon"), p.getString("name"), System.currentTimeMillis());
        JSONObject now = place(c);
        if (now != null && near(now, in)) Source.write(file(c), in.json().toString().getBytes("UTF-8")); // the place may have changed meanwhile
    }
}
