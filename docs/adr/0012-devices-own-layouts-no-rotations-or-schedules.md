# 0012: Devices own their layouts; retire rotations and schedules

**Status:** accepted (2026-12-18)

Amended (2026-12-18): cycling uses one dwell per device; per-layout dwell overrides and Show now were removed (#144).

**Context:** The v1 dashboard modelled playback as a separate **rotation** (an ordered list of layouts) selected by a **schedule** (a weekly time window), with each device pointing at an active rotation. Ticket #114 moved the ordered layout list and per-layout dwells onto the device itself (`device_layouts`), preserving each device's layouts through a one-time migration. Quiet hours had already moved to the Settings screen and overlay the device without changing its state. Keeping the old rotation and schedule concepts alongside device-owned layouts left two competing models, two extra dashboard screens, and dead tables in the schema.

**Decision:**
- A **Device** owns its ordered list of layouts and their dwell overrides. That list is the only layout order; the next-layout button steps through it and wraps.
- **Cycling**, **pinned**, and **quiet hours** remain per-device server state, as described in the web and protocol specs. Quiet hours is the only time-based window and lives on Settings; there are no schedule rules or rotation selection.
- Remove the **Rotations** and **Schedules** dashboard screens, their navigation and overview links, their server actions and modules, and the legacy `rotations`, `rotation_layouts`, and `schedules` tables plus the `devices.rotation_id` column. A migration drops them while preserving the existing devices, layouts, device layout lists, and quiet hours rows.
- This supersedes the rotation and schedule parts of earlier specs and ADR 0011's references to a device's rotation and schedule. Browser displays and emulators remain ordinary Devices; they now share the same device-owned layout list.

**Considered options:**
- **Keep rotations as named reusable playlists:** rejected — devices already own their layouts and can duplicate a layout list on the Devices card; a second ordering concept adds no capability.
- **Keep schedules selecting a layout list by time:** rejected — quiet hours covers the night window, and time-of-day layout switching is not part of the product model.

**Consequences:**
- The dashboard has no `/rotations` or `/schedules` routes, and the schema and code have no rotation or schedule domain concept.
- Existing device rows, layout rows, device layout lists (from the post-#114 schema), and quiet hours rows survive the migration; legacy rotation and schedule rows are discarded.
- `GLOSSARY.md` drops Rotation and Schedule and describes Layout as the device's ordered list; the protocol and web specs describe device-owned layouts, cycling, pinned, and quiet hours.
