# CAD spec: desk, wall and fridge housing (draft)

Status: draft, updated 2026-12-20: form chosen and modelled; dimensions wait for the real parts. Depends on [`../hardware/SPEC.md`](../hardware/SPEC.md) (agreed parts) and [`../hardware/bom.md`](../hardware/bom.md).

## Goals
- One housing for a Seeed 7.5" e-ink panel and the EE05 board that works on a desk, on a wall and on a fridge.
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
1. **Landscape panel, tilted back 18°** on a desk, stable without tipping. With the stand folded, the back is flat for a wall or a fridge.
2. **Bezel / front frame:** the opening is the active area plus about 1 mm a side. It covers the panel's inactive border and hides the FPC side. Panel retention can't put point pressure on the glass; use a full-perimeter ledge, with foam tape or a light press-fit.
3. **Glass protection:** the panel is thin glass. No screws bear on it, and the front frame takes any knocks.
4. **FPC strain relief:** the ribbon bends round to the board behind with a generous radius (no crease), and the board is held so the ribbon never carries load.
5. **EE05 mounting:** behind the panel, with screws or snap clips, removable for flashing and debugging.
6. **Access:**
   - Key1–3 reachable from the right side in every mounting mode; reset may need the case open.
   - USB-C exits on the right side, so it is reachable for charging in every mounting mode.
   - The battery slide switch (SW6) is reachable from the right side, so the cell can be disconnected for storage or swapping.
7. **Battery bay:** a single 18650 holder lying in a chin bar below the panel (low center of gravity, and the back stays flat), with the cell removable by hand without tools. Strain-relieve the battery lead, route it clear of the FPC ribbon, and keep the cell and holder clear of the panel. The bay must fit the measured cell length (65 mm bare vs ~69–70 mm protected/button-top).
8. **Ventilation:** not needed. Heat is negligible.
9. **Printability:** each part fits the printer bed, prints flat-side-down with minimal or no supports, in PLA or PETG. Wall thickness ≥ 1.6 mm (4 perimeters at 0.4 mm).
10. **Mounting:** two keyholes for a wall, and pockets for 10 × 2 mm disc magnets that sit flush with the back.
11. **Assembly:** no glue needed. Heat-set inserts (M2/M2.5) or snap fits are acceptable.

## Form: v2

`source/paperboy-housing-v2.sc`: a front shell with a chin bar, a back cover, a battery hatch and a fold-out stand.

- **Desk:** the underside of the chin bar is cut at 18°, so it sits flat when the unit leans back on the open stand (30.45°).
- **Wall and fridge:** the stand folds flush into the back. Set `pose_tilt` and `stand_open` to 0 to see this pose.
- **Stand hinge:** a 1.75 mm filament pin through the back cover.
- **EE05:** four standoffs for M2 heat-set inserts on the back cover.
- **Battery lead:** two pairs of clip posts on the battery hatch.

Missing from v2:
- The back cover, battery hatch and key caps have nothing holding them in.
- The key caps don't reach the EE05's keys.
- The stand has no stop at its open angle.
- The cell fits the chin bar, but a real holder probably doesn't.

## Parameters

| Name | Value | Notes |
|---|---|---|
| `panel_w`, `panel_h`, `panel_t` | 170.2, 111.2, 1.25 | Replace with measured values |
| `active_w`, `active_h` | 163.2, 97.92 | |
| `bezel_margin` | 1.0 | Opening overlap per side |
| `fit` | 0.3 | Pocket clearance per side; tune after a test print |
| `tilt` | 18° | |
| `wall` | 2.0 | |
| `cell_d`, `cell_l` | 18.5, 70 | Replace with the measured cell |
| `ee_w`, `ee_h`, `ee_inset` | 55, 32, 3.5 | **Guesses**; the EE05's outline and holes aren't published |

The port, switch and key openings are guesses too.

## Process (when we pick this up)
1. Measure the panel, FPC and EE05 → `measurements/`.
2. Put the measurements into the model and move the openings to match the EE05.
3. Print a **fit-test coupon** first: one corner of the panel pocket, plus the EE05 mount. Tune `fit_clearance`.
4. Full print. Log the settings in `prints/`.
5. Export STL and STEP to `exports/` and tag the version.

## Open questions
- [ ] Printer model, bed size and nozzle? v2 needs about 185 × 151 mm of bed for each of its two large parts.
- [x] CAD tool: SolidCraft.
- [x] Tilt angle: fixed at 18°.
- [ ] Which 18650 holder (and cell length) from the hardware kickoff? It drives the size of the chin bar.
- [ ] Colour and material: matte black or white PLA, or PETG?
- [x] Wall mounting as well? Yes, plus fridge magnets.
