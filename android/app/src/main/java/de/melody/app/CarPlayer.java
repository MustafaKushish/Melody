package de.melody.app;

import android.content.Context;
import android.media.AudioManager;
import android.os.Handler;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;

/**
 * The native player for the car. Since Android 15 only an app in the foreground may ask for the loudspeaker (audio focus), but the media
 * service moves to the foreground only once something plays. With the app closed the first attempt is therefore refused. Then the player
 * starts without asking, which brings the service to the foreground, and asks again right after that.
 */
@OptIn(markerClass = UnstableApi.class)
final class CarPlayer extends ForwardingPlayer {
    static final AudioAttributes MUSIC = new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build();
    private static final long LOOK = 250, ASK_AGAIN = 700;
    private final ExoPlayer player;
    private final AudioManager audio;
    private final Handler handler;
    private boolean wanted;

    CarPlayer(Context c, ExoPlayer player) {
        super(player);
        this.player = player;
        audio = c.getSystemService(AudioManager.class);
        handler = new Handler(player.getApplicationLooper());
    }

    @Override public void play() { setPlayWhenReady(true); }
    @Override public void pause() { setPlayWhenReady(false); }
    @Override public void stop() { forget(); super.stop(); }
    @Override public void setPlayWhenReady(boolean play) {
        forget();
        super.setPlayWhenReady(play);
        wanted = play;
        if (play) handler.postDelayed(this::look, LOOK);
    }
    private void forget() {
        wanted = false;
        handler.removeCallbacksAndMessages(null);
        player.setAudioAttributes(MUSIC, true);
    }
    private void look() {
        if (!wanted || player.getPlayWhenReady() || audio.getMode() != AudioManager.MODE_NORMAL) return; // plays, or somebody is on the phone
        player.setAudioAttributes(MUSIC, false);
        player.play();
        handler.postDelayed(() -> player.setAudioAttributes(MUSIC, true), ASK_AGAIN); // refused again: the player pauses
    }
    @Override public void release() { handler.removeCallbacksAndMessages(null); super.release(); }
}
