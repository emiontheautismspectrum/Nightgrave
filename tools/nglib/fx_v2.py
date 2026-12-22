"""FX_V2 sprites (update stage U5, src/render/fxV2.ts): soft glows, light pools, ground fog banks, ground details, dash
ghosts, root tips and the grasp's fissures. DARK until the render constant FX_V2 is on.

Rules (tools/validate_palette.py `fx_` table, docs/ASSETS_SPEC.md "Effects v2"): 1-bit alpha, softness = ordered dither;
violet only in the glow of violet projectiles, red only in the glow of blades and the grasp's fissures, teal only in the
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


def _halo(r, core, col, cover, ox):
    """A glow that leaves the first pixels round the threat (radius `core`) almost free: its edge stays readable."""
    a = _glow(28, r, [(col, cover, 1.0)], ox=ox)
    xx, yy = C.grid(28, 28)
    near = np.sqrt((xx - 14) ** 2 + (yy - 14) ** 2) < core
    a[near & (_glow(28, r, [(col, 0.05, 1.0)], ox=ox) == -1)] = -1
    return a


def glow_violet():
    """Under violet projectiles, by their size (small orb / shard, large orb, wraith): violet_dark only."""
    return [_halo(r, c, "violet_dark", 0.62, i) for i, (r, c) in enumerate(((11.0, 7.0), (12.5, 8.5), (14.0, 9.5)))]


def glow_blood():
    """Under blades (two flicker sizes): sparse blood_dark, so the blade's own red keeps its contrast to the floor."""
    return [_halo(r, 10.0, "blood_dark", c, i) for i, (r, c) in enumerate(((13.4, 0.6), (14.0, 0.55)))]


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


def ghost_wisp():
    return _ghost(heroes.wisp_dash()[0], "ember", "amber")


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
    """The fissures running out from under a grasping hand (three stages): bg0 splits with a blood_dark glow in them.
    The fourth frame is what stays when the hand is gone: a dead stone scar without any red (red means danger)."""
    frames = []
    arms = ((0.25, 15), (1.35, 10), (2.35, 14), (3.45, 15), (4.4, 10), (5.45, 13))
    for stage, glow in ((0.45, "blood_dark"), (0.72, "blood_dark"), (1.0, "blood_dark"), (1.0, "stone_dark")):
        a = C.new(36, 26)
        for k, (ang, ln) in enumerate(arms):
            x, y = 18.0, 13.0
            for s in range(int(ln * stage) + 1):
                bend = math.sin(s * 0.9 + k * 2.1) * 0.4
                x += math.cos(ang + bend)
                y += math.sin(ang + bend) * 0.62
                if s < 4:  # under the hand itself: its own art (grasp_crack) is drawn there
                    continue
                C.put(a, int(x), int(y), glow if s % 3 else "bg0")
                C.put(a, int(x), int(y) + 1, "bg0")
        frames.append(a)
    return frames


SPRITES = {
    "fx_glow_violet": glow_violet, "fx_glow_blood": glow_blood, "fx_glow_hero": glow_hero, "fx_glow_teal": glow_teal,
    "fx_glow_gold": glow_gold, "fx_light": light, "fx_fog": fog, "fx_crack": crack, "fx_dust": dust,
    "fx_ghost_knight": ghost_knight, "fx_ghost_wisp": ghost_wisp, "fx_root_tip": root_tip, "fx_ground_crack": ground_crack,
}
