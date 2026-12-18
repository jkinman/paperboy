# protocol

The contract between the firmware and the server. Both sides are built against this folder, so a change here means both sides change.

Draft (to be finalised):

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/frame?device=<id>` | Returns the current frame, or `304` if it hasn't changed (`ETag`). Headers: `X-Refresh-Seconds`, `X-Refresh-Mode: full\|partial` |
| `POST /api/v1/status` | Device reports firmware version, RSSI and uptime |
| `GET /api/v1/firmware?device=<id>&version=<v>` | Returns an OTA image if one is newer |

Frame format: raw packed bits sized to the panel (1-bit = 48 KB, 2-bit = 96 KB, 4-bit = 192 KB at 800×480), or PNG. To be decided.
