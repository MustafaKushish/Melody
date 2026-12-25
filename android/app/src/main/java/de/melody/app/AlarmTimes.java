package de.melody.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Set;

/** When does an alarm ring next? */
final class AlarmTimes {
    private AlarmTimes() {}

    /** @param days 1 = Monday … 7 = Sunday; empty = the next time the clock shows `time`. */
    static long next(long now, ZoneId zone, LocalTime time, Set<Integer> days) {
        ZonedDateTime from = Instant.ofEpochMilli(now).atZone(zone);
        for (int i = 0; i <= 8; i++) {
            LocalDate day = from.toLocalDate().plusDays(i);
            if (!days.isEmpty() && !days.contains(day.getDayOfWeek().getValue())) continue;
            // In the night the clocks go forward a skipped time moves on by one hour.
            ZonedDateTime at = ZonedDateTime.of(day, time, zone);
            if (at.isAfter(from)) return at.toInstant().toEpochMilli();
        }
        return 0;
    }
}
