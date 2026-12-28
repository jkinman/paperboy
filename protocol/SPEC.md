# Device ↔ server protocol spec (v1)

Status: **v1 agreed** in the protocol kickoff, 2026-12-18 (see [KICKOFF.md](KICKOFF.md)). Firmware (C++) and server (TypeScript) both build against this document and the fixtures in [`fixtures/`](fixtures/). Terms are as defined in [`../GLOSSARY.md`](../GLOSSARY.md).

## Principles
- **The device knows nothing about content.** It shows the frames the server sends and follows the refresh hint. It draws only its own system screens: Wi‑Fi setup, the pairing code, and the offline badge. No clock.
- **HTTPS to the hosted server, plus a per-device token** ([ADR 0006](../docs/adr/0006-host-on-vercel.md), superseding the LAN/HTTP plan in ADR 0005).
- **Polling, not push.** Freshness target: about 1 minute. An unchanged frame costs one `304`.
- **The server owns state:** each device's ordered layouts, cycling or pinned, and quiet hours all live on the server.

## Lifecycle
1. **Provision:** on first boot, or after a factory reset, the device starts a SoftAP `paperboy-XXXX` with a captive portal, where the user enters Wi‑Fi details.
2. **Server URL:** compiled into the firmware from the build config. The portal has an "advanced" field to override it, e.g. for a dev machine or a Pi. TLS is verified with the ESP32's certificate bundle.
3. **Pair:** `POST /devices/pair` returns a 6-character pairing code, which the device shows on the panel. The user types it into the dashboard. The device re-posts every 5 s until it receives `{deviceId, token}`, then stores it in NVS. The code expires after 15 minutes.
4. **Run:** `GET /frame` every `X-Paperboy-Next` seconds (60 by default).
5. **Buttons:** `POST /button`, whose response is the new frame.
6. **Report:** `POST /status` every 15 minutes and at the end of any wake that hit an error.
7. **Update:** when `X-Paperboy-Fw` names a newer version, `GET /firmware`, verify it, install it, and roll back if it never checks in.

All paths below are under `/api/v1`. Every call except pairing sends `Authorization: Bearer <token>`. A `401` means the device was removed in the dashboard, so the device wipes its token and goes back to pairing.

## Endpoints

| Method & path | Request | Response |
|---|---|---|
| `POST /devices/pair` | `{hwId, fw, panel:"uc8179-800x480"}` | `202 {pairingCode, expiresS}` while waiting; `200 {deviceId, token}` once paired |
| `GET /frame` | `If-None-Match: <etag>` | `200` frame, or `304` |
| `POST /button` | `{key:"next"}` or `{key:"mode"}` | `200` frame, the same as `GET /frame` |
| `POST /status` | see below | `204` |
| `GET /firmware?v=<current>` | — | `302` to the binary, with `X-Paperboy-Sha256`, or `204` if there's nothing newer for the device's channel |

### Frame response headers

| Header | Meaning |
|---|---|
| `ETag` | Content hash of this frame |
| `X-Paperboy-Format` | `gray2` (2 bpp, 4 levels) or `bw1` (1 bpp) |
| `X-Paperboy-Refresh` | `full`, `fast` or `partial` |
| `X-Paperboy-Window` | `x,y,w,h` for `partial`. `x` and `w` are multiples of 8, and the body covers only the window |
| `X-Paperboy-Next` | Seconds until the next poll: 60 normally, longer during quiet hours |
| `X-Paperboy-Fw` | The latest firmware version on the device's channel (stable or beta), sent only when newer than the device's |

### Frame body
- Raw, packed, row-major, top-left first, MSB first.
- `gray2`: 4 pixels per byte; 0 = black, 3 = white. 96,000 bytes at 800×480. Always used with `full`.
- `bw1`: 8 pixels per byte; 1 = white. 48,000 bytes for `fast`, or `w*h/8` bytes for a `partial` window.
- `Content-Encoding: gzip` whenever it's smaller.
- The device rejects a body whose decoded length doesn't match the format and window, keeps the current frame, and reports the error.

### Status body
`{fw, awakeMs, wakes, resetReason, rssi, heapFree, refreshCounts:{full,fast,partial}, batteryMv?, lastError?, log?}`

- `awakeMs`: how long this wake took, from wake to sleep (the main battery-life figure).
- `wakes`: wakes since the last power-on.
- `resetReason`: from `esp_reset_reason` (catches crashes and brownouts).
- `batteryMv`: battery voltage in millivolts. The server may lengthen `X-Paperboy-Next` when it is low.
- `log`: the device's recent log lines (array of strings), cleared once reported.

Sent every 15 minutes and at the end of any wake that hit an error. The dashboard marks a device **offline** after 3 missed polls.

_Changed 2026-12-18 in the firmware kickoff: `uptimeS` → `awakeMs`; added `wakes`, `resetReason`, `batteryMv`, `log`; dropped `psramFree`. Every poll is a cold boot from deep sleep ([ADR 0009](../docs/adr/0009-firmware-wake-run-sleep-on-esp-idf.md))._

## Buttons

| Key | Press | Handled by |
|---|---|---|
| Key1 | `next`: the next layout in the device's ordered layouts. When cycling, the timer resets and cycling continues | server, via `POST /button` |
| Key2 | `mode`: toggle **cycling ↔ pinned** | server, via `POST /button` |
| Key3, short | Force a **full** refresh of the current frame, to clear ghosting | device only |
| Key3, held 5 s | Wi‑Fi setup: reopen the captive portal, keeping the server URL and token | device only |
| Key3, held 10 s | Factory reset: wipe Wi‑Fi, server and token, then provision again | device only |

While Key3 is held, the panel shows (by partial refresh) which action releasing it will take. Wi‑Fi failures never open the portal by themselves; they back off and show the offline badge.

The device debounces presses and waits for the button response before accepting another `next` or `mode`.

## Refresh policy
- **The server chooses the kind of refresh:**
  - `full` (gray2) for layout changes, button presses, and when 30 minutes have passed since the last full refresh.
  - `partial` (bw1 window) for small changes. The server computes the bounding box of the changed area.
  - `fast` (bw1, whole screen) for large changes that don't need gray.
- **The device enforces panel health:**
  - After 5 non-full refreshes, it turns the next refresh into a `full` by fetching the full frame with `GET /frame?full=1`.
  - Minimum gaps: 1 s between partial refreshes and 3 s between full ones.

## Layouts, cycling, pinned and quiet hours (server behaviour the device relies on)
- Each device owns an ordered list of **layouts**. There are no rotations or schedules: the server does not switch the list by time of day or day of week. A new device starts **pinned** on its first layout (or the built-in hello layout when it has none).
- **Cycling:** the server moves to the next layout in the device's own list after the device's dwell time (5 minutes by default, editable per device), wrapping at the end. The device just sees a new frame on its next poll.
- **Quiet hours:** one nightly range on Settings (on/off, start and end, in the Settings timezone). During it the server sends no new frame — a poll answers `304` (or the frame the device already has) with an `X-Paperboy-Next` that lasts until the range ends. Buttons still work, and the device's layout and mode are untouched.
- Every frame carries a small **↻ (cycling) or 📌 (pinned) badge**, drawn by the server. It can be turned off per device.

## Offline behaviour (device)
- If the server is unreachable, the device keeps the last frame and retries with backoff (60 s, then 2 m and 5 m, up to 5 m).
- After 3 consecutive failures, it draws a small **offline badge** with a partial refresh. A `next` or `mode` press does nothing; Key3 still works.

## Fixtures
Committed under [`fixtures/`](fixtures/) and generated from the real server; see
[`fixtures/README.md`](fixtures/README.md). Regenerate them with
`pnpm generate-fixtures`; a test fails when the server and the fixtures drift.
- `fixtures/frame-full.gray2` and `frame-fast.bw1`, plus `frame-partial-64x32.bw1` with its window header in `.json`
- `fixtures/pair-*.json`, `status.json`, `button-*.json`
- `frame-full`, `frame-fast` and `frame-partial-64x32` come from `GET /api/v1/frame`; the `button-*` fixtures are stubbed with a TODO until #17 exists.
