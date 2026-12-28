# paperboy: agent notes

A from-scratch e-ink desk display: ESP32-S3 firmware (C++), a TypeScript/Node server, a web dashboard, and a reporter. See README.md for the layout, and docs/specs.md for the per-part specs.

## Rules

No code comments: names and tests explain the code; rules go in specs and ADRs.

## Agent skills

### Issue tracker

Issues are GitHub Issues in jkinman/paperboy, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` (created when first needed) plus `docs/adr/`. See `docs/agents/domain.md`.
