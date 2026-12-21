# 0014: Power v1 from a flat LiPo pouch instead of an 18650

**Status:** accepted (2026-12-21). Replaces the choice of cell in [ADR 0008](0008-battery-power.md); the rest of 0008 stands.

**Context:** An 18650 is about 18 mm thick, and about 20 mm in a holder. In an 18 mm deep housing it needed a chin bar sticking out 13 mm below the screen. We want a flat front with the glass flush in it.

**Decision:**
- Power each unit from a **protected 2500 mAh LiPo pouch** with a JST-PH 2.0 plug (Adafruit #328, 60 × 50 × 7.3 mm, 50 g), behind the panel.
- Charge it as before, through the EE05's USB-C port at ~100 mA.

**Consequences:**
- **Housing:** no chin bar. The front is one flat face and the case stays 18 mm deep.
- **Cost:** about $15 per unit. The holders and pigtails drop out of the bill of materials.
- **Battery life:** less capacity than a 3000–3500 mAh 18650. Estimated 3–5 weeks at 60 s polling, still to be measured. A full charge takes about 25 h.
- **Swapping:** the battery isn't swappable by hand. Replacing it means lifting the taped-in glass.
- **Polarity:** the plug's polarity must be checked against J3 (pin 1 = +) before it is connected.
- The owned 18650s stay usable on the bench.
