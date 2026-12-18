# hardware: kickoff

**Status:** spec agreed; parts to order · **Kickoff order:** 1 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Pick, buy and assemble the physical device: the board, the panel, power and a stand.

## Depends on
Nothing. This part comes first because shipping takes the longest.

## First deliverable
A `bom.md` with exact parts and links, ordered; then `wiring.md` once the parts arrive.

## Out of scope for v1
A custom PCB and battery power (v2 at the earliest).

## Decisions to make in the kickoff
- [x] Is the Seeed 7.5" panel the same glass as the GDEY075T7? Same outline and controller; use Seeed's. Check the controller on arrival.
- [x] Add a physical button? A light sensor? Use the EE05's 3 built-in keys; no light sensor.
- [x] Stand style: a 3D-printed tilted stand.
- [x] Buy a spare panel or board? Yes: two complete units.
- [x] Board (new question): the Seeed EE05, with the ESP32-S3 Plus built in.

## Kickoff steps
1. **Read** the spec, the related ADRs in `../docs/adr/` and the research in `../research/`.
2. **Grill** (`/grill-with-docs`): settle the decisions above, and add new terms to `GLOSSARY.md` as they come up.
3. **Record** any hard-to-reverse decision as an ADR in `../docs/adr/`.
4. **Update** the spec so it reflects the decisions, then mark it "v1 agreed".
5. **Prototype** (`/prototype`) anything still uncertain.
6. **Ticket** (`/to-tickets`): split the first deliverable into GitHub issues.
7. **Set the status** above to `in progress` and update [`../docs/kickoff.md`](../docs/kickoff.md).

## Folders

| Folder | Purpose |
|---|---|
| `datasheets/` | Vendor PDFs and pinouts. Downloaded reference material; never edit these |
| `photos/` | Build photos, and photos of the panel during refresh tests |
| `notes/` | Working notes from the kickoff and buying decisions |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._

### 2026-12-18: kickoff
- Found Seeed's EE04/EE05 boards, which have the XIAO ESP32-S3 Plus built in. That replaces the separate XIAO plus driver board, and brings 3 buttons and USB-C.
- Decided: EE05, the Seeed 7.5" mono panel, two complete units, a 3D-printed stand. Recorded in [ADR 0004](../docs/adr/0004-seeed-ee05-board.md).
- Wrote [bom.md](bom.md) (about $110), [wiring.md](wiring.md), [datasheets/](datasheets/), and the enclosure requirements (now in [`../cad/`](../cad/)).
- Next: order the parts. On arrival, run the vendor HelloWorld and measure the board for the enclosure.
- Still open: the panel SPI pins (firmware kickoff).
- Later: we have a 3D printer, so the stand moved to its own part, [`../cad/`](../cad/).
