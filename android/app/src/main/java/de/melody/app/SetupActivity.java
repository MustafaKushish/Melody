package de.melody.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import org.json.JSONObject;

/** First start: with the listener's own Melody server, or without one. */
public final class SetupActivity extends Activity {
    static final String OFFLINE = "offline";
    private EditText address;
    private TextView message;
    private View connect;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.setup);
        Insets.apply(findViewById(R.id.root), 0);
        address = findViewById(R.id.address);
        message = findViewById(R.id.message);
        connect = findViewById(R.id.connect);
        Store store = new Store(this);
        if (b == null && store.origin() != null && !store.local()) address.setText(store.origin().substring("https://".length()));
        if (getIntent().getBooleanExtra(OFFLINE, false)) say(R.string.setup_offline);
        connect.setOnClickListener(v -> tryAddress());
        address.setOnEditorActionListener((v, a, e) -> { tryAddress(); return true; });
        findViewById(R.id.local).setOnClickListener(v -> open(Store.LOCAL));
    }

    /** "melody.onrender.com/#/home" → "https://melody.onrender.com"; null if that is no address. */
    static String origin(String typed) {
        String t = typed.trim();
        if (t.regionMatches(true, 0, "http://", 0, 7)) t = t.substring(7);
        if (!t.regionMatches(true, 0, "https://", 0, 8)) t = "https://" + t;
        Uri u = Uri.parse(t);
        String host = u.getHost();
        if (host == null || u.getUserInfo() != null || !host.toLowerCase(Locale.ROOT).matches("[a-z0-9-]+(\\.[a-z0-9-]+)+")) return null;
        return "https://" + host.toLowerCase(Locale.ROOT) + (u.getPort() > 0 && u.getPort() != 443 ? ":" + u.getPort() : "");
    }

    private void tryAddress() {
        String origin = origin(address.getText().toString());
        if (origin == null) { say(R.string.setup_bad_address); return; }
        say(R.string.setup_waiting);
        connect.setEnabled(false);
        new Thread(() -> {
            boolean ok = isMelody(origin);
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                connect.setEnabled(true);
                if (ok) open(origin); else say(R.string.setup_no_answer);
            });
        }).start();
    }

    private static boolean isMelody(String origin) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(origin + "/api/health").openConnection();
            c.setConnectTimeout(20_000);
            c.setReadTimeout(80_000); // a sleeping server needs a while
            c.setInstanceFollowRedirects(false);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[1024];
                for (int n; out.size() < 4096 && (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                return c.getResponseCode() == 200 && new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8)).optBoolean("ok");
            } finally { c.disconnect(); }
        } catch (Exception e) { return false; }
    }

    private void say(int text) { message.setText(text); message.setVisibility(View.VISIBLE); }
    private void open(String origin) {
        new Store(this).setOrigin(origin);
        startActivity(new Intent(this, MainActivity.class).putExtra("fresh", true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP));
        finish();
    }
}
