# Device ↔ server protocol spec (preliminary)

Status: draft, 2026-12-18. Firmware (C++) and server (TypeScript) both build against this document and the fixtures in `fixtures/`.

## Principles
- **The device knows nothing about content.** It gets a bitmap and a refresh hint, and nothing else.
- **LAN-first:** plain HTTP on the home network in v1. Each request carries a device token.
- **Cheap when idle:** polling with `ETag`, so an unchanged frame costs one `304` response.

## Lifecycle
1. **Provision:** on first boot the device starts a SoftAP called `paperboy-XXXX` with a captive portal. The user enters the Wi‑Fi details and the server URL. mDNS lookup of `_paperboy._tcp` would be nicer later.
2. **Pair:** `POST /api/v1/devices/pair` with `{ hwId, fw, panel }` returns `{ pairingCode }`. The device shows the code on screen, and the user types it into the dashboard. The device then polls the same endpoint until it gets back `{ deviceId, token }`, which it stores in NVS.
3. **Run:** poll `GET /api/v1/frame`, draw, sleep for the hinted interval, repeat.
4. **Report:** `POST /api/v1/status` every N minutes and after errors.
5. **Update:** the frame response can say a firmware update is available; the device then downloads it from `/api/v1/firmware`.

## Endpoints (v1)

| Method & path | Request | Response |
|---|---|---|
| `POST /api/v1/devices/pair` | `{hwId, fw, panel:"uc8179-800x480"}` | `202 {pairingCode}`, later `200 {deviceId, token}` |
| `GET /api/v1/frame` | `Authorization: Bearer <token>`, `If-None-Match` | `200` with the frame body, or `304` |
| `POST /api/v1/status` | `{fw, uptimeS, rssi, heapFree, psramFree, lastError?, refreshCounts}` | `204` |
| `GET /api/v1/firmware?v=<current>` | auth | `200` binary or `204` none |

### Frame response headers

| Header | Meaning |
|---|---|
| `ETag` | Content hash |
| `X-Paperboy-Format` | `gray2` (2 bpp, 4 levels) or `bw1` (1 bpp) |
| `X-Paperboy-Refresh` | `full` (4-gray), `fast` (whole screen, 1-bit) or `partial` |
| `X-Paperboy-Window` | `x,y,w,h` for partial updates; x and w are multiples of 8 |
| `X-Paperboy-Next` | Seconds until the next poll |
| `X-Paperboy-Fw` | Latest firmware version, if it's newer |

### Frame body
- Raw, packed, row-major, with the top-left pixel first and MSB first.
- `gray2`: 4 pixels per byte; 0 = black and 3 = white. 96,000 bytes at 800×480.
- `bw1`: 8 pixels per byte; 1 = white. 48,000 bytes, or `w*h/8` bytes for a partial window.
- Optional `Content-Encoding: gzip`, since UI frames compress very well.

## Refresh policy (decided by the server, enforced by the firmware)
- The server picks the mode: content changed in a small area → `partial`; a big change → `fast`; otherwise `full`.
- **The firmware forces a `full` refresh after 5 non-full refreshes**, or when the server asks for one. Panel health is the device's job.
- Minimum gap between refreshes: 1 s for partial and 3 s for full, enforced by the device.

## Open questions
- [ ] Polling vs push. Polling every 30–60 s is simple and robust. Long-poll or SSE would make updates instant (e.g. a clock tick or a meeting starting). Lean: polling in v1, with SSE as v2.
- [ ] Should we support HTTPS on the LAN? It needs a cert on the home server. Lean: HTTP plus a token in v1.
- [ ] Should the clock be drawn by the device (it has NTP) with partial updates, so the server needn't push every minute? This is the one exception to "the device draws nothing".
- [ ] Should the firmware's OTA binary be signed? It's cheap to add later with ESP-IDF secure OTA.
