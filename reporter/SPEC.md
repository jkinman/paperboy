# Reporter spec (preliminary)

Status: draft, 2026-12-18. **On hold (2026-12-19):** Claude plan limits are now fetched by the server (see `web/SPEC.md` → Gauges), so the reporter is no longer needed for them. A TypeScript/Node CLI and daemon that runs on each machine where you use AI coding tools.

## Why it exists
Plan limits for subscriptions (the Claude Code 5-hour and weekly windows, Codex/ChatGPT limits) are only available on the machine running those tools. The server can't fetch them, so the reporter pushes them.

## Sources

| Data | How | Notes |
|---|---|---|
| Claude Code plan limits | **Status-line hook:** Claude Code pipes JSON on stdin that includes `rate_limits.five_hour` / `seven_day` (`used_percentage`, `resets_at`). Our hook writes it to a cache file, and the reporter forwards it | The approach used by dcgrigsby/limits. Check the field names against the current Claude Code docs. It only updates while Claude Code is running |
| Claude Code token counts | Parse `~/.claude/projects/**/*.jsonl`, de-duplicated by message and request id | The approach used by emaspa/trmnl-claude |
| Codex / ChatGPT plan limits | Start `codex app-server` and call `account/rateLimits/read` over JSON-RPC on stdio | The approach used by dcgrigsby/limits |

| Agent sessions *(stretch)* | Claude Code **hooks**: SessionStart, Stop, and Notification (`permission_prompt`, `idle_prompt`), sent to `/api/v1/ingest/agent-events` | Drives the agents overview and attention requests. See [`../web/SPEC.md`](../web/SPEC.md#research-and-stretch) |
| Grok *(research)* | Inspect Grok Build's open-source CLI for usage/limit data and hooks | Decides whether Grok gets a gauge |

Undocumented endpoints (OAuth usage URLs, scraping rate-limit headers) are **out of scope** for v1: they're fragile and may break the providers' terms.

## Behaviour
- `paperboy-reporter install` adds the status-line hook. It must **merge** into the existing Claude Code status-line config, not overwrite it, and back up `~/.claude/settings.json` first. It also installs a launchd agent (macOS) or systemd user unit (Linux).
- Collects every 5 minutes and whenever the hook cache changes, and pushes only when the data changes.
- `POST /api/v1/ingest/<source>` to the hosted server over HTTPS, with a reporter token (so it works away from home). Failed pushes are queued and retried.

## Open questions
- [ ] Do you want the reporter on more than one machine (work and personal)? The server already adds numbers together per source.
- [ ] Windows support? Lean: no in v1.
