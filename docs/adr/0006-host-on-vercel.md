# 0006: Host the server on Vercel, with HTTPS everywhere

**Status:** accepted (2026-12-18). Supersedes [ADR 0005](0005-plain-http-on-lan.md).

We host the server as one Next.js app on **Vercel Pro** instead of a home server on the LAN. Several inputs come from outside the home and need a server reachable from anywhere:
- the reporter on a laptop away from home
- agent attention requests

Vercel Pro is already paid for (so it costs $0 extra), allows per-minute cron jobs, and runs Satori natively.

**Considered options:**
- a Raspberry Pi on the LAN: no Docker, and unreachable while away
- a Pi behind Cloudflare Tunnel
- Cloudflare Workers Paid ($5/month): the free tier's 10 ms CPU limit can't render frames

**Consequences:**
- Devices use **HTTPS**, using the ESP32's certificate bundle. The server URL is compiled into the firmware, with an override in the setup portal; mDNS discovery is dropped.
- The data is Turso (SQLite) and the code is plain Next.js, so the server can still run on a Pi or any other Node host.
- Secrets live in Doppler. The dashboard uses GitHub sign-in restricted to the owner.
