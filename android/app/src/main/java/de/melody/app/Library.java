package de.melody.app;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** The menu on the car screen: saved radio stations and playlists, built from the copy the web app handed over. */
final class Library {
    static final String ROOT = "root", RADIO = "radio", LISTS = "lists";
    private final Context context;
    private final JSONObject data;

    Library(Context c, JSONObject data) { context = c; this.data = data; }

    static final class Queue {
        final List<MediaItem> items = new ArrayList<>();
        int start;
    }

    /** Only https, and files that are packed into the app. */
    static Uri address(String url) {
        if (url == null) return null;
        if (url.startsWith(Store.LOCAL + "/")) return Uri.parse("asset:///web/" + url.substring(Store.LOCAL.length() + 1));
        return url.startsWith("https://") ? Uri.parse(url) : null;
    }

    static MediaItem folder(String id, String title, int type) {
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(new MediaMetadata.Builder().setTitle(title).setIsBrowsable(true).setIsPlayable(false).setMediaType(type).build()).build();
    }
    private static MediaItem song(String id, JSONObject o, int type) {
        Uri uri = o == null ? null : address(o.optString("url"));
        if (uri == null) return null;
        return new MediaItem.Builder().setMediaId(id).setUri(uri).setMediaMetadata(new MediaMetadata.Builder().setTitle(o.optString("title")).setArtist(o.optString("artist"))
                .setArtworkUri(address(o.optString("image"))).setIsBrowsable(false).setIsPlayable(true).setMediaType(type).setExtras(new Bundle()).build()).build();
    }

    private JSONArray array(String key) { JSONArray a = data.optJSONArray(key); return a == null ? new JSONArray() : a; }
    private List<MediaItem> stations() {
        List<MediaItem> out = new ArrayList<>();
        JSONArray r = array("radio");
        for (int i = 0; i < r.length(); i++) {
            MediaItem m = song("radio/" + (r.optJSONObject(i) == null ? "" : r.optJSONObject(i).optString("id")), r.optJSONObject(i), MediaMetadata.MEDIA_TYPE_RADIO_STATION);
            if (m != null) out.add(m);
        }
        return out;
    }
    private JSONObject list(String id) {
        JSONArray l = array("lists");
        for (int i = 0; i < l.length(); i++) if (l.optJSONObject(i) != null && l.optJSONObject(i).optString("id").equals(id)) return l.optJSONObject(i);
        return null;
    }
    private List<MediaItem> songs(String id) {
        List<MediaItem> out = new ArrayList<>();
        JSONObject l = list(id);
        JSONArray s = l == null ? null : l.optJSONArray("songs");
        for (int i = 0; s != null && i < s.length(); i++) {
            MediaItem m = song("list/" + id + "/" + i, s.optJSONObject(i), MediaMetadata.MEDIA_TYPE_MUSIC);
            if (m != null) out.add(m);
        }
        return out;
    }

    MediaItem root() { return folder(ROOT, context.getString(R.string.app_name), MediaMetadata.MEDIA_TYPE_FOLDER_MIXED); }

    /** null = this folder doesn't exist. */
    List<MediaItem> children(String parent) {
        List<MediaItem> out = new ArrayList<>();
        switch (parent) {
            case ROOT:
                if (!stations().isEmpty()) out.add(folder(RADIO, context.getString(R.string.lib_radio), MediaMetadata.MEDIA_TYPE_FOLDER_RADIO_STATIONS));
                if (array("lists").length() > 0) out.add(folder(LISTS, context.getString(R.string.lib_lists), MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS));
                if (out.isEmpty()) out.add(folder("empty", context.getString(R.string.lib_empty), MediaMetadata.MEDIA_TYPE_FOLDER_MIXED));
                return out;
            case "empty": return out;
            case RADIO: return stations();
            case LISTS:
                for (int i = 0; i < array("lists").length(); i++) {
                    JSONObject l = array("lists").optJSONObject(i);
                    if (l != null) out.add(folder("list/" + l.optString("id"), l.optString("name"), MediaMetadata.MEDIA_TYPE_PLAYLIST));
                }
                return out;
            default: return parent.startsWith("list/") && list(parent.substring(5)) != null ? songs(parent.substring(5)) : null;
        }
    }

    /** A tapped song brings its whole playlist, a station all saved stations, so that "next" works. */
    Queue queue(String mediaId) {
        Queue q = new Queue();
        if (mediaId == null) return q;
        String box = mediaId.startsWith("radio/") ? RADIO : mediaId.startsWith("list/") ? (mediaId.indexOf('/', 5) > 0 ? mediaId.substring(0, mediaId.lastIndexOf('/')) : mediaId) : null;
        List<MediaItem> all = box == null ? null : children(box);
        if (all == null) return q;
        q.items.addAll(all);
        for (int i = 0; i < all.size(); i++) if (all.get(i).mediaId.equals(mediaId)) q.start = i;
        return q;
    }

    private static String plain(String s) { return s.toLowerCase(Locale.GERMAN).replaceAll("[^\\p{L}\\p{N}]+", ""); }
    /** "Spiel Bayern 3 auf Melody": stations and playlists by name, then single songs. */
    List<MediaItem> search(String words) {
        String w = plain(words == null ? "" : words);
        List<MediaItem> all = new ArrayList<>(stations()), out = new ArrayList<>();
        all.addAll(children(LISTS));
        for (int i = 0; i < array("lists").length(); i++) if (array("lists").optJSONObject(i) != null) all.addAll(songs(array("lists").optJSONObject(i).optString("id")));
        if (w.isEmpty()) return all.isEmpty() ? out : new ArrayList<>(all.subList(0, 1)); // "Spiel Musik"
        for (MediaItem m : all) {
            String title = plain(String.valueOf(m.mediaMetadata.title)), artist = m.mediaMetadata.artist == null ? "" : plain(m.mediaMetadata.artist.toString());
            if (title.contains(w) || (title.length() > 2 && w.contains(title)) || artist.contains(w)) out.add(m);
        }
        return out;
    }
    Queue asked(String words) {
        List<MediaItem> hits = search(words);
        return hits.isEmpty() ? new Queue() : queue(hits.get(0).mediaId);
    }
}
