# Hardware spec (v1)

Status: **v1 agreed** in the hardware kickoff, 2026-12-18; amended the same day to make v1 battery powered (see [ADR 0008](../docs/adr/0008-battery-power.md)), and on 2026-12-21 to use a flat pouch battery ([ADR 0014](../docs/adr/0014-flat-pouch-battery.md)). Prices: see [bom.md](bom.md).

## Goals
- A desk-sized grayscale e-ink display, **battery powered** from a flat LiPo pouch, recharged over USB-C. It can also run from USB-C with the battery connected or absent.
- Weeks of battery life at the ~1-minute polling default (requires firmware deep sleep; see below).
- Off-the-shelf modules only, with no custom PCB in v1. It should be buildable with an FPC cable and a battery that already has a JST-PH 2.0 plug, and no soldering.

## Reference build (v1)

| Part | Choice | Why |
|---|---|---|
| Board | **Seeed XIAO ePaper Display Board EE05**: ESP32-S3 Plus built in (8 MB PSRAM, 16 MB flash) | One part: 24-pin FPC, USB-C, 3 user buttons, expansion IO port, battery JST + switch, vendor example for this exact panel |
| Panel | **Seeed 7.5" Monochrome ePaper, 800×480**, UC8179, 4-gray | Same store and a tested pairing; same outline and controller as the Good Display GDEY075T7 |
| Battery | **Protected 2500 mAh LiPo pouch**, 60 × 50 × 7.3 mm, with a JST-PH 2.0 plug (Adafruit #328) | Flat enough to sit behind the panel in an 18 mm deep case |
| Battery mount | Printed ribs in the housing plus double-sided foam tape | No holder or pigtail needed |
| Charging | **USB-C 5 V into the EE05**; onboard XIAO charger, no external charger needed | Slow (~100 mA, ~25 h from empty) |
| Enclosure | 3D-printed housing for a desk, wall or fridge, with a flat front and the battery behind the panel | See [`../cad/`](../cad/) |
| Quantity | **2 complete units** | One for the bench, one for the desk |

Parts list and costs: [bom.md](bom.md) (about $140 for two units, plus shipping). Connections: [wiring.md](wiring.md).

## Power architecture (from the EE05 and XIAO ESP32-S3 Plus schematics)

- **Battery input:** EE05 **J3**, a 2-pin **JST-PH 2.0 mm** header (A2001WF-02A). **Pin 1 = +, pin 2 = −.** The pouch plugs straight in once its polarity is checked.
- **Battery switch:** SW6 (slide switch) connects/disconnects the cell from the system. Turn it ON to run on battery. The battery path also has a P-MOSFET (Q3); still verify polarity before plugging in.
- **Charger:** the **XIAO ESP32-S3 Plus module** carries an **SGM40567-4.2** single-cell 4.2 V CC/CV linear charger fed from USB-C VBUS. It charges automatically when USB-C is plugged in; the red CHG LED on the XIAO module flashes while charging and turns off when full. Charge current is set to **~110 mA** by the XIAO schematic (Seeed's wiki quotes 100 mA fast / 0.9 mA trickle). No external charger or regulator is required.
- **Regulation:** the XIAO's buck converter makes 3.3 V for the ESP32-S3 and logic. The EE05 switches 3.3 V to the panel (`PWR_EN`, GPIO43) and generates the e-paper bias rails (VGH/VGL/etc.) from 3.3 V. The panel is not powered directly from the battery. **Do not put a regulator or 5 V source on J3.**
- **Battery sense:** VBAT goes through a **2:1 divider** (10 kΩ / 10 kΩ, R22/R23) behind a TPS22916 load switch (U9) enabled by **ADC_EN (GPIO39)**; the divided voltage is **BAT_ADC (GPIO1)**. Drive ADC_EN high only while sampling, then low, so the divider doesn't drain the cell in sleep.
- **Charging time:** ~100 mA means the 2500 mAh pouch takes about **25 hours** from empty. Topping up at the desk or overnight is the intended pattern.
- **USB presence:** not routed to a GPIO, so firmware cannot tell USB charging from battery operation from hardware. (Verify on the real board.)
- **Voltage limits:** 1S Li-ion only, 3.0–4.2 V (nominal 3.6/3.7 V). Never connect 2S (7.4 V) or 5 V to J3. Use standard Li-ion, not LiFePO4 (3.2 V nominal / 3.6 V full).

## Battery life

The protocol default stays at **60 s polling** (about 1-minute freshness); that is the sweet spot. The hardware itself doesn't give weeks of life — the firmware does:

- **Deep sleep between polls:** wake → Wi-Fi connect → HTTPS GET (mostly `304`) → draw if changed → sleep. Rough estimate at 60 s polling: ~3–5 weeks on the 2500 mAh pouch (~70–120 mAh/day), assuming ~2–4 s awake per poll and deep sleep otherwise. **Measure it** once the power module exists.
- **Never keep Wi-Fi up continuously:** that is tens of mA and lasts days, not weeks.
- **Wake sources:** timer plus the three keys. GPIO2 (Key1), GPIO3 (Key2) and GPIO8 (Key3) are RTC-capable, so they can wake from deep sleep.
- **Panel power:** drop the panel to its deep-sleep mode and turn off `PWR_EN` between refreshes.
- **Low battery:** sample the divider once per wake; enforce a cutoff around 3.0–3.2 V and enter a safe off/deep-sleep state. The pouch's own protection cuts off at about 2.8 V as a backstop.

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

## Decisions (kickoff 2026-12-18, amended same day)
- Board: EE05 rather than a separate XIAO plus driver board, or a DevKitC with an adapter.
- Panel: the Seeed 7.5" mono. It's treated as equivalent to the GDEY075T7; check the controller on arrival.
- Buttons: use the EE05's three built-in keys. No extra button hardware.
- Light sensor: no. E-ink is unlit, and night behaviour is handled by quiet hours on the server.
- Spares: two complete units.
- Enclosure: a 3D-printed stand, designed after measuring the real parts.
- **Power: battery, not USB-only.** A flat LiPo pouch on the EE05's J3 JST-PH 2.0 connector (an 18650 until 2026-12-21, see [ADR 0014](../docs/adr/0014-flat-pouch-battery.md)). No regulator or external charger; charge through the EE05's USB-C port and accept the slow ~100 mA charge.
- **Polling: keep the 60 s default** and get weeks of life from deep sleep; revisit if measured battery life disappoints.
- **Battery purchase:** two pouches at about $15 each. The owned 18650s stay on the bench.

## Still open
- [ ] Panel SPI pin map: get it from the EE05 schematic or Seeed_GFX2 (firmware kickoff).
- [ ] Measure the pouch and find where its leads exit.
- [ ] Verify J3 pin 1 = + / pin 2 = − on the real board with a meter before plugging in the battery, and check the plug against it.
- [ ] Confirm the ~100 mA charge current and measure real charge time on the board.
- [ ] Measure real battery life at 60 s polling once deep sleep is implemented.

## Deliverables
- [x] [`bom.md`](bom.md)
- [x] [`wiring.md`](wiring.md) (SPI pins still to come)
- Enclosure: moved to [`../cad/`](../cad/); printed in-house
