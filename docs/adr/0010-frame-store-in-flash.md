# 0010: The last displayed frame lives in a flash ring

**Status:** accepted (2026-12-18)

**Context:** UC8179 partial and fast 1-bit refreshes pick each pixel's waveform from the old/new pair, so the controller needs the previous image (for the window, at least). With wake-run-sleep ([ADR 0009](0009-firmware-wake-run-sleep-on-esp-idf.md)) the controller's RAM is gone (its deep sleep, and PWR_EN cut), PSRAM is lost in ESP32-S3 deep sleep, and RTC memory is 16 KB. Key3's offline full refresh and the offline badge also need what's on screen. See [research](../../research/2026-12-18-firmware-facts.md).

**Decision:**
- A dedicated raw flash partition of about **2 MB** holds a **ring of slots**, the **frame store**. Each slot: header (sequence number, format, ETag, CRC) then the frame (96 KB `gray2` or 48 KB `bw1`). Partial windows are applied to the latest frame and written as a new slot.
- A slot is written only when the panel shows something new. On boot, the newest slot with a valid CRC is the current frame.
- The protocol stays unchanged (rejected: having the server send the old window alongside the new one).
- The panel is powered off (`PWR_EN` low) after every refresh.

**Consequences:**
- About 21 slots in 2 MB; worst case one change a minute is ~70 erases per sector a day, roughly 4 years of flash life. Typical use is far better.
- The partition table is fixed early: two OTA slots, NVS, the frame store, and system-screen assets. Changing it later needs a USB reflash, not OTA.
- After a `gray2` full refresh, the 1-bit "old" image is derived by thresholding the stored frame (levels 0–1 black, 2–3 white). Verify in bring-up that partial refreshes stay clean.
