# Hardware spec (v1)

Status: **v1 agreed** in the hardware kickoff, 2026-12-18; amended the same day to make v1 battery powered (see [ADR 0008](../docs/adr/0008-battery-power.md)). Prices: see [bom.md](bom.md).

## Goals
- A desk-sized grayscale e-ink display, **battery powered** from a single 18650 cell, recharged over USB-C. It can also run from USB-C with the battery connected or absent.
- Weeks of battery life at the ~1-minute polling default (requires firmware deep sleep; see below).
- Off-the-shelf modules only, with no custom PCB in v1. It should be buildable with an FPC cable, an 18650 holder and a JST-PH 2.0 pigtail, and no soldering beyond headers/splicing the holder leads.

## Reference build (v1)

| Part | Choice | Why |
|---|---|---|
| Board | **Seeed XIAO ePaper Display Board EE05**: ESP32-S3 Plus built in (8 MB PSRAM, 16 MB flash) | One part: 24-pin FPC, USB-C, 3 user buttons, expansion IO port, battery JST + switch, vendor example for this exact panel |
| Panel | **Seeed 7.5" Monochrome ePaper, 800×480**, UC8179, 4-gray | Same store and a tested pairing; same outline and controller as the Good Display GDEY075T7 |
| Battery | **Single 18650 Li-ion** (3.6/3.7 V nominal, 4.2 V max), owned; protected preferred, standard Li-ion only (not LiFePO4) | The user already has cells; swappable, ~3000–3500 mAh, no extra battery purchase |
| Battery mount | **Single 18650 holder** + **female JST-PH 2.0 2-pin pigtail** into the EE05's J3 header | Matching cell length to the holder matters (65 mm bare vs ~69–70 mm protected/button-top) |
| Charging | **USB-C 5 V into the EE05**; onboard XIAO charger, no external charger needed | Slow (~100 mA, ~30 h from empty for 3000 mAh); an external 18650 charger is optional for fast turnaround/spare cells |
| Enclosure | 3D-printed housing for a desk, wall or fridge, with the 18650 in a chin bar below the panel | See [`../cad/`](../cad/) |
| Quantity | **2 complete units** | One for the bench, one for the desk |

Parts list and costs: [bom.md](bom.md) (about $115 for two units, plus shipping). Connections: [wiring.md](wiring.md).

## Power architecture (from the EE05 and XIAO ESP32-S3 Plus schematics)

- **Battery input:** EE05 **J3**, a 2-pin **JST-PH 2.0 mm** header (A2001WF-02A). **Pin 1 = +, pin 2 = −.** A mating female JST-PH 2.0 pigtail goes to the 18650 holder.
- **Battery switch:** SW6 (slide switch) connects/disconnects the cell from the system. Turn it ON to run on battery. The battery path also has a P-MOSFET (Q3); still verify polarity before plugging in.
- **Charger:** the **XIAO ESP32-S3 Plus module** carries an **SGM40567-4.2** single-cell 4.2 V CC/CV linear charger fed from USB-C VBUS. It charges automatically when USB-C is plugged in; the red CHG LED on the XIAO module flashes while charging and turns off when full. Charge current is set to **~110 mA** by the XIAO schematic (Seeed's wiki quotes 100 mA fast / 0.9 mA trickle). No external charger or regulator is required.
- **Regulation:** the XIAO's buck converter makes 3.3 V for the ESP32-S3 and logic. The EE05 switches 3.3 V to the panel (`PWR_EN`, GPIO43) and generates the e-paper bias rails (VGH/VGL/etc.) from 3.3 V. The panel is not powered directly from the battery. **Do not put a regulator or 5 V source on J3.**
- **Battery sense:** VBAT goes through a **2:1 divider** (10 kΩ / 10 kΩ, R22/R23) behind a TPS22916 load switch (U9) enabled by **ADC_EN (GPIO39)**; the divided voltage is **BAT_ADC (GPIO1)**. Drive ADC_EN high only while sampling, then low, so the divider doesn't drain the cell in sleep.
- **Charging time:** ~100 mA means a 3000 mAh cell takes about **30+ hours** from empty (~15 h from 50%). Topping up at the desk or overnight is the intended pattern. An external 2-bay charger (~$15–25) lets a spare cell be rotated; don't charge a cell externally while it is still connected to the EE05.
- **USB presence:** not routed to a GPIO, so firmware cannot tell USB charging from battery operation from hardware. (Verify on the real board.)
- **Voltage limits:** 1S Li-ion only, 3.0–4.2 V (nominal 3.6/3.7 V). Never connect 2S (7.4 V) or 5 V to J3. Use standard Li-ion, not LiFePO4 (3.2 V nominal / 3.6 V full).

## Battery life

The protocol default stays at **60 s polling** (about 1-minute freshness); that is the sweet spot. The hardware itself doesn't give weeks of life — the firmware does:

- **Deep sleep between polls:** wake → Wi-Fi connect → HTTPS GET (mostly `304`) → draw if changed → sleep. Rough estimate at 60 s polling: ~3–6 weeks on a 3000 mAh 18650 (~70–120 mAh/day), assuming ~2–4 s awake per poll and deep sleep otherwise. **Measure it** once the power module exists.
- **Never keep Wi-Fi up continuously:** that is tens of mA and lasts days, not weeks.
- **Wake sources:** timer plus the three keys. GPIO2 (Key1), GPIO3 (Key2) and GPIO8 (Key3) are RTC-capable, so they can wake from deep sleep.
- **Panel power:** drop the panel to its deep-sleep mode and turn off `PWR_EN` between refreshes.
- **Low battery:** sample the divider once per wake; for unprotected cells, enforce a cutoff around 3.0–3.2 V and enter a safe off/deep-sleep state. Protected cells cut off on their own.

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
- **Power: battery, not USB-only.** Single 18650 in a holder on the EE05's J3 JST-PH 2.0 connector. No regulator or external charger; charge through the EE05's USB-C port and accept the slow ~100 mA charge.
- **Polling: keep the 60 s default** and get weeks of life from deep sleep; revisit if measured battery life disappoints.
- **Battery purchase: cells $0** (already owned); buy 2 holders and 2 JST-PH 2.0 pigtails, sized to the measured cells; optional external charger not in the base BOM.

## Still open
- [ ] Panel SPI pin map: get it from the EE05 schematic or Seeed_GFX2 (firmware kickoff).
- [ ] Check the owned 18650s: standard Li-ion (not LiFePO4), protected or bare, wrapper intact, and length (65 mm vs ~69–70 mm) → pick holders that fit.
- [ ] Verify J3 pin 1 = + / pin 2 = − on the real board with a meter before plugging in the pigtail.
- [ ] Confirm the ~100 mA charge current and measure real charge time on the board.
- [ ] Measure real battery life at 60 s polling once deep sleep is implemented.

## Deliverables
- [x] [`bom.md`](bom.md)
- [x] [`wiring.md`](wiring.md) (SPI pins still to come)
- Enclosure: moved to [`../cad/`](../cad/); printed in-house
