package de.melody.app;

import static org.junit.Assert.*;

import android.net.Uri;
import androidx.media3.common.MediaItem;
import java.util.List;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class LibraryTest {
    private Library lib;

    @Before public void start() throws Exception {
        lib = new Library(RuntimeEnvironment.getApplication(), new JSONObject("{radio:[{id:'b3',title:'Bayern 3',artist:'Pop',url:'https://r.example/b3'},{id:'x',title:'Unsicher',url:'http://r.example/x'}],"
                + "lists:[{id:'p-1',name:'Autofahrt',songs:[{id:'cat:a',title:'Nachtfahrt',artist:'Neon',url:'https://appassets.androidplatform.net/catalog/a.mp3'},{id:'b',title:'Zwei',artist:'Band',url:'https://m.example/b.mp3'}]}]}"));
    }

    @Test public void menu() {
        assertEquals(List.of("radio", "lists"), lib.children("root").stream().map(m -> m.mediaId).toList());
        assertEquals("nur https", 1, lib.children("radio").size());
        assertEquals("list/p-1", lib.children("lists").get(0).mediaId);
        assertEquals(2, lib.children("list/p-1").size());
        assertNull(lib.children("list/fehlt"));
        assertNull(lib.children("quatsch"));
    }
    @Test public void tappedSongBringsItsPlaylist() {
        Library.Queue q = lib.queue("list/p-1/1");
        assertEquals(2, q.items.size());
        assertEquals(1, q.start);
        assertEquals(2, lib.queue("list/p-1").items.size());
        assertTrue(lib.queue("list/p-1/9").start == 0 && lib.queue(null).items.isEmpty() && lib.queue("https://boese.example/x.mp3").items.isEmpty());
        assertEquals(Uri.parse("asset:///web/catalog/a.mp3"), q.items.get(0).localConfiguration.uri);
    }
    @Test public void voiceSearch() {
        assertEquals("radio/b3", first(lib.search("bayern drei 3 bayern 3")));
        assertEquals("list/p-1", first(lib.search("Autofahrt")));
        assertEquals("list/p-1/0", first(lib.search("neon")));
        assertEquals("radio/b3", first(lib.search("")));
        assertTrue(lib.search("gibt es nicht").isEmpty());
        assertEquals(2, lib.asked("Zwei").items.size());
        assertEquals(1, lib.asked("Zwei").start);
    }
    private static String first(List<MediaItem> l) { return l.isEmpty() ? null : l.get(0).mediaId; }
    @Test public void emptyLibrary() { assertEquals("empty", new Library(RuntimeEnvironment.getApplication(), new JSONObject()).children("root").get(0).mediaId); }
    @Test public void pages() {
        List<MediaItem> l = lib.children("list/p-1");
        assertEquals(1, PlaybackService.page(l, 1, 1).size());
        assertEquals(0, PlaybackService.page(l, 5, 100).size());
        assertEquals(2, PlaybackService.page(l, 0, Integer.MAX_VALUE).size());
    }
    @Test public void partsOfFiles() {
        assertArrayEquals(new int[] {0, 99}, Packed.part("bytes=0-", 100));
        assertArrayEquals(new int[] {10, 19}, Packed.part("bytes=10-19", 100));
        assertArrayEquals(new int[] {95, 99}, Packed.part("bytes=-5", 100));
        assertArrayEquals(new int[] {90, 99}, Packed.part("bytes=90-500", 100));
        assertNull(Packed.part("bytes=200-", 100));
        assertNull(Packed.part("quatsch", 100));
    }
    @Test public void serverAddress() {
        assertEquals("https://melody.onrender.com", SetupActivity.origin(" Melody.onrender.com/#/home "));
        assertEquals("https://melody.onrender.com", SetupActivity.origin("http://melody.onrender.com"));
        assertEquals("https://m.example:8443", SetupActivity.origin("https://m.example:8443/x"));
        for (String s : new String[] {"", "melody", "https://a:b@m.example", "javascript:alert(1)"}) assertNull(s, SetupActivity.origin(s));
    }
}
