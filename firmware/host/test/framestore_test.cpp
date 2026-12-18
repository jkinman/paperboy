// The frame store's slot logic (docs/adr/0010-frame-store-in-flash.md), tested
// through its two seams: the Flash interface (an in-memory FakeFlash) and the
// FrameStore public API. Small hand-made frames stand in for the panel-sized
// ones, so the expected bytes are worked out by hand.
#include <doctest/doctest.h>

#include <paperboy/framestore.h>

#include <cstdint>
#include <string>
#include <vector>

#include "fake_flash.h"

namespace {

using paperboy::Frame;
using paperboy::FrameFormat;
using paperboy::FrameStore;
using paperboy::Geometry;
using paperboy::Window;
using paperboy::test::FakeFlash;

// A 16x8 panel: a bw1 frame is 16 bytes, a gray2 frame 32, a partial window of
// 8x8 is 8 bytes. Small enough to write expected bytes out by hand.
constexpr Geometry kSmall{16, 8};
constexpr std::size_t kSector = 4096;
constexpr std::size_t kSlots = 3;
constexpr std::size_t kRegion = kSlots * kSector;

std::vector<std::uint8_t> filled(std::size_t size, std::uint8_t value) {
  return std::vector<std::uint8_t>(size, value);
}

Frame gray2Frame(std::uint8_t value, std::string etag = "") {
  return Frame{FrameFormat::Gray2, std::move(etag), filled(kSmall.gray2Bytes(), value)};
}

Frame bw1Frame(std::uint8_t value, std::string etag = "") {
  return Frame{FrameFormat::Bw1, std::move(etag), filled(kSmall.bw1Bytes(), value)};
}

}  // namespace

TEST_CASE("an empty store reports no frame") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  CHECK_FALSE(store.load().has_value());
  CHECK_FALSE(store.oldImage().has_value());
}

TEST_CASE("a gray2 frame round-trips through save and load") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  const Frame saved = gray2Frame(0x1B, "\"etag-gray2\"");
  REQUIRE(store.save(saved));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->format == FrameFormat::Gray2);
  CHECK(loaded->etag == "\"etag-gray2\"");
  CHECK(loaded->data == saved.data);
}

TEST_CASE("a bw1 frame round-trips through save and load") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  const Frame saved = bw1Frame(0x5A, "\"etag-bw1\"");
  REQUIRE(store.save(saved));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->format == FrameFormat::Bw1);
  CHECK(loaded->etag == "\"etag-bw1\"");
  CHECK(loaded->data == saved.data);
}

TEST_CASE("a stored frame outlives the store that wrote it") {
  // Every wake is a cold boot (ADR 0009), so a fresh store over the same flash
  // must find the frame the previous boot left.
  FakeFlash flash(kRegion);
  const Frame saved = gray2Frame(0x3C, "\"etag\"");
  {
    FrameStore store(flash, kSmall, kRegion);
    REQUIRE(store.save(saved));
  }

  FrameStore rebooted(flash, kSmall, kRegion);
  const auto loaded = rebooted.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->data == saved.data);
}

TEST_CASE("the newest slot wins") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  REQUIRE(store.save(gray2Frame(0x11, "\"one\"")));
  REQUIRE(store.save(gray2Frame(0x22, "\"two\"")));
  REQUIRE(store.save(bw1Frame(0x33, "\"three\"")));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->format == FrameFormat::Bw1);
  CHECK(loaded->etag == "\"three\"");
  CHECK(loaded->data == filled(kSmall.bw1Bytes(), 0x33));
}

TEST_CASE("the newest slot wins across the ring's wrap-around") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  // Five saves through a three-slot ring: the newest overwrites slot 1, not the
  // frame before it.
  for (std::uint8_t value = 1; value <= 4; ++value) {
    REQUIRE(store.save(gray2Frame(value, "\"v" + std::to_string(value) + "\"")));
  }
  REQUIRE(store.save(bw1Frame(0xEE, "\"v5\"")));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->etag == "\"v5\"");
  CHECK(loaded->data == filled(kSmall.bw1Bytes(), 0xEE));
}

TEST_CASE("a slot whose CRC does not check out is skipped") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  REQUIRE(store.save(gray2Frame(0x11, "\"old\"")));
  REQUIRE(store.save(gray2Frame(0x22, "\"new\"")));

  // Flip one bit of the newest slot's body, as a bad write or a bit rot would.
  const std::size_t slot = 1;
  flash.byte(slot * kSector + FrameStore::kHeaderBytes + 5) ^= 0x40;

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->etag == "\"old\"");
  CHECK(loaded->data == filled(kSmall.gray2Bytes(), 0x11));
}

TEST_CASE("a write cut off part-way leaves the previous frame") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  REQUIRE(store.save(gray2Frame(0x11, "\"old\"")));

  // Power fails after the header and a few body bytes of the next slot.
  flash.cutAfter(100);
  store.save(gray2Frame(0x22, "\"new\""));
  flash.allowAllWrites();

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->etag == "\"old\"");
}

TEST_CASE("an erased but unwritten slot is skipped") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  REQUIRE(store.save(gray2Frame(0x11, "\"old\"")));

  // Power fails between erasing the next slot and writing it.
  flash.cutAfter(0);
  store.save(gray2Frame(0x22, "\"new\""));
  flash.allowAllWrites();

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->etag == "\"old\"");
}

TEST_CASE("a save after a torn one does not cost the frame before it") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  REQUIRE(store.save(gray2Frame(0x11, "\"a\"")));
  flash.cutAfter(100);
  store.save(gray2Frame(0x22, "\"torn\""));
  flash.allowAllWrites();
  REQUIRE(store.save(gray2Frame(0x33, "\"c\"")));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->etag == "\"c\"");
  CHECK(loaded->data == filled(kSmall.gray2Bytes(), 0x33));
}

TEST_CASE("a partial window lands byte-exact in a bw1 frame") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  REQUIRE(store.save(bw1Frame(0xFF, "\"whole\"")));

  // A 8x8 window at x=8, so it covers the second byte of each 16-pixel row.
  const std::vector<std::uint8_t> window{0x81, 0x42, 0x00, 0xFF, 0x18, 0x24, 0xA5, 0x5A};
  REQUIRE(store.applyPartial(Window{8, 0, 8, 8}, window.data(), "\"window\""));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->format == FrameFormat::Bw1);
  CHECK(loaded->etag == "\"window\"");
  // Row r is (white, untouched) then the window's row r.
  CHECK(loaded->data == std::vector<std::uint8_t>{
                            0xFF, 0x81, 0xFF, 0x42, 0xFF, 0x00, 0xFF, 0xFF,
                            0xFF, 0x18, 0xFF, 0x24, 0xFF, 0xA5, 0xFF, 0x5A});
}

TEST_CASE("a partial window lands byte-exact in a gray2 frame") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  REQUIRE(store.save(gray2Frame(0xFF, "\"whole\"")));

  const std::vector<std::uint8_t> window{0x81, 0x42, 0x00, 0xFF, 0x18, 0x24, 0xA5, 0x5A};
  REQUIRE(store.applyPartial(Window{8, 0, 8, 8}, window.data(), "\"window\""));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->format == FrameFormat::Gray2);
  CHECK(loaded->etag == "\"window\"");
  // x 0-7 stays white (0xFF); x 8-15 takes the window's bits as gray2 levels,
  // white -> 3, black -> 0, four pixels per byte, most significant first. So
  // 0x81 (1 0 0 0 0 0 0 1) becomes 0b11000000 0b00000011 = 0xC0 0x03.
  CHECK(loaded->data == std::vector<std::uint8_t>{
                            0xFF, 0xFF, 0xC0, 0x03,  // 0x81 -> 3 0 0 0 | 0 0 0 3
                            0xFF, 0xFF, 0x30, 0x0C,  // 0x42 -> 0 3 0 0 | 0 0 3 0
                            0xFF, 0xFF, 0x00, 0x00,  // 0x00 -> all black
                            0xFF, 0xFF, 0xFF, 0xFF,  // 0xFF -> all white
                            0xFF, 0xFF, 0x03, 0xC0,  // 0x18 -> 0 0 0 3 | 3 0 0 0
                            0xFF, 0xFF, 0x0C, 0x30,  // 0x24 -> 0 0 3 0 | 0 3 0 0
                            0xFF, 0xFF, 0xCC, 0x33,  // 0xA5 -> 3 0 3 0 | 0 3 0 3
                            0xFF, 0xFF, 0x33, 0xCC});
}

TEST_CASE("a partial window respects its y offset and height") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  REQUIRE(store.save(bw1Frame(0x00, "\"whole\"")));

  // Rows 6 and 7, x 0-7: only row 6 changes.
  const std::vector<std::uint8_t> window{0xFF, 0x00};
  REQUIRE(store.applyPartial(Window{0, 6, 8, 2}, window.data(), "\"window\""));

  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->data == std::vector<std::uint8_t>{
                            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
                            0x00, 0x00, 0x00, 0x00, 0xFF, 0x00, 0x00, 0x00});
}

TEST_CASE("a partial window needs a frame to build on") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  const std::vector<std::uint8_t> window{0x00};
  CHECK_FALSE(store.applyPartial(Window{0, 0, 8, 1}, window.data(), "\"window\""));
}

TEST_CASE("the old image of a bw1 frame is the frame itself") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  const Frame saved = bw1Frame(0xA5, "\"etag\"");
  REQUIRE(store.save(saved));

  const auto old = store.oldImage();
  REQUIRE(old.has_value());
  CHECK(*old == saved.data);
}

TEST_CASE("the old image of a gray2 frame is thresholded") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  // 0x1B is levels 0, 1, 2, 3, so the two nibbles 0-1 go black and 2-3 white:
  // a bit per pixel across two gray2 bytes gives 0b00110011 = 0x33.
  REQUIRE(store.save(gray2Frame(0x1B, "\"etag\"")));

  const auto old = store.oldImage();
  REQUIRE(old.has_value());
  CHECK(*old == filled(kSmall.bw1Bytes(), 0x33));
}

TEST_CASE("erases are spread across the ring") {
  constexpr std::size_t kRingSlots = 4;
  constexpr std::size_t kRingRegion = kRingSlots * kSector;
  constexpr int kSaves = 12;

  FakeFlash flash(kRingRegion);
  FrameStore store(flash, kSmall, kRingRegion);
  REQUIRE(store.slotCount() == kRingSlots);

  for (int i = 0; i < kSaves; ++i) {
    REQUIRE(store.save(gray2Frame(static_cast<std::uint8_t>(i), std::to_string(i))));
  }

  // Each save erases the next slot and only that slot, so a ring of four over
  // twelve saves erases each sector three times: no sector does all the work.
  int total = 0;
  for (std::size_t sector = 0; sector < kRingSlots; ++sector) {
    CHECK(flash.eraseCount(sector) == kSaves / static_cast<int>(kRingSlots));
    total += flash.eraseCount(sector);
  }
  CHECK(total == kSaves);
}

TEST_CASE("the real panel and partition give the ring the ADR promises") {
  // The v1 panel and framestore partition (firmware/SPEC.md, Memory): a gray2
  // body is 96,000 bytes, and a 2 MB region should hold "about 21 slots"
  // (ADR 0010), each owning whole 4 KB sectors.
  FakeFlash flash(0x200000);
  FrameStore store(flash, Geometry{}, 0x200000);

  CHECK(store.geometry().gray2Bytes() == 96000);
  CHECK(store.geometry().bw1Bytes() == 48000);
  CHECK(store.regionSize() == 0x200000);
  CHECK(store.slotSize() == 24 * 4096);
  CHECK(store.slotCount() == 21);
}

TEST_CASE("a frame whose body length does not match its format is refused") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);

  Frame short_gray2 = gray2Frame(0x11);
  short_gray2.data.pop_back();
  CHECK_FALSE(store.save(short_gray2));

  Frame long_bw1 = bw1Frame(0x22);
  long_bw1.data.push_back(0x00);
  CHECK_FALSE(store.save(long_bw1));

  CHECK_FALSE(store.load().has_value());
}

TEST_CASE("a window that is not a multiple of eight is refused") {
  FakeFlash flash(kRegion);
  FrameStore store(flash, kSmall, kRegion);
  REQUIRE(store.save(bw1Frame(0xFF)));

  const std::vector<std::uint8_t> window(4, 0x00);
  CHECK_FALSE(store.applyPartial(Window{3, 0, 8, 4}, window.data(), "\"e\""));
  CHECK_FALSE(store.applyPartial(Window{0, 0, 4, 4}, window.data(), "\"e\""));
  CHECK_FALSE(store.applyPartial(Window{0, 0, 8, 9}, window.data(), "\"e\""));

  // The stored frame is untouched by the refused windows.
  const auto loaded = store.load();
  REQUIRE(loaded.has_value());
  CHECK(loaded->data == filled(kSmall.bw1Bytes(), 0xFF));
}




