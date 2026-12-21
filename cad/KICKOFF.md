# cad: kickoff

**Status:** first model done; dimensions wait for the parts · **Kickoff order:** 7 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Design and print the desk stand and enclosure for the EE05 board and the 7.5" panel on our own 3D printer.

## Depends on
The hardware being in hand and measured.

## First deliverable
A fit-test coupon (a panel-pocket corner plus the EE05 mount) that fits the real parts.

## Out of scope for v1
Custom PCBs, injection-moulding design.

## Decisions to make in the kickoff
- [ ] Printer model, bed size and nozzle
- [x] CAD tool: SolidCraft
- [x] Form: a flat-backed case with a fold-out stand
- [x] Tilt: fixed at 18°
- [ ] Material and colour
- [x] A wall-mount keyhole as well? Yes, two, plus fridge magnets

## Kickoff steps
1. **Measure** the real panel, FPC and EE05 → `measurements/`.
2. **Grill** (`/grill-with-docs`): settle the decisions above.
3. **Record** the CAD tool choice as an ADR in `../docs/adr/`.
4. **Update** [SPEC.md](SPEC.md) with the measured parameters, and mark it "v1 agreed".
5. **Prototype:** print the fit-test coupon and tune the clearances.
6. **Ticket** (`/to-tickets`): front frame, back shell, button caps, final print.
7. **Set the status** above and in [`../docs/kickoff.md`](../docs/kickoff.md).

## Folders
See [README.md](README.md).

## Log
_Dated notes from the kickoff sessions go here._

### 2026-12-18: created
Split out of `hardware/enclosure/`. We have a 3D printer. Parked until the parts arrive.

### 2026-12-20: housing v2
- The unit should also hang on a wall or a fridge, so the back has to be flat. The 18650 moved from the stand's base into a chin bar below the panel.
- Modelled v2 in SolidCraft with a fold-out stand, keyholes, magnet pockets, EE05 standoffs and a battery lead path. What it still lacks is listed in [SPEC.md](SPEC.md).
- Still open: every EE05 dimension, the holder, and the printer's bed size.

### 2026-12-20: housing v3, print in place
- Modelled a one-STL version: the case prints standing on its right end with the stand already hinged, and a snap cap closes the left end. No supports in the slicer.
- Checked on the mesh only: watertight, no layer starts in mid-air, bridges of 20 mm or less, and the stand turns from 0 to 30.45° without touching.
- Next: print the coupon, then choose between v2 and v3.

### 2026-12-21: housing v4, flat front
- Chose glass flush with the front, with its blank border showing, and a flat pouch battery instead of the 18650. The chin bar is gone.
- The battery, board and ribbon now go in from the front and the glass closes the case, so v3's end cap and window props are gone too. v4 replaces v3, whose files are in the git history.
- Checked on the mesh only: watertight, no layer starts in mid-air, the stand turns from 0 to 30.45° without touching, and the battery, board and glass all have a clear way in.
- Next: print the coupon.
