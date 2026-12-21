import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

PANEL_W, PANEL_H, PANEL_T = 170.2, 111.2, 1.25
ACTIVE_W, ACTIVE_H = 163.2, 97.92
TAPE = 0.2
FIT = 0.3
WALL = 2.0
END = 2.4
BORDER = 4.5
BEVEL = 0.9
SHELF, SHELF_T = 5.0, 1.5
POCKET_W, POCKET_H, POCKET_D = PANEL_W + 2 * FIT, PANEL_H + 2 * FIT, PANEL_T + TAPE
X_BED = POCKET_W / 2 + BORDER
X_FLOOR = X_BED - END
TILT = math.radians(18)
H = POCKET_H + 2 * BORDER
T, INNER = 18.0, 12.0
FRONT = POCKET_D + SHELF_T
BACK = INNER + WALL

RIBBON_W, RIBBON_BEND = 44.0, 2.0

HINGE_Y, HINGE_Z = 13.25, 100.0
BARREL_R, GAP = 2.8, 0.35
SOCKET_R = BARREL_R + GAP
OPEN_DEG = 30.45
STAND_FACE_DEG = 50.0
LIP_DEG = STAND_FACE_DEG + OPEN_DEG + 0.15
STAND_IN, STAND_OUT = 14.4 - HINGE_Y, T - HINGE_Y
_BETA = math.radians(OPEN_DEG) - TILT
_AXIS_HEIGHT = HINGE_Z * math.cos(TILT) - HINGE_Y * math.sin(TILT)
STAND_L = (_AXIS_HEIGHT + STAND_IN * math.sin(_BETA)) / math.cos(_BETA)

POUCH_L, POUCH_H, POUCH_T = 60.0, 50.0, 7.3
POUCH_X, POUCH_Y, POUCH_Z = 1.0 - X_FLOOR, 4.2, 14.0

EE_W, EE_H, PCB_T = 55.0, 32.0, 1.6
EE_Y, EE_Z = 5.2, 41.0
EE_X1 = X_FLOOR - 0.3
EE_X0 = EE_X1 - EE_W
USB_Y, USB_Z, SWITCH_Z = 8.4, 48.0, 62.0
COUPON_H = 30.0
KEY_Z0, KEY_PITCH, KEY_L = 77.0, 12.5, 11.0

steps = []


def do(command, **params):
    steps.append({"command": command, "params": params})


def floor_out(y):
    return y * math.tan(TILT)


def floor_in(y):
    return floor_out(y) + WALL / math.cos(TILT)


def polar(radius, degrees):
    a = math.radians(degrees)
    return [HINGE_Y + radius * math.sin(a), HINGE_Z - radius * math.cos(a)]


def prism(name, points, x0, x1, operation, target, plane="YZ"):
    if plane == "Y face":
        plane, points = "XZ", [[x, -z] for x, z in points]
    sketch = name + " sketch"
    do("sketch.create", plane=plane, offset=str(x0), name=sketch)
    do("sketch.line", points=points, closed=True)
    do("sketch.finish")
    params = {"name": name, "distance": x1 - x0, "operation": operation}
    if operation == "new":
        params["body_name"] = target
    else:
        params["targets"] = [target]
    do("solid.extrude", **params)


def box(name, lo, hi, operation, target):
    params = {"name": name, "corner": lo, "length": hi[0] - lo[0], "width": hi[1] - lo[1],
              "height": hi[2] - lo[2], "operation": operation}
    if operation == "new":
        params["body_name"] = target
    else:
        params["targets"] = [target]
    do("solid.box", **params)


def rod(name, radius, base, height, axis, operation, target):
    params = {"name": name, "radius": radius, "height": height, "axis": axis, "base": base,
              "operation": operation}
    if operation == "new":
        params["body_name"] = target
    else:
        params["targets"] = [target]
    do("solid.cylinder", **params)


def round_edges(name, body, x, points, radius):
    do("solid.fillet", name=name, body=body, edges=[[x, y, z] for y, z in points], radius=radius)


def slot(name, y, z, length, width):
    do("sketch.create", plane="YZ", offset=str(X_FLOOR - 0.5), name=name + " sketch")
    do("sketch.slot.overall", p0=[y, z - length / 2], p1=[y, z + length / 2], width=width)
    do("sketch.finish")
    do("solid.extrude", name=name, distance=END + 1, operation="cut", targets=["Case"])


def outline():
    lip = [T, polar(STAND_OUT / math.sin(math.radians(LIP_DEG)), LIP_DEG)[1]]
    return [[0, 0], [BACK, floor_out(BACK)], [BACK, HINGE_Z - 6], polar(SOCKET_R, -20),
            [HINGE_Y, HINGE_Z], lip, [T, H], [0, H]]


def case():
    prism("Case", outline(), -X_BED, X_BED, "new", "Case")
    round_edges("Large rounds", "Case", 0, [(0, H), (T, H)], 2.5)
    round_edges("Foot round", "Case", 0, [(0, 0)], 2)
    do("solid.chamfer", name="End bevels", body="Case", distance=1.2,
       edges=[[side * X_BED, y, z] for side in (-1, 1) for y, z in ((0, H / 2), (T / 2, H))])
    prism("Interior", [[FRONT, floor_in(FRONT)], [INNER, floor_in(INNER)], [INNER, HINGE_Z - 9],
                       [8.5, HINGE_Z - 4], [8.5, HINGE_Z + 4.5], [INNER, HINGE_Z + 9],
                       [INNER, H - WALL], [FRONT, H - WALL]], -X_FLOOR, X_FLOOR, "cut", "Case")

    socket_end = X_BED - 3.85
    rod("Socket", SOCKET_R, [-socket_end, HINGE_Y, HINGE_Z], 2 * socket_end, [1, 0, 0], "cut", "Case")
    for side in (-1, 1):
        x = [side, 0, 0]
        do("solid.cone", name=f"Socket cone {side}", radius=SOCKET_R, top_radius=2.3, height=0.85,
           axis=x, base=[side * socket_end, HINGE_Y, HINGE_Z], operation="cut", targets=["Case"])
        rod(f"Socket neck {side}", 2.3, [side * (socket_end + 0.75), HINGE_Y, HINGE_Z], 4, x, "cut", "Case")


def screen_pocket():
    half_w, top = POCKET_W / 2, BORDER + POCKET_H
    box("Screen pocket", [-half_w, -1, BORDER], [half_w, POCKET_D, top], "cut", "Case")
    do("solid.chamfer", name="Screen pocket bevel", body="Case", distance=BEVEL,
       edges=[[0, 0, BORDER], [0, 0, top], [half_w, 0, H / 2], [-half_w, 0, H / 2]])
    z0, z1 = BORDER + SHELF, top - SHELF
    half_h, right, point = (z1 - z0) / 2, half_w - SHELF, SHELF - half_w
    prism("Shelf opening", [[right, z0], [right, z1], [point + half_h, z1], [point, z0 + half_h],
                            [point + half_h, z0]], POCKET_D - 0.5, FRONT + 0.5, "cut", "Case", plane="Y face")
    low, high, half_r = BORDER - RIBBON_BEND, z0 + 0.5, RIBBON_W / 2
    prism("Ribbon notch", [[half_r, low], [half_r, high], [low - high - half_r, high], [-half_r, low]],
          BEVEL, FRONT + 0.2, "cut", "Case", plane="Y face")


def interior():
    x = X_FLOOR + 0.5
    stop = POUCH_X + POUCH_L + 0.5
    for i, y in enumerate((5.6, 10.5)):
        for part, x0, top in (("shelf", -x, POUCH_Z), ("stop", stop, POUCH_Z + 6)):
            prism(f"Battery {part} {i + 1}", [[y, floor_in(y) - 1], [y + 1.6, floor_in(y + 1.6) - 1],
                                              [y + 1.6, top], [y, top]], x0, x, "join", "Case")

    y0, y1 = EE_Y - 0.2, EE_Y + PCB_T + 0.2
    lo, hi = EE_Z - FIT, EE_Z + EE_H + FIT
    prism("Board rail low", [[y0 - 1.2, lo - 1.9], [12.3, lo - 1.9], [12.3, lo], [y1 + 1.2, lo],
                             [y1 + 1.2, lo + 1.5], [y1, lo + 1.5], [y1, lo], [y0, lo],
                             [y0, lo + 1.5], [y0 - 1.2, lo + 1.5]], 36, x, "join", "Case")
    prism("Board rail high", [[y0 - 1.2, hi + 1.9], [12.3, hi + 1.9], [12.3, hi], [y1 + 1.2, hi],
                              [y1 + 1.2, hi - 1.5], [y1, hi - 1.5], [y1, hi], [y0, hi],
                              [y0, hi - 1.5], [y0 - 1.2, hi - 1.5]], 36, x, "join", "Case")

    catch_x, latch_z = EE_X0 - 0.4, 57.0
    prism("Board latch", [[catch_x + 5.2, 12.2], [catch_x, 7.0], [catch_x, 5.5],
                          [28, 5.5 + catch_x - 28], [28, 12.2]],
          latch_z - 4, latch_z + 4, "join", "Case", plane="XY")
    for name, lo_z, hi_z in (("low", latch_z - 4.6, latch_z - 4), ("high", latch_z + 4, latch_z + 4.6)):
        box(f"Latch slit {name}", [27.4, 11, lo_z], [58, 15, hi_z], "cut", "Case")
    box("Latch slit tip", [27.4, 11, latch_z - 4.6], [28, 15, latch_z + 4.6], "cut", "Case")
    rod("Latch release hole", 1.25, [30, 9, latch_z], 6, [0, 1, 0], "cut", "Case")


def right_end():
    slot("USB-C opening", USB_Y, USB_Z, 12.5, 6.4)
    slot("Switch opening", USB_Y, SWITCH_Z, 8, 3)
    for i in range(3):
        z, n = KEY_Z0 + i * KEY_PITCH, f"Key {i + 1}"
        box(n + " thinning", [X_FLOOR - 0.5, 3.9, z], [X_BED - 1, 7.8, z + KEY_L], "cut", "Case")
        box(n + " slit front", [X_FLOOR - 0.5, 3.3, z], [X_BED + 1, 3.9, z + KEY_L + 0.6], "cut", "Case")
        box(n + " slit back", [X_FLOOR - 0.5, 7.8, z], [X_BED + 1, 8.4, z + KEY_L + 0.6], "cut", "Case")
        box(n + " slit tip", [X_FLOOR - 0.5, 3.3, z + KEY_L], [X_BED + 1, 8.4, z + KEY_L + 0.6], "cut", "Case")
        rod(n + " nub", 1.5, [86, 5.85, z + KEY_L - 2.5], 3.2, [1, 0, 0], "join", "Case")
        rod(n + " dimple", 1.4, [X_BED - 0.4, 5.85, z + KEY_L - 2.5], 1, [1, 0, 0], "cut", "Case")


def mounts():
    y = [0, 1, 0]
    for side in (-1, 1):
        rod(f"Case magnet {side}", 5.1, [side * 70, T - 2.1, 112], 3, y, "cut", "Case")
        for z in (28, 78):
            rod(f"Stand magnet {side} {z}", 5.1, [side * 55, T - 2.1, z], 3, y, "cut", "Stand")
        k = side * 40
        rod(f"Keyhole entry {side}", 4.25, [k, 13.5, 109], 5, y, "cut", "Case")
        box(f"Keyhole slot {side}", [k - 2.1, 13.5, 109], [k + 2.1, 19, 117], "cut", "Case")
        box(f"Keyhole undercut {side}", [k - 4.25, 13.5, 109], [k + 4.25, 16, 117], "cut", "Case")


def stand():
    face = STAND_OUT / math.tan(math.radians(STAND_FACE_DEG))
    rel = [[0, 0], [-0.49, -2.76], [STAND_IN, -5.7], [STAND_IN, -STAND_L], [2.75, -STAND_L],
           [STAND_OUT, 2 - STAND_L], [STAND_OUT, -face]]
    prism("Stand", [[HINGE_Y + y, HINGE_Z + z] for y, z in rel], -X_BED, X_BED, "new", "Stand")
    barrel_end = X_BED - 4
    rod("Barrel", BARREL_R, [-barrel_end, HINGE_Y, HINGE_Z], 2 * barrel_end, [1, 0, 0], "join", "Stand")
    for side in (-1, 1):
        x = [side, 0, 0]
        do("solid.cone", name=f"Barrel cone {side}", radius=BARREL_R, top_radius=1.8, height=1.0,
           axis=x, base=[side * barrel_end, HINGE_Y, HINGE_Z], operation="join", targets=["Stand"])
        rod(f"Barrel neck {side}", 1.8, [side * (X_BED - 3), HINGE_Y, HINGE_Z], 3, x, "join", "Stand")
    prism("Stand opening", [[-60, 53], [-35, 28], [35, 28], [60, 53], [35, 78], [-35, 78]],
          BACK, T + 1, "cut", "Stand", plane="Y face")


def contents():
    x, z = PANEL_W / 2, BORDER + FIT
    box("Panel", [-x, 0, z], [x, PANEL_T, z + PANEL_H], "new", "Panel")
    x, z = ACTIVE_W / 2, H / 2 - ACTIVE_H / 2
    box("Active area recess", [-x, -0.1, z], [x, 0.2, z + ACTIVE_H], "cut", "Panel")
    box("Active area", [-x, 0, z], [x, 0.2, z + ACTIVE_H], "new", "Active area")
    box("EE05", [EE_X0, EE_Y, EE_Z], [EE_X1, EE_Y + PCB_T, EE_Z + EE_H], "new", "EE05")
    box("Battery", [POUCH_X, POUCH_Y, POUCH_Z],
        [POUCH_X + POUCH_L, POUCH_Y + POUCH_T, POUCH_Z + POUCH_H], "new", "Battery")


def paint():
    for bodies, color in ((["Case"], "#d9d6cf"), (["Stand"], "#e8743b"), (["Panel"], "#f7f6f2"),
                          (["Active area"], "#d3d2ca"), (["EE05"], "#2f8f4e"), (["Battery"], "#2f6fb4")):
        do("appearance.assign", bodies=bodies, color=color)


def build(mode):
    steps.clear()
    case()
    screen_pocket()
    interior()
    right_end()
    stand()
    mounts()
    if mode in ("print", "coupon"):
        if mode == "coupon":
            for target in ("Case", "Stand"):
                box(f"{target} slice", [-X_BED - 1, -20, -5], [X_BED - COUPON_H, 25, H + 5], "cut", target)
        do("solid.move", name="Stand on right end", bodies=["Case", "Stand"], axis=[0, 1, 0],
           origin=[0, 0, 0], angle="90 deg", translate=[0, 0, X_BED])
        return
    contents()
    paint()
    do("parameters.add", name="stand_open", expression=f"{OPEN_DEG if mode == 'desk' else 0} deg")
    do("parameters.add", name="pose_tilt", expression=f"{18 if mode == 'desk' else 0} deg")
    do("solid.move", name="Open stand", bodies=["Stand"], axis=[1, 0, 0],
       origin=[0, HINGE_Y, HINGE_Z], angle="stand_open")
    do("solid.move", name="Table pose",
       bodies=["Case", "Stand", "Panel", "Active area", "EE05", "Battery"],
       axis=[1, 0, 0], origin=[0, 0, 0], angle="-pose_tilt")


def run(mode, *outputs):
    build(mode)
    do("inspect.interference")
    do("inspect.measure")
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump({"commands": steps}, f)
    result = subprocess.run(["solidcraft-cli", "run", f.name, *outputs, "--results"],
                            capture_output=True, text=True)
    Path(f.name).unlink()
    if result.returncode:
        sys.exit(f"{mode}: {result.stderr[-1500:]}\n{result.stdout[-1500:]}")
    results = json.loads(result.stdout)
    overlaps, bodies = results[-2], results[-1]
    clashes = [(i["a"], i["b"], round(i["volume_mm3"], 3)) for i in overlaps["interferences"]]
    print(mode, "overlaps:", clashes or "none")
    for b in bodies["bodies"]:
        lo, hi = b["bbox"]["min"], b["bbox"]["max"]
        print(f"  {b['name']:11} {b['volume_mm3'] / 1000:7.1f} cm3 ",
              " ".join(f"{p:.2f}..{q:.2f}" for p, q in zip(lo, hi)), "" if b["closed"] else "OPEN")


if __name__ == "__main__":
    cad = Path(__file__).resolve().parent.parent
    name = "paperboy-housing-v4"
    run("flat")
    run("desk", "--save", str(cad / "source" / f"{name}.sc"), "--out", str(cad / "exports/step" / f"{name}.step"))
    for mode in ("print", "coupon"):
        run(mode, "--out", str(cad / "exports/stl" / f"{name}-{mode}.stl"))
