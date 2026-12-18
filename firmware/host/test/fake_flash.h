// host test double for the Flash seam.

#pragma once

#include <paperboy/framestore.h>

#include <cstdint>
#include <cstring>
#include <vector>

namespace paperboy {
namespace test {

// An in-memory flash region: erased to 0xFF, sector erase, writes that only
// clear bits (as real NOR flash does). Adds the observability the real part
// does not need: erase counts per sector, raw bytes, and a byte budget that
// truncates writes to simulate a power cut mid-write.
class FakeFlash : public Flash {
 public:
  explicit FakeFlash(std::size_t size, std::size_t sector_size = 4096)
      : bytes_(size, 0xFF),
        sector_size_(sector_size),
        erases_(size / sector_size, 0) {}

  std::size_t sectorSize() const override { return sector_size_; }

  void read(std::size_t offset, void* dst, std::size_t len) const override {
    std::memcpy(dst, bytes_.data() + offset, len);
  }

  void eraseSector(std::size_t offset) override {
    const std::size_t sector = offset / sector_size_;
    ++erases_[sector];
    std::memset(bytes_.data() + sector * sector_size_, 0xFF, sector_size_);
  }

  void write(std::size_t offset, const void* src, std::size_t len) override {
    const auto* in = static_cast<const std::uint8_t*>(src);
    if (byte_budget_ >= 0) {
      if (static_cast<std::size_t>(byte_budget_) < len) {
        len = static_cast<std::size_t>(byte_budget_);
      }
      byte_budget_ -= static_cast<long long>(len);
    }
    for (std::size_t i = 0; i < len; ++i) {
      bytes_[offset + i] &= in[i];
    }
  }

  // Simulate a power cut: only the next `bytes` bytes written will land.
  void cutAfter(std::size_t bytes) { byte_budget_ = static_cast<long long>(bytes); }
  void allowAllWrites() { byte_budget_ = -1; }

  // How many times a sector has been erased.
  int eraseCount(std::size_t sector) const { return erases_[sector]; }

  // Raw access, for corrupting a slot by hand.
  std::uint8_t& byte(std::size_t offset) { return bytes_[offset]; }
  const std::uint8_t& byte(std::size_t offset) const { return bytes_[offset]; }

 private:
  std::vector<std::uint8_t> bytes_;
  std::size_t sector_size_;
  std::vector<int> erases_;
  long long byte_budget_ = -1;
};

}  // namespace test
}  // namespace paperboy
