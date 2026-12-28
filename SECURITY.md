# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, through GitHub's [Report a vulnerability](https://github.com/jkinman/paperboy/security/advisories/new) form. Don't open a public issue for a security problem.

Private vulnerability reporting is on for this repository, so your report stays between you and the maintainer until there's a fix. Include what you found, how to reproduce it, and what you think the impact is.

## Supported versions

Only `main` is supported. There are no released versions or backports yet; fixes land on `main`.

## How paperboy is secured

- The server is a Next.js app on your own Vercel account, reached over HTTPS ([ADR 0006](docs/adr/0006-host-on-vercel.md)).
- Each device authenticates with its own token, issued when you pair it from the dashboard.
- The dashboard is behind GitHub sign-in, restricted to the accounts named in `OWNER_GITHUB_LOGIN`.
- Your API keys and calendar links live in your own secrets store and database, never in this repo.

If you find a way around any of these, please report it.
