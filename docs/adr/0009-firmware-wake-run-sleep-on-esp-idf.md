# 0009: Firmware is a wake-run-sleep program on pure ESP-IDF

**Status:** accepted (2026-12-18)

**Context:** The firmware spec was drafted for a USB-powered device that loops forever on Arduino core 3.x, with battery and deep sleep out of scope. ADR 0008 then made v1 battery powered (one 18650) and requires weeks of life at 60 s polling, which only deep sleep between polls can give. Nearly everything hard in this firmware (deep sleep and key wake, RTC memory, NVS, OTA rollback, the certificate bundle, `esp_http_client`, TLS session reuse) is an ESP-IDF API either way, and we use no Arduino libraries because the panel driver is written from scratch.

**Decision:**
- **Wake, run, sleep from day one.** Every poll is a cold boot: wake → Wi‑Fi → fetch → draw if changed → report if due → deep sleep for `X-Paperboy-Next`. State that must outlive a poll (ETag, refresh counters, backoff, the log ring) lives in RTC memory or NVS, never in a long-running loop. Bring-up milestones may run awake on USB, but the architecture is wake-run-sleep throughout.
- **Pure ESP-IDF 6.1.x**, C++17 components. No Arduino core. (Amended the same day from 5.x: 6.1.1 is the current stable release.)
- **Build with `idf.py`**, with `sdkconfig.defaults` per variant (`prod`, `dev`). Pure-logic modules live in components with no ESP-IDF includes and are tested on the host with a plain CMake project and doctest. No PlatformIO.
- **OTA in v1:** HTTPS (certificate bundle) + SHA-256 (`X-Paperboy-Sha256`) + app rollback. **No image signing** in v1.
- **No browser flashing** (ESP Web Tools) in v1; both units are flashed over USB from the repo.

**Consequences:**
- Removes "battery and deep-sleep optimisation" from the firmware's v1 out-of-scope list.
- Each wake pays boot + Wi‑Fi + TLS; battery life depends on keeping that short (stored BSSID/channel, TLS session reuse). Measure it.
- PSRAM is not a place to keep anything between polls.
- Known gap: a compromised server or Vercel account could push firmware. Upgrade path: ESP-IDF signed app images without secure boot.
- Arduino examples (GxEPD2, Seeed_GFX) stay reference material only.
