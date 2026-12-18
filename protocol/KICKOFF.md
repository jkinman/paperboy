# protocol: kickoff

**Status:** not started · **Kickoff order:** 2 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Define exactly how the device and server talk, so the firmware and server can be built and tested separately.

## Depends on
Hardware (which panel refresh modes exist).

## First deliverable
A frozen v1 of `SPEC.md`, plus fixtures: one `gray2` frame, one `bw1` frame, one partial window.

## Out of scope for v1
Cloud or remote access from outside the home network.

## Decisions to make in the kickoff
- [ ] Polling or push (SSE / long-poll)?
- [ ] Should the device draw the clock itself?
- [ ] HTTP on the LAN, or HTTPS?
- [ ] Signed OTA images?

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
| `fixtures/` | Example frames (`.bin`) and JSON payloads that both the firmware and server tests use |
| `notes/` | Working notes from the kickoff |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
