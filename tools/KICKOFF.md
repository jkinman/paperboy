# tools: kickoff

**Status:** not started · **Kickoff order:** 6 of 7 · **Spec:** _(no spec yet; write one in the kickoff)_

## Note from the server kickoff
The **device emulator** is part of the web app (`/emulator`), not this folder; see [`../web/SPEC.md`](../web/SPEC.md#device-emulator-emulator). The tools here cover what's left: frame previewing from files, the dither lab, and flash scripts.

## Purpose
Developer helpers: a frame previewer, a dithering lab, flashing scripts and a fake device.

## Depends on
The protocol fixtures and server.

## First deliverable
`frame-preview` can open a `gray2` fixture file and show it in the browser.

## Out of scope for v1
Anything we don't need yet.

## Decisions to make in the kickoff
- [ ] Which tools do we need before the hardware arrives?
- [ ] Should a fake device (a Node script that speaks the protocol) live here or in the server tests?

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
| `frame-preview/` | Shows a frame file or server frame at panel size and palette |
| `dither-lab/` | Compares dithering and threshold settings on sample layouts |
| `flash/` | Wrappers for PlatformIO upload and monitor |
| `notes/` | Working notes |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
