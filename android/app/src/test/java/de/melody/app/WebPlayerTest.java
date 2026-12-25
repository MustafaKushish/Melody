package de.melody.app;

import static org.junit.Assert.*;

import android.os.Looper;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import de.melody.app.WebLink.WebState;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class WebPlayerTest {
    private final List<String> sent = new ArrayList<>();
    private final List<String> handed = new ArrayList<>();
    private WebPlayer p;

    @Before public void start() {
        WebLink.open((cmd, v) -> sent.add(cmd + " " + v));
        p = new WebPlayer(Looper.getMainLooper(), (items, i, pos) -> handed.add(items.size() + "@" + i));
    }
    private void state(String json) throws Exception { p.update(new WebState(new JSONObject(json), null)); idle(); }
    private static void idle() { Shadows.shadowOf(Looper.getMainLooper()).idle(); }

    @Test public void mirrorsThePage() throws Exception {
        assertEquals(Player.STATE_IDLE, p.getPlaybackState());
        state("{title:'Lied',artist:'Band',mode:'library',playing:true,position:12.5,duration:200,rate:1,many:true,image:'https://x.example/a.jpg'}");
        assertTrue(p.isPlaying());
        assertEquals("Lied", p.getMediaMetadata().title);
        assertEquals(200_000, p.getDuration());
        assertTrue(p.getCurrentPosition() >= 12_500 && p.getCurrentPosition() < 14_000);
        assertTrue(p.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT));
        state("{title:'SWR3',mode:'radio',playing:true}");
        assertFalse(p.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM));
        assertFalse(p.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT));
        p.update(WebState.NONE);
        assertFalse(p.isPlaying());
    }
    @Test public void buttonsReachThePage() throws Exception {
        state("{title:'Lied',mode:'library',playing:true,position:50,duration:200,many:true}");
        p.pause(); idle();
        assertFalse("sieht sofort pausiert aus", p.getPlayWhenReady());
        state("{title:'Lied',mode:'library',playing:false,position:50,duration:200,many:true}");
        p.play(); idle();
        p.seekToNext(); idle();
        p.seekToPrevious(); idle();
        p.seekTo(90_000); idle();
        assertEquals(List.of("pause 0.0", "play 0.0", "next 0.0", "prev 0.0", "seek 90.0"), sent);
    }
    @Test public void musicFromTheCarGoesToTheNativePlayer() throws Exception {
        state("{title:'Lied',mode:'library',playing:false,duration:200}");
        p.setMediaItems(List.of(MediaItem.fromUri("https://a.example/1"), MediaItem.fromUri("https://a.example/2")), 1, 0);
        p.prepare();
        p.play();
        idle();
        assertEquals(List.of("2@1"), handed);
        assertEquals("die Seite soll dann nicht auch noch losspielen", List.of(), sent);
    }
}
