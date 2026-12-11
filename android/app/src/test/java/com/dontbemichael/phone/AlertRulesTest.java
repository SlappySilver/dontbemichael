package com.dontbemichael.phone;

import static org.junit.Assert.*;

import org.junit.Test;

public class AlertRulesTest {
    @Test public void runsOnlyWhenPairedOnAndSomeKind() {
        assertTrue(AlertRules.running(true, true, true));
        assertFalse(AlertRules.running(false, true, true));
        assertFalse(AlertRules.running(true, false, true));
        assertFalse(AlertRules.running(true, true, false));
    }

    @Test public void waitsGrowFromOneSecondToFiveMinutes() {
        assertEquals(1000, AlertRules.backoffMs(0, 0));
        assertEquals(2000, AlertRules.backoffMs(1, 0));
        assertEquals(300_000, AlertRules.backoffMs(9, 0));
        assertEquals(300_000, AlertRules.backoffMs(40, 0));
        assertEquals(1250, AlertRules.backoffMs(0, 1.0));
        assertEquals(375_000, AlertRules.backoffMs(12, 1.0));
        assertEquals(1000, AlertRules.backoffMs(-3, 0));
    }

    @Test public void idsCountedAsTextThatGrows() {
        assertTrue(AlertRules.newer("5", null));
        assertTrue(AlertRules.newer("10", "9"));   // longer is later
        assertFalse(AlertRules.newer("9", "10"));
        assertFalse(AlertRules.newer("10", "10")); // the same alert twice
        assertTrue(AlertRules.newer("0000000000000011", "0000000000000010"));
        assertFalse(AlertRules.newer("", "1"));
        assertFalse(AlertRules.newer(null, "1"));
    }

    @Test public void bridgeJsonIsWhatThePageReads() {
        assertEquals("{\"on\":true,\"question\":true,\"done\":false,\"stuck\":true,\"reply\":true,\"allowed\":false,\"sleepOk\":true}", AlertRules.choiceJson(true, true, false, true, true, false, true));
    }

    private static String run(String... lines) {
        AlertRules.Sse s = new AlertRules.Sse();
        String got = null;
        for (String l : lines) { String r = s.feed(l); if (r != null) got = (got == null ? "" : got + "|") + r; }
        return got;
    }

    @Test public void streamGivesAlertsAndIgnoresBeats() {
        assertEquals("{\"id\":\"7\"}", run(": beat", "", "event: alert", "data: {\"id\":\"7\"}", "", ": beat", ""));
        assertEquals("{\"id\":\"1\"}|{\"id\":\"2\"}", run("event: alert", "data:{\"id\":\"1\"}", "", "event: alert", "data: {\"id\":\"2\"}", ""));
        assertNull(run("event: snapshot", "data: {}", ""));      // another event
        assertNull(run("event: alert", ""));                      // no data
        assertEquals("a\nb", run("event: alert", "data: a", "data: b", ""));
        assertNull(run("event: alert", "data: {}"));              // not finished until the blank line
        assertEquals("{\"x\":1}", run("data: {}", "", "event: alert", "data: {\"x\":1}", "")); // the event name does not leak into the next one
    }

    @Test public void kindsAndPlacesAreFixed() {
        assertTrue(AlertRules.has(AlertRules.KINDS, "stuck"));
        assertFalse(AlertRules.has(AlertRules.KINDS, "on"));
        assertTrue(AlertRules.has(AlertRules.PLACES, "michael"));
        assertFalse(AlertRules.has(AlertRules.PLACES, "notifications"));
    }

    @Test public void theGreetingNamesWhereAFirstTimePhoneStarts() {
        AlertRules.Sse s = new AlertRules.Sse();
        assertNull(s.feed(": hello"));
        assertNull(s.feed("id: 000000000000007"));
        assertNull(s.feed(""));
        assertEquals("000000000000007", s.id);
    }
}
