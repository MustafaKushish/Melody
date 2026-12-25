package de.melody.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Rings: plays the chosen station or playlist, or the phone's own alarm sound if that doesn't start in time. */
@OptIn(markerClass = UnstableApi.class)
public final class AlarmService extends Service {
    static final String STOP = "stop", SNOOZE = "snooze";
    private static final String CHANNEL = "alarm";
    private static final int NOTE = 7;
    private static final long WAIT = 12_000, LONGEST = 30 * 60_000;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private ExoPlayer music;
    private MediaPlayer ringtone;
    private ToneGenerator tone;
    private Vibrator vibrator;
    private String id = "";
    static volatile String ringing; // text for the alarm screen, null = silent

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
        String action = i == null ? STOP : i.getAction();
        if (STOP.equals(action) || SNOOZE.equals(action)) {
            if (SNOOZE.equals(action) && ringing != null) {
                new Store(this).setSnooze(id, System.currentTimeMillis() + Alarms.SNOOZE);
                Alarms.schedule(this);
            }
            stopSelf();
            return START_NOT_STICKY;
        }
        silence();
        id = String.valueOf(i.getStringExtra("id"));
        JSONObject a = Alarms.find(new Store(this), id);
        ringing = a == null ? "" : a.optString("name");
        Notification n = note(a == null ? "" : a.optString("time"), ringing);
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTE, n);
        WebLink.command("pause", 0); // Melody itself may still be playing
        vibrate();
        List<MediaItem> songs = songs(a);
        if (songs.isEmpty()) ringtone(false); else play(songs);
        handler.postDelayed(this::stopSelf, LONGEST);
        return START_NOT_STICKY;
    }

    static List<MediaItem> songs(JSONObject a) {
        List<MediaItem> out = new ArrayList<>();
        JSONArray l = a == null ? null : a.optJSONArray("songs");
        for (int k = 0; l != null && k < l.length(); k++) {
            Uri u = Library.address(l.optJSONObject(k) == null ? "" : l.optJSONObject(k).optString("url"));
            if (u != null) out.add(MediaItem.fromUri(u));
        }
        return out;
    }

    private void play(List<MediaItem> songs) {
        music = new ExoPlayer.Builder(this)
                .setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder().setUsage(C.USAGE_ALARM).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), false)
                .setWakeMode(C.WAKE_MODE_NETWORK).build();
        Runnable late = () -> ringtone(true);
        music.addListener(new Player.Listener() {
            @Override public void onIsPlayingChanged(boolean playing) {
                handler.removeCallbacks(late);
                if (!playing) handler.postDelayed(late, WAIT); // the stream may break off later as well
            }
            @Override public void onPlayerError(PlaybackException e) {
                handler.removeCallbacks(late);
                ringtone(true);
            }
        });
        handler.postDelayed(late, WAIT);
        music.setMediaItems(songs);
        music.setShuffleModeEnabled(songs.size() > 1);
        music.setRepeatMode(Player.REPEAT_MODE_ALL);
        louder(0);
        music.prepare();
        music.play();
    }

    private void louder(int step) {
        if (music == null) return;
        music.setVolume(Math.min(1f, 0.2f + step * 0.04f));
        if (step < 20) handler.postDelayed(() -> louder(step + 1), 1000);
    }

    private void ringtone(boolean instead) {
        if (ringtone != null || tone != null) return;
        if (music != null) { music.release(); music = null; }
        if (instead) {
            ringing = getString(R.string.alarm_ringtone);
            JSONObject a = Alarms.find(new Store(this), id);
            getSystemService(NotificationManager.class).notify(NOTE, note(a == null ? "" : a.optString("time"), ringing));
        }
        Uri uri = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM);
        if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        MediaPlayer p = new MediaPlayer();
        try {
            p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            p.setDataSource(this, uri);
            p.setLooping(true);
            p.prepare();
            p.start();
            ringtone = p;
        } catch (Exception e) { // no ringtone on this phone, or it can't be read
            p.release();
            beep();
        }
    }
    private void beep() {
        try { tone = new ToneGenerator(android.media.AudioManager.STREAM_ALARM, 100); } catch (RuntimeException e) { return; }
        Runnable again = new Runnable() {
            @Override public void run() {
                if (tone == null) return;
                tone.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 1000);
                handler.postDelayed(this, 2000);
            }
        };
        again.run();
    }

    private void vibrate() {
        vibrator = getSystemService(Vibrator.class);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        vibrator.vibrate(VibrationEffect.createWaveform(new long[] {0, 400, 1200}, 0), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
    }

    private Notification note(String time, String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.alarm_channel), NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(null, null); // the service makes the sound
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
        PendingIntent screen = PendingIntent.getActivity(this, 3, new Intent(this, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.accent))
                .setContentTitle(getString(R.string.alarm_title, time)).setContentText(text).setCategory(Notification.CATEGORY_ALARM).setOngoing(true).setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC).setContentIntent(screen).setFullScreenIntent(screen, true)
                .addAction(new Notification.Action.Builder(null, getString(R.string.alarm_snooze), press(SNOOZE, 4)).build())
                .addAction(new Notification.Action.Builder(null, getString(R.string.alarm_off), press(STOP, 5)).build()).build();
    }
    private PendingIntent press(String action, int code) {
        return PendingIntent.getService(this, code, new Intent(this, AlarmService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
    }

    private void silence() {
        handler.removeCallbacksAndMessages(null);
        if (music != null) { music.release(); music = null; }
        if (ringtone != null) { ringtone.release(); ringtone = null; }
        if (tone != null) { tone.release(); tone = null; }
        if (vibrator != null) vibrator.cancel();
    }
    @Override public void onDestroy() {
        ringing = null;
        silence();
        super.onDestroy();
    }
}
