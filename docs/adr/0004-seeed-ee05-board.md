# 0004: Use the Seeed XIAO ePaper Display Board EE05 with Seeed's 7.5" UC8179 panel

**Status:** accepted (2026-12-18)

**Context:** The preliminary spec paired a separate XIAO ESP32-S3 with Seeed's older "ePaper Driver Board for XIAO". Seeed's EE04/EE05 boards put the XIAO ESP32-S3 Plus (8 MB PSRAM, 16 MB flash) on the driver board itself, and add three user buttons and USB-C.

**Decision:**
- Use the **EE05**. It's the newer board, has an expansion IO port, and Seeed documents a HelloWorld for the 7.5" 800×480 mono panel.
- Pair it with **Seeed's 7.5" mono panel** (UC8179).
- Buy two complete units.

**Consequences:**
- One board, with no wiring or soldering. The buttons are free for firmware features.
- The firmware targets the "XIAO ESP32S3 Plus" board definition with OPI PSRAM enabled.
- We're tied to Seeed's board layout. If we later need a different board, only the pin map in `firmware/` changes; the panel and protocol stay the same.
- The EE05 can't drive 50-pin panels. The EE04 can, if a larger panel is ever wanted.
