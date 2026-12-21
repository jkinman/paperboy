# CAD spec: desk, wall and fridge housing (draft)

Status: draft, updated 2026-12-21: form chosen and modelled; dimensions wait for the real parts. Depends on [`../hardware/SPEC.md`](../hardware/SPEC.md) (agreed parts) and [`../hardware/bom.md`](../hardware/bom.md).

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
| Battery pouch | 60 × 50 × 7.3 mm; lead exit **to measure** | [Adafruit #328](https://www.adafruit.com/product/328) |

**Rule:** don't finalise any dimension from a datasheet. Measure the real parts and record them in `measurements/` first.

## Requirements
1. **Landscape panel, tilted back 18°** on a desk, stable without tipping. With the stand folded, the back is flat for a wall or a fridge.
2. **Flat front:** the glass sits flush in a pocket with an even border around it, and nothing stands out in front of it. The panel's blank border shows. The glass rests on a full-perimeter shelf with thin tape, with no point pressure.
3. **Glass protection:** the panel is thin glass. No screws bear on it, and the case border surrounds its edges.
4. **FPC strain relief:** the ribbon bends round to the board behind with a generous radius (no crease), and the board is held so the ribbon never carries load.
5. **EE05 mounting:** behind the panel, with screws or snap clips, removable for flashing and debugging.
6. **Access:**
   - Key1–3 reachable from the right side in every mounting mode; reset may need the case open.
   - USB-C exits on the right side, so it is reachable for charging in every mounting mode.
   - The battery slide switch (SW6) is reachable from the right side, so the battery can be disconnected for storage.
7. **Battery bay:** the pouch sits behind the panel without touching it, with about 1.5 mm of spare depth for swelling, and no screws or sharp edges near it. Its lead is routed clear of the FPC ribbon.
8. **Ventilation:** not needed. Heat is negligible.
9. **Printability:** each part fits the printer bed, prints flat-side-down with minimal or no supports, in PLA or PETG. Wall thickness ≥ 1.6 mm (4 perimeters at 0.4 mm).
10. **Mounting:** two keyholes for a wall, and pockets for 10 × 2 mm disc magnets that sit flush with the back.
11. **Assembly:** tape for the glass and the battery; everything else clicks or slides in. Lifting the glass is the only way back in.

## Form: v4, flat front

`source/build_unibody.py` builds this version and is where to change it; `source/paperboy-housing-v4.sc` and the v4 files in `exports/` are its output.

- **Size:** 179.8 × 120.8 × 18 mm.
- **Front:** the glass is level with the case, in a 1.45 mm deep pocket: the panel plus 0.2 mm of tape. The border is 4.5 mm all round, with a small bevel next to the glass.
- **Desk:** the underside is cut at 18°, so it sits flat when the unit leans back on the open stand (30.45°).
- **Wall and fridge:** the stand folds flush into the back. Set `pose_tilt` and `stand_open` to 0 to see this pose.
- **Battery:** the pouch stands on two ribs behind the left of the panel. Its lead runs between the ribs to the board.
- **EE05:** two rails and a click latch, with a release hole under the stand.
- **Keys:** three flexible tabs cut into the right end.
- **Hinge:** a C-shaped socket holds the stand's barrel, with 0.35 mm clearance. The socket's lip stops the stand at 30.45°.

Assembly, all from the front:
1. Slide the board to the right until the latch clicks.
2. Put the battery in on the right, slide it left, and lower it onto the ribs with foam tape behind it.
3. Check the battery plug's polarity, then connect it.
4. Connect the panel's ribbon with the panel hinged open, and test the display **before** taping the glass down.

### Printing
- **One STL:** `exports/stl/paperboy-housing-v4-print.stl` holds the case with its stand already hinged. There are no other printed parts.
- **Orientation:** standing on the right end, so the hinge, rails and pocket need no supports. The shelf behind the glass has a pointed opening for the same reason.
- **Bed:** 121 × 18 mm, and 179.8 mm of height.
- **Settings to start with:** PETG, 0.4 mm nozzle, 0.2 mm layers, 4 walls, 15% infill, a wide outer brim (8–10 mm), elephant-foot compensation on, supports off. The print is tall and thin, so slow the outer walls down if it wobbles.

Not proven yet:
- Nothing has been sliced or printed. Print `exports/stl/paperboy-housing-v4-coupon.stl` first: the bottom 30 mm of the case, with the hinge, keys, ports and a pocket end.
- The ribbon notch is a guess: 44 mm wide, centred on the bottom edge, with 2 mm for the bend. The ribbon's real position, width and length need measuring.
- The latch, rails and openings follow a guessed EE05 size, and the key tabs end in short nubs that don't reach the EE05's keys.
- The magnets' grip hasn't been calculated or tested.

## Form: v2, for an 18650

`source/paperboy-housing-v2.sc` is kept as the fallback for an 18650: a front shell with a chin bar, a back cover, a battery hatch and a fold-out stand on a filament pin. It isn't finished: nothing holds in the back cover, hatch or key caps, the key caps don't reach the EE05's keys, the stand has no stop, and a real holder probably doesn't fit the chin bar.

## Parameters

Constants at the top of `source/build_unibody.py`; run it to rebuild every v4 file.

| Name | Value | Notes |
|---|---|---|
| `PANEL_W`, `PANEL_H`, `PANEL_T` | 170.2, 111.2, 1.25 | Replace with measured values |
| `TAPE` | 0.2 | Thickness of the tape under the glass |
| `BORDER` | 4.5 | 5 mm would make the print 180.8 mm tall, too tall for a 180 mm printer |
| `FIT` | 0.3 | Pocket clearance per side; tune after a test print |
| `GAP` | 0.35 | Hinge clearance; tune after a test print |
| `RIBBON_W`, `RIBBON_BEND` | 44, 2.0 | **Guesses** |
| `POUCH_L`, `POUCH_H`, `POUCH_T` | 60, 50, 7.3 | Replace with the measured pouch |
| `EE_W`, `EE_H` | 55, 32 | **Guesses**; the EE05's outline and holes aren't published |

The port, switch and key openings are guesses too.

## Process (when we pick this up)
1. Measure the panel, FPC and EE05 → `measurements/`.
2. Put the measurements into the model and move the openings to match the EE05.
3. Print a **fit-test coupon** first: the v4 coupon. Tune the hinge gap (`GAP`) and the panel clearance (`FIT`).
4. Full print. Log the settings in `prints/`.
5. Export STL and STEP to `exports/` and tag the version.

## Open questions
- [ ] Printer model, bed size and nozzle? v4 needs 121 × 18 mm of bed plus a brim, and 179.8 mm of height.
- [x] CAD tool: SolidCraft.
- [x] Tilt angle: fixed at 18°.
- [x] Battery: a flat 2500 mAh pouch ([ADR 0014](../docs/adr/0014-flat-pouch-battery.md)).
- [ ] Colour and material: matte black or white PLA, or PETG?
- [x] Wall mounting as well? Yes, plus fridge magnets.
