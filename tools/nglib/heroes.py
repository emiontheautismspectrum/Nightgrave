"""The Wisp (16x16 canvas, light from the top-left) and the hero shadow. The Knight: knight.py, the Mage: mage.py."""
import math

import numpy as np

from . import canvas as C

LEGEND = {"G": "gold", "A": "amber", "E": "ember", "B": "bone", "S": "stone", "D": "stone_dark", "F": "fog",
          "K": "bg0"}
HERO_OUTLINE = "bg0"  # darkest shade: the hero silhouette must cut cleanly out of the stone platform


def _finish(a):
    return C.outline(a, color=HERO_OUTLINE)


# ---------------------------------------------------------------- wisp

def _flame(w, h, cx, cy, r, tip_x, tip_y, eyes=True):
    xx, yy = C.grid(w, h)
    d = np.full((h, w), 9.0)
    lower = yy >= cy
    d[lower] = (np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r)[lower]
    t = (yy - cy) / (tip_y - cy)
    upper = (~lower) & (t <= 1.0)
    center = cx + (tip_x - cx) * t * t
    half = r * np.clip(1.0 - t, 0.0, 1.0) ** 0.9
    with np.errstate(divide="ignore", invalid="ignore"):
        du = np.abs(xx - center) / np.where(half > 0.05, half, 0.05)
    d[upper] = du[upper]
    a = C.new(w, h)
    a[d <= 1.0] = C.ci("ember")
    a[d <= 0.72] = C.ci("amber")
    a[d <= 0.38] = C.ci("gold")
    if eyes:
        C.put(a, int(cx - 1.5), int(cy), "bg0")
        C.put(a, int(cx + 1.0), int(cy), "bg0")
    return a


def wisp_idle():
    frames = []
    for i, (tx, ty) in enumerate(((8, 2.5), (9, 3.0), (8, 2.0), (7, 3.0))):
        a = _finish(_flame(16, 16, 8, 10, 4.5, tx, ty))
        C.put(a, (3, 12, 4, 11)[i], (4, 2, 2, 5)[i], "amber")
        frames.append(a)
    return frames


def wisp_pulse():
    frames = []
    spec = ((5.0, 6.0, "gold", 1.0), (6.0, 7.5, "amber", 0.5), (6.5, 7.8, "ember", 0.25))
    for i, (r0, r1, col, cov) in enumerate(spec):
        a = _finish(_flame(16, 16, 8, 9.5, 4.0 + (i == 0) * 0.6, 8, 2.5))
        C.ring(a, 8, 9, r0, r1, col, mask=(a == C.T) & C.bayer_mask(16, 16, cov))
        frames.append(a)
    return frames


def wisp_dash():
    frames = []
    for i in range(2):
        f = _flame(16, 16, 8, 9.5, 4.2, 8, 0.5 - i * 1.0, eyes=False)
        a = C.new(16, 16)
        C.paste(a, np.rot90(f, k=1), 1, 0)  # tip points left (trailing)
        C.put(a, 10, 8, "bg0")
        C.put(a, 10, 10, "bg0")
        a = _finish(a)
        for k, x in enumerate(range(0, 4)):
            if (x + i) % 2 == 0:
                C.put(a, x, 6 + (k % 3) * 2, "amber")
        frames.append(a)
    return frames


def wisp_death():
    frames = []
    for i, r in enumerate((4.5, 3.6, 2.6, 1.6, 0, 0)):
        a = C.new(16, 16)
        if r > 0:
            a = _flame(16, 16, 8, 10, r, 8, 10 - r * 1.6, eyes=(i < 2))
            if i == 0:
                a = C.recolor(a, {"ember": "gold", "amber": "gold"})
            a = _finish(a)
        spread = i * 1.4
        for k in range(8):
            ang = k / 8 * 2 * math.pi + 0.3
            if (i < 5 or k % 2 == 0) and i > 0:
                C.put(a, int(8 + math.cos(ang) * spread * 1.6), int(10 + math.sin(ang) * spread - i),
                      ("gold", "amber", "ember")[(k + i) % 3])
        frames.append(a)
    return frames


def hero_shadow():
    """Contact shadow + amber under-glow: solid bg0 core, checker amber rim. Reads on stone and dark floor."""
    a = C.new(12, 6)
    xx, yy = C.grid(12, 6)
    e = ((xx - 6) / 5.6) ** 2 + ((yy - 3) / 2.7) ** 2
    a[(e <= 1.0) & C.bayer_mask(12, 6, 0.5)] = C.ci("amber")
    a[e <= 0.55] = C.ci("bg0")
    return [a]


SPRITES = {
    "wisp_idle": wisp_idle, "wisp_pulse": wisp_pulse, "wisp_dash": wisp_dash, "wisp_death": wisp_death,
    "hero_shadow": hero_shadow,
}
