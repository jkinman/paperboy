// Tests for the logring: the fixed 2 KB ring of short log lines that lives in
// RTC memory, goes out as `log` in POST /status and is cleared after a
// successful report (firmware/SPEC.md, Modules; protocol/SPEC.md, Status body).
//
// The seam is the public API in paperboy/logring.h plus the plain struct;
// nothing here reaches into the implementation.
#include <doctest/doctest.h>

#include <paperboy/logring.h>

#include <cstddef>
#include <cstring>
#include <string>
#include <type_traits>
#include <vector>

namespace {

using paperboy::LogRing;
using paperboy::logring_append;
using paperboy::logring_clear;
using paperboy::logring_count;
using paperboy::logring_init;
using paperboy::logring_line;

// Read every stored line, oldest first, the way the firmware builds the `log`
// array for POST /status.
std::vector<std::string> read_all(const LogRing& ring) {
    std::vector<std::string> lines;
    for (std::size_t i = 0; i < logring_count(&ring); ++i) {
        lines.emplace_back(logring_line(&ring, i));
    }
    return lines;
}

// A fresh ring is RTC-memory resident: a fixed 2 KB, trivially copyable, plain
// struct with no pointers and no heap.
static_assert(sizeof(LogRing) == paperboy::kLogRingBytes,
              "the logring must be exactly its 2 KB RTC budget");
static_assert(std::is_trivially_copyable<LogRing>::value,
              "the logring must be safe to place in RTC memory");
static_assert(std::is_standard_layout<LogRing>::value,
              "the logring must be a plain struct");

}  // namespace

TEST_CASE("a fresh ring starts empty, even over cold power-on garbage") {
    LogRing ring;
    std::memset(&ring, 0xAB, sizeof(ring));  // uninitialised RTC memory
    logring_init(&ring);
    CHECK(logring_count(&ring) == 0);
    CHECK(logring_line(&ring, 0) == nullptr);
}

TEST_CASE("appended lines read back oldest first") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, "first");
    logring_append(&ring, "second");
    logring_append(&ring, "third");

    CHECK(logring_count(&ring) == 3);
    const std::vector<std::string> lines = read_all(ring);
    REQUIRE(lines.size() == 3);
    CHECK(lines[0] == "first");
    CHECK(lines[1] == "second");
    CHECK(lines[2] == "third");
}

TEST_CASE("a long line is truncated to the maximum length") {
    LogRing ring;
    logring_init(&ring);
    const std::string long_line(200, 'x');
    logring_append(&ring, long_line.c_str());

    REQUIRE(logring_count(&ring) == 1);
    const std::string stored = logring_line(&ring, 0);
    CHECK(stored.size() == paperboy::kLogLineMax);
    CHECK(stored == std::string(paperboy::kLogLineMax, 'x'));
}

TEST_CASE("a full ring drops the oldest lines") {
    LogRing ring;
    logring_init(&ring);
    const std::size_t capacity = paperboy::kLogRingLines;
    for (std::size_t i = 0; i < capacity + 3; ++i) {
        logring_append(&ring, ("line " + std::to_string(i)).c_str());
    }

    CHECK(logring_count(&ring) == capacity);
    const std::vector<std::string> lines = read_all(ring);
    REQUIRE(lines.size() == capacity);
    CHECK(lines.front() == "line 3");  // the first three were dropped
    CHECK(lines.back() == "line " + std::to_string(capacity + 2));
}

TEST_CASE("a null line is ignored") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, nullptr);
    CHECK(logring_count(&ring) == 0);
}

TEST_CASE("reading past the end yields nullptr") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, "only");
    CHECK(logring_line(&ring, 1) == nullptr);
}

TEST_CASE("clear removes every line and the ring is reusable") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, "a");
    logring_append(&ring, "b");
    logring_clear(&ring);

    CHECK(logring_count(&ring) == 0);
    CHECK(logring_line(&ring, 0) == nullptr);

    logring_append(&ring, "c");
    const std::vector<std::string> lines = read_all(ring);
    REQUIRE(lines.size() == 1);
    CHECK(lines[0] == "c");
}

TEST_CASE("a corrupted ring is detected and reset") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, "keep me");

    ring.lines[0][0] = static_cast<char>(ring.lines[0][0] ^ 0x01);  // bit rot
    logring_init(&ring);

    CHECK(logring_count(&ring) == 0);
    CHECK(logring_line(&ring, 0) == nullptr);
}

TEST_CASE("a valid ring survives init across a deep-sleep wake") {
    LogRing ring;
    logring_init(&ring);
    logring_append(&ring, "before sleep");

    logring_init(&ring);  // the next wake re-runs init over retained RTC memory

    const std::vector<std::string> lines = read_all(ring);
    REQUIRE(lines.size() == 1);
    CHECK(lines[0] == "before sleep");
}
