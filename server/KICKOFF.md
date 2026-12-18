# server: kickoff

**Status:** not started · **Kickoff order:** 3 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
Fetch data, render each layout to a panel-ready frame, and serve frames, the dashboard API and the reporter ingest API.

## Depends on
Protocol (frame format and endpoints).

## First deliverable
A server that renders one hard-coded "hello" widget and serves it at `/api/v1/frame`, viewable as PNG in a browser.

## Out of scope for v1
Multiple users, and cloud hosting.

## Decisions to make in the kickoff
- [ ] Rendering: Playwright/Chromium or Satori + resvg? Prototype both.
- [ ] Anthropic Admin API access (needs an organization), or the reporter only?
- [ ] Calendar: an ICS URL or Google OAuth?
- [ ] Monorepo tooling: pnpm workspaces?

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
| `src/` | TypeScript source (layout decided during the kickoff) |
| `test/` | Vitest tests, including golden-frame snapshots |
| `notes/` | Working notes, rendering prototypes, data-source findings |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
