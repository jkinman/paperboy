# protocol fixtures

The firmware's byte-exact contract with the server (see [`../SPEC.md`](../SPEC.md)
and spec #1 → Testing Decisions → "Protocol fixtures as the firmware contract").
Every file here is generated from the real server, and a test fails when the
server and the committed files drift.

Regenerate everything with:

```
pnpm generate-fixtures
```

The command runs `web/test/protocol-fixtures.test.ts` with `UPDATE_FIXTURES=1`,
which writes the fixtures through the same seam the drift test reads them from.

## Files

| File | What it is |
|---|---|
| `frame-full.gray2` + `frame-full.json` | the `gray2` `full` frame `GET /api/v1/frame` serves, and its `X-Paperboy-*` headers |
| `frame-fast.bw1` + `frame-fast.json` | the full-screen `bw1` `fast` frame `GET /api/v1/frame` serves after a large change, and its headers |
| `frame-partial-64x32.bw1` + `frame-partial-64x32.json` | the `bw1` `partial` frame `GET /api/v1/frame` serves after a small change: a 64x32 window and its `X-Paperboy-Window` header |
| `pair-request.json` | a device's `POST /api/v1/devices/pair` request |
| `pair-pending.json` | the `202 {pairingCode, expiresS}` response |
| `pair-paired.json` | the `200 {deviceId, token}` response |
| `status.json` | a device's `POST /api/v1/status` request body |
| `button-request.json` | a device's `POST /api/v1/button` request (`{key}`) |
| `button-response.gray2` + `button-response.json` | the `full` `gray2` frame `POST /api/v1/button` answers with, and its headers |

A frame `.json` is `{status, headers, body}`, where `body` names the sibling
binary file and `headers` are the `X-Paperboy-*` headers as the device sees
them. A request `.json` is the request body itself; a response `.json` is
`{status, body}`.

The server mints `pairingCode`, `deviceId` and `token` fresh on every request,
so those three are masked to fixed placeholders. Their field names and shapes
are still asserted against the shared `protocol` schemas, so a contract change
still fails the drift test.
