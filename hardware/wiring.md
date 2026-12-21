# Wiring

The panel plugs straight into the EE05's 24-pin FPC connector. The only added wiring is the 18650 holder to the EE05's JST-PH 2.0 battery header.

## Battery and charging

- **Connector:** EE05 **J3**, 2-pin **JST-PH 2.0 mm** (A2001WF-02A). **Pin 1 = +, pin 2 = −.** The board side is a header; you need a mating **female JST-PH 2.0** plug on the battery lead.
- **18650 holder:** red (+) lead → pigtail pin 1 (+); black (−) lead → pigtail pin 2 (−). Verify the finished pigtail against the J3 silkscreen/schematic with a meter before plugging it in. If the pigtail's pin order is reversed, release the two metal crimps from the plastic housing with a pin and swap them — don't cut and splice.
- **Battery switch:** SW6. Slide it **ON** to run from the battery; OFF disconnects the cell.
- **Charging:** plug any USB-C 5 V source (phone charger or laptop) into the EE05. The XIAO ESP32-S3 Plus module has an onboard SGM40567-4.2 single-cell 4.2 V CC/CV charger; no external charger or regulator is needed. The red CHG LED on the XIAO module flashes while charging and goes off when full. Charge current is **~100 mA** (about 30 h for a 3000 mAh cell from empty), so top up at the desk or overnight. With the battery connected and switch ON, USB-C runs the device and charges the cell at the same time.
- **External charger (optional):** if a cell is charged in an external 2-bay charger, take it out of the holder first; don't charge it externally while still connected to the EE05.
- **Never connect 5 V or a 2S pack to J3.** J3 takes a single 1S Li-ion cell only (3.6/3.7 V nominal, 4.2 V max; not LiFePO4).
- **Battery mounting:** put the holder in the chin bar below the panel, with the cell removable by hand. Keep the JST lead strain-relieved and routed clear of the FPC ribbon. Leave the USB-C port and battery switch accessible.

## Battery voltage sensing

The EE05 provides a switched 2:1 divider for battery voltage:

| Signal | XIAO pin | GPIO | Notes |
|---|---|---|---|
| BAT_ADC | D0 | GPIO1 | Battery voltage ÷ 2 (10 kΩ / 10 kΩ), ADC1 channel |
| ADC_EN | D12 | GPIO39 | Drive HIGH to enable the divider through its TPS22916 load switch (U9); drive LOW when not sampling |

Sampling procedure: set ADC_EN high, wait ~10 ms to settle, read BAT_ADC (average a few samples), scale by 2 and calibrate against a multimeter, then set ADC_EN low. Leave ADC_EN low in deep sleep so the divider doesn't drain the cell.

## Panel connections

- **FPC:** the contacts face the way the EE05 silkscreen shows. Lift the latch, insert the ribbon fully, then close the latch. The ribbon is the most fragile part of the build, so don't crease it at the bend.

### Panel power

| Signal | XIAO pin | GPIO | Notes |
|---|---|---|---|
| PWR_EN | D6 | GPIO43 | Drives the EE05 TPS22916 load switch (U4) that feeds 3.3 V to the panel (`VCC_3V3`). HIGH = panel powered; turn off between refreshes for battery life |

## Buttons (active low, 10 kΩ pull-ups, from Seeed's EE05 wiki)

| Button | XIAO pin | GPIO | Planned use (decided in the firmware kickoff) |
|---|---|---|---|
| Key1 | D1 | GPIO2 | e.g. next layout |
| Key2 | D2 | GPIO3 | e.g. force full refresh |
| Key3 | D9 | GPIO8 | e.g. hold 10 s for factory reset |

## Panel SPI pins

Panel SPI pins, confirmed from Seeed's own library board config in the firmware kickoff ([research](../research/2026-12-18-firmware-facts.md)): **SCK = GPIO7, MOSI = GPIO9, CS = GPIO44, DC = GPIO10, RST = GPIO38, BUSY = GPIO4**. Note that GPIO43 (PWR_EN) and GPIO44 (CS) are the chip's UART0 TX/RX: the boot ROM prints on UART0, so the firmware console uses USB-Serial-JTAG, and PWR_EN may glitch at each wake (check in bring-up).
