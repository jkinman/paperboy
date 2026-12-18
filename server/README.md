# server

Runs on the home server. It's the brains of paperboy.

**Responsibilities**
- **Fetchers:** pull data on a schedule and cache it. Planned sources:
  - calendar (Google / CalDAV / iCal)
  - Claude and OpenAI token usage and limits
  - OpenRouter credits
  - weather
- **Renderer:** turns a layout and its widget data into HTML/CSS, captures it with headless Chromium, then dithers and packs it for the panel's palette.
- **Device API:** serves frames and refresh hints to devices (see [`../protocol`](../protocol/)).
- **Storage:** devices, layouts, widget configs, secrets and cached data.
- **Dashboard API:** the backend for [`../dashboard`](../dashboard/).

**Stack:** TypeScript on Node.js LTS ([ADR 0002](../docs/adr/0002-server-typescript-node.md)). Ships as a Docker image for the home server.
