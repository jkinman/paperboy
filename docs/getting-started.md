# Getting started: run your own paperboy

This guide takes you from an empty GitHub account to your own paperboy: the
server running on your Vercel account, and a screen showing your calendar,
weather and AI usage. It is written so a **coding agent can follow it from start
to finish**, and it is explicit about what the human must do (accounts, secrets,
hardware) and what the agent can do.

Nothing goes through a paperboy service: the server is yours, and every secret
lives in your own accounts.

## Who does what

Each step has a **You** part and a **Your agent** part.

- **You** own the accounts and secrets: GitHub, Vercel, Turso, your calendar and
  provider keys. The agent never has to see them.
- **Your agent** runs the commands, edits the config and checks the result. It
  should **stop and ask** whenever a step needs an account, a secret or a
  physical part.

If you are the agent: work the steps in order, and after each one confirm it
worked before moving on. Ask the human for anything you cannot do yourself.

## What you end up with

- The public homepage at `https://<your-domain>/`.
- The dashboard at `https://<your-domain>/dashboard`, behind GitHub sign-in
  restricted to your account.
- One or more **devices**: a browser display on an iPad, or the real hardware.
- A cron job that refreshes your sources every minute, and screens drawn by the
  server from the golden-frame pipeline.

## Before you start

| You need | Why |
|---|---|
| A GitHub account | To fork the repo and to sign in to the dashboard |
| [Node 26](https://nodejs.org) and [pnpm](https://pnpm.io) | To build and run the workspace |
| A Vercel account, on the **Pro** plan | The server; Pro allows the every-minute cron in `web/vercel.json` |
| A domain or subdomain you can point at Vercel | HTTPS sign-in and the device API; a Cloudflare-managed domain, DNS-only (not proxied), is what the project uses |
| A Turso (libSQL) database | The production database, provisioned through the Vercel Marketplace |

Optional, for real content:

- Private ICS calendar URLs, for the calendar widget.
- An OpenRouter API key, for the balance gauge.
- A Claude Code plan, for the Claude usage gauge.
- A Seeed EE05 board, a 7.5" e-ink panel and a 2500 mAh battery, for the
  hardware build (see [the hardware step](#on-the-hardware)).

## 1. Fork and clone

**You:** fork [`jkinman/paperboy`](https://github.com/jkinman/paperboy) on
GitHub. You need your own fork so Vercel can deploy it; if you only want to read
the code, a clone is enough.

**Your agent:**

```sh
git clone https://github.com/<you>/paperboy.git
cd paperboy
```

## 2. Install

**Your agent:** install Node 26 and pnpm, then the workspace:

```sh
pnpm install
```

The repo is a pnpm workspace with three packages: `web/` (the Next.js server,
dashboard and emulator), `protocol/` (shared types and fixtures) and `reporter/`
(the helper that pushes local usage data).

You can check the install before you deploy anything:

```sh
pnpm test
pnpm typecheck
```

**You:** nothing.

## 3. Create the Vercel project

**You:** in Vercel, import your fork as a new project. The Next.js app lives in
`web/`, and the repo root is a pnpm workspace whose build script is
`pnpm --filter web build`; check the Root Directory and build command Vercel
detects before the first deploy.

**Your agent:** confirm the project's Root Directory and build command match
that layout, and confirm the plan is Pro (the `* * * * *` cron in
`web/vercel.json` needs it).

## 4. Point a domain at it

**You:** add your subdomain in the Vercel project's Domains settings, then add
the DNS record Vercel shows at your DNS provider. Keep it **DNS-only** (not
proxied) if you use Cloudflare. This URL is your `AUTH_URL` from here on, for
example `https://paperboy.example.com`.

**Your agent:** nothing, until the domain resolves.

## 5. Create the database

The app stores everything in libSQL/SQLite. Locally it uses a file at
`web/.data/paperboy.db`; in production it needs a Turso database.

**You:** in the Vercel Marketplace, add the **Turso** integration to the project
and create a database. It adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to the
project's environment; check both names in the project's Environment Variables
and add them by hand if your integration names them differently.

**Your agent:** confirm `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set in
the project. Migrations are applied automatically when the app starts.

## 6. Run the GitHub OAuth wizard

The dashboard is behind GitHub sign-in, restricted to one account. The wizard
creates the OAuth app and captures its credentials.

**Your agent:** from the repo root:

```sh
./web/scripts/github-oauth-wizard.sh
```

**You:** answer the wizard. It asks for:

- a **Doppler** project and config (Doppler is what the project syncs into
  Vercel; if you do not use Doppler, the wizard writes `web/.env` instead and
  lists the values as skipped),
- your **public base URL** (`AUTH_URL`, the domain from step 4),
- then it opens <https://github.com/settings/applications/new>. Create an OAuth
  app with the **Homepage URL** and **Authorization callback URL** it shows you
  (`<AUTH_URL>/api/auth/callback/github`), then paste back the **Client ID** and
  a new **client secret**,
- your **GitHub username** for `OWNER_GITHUB_LOGIN` — the only account allowed
  to sign in to the dashboard and emulator.

The wizard writes `AUTH_URL`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`,
`AUTH_SECRET` and `OWNER_GITHUB_LOGIN`.

**Your agent:** confirm those five names are set where the deploy will read them
(Doppler, or `web/.env` for local runs).

## 7. Set the environment variables

Every variable the server reads is documented in
[`web/.env.example`](../web/.env.example). Set them in Vercel (or in Doppler,
which syncs to Vercel).

| Variable | Set it to |
|---|---|
| `AUTH_URL` | Your public base URL, from step 4 |
| `AUTH_SECRET` | The value the wizard generated |
| `AUTH_GITHUB_ID` | The OAuth app's client ID, from step 6 |
| `AUTH_GITHUB_SECRET` | The OAuth app's client secret, from step 6 |
| `OWNER_GITHUB_LOGIN` | Your GitHub username; only this account may sign in |
| `AUTH_REDIRECT_PROXY_URL` | Production's `/api/auth`, set in Preview and Production only; leave blank locally |
| `CRON_SECRET` | A long random value (for example `openssl rand -hex 32`); the cron route refuses everyone when it is unset |
| `TURSO_DATABASE_URL` | From the Turso integration in step 5 |
| `TURSO_AUTH_TOKEN` | From the Turso integration in step 5 |
| `OPENROUTER_API_KEY` | Any OpenRouter API key, for the balance gauge; leave blank to skip it |
| `PAPERBOY_ICS_URLS` | Private ICS calendar URLs, comma- or newline-separated; leave blank to add calendars from Settings instead |
| `CLAUDE_CODE_OAUTH_TOKEN` | Run `claude setup-token` on a computer with Claude Code and paste the token it prints; leave blank to skip the Claude gauge |
| `PAPERBOY_FIRMWARE_VERSION` | Only to offer a firmware release to devices; leave blank otherwise |
| `PAPERBOY_FIRMWARE_SHA256` | Only to offer a firmware release to devices; leave blank otherwise |
| `PAPERBOY_FIRMWARE_URL` | Only to offer a firmware release to devices; leave blank otherwise |

**You:** paste the secret values; the agent should not need to see them.

**Your agent:** read the names from `web/.env.example` and check each one is set
where the deploy reads it. Leave the optional ones blank rather than guessing.

## 8. Deploy

**Your agent:** push to the branch your Vercel project tracks. Vercel builds and
deploys; migrations run on start.

**You:** nothing.

## 9. Sign in

**You:** open `https://<your-domain>/dashboard`. It redirects to GitHub sign-in;
sign in as `OWNER_GITHUB_LOGIN`. Any other account is refused.

**Your agent:** confirm the homepage at `https://<your-domain>/` is public, and
that `/dashboard` redirects to sign-in when signed out.

## 10. Get a screen

paperboy draws the screen on the server and the display just shows the frames.
You can use a browser display or the real hardware.

### On an iPad

Any device paperboy knows about opens full screen in a browser, with no hardware
needed.

**You:**

1. Open the dashboard's **Emulator** page (`/emulator`) once. It pairs as a
   device and shows a **pairing code** on its panel.
2. On the **Devices** page (`/devices`), type that code into "Pair a device".
   The emulator collects its token and starts showing frames.
3. On the device's row, choose **Open in browser**. This mints a **view link**
   and opens `/display/<deviceId>`.
4. Open that link on the iPad in Safari, then **Add to Home Screen**. It becomes
   a paperboy screen that stays awake and repaints quietly; the on-screen keys
   change the device's layout and mode.

If you already paired real hardware, skip step 1 and use that device's row.

**Your agent:** nothing beyond confirming the device row exists and the view
link resolves.

### On the hardware

**You:** order the parts and build the unit:

- [Parts list, prices and where to buy](../hardware/bom.md)
- [Wiring](../hardware/wiring.md)
- [The case: print files, settings and assembly](../cad/SPEC.md)

The firmware is **in progress**; the server, dashboard and browser display are
running. Once a device is flashed and paired, it shows the same frames as a
browser display, and the server tracks it like any other device.

**Your agent:** nothing yet; don't flash a board until the firmware part is
done.

## 11. Arrange your widgets

**You:** with a device showing frames, sign in to the dashboard and:

- **Layouts** (`/layouts`): create layouts and place widgets on the 4 × 3 grid.
- **Settings** (`/settings`): timezone, units, weather location, weekly budgets,
  quiet hours, and your calendar links.
- **Sources** (`/sources`): see each source's last fetch, last error and which
  credentials are still missing.

**Your agent:** confirm each page loads and that the device's next poll shows
the new layout.

## Running it locally

To work on the server without deploying, run it against the local SQLite file:

```sh
pnpm dev            # http://localhost:3000
doppler run -- pnpm dev   # with secrets from Doppler
```

With no `TURSO_DATABASE_URL`, the app uses `web/.data/paperboy.db`. The same
tests the CI runs are `pnpm test` and `pnpm typecheck` from the repo root.

## Where things live

- [`web/README.md`](../web/README.md): the server, dashboard, emulator and
  browser display.
- [`web/SPEC.md`](../web/SPEC.md): the web app spec and stack decisions.
- [`docs/specs.md`](specs.md): how all the parts fit together.
- [`README.md`](../README.md): the project overview.
