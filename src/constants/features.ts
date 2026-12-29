/**
 * Switches for parts of the app that are built but held back for now.
 *
 * `READINESS_CHECK`: the "How are you feeling?" sheet before a session. Off,
 * Start goes straight into the session and a session never offers the sheet;
 * readiness-aware advice (AMRAP caution, Progress split) simply sees no
 * answers, exactly as when the athlete skips it.
 */
export const READINESS_CHECK = false
