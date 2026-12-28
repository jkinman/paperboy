# web

The paperboy web app: a single Next.js app on Vercel that is the **server** (sources, rendering, the device and ingest APIs, cron), the **dashboard** (devices, layouts, sources, reporters, settings), and the **device emulator** (`/emulator`).

- Spec: [SPEC.md](SPEC.md)
- Kickoff and decision log: [KICKOFF.md](KICKOFF.md)

## Setup

Run the GitHub OAuth app wizard to create the app and capture its credentials in Doppler and `web/.env`:

```bash
./web/scripts/github-oauth-wizard.sh
```

Environment variable names are documented in [`.env.example`](.env.example).

| Folder | What lives there |
|---|---|
| `app/` | Next.js App Router: route handlers (the device and ingest APIs) and, later, dashboard pages |
| `src/` | The server's modules: rendering, database, device store, API handlers |
| `src/rendering/` | The frame renderer: TSX widgets → Satori → resvg → 4 grays → packed `gray2`/`bw1` |
| `test/` | Vitest tests, the golden frames and the API test harness |
| `public/` | Static assets (icons) |
| `drizzle/` | Generated SQLite migrations (see Database below) |
| `scripts/` | Owner setup wizards (GitHub OAuth app) |
| `notes/` | Working notes and prototypes |

## Frame renderer

`render(layout, widgetData, options) → { png, gray2, bw1 }` composes a layout of TSX widgets on the 800×480 panel, rasterises it with Satori and resvg, quantises it to the panel's 4 grays (threshold for text and UI, ordered dither for charts and images) and packs the `gray2`/`bw1` bodies. It is deterministic given its inputs and the bundled Inter fonts: no network, no clock, no randomness. The bundled fonts and the font decision are in [SPEC.md](SPEC.md#open-questions).

## Golden frames

Rendering is pinned by golden frames checked through the `render` seam in [`test/golden-frame.test.ts`](test/golden-frame.test.ts). Each frame is committed under [`test/golden-frames/`](test/golden-frames/) as:

- `<name>.png` — the quantised frame, for human review in diffs
- `<name>.gray2` / `<name>.bw1` — the packed panel bodies, byte-exact

A mismatch fails with a byte-level diff. When a change is intended, regenerate the goldens deliberately from the repo root:

```sh
pnpm update-goldens   # or: pnpm --filter web update-goldens
```

## Running the app

From the repo root:

```sh
doppler run -- pnpm dev   # with secrets from Doppler
pnpm dev                  # or plain, using the defaults below
```

The development server serves the device API. A device pairs first: it posts
its hardware id and gets a six-character code to show, the owner claims the code
from the dashboard's Devices page (`/devices`), and the device's next post
returns its bearer token. The emulator page (`/emulator`) is a placeholder until
#7.

```sh
# Ask for a pairing code (the device's job).
curl -sS -X POST -H 'Content-Type: application/json' \
  -d '{"hwId":"dev","fw":"0.1.0","panel":"uc8179-800x480"}' \
  http://localhost:3000/api/v1/devices/pair

# Once that code is claimed, the device's next post returns {deviceId, token}
# and it polls its frame with the token:
curl -H 'Authorization: Bearer <token>' http://localhost:3000/api/v1/frame
```

On startup the app opens a local SQLite file (`web/.data/paperboy.db`) and
applies the migrations. The variables it reads are:

| Variable | Default | Meaning |
|---|---|---|
| `PAPERBOY_DATABASE_URL` / `TURSO_DATABASE_URL` | `file:.data/paperboy.db` | The database URL |
| `TURSO_AUTH_TOKEN` | — | The Turso token, for a remote database |

## Dashboard and sign-in

The dashboard (`/dashboard`) and the emulator (`/emulator`) are behind GitHub
sign-in (Auth.js), restricted to the account named in **`OWNER_GITHUB_LOGIN`** —
a comma-separated list, matched case-insensitively. Any other GitHub account is
refused, and any dashboard request without a session is redirected to
`/api/auth/signin`. The root (`/`) is public. `AUTH_SECRET`, `AUTH_GITHUB_ID` and
`AUTH_GITHUB_SECRET` come from the OAuth wizard above.

The Devices page (`/devices`) lists paired devices and pairs a new one: the
owner types the code the device shows, which claims it; the device then appears
once it collects its token on its next poll.

## Sources, the cron and settings

A **source** is a data feed the server collects on a schedule. Each is one
record in [`src/sources/definitions.ts`](src/sources/definitions.ts) — an id, a
refresh interval in milliseconds, the credentials it needs and an optional
schema — while its fetcher is injected (see `SourceFetchers` in
[`src/api/deps.ts`](src/api/deps.ts)). A source with no interval is **push-fed**
and waits for a reporter push instead. Sources are added by the tickets that
build them (weather #20, calendar #21, provider gauges #23).

The **calendar** source (#21) merges every calendar link pasted on the Settings
page (stored in the `calendar_links` table), plus any private ICS URLs in
`PAPERBOY_ICS_URLS` (comma- or newline-separated), into one agenda for today and
the next few days, with all-day and timed events in the Settings timezone. The
calendar widget renders that agenda; no widget ever fetches.

Vercel calls `GET /api/cron/sources` every minute (see `vercel.json`). The route
checks `Authorization: Bearer $CRON_SECRET` before doing any work and **fails
closed**: with no `CRON_SECRET` set it refuses everyone. The tick refreshes each
source whose interval has elapsed, records its last good value (or its failure)
and leaves the rest alone. A new value is a new frame input, so the device's next
poll renders a new frame — no separate staleness flag.

| Screen | What it shows |
|---|---|
| `/sources` | Each source's last fetch, last error, sample data and missing credentials |
| `/settings` | Timezone, units, weather location, weekly budgets and quiet hours (one on/off nightly range) |

Settings are stored in one row and read by both sources (through their fetch
context) and widgets (through the frame's inputs), so a settings save reaches
the device on its next poll.

## Database

The schema is Drizzle over libSQL/SQLite (local file in dev, Turso in
production). Change [`src/db/schema.ts`](src/db/schema.ts), then regenerate the
migrations:

```sh
pnpm db:generate   # or: pnpm --filter web db:generate
```

Migrations are applied automatically when the app starts (and in tests, against
the in-memory database).

## API test harness

The device and ingest APIs are tested in process, without a server or the
network, through [`test/api-harness.ts`](test/api-harness.ts). A test asks for a
harness and then acts as a device against the real route handlers, with its own
in-memory SQLite database, a controllable clock and programmable fake source
fetchers:

```ts
const api = await createApiHarness();
const frame = await api.device().getFrame();   // decodes the body and headers
expect(frame.status).toBe(200);
api.clock.advance(60_000);
await api.close();
```

This is Seam 1 of the spec's [Testing Decisions](SPEC.md#testing-decisions):
status codes, the `X-Paperboy-*` headers, decoded frame lengths and, later,
`ETag`/`304`, buttons, quiet hours and ingest.
