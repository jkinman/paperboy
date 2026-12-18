# Kickoff tracker

We kick off one part at a time, in this order. Each part has a `KICKOFF.md` with its purpose, dependencies, first deliverable, the decisions to make, and the same seven-step process.

| # | Part | Why this order | Kickoff | Spec | Status |
|---|---|---|---|---|---|
| 1 | Hardware | Parts take longest to arrive | [KICKOFF](../hardware/KICKOFF.md) | [SPEC](../hardware/SPEC.md) | spec agreed; ordering |
| 2 | Protocol | The contract the firmware and server both build against | [KICKOFF](../protocol/KICKOFF.md) | [SPEC](../protocol/SPEC.md) | spec agreed |
| 3 | Server | Can be built and tested before the hardware arrives | [KICKOFF](../server/KICKOFF.md) | [SPEC](../server/SPEC.md) | not started |
| 4 | Firmware | Needs the parts in hand and a server to fetch from | [KICKOFF](../firmware/KICKOFF.md) | [SPEC](../firmware/SPEC.md) | not started |
| 5 | Dashboard | Builds on the server API | [KICKOFF](../dashboard/KICKOFF.md) | [SPEC](../dashboard/SPEC.md) | not started |
| 6 | Reporter | Builds on the server ingest API | [KICKOFF](../reporter/KICKOFF.md) | [SPEC](../reporter/SPEC.md) | not started |
| 7 | Tools | Added as each part needs them | [KICKOFF](../tools/KICKOFF.md) | — | not started |
| 8 | CAD | Needs the real parts to measure; can run any time after they arrive | [KICKOFF](../cad/KICKOFF.md) | [SPEC](../cad/SPEC.md) | parked |

Status values: `not started` → `in kickoff` → `spec agreed` → `in progress` → `v1 done`.
