#include "paperboy/logring.h"

#include <cstring>

namespace paperboy {
namespace {

// "LOGR", so a stale or uninitialised RTC buffer fails the validity check.
constexpr uint32_t kMagic = 0x4C4F4752u;

// CRC-32 (IEEE 802.3, reflected), computed bitwise; the ring is small and this
// runs at most a couple of times per wake.
uint32_t crc32(const uint8_t* data, std::size_t len) {
    uint32_t crc = 0xFFFFFFFFu;
    for (std::size_t i = 0; i < len; ++i) {
        crc ^= data[i];
        for (int bit = 0; bit < 8; ++bit) {
            crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
        }
    }
    return crc ^ 0xFFFFFFFFu;
}

// The bytes the CRC covers: everything before the crc member.
constexpr std::size_t kCoveredBytes = offsetof(LogRing, crc);

uint32_t checksum(const LogRing* ring) {
    return crc32(reinterpret_cast<const uint8_t*>(ring), kCoveredBytes);
}

bool is_valid(const LogRing* ring) {
    return ring->magic == kMagic && ring->crc == checksum(ring);
}

void stamp(LogRing* ring) {
    ring->crc = crc32(reinterpret_cast<const uint8_t*>(ring), kCoveredBytes);
}

}  // namespace

void logring_clear(LogRing* ring) {
    std::memset(ring, 0, sizeof(LogRing));
    ring->magic = kMagic;
    stamp(ring);
}

void logring_init(LogRing* ring) {
    if (!is_valid(ring)) {
        logring_clear(ring);
    }
}

void logring_append(LogRing* ring, const char* line) {
    if (line == nullptr) {
        return;
    }
    if (!is_valid(ring)) {
        logring_clear(ring);
    }

    std::size_t length = 0;
    while (line[length] != '\0' && length < kLogLineMax) {
        ++length;
    }

    char* slot = ring->lines[ring->head];
    std::memcpy(slot, line, length);
    slot[length] = '\0';

    ring->head = static_cast<uint16_t>((ring->head + 1) % kLogRingLines);
    if (ring->count < kLogRingLines) {
        ++ring->count;
    }
    stamp(ring);
}

std::size_t logring_count(const LogRing* ring) {
    return is_valid(ring) ? ring->count : 0;
}

const char* logring_line(const LogRing* ring, std::size_t index) {
    if (!is_valid(ring) || index >= ring->count) {
        return nullptr;
    }
    const std::size_t oldest = (ring->head + kLogRingLines - ring->count) % kLogRingLines;
    return ring->lines[(oldest + index) % kLogRingLines];
}

}  // namespace paperboy
