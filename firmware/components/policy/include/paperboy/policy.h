#pragma once

namespace paperboy::policy {

// The refresh policy: the pure decisions the wake program asks for, with state
// passed in and out so it can live in RTC memory between wakes
// (firmware/SPEC.md, Behaviour; protocol/SPEC.md, Refresh policy). No ESP-IDF
// includes, so it is built and tested on the host too (firmware/SPEC.md,
// Toolchain).

// The three kinds of refresh, matching `X-Paperboy-Refresh`
// (protocol/SPEC.md, Frame response headers).
enum class Refresh { Full, Fast, Partial };

// What a battery sample means (firmware/SPEC.md, Battery).
enum class Battery { Normal, ChargeMe, Empty };

// Battery thresholds in millivolts. Named so they can be tuned on the real
// board (firmware/SPEC.md, Battery).
inline constexpr int kChargeMeMv = 3300;      // below this: charge me
inline constexpr int kBatteryEmptyMv = 3100;  // below this: battery empty
inline constexpr int kOtaMinMv = 3700;        // OTA allowed at or above this

// Panel health (protocol/SPEC.md, Refresh policy): after this many non-full
// refreshes the next fetch must ask for a full one; a full refresh resets the
// count.
inline constexpr int kFullAfterNonFullRefreshes = 5;
inline constexpr int kPartialGapSeconds = 1;  // between partial (and fast) refreshes
inline constexpr int kFullGapSeconds = 3;     // between full refreshes

// Backoff (protocol/SPEC.md, Offline behaviour): 60 s, then 2 m, then 5 m,
// capped; after kOfflineAfterFailures consecutive failures the device is
// offline.
inline constexpr int kOfflineAfterFailures = 3;
inline constexpr int kBackoffSeconds[] = {60, 120, 300};

// The state the wake program keeps between wakes, in RTC memory
// (firmware/SPEC.md, Memory). A plain struct with no pointers, so it can be
// saved and restored as raw bytes.
struct State {
    int nonFullRefreshes = 0;     // since the last full refresh
    int consecutiveFailures = 0;  // capped at kOfflineAfterFailures
    bool offline = false;         // the offline badge is currently drawn
};

// --- Refresh policy ---

// Whether the next fetch must ask for a full frame, `GET /frame?full=1`.
bool wantsFullFrame(const State& state);

// Record a refresh the panel has drawn; a full refresh resets the count.
void recordRefresh(State& state, Refresh refresh);

// How long to wait after a refresh of this kind before drawing the next one.
int minGapSeconds(Refresh refresh);

// --- Backoff and the offline badge ---

// Seconds to wait before the next wake after failures, or 0 when healthy (the
// wake program then uses the server's `X-Paperboy-Next`).
int backoffSeconds(const State& state);

// Record a wake that hit an error. Returns true when the offline badge must be
// drawn: the first failure that takes the device offline, once per period.
bool recordFailure(State& state);

// Record a wake that completed. Returns true when the offline badge must be
// cleared: the first success after being offline.
bool recordSuccess(State& state);

// --- Battery ---

// What to do for this voltage sample.
Battery batteryState(int batteryMv);

// Whether OTA is allowed at this voltage.
bool otaAllowed(int batteryMv);

}  // namespace paperboy::policy
