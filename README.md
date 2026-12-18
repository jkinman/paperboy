# paperboy

A desk-sized e-ink smart display, built from scratch. Every few minutes it gets your day's information: calendar, AI token usage across providers, and whatever else you add.

- **Device:** a Seeed EE05 board (ESP32-S3 built in) driving a 7.5" 800×480 4-gray e-ink panel, powered over USB-C.
- **Server:** runs on a home server. It fetches data, renders each screen as an image, and serves it to the device.
- **Dashboard:** a CMS-style web UI for choosing widgets, layouts and schedules for each device.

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
| [`server/`](server/) | Data fetchers, the screen renderer, the device API and storage |
| [`dashboard/`](dashboard/) | The web CMS UI for widgets, layouts and devices |
| [`reporter/`](reporter/) | A helper on your computers that pushes local Claude Code and Codex plan limits to the server |
| [`protocol/`](protocol/) | The device↔server contract (endpoints, frame format), shared by firmware and server |
| [`hardware/`](hardware/) | Parts list, wiring, datasheet links |
| [`cad/`](cad/) | 3D-printed desk stand and enclosure: CAD source, STL/STEP exports, print logs |
| [`docs/`](docs/) | Architecture, setup guides, and decision records (`docs/adr/`) |
| [`research/`](research/) | Dated research notes: hardware options, reference projects, data sources |
| [`tools/`](tools/) | Dev helpers: frame previewer/simulator, flashing scripts, image dithering tests |

## Decisions so far
- Powered over USB (no battery), desk size (~7.5", 800×480), server on a home server.
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- Server and dashboard are written in TypeScript on Node.js.
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
