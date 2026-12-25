package de.melody.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.app.SearchManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.media3.common.MediaItem;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.google.common.util.concurrent.ListenableFuture;
import de.melody.app.WebLink.WebState;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutionException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows Melody in a web view and does for it what a web page can't do on a phone. */
public final class MainActivity extends Activity {
    private static final int FILES = 1, SAVE = 2;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Store store;
    private FrameLayout box;
    private Web web;
    private String origin;
    private JavaScriptReplyProxy reply;
    private Speech speech;
    private ListenableFuture<MediaController> controller;
    private ValueCallback<Uri[]> files;
    private byte[] saving;
    private String coverKey = "";
    private byte[] cover;
    private JSONObject lastState;
    private int nextAsk = 10;
    private final Map<Integer, Runnable> asked = new HashMap<>();
    private final WebLink.Page page = (cmd, value) -> { try { send(new JSONObject().put("type", "command").put("cmd", cmd).put("value", value)); } catch (JSONException e) { throw new AssertionError(e); } };
    /** Headphones pulled out: stop, instead of going on through the loudspeaker. */
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { if (WebLink.state.playing) page.command("pause", 0); }
    };

    /** A web view that keeps running at full speed in the background while music plays. */
    private static final class Web extends WebView {
        Web(Context c) { super(c); }
        @Override protected void onWindowVisibilityChanged(int visibility) { super.onWindowVisibilityChanged(WebLink.state.playing ? View.VISIBLE : visibility); }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        store = new Store(this);
        if (store.origin() == null) { setup(false); return; }
        box = new FrameLayout(this);
        box.setBackgroundColor(getColor(R.color.bg));
        Insets.apply(box, 0);
        setContentView(box);
        speech = new Speech(this);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        // Holding a controller starts the media service; it moves to the foreground by itself as soon as something plays.
        controller = new MediaController.Builder(this, new SessionToken(this, new ComponentName(this, PlaybackService.class))).buildAsync();
        if (Build.VERSION.SDK_INT >= 33) ask(new String[] {Manifest.permission.POST_NOTIFICATIONS}, this::hello);
        show(getIntent());
        search(getIntent());
    }
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (web == null) return;
        search(i);
        if (i.getBooleanExtra("fresh", false) || !store.origin().equals(origin)) show(i);
        else if (i.hasExtra("page")) web.evaluateJavascript("location.hash='#/alarm'", null);
    }
    /** Asked for by voice: the service looks it up among the stations and playlists, just like in the car. */
    private void search(Intent i) {
        if (!MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(i.getAction())) return;
        String words = i.getStringExtra(SearchManager.QUERY);
        MediaItem wanted = new MediaItem.Builder().setRequestMetadata(new MediaItem.RequestMetadata.Builder().setSearchQuery(words == null ? "" : words).build()).build();
        controller.addListener(() -> {
            try {
                MediaController c = controller.get();
                c.setMediaItem(wanted);
                c.prepare();
                c.play();
            } catch (ExecutionException | InterruptedException | CancellationException e) { /* the service did not start */ }
        }, main::post);
    }
    private void setup(boolean offline) {
        startActivity(new Intent(this, SetupActivity.class).putExtra(SetupActivity.OFFLINE, offline));
        if (store.origin() == null || offline) finish();
    }

    @SuppressLint({"SetJavaScriptEnabled", "RequiresFeature"})
    private void show(Intent i) {
        closeWeb();
        origin = store.origin();
        web = new Web(this);
        web.setBackgroundColor(getColor(R.color.bg));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { Toast.makeText(this, R.string.web_missing, Toast.LENGTH_LONG).show(); }
        else {
            // The bridge exists only for this one address, never for other pages or frames from elsewhere.
            WebViewCompat.addWebMessageListener(web, "MelodyNative", Set.of(origin), (view, message, from, isMain, proxy) -> {
                if (!isMain || view != web || message.getData() == null) return;
                reply = proxy;
                try { receive(new JSONObject(message.getData())); } catch (JSONException e) { /* not from Melody */ }
            });
        }
        box.addView(web, new FrameLayout.LayoutParams(-1, -1));
        WebLink.open(page);
        web.loadUrl(origin + "/" + (i != null && i.hasExtra("page") ? "#/alarm" : ""));
    }
    private void closeWeb() {
        if (web == null) return;
        WebLink.close(page);
        reply = null;
        lastState = null;
        box.removeView(web);
        web.destroy();
        web = null;
    }

    private void send(JSONObject o) { if (reply != null && web != null) reply.postMessage(o.toString()); }

    private void receive(JSONObject m) throws JSONException {
        switch (m.optString("type")) {
            case "ready": hello(); break;
            case "state": lastState = m; state(); break;
            case "cover": coverKey = m.optString("key"); cover = decode(m.optString("data")); state(); break;
            case "library": store.setLibrary(new JSONObject().put("radio", m.optJSONArray("radio")).put("lists", m.optJSONArray("lists"))); break;
            case "alarms":
                store.setAlarms(m.optJSONArray("list") == null ? new JSONArray() : m.getJSONArray("list"));
                hello();
                break;
            case "open": open(m.optString("what")); break;
            case "awake":
                if (m.optBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                break;
            case "theme": theme(m.optString("color"), m.optBoolean("dark", true)); break;
            case "share": start(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, m.optString("title")).putExtra(Intent.EXTRA_TEXT, m.optString("text")), null)); break;
            case "save":
                saving = decode(m.optString("data"));
                if (saving != null) startForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(m.optString("mime", "application/octet-stream")).putExtra(Intent.EXTRA_TITLE, m.optString("name")), SAVE);
                break;
            case "listen": ask(new String[] {Manifest.permission.RECORD_AUDIO}, () -> {
                if (!has(Manifest.permission.RECORD_AUDIO)) heard(null, "not-allowed"); else speech.listen(this::heard);
            }); break;
            case "listen-stop": speech.stopListening(); heard(null, "aborted"); break;
            case "speak": speech.speak(m.optString("id"), m.optString("text"), (float) m.optDouble("rate", 1), id -> tell("spoken", "id", id)); break;
            case "hush": speech.hush(); break;
            default: break;
        }
    }
    private static byte[] decode(String s) { try { return s.isEmpty() ? null : Base64.decode(s, Base64.DEFAULT); } catch (IllegalArgumentException e) { return null; } }
    private void state() {
        if (lastState == null) return;
        String key = lastState.optString("cover");
        WebLink.update(new WebState(lastState, !key.isEmpty() && key.equals(coverKey) ? cover : null));
    }
    private void tell(String type, String key, String value) { try { send(new JSONObject().put("type", type).put(key, value)); } catch (JSONException e) { throw new AssertionError(e); } }
    private void heard(String text, String error) { tell("heard", text != null ? "text" : "error", text != null ? text : error); }

    /** Tells the page about the app: version, permissions, alarms and when the next one rings. */
    private void hello() {
        long next = Alarms.schedule(this);
        NotificationManager nm = getSystemService(NotificationManager.class);
        try {
            send(new JSONObject().put("type", "hello").put("version", BuildInfo.version(this)).put("mode", store.local() ? "local" : "server").put("exact", Alarms.allowed(this))
                    .put("notify", nm.areNotificationsEnabled()).put("alarms", store.alarms()).put("next", next));
        } catch (JSONException e) { throw new AssertionError(e); }
    }

    private void open(String what) {
        Uri me = Uri.parse("package:" + getPackageName());
        if (what.equals("setup")) setup(false);
        else if (what.equals("exact") && Build.VERSION.SDK_INT >= 31) start(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me));
        else if (what.equals("notify")) start(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }
    private void start(Intent i) { try { startActivity(i); } catch (ActivityNotFoundException | SecurityException e) { /* nothing on this phone can do that */ } }
    private void startForResult(Intent i, int code) {
        try { startActivityForResult(i, code); } catch (ActivityNotFoundException e) { onActivityResult(code, RESULT_CANCELED, null); }
    }

    @SuppressWarnings("deprecation")
    private void theme(String color, boolean dark) {
        try { box.setBackgroundColor(Color.parseColor(color)); } catch (IllegalArgumentException e) { return; }
        View v = getWindow().getDecorView();
        int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        v.setSystemUiVisibility(dark ? v.getSystemUiVisibility() & ~light : v.getSystemUiVisibility() | light);
        if (Build.VERSION.SDK_INT < 35) { getWindow().setStatusBarColor(Color.parseColor(color)); getWindow().setNavigationBarColor(Color.parseColor(color)); }
    }

    // ---------- Permissions ----------
    private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    private void ask(String[] wanted, Runnable then) {
        for (String p : wanted) if (!has(p)) { asked.put(++nextAsk, then); requestPermissions(wanted, nextAsk); return; }
        then.run();
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        super.onRequestPermissionsResult(code, p, r);
        Runnable then = asked.remove(code);
        if (then != null) then.run();
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            return Store.LOCAL.equals(u.getScheme() + "://" + u.getAuthority()) ? Packed.serve(getAssets(), u, r.getRequestHeaders()) : null;
        }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (origin.equals(u.getScheme() + "://" + u.getAuthority())) return false;
            String scheme = String.valueOf(u.getScheme());
            if (Set.of("https", "http", "mailto", "tel").contains(scheme)) start(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true; // other pages open in the browser, never in here
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame() && v == web) main.post(() -> { if (v == web) setup(true); });
        }
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
            if (v == web) main.post(() -> { if (v == web) show(null); }); // Android needed the memory: load again instead of closing
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
            if (files != null) files.onReceiveValue(null);
            files = done;
            boolean music = p.getAcceptTypes() != null && String.join(",", p.getAcceptTypes()).contains("audio");
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            if (music) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"audio/*", "application/ogg", "text/plain", "application/octet-stream"});
            startForResult(i, FILES);
            return true;
        }
        @Override public void onPermissionRequest(PermissionRequest r) {
            boolean mic = List.of(r.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && origin.equals(origin(r.getOrigin()));
            if (!mic) { r.deny(); return; }
            ask(new String[] {Manifest.permission.RECORD_AUDIO}, () -> { if (has(Manifest.permission.RECORD_AUDIO)) r.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE}); else r.deny(); });
        }
        @Override public void onGeolocationPermissionsShowPrompt(String from, GeolocationPermissions.Callback done) {
            if (!origin.equals(origin(Uri.parse(from)))) { done.invoke(from, false, false); return; }
            ask(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                    () -> done.invoke(from, has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION), false));
        }
    }
    private static String origin(Uri u) { return u.getScheme() + "://" + u.getAuthority(); }

    @Override protected void onActivityResult(int code, int result, Intent i) {
        super.onActivityResult(code, result, i);
        if (code == FILES && files != null) {
            List<Uri> l = new ArrayList<>();
            if (result == RESULT_OK && i != null) {
                if (i.getClipData() != null) for (int k = 0; k < i.getClipData().getItemCount(); k++) l.add(i.getClipData().getItemAt(k).getUri());
                else if (i.getData() != null) l.add(i.getData());
            }
            files.onReceiveValue(l.isEmpty() ? null : l.toArray(new Uri[0]));
            files = null;
        } else if (code == SAVE && saving != null) {
            byte[] data = saving;
            saving = null;
            if (result != RESULT_OK || i == null || i.getData() == null) return;
            boolean ok;
            try (OutputStream out = getContentResolver().openOutputStream(i.getData())) { ok = out != null; if (ok) out.write(data); } catch (IOException | SecurityException e) { ok = false; }
            Toast.makeText(this, ok ? R.string.saved : R.string.not_saved, Toast.LENGTH_SHORT).show();
        }
    }

    @SuppressWarnings("deprecation") @SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); // music goes on
    }
    @Override protected void onResume() { super.onResume(); if (web != null) hello(); } // permissions may have changed
    @Override protected void onStop() { super.onStop(); CookieManager.getInstance().flush(); }
    @Override protected void onDestroy() {
        if (box != null) {
            closeWeb();
            unregisterReceiver(unplugged);
            speech.close();
            MediaController.releaseFuture(controller);
        }
        super.onDestroy();
    }
}
