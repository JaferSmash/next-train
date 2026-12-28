package au.dave.whalewatch;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Checks the forecast about every 3 hours, even when the app is closed and after a restart, and notifies between 7 am and 8 pm. */
public class AlertJob extends JobService {
    static final int JOB = 1;
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("alerts", 0); }

    static void save(Context c, String json) {
        String old = prefs(c).getString("cfg", "");
        boolean on = false, was = false;
        try { on = new JSONObject(json).getBoolean("on"); was = !old.isEmpty() && new JSONObject(old).getBoolean("on"); } catch (Exception e) { }
        SharedPreferences.Editor ed = prefs(c).edit().putString("cfg", json);
        if (!on) ed.remove("sent").remove("lastSeen"); // starting again later starts fresh
        ed.apply();
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (!on) js.cancel(JOB);
        else if (!was || js.getPendingJob(JOB) == null)
            js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, AlertJob.class)).setPeriodic(3 * Core.H).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { try { check(); } catch (Exception e) { } jobFinished(p, false); }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    void check() throws Exception {
        long now = System.currentTimeMillis(), hour = Math.floorMod(now + 10 * Core.H, Core.D) / Core.H;
        if (hour < 7 || hour >= 20) return;
        JSONObject cfg = new JSONObject(prefs(this).getString("cfg", "{\"on\":false}")); if (!cfg.getBoolean("on")) return;
        JSONArray sites = cfg.getJSONArray("sites"); if (sites.length() == 0) return;
        long today = Core.day(now, false), first = cfg.getLong("first");
        if (cfg.getBoolean("season") && today >= first - 14 && today <= first + 14 && prefs(this).getLong("season", 0) != first) {
            show(this, 4, "Whale season is about to start", "The first humpbacks usually pass your lookouts around now. Numbers build through June.");
            prefs(this).edit().putLong("season", first).apply();
        }
        double lat = sites.getJSONObject(0).getDouble("lat");
        if (Math.max(Core.traffic(today, lat), Core.traffic(today + 7, lat)) >= Core.FIRST) {
            JSONObject sent = new JSONObject(prefs(this).getString("sent", "{}"));
            List<Core.Note> notes = Core.plan(cfg, weather(cfg), sent, now);
            for (Core.Note n : notes) show(this, n.id, n.title, n.text);
            prefs(this).edit().putString("sent", sent.toString()).apply();
        }
        if (cfg.getBoolean("sightings")) {
            long[] last = {prefs(this).getLong("lastSeen", 0)};
            Core.Note n = Core.sighting(cfg, MainActivity.load(cfg.getString("sightUrl")), last, now);
            if (n != null) show(this, n.id, n.title, n.text);
            prefs(this).edit().putLong("lastSeen", Math.max(1, last[0])).apply();
        }
    }

    static Map<String, Map<Long, Core.Hour>> weather(JSONObject cfg) throws Exception {
        JSONArray met = cfg.getJSONArray("metUrls"), sites = cfg.getJSONArray("sites"); List<Map<Long, Core.Hour>> base = null;
        try { base = Core.parseOpen(MainActivity.load(cfg.getString("openUrl"))); } catch (Exception e) { }
        if (base == null) {
            base = new ArrayList<>();
            for (int i = 0; i < met.length(); i++) { Map<Long, Core.Hour> m = new HashMap<>(); try { m = Core.parseMet(MainActivity.load(met.getString(i))); } catch (Exception e) { } base.add(m); }
        }
        try { Core.addMarine(base, MainActivity.load(cfg.getString("marineUrl"))); } catch (Exception e) { }
        Map<String, String> xml = new HashMap<>(); Map<String, Map<Long, Core.Hour>> out = new HashMap<>();
        for (int i = 0; i < sites.length(); i++) {
            JSONObject s = sites.getJSONObject(i); String u = s.getString("bomUrl");
            if (!xml.containsKey(u)) { String x = ""; try { x = MainActivity.load(u); } catch (Exception e) { } xml.put(u, x); }
            out.put(s.getString("id"), Core.combine(base.get(s.getInt("p")), Core.parseBom(xml.get(u), s.getString("zone")), s.getBoolean("nsw")));
        }
        return out;
    }

    static void show(Context c, int id, String title, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("whales", "Whale alerts", NotificationManager.IMPORTANCE_HIGH));
            b = new Notification.Builder(c, "whales");
        } else b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        b.setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        nm.notify(id, b.build());
    }
}
