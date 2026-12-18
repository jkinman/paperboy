# firmware: kickoff

**Status:** in kickoff · **Kickoff order:** 4 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
The C++ code on the ESP32-S3: Wi‑Fi, provisioning, fetching frames, the panel driver, the refresh policy and OTA.

## Depends on
Hardware (in hand), protocol (frozen v1), and the server (a test frame to fetch).

## First deliverable
Milestone 1: a test pattern on the panel in full, fast and partial modes, with measured timings.

## Out of scope for v1
Browser flashing (ESP Web Tools) and signed OTA images. Battery and deep sleep are **in** scope ([ADR 0009](../docs/adr/0009-firmware-wake-run-sleep-on-esp-idf.md)).

## Decisions to make in the kickoff
- [x] Arduino core on IDF, or pure ESP-IDF? → pure ESP-IDF (ADR 0009)
- [x] Captive-portal or BLE (Improv) provisioning? → captive portal (protocol v1)
- [x] Does the device draw the clock? → no (protocol v1)
- [x] Publish browser flashing with ESP Web Tools? → not in v1 (ADR 0009)

## Kickoff steps
1. **Read** the spec, the related ADRs in `../docs/adr/` and the research in `../research/`.
2. **Grill** (`/grill-with-docs`): settle the decisions above, and add new terms to `GLOSSARY.md` as they come up.
3. **Record** any hard-to-reverse decision as an ADR in `../docs/adr/`.
4. **Update** the spec so it reflects the decisions, then mark it "v1 agreed".
5. **Prototype** (`/prototype`) anything still uncertain.
6. **Ticket** (`/to-tickets`): split the first deliverable into GitHub issues.
7. **Set the status** above to `in progress` and update [`../docs/kickoff.md`](../docs/kickoff.md).

## Folders

| Folder | Purpose |
|---|---|
| `src/` | Application source |
| `include/` | Headers |
| `lib/` | Our own libraries, e.g. `uc8179` (the panel driver) |
| `test/` | PlatformIO native tests for pure logic |
| `notes/` | Working notes, refresh timing measurements |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._

### 2026-12-18: grill, round 1
- Deep sleep is in v1: every poll is a **wake** (ADR 0009).
- Pure ESP-IDF 5.x, C++17; no Arduino core (ADR 0009).
- OTA: HTTPS + SHA-256 + rollback, no signing in v1 (ADR 0009).
- No ESP Web Tools in v1.
- Battery: optional `batteryMv` added to `/status` (additive protocol change); **charge me** at ~3.3 V, **battery empty** at ~3.1 V then key-wake only; no charging detection. Thresholds tuned on the real board.

### 2026-12-18: grill, round 2
- **Interactive window:** after a key wake, stay on Wi‑Fi ~20 s; each press restarts it (tunable).
- Provisioning and pairing stay fully awake; after 15 min with no progress, show "Press any key to set up" and sleep with key-only wake.
- `/status` reshaped for wakes: `awakeMs`, `wakes`, `resetReason`, `heapFree`, `batteryMv?`, `log?`; `uptimeS` and `psramFree` dropped. Sent every 15 min and after any wake with an error.
- Log ring: 2 KB of short lines in RTC memory, sent as `log` in `/status`, cleared after a successful report.
- OTA only when `batteryMv` ≥ 3.7 V; otherwise retry at the next status wake.
- System screens: static art pre-rendered at build time by the web app's Satori pipeline (a `tools/` script) into `bw1` images in flash; a small bitmap font for dynamic text.

### 2026-12-18: grill, round 3
- Releases: git tag `fw-vX.Y.Z` → GitHub Action builds → `.bin` to Vercel Blob → registered with the server (`{version, sha256, blobUrl}`) via an owner-token API. `/firmware` returns `302` to the Blob URL plus `X-Paperboy-Sha256`. Semver from the tag. Per-device **firmware channel** (stable/beta). Needs web-side work.
- Build variants: `prod` (Vercel URL, built by CI) and `dev` (local, uncommitted `sdkconfig.dev`, pointed at a tunnel). HTTPS only; no plain-HTTP path in the firmware.
- Key3 held 5 s → Wi‑Fi setup only (keeps token); held 10 s → factory reset. Wi‑Fi failures never open the portal on their own.

### 2026-12-18: grill, round 4 (after [firmware facts research](../research/2026-12-18-firmware-facts.md))
- ESP-IDF **6.1.x** (ADR 0009 amended).
- `idf.py` for the device; pure logic in IDF-free components, host-tested with plain CMake + doctest. No PlatformIO.
- **Frame store:** last displayed frame in a ~2 MB flash ring of CRC'd slots (ADR 0010). Protocol unchanged. Test the gray2→bw1 threshold for "old" data in bring-up.
- Panel power cut after every refresh. Measure the GPIO43 boot glitch (UART0) in milestone 1; burn the ROM-log eFuse only if it hurts, with its own ADR. Console on USB-Serial-JTAG.
- Wake cost v1: PSRAM memtest off, BSSID/channel cached in RTC, `CONFIG_LWIP_DHCP_RESTORE_LAST_IP`, low release log level, measure per wake. TLS session persistence is a later spike, only if battery life falls short.
- OTA: a new image stays awake until one good cycle (frame + status), then marks valid; 5 min timeout → reboot → rollback, reported via `resetReason` + `lastError`. Hardware-test "deep sleep before valid" in milestone 5.

### 2026-12-18: grill, round 5, spec agreed
- New milestones 0–7 (host core first; battery life measured at the end of milestone 5; TLS spike conditional). Ticket 0–2 now, 3–7 after bring-up.
- SPEC.md rewritten and marked **v1 agreed**.
