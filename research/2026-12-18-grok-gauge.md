# Can Grok get a gauge? (research, 2026-12-18)

Ticket: #27. Parent: #1 (Web v1 spec). Context: [`web/SPEC.md`](../web/SPEC.md) §"Research and stretch", [`reporter/SPEC.md`](../reporter/SPEC.md), [`GLOSSARY.md`](../GLOSSARY.md).

The question, as the ticket puts it: does Grok Build's open-source CLI expose **usage or limit data** and **hooks**, and is there an xAI **balance API**? If so, v1 gets a Grok gauge and/or agent sessions; otherwise there is no Grok in v1.

## Verdict

| Question | Answer | Key source |
|---|---|---|
| Supported **usage** data from the CLI? | **Yes** — session cost, tokens and context, but only session-scoped | Status line JSON; external OpenTelemetry; `grok usage` |
| Supported **limit / allowance** data (remaining weekly pool + reset)? | **No** — no documented programmatic source | Status line omits a "rate-limit summary"; OTEL never exports subscription tier or limits; `/usage` shows the allowance only in the TUI |
| Supported **balance API**? | **Yes** — prepaid credit balance | xAI Management API, `GET /v1/billing/teams/{team_id}/prepaid/balance` |
| Supported **hooks**? | **Yes** — lifecycle hooks, `command` or `http`, Claude Code config compatible | Grok Build hooks docs |

**Recommendation for v1: a Grok *balance* gauge (prepaid credit) and Grok agent sessions via hooks — not a weekly *allowance* gauge.** The balance path is the same shape as OpenRouter and is fully supported; the subscription's weekly pool has no supported source, and the spec already puts scraped/undocumented usage endpoints out of scope.

## 1. What Grok Build is

Grok Build (`grok`) is xAI's (now branded SpaceXAI) terminal coding agent — the xAI equivalent of Claude Code / Codex. Its CLI/TUI and agent runtime are **open source** (Apache-2.0) at [`github.com/xai-org/grok-build`](https://github.com/xai-org/grok-build), "synced periodically from the SpaceXAI monorepo". It installs with `curl -fsSL https://x.ai/cli/install.sh | bash`, and access is included with the paid X Subscription / SuperGrok tiers ([intro news post](https://x.ai/news/grok-build-cli), [repo README](https://github.com/xai-org/grok-build)).

It is directly analogous to Claude Code in every way the reporter cares about: a TUI, a headless mode (`grok -p`), ACP over stdio, hooks, a status line, and local session logs. That makes it a realistic reporter target — the question is only what data it exposes.

## 2. Usage and limits

### 2a. The allowance exists, but has no supported programmatic source

Grok's paid plans give **one shared weekly usage pool** that refreshes weekly and is shared across Grok Build, Grok Bot and the Grok apps. The reset date and time are shown under **Usage** at [`grok.com/dashboard/usage`](https://grok.com/dashboard/usage), and xAI **does not publish a numeric quota** ([usage and limits help page](https://grok.com/help/models-and-usage/usage-limits), [docs mirror](https://docs.grok.com/build/agents-window/help/models-and-usage/usage-limits)). That is exactly the shape of data our **allowance** gauge wants — remaining + reset — but none of the documented surfaces expose it to a program:

- **Status line JSON** ([`25-status-line.md`](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/25-status-line.md)): Grok pipes a JSON payload to a configured script on stdin (the same mechanism we use for Claude Code). It carries `cost.total_cost_usd`, `cost.total_duration_ms`, `context_window.*` (context size, context tokens, session input/output tokens, `used_percentage`) and `model.*`. It does **not** carry an allowance. The docs say it outright: "Nothing outside the table below is sent. A ported script that reads … **a rate-limit summary** … will find them absent: each is either a feature Grok does not have or a number it cannot source honestly."
- **External OpenTelemetry** ([`24-monitoring-usage.md`](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/24-monitoring-usage.md)): an opt-in, content-free OTEL stream with metric `grok_code.token.usage` (tokens by `type` and `model`) and event `grok_code.api_request` (input/output/reasoning/cache-read tokens). It is usage only: "There is no `cost.usage` metric: join `grok_code.token.usage` with your own price sheet", and the "Never exported" list includes **subscription tier**.
- **`/usage` (alias `/cost`)** ([`04-slash-commands.md`](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/04-slash-commands.md)): opens a modal showing "the account allowance plus that session's context and token totals". So the CLI *does* know the allowance — but it is TUI-only, and no flag, headless output, hook or ACP message exposes it.
- **`grok usage <session-id> [turn]`**: prints persisted per-turn token and cost totals for a **local session** ([`17-sessions.md`](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/17-sessions.md)). Again usage, not allowance.

So the data the CLI needs for our weekly gauge exists internally, but the only documented ways to read it are a TUI modal and the web dashboard. Reading `grok.com/dashboard/usage` programmatically would be scraping, which the spec puts out of scope. **No supported limit/allowance source.**

### 2b. Usage is available (but has no baseline to gauge against)

There *is* supported usage data: session cost (`cost.total_cost_usd`), cumulative token counts (status line and OTEL), and per-turn totals (`grok usage`). A reporter could forward those the way it forwards Claude Code token counts. But a gauge needs a **denominator**, and for the subscription pool there is none we can read and xAI publishes no number. So usage-only data can drive a burn-rate sparkline at best, not a "left like a gas tank" gauge. (Deducting usage against a *user-set* weekly budget is technically possible, but `cost.total_cost_usd` is per-session, absent until the session "carries a price", and for included subscription usage the pool is compute-weighted rather than token-weighted — too fragile to be the real thing.)

## 3. Balance API — yes

The **xAI Management API** exposes prepaid credit, and the spec already anticipated it ("add a balance through the xAI Management API (management key)"):

- `GET https://management-api.x.ai/v1/billing/teams/{team_id}/prepaid/balance` — "List the prepaid credit balance and balance changes of a team" ([Management API: Billing management](https://docs.x.ai/developers/rest-api-reference/management/billing)).
- Auth: a **management key** — separate from the inference API key — from Grok Console → Settings → Management Keys ([Using the Management API](https://docs.x.ai/developers/management-api-guide)); base URL `https://management-api.x.ai`, i.e. *not* `api.x.ai`.
- Response: `total.val` is the current balance in **USD cents**, plus a `changes[]` array whose `changeOrigin` is `PURCHASE` / `SPEND` / `REFUND` / `MANUAL` / `AUTO_PURCHASE`. `SPEND` entries give the audit trail a "last top-up" or burn-rate calculation can use.
- Related, same key: `POST /v1/billing/teams/{team_id}/usage` returns cost/token time series, and `GET …/postpaid/invoice/preview` gives spend to date.

Caveats worth noting in the follow-up ticket: the endpoint is **team-scoped** (`{team_id}`, and the account needs Management Keys read permission), and it covers **API/prepaid credit**, not the subscription's weekly pool. This maps exactly onto the spec's **balance** concept — no reset, measured against a weekly budget if set, else the last top-up — which is the same model OpenRouter uses.

## 4. Hooks — yes

Grok Build has a full, documented hook system ([Terminal UI hooks](https://docs.x.ai/build/features/hooks)):

- **Config**: JSON in `~/.grok/hooks/*.json` (personal) or `<project>/.grok/hooks/*.json` (project). It also **reads Claude Code's `.claude/settings.json` hooks** and the desktop app's `.cursor/hooks.json`, so our Claude hook shape largely carries over.
- **Types**: `{ "type": "command", "command": "…" }` or `{ "type": "http", "url": "…" }` — an HTTP hook **POSTs the event to a URL**, so a Grok hook can push to `/api/v1/ingest/agent-events` directly, without a local forwarding step.
- **Events**: `SessionStart`/`SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`/`PostToolUseFailure`, `PermissionDenied`, `Stop`/`StopFailure`, `Notification`, `SubagentStart`/`SubagentStop`, `PreCompact`/`PostCompact`.
- **Contract**: the event arrives as JSON on stdin with `hookEventName`, `sessionId`, `cwd`, `workspaceRoot`, and for tool events `toolName`/`toolInput`; the process also gets `GROK_HOOK_EVENT`, `GROK_HOOK_NAME`, `GROK_SESSION_ID`, `GROK_WORKSPACE_ROOT` in its environment.

That is enough to drive the spec's **agent sessions** (working / waiting for you / idle) and **attention requests**: `SessionStart` + `PostToolUse` map to *working*, `Notification` / a denied permission to *waiting for you*, and `Stop` + no background work to *idle*. The one open gap versus Claude Code is that Grok's "needs input" signal is a hook event (`Notification`, `PermissionDenied`) rather than a dedicated status-line field — verify the exact payloads against a live install when building.

## 5. What v1 should do

- **Yes — Grok balance gauge.** Add a Grok source module that calls the Management API prepaid balance and maps `total.val` onto the existing **balance** model (budget or last top-up). It is a hosted API, so the **server** fetches it (like OpenRouter) — no reporter needed. Two secrets in Doppler: the management key and the team id.
- **Yes — Grok agent sessions.** Add Grok to the reporter's hook install (or use the `http` hook to POST straight to `/api/v1/ingest/agent-events`). Reuses the existing agent-events ingest and the "office overview" stretch work; the Claude hooks file is even read by Grok.
- **No — Grok weekly allowance gauge.** No supported source for remaining or reset. Revisit only if xAI adds a documented usage/limits endpoint or a status-line/headless allowance field (or if the stretch "usage only" sparkline is ever wanted, which has no real baseline).

## 6. Proposed follow-up tickets (not built here)

1. **Grok balance source (Management API prepaid credit).** New source module → balance gauge, mirroring the OpenRouter source; secrets: `XAI_MANAGEMENT_KEY`, `XAI_TEAM_ID`. Acceptance: a Grok balance reading appears in the gauge model and survives a missing-key state.
2. **Grok agent sessions via hooks.** Extend the reporter's hook install to Grok (`~/.grok/hooks/*.json`), or document the `http` hook; map Grok events onto the agent-session states and post to `/api/v1/ingest/agent-events`. Acceptance: a Grok session shows working / waiting / idle in the agents overview.

## Sources

- Grok Build repository (open source, Apache-2.0): <https://github.com/xai-org/grok-build>
- Introducing Grok Build: <https://x.ai/news/grok-build-cli>
- Hooks: <https://docs.x.ai/build/features/hooks>
- Headless & scripting / ACP: <https://docs.x.ai/build/cli/headless-scripting>
- CLI reference: <https://docs.grok.com/build/cli/reference>
- Status line (available data): <https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/25-status-line.md>
- Monitoring usage (external OpenTelemetry): <https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/24-monitoring-usage.md>
- Slash commands (`/usage`, `/cost`): <https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/04-slash-commands.md>
- Agent dashboard: <https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/23-dashboard.md>
- Usage and limits (help): <https://grok.com/help/models-and-usage/usage-limits> · <https://docs.grok.com/build/agents-window/help/models-and-usage/usage-limits>
- xAI Management API overview: <https://docs.x.ai/developers/rest-api-reference/management>
- Using the Management API (management key, base URL): <https://docs.x.ai/developers/management-api-guide>
- Management API: Billing (prepaid balance, usage): <https://docs.x.ai/developers/rest-api-reference/management/billing>
