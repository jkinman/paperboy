# reporter: kickoff

**Status:** not started · **Kickoff order:** 6 of 7 · **Spec:** [SPEC.md](SPEC.md)

## Purpose
A helper on your computers that pushes local Claude Code and Codex plan limits to the server.

## Depends on
The server's ingest API.

## First deliverable
`paperboy-reporter once`: reads the Claude Code status-line cache and prints the payload it would send.

## Out of scope for v1
Undocumented provider endpoints.

## Decisions to make in the kickoff
- [ ] Which machines will run it?
- [ ] Is a status-line hook acceptable, given that it touches `~/.claude/settings.json`?
- [ ] Windows support?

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
| `src/` | TypeScript CLI and daemon source |
| `test/` | Tests against captured status-line JSON and app-server responses |
| `notes/` | Working notes, captured sample payloads (scrub them first) |

## Log
_Dated notes from the kickoff sessions go here: what was decided, and what's still open._
