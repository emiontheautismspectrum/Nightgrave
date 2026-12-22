"""FX_V2 sprites (update stage U5, src/render/fxV2.ts): soft glows, light pools, ground fog banks, ground details, dash
ghosts, root tips and the grasp's fissures. DARK until the render constant FX_V2 is on.

Rules (tools/validate_palette.py `fx_` table, docs/ASSETS_SPEC.md "Effects v2"): 1-bit alpha, softness = ordered dither;
violet only in the glow of violet projectiles, red only in the glow of blades, teal only in the
Slow Time pickup's glow. No randomness: every shape is a formula or a table.
"""
import math

import numpy as np

from . import canvas as C
from . import heroes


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
    return _ghost(heroes.knight_dash()[0], "moon", "bone")


def root_tip():
    """A root breaking the ground (four heights): earth and dry, a dark outline, a clod at its foot."""
    spine = ((4, 11), (4, 10), (3, 9), (3, 8), (4, 7), (5, 6), (5, 5), (4, 4), (3, 3), (3, 2))
    frames = []
    for n in (2, 5, 8, 10):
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
    arms = ((0.25, 15), (1.35, 10), (2.35, 14), (3.45, 15), (4.4, 10), (5.45, 13))
    for stage in (0.45, 0.72, 1.0, 1.0):
        a = C.new(36, 26)
        for k, (ang, ln) in enumerate(arms):
            x, y = 18.0, 13.0
            for s in range(int(ln * stage) + 1):
                bend = math.sin(s * 0.9 + k * 2.1) * 0.4
                x += math.cos(ang + bend)
                y += math.sin(ang + bend) * 0.62
                if s < 4:  # under the hand itself: its own art (grasp_crack) is drawn there
                    continue
                C.put(a, int(x), int(y), "stone_dark" if s % 3 else "bg0")
                C.put(a, int(x), int(y) + 1, "bg0")
        frames.append(a)
    return frames


SPRITES = {
    "fx_glow_violet": glow_violet, "fx_glow_blood": glow_blood, "fx_glow_hero": glow_hero, "fx_glow_teal": glow_teal,
    "fx_glow_gold": glow_gold, "fx_light": light, "fx_fog": fog, "fx_crack": crack, "fx_dust": dust,
    "fx_ghost_knight": ghost_knight, "fx_root_tip": root_tip, "fx_ground_crack": ground_crack,
}
