# 0001: Render screens on the server, not the device

**Status:** accepted (2026-12-18)

**Context:** The ESP32-S3 has limited memory and no good HTML/font stack. Layouts will change often, and the dashboard needs pixel-exact previews.

**Decision:** The server renders every screen to a panel-ready bitmap. The firmware only fetches and draws.

**Consequences:**
- Layouts and widgets change with no firmware flash.
- The preview in the dashboard is exactly what the panel shows.
- The device can't show anything new when the server is down. It keeps its last image, which e-ink holds with no power.
