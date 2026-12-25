package de.melody.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.widget.TextView;

/** The screen that appears when the alarm rings, also above the lock screen. */
public final class AlarmActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView name;
    private final Runnable look = new Runnable() {
        @Override public void run() {
            if (AlarmService.ringing == null) { finish(); return; } // stopped from the notification
            name.setText(AlarmService.ringing);
            handler.postDelayed(this, 1000);
        }
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT < 27) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setContentView(R.layout.alarm);
        Insets.apply(findViewById(R.id.root), 24);
        name = findViewById(R.id.name);
        findViewById(R.id.off).setOnClickListener(v -> press(AlarmService.STOP));
        findViewById(R.id.snooze).setOnClickListener(v -> press(AlarmService.SNOOZE));
    }
    private void press(String action) {
        if (AlarmService.ringing != null) startService(new Intent(this, AlarmService.class).setAction(action));
        finish();
    }
    @Override protected void onStart() { super.onStart(); look.run(); }
    @Override protected void onStop() { super.onStop(); handler.removeCallbacks(look); }
}
