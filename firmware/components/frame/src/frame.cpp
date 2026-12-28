#include "paperboy/frame.h"

#include <cstdint>
#include <string>
#include <utility>
#include <vector>

// Vendored inflate; see README.md for its origin and licence. It is C, so it
// needs C linkage when pulled into this C++ translation unit.
extern "C" {
#include "puff.h"
}

namespace paperboy::frame {
namespace {

// --- CRC-32 (IEEE 802.3), the same polynomial gzip uses ---------------------

std::uint32_t crc32(const std::uint8_t* data, std::size_t len) {
  std::uint32_t crc = 0xFFFFFFFFu;
  for (std::size_t i = 0; i < len; ++i) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; ++bit) {
      crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
    }
  }
  return crc ^ 0xFFFFFFFFu;
}

std::uint32_t loadLe32(const std::uint8_t* p) {
  return static_cast<std::uint32_t>(p[0]) | (static_cast<std::uint32_t>(p[1]) << 8) |
         (static_cast<std::uint32_t>(p[2]) << 16) | (static_cast<std::uint32_t>(p[3]) << 24);
}

// --- header field parsers ---------------------------------------------------

std::string lowerAscii(const std::string& text) {
  std::string out = text;
  for (char& c : out) {
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  return out;
}

bool parseFormat(const std::string& text, Format* out) {
  if (text == "gray2") {
    *out = Format::Gray2;
    return true;
  }
  if (text == "bw1") {
    *out = Format::Bw1;
    return true;
  }
  return false;
}

bool parseRefresh(const std::string& text, Refresh* out) {
  if (text == "full") {
    *out = Refresh::Full;
    return true;
  }
  if (text == "fast") {
    *out = Refresh::Fast;
    return true;
  }
  if (text == "partial") {
    *out = Refresh::Partial;
    return true;
  }
  return false;
}

// A positive decimal integer, or false when it is empty, not all digits, or
// zero. Used for X-Paperboy-Next.
bool parsePositiveInt(const std::string& text, int* out) {
  if (text.empty() || text.size() > 9) return false;  // > 999,999,999 s is nonsense
  int value = 0;
  for (char c : text) {
    if (c < '0' || c > '9') return false;
    value = value * 10 + (c - '0');
  }
  if (value <= 0) return false;
  *out = value;
  return true;
}

enum class WindowParse { Ok, Missing, Malformed, OutOfBounds };

// A window field larger than this is nonsense on an 800x480 panel; the bound
// also keeps `x + w` from overflowing.
constexpr int kWindowFieldMax = 1000000;

// Parse `x,y,w,h`. `x` and `w` must be multiples of 8 (protocol/SPEC.md, Frame
// response headers) and the window must sit inside the panel.
WindowParse parseWindow(const std::string& text, Window* out) {
  if (text.empty()) return WindowParse::Missing;

  int values[4] = {0, 0, 0, 0};
  int count = 0;
  std::size_t i = 0;
  while (true) {
    const std::size_t start = i;
    int value = 0;
    while (i < text.size() && text[i] >= '0' && text[i] <= '9') {
      value = value * 10 + (text[i] - '0');
      if (value > kWindowFieldMax) return WindowParse::Malformed;  // no field is ever this big
      ++i;
    }
    if (i == start || count == 4) return WindowParse::Malformed;  // not a number, or too many
    values[count++] = value;
    if (i == text.size()) break;
    if (text[i] != ',') return WindowParse::Malformed;
    ++i;
  }
  if (count != 4) return WindowParse::Malformed;

  const Window window{values[0], values[1], values[2], values[3]};
  if (window.w <= 0 || window.h <= 0) return WindowParse::Malformed;
  if (window.x % 8 != 0 || window.w % 8 != 0) return WindowParse::Malformed;
  if (window.x + window.w > kPanelWidth || window.y + window.h > kPanelHeight) {
    return WindowParse::OutOfBounds;
  }
  *out = window;
  return WindowParse::Ok;
}

// --- gzip (RFC 1952) --------------------------------------------------------

enum class Gzip { Ok, Corrupt, TooLong };

// Decode a gzip stream into `out`, which is sized to `expected`. A valid stream
// that decodes to more than `expected` reports TooLong rather than Corrupt, so
// the caller can tell a wrong length from a broken body. The trailer's CRC-32
// and ISIZE are verified.
Gzip gunzip(const std::uint8_t* in, std::size_t size, std::size_t expected,
            std::vector<std::uint8_t>* out) {
  if (size < 18) return Gzip::Corrupt;  // header (10) + trailer (8) at minimum
  if (in[0] != 0x1f || in[1] != 0x8b || in[2] != 8) return Gzip::Corrupt;  // magic, CM=deflate
  const std::uint8_t flags = in[3];
  if ((flags & 0xE0) != 0) return Gzip::Corrupt;  // reserved bits must be zero

  std::size_t i = 10;
  if (flags & 0x04) {  // FEXTRA: two-byte little-endian length, then the field
    if (size - i < 2) return Gzip::Corrupt;
    const std::size_t extra = static_cast<std::size_t>(in[i]) | (static_cast<std::size_t>(in[i + 1]) << 8);
    i += 2;
    if (size - i < extra) return Gzip::Corrupt;
    i += extra;
  }
  if (flags & 0x08) {  // FNAME: NUL-terminated
    while (i < size && in[i] != 0) ++i;
    if (i == size) return Gzip::Corrupt;
    ++i;
  }
  if (flags & 0x10) {  // FCOMMENT: NUL-terminated
    while (i < size && in[i] != 0) ++i;
    if (i == size) return Gzip::Corrupt;
    ++i;
  }
  if (flags & 0x02) {  // FHCRC: two bytes we do not check
    if (size - i < 2) return Gzip::Corrupt;
    i += 2;
  }

  out->assign(expected, 0);
  unsigned long destlen = static_cast<unsigned long>(expected);
  unsigned long sourcelen = static_cast<unsigned long>(size - i);
  const int rc = puff(out->data(), &destlen, in + i, &sourcelen);
  if (rc == 1) return Gzip::TooLong;  // output space exhausted: longer than expected
  if (rc != 0) return Gzip::Corrupt;

  const std::size_t consumed = i + static_cast<std::size_t>(sourcelen);
  if (size - consumed < 8) return Gzip::Corrupt;  // no trailer
  const std::uint32_t wantCrc = loadLe32(in + consumed);
  const std::uint32_t wantSize = loadLe32(in + consumed + 4);
  if (wantSize != static_cast<std::uint32_t>(destlen)) return Gzip::Corrupt;
  if (wantCrc != crc32(out->data(), static_cast<std::size_t>(destlen))) return Gzip::Corrupt;

  out->resize(static_cast<std::size_t>(destlen));
  return Gzip::Ok;
}

Result rejected(Reject reason) {
  Result result;
  result.reason = reason;
  return result;
}

}  // namespace

const char* reasonName(Reject reason) {
  switch (reason) {
    case Reject::None: return "ok";
    case Reject::UnknownFormat: return "unknown-format";
    case Reject::UnknownRefresh: return "unknown-refresh";
    case Reject::Gray2NotFull: return "gray2-not-full";
    case Reject::MissingWindow: return "missing-window";
    case Reject::WindowMisaligned: return "window-misaligned";
    case Reject::WindowOutOfBounds: return "window-out-of-bounds";
    case Reject::WrongLength: return "wrong-length";
    case Reject::CorruptGzip: return "corrupt-gzip";
  }
  return "unknown";
}

Result validate(const Headers& headers, const std::uint8_t* body, std::size_t size) {
  Format format = Format::Gray2;
  if (!parseFormat(headers.format, &format)) return rejected(Reject::UnknownFormat);

  Refresh refresh = Refresh::Full;
  if (!parseRefresh(headers.refresh, &refresh)) return rejected(Reject::UnknownRefresh);

  // gray2 is always a full refresh (protocol/SPEC.md, Frame body).
  if (format == Format::Gray2 && refresh != Refresh::Full) return rejected(Reject::Gray2NotFull);

  Window window;
  bool hasWindow = false;
  if (refresh == Refresh::Partial) {
    switch (parseWindow(headers.window, &window)) {
      case WindowParse::Missing: return rejected(Reject::MissingWindow);
      case WindowParse::Malformed: return rejected(Reject::WindowMisaligned);
      case WindowParse::OutOfBounds: return rejected(Reject::WindowOutOfBounds);
      case WindowParse::Ok: break;
    }
    hasWindow = true;
  }

  // The decoded length the format and window require (protocol/SPEC.md, Frame
  // body): gray2 is always 96,000; bw1 is 48,000 for a whole screen (fast, or
  // full) or w*h/8 for a partial window.
  std::size_t expected = kBw1Bytes;
  if (format == Format::Gray2) {
    expected = kGray2Bytes;
  } else if (refresh == Refresh::Partial) {
    expected = static_cast<std::size_t>(window.w) * static_cast<std::size_t>(window.h) / 8;
  }

  std::vector<std::uint8_t> decoded;
  if (lowerAscii(headers.contentEncoding) == "gzip") {
    switch (gunzip(body, size, expected, &decoded)) {
      case Gzip::Corrupt: return rejected(Reject::CorruptGzip);
      case Gzip::TooLong: return rejected(Reject::WrongLength);
      case Gzip::Ok: break;
    }
  } else if (size != 0) {
    decoded.assign(body, body + size);
  }

  if (decoded.size() != expected) return rejected(Reject::WrongLength);

  Result result;
  result.ok = true;
  result.frame.format = format;
  result.frame.refresh = refresh;
  result.frame.window = window;
  result.frame.hasWindow = hasWindow;
  result.frame.nextSeconds = kDefaultNextSeconds;
  int next = 0;
  if (parsePositiveInt(headers.next, &next)) result.frame.nextSeconds = next;
  result.frame.etag = headers.etag;
  result.frame.firmware = headers.firmware;
  result.frame.body = std::move(decoded);
  return result;
}

Result validate(const Headers& headers, const std::vector<std::uint8_t>& body) {
  return validate(headers, body.data(), body.size());
}

}  // namespace paperboy::frame
