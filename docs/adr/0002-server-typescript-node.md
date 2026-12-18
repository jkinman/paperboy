# 0002: Write the server and dashboard in TypeScript on Node.js

**Status:** accepted (2026-12-18)

**Context:** The server fetches data from many HTTP APIs, renders HTML layouts to images with a headless browser, and backs a web dashboard.

**Decision:** Both the server and the dashboard use TypeScript on Node.js (current LTS).

**Consequences:**
- One language for the server, the dashboard and the shared protocol types.
- Headless rendering has first-class support (Playwright or Puppeteer), and image processing is available through `sharp`.
- The firmware stays C++. The `protocol/` folder is the contract between the two languages, so we keep it as plain docs and fixtures that both sides test against.
