# 0007: Render widgets with Satori, not a headless browser

**Status:** accepted (2026-12-18)

Widgets are TSX components rendered by **Satori** (TSX → SVG → PNG), then quantised to the panel's 4 grays. We rejected headless Chromium as overkill: it's heavy on a Pi, a separate paid product on Cloudflare, and slow to cold-start on serverless.

**Consequences:**
- Every widget is written within Satori's CSS subset: flexbox only, no CSS grid, and a limited set of selectors.
- Charts are inline SVG, e.g. built with `d3-shape`.
- Ordinary React component libraries can't be used inside widgets. They're fine in the dashboard (shadcn/ui).
- Moving to a browser renderer later would mean revisiting every widget. That's why this is recorded.
