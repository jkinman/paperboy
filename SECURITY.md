# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, through GitHub's [Report a vulnerability](https://github.com/jkinman/paperboy/security/advisories/new) form. Don't open a public issue for a security problem.

Private vulnerability reporting is on for this repository, so your report stays between you and the maintainer until there's a fix. Include what you found, how to reproduce it, and what you think the impact is.

## Supported versions

Only `main` is supported. There are no released versions or backports yet; fixes land on `main`.

## Plain HTTP on the LAN

The device and the server were designed to talk over plain HTTP on the LAN, with a per-device token, rather than HTTPS ([ADR 0005](docs/adr/0005-plain-http-on-lan.md)). That was a deliberate choice, so the lack of TLS on the LAN is not a vulnerability by itself. The decision is superseded by [ADR 0006](docs/adr/0006-host-on-vercel.md), which hosts the server on Vercel and uses HTTPS.
