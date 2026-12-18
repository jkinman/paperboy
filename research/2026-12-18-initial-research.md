# E-ink smart display: initial research (2026-12-18)

Goal: a custom ESP32 board driving an e-ink panel. It shows a calendar, token usage across AI providers, and other widgets, all managed from a web dashboard (CMS) that we write.

## 1. What the two reference projects do

| | emaspa/trmnl-claude | Adafruit Pi e-ink calendar |
|---|---|---|
| Device | TRMNL (ESP32-C3, 7.5" 800x480 mono) | Raspberry Pi 4 + 2.13" 250x122 mono bonnet |
| Who renders | **Server.** A Python script posts numbers to TRMNL's cloud, which renders a Liquid/HTML template to PNG. The device wakes up and pulls the image. | **Device.** Pillow draws on the Pi and pushes the image over SPI. |
| Data | Claude Code local JSONL logs, plus rate-limit headers (undocumented) or scraping the `/usage` TUI | Google Calendar API v3 (OAuth, `calendar.readonly`) |
| Refresh | Every 5–10 min, capped at 12 webhooks/hr | API polled every 10 s; the panel redraws only when the content changes |
| Power | Battery device with deep sleep | Always-on Pi, no low-power design |

### Third reference: dcgrigsby/limits (from the LinkedIn post)
- **Hardware:** Elecrow CrowPanel ESP32 4.2" E-Paper HMI (~$27). ESP32-S3-WROOM-1-N8R8, 400×300 B/W, USB-C plus a LiPo connector. It's tested on panel revision V1.2 (UC8276C controller).
- **Approach:** a macOS menu-bar app (Swift) renders a 1-bpp frame and **pushes it over BLE** using the OpenDisplay protocol (open-source ESP-IDF firmware). It uploads in zlib-compressed 230-byte chunks, and a full push plus refresh takes ~5 s.
- **Data:**
  - Codex/ChatGPT limits come from the local `codex app-server` over JSON-RPC (`account/rateLimits/read`).
  - Claude limits come from a Claude Code **status-line hook**: Claude Code pipes JSON that includes `rate_limits.five_hour` and `rate_limits.seven_day`.
  - Optional fallback for Claude: the undocumented `api.anthropic.com/api/oauth/usage` endpoint.
- **Takeaway:**
  - The status-line hook is the cleanest way to get Claude *subscription* limits.
  - The Codex app-server is the cleanest way to get ChatGPT limits.
  - BLE push is simple, but the display then depends on one host computer. Wi-Fi pull from our own server scales better to calendar plus many widgets.

**Takeaway:** the TRMNL pattern suits an ESP32 much better. The server renders a finished bitmap, and the ESP32 only has to wake, download it, draw it and go back to deep sleep. That keeps the firmware small, puts layout work in HTML/CSS where it's easy, and gives months of battery life. The Pi approach works, but it needs mains power.

## 2. How big a panel can an ESP32 drive?

Panel size isn't the real limit. The limits are **framebuffer RAM** and the **panel interface**.

### Framebuffer math (bytes = W × H × bits-per-pixel / 8)

| Panel | Resolution | Mode | Framebuffer |
|---|---|---|---|
| 7.5" | 800×480 | 1-bit B/W | 48 KB |
| 7.5" | 800×480 | 2-bit, 4 grays | 96 KB |
| 7.3" Spectra 6 | 800×480 | 4-bit, 6 colors | 192 KB |
| 10.3" | 1872×1404 | 4-bit, 16 grays | 1.3 MB |
| 13.3" Spectra 6 | 1600×1200 | 4-bit, 6 colors | 960 KB |

### Chip capability

| Chip | SRAM | PSRAM | Practical max |
|---|---|---|---|
| ESP32-C3 | ~400 KB | none | 7.5" mono/gray fits comfortably. A 7.3" color panel is possible but tight once Wi-Fi and TLS take their share (~100 KB+). |
| ESP32 (classic) | 520 KB | up to 4–8 MB on WROVER | Any SPI panel. Parallel panels via EPDiy. |
| **ESP32-S3 (N16R8 etc.)** | 512 KB | **8–16 MB** | **Everything up to 13.3", color or 16-gray.** The S3's LCD peripheral also drives parallel panels fast (EPDiy v7). |

**Answer: with an ESP32-S3 plus PSRAM, 13.3" (1600×1200) is the practical ceiling in shipping products.** Examples: Waveshare's ESP32-S3-ePaper-13.3E6, Seeed reTerminal E1004, EPDiy v7 driving ED133UT2.

### Panel interface types

1. **SPI panels with an onboard controller** (UC8179, SSD1677, …): Waveshare and Good Display 4.2"–13.3", including Spectra 6 color. Easy to wire, and GxEPD2 / Seeed_GFX / ESP-IDF drivers exist. **Start here.**
2. **Parallel "Kindle-style" panels** (ED097, ED103, ED133): 16 grays, fast partial refresh, sharpest text. They need an EPDiy/FastEPD board, or an IT8951 controller HAT. Harder, but the best-looking monochrome result.

### Color vs grayscale trade-off
- **Spectra 6 (6-color):** good for charts and calendar color-coding. Full refresh takes ~15–20 s with flashing, and there's no partial refresh. Fine at 15–30 min intervals.
- **Mono/gray:** partial refresh in ~0.3–1 s, so a live clock and quick updates work. 16-gray panels render text and charts very well.

## 3. Board comparison

| Board | Linux? | Deep sleep | Battery life on e-ink duty | Render on device | Notes |
|---|---|---|---|---|---|
| **ESP32-S3** | No (FreeRTOS / Arduino / ESP-IDF) | ~10–20 µA | Months | Possible (LVGL), but prefer server render | Recommended. Wi-Fi + BLE, PSRAM, cheap, huge e-ink ecosystem |
| ESP32-C3 | No | ~5–40 µA | Months | Small panels only | What TRMNL OG uses; no PSRAM |
| Pi Pico 2 W (RP2350) | No (MicroPython / C) | Weak dormant mode, higher sleep current | Weeks | Limited (520 KB, no PSRAM on standard board) | Good MicroPython/Pimoroni Inky support, but ESP32 wins on Wi-Fi + sleep |
| Pi Zero 2 W | Yes | None (~100 mA idle) | ~1 day on a big pack, so wall power | Full Python/Pillow/headless Chrome | Easiest to code; needs USB power |
| Pi 4/5 | Yes | None | Wall power | Anything | Overkill; that's the Adafruit build |

**Pick ESP32-S3** for a battery-powered, wall-hangable device. Pick a Pi Zero 2 W only if it'll always be plugged in and you want to render on the device.

## 4. Proposed architecture (TRMNL-style, self-hosted)

```
[Data sources] --> [Server: CMS dashboard + renderer] --> PNG/BMP per device --> [ESP32-S3] --> e-ink
  Google/iCal         - Web UI: pick widgets, layouts,      (1-bit / 4-bit)        wake, HTTP GET,
  Anthropic Admin API   schedules, per-device config                                draw, deep sleep
  OpenAI Usage API    - Fetchers on cron, cache in DB                                (interval set by
  OpenRouter credits  - HTML/CSS templates -> headless                               server response)
  Claude Code logs      Chromium screenshot -> dither
  weather, etc.         to the panel's palette
```

- **Device API:** `GET /api/display?device=<mac>` returns the image URL, the next refresh interval, and optionally a firmware update URL. Battery voltage goes up in a header so the dashboard can show it.
- **Shortcut option:** TRMNL's firmware is open source (`usetrmnl/trmnl-firmware`) and supports pointing at a self-hosted ("BYOS") server. We could flash that firmware and write only the server, or fork it. Worth evaluating before writing firmware from scratch.
- **Token usage sources:** Anthropic Admin API (usage and cost reports, needs an admin key), OpenAI organization usage/costs API, OpenRouter `/api/v1/key` and credits, plus Claude Code local logs the way trmnl-claude reads them (subscription limits only via undocumented headers).

## 5. Suggested starter hardware (DIY, not a pre-built frame)

- **Option A, cheapest and fastest bring-up:** ESP32-S3 dev board with PSRAM (e.g. Seeed XIAO ESP32-S3, or ESP32-S3-DevKitC-1 N16R8) + Waveshare 7.5" 800×480 B/W SPI panel + e-Paper driver HAT/adapter. 48 KB framebuffer, partial refresh, months on battery.
- **Option B, color:** the same S3 board + a 7.3" Spectra 6 (800×480) SPI panel.
- **Option C, big:** Waveshare ESP32-S3-ePaper-13.3E6 kit (1600×1200, 6-color, S3 with 16 MB PSRAM / 32 MB flash, battery charger, SD; ~$260). Or EPDiy v7 + a 10.3"/13.3" parallel gray panel for the best text quality.

Plus: a 2000–5000 mAh LiPo, a 3D-printed frame or shadow-box frame, and an optional button or two for page flipping.

## 6. Decisions (2026-12-18)
- Plugged in (USB power). No battery required.
- Desktop size, about 7.5" at 800×480.
- Server runs on a home server to start.
- **Everything from scratch:** our own microcontroller firmware, server and dashboard. TRMNL was an example only; we don't use its firmware or cloud.
- Still open: 6-color vs grayscale (see the price and energy notes in the chat).

## 7. Original open questions
1. Battery or always plugged in?
2. Color (Spectra 6) or crisp grayscale with fast partial refresh?
3. Size: desk (7.5") or wall (10–13")?
4. Self-host the server where: home server/NAS, a VPS, or serverless?
5. Write our own firmware, or start from TRMNL's open firmware + our own BYOS server?

## Sources
- https://github.com/emaspa/trmnl-claude
- https://learn.adafruit.com/raspberry-pi-e-ink-desk-calendar-using-python
- https://github.com/dcgrigsby/limits (via LinkedIn post by dcgrigsby)
- https://trmnl.com/products/og/spec-sheet, https://shop.trmnl.com/collections/frontpage/products/trmnl-x, https://docs.trmnl.com/go/diy/byod, https://github.com/usetrmnl/trmnl-firmware
- https://github.com/vroland/epdiy, https://github.com/martinberlin/cale-idf/wiki/Parallel-epapers-driven-by-Epdiy
- https://wiki.seeedstudio.com/reterminal_e10xx_main_page/, https://wiki.seeedstudio.com/seeed_epaper_displays/, https://wiki.seeedstudio.com/trmnl_7inch5_diy_kit_main_page/
- https://www.waveshare.com/esp32-s3-epaper-13.3e6.htm, https://www.waveshare.com/13.3inch-e-paper-hat-plus-e.htm
