"""FX_V2 sprites (update stage U5, src/render/fxV2.ts): soft glows, light pools, ground fog banks, ground details, dash
ghosts, root tips, the grasp's fissures and the boss scene of stage U5d. Drawn while the render constant FX_V2 is on (since 0.11.0).

Rules (tools/validate_palette.py `fx_` table, docs/ASSETS_SPEC.md "Effects v2"): 1-bit alpha, softness = ordered dither;
violet only in the glow of violet projectiles, red only in the glow of blades, teal only in the
Slow Time pickup's glow. No randomness: every shape is a formula or a table.
"""
import math

import numpy as np

from . import canvas as C
from . import knight


def _glow(size, r, layers, ox=0, squash=1.0, h=None):
    """A round dithered light: `layers` = (colour, coverage in the centre, relative radius), drawn outside in."""
    h = h or size
    a = C.new(size, h)
    xx, yy = C.grid(size, h)
    d = np.sqrt((xx - size / 2) ** 2 + ((yy - h / 2) / squash) ** 2)
    yi, xi = np.mgrid[0:h, 0:size]
    order = (C.BAYER4[(yi + ox) % 4, (xi + ox) % 4] + 0.5) / 16
    for col, cover, rel in layers:
        q = np.clip(1 - (d / (r * rel)) ** 1.6, 0, 1) * cover
        a[(q > order)] = C.ci(col)
    return a


def _halo(r, core, col, cover, ox, oy):
    """The glow of a threat: a few dots close round its sprite, the same in all four quarters (a lopsided one looks like
    dirt), none within `core` px of the centre: the first pixels round the silhouette stay free, its edge readable."""
    a = C.new(28, 28)
    q = (np.abs(np.arange(28) - 13.5) + 0.5).astype(int)
    dx, dy = np.meshgrid(q, q)
    d = np.hypot(dx - 0.5, dy - 0.5)
    order = (C.BAYER4[(dy + oy) % 4, (dx + ox) % 4] + 0.5) / 16
    a[(np.clip(1 - (d / r) ** 2.4, 0, 1) * cover > order) & (d >= core)] = C.ci(col)
    return a


# Stage U5c: about half the area and half the density of the first glows (they overloaded a full screen). The numbers were
# searched for the best contrast of the threat over its own glow (tools/check_readability.py): never below the old one.
def glow_violet():
    """Under violet projectiles, by their size (small orb / shard, large orb, wraith): violet_dark only."""
    return [_halo(8.0, 6.5, "violet_dark", 0.7, 1, 2), _halo(9.8, 6.5, "violet_dark", 0.25, 3, 2), _halo(10.3, 7.0, "violet_dark", 0.35, 3, 3)]


def glow_blood():
    """Under blades (two flicker sizes): sparse blood_dark, so the blade's own red keeps its contrast to the floor."""
    return [_halo(9.6, 7.0, "blood_dark", 0.35, 2, 3), _halo(9.6, 7.0, "blood_dark", 0.25, 0, 0)]


def glow_hero():
    """A faint warm pool under the hero: earth, with a few dry grains near the centre."""
    return [_glow(36, r, [("earth", 0.7, 1.0), ("dry", 0.3, 0.75)], ox=i) for i, r in enumerate((16.0, 17.5))]


def _pickup_glow(outer, inner):
    return [_glow(28, r, [(outer, 0.32, 1.0), (inner, 0.5, 0.7)], ox=0) for r in (10.0, 11.8, 13.6)]


def glow_teal():
    return _pickup_glow("teal", "teal")


def glow_gold():
    return _pickup_glow("amber", "gold")


def light():
    """A lamp's pool of light on the ground (flat ellipse), two flicker sizes."""
    return [_glow(56, r, [("earth", 0.7, 1.0), ("dry", 0.1, 0.7)], ox=i, squash=0.46, h=26)
            for i, r in enumerate((26.0, 27.8))]


def fog():
    """Ground fog banks (one flat tone, blended by the game like the fog layer): a few overlapping flat lobes."""
    frames = []
    for lobes in (((22, 9, 21, 4.4), (48, 7, 26, 5.6), (76, 9, 19, 4.0)), ((18, 8, 17, 3.6), (44, 9, 24, 4.6), (72, 7, 23, 5.4))):
        a = C.new(96, 16)
        xx, yy = C.grid(96, 16)
        for cx, cy, rx, ry in lobes:
            a[((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1] = C.ci("fog")
        frames.append(a)
    return frames


CRACKS = (
    ["..#...........", "...##.........", ".....#..##....", ".....###..#...", "....#......##.", "...#.........#", ".##...........", ".............."],
    ["..........#...", "........##....", ".......#......", "..##..#.......", ".#..##........", "......#.......", ".......##.....", ".........#...."],
    ["#.............", ".##...........", "...#....###...", "....####...#..", "......#.....#.", "......#.......", ".....#........", ".............."],
    ["......#.......", "......#.......", ".....#.#......", "....#...##....", "..##......#...", ".#.........##.", "..............", ".............."],
)


def crack():
    """Hairline cracks in the flagstones: bg0 with a stone_dark lit lip under it."""
    frames = []
    for rows in CRACKS:
        a = C.from_ascii(rows, {"#": "bg0"})
        lip = C.shifted(a, 0, 1)
        a[(a == C.T) & (lip != C.T)] = C.ci("stone_dark")
        frames.append(a)
    return frames


def dust():
    """Bone dust: a few pale grains on the ground (stone, one dimmed bone chip)."""
    rows = (
        ["..s.......", "....s.s...", ".s..b..s..", "...s.s....", "......s...", ".........."],
        ["......s...", ".s.s......", "....sb..s.", "..s...s...", ".....s....", ".........."],
        ["...s......", ".....s.s..", "..sb......", ".s..s..s..", "....s.....", ".........."],
    )
    return [C.from_ascii(r, {"s": "stone", "b": "moon"}) for r in rows]


def _ghost(src, body, core):
    """A dash afterimage: the hero's dash silhouette in its own size, dithered (first denser, then sparser)."""
    frames = []
    for i, keep in enumerate((0.5, 0.25)):
        a = C.new(src.shape[1], src.shape[0])
        op = src != C.T
        a[op] = C.ci(body)
        inner = op.copy()
        for nb in C.neighbors4(src):
            inner &= nb != C.T
        a[inner] = C.ci(core)
        frames.append(C.dither_out(a, keep, ox=i))
    return frames


def ghost_knight():
    return _ghost(knight.dash("side")[1], "moon", "bone")


def root_tip():
    """A root breaking the ground (four heights): earth and dry, a dark outline, a clod at its foot."""
    spine = ((4, 11), (4, 10), (3, 9), (3, 8), (4, 7), (5, 6), (5, 5), (4, 4), (3, 3), (3, 2))
    frames = []
    for n in (2, 4, 5, 7):
        a = C.new(10, 14)
        for k in range(n):
            x, y = spine[k]
            C.put(a, x, y + 1, "dry")
            if k < n - 2:
                C.put(a, x + 1, y + 1, "earth")
        a = C.outline(a, "bg0")
        for x, col in ((1, "earth"), (2, "dry"), (6, "earth"), (7, "dry"), (8, "earth")):
            C.put(a, x, 13 if x % 2 else 12, col)
        frames.append(a)
    return frames


def ground_crack():
    """The fissures running out from under a grasping hand (three stages): bg0 splits with a lit stone_dark lip. No red:
    the hand's own crack ring (grasp_crack) carries it, and it alone shows where the danger is. The fourth frame is the
    scar that stays when the hand is gone."""
    frames = []
    arms = ((0.25, 11), (1.35, 8), (2.35, 10), (3.45, 11), (4.4, 8), (5.45, 10))
    for stage in (0.64, 0.82, 1.0, 1.0):
        a = C.new(36, 26)
        for k, (ang, ln) in enumerate(arms):
            x, y = 18.0, 13.0
            for s in range(int(ln * stage) + 1):
                bend = math.sin(s * 0.9 + k * 2.1) * 0.4
                x += math.cos(ang + bend)
                y += math.sin(ang + bend) * 0.62
                if s < 3:  # under the hand itself: its own art (grasp_crack) is drawn there
                    continue
                C.put(a, int(x), int(y), "stone_dark" if s % 3 else "bg0")
                C.put(a, int(x), int(y) + 1, "bg0")
        frames.append(a)
    return frames


# ---------------------------------------------------------------- the boss scene (stage U5d, src/render/bossScene.ts)
def _vine(size, stems, stages=(0.3, 0.55, 0.8, 1.0)):
    """Thorn vines creeping over the ground, in stages of growth. A stem = (start, heading, length, bend, phase,
    thickness): the start is a point (x, y), or (parent, step) = a branch that sets out when its parent stem has grown to
    that step. Loam and earth with dry lights, thorns, fern leaves."""
    paths = []
    for start, ang, ln, bend, ph, _ in stems:
        born = 0
        if start[0] < 0:  # a branch: (-1 - parent, step)
            parent = paths[-1 - start[0]]
            born = parent[0] + start[1]
            x, y = parent[1][min(start[1], len(parent[1]) - 1)][:2]
        else:
            x, y = start
        pts = []
        for s in range(ln):
            h = ang + math.sin(s * 0.13 + ph) * bend
            x += math.cos(h)
            y += math.sin(h)
            pts.append((x, y, h))
        paths.append((born, pts))
    full = max(born + len(pts) for born, pts in paths)
    frames = []
    for grown in stages:
        a = C.new(*size)
        lights, extras = [], []
        for (born, pts), (_, ang, ln, _, _, thick) in zip(paths, stems):
            n = max(0, min(ln, int(round(grown * full)) - born))
            for s, (x, y, h) in enumerate(pts[:n]):
                w = max(1, int(round(thick * (1 - s / ln) + 0.7)))
                for k in range(w):
                    col = "earth" if k == w - 1 and w > 1 else "loam"
                    if abs(math.cos(h)) > 0.7:
                        C.put(a, int(x), int(y) + k, col)
                    else:
                        C.put(a, int(x) + k, int(y), col)
                if s < n - 2:
                    lights.append((int(x), int(y), s))
                side = 1 if (s // 9) % 2 else -1
                nx, ny = -math.sin(h) * side, math.cos(h) * side
                if s % 9 == 5 and s < n - 2:
                    for q in (2, 3):
                        extras.append((int(round(x + nx * q)), int(round(y + ny * q)), "dry"))
                if s % 13 == 8 and s < n - 4:
                    for q, r in ((2, 0), (3, 0), (3, 1), (4, 1), (4, 0)):
                        extras.append((int(round(x - nx * q + r)), int(round(y - ny * q)), "fern"))
        for x, y, i in lights:
            if i % 4 < 2:
                C.put(a, x, y, "dry" if i % 4 == 0 else "earth")
        for x, y, col in extras:
            C.put(a, x, y, col)
        frames.append(C.outline(a, "bg0"))
    return frames


def vine_side():
    return _vine((68, 38), (((0, 16), 0.12, 64, 0.8, 0.4, 3.0), ((0, 25), 0.1, 44, 0.7, 2.4, 2.0),
                            ((-1, 14), -0.9, 22, 0.8, 1.2, 1.2), ((-1, 32), 0.9, 20, 0.9, 3.0, 1.2), ((-2, 16), 0.8, 18, 0.7, 0.6, 1.0)))


def vine_low():
    up = -math.pi / 2
    return _vine((48, 40), (((22, 40), up - 0.1, 38, 0.8, 0.2, 2.8), ((28, 40), up + 0.45, 30, 0.7, 2.2, 2.0),
                            ((-1, 10), up - 0.9, 22, 0.6, 1.0, 1.2), ((-1, 22), up + 0.8, 14, 0.7, 2.0, 1.0)))


def eyes():
    """A pair of pale eyes in the dark trees: a slit, half open, open (stone and moon: dim; the lookers of the stalkers
    are two violet dots)."""
    rows = (["...........", "...........", ".sss...sss.", "..........."],
            ["...........", ".sss...sss.", ".mms...smm.", "..........."],
            [".sss...sss.", "smbm...mbms", ".mms...smm.", "..........."])
    return [C.from_ascii(r, {"s": "stone", "m": "moon", "b": "bone"}) for r in rows]


def wisp():
    """A thin curl of pale light, three phases of its curl; it thins out downwards."""
    frames = []
    for i in range(3):
        a = C.new(7, 15)
        for y in range(15):
            if y > 8 and (y + i) % 3 == 0:
                continue
            x = 3 + int(round(math.sin(y * 0.62 + i * 2.1) * (0.6 + y * 0.09)))
            C.put(a, x, y, "bone" if 1 < y < 5 else "moon" if y < 10 else "stone")
        frames.append(a)
    return frames


def ripple():
    """A flat streak of a ripple in the ground fog, thinning out: broken level lines, never a curve."""
    frames = []
    for keep in (1, 2, 3):
        a = C.new(46, 7)
        for y, x0, x1, col in ((1, 14, 36, "stone"), (3, 3, 43, "moon"), (5, 10, 31, "stone")):
            for x in range(x0, x1):
                if (x * 5 + y * 3) % 17 < (13, 8, 5)[keep - 1]:
                    C.put(a, x, y + (1 if (x // 11 + y) % 4 == 0 else 0), col)
        frames.append(a)
    return frames


def mist():
    """A bank of mist: one flat tone with a dithered rim, blended by the game. The third one is the Lich's cold mist, paler."""
    frames = []
    for lobes in (((26, 10, 24, 5.5), (54, 8, 28, 6.4), (80, 11, 17, 4.6)), ((20, 9, 19, 5.0), (50, 11, 28, 5.6), (76, 8, 21, 5.8))):
        a = C.new(100, 18)
        xx, yy = C.grid(100, 18)
        d = np.minimum.reduce([np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2) for cx, cy, rx, ry in lobes])
        yi, xi = np.mgrid[0:18, 0:100]
        a[np.clip((1 - d) / 0.42, 0, 1) > (C.BAYER4[yi % 4, xi % 4] + 0.5) / 16] = C.ci("mist")
        frames.append(a)
    frames.append(C.recolor(frames[0], {"mist": "stone"}))
    return frames


def bird():
    """A crow on the wing (three beats), seen from the side, flying left: near-black with a lit back."""
    rows = (["....d......", "....dd.....", ".b..ddd....", "sbbbbddbb..", "..bbbbbbbbd", "...........", "..........."],
            ["...........", "...........", ".b.........", "sbbdddddb..", "..bbbbbbbbd", "...........", "..........."],
            ["...........", "...........", ".b.........", "sbbbbdbbb..", "..bbbdddbbd", "....ddd....", "....dd....."])
    return [C.outline(C.from_ascii(r, {"b": "bg1", "d": "stone_dark", "s": "stone"}), "bg0") for r in rows]


def bird_small():
    rows = (["..s..", "mss..", "..sss"], [".....", "msss.", "..s.s"], [".....", "mss..", ".ssss"])
    return [C.from_ascii(r, {"s": "stone", "m": "moon"}) for r in rows]


def lamp_flare():
    """The lamp catches again: its pool of light, a shade warmer (dry), and the flame in its glass (amber, gold)."""
    return [_glow(56, 27.8, [("dry", 0.42, 0.95)], squash=0.46, h=26)]


def lamp_flame():
    rows = ([".a.", "aga", ".a."], ["...", ".a.", "..."])
    return [C.from_ascii(r, {"a": "amber", "g": "gold"}) for r in rows]


SPRITES = {
    "fx_glow_violet": glow_violet, "fx_glow_blood": glow_blood, "fx_glow_hero": glow_hero, "fx_glow_teal": glow_teal,
    "fx_glow_gold": glow_gold, "fx_light": light, "fx_fog": fog, "fx_crack": crack, "fx_dust": dust,
    "fx_ghost_knight": ghost_knight, "fx_root_tip": root_tip, "fx_ground_crack": ground_crack,
    "fx_vine_side": vine_side, "fx_vine_low": vine_low, "fx_eyes": eyes, "fx_wisp": wisp, "fx_ripple": ripple, "fx_mist": mist,
    "fx_bird": bird, "fx_bird_small": bird_small, "fx_lamp_flare": lamp_flare, "fx_lamp_flame": lamp_flame,
}
