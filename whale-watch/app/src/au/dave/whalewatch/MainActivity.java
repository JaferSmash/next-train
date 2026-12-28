package au.dave.whalewatch;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

public class MainActivity extends Activity {
    static final int VERSION_CODE = __VC__;
    static final String UPDATE_BASE = "__UPDATE_BASE__";
    // The app may only ask for data from these services.
    static final List<String> HOSTS = Arrays.asList("api.open-meteo.com", "marine-api.open-meteo.com",
        "geocoding-api.open-meteo.com", "reg.bom.gov.au", "api.met.no", "api.inaturalist.org");
    WebView web;
    Handler ui = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onResume() { super.onResume(); js("window.onShow && onShow()"); }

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
        if (code == 2) { js("window.onShow && onShow()"); return; }
        if (hasPerm()) locate();
        else js("onLocationError('Location permission is off. Search for a place instead, or allow location in Settings.')");
    }

    void locate() {
        if (!hasPerm()) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
            return;
        }
        final LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        Location best = null;
        try {
            for (String pr : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(pr);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
        } catch (SecurityException e) { }
        // A fix within 100 m is good enough. Otherwise take the best one that arrives in 8 seconds, or the first within 25.
        if (best != null && System.currentTimeMillis() - best.getTime() < 2 * 60 * 1000 && best.getAccuracy() <= 100) { send(best); return; }
        final Location old = best;
        final Location[] got = new Location[1];
        final boolean[] state = {false, false}; // finished, 8 seconds passed
        final LocationListener ll = new LocationListener() {
            public void onLocationChanged(Location l) {
                if (state[0]) return;
                if (got[0] == null || l.getAccuracy() < got[0].getAccuracy()) got[0] = l;
                if (got[0].getAccuracy() <= 100 || state[1]) { state[0] = true; lm.removeUpdates(this); send(got[0]); }
            }
            public void onStatusChanged(String p, int st, Bundle x) { }
            public void onProviderEnabled(String p) { }
            public void onProviderDisabled(String p) { }
        };
        boolean any = false;
        for (String pr : new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}) {
            try {
                if (lm.isProviderEnabled(pr)) { lm.requestLocationUpdates(pr, 0, 0, ll, Looper.getMainLooper()); any = true; }
            } catch (SecurityException | IllegalArgumentException e) { }
        }
        if (!any) { js("onLocationError('Location is turned off on this phone. Turn it on, or search for a place.')"); return; }
        ui.postDelayed(() -> {
            state[1] = true;
            if (!state[0] && got[0] != null) { state[0] = true; lm.removeUpdates(ll); send(got[0]); }
        }, 8000);
        ui.postDelayed(() -> {
            if (state[0]) return;
            state[0] = true; lm.removeUpdates(ll);
            if (old != null && System.currentTimeMillis() - old.getTime() < 60 * 60 * 1000) send(old);
            else js("onLocationError('Could not find your location. Try again near a window, or search for a place.')");
        }, 25000);
    }

    void send(Location l) {
        final double la = l.getLatitude(), lo = l.getLongitude();
        new Thread(() -> {
            String name = "";
            try {
                List<Address> a = new Geocoder(this, Locale.getDefault()).getFromLocation(la, lo, 1);
                if (a != null && !a.isEmpty()) {
                    Address x = a.get(0);
                    name = x.getLocality() != null ? x.getLocality() : x.getSubAdminArea() != null ? x.getSubAdminArea() : "";
                }
            } catch (Exception e) { }
            js("onLocation(" + la + "," + lo + "," + JSONObject.quote(name) + ")");
        }).start();
    }

    static String load(String url) throws Exception {
        URL u = new URL(url);
        if (!"https".equals(u.getProtocol()) || !HOSTS.contains(u.getHost())) throw new Exception("Host not allowed");
        return new String(get(url), "UTF-8");
    }

    static byte[] get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "WhaleWatchPersonal/1.0");
        try {
            int st = c.getResponseCode();
            if (st != 200) throw new Exception("HTTP " + st);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            in.close();
            return bo.toByteArray();
        } finally { c.disconnect(); }
    }

    class Bridge {
        @JavascriptInterface public void getLocation() { ui.post(MainActivity.this::locate); }
        @JavascriptInterface public void fetch(int id, String url) {
            new Thread(() -> {
                try { js("onFetch(" + id + ",true," + JSONObject.quote(load(url)) + ")"); }
                catch (Exception e) { js("onFetch(" + id + ",false," + JSONObject.quote(String.valueOf(e.getMessage())) + ")"); }
            }).start();
        }
        // Opens a web page, map or app outside Whale Watch
        @JavascriptInterface public void open(String url) {
            if (!url.startsWith("https://") && !url.startsWith("geo:")) return;
            ui.post(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (Exception e) { js("onNote('No app on this phone can open that.')"); }
            });
        }
        // Alert settings are kept here too, because the background check runs without the page
        @JavascriptInterface public void setAlerts(String json) { AlertJob.save(MainActivity.this, json); }
        @JavascriptInterface public boolean canNotify() { return ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).areNotificationsEnabled(); }
        @JavascriptInterface public void askNotify() {
            ui.post(() -> {
                if (Build.VERSION.SDK_INT >= 33 && !canNotify() && !asked) { asked = true; requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 2); return; }
                try { startActivity(new Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", getPackageName())); }
                catch (Exception e) { }
            });
        }
        @JavascriptInterface public void testAlert() { AlertJob.show(MainActivity.this, 99, "Test alert from Whale Watch", "Alerts can reach you. Real ones name the lookout, the day and the best hours."); }
        @JavascriptInterface public int versionCode() { return VERSION_CODE; }
        // Whether Android lets this app install its own updates, and whether it can do that without asking each time
        @JavascriptInterface public boolean canInstall() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }
        @JavascriptInterface public boolean canInstallQuietly() { return Build.VERSION.SDK_INT >= 31; }
        // The version whose quiet install Android refused, so the app can offer the button instead
        @JavascriptInterface public int refused() { return getSharedPreferences("updates", 0).getInt("refused", 0); }
        @JavascriptInterface public void allowInstalls() {
            ui.post(() -> {
                try { startActivity(new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + getPackageName()))); }
                catch (Exception e) { }
            });
        }
        @JavascriptInterface public void checkUpdate() {
            if (UPDATE_BASE.startsWith("__")) return;
            new Thread(() -> {
                try {
                    byte[] b = get(UPDATE_BASE + "version.json?t=" + System.currentTimeMillis());
                    js("onUpdateInfo(" + JSONObject.quote(new String(b, "UTF-8")) + ")");
                } catch (Exception e) { }
            }).start();
        }
        // Quiet update: download now, install when the app leaves the screen, because installing closes it.
        @JavascriptInterface public void prepareUpdate(String file, int version) {
            synchronized (MainActivity.this) { if (preparing || ready != 0) return; preparing = true; }
            new Thread(() -> {
                int sid = 0;
                try { sid = stage(file, true); } catch (Exception e) { }
                final int s = sid;
                ui.post(() -> { preparing = false; ready = s; readyVersion = version; if (s != 0 && !visible) installReady(); });
            }).start();
        }
        @JavascriptInterface public void installUpdate(String file) {
            if (!canInstall()) {
                js("onUpdateProgress('Allow Whale Watch to install updates, then come back and tap Update again.')");
                allowInstalls();
                return;
            }
            new Thread(() -> {
                try {
                    js("onUpdateProgress('Downloading update…')");
                    commit(stage(file, false), 0);
                    js("onUpdateProgress('Tap Update on the next screen to finish.')");
                } catch (Exception e) {
                    js("onUpdateProgress(" + JSONObject.quote("Update failed: " + e.getMessage()) + ")");
                }
            }).start();
        }
    }

    boolean asked = false, preparing = false, visible = false;
    int ready = 0, readyVersion = 0;

    @Override protected void onStart() { super.onStart(); visible = true; }
    @Override protected void onStop() { super.onStop(); visible = false; installReady(); }

    void installReady() {
        if (ready == 0) return;
        int s = ready; ready = 0;
        try { commit(s, readyVersion); } catch (Exception e) { InstallReceiver.refuse(this, readyVersion); }
    }

    // Downloads the new version into an install session and returns the session's number
    int stage(String file, boolean quiet) throws Exception {
        byte[] apk = get(UPDATE_BASE + file + "?t=" + System.currentTimeMillis());
        PackageInstaller pi = getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(getPackageName());
        if (quiet && Build.VERSION.SDK_INT >= 31) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int sid = pi.createSession(sp);
        try (PackageInstaller.Session ses = pi.openSession(sid)) {
            try (OutputStream out = ses.openWrite("update.apk", 0, apk.length)) { out.write(apk); ses.fsync(out); }
        } catch (Exception e) { pi.abandonSession(sid); throw e; }
        return sid;
    }

    // quietVersion is 0 when the person tapped Update and expects Android's own question
    void commit(int sid, int quietVersion) throws Exception {
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 /* FLAG_MUTABLE */ : 0);
        Intent i = new Intent(this, InstallReceiver.class).putExtra("quietVersion", quietVersion);
        try (PackageInstaller.Session ses = getPackageManager().getPackageInstaller().openSession(sid)) {
            ses.commit(PendingIntent.getBroadcast(this, sid, i, fl).getIntentSender());
        }
    }
}
