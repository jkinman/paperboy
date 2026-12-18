# 0005: Plain HTTP plus a per-device token on the LAN, with no HTTPS in v1

**Status:** superseded by [ADR 0006](0006-host-on-vercel.md) (2026-12-18)

Devices and the server talk over plain HTTP on the home network, and each request carries a secret token issued at pairing. We chose this over HTTPS with a pinned self-signed certificate, and over a reverse proxy with a real certificate, because:
- The data is the user's own calendar and usage numbers, and it never leaves the LAN.
- TLS on the ESP32 brings certificate pinning, expiry and renewal problems for little benefit at home.

Firmware updates are protected by a SHA-256 check and rollback, not by signing.

**Revisit if** the server is ever reachable from outside the LAN. That means HTTPS on the device and signed firmware updates.
