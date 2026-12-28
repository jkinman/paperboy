// Tests for frame response validation (firmware/components/frame). The seam is
// the module's public interface: `validate` takes a response's headers and body
// and returns the validated frame or a reason. The valid cases run against the
// committed files in protocol/fixtures/ (protocol/fixtures/README.md); the rest
// are hand-made responses for the rejections the spec names
// (protocol/SPEC.md, Frame body; firmware/SPEC.md, Modules).
#include <doctest/doctest.h>

#include <paperboy/frame.h>

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <fstream>
#include <iterator>
#include <map>
#include <string>
#include <vector>

namespace {

using paperboy::frame::Format;
using paperboy::frame::Headers;
using paperboy::frame::Refresh;
using paperboy::frame::Reject;
using paperboy::frame::Result;
using paperboy::frame::Window;

// The frame body lengths the fixtures and the spec name, written out so the
// tests do not recompute them the way the module does (protocol/SPEC.md, Frame
// body).
constexpr std::size_t kGray2Bytes = 96000;
constexpr std::size_t kBw1Bytes = 48000;

#ifndef PAPERBOY_FIXTURES_DIR
#error "PAPERBOY_FIXTURES_DIR must be defined by the host CMake project"
#endif

// --- the committed fixtures -------------------------------------------------

std::string readText(const std::string& path) {
  std::ifstream in(path, std::ios::binary);
  REQUIRE(in.good());
  return std::string((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
}

std::vector<std::uint8_t> readBinary(const std::string& path) {
  const std::string text = readText(path);
  return std::vector<std::uint8_t>(text.begin(), text.end());
}

void skipSpace(const std::string& text, std::size_t& i) {
  while (i < text.size() && std::isspace(static_cast<unsigned char>(text[i])) != 0) ++i;
}

std::string parseString(const std::string& text, std::size_t& i) {
  REQUIRE(text[i] == '"');
  ++i;
  std::string out;
  while (i < text.size() && text[i] != '"') {
    if (text[i] == '\\' && i + 1 < text.size()) ++i;  // the fixtures carry no escapes
    out.push_back(text[i++]);
  }
  REQUIRE(text[i] == '"');
  ++i;
  return out;
}

long parseNumber(const std::string& text, std::size_t& i) {
  const std::size_t start = i;
  while (i < text.size() && (std::isdigit(static_cast<unsigned char>(text[i])) != 0 || text[i] == '-')) ++i;
  REQUIRE(i > start);
  return std::stol(text.substr(start, i - start));
}

void skipValue(const std::string& text, std::size_t& i) {
  if (text[i] == '"') {
    parseString(text, i);
  } else {
    parseNumber(text, i);
  }
}

// A committed frame fixture (protocol/fixtures/README.md): `{status, headers,
// body}`, where `body` names the sibling binary file. Read with a tiny reader
// for these flat, machine-written files, not a general JSON parser.
struct Fixture {
  int status = 0;
  std::map<std::string, std::string> headers;
  std::string bodyName;
  std::vector<std::uint8_t> body;
};

Fixture loadFrameFixture(const std::string& name) {
  const std::string dir = PAPERBOY_FIXTURES_DIR;
  const std::string text = readText(dir + "/" + name + ".json");
  REQUIRE_FALSE(text.empty());

  Fixture fixture;
  std::size_t i = 0;
  skipSpace(text, i);
  REQUIRE(text[i] == '{');
  ++i;
  while (true) {
    skipSpace(text, i);
    if (text[i] == '}') break;
    const std::string key = parseString(text, i);
    skipSpace(text, i);
    REQUIRE(text[i] == ':');
    ++i;
    skipSpace(text, i);
    if (key == "headers") {
      REQUIRE(text[i] == '{');
      ++i;
      while (true) {
        skipSpace(text, i);
        if (text[i] == '}') break;
        const std::string header = parseString(text, i);
        skipSpace(text, i);
        REQUIRE(text[i] == ':');
        ++i;
        skipSpace(text, i);
        fixture.headers[header] = parseString(text, i);
        skipSpace(text, i);
        if (text[i] == ',') ++i;
      }
      ++i;
    } else if (key == "body") {
      fixture.bodyName = parseString(text, i);
    } else if (key == "status") {
      fixture.status = static_cast<int>(parseNumber(text, i));
    } else {
      skipValue(text, i);
    }
    skipSpace(text, i);
    if (text[i] == ',') ++i;
  }

  REQUIRE_FALSE(fixture.bodyName.empty());
  fixture.body = readBinary(dir + "/" + fixture.bodyName);
  return fixture;
}

Headers headersOf(const std::map<std::string, std::string>& raw) {
  const auto get = [&raw](const char* name) -> std::string {
    const auto it = raw.find(name);
    return it == raw.end() ? std::string() : it->second;
  };
  Headers headers;
  headers.etag = get("ETag");
  headers.format = get("X-Paperboy-Format");
  headers.refresh = get("X-Paperboy-Refresh");
  headers.window = get("X-Paperboy-Window");
  headers.next = get("X-Paperboy-Next");
  headers.firmware = get("X-Paperboy-Fw");
  headers.contentEncoding = get("Content-Encoding");
  return headers;
}

// --- hand-made responses ----------------------------------------------------

Headers gray2Full() {
  Headers headers;
  headers.format = "gray2";
  headers.refresh = "full";
  headers.next = "60";
  return headers;
}

std::vector<std::uint8_t> zeros(std::size_t count) { return std::vector<std::uint8_t>(count, 0); }

// gzip of 96,000 zero bytes: a full gray2 frame as the server sends it
// (protocol/SPEC.md, Frame body: `Content-Encoding: gzip` whenever it's
// smaller). Produced by `gzip -9`.
const std::uint8_t kGzipGray2Full[] = {
    0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x02, 0xff, 0xed, 0xc1, 0x81, 0x00, 0x00, 0x00,
    0x00, 0xc3, 0xa0, 0xf9, 0x53, 0x5f, 0xe0, 0x08,
    0x55, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x7c, 0x03,
    0x67, 0x1c, 0x5e, 0x5e, 0x00, 0x77, 0x01, 0x00,
};

// gzip of 256 zero bytes: the 64x32 partial window's body, gzipped.
const std::uint8_t kGzipBw1Partial[] = {
    0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x02, 0xff, 0x63, 0x60, 0x18, 0xd9, 0x00, 0x00,
    0x58, 0x85, 0x96, 0x0d, 0x00, 0x01, 0x00, 0x00,
};

}  // namespace

// --- valid fixtures ---------------------------------------------------------

TEST_CASE("every committed frame fixture validates to its expected fields") {
  struct Row {
    const char* name;
    Format format;
    Refresh refresh;
    bool hasWindow;
    Window window;
    int nextSeconds;
    std::size_t bytes;
  };
  const Row rows[] = {
      {"frame-full", Format::Gray2, Refresh::Full, false, {}, 60, kGray2Bytes},
      {"frame-fast", Format::Bw1, Refresh::Fast, false, {}, 60, kBw1Bytes},
      {"frame-partial-64x32", Format::Bw1, Refresh::Partial, true, {16, 8, 64, 32}, 60, 256},
      {"button-response", Format::Gray2, Refresh::Full, false, {}, 60, kGray2Bytes},
  };

  for (const Row& row : rows) {
    CAPTURE(row.name);
    const Fixture fixture = loadFrameFixture(row.name);
    REQUIRE(fixture.status == 200);
    REQUIRE(fixture.body.size() == row.bytes);

    const Result result = paperboy::frame::validate(headersOf(fixture.headers), fixture.body);
    REQUIRE(result.ok);
    CHECK(result.reason == Reject::None);
    CHECK(result.frame.format == row.format);
    CHECK(result.frame.refresh == row.refresh);
    CHECK(result.frame.hasWindow == row.hasWindow);
    if (row.hasWindow) {
      CHECK(result.frame.window.x == row.window.x);
      CHECK(result.frame.window.y == row.window.y);
      CHECK(result.frame.window.w == row.window.w);
      CHECK(result.frame.window.h == row.window.h);
    }
    CHECK(result.frame.nextSeconds == row.nextSeconds);
    CHECK(result.frame.body == fixture.body);  // the body passes through unchanged
  }
}

TEST_CASE("the header fields the wake program needs are carried through") {
  Headers headers = gray2Full();
  headers.etag = "\"a1b2c3\"";
  headers.firmware = "0.2.0";

  const Result result = paperboy::frame::validate(headers, zeros(kGray2Bytes));
  REQUIRE(result.ok);
  CHECK(result.frame.etag == "\"a1b2c3\"");
  CHECK(result.frame.firmware == "0.2.0");
}

TEST_CASE("a missing X-Paperboy-Next falls back to 60 seconds") {
  Headers headers = gray2Full();
  headers.next.clear();

  const Result result = paperboy::frame::validate(headers, zeros(kGray2Bytes));
  REQUIRE(result.ok);
  CHECK(result.frame.nextSeconds == 60);
}

TEST_CASE("X-Paperboy-Next is parsed when present") {
  Headers headers = gray2Full();
  headers.next = "300";

  const Result result = paperboy::frame::validate(headers, zeros(kGray2Bytes));
  REQUIRE(result.ok);
  CHECK(result.frame.nextSeconds == 300);
}

TEST_CASE("a bw1 full frame is a whole-screen body") {
  Headers headers;
  headers.format = "bw1";
  headers.refresh = "full";
  CHECK(paperboy::frame::validate(headers, zeros(kBw1Bytes)).ok);
}

TEST_CASE("a stray window on a non-partial frame is ignored") {
  Headers headers = gray2Full();
  headers.window = "17,8,64,32";  // misaligned, but not a partial refresh
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).ok);
}

// --- rejections -------------------------------------------------------------

TEST_CASE("a body whose decoded length is wrong is rejected") {
  Headers gray2 = gray2Full();
  CHECK(paperboy::frame::validate(gray2, zeros(kGray2Bytes - 1)).reason == Reject::WrongLength);
  CHECK(paperboy::frame::validate(gray2, zeros(kGray2Bytes + 1)).reason == Reject::WrongLength);

  Headers fast;
  fast.format = "bw1";
  fast.refresh = "fast";
  CHECK(paperboy::frame::validate(fast, zeros(kBw1Bytes - 1)).reason == Reject::WrongLength);

  Headers partial;
  partial.format = "bw1";
  partial.refresh = "partial";
  partial.window = "16,8,64,32";  // expects 256 bytes
  CHECK(paperboy::frame::validate(partial, zeros(257)).reason == Reject::WrongLength);
}

TEST_CASE("an unknown or missing format is rejected") {
  Headers headers = gray2Full();
  headers.format = "bmp";
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::UnknownFormat);

  headers.format.clear();
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::UnknownFormat);
}

TEST_CASE("an unknown or missing refresh is rejected") {
  Headers headers = gray2Full();
  headers.refresh = "slow";
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::UnknownRefresh);

  headers.refresh.clear();
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::UnknownRefresh);
}

TEST_CASE("gray2 with a non-full refresh is rejected") {
  Headers headers = gray2Full();
  headers.refresh = "fast";
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::Gray2NotFull);

  headers.refresh = "partial";
  headers.window = "16,8,64,32";
  CHECK(paperboy::frame::validate(headers, zeros(256)).reason == Reject::Gray2NotFull);
}

TEST_CASE("a partial refresh without a window is rejected") {
  Headers headers;
  headers.format = "bw1";
  headers.refresh = "partial";
  CHECK(paperboy::frame::validate(headers, zeros(256)).reason == Reject::MissingWindow);
}

TEST_CASE("a misaligned or malformed window is rejected") {
  Headers headers;
  headers.format = "bw1";
  headers.refresh = "partial";

  headers.window = "17,8,64,32";  // x is not a multiple of 8
  CHECK(paperboy::frame::validate(headers, zeros(256)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,60,32";  // w is not a multiple of 8
  CHECK(paperboy::frame::validate(headers, zeros(240)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,64";  // three fields
  CHECK(paperboy::frame::validate(headers, zeros(0)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,64,32,";  // trailing comma
  CHECK(paperboy::frame::validate(headers, zeros(0)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,0,32";  // empty window
  CHECK(paperboy::frame::validate(headers, zeros(0)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,64,0";  // zero height
  CHECK(paperboy::frame::validate(headers, zeros(0)).reason == Reject::WindowMisaligned);
  headers.window = "16,8,a,32";  // not a number
  CHECK(paperboy::frame::validate(headers, zeros(0)).reason == Reject::WindowMisaligned);
}

TEST_CASE("a window outside the panel is rejected") {
  Headers headers;
  headers.format = "bw1";
  headers.refresh = "partial";

  headers.window = "800,0,64,32";  // x + w = 864 > 800
  CHECK(paperboy::frame::validate(headers, zeros(256)).reason == Reject::WindowOutOfBounds);
  headers.window = "16,472,64,32";  // y + h = 504 > 480
  CHECK(paperboy::frame::validate(headers, zeros(256)).reason == Reject::WindowOutOfBounds);
}

TEST_CASE("a corrupt gzip body is rejected") {
  Headers headers = gray2Full();
  headers.contentEncoding = "gzip";

  // `Content-Encoding: gzip` but the body is not gzip at all.
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).reason == Reject::CorruptGzip);

  // Truncated in the middle of the deflate stream.
  const std::vector<std::uint8_t> truncated(kGzipGray2Full, kGzipGray2Full + 40);
  CHECK(paperboy::frame::validate(headers, truncated).reason == Reject::CorruptGzip);

  // A damaged trailer: the CRC-32 no longer matches the decoded bytes.
  std::vector<std::uint8_t> damaged(kGzipGray2Full, kGzipGray2Full + sizeof kGzipGray2Full);
  damaged.back() ^= 0xff;
  CHECK(paperboy::frame::validate(headers, damaged).reason == Reject::CorruptGzip);
}

// --- gzip decoding ----------------------------------------------------------

TEST_CASE("a gzip-compressed full frame is decoded before the length check") {
  Headers headers = gray2Full();
  headers.contentEncoding = "gzip";

  const Result result =
      paperboy::frame::validate(headers, kGzipGray2Full, sizeof kGzipGray2Full);
  REQUIRE(result.ok);
  CHECK(result.frame.body.size() == kGray2Bytes);
  CHECK(result.frame.body == zeros(kGray2Bytes));
}

TEST_CASE("a gzip-compressed partial frame is decoded to the window's length") {
  Headers headers;
  headers.format = "bw1";
  headers.refresh = "partial";
  headers.window = "16,8,64,32";
  headers.contentEncoding = "GZIP";  // header names and values are case-insensitive

  const Result result =
      paperboy::frame::validate(headers, kGzipBw1Partial, sizeof kGzipBw1Partial);
  REQUIRE(result.ok);
  CHECK(result.frame.body.size() == 256);
  CHECK(result.frame.body == zeros(256));
  CHECK(result.frame.window.w == 64);
  CHECK(result.frame.window.h == 32);

  // Too little or too much decoded data is a wrong length, not a corrupt body.
  Headers shorter = headers;
  shorter.window = "16,8,56,32";  // expects 224 < 256
  CHECK(paperboy::frame::validate(shorter, kGzipBw1Partial, sizeof kGzipBw1Partial).reason ==
        Reject::WrongLength);
  Headers longer = headers;
  longer.window = "16,8,72,32";  // expects 288 > 256
  CHECK(paperboy::frame::validate(longer, kGzipBw1Partial, sizeof kGzipBw1Partial).reason ==
        Reject::WrongLength);
}

TEST_CASE("an encoding other than gzip is treated as the identity encoding") {
  Headers headers = gray2Full();
  headers.contentEncoding = "identity";
  CHECK(paperboy::frame::validate(headers, zeros(kGray2Bytes)).ok);
}

// --- reporting --------------------------------------------------------------

TEST_CASE("every reject reason has a distinct, non-empty token") {
  const Reject reasons[] = {
      Reject::None,         Reject::UnknownFormat, Reject::UnknownRefresh,
      Reject::Gray2NotFull, Reject::MissingWindow, Reject::WindowMisaligned,
      Reject::WindowOutOfBounds, Reject::WrongLength, Reject::CorruptGzip,
  };

  std::vector<std::string> tokens;
  for (const Reject reason : reasons) {
    const char* token = paperboy::frame::reasonName(reason);
    REQUIRE(token != nullptr);
    CHECK(*token != '\0');
    tokens.emplace_back(token);
  }
  CHECK(std::string(paperboy::frame::reasonName(Reject::None)) == std::string("ok"));

  std::sort(tokens.begin(), tokens.end());
  CHECK(std::unique(tokens.begin(), tokens.end()) == tokens.end());
}
