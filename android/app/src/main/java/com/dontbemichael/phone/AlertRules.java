package com.dontbemichael.phone;

/** The plain rules of the alerts, apart from Android so they can be tested on the PC. */
final class AlertRules {
    private AlertRules() {}

    static final String[] KINDS = {"question", "done", "stuck", "reply"};
    static final String[] PLACES = {"questions", "tasks", "office", "michael"};

    static boolean has(String[] set, String s) { for (String k : set) if (k.equals(s)) return true; return false; }

    /** Runs only when a PC is paired, the main switch is on and at least one kind is on. */
    static boolean running(boolean paired, boolean on, boolean anyKind) { return paired && on && anyKind; }

    /** Wait before try number `attempt` (0 first): 1 s doubling up to 5 min, plus up to a quarter more. `rand` is 0..1. */
    static long backoffMs(int attempt, double rand) {
        long base = Math.min(300_000L, 1000L << Math.min(Math.max(attempt, 0), 9));
        return base + (long) (rand * base / 4);
    }

    /** Ids are numbers as text that grow with time: longer is later, else compare as text. A first alert (last null) is always new. */
    static boolean newer(String id, String last) {
        if (id == null || id.isEmpty()) return false;
        if (last == null) return true;
        return id.length() != last.length() ? id.length() > last.length() : id.compareTo(last) > 0;
    }

    /** What the page reads from the bridge. */
    static String choiceJson(boolean on, boolean question, boolean done, boolean stuck, boolean reply, boolean allowed, boolean sleepOk) {
        return "{\"on\":" + on + ",\"question\":" + question + ",\"done\":" + done + ",\"stuck\":" + stuck + ",\"reply\":" + reply + ",\"allowed\":" + allowed + ",\"sleepOk\":" + sleepOk + "}";
    }

    /** Reads an event stream line by line. Comments (": beat") are only beats. */
    static final class Sse {
        private String event = "message";
        private final StringBuilder data = new StringBuilder();
        /** The newest id the PC named, also on its greeting without an alert. */
        String id;

        /** Returns the data of a finished `alert` event, else null. */
        String feed(String line) {
            if (line.isEmpty()) {
                String out = event.equals("alert") && data.length() > 0 ? data.toString() : null;
                event = "message"; data.setLength(0);
                return out;
            }
            if (line.charAt(0) == ':') return null;
            int c = line.indexOf(':');
            String f = c < 0 ? line : line.substring(0, c);
            String v = c < 0 ? "" : line.substring(c + 1);
            if (v.startsWith(" ")) v = v.substring(1);
            if (f.equals("event")) event = v;
            else if (f.equals("id")) id = v;
            else if (f.equals("data")) { if (data.length() > 0) data.append('\n'); data.append(v); }
            return null;
        }
    }
}
