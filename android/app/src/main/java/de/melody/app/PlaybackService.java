package de.melody.app;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;
import androidx.media3.session.SessionError;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import de.melody.app.WebLink.WebState;
import java.util.List;
import java.util.Set;

/**
 * One media session for notification, lock screen, headphones, steering wheel and car screen. Normally it shows the player of the
 * web page. Whatever is picked on the car screen is played here by a native player, so it works while the app itself is closed.
 */
@OptIn(markerClass = UnstableApi.class)
public final class PlaybackService extends MediaLibraryService {
    private static final Set<String> CAR = Set.of("com.google.android.projection.gearhead", "com.google.android.googlequicksearchbox", "com.google.android.carassistant",
            "com.google.android.wearable.app", "com.google.android.mediasimulator", "com.android.bluetooth");
    private ExoPlayer nativePlayer;
    private WebPlayer webPlayer;
    private MediaLibrarySession session;

    @Override public void onCreate() {
        super.onCreate();
        nativePlayer = new ExoPlayer.Builder(this).setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
                .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_NETWORK).build();
        nativePlayer.addListener(new Player.Listener() {
            @Override public void onPlayWhenReadyChanged(boolean play, int reason) { if (play && WebLink.state.playing) WebLink.command("pause", 0); }
            @Override public void onMediaItemTransition(MediaItem m, int reason) { if (m != null) new Store(PlaybackService.this).setLast(m.mediaId); }
            @Override public void onPlayerError(PlaybackException e) { skip(); }
        });
        webPlayer = new WebPlayer(Looper.getMainLooper(), this::playNative);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        session = new MediaLibrarySession.Builder(this, webPlayer, new Menu()).setSessionActivity(open).build();
        WebLink.listen(this::onWeb);
    }

    private void onWeb(WebState s) {
        webPlayer.update(s);
        if (s.playing && session.getPlayer() != webPlayer) {
            nativePlayer.stop();
            session.setPlayer(webPlayer);
        }
    }

    private void playNative(List<MediaItem> items, int start, long position) {
        if (items.isEmpty()) return;
        nativePlayer.setMediaItems(items, start == C.INDEX_UNSET ? 0 : start, position);
        nativePlayer.prepare();
        nativePlayer.play();
        // Not from within the call of the other player that brought us here
        new Handler(Looper.getMainLooper()).post(() -> { if (session != null && session.getPlayer() != nativePlayer) session.setPlayer(nativePlayer); });
    }

    /** A song that can't be loaded is skipped; a station is not, the driver chose exactly that one. */
    private void skip() {
        MediaItem m = nativePlayer.getCurrentMediaItem();
        if (m == null || m.mediaId.startsWith("radio/") || !nativePlayer.hasNextMediaItem()) return;
        nativePlayer.seekToNextMediaItem();
        nativePlayer.prepare();
    }

    @Override public MediaLibrarySession onGetSession(MediaSession.ControllerInfo who) { return session; }

    @Override public void onDestroy() {
        WebLink.listen(null);
        session.release();
        session = null;
        nativePlayer.release();
        webPlayer.release();
        super.onDestroy();
    }

    private final class Menu implements MediaLibrarySession.Callback {
        private Library library() { return new Library(PlaybackService.this, new Store(PlaybackService.this).library()); }
        /** Names of stations and playlists are private: only this app, Android itself and Google's car and voice apps get them. */
        private boolean known(MediaSession.ControllerInfo who) { return who.isTrusted() || who.getPackageName().equals(getPackageName()) || CAR.contains(who.getPackageName()); }
        private <T> ListenableFuture<LibraryResult<T>> no(int code) { return Futures.immediateFuture(LibraryResult.ofError(code)); }

        @Override public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(MediaLibrarySession s, MediaSession.ControllerInfo who, LibraryParams p) {
            return known(who) ? Futures.immediateFuture(LibraryResult.ofItem(library().root(), p)) : no(SessionError.ERROR_PERMISSION_DENIED);
        }
        @Override public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(MediaLibrarySession s, MediaSession.ControllerInfo who, String parent, int page, int size, LibraryParams p) {
            if (!known(who)) return no(SessionError.ERROR_PERMISSION_DENIED);
            List<MediaItem> all = library().children(parent);
            return all == null ? no(SessionError.ERROR_BAD_VALUE) : Futures.immediateFuture(LibraryResult.ofItemList(page(all, page, size), p));
        }
        @Override public ListenableFuture<LibraryResult<MediaItem>> onGetItem(MediaLibrarySession s, MediaSession.ControllerInfo who, String id) {
            if (!known(who)) return no(SessionError.ERROR_PERMISSION_DENIED);
            Library.Queue q = library().queue(id);
            return q.items.isEmpty() ? no(SessionError.ERROR_BAD_VALUE) : Futures.immediateFuture(LibraryResult.ofItem(q.items.get(q.start), null));
        }
        @Override public ListenableFuture<LibraryResult<Void>> onSearch(MediaLibrarySession s, MediaSession.ControllerInfo who, String words, LibraryParams p) {
            if (!known(who)) return no(SessionError.ERROR_PERMISSION_DENIED);
            s.notifySearchResultChanged(who, words, library().search(words).size(), p);
            return Futures.immediateFuture(LibraryResult.ofVoid());
        }
        @Override public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetSearchResult(MediaLibrarySession s, MediaSession.ControllerInfo who, String words, int page, int size, LibraryParams p) {
            return known(who) ? Futures.immediateFuture(LibraryResult.ofItemList(page(library().search(words), page, size), p)) : no(SessionError.ERROR_PERMISSION_DENIED);
        }

        /** Others only name a song; its address always comes from the listener's own library. */
        @Override public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(MediaSession s, MediaSession.ControllerInfo who, List<MediaItem> items, int start, long position) {
            if (!known(who) || items.isEmpty()) return Futures.immediateFailedFuture(new UnsupportedOperationException());
            MediaItem want = items.get(start >= 0 && start < items.size() ? start : 0);
            Library.Queue q = want.requestMetadata.searchQuery != null ? library().asked(want.requestMetadata.searchQuery) : library().queue(want.mediaId);
            if (q.items.isEmpty()) return Futures.immediateFailedFuture(new UnsupportedOperationException());
            return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(q.items, q.start, C.TIME_UNSET));
        }
        @Override public ListenableFuture<List<MediaItem>> onAddMediaItems(MediaSession s, MediaSession.ControllerInfo who, List<MediaItem> items) {
            return Futures.immediateFailedFuture(new UnsupportedOperationException());
        }
        /** Play button on the headphones or in the car while nothing is loaded: go on with the last station or song. */
        @Override public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(MediaSession s, MediaSession.ControllerInfo who) {
            Library.Queue q = library().queue(new Store(PlaybackService.this).last());
            if (q.items.isEmpty()) q = library().asked("");
            if (q.items.isEmpty()) return Futures.immediateFailedFuture(new UnsupportedOperationException());
            return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(q.items, q.start, C.TIME_UNSET));
        }
    }

    static ImmutableList<MediaItem> page(List<MediaItem> all, int page, int size) {
        long from = Math.min(all.size(), (long) Math.max(0, page) * Math.max(1, size)), to = Math.min(all.size(), from + Math.max(1, size));
        return ImmutableList.copyOf(all.subList((int) from, (int) to));
    }
}
