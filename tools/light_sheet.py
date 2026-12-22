#!/usr/bin/env python3
"""Puts the frames of tests-e2e/light_shots.cjs together into docs/screenshots/light_v2/ (before | after). The colours are
kept as they are (no palette: the light has only a few levels). Usage: python3 tools/light_sheet.py <directory with the frames>"""
import glob
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fx_sheet import palette, side_by_side  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "screenshots", "light_v2")
CROP = (240, 160)  # the GIF's window round the hero, shown at 2x
NAMES = {"toller": "boss_toller", "lich": "boss_lich", "wisp_dash": "wisp", "parry": "knight_parry", "with_fx": "with_fx2"}


def main():
    src = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    rd = lambda n: Image.open(n).convert("RGB")  # noqa: E731
    get = lambda pat: [rd(n) for n in sorted(glob.glob(os.path.join(src, pat)))]  # noqa: E731
    save = lambda img, n: img.save(os.path.join(OUT, n), optimize=True)  # noqa: E731
    twice = lambda i: i.resize((i.width * 2, i.height * 2), Image.NEAREST)  # noqa: E731
    save(side_by_side([get("page-desktop3x-*.png")]), "desktop_3x.png")
    # real device pixels: the middle of the 4x picture, where a step in the light would show
    four = get("page-desktop4x-*.png")
    w, h = four[0].size
    save(side_by_side([[i.crop((w // 4, h // 4, w * 3 // 4, h * 3 // 4)) for i in four]]), "desktop_4x_dpr2.png")
    save(side_by_side([get("page-phone-run-*.png") + get("page-phone-toller-*.png")]), "phone_portrait_dpr3.png")
    for k, n in NAMES.items():
        save(side_by_side([[twice(i) for i in get(f"canvas-{k}-*.png")]]), f"{n}.png")
    e = get("element-*.png")
    save(side_by_side([e[:3], e[3:]]), "elements.png")
    frames = []
    for n in sorted(glob.glob(os.path.join(src, "gif-*.png"))):
        x, y = (int(v) for v in os.path.basename(n)[:-4].split("-")[-2:])
        cw, ch = CROP
        x0, y0 = max(0, min(480 - cw, x - cw // 2)), max(0, min(270 - ch, y - ch // 2 - 10))
        frames.append(rd(n).crop((x0, y0, x0 + cw, y0 + ch)))
    pal = palette(side_by_side([frames[i:i + 8] for i in range(0, len(frames), 8)]), 200)
    out = [twice(f.quantize(palette=pal, dither=Image.NONE)) for f in frames]
    out[0].save(os.path.join(OUT, "light_v2.gif"), save_all=True, append_images=out[1:], duration=60, loop=0, optimize=False, disposal=1)
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    for f in sorted(os.listdir(OUT)):
        print(f"{f}: {os.path.getsize(os.path.join(OUT, f))}")
    print(f"{size} bytes in docs/screenshots/light_v2")
    if size > 3_000_000:
        sys.exit("over 3 MB")


if __name__ == "__main__":
    main()
