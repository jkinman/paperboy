# Bill of materials (v1)

Agreed in the hardware kickoff on 2026-12-18. Prices are from Seeed's datasheets and press coverage (Hackster, late 2025), so **check the live store prices before ordering**.

We buy **two complete units**: one stays on the bench for development, and one goes on the desk.

| # | Part | Qty | Unit ~ | Subtotal ~ | Link | Notes |
|---|---|---|---|---|---|---|
| 1 | Seeed **XIAO ePaper Display Board EE05** (ESP32-S3 Plus built in: 8 MB PSRAM, 16 MB flash) | 2 | $9.90 | $19.80 | [seeedstudio.com](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) | 24-pin FPC, USB-C, 3 user buttons, expansion IO, battery JST (unused) |
| 2 | Seeed **7.5" Monochrome ePaper Display, 800×480** (UC8179, 4-gray) | 2 | $35.00 | $70.00 | [seeedstudio.com](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) | 170.2 × 111.2 mm outline; 163.2 × 97.92 mm active area |
| 3 | USB-C **data** cable, 1 m | 2 | ~$6 | ~$12 | any | Must carry data, not charge only; it's needed for flashing |
| 4 | USB power adapter, 5 V ≥ 1 A | 1 | ~$8 | ~$8 | any | For the desk unit; the bench unit runs from the computer |
| 5 | PLA/PETG filament for the stand | — | — | — | — | Printed in-house; see [`../cad/`](../cad/) |

**Estimated total: about $110 plus shipping.** Items 1–2 are about $90 from Seeed in one order.

## Check before ordering
- [ ] The EE05 and the panel are both in stock. Check whether Seeed sells a bundle with this panel for less than the two separately.
- [ ] Check the panel listing still says UC8179. Seeed also sells look-alike 7.5" panels with other controllers.
- [ ] The board alone is listed at $9.90 and the "EE05 kit" at $16.40. Buy the **board**, unless the kit turns out to include something we need.

## When the parts arrive
- [ ] Run the vendor HelloWorld once (Seeed_GFX2 → EE05 → 7.5" Monochrome) to prove both boards and panels work, before writing any of our own code.
- [ ] Measure the EE05 board's outline, mounting holes and button positions, and record them in [`../cad/measurements/`](../cad/measurements/).
