# Bill of materials (v1)

Agreed in the hardware kickoff on 2026-12-18; amended the same day for battery power ([ADR 0008](../docs/adr/0008-battery-power.md)). Prices are from Seeed's store, Adafruit, SparkFun and 18650BatteryStore in December 2026; **check live prices and stock before ordering**.

We buy **two complete units**: one stays on the bench for development, and one goes on the desk.

| # | Part | Qty | Unit ~ | Subtotal ~ | Link | Notes |
|---|---|---|---|---|---|---|
| 1 | Seeed **XIAO ePaper Display Board EE05** (ESP32-S3 Plus built in: 8 MB PSRAM, 16 MB flash) | 2 | $9.90 | $19.80 | [seeedstudio.com](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) | 24-pin FPC, USB-C, 3 user buttons, expansion IO, JST-PH 2.0 battery header (J3), battery switch (SW6); battery pigtail not included |
| 2 | Seeed **7.5" Monochrome ePaper Display, 800×480** (UC8179, 4-gray) | 2 | $35.00 | $70.00 | [seeedstudio.com](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) | 170.2 × 111.2 mm outline; 163.2 × 97.92 mm active area |
| 3 | USB-C **data** cable, 1 m | 2 | ~$6 | ~$12 | any | Must carry data, not charge only; needed for flashing and charging |
| 4 | USB power adapter, 5 V ≥ 1 A | 1 | ~$8 | ~$8 | any | For charging the desk unit (any USB-C phone charger or laptop port works); bench unit charges from the computer |
| 5 | **18650 Li-ion cell**, single cell (3.6/3.7 V nominal, 4.2 V max) | 2 | $0 | $0 | already owned | One per unit; spares optional. **Check:** protected preferred; standard Li-ion only, **not LiFePO4**; wrapper intact; measure length (65 mm bare vs ~69–70 mm protected/button-top) |
| 6 | **18650 single-cell holder** | 2 | $1–3 | $2–6 | e.g. [SparkFun holder](https://www.sparkfun.com/battery-holder-18650-pth.html) (~$0.95 PTH) or [BerryBase holder with JST-PH 2.0 lead](https://www.berrybase.de/en/battery-holder-for-1x-18650-with-connection-cable-and-jst-ph-2.0-connector) (~€0.75) | Must fit the measured cell length (~70–71 mm interior for protected cells) and have mounting tabs/screw holes or be held in the printed stand. Buy 2 holders + 2 pigtails unless the holder includes the JST-PH 2.0 plug |
| 7 | **JST-PH 2.0 2-pin female pigtail**, 100 mm | 2 | $0.75–2 | $1.50–4 | e.g. [Adafruit #261](https://www.adafruit.com/product/261) ($0.75) | Mates with EE05 J3. Pin 1 = +, pin 2 = −; verify polarity before plugging in and repin the housing if reversed. Skip if item 6 has the plug |
| 8 | **Optional:** external 18650 charger, 2-bay | 0–1 | $15–25 | — | e.g. XTAR or Nitecore | **Not required:** the EE05's onboard ~100 mA charger charges the cell from USB-C (~30 h from empty for 3000 mAh). Buy only for fast turnaround or rotating spare cells |
| 9 | PLA/PETG filament for the housing | — | — | — | — | Printed in-house; see [`../cad/`](../cad/) |
| 10 | **Neodymium disc magnets**, 10 × 2 mm | 12 | not priced | — | any | Fridge mounting only; six per unit. Check the grip with a real print |

**Estimated total: about $115 plus shipping** (~$113–120 for two units depending on holder and pigtail; optional external charger extra).

## Power notes

- **No voltage regulator or charger board** is needed. The XIAO ESP32-S3 Plus module carries the SGM40567-4.2 single-cell charger (from USB-C) and the 3.3 V buck; the EE05 generates the e-paper bias rails and supplies the JST-PH 2.0 battery connector and switch.
- **Charge current is ~100 mA** (~110 mA from the schematic's current-setting resistor; Seeed quotes 100 mA fast / 0.9 mA trickle). It's slow for an 18650 but safe. Top up at the desk or overnight: a 12 h charge at ~100 mA adds ~1200 mAh, several weeks of runtime at 1-minute polling.
- **Do not** connect 5 V or a 2S pack (7.4 V) to the battery header. Use a single 1S Li-ion cell (3.0–4.2 V).
- **Polarity:** EE05 J3 pin 1 = +, pin 2 = −. JST-PH polarity is not universal; check the pigtail and repin the housing if reversed. Don't rely on the board's P-MOSFET (Q3) as a polarity safety net.
- **18650 vs LiPo pouch:** the 18650 route is slightly cheaper per Wh and the cells are already owned; the LiPo pouch is slimmer and needs no holder/pigtail. Fallback if the 18650 bay doesn't fit the housing: a protected 2500 mAh LiPo pouch with JST-PH 2.0 (~$14.95, Adafruit #328).

## Check before ordering
- [ ] Inspect the owned 18650s: chemistry (Li-ion, not LiFePO4), protected/unprotected, wrapper condition, and exact length. Pick a holder that fits the longest cell.
- [ ] Confirm the chosen holder has mounting tabs/holes or a mounting plan for the housing's chin bar.
- [ ] Confirm the pigtail is **female** JST-PH 2.0 (2.0 mm pitch, 2-pin), not JST-XH 2.54 mm or JST-SH 1.25 mm. If a holder already includes a JST-PH 2.0 plug, skip item 7 for that unit.
- [ ] The EE05 and the panel are both in stock. Check whether Seeed sells a bundle with this panel for less than the two separately.
- [ ] Check the panel listing still says UC8179. Seeed also sells look-alike 7.5" panels with other controllers.
- [ ] The board alone is listed at $9.90 and the "EE05 kit" at $16.40. Buy the **board**, unless the kit turns out to include something we need (the battery pigtail is not in the board's part list).
- [ ] Shipping: holders and pigtails from an electronics store may cost more in shipping than the parts. Combine with other orders or buy locally. No lithium cells need to be shipped.

## When the parts arrive
- [ ] Run the vendor HelloWorld once (Seeed_GFX2 → EE05 → 7.5" Monochrome) to prove both boards and panels work, before writing any of our own code.
- [ ] Before plugging in a battery pigtail, check J3 polarity with a multimeter and compare against the schematic (pin 1 = +, pin 2 = −).
- [ ] Measure the EE05 board's outline, mounting holes, button positions, USB-C and battery switch positions, and the 18650 holder footprint, and record them in [`../cad/measurements/`](../cad/measurements/).
- [ ] Measure the charge current/time and battery voltage via BAT_ADC (GPIO1) / ADC_EN (GPIO39) to confirm the ~100 mA figure and ADC scaling.
