# Web app spec (v1): server, dashboard and emulator

Status: **v1 agreed** in the server kickoff, 2026-12-18 (see [KICKOFF.md](KICKOFF.md)). Terms are as defined in [`../GLOSSARY.md`](../GLOSSARY.md). Decisions:
- [ADR 0002](../docs/adr/0002-server-typescript-node.md): TypeScript on Node
- [ADR 0006](../docs/adr/0006-host-on-vercel.md): hosted on Vercel with HTTPS
- [ADR 0007](../docs/adr/0007-satori-rendering.md): widgets rendered with Satori
- [ADR 0011](../docs/adr/0011-browser-displays-and-addressable-emulators.md): browser displays are paired Devices; emulators are addressable (browser-display part superseded by ADR 0013)
- [ADR 0012](../docs/adr/0012-devices-own-layouts-no-rotations-or-schedules.md): devices own their layouts; rotations and schedules are retired
- [ADR 0013](../docs/adr/0013-browser-display-views-an-existing-device.md): a browser display is a view of an existing Device

One Next.js app does all the server-side work:
- collects data from sources
- renders frames
- serves the device and reporter APIs
- hosts the dashboard and the device emulator

## Stack

| Concern | Choice |
|---|---|
| Runtime | Node 26 LTS. pnpm workspace with `web/`, `protocol/` (shared types and fixtures) and `reporter/` |
| Framework | **Next.js (App Router)**: dashboard pages, route handlers for the device and ingest APIs, cron routes |
| Hosting | **Vercel Pro** at a subdomain of the user's domain. DNS stays on Cloudflare, DNS-only (not proxied). The domain is kept out of the repo and lives in env config. Fallback: `next start` on a Pi or other Node host |
| Database | **Turso** (libSQL/SQLite) through **Drizzle**. Locally, a SQLite file. Previews use a separate dev database |
| Secrets | **Doppler**, synced into Vercel; `doppler run -- pnpm dev` locally. Holds the DB URL, GitHub OAuth app, and source credentials (OpenRouter key, ICS URLs, …) |
| Auth | **Auth.js, GitHub sign-in restricted to the owner's account** for the dashboard and emulator. Devices and reporters use bearer tokens issued by the server and stored **hashed** |
| Rendering | **Satori** (`next/og`): TSX → SVG → PNG (resvg) → grayscale → quantise to 4 grays (threshold for UI and text, dither for charts and images) → pack `gray2`/`bw1` |
| Dashboard UI | React + **shadcn/ui** + Tailwind |
| Validation | `zod`, with types shared through `protocol/` |
| Tests | Vitest, plus **golden-frame** snapshot tests per widget |

## Core concepts
- **Source:** a fetcher with an interval and a zod schema. It stores its last good value, a timestamp and its last error. Reporter-fed sources receive pushes instead of fetching.
- **Widget:** a TSX component `(data, size) → JSX`. It reads source data and never fetches. It renders within Satori's CSS subset: flexbox, no grid, SVG for charts.
- **Layout:** a grid of widget instances (position, size, settings). The grid is **4 × 3 cells of 200 × 160 px**, filling the 800 × 480 panel exactly; a widget snaps to whole cells and no two instances overlap.
- **Device layouts:** each device owns an ordered list of layouts. Each has a dwell time (5 minutes by default, overridable per layout). The next-layout button steps through the list and wraps around at the end.
- **Cycling / pinned:** per-device state, stored on the server. Cycling moves through the device's ordered layouts on a timer; pinned stays on one layout until the button is pressed. New devices start pinned.
- **Quiet hours:** a night layout that overlays the device without changing its layouts, current layout or mode, plus a long `X-Paperboy-Next`. No attention requests are shown. Buttons still work, and the previous layout and mode resume afterwards.
- **Badge:** ↻ or 📌 in a corner of every frame, which can be turned off per device.
- **Frame:** cached per device and keyed by a hash of its inputs (layout, widget data, badge, attention state). The server picks `full`, `fast` or `partial` by diffing against the device's last frame ([protocol](../protocol/SPEC.md#refresh-policy)).

## Pipeline
- **Cron, every minute** (Vercel Pro allows this): refresh each source that is due, then mark affected frames stale.
- **Device poll:** if the frame is stale, render it and cache it, otherwise return `304`. Rendering happens on demand, never on a timer.
- **Reporter push or attention request:** mark affected frames stale. The next poll (≤ 60 s) picks up the change.
- **Readings history:** gauge readings are stored at most once every 5 minutes per allowance, and pruned after **90 days**.

## v1 sources and widgets

| Widget | Source(s) | Notes |
|---|---|---|
| **Calendar** | ICS private URLs (Doppler) | Agenda for today and the next few days; merges several calendars |
| **Weather + precipitation** | Open-Meteo (no key) | Coarse location set in the dashboard. One Weather widget with per-instance choices for the location, condition icon, condition text, current temperature, today's high and low, and a **24-hour precipitation-chance chart** (bars or line, 0–100%) |
| **AI gauges** ("gas gauge") | Claude plan usage (server probe, below); OpenRouter balance (`GET /api/v1/credits`) | See below |
| Badge / attention banner | internal | Drawn by the frame compositor, not by widgets |

### Gauges
- Every usage source maps onto **allowances** (which reset) and **balances** (which don't). A balance with a weekly **budget** behaves like an allowance that resets on Monday; without one, it's measured against the last top-up.
- **Gauge** = remaining (never used). Show **burn rate** and a **projection**, for example "empty Thu 14:00 · reset Fri 09:00". Switch to a warning style when the projection lands before the reset.
- The main gauge is each provider's **weekly** allowance. Shorter windows (Claude's 5-hour limit) appear as a smaller secondary gauge. A small sparkline shows this week's drain.
- Adding a provider means adding one source module; no widget changes.
- **Claude plan usage** is fetched by the server, with nothing running on the owner's computers. Anthropic has no public API for plan limits, and a `claude setup-token` token lacks the scope the `/api/oauth/usage` endpoint needs. Instead, every 5 minutes the server sends a 1-token Haiku request with that token (Doppler: `CLAUDE_CODE_OAUTH_TOKEN`, valid a year) and reads the account's usage from the undocumented `anthropic-ratelimit-unified-{5h,7d}-{utilization,reset}` response headers. The usage is account-wide, so it covers every machine, the web and the phone. A `429` still carries the headers and reads as 100%.

### Research and stretch
- **Grok (research ticket):** check Grok Build's open-source CLI for usage or limit data and for hooks. If either exists, the reporter feeds a Grok gauge and agent sessions; otherwise there's no Grok in v1. If the xAI API is used with prepaid credit, add a balance through the xAI Management API (management key).
- **Agents overview (stretch, loose spec):** the reporter sends Claude Code hook events. The server tracks **agent sessions** (machine, project folder, state: working / waiting for you / idle). A permission or idle prompt raises an **attention request**: a banner on every layout (including pinned ones, but not in quiet hours) until the session resumes. An "office overview" layout lists every session.

### Deferred
Email (new-mail count) and to-dos (Google Tasks: needs an OAuth app set to "In production" to avoid 7-day token expiry).

## APIs
- **Device API:** implements [`../protocol/SPEC.md`](../protocol/SPEC.md) v1.
- **Ingest API:** `POST /api/v1/ingest/:source` with a reporter token. No shipped source uses it yet (Claude usage moved to a server probe, and the Reporters screen was removed with it); it stays for the stretch agent-session events. Pushes from several machines are combined per source; agent-session events go to `/api/v1/ingest/agent-events`.
- **Dashboard API:** server actions and route handlers behind Auth.js.

## View links

A **view link** lets a browser read one existing Device's current frame and press its Next/Mode keys without being that Device ([ADR 0013](../docs/adr/0013-browser-display-views-an-existing-device.md)). The signed-in owner mints one per Device; the token travels in the `/display/<deviceId>` URL fragment, so it survives Add to Home Screen and outlasts the dashboard session. It is a web-internal API, not part of the device protocol.

**Schema — `device_view_links`** (`web/src/db/schema.ts`)

| Column | Type | Notes |
|---|---|---|
| `id` | text, pk | `view_…` |
| `device_id` | text, FK → `devices.id` | `ON DELETE CASCADE` |
| `token_hash` | text, unique | hex SHA-256; the token itself is never stored |
| `created_at` | integer (ms) | |
| `last_used_at` | integer (ms), nullable | set when a view polls |

**Endpoints** (`web/src/api/view.ts`; both take `Authorization: Bearer <view token>` and answer `401` for a missing, unknown or revoked token, or a removed Device):

- `GET /api/v1/view/frame` — renders the Device's current inputs as a full `gray2` frame with the same headers as a device poll (`X-Paperboy-Format`, `X-Paperboy-Refresh: full`, `X-Paperboy-Next`) and an `ETag` from `frameEtag(inputs)`; a matching `If-None-Match` is a bare `304` with no rendering. It records the link's `last_used_at`.
- `POST /api/v1/view/button` with `{"key":"next"}` or `{"key":"mode"}` — applies `pressNextLayout` / `toggleDeviceMode` to the Device (the same functions `POST /api/v1/button` uses) and returns its new frame as above.

Neither endpoint calls `frameFor`, `storeFrame`, `recordFrameSent`, `recordDevicePoll`, `recordDeviceStatus` or `clearForceFull`: a view never touches the Device's stored frame, last-seen, poll interval, status or force-full, which the refresh planner diffs against. A view is not a Device — it reports no status and never appears online. View tokens are accepted only by these two endpoints; Device tokens not at all.

## Dashboard screens

| Screen | What it does |
|---|---|
| **Devices** | Status (online / last seen, RSSI, firmware), current frame thumbnail, the device's ordered layouts and current layout, cycling/pinned toggle, badge on/off, force full refresh, rename, **pair by code**. Legacy browser displays (`display-…` rows) and emulators carry their kind label and hide fake hardware telemetry; emulator rows have an **Open emulator** action that pre-authorizes `/emulator/<hwId>` to resume the existing Device without a pairing code. Every row has an **Open in browser** action that mints a view link and opens `/display/<deviceId>#k=<token>` (ADR 0013); each row that has view links lists them with their created and last-used times and a **Revoke** each |
| **Layout editor** | An 800×480 canvas on the **4 × 3 grid** (cells of 200 × 160 px); add, move and resize widgets and edit their settings. Placements snap to whole cells and can't overlap. **Live preview = the real server-rendered frame**, fitted to the width by default and at 1:1 or 2× on demand |
| **Sources** | Each source's status: last fetch, last error, sample data. Credentials live in Doppler; the page shows which are missing. A Claude card gives the three setup steps (`claude setup-token`, Doppler, pick Claude as a gauge's source) |
| **Settings** | Timezone, units, weather location, weekly budgets, and **quiet hours** with a night layout |

Mobile-friendly, so pairing and tweaks work from a phone.

## Browser display (`/display`)

A **Browser display** is a full-screen browser **view of one existing Device**, opened from its row on the Devices page ([ADR 0013](../docs/adr/0013-browser-display-views-an-existing-device.md)). It never creates a Device and never pairs: the signed-in owner mints a **view link** and opens `/display/<deviceId>#k=<token>`.
- **`/display`:** a public list, outside the dashboard session, of the view links this browser holds — one entry per `paperboy.view.token.<deviceId>` in `localStorage`, each linking to `/display/<deviceId>`. With none it says to open a Device from the Devices page. It mints no hardware id and posts to no pairing endpoint.
- **`/display/<deviceId>`:** the view shell. It resolves the token from the `#k=` fragment (kept in the URL so Add to Home Screen captures it) or, on a reload without it, the per-Device `localStorage` entry, then polls the read-only view API (see **View links**) and renders the Device's current frame at 800×480, fitted 5:3, centered and letterboxed on black. Its manifest (`/view.webmanifest`) deliberately has no `start_url`, so a home-screen launch keeps the token fragment. A second tab on the same Device shows "already open in another tab" with **Use this tab** takeover.
- **Awake and asleep:** Screen Wake Lock keeps the panel on while active (iPadOS 18.4+). When the server sends a long quiet-hours `X-Paperboy-Next`, the lock is released so the iPad can auto-lock; on return to view it reacquires the lock and polls immediately. Guided Access is the documented fallback for hiding the status bar.
- **Refresh look:** quiet by default — new frames redraw without the e-ink flashes. An **E-ink flash** toggle in the key strip (persisted locally, off by default) plays the emulator's refresh animation.
- **Keys:** tapping the panel reveals an auto-hiding strip with **Next** (Key1), **Mode** (Key2), **Full** (Key3 short press) and the E-ink flash toggle. Next and Mode change the real Device, which follows on its next poll; Full re-fetches the current frame locally. There is no factory reset: a view is not a Device.
- **Server state:** a view is not a Device — it reports no status and never appears online — and the read-only view API leaves the Device's stored frame, last-seen, poll interval, status and force-full untouched. A `401` means the link was revoked or the Device removed, so the view clears its token and shows where to open it again. Offline backoff and the offline badge come from the shared view core.

## Device emulator (`/emulator`)
A browser Device for working without hardware, behind the dashboard sign-in. It uses only the public protocol and shares the browser-device core with the browser display.
- **Addressable:** each emulator lives at `/emulator/<hwId>` (its `emu-…` hardware id) and keeps its token, device id and ETag in `localStorage` keyed by that id, so closing or reopening resumes the same Device and different ids run in parallel tabs. `/emulator` is a chooser of this browser's saved emulators — dashboard Device name, hwId and paired/unpaired state — plus **New emulator**. The Devices page's **Open emulator** action pre-authorizes the same hwId briefly and opens `/emulator/<hwId>?resume=1`, so even a browser with no saved record resumes the existing Device directly (collecting a fresh token with no pairing code; name, layouts and state stay intact). Opening an unstored id directly still offers to pair that same hwId again. Each id has the same single-active-tab guard with **Use this tab** as the browser display.
- **Behaves like firmware:** pairs with a code, polls on `X-Paperboy-Next`, and sends status reports.
- **Shows real frames:** decodes `gray2` and `bw1` at 800×480 in panel-like grays, with pixel zoom (Fit by default, then 1× and 2×).
- **Simulates refreshes:**
  - `full`: a ~3 s black/white flash animation
  - `fast`: about 1.5 s
  - `partial`: only the window changes
  - It enforces the "full after 5 non-full refreshes" rule.
- **Buttons:** Key1, Key2 and Key3 on screen and on keyboard keys 1/2/3. Holding Key3 does a factory reset.
- **Debugging:**
  - an offline toggle, to exercise backoff and the offline badge
  - a request log
  - refresh counters
- **Later:** a ghosting overlay after partial refreshes.

## First deliverable
The workspace is scaffolded and the app is deployed. One "hello" widget renders through the full pipeline. The emulator pairs with the server and displays the frame. The protocol fixtures are generated from it.

## Open questions
- [x] Satori font choice and hinting for crisp 4-gray text (settled in the first deliverable, #3): **Inter**, static Regular (400) and SemiBold (600), bundled in `web/src/rendering/fonts/`. Satori and resvg do no hinting, so crispness comes from thresholding the anti-aliased render to the panel's 4 grays (Inter's uniform strokes and large x-height survive it). Changing the bundled font changes the golden frames.
- [x] Exact layout grid size: **4 × 3 cells of 200 × 160 px** (the panel divides evenly; 1 × 1, 2 × 1 and 2 × 2 spans cover the v1 widgets). Settled in ticket #18.
