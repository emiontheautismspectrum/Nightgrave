"""The Knight (docs/HERO_ART_SPEC.md). 24 x 24, side (facing right), front and back; production art since he replaced the
16 x 16 sprite of the first release.

The heaviest hero, a wall of armour: huge round pauldrons wider than the great helm, a glowing amber visor slit, a tall
amber plume, a torn dark cloak, a broadsword in the RIGHT hand and a kite shield with a gold tree crest on the
LEFT arm. In the side view the left arm is the far one (only the shield's gold edge shows behind the body), in the front
view the shield is at the right edge and the sword at the left, in the back view the other way round.

He is built from drawn parts, each stamped with its own 1 px dark outline (`_stamp`), so that overlapping plates stay
apart. The upper body moves over the legs as one heavy block; the helm, the plates, the plume and the cloak follow late.
Whole-pixel moves only. Light (the flash of a parry, embers) goes over the finished sprite, never over the body.

Palette: plate bone / moon / stone (three tones), trim gold / amber, its shaded side dry, plume gold / amber / ember, cloak
stone / stone_dark / fog. Moon and dry share the 10% accent budget; the warm colours stay under 0.22 (validate_palette.py).
"""
import math

import numpy as np

from . import canvas as C
from . import layers as L

W, H = 24, 24
SOLE = 22  # the soles' row; its outline is row 23, the feet line
LEG = {"B": "bone", "M": "moon", "S": "stone", "D": "stone_dark", "F": "fog", "K": "bg0", "A": "amber", "E": "ember",
       "G": "gold", "W": "dry"}

# ---------------------------------------------------------------- the parts: (x, y, rows)

HELM = {
    "side": (10, 3, [".BBBM.",
                     "BBBBBM",
                     "BBBBMS",
                     "BBKAAA",
                     "BBBBSM",
                     ".BBMS."]),
    "front": (9, 3, [".BBBM.",
                     "BBBBBM",
                     "BSSSSM",
                     "BAAAAS",
                     "BBSMBS",
                     ".BSMS."]),
    "back": (9, 3, [".BBBM.",
                    "BBBBBM",
                    "BBBBMM",
                    "BBBBMS",
                    "BBBMSS",
                    ".GGGA."]),
}
VISOR = {"side": (13, 6, 3), "front": (10, 6, 4)}  # the slit: first column, row, width
PLUME = {
    "side": (1, 1, [".........AAA..",
                    ".....AAAAGAAA.",
                    "...AAGGAAAAAAA",
                    "..AAAAEEAEEEA.",
                    ".AAEE.AE......",
                    ".AE..E........",
                    ".E............"]),
    "front": (10, 1, ["..AAAA.....",
                      ".AGGAAAA...",
                      "AAGAAAAAA..",
                      ".AAEEEAAAE.",
                      "......EAAE.",
                      "........AE.",
                      ".........E."]),
    "back": (10, 1, ["..AAAA.....",
                     ".AGGAAAA...",
                     ".AAGAAAAA..",
                     "..EAEEAAAE.",
                     "......EAAE.",
                     "........AE.",
                     ".........E."]),
}
PLUME_RUN = (0, 1, ["........AAAAA..",
                    "...AAAAAGGAAAA.",
                    ".AAAAGGAAAAAAA.",
                    "AAEEAAAEEEEE...",
                    "E...EE........."])
PAULDRON = {
    "side": (6, 8, ["..BBBB..",
                    ".BBBBBM.",
                    "BBBBBBMM",
                    "BBBBBMMS",
                    "GGBBMSGA",
                    ".AGGGA.."]),
    "l": (2, 8, ["..BBBB.",
                 ".BBBBBS",
                 "BBBBBBM",
                 "BBBBBMS",
                 "GGBBMGA",
                 ".AGGGA."]),
    "r": (15, 8, [".BBBM..",
                  "BBBBBM.",
                  "BBBBBMS",
                  "BBBBMSS",
                  "GGBMSGA",
                  ".AGGGA."]),
}
TORSO = {
    "side": (9, 9, ["...DDDD.",
                    "...BBBBM",
                    "...BBBBM",
                    "...BBBMS",
                    "..SBBMS.",
                    ".DDDDDD.",
                    ".DDDDDD."]),
    "front": (8, 9, ["DDDDDDDD",
                     "DFDDDFDD",
                     "BBBGGBMS",
                     ".BBGGMS.",
                     ".BBBBSS.",
                     ".DDDDDD.",
                     "BBBDDBSS"]),
    "back": (8, 9, [".BBBBMS.",
                    "DDDDDDDD",
                    "DDDDDDDD"]),
}
TABARD = (11, 15, ["DD", "DF", "DD", "DF", "GA"])
ARM = {  # the sword arm; its fist is on the last row
    "side": (9, 13, ["BBM...",
                     "BBBM..",
                     "SBBBBB",
                     ".SSBBS"]),
    "l": (3, 13, ["BBM", "BBM", "BBS"]),
    "r": (18, 13, ["BBM", "BBM", "BBS"]),
}
SWORD = {
    "side": (14, 14, [".G......",
                      ".GBB....",
                      ".AMBB...",
                      ".A.MBB..",
                      "....MBB.",
                      ".....MBB",
                      "......MB"]),
    "l": (2, 16, ["GGGGA", ".BM..", ".BM..", ".BM..", ".BM..", ".B..."]),
    "r": (18, 16, ["GGGGA", ".BM..", ".BM..", ".BM..", ".BM..", ".B..."]),
}
SHIELD = [".GGGGGA.",
          "GBBBBBMA",
          "GBBGBBMW",
          "GBGGGBMW",
          "GBGGGBSW",
          "GBBGBBSW",
          ".GBGBSW.",
          ".GBBBSW.",
          "..GBSW..",
          "...AW..."]
SHIELD_EDGE = (15, 9, ["GG..", "SSG.", "SDSG", "SDSG", "SDSG", "SDSG", "SDSG", "SSA.", "SA..", "A..."])  # seen past his chest;
# its outer rim is all gold: amber out there is the colour of the dash chevron, which the Knight does not have
SHIELD_IN = ["..GGGG", ".GSSSS", "GSDDDD", "GSDDDD", "GSDDDD", "GSDDDD", ".GSDDD", ".ASDDD", "..ASDD", "...AAA"]  # from behind
SHIELD_TURNED = [".GGA.",
                 "GBBMA",
                 "GBBMA",
                 "GGBMA",
                 "GBGMA",
                 "GGGSW",
                 "GBGSW",
                 ".GBSW",
                 ".GBW.",
                 "..AW."]  # raised in the side view
SHIELD_BACK = [".GGGGGG.",
               "GSSSSSDA",
               "GSSSSDDA",
               "GSSSDDDA",
               "GSSSDDDA",
               ".GSSDDA.",
               ".GSDDDA.",
               "..GDDA..",
               "...AA..."]  # raised in the back view: its inside
CLOAK = {
    "side": (3, 9, [".....SDD",
                    "....SDDD",
                    "...SDDFD",
                    "...SDFDD",
                    "..SDDFDD",
                    "..SDFDDD",
                    "..SDFDDD",
                    ".SDDFDD.",
                    ".SDFDDD.",
                    ".SDFDD..",
                    "SDDFDD..",
                    "SD.FDD..",
                    ".D..D..."]),
    "front": (4, 11, ["..SDDDDDDDDDDF..",
                      "..SDDDDDDDDDDF..",
                      ".SDDDDDDDDDDDDF.",
                      ".SDDDDDDDDDDDDF.",
                      ".SDDDDDDDDDDDDF.",
                      ".SDDDDDDDDDDDDF.",
                      "SDDDDDDDDDDDDDDF",
                      "SDFDDDDDDDDDDFDF",
                      "SD.FDDDDDDDDF.DF",
                      ".D..D.D..D.D..D."]),
    "back": (6, 11, [".SSDDDDDDFF.",
                     ".SDSDDDDFDF.",
                     ".SDDSSFFDDF.",
                     ".SDDDDDDDDF.",
                     ".SDFDDDDFDF.",
                     "SDDFDDSDFDDF",
                     "SDFDDDSDDFDF",
                     "SDFD.DSDDFDF",
                     ".D.D..D.D.D."]),
}
# The run has its own legs, cloak and tabard: every hem ends at least 2 px above the feet, so that both legs show.
CLOAK_HEM = {
    "side": (1, 9, ["......SDDDD",
                    "....SSDDDDD",
                    "...SDDDDFDD",
                    "..SDDDFFDDD",
                    ".SDDDFDDDDD",
                    "SDDDFDDDDDD",
                    "SDDFFDDDDDD",
                    "SDFDDDDDD..",
                    "D.DFDDD....",
                    "...DD......"]),
    "front": (4, 11, ["..SDDDDDDDDDDF..",
                      ".SDDDDDDDDDDDDF.",
                      ".SDDDDDDDDDDDDF.",
                      "SDDDDDDDDDDDDDDF",
                      "SDFD.DDDDDD.DFDF",
                      ".D..........D.D."]),
    "back": (6, 11, [".SSDDDDDDFF.",
                     ".SDDSFFDDDF.",
                     ".SDFDDDDFDF.",
                     "SDDFDDSDFDDF",
                     "SDFDDDSDDFDF",
                     ".D........D."]),
}
TABARD_RUN = (11, 15, ["DD", "GA"])
SWORD_RUN = ["GGGGA", ".BM..", ".BM..", ".BM..", ".B..."]  # from the front and from behind: its point swings away, clear of the feet
# One leg at the 8 phases of a cycle: 0 the heel strikes, 1 the weight comes on, 2 and 3 he passes over it, 4 it pushes off
# behind him, 5 it leaves the ground, 6 it swings past the other one, 7 the knee is up in front. The other leg is 4 phases on.
# The boot has a light rim and a shaded toe, and stands out from the shin by a narrow, half dark ankle. Its sole is never all
# dark: under it lies the black contact shadow. Drawn in the tones of the near leg; `_far` takes them one palette step down.
STRIDE = ((10, 16, ["BBBM.....",
                    ".BBBM....",
                    "..BBBM...",
                    "...BBM...",
                    "....BS...",
                    "....BBBB.",
                    "....BBBMM"]),
          (10, 16, ["BBBM...",
                    ".BBBM..",
                    ".BBBM..",
                    "..BBM..",
                    "..BS...",
                    "..BBBB.",
                    "..BBBMM"]),
          (10, 16, ["BBBM.",
                    "BBBM.",
                    "BBBM.",
                    "BBM..",
                    "BS...",
                    "BBBB.",
                    "BBBMM"]),
          (7, 16, ["...BBBM",
                   "..BBBM.",
                   ".BBBM..",
                   ".BBM...",
                   ".BS....",
                   "BBBB...",
                   "BBBMM.."]),
          (4, 16, [".....BBBM",
                   "....BBBM.",
                   "...BBBM..",
                   "..BBM....",
                   ".BS......",
                   "BBBB.....",
                   ".BBMM...."]),
          (3, 16, ["......BBBM",
                   "....BBBBM.",
                   "..BBBBM...",
                   ".BS.......",
                   "BBB.......",
                   "BBM......."]),
          (5, 16, [".....BBBM",
                   "...BBBBM.",
                   "..BBBM...",
                   "BBBB.....",
                   "BBMM....."]),
          (10, 16, [".BBBM..",
                    "..BBBM.",
                    "..BS...",
                    "..BBBB.",
                    "..BBBMM"]))
SHIN = ["BBBM", "BBBM", "BBBM", "BBBM", ".BS."]
LIFT = (1, 2, 2, 1)  # px, of the foot in the air seen from the front or from behind: it stays in the last 4 rows
TONES = {"near": ("bone", "bone", "moon"), "far": ("moon", "stone", "stone_dark"), "right": ("bone", "bone", "stone")}


def _part(spec, dx=0, dy=0):
    """A part as a full canvas, moved by whole pixels."""
    a = C.new(W, H)
    x, y, rows = spec
    C.paste(a, C.from_ascii(rows, LEG), x + dx, y + dy)
    return a


def _stamp(dst, src):
    """Paste a part with its own dark outline: overlapping plates stay apart."""
    C.paste(dst, C.outline(src, "bg0"), 0, 0)


def _columns(a, dys):
    """Every column moved up by dys[x] whole pixels (cloth and feathers that fly)."""
    return L.shift_rows(a.T, [-d for d in dys]).T


# ---------------------------------------------------------------- what moves on its own

def _plume(view, phase=0.0, amp=1.0, dx=0, dy=0, table=None):
    """The plume, fixed at the crest of the helm: a wave runs down to its tip."""
    a = _part(table or PLUME[view], dx, dy)
    root, reach = (13 + dx, -12) if view == "side" else (11 + dx, 9)
    ts = [max(0.0, (x - root) / reach - 0.15) for x in range(W)]
    room = int(min(y for y in range(H) if (a[y] != C.T).any())) - 1  # it never leaves the frame: row 0 is for its outline
    return _columns(a, [min(room, int(round(amp * 1.5 * t * math.sin(phase - 3.2 * t)))) for t in ts])


def _cloak(view, phase=0.0, amp=1.0, dx=0, dy=0, table=None, fly=0.0):
    """The torn cloak, fixed at the shoulders: its folds swing, its hem follows late. fly: the hem lifts (px)."""
    a = _part(table or CLOAK[view], dx, dy)
    a = L.shift_rows(a, L.sway(H, 12, 20, amp, 16, phase))
    if fly:
        far = [max(0.0, (9 - x) / 9) if view == "side" else max(0.0, abs(x - 11.5) - 4) / 5 for x in range(W)]
        a = _columns(a, [int(round(fly * f * (1 + 0.6 * math.sin(phase * 2 - x)))) for x, f in enumerate(far)])
    return a


def _leg_side(hip, foot, lift, tones, top=15, knee=0.8):
    """One armoured leg from the hip to a boot whose heel is at column `foot`."""
    a = C.new(W, H)
    b0, b1, b2 = tones
    y1 = SOLE - 2 - lift
    for y in range(top, y1 + 1):
        t = (y - top) / max(1, y1 - top)
        x = int(round(hip + (foot - hip) * t + knee * math.sin(math.pi * t)))
        w = 4 if t < 0.55 else 3
        for k in range(w):
            C.put(a, x + k, y, b0 if k < w - 2 else b1 if k == w - 2 else b2)
    for k in range(4):
        C.put(a, foot + k, SOLE - 1 - lift, b0 if k < 3 else b1)
    for k in range(5):
        C.put(a, foot + k, SOLE - lift, b0 if k < 2 else b1 if k < 4 else b2)
    return a


def _leg_front(x, lift, tones, toe, top=15):
    """One leg seen from the front or from behind; toe: how far the boot reaches to the left of the shin."""
    a = C.new(W, H)
    b0, b1, b2 = tones
    for y in range(top, SOLE - 1 - lift):
        w = 4 if y < top + 3 else 3
        for k in range(w):
            C.put(a, x + k, y, b0 if k < w - 2 else b1 if k == w - 2 else b2)
    for k in range(4):
        C.put(a, x + k, SOLE - 1 - lift, b0 if k < 2 else b1 if k == 2 else b2)
    for k in range(5):
        C.put(a, x + k - toe, SOLE - lift, b0 if k < 2 else b1 if k < 4 else b2)
    return a


def _far(a):
    """The far leg: every tone one step darker. (Its moon is an accent: the front view uses nearly all of the 10% of a frame.)"""
    return C.recolor(a, {"bone": "moon", "moon": "stone", "stone": "stone_dark"})


def _run_leg(view, side, p):
    """One leg of the run at phase p (of 8). side: 0 the near leg or the one on the left, 1 the far leg or the one on the right."""
    if view == "side":
        x, y, rows = STRIDE[p]
        a = _part((x + side, y, rows))
        return _far(a) if side else a
    # from the front and from behind: the foot on the ground is lit, the other one is pulled up and in the shade
    x, lift = (7, 12)[side], 0 if p < 4 else LIFT[p - 4]
    a = _part((x, SOLE - 1 - lift - len(SHIN), SHIN))
    C.paste(a, _part((x, SOLE - 1 - lift, ["BBBB"])), 0, 0)
    C.paste(a, _part((x, SOLE - lift, [".BBM"]) if p == 6 else (x - 1 + side, SOLE - lift, ["BBBMM"])), 0, 0)  # (6: the toe hangs)
    return a if p < 4 else _far(a)


def _glint(a, view, k, dx=0, dy=0):
    """The light in the visor slit: the glint is at its k-th pixel (outside the slit: none)."""
    if view in VISOR:
        x, y, w = VISOR[view]
        if 0 <= k < w:
            C.put(a, x + k + dx, y + dy, "gold")
    return a


# ---------------------------------------------------------------- one frame of each view, without the last outline

def _side(by=0, lean=0, head=(0, 0), near=(0, 0), legs=((8, 7, 0), (11, 13, 0)), plume=None, cloak=None, glint=-1,
          arm=(0, 0), sword=(0, 0), edge=(0, 0), shield=None, stride=None):
    """by, lean: the upper body sinks, leans forward; head, near, arm, sword, edge: extra moves of the helm, the pauldron, the
    sword arm, the sword and the far shield (None: he has lost it); legs: (hip, foot, lift) near and far; shield: (x, y) = it is raised in front;
    stride: the phase of the near leg (0 to 7), the legs of the run instead of `legs`."""
    a = C.new(W, H)
    _stamp(a, _cloak("side", dx=lean, dy=by, **(cloak or {})))
    if shield is None and edge is not None:
        x, y, rows = SHIELD_EDGE
        _stamp(a, _part((x, y, rows if stride is None else rows[:-1]), lean + edge[0], by + edge[1]))  # (its point would blink between the legs)
    if stride is None:
        _stamp(a, _leg_side(*legs[1], TONES["far"], top=15 + by))
        _stamp(a, _leg_side(*legs[0], TONES["near"], top=15 + by))
    else:
        for side in (1, 0):
            _stamp(a, _run_leg("side", side, (stride + 4 * side) % 8))
    _stamp(a, _part(TORSO["side"], lean, by))
    hx, hy = lean + head[0], by + head[1]
    _stamp(a, _plume("side", dx=hx, dy=hy, **(plume or {})))
    helm = _glint(_part(HELM["side"], hx, hy), "side", glint, hx, hy)
    _stamp(a, helm)
    ax, ay = lean + arm[0], by + arm[1]
    _stamp(a, _part(SWORD["side"], ax + sword[0], ay + sword[1]))
    _stamp(a, _part(ARM["side"], ax, ay))
    _stamp(a, _part(PAULDRON["side"], lean + near[0], by + near[1]))
    if shield is not None:
        _stamp(a, _part((*shield, SHIELD_TURNED)))
    return a


def _legs(view, legs, stride, by, a):
    """Both legs seen from the front or from behind; stride: like in `_side`, the phase of the leg on the left."""
    for side in (0, 1):
        _stamp(a, _leg_front(*legs[side], TONES["right"], 1 - side, top=15 + by) if stride is None
               else _run_leg(view, side, (stride + 4 * side) % 8))


def _front(by=0, head=(0, 0), left=(0, 0), right=(0, 0), legs=((7, 0), (13, 0)), plume=None, cloak=None, glint=-1,
           arm=(0, 0), sword=(0, 0), shield=(14, 11), stride=None):
    a = C.new(W, H)
    _stamp(a, _cloak("front", dy=by, **(cloak or {})))
    _legs("front", legs, stride, by, a)
    _stamp(a, _part(TORSO["front"], 0, by))
    _stamp(a, _part(TABARD if stride is None else TABARD_RUN, 0, by))
    hx, hy = head[0], by + head[1]
    _stamp(a, _plume("front", dx=hx, dy=hy, **(plume or {})))
    ax, ay = arm[0], by + arm[1]
    _stamp(a, _part(SWORD["l"] if stride is None else (*SWORD["l"][:2], SWORD_RUN), ax + sword[0], ay + sword[1]))
    _stamp(a, _part(ARM["l"], ax, ay))
    _stamp(a, _part(PAULDRON["l"], left[0], by + left[1]))
    _stamp(a, _part(PAULDRON["r"], right[0], by + right[1]))
    _stamp(a, _glint(_part(HELM["front"], hx, hy), "front", glint, hx, hy))
    _stamp(a, _part((shield[0], shield[1] + by, SHIELD)))
    return a


def _back(by=0, head=(0, 0), left=(0, 0), right=(0, 0), legs=((7, 0), (13, 0)), plume=None, cloak=None, arm=(0, 0),
          sword=(0, 0), shield=(1, 10), stride=None, glint=-1):  # glint: for the other views only
    a = C.new(W, H)
    _stamp(a, _part((shield[0], shield[1] + by, SHIELD_IN)))
    _legs("back", legs, stride, by, a)
    ax, ay = arm[0], by + arm[1]
    _stamp(a, _cloak("back", dy=by, **(cloak or {})))
    _stamp(a, _part(SWORD["r"] if stride is None else (*SWORD["r"][:2], SWORD_RUN), ax + sword[0], ay + sword[1]))
    _stamp(a, _part(ARM["r"], ax, ay))
    _stamp(a, _part(TORSO["back"], 0, by))
    _stamp(a, _part(PAULDRON["l"], left[0], by + left[1]))
    _stamp(a, _part(PAULDRON["r"], right[0], by + right[1]))
    hx, hy = head[0], by + head[1]
    _stamp(a, _part(HELM["back"], hx, hy))
    _stamp(a, _plume("back", dx=hx, dy=hy, **(plume or {})))
    return a


def _finish(a):
    return C.outline(a, "bg0")


def _light(a, pts):
    """Light over the finished sprite: {colour: [(x, y), ...]}. It never covers the body, only the outline and the air."""
    for col, at in pts.items():
        for x, y in at:
            if 0 <= x < W and 0 <= y < H and a[y, x] in (C.T, C.ci("bg0")):
                C.put(a, x, y, col)
    return a


# ---------------------------------------------------------------- idle and run

def idle(view):
    """A slow breath: the chest sinks, then the helm, then the plates; plume and cloak sway; a glint runs along the slit."""
    frames = []
    for i in range(6):
        ph = i / 6 * 2 * math.pi
        by = (0, 0, 1, 1, 1, 0)[i]
        late = (0, -1, 0, 0, 0, 0)[i] if by == 0 else (-1, 0, 0)[i - 2]  # the plates follow the chest one frame later
        pose = {"by": by, "plume": {"phase": ph}, "cloak": {"phase": ph, "amp": 1.0}, "glint": (-1, 0, 1, 2, 3, -1)[i]}
        if view == "side":
            a = _side(near=(0, late), **pose)
        else:
            a = (_front if view == "front" else _back)(left=(0, late), right=(0, late), **pose)
        frames.append(_finish(a))
    return frames


def run(view):
    """A plodding step: he drops onto each foot, the helm nods a frame later, the plates rock, plume and cloak trail. Four beats in
    8 frames: contact (0), passing (2), contact on the other leg (4), passing (6); the body is 1 px higher while he passes."""
    frames = []
    for i in range(8):
        ph = i / 8 * 2 * math.pi
        by = (1, 1, 0, 0)[i % 4]
        nod = (0, 0, 1, 0)[i % 4]
        cloak = {"table": CLOAK_HEM[view]}
        if view == "side":
            swing = int(round(math.sin(ph + 0.8)))
            a = _side(by=by, lean=1, head=(0, nod), near=(0, (0, 0, 1, 0)[i % 4]), stride=i, arm=(-max(0, swing), min(0, swing) - by),
                      edge=(max(0, swing), min(0, swing)),  # (never drawn back behind his chest: it is all that shows of the shield)
                      plume={"table": PLUME_RUN, "phase": 2 * ph, "amp": 1.3}, cloak={**cloak, "phase": 2 * ph, "amp": 1.0, "fly": 1.6})
        else:
            roll = (0, 0, 1, 0, 0, 0, -1, 0)[i]  # one shoulder follows the body down a frame later
            fig = _front if view == "front" else _back
            sword_side = max(0, roll) if view == "front" else max(0, -roll)
            a = fig(by=by, head=(0, nod), left=(0, max(0, roll)), right=(0, max(0, -roll)), stride=i, arm=(0, sword_side),
                    shield=(15, 10 + abs(roll)) if view == "front" else (1, 9 + max(0, roll)),  # carried 1 px higher than at rest
                    plume={"phase": 2 * ph, "amp": 1.4}, cloak={**cloak, "phase": ph, "amp": 1.0, "fly": 1.2})
        frames.append(_finish(a))
    return frames


# ---------------------------------------------------------------- parry and dash

def _blaze(a, amount):
    """The shield lights up: 2 = its face is all bone and its rim gold, 1 = the shaded half only."""
    return C.recolor(a, {"moon": "bone", "stone": "bone", "dry": "amber", **({"amber": "gold"} if amount == 2 else {})})


FLASH = {  # light round the raised shield: (at the hit, fading)
    "side": ({"gold": [(23, y) for y in (6, 7, 9, 11, 13, 14)] + [(21, 4), (22, 5), (22, 16), (21, 17)], "bone": [(23, 8), (23, 10), (23, 12), (19, 4), (22, 3), (22, 18)]},
             {"amber": [(23, 5), (23, 9), (23, 14), (21, 3), (21, 19)], "bone": [(23, 11), (22, 4), (22, 17)]}),
    "front": ({"gold": [(6, 9), (17, 9), (6, 13), (17, 13), (7, 17), (16, 17), (8, 6), (15, 6)], "bone": [(6, 11), (17, 11), (6, 15), (17, 15), (5, 7), (18, 7), (11, 20), (12, 20)]},
              {"amber": [(5, 8), (18, 8), (5, 14), (18, 14), (8, 19), (15, 19)], "bone": [(5, 11), (18, 11), (11, 21), (12, 21)]}),
    "back": ({"gold": [(0, 2), (0, 3), (0, 4), (0, 5)], "bone": [(x, 0) for x in range(2, 8)] + [(1, 1), (8, 1)]},
             {"amber": [(0, 3), (0, 4)], "bone": [(x, 0) for x in range(3, 7)]}),
}


def _parry_side(k):
    x, y = ((17, 6), (18, 6), (17, 7), (16, 9))[k]
    a = _side(by=(0, 0, 1, 1)[k], lean=(1, 1, 1, 0)[k], near=((1, -1), (1, 0), (1, 0), (0, 0))[k],
              legs=((8, 6, 0), (11, (15, 15, 15, 14)[k], 0)), arm=((-3, 1), (-3, 0), (-3, 0), (-1, 0))[k], shield=(24, 0), glint=(2, 1, 0, -1)[k],
              plume={"phase": (3.5, 4.5, 5.5, 6.5)[k], "amp": 1.6}, cloak={"phase": (0.6, 1.4, 2.6, 3.5)[k], "amp": 1.8, "fly": (2, 1, 0, 0)[k]})
    if k < 3:  # the far arm holds it out
        _stamp(a, _part((15, y + 4, ["MS", "SD"])))
    s = _part((x, y, SHIELD_TURNED))
    _stamp(a, _blaze(s, 2 - k) if k < 2 else s)
    return a


def _parry_front(k):
    x, y = ((8, 8), (8, 9), (8, 10), (11, 10))[k]
    a = _front(by=(0, 0, 1, 1)[k], head=(0, (-1, -1, -1, 0)[k]), right=((-2, 1), (-2, 0), (-2, 0), (-1, 0))[k],
               legs=(((7, 0), (13, 0)) if k == 3 else ((6, 0), (14, 0))), arm=((-1, -1), (-1, 0), (-1, 0), (0, 0))[k], shield=(24, 0), glint=(1, 2, 3, -1)[k],
               plume={"phase": (3.5, 4.5, 5.5, 6.5)[k], "amp": 1.6}, cloak={"phase": (0.6, 1.4, 2.6, 3.5)[k], "amp": 1.2, "fly": (3, 2, 1, 0)[k]})
    s = _part((x, y, SHIELD))
    _stamp(a, _blaze(s, 2 - k) if k < 2 else s)
    return a


def _parry_back(k):
    x, y = (1, (1, 1, 2, 5)[k])
    a = C.new(W, H)
    s = _part((x, y, SHIELD_BACK))
    _stamp(a, C.recolor(s, {"amber": "gold"}) if k == 0 else s)
    C.paste(a, _back(by=(0, 0, 1, 1)[k], head=((1, 0), (1, 0), (1, 0), (0, 0))[k], left=((0, 2), (0, 2), (0, 1), (0, 0))[k], right=((0, 1), (0, 0), (0, 0), (0, 0))[k],
                     legs=(((7, 0), (13, 0)) if k == 3 else ((6, 0), (14, 0))), shield=(24, 0), arm=((0, 1), (0, 0), (0, 0), (0, 0))[k],
                     plume={"phase": (3.5, 4.5, 5.5, 6.5)[k], "amp": 1.6}, cloak={"phase": (0.6, 1.4, 2.6, 3.5)[k], "amp": 1.4, "fly": (2, 1, 0, 0)[k]}), 0, 0)
    C.paste(a, _part((x + 2, y + 4, ["BBBM", "BMMK"][:(2, 2, 2, 1)[k]])), 0, 0)  # the forearm in its straps
    return a


def parry(view):
    """The shield is up towards the aim from the first tick (a parry has no wind-up: the pulse starts at once): the hit in a
    bone and gold flash (1), the light fades (2), it stands there (3) and comes back (4)."""
    fig = {"side": _parry_side, "front": _parry_front, "back": _parry_back}[view]
    frames = [_finish(fig(k)) for k in range(4)]
    for k in (0, 1):
        _light(frames[k], FLASH[view][k])
    return frames


THRUST = (15, 12, ["G.......",
                   "GBBBBBB.",
                   "ABMMMMMB",
                   "A......."])
ARM_THRUST = (10, 12, ["BBBBB.",
                       "BBBBBB",
                       ".SSSS."])
CLOAK_DASH = ((0, 8, ["......SDDDD",
                      "...SSDDDDDD",
                      ".SSDDDFFDDD",
                      ".DDDFFDDDDD",
                      "SDDFDDDDDD.",
                      ".DDDDFFDD..",
                      "..SDDDDD...",
                      "....DDD...."]),
              (0, 8, ["...SSSDDDDD",
                      "SSSDDDDDDDD",
                      ".DDDDFFFDDD",
                      "SSDFFDDDDDD",
                      ".DDDDDFFDD.",
                      "SSDDFFDDD..",
                      ".DDDDDDD...",
                      "SS.DD......"]),
              (1, 9, ["......SDDD",
                      "....SDDDDD",
                      "..SSDDDDDD",
                      ".SDDDFDDDD",
                      ".SDDFDDDD.",
                      "SDDFDDDDD.",
                      "SDDFDDDD..",
                      ".SDDFDD...",
                      ".D.DFD....",
                      "...D......"]))
PLUME_DASH = (0, 2, [".AAA...AAAAA..",
                     "AAAAAAAAGGGAA.",
                     ".EEAAAGGAAAAA.",
                     "E..EEEEEAEE..."])
PLUME_UP = ((9, 1, ["...A..",
                    ".A.AE.",
                    ".AAAE.",
                    "AAGAAE",
                    "AGGAAE",
                    ".AGAA."]),
            (9, 1, ["..A...",
                    "..AA.E",
                    "A.AAE.",
                    "AAGGAE",
                    "AAGGAA",
                    ".AAAA."]),
            (10, 2, ["..AAA...",
                     ".AGGAAE.",
                     "AAGAAAAE",
                     ".AAAEEAE"]))
CLOAK_WINGS = ((1, 6, ["...SDD..........DDF...",
                       ".SDDDDDDDDDDDDDDDDDDF.",
                       "SDDFDDDDDDDDDDDDDDFDDF",
                       "SDFDDDDDDDDDDDDDDDDFDF",
                       "SD.DDDDDDDDDDDDDDDD.DF",
                       ".D..DDDDDDDDDDDDDD..D."]),
               (1, 6, ["..SDDDDDDDDDDDDDDDDF..",
                       ".SDDFDDDDDDDDDDDDFDDF.",
                       "SDDFDDDDDDDDDDDDDDFDDF",
                       "SDFDDDDDDDDDDDDDDDDFDF",
                       "SD.DDDDDDDDDDDDDDDD.DF",
                       "SDFDDDDDDDDDDDDDDDDFDF",
                       ".D.DDDDDDDDDDDDDDDD.D.",
                       "D...DDDDDDDDDDDDDD...D"]),
               (1, 9, [".SDDDDDDDDDDDDDDDDDDF.",
                       "SDDFDDDDDDDDDDDDDDFDDF",
                       "SDFDDDDDDDDDDDDDDDDFDF",
                       "SD.DDDDDDDDDDDDDDDD.DF",
                       ".D..DDDDDDDDDDDDDD..D."]))
PLUME_BACK = ((10, 1, [".AAA..",
                       "AGGAA.",
                       "AAGAAE",
                       ".AAAE.",
                       ".AAE..",
                       ".AAE..",
                       "..E..."]),
              (10, 0, [".AAA.",
                       "AGGAE",
                       "AAGAE",
                       ".AAAE",
                       ".AAE.",
                       ".AAE.",
                       "..AE.",
                       "..E.."]),
              (10, 1, [".AAAA...",
                       "AAGGAAA.",
                       ".AAAAAAE",
                       "..EEAAAE",
                       "....EAE.",
                       ".....AE.",
                       "......E."]))
CLOAK_TAIL = ((6, 11, [".SSDDDDDDFF.",
                       ".SDDSDDFDDF.",
                       "SDDDSDDFDDDF",
                       "SDFDDDDDDFDF",
                       "SDFDDSDDDFDF",
                       "SDFDDSDFDFDF",
                       ".SDFDDDFDDF.",
                       ".SDFDD.FDDF.",
                       ".SD.DD..DF..",
                       "..D..D..D..."]),
              (7, 11, ["SSDDDDDDFF",
                       "SDDSDDFDDF",
                       "SDFDDDDFDF",
                       "SDFDSDDFDF",
                       "SDFDSDDFDF",
                       ".SDFDDFDF.",
                       ".SDFDDFDF.",
                       ".SDFDDFDF.",
                       "..SDDDDF..",
                       "..SD.DDF..",
                       "..D..DF...",
                       ".....D...."]),
              (5, 11, ["..SSDDDDDDFF..",
                       ".SDDSDDDFDDDF.",
                       ".SDDSDDDFDDDF.",
                       "SDDFDDDDDDFDDF",
                       "SDFDDDSDDDDFDF",
                       "SDFDDDSDDDDFDF",
                       "SD.DD.DD.DD.DF",
                       ".D..D..D..D.D."]))


def _dash_side(k):
    a = C.new(W, H)
    lean, by = ((1, 2), (3, 3), (1, 2))[k]
    _stamp(a, _part(CLOAK_DASH[k], (1, 2, 1)[k], by - 1))
    _stamp(a, _part(SHIELD_EDGE, lean, by - 1))
    legs = (((8, 4, 0), (12, 13, 1)), ((9, 2, 0), (13, 17, 0)), ((8, 6, 0), (12, 15, 0)))[k]
    _stamp(a, _leg_side(*legs[1], TONES["far"], top=15 + by))
    _stamp(a, _leg_side(*legs[0], TONES["near"], top=15 + by))
    _stamp(a, _part(TORSO["side"], lean, by))
    hx, hy = lean + (1, 1, 0)[k], by + (0, 0, 1)[k]
    _stamp(a, _plume("side", dx=hx - (k < 2), dy=hy - 1, table=PLUME_DASH if k < 2 else PLUME_RUN, phase=k * 2.0, amp=0.8))
    _stamp(a, _glint(_part(HELM["side"], hx, hy), "side", (0, 2, -1)[k], hx, hy))
    if k == 1:
        _stamp(a, _part(THRUST, lean - 3, by))
        _stamp(a, _part(ARM_THRUST, lean - 1, by))
    else:
        _stamp(a, _part(SWORD["side"], lean, by - 1 + (0, 0, -1)[k]))
        _stamp(a, _part(ARM["side"], lean, by - 1))
    _stamp(a, _part(PAULDRON["side"], lean, by))
    return a


def _dash_front(k):
    """A lunge towards the player: he crouches low behind his shield, the cloak opens like wings behind him."""
    a = C.new(W, H)
    by = (2, 4, 2)[k]
    _stamp(a, _part(CLOAK_WINGS[k], 0, (1, 1, 0)[k]))
    legs = (((6, 1), (14, 0)), ((4, 0), (16, 0)), ((6, 0), (14, 0)))[k]
    _stamp(a, _leg_front(*legs[0], TONES["right"], 1, top=15 + by))
    _stamp(a, _leg_front(*legs[1], TONES["right"], 0, top=15 + by))
    _stamp(a, _part(TORSO["front"], 0, by))
    _stamp(a, _part((TABARD[0], TABARD[1], TABARD[2][:(5, 3, 5)[k]]), 0, by))
    hy = by + (0, 1, 1)[k]
    _stamp(a, _plume("front", table=PLUME_UP[k], dy=(0, 2, 1)[k], amp=0))
    _stamp(a, _part((2, 16, ["GGGGA", ".BM..", ".BM..", ".B..."]), (0, -1, 0)[k], (1, 2, 1)[k]))
    _stamp(a, _part(ARM["l"], (0, -1, 0)[k], (1, 2, 1)[k]))
    _stamp(a, _part(PAULDRON["l"], (0, -1, 0)[k], by))
    _stamp(a, _part(PAULDRON["r"], (0, 1, 0)[k], by))
    _stamp(a, _glint(_part(HELM["front"], 0, hy), "front", (0, 2, -1)[k], 0, hy))
    _stamp(a, _part(((13, 12, 14)[k], (12, 12, 12)[k], SHIELD)))
    return a


def _dash_back(k):
    """A lunge away from the player: the cloak and the plume stream back towards him."""
    a = C.new(W, H)
    by = (1, 0, 1)[k]
    _stamp(a, _part((1, 9 + by - (k == 1), SHIELD_IN)))
    legs = (((7, 0), (13, 2)), ((7, 1), (14, 0)), ((6, 0), (14, 0)))[k]
    _stamp(a, _leg_front(*legs[0], TONES["right"], 1, top=15 + by))
    _stamp(a, _leg_front(*legs[1], TONES["right"], 0, top=15 + by))
    _stamp(a, _part(SWORD["r"], 0, by + (0, -2, 0)[k]))
    _stamp(a, _part(ARM["r"], 0, by + (0, -2, 0)[k]))
    _stamp(a, _part(CLOAK_TAIL[k], 0, by))
    _stamp(a, _part(TORSO["back"], 0, by))
    _stamp(a, _part(PAULDRON["l"], (0, 1, 0)[k], by))
    _stamp(a, _part(PAULDRON["r"], (0, -1, 0)[k], by))
    _stamp(a, _part(HELM["back"], 0, by + 1))
    C.paste(a, _plume("back", table=PLUME_BACK[k], dy=by + (0, 1, 1)[k], amp=0), 0, 0)  # over the helm, not cut out of it
    return a


def dash(view):
    """A lunge: he throws himself forward (1), full stretch with the cloak streaking behind (2), the landing (3)."""
    fig = {"side": _dash_side, "front": _dash_front, "back": _dash_back}[view]
    return [_finish(fig(k)) for k in range(3)]


# ---------------------------------------------------------------- death (side only)

KNEEL = (5, 18, ["...BBBBBM...",
                 "..BBBMBBBM..",
                 ".SBBM.SBBM..",
                 "BBMS...BBM..",
                 "BBBM...BBBMS"])
PLANTED = (17, 8, ["..G..",
                   "..W..",
                   "GGGGA",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM..",
                   ".BM.."])
GRIP = (11, 14, ["BB....",
                 "BBBBB.",
                 "..SSBB"])
FALLEN_PLATE = (6, 18, ["..BBBB..",
                        ".BBBBBM.",
                        "BBBBBMSS",
                        "GGBBMSGA",
                        ".AGGGGA."])
HEAP = ((2, 17, ["....SDDDDF......",
                 "..SDDDFDDDF.....",
                 ".SDDFDDDFDDDF...",
                 ".SDFDDSDDFDDDF..",
                 "SDFDDSDDDDFDDDF.",
                 "SDDDFDDSDDDFDDFD"]),
        (2, 19, ["...SDDFDDDF.....",
                 ".SDDFDDSDFDDF...",
                 "SDFDDSDDDDFDDDF.",
                 "SDDDFDDSDDDFDDFD"]),
        (2, 20, ["..SDDFDDDDF.....",
                 "SDFDDSDDDDFDDDF.",
                 "SDDDFDDSDDDFDDFD"]))
STUB = ((4, 2, ["...AA..",
                ".AAGAA.",
                "EAAEEA.",
                "E.E...."]),
        (6, 3, ["..A..",
                "EAAA.",
                ".E.E."]))


def _embers(pts):
    """Motes of the plume: every third one gold, amber, ember."""
    out = {"gold": [], "amber": [], "ember": []}
    for k, p in enumerate(pts):
        out[("amber", "ember", "gold")[k % 3]].append(p)
    return out


def _helm(dx, dy, slit):
    """The helm on its own; slit: the colour that is left in the visor."""
    return C.recolor(_part(HELM["side"], dx, dy), {"amber": slit})


def _dying(k):
    """The living half of the death: 1 staggers, the shield is flung back; 2 falls to his knees and holds on to the planted sword;
    3 the head sinks, the great pauldron slides off and rolls away in front of him."""
    a = C.new(W, H)
    if k == 1:
        _stamp(a, _part((0, 10, SHIELD)))  # flung back; it lies there to the end
        C.paste(a, _side(by=1, lean=-1, head=(-1, 0), near=(0, 1), legs=((8, 5, 0), (11, 13, 0)), arm=(1, -1), edge=None,
                         plume={"phase": 2.6, "amp": 2.2}, cloak={"phase": 1.0, "amp": 1.0}), 0, 0)
        return a
    by = (4, 6)[k - 2]
    _stamp(a, _part((0, 13, SHIELD)))
    _stamp(a, _cloak("side", dy=by, phase=(0.5, 2.5)[k - 2], amp=0.8))
    _stamp(a, _part(PLANTED, 1))
    _stamp(a, _part(KNEEL, 1))
    _stamp(a, _part(TORSO["side"], (0, 1)[k - 2], by))
    hx, hy = (0, 2)[k - 2], by + (0, 1)[k - 2]
    _stamp(a, _plume("side", dx=hx, dy=hy, phase=4.0) if k == 2 else _part(STUB[0], 1, 6))
    _stamp(a, _helm(hx, hy, ("amber", "ember")[k - 2]))
    if k == 2:
        _stamp(a, _part(GRIP, 1, 1))
        _stamp(a, _part(PAULDRON["side"], 0, by + 1))
    else:
        _stamp(a, _part((10, 15, ["BBBM.", "BBBBM", ".BBMS"])))  # the bare shoulder
        _stamp(a, _part(GRIP, 1, 3))
        _stamp(a, _part(PAULDRON["side"], 0, by + 2))
    return a


def _relics(k):
    """What is left (4 the armour comes apart, 5 to 7 it lies still): cloak, shield, pauldron, helm and the planted sword,
    each with its own silhouette."""
    a = C.new(W, H)
    _stamp(a, _part((0, 13, SHIELD)))
    _stamp(a, _part(PLANTED, 1))
    _stamp(a, _part(HEAP[min(2, k - 4)]))
    _stamp(a, _part(FALLEN_PLATE, 2, 0) if k == 4 else _part((13, 20, ["BBBM.", "BBBMS", "GGMSA"])))
    if k == 4:
        _stamp(a, _part(STUB[1], 3, 6))
    _stamp(a, _helm((0, -1, -1, -1)[k - 4], (8, 13, 14, 14)[k - 4], ("ember", "ember", "stone_dark", "bg0")[k - 4]))
    return a


MOTES = {3: ((3, 9), (5, 5), (1, 13)), 4: ((8, 6), (5, 8), (12, 4), (3, 4), (15, 8)),
         5: ((9, 11), (6, 7), (13, 9), (4, 3), (11, 4), (14, 13), (2, 9)), 6: ((10, 8), (7, 4), (13, 5), (5, 9), (12, 12), (3, 6)),
         7: ((9, 4), (14, 2), (6, 1), (12, 8))}


def _lit_edge(a):
    """The outline of a hit: every dark pixel on the rim of the figure (also where the frame ends) is amber."""
    out = np.pad(a, 1, constant_values=C.T) == C.T
    rim = out[:-2, 1:-1] | out[2:, 1:-1] | out[1:-1, :-2] | out[1:-1, 2:]
    a = a.copy()
    a[rim & (a == C.ci("bg0"))] = C.ci("amber")
    return a


def death():
    """Struck; the shield flies off; he sinks to his knees over the planted sword; the plates come off and the plume goes out in
    ember motes. Shield, helm and sword are left."""
    struck = _side(lean=-1, head=(-1, 0), arm=(0, -1), plume={"phase": 3.5, "amp": 2.0}, cloak={"phase": 0.6, "amp": 1.8, "fly": 2.0})
    frames = [_lit_edge(L.flash(struck, keep=("bg0", "gold", "amber", "ember", "fog")))]
    for k in range(1, 8):
        a = _finish(_dying(k) if k < 4 else _relics(k))
        frames.append(_light(a, _embers(MOTES.get(k, ()))))
    return frames


# ---------------------------------------------------------------- effects

def cloak_trail():
    """What the lunge leaves behind: torn strips of the cloak and one glint of steel, thinning out from behind. The game
    centres it on the sim position: his shoulders are at row 2, his hips at row 9."""
    frames = []
    strips = ((2, 5, 20, "stone_dark"), (3, 2, 21, "stone"), (4, 6, 19, "stone_dark"), (6, 0, 18, "stone_dark"), (7, 3, 20, "stone"),
              (8, 7, 17, "stone_dark"), (10, 2, 16, "stone_dark"), (11, 5, 18, "stone"), (13, 8, 15, "stone_dark"))
    for i, keep in enumerate((1.0, 0.6, 0.3)):
        a = C.new(24, 24)
        for y, x0, x1, col in strips:
            for x in range(x0 + 4 * i, x1 - i):
                C.put(a, x + 1, y, col)
        C.put(a, 18 - 3 * i, 7, "bone")
        C.put(a, 17 - 3 * i, 7, "bone")
        a = C.outline(a, "bg0") if i == 0 else C.dither_out(a, keep, ox=i, oy=1)
        C.put(a, 18 - 3 * i, 7, "bone")
        frames.append(a)
    return frames


def shadow():
    """The contact shadow of the widest hero: like `hero_shadow`, 18 x 8."""
    a = C.new(18, 8)
    xx, yy = C.grid(18, 8)
    e = ((xx - 9) / 8.6) ** 2 + ((yy - 4) / 3.7) ** 2
    a[(e <= 1.0) & C.bayer_mask(18, 8, 0.5)] = C.ci("amber")
    a[e <= 0.6] = C.ci("bg0")
    return [a]


SPRITES = {f"knight_{name}{suffix}": (lambda fn=fn, view=view: fn(view))
           for view, suffix in (("side", ""), ("front", "_dn"), ("back", "_up"))
           for name, fn in (("idle", idle), ("run", run), ("parry", parry), ("dash", dash))}
SPRITES.update({"knight_death": death, "knight_cloak_trail": cloak_trail, "hero_shadow_knight": shadow})
