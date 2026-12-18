#pragma once

// Frame store: a ring of CRC'd slots in a raw flash region holding the last
// frame the panel showed, so partial refreshes and offline redraws survive deep
// sleep (firmware/SPEC.md, Modules; docs/adr/0010-frame-store-in-flash.md).
//
// Pure logic: no ESP-IDF includes, so the host test project builds it too. It
// talks to flash through the small `Flash` seam below (read, erase sector,
// write); the device adapter will wrap `esp_partition`, host tests use an
// in-memory fake. Frame bodies follow protocol/SPEC.md, Frame body.

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace paperboy {

// The frame body encodings (protocol/SPEC.md, Frame body).
enum class FrameFormat : std::uint8_t {
  Gray2 = 1,  // 2 bpp, 4 levels, 4 pixels/byte, 0 = black, 3 = white
  Bw1 = 2,    // 1 bpp, 8 pixels/byte, 1 = white
};

// The panel size the store is sized for. The default is the v1 panel, 800x480
// (firmware/SPEC.md, Pins); tests use a small geometry.
struct Geometry {
  int width = 800;
  int height = 480;

  // Bytes in a frame body of each format at this geometry.
  std::size_t bw1Bytes() const {
    return static_cast<std::size_t>(width) * static_cast<std::size_t>(height) / 8;
  }
  std::size_t gray2Bytes() const {
    return static_cast<std::size_t>(width) * static_cast<std::size_t>(height) / 4;
  }
};

// One frame: the packed body plus the header fields the store keeps.
struct Frame {
  FrameFormat format = FrameFormat::Gray2;
  std::string etag;  // the server's ETag; may be empty
  std::vector<std::uint8_t> data;
};

// A partial-refresh window (protocol/SPEC.md, Frame response headers): `x` and
// `w` are multiples of 8, and the body covers only the window.
struct Window {
  int x = 0;
  int y = 0;
  int w = 0;
  int h = 0;
};

// The whole flash seam: everything the store needs from the part. Offsets are
// bytes from the start of the region the store owns, so an adapter maps them
// onto the partition and a fake keeps them in a buffer.
class Flash {
 public:
  virtual ~Flash() = default;

  // Erase granularity in bytes; power of two on real parts.
  virtual std::size_t sectorSize() const = 0;
  virtual void read(std::size_t offset, void* dst, std::size_t len) const = 0;
  virtual void eraseSector(std::size_t offset) = 0;
  virtual void write(std::size_t offset, const void* src, std::size_t len) = 0;
};

class FrameStore {
 public:
  // `regionSize` is the raw partition's size (firmware/partitions.csv).
  FrameStore(Flash& flash, Geometry geometry, std::size_t regionSize);

  // The newest slot whose CRC checks out, or nullopt when the store holds no
  // frame: never written, every slot erased, or every slot torn.
  std::optional<Frame> load() const;

  // Writes `frame` into the next slot in the ring, erasing it first. Returns
  // whether the frame was written; a bad format, length or ETag is refused.
  bool save(const Frame& frame);

  // Takes the stored frame, overlays a bw1 window onto it and saves the result
  // as a new slot, keeping the frame's format. `etag` is the ETag of the frame
  // the window came from; `bw1` points to w*h/8 packed bytes. Returns whether
  // the store held a frame to build on.
  bool applyPartial(const Window& window, const std::uint8_t* bw1, const std::string& etag);

  // The 1-bit "old" image of the stored frame (ADR 0010): a bw1 frame as-is; a
  // gray2 frame thresholded, levels 0-1 black and 2-3 white. nullopt when the
  // store holds no frame.
  std::optional<std::vector<std::uint8_t>> oldImage() const;

  // The slot layout, for adapters and tests.
  Geometry geometry() const { return geometry_; }
  std::size_t regionSize() const { return region_size_; }
  std::size_t slotSize() const { return stride_; }
  std::size_t slotCount() const { return slot_count_; }

  // The fixed size of a slot header on flash; the layout is stable across
  // firmware versions, so an adapter may rely on it.
  static constexpr std::size_t kHeaderBytes = 84;

 private:
  // A slot header as read back, once its fields look plausible.
  struct SlotHeader {
    std::uint32_t sequence = 0;
    FrameFormat format = FrameFormat::Gray2;
    std::uint32_t length = 0;
    std::uint32_t crc = 0;
    std::string etag;
  };

  void readRawHeader(std::size_t slot, std::uint8_t* raw) const;
  bool decodeHeader(const std::uint8_t* raw, SlotHeader* out) const;
  std::uint32_t readBody(std::size_t slot, const std::uint8_t* raw, const SlotHeader& header,
                         std::uint8_t* body) const;

  std::size_t expectedBytes(FrameFormat format) const;
  bool geometryValid() const;
  bool frameValid(const Frame& frame) const;
  bool windowValid(const Window& window) const;
  void overlay(std::uint8_t* data, FrameFormat format, const Window& window,
               const std::uint8_t* bw1) const;

  // The newest slot by header sequence number (regardless of CRC), for choosing
  // where the next save lands. Saves advance one slot per write, so this is the
  // slot a torn write occupied too.
  bool newestSlot(std::size_t* index, std::uint32_t* sequence) const;

  Flash& flash_;
  Geometry geometry_;
  std::size_t region_size_;
  std::size_t stride_;
  std::size_t slot_count_;
};

}  // namespace paperboy
