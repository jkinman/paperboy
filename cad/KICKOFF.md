# cad: kickoff

**Status:** parked; picked up after the parts arrive · **Kickoff order:** 8 of 8 (any time after the hardware arrives) · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Design and print the desk stand and enclosure for the EE05 board and the 7.5" panel on our own 3D printer.

## Depends on
The hardware being in hand and measured.

## First deliverable
A fit-test coupon (a panel-pocket corner plus the EE05 mount) that fits the real parts.

## Out of scope for v1
Battery compartments, custom PCBs, injection-moulding design.

## Decisions to make in the kickoff
- [ ] Printer model, bed size and nozzle
- [ ] CAD tool (SolidCraft, CadQuery/build123d, OpenSCAD, or Fusion/Onshape)
- [ ] Form: two-piece, frame plus kickstand, or monolithic wedge
- [ ] Fixed or adjustable tilt, and the angle
- [ ] Material and colour
- [ ] A wall-mount keyhole as well?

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
