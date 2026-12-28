#include "paperboy/policy.h"

namespace paperboy::policy {

bool wantsFullFrame(const State& state) {
    return state.nonFullRefreshes >= kFullAfterNonFullRefreshes;
}

void recordRefresh(State& state, Refresh refresh) {
    if (refresh == Refresh::Full) {
        state.nonFullRefreshes = 0;
    } else if (state.nonFullRefreshes < kFullAfterNonFullRefreshes) {
        ++state.nonFullRefreshes;
    }
}

int minGapSeconds(Refresh refresh) {
    // A full refresh flashes and must settle; fast and partial do not.
    return refresh == Refresh::Full ? kFullGapSeconds : kPartialGapSeconds;
}

int backoffSeconds(const State& state) {
    if (state.consecutiveFailures <= 0) {
        return 0;
    }
    int step = state.consecutiveFailures;
    if (step > kOfflineAfterFailures) {
        step = kOfflineAfterFailures;  // capped
    }
    return kBackoffSeconds[step - 1];
}

bool recordFailure(State& state) {
    if (state.consecutiveFailures < kOfflineAfterFailures) {
        ++state.consecutiveFailures;
    }
    if (state.consecutiveFailures >= kOfflineAfterFailures && !state.offline) {
        state.offline = true;
        return true;  // draw the offline badge, once per offline period
    }
    return false;
}

bool recordSuccess(State& state) {
    const bool wasOffline = state.offline;
    state.consecutiveFailures = 0;
    state.offline = false;
    return wasOffline;  // clear the offline badge, once, on recovery
}

Battery batteryState(int batteryMv) {
    if (batteryMv < kBatteryEmptyMv) {
        return Battery::Empty;
    }
    if (batteryMv < kChargeMeMv) {
        return Battery::ChargeMe;
    }
    return Battery::Normal;
}

bool otaAllowed(int batteryMv) { return batteryMv >= kOtaMinMv; }

}  // namespace paperboy::policy
