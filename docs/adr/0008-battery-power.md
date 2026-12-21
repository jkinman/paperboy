# 0008: Power v1 from a single 18650, charged over USB-C by the EE05

**Status:** accepted (2026-12-18). The choice of an 18650 was replaced by a flat pouch in [ADR 0014](0014-flat-pouch-battery.md); the charging, switch, sensing and firmware parts still apply.

**Context:** Hardware v1 was originally specified as USB-powered only. The same day, we reconsidered giving the desk unit a battery so it works without a cable. The EE05 already has a battery connector, a battery switch and an onboard single-cell charger; the user has 18650 cells on hand. The target stays ~1-minute polling with weeks of battery life.

**Decision:**
- Power from a **single 18650 Li-ion cell** (3.6/3.7 V nominal, 4.2 V max; standard Li-ion, not LiFePO4; protected preferred) in a single-cell holder, wired to the EE05 **J3 2-pin JST-PH 2.0** header (pin 1 = +, pin 2 = −).
- Add **no voltage regulator and no charger board**. The XIAO ESP32-S3 Plus module has an SGM40567-4.2 single-cell charger from USB-C and a 3.3 V buck; the EE05 generates the e-paper bias rails. Charge through the EE05's USB-C port.
- Accept the **~100 mA** charge current (~30 h from empty for a 3000 mAh cell). Top up at the desk or overnight. An external 18650 charger is optional and stays out of the base BOM.
- Keep the **60 s default polling**; weeks of life must come from firmware deep sleep between polls, not from hardware.
- Read battery voltage through the EE05's 2:1 divider: **BAT_ADC = GPIO1**, divider gated by **ADC_EN = GPIO39**.

**Consequences:**
- **BOM:** add 2 holders and 2 female JST-PH 2.0 pigtails (~$5–10 total); cells $0 (already owned); keep the USB-C power adapter for charging. Total goes from ~$110 to ~$115 plus shipping.
- **CAD:** add an 18650 holder bay in the housing (first in the base of the stand; moved to a chin bar below the panel on 2026-12-20 so the back is flat), make the battery slide switch and USB-C reachable, keep the cell swappable by hand, and strain-relieve the battery lead clear of the FPC ribbon.
- **Firmware:** needs a power module — deep sleep between polls, wake on timer and keys (GPIO2/3/8 are RTC-capable), panel power-down (`PWR_EN` = GPIO43), ADC sampling with `ADC_EN` off when idle, and a low-voltage cutoff (~3.0–3.2 V) for unprotected cells.
- **Protocol:** `/status` currently has no battery field; add one when the firmware reports battery state. `X-Paperboy-Next` and quiet hours already let the server stretch intervals.
- **USB presence** is not routed to a GPIO, so firmware can't distinguish charging from battery operation; charging must not change the wake policy.
- **Trade-off vs a LiPo pouch:** an 18650 is bulkier and heavier (~18 × 65–70 mm, ~48 g) and charges slowly in-device, but the cells are already owned and swappable. If the bay doesn't fit, a protected 2500 mAh LiPo pouch with JST-PH 2.0 is the drop-in fallback.
- **Charge current** comes from the XIAO schematic (charge-current resistor set for ~110 mA; Seeed's wiki quotes 100 mA fast). Confirm on the real board when it arrives.
