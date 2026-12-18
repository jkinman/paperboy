# Architecture

```
 data sources                      web/  (Next.js on Vercel)                         devices
┌──────────────┐  cron 1/min  ┌──────────────────────────────────────────────┐  HTTPS poll 60 s ┌───────────────┐
│ ICS calendars│ ───────────▶ │ sources → Turso (SQLite)                      │ ◀─────────────── │ EE05 + 7.5"   │
│ Open-Meteo   │              │   → layout → TSX widgets → Satori → 4-gray    │ ───────────────▶ │ e-ink panel   │
│ OpenRouter   │              │   → pack gray2/bw1 → diff → frame cache        │  frame + hints   └───────────────┘
└──────────────┘              │                                              │                  ┌───────────────┐
┌──────────────┐  HTTPS push  │ ingest API      device API      dashboard     │ ◀──────────────▶ │ /emulator     │
│ reporter     │ ───────────▶ │ (tokens)        (protocol v1)   (GitHub auth) │                  │ (browser)     │
│ (your Macs)  │              └──────────────────────────────────────────────┘                  └───────────────┘
└──────────────┘                         secrets: Doppler → Vercel env
```

Key decisions are recorded in [`adr/`](adr/): 0001 server-side rendering, 0004 EE05 board, 0006 Vercel and HTTPS, 0007 Satori.
