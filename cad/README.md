# cad

Physical design for paperboy: the 3D-printed housing for a desk, a wall or a fridge. Printed in-house; we have a 3D printer.

**Status:** modelled, with guessed EE05 dimensions; waiting for the parts to be measured. Start with [KICKOFF.md](KICKOFF.md) and [SPEC.md](SPEC.md).

| Folder | What lives there |
|---|---|
| `source/` | Parametric CAD source files: the single source of truth |
| `exports/stl/` | Print-ready STL meshes, exported from `source/` and never edited by hand |
| `exports/step/` | STEP exports, for sharing or importing into other CAD tools |
| `measurements/` | Measured dimensions of the real parts (calipers), with photos |
| `prints/` | Print logs: settings, material, what fit and what didn't, photos |
| `notes/` | Working notes and sketches |
