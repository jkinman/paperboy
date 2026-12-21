# paperboy

A desk-sized e-ink smart display, built from scratch. Every few minutes it gets your day's information: calendar, AI token usage across providers, and whatever else you add.

- **Device:** a Seeed EE05 board (ESP32-S3 built in) driving a 7.5" 800×480 4-gray e-ink panel, powered by a flat 2500 mAh LiPo battery and recharged over USB-C.
- **Web app:** one Next.js app on Vercel. It fetches data, renders frames, serves devices, and hosts the dashboard and a device emulator.

> Status: the web app (server, dashboard, emulator, browser display) runs on Vercel; the firmware is in progress. See [`research/`](research/) and [`docs/`](docs/).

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
| [`web/`](web/) | One Next.js app on Vercel: the server (sources, rendering, device and ingest APIs), the dashboard, the browser **device emulator** and the full-screen **browser display** |
| [`reporter/`](reporter/) | On hold: a planned helper for data only your computers have. Claude plan limits no longer need it; the server fetches them |
| [`protocol/`](protocol/) | The device↔server contract (endpoints, frame format), shared by firmware and server |
| [`hardware/`](hardware/) | Parts list, wiring, datasheet links |
| [`cad/`](cad/) | 3D-printed housing for a desk, wall or fridge: CAD source, STL/STEP exports, print logs |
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

## Browser devices

Two ways to use paperboy without the hardware: an **emulator**, an ordinary Device exercised behind the dashboard sign-in, and a **browser display**, a full-screen view of one Device you already have ([ADR 0011](docs/adr/0011-browser-displays-and-addressable-emulators.md), [ADR 0013](docs/adr/0013-browser-display-views-an-existing-device.md)):

- **Browser display** (`/display/<deviceId>`): open on an iPad in Safari from **Open in browser** on a Device's row on the Devices page. It runs full-screen landscape, fits the 800×480 panel centered on black, stays awake with Screen Wake Lock (iPadOS 18.4+; Guided Access hides the status bar) and repaints quietly by default. Tap the panel for Next / Mode / Full; Next and Mode change the real Device. The credential travels in the URL fragment as a revocable **view link**, so Add to Home Screen and a lapsed dashboard session both keep working. The bare `/display` lists the view links this browser holds. It never pairs and never creates a Device row.
- **Emulator** (`/emulator`): behind the dashboard sign-in. It keeps one emulator per browser — a stored hardware id and token — pairs with a code on the Devices page, and resumes across reloads. **Reset emulator** forgets it and pairs a fresh one. The Devices page links emulator rows to `/emulator`.

## Hardware to buy

Two complete units (one bench, one desk). Full details, links and live-price checks: [`hardware/bom.md`](hardware/bom.md) and [`hardware/SPEC.md`](hardware/SPEC.md).

| Item | Qty | Unit ~ | Subtotal ~ | Notes |
|---|---|---|---|---|
| Seeed XIAO ePaper Display Board EE05 (ESP32-S3 Plus built in) | 2 | $9.90 | $19.80 | 24-pin FPC, USB-C, 3 user buttons, JST-PH 2.0 battery header (J3), battery switch |
| Seeed 7.5" Monochrome ePaper Display, 800×480 (UC8179, 4-gray) | 2 | $35.00 | $70.00 | Check the listing still says UC8179 on arrival |
| USB-C **data** cable, 1 m | 2 | ~$6 | ~$12 | Must carry data (not charge-only) for flashing |
| USB power adapter, 5 V ≥ 1 A | 1 | ~$8 | ~$8 | Any USB-C phone charger works; bench unit charges from the computer |
| LiPo pouch, 2500 mAh, protected, JST-PH 2.0 plug (60 × 50 × 7.3 mm) | 2 | $14.95 | $29.90 | [Adafruit #328](https://www.adafruit.com/product/328). Check the plug polarity against EE05 J3 (pin 1 = +, pin 2 = −) |
| PLA/PETG filament for the housing | — | — | — | Printed in-house; see [`cad/`](cad/) |

**Estimated total: ~$140 plus shipping**. No voltage regulator or charger board is needed; the EE05 handles charging and panel power rails. Verify J3 polarity with a meter before connecting the battery.

### Where to order (Canada)

Canadian links — Amazon.ca, DigiKey Canada, Canada Robotix and RobotShop Canada. Check live prices, stock and shipping; links are examples, not endorsements. Seeed Studio ships to Canada in USD; watch for duties/customs.

| Item | Order links |
|---|---|
| EE05 board | [Amazon.ca](https://www.amazon.ca/dp/B0GZP18LLC) · [Seeed Studio](https://www.seeedstudio.com/XIAO-ePaper-Display-Board-EE05-p-6755.html) |
| 7.5" UC8179 panel | [Amazon.ca XIAO 7.5" ePaper Panel](https://www.amazon.ca/dp/B0FCF1X6Y7) (check it is UC8179) · [DigiKey Canada (Seeed 104990861)](https://www.digikey.ca/en/products/detail/seeed-technology-co-ltd/104990861/22109367) · [Seeed Studio](https://www.seeedstudio.com/7-5-Monochrome-ePaper-Display-with-800x480-Pixels-p-5788.html) |
| USB-C data cable | [Amazon.ca Anker USB-C to USB-C 100W, 1 m, 2-pack](https://www.amazon.ca/dp/B09LCD851Z) (480 Mbps data) |
| USB power adapter | [Amazon.ca Anker 20W USB-C charger](https://www.amazon.ca/dp/B09491172V) |
| LiPo pouch, 2500 mAh | [Adafruit #328](https://www.adafruit.com/product/328) (ships from the US; check that lithium batteries can be sent to Canada) |
| PLA/PETG filament | [Amazon.ca OVERTURE PLA black, 1 kg](https://www.amazon.ca/dp/B07PGY2JP1) |

## Decisions so far
- Battery powered: a flat LiPo pouch charged over USB-C by the EE05, desk size (~7.5", 800×480) ([ADR 0008](docs/adr/0008-battery-power.md), [ADR 0014](docs/adr/0014-flat-pouch-battery.md)). The web app is hosted on Vercel ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- TypeScript on Node.js for the web app and reporter; widgets rendered with Satori ([ADR 0007](docs/adr/0007-satori-rendering.md)).
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
