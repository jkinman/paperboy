# Firmware spec (preliminary)

Status: draft, 2026-12-18. Target: XIAO ESP32-S3 plus a UC8179 7.5" panel. See [`../hardware/SPEC.md`](../hardware/SPEC.md) and [`../protocol/SPEC.md`](../protocol/SPEC.md).

## Goals
- A thin client: Wi‑Fi in, bitmap out. All layout lives on the server.
- Runs unattended for months: recovers by itself from Wi‑Fi loss, server downtime and bad updates.
- Written from scratch. Existing libraries (GxEPD2, cale-idf) are reference material for UC8179 init sequences and waveform tables only.

## Toolchain
- PlatformIO, C++17.
- Framework: **Arduino core 3.x (on ESP-IDF 5)** for speed of development, calling ESP-IDF APIs directly where it helps (OTA, NVS, HTTP client).
- Tests: PlatformIO `native` environment for pure logic (frame parsing, refresh policy, backoff), plus on-device smoke tests.

## Modules

| Module | Responsibility |
|---|---|
| `panel/uc8179` | SPI driver: init, full 4-gray, fast 1-bit, partial window, deep sleep of the panel, waiting on BUSY with a timeout |
| `display` | Refresh policy: counts non-full refreshes and forces a full one after 5; enforces minimum intervals |
| `net` | Wi‑Fi connect and reconnect with exponential backoff; NTP; mDNS lookup of the server (later) |
| `provision` | SoftAP plus captive portal for Wi‑Fi and server URL; factory reset (hold BOOT for 10 s) |
| `api` | Pairing, frame fetch (ETag, gzip), status report |
| `ota` | Dual-slot OTA; rolls back if the new image doesn't check in |
| `ui/local` | The few screens the device draws itself: pairing code, Wi‑Fi setup instructions, an "offline since hh:mm" badge, a fatal error. Uses a small built-in bitmap font |
| `store` | NVS: Wi‑Fi credentials, server URL, device token, refresh counters |

## Memory and flash
- Frame buffers live in PSRAM: current plus previous frame at 96 KB each, for diffing and partial updates.
- 8 MB flash: two OTA slots of about 3 MB each, plus NVS, with spare space for fonts and assets.

## Behaviour
- **Main loop:** fetch → (`304` → sleep) → validate the length and format → write to the panel with the requested mode → report → wait `X-Paperboy-Next` seconds.
- **Server unreachable:** keep the last image. After 3 failures, use a partial refresh to draw a small "offline" badge in a corner.
- **Watchdog:** a task watchdog on the main loop, and a BUSY timeout of 10 s that triggers a panel reset.
- **Logging:** serial at 115200 baud, and a ring buffer whose last N lines are sent with the status report.

## Milestones
1. Bring-up: draw a test pattern on the panel in full, fast and partial modes. Measure the timings.
2. Fetch a static frame from a hard-coded URL and display it.
3. Provisioning and pairing.
4. Refresh policy, offline handling, status reports.
5. OTA.

## Open questions
- [ ] Arduino core or pure ESP-IDF? Lean Arduino-on-IDF; revisit if the abstractions get in the way.
- [ ] Captive portal vs BLE provisioning (Improv). Captive portal works from any phone with no app.
- [ ] Should the device draw the clock itself (see the protocol questions)?
- [ ] Web flashing for others: publish builds with ESP Web Tools so people can install from a browser.
