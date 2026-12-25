package de.melody.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Rings when an alarm is due, and registers the alarms again after a restart, an update or a change of the clock. */
public final class AlarmReceiver extends BroadcastReceiver {
    static final String RING = "de.melody.app.RING";

    @Override public void onReceive(Context c, Intent i) {
        if (RING.equals(i.getAction()) && System.currentTimeMillis() - i.getLongExtra("at", 0) < Alarms.LATE) {
            c.startForegroundService(new Intent(c, AlarmService.class).putExtra("id", i.getStringExtra("id")));
        }
        Alarms.schedule(c);
    }
}
