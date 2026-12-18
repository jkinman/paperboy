# paperboy

A desk-sized e-ink smart display, built from scratch. Every few minutes it gets your day's information: calendar, AI token usage across providers, and whatever else you add.

- **Device:** a Seeed EE05 board (ESP32-S3 built in) driving a 7.5" 800×480 4-gray e-ink panel, powered by a single 18650 cell and recharged over USB-C.
- **Web app:** one Next.js app on Vercel. It fetches data, renders frames, serves devices, and hosts the dashboard and a device emulator.

> Status: early design. Nothing is built yet. See [`research/`](research/) and [`docs/`](docs/).

## How it works

```
data sources ──▶ server (fetch → layout → render → dither) ──▶ PNG/bitmap ──▶ ESP32-S3 ──▶ e-ink
                     ▲
                     └── dashboard (web CMS: widgets, layouts, devices)
```

The device stays simple: it connects to Wi‑Fi, asks the server for its current frame, draws it, then waits. All layout work happens on the server, written in HTML/CSS.

## Repository layout

| Folder | What lives there |
|---|---|
| [`firmware/`](firmware/) | ESP32-S3 code (C++, PlatformIO): Wi‑Fi, provisioning, frame fetch, panel driver, OTA |
| [`web/`](web/) | One Next.js app on Vercel: the server (sources, rendering, device and ingest APIs), the dashboard, and a browser **device emulator** |
| [`reporter/`](reporter/) | A helper on your computers that pushes local Claude Code and Codex plan limits to the server |
| [`protocol/`](protocol/) | The device↔server contract (endpoints, frame format), shared by firmware and server |
| [`hardware/`](hardware/) | Parts list, wiring, datasheet links |
| [`cad/`](cad/) | 3D-printed desk stand and enclosure: CAD source, STL/STEP exports, print logs |
| [`docs/`](docs/) | Architecture, setup guides, and decision records (`docs/adr/`) |
| [`research/`](research/) | Dated research notes: hardware options, reference projects, data sources |
| [`tools/`](tools/) | Dev helpers: frame previewer/simulator, flashing scripts, image dithering tests |

## Local development

Requires Node 26 LTS and pnpm. From the repo root:

```sh
pnpm install   # install every workspace package
pnpm test      # Vitest across protocol, web and reporter
pnpm typecheck # tsc --noEmit
```

The frame renderer in [`web/src/rendering/`](web/src/rendering/) is pinned by
**golden frames** (a PNG plus the packed `gray2`/`bw1` bytes). A mismatch fails
with a byte-level diff; regenerate them deliberately with `pnpm update-goldens`.

The [`protocol/`](protocol/) package is the device↔server contract: zod schemas
for every request and response body, the `X-Paperboy-*` header names, and the
`gray2`/`bw1` frame codecs. Both the server and the emulator import it by name
(`import { packGray2 } from 'protocol'`), so they can't drift.

## Decisions so far
- Battery powered: single 18650 charged over USB-C by the EE05, desk size (~7.5", 800×480) ([ADR 0008](docs/adr/0008-battery-power.md)). The web app is hosted on Vercel ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- TypeScript on Node.js for the web app and reporter; widgets rendered with Satori ([ADR 0007](docs/adr/0007-satori-rendering.md)).
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
