import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

PANEL_W, PANEL_H, PANEL_T = 170.2, 111.2, 1.25
ACTIVE_W, ACTIVE_H, BEZEL = 163.2, 97.92, 1.0
FIT = 0.3
WALL = 2.0
END = 2.4
X_BED = 90.0
X_FLOOR = X_BED - END
X_OPEN = -X_FLOOR
TILT = math.radians(18)
BAR_FWD, BAR_H = 13.0, 33.0
CHIN, TOP = 35.0, 7.0
H = PANEL_H + 2 * FIT + CHIN + TOP
T, INNER = 18.0, 12.0
BACK = INNER + WALL
WIN_Z = CHIN + FIT + PANEL_H / 2
WIN_W, WIN_H = ACTIVE_W + 2 * BEZEL, ACTIVE_H + 2 * BEZEL

HINGE_Y, HINGE_Z = 13.25, 100.0
BARREL_R, GAP = 2.8, 0.35
SOCKET_R = BARREL_R + GAP
OPEN_DEG = 30.45
STAND_FACE_DEG = 50.0
LIP_DEG = STAND_FACE_DEG + OPEN_DEG + 0.15
STAND_IN, STAND_OUT = 14.4 - HINGE_Y, T - HINGE_Y
_BETA = math.radians(OPEN_DEG) - TILT
_AXIS_HEIGHT = HINGE_Z * math.cos(TILT) - (HINGE_Y + BAR_FWD) * math.sin(TILT)
STAND_L = (_AXIS_HEIGHT + STAND_IN * math.sin(_BETA)) / math.cos(_BETA)

HOLDER_L, HOLDER_W, HOLDER_H = 77.7, 21.0, 19.5
HOLDER_Y, HOLDER_Z, HOLDER_X = -10.0, 10.4, -77.0
CELL_D, CELL_L = 18.5, 70.0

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
    return (y + BAR_FWD) * math.tan(TILT)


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


def outline(closed_hinge):
    lip = [T, polar(STAND_OUT / math.sin(math.radians(LIP_DEG)), LIP_DEG)[1]]
    hinge = [] if closed_hinge else [polar(SOCKET_R, -20), [HINGE_Y, HINGE_Z]]
    return [[-BAR_FWD, 0], [BACK, floor_out(BACK)], [BACK, HINGE_Z - 6], *hinge, lip,
            [T, H], [0, H], [0, BAR_H], [-BAR_FWD, BAR_H]]


def round_outline(body, x):
    round_edges(body + " large rounds", body, x, [(-BAR_FWD, BAR_H), (0, H), (T, H)], 4)
    round_edges(body + " foot round", body, x, [(-BAR_FWD, 0)], 2.5)
    round_edges(body + " chin blend", body, x, [(0, BAR_H)], 2)


def case():
    prism("Case", outline(False), X_OPEN, X_BED, "new", "Case")
    round_outline("Case", 0)
    prism("Interior", [[-11, floor_in(-11)], [INNER, floor_in(INNER)], [INNER, HINGE_Z - 9],
                       [8.5, HINGE_Z - 4], [8.5, HINGE_Z + 4.5], [INNER, HINGE_Z + 9],
                       [INNER, H - WALL], [WALL, H - WALL], [WALL, BAR_H - WALL],
                       [-11, BAR_H - WALL]], X_OPEN - 1, X_FLOOR, "cut", "Case")
    round_edges("Interior rounds", "Case", 0, [(-11, BAR_H - WALL), (WALL, H - WALL)], 2)

    x = [1, 0, 0]
    rod("Socket", SOCKET_R, [X_OPEN - 1, HINGE_Y, HINGE_Z], 86.15 - X_OPEN + 1, x, "cut", "Case")
    do("solid.cone", name="Socket cone", radius=SOCKET_R, top_radius=2.3, height=0.85,
       axis=x, base=[86.15, HINGE_Y, HINGE_Z], operation="cut", targets=["Case"])
    rod("Socket neck", 2.3, [86.9, HINGE_Y, HINGE_Z], 4, x, "cut", "Case")

    half_w, z0, z1 = WIN_W / 2, WIN_Z - WIN_H / 2, WIN_Z + WIN_H / 2
    box("Window", [-half_w, -1, z0], [half_w, 3, z1], "cut", "Case")
    do("solid.chamfer", name="Window bevel", body="Case", distance=0.8,
       edges=[[0, 0, z0], [0, 0, z1], [half_w, 0, WIN_Z], [-half_w, 0, WIN_Z]])


def interior():
    x = X_FLOOR + 0.5
    ptop = CHIN + 2 * FIT + PANEL_H
    prism("Panel top groove", [[1.7, ptop], [3.6, ptop], [3.6, ptop - 2.3], [5, ptop - 2.3],
                               [5, H - 1.7], [1.7, H - 1.7]], X_OPEN, x, "join", "Case")
    prism("Panel bottom groove", [[1.7, CHIN - 2], [5, CHIN - 2], [5, CHIN + 2.3],
                                  [3.6, CHIN + 2.3], [3.6, CHIN], [1.7, CHIN]], 60, x, "join", "Case")
    box("Panel end stop", [PANEL_W / 2 + FIT, 1.7, CHIN], [x, 3.3, ptop + 1], "join", "Case")

    for i, y in enumerate((-9.0, 5.0)):
        prism(f"Holder rib {i + 1}", [[y, floor_in(y) - 1], [y + 1.6, floor_in(y + 1.6) - 1],
                                      [y + 1.6, HOLDER_Z], [y, HOLDER_Z]], X_OPEN + 12, x, "join", "Case")
    prism("Holder stop", [[-0.8, floor_in(-0.8) - 1], [0.8, floor_in(0.8) - 1], [0.8, 27], [-0.8, 27]],
          HOLDER_X + HOLDER_L + 0.5, x, "join", "Case")
    prism("Wire trough", [[7.5, 33], [12.3, 33], [12.3, 34.2], [8.7, 34.2], [8.7, 37], [7.5, 37]],
          -10, x, "join", "Case")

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
        rod(f"Case magnet {side}", 5.1, [side * 70, T - 2.1, 136], 3, y, "cut", "Case")
        for z in (28, 78):
            rod(f"Stand magnet {side} {z}", 5.1, [side * 55, T - 2.1, z], 3, y, "cut", "Stand")
        k = side * 40
        rod(f"Keyhole entry {side}", 4.25, [k, 13.5, 124], 5, y, "cut", "Case")
        box(f"Keyhole slot {side}", [k - 2.1, 13.5, 124], [k + 2.1, 19, 132], "cut", "Case")
        box(f"Keyhole undercut {side}", [k - 4.25, 13.5, 124], [k + 4.25, 16, 132], "cut", "Case")


def stand():
    end = X_OPEN + 0.4
    face = STAND_OUT / math.tan(math.radians(STAND_FACE_DEG))
    rel = [[0, 0], [-0.49, -2.76], [STAND_IN, -5.7], [STAND_IN, -STAND_L], [2.75, -STAND_L],
           [STAND_OUT, 2 - STAND_L], [STAND_OUT, -face]]
    prism("Stand", [[HINGE_Y + y, HINGE_Z + z] for y, z in rel], end, X_BED, "new", "Stand")
    x = [1, 0, 0]
    rod("Barrel", BARREL_R, [end, HINGE_Y, HINGE_Z], 86 - end, x, "join", "Stand")
    do("solid.cone", name="Barrel cone", radius=BARREL_R, top_radius=1.8, height=1.0,
       axis=x, base=[86, HINGE_Y, HINGE_Z], operation="join", targets=["Stand"])
    rod("Barrel neck", 1.8, [87, HINGE_Y, HINGE_Z], 3, x, "join", "Stand")
    prism("Stand opening", [[-60, 53], [-35, 28], [35, 28], [60, 53], [35, 78], [-35, 78]],
          BACK, T + 1, "cut", "Stand", plane="Y face")


def cap():
    prism("Cap", outline(True), -X_BED, X_OPEN, "new", "Cap")
    round_outline("Cap", (X_OPEN - X_BED) / 2)
    x0, x1 = X_OPEN - 0.5, X_OPEN + 10
    for name, y0, y1, ceiling in (("chin", -8.5, 0, BAR_H - WALL), ("top", 5.3, 11.7, H - WALL)):
        box(f"Cap tongue {name}", [x0, y0, ceiling - 1.6], [x1, y1, ceiling - 0.2], "join", "Cap")
        ridge = [x1 - 2, y0, ceiling - 0.35]
        rod(f"Cap ridge {name}", 0.8, ridge, y1 - y0, [0, 1, 0], "join", "Cap")
        rod(f"Cap groove {name}", 1.0, [ridge[0], y0 - 0.3, ridge[2]], y1 - y0 + 0.6, [0, 1, 0], "cut", "Case")
    box("Cap locator", [x0, 10.2, 50], [X_OPEN + 6, 11.7, 62], "join", "Cap")
    prism("Cap panel foot", [[2.2, CHIN - 1.8], [5, CHIN - 1.8], [5, CHIN + 2.3], [3.6, CHIN + 2.3],
                             [3.6, CHIN], [2.2, CHIN]], x0, X_OPEN + 8, "join", "Cap")
    for z in (45, 130):
        box(f"Cap panel nub {z}", [x0, 2.2, z], [-PANEL_W / 2 - FIT, 3.4, z + 8], "join", "Cap")
    box("Cap pry notch", [X_OPEN - 0.9, 5, H - 1], [X_OPEN + 0.1, 13, H + 1], "cut", "Cap")


def lattice():
    half_w, z0 = WIN_W / 2, WIN_Z - WIN_H / 2
    for i in range(1, 5):
        z = z0 + i * WIN_H / 5
        box(f"Window prop {i}", [-half_w + 0.2, 0.9, z - 0.6], [half_w + 0.3, 1.9, z + 0.6], "join", "Case")
    for i, x in enumerate((45, 5, -35, -70)):
        box(f"Window tie {i}", [x - 0.6, 0.9, z0 - 0.3], [x + 0.6, 1.9, z0 + WIN_H + 0.3], "join", "Case")


def contents():
    box("Panel", [-PANEL_W / 2, WALL, CHIN + FIT], [PANEL_W / 2, WALL + PANEL_T, CHIN + FIT + PANEL_H], "new", "Panel")
    box("EE05", [EE_X0, EE_Y, EE_Z], [EE_X1, EE_Y + PCB_T, EE_Z + EE_H], "new", "EE05")
    box("Holder", [HOLDER_X, HOLDER_Y, HOLDER_Z],
        [HOLDER_X + HOLDER_L, HOLDER_Y + HOLDER_W, HOLDER_Z + HOLDER_H], "new", "Holder")


def paint():
    for bodies, color in ((["Case", "Cap"], "#d9d6cf"), (["Stand"], "#e8743b"), (["Panel"], "#f4f2ea"),
                          (["EE05"], "#2f8f4e"), (["Holder"], "#2f6fb4")):
        do("appearance.assign", bodies=bodies, color=color)


def build(mode):
    steps.clear()
    case()
    interior()
    right_end()
    stand()
    if mode != "coupon":
        cap()
    mounts()
    if mode in ("print", "coupon"):
        lattice()
        if mode == "coupon":
            for target in ("Case", "Stand"):
                box(f"{target} slice", [-X_BED - 1, -20, -5], [X_BED - COUPON_H, 25, H + 5], "cut", target)
        do("solid.move", name="Stand on right end", bodies=["Case", "Stand"], axis=[0, 1, 0],
           origin=[0, 0, 0], angle="90 deg", translate=[0, 0, X_BED])
        if mode == "coupon":
            return
        do("solid.move", name="Lay cap flat", bodies=["Cap"], axis=[0, 1, 0], origin=[0, 0, 0],
           angle="-90 deg", translate=[H, 40, X_BED])
        return
    contents()
    paint()
    do("parameters.add", name="stand_open", expression=f"{OPEN_DEG if mode == 'desk' else 0} deg")
    do("parameters.add", name="pose_tilt", expression=f"{18 if mode == 'desk' else 0} deg")
    do("solid.move", name="Open stand", bodies=["Stand"], axis=[1, 0, 0],
       origin=[0, HINGE_Y, HINGE_Z], angle="stand_open")
    do("solid.move", name="Table pose", bodies=["Case", "Stand", "Cap", "Panel", "EE05", "Holder"],
       axis=[1, 0, 0], origin=[0, -BAR_FWD, 0], angle="-pose_tilt", translate=[0, BAR_FWD, 0])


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
        print(f"  {b['name']:7} {b['volume_mm3'] / 1000:7.1f} cm3 ",
              " ".join(f"{p:.2f}..{q:.2f}" for p, q in zip(lo, hi)), "" if b["closed"] else "OPEN")


if __name__ == "__main__":
    cad = Path(__file__).resolve().parent.parent
    name = "paperboy-housing-v3"
    run("flat")
    run("desk", "--save", str(cad / "source" / f"{name}.sc"), "--out", str(cad / "exports/step" / f"{name}.step"))
    for mode in ("print", "coupon"):
        run(mode, "--out", str(cad / "exports/stl" / f"{name}-{mode}.stl"))
