# Server spec (preliminary)

Status: draft, 2026-12-18. TypeScript on Node.js LTS ([ADR 0002](../docs/adr/0002-server-typescript-node.md)). Runs in Docker on the home server.

## Goals
- Collect data from many sources on a schedule and survive any one source failing.
- Turn a layout and its widget data into a pixel-perfect 800×480 4-gray frame.
- Serve frames to devices (see [`../protocol/SPEC.md`](../protocol/SPEC.md)) and back the dashboard.

## Proposed stack (to confirm)

| Concern | Choice | Notes |
|---|---|---|
| HTTP | Fastify | Typed routes and schema validation; serves the dashboard's static build |
| DB | SQLite via Drizzle ORM | A single file; easy to back up on a home server |
| Scheduling | `croner` (in-process) | One job per data source |
| Rendering | **Option A:** Playwright + Chromium screenshot. **Option B:** Satori (JSX → SVG) + resvg | A: full CSS, heavier (~400 MB image). B: fast and light, flexbox-only CSS. Lean A for v1 fidelity |
| Image | `sharp` for grayscale; our own dithering to 4 levels and bit packing | Floyd–Steinberg for images; plain thresholding for UI and text |
| Validation | `zod` | Shared types with the dashboard |
| Tests | Vitest, plus golden-frame snapshot tests | |

## Core concepts
- **Source:** a data fetcher with an interval and a schema, e.g. `calendar.ics`, `anthropic.usage`, `openai.usage`, `openrouter.credits`, `claude-code.limits`, `weather`. Each source stores its last good value, a timestamp and its last error.
- **Widget:** a render function `(data, size, theme) → HTML`. Widgets read source data and never fetch themselves.
- **Layout:** a grid of widget instances, each with a position, a size and settings.
- **Rotation:** an ordered list of layouts for a device. Each layout has a dwell time (5 minutes by default, overridable).
- **Cycling / pinned:** per-device state, stored on the server. Cycling advances on the dwell timer; pinned holds. New devices start pinned.
- **Schedule:** rules choosing the active rotation by time or day. A switch starts on the first layout and keeps cycling or pinned as it was.
- **Quiet hours:** a night layout, plus a long `X-Paperboy-Next`; the previous state resumes after.
- **Badge:** a small ↻ or 📌 drawn in a corner of every frame, which can be turned off per device.
- **Frame:** rendered output plus its ETag, kept per device. The server compares it with the device's last frame to choose the refresh mode and the partial window.

## Pipeline
`source jobs → cache (DB)` → on change or tick: `layout → HTML → render → grayscale → dither/quantise → pack gray2/bw1 → diff against previous → store frame and refresh hint`.

## Data sources to research

| Source | Access | Notes |
|---|---|---|
| Calendar | **ICS "secret address" URLs** (Google and iCloud both provide them) | No OAuth. Google Calendar API or CalDAV later if we need more |
| Anthropic API usage and cost | Admin API (organization accounts only) | `/v1/organizations/usage_report/messages` is now legacy; new integrations use `/v1/organizations/analytics/usage`, plus `/v1/organizations/cost_report` |
| OpenAI API usage and cost | Admin key: `/v1/organization/usage/completions`, `/v1/organization/costs` | |
| OpenRouter | API key: key or credits endpoints | Check the current endpoint names |
| Claude Code plan limits | **Pushed by the reporter** (see [`../reporter/SPEC.md`](../reporter/SPEC.md)) | Comes from the Claude Code status-line JSON (`rate_limits.five_hour`, `seven_day`) |
| Codex / ChatGPT plan limits | Pushed by the reporter | From the local `codex app-server` `account/rateLimits/read` |
| Weather | Open-Meteo (no key) | |

## Device API
Implements [`../protocol/SPEC.md`](../protocol/SPEC.md) v1: pairing, `GET /frame`, `POST /button` (`next` / `mode`, answered with the new frame), status, firmware.

## Ingest API (for the reporter)
`POST /api/v1/ingest/:source`, authenticated with a per-reporter token. Several machines can report, and the server adds their numbers together.

## Security
- Secrets (API keys, ICS URLs) are encrypted at rest with a master key from an environment variable.
- Bound to the LAN by default. Dashboard login uses a single admin password (v1).

## Open questions
- [ ] Rendering: Playwright or Satori? Prototype both on one widget and compare text crispness after dithering.
- [ ] Does your Anthropic account have Admin API access (it needs an organization)? If not, API usage would come from the reporter or from logs.
- [ ] Monorepo tooling: pnpm workspaces so the server, dashboard, reporter and protocol types share packages.
