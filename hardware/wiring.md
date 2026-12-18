# Wiring

There is **no wiring** in v1: the panel's 24-pin FPC ribbon plugs straight into the EE05's FPC connector.

- **FPC:** the contacts face the way the EE05 silkscreen shows. Lift the latch, insert the ribbon fully, then close the latch. The ribbon is the most fragile part of the build, so don't crease it at the bend.
- **Power:** USB-C, 5 V. Leave the battery JST unconnected and the battery slide switch off.
- **Buttons** (active low, 10 kΩ pull-ups, from Seeed's EE05 wiki):

| Button | XIAO pin | GPIO | Planned use (decided in the firmware kickoff) |
|---|---|---|---|
| Key1 | D1 | GPIO2 | e.g. next layout |
| Key2 | D2 | GPIO3 | e.g. force full refresh |
| Key3 | D9 | GPIO8 | e.g. hold 10 s for factory reset |

- **Panel SPI pins** (CS, DC, RST, BUSY, SCK, MOSI): not on the wiki. Get them from the EE05 schematic (`XIAO_ePaper_Display_Board_Ex05_V1.0.pdf`, linked from the wiki) or from Seeed_GFX2's board definition **during the firmware kickoff**, and record them here.
