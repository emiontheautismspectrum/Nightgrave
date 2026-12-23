"""The Wisp (hero `wisp`, docs/HERO_ART_SPEC.md). 16 x 18, omni: ONE set, a slight 3/4 front that reads from everywhere.

A little living flame wearing a spiky black crown. Curved tongues of unequal height lick up BEHIND and BESIDE the crown: the
tall one on the right, a middle one on the left that leans away, a short one behind the spikes; two small lobes on the body
make its outline a flame, not a dome. Nothing stands upright in the middle, and the crown has no ring: it is a tilted
tiara of five spikes that floats 1 px above the head.

The layers, back to front: the tongues, the lobes, the body, their outline, the crown (its own outline: it IS black, with a
cool rim on the top-left edges), the light (the flame's glow on the crown's underside, the sparks).
"""
from . import canvas as C

W, H = 16, 18
LEG = {"G": "gold", "A": "amber", "E": "ember", "K": "bg0", "s": "stone", "m": "moon", "b": "bone"}


def _rows(a, y0, rows, tint=None):
    """ASCII rows from row y0 down; '.' keeps what is there."""
    for r, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != ".":
                C.put(a, x, y0 + r, LEG[(tint or {}).get(ch, ch)])
    return a


# ---------------------------------------------------------------- the crown

CROWN_X, CROWN_Y = 3, 1  # at rest
CROWN = ["..m.......",  # five spikes, each 2 px wide at its base, the second one the tallest, each lit on its left edge
         "..mK..m...",
         "m.sK..sK.m",
         "sKsKmKsKsK",
         "KKKKKKKKKK",  # tilted: the right end hangs one row lower
         "....KKKKKK"]


def _crown(dx=0, dy=0, rows=None, tint=None, blaze=None):
    """tint: {letter: letter}; blaze: the letter of the black of the spikes (the three rows above the band) in a flash."""
    a = C.new(W, H)
    for r, row in enumerate(rows or CROWN):
        for k, ch in enumerate(row):
            if ch != ".":
                C.put(a, CROWN_X + dx + k, CROWN_Y + dy + r, LEG[blaze if blaze and ch == "K" and r < 4 else (tint or {}).get(ch, ch)])
    return a


def _wear(flame, crown):
    """Outline the flame and put the crown before it. Next to the crown the flame has no outline: black on black would fill
    the notches between the spikes and the gap under them, and the crown would be a hat."""
    a = C.outline(flame, "bg0")
    for y in range(BODY_Y):
        for x in range(W):
            if a[y, x] == C.ci("bg0") and (crown[max(0, y - 1):y + 2, max(0, x - 1):x + 2] != C.T).any():
                a[y, x] = C.T
    C.paste(a, crown, 0, 0)
    return a


def _light(a, pts):
    """{letter: [(x, y), ...]} over the empty air only."""
    for ch, at in pts.items():
        for x, y in at:
            if 0 <= x < W and 0 <= y < H and a[y, x] == C.T:
                C.put(a, x, y, LEG[ch])
    return a


# ---------------------------------------------------------------- the flame

BODY_Y = 8
BODY = ["....EAGGGAAE....",
        "....EAGGGGAE....",
        "...EAGGGGGAAE...",
        "..EAAGGGGGGAE...",
        "..EAGbKGGbKAE...",
        "..EAGKKGGKKAE...",
        "..EEAGGGGGAAE...",
        "...EEAAGAAEE....",
        ".....EEEEE......"]
# the tongues: four poses each, a sway there and back
TALL = [[".............E..",  # from row 0, on the right: the root behind the crown, the tip leaning out
         "............EE..",
         "...........EAE..",
         "..........EAAE..",
         "..........EAE...",
         ".........EAAE...",
         "........EAAAE...",
         "..........AAE..."],
        ["............E...",
         "...........EE...",
         "...........EAE..",
         "...........EAAE.",
         "..........EAAE..",
         ".........EAAE...",
         "........EAAAE...",
         "..........AAE..."],
        ["..........E.....",
         "..........EEE...",
         "...........EAE..",
         "...........EAAE.",
         "...........EAAE.",
         "..........EAAE..",
         ".........EAAE...",
         "..........AAE..."],
        ["................",
         "...........EE...",
         "..........EAE...",
         "..........EAE...",
         "..........EAAE..",
         "..........EAAE..",
         ".........EAAE...",
         "..........AAE..."]]
SIDE = [["................",  # from row 2, on the left: it leans away
         ".E..............",
         ".EE.............",
         "..EAE...........",
         "..EAAE..........",
         "...EAA.........."],
        ["..E.............",
         "..E.............",
         ".EAE............",
         ".EAE............",
         "..EAAE..........",
         "...EAA.........."],
        ["................",
         "..E.............",
         ".EAE............",
         ".EAAE...........",
         "..EAAE..........",
         "...EAA.........."],
        ["................",
         "E...............",
         "EE..............",
         ".EAE............",
         "..EAAE..........",
         "...EAA.........."]]
SHORT = [["........E.......",  # from row 1, behind the spikes: it ends below the tallest one and shows the black of the crown
          ".......EE.......",
          "....E..AE.......",
          "....EAAAAAA....."],
         ["................",
          ".......EE.......",
          "....E..EA.......",
          "....AAAAAAA....."],
         ["................",
          "........EE......",
          ".......EAE......",
          "....EAAAAAA....."],
         [".......E........",
          "........E.......",
          "....E..EAE......",
          "....AAAAAAA....."]]
# the lobes on the body's outline, from row 9
LOBE_L = [["..E.............", "..E.............", ".E.............."],
          ["................", "..E.............", ".E.............."],
          [".E..............", "..E.............", ".E.............."]]
LOBE_R = [["................", "................", ".............E.."],
          ["................", ".............E..", ".............E.."],
          [".............E..", ".............E..", ".............E.."]]


HEAD = ["", ".......G........", "......EGGE......"]  # it stretches 1 px; 1 = as it starts, with air left under the crown


def _flame(tall, side, short, left, right, head=0):
    """The burning Wisp without the crown."""
    a = C.new(W, H)
    _rows(a, 1, SHORT[short])
    _rows(a, 0, TALL[tall])
    _rows(a, 2, SIDE[side])
    _rows(a, 9, LOBE_L[left])
    _rows(a, 9, LOBE_R[right])
    _rows(a, 7, [HEAD[head]])
    return _rows(a, BODY_Y, BODY)


# ---------------------------------------------------------------- idle

SPARKS = [{"G": [(8, 0)], "A": [(1, 1)]}, {"A": [(8, 0), (15, 1)]}, {"E": [(9, 0)], "G": [(15, 4)], "A": [(3, 1)]},
          {"A": [(15, 6), (2, 0)], "G": [(8, 1)]}, {"E": [(1, 0)], "A": [(7, 0)]}, {"G": [(2, 1)], "E": [(8, 0)]},
          {"A": [(1, 1), (15, 2)], "E": [(9, 1)]}, {"E": [(0, 1)], "G": [(15, 1)], "A": [(7, 1)]}]
GLOW = [[5, 8], [5, 7, 10], [6, 9], [4, 6], [5, 8, 10], [6, 9], [5, 7], [4, 8]]  # columns of the amber under the crown


def _under(a, crown, cols):
    """The flame's glow on the underside of the crown: scattered pixels, never a line."""
    for x in cols:
        ys = [y for y in range(H) if crown[y, x] != C.T]
        if ys and a[ys[-1] + 1, x] == C.T:
            C.put(a, x, ys[-1] + 1, "amber")
    return a


def idle():
    """The tongues sway out of phase; the head stretches 1 px and the crown answers one frame later."""
    frames = []
    for i in range(8):
        f = _flame(i // 2, ((i + 3) // 2) % 4, ((i + 6) // 2) % 4, (0, 0, 1, 1, 1, 2, 2, 0)[i], (0, 1, 1, 2, 2, 1, 1, 0)[i], (0, 0, 1, 2, 2, 2, 1, 0)[i])
        c = _crown(dy=(0, 0, 0, -1, -1, -1, -1, 0)[i])
        frames.append(_light(_under(_wear(f, c), c, GLOW[i]), SPARKS[i]))
    return frames


# ---------------------------------------------------------------- pulse (his parry) and dash

FLARE = ["............E...",
         "E...........EE..",
         "EE.........EAE..",
         ".EAE.......EAAE.",
         ".EAAE.....EAAAE.",
         "..EAAE...EAAAE..",
         "..EAAAE.EAAAE...",
         "...EAAAGGAAAE..."]


WIDE = ["...EAAGGGGAE....",  # the body swollen by the flash
        "...EAGGGGGAAE...",
        "..EAGGGGGGAAE..."] + BODY[3:]


def pulse():
    """The crown flares gold and jumps, the tongues flare up round it, sparks leave it; then it cools and sinks back."""
    f = [_flame(1, 1, 2, 0, 1, 2)]
    for lobes in ((2, 2), (0, 1)):
        a = _rows(C.new(W, H), 0, FLARE)
        _rows(a, 9, LOBE_L[lobes[0]])
        _rows(a, 9, LOBE_R[lobes[1]])
        f.append(_rows(a, BODY_Y, WIDE))
    f.append(_flame(3, 2, 1, 1, 0, 0))
    tint = ({"m": "G", "s": "A"}, {"m": "G", "s": "G"}, {"m": "G", "s": "G"}, {"m": "A", "s": "E"})
    light = ({"G": [(8, 0)]}, {"G": [(8, 0), (0, 1), (15, 1)], "A": [(15, 5)]}, {"A": [(8, 0), (0, 0), (15, 0)], "E": [(0, 6)]}, {"E": [(8, 0), (1, 1)]})
    frames = []
    for i in range(4):
        c = _crown(dy=(-1, -1, -1, 0)[i], tint=tint[i], blaze="G" if i == 1 else None)
        frames.append(_light(_under(_wear(f[i], c), c, GLOW[i]), light[i]))
    return frames


DASH_BODY = ["......EEAGAE....",
             ".....EAAGGGAE...",
             "...EEAAGGGGGAE..",
             "..EEAAGGGGGGAE..",
             ".EEAAAbKGGbKGAE.",
             "...EEAKKGGKKGAE.",
             "..EEEAAGGGGGAE..",
             "....EEEAAGAAE...",
             "......EEEEEE...."]
# the tongues bent back by the speed, from row 1; the streaming lobes, from row 9
DASH_TONGUES = [["................",
                 "..........EE....",
                 "......EE...EAE..",
                 ".......E...EAE..",
                 "..........EAAE..",
                 "E........EAAE...",
                 ".EE.....EAAAE..."],
                ["................",
                 ".........EE.....",
                 ".....EE...EEE...",
                 "......E....EAE..",
                 "..........EAAE..",
                 ".........EAAE...",
                 "EEE....EEAAAE..."],
                ["..........E.....",
                 "......E...EE....",
                 "......EE...EAE..",
                 "..........EAAE..",
                 "..........EAE...",
                 "EE.......EAAE...",
                 "..E.....EAAAE..."]]
DASH_LOBES = [["................", "EE..............", ".EE.............", "................", "EEE.............", "................", "..EE............"],
              ["EE..............", "..E.............", "E...............", "EE..............", ".EE.............", "................", "...E............"],
              ["..EE............", "E...............", ".E..............", "E...............", "..E.............", "EE..............", "................"]]
DASH_CROWN = ["..m.......",  # tilted back: the left end hangs
              "..mK..m...",
              "..sK..sK.m",
              "msKmK.sKsK",
              "sKKKKKKKKK",
              "KKKKKK...."]


def dash():
    """Low and long, everything streams back; the crown trails him, tilted back, and swings by 1 px."""
    frames = []
    light = ({"A": [(15, 1)]}, {"A": [(0, 2)], "E": [(15, 3)]}, {"E": [(1, 0)], "G": [(14, 0)]})
    for i, dx in enumerate((-1, -2, -1)):
        a = _rows(C.new(W, H), 1, DASH_TONGUES[i])
        _rows(a, 9, DASH_LOBES[i])
        _rows(a, BODY_Y, DASH_BODY)
        c = _crown(dx, (0, 0, -1)[i], DASH_CROWN)
        frames.append(_light(_under(_wear(a, c), c, ((5, 9), (6, 8), (4, 8))[i]), light[i]))
    return frames


# ---------------------------------------------------------------- death

DYING = [[".........E......",  # the flame gutters: its eyes close, it sinks into itself (drawn from the ground up)
          "...E....EE......",
          "...EE..EAE......",
          "....EAAGAAE.....",
          "...EAGGGGGAE....",
          "...EAGGGGGGAE...",
          "...EKKKGGKKKE...",
          "...EAAGGGGAAE...",
          "....EEAAAAEE...."],
         ["........EE......",
          "....E..EAE......",
          "....EEAAGAE.....",
          "...EAGGGGGAE....",
          "...EKKKGKKKE....",
          "....EEAAAEE....."],
         ["......E..E......",
          "......EEAE......",
          ".....EAGGAE.....",
          ".....EEAAEE....."],
         ["........E.......",
          ".......EAE......",
          ".......AGAE....."],
         [".......EA......."]]
# the four pieces of the broken crown in the air, and as they lie
SHARD = {"a": ["bs.", "mKs", ".KK"], "b": [".b.", "mKK", "sKK", ".K."], "c": ["bs.", "mKK", ".KK"], "d": ["b..", "mKK"]}
LYING = {"a": [".bs.", "mKKs", "KKKK"], "b": [".b.", "mKK", "sKK", "KKK"], "c": ["bs..", "mKK.", "sKKK", ".KKK"], "d": ["b..", "mKK"]}
HALF_L = ["..m..", "..mK.", "m.sK.", "sKsKm", "KKKKK"]
HALF_R = [".m...", ".sK..", "msKm.", "KsKsK", "KKKKK"]


def _ground(rows):
    a = C.new(W, H)
    return _rows(a, H - 1 - len(rows), rows)


def _place(parts, at):
    a = C.new(W, H)
    for n, (x, y) in at.items():
        C.paste(a, C.from_ascii(parts[n], LEG), x, y)
    return a


def death():
    """Struck; the flame gutters, the crown drops onto it, cracks and breaks into four shards; the embers rise. The last two
    frames stay on the floor: the shards with their grey rim and a few embers."""
    struck = C.recolor(C.recolor(_flame(1, 1, 2, 1, 1, 2), {"amber": "gold"}), {"ember": "amber"})
    frames = [_light(_wear(struck, _crown(dy=-1, tint={"m": "G", "s": "A"})), {"A": [(0, 1), (15, 6), (8, 0)]})]
    low = [C.outline(_ground(rows), "bg0") for rows in DYING]
    halves = {"l": HALF_L, "r": HALF_R}

    def over(i, crown, light):
        a = low[i].copy()
        C.paste(a, crown, 0, 0)
        return _light(a, light)

    frames.append(over(0, _crown(0, 4), {"A": [(12, 3), (2, 5)], "E": [(9, 2), (14, 6)]}))
    frames.append(over(1, _place(halves, {"l": (2, 7), "r": (8, 8)}), {"G": [(7, 8)], "A": [(12, 5), (1, 6)], "E": [(5, 3), (10, 2)]}))
    frames.append(over(2, _place(halves, {"l": (0, 9), "r": (10, 10)}), {"G": [(7, 11), (2, 5)], "A": [(8, 7), (13, 6)], "E": [(10, 3), (4, 2)]}))
    frames.append(over(3, _place(SHARD, {"a": (0, 10), "b": (4, 8), "c": (11, 8), "d": (2, 14)}), {"G": [(8, 11)], "A": [(3, 6), (12, 5), (9, 8)], "E": [(6, 3), (14, 2)]}))
    frames.append(over(4, _place({**SHARD, "a": LYING["a"]}, {"a": (0, 12), "b": (5, 11), "c": (11, 10), "d": (1, 16)}), {"G": [(8, 12)], "A": [(3, 8), (12, 7)], "E": [(7, 5), (13, 3)]}))
    rest = {"a": (0, 12), "b": (6, 14), "c": (11, 11), "d": (2, 16)}
    frames.append(_light(_place(LYING, rest), {"G": [(5, 15)], "A": [(8, 11), (11, 16)], "E": [(5, 8), (12, 5)]}))
    frames.append(_light(_place(LYING, rest), {"A": [(5, 15), (9, 8), (12, 16)], "E": [(8, 12), (4, 5)]}))
    return frames


SPRITES = {"wisp_idle": idle, "wisp_pulse": pulse, "wisp_dash": dash, "wisp_death": death}
