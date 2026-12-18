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
| `src/` | Next.js app source (layout decided when the workspace is scaffolded) |
| `src/rendering/` | The frame renderer: TSX widgets → Satori → resvg → 4 grays → packed `gray2`/`bw1` |
| `test/` | Vitest tests and golden frames |
| `public/` | Static assets (icons) |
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
