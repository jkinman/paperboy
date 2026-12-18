# web

The paperboy web app: a single Next.js app on Vercel that is the **server** (sources, rendering, the device and ingest APIs, cron), the **dashboard** (devices, layouts, rotations, schedules), and the **device emulator** (`/emulator`).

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

The development server serves the device API. The first frame endpoint is
`GET /api/v1/frame`, authenticated with a bearer token:

```sh
curl -H 'Authorization: Bearer paperboy-dev-token' http://localhost:3000/api/v1/frame
```

On startup the app opens a local SQLite file (`web/.data/paperboy.db`), applies
the migrations and seeds one development device whose token comes from
`PAPERBOY_DEV_TOKEN` (`paperboy-dev-token` by default). The variables it reads
are:

| Variable | Default | Meaning |
|---|---|---|
| `PAPERBOY_DATABASE_URL` / `TURSO_DATABASE_URL` | `file:.data/paperboy.db` | The database URL |
| `TURSO_AUTH_TOKEN` | — | The Turso token, for a remote database |
| `PAPERBOY_DEV_TOKEN` | `paperboy-dev-token` | The seeded development device's token |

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
`ETag`/`304`, buttons, schedules and ingest.
