# paperboy

**A calm e-ink display for your desk that shows your day, and how much AI you have left this week.**

<p align="center">
  <img src="docs/images/paperboy-desk.jpg" alt="paperboy on its fold-out stand on a desk, showing AI usage" height="360">
  <img src="docs/images/paperboy-fridge.jpg" alt="paperboy held to a fridge by its magnets, showing a shopping list in portrait" height="360">
</p>

<sub>Concept mock-ups. The scenes are AI-generated; the screens are paperboy's own renders, and the housing is sized to the real 180 × 121 × 18 mm case. Portrait screens like the shopping list are on the roadmap.</sub>

paperboy is a 7.5" paper-like screen that updates itself every minute or so. It shows your calendar, the weather, your to-do list, and your Claude, Grok and OpenRouter usage in one quiet place. There's no glow and no notifications, and it's designed to run for weeks on a charge.

![A paperboy screen with today's calendar, AI usage and the weather](web/test/golden-frames/showcase-desk.png)

<sub>Every screen on this page is rendered by paperboy's own code, with sample data.</sub>

## Why paperboy

- **Know your AI budget at a glance.** See how much of each weekly allowance is left, and whether you're on pace to last the week.
- **Easy on the eyes.** E-ink looks like paper, reads well in daylight and doesn't light up the room at night.
- **Built to sip power.** It wakes, checks for a new screen, and goes back to sleep, aiming for weeks per charge. Charge it over USB-C.
- **Stand it, hang it, or stick it on the fridge.** The slim printed case has a fold-out stand, wall keyholes and magnet pockets.
- **Yours, end to end.** Open source and built from scratch. The server runs on your own Vercel account, with your keys in your own secrets store, and nothing goes through a third-party paperboy service.

## What it shows

Arrange widgets on the screen from a web dashboard. Most work at full screen, half screen or smaller.

### AI usage

Claude's weekly and 5-hour limits, Grok's weekly limit, and OpenRouter spend and balance, all on one screen.

![AI usage widget](web/test/golden-frames/ai-usage-full.png)

**The arrow shows how much of the week is left.** If the black bar reaches past the arrow, you have budget to spare. If it stops short, you're using it too fast, and you'll know days before you hit the limit.

### Spend by model

Where this week's OpenRouter money went, model by model, with a trend line for each.

![OpenRouter spend by model](web/test/golden-frames/openrouter-models-busy.png)

### One gauge, big

One allowance or balance, readable from across the room.

![A single weekly gauge](web/test/golden-frames/gauge-week-marker.png)

### Calendar

Today's events on a timeline, what's next, and the days ahead, merged from as many calendars as you like.

![Calendar widget](web/test/golden-frames/calendar-busy.png)

### Weather

Current conditions, today's high and low, and the chance of rain over the next 24 hours.

![Weather widget](web/test/golden-frames/weather-rainy.png)

### Document summary

Point it at a Google Doc or Sheet and it lists what still needs doing, grouped and tagged.

![Document summary widget](web/test/golden-frames/showcase-document.png)

## No hardware yet? Use an iPad

Any device paperboy knows about can also be shown full screen in a browser. Open the link on an old iPad in Safari, add it to the home screen, and it becomes a paperboy screen that stays awake and repaints quietly. Tap the screen to switch layouts.

## The hardware

A Seeed EE05 board (ESP32-S3) drives a 7.5" 800×480 grayscale e-ink panel, powered by a flat 2500 mAh battery. The parts cost about $65 a unit before shipping, plus the printed case.

| Front | Back |
|---|---|
| ![Front of the housing](cad/notes/paperboy-housing-v4-front.png) | ![Back, with the fold-out stand, keyholes and magnet pockets](cad/notes/paperboy-housing-v4-back.png) |

The case is 180 × 121 × 18 mm, with the glass flush in a flat front. It prints as one piece with the stand already hinged, and needs no supports.

- [Parts list, prices and where to buy](hardware/bom.md)
- [Wiring](hardware/wiring.md)
- [The case: print files, settings and assembly](cad/SPEC.md)

## How it works

```
your calendars, weather, AI providers
            │
            ▼
   paperboy server (Vercel) ── draws each screen as an image
            │                      ▲
            ▼                      └── web dashboard: widgets, layouts, devices
   paperboy display ── wakes, downloads only what changed, sleeps
```

All the layout work happens on the server, so the display stays simple, and you can change what it shows without touching the device.

## Status

paperboy is a personal project, built in the open.

| Part | Status |
|---|---|
| Server, dashboard and widgets | Running |
| Browser display and emulator | Running |
| Device firmware | In progress |
| Printed case | Designed, not printed yet |

## For developers

paperboy is TypeScript (Next.js on Vercel) and C++ (ESP-IDF). You need Node 26 and pnpm:

```sh
pnpm install
pnpm test        # every package
pnpm typecheck
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the house rules and the branch and pull request flow.

Screens are pinned by golden frames in [`web/test/golden-frames/`](web/test/golden-frames/); regenerate them on purpose with `pnpm update-goldens`.

| Folder | What's in it |
|---|---|
| [`web/`](web/) | Server, dashboard, emulator and browser display |
| [`firmware/`](firmware/) | ESP32-S3 firmware |
| [`protocol/`](protocol/) | The contract between the device and the server |
| [`hardware/`](hardware/) | Parts, wiring and datasheets |
| [`cad/`](cad/) | The 3D-printed case |
| [`docs/`](docs/) | Specs and decision records |

Start with [docs/specs.md](docs/specs.md) for how the parts fit together, and [GLOSSARY.md](GLOSSARY.md) for the words we use.

## License

MIT. See [LICENSE](LICENSE).
