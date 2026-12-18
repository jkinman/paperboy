// Tests for the refresh policy (firmware/components/policy). The seam is the
// module's public interface: every test drives the wake program's decisions
// through it and reads the state it leaves behind (firmware/SPEC.md,
// Behaviour; protocol/SPEC.md, Refresh policy).
#include <doctest/doctest.h>

#include <paperboy/policy.h>

#include <cstring>
#include <type_traits>

using paperboy::policy::Battery;
using paperboy::policy::Refresh;
using paperboy::policy::State;

TEST_CASE("the next fetch is forced full after five non-full refreshes") {
    State state;

    // Exactly five: the first four still fetch normally, the fifth flips it.
    for (int drawn = 0; drawn < 5; ++drawn) {
        CHECK_FALSE(paperboy::policy::wantsFullFrame(state));
        paperboy::policy::recordRefresh(state, Refresh::Partial);
    }
    CHECK(paperboy::policy::wantsFullFrame(state));
}

TEST_CASE("fast and partial refreshes both count as non-full") {
    State state;
    paperboy::policy::recordRefresh(state, Refresh::Fast);
    paperboy::policy::recordRefresh(state, Refresh::Partial);
    paperboy::policy::recordRefresh(state, Refresh::Fast);
    paperboy::policy::recordRefresh(state, Refresh::Partial);
    CHECK_FALSE(paperboy::policy::wantsFullFrame(state));
    paperboy::policy::recordRefresh(state, Refresh::Fast);
    CHECK(paperboy::policy::wantsFullFrame(state));
}

TEST_CASE("a full refresh resets the count") {
    State state;
    for (int i = 0; i < 5; ++i) {
        paperboy::policy::recordRefresh(state, Refresh::Partial);
    }
    REQUIRE(paperboy::policy::wantsFullFrame(state));

    paperboy::policy::recordRefresh(state, Refresh::Full);
    CHECK_FALSE(paperboy::policy::wantsFullFrame(state));

    // It takes five more non-full refreshes to force one again.
    for (int i = 0; i < 4; ++i) {
        paperboy::policy::recordRefresh(state, Refresh::Partial);
        CHECK_FALSE(paperboy::policy::wantsFullFrame(state));
    }
    paperboy::policy::recordRefresh(state, Refresh::Partial);
    CHECK(paperboy::policy::wantsFullFrame(state));
}

TEST_CASE("minimum gaps between refreshes") {
    struct Row {
        Refresh refresh;
        int seconds;
    };
    const Row rows[] = {
        {Refresh::Full, 3},
        {Refresh::Partial, 1},
        {Refresh::Fast, 1},
    };
    for (const Row& row : rows) {
        CHECK(paperboy::policy::minGapSeconds(row.refresh) == row.seconds);
    }
}

TEST_CASE("consecutive failures back off and draw the offline badge once") {
    State state;
    struct Row {
        int nextWakeSeconds;
        bool drawBadge;
    };
    const Row rows[] = {
        {60, false},   // 1st failure
        {120, false},  // 2nd
        {300, true},   // 3rd: offline; draw the badge
        {300, false},  // 4th: still offline, no redraw
        {300, false},  // 5th
    };
    for (const Row& row : rows) {
        const bool draw = paperboy::policy::recordFailure(state);
        CHECK(draw == row.drawBadge);
        CHECK(paperboy::policy::backoffSeconds(state) == row.nextWakeSeconds);
    }
}

TEST_CASE("a success resets backoff and clears the offline badge once") {
    State state;
    CHECK(paperboy::policy::backoffSeconds(state) == 0);
    CHECK_FALSE(paperboy::policy::recordSuccess(state));  // healthy: nothing to clear

    paperboy::policy::recordFailure(state);
    paperboy::policy::recordFailure(state);
    REQUIRE(paperboy::policy::recordFailure(state));
    CHECK(paperboy::policy::backoffSeconds(state) == 300);

    CHECK(paperboy::policy::recordSuccess(state));  // recovery: clear once
    CHECK(paperboy::policy::backoffSeconds(state) == 0);
    CHECK_FALSE(paperboy::policy::recordSuccess(state));  // and not again
}

TEST_CASE("the offline badge is drawn once per offline period") {
    State state;
    int draws = 0;

    for (int i = 0; i < 3; ++i) {
        if (paperboy::policy::recordFailure(state)) ++draws;
    }
    CHECK(draws == 1);

    for (int i = 0; i < 5; ++i) {  // still offline: no more draws
        if (paperboy::policy::recordFailure(state)) ++draws;
    }
    CHECK(draws == 1);
    REQUIRE(paperboy::policy::recordSuccess(state));

    for (int i = 0; i < 3; ++i) {  // a second offline period draws again
        if (paperboy::policy::recordFailure(state)) ++draws;
    }
    CHECK(draws == 2);
}

TEST_CASE("battery thresholds and OTA") {
    struct Row {
        int batteryMv;
        Battery battery;
        bool ota;
    };
    const Row rows[] = {
        {2900, Battery::Empty, false},
        {3099, Battery::Empty, false},
        {3100, Battery::ChargeMe, false},  // exactly the empty threshold: not empty
        {3299, Battery::ChargeMe, false},
        {3300, Battery::Normal, false},  // exactly the charge-me threshold: normal
        {3699, Battery::Normal, false},
        {3700, Battery::Normal, true},  // exactly the OTA threshold: allowed
        {4200, Battery::Normal, true},
    };
    for (const Row& row : rows) {
        CAPTURE(row.batteryMv);
        CHECK(paperboy::policy::batteryState(row.batteryMv) == row.battery);
        CHECK(paperboy::policy::otaAllowed(row.batteryMv) == row.ota);
    }
}

TEST_CASE("state is a plain struct that can live in RTC memory") {
    static_assert(std::is_trivially_copyable_v<State>,
                  "state must be trivially copyable for RTC memory");
    static_assert(std::is_standard_layout_v<State>,
                  "state must be standard layout for RTC memory");
    static_assert(sizeof(State) <= 16,
                  "state must stay a few plain fields, no pointers");

    // A raw byte copy round-trips every field, the way RTC memory restore will.
    State state;
    paperboy::policy::recordRefresh(state, Refresh::Partial);
    paperboy::policy::recordRefresh(state, Refresh::Fast);
    for (int i = 0; i < 3; ++i) {
        paperboy::policy::recordFailure(state);  // go offline
    }
    REQUIRE(state.offline);
    State restored;
    std::memcpy(&restored, &state, sizeof state);
    CHECK(restored.nonFullRefreshes == state.nonFullRefreshes);
    CHECK(restored.consecutiveFailures == state.consecutiveFailures);
    CHECK(restored.offline == state.offline);
}
