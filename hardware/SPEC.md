# Hardware spec (preliminary)

Status: draft, 2026-12-18. Prices are reseller and datasheet listings from late 2025 to 2026, so check them before ordering.

## Goals
- A desk-sized grayscale e-ink display, powered over USB-C, with no battery.
- Off-the-shelf modules only, with no custom PCB in v1. It should be buildable with an FPC cable and no soldering beyond headers.

## Reference build (v1)

| Part | Choice | Why | ~Price |
|---|---|---|---|
| MCU | **Seeed XIAO ESP32-S3** (8 MB PSRAM, 8 MB flash) | Tiny, has PSRAM, USB-C, Wi‑Fi and BLE | ~$7–8 |
| Panel driver | **Seeed ePaper Driver Board for XIAO** (24-pin FPC) | XIAO plugs straight in; also has a battery JST for later | ~$6 |
| Panel | **7.5" 800×480 UC8179**: Good Display GDEY075T7, or Seeed's 7.5" mono panel (also UC8179) | 4 grays, fast refresh 1.5 s, partial refresh 0.3 s, full refresh ~3 s | ~$35–39 |
| Power | USB-C 5 V 1 A wall adapter and cable | Always on | ~$8 |
| Enclosure | 3D-printed stand (see `enclosure/`) | A desk stand tilted about 15–20° | filament |

**Estimated total: about $60–70.**

**Fallback:** an ESP32-S3-DevKitC-1 (N16R8) with a Waveshare 7.5" HAT or a Good Display DESPI-C02 adapter, wired with jumpers. The panel and firmware stay the same; only the pin map changes.

## Panel facts that drive the other specs
- Controller: UC8179 over 4-wire SPI, plus the BUSY, RST and DC lines.
- Grayscale modes (from the Good Display spec, tested at 25 °C):

| Mode | Time | Notes |
|---|---|---|
| Full, 4-gray | ~3 s | Best image; flashes; clears ghosting |
| Fast, 1-bit | ~1.5 s | |
| Partial window, 1-bit | ~0.3 s | Gray partial updates look bad on this panel |

- Ghosting: the vendor recommends a full refresh after about every 5 fast or partial refreshes.
- 4 grays need 2 bits per pixel: 96 KB a frame. 1-bit needs 48 KB a frame.

## Open questions
- [ ] Is the Seeed 7.5" panel the same glass as the GDEY075T7? Check before buying two of either.
- [ ] Add a physical button (next page, or force refresh)? The XIAO has spare GPIOs.
- [ ] Add a light sensor to dim or blank the screen at night? Probably not needed; e-ink is unlit.
- [ ] Get the panel's outline and active-area dimensions from the datasheet before designing the enclosure.

## Deliverables
- `bom.md` with links, `wiring.md` with the pin map, and `enclosure/` (CAD source plus STL).
