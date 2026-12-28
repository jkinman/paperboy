# Specs index

Preliminary specs, one per part of the project:

| Part | Spec | Depends on |
|---|---|---|
| Hardware | [hardware/SPEC.md](../hardware/SPEC.md) | — |
| Protocol | [protocol/SPEC.md](../protocol/SPEC.md) | hardware (panel modes) |
| Firmware | [firmware/SPEC.md](../firmware/SPEC.md) | hardware, protocol |
| Web (server, dashboard, emulator) | [web/SPEC.md](../web/SPEC.md) | protocol |
| Reporter | [reporter/SPEC.md](../reporter/SPEC.md) | web ingest API |
| CAD (housing) | [cad/SPEC.md](../cad/SPEC.md) | hardware (measured parts) |

Each spec ends with **open questions**. Settle them before building that part.
