# firmware: kickoff

**Status:** not started · **Kickoff order:** 4 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
The C++ code on the ESP32-S3: Wi‑Fi, provisioning, fetching frames, the panel driver, the refresh policy and OTA.

## Depends on
Hardware (in hand), protocol (frozen v1), and the server (a test frame to fetch).

## First deliverable
Milestone 1: a test pattern on the panel in full, fast and partial modes, with measured timings.

## Out of scope for v1
Battery and deep-sleep optimisation.

## Decisions to make in the kickoff
- [ ] Arduino core on IDF, or pure ESP-IDF?
- [ ] Captive-portal or BLE (Improv) provisioning?
- [ ] Does the device draw the clock?
- [ ] Publish browser flashing with ESP Web Tools?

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
| `src/` | Application source |
| `include/` | Headers |
| `lib/` | Our own libraries, e.g. `uc8179` (the panel driver) |
| `test/` | PlatformIO native tests for pure logic |
| `notes/` | Working notes, refresh timing measurements |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
