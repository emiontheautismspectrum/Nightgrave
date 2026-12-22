#!/usr/bin/env python3
"""Hero review sheets (docs/HERO_ART_SPEC.md) -> docs/screenshots/hero_<skin>/. Deterministic (byte-identical on a re-run).

One run builds every skin whose sprites exist (nothing to edit here when a skin is added):
- sheet.png: every frame at 8x on the floor colour, one labelled row per animation and view, then the skin's effect
  sprites;
- squint.png: the squint test: one frame of idle / run / parry / dash / death on the arena floor, next to the idle of every
  other hero, at 3x and at 1x, and a 1x strip at the fogged, vignetted corner of the arena;
- anim.gif: the poses in sequence at 4x (side, then front and back).

Usage: python3 tools/hero_sheet.py            (writes the files)
       python3 tools/hero_sheet.py --digest   (prints the digests of what it WOULD write: encoded bytes and decoded
                                               pixels, tools/nglib/repro.py; used by tools/check_repro.py)
"""
import io
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from nglib import canvas as C  # noqa: E402
from nglib import font  # noqa: E402
from nglib import repro  # noqa: E402
from nglib import spec  # noqa: E402
from nglib.palette import RGB  # noqa: E402
from nglib.scene import compose_rgb, hero_actor, upscale  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "screenshots")
FILES = ("sheet.png", "squint.png", "anim.gif")
GAME_SHOT = "game_"
MAX_KB = 600  # per skin
FLOOR = "fog"
SHEET_SCALE, SQUINT_SCALE, ANIM_SCALE = 8, 3, 4
PAL = np.array(RGB, dtype=np.uint8)
VIEW_LABEL = {"side": "", "front": " front", "back": " back"}


def png_bytes(img):
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def sheet(skin, sprites):
    """Every body frame, one labelled row per animation and view (labels at half the scale of the frames)."""
    pad, half = 2, SHEET_SCALE // 2
    # the body rows, then the skin's effect sprites (spec.HERO_EXTRAS)
    rows = spec.hero_rows(skin, sprites) + [(n, "extra", "side") for n in spec.HERO_EXTRAS.get(skin, ()) if n in sprites]
    lab = 5  # in frame px
    w = max(len(sprites[n]) * (sprites[n][0].shape[1] + pad) for n, _, _ in rows) + pad
    h = sum(sprites[n][0].shape[0] + lab + pad for n, _, _ in rows) + pad
    a = np.full((h * 2, w * 2), C.ci(FLOOR), dtype=np.int16)
    y = pad
    for n, _pose, view in rows:
        label = n[len(skin) + 1:].removesuffix(spec.HERO_VIEWS[view]).replace("_", " ") + VIEW_LABEL[view]
        font.text(a, pad * 2, y * 2, label, "bone")
        y += lab
        x = pad
        for f in sprites[n]:
            C.paste(a, np.repeat(np.repeat(f, 2, 0), 2, 1), x * 2, y * 2)
            x += f.shape[1] + pad
        y += sprites[n][0].shape[0] + pad
    return upscale(PAL[a], half)


def key_frame(pose, frames):
    """The frame that must read: the first of a loop, the strongest of a parry or a dash, the middle of a death."""
    return {"idle": 0, "run": 1, "parry": 1, "dash": 0}.get(pose, len(frames) // 2)


def squint(skin, sprites, art):
    """3x: the poses, then the idle of the other heroes. Below at 1x: the same, and the corner of the arena."""
    poses = [(n, key_frame(p, sprites[n])) for n, p, _ in spec.hero_rows(skin, sprites)]
    others = [(f"{s}_idle", 0) for s in spec.HERO_SKINS if s != skin and f"{s}_idle" in sprites]
    line = poses + others
    step = max(sprites[n][0].shape[1] for n, _ in line) + 8
    per = 160 // step  # columns inside the calm middle of the arena
    x0, y0, x1, y1 = art["layout"]["arena"]
    cx, cy = art["layout"]["heroSpawn"]
    rows = [line[i:i + per] for i in range(0, len(line), per)]
    left, row_h = cx - per * step // 2, 32

    def scene(place):
        actors = [a for n, f, x, y in place for a in hero_actor(sprites, n, f, x, y)]
        return compose_rgb(art["backgrounds"], sprites, art["props"], actors, alphas=art["layout"]["alphas"])

    top = cy - row_h * len(rows) // 2
    floor = scene([(n, f, left + step // 2 + i * step, top + r * row_h + row_h - 8)
                   for r, row in enumerate(rows) for i, (n, f) in enumerate(row)])
    crop = floor[top:top + row_h * len(rows), left:left + per * step]
    # the lower-right corner: the fog, both vignette steps, the dark ground outside the rectangle, no landmark in front
    # (the side views only: three views of a skin are wider than the arena)
    side = [(n, f) for n, f in line if not n.endswith((spec.HERO_VIEWS["front"], spec.HERO_VIEWS["back"]))]
    first = x1 - 8 - (len(side) - 1) * step
    edge = scene([(n, f, first + i * step, y1 - 4 - 10 * (i % 2)) for i, (n, f) in enumerate(side)])
    strip = edge[y1 - 44:y1 + 12, first - step:x1 + 12]
    big = upscale(crop, SQUINT_SCALE)
    gap = 8
    out = np.zeros((big.shape[0] + gap + max(crop.shape[0], strip.shape[0]), max(big.shape[1], crop.shape[1] + gap + strip.shape[1]), 3), dtype=np.uint8)
    out[:] = PAL[C.ci("bg0")]
    for img, y, x in ((big, 0, 0), (crop, big.shape[0] + gap, 0), (strip, big.shape[0] + gap, crop.shape[1] + gap)):
        out[y:y + img.shape[0], x:x + img.shape[1]] = img
    return out


def anim(skin, sprites):
    """GIF bytes: the loops twice, the other poses once, on the floor colour (a global palette = the game palette)."""
    seq = []
    for n, pose, _view in spec.hero_rows(skin, sprites):
        ms = {"idle": 160, "run": 80, "parry": 70, "dash": 80, "death": 110}[pose]
        frames = sprites[n] * (2 if pose in ("idle", "run") else 1)
        seq += [(f, ms if i < len(frames) - 1 else ms * 3) for i, f in enumerate(frames)]
    pal = [c for rgb in RGB for c in rgb]
    pal += [0] * (768 - len(pal))
    images = []
    for f, _ in seq:
        a = np.full((f.shape[0] + 4, f.shape[1] + 4), C.ci(FLOOR), dtype=np.int16)
        C.paste(a, f, 2, 2)
        im = Image.fromarray(upscale(a, ANIM_SCALE).astype(np.uint8), "P")
        im.putpalette(pal)
        images.append(im)
    buf = io.BytesIO()
    images[0].save(buf, format="GIF", save_all=True, append_images=images[1:], duration=[d for _, d in seq], loop=0,
                   optimize=False, disposal=1)
    return buf.getvalue()


def build():
    import gen_arena
    import gen_assets
    art = gen_arena.build()
    sprites = {**art["sprites"], **gen_assets.gameplay_sprites()}
    out = {}
    for skin in spec.HERO_SKINS:
        if f"{skin}_idle" not in sprites:
            continue
        files = {"sheet.png": png_bytes(sheet(skin, sprites)), "squint.png": png_bytes(squint(skin, sprites, art)),
                 "anim.gif": anim(skin, sprites)}
        kb = sum(map(len, files.values())) / 1024
        assert kb < MAX_KB, f"hero_{skin}: {kb:.0f} KB (max {MAX_KB})"
        out.update({f"hero_{skin}/{n}": b for n, b in files.items()})
    return out


def files_on_disk(base=OUT):
    """Everything in a folder that holds one of this tool's files, whatever the skin: a left-over folder is found too.
    Screenshots taken in the game (`game_*`) may lie beside the sheets: this tool does not make them."""
    folders = [d for d in sorted(os.listdir(base)) if d.startswith("hero_") and os.path.isdir(os.path.join(base, d))]
    own = [d for d in folders if d[5:] in spec.HERO_SKINS or any(os.path.exists(os.path.join(base, d, n)) for n in FILES)]
    return [f"{d}/{n}" for d in own for n in sorted(os.listdir(os.path.join(base, d))) if not n.startswith(GAME_SHOT)]


def main():
    files = build()
    if "--digest" in sys.argv:
        print(json.dumps(repro.digests(files), sort_keys=True))
        return 0
    for n, b in files.items():
        p = os.path.join(OUT, n)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as fp:
            fp.write(b)
    print(f"hero sheets: {len(files)} files, {sum(map(len, files.values())) / 1024:.0f} KB -> {os.path.relpath(OUT, ROOT)}/hero_<skin>/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
