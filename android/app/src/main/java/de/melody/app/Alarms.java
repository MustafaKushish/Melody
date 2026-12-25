package de.melody.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Keeps the next alarm registered with Android. Only one is registered at a time: the next one that is due. */
final class Alarms {
    static final long SNOOZE = 9 * 60_000L, LATE = 10 * 60_000L;
    private Alarms() {}

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    static JSONObject find(Store s, String id) {
        JSONArray all = s.alarms();
        for (int i = 0; i < all.length(); i++) {
            JSONObject a = all.optJSONObject(i);
            if (a != null && a.optString("id").equals(id)) return a;
        }
        return null;
    }

    /** Works out what rings next. Alarms that ring once are switched off when their time has passed. */
    static JSONObject plan(Store s, long now, ZoneId zone) {
        JSONArray all = s.alarms();
        String id = null;
        long best = 0;
        boolean changed = false;
        try {
            for (int i = 0; i < all.length(); i++) {
                JSONObject a = all.optJSONObject(i);
                if (a == null || !a.optBoolean("on")) continue;
                LocalTime time;
                try { time = LocalTime.parse(a.optString("time")); } catch (DateTimeParseException e) { continue; }
                Set<Integer> days = new HashSet<>();
                JSONArray d = a.optJSONArray("days");
                for (int k = 0; d != null && k < d.length(); k++) days.add(d.optInt(k));
                long at = AlarmTimes.next(now, zone, time, days);
                if (days.isEmpty()) {
                    long fixed = a.optLong("at");
                    if (fixed == 0) { a.put("at", at); changed = true; }
                    else if (fixed <= now) { a.put("on", false).put("at", 0); changed = true; continue; }
                    else at = fixed;
                }
                if (best == 0 || at < best) { best = at; id = a.optString("id"); }
            }
            if (changed) s.setAlarms(all);
            long snooze = s.snoozeAt();
            if (snooze > now && (best == 0 || snooze < best)) { best = snooze; id = s.snoozeId(); }
            return best == 0 ? null : new JSONObject().put("id", id).put("at", best);
        } catch (JSONException e) { return null; }
    }

    /** Registers the next alarm and returns its time, or 0 if there is none or Android does not allow it. */
    static long schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        JSONObject next = plan(new Store(c), System.currentTimeMillis(), ZoneId.systemDefault());
        if (next == null) { am.cancel(ring(c, null, 0)); return 0; }
        if (!allowed(c)) return 0;
        long at = next.optLong("at");
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class).putExtra("page", "alarm"), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, open), ring(c, next.optString("id"), at));
            return at;
        } catch (SecurityException e) { return 0; }
    }

    private static PendingIntent ring(Context c, String id, long at) {
        return PendingIntent.getBroadcast(c, 2, new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.RING).putExtra("id", id).putExtra("at", at), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
