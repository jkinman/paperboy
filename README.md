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
| [`firmware/`](firmware/) | ESP32-S3 code (C++17, ESP-IDF 6.1): Wi‑Fi, provisioning, frame fetch, panel driver, OTA |
| [`web/`](web/) | One Next.js app on Vercel: the server (sources, rendering, device and ingest APIs), the dashboard, and a browser **device emulator** |
| [`reporter/`](reporter/) | A helper on your computers that pushes local Claude Code and Codex plan limits to the server |
| [`protocol/`](protocol/) | The device↔server contract (endpoints, frame format), shared by firmware and server |
| [`hardware/`](hardware/) | Parts list, wiring, datasheet links |
| [`cad/`](cad/) | 3D-printed desk stand and enclosure: CAD source, STL/STEP exports, print logs |
| [`docs/`](docs/) | Architecture, setup guides, and decision records (`docs/adr/`) |
| [`research/`](research/) | Dated research notes: hardware options, reference projects, data sources |
| [`tools/`](tools/) | Dev helpers: frame previewer/simulator, flashing scripts, image dithering tests |

## Hardware to buy

Two complete units (one bench, one desk). Full details, links and live-price checks: [`hardware/bom.md`](hardware/bom.md) and [`hardware/SPEC.md`](hardware/SPEC.md).

| Item | Qty | Unit ~ | Subtotal ~ | Notes |
|---|---|---|---|---|
| Seeed XIAO ePaper Display Board EE05 (ESP32-S3 Plus built in) | 2 | $9.90 | $19.80 | 24-pin FPC, USB-C, 3 user buttons, JST-PH 2.0 battery header (J3), battery switch |
| Seeed 7.5" Monochrome ePaper Display, 800×480 (UC8179, 4-gray) | 2 | $35.00 | $70.00 | Check the listing still says UC8179 on arrival |
| USB-C **data** cable, 1 m | 2 | ~$6 | ~$12 | Must carry data (not charge-only) for flashing |
| USB power adapter, 5 V ≥ 1 A | 1 | ~$8 | ~$8 | Any USB-C phone charger works; bench unit charges from the computer |
| 18650 Li-ion cell (3.6/3.7 V, 4.2 V max) | 2 | $0 | $0 | Already owned. Standard Li-ion only (not LiFePO4); check length before choosing holders |
| 18650 single-cell holder | 2 | $1–3 | $2–6 | Must fit the measured cell length and mount in the printed stand |
| JST-PH 2.0 2-pin **female** pigtail, 100 mm | 2 | $0.75–2 | $1.50–4 | Mates with EE05 J3 (pin 1 = +, pin 2 = −); skip if the holder already has the plug |
| Optional: external 18650 charger, 2-bay | 0–1 | $15–25 | — | Not required; EE05 USB-C charges at ~100 mA (~30 h from empty). Buy only for spare-cell rotation |
| PLA/PETG filament for the stand | — | — | — | Printed in-house; see [`cad/`](cad/) |

**Estimated total: ~$115 plus shipping** (optional external charger extra). No voltage regulator or charger board is needed; the EE05 handles charging and panel power rails. Verify J3 polarity with a meter before connecting the battery pigtail.

## Decisions so far
- Battery powered: single 18650 charged over USB-C by the EE05, desk size (~7.5", 800×480) ([ADR 0008](docs/adr/0008-battery-power.md)). The web app is hosted on Vercel ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- TypeScript on Node.js for the web app and reporter; widgets rendered with Satori ([ADR 0007](docs/adr/0007-satori-rendering.md)).
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
