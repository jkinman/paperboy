# Dashboard spec (preliminary)

Status: draft, 2026-12-18. A web CMS for paperboy, served by the server.

## Stack (to confirm)
- React with Vite and TypeScript, built to static files that Fastify serves.
- TanStack Query against the server's JSON API; zod types shared with the server.
- A drag-and-drop grid for layouts (e.g. `dnd-kit` or `react-grid-layout`).

## Screens

| Screen | What it does |
|---|---|
| **Devices** | Each device's status (online or last seen, Wi‑Fi signal, firmware), a thumbnail of the current frame, the active rotation and current layout, a cycling/pinned toggle, a badge on/off setting, buttons to force a full refresh or rename, and pairing by code |
| **Layout editor** | An 800×480 canvas on a grid. Add, move and resize widgets and edit their settings. **Live preview** shows the actual dithered frame from the server at 1:1 and 2× |
| **Widgets / Sources** | Connect data sources (API keys, ICS URLs), see the last fetch, the last error and a sample of the data |
| **Rotations** | Ordered lists of layouts, with a dwell time per layout (5 minutes by default) |
| **Schedules** | Rules like "weekdays 08–18 → Work rotation; evenings → Home rotation", plus **quiet hours** with a night layout |
| **Reporters** | Create or revoke tokens for laptops running the reporter; see the last push per machine |
| **Settings** | Admin password, timezone, units, backups |

## Principles
- **What you see is what the panel shows:** the preview is the server-rendered frame, never a separate browser mock-up.
- Mobile-friendly, so pairing and tweaks work from a phone.

## Open questions
- [ ] Is a fixed grid enough (e.g. 4×3 cells), or do we need freeform positioning? Lean: a grid. It's faster to build and looks consistent on e-ink.
- [ ] Do we need several user accounts? Lean: no in v1, just one admin.
