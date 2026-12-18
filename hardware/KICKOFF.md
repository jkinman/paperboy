# hardware: kickoff

**Status:** not started · **Kickoff order:** 1 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Pick, buy and assemble the physical device: the board, the panel, power and a stand.

## Depends on
Nothing. This part comes first because shipping takes the longest.

## First deliverable
A `bom.md` with exact parts and links, ordered; then `wiring.md` once the parts arrive.

## Out of scope for v1
A custom PCB and battery power (v2 at the earliest).

## Decisions to make in the kickoff
- [ ] Is the Seeed 7.5" panel the same glass as the GDEY075T7?
- [ ] Add a physical button? A light sensor?
- [ ] Stand style: a tilted desk stand or a picture frame?
- [ ] Buy a spare panel or board for development?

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
| `enclosure/` | Stand and enclosure CAD source plus STL/STEP exports |
| `photos/` | Build photos, and photos of the panel during refresh tests |
| `notes/` | Working notes from the kickoff and buying decisions |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
