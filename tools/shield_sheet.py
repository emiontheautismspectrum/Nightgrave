#!/usr/bin/env python3
"""The review sheets of the magic shield (docs/screenshots/h2_shield/) from the frames of tests-e2e/shield_shots.cjs.
`--floors` prints the lightest and the darkest place of the arena floor instead (JSON, for the same script).
Usage: python3 tools/shield_sheet.py <folder of frames> | --floors"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "screenshots" / "h2_shield"
HERO = (240, 135)
BOX = 74  # game px round the hero
INK, PAPER = (217, 210, 192), (11, 13, 18)


def floors():
    im = np.asarray(Image.open(ROOT / "assets" / "backgrounds" / "arena_ground.png").convert("L")).astype(float)
    best = {}
    for y in range(75, 196, 4):  # the calm zone: no props
        for x in range(165, 341, 4):
            best[(x, y)] = im[y - 30:y + 30, x - 30:x + 30].mean()
    return {"lightest": max(best, key=best.get), "darkest": min(best, key=best.get)}


def crop(path, scale, at=HERO):
    im = Image.open(path).convert("RGB")
    x, y = at[0] - BOX // 2, at[1] - BOX // 2 - 6
    return im.crop((x, y, x + BOX, y + BOX)).resize((BOX * scale, BOX * scale), Image.NEAREST)


def sheet(name, rows, scale=4, at=None):
    """rows: [(label, [(caption, path)])]"""
    w = BOX * scale
    out = Image.new("RGB", (max(len(r[1]) for r in rows) * (w + 4) + 4, len(rows) * (w + 18) + 4), PAPER)
    d = ImageDraw.Draw(out)
    for j, (label, cells) in enumerate(rows):
        for i, (cap, p) in enumerate(cells):
            x, y = 4 + i * (w + 4), 4 + j * (w + 18)
            out.paste(crop(p, scale, (at or {}).get(p.stem, HERO)), (x, y + 12))
            d.text((x + 1, y), f"{label} {cap}".strip(), fill=INK)
    out.quantize(256).save(OUT / f"{name}.png", optimize=True)


def main(src):
    OUT.mkdir(parents=True, exist_ok=True)
    of = lambda prefix: sorted(src.glob(f"{prefix}-*.png"))
    tail = lambda p: p.stem.split("-", 1)[1]
    side = lambda deg: {0: "right", 45: "down-right", 90: "down", 135: "down-left", 180: "left", 225: "up-left", 270: "up", 315: "up-right"}[int(deg)]
    idle = {tail(p): p for p in of("idle")}
    sheet("idle", [("", [(side(k), idle[k]) for k in ks]) for ks in (["000", "090", "180", "270"], ["045", "135", "225", "315"])])
    t = of("threat")
    sheet("threats", [("", [(tail(p).split("_", 1)[1], p) for p in t[i:i + 4]]) for i in (0, 4)])
    sheet("opacity", [(f"{o}%", [("", p) for p in of("opacity") if tail(p).startswith(f"{o}_")]) for o in (60, 70, 85)])
    for name in ("parry", "bash"):
        keys = sorted({tail(p).split("_")[0] for p in of(name)})
        sheet(name, [(side(k), [(f"tick {int(tail(p).split('_')[1])}", p) for p in of(name) if tail(p).startswith(k)]) for k in keys], 3)
    c = of("cooldown")
    sheet("cooldown", [("", [(f"tick {int(tail(p))} of 84", p) for p in c[i:i + 4]]) for i in (0, 4)])
    spots = floors()
    sheet("floors", [(k, [("", p) for p in of("floor") if tail(p).startswith(k)]) for k in spots], at={p.stem: spots[tail(p).split("_")[0]] for p in of("floor")})
    ph = [Image.open(p).convert("RGB") for p in of("phone")]
    out = Image.new("RGB", (sum(i.width for i in ph) + 8 * (len(ph) - 1), ph[0].height), INK)
    for i, im in enumerate(ph):
        out.paste(im, (i * (im.width + 8), 0))
    out.quantize(256).save(OUT / "phone.png", optimize=True)
    g = [crop(p, 4) for p in of("gif")]
    probe = Image.new("RGB", (g[0].width * 6, g[0].height))
    for i in range(6):
        probe.paste(g[(i * len(g)) // 6 + 9], (i * g[0].width, 0))
    pal = probe.quantize(128)
    fr = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in g]
    fr[0].save(OUT / "parries.gif", save_all=True, append_images=fr[1:], duration=50, loop=0, optimize=True)
    print(f"{OUT.relative_to(ROOT)}: " + ", ".join(f"{p.name} {p.stat().st_size // 1024} KB" for p in sorted(OUT.iterdir())))


if __name__ == "__main__":
    if sys.argv[1:] == ["--floors"]:
        print(json.dumps(floors()))
    elif len(sys.argv) == 2:
        main(Path(sys.argv[1]))
    else:
        raise SystemExit(__doc__)
