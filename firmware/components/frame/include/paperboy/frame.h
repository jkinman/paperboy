#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace paperboy::frame {

// Frame response validation: given the headers and body of a frame response
// (protocol/SPEC.md, Frame response headers and Frame body), it gzip-decodes
// the body when `Content-Encoding: gzip` and checks the decoded length against
// the format and window, returning either the validated frame or a reason it
// was rejected. Pure logic: no ESP-IDF includes, so the host test project
// builds it too and its tests run against protocol/fixtures/ (firmware/SPEC.md,
// Modules).

// The v1 panel the length rules are written for (firmware/SPEC.md, Pins).
inline constexpr int kPanelWidth = 800;
inline constexpr int kPanelHeight = 480;

// Bytes in a whole-panel body of each format (protocol/SPEC.md, Frame body):
// gray2 is 2 bpp, bw1 is 1 bpp.
inline constexpr std::size_t kGray2Bytes =
    static_cast<std::size_t>(kPanelWidth) * static_cast<std::size_t>(kPanelHeight) / 4;  // 96,000
inline constexpr std::size_t kBw1Bytes =
    static_cast<std::size_t>(kPanelWidth) * static_cast<std::size_t>(kPanelHeight) / 8;  // 48,000

// Seconds until the next poll when X-Paperboy-Next is missing
// (protocol/SPEC.md, Lifecycle).
inline constexpr int kDefaultNextSeconds = 60;

// X-Paperboy-Format (protocol/SPEC.md, Frame response headers).
enum class Format { Gray2, Bw1 };

// X-Paperboy-Refresh.
enum class Refresh { Full, Fast, Partial };

// X-Paperboy-Window: `x,y,w,h` for a partial refresh. `x` and `w` are
// multiples of 8, and the body covers only the window.
struct Window {
  int x = 0;
  int y = 0;
  int w = 0;
  int h = 0;
};

// The response headers the device sees; a field is empty when its header is
// absent (protocol/SPEC.md, Frame response headers).
struct Headers {
  std::string etag;             // ETag
  std::string format;           // X-Paperboy-Format
  std::string refresh;          // X-Paperboy-Refresh
  std::string window;           // X-Paperboy-Window
  std::string next;             // X-Paperboy-Next
  std::string firmware;         // X-Paperboy-Fw
  std::string contentEncoding;  // Content-Encoding
};

// A validated frame: the decoded body plus the header fields the wake program
// needs (firmware/SPEC.md, Modules).
struct Frame {
  Format format = Format::Gray2;
  Refresh refresh = Refresh::Full;
  Window window;            // the window when hasWindow
  bool hasWindow = false;
  int nextSeconds = kDefaultNextSeconds;
  std::string etag;
  std::string firmware;             // empty when X-Paperboy-Fw is absent
  std::vector<std::uint8_t> body;   // decoded, packed per protocol/SPEC.md
};

// Why a response was rejected. `None` means it was accepted; every other value
// is a distinct case the device reports in `lastError` and its logs.
enum class Reject {
  None,               // accepted
  UnknownFormat,      // X-Paperboy-Format missing or not gray2/bw1
  UnknownRefresh,     // X-Paperboy-Refresh missing or not full/fast/partial
  Gray2NotFull,       // gray2 is always a full refresh
  MissingWindow,      // partial without X-Paperboy-Window
  WindowMisaligned,   // malformed window, or x/w not multiples of 8
  WindowOutOfBounds,  // window not inside the panel
  WrongLength,        // decoded length does not match the format and window
  CorruptGzip,        // Content-Encoding: gzip but the body is not valid gzip
};

// A short, stable token for a reject reason, for `lastError` and logs. (Named
// `reasonName`, not `toString`: an unqualified `toString` in this namespace
// would hijack doctest's own ADL lookup in the tests.)
const char* reasonName(Reject reason);

// The validated frame, or the reason it was rejected.
struct Result {
  bool ok = false;
  Reject reason = Reject::None;
  Frame frame;  // valid when ok
};

// Validate a frame response. `headers` are the response headers and `body` is
// the raw (possibly gzip-compressed) body. Only `Content-Encoding: gzip` is
// recognised; any other value is treated as the identity encoding.
Result validate(const Headers& headers, const std::uint8_t* body, std::size_t size);
Result validate(const Headers& headers, const std::vector<std::uint8_t>& body);

}  // namespace paperboy::frame
