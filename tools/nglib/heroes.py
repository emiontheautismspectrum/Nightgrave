"""The shadow every hero shares. The heroes themselves: knight.py, wisp.py, mage.py, monk.py."""
from . import canvas as C

HERO_OUTLINE = "bg0"  # darkest shade: the hero silhouette must cut cleanly out of the stone platform


def _finish(a):
    return C.outline(a, color=HERO_OUTLINE)


def hero_shadow():
    """Contact shadow + amber under-glow: solid bg0 core, checker amber rim. Reads on stone and dark floor."""
    a = C.new(12, 6)
    xx, yy = C.grid(12, 6)
    e = ((xx - 6) / 5.6) ** 2 + ((yy - 3) / 2.7) ** 2
    a[(e <= 1.0) & C.bayer_mask(12, 6, 0.5)] = C.ci("amber")
    a[e <= 0.55] = C.ci("bg0")
    return [a]


SPRITES = {
    "hero_shadow": hero_shadow,
}
