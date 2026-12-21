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

## AI usage on the display

The AI usage widget shows how much of each allowance is left, what you've spent, and when each allowance resets. These are real renders at the panel's 800×480 size, with sample numbers.

The arrow on each weekly bar marks how much of the week is left. If the black bar reaches past the arrow, you have budget to spare. If it stops short, you're using it too fast.

![AI usage widget, full screen: Claude and Grok allowances left, and OpenRouter spend and balance](web/test/golden-frames/ai-usage-full.png)

It also works at half width, here beside the OpenRouter models widget, which breaks this week's spend down by model:

![AI usage widget at half width, next to spend per model](web/test/golden-frames/ai-usage-half.png)

The gauge widget puts one allowance or balance up front:

![Gauge widget showing a weekly allowance that is running out too fast](web/test/golden-frames/gauge-week-marker.png)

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
| PLA/PETG filament for the housing | — | — | — | Printed in-house; see [Housing](#housing) |
| Neodymium disc magnets, 10 × 2 mm | 12 | — | — | Optional, for a fridge; six per unit. Not priced |
| Thin double-sided tape (~0.2 mm) and foam tape | — | — | — | Holds the glass and the battery. Not priced |

**Estimated total: ~$140 plus shipping**, without the magnets and tape. No voltage regulator or charger board is needed; the EE05 handles charging and panel power rails. Verify J3 polarity with a meter before connecting the battery.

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

## Housing

A slim 3D-printed case for a desk, a wall or a fridge, 180 × 121 × 18 mm. The glass sits flush in a flat front, and the battery and board sit behind it. Full details: [`cad/SPEC.md`](cad/SPEC.md).

> Status: modelled, not printed yet. The board's size, the port and button positions and the ribbon notch are guesses until the parts are measured.

| Front | Back |
|---|---|
| ![Front of the housing on its stand](cad/notes/paperboy-housing-v4-front.png) | ![Back, with the fold-out stand, keyholes and magnet pockets](cad/notes/paperboy-housing-v4-back.png) |
| **Inside, glass hidden** | **As printed** |
| ![Battery on the left, board on the right](cad/notes/paperboy-housing-v4-inside.png) | ![The case standing on its right end](cad/notes/paperboy-housing-v4-print.png) |

The orange stand is only coloured for the renders; it prints in the same colour as the case.

- **Desk:** the stand folds out from the back and tilts the screen 18°.
- **Wall or fridge:** the stand folds flush. The back has two keyholes and pockets for six 10 × 2 mm magnets.
- **Right side:** three flexible buttons, the battery switch and USB-C for charging.

### Print it

| File | What it is |
|---|---|
| [`paperboy-housing-v4-coupon.stl`](cad/exports/stl/paperboy-housing-v4-coupon.stl) | A 30 mm test slice with the hinge, buttons and ports. **Print this first** |
| [`paperboy-housing-v4-print.stl`](cad/exports/stl/paperboy-housing-v4-print.stl) | The whole housing: the case with its stand already hinged. No other printed parts |
| [`build_unibody.py`](cad/source/build_unibody.py) | Generates every v4 file. Change dimensions here (needs `solidcraft-cli`) |

Print it standing on its right end, as exported, without supports. It needs 179.8 mm of height. Start with PETG, a 0.4 mm nozzle, 0.2 mm layers, 4 walls, 15% infill and an 8–10 mm brim.

### Put it together

Everything goes in from the front, and the glass goes on last. There is no access panel: getting back in means lifting the glass.

1. Slide the board to the right between its rails until the latch clicks.
2. Put the battery in, slide it left and lower it onto the ribs, with foam tape behind it.
3. Check the battery plug's polarity with a meter, then connect it.
4. Hold the glass tilted open and connect its ribbon to the board.
5. Test the display, buttons, charging and battery power.
6. Press the glass down onto thin double-sided tape.

## Decisions so far
- Battery powered: a flat LiPo pouch charged over USB-C by the EE05, desk size (~7.5", 800×480) ([ADR 0008](docs/adr/0008-battery-power.md), [ADR 0014](docs/adr/0014-flat-pouch-battery.md)). The web app is hosted on Vercel ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Everything is written from scratch. No TRMNL or OpenDisplay firmware or cloud.
- TypeScript on Node.js for the web app and reporter; widgets rendered with Satori ([ADR 0007](docs/adr/0007-satori-rendering.md)).
- Panel: 7.5" 800×480 4-gray, UC8179 ([ADR 0003](docs/adr/0003-grayscale-panel.md)).

Shared vocabulary: [GLOSSARY.md](GLOSSARY.md). Preliminary specs for each part: [docs/specs.md](docs/specs.md). Kickoff order and status: [docs/kickoff.md](docs/kickoff.md).

## License
MIT. See [LICENSE](LICENSE).
