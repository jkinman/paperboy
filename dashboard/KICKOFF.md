# dashboard: kickoff

**Status:** not started · **Kickoff order:** 5 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
The web CMS: devices, the layout editor with a live frame preview, data sources, schedules and reporters.

## Depends on
The server's JSON API.

## First deliverable
A Devices page that lists paired devices and shows each one's current frame.

## Out of scope for v1
Public sharing and multi-tenant use.

## Decisions to make in the kickoff
- [ ] A fixed grid (e.g. 4×3) or freeform layout?
- [ ] Single admin or multiple users?
- [ ] Which component library, if any?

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
| `src/` | React + Vite + TypeScript source |
| `public/` | Static assets |
| `notes/` | Working notes, wireframes |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
