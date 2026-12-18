/**
 * The clock the server reads time from (web/SPEC.md, Testing Decisions).
 *
 * Time is a dependency, never `Date.now()` inline: the frame service, the
 * device state machine, pairing expiry and quiet hours all take a `Clock`, so
 * tests inject a controllable one and stay deterministic.
 */

/** A source of the current instant. */
export interface Clock {
  now(): Date;
}

/** The real clock, used outside tests. */
export const systemClock: Clock = {
  now: () => new Date(),
};
