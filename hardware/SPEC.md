# Hardware spec (v1)

Status: **v1 agreed** in the hardware kickoff, 2026-12-18 (see [KICKOFF.md](KICKOFF.md) and [ADR 0004](../docs/adr/0004-seeed-ee05-board.md)). Prices: see [bom.md](bom.md).

## Goals
- A desk-sized grayscale e-ink display, powered over USB-C, with no battery.
- Off-the-shelf modules only, with no custom PCB in v1. It should be buildable with an FPC cable and no soldering beyond headers.

## Reference build (v1)

| Part | Choice | Why |
|---|---|---|
| Board | **Seeed XIAO ePaper Display Board EE05**: ESP32-S3 Plus built in (8 MB PSRAM, 16 MB flash) | One part: 24-pin FPC, USB-C, 3 user buttons, expansion IO port; vendor example for this exact panel |
| Panel | **Seeed 7.5" Monochrome ePaper, 800×480**, UC8179, 4-gray | Same store and a tested pairing; same outline and controller as the Good Display GDEY075T7 |
| Power | USB-C 5 V ≥ 1 A | Always on; no battery |
| Enclosure | 3D-printed tilted desk stand | See [`../cad/`](../cad/) |
| Quantity | **2 complete units** | One for the bench, one for the desk |

Parts list and costs: [bom.md](bom.md) (about $110 for two units). Connections: [wiring.md](wiring.md) (no wiring; the panel plugs in).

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

## Decisions (kickoff 2026-12-18)
- Board: EE05 rather than a separate XIAO plus driver board, or a DevKitC with an adapter.
- Panel: the Seeed 7.5" mono. It's treated as equivalent to the GDEY075T7; check the controller on arrival.
- Buttons: use the EE05's three built-in keys. No extra button hardware.
- Light sensor: no. E-ink is unlit, and night behaviour is handled by server schedules.
- Spares: two complete units.
- Enclosure: a 3D-printed stand, designed after measuring the real parts.

## Still open
- [ ] Panel SPI pin map: get it from the EE05 schematic or Seeed_GFX2 (firmware kickoff).

## Deliverables
- [x] [`bom.md`](bom.md)
- [x] [`wiring.md`](wiring.md) (SPI pins still to come)
- Enclosure: moved to [`../cad/`](../cad/); printed in-house
