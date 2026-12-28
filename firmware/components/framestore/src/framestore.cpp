#include "paperboy/framestore.h"

#include <algorithm>
#include <cstring>
#include <utility>

namespace paperboy {
namespace {

// Slot header (ADR 0010): magic, sequence number, format, ETag, length, CRC,
// then the frame body. Fields are little-endian so the on-flash layout does not
// depend on the host's byte order.
constexpr std::uint32_t kMagic = 0x53464250u;  // bytes 'P','B','F','S' on flash
constexpr std::size_t kMagicOffset = 0;
constexpr std::size_t kSequenceOffset = 4;
constexpr std::size_t kFormatOffset = 8;
constexpr std::size_t kLengthOffset = 12;
constexpr std::size_t kCrcOffset = 16;
constexpr std::size_t kEtagOffset = 20;
constexpr std::size_t kEtagCapacity = 64;  // including the NUL; fits any ETag

// Bytes per read when folding a body into its CRC.
constexpr std::size_t kReadChunk = 256;

static_assert(kEtagOffset + kEtagCapacity == 84, "header size is fixed on flash");

std::uint32_t loadLe32(const std::uint8_t* p) {
  return static_cast<std::uint32_t>(p[0]) | (static_cast<std::uint32_t>(p[1]) << 8) |
         (static_cast<std::uint32_t>(p[2]) << 16) | (static_cast<std::uint32_t>(p[3]) << 24);
}

void storeLe32(std::uint8_t* p, std::uint32_t value) {
  p[0] = static_cast<std::uint8_t>(value);
  p[1] = static_cast<std::uint8_t>(value >> 8);
  p[2] = static_cast<std::uint8_t>(value >> 16);
  p[3] = static_cast<std::uint8_t>(value >> 24);
}

// CRC-32 (IEEE 802.3), the same as the ROM and zlib: chain a running value
// through successive buffers, starting from 0.
std::uint32_t crc32(std::uint32_t seed, const std::uint8_t* data, std::size_t len) {
  std::uint32_t crc = seed ^ 0xFFFFFFFFu;
  for (std::size_t i = 0; i < len; ++i) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; ++bit) {
      crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
    }
  }
  return crc ^ 0xFFFFFFFFu;
}

}  // namespace

FrameStore::FrameStore(Flash& flash, Geometry geometry, std::size_t regionSize)
    : flash_(flash),
      geometry_(geometry),
      region_size_(regionSize),
      stride_(0),
      slot_count_(0) {
  const std::size_t sector = flash_.sectorSize();
  if (sector == 0) {
    return;
  }
  // A slot holds the header plus the largest body (gray2) and owns whole
  // sectors, so erasing the next slot never touches its neighbour.
  const std::size_t needed = kHeaderBytes + geometry_.gray2Bytes();
  stride_ = ((needed + sector - 1) / sector) * sector;
  slot_count_ = stride_ == 0 ? 0 : region_size_ / stride_;
}

std::optional<Frame> FrameStore::load() const {
  // Candidates first (header only), newest sequence first, then verify each CRC
  // in turn: a torn newest slot falls through to the one before it.
  std::vector<std::pair<std::uint32_t, std::size_t>> candidates;
  for (std::size_t slot = 0; slot < slot_count_; ++slot) {
    std::uint8_t raw[kHeaderBytes];
    readRawHeader(slot, raw);
    SlotHeader header;
    if (decodeHeader(raw, &header)) {
      candidates.emplace_back(header.sequence, slot);
    }
  }
  std::sort(candidates.begin(), candidates.end(),
            [](const auto& a, const auto& b) { return a.first > b.first; });

  for (const auto& candidate : candidates) {
    const std::size_t slot = candidate.second;
    std::uint8_t raw[kHeaderBytes];
    readRawHeader(slot, raw);
    SlotHeader header;
    if (!decodeHeader(raw, &header)) {
      continue;
    }
    Frame frame;
    frame.format = header.format;
    frame.etag = header.etag;
    frame.data.resize(header.length);
    if (readBody(slot, raw, header, frame.data.data()) != header.crc) {
      continue;  // torn or corrupt: try the next-oldest slot
    }
    return frame;
  }
  return std::nullopt;
}

bool FrameStore::save(const Frame& frame) {
  if (slot_count_ == 0 || !frameValid(frame)) {
    return false;
  }

  // The next slot in the ring is the one after the newest header, torn or not:
  // writing after the newest valid slot instead could erase the frame we kept.
  std::size_t index = 0;
  std::uint32_t sequence = 1;
  std::uint32_t previous = 0;
  if (newestSlot(&index, &previous)) {
    index = (index + 1) % slot_count_;
    sequence = previous + 1;
  }

  const std::size_t base = index * stride_;
  for (std::size_t offset = 0; offset < stride_; offset += flash_.sectorSize()) {
    flash_.eraseSector(base + offset);
  }

  std::uint8_t raw[kHeaderBytes] = {};
  storeLe32(raw + kMagicOffset, kMagic);
  storeLe32(raw + kSequenceOffset, sequence);
  raw[kFormatOffset] = static_cast<std::uint8_t>(frame.format);
  storeLe32(raw + kLengthOffset, static_cast<std::uint32_t>(frame.data.size()));
  storeLe32(raw + kCrcOffset, 0);
  std::memcpy(raw + kEtagOffset, frame.etag.c_str(), frame.etag.size());

  std::uint32_t crc = crc32(0, raw, sizeof(raw));
  crc = crc32(crc, frame.data.data(), frame.data.size());
  storeLe32(raw + kCrcOffset, crc);

  flash_.write(base, raw, sizeof(raw));
  flash_.write(base + kHeaderBytes, frame.data.data(), frame.data.size());
  return true;
}

bool FrameStore::applyPartial(const Window& window, const std::uint8_t* bw1,
                              const std::string& etag) {
  if (bw1 == nullptr || !windowValid(window)) {
    return false;
  }
  auto frame = load();
  if (!frame.has_value()) {
    return false;
  }
  overlay(frame->data.data(), frame->format, window, bw1);
  frame->etag = etag;
  return save(*frame);
}

std::optional<std::vector<std::uint8_t>> FrameStore::oldImage() const {
  auto frame = load();
  if (!frame.has_value()) {
    return std::nullopt;
  }
  if (frame->format == FrameFormat::Bw1) {
    return frame->data;
  }

  // gray2 -> bw1: levels 0-1 are black, 2-3 white (ADR 0010).
  std::vector<std::uint8_t> out(geometry_.bw1Bytes(), 0);
  for (std::size_t byte = 0; byte < frame->data.size(); ++byte) {
    const std::uint8_t levels = frame->data[byte];
    for (int pixel = 0; pixel < 4; ++pixel) {
      if (((levels >> (6 - 2 * pixel)) & 0x3u) >= 2) {
        const std::size_t index = byte * 4 + static_cast<std::size_t>(pixel);
        out[index / 8] |= static_cast<std::uint8_t>(1u << (7 - index % 8));
      }
    }
  }
  return out;
}

void FrameStore::readRawHeader(std::size_t slot, std::uint8_t* raw) const {
  flash_.read(slot * stride_, raw, kHeaderBytes);
}

bool FrameStore::decodeHeader(const std::uint8_t* raw, SlotHeader* out) const {
  if (loadLe32(raw + kMagicOffset) != kMagic) {
    return false;  // erased (0xFF...) or never written by us
  }
  const std::uint8_t raw_format = raw[kFormatOffset];
  if (raw_format != static_cast<std::uint8_t>(FrameFormat::Gray2) &&
      raw_format != static_cast<std::uint8_t>(FrameFormat::Bw1)) {
    return false;
  }
  const FrameFormat format = static_cast<FrameFormat>(raw_format);
  const std::uint32_t length = loadLe32(raw + kLengthOffset);
  if (length != expectedBytes(format)) {
    return false;  // a torn header cannot claim a body the slot can't hold
  }

  out->sequence = loadLe32(raw + kSequenceOffset);
  out->format = format;
  out->length = length;
  out->crc = loadLe32(raw + kCrcOffset);
  std::size_t etag_length = 0;
  while (etag_length < kEtagCapacity && raw[kEtagOffset + etag_length] != 0) {
    ++etag_length;
  }
  out->etag.assign(reinterpret_cast<const char*>(raw + kEtagOffset), etag_length);
  return true;
}

std::uint32_t FrameStore::readBody(std::size_t slot, const std::uint8_t* raw,
                                   const SlotHeader& header, std::uint8_t* body) const {
  // The CRC covers the whole header (its own field zeroed) and the body, so a
  // header written but a body still erased is caught too.
  std::uint8_t copy[kHeaderBytes];
  std::memcpy(copy, raw, sizeof(copy));
  storeLe32(copy + kCrcOffset, 0);
  std::uint32_t crc = crc32(0, copy, sizeof(copy));

  // Read the body in chunks straight into the caller's frame buffer: 96 KB need
  // not sit in two places just to check four bytes.
  std::size_t remaining = header.length;
  std::size_t offset = slot * stride_ + kHeaderBytes;
  std::size_t written = 0;
  while (remaining > 0) {
    const std::size_t take = std::min(remaining, kReadChunk);
    flash_.read(offset, body + written, take);
    crc = crc32(crc, body + written, take);
    offset += take;
    written += take;
    remaining -= take;
  }
  return crc;
}

std::size_t FrameStore::expectedBytes(FrameFormat format) const {
  if (!geometryValid()) {
    return 0;
  }
  switch (format) {
    case FrameFormat::Gray2:
      return geometry_.gray2Bytes();
    case FrameFormat::Bw1:
      return geometry_.bw1Bytes();
  }
  return 0;
}

bool FrameStore::geometryValid() const {
  return geometry_.width > 0 && geometry_.height > 0 && geometry_.width % 8 == 0;
}

bool FrameStore::frameValid(const Frame& frame) const {
  if (frame.etag.size() >= kEtagCapacity) {
    return false;
  }
  const std::size_t expected = expectedBytes(frame.format);
  return expected != 0 && frame.data.size() == expected;
}

bool FrameStore::windowValid(const Window& window) const {
  return geometryValid() && window.x >= 0 && window.y >= 0 && window.w > 0 && window.h > 0 &&
         window.x % 8 == 0 && window.w % 8 == 0 && window.x + window.w <= geometry_.width &&
         window.y + window.h <= geometry_.height;
}

void FrameStore::overlay(std::uint8_t* data, FrameFormat format, const Window& window,
                         const std::uint8_t* bw1) const {
  const int window_stride = window.w / 8;
  for (int row = 0; row < window.h; ++row) {
    const std::uint8_t* window_row = bw1 + static_cast<std::size_t>(row) * window_stride;
    const int y = window.y + row;
    const std::size_t pixel = static_cast<std::size_t>(y) * geometry_.width + window.x;
    for (int col = 0; col < window.w; ++col) {
      const bool white = ((window_row[col / 8] >> (7 - col % 8)) & 1u) != 0;
      if (format == FrameFormat::Bw1) {
        std::uint8_t& byte = data[(pixel + col) / 8];
        const std::uint8_t mask = static_cast<std::uint8_t>(1u << (7 - (pixel + col) % 8));
        byte = white ? static_cast<std::uint8_t>(byte | mask)
                     : static_cast<std::uint8_t>(byte & ~mask);
      } else {
        // A bw1 pixel is white or black, so the gray2 level is 3 or 0: nibble
        // (6 - 2*(pixel%4)), MSB first (protocol/SPEC.md, Frame body).
        std::uint8_t& byte = data[(pixel + col) / 4];
        const int shift = 6 - 2 * static_cast<int>((pixel + col) % 4);
        const std::uint8_t level = white ? 0x3u : 0x0u;
        byte = static_cast<std::uint8_t>((byte & ~(0x3u << shift)) | (level << shift));
      }
    }
  }
}

bool FrameStore::newestSlot(std::size_t* index, std::uint32_t* sequence) const {
  bool found = false;
  for (std::size_t slot = 0; slot < slot_count_; ++slot) {
    std::uint8_t raw[kHeaderBytes];
    readRawHeader(slot, raw);
    SlotHeader header;
    if (!decodeHeader(raw, &header)) {
      continue;
    }
    if (!found || header.sequence > *sequence) {
      *index = slot;
      *sequence = header.sequence;
      found = true;
    }
  }
  return found;
}

}  // namespace paperboy
