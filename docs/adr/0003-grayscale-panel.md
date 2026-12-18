# 0003: Use a grayscale (UC8179, 4-gray) panel for v1

**Status:** accepted (2026-12-18)

**Context:** The display is a plugged-in desk display that mostly shows text and numbers. We compared a 6-color Spectra 6 panel with a 4-gray panel.

**Decision:** Use a 7.5" 800×480 UC8179 4-gray panel.

**Consequences:**
- Partial refresh in about 0.3 s, so a live clock and quick updates are possible.
- Crisp text, and about $25–35 cheaper.
- The firmware has to manage ghosting with a full refresh every N partial updates.
- Color can come later: same resolution, with a new quantiser on the server and a new driver in the firmware.
