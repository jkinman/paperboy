# 0013: A browser display is a view of an existing Device

**Status:** accepted (2026-12-18). Supersedes the browser-display part of ADR 0011; its emulator decisions stand.

**Context:** ADR 0011 made the browser display its own paired Device: `/display` minted a `display-…` hardware id per browser profile and paired with a code. In use, every new browser, home-screen install or cleared storage created another Device row. The owner wants to open a Device they already have in a browser window and use it as they would on the desk. A browser can't simply act as that Device: a Device has one token (rotating it, as Open emulator does, would lock real hardware out), and the server keeps per-device frame state that the refresh planner diffs against, along with last-seen time, poll interval and force-full.

**Decision:**
- A **Browser display** is a full-screen **view of one existing Device** at `/display/<deviceId>`, opened from that Device's row on the Devices page. Opening it never creates a Device.
- It **mirrors** the Device: it shows the frame the Device should show now, and its Next and Mode keys change the real Device, which follows on its next poll.
- It authenticates with a **view link**, a revocable per-device credential minted by the signed-in owner and stored only as a hash (`device_view_links`). The token travels in the URL fragment, so it survives Add to Home Screen on iPadOS and doesn't depend on the GitHub session.
- Views use a separate, read-only frame path (`/api/v1/view/*`). It renders the Device's current inputs as a full frame and never writes the Device's stored frame, last-seen, poll interval, status or force-full.
- The standalone `/display` pairing flow and the Devices page's Browser display card are retired. Existing `display-…` rows remain ordinary Devices.

**Considered options:**
- **Rotate the Device's token for the browser** (as Open emulator does): rejected, because it locks out real hardware and allows only one client per Device.
- **Several tokens per Device, with the browser polling `GET /frame`:** rejected, because two pollers corrupt the per-device frame and refresh-planning state.
- **Dashboard session only:** rejected, because GitHub OAuth is unreliable inside iPadOS home-screen apps and sessions lapse on a desk display.
- **Keep browser displays as their own Devices:** rejected, because it's what created the duplicate Device rows.

**Consequences:**
- New table `device_view_links` (cascades on Device removal) and two web-internal endpoints. No device protocol or firmware change.
- A view isn't a Device: it doesn't report status or appear online, and real hardware's telemetry and refresh planning are unaffected by it.
- A view link is a bearer capability in a URL. Anyone holding it can see the Device's frame and press Next and Mode until it's revoked from the Devices page.
