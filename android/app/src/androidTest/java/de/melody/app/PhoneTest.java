package de.melody.app;

import static org.junit.Assert.*;

import android.Manifest;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.media3.common.MediaItem;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaBrowser;
import androidx.media3.session.SessionToken;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.FileOutputStream;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Runs on a (virtual) phone with the packed web app, without a server. */
@RunWith(AndroidJUnit4.class)
public class PhoneTest {
    private final Instrumentation in = InstrumentationRegistry.getInstrumentation();
    private final Context c = in.getTargetContext();
    private Activity activity;
    private MediaBrowser car;

    @Before public void start() {
        in.getUiAutomation().grantRuntimePermission(c.getPackageName(), Manifest.permission.POST_NOTIFICATIONS);
        in.getUiAutomation().executeShellCommand("appops set " + c.getPackageName() + " SCHEDULE_EXACT_ALARM allow");
        new Store(c).setOrigin(Store.LOCAL);
    }
    @After public void end() throws Exception {
        if (car != null) on(() -> { car.pause(); car.release(); return null; });
        if (activity != null) in.runOnMainSync(activity::finish);
        c.stopService(new Intent(c, AlarmService.class));
    }

    private <T> T on(Callable<T> f) throws Exception {
        CompletableFuture<T> r = new CompletableFuture<>();
        in.runOnMainSync(() -> { try { r.complete(f.call()); } catch (Exception e) { r.completeExceptionally(e); } });
        return r.get(10, TimeUnit.SECONDS);
    }
    private void until(String what, Callable<Boolean> f, int seconds) throws Exception {
        long end = System.currentTimeMillis() + seconds * 1000L;
        while (System.currentTimeMillis() < end) { if (f.call()) return; Thread.sleep(250); }
        picture("fehler");
        fail(what + "\n" + situation());
    }
    /** What was going on when a test failed. */
    private String situation() {
        StringBuilder b = new StringBuilder();
        try {
            WebLink.WebState w = on(() -> WebLink.state);
            b.append("SEITE title=").append(w.title).append(" playing=").append(w.playing).append(" waiting=").append(w.waiting).append(" position=").append(w.position).append(" duration=").append(w.duration).append(" cover=").append(w.cover != null).append(" mode=").append(w.mode);
            if (car != null) b.append(on(() -> "\nAUTO state=" + car.getPlaybackState() + " playWhenReady=" + car.getPlayWhenReady() + " reason=" + car.getPlaybackSuppressionReason() + " title=" + car.getMediaMetadata().title + " position=" + car.getCurrentPosition() + " error=" + car.getPlayerError()));
            if (activity != null) b.append("\nWEB ").append(js("JSON.stringify({url:location.href,gate:document.querySelector('#gate')?.hidden,mini:document.querySelector('#mini')?.textContent,toast:document.querySelector('#toast')?.textContent,test:window.__test||'',audio:[...document.querySelectorAll('audio')].map(a=>[a.src.slice(-40),a.paused,a.readyState,a.error?.code,a.currentTime,a.duration])})"));
        } catch (Exception e) { b.append(" (").append(e).append(")"); }
        return b.toString();
    }
    private void picture(String name) {
        try (FileOutputStream out = new FileOutputStream(c.getExternalFilesDir(null) + "/" + name + ".png")) {
            in.getUiAutomation().takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out);
        } catch (Exception e) { /* only a picture */ }
    }
    private static WebView find(View v) {
        if (v instanceof WebView) return (WebView) v;
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) { WebView w = find(((ViewGroup) v).getChildAt(i)); if (w != null) return w; }
        return null;
    }
    private String js(String code) throws Exception {
        CompletableFuture<String> r = new CompletableFuture<>();
        in.runOnMainSync(() -> { WebView w = find(activity.getWindow().getDecorView()); if (w == null) r.complete(""); else w.evaluateJavascript(code, r::complete); });
        return r.get(20, TimeUnit.SECONDS);
    }
    private <T> T get(ListenableFuture<T> f) throws Exception { return f.get(20, TimeUnit.SECONDS); }
    private MediaBrowser browser() throws Exception {
        AtomicReference<ListenableFuture<MediaBrowser>> f = new AtomicReference<>();
        in.runOnMainSync(() -> f.set(new MediaBrowser.Builder(c, new SessionToken(c, new ComponentName(c, PlaybackService.class))).buildAsync()));
        return get(f.get());
    }

    @Test public void appPlaysAndPhoneControlsIt() throws Exception {
        activity = in.startActivitySync(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        until("Anmeldeseite", () -> "true".equals(js("!!document.querySelector('form[data-form=register]') && document.documentElement.dataset.native==='android'")), 60);
        picture("1-anmeldung");
        js("(()=>{const f=document.querySelector('form[data-form=register]');f.name.value='Test';f.email.value='test@example.com';f.password.value='geheim123';f.acceptTerms.checked=true;f.querySelector('.btn-primary').click()})()");
        until("angemeldet", () -> "true".equals(js("document.querySelector('#gate').hidden")), 30);
        js("(async()=>{try{window.__test='start';const{hooks}=await import(location.origin+'/js/core.js');const c=await import(location.origin+'/js/catalog.js');const t=await c.ensureTracks((await c.loadCatalog()).slice(0,3));await hooks.createPlaylist('Autofahrt',t.map(x=>x.id));hooks.play(t.map(x=>x.id),0);window.__test='play '+t.length}catch(e){window.__test=String(e&&e.stack||e)}})()");
        until("App weiß, was läuft", () -> on(() -> WebLink.state.playing && WebLink.state.duration > 0 && WebLink.state.cover != null), 30);
        car = browser();
        until("Benachrichtigung und Auto zeigen den Song", () -> on(() -> car.isPlaying() && car.getMediaMetadata().title != null && car.getMediaMetadata().title.length() > 0), 15);
        picture("2-start");
        String first = on(() -> car.getMediaMetadata().title.toString());
        on(() -> { car.seekToNext(); return null; });
        until("nächster Song", () -> on(() -> !first.contentEquals(car.getMediaMetadata().title)), 15);
        on(() -> { car.pause(); return null; });
        until("Pause kommt in der Seite an", () -> on(() -> !WebLink.state.playing), 15);
        on(() -> { car.play(); return null; });
        until("läuft wieder", () -> on(() -> WebLink.state.playing), 15);
        // In the background the music has to go on.
        in.getUiAutomation().performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME);
        String before = on(() -> car.getMediaMetadata().title.toString());
        Thread.sleep(3000);
        on(() -> { car.seekToNext(); return null; });
        until("im Hintergrund weiter zum nächsten Song", () -> on(() -> WebLink.state.playing && !before.contentEquals(car.getMediaMetadata().title)), 15);
        on(() -> { car.pause(); return null; });
        until("Pause im Hintergrund", () -> on(() -> !WebLink.state.playing), 15);
        on(() -> { car.play(); return null; });
        until("im Hintergrund wieder an", () -> on(() -> WebLink.state.playing && !WebLink.state.waiting), 15);
        until("Playlists für das Auto", () -> new Store(c).library().optJSONArray("lists") != null && new Store(c).library().getJSONArray("lists").length() > 0, 15);
    }

    @Test public void carPlaysWhileTheAppIsClosed() throws Exception {
        new Store(c).setLibrary(new JSONObject("{radio:[],lists:[{id:'p',name:'Autofahrt',songs:[{id:'a',title:'Sonnenaufgang',url:'" + Store.LOCAL + "/catalog/sonnenaufgang.mp3'},{id:'b',title:'Nachtfahrt',url:'" + Store.LOCAL + "/catalog/nachtfahrt.mp3'}]}]}"));
        car = browser();
        LibraryResult<ImmutableList<MediaItem>> lists = get(on(() -> car.getChildren("lists", 0, 50, null)));
        assertEquals("Autofahrt", lists.value.get(0).mediaMetadata.title);
        LibraryResult<ImmutableList<MediaItem>> songs = get(on(() -> car.getChildren("list/p", 0, 50, null)));
        assertEquals(2, songs.value.size());
        on(() -> { car.setMediaItem(new MediaItem.Builder().setMediaId("list/p/1").build()); car.prepare(); car.play(); return null; });
        until("Song läuft im Auto", () -> on(() -> car.isPlaying() && "Nachtfahrt".contentEquals(car.getMediaMetadata().title) && car.getCurrentPosition() > 500), 20);
        Thread.sleep(1500); // the player has asked for the loudspeaker again by now
        assertTrue("spielt weiter, " + situation(), on(() -> car.isPlaying()));
        on(() -> { car.pause(); return null; });
        until("Pause", () -> on(() -> !car.getPlayWhenReady()), 5);
        Thread.sleep(1200);
        assertFalse("bleibt pausiert", on(() -> car.getPlayWhenReady()));
        on(() -> { car.play(); return null; });
        until("wieder an", () -> on(() -> car.isPlaying()), 10);
        on(() -> { car.seekToPreviousMediaItem(); return null; });
        until("zurück", () -> on(() -> car.isPlaying() && "Sonnenaufgang".contentEquals(car.getMediaMetadata().title)), 15);
    }

    @Test public void voiceSearchStartsPlaylist() throws Exception {
        new Store(c).setLibrary(new JSONObject("{radio:[],lists:[{id:'p',name:'Autofahrt',songs:[{id:'b',title:'Nachtfahrt',url:'" + Store.LOCAL + "/catalog/nachtfahrt.mp3'}]}]}"));
        activity = in.startActivitySync(new Intent(android.provider.MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).setClass(c, MainActivity.class).putExtra("query", "Autofahrt").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        car = browser();
        until("Playlist läuft", () -> on(() -> car.isPlaying() && "Nachtfahrt".contentEquals(car.getMediaMetadata().title)), 30);
    }

    @Test public void alarmRingsAndCanBeStopped() throws Exception {
        java.time.LocalTime soon = java.time.LocalTime.now().plusMinutes(1);
        if (soon.getMinute() == java.time.LocalTime.now().plusSeconds(5).getMinute()) soon = soon.plusMinutes(1);
        new Store(c).setAlarms(new JSONArray("[{id:'w',on:true,days:[],time:'" + String.format("%02d:%02d", soon.getHour(), soon.getMinute()) + "',name:'Energie',songs:[{title:'Energie',url:'" + Store.LOCAL + "/catalog/energie.mp3'}]}]"));
        assertTrue("Wecker angenommen", Alarms.schedule(c) > 0);
        until("Wecker klingelt", () -> AlarmService.ringing != null, 135);
        Thread.sleep(3000);
        picture("3-wecker");
        assertEquals("die gewählte Musik, nicht der Klingelton", "Energie", AlarmService.ringing);
        assertFalse("einmal heißt einmal", Alarms.find(new Store(c), "w").getBoolean("on"));
        c.startService(new Intent(c, AlarmService.class).setAction(AlarmService.SNOOZE));
        until("Wecker aus", () -> AlarmService.ringing == null, 10);
        assertTrue("klingelt in 9 Minuten wieder", new Store(c).snoozeAt() > System.currentTimeMillis());
        new Store(c).setSnooze("", 0);
    }

    @Test public void alarmWithoutInternetUsesTheRingtone() throws Exception {
        new Store(c).setAlarms(new JSONArray("[{id:'r',on:true,days:[1],time:'07:00',name:'Radio',songs:[{title:'x',url:'https://gibt-es-nicht.invalid/x'}]}]"));
        in.runOnMainSync(() -> c.startForegroundService(new Intent(c, AlarmService.class).putExtra("id", "r")));
        until("Klingelton springt ein", () -> c.getString(R.string.alarm_ringtone).equals(AlarmService.ringing), 25);
    }
}
