package au.dave.nexttrain;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import java.io.OutputStream;
import org.json.JSONObject;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    static final int VERSION_CODE = __VC__;
    static final String UPDATE_BASE = "__UPDATE_BASE__";
    static final String RT_URL = "https://gtfsrt.api.translink.com.au/api/realtime/SEQ/TripUpdates/Rail";
    WebView web;
    Handler ui = new Handler(Looper.getMainLooper());
    boolean wantLocation = false;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.onBack && window.onBack()", v -> {
            if (!"true".equals(v)) MainActivity.super.onBackPressed();
        });
    }

    void js(String code) { ui.post(() -> web.evaluateJavascript(code, null)); }

    boolean hasPerm() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        if (code == 2) return;
        if (hasPerm()) { locate(); onResume(); }
        else js("onLocationError('Location permission is off. Choose a station instead, or allow location in Settings.')");
    }

    void locate() {
        if (!hasPerm()) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
            return;
        }
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        Location best = null;
        try {
            for (String pr : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(pr);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
        } catch (SecurityException e) { }
        if (best != null && System.currentTimeMillis() - best.getTime() < 2 * 60 * 1000) { send(best); return; }
        if (best != null) send(best); // show something now, then refine
        String prov = lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER
            : lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER : null;
        if (prov == null) {
            if (best == null) js("onLocationError('Location is turned off on this phone. Turn it on, or choose a station.')");
            return;
        }
        final boolean[] done = {false};
        final LocationListener ll = new LocationListener() {
            public void onLocationChanged(Location l) { if (!done[0]) { done[0] = true; send(l); lm.removeUpdates(this); } }
            public void onStatusChanged(String p, int st, Bundle x) { }
            public void onProviderEnabled(String p) { }
            public void onProviderDisabled(String p) { }
        };
        try {
            lm.requestLocationUpdates(prov, 0, 0, ll, Looper.getMainLooper());
            if (!prov.equals(LocationManager.NETWORK_PROVIDER) && lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 0, 0, ll, Looper.getMainLooper());
        } catch (SecurityException e) { }
        final Location fb = best;
        ui.postDelayed(() -> {
            if (!done[0]) { done[0] = true; lm.removeUpdates(ll);
                if (fb == null) js("onLocationError('Could not find your location. Choose a station instead.')"); }
        }, 20000);
    }

    void askNotify() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
            ui.post(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 2));
    }

    static byte[] get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "NextTrainPersonal/1.0");
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        InputStream in = c.getInputStream();
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }

    // While the app is on screen, follow the phone's position so we can tell if you're on a train.
    LocationListener mover;
    @Override protected void onResume() {
        super.onResume();
        if (!hasPerm() || mover != null) return;
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        mover = new LocationListener() {
            public void onLocationChanged(Location l) {
                js("window.onMove && onMove(" + l.getLatitude() + "," + l.getLongitude() + "," + (l.hasSpeed() ? l.getSpeed() : -1) + "," + l.getAccuracy() + "," + System.currentTimeMillis() + ")");
            }
            public void onStatusChanged(String p, int st, Bundle x) { }
            public void onProviderEnabled(String p) { }
            public void onProviderDisabled(String p) { }
        };
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000, 0, mover, Looper.getMainLooper());
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 8000, 0, mover, Looper.getMainLooper());
        } catch (SecurityException e) { mover = null; }
    }
    @Override protected void onPause() {
        super.onPause();
        if (mover != null) { ((LocationManager) getSystemService(Context.LOCATION_SERVICE)).removeUpdates(mover); mover = null; }
    }

    void send(Location l) { js("onLocation(" + l.getLatitude() + "," + l.getLongitude() + "," + l.getAccuracy() + ")"); }

    class Bridge {
        @JavascriptInterface public void setReminder(int id, long at, String title, String text) {
            askNotify();
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            PendingIntent pi = ReminderReceiver.pending(MainActivity.this, id, title, text);
            am.cancel(pi);
            try {
                if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } catch (SecurityException e) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        }
        @JavascriptInterface public void cancelReminder(int id) {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            am.cancel(ReminderReceiver.pending(MainActivity.this, id, "", ""));
        }
        @JavascriptInterface public void showNow(int id, String title, String text) {
            askNotify();
            ReminderReceiver.show(MainActivity.this, id, title, text);
        }
        @JavascriptInterface public void askNotify() { MainActivity.this.askNotify(); }
        @JavascriptInterface public String status() {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            boolean notify = nm.areNotificationsEnabled();
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel(ReminderReceiver.CH);
                if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) notify = false;
            }
            boolean exact = true;
            if (Build.VERSION.SDK_INT >= 31) exact = ((AlarmManager) getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
            return "{\"notify\":" + notify + ",\"exact\":" + exact + ",\"version\":" + VERSION_CODE + "}";
        }
        @JavascriptInterface public void openSettings(String which) {
            ui.post(() -> {
                try {
                    Intent i;
                    if ("alarm".equals(which) && Build.VERSION.SDK_INT >= 31)
                        i = new Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM", Uri.parse("package:" + getPackageName()));
                    else if ("install".equals(which))
                        i = new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + getPackageName()));
                    else if (Build.VERSION.SDK_INT >= 26)
                        i = new Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
                    else
                        i = new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Exception e) { }
            });
        }
        @JavascriptInterface public int versionCode() { return VERSION_CODE; }
        @JavascriptInterface public void checkUpdate() {
            if (UPDATE_BASE.startsWith("__")) return;
            new Thread(() -> {
                try {
                    byte[] b = get(UPDATE_BASE + "version.json?t=" + System.currentTimeMillis());
                    js("onUpdateInfo(" + JSONObject.quote(new String(b, "UTF-8")) + ")");
                } catch (Exception e) { }
            }).start();
        }
        @JavascriptInterface public void installUpdate(String file) {
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                js("onUpdateProgress('Allow Next Train to install updates, then come back and tap Update again.')");
                openSettings("install");
                return;
            }
            new Thread(() -> {
                try {
                    js("onUpdateProgress('Downloading update…')");
                    byte[] apk = get(UPDATE_BASE + file + "?t=" + System.currentTimeMillis());
                    PackageInstaller pi = getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    sp.setAppPackageName(getPackageName());
                    int sid = pi.createSession(sp);
                    PackageInstaller.Session ses = pi.openSession(sid);
                    OutputStream out = ses.openWrite("update.apk", 0, apk.length);
                    out.write(apk); ses.fsync(out); out.close();
                    Intent i = new Intent(MainActivity.this, InstallReceiver.class);
                    int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 /* FLAG_MUTABLE */ : 0);
                    PendingIntent p = PendingIntent.getBroadcast(MainActivity.this, sid, i, fl);
                    ses.commit(p.getIntentSender());
                    ses.close();
                    js("onUpdateProgress('Tap Update on the next screen to finish.')");
                } catch (Exception e) {
                    js("onUpdateProgress(" + JSONObject.quote("Update failed: " + e.getMessage()) + ")");
                }
            }).start();
        }
        @JavascriptInterface public void getLocation() { ui.post(MainActivity.this::locate); }
        @JavascriptInterface public void fetchRealtime() {
            new Thread(() -> {
                try {
                    String b64 = Base64.encodeToString(get(RT_URL), Base64.NO_WRAP);
                    js("onRealtime('" + b64 + "')");
                } catch (Exception e) {
                    js("onRealtimeError()");
                }
            }).start();
        }
    }
}
