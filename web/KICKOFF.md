# web: kickoff

**Status:** spec agreed · **Kickoff order:** 3 of 7 · **Spec:** [SPEC.md](SPEC.md)

This part covers the former **server** and **dashboard** parts, merged into one Next.js app during the kickoff.

## Purpose
Collect data, render frames, serve the device and reporter APIs, and host the dashboard and the device emulator.

## Depends on
The protocol (v1 agreed).

## First deliverable
- The pnpm workspace is scaffolded and the app is deployed to Vercel, with secrets from Doppler.
- One "hello" widget renders through Satori → `gray2`.
- The `/emulator` pairs with the server and shows that frame.
- The protocol fixtures are generated from it.

## Out of scope for v1
Email, to-dos (Google Tasks), multiple users, a ghosting overlay in the emulator.

## Decisions made in the kickoff
- [x] Hosting: **Vercel Pro**, since it's already paid for ([ADR 0006](../docs/adr/0006-host-on-vercel.md), superseding 0005). The code stays portable to a Pi.
- [x] Framework: **Next.js App Router**, one app (`web/`) for the server, dashboard and emulator.
- [x] Repo: a pnpm workspace with `web/`, `protocol/` and `reporter/`, on Node 26 LTS.
- [x] Rendering: **Satori** ([ADR 0007](../docs/adr/0007-satori-rendering.md)); widgets are TSX. The dashboard uses shadcn/ui.
- [x] Database: **Turso** (SQLite) with Drizzle; a SQLite file locally.
- [x] Secrets: **Doppler**, synced to Vercel. Device and reporter tokens are stored hashed in the database.
- [x] Dashboard auth: **GitHub sign-in restricted to the owner** (Auth.js).
- [x] Domain: a subdomain of the owner's Cloudflare-managed domain, DNS-only. The domain is not in the repo.
- [x] Freshness: cron every minute for sources; frames rendered on demand and cached by input hash.
- [x] v1 content: calendar (ICS), weather with a precipitation chart, AI gauges (Claude Code via the reporter, OpenRouter).
- [x] Gauge model: allowance, reset, balance, budget, gauge, burn rate and projection; 90-day reading history.
- [x] Grok: research ticket only.
- [x] Agents overview and attention requests: stretch goal, loose spec.
- [x] Deferred: email; to-dos (Google Tasks).
- [x] Emulator: a web page at `/emulator`, not Rust (egui or Tauri). It's much simpler and shares the TypeScript protocol types.

## Kickoff steps
1. ~~Read~~ ✓
2. ~~Grill~~ ✓ (2026-12-18)
3. ~~Record ADRs~~ ✓ (0006, 0007)
4. ~~Update spec~~ ✓ v1 agreed
5. **Prototype:** the first deliverable doubles as the Satori → 4-gray prototype (font crispness).
6. **Ticket** (`/to-tickets`): split the first deliverable into GitHub issues.
7. **Set the status** to `in progress` when the work starts.

## Folders
See [README.md](README.md).

## Log

### 2026-12-18: kickoff (grilling session)
- Started with a Pi as the home server (no Docker). Moved to Cloudflare, so the reporter and alerts work away from home. Then moved to Vercel, which is already paid for. Cloudflare Workers would need its $5/month plan, because the free tier's 10 ms CPU limit can't render frames.
- Merged the server and dashboard into `web/`.
- New glossary terms: allowance, reset, balance, budget, gauge, burn rate, projection, agent session, attention request.
- The user wants usage shown as a "digital gas gauge" of weekly credits draining. That's the core design of the usage widget.
