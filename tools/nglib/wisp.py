"""The Wisp (hero `wisp`, docs/HERO_ART_SPEC.md). 16 x 18, omni: ONE set, a slight 3/4 front that reads from everywhere.

A little living flame wearing a spiky black crown. Curved tongues of unequal height lick up BEHIND and BESIDE the crown: the
tall one grows out of the right shoulder, a low one on the left leans away, a short one is behind the spikes; two small lobes
on the body make its outline a flame, not a dome. Nothing stands upright in the middle, and the crown has no ring: it is a
tilted tiara of five spikes with air between it and the head.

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
         "..mK......",
         "m.sKm.m...",
         "sKsKsKsKm.",
         "KKKKKKsKsK",  # tilted: the right end, spikes and all, is one row lower
         "....KKKKKK"]


def _crown(dx=0, dy=0, rows=None, tint=None, blaze=None):
    """tint: {letter: letter}; blaze: the letter of the black of the spikes in a flash (above their bases: the notches stay)."""
    a = C.new(W, H)
    for r, row in enumerate(rows or CROWN):
        for k, ch in enumerate(row):
            if ch != ".":
                C.put(a, CROWN_X + dx + k, CROWN_Y + dy + r, LEG[blaze if blaze and ch == "K" and r < 2 else (tint or {}).get(ch, ch)])
    return a


def _wear(flame, crown):
    """Outline the flame and put the crown before it. Next to the crown the flame has no outline: black on black would fill
    the notches between the spikes and the gap under them, and the crown would be a hat."""
    a = C.outline(flame, "bg0")
    for y in range(BODY_Y):
        for x in range(W):
            near = crown[max(0, y - 1):y + 2, max(0, x - 1):x + 2], crown[max(0, y - 4):y, x]  # round it, and below it
            if a[y, x] == C.ci("bg0") and any((c != C.T).any() for c in near):
                a[y, x] = C.T
    C.paste(a, crown, 0, 0)
    return a


def _light(a, pts):
    """{letter: [(x, y), ...]} into the empty air (a hidden one is an error)."""
    for ch, at in pts.items():
        for x, y in at:
            assert a[y, x] == C.T, f"a hidden spark: {x}, {y}"
            C.put(a, x, y, LEG[ch])
    return a


# ---------------------------------------------------------------- the flame

BODY_Y = 8
BODY = ["....AAGGGAA.....",
        "....EAGGGGAE....",
        "...EAGGGGGAAE...",
        "..EAAGGGGGGAE...",
        "..EAGbKGGbKAE...",
        "..EAGKKGGKKAE...",
        "..EEAGGGGGAAE...",
        "...EEAAGAAEE....",
        ".....EEEEE......"]
# the tongues: four poses each, a sway there and back
TALL = [["..............E.",  # from row 0, on the right: the shoulder of the flame runs up into it; it bulges, and its tip sways
         "............EE..",
         "...........EAE..",
         "...........EAE..",
         "..........EAAE..",
         "..........EAAAE.",
         "..........EAAAE.",
         "..........AAAE..",
         "...........AAE.."],
        ["............E...",
         "............EE..",
         "...........EAE..",
         "...........EAAE.",
         "..........EAAAE.",
         "..........EAAAE.",
         "..........EAAE..",
         "..........AAAE..",
         "...........AAE.."],
        ["...........E....",
         "...........EE...",
         "...........EAE..",
         "...........EAAE.",
         "...........EAAE.",
         "..........EAAAE.",
         "..........EAAE..",
         "..........AAAE..",
         "...........AAE.."],
        ["................",
         "............E...",
         "...........EE...",
         "...........EAE..",
         "..........EAAE..",
         "..........EAAAE.",
         "..........EAAAE.",
         "..........AAAE..",
         "...........AAE.."]]
SIDE = [["................",  # from row 2, on the left: a low one, it leans away and leaves the end of the crown free
         "................",
         "E...............",
         ".E..............",
         ".EE.............",
         ".EAE............",
         "..EAA..........."],
        ["................",
         "................",
         "..E.............",
         "..E.............",
         ".EE.............",
         ".EAE............",
         "..EAA..........."],
        ["................",
         "..E.............",
         ".E..............",
         ".EE.............",
         ".EAE............",
         ".EAAE...........",
         "..EAA..........."],
        ["................",
         "................",
         "................",
         ".E..............",
         ".EE.............",
         ".EAE............",
         "..EAA..........."]]
SHORT = [["................",  # from row 1, behind the spikes: it ends below the tallest one and shows the black of the crown
          "........EE......",
          "....E..EA.......",
          "....EAAAAAA....."],
         ["................",
          ".......EE.......",
          "....E..EA.......",
          "....AAAAAAA....."],
         ["................",
          "........E.......",
          ".......EAE......",
          "....EAAAAAA....."],
         ["................",
          "................",
          "....E..EAE......",
          "....AAAAAAA....."]]
# the lobes on the body's outline, from row 9
LOBE_L = [["..E.............", "..E.............", ".E.............."],
          ["................", "..E.............", ".E.............."],
          [".E..............", "..E.............", ".E.............."]]
LOBE_R = [["................", "................", ".............E.."],
          ["................", ".............E..", ".............E.."],
          [".............E..", ".............E..", ".............E.."]]


INHALE = "....AGGGGGA....."  # the first row of the body one frame before the crown rises
STRETCH = "......EGGE......"  # the head 1 px higher, only while the crown is up: there is always air between them


def _flame(tall, side, short, left, right, head=0):
    """The burning Wisp without the crown. short: None = no tongue behind the spikes.
    head: 0 at rest, 1 = it breathes in, 2 = it stretches."""
    a = C.new(W, H)
    if short is not None:
        _rows(a, 1, SHORT[short])
    _rows(a, 0, TALL[tall])
    _rows(a, 2, SIDE[side])
    _rows(a, 9, LOBE_L[left])
    _rows(a, 9, LOBE_R[right])
    _rows(a, BODY_Y, BODY)
    if head == 2:
        _rows(a, BODY_Y - 1, [STRETCH])
    return _rows(a, BODY_Y, [INHALE]) if head else a


# ---------------------------------------------------------------- idle

SPARKS = [{"G": [(9, 0)], "A": [(0, 1)]}, {"A": [(15, 3)], "G": [(3, 0)]}, {"E": [(8, 0)], "G": [(2, 0)]},
          {"A": [(15, 6)], "G": [(1, 1)]}, {"E": [(1, 0)], "A": [(7, 0)]}, {"G": [(1, 2)], "E": [(8, 0)]},
          {"A": [(1, 1), (15, 2)]}, {"E": [(2, 1)], "G": [(15, 3)], "A": [(8, 0)]}]
GLOW = [[5, 8], [6, 9], [5, 7, 9], [6, 9], [5, 8], [4, 6, 9], [5, 8], [6, 9]]  # columns of the amber under the crown


def _under(a, crown, cols):
    """The flame's glow on the underside of the crown: scattered pixels, never a line."""
    for x in cols:
        y = max(y for y in range(H) if crown[y, x] != C.T) + 1
        assert a[y, x] == C.T, f"no air under the crown: {x}, {y}"
        C.put(a, x, y, "amber")
    return a


def idle():
    """The tongues sway out of phase; he breathes in, a frame later the crown rises; he sinks back, a frame later the crown."""
    frames = []
    for i in range(8):
        f = _flame(i // 2, (i // 2 + 1) % 4, ((i + 5) // 2) % 4, (0, 0, 1, 1, 1, 2, 2, 0)[i], (0, 1, 1, 2, 2, 1, 1, 0)[i], (0, 0, 1, 2, 2, 2, 0, 0)[i])
        c = _crown(dy=(0, 0, 0, -1, -1, -1, -1, 0)[i])
        frames.append(_light(_under(_wear(f, c), c, GLOW[i]), SPARKS[i]))
    return frames


# ---------------------------------------------------------------- pulse (his parry) and dash

FLARE = ["............E...",
         "............EE..",
         "E..........EAE..",
         ".E.........EAAE.",
         ".EE.......EAAAE.",
         ".EAE......EAAAE.",
         ".EAAE.....EAAE..",
         "..EAAGGGGGAAAE.."]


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
    f.append(_flame(3, 2, None, 1, 0, 0))
    tint = ({"m": "G", "s": "A"}, {"m": "G", "s": "G"}, {"m": "G", "s": "G"}, {"m": "A", "s": "E"})
    light = ({"G": [(8, 0)]}, {"G": [(8, 0), (3, 0), (15, 1)], "A": [(0, 0)]}, {"A": [(8, 0), (2, 1), (15, 0)], "E": [(15, 2)]}, {"E": [(8, 0), (1, 1)]})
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
        frames.append(_light(_under(_wear(a, c), c, ((5, 8), (6, 8), (4, 8))[i]), light[i]))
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
