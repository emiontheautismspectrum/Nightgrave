#!/usr/bin/env python3
"""Puts the frames of tests-e2e/fx_shots.cjs together: docs/screenshots/fx_v2/desktop_<moment>.png and phone.png (before |
after) and fx_v2.gif. Same frames in, same pixels out. Usage: python3 tools/fx_sheet.py <directory with the frames>
With `polish` as the second argument: the pairs of tests-e2e/fx_polish_shots.cjs (stage U5c), a file per picture, before |
after at 2x or 3x, to polish_<name>.png.
With `markers` as the second argument: the frames of tests-e2e/marker_shots.cjs, two pairs a row at 2x, to markers.png.
`--boss-scene <boss|gif> <frames>`: the frames of tests-e2e/boss_scene_shots.cjs, to boss_scene/<boss>.png (before | dread
over fight | relief, 2x) or boss_scene/toller.gif (under 600 kB)."""
import glob
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from nglib.palette import RGB  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "screenshots", "fx_v2")
GAP = 4
BG = (11, 13, 18)
CROP = (240, 160)  # the GIF's window round the hero, shown at 2x


def side_by_side(rows):
    w = max(sum(i.width for i in r) + GAP * (len(r) - 1) for r in rows)
    h = sum(max(i.height for i in r) for r in rows) + GAP * (len(rows) - 1)
    out = Image.new("RGB", (w, h), BG)
    y = 0
    for r in rows:
        x = 0
        for i in r:
            out.paste(i, (x, y))
            x += i.width + GAP
        y += max(i.height for i in r) + GAP
    return out


def palette(img, n):
    """The 22 game colours exactly (an adaptive palette would turn a small red blade brown), then the commonest blends."""
    cols = [tuple(c) for c in RGB]
    for _, c in sorted(img.getcolors(1 << 24), key=lambda q: (-q[0], q[1])):
        if len(cols) >= n:
            break
        if min(sum(abs(a - b) for a, b in zip(c, q)) for q in cols) > 9:
            cols.append(c)
    pal = Image.new("P", (1, 1))
    pal.putpalette([v for c in cols + [cols[0]] * (256 - len(cols)) for v in c])
    return pal


def small(img):
    return img.quantize(palette=palette(img, 256), dither=Image.NONE)


def markers(src):
    shots = [Image.open(os.path.join(src, n)).convert("RGB") for n in sorted(os.listdir(src)) if n.endswith(".png")]
    sheet = side_by_side([shots[i:i + 4] for i in range(0, len(shots), 4)])
    small(sheet).resize((sheet.width * 2, sheet.height * 2), Image.NEAREST).save(os.path.join(OUT, "markers.png"), optimize=True)
    print(f"markers.png: {len(shots)} frames")


def polish(src):
    """polish-<file>-<row>-<zoom>-<0 before | 1 after>.png -> polish_<file>.png: a row per moment, before | after."""
    files = {}
    for n in sorted(os.listdir(src)):
        _, name, row, zoom, side = n[:-4].split("-")
        img = Image.open(os.path.join(src, n)).convert("RGB")
        files.setdefault(name, {}).setdefault(row, {})[side] = img.resize((img.width * int(zoom), img.height * int(zoom)), Image.NEAREST)
    for name, rows in files.items():
        small(side_by_side([[r["0"], r["1"]] for _, r in sorted(rows.items())])).save(os.path.join(OUT, f"polish_{name}.png"), optimize=True)
    total()


def boss_scene(name, files):
    out = os.path.join(OUT, "boss_scene")
    os.makedirs(out, exist_ok=True)
    shots = [Image.open(f).convert("RGB") for f in files]
    if name != "gif":
        sheet = small(side_by_side([shots[:2], shots[2:]]))
        sheet.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST).save(os.path.join(out, f"{name}.png"), optimize=True)
        return
    pal = palette(side_by_side([shots[i:i + 8] for i in range(0, len(shots), 8)]), 160)
    path = os.path.join(out, "toller.gif")
    # a pixel changes only when it is clearly another colour, and one that stays is transparent: the slow dusk would
    # otherwise repaint the whole floor in every frame
    colours = np.array(pal.getpalette()).reshape(-1, 3)
    keep = 255
    frames, now = [], None
    for f in shots:
        new = np.array(f.quantize(palette=pal, dither=Image.NONE))
        if now is not None:
            far = np.abs(np.array(f).astype(int) - colours[now]).sum(axis=2) > 9
            new = np.where(far, new, now)
        frame = Image.fromarray((new if now is None else np.where(new == now, keep, new)).astype(np.uint8), "P")
        frame.putpalette(pal.getpalette())
        frames.append(frame)
        now = new
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=130, loop=0, optimize=False, disposal=1, transparency=keep)
    print(f"toller.gif: {len(frames)} frames, {os.path.getsize(path)} bytes")
    if os.path.getsize(path) > 600_000:
        sys.exit("over 600 kB")


def total():
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f"{len(os.listdir(OUT))} files, {size} bytes in docs/screenshots/fx_v2")
    if size > 3_000_000:
        sys.exit("over 3 MB")


def main():
    if sys.argv[1] == "--boss-scene":
        return boss_scene(sys.argv[2], sys.argv[3:])
    src = sys.argv[1]
    if sys.argv[2:] == ["markers"]:
        return markers(src)
    if sys.argv[2:] == ["polish"]:
        return polish(src)
    os.makedirs(OUT, exist_ok=True)
    rd = lambda n: Image.open(os.path.join(src, n)).convert("RGB")  # noqa: E731
    pairs = {}
    for n in sorted(os.listdir(src)):
        kind, *rest = n[:-4].split("-")
        if kind != "gif":
            pairs.setdefault(kind, {}).setdefault(rest[0], []).append(rd(n))
    for name, two in pairs["desktop"].items():
        small(side_by_side([two])).save(os.path.join(OUT, f"desktop_{name}.png"), optimize=True)
    phones = list(pairs["phone"].values())
    small(side_by_side([[i for two in phones[k:k + 2] for i in two] for k in range(0, len(phones), 2)])).save(os.path.join(OUT, "phone.png"), optimize=True)
    frames = []
    for n in sorted(glob.glob(os.path.join(src, "gif-*.png"))):
        x, y = (int(v) for v in os.path.basename(n)[:-4].split("-")[-2:])
        cw, ch = CROP
        x0, y0 = max(0, min(480 - cw, x - cw // 2)), max(0, min(270 - ch, y - ch // 2 - 10))
        frames.append(rd(os.path.basename(n)).crop((x0, y0, x0 + cw, y0 + ch)))
    pal = palette(side_by_side([frames[i:i + 8] for i in range(0, len(frames), 8)]), 96)
    out = [f.quantize(palette=pal, dither=Image.NONE).resize((CROP[0] * 2, CROP[1] * 2), Image.NEAREST) for f in frames]
    out[0].save(os.path.join(OUT, "fx_v2.gif"), save_all=True, append_images=out[1:], duration=60, loop=0, optimize=False, disposal=1)
    total()


if __name__ == "__main__":
    main()
