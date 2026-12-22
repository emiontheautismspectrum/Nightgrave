"""The Mage (skin `mage`, a look only: docs/HERO_ART_SPEC.md). 16 x 24, side (facing right), front and back.

A tall, slim sorceress: a very tall bent hat with a wide bone-rimmed brim, long wavy silver hair, a midnight-navy gown
with a narrow waist and a flared hem, bell sleeves and a gnarled staff with an amber orb in her RIGHT hand (held forward
in the side view, at the left edge of the front view, at the right edge of the back view).

She is built from layers, each a grid of 16 columns: skirt, torso, head, hair, hat, sleeves, staff. The upper body moves
as one block; the hair and the skirt are redrawn in every frame (a travelling wave), the tip of the hat follows late. The
outline goes on last; only light (the orb's glow, runes, sparks) is drawn over it.

Palette: gown stone / stone_dark / fog, trim and skin bone, hair bone / moon / stone (three tones, so that it never reads
as trim), wood dry / stone_dark, orb and rune gold / amber / ember. Moon and dry share the 10% accent budget.
"""
import math

import numpy as np

from . import canvas as C
from . import layers as L

W, H = 16, 24
HEM = 22  # the hem's row; its outline is row 23, the feet line
LEG = {"B": "bone", "M": "moon", "S": "stone", "D": "stone_dark", "F": "fog", "K": "bg0", "A": "amber", "G": "gold",
       "E": "ember", "W": "dry"}

# ---------------------------------------------------------------- the parts of each view: (first row, rows)

HAT = {
    "side": (1, ["..SS............",
                 "...SSS..........",
                 ".....SD.........",
                 ".....SSD........",
                 "....SSSD........",
                 "....SBSDBBBB....",
                 "...SBBBBB.......",
                 ".BBB............"]),
    "front": (1, ["........SSS.....",
                  ".......SSD......",
                  "......SSD.......",
                  "......SSD.......",
                  ".....SSSDD......",
                  "..BB.SSBSDD.....",
                  "...BBBBBBBBBB...",
                  "............BB.."]),
    "back": (1, [".....SSS........",
                 "......SSD.......",
                 ".......SSD......",
                 ".......SSD......",
                 "......SSSDD.....",
                 ".....SSSBDD.BB..",
                 "...BBBBBBBBBB...",
                 "..BBDDDDDDD....."]),
}
HAT_TIP = 3  # rows of the hat that swing on their own
HEAD = {
    "side": (8, ["....MMMBB.......",
                 ".....MBKB.......",
                 ".....SBBB.......",
                 "......BB........"]),
    "front": (8, [".....MMSMMS.....",
                  "......KBBK......",
                  "......BBBB......",
                  ".......BB......."]),
    "back": (8, []),
}
TORSO = {
    "side": (12, [".....SSSA.......",
                  ".....SSSSD......",
                  "......SDD.......",
                  "......BB........"]),
    "front": (12, ["......SSSD......",
                   "......SASD......",
                   ".......GD.......",
                   ".......BB......."]),
    "back": (12, ["......SSDD......",
                  "......SSDD......",
                  ".......SD.......",
                  ".......SD.......",
                  "................",
                  "......B.B.......",
                  ".......B........",
                  ".......B........"]),
}
# the sleeve of the staff arm with its hand; front and back: also the hanging sleeve
SLEEVE = {
    "side": (12, ["......S.........",
                  ".......SSDBB....",
                  "........SDB.....",
                  "........SB......",
                  "........B......."]),
    "front": (12, ["................",
                   ".BSS........D...",
                   "..SS........DD..",
                   "..SB........DB..",
                   "..BB........BB.."]),
    "back": (12, ["...S........D...",
                  "..SS........DDB.",
                  "..SS........DD..",
                  "..BS........BB..",
                  "...B........B..."]),
}
ORDER = {
    "side": ("skirt", "torso", "hair", "head", "hat", "staff", "sleeve"),
    "front": ("skirt", "torso", "head", "hair", "hat", "staff", "sleeve"),
    "back": ("staff", "skirt", "torso", "sleeve", "hair", "hat"),
}
STAFF_X = {"side": 13, "front": 1, "back": 14}
ORB_X = {"side": 13, "front": 0, "back": 14}  # the left column of the 2 x 2 orb
ORB_Y = 4
# [first, last] column of the gown's rows from the hips (16) to the hem (22)
SKIRT = {
    "side": [(5, 8), (4, 8), (4, 9), (4, 9), (3, 9), (2, 10), (0, 11)],
    "front": [(6, 9), (5, 10), (5, 10), (5, 10), (4, 11), (4, 11), (2, 13)],
    "back": [(6, 9), (5, 10), (5, 10), (5, 10), (4, 11), (4, 11), (2, 13)],
}
HAIR = {  # row: [(first column, tones)]
    "side": {9: [(3, "BMS")], 10: [(3, "BMS")], 11: [(2, "BMMS")], 12: [(2, "BMS")], 13: [(1, "BMS")], 14: [(1, "BMS")],
             15: [(2, "BM")], 16: [(2, "B")]},
    "front": {9: [(4, "BM"), (10, "MS")], 10: [(4, "BM"), (10, "MS")], 11: [(3, "BBMS"), (9, "SMSM")], 12: [(3, "BBS"), (10, "SBM")],
              13: [(4, "BS"), (10, "BM")], 14: [(4, "M"), (11, "B")]},
    "back": {9: [(4, "BBMBSBMS")], 10: [(4, "BMBBSBMS")], 11: [(3, "BBMBSBBMSS")], 12: [(3, "BBBMBSBBMS")], 13: [(4, "BMBBSBMS")],
             14: [(5, "MBSBM")], 15: [(6, "BS")]},
}


HEAD_CLOSED = (8, [r.replace("K", "S") for r in HEAD["side"][1]])


def _part(spec, dx=0, dy=0):
    """A part as a full canvas, moved by whole pixels."""
    a = C.new(W, H)
    y0, rows = spec
    if rows:
        C.paste(a, C.from_ascii(rows, LEG), dx, y0 + dy)
    return a


def _skirt(view, table=None, sway=None, fold=0, flap=None, shade=0):
    """The gown below the waist, its last row on the hem line. table: other rows than SKIRT; sway: the shift of every row;
    fold: how far the folds have travelled; flap: how many rows every column flies up; shade: hem columns in shadow."""
    a = C.new(W, H)
    rows = table or SKIRT[view]
    for i, (x0, x1) in enumerate(rows):
        y = HEM + 1 - len(rows) + i
        dx = sway[y] if sway else 0
        w = x1 - x0
        folds = {int(f * w + 0.5) for f in (0.22 + 0.06 * (fold % 4), 0.68 + 0.06 * ((fold + 2) % 4))} if i >= 2 else set()
        for x in range(x0, x1 + 1):
            col = "stone" if (x - x0) / w < 0.5 else "stone_dark"
            if x - x0 in folds:  # two deep folds running down to the hem
                col = "stone_dark" if col == "stone" else "fog"
            if y == HEM:
                col = "stone" if shade and (x + shade) % 6 == 5 else "bone"
            C.put(a, x + dx, y, col)
        if y < HEM and i >= 1 and view != "back":  # the trim down the front opening
            C.put(a, (x1 if view == "side" else 7) + dx, y, "bone")
    return _columns(a, flap) if flap else a


def _columns(a, dys):
    """Every column moved up by dys[x] whole pixels (cloth and hair that fly)."""
    return L.shift_rows(a.T, [-d for d in dys]).T


def _hair(view, wave=None, flap=None, table=None):
    a = C.new(W, H)
    for y, parts in (table or HAIR[view]).items():
        for x, tones in parts:
            for k, t in enumerate(tones):
                C.put(a, x + k + (wave[y] if wave else 0), y, LEG[t])
    return _columns(a, flap) if flap else a


def _staff(view, dx=0, dy=0, orb=0, lit=False):
    """The gnarled staff: a kinked shaft, a claw round the orb. orb: where its highlight is; lit: it flares."""
    a = C.new(W, H)
    x, ox = STAFF_X[view] + dx, ORB_X[view] + dx
    out = 1 if ox == STAFF_X[view] + dx else -1  # the orb hangs on this side of the shaft
    for y in range(ORB_Y + 2, HEM + 1):
        C.put(a, x, y + dy, "stone_dark" if y % 3 == 1 else "dry")
    C.put(a, x - out, ORB_Y + 2 + dy, "dry")
    C.put(a, x + out, ORB_Y + 5 + dy, "dry")  # a broken twig
    for k, (px, py) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        C.put(a, ox + px, ORB_Y + py + dy, "gold" if lit or k == orb % 4 else ("ember" if (k - orb) % 4 == 2 else "amber"))
    return a


def figure(view, up=(0, 0), tip=(0, 0), hat=(0, 0), hair=None, skirt=None, staff=(0, 0), orb=0, lit=False, sleeve=None,
           head=None, hide=()):
    """One frame without its outline. up: the move of the upper body; tip, hat: the extra moves of the hat's tip and of the
    whole hat; hair, skirt: the arguments of _hair and _skirt; sleeve, head: another drawing of the sleeves, of the head."""
    ux, uy = up
    y0, rows = HAT[view]
    top = _part((y0, rows[:HAT_TIP]), ux + hat[0] + tip[0], uy + hat[1] + tip[1])
    C.paste(top, _part((y0 + HAT_TIP, rows[HAT_TIP:]), ux + hat[0], uy + hat[1]), 0, 0)
    parts = {
        "skirt": _skirt(view, **(skirt or {})), "torso": _part(TORSO[view], ux, uy), "head": _part(head or HEAD[view], ux, uy),
        "hair": C.shifted(_hair(view, **(hair or {})), ux, uy), "hat": top, "sleeve": _part(sleeve or SLEEVE[view], ux, uy),
        "staff": _staff(view, *staff, orb=orb, lit=lit),
    }
    a = C.new(W, H)
    for name in ORDER[view]:
        if name not in hide:
            C.paste(a, parts[name], 0, 0)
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


def _glint(a, view, k, dy=0, col="amber"):
    """The one glow pixel of the orb: it circles the four corners."""
    ox = ORB_X[view]
    corners = [(ox - 1, ORB_Y - 1), (ox + 2, ORB_Y - 1), (ox + 2, ORB_Y + 2), (ox - 1, ORB_Y + 2)]
    corners = [p for p in corners if 0 <= p[0] < W]
    x, y = corners[k % len(corners)]
    return _light(a, {col: [(x, y + dy)]})


def _wave(top, bottom, amp, phase, wavelength=9):
    return L.sway(H, top, bottom, amp, wavelength, phase)


# ---------------------------------------------------------------- idle and run

def idle(view):
    """A slow breath (the upper body sinks 1 px), the hat's tip, the hair and the hem sway one after the other."""
    frames = []
    for i in range(6):
        ph = i / 6 * 2 * math.pi
        a = figure(view, up=(0, (0, 0, 1, 1, 1, 0)[i]), tip=((0, 0, 0, 1, 1, 1)[i], 0),
                   hair={"wave": _wave(10, 15, 1.0, ph)}, orb=i,
                   skirt={"fold": (0, 1, 2, 3, 2, 1)[i], "sway": _wave(18, 22, 0.8, ph, 14)})
        frames.append(_glint(_finish(a), view, i))
    return frames


RUN_SKIRT = [(5, 8), (4, 8), (4, 9), (3, 9), (2, 9), (1, 9), (0, 9)]
RUN_HAIR = {9: [(3, "BMS")], 10: [(2, "BMMS")], 11: [(1, "BMMS")], 12: [(0, "BBMS")], 13: [(0, "BMS")], 14: [(0, "BM")]}


def run(view):
    """A gliding step: the hem hides the feet, the gown and the hair stream behind her, the staff is carried."""
    frames = []
    for i in range(8):
        ph = i / 8 * 2 * math.pi
        bob = (0, 0, 1, 1, 1, 1, 0, 0)[i]
        if view == "side":
            fly = [max(0, int(round((5 - x) / 5 * (1.2 + 1.2 * math.sin(ph - x * 0.7))))) for x in range(W)]
            air = [int(round((5 - x) / 5 * 1.5 * math.sin(ph + 1.5 - x * 0.8))) if x < 5 else 0 for x in range(W)]
            a = figure(view, up=(1, bob), tip=((0, 0, -1, -1, -1, 0, 0, 0)[i], (0, 1, 1, 1, 0, 0, 0, 0)[i]), staff=(0, -1 - (i in (2, 3, 4))),
                       hair={"table": RUN_HAIR, "flap": air}, orb=i,
                       skirt={"table": RUN_SKIRT, "fold": i, "flap": fly, "sway": [1 if y in (16, 17) else 0 for y in range(H)]})
        else:
            side = math.sin(ph)
            fly = [int(round(max(0.0, (abs(x - 7.5) - 3.5) / 3 * (0.8 + 1.0 * (side if x < 8 else -side))))) for x in range(W)]
            a = figure(view, up=(0, bob), tip=((0, 1, 1, 1, 0, -1, -1, -1)[i] if view == "front" else (0, -1, -1, -1, 0, 1, 1, 1)[i], 0),
                       staff=(0, -1 - (i in (2, 3, 4))), hair={"wave": _wave(9, 13, 1.2, ph, 7)}, orb=i,
                       skirt={"fold": i, "flap": fly, "sway": _wave(16, 21, 1.2, ph, 16)})
        frames.append(_glint(_finish(a), view, i, dy=-1 - (i in (2, 3, 4))))
    return frames


# ---------------------------------------------------------------- cast (her parry) and blink (her dash)

RAISED = {
    "side": (8, ["............B...",
                 "...........SB...",
                 "..........SSD...",
                 ".........SSDB...",
                 "......SSSSDB....",
                 ".......SDBB....."]),
    "front": (9, [".BB.............",
                  "..SS............",
                  "..SSS...........",
                  "..BSS......DD...",
                  "...BB.......DD..",
                  "............DDB.",
                  ".............B.."]),
    "back": (9, [".............BB.",
                 "............DD..",
                 "...........DDD..",
                 "...SS......DDB..",
                 "..SS.......BB...",
                 ".BSS............",
                 "..B............."]),
}


def _strike_light(view, k):
    """The rune where the staff strikes: a flat ring on the ground that spreads, sparks above it."""
    x, away = STAFF_X[view], (-1 if view == "front" else 1)
    if k == 1:
        return {"gold": [(x, 23), (x - 1, 22), (x + 1, 22), (x, 20)],
                "amber": [(x + d, 23) for d in (-4, -2, -1, 1, 2, 4)] + [(x - 2, 21), (x + 2, 21), (x + away, 19)]}
    if k == 2:
        return {"gold": [(x, 23), (x + away, 18), (x - 3 * away, 23)],
                "amber": [(x - 5 * away, 23), (x - 6 * away, 23), (x + away, 22), (x - 2 * away, 20), (x + 2 * away, 20), (x + 2 * away, 23)],
                "ember": [(x - away, 23), (x - 8 * away, 23), (x - away, 17)]}
    return {"amber": [(x, 23), (x + away, 15)], "ember": [(x - 3 * away, 23), (x + away, 23), (x - away, 19), (x - 7 * away, 23)]}


def cast(view):
    """The staff rises, strikes the ground (a rune flares at its tip, the gown and the hair are blown up), she settles."""
    back = -1 if view == "side" else 0
    blown = [2 if abs(x - 7.5) > 6 else 1 if abs(x - 7.5) > 4 else 0 for x in range(W)]
    half = [1 if abs(x - 7.5) > 5 else 0 for x in range(W)]
    out = _wave(10, 14, 1.6, 1.2)
    frames = [
        _finish(figure(view, up=(back, 0), tip=(-back, 0), staff=(0, -3), sleeve=RAISED[view], orb=0, skirt={"fold": 1}, hair={"wave": _wave(10, 15, 1, 3)})),
        _finish(figure(view, up=(-back, 1), tip=(back or 1, 0), lit=True, skirt={"fold": 3, "flap": blown}, hair={"wave": out, "flap": half})),
        _finish(figure(view, up=(-back, 1), tip=(0, 0), lit=True, skirt={"fold": 2, "flap": half}, hair={"wave": _wave(10, 14, 1.4, 2.4)})),
        _finish(figure(view, up=(0, 1), orb=1, skirt={"fold": 1}, hair={"wave": _wave(10, 15, 1, 4)})),
    ]
    ox = ORB_X[view]
    _light(frames[0], {"gold": [(ox - 1, 0), (ox + 2, 0)], "amber": [(ox - 1, 3), (ox + 2, 3)]})
    for k, d in ((1, 2), (2, 1)):
        _light(frames[k], {"amber": [(ox - 1, ORB_Y - 1), (ox + 2, ORB_Y - 1), (ox - 1, ORB_Y + 2), (ox + 2, ORB_Y + 2)][:2 * d]})
    return [frames[0]] + [_light(frames[k], _strike_light(view, k)) for k in (1, 2, 3)]


def _dissolve(a, keep, ox=0, oy=0):
    """Ordered dither with a share per column / row (an array that broadcasts to the frame)."""
    out = a.copy()
    out[C.BAYER4[(np.arange(H)[:, None] + oy) % 4, (np.arange(W)[None, :] + ox) % 4] >= np.asarray(keep) * 16] = C.T
    return out


def blink(view):
    """1: she breaks into motes from behind; 2: a thin streak; 3: the motes come together again."""
    xs, ys = np.arange(W)[None, :], np.arange(H)[:, None]
    lean = 1 if view == "side" else 0
    first = figure(view, up=(lean, 0), tip=(-lean, 0), staff=(0, -1), hair={"table": RUN_HAIR} if view == "side" else {"wave": _wave(10, 14, 1.4, 1)},
                   skirt={"fold": 2, "table": RUN_SKIRT if view == "side" else None}, orb=1)
    # what is behind her goes first: the left in the side view, the top in the front view, the bottom in the back view
    keep = {"side": 0.2 + xs / 13, "front": 0.25 + ys / 24, "back": 1.2 - ys / 25}[view]
    a = _light(_dissolve(_finish(first), keep), {
        "side": {"amber": [(1, 11), (3, 18), (0, 15)], "gold": [(2, 6)], "ember": [(0, 20), (5, 3)]},
        "front": {"amber": [(4, 3), (11, 2), (13, 8)], "gold": [(9, 0)], "ember": [(2, 9), (6, 1)]},
        "back": {"amber": [(3, 20), (12, 21), (8, 23)], "gold": [(6, 21)], "ember": [(1, 18), (10, 23)]},
    }[view])
    b = C.new(W, H)
    if view == "side":
        for y, x0, x1, col in ((11, 5, 12, "stone"), (12, 1, 15, "bone"), (13, 3, 14, "stone"), (14, 0, 6, "stone_dark"), (10, 9, 11, "stone_dark")):
            b[y, x0:x1 + 1] = C.ci(col)
        b[12, :4] = C.ci("moon")
        spark = {"gold": [(15, 12)], "amber": [(15, 11), (15, 13)], "ember": [(1, 9)]}
        b[12, 15] = C.ci("gold")
    else:
        head, tail = (21, 2) if view == "front" else (2, 21)
        s = 1 if head > tail else -1
        for x, y0, y1, col in ((6, head - 8 * s, head - 2 * s, "stone"), (7, tail, head, "bone"), (8, tail + 3 * s, head, "bone"), (9, tail + 5 * s, head - 3 * s, "stone_dark")):
            b[min(y0, y1):max(y0, y1) + 1, x] = C.ci(col)
        b[min(tail, tail + 4 * s):max(tail, tail + 4 * s) + 1, 7] = C.ci("moon")
        b[head, 7:9] = C.ci("gold")
        spark = {"amber": [(6, head), (9, head)], "ember": [(5, tail + 2 * s), (10, tail + 6 * s)]}
    b = _light(b, spark)
    last = _finish(figure(view, up=(0, 1), orb=3, lit=True, skirt={"fold": 0}, hair={"wave": _wave(10, 15, 1, 5)}))
    d = {"side": np.abs(xs - 8.5) / 8, "front": np.abs(ys - 13) / 12, "back": np.abs(ys - 13) / 12}[view]
    c = _light(_dissolve(last, 0.95 - 0.5 * d, *((0, 1) if view == "back" else (3, 2))), {"amber": [(2, 5), (12, 20), (5, 22)], "gold": [(10, 3)], "ember": [(1, 13), (14, 9)]})
    return [a, b, c]


# ---------------------------------------------------------------- death (side only)

STAGGER = [(4, 8), (3, 8), (3, 9), (2, 10), (1, 11)]
KNEEL = [(4, 9), (3, 10), (2, 11), (1, 12)]
SUNK = [(4, 10), (2, 11), (1, 13)]
HEAP = {20: [(5, "SSSDD")], 21: [(3, "SBMSSDDDF")], 22: [(1, "BBMBBSBBBBBBB")]}  # the empty gown, her hair on it


def _fallen_staff(a, x0, y0, x1, y1, orb):
    """The staff on its way down, from its foot to its head; orb: the colours of the 2 x 2 orb (none: it is out)."""
    L.curve(a, [(x0, y0), (x1, y1)], "stone_dark")
    for k, (y, x) in enumerate(np.argwhere(a == C.ci("stone_dark"))):
        if k % 5 < 3:
            C.put(a, x, y, "dry")
    for (px, py), col in zip(((0, 0), (1, 0), (0, 1), (1, 1)), orb):
        C.put(a, x1 + px, y1 - 2 + py, col)


def _hat_alone(dx, dy, tip=(0, 0)):
    y0, rows = HAT["side"]
    a = _part((y0, rows[:HAT_TIP]), dx + tip[0], dy + tip[1])
    C.paste(a, _part((y0 + HAT_TIP, rows[HAT_TIP:]), dx, dy), 0, 0)
    return a


def death():
    """Struck; the staff leaves her hand; she sinks into her gown; the hat falls last, onto the empty gown, while she rises
    as amber motes."""
    struck = figure("side", up=(0, 0), tip=(1, 0), hair={"wave": _wave(9, 14, 1.5, 1.6)}, skirt={"fold": 1})
    frames = [C.outline(L.flash(struck, keep=("bg0", "gold", "amber", "ember", "fog")), "amber")]

    def falling(staff, **pose):
        a = C.new(W, H)
        _fallen_staff(a, *staff)
        C.paste(a, figure("side", head=HEAD_CLOSED, **pose), 0, 0)
        return _finish(a)

    frames.append(falling((12, 22, 14, 7, ("amber", "gold", "ember", "amber")), up=(-1, 2), tip=(1, 1), hair={"wave": _wave(10, 15, 1, 0.5)},
                          skirt={"fold": 3, "table": STAGGER}, hide=("staff",)))
    frames.append(_light(falling((11, 22, 14, 13, ("ember", "amber", "ember", "ember")), up=(0, 6), tip=(1, 0), hat=(0, -1), hair={"wave": _wave(10, 15, 1, 2)},
                                 skirt={"table": KNEEL}, hide=("staff",)), {"amber": [(15, 8)], "gold": [(13, 6)]}))
    frames.append(_light(falling((9, 22, 14, 19, ("ember", "ember")), up=(0, 9), hat=(0, -5), tip=(1, 1), skirt={"table": SUNK}, hide=("staff", "torso", "sleeve")),
                         {"amber": [(13, 9), (1, 14)], "gold": [(14, 12)], "ember": [(12, 5)]}))
    heap = _hair("side", table=HEAP)
    motes = ({"gold": [(12, 7), (3, 5)], "amber": [(13, 11), (1, 9), (14, 15), (9, 5)], "ember": [(2, 13), (11, 2)]},
             {"gold": [(11, 4), (4, 9)], "amber": [(13, 8), (2, 6), (8, 2), (12, 13)], "ember": [(3, 2), (14, 11)]},
             {"gold": [(10, 1), (3, 6)], "amber": [(12, 5), (5, 3), (14, 9), (1, 11)], "ember": [(8, 8), (1, 2)]},
             {"gold": [(4, 3)], "amber": [(13, 2), (9, 5)], "ember": [(2, 7), (11, 9)]})
    for i, (hat, keep) in enumerate((((1, 8, (0, 1)), 1.0), ((1, 12, (1, -1)), 1.0), ((1, 13, (0, 1)), 0.6), ((1, 14, (1, 1)), 0.3))):
        a = C.new(W, H)
        if i < 3:
            _fallen_staff(a, 6, 22, 15, 21, ())
        C.paste(a, heap, 0, 0)
        a = _finish(a)
        if keep < 1:  # the gown burns away under the hat
            a = C.dither_out(a, keep, ox=i, oy=1)
        C.paste(a, _finish(_hat_alone(*hat)), 0, 0)
        frames.append(_light(a, motes[i]))
    return frames


# ---------------------------------------------------------------- effects (side only)

RUNE = ["...G...",
        "..A.A..",
        ".A.G.A.",
        "..A.A..",
        "...A...",
        "...A...",
        "..AAA..",
        "...A..."]


def ward():
    """The glyph her cast leaves on the ground: a thin dithered amber ring round a small rune. Slow pulse, no fill, no
    spikes: nothing about it says danger."""
    frames = []
    for i, (cover, rune, core) in enumerate(((0.5, "amber", "gold"), (0.75, "gold", "gold"), (0.5, "amber", "amber"), (0.3, "ember", "amber"))):
        a = C.new(24, 24)
        C.ring(a, 12, 12, 9.6, 10.5, "amber", mask=C.bayer_mask(24, 24, cover, ox=i))
        for x, y in ((12, 1), (1, 12), (22, 12), (12, 22)):  # four fixed marks: the ring keeps its shape
            C.put(a, x, y, rune)
        C.paste(a, C.from_ascii(RUNE, {"A": rune, "G": core}), 8, 8)
        frames.append(a)
    return frames


def blink_flash():
    """The motes she leaves behind: a body's shape of light, blown open, gone."""
    body = C.new(16, 16)
    for y, (x0, x1) in enumerate(((7, 8), (7, 8), (6, 9), (5, 10), (4, 11), (6, 9), (6, 9), (5, 10), (7, 8), (6, 9), (5, 10), (5, 10), (4, 11), (3, 12))):
        body[y + 1, x0:x1 + 1] = C.ci("bone" if 3 <= y <= 5 or y == 13 else "amber")
    frames = [C.dither_out(body, 0.5)]
    for pts in ({"gold": [(7, 3), (4, 8), (11, 6)], "amber": [(2, 5), (13, 9), (9, 1), (5, 12), (10, 13), (7, 7)], "bone": [(12, 3), (3, 10)], "ember": [(1, 13), (14, 5), (8, 10)]},
                {"gold": [(8, 1)], "amber": [(1, 3), (14, 7), (5, 5)], "ember": [(11, 2), (3, 8), (12, 11)]}):
        a = C.new(16, 16)
        for col, at in pts.items():
            L.motes(a, at, col)
        frames.append(a)
    return frames


SPRITES = {f"mage_{name}{suffix}": (lambda fn=fn, view=view: fn(view))
           for view, suffix in (("side", ""), ("front", "_dn"), ("back", "_up"))
           for name, fn in (("idle", idle), ("run", run), ("cast", cast), ("blink", blink))}
SPRITES.update({"mage_death": death, "mage_ward": ward, "mage_blink_flash": blink_flash})
