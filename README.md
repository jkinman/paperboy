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

### Where to order

Check live prices and stock; links are examples, not endorsements.

| Item | Order links |
|---|---|
| EE05 board | [Seeed Studio](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) · [Amazon listing](https://www.amazon.com/dp/B0GZP18LLC) (third-party seller, compare price) · [OpenELAB](https://openelab.com/products/seeed-studio-xiao-epaper-board-ee05) |
| 7.5" UC8179 panel | [Seeed Studio](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) · [Adafruit #6396](https://www.adafruit.com/product/6396) (bare display, same UC8179 chipset; check FPC adapter) |
| USB-C data cable | [Anker USB-C to USB-C 2-pack, 1 m](https://www.amazon.com/dp/B088NMR44C) |
| USB power adapter | [Anker 20W USB-C charger](https://www.amazon.com/dp/B09491172V) |
| 18650 cells (spares) | [Samsung 35E protected button-top, 18650BatteryStore](https://www.18650batterystore.com/products/samsung-35e-protected) — measure your owned cells first |
| 18650 holder | [SparkFun wired holder](https://www.sparkfun.com/products/12899) · [SparkFun PTH holder](https://www.sparkfun.com/battery-holder-18650-pth.html) · [BerryBase holder with JST-PH 2.0 lead](https://www.berrybase.de/en/battery-holder-for-1x-18650-with-connection-cable-and-jst-ph-2.0-connector) · [Amazon 2-pack with bare leads](https://www.amazon.com/dp/B092TGQ7PB) |
| JST-PH 2.0 female pigtail | [Adafruit #261](https://www.adafruit.com/product/261) · [Amazon JST-PH 2.0 connector kit](https://www.amazon.com/dp/B0F9PD2LPW) |
| Optional 2-bay charger | [XTAR VC2SL](https://www.amazon.com/dp/B09WRDVS34) |
| PLA/PETG filament | [Creality Hyper PLA black, 1 kg](https://www.amazon.com/dp/B0C4PGN3NY) · [OVERTURE PLA black, 1 kg](https://www.amazon.com/dp/B07PGY2JP1) |

## Decisions so far
- Battery powered: single 18650 charged over USB-C by the EE05, desk size (~7.5", 800×480) ([ADR 0008](docs/adr/0008-battery-power.md)). The web app is hosted on Vercel ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- TypeScript on Node.js for the web app and reporter; widgets rendered with Satori ([ADR 0007](docs/adr/0007-satori-rendering.md)).
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
