# Architecture

```
┌──────────────┐   cron    ┌───────────────────────────── server ─────────────────────────────┐
│ data sources │ ───────▶  │ fetchers → cache → layout engine → HTML → headless render → dither │
└──────────────┘           │                         ▲                         │               │
                           │                 dashboard API                 frame store         │
                           └─────────────────────────┼─────────────────────────┼───────────────┘
                                                     │                         │ device API
                                              ┌──────┴─────┐            ┌──────▼──────┐
                                              │ dashboard  │            │ ESP32-S3 +  │
                                              │ (web CMS)  │            │ e-ink panel │
                                              └────────────┘            └─────────────┘
```

Key decisions are recorded in [`adr/`](adr/).
