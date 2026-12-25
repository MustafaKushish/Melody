package de.melody.app;

import static org.junit.Assert.*;

import android.content.Context;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class AlarmTest {
    private static final ZoneId BERLIN = ZoneId.of("Europe/Berlin");
    private Store store;

    @Before public void start() {
        Context c = RuntimeEnvironment.getApplication();
        c.getSharedPreferences("melody", Context.MODE_PRIVATE).edit().clear().commit();
        store = new Store(c);
    }
    private static long time(int y, int m, int d, int h, int min) { return ZonedDateTime.of(y, m, d, h, min, 0, 0, BERLIN).toInstant().toEpochMilli(); }
    private static JSONObject alarm(String id, String time, Integer... days) throws Exception {
        return new JSONObject().put("id", id).put("time", time).put("on", true).put("days", new JSONArray(java.util.List.of(days)));
    }

    @Test public void nextDayAndWeekday() {
        long friday = time(2026, 5, 15, 8, 0);
        LocalTime seven = LocalTime.of(7, 0);
        assertEquals(time(2026, 5, 16, 7, 0), AlarmTimes.next(friday, BERLIN, seven, Set.of()));
        assertEquals(time(2026, 5, 18, 7, 0), AlarmTimes.next(friday, BERLIN, seven, Set.of(1, 2, 3, 4, 5)));
        assertEquals(time(2026, 5, 22, 7, 0), AlarmTimes.next(friday, BERLIN, seven, Set.of(5)));
        assertEquals("genau jetzt zählt nicht noch einmal", time(2026, 5, 16, 8, 0), AlarmTimes.next(friday, BERLIN, LocalTime.of(8, 0), Set.of()));
    }
    @Test public void clocksGoForwardAndBack() {
        assertEquals(time(2026, 3, 29, 7, 0), AlarmTimes.next(time(2026, 3, 28, 22, 0), BERLIN, LocalTime.of(7, 0), Set.of()));
        assertEquals("2:30 gibt es nicht, also 3:30", time(2026, 3, 29, 3, 30), AlarmTimes.next(time(2026, 3, 28, 22, 0), BERLIN, LocalTime.of(2, 30), Set.of()));
        assertEquals(time(2026, 10, 25, 7, 0), AlarmTimes.next(time(2026, 10, 24, 22, 0), BERLIN, LocalTime.of(7, 0), Set.of()));
    }
    @Test public void earliestWinsAndOnceMeansOnce() throws Exception {
        long evening = time(2026, 5, 13, 22, 0);
        store.setAlarms(new JSONArray().put(alarm("woche", "07:00", 1, 2, 3, 4, 5)).put(alarm("einmal", "06:00")).put(alarm("kaputt", "25:99")));
        JSONObject next = Alarms.plan(store, evening, BERLIN);
        assertEquals("einmal", next.getString("id"));
        assertEquals(time(2026, 5, 14, 6, 0), next.getLong("at"));
        // The phone was off in the morning: it must not ring a day later.
        next = Alarms.plan(store, time(2026, 5, 14, 9, 0), BERLIN);
        assertEquals("woche", next.getString("id"));
        assertFalse(Alarms.find(store, "einmal").getBoolean("on"));
    }
    @Test public void snooze() throws Exception {
        long now = time(2026, 5, 13, 7, 0);
        store.setAlarms(new JSONArray().put(alarm("a", "07:00", 3)));
        store.setSnooze("a", now + Alarms.SNOOZE);
        assertEquals(now + Alarms.SNOOZE, Alarms.plan(store, now, BERLIN).getLong("at"));
        assertEquals(time(2026, 5, 20, 7, 0), Alarms.plan(store, now + Alarms.SNOOZE, BERLIN).getLong("at"));
    }
    @Test public void nothingSet() { assertNull(Alarms.plan(store, 0, BERLIN)); }
}
