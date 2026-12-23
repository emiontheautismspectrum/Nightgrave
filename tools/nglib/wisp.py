"""The Wisp (hero `wisp`, docs/HERO_ART_SPEC.md). 20 x 24, omni: ONE set, a slight 3/4 front that reads from everywhere.

A plump ember spirit with two dark eyes, still the brightest thing on the floor, under a jagged crown of charred obsidian
that floats over its head. The flame's tip rises THROUGH the crown: the back half of the ring lies behind it, the front
half in front of it.

The layers, back to front: the crown's back wall, the flame (tip, lobes, body) with its outline, the crown's front, the
light (the glow under the ring, the corona). The crown has no outline of its own: it IS black. What makes it visible on
the dark floor are the open notches between its spikes, the cool rim on their left edges and the glow line under it.
"""
import math

import numpy as np

from . import canvas as C

W, H = 20, 24
LEG = {"G": "gold", "A": "amber", "E": "ember", "K": "bg0", "1": "bg1", "2": "fog", "3": "stone_dark", "s": "stone", "m": "moon"}

# ---------------------------------------------------------------- the crown: 12 columns, its left one on CROWN_X at rest

CROWN_X, CROWN_Y = 4, 5  # the top of the middle spike; the glow line is row CROWN_Y + 7
CROWN_W = 12
FRONT = [".....m......",  # five uneven spikes, the middle one the tallest, each lit on its left edge
         ".....sK.....",
         "..m..sK..m..",
         "m.sK.s2K.mK.",
         "sKsK1s2K1sKs",
         "s33K332K333K",
         ".K23K1K32K1."]
BACK = ["............",  # the far wall, seen through the notches
        "............",
        "............",
        "............",
        ".1..2..2..1.",
        "............",
        "............"]
GLOW = "..AAAGGAAA.."  # the light of the flame on the lower rim


def _crown(a, rows, dx=0, dy=0, tilt=None, tint=None):
    """Draw one half of the crown. tilt: a further row offset per column (12 values); tint: {letter: letter}."""
    for r, row in enumerate(rows):
        for k, ch in enumerate(row):
            if ch != ".":
                C.put(a, CROWN_X + dx + k, CROWN_Y + dy + r + (tilt[k] if tilt else 0), LEG[(tint or {}).get(ch, ch)])
    return a


# ---------------------------------------------------------------- the flame

HEAD = 14  # the first row of the body; the tip is above it
BODY = [".......EAGAAE.......",  # a cone that narrows up to the ring: straight sides there read as the neck of a flask
        "......EAGGGAAE......",
        ".....EAGGGGGAAE.....",
        "....EAAGGGGGGAAE....",
        "....EAGKGGGKGGAE....",
        "....EAGKGGGKGGAE....",
        "....EAAGGGGGGAAE....",
        ".....EAAGGGAAEE.....",
        "......AAE..AAE......"]
CORE = {15: (8, 3), 16: (7, 5), 17: (7, 6)}  # row: (first column, width) of the gold, which licks from side to side
LOBES = {"l": [{16: (4, "E")}, {16: (4, "E"), 15: (5, "E")}, {16: (4, "EA"), 15: (4, "EE"), 14: (5, "E")}, {16: (4, "EA"), 15: (4, "E"), 14: (4, "E")}],
         "r": [{16: (15, "E")}, {16: (15, "E"), 15: (14, "E")}, {16: (14, "AE"), 15: (14, "EE"), 14: (14, "E")}, {16: (14, "AE"), 15: (15, "E"), 14: (15, "E")}]}
TIP = {1: "E", 2: "AE", 3: "AE", 4: "AAE", 5: "AAE"}  # rows of the tip; below: "EAE", at the head "EAAE"


def _tip(a, phase, top=1):
    """The tail of the flame from row `top` down to the head: a travelling S, still inside the ring, free above it."""
    for y in range(top, HEAD):
        r = y - top + 1
        free = max(0.0, (9 - r) / 8)
        s = "EAAE" if y == HEAD - 1 else TIP.get(r, "EAE")
        x = int(math.floor(10 + 0.8 * free ** 1.5 + free * math.sin(phase + y * 0.45) - len(s) / 2 + 0.5))
        for k, ch in enumerate(s):
            C.put(a, x + k, y, LEG[ch])


def _put_rows(a, rows):
    for y, (x, s) in rows.items():
        for k, ch in enumerate(s):
            if ch != ".":
                C.put(a, x + k, y, LEG[ch])


def _flame(phase, lobes, core=0, top=1, body=BODY):
    """The burning Wisp without the crown. lobes: the heights (0-3) of the left and the right one; core: -1, 0 or 1."""
    a = C.new(W, H)
    _tip(a, phase, top)
    C.paste(a, _ground(body), 0, 0)
    for side, k in zip("lr", lobes):
        _put_rows(a, LOBES[side][k])
    if core:
        for y, (x, n) in CORE.items():
            C.put(a, x if core > 0 else x + n - 1, y, "amber")
            C.put(a, x + n if core > 0 else x - 1, y, "gold")
    return a


def _ground(rows):
    """A body drawn from the ground up: its last row is the one above the feet line's outline."""
    a = C.new(W, H)
    C.paste(a, C.from_ascii(rows, LEG), 0, H - 1 - len(rows))
    return a


def _wear(flame, dx=0, dy=0, tilt=None, tint=None, glow=GLOW):
    """Outline the flame and put the crown round its tip."""
    tilt = tilt or [0] * CROWN_W
    a = C.outline(flame, "bg0")
    for k in range(-1, CROWN_W + 1):  # inside the ring the tip has no outline: the spikes cut it
        x = CROWN_X + dx + k
        if 0 <= x < W:
            y = CROWN_Y + dy + tilt[min(max(k, 0), CROWN_W - 1)]
            col = a[max(0, y + 1):max(0, y + 8), x]
            col[col == C.ci("bg0")] = C.T
    out = _crown(C.new(W, H), BACK, dx, dy, tilt, tint)
    C.paste(out, a, 0, 0)
    _crown(out, FRONT, dx, dy, tilt, tint)
    _crown(out, [glow], dx, dy + 7, tilt)
    for k, ch in enumerate(glow):  # the ring's own edge where it crosses the flame: without it ring and flame are one flask
        x, y = CROWN_X + dx + k, CROWN_Y + dy + 8 + tilt[k]
        if ch != "." and 0 <= x < W and out[y, x] != C.T:
            C.put(out, x, y, "bg0")
    return out


def _light(a, pts):
    """{colour: [(x, y), ...]} over the empty air (or an outline) only."""
    for col, at in pts.items():
        for x, y in at:
            if 0 <= x < W and 0 <= y < H and a[y, x] in (C.T, C.ci("bg0")):
                C.put(a, x, y, col)
    return a


# ---------------------------------------------------------------- idle

# the corona: each flare runs outward from a spike: (its near, middle and far pixel, the frame it is born)
FLARES = [([(2, 7), (1, 6), (0, 5)], 0), ([(14, 5), (15, 4), (16, 3)], 1), ([(5, 5), (4, 4), (3, 3)], 3),
          ([(17, 7), (18, 6), (19, 5)], 4), ([(6, 3), (6, 2), (5, 1)], 6), ([(14, 4), (15, 4), (15, 3)], 7)]


def _corona(i, dy=0):
    pts = {"gold": [], "amber": [], "ember": []}
    for path, born in FLARES:
        near, mid, far = [(x, y + dy) for x, y in path]
        k = (i - born) % 8
        if k == 0:
            pts["gold"].append(near)
        elif k == 1:
            pts["amber"].append(near)
            pts["gold"].append(mid)
        elif k == 2:
            pts["amber"].append(mid)
        elif k == 3:
            pts["ember"].append(far)
    return pts


def idle():
    """The flame sways, its lobes lick up in turn. The crown answers one frame after the flame leans: its left side rises, a
    frame later its right one; it sinks back the same way."""
    frames = []
    for i in range(8):
        left, right = (0, 0, -1, -1, -1, -1, 0, 0)[i], (0, 0, 0, -1, -1, -1, -1, 0)[i]
        f = _flame(i / 8 * 2 * math.pi, ((2, 2, 3, 3, 2, 1, 1, 1)[i], (2, 1, 1, 1, 2, 2, 3, 3)[i]), (0, 1, 1, 1, 0, -1, -1, -1)[i])
        a = _wear(f, tilt=[left] * 6 + [right] * 6)
        frames.append(_light(a, _corona(i, left)))
    return frames


# ---------------------------------------------------------------- pulse (his parry) and dash

# the burst: three rays to the left (first pixel, direction) and their mirror images: it leaves the middle of the crown
RAYS = [((4, 7), (-1, -0.35)), ((6, 5), (-0.8, -0.8)), ((8, 4), (-0.4, -1))]
WIDE = BODY[:3] + ["...EAAGGGGGGGAAE....", "...EAGGKGGGKGGAAE...", "...EAGGKGGGKGGAAE...", "....EAAGGGGGGAAE....", "....EEAAGGGAAEE.....",
                   "......AAE..AAE......"]


def _rays(k0, k1, cols, dy=0):
    pts = {}
    for (x, y), (vx, vy) in RAYS:
        for k in range(k0, k1):
            px, py = int(math.floor(x + vx * k + 0.5)), int(math.floor(y + dy + vy * k + 0.5))
            pts.setdefault(cols[k - k0], []).extend([(px, py), (W - 1 - px, py)])
    return pts


def pulse():
    """The crown flares: it jumps, its spikes flash gold, a thin burst of rays leaves it; then it cools and sinks back."""
    tints = ({"m": "G", "s": "A", "3": "E"}, {"m": "G", "s": "G", "2": "A", "3": "A"}, {"m": "G", "s": "A"}, {"m": "E", "s": "s"})
    spec = ((-1, (2, 3), BODY, 0, 1), (-2, (3, 3), WIDE, 0, 1), (-1, (2, 3), WIDE, 0, 1), (0, (1, 2), BODY, -1, 1))
    rays = ((0, 1, ("gold",)), (1, 3, ("gold", "amber")), (3, 5, ("amber", "ember")), (5, 6, ("ember",)))
    frames = []
    for i, (dy, lobes, body, core, top) in enumerate(spec):
        f = _flame(1.0 + i * 0.9, lobes, core, top, body)
        a = _wear(f, dy=dy, tint=tints[i], glow=("..GGGGGGGG.." if i < 3 else GLOW))
        frames.append(_light(a, _rays(*rays[i], dy=dy)))
    return frames


DASH_BODY = ["......EAAAE.........",
             "....EEAAGGAAEE......",
             "...EEAAGGGGGGAE.....",
             "...EAAGGGGGGGGAE....",
             "..EEAAGGGKGGGKGAE...",
             "..EEAAGGGKGGGKGAE...",
             "...EEAAGGGGGGGAAE...",
             "....EEEAAGGGGAAE....",
             "......EEEAAAAE......"]
DASH_LOBES = [{14: (2, "E"), 15: (2, "EE"), 17: (1, "E"), 18: (1, "E"), 19: (2, "E"), 21: (3, "E")},
              {14: (1, "E"), 15: (1, "EEE"), 16: (2, "E"), 18: (1, "E"), 19: (1, "E"), 20: (1, "EE"), 21: (3, "E")},
              {15: (1, "E.E"), 16: (1, "EE"), 17: (2, "E"), 19: (1, "EE"), 20: (2, "E"), 21: (1, "EEE")}]
DASH_TIP = [{13: (7, "EAAE"), 12: (6, "EAAE"), 11: (6, "EAAE"), 10: (5, "EAAE"), 9: (5, "EAAE"), 8: (4, "EAAE"), 7: (4, "EAE"), 6: (3, "EAE"), 5: (3, "AE"), 4: (2, "AE"), 3: (1, "AE"), 2: (1, "E")},
            {13: (7, "EAAE"), 12: (6, "EAAE"), 11: (5, "EAAE"), 10: (4, "EAAE"), 9: (3, "EAAE"), 8: (3, "EAE"), 7: (2, "EAE"), 6: (1, "EAE"), 5: (1, "AE"), 4: (1, "AE"), 3: (1, "E")},
            {13: (7, "EAAE"), 12: (6, "EAAE"), 11: (5, "EAAE"), 10: (5, "EAAE"), 9: (4, "EAAE"), 8: (3, "EAAE"), 7: (3, "EAE"), 6: (2, "EAE"), 5: (1, "AAE"), 4: (1, "AE"), 3: (1, "E")}]


def dash():
    """Low and long, the lobes streaming; the crown lags behind on the bent tip, tilted back, its corona down to sparks."""
    frames = []
    lag = ((-2, 0, 6), (-4, 0, 4), (-3, 0, 6))
    sparks = ({"gold": [(1, 3)], "amber": [(16, 7)]}, {"amber": [(0, 4), (13, 5)], "ember": [(17, 11)]}, {"amber": [(2, 2)], "ember": [(16, 5)]})
    for i, (dx, dy, step) in enumerate(lag):
        f = C.new(W, H)
        _put_rows(f, DASH_TIP[i])
        C.paste(f, C.from_ascii(DASH_BODY, LEG), 0, HEAD)
        _put_rows(f, DASH_LOBES[i])
        tilt = [1 - k // step for k in range(CROWN_W)]
        frames.append(_light(_wear(f, dx, dy, tilt), sparks[i]))
    return frames


# ---------------------------------------------------------------- death

# the dying flame: its eyes close, it sinks into itself
DYING = [["........EAE.........",
          "......EEAGAE........",
          ".....EAAGGGAAE......",
          "....EAGGGGGGGAAE....",
          "....EAKKGGGKKGAE....",
          "....EAAGGGGGGAAE....",
          "....EEAAGGGGAAEE....",
          "......EEEEEEEE......"],
         ["......EEAGAAE.......",
          ".....EAGGGGGAAE.....",
          ".....EKKGGGKKAE.....",
          ".....EEAGGGGAEE.....",
          ".......EEEEEE......."],
         [".......E...E........",
          "......EAEGEAE.......",
          "......EAGGGAE.......",
          ".......EEEEE........"],
         [".........E..........",
          "........EAE.........",
          "........AGAE........"],
         ["........EAE........."]]
# the four pieces of the broken crown, as they come off and as they lie
SHARD = {"a": ["s..", "sK.", "sKK", ".KK"], "b": [".s", "sK", "sK", "3K", "KK"], "c": ["s..", "sKs", "2KK", "KK."], "d": [".s", "sK", "KK"]}
LYING = {"a": ["m...", "sKs.", "s3KK"], "b": ["...sm", "sss3K", "KK2K."], "c": ["..m", ".s3", "s2K", "KKK"], "d": ["s..", "s3s", ".KK"]}


def _halves(dy, split, tilt):
    """The cracked crown: its two halves lean apart, the middle spike goes with the left one."""
    a = C.new(W, H)
    left, right = [r[:7] for r in FRONT], [r[7:] for r in FRONT]
    for rows, x0, dx, sign in ((left, 0, -split, 1), (right, 7, split, -1)):
        for r, row in enumerate(rows):
            for k, ch in enumerate(row):
                if ch != ".":
                    lean = tilt if (k < 3 if sign > 0 else k > 2) else 0
                    C.put(a, CROWN_X + x0 + k + dx, CROWN_Y + dy + r + lean, LEG[ch])
    return a


def _shards(kind, at):
    a = C.new(W, H)
    for n, (x, y) in at.items():
        C.paste(a, C.from_ascii(kind[n], LEG), x, y)
    return a


def death():
    """Struck; the flame gutters and the crown drops onto it, cracks and breaks into four shards that fall apart while the
    embers rise. The last frame stays: four black shards on the floor and a few embers."""
    struck = C.recolor(_flame(0.6, (3, 2)), {"ember": "gold", "amber": "gold"})
    frames = [_light(_wear(struck, dy=-1, tint={"m": "G", "s": "A"}), {"amber": [(1, 9), (18, 8), (3, 3), (16, 2)]})]
    low = [C.outline(_ground(rows), "bg0") for rows in DYING]

    def over(flame, crown, light):
        a = flame.copy()
        C.paste(a, crown, 0, 0)
        return _light(a, light)

    whole = _crown(C.new(W, H), FRONT, 0, 2, [0] * 4 + [1] * 4 + [2] * 4)
    frames.append(over(low[0], _crown(whole, ["....EEE....."], 0, 9), {"amber": [(11, 3), (3, 7)], "ember": [(9, 5), (16, 6)]}))
    frames.append(over(low[1], _halves(6, 0, 1), {"gold": [(11, 14), (11, 15)], "amber": [(12, 7), (2, 11), (17, 10)], "ember": [(7, 8), (11, 3)]}))
    frames.append(over(low[2], _halves(9, 2, 1), {"gold": [(10, 13), (3, 9)], "amber": [(11, 16), (12, 10), (8, 11), (17, 8)], "ember": [(9, 7), (14, 5), (5, 6)]}))
    frames.append(over(low[3], _shards(SHARD, {"a": (1, 14), "b": (6, 11), "c": (12, 13), "d": (17, 17)}),
                       {"gold": [(10, 17), (4, 8)], "amber": [(9, 14), (15, 9), (11, 8), (1, 11)], "ember": [(7, 4), (17, 6), (12, 3)]}))
    frames.append(over(low[4], _shards({**SHARD, "a": LYING["a"]}, {"a": (0, 21), "b": (5, 16), "c": (13, 17), "d": (17, 19)}),
                       {"gold": [(9, 15), (3, 6)], "amber": [(10, 11), (15, 7), (1, 13)], "ember": [(12, 5), (6, 2), (18, 4)]}))
    rest = {"a": (0, 21), "b": (5, 21), "c": (12, 18), "d": (17, 21)}
    frames.append(_light(_shards(LYING, rest), {"gold": [(11, 22)], "amber": [(9, 12), (4, 8), (15, 10)], "ember": [(12, 7), (6, 3), (17, 5)]}))
    frames.append(_light(_shards(LYING, rest), {"amber": [(8, 9), (14, 6)], "ember": [(11, 22), (4, 4)]}))
    return frames


SPRITES = {"wisp_idle": idle, "wisp_pulse": pulse, "wisp_dash": dash, "wisp_death": death}
