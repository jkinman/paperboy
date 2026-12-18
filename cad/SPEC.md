# CAD spec: desk stand (preliminary)

Status: draft, 2026-12-18. Parked until the parts arrive. Depends on [`../hardware/SPEC.md`](../hardware/SPEC.md) (agreed parts) and [`../hardware/bom.md`](../hardware/bom.md).

## Goals
- A clean desk stand that holds a Seeed 7.5" e-ink panel and the EE05 board as one finished object.
- Printed on our own 3D printer, in as few parts as possible, ideally with no supports.
- Parametric, so a re-measured part or a looser fit is a parameter change, not a redesign.

## What it holds

| Part | Dimensions | Source |
|---|---|---|
| Panel (glass) | 170.2 × 111.2 × ~1.2 mm outline (1.18–1.25 mm, depending on the source) | GDEY075T7 / Seeed datasheets |
| Panel active area | 163.2 × 97.92 mm (Seeed's sheet says 97.72; probably a typo) | GDEY075T7 datasheet |
| Panel FPC tail | Length and width **to measure** | — |
| EE05 board | Outline, mounting holes, and the positions of the buttons, USB-C and the battery switch **to measure** | No dimensions published |
| 18650 cell | Ø18 mm × 65 mm bare, or ~69–70 mm protected/button-top; **measure the owned cells** | User's cells |
| 18650 holder | Outline, height, mounting holes, and lead exit **to measure** after choosing the holder | Chosen holder (see [`../hardware/bom.md`](../hardware/bom.md)) |

**Rule:** don't finalise any dimension from a datasheet. Measure the real parts and record them in `measurements/` first.

## Requirements
1. **Landscape panel, tilted back 15–20°** (to be decided; see below), stable on a desk without tipping.
2. **Bezel / front frame:** the opening is the active area plus about 1 mm a side. It covers the panel's inactive border and hides the FPC side. Panel retention can't put point pressure on the glass; use a full-perimeter ledge, with foam tape or a light press-fit.
3. **Glass protection:** the panel is thin glass. No screws bear on it, and the front frame takes any knocks.
4. **FPC strain relief:** the ribbon bends round to the board behind with a generous radius (no crease), and the board is held so the ribbon never carries load.
5. **EE05 mounting:** behind the panel, with screws or snap clips, removable for flashing and debugging.
6. **Access:**
   - Key1–3 and reset reachable from the side, or through printed button caps or plungers.
   - USB-C exits at the back or bottom, with cable strain relief, and is reachable for charging.
   - The battery slide switch (SW6) is reachable from the side or back, so the cell can be disconnected for storage or swapping.
7. **Battery bay:** a single 18650 holder in the base of the stand (low center of gravity), with the cell removable by hand without tools. Strain-relieve the battery lead, route it clear of the FPC ribbon, and keep the cell and holder clear of the panel. The bay must fit the measured cell length (65 mm bare vs ~69–70 mm protected/button-top).
8. **Ventilation:** not needed. Heat is negligible.
9. **Printability:** each part fits the printer bed, prints flat-side-down with minimal or no supports, in PLA or PETG. Wall thickness ≥ 1.6 mm (4 perimeters at 0.4 mm).
10. **Assembly:** no glue needed. Heat-set inserts (M2/M2.5) or snap fits are acceptable.

## Proposed form (to confirm)
- **Option A, two-piece:** a front frame (bezel and panel pocket) and a back shell with an integrated wedge foot. Clean look, and the board is hidden.
- **Option B, frame plus kickstand:** a front frame and back plate, with a separate fold-out or slot-in kickstand. Adjustable angle, but more parts.
- **Option C, monolithic wedge:** one print with a slot the panel slides into from the top. Simplest, but the glass is harder to protect and the bezel quality is worse.

## Parameters (initial values)

| Name | Value | Notes |
|---|---|---|
| `panel_w`, `panel_h`, `panel_t` | 170.2, 111.2, 1.25 | Replace with measured values |
| `active_w`, `active_h` | 163.2, 97.92 | |
| `bezel_margin` | 1.0 | Opening overlap per side |
| `fit_clearance` | 0.3 | Pocket clearance per side; tune after a test print |
| `tilt_deg` | 18 | |
| `wall` | 2.0 | |
| `cell_d`, `cell_l` | 18.5, 70 | Replace with measured cell + holder clearance |

## Process (when we pick this up)
1. Measure the panel, FPC and EE05 → `measurements/`.
2. Pick the CAD tool and the form (A, B or C).
3. Print a **fit-test coupon** first: one corner of the panel pocket, plus the EE05 mount. Tune `fit_clearance`.
4. Full print. Log the settings in `prints/`.
5. Export STL and STEP to `exports/` and tag the version.

## Open questions
- [ ] Printer model, bed size and nozzle? A two-piece design needs about 180 × 125 mm of bed for the front frame.
- [ ] CAD tool:
  - SolidCraft (parametric, and Claude can drive it directly in this environment)
  - CadQuery or build123d (code-based; diffs well in git)
  - OpenSCAD
  - Fusion or Onshape (GUI; exports only)
- [ ] Form: A, B or C?
- [ ] Tilt angle: fixed 15–20°, or adjustable?
- [ ] Which 18650 holder (and cell length) from the hardware kickoff? It drives the battery bay and base depth.
- [ ] Colour and material: matte black or white PLA, or PETG?
- [ ] Wall mounting as well? A keyhole slot on the back is nearly free to add.
