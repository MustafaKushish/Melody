package de.melody.app;

import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;

/** Connects the page in the web view with the service that shows it in the notification and in the car. Main thread only. */
final class WebLink {
    interface Page { void command(String cmd, double value); }
    interface Listener { void onState(WebState s); }
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Page page;
    private static Listener listener;
    static WebState state = WebState.NONE;

    private WebLink() {}
    static void open(Page p) { page = p; }
    static void close(Page p) {
        if (page != p) return;
        page = null;
        update(WebState.NONE);
    }
    static void listen(Listener l) { listener = l; if (l != null) l.onState(state); }
    static void update(WebState s) {
        state = s;
        if (listener != null) listener.onState(s);
    }
    static void command(String cmd, double value) {
        MAIN.post(() -> { if (page != null) page.command(cmd, value); });
    }

    /** What the page reports about its player. */
    static final class WebState {
        static final WebState NONE = new WebState(new JSONObject(), null);
        final String title, artist, album, image, mode;
        final byte[] cover;
        final boolean playing, waiting, many;
        final long position, duration;
        final float rate;

        WebState(JSONObject o, byte[] cover) {
            title = o.optString("title"); artist = o.optString("artist"); album = o.optString("album"); image = o.optString("image"); mode = o.optString("mode");
            playing = o.optBoolean("playing"); waiting = o.optBoolean("waiting"); many = o.optBoolean("many");
            position = ms(o.optDouble("position", 0)); duration = ms(o.optDouble("duration", 0));
            float r = (float) o.optDouble("rate", 1);
            rate = r >= 0.1f && r <= 8 ? r : 1;
            this.cover = cover;
        }
        private static long ms(double s) { return s > 0 && s < 1e7 ? Math.round(s * 1000) : 0; }
    }
}
