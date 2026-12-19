# 0011: Browser displays are paired Devices; emulators are addressable

**Status:** accepted (2026-12-18). Browser-display part superseded by ADR 0013. Superseded in part by ADR 0012: references to a device's rotation and schedule are historical; devices now own an ordered layout list and there are no schedules.

**Context:** We want to use an iPad as a desk display until the e-ink hardware is ready, and to choose or resume a specific emulated Device instead of having one anonymous emulator per tab.

**Decision:**
- A **browser display** is a **Device**, not a mirror of another Device and not a session-authenticated dashboard view. It pairs with a code like firmware, has its own row, rotation, mode, schedule and status, and runs full-screen at the public `/display` route. Its credential lives in the browser profile's `localStorage`, so it survives Auth.js session expiry; there is one browser display per browser profile, with a single-active-tab guard.
- Emulators are addressable **Devices** too: each lives at `/emulator/<hwId>` (its `emu-…` hardware id) and keeps its credential in `localStorage` keyed by that id, so closing/reopening resumes the same Device and different emulators can run in parallel tabs. `/emulator` is a chooser of this browser's emulators behind the owner sign-in. Opening an id not stored in this browser offers to pair the same `hwId` again; once claimed, the server rotates the token for the existing Device without losing its name, rotation or state.
- Both shells share one browser-device core; they differ in storage scope, firmware identity (`display/0.1.0` vs `emulator/0.1.0`), naming and UI.
- Browser displays and emulators are labelled as such on the Devices page, their fake hardware telemetry is hidden, emulator rows link to their emulator, and no database schema change is needed: their firmware and hardware-id prefixes identify them.

**Considered options:**
- **A mirror of an existing Device behind the dashboard session**: rejected — server-side rotation, cycling, schedules and frame state are per Device, Auth.js sessions expire, and the display would need a new session-authenticated frame path.
- **Per-tab `sessionStorage` emulator identity**: rejected — closing a tab orphaned its Device row and made a specific emulator impossible to reopen or share.
- **A new device-kind column**: rejected for now — the firmware and hardware-id prefixes already distinguish browser Devices without a migration.

**Consequences:**
- `/display` is intentionally outside the dashboard gate and authenticates with a device token, like the device API. `/emulator` and `/emulator/<id>` remain behind owner sign-in.
- A browser display's or emulator's local credential is scoped to one browser profile; another browser sees pairing or re-pair rather than the original credential.
- No protocol change: browser displays are ordinary Devices to the server and renderer.
