package au.dave.mozziemeter;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import org.json.JSONObject;

/** The home screen widget. Android redraws it every half hour from saved weather; Refresh downloads new weather. */
public class MeterWidget extends AppWidgetProvider {
    @Override public void onEnabled(Context c) { Refresh.plan(c); }
    @Override public void onDisabled(Context c) { Refresh.stop(c); }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        final PendingResult r = goAsync();
        new Thread(() -> { try { drawAll(c); } finally { r.finish(); } }).start();
    }
    static ComponentName me(Context c) { return new ComponentName(c, MeterWidget.class); }
    static boolean any(Context c) { return AppWidgetManager.getInstance(c).getAppWidgetIds(me(c)).length > 0; }

    static void drawAll(Context c) {
        if (!any(c)) return;
        String top = "Repellent?", big = "–", sub = "Open the app to set your place"; int level = -1;
        try {
            Model.In in = Store.inputs(c); long now = System.currentTimeMillis();
            if (in != null && now - in.at < 2 * Model.DAY) {
                JSONObject m = Model.run(in, now).getJSONObject("main"); level = m.getInt("level");
                top = "Repellent?"; big = level < 0 ? "–" : Model.ANSWER[level]; sub = m.getString("name") + ", " + in.name;
            } else if (Store.place(c) != null) sub = "Open the app to update";
        } catch (Exception e) { }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.top, top); v.setTextViewText(R.id.big, big); v.setTextViewText(R.id.sub, sub);
        v.setInt(R.id.box, "setBackgroundResource", level == 2 ? R.drawable.w_yes : level == 1 ? R.drawable.w_maybe : level == 0 ? R.drawable.w_no : R.drawable.w_none);
        int ink = level == 1 ? 0xff241a00 : 0xffffffff; for (int id : new int[]{R.id.top, R.id.big, R.id.sub}) v.setTextColor(id, ink);
        v.setOnClickPendingIntent(R.id.box, PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager.getInstance(c).updateAppWidget(me(c), v);
    }
}
