#pragma once

#include <cstddef>
#include <cstdint>

namespace paperboy {

// The logring: a fixed 2 KB ring of short log lines held in RTC memory, so the
// device's recent logs survive deep sleep. The wake program appends to it, and
// `POST /status` sends it as `log`, after which it is cleared on a successful
// report (firmware/SPEC.md, Modules; protocol/SPEC.md, Status body).
//
// It is a plain struct with no pointers, no virtuals and no heap allocation,
// so it can live in an RTC_DATA_ATTR variable across deep sleep. On a cold
// power-on that memory holds garbage; logring_init detects that with a magic
// and CRC check and starts empty, while a valid ring is kept across a wake.

// The longest line, in characters, excluding the terminating NUL. Longer lines
// are truncated.
constexpr std::size_t kLogLineMax = 47;

// How many lines the ring holds before it starts dropping the oldest.
constexpr std::size_t kLogRingLines = 42;

// The RTC-memory budget the ring is sized to, in bytes. `sizeof(LogRing)` must
// equal this exactly.
constexpr std::size_t kLogRingBytes = 2048;

// Ring layout, in bytes. kLogRingPadBytes absorbs what the slots don't to keep
// the total exactly kLogRingBytes.
constexpr std::size_t kLogRingHeaderBytes = 8;                  // magic(4) + count(2) + head(2)
constexpr std::size_t kLogRingSlotBytes = kLogLineMax + 1;      // text plus NUL
constexpr std::size_t kLogRingCrcBytes = 4;
constexpr std::size_t kLogRingPadBytes =
    kLogRingBytes - kLogRingHeaderBytes - kLogRingLines * kLogRingSlotBytes - kLogRingCrcBytes;

// A fixed 2 KB ring in RTC memory. Plain and trivially copyable: no pointers,
// no heap. Check it with a magic/CRC (logring_init) before trusting it.
struct LogRing {
    uint32_t magic;                              // valid when the ring holds data
    uint16_t count;                              // stored lines, <= kLogRingLines
    uint16_t head;                               // next slot to write
    char lines[kLogRingLines][kLogRingSlotBytes];
    uint8_t pad[kLogRingPadBytes];
    uint32_t crc;                                // over every byte before it
};

static_assert(sizeof(LogRing) == kLogRingBytes,
              "LogRing must be exactly its 2 KB RTC budget");

// Prepare a ring for use. If it holds valid data (magic and CRC match) it is
// kept, so logs survive a deep-sleep wake; otherwise it is cleared, so a cold
// power-on starts empty.
void logring_init(LogRing* ring);

// Drop every stored line.
void logring_clear(LogRing* ring);

// Append one line, truncated to kLogLineMax characters. When the ring is full
// the oldest line is dropped. A null pointer is ignored.
void logring_append(LogRing* ring, const char* line);

// The number of stored lines (0 for an invalid ring).
std::size_t logring_count(const LogRing* ring);

// The line at `index`, oldest first (0 is the oldest), or nullptr when `index`
// is out of range or the ring is invalid. The pointer stays valid until the
// next append or clear.
const char* logring_line(const LogRing* ring, std::size_t index);

}  // namespace paperboy
