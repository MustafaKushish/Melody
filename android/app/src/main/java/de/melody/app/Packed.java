package de.melody.app;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Serves the web app that is packed into the app, including parts of files, so that songs can be wound forward. */
final class Packed {
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private static final Map<String, String> TYPES = Map.ofEntries(Map.entry("html", "text/html"), Map.entry("js", "text/javascript"), Map.entry("css", "text/css"), Map.entry("json", "application/json"),
            Map.entry("webmanifest", "application/manifest+json"), Map.entry("svg", "image/svg+xml"), Map.entry("png", "image/png"), Map.entry("jpg", "image/jpeg"), Map.entry("mp3", "audio/mpeg"),
            Map.entry("lrc", "text/plain"), Map.entry("xml", "application/xml"), Map.entry("woff2", "font/woff2"));
    private Packed() {}

    static WebResourceResponse serve(AssetManager assets, Uri url, Map<String, String> headers) {
        String path = url.getPath() == null || url.getPath().length() < 2 ? "index.html" : url.getPath().substring(1);
        String type = TYPES.getOrDefault(path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT), "application/octet-stream");
        byte[] data;
        try (InputStream in = assets.open("web/" + path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(1024, in.available()));
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            data = out.toByteArray();
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new LinkedHashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept-Ranges", "bytes");
        h.put("Cache-Control", "no-cache");
        String charset = type.startsWith("text/") || type.endsWith("json") || type.endsWith("xml") ? "utf-8" : null;
        String wish = null;
        for (Map.Entry<String, String> e : headers.entrySet()) if ("range".equalsIgnoreCase(e.getKey())) wish = e.getValue();
        int[] part = wish == null ? null : part(wish, data.length);
        if (part == null) {
            h.put("Content-Length", String.valueOf(data.length));
            return new WebResourceResponse(type, charset, 200, "OK", h, new ByteArrayInputStream(data));
        }
        int length = part[1] - part[0] + 1;
        h.put("Content-Length", String.valueOf(length));
        h.put("Content-Range", "bytes " + part[0] + "-" + part[1] + "/" + data.length);
        return new WebResourceResponse(type, charset, 206, "Partial Content", h, new ByteArrayInputStream(data, part[0], length));
    }

    /** First and last byte, or null for the whole file. */
    static int[] part(String range, int size) {
        Matcher m = RANGE.matcher(range.trim());
        if (!m.matches() || size == 0 || (m.group(1).isEmpty() && m.group(2).isEmpty())) return null;
        try {
            long from, to = size - 1L;
            if (m.group(1).isEmpty()) from = Math.max(0, size - Long.parseLong(m.group(2)));
            else {
                from = Long.parseLong(m.group(1));
                if (!m.group(2).isEmpty()) to = Math.min(to, Long.parseLong(m.group(2)));
            }
            return from <= to ? new int[] {(int) from, (int) to} : null;
        } catch (NumberFormatException e) { return null; }
    }
}
