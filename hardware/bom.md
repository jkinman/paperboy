# Bill of materials (v1)

Agreed in the hardware kickoff on 2026-12-18; amended the same day for battery power ([ADR 0008](../docs/adr/0008-battery-power.md)), and on 2026-12-21 to a flat pouch battery ([ADR 0014](../docs/adr/0014-flat-pouch-battery.md)). Prices are from Seeed's store and Adafruit in December 2026; **check live prices and stock before ordering**.

We buy **two complete units**: one stays on the bench for development, and one goes on the desk.

| # | Part | Qty | Unit ~ | Subtotal ~ | Link | Notes |
|---|---|---|---|---|---|---|
| 1 | Seeed **XIAO ePaper Display Board EE05** (ESP32-S3 Plus built in: 8 MB PSRAM, 16 MB flash) | 2 | $9.90 | $19.80 | [seeedstudio.com](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) | 24-pin FPC, USB-C, 3 user buttons, expansion IO, JST-PH 2.0 battery header (J3), battery switch (SW6) |
| 2 | Seeed **7.5" Monochrome ePaper Display, 800×480** (UC8179, 4-gray) | 2 | $35.00 | $70.00 | [seeedstudio.com](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) | 170.2 × 111.2 mm outline; 163.2 × 97.92 mm active area |
| 3 | USB-C **data** cable, 1 m | 2 | ~$6 | ~$12 | any | Must carry data, not charge only; needed for flashing and charging |
| 4 | USB power adapter, 5 V ≥ 1 A | 1 | ~$8 | ~$8 | any | For charging the desk unit (any USB-C phone charger or laptop port works); bench unit charges from the computer |
| 5 | **LiPo pouch**, 2500 mAh, protected, JST-PH 2.0 plug | 2 | $14.95 | $29.90 | [Adafruit #328](https://www.adafruit.com/product/328) | 60 × 50 × 7.3 mm, 50 g. **Check the plug polarity** against EE05 J3 (pin 1 = +, pin 2 = −) and repin it if reversed |
| 6 | PLA/PETG filament for the housing | — | — | — | — | Printed in-house; see [`../cad/`](../cad/) |
| 7 | **Neodymium disc magnets**, 10 × 2 mm | 12 | not priced | — | any | Fridge mounting only; six per unit. Check the grip with a real print |
| 8 | **Thin double-sided tape**, ~0.2 mm thick and up to 5 mm wide, stretch-release if possible, plus foam tape | — | not priced | — | any | Holds the glass and the battery |

**Estimated total: about $140 plus shipping**, without the magnets and tape.

## Power notes

- **No voltage regulator or charger board** is needed. The XIAO ESP32-S3 Plus module carries the SGM40567-4.2 single-cell charger (from USB-C) and the 3.3 V buck; the EE05 generates the e-paper bias rails and supplies the JST-PH 2.0 battery connector and switch.
- **Charge current is ~100 mA** (~110 mA from the schematic's current-setting resistor; Seeed quotes 100 mA fast / 0.9 mA trickle). It's slow for a 2500 mAh pouch (~25 h from empty) but safe. Top up at the desk or overnight: a 12 h charge at ~100 mA adds ~1200 mAh, several weeks of runtime at 1-minute polling.
- **Do not** connect 5 V or a 2S pack (7.4 V) to the battery header. Use a single 1S Li-ion cell (3.0–4.2 V).
- **Polarity:** EE05 J3 pin 1 = +, pin 2 = −. JST-PH polarity is not universal; check the battery plug and repin the housing if reversed. Don't rely on the board's P-MOSFET (Q3) as a polarity safety net.
- **LiPo pouch vs 18650:** the pouch costs about $15 more per unit and isn't swappable, but it lets the housing have a flat front.

## Where to order (Canada)

Canadian links — Amazon.ca, DigiKey Canada, Canada Robotix and RobotShop Canada. Check live prices, stock and shipping; links are examples, not endorsements. Seeed Studio ships to Canada in USD; watch for duties/customs.

| Item | Order links |
|---|---|
| EE05 board | [Amazon.ca](https://www.amazon.ca/dp/B0GZP18LLC) · [Seeed Studio](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) |
| 7.5" UC8179 panel | [Amazon.ca XIAO 7.5" ePaper Panel](https://www.amazon.ca/dp/B0FCF1X6Y7) (check it is UC8179) · [DigiKey Canada (Seeed 104990861)](https://www.digikey.ca/en/products/detail/seeed-technology-co-ltd/104990861/22109367) · [Seeed Studio](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) |
| USB-C data cable | [Amazon.ca Anker USB-C to USB-C 100W, 1 m, 2-pack](https://www.amazon.ca/dp/B09LCD851Z) (480 Mbps data) |
| USB power adapter | [Amazon.ca Anker 20W USB-C charger](https://www.amazon.ca/dp/B09491172V) |
| LiPo pouch, 2500 mAh | [Adafruit #328](https://www.adafruit.com/product/328) (ships from the US; check that lithium batteries can be sent to Canada) |
| PLA/PETG filament | [Amazon.ca OVERTURE PLA black, 1 kg](https://www.amazon.ca/dp/B07PGY2JP1) |

## Check before ordering
- [ ] Confirm the pouch is a protected 1S cell with a **JST-PH 2.0** plug, and no thicker than about 7.5 mm.
- [ ] The EE05 and the panel are both in stock. Check whether Seeed sells a bundle with this panel for less than the two separately.
- [ ] Check the panel listing still says UC8179. Seeed also sells look-alike 7.5" panels with other controllers.
- [ ] The board alone is listed at $9.90 and the "EE05 kit" at $16.40. Buy the **board**, unless the kit turns out to include something we need.
- [ ] Shipping: lithium batteries have shipping limits, so check that the store delivers them to our address.

## When the parts arrive
- [ ] Run the vendor HelloWorld once (Seeed_GFX2 → EE05 → 7.5" Monochrome) to prove both boards and panels work, before writing any of our own code.
- [ ] Before plugging in the battery, check J3 polarity with a multimeter and compare against the schematic (pin 1 = +, pin 2 = −).
- [ ] Measure the EE05 board's outline, mounting holes, button positions, USB-C and and battery switch positions, plus the pouch and its lead exit, and record them in [`../cad/measurements/`](../cad/measurements/).
- [ ] Measure the charge current/time and battery voltage via BAT_ADC (GPIO1) / ADC_EN (GPIO39) to confirm the ~100 mA figure and ADC scaling.
