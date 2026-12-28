# Firmware spec (v1)

Status: **v1 agreed** in the firmware kickoff, 2026-12-18 (decision log in [KICKOFF.md](KICKOFF.md)). Target: Seeed EE05 (XIAO ESP32-S3 Plus built in, 8 MB OPI PSRAM, 16 MB flash) plus the Seeed 7.5" UC8179 panel, powered by a flat 2500 mAh LiPo pouch ([ADR 0014](../docs/adr/0014-flat-pouch-battery.md)). Builds against [`../protocol/SPEC.md`](../protocol/SPEC.md) and its fixtures. Terms are as defined in [`../GLOSSARY.md`](../GLOSSARY.md). Facts behind these choices: [research](../research/2026-12-18-firmware-facts.md).

## Goals
- A thin client: Wi‑Fi in, bitmap out. All layout lives on the server.
- Weeks on one charge at 60 s polling: every poll is a **wake** from deep sleep ([ADR 0009](../docs/adr/0009-firmware-wake-run-sleep-on-esp-idf.md)).
- Runs unattended for months: recovers by itself from Wi‑Fi loss, server downtime and bad updates.
- Written from scratch. GxEPD2, Seeed_GFX and cale-idf are reference material for UC8179 init sequences and waveforms only.

## Toolchain
- **ESP-IDF 6.1.x**, C++17, built with **`idf.py`**. No Arduino core, no PlatformIO.
- Build variants via `sdkconfig.defaults.<variant>`: **`prod`** (the Vercel server URL; built by CI) and **`dev`** (a local, uncommitted `sdkconfig.dev` pointing at a tunnel, e.g. cloudflared or ngrok). HTTPS only: there is no plain-HTTP code path.
- **Host tests:** pure-logic modules live in components with no ESP-IDF includes, built and tested on the Mac by a plain CMake project with **doctest**, using the files in `protocol/fixtures/`.
- Console on **USB‑Serial‑JTAG** (GPIO43/44 are UART0 and are used by the panel).

## Modules

| Module | Responsibility | Host-tested |
|---|---|---|
| `frame` | Parse and validate a frame response: headers (`X-Paperboy-Format`, `-Refresh`, `-Window`, `-Next`, `-Fw`, `ETag`), gzip decode, decoded-length check | yes |
| `framestore` | The **frame store**: a ring of CRC'd slots in a ~2 MB raw flash partition holding the last displayed frame; apply a partial window; derive 1-bit "old" data from a `gray2` frame by threshold ([ADR 0010](../docs/adr/0010-frame-store-in-flash.md)) | slot logic, over a flash interface |
| `policy` | Refresh policy (force `full` via `GET /frame?full=1` after 5 non-full refreshes; 1 s / 3 s minimum gaps), backoff (60 s → 2 m → 5 m), offline after 3 failures, battery thresholds | yes |
| `logring` | 2 KB ring of short log lines in RTC memory, sent as `log` in `/status` and cleared once reported | yes |
| `panel/uc8179` | SPI driver: init, full 4-gray, fast 1-bit, partial window, controller deep sleep, `PWR_EN` off after every refresh, BUSY timeout (10 s → reset) | no |
| `wake` | The wake program: read wake cause, restore RTC state, connect, fetch, draw, report if due, choose the sleep length, arm timer and key wake (ext1 `ANY_LOW` on GPIO2/3/8), sleep | no |
| `net` | Wi‑Fi with BSSID/channel cached in RTC memory and `CONFIG_LWIP_DHCP_RESTORE_LAST_IP`; HTTPS via `esp_http_client` with the certificate bundle | no |
| `api` | Pairing, `GET /frame` (ETag, gzip), `POST /button`, `POST /status`, `GET /firmware` | no |
| `buttons` | Debounce. Key1 → `next`, Key2 → `mode`; Key3 short → local full refresh from the frame store; Key3 held 5 s → Wi‑Fi setup only; held 10 s → factory reset. The panel shows the pending hold action by partial refresh | no |
| `provision` | SoftAP `paperboy-XXXX` + captive portal, with an "advanced" server-URL override | no |
| `power` | Battery voltage (`ADC_EN` GPIO39 on only while sampling, `BAT_ADC` GPIO1), **charge me** and **battery empty** | thresholds in `policy` |
| `ota` | Download, SHA-256 check, install, mark valid after one good cycle, rollback | no |
| `ui/system` | **System screens**: static art pre-rendered at build time (a `tools/` script using the web app's Satori pipeline) stored as `bw1` images, plus a small bitmap font for dynamic text (pairing code, SoftAP name, voltage) | no |
| `store` | NVS: Wi‑Fi credentials, server URL, device token | no |

## Pins (EE05, confirmed in [wiring.md](../hardware/wiring.md))
Panel SPI: SCK 7, MOSI 9, CS 44, DC 10, RST 38, BUSY 4; `PWR_EN` 43. Keys: Key1 GPIO2, Key2 GPIO3, Key3 GPIO8 (active low, all RTC-capable). Battery: `BAT_ADC` GPIO1, `ADC_EN` GPIO39.

## Memory, flash and state
- **Partition table** (fixed early; changing it needs a USB reflash): two OTA slots, NVS, the frame store (~2 MB), system-screen assets.
- **Frame store** holds what the panel shows. A slot is written only when the panel shows something new (~21 slots; years of flash life even at one change a minute).
- **RTC memory** (16 KB, lost on power-off): ETag, refresh counters, backoff state, `wakes`, cached BSSID/channel, log ring, last-status time.
- **PSRAM** is a working buffer only: decode, compose and diff within one wake. Nothing in it survives deep sleep. `CONFIG_SPIRAM_MEMTEST` is **off** (it costs ~2 s per wake).

## Behaviour

### A normal wake
wake → restore RTC state → Wi‑Fi → `GET /frame` with `If-None-Match` → `304`: nothing to draw / `200`: validate, power the panel, draw with the requested refresh, write the frame store, panel off → `POST /status` if 15 min have passed or this wake hit an error → deep sleep for `X-Paperboy-Next` (timer) plus key wake.

### Keys and the interactive window
A key wake handles the press (`POST /button`, or Key3 locally), then stays on Wi‑Fi for a ~20 s **interactive window**; each press restarts it. Another `next` or `mode` is accepted only after the previous button response. Then deep sleep.

### Provisioning and pairing
Fully awake. If nothing completes within 15 minutes, show "Press any key to set up" and sleep with key-only wake. A `401` wipes the token and returns to pairing. Wi‑Fi failures never open the portal by themselves.

### Server or Wi‑Fi unreachable
Keep the frame on screen and back off (60 s, 2 m, 5 m). After 3 consecutive failures, draw the **offline badge** by partial refresh (old data from the frame store). `next` and `mode` do nothing; Key3 still works.

### Battery
Sample once per wake. Below ~3.3 V: draw **charge me**, keep polling more slowly. Below ~3.1 V: draw **battery empty**, then sleep with key-only wake; a key press re-checks the voltage. Report `batteryMv` in `/status`. USB presence can't be sensed, so charging never changes behaviour. Thresholds get tuned on the real board.

### Status
`POST /status` every 15 minutes and at the end of any wake with an error: `{fw, awakeMs, wakes, resetReason, rssi, heapFree, refreshCounts, batteryMv?, lastError?, log?}`.

### OTA
When `X-Paperboy-Fw` is set and `batteryMv` ≥ 3.7 V: `GET /firmware` (follows the `302`), check `X-Paperboy-Sha256`, install, reboot. A new image stays **awake** until one good cycle (frame fetched, drawn if needed, status accepted), then marks itself valid and sleeps. If that doesn't happen within 5 minutes it reboots, and the bootloader rolls back; the rollback is reported via `resetReason` and `lastError`. No image signing in v1 (upgrade path: signed apps without secure boot).

### Releases
Git tag `fw-vX.Y.Z` → GitHub Action builds the `prod` variant → `.bin` uploaded to Vercel Blob → registered with the server as `{version, sha256, blobUrl}`. Each device has a **firmware channel** (stable or beta).

### Watchdog and panel safety
Task watchdog over the wake program. BUSY timeout of 10 s triggers a panel reset.

## Milestones

| # | Milestone | Needs hardware |
|---|---|---|
| 0 | **Host core:** `frame`, `framestore` slot logic, `policy`, `logring`, host-tested against the protocol fixtures; device build in CI | no |
| 1 | **Bring-up:** panel driver; full, fast and partial test patterns with timings; gray→bw1 threshold check; GPIO43 boot-glitch check; current measurements | yes |
| 2 | **Fetch and draw, awake:** dev variant, `GET /frame` with ETag and gzip, draw, frame store | yes |
| 3 | **Wake-run-sleep:** deep sleep on `X-Paperboy-Next`, key wake and the interactive window, `POST /button`, Key3 short and holds, RTC state | yes |
| 4 | **Provisioning and pairing:** captive portal, pairing, system screens, `401` → re-pair | yes |
| 5 | **Health:** `/status`, battery, charge me / battery empty, offline badge and backoff; measure battery life | yes |
| 6 | **OTA and releases:** `/firmware`, rollback, mark valid after a good cycle (hardware-test deep sleep before valid), CI tag → Blob pipeline | yes, plus web |
| 7 | **Battery-life spike:** if measured life falls short, try TLS session persistence across deep sleep (mbedTLS session save/load into RTC memory) | yes |

Milestones 0–2 are ticketed; 3–7 are ticketed after bring-up.

## Later (not v1)
- Signed OTA images; browser flashing with ESP Web Tools; TLS session persistence (unless milestone 7 pulls it in).
- Burning the ROM-log eFuse, only if the GPIO43 glitch proves harmful (its own ADR).
