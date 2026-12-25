package de.melody.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What the app remembers: the chosen address, the alarms and a copy of the listener's stations and playlists for the car. */
final class Store {
    /** Address under which the packed web app is shown. It is never looked up on the internet. */
    static final String LOCAL = "https://appassets.androidplatform.net";
    private final SharedPreferences prefs;

    Store(Context c) { prefs = c.getSharedPreferences("melody", Context.MODE_PRIVATE); }

    /** Origin the app shows, or null before the first start. */
    String origin() { return prefs.getString("origin", null); }
    void setOrigin(String o) {
        SharedPreferences.Editor e = prefs.edit().putString("origin", o);
        if (!o.equals(origin())) e.remove("library").remove("last"); // another account, other playlists
        e.apply();
    }
    boolean local() { return LOCAL.equals(origin()); }

    JSONObject library() {
        try { return new JSONObject(prefs.getString("library", "{}")); } catch (JSONException e) { return new JSONObject(); }
    }
    void setLibrary(JSONObject l) { prefs.edit().putString("library", l.toString()).apply(); }

    /** The station or song the car played last. */
    String last() { return prefs.getString("last", null); }
    void setLast(String id) { prefs.edit().putString("last", id).apply(); }

    JSONArray alarms() {
        try { return new JSONArray(prefs.getString("alarms", "[]")); } catch (JSONException e) { return new JSONArray(); }
    }
    void setAlarms(JSONArray a) { prefs.edit().putString("alarms", a.toString()).commit(); }
    long snoozeAt() { return prefs.getLong("snoozeAt", 0); }
    String snoozeId() { return prefs.getString("snoozeId", ""); }
    void setSnooze(String id, long at) { prefs.edit().putString("snoozeId", id).putLong("snoozeAt", at).commit(); }
}
