package de.melody.app;

import android.app.ActivityManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.SimpleBasePlayer;
import androidx.media3.common.util.UnstableApi;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import de.melody.app.WebLink.WebState;
import java.util.List;

/** Shows the player of the web page to Android as if it were a native one. Buttons are passed on to the page. */
@OptIn(markerClass = UnstableApi.class)
class WebPlayer extends SimpleBasePlayer {
    /** Music picked on the car screen is played by the native player. */
    interface Handover { void play(List<MediaItem> items, int start, long position); }
    private final Handover handover;
    private final Handler handler;
    private WebState s = WebState.NONE;
    private SettableFuture<Object> answer;
    private Runnable later; // a start that has not been passed on to the page yet
    private long handedOver = -10_000;

    WebPlayer(Looper looper, Handover handover) {
        super(looper);
        this.handover = handover;
        handler = new Handler(looper);
    }

    void update(WebState now) {
        s = now;
        if (later == null) done(); // otherwise this is an old report from before the start
        invalidateState();
    }

    @Override protected State getState() {
        Player.Commands.Builder can = new Player.Commands.Builder().addAll(COMMAND_PLAY_PAUSE, COMMAND_PREPARE, COMMAND_STOP, COMMAND_RELEASE, COMMAND_SET_MEDIA_ITEM, COMMAND_CHANGE_MEDIA_ITEMS,
                COMMAND_GET_CURRENT_MEDIA_ITEM, COMMAND_GET_TIMELINE, COMMAND_GET_METADATA, COMMAND_GET_AUDIO_ATTRIBUTES);
        if (s.many) can.addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM);
        if (s.duration > 0) can.addAll(COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, COMMAND_SEEK_BACK, COMMAND_SEEK_FORWARD);
        State.Builder b = new State.Builder().setAvailableCommands(can.build()).setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build());
        if (s.title.isEmpty()) return b.setPlaybackState(Player.STATE_IDLE).build();
        MediaMetadata.Builder m = new MediaMetadata.Builder().setTitle(s.title).setArtist(s.artist).setAlbumTitle(s.album).setIsPlayable(true).setIsBrowsable(false);
        if (s.cover != null) m.setArtworkData(s.cover, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
        else m.setArtworkUri(Library.address(s.image));
        String id = s.mode + "|" + s.title + "|" + s.artist;
        MediaItemData item = new MediaItemData.Builder(id).setMediaItem(new MediaItem.Builder().setMediaId(id).setMediaMetadata(m.build()).build())
                .setDurationUs(s.duration > 0 ? s.duration * 1000 : C.TIME_UNSET).setIsSeekable(s.duration > 0).setIsDynamic(s.duration == 0).build();
        long pos = s.duration > 0 ? Math.min(s.position, s.duration) : s.position;
        return b.setPlaylist(ImmutableList.of(item)).setCurrentMediaItemIndex(0).setPlaybackState(s.waiting ? Player.STATE_BUFFERING : Player.STATE_READY)
                .setPlayWhenReady(s.playing, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST).setPlaybackParameters(new PlaybackParameters(s.rate))
                .setContentPositionMs(s.playing && !s.waiting ? PositionSupplier.getExtrapolating(pos, s.rate) : PositionSupplier.getConstant(pos)).build();
    }

    /** The button stays as pressed until the page reports back, at the latest after two seconds. */
    private ListenableFuture<?> ask(String cmd, double value) {
        if (SystemClock.elapsedRealtime() - handedOver < 1000) return Futures.immediateVoidFuture();
        if (later != null) handler.removeCallbacks(later);
        later = null;
        done();
        SettableFuture<Object> f = SettableFuture.create();
        answer = f;
        handler.postDelayed(() -> f.set(this), 2000);
        // Android lets only apps in the foreground start music. In the background our service gets there within moments, because this
        // player already counts as playing; so the page starts a little later.
        if (cmd.equals("play") && inBackground()) {
            later = () -> { later = null; WebLink.command(cmd, value); };
            handler.postDelayed(later, 400);
        } else WebLink.command(cmd, value);
        return f;
    }
    boolean inBackground() {
        ActivityManager.RunningAppProcessInfo me = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(me);
        return me.importance > ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }
    private void done() {
        if (answer != null) answer.set(this);
        answer = null;
    }

    @Override protected ListenableFuture<?> handleSetPlayWhenReady(boolean play) { return ask(play ? "play" : "pause", 0); }
    @Override protected ListenableFuture<?> handlePrepare() { return Futures.immediateVoidFuture(); }
    @Override protected ListenableFuture<?> handleStop() { return ask("pause", 0); }
    @Override protected ListenableFuture<?> handleRelease() { return Futures.immediateVoidFuture(); }
    @Override protected ListenableFuture<?> handleSeek(int index, long position, int command) {
        switch (command) {
            case COMMAND_SEEK_TO_NEXT: case COMMAND_SEEK_TO_NEXT_MEDIA_ITEM: return ask("next", 0);
            case COMMAND_SEEK_TO_PREVIOUS: case COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM: return ask("prev", 0);
            default: return ask("seek", position == C.TIME_UNSET ? 0 : position / 1000.0);
        }
    }
    @Override protected ListenableFuture<?> handleSetMediaItems(List<MediaItem> items, int start, long position) {
        handedOver = SystemClock.elapsedRealtime();
        handover.play(items, start, position);
        return Futures.immediateVoidFuture();
    }
}
