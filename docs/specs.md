# Specs index

Preliminary specs, one per part of the project:

| Part | Spec | Depends on |
|---|---|---|
| Hardware | [hardware/SPEC.md](../hardware/SPEC.md) | — |
| Protocol | [protocol/SPEC.md](../protocol/SPEC.md) | hardware (panel modes) |
| Firmware | [firmware/SPEC.md](../firmware/SPEC.md) | hardware, protocol |
| Server | [server/SPEC.md](../server/SPEC.md) | protocol |
| Dashboard | [dashboard/SPEC.md](../dashboard/SPEC.md) | server API |
| Reporter | [reporter/SPEC.md](../reporter/SPEC.md) | server ingest API |
| CAD (stand) | [cad/SPEC.md](../cad/SPEC.md) | hardware (measured parts) |

Each spec ends with **open questions**. Settle them before building that part.
