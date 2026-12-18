# firmware

Code that runs on the ESP32-S3.

**Planned stack:** C++, PlatformIO, ESP-IDF or the Arduino core (to be decided), and a panel driver for the chosen e-ink controller (e.g. UC8179).

**Responsibilities**
- Wi‑Fi connection and first-time provisioning (captive portal or BLE)
- Device identity, by MAC address or a generated device ID
- Fetching the current frame from the server (see [`../protocol`](../protocol/)) and drawing it
- Choosing between full and partial refresh, and keeping the panel healthy
- Over-the-air (OTA) firmware updates
- Status reporting: uptime, RSSI, firmware version

Suggested layout once code exists: `src/`, `include/`, `lib/` (panel driver), `test/`, `platformio.ini`.
