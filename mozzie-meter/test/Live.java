package au.dave.mozziemeter;
import java.io.File; import java.nio.file.Files; import org.json.*;
/** Runs the real download and model for a place: java au.dave.mozziemeter.Live lat lon name folder */
public class Live { public static void main(String[] a) throws Exception {
    File d = new File(a[3]); d.mkdirs(); long now = System.currentTimeMillis();
    Source.Web w = u -> { try { return Source.get(u); } catch (Exception e) { System.err.println(e.getMessage() + " " + u.replaceAll("\\?.*", "")); throw e; } };
    Model.In in = Source.load(w, d, Double.parseDouble(a[0]), Double.parseDouble(a[1]), a[2], now); if (in.tz.isEmpty()) in.tz = "Australia/Brisbane";
    Files.write(new File(d, "in_" + a[2] + ".json").toPath(), in.json().toString().getBytes());
    in = Model.In.of(in.json());
    System.out.println(in.rain.size() + " days of rain, " + in.mapDays + " from the map: " + in.rain.values()); System.out.printf("warmth %.1f obs %s dT %.1f dRh %.0f dW %.1f%n", in.warmth, in.station, in.dTemp, in.dRh, in.dWind);
    JSONObject r = Model.run(in, now); Files.write(new File(d, "live_" + a[2] + ".json").toPath(), r.toString().getBytes("UTF-8")); System.out.println(r.toString(1));
} }
