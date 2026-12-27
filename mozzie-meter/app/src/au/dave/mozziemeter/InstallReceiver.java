package au.dave.mozziemeter;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

public class InstallReceiver extends BroadcastReceiver {
    static void refuse(Context c, int version) { c.getSharedPreferences("updates", 0).edit().putInt("refused", version).apply(); }

    @Override public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -999), quiet = i.getIntExtra("quietVersion", 0);
        if (st == PackageInstaller.STATUS_SUCCESS) return;
        if (quiet != 0) { // don't interrupt; the app shows an Update button next time it's opened
            refuse(c, quiet);
            if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                try { c.getPackageManager().getPackageInstaller().abandonSession(i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, 0)); }
                catch (Exception e) { }
            }
            return;
        }
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = (Intent) i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(confirm); }
        } else {
            String msg = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            Toast.makeText(c, "Update didn't install" + (msg != null ? ": " + msg : ""), Toast.LENGTH_LONG).show();
        }
    }
}
