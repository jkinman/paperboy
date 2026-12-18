# protocol: kickoff

**Status:** spec agreed · **Kickoff order:** 2 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Define exactly how the device and server talk, so the firmware and server can be built and tested separately.

## Depends on
Hardware (which panel refresh modes exist).

## First deliverable
A frozen v1 of `SPEC.md`, plus fixtures: one `gray2` frame, one `bw1` frame, one partial window.

## Out of scope for v1
Cloud or remote access from outside the home network.

## Decisions to make in the kickoff
- [x] Polling or push? Polling every 60 s; a button press returns the new frame directly.
- [x] Should the device draw the clock itself? No clock at all.
- [x] HTTP on the LAN, or HTTPS? Originally plain HTTP on the LAN (ADR 0005); **changed to HTTPS to a hosted server** in the server kickoff ([ADR 0006](../docs/adr/0006-host-on-vercel.md)).
- [x] Signed OTA images? No; SHA-256 check plus rollback.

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

### 2026-12-18: kickoff (grilling session)
- Decided:
  - about 1 minute freshness; no clock; polling every 60 s with ETag
  - mDNS discovery with a typed fallback; pairing by a 6-character code on the panel
  - raw gray2/bw1 frames, gzipped
  - a mixed refresh policy: full on layout changes, then every 5 partials or 30 minutes; partial for small changes
  - quiet hours; health reports every 15 minutes, with a device shown offline after 3 missed polls
- Buttons: Key1 = next layout; Key2 = cycling ↔ pinned; Key3 short = full refresh; Key3 held 10 s = factory reset.
- New glossary terms (`GLOSSARY.md`): device, frame, refresh, pairing, layout, rotation, cycling, pinned, widget, source, reporter.
- Spec v1 agreed. Next: create the fixtures, then `/to-tickets`.

### 2026-12-18: changed by the server kickoff
- The server moved to Vercel: HTTPS, a server URL compiled into the firmware with a portal override, and no mDNS discovery.
