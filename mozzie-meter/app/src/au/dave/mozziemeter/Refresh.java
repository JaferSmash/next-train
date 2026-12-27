package au.dave.mozziemeter;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Downloads new weather every 3 hours, only while the widget is on the home screen. */
public class Refresh extends JobService {
    static void plan(Context c) {
        JobScheduler j = c.getSystemService(JobScheduler.class);
        if (!MeterWidget.any(c)) return;
        for (JobInfo i : j.getAllPendingJobs()) if (i.getId() == 1) return;
        j.schedule(new JobInfo.Builder(1, new ComponentName(c, Refresh.class)).setPeriodic(3 * Model.H).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }
    static void stop(Context c) { c.getSystemService(JobScheduler.class).cancel(1); }
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try { Store.load(this); } catch (Exception e) { } // keeps the last weather, and tries again in 3 hours
            MeterWidget.drawAll(this); jobFinished(p, false);
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return false; }
}
