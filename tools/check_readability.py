#!/usr/bin/env python3
"""Readability check for the arena (exit 1 on failure).

1. GROUND (gating): every projectile frame is evaluated at EVERY position inside the arena rectangle on the composed
   ground (forest + mist + arena_ground), with fog, both vignette steps and the forest overhang (faded, as the game
   fades it when an actor is near the edge) drawn over it with the game's alphas. For each placement: mean relative
   luminance of the projectile's body pixels (violet / blood, after the overlays) vs. the mean luminance of the 3 px
   ring around its silhouette -> WCAG contrast. Targets: violet >= 3.0, blood >= 2.5 for the worst placement.
2. OVER PROPS (goal, reported): the same sweep over ground + placed props drawn BEHIND the projectile. Goal: violet
   < 10% and blood < 25% of positions below target. Props in FRONT of a projectile fade to 35-45% in the game.
3. CALM ZONE (gating): the central zone of arena_ground has no neighbouring-pixel contrast above CALM_MAX
   (props in the calm zone are checked by check_layout.py).

4. EFFECTS V2 (gating; src/render/fxV2.ts, live since 0.11.0): the ground sweep again for every threat over its OWN glow
   sprite, on the ground with the lamps' light pools, without and with the fog banks at their full strength over the whole
   arena; the hero over his glow. The alphas and the lamps are read from the TypeScript
   source, so the check always measures what the game draws.

5. BOSS SCENE (gating; src/render/bossScene.ts, part of FX_V2): section 4 again at the worst moments of the scene round a
   boss: darkest lamps and dusk with the thickest fog and mist, the vines, the Lich's cold mist, the flare of the lamps.

6. LIGHT V2 (gating; src/render/lightV2.ts, live since 0.11.0): the ground sweep once more with the smooth light on the
   floor: the sheen, the beams (at rest and at both ends of their sway) and the lamps; without and with the strongest part of
   the hero's pool (at its parry peak), of a boss's pool and of both under EVERY position; the threats also over their glows of
   section 4. The hero and the boss bodies over their own pools. The numbers are read from
   the TypeScript source and the formula is compared with samples of the real one (tests/fixtures/light_v2_samples.json).

7. THE LIVE LOOK (gating): what a player sees, everything at once: scenes of section 5 and the plain floor with a bank of fog,
   the light of section 6 over them at the strength it has beside the effects (LIGHT.withFx) with both pools at their
   strongest everywhere, the glow of each threat and the small glow right round it, the "rim" (src/render/threatRim.ts):
   violet_dark under what a parry takes, blood_dark under what it does not. The first number is the lowest without the rim:
   the floor alone needs none. It is there for what else lies on the floor in a run, which only tests-e2e/fx_audit.cjs sees.

If a value is below target, fix the GROUND (darker/calmer), never recolor threats.
Usage: python3 tools/check_readability.py
"""
import json
import math
import os
import re
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import arena_layout as L  # noqa: E402
from nglib import canvas as C  # noqa: E402
from nglib import spec  # noqa: E402
from nglib.palette import IDX, RGB  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
TARGET = {"violet": 3.0, "blood": 2.5}
PROJECTILES = {"orb_small": "violet", "orb_large": "violet", "rune_shard": "violet", "wraith": "violet", "blade": "blood",
               "orb_armored": "violet", "orb_split": "violet", "blood_sigil": "blood",
               "hex_knot": "violet", "briar_tile": "blood", "briar_post": "blood"}
PROJECTILES.update(spec.READABILITY)  # the effect sprites of the boss moves (stage ART-B)
CALM_MAX = 1.6
# Boss bodies (harmless, but they must read): the lit body (every opaque pixel except the dark outline tones) against
# the floor round its silhouette, at every position in the arena, fog and vignette included. The limit is the weakest
# body that existed before the boss art stage (the Toller, 2.02): no redrawn boss may read worse than that.
BOSS_BODIES = ("eye_sentinel_idle", "lich_king_idle", "thorn_mother_idle", "toller_idle")
BOSS_MIN = 2.0


def hero_bodies(man):
    """The idle sprite of every skin that has one, from every side it is drawn."""
    return [n for s in spec.HERO_SKINS for n in (f"{s}_idle{v}" for v in spec.HERO_VIEWS.values()) if n in man]


def lum_table():
    def lin(c):
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return np.array([0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) for r, g, b in RGB] + [0.0])


LUM = lum_table()


def load_idx(path):
    px = np.array(Image.open(path).convert("RGBA"))
    out = np.full(px.shape[:2], -1, dtype=np.int16)
    for i, (r, g, b) in enumerate(RGB):
        out[(px[..., 0] == r) & (px[..., 1] == g) & (px[..., 2] == b) & (px[..., 3] == 255)] = i
    return out


def shifted_sum(img, mask, ys, xs):
    """sum over mask offsets of img, for every top-left position (ys x xs grid)."""
    out = np.zeros((len(ys), len(xs)))
    for dy, dx in zip(*np.nonzero(mask)):
        out += img[ys[0] + dy:ys[-1] + dy + 1, xs[0] + dx:xs[-1] + dx + 1]
    return out


def lum_rgb(rgb):
    c = np.asarray(rgb, dtype=np.float64) / 255
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def ring_lum(lum, ring, ys, xs, glow=None, dy=0, rim=None):
    """Mean luminance of the ring round a silhouette at every position; `glow` (palette indices) lies under it, centred
    on the ring's box (`dy` px lower), and its pixels replace the ground's. `rim` = (the scene with the rim's shade over
    everything, the shape of the rim in the ring's box, its alpha, its colour): it lies over the glow."""
    if rim is not None:
        shaded, disc, a, col = rim
        out = shifted_sum(shaded, ring & disc, ys, xs) + shifted_sum(lum, ring & ~disc, ys, xs)
        if glow is not None:
            gh, gw = glow.shape
            oy, ox = ring.shape[0] // 2 - gh // 2 + dy, ring.shape[1] // 2 - gw // 2
            shade = lum_rgb(np.array(RGB, dtype=np.float64) * (1 - a) + col * a)
            for yy, xx in np.argwhere(ring):
                q = glow[yy - oy, xx - ox] if 0 <= yy - oy < gh and 0 <= xx - ox < gw else -1
                if q != -1:
                    at = np.ix_(ys + yy, xs + xx)
                    out += (shade[q] - shaded[at]) if disc[yy, xx] else (LUM[q] - lum[at])
        return out / ring.sum()
    if glow is None:
        return shifted_sum(lum, ring, ys, xs) / ring.sum()
    under = np.full(ring.shape, -1, dtype=np.int16)
    gh, gw = glow.shape
    oy, ox = ring.shape[0] // 2 - gh // 2 + dy, ring.shape[1] // 2 - gw // 2
    for yy in range(ring.shape[0]):
        for xx in range(ring.shape[1]):
            if 0 <= yy - oy < gh and 0 <= xx - ox < gw:
                under[yy, xx] = glow[yy - oy, xx - ox]
    on = ring & (under != -1)
    return (shifted_sum(lum, ring & ~on, ys, xs) + LUM[under[on]].sum()) / ring.sum()


def sweep(lum, fog_mask, fog_rgb, alpha, frames, hue, glow=None, rim=None):
    """Contrast of a projectile at every position in the arena. `lum` = luminance of the scene under the projectile
    (fog already blended in); body pixels under fog are blended with the fog colour at the same alpha. `glow`: the
    sprite drawn under it, centred on it (palette indices): its pixels replace the ground's. `rim`: (the shaded scene,
    a function: the rim's shape round frame i in a box of h x w, its alpha, its colour)."""
    x0, y0, x1, y1 = L.ARENA
    hue_rgb = np.array(RGB[IDX[hue]], dtype=np.float64)
    l_hue = float(lum_rgb(hue_rgb))
    l_hue_fog = float(lum_rgb(hue_rgb * (1 - alpha) + fog_rgb * alpha))
    allr = []
    for i, f in enumerate(frames):
        fh, fw = f.shape
        sil = f != -1
        body = f == IDX[hue]
        if not body.any():
            continue  # a frame without the hue (a dim first telegraph frame) has nothing to measure
        pad = 3
        silp = np.zeros((fh + 2 * pad, fw + 2 * pad), dtype=bool)
        silp[pad:pad + fh, pad:pad + fw] = sil
        ring = np.zeros_like(silp)
        for dy in range(-pad, pad + 1):
            for dx in range(-pad, pad + 1):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        ys = np.arange(y0, y1 - fh)
        xs = np.arange(x0, x1 - fw)
        fogged = shifted_sum(fog_mask.astype(float), body, ys, xs)
        nb = body.sum()
        body_l = (fogged * l_hue_fog + (nb - fogged) * l_hue) / nb
        ring_l = ring_lum(lum, ring, ys - pad, xs - pad, glow, rim=rim and (rim[0], rim[1](i, *ring.shape), rim[2], rim[3]))
        hi, lo = np.maximum(body_l, ring_l), np.minimum(body_l, ring_l)
        allr.append(((hi + 0.05) / (lo + 0.05)).ravel())
    return np.concatenate(allr)


GOAL_OVER_PROPS = {"violet": 0.10, "blood": 0.25}
OVERHANG_FADE = 0.35
HERO_MIN = 4.0  # hero body vs the ground under it  # the game fades the overhang when an actor is near the arena edge (GameScene)


def ts(pattern, text, what, flags=0):
    m = re.search(pattern, text, flags)
    if not m:
        raise SystemExit(f"check_readability: {what} not found in src/render (keep the pattern of the constant)")
    return m.group(1)


# which glow of the effects v2 lies under a threat (src/render/fxV2.ts glowFrame)
GLOWS = {"orb_small": ("fx_glow_violet", 0), "rune_shard": ("fx_glow_violet", 0), "orb_split": ("fx_glow_violet", 0),
         "orb_large": ("fx_glow_violet", 1), "orb_armored": ("fx_glow_violet", 1), "wraith": ("fx_glow_violet", 2),
         "blade": ("fx_glow_blood", 0), "blood_sigil": None, "hex_knot": None, "briar_tile": None, "briar_post": None}


def lamp_places(props):
    """The centres of the pools of light on the floor (LAMPS in src/render/fxView.ts)."""
    view = open(os.path.join(ROOT, "src", "render", "fxView.ts"), encoding="utf-8").read()
    lamps = {k: int(v) for k, v in re.findall(r"(\w+): (-?\d+)", ts(r"const LAMPS[^=]*= \{([^}]*)\}", view, "LAMPS"))}
    return [(math.floor(q["x"] + q["w"] / 2 + 0.5), q["baseY"] + lamps[q["sprite"]]) for q in props if q["sprite"] in lamps]


def effects_v2(floor, props, put, rgb, al, fog_mask, fog_rgb):
    """Section 4: the threats over their glows, light pools and fog banks. Returns ok."""
    rd = lambda n: open(os.path.join(ROOT, "src", "render", n), encoding="utf-8").read()  # noqa: E731
    rules = rd("fxV2.ts")
    bank_a = float(ts(r"fog: \{ alpha: ([\d.]+)", rules, "FX.fog.alpha"))
    spr = lambda n, i, w: load_idx(os.path.join(ASSETS, "sprites", f"{n}.png"))[:, i * w:(i + 1) * w]  # noqa: E731
    scene = floor.copy()
    light = spr("fx_light", 1, 56)
    for x, y in lamp_places(props):
        for yy, xx in np.argwhere(light != -1):
            if 0 <= y - 13 + yy < scene.shape[0] and 0 <= x - 28 + xx < scene.shape[1]:
                scene[y - 13 + yy, x - 28 + xx] = RGB[light[yy, xx]]
    fa = al.get("fog_overlay", 1.0)
    ok = True
    man = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"]
    print(f"effects v2 (glow under the threat, light pools; without and with fog banks at {bank_a} everywhere):")
    for name, gl in GLOWS.items():
        hue = PROJECTILES[name]
        w = man[name]["w"]
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        frames = [sheet[:, i * w:(i + 1) * w] for i in range(sheet.shape[1] // w)]
        mins = []
        for bank in (0.0, bank_a):
            img = scene * (1 - bank) + np.array(RGB[IDX["fog"]]) * bank
            put(img, rgb("fog_overlay"), fa)
            put(img, rgb("vignette"), al.get("vignette", 1.0))
            put(img, rgb("vignette_outer"), al.get("vignette_outer", 1.0))
            put(img, rgb("forest_overhang"), OVERHANG_FADE)
            lum = lum_rgb(img)
            glows = [None] if gl is None else [spr(gl[0], i, 28) for i in ((0, 1) if gl[0] == "fx_glow_blood" else (gl[1],))]
            mins.append(min(sweep(lum, fog_mask, fog_rgb, fa, frames, hue, g).min() for g in glows))
        good = min(mins) >= TARGET[hue]
        ok &= good
        print(f"  {name:11s} ({hue:6s}) min {mins[0]:.2f}, in fog {mins[1]:.2f} (>= {TARGET[hue]}) {'OK' if good else 'FAIL'}")
    # the hero (his feet line 4 px under the sim position) over his glow (centred 2 px under it), on the plain floor
    x0, y0, x1, y1 = L.ARENA
    for name in hero_bodies(man):
        w, h = man[name]["w"], man[name]["h"]
        f = spr(name, 0, w)
        body = (f != -1) & (f != IDX["bg0"])
        l_body = float(lum_rgb(np.array([RGB[i] for i in f[body]], dtype=np.float64)).mean())
        silp = np.zeros((h + 6, w + 6), dtype=bool)
        silp[3:3 + h, 3:3 + w] = f != -1
        ring = np.zeros_like(silp)
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        mins = []
        for i in (0, 1):
            rl = ring_lum(lum_rgb(scene), ring, np.arange(y0 - 3, y1 - h - 3), np.arange(x0 - 3, x1 - w - 3), spr("fx_glow_hero", i, 36), h // 2 - 2)
            mins.append(float(((l_body + 0.05) / (rl + 0.05)).min()))
        good = min(mins) >= HERO_MIN
        ok &= good
        print(f"  hero {name:11s} over his glow: min {min(mins):.2f} (>= {HERO_MIN}) {'OK' if good else 'FAIL'}")
    return ok


def boss_scene(floor, props, put, rgb, al, fog_mask, fog_rgb):
    """Section 5: the boss scene (src/render/bossScene.ts) at its worst moments, with every constant from the source:
    - fight: the dusk at its deepest, the lamps at their lowest, the ground fog at its thickest and all the mist at its
      peak at once, everywhere (in the game never in the hero's lane), with the Thorn Mother's vines grown;
    - vines: the same without fog and dusk (the first ticks of a control switched on: the brightest vines);
    - cold: the Lich's cold mist everywhere, on the dusk (it is never stronger than the dusk), without and with
      a bank of fog (it never meets the denser rows, the edge mist or itself: tests/boss_scene.test.ts);
    - flare 1-3: the relief, no dusk, every lamp at the middle, at two thirds and at 80% of its return, with its flare then.
    - dread .6: that moment of the intro as it is: fog and mist at their peak, the dusk only two thirds down;
    - relief .3 / .5 / .7: those moments of the relief as they are: each lamp, flare, the dusk, fog and mist at its own level.
    Ripples, wisps, eyes, birds and flames are never drawn next to a threat, a telegraph or the hero (bossSceneView.ts).
    Returns ok and the scenes without the sprites of the lamps (for section 7: the light has lamps of its own)."""
    src = open(os.path.join(ROOT, "src", "render", "bossScene.ts"), encoding="utf-8").read()
    body = ts(r"export const SCENE = \{(.*?)\n\} as const;", src, "SCENE", re.S)
    val = lambda k: float(ts(rf"\b{k}: ([\d.]+)", body, f"SCENE.{k}"))  # noqa: E731
    bank_a = float(ts(r"fog: \{ alpha: ([\d.]+)", open(os.path.join(ROOT, "src", "render", "fxV2.ts"), encoding="utf-8").read(), "FX.fog.alpha"))
    vines = re.findall(r"\[([01]), (\d+), (\d+), (true|false)\]", ts(r"export const VINES[^=]*= (.*?);", src, "VINES", re.S))
    if len(vines) != 4:
        raise SystemExit("check_readability: VINES of bossScene.ts not understood")
    spr = lambda n, i, w: load_idx(os.path.join(ASSETS, "sprites", f"{n}.png"))[:, i * w:(i + 1) * w]  # noqa: E731
    col = lambda n: np.array(RGB[IDX[n]], dtype=np.float64)  # noqa: E731

    def stamp(img, s, cx, cy, alpha):
        h, w = s.shape
        for yy, xx in np.argwhere(s != -1):
            y, x = cy - h // 2 + yy, cx - w // 2 + xx
            if 0 <= y < img.shape[0] and 0 <= x < img.shape[1]:
                img[y, x] = img[y, x] * (1 - alpha) + np.array(RGB[s[yy, xx]], dtype=np.float64) * alpha

    def scene(dusk=0.0, lamp=1.0, fog=0.0, mist=0.0, cold=0, vine=False, flare=0.0):
        img = floor * (1 - dusk)
        for x, y in lamp_places(props) if lit else ():
            stamp(img, spr("fx_light", 1, 56), x, y, lamp)
        img = img * (1 - fog) + col("fog") * fog
        img = img * (1 - mist) + col("mist") * mist
        for _ in range(cold):
            img = img * (1 - val("cold")) + col("stone") * val("cold")
        if vine:
            for kind, x, y, flip in vines:
                s = spr("fx_vine_low", 3, 48) if kind == "1" else spr("fx_vine_side", 3, 68)
                stamp(img, s[:, ::-1] if flip == "true" else s, int(x), int(y), 1.0)
        for x, y in lamp_places(props):
            stamp(img, spr("fx_lamp_flare", 0, 56), x, y, flare)
        return img

    def smooth(v):
        v = min(1.0, max(0.0, v))
        return v * v * (3 - 2 * v)

    def relief(k):
        at = sorted(lamp_places(props))
        each = 0.9 / len(at)
        stir, gloom = val("hold") * (1 - smooth(k / 0.9)), 1 - smooth(k / 0.96)
        turns = [smooth((k - 0.06 - each * i) / each) for i in range(len(at))]
        img = floor * (1 - val("dusk") * gloom)
        for (x, y), v in zip(at, turns) if lit else ():
            stamp(img, spr("fx_light", 1, 56), x, y, val("lampLow") + (1 - val("lampLow")) * v)
        for name, a in (("fog", bank_a * (1 + (val("fogLift") - 1) * stir)), ("mist", val("mist") * stir)):
            img = img * (1 - a) + col(name) * a
        for (x, y), v in zip(at, turns):
            stamp(img, spr("fx_lamp_flare", 0, 56), x, y, val("flare") * math.sin(math.pi * v))
        return img

    thick = min(1.0, bank_a * val("fogLift"))
    build = lambda: {  # noqa: E731
        "fight": scene(val("dusk"), val("lampLow"), thick, val("mist"), vine=True),
        "dread .6": scene(val("dusk") * smooth(0.6 / 0.95), val("lampLow"), thick, val("mist"), vine=True),
        "dusk": scene(val("dusk"), val("lampLow"), vine=True),
        "vines": scene(vine=True),
        "cold": scene(val("dusk"), val("lampLow"), cold=1),
        "cold in fog": scene(val("dusk"), val("lampLow"), bank_a, cold=1),
        **{f"flare {i + 1}": scene(lamp=val("lampLow") + (1 - val("lampLow")) * v, flare=val("flare") * math.sin(math.pi * v)) for i, v in enumerate((0.5, 0.67, 0.8))},
        **{f"relief {k}": relief(k) for k in (0.3, 0.5, 0.7)},
    }
    lit = False
    bare = build()
    lit = True
    cases = build()
    fa = al.get("fog_overlay", 1.0)
    man = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"]
    print("boss scene, worst moments (" + " | ".join(cases) + "), each with the glows:")
    lums = {}
    for k, img in cases.items():
        top = img.copy()
        put(top, rgb("fog_overlay"), fa)
        put(top, rgb("vignette"), al.get("vignette", 1.0))
        put(top, rgb("vignette_outer"), al.get("vignette_outer", 1.0))
        put(top, rgb("forest_overhang"), OVERHANG_FADE)
        lums[k] = lum_rgb(top)
    ok = True
    for name, hue in PROJECTILES.items():
        w = man[name]["w"]
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        frames = [sheet[:, i * w:(i + 1) * w] for i in range(sheet.shape[1] // w)]
        gl = GLOWS.get(name)
        glows = [None] if gl is None else [spr(gl[0], i, 28) for i in ((0, 1) if gl[0] == "fx_glow_blood" else (gl[1],))]
        mins = [min(sweep(lum, fog_mask, fog_rgb, fa, frames, hue, g).min() for g in glows) for lum in lums.values()]
        good = min(mins) >= TARGET[hue]
        ok &= good
        print(f"  {name:18s} ({hue:6s}) min {' | '.join(f'{v:.2f}' for v in mins)} (>= {TARGET[hue]}) {'OK' if good else 'FAIL'}")
    x0, y0, x1, y1 = L.ARENA
    for name in hero_bodies(man):
        w, h = man[name]["w"], man[name]["h"]
        f = spr(name, 0, w)
        inner = (f != -1) & (f != IDX["bg0"])
        l_body = float(lum_rgb(np.array([RGB[i] for i in f[inner]], dtype=np.float64)).mean())
        silp = np.zeros((h + 6, w + 6), dtype=bool)
        silp[3:3 + h, 3:3 + w] = f != -1
        ring = np.zeros_like(silp)
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        mins = []
        for img in cases.values():
            lum = lum_rgb(img)
            rl = [ring_lum(lum, ring, np.arange(y0 - 3, y1 - h - 3), np.arange(x0 - 3, x1 - w - 3), spr("fx_glow_hero", i, 36), h // 2 - 2) for i in (0, 1)]
            mins.append(min(float(((l_body + 0.05) / (r + 0.05)).min()) for r in rl))
        good = min(mins) >= HERO_MIN
        ok &= good
        print(f"  hero {name:13s} min {' | '.join(f'{v:.2f}' for v in mins)} (>= {HERO_MIN}) {'OK' if good else 'FAIL'}")
    return ok, bare


def smooth_edge(u):
    q = np.clip((1 - u) / 0.62, 0, 1)
    return q * q * (3 - 2 * q)


def smooth_pool(d):
    return np.where(d < 1, (1 - np.minimum(d, 1) ** 2) ** 2, 0.0)


class Light:
    """The light of src/render/lightV2.ts: its constants from the source, its formula once more in numpy."""

    def __init__(self):
        text = open(os.path.join(ROOT, "src", "render", "lightV2.ts"), encoding="utf-8").read()
        body = ts(r"export const LIGHT = \{(.*?)\n\} as const;", re.sub(r"/\*\*.*?\*/", "", text, flags=re.S), "LIGHT", re.S)
        num = lambda pat: [float(v) for v in ts(pat, body, pat).split(",")]  # noqa: E731
        obj = lambda src: {k: float(v) for k, v in re.findall(r"(\w+): (-?[\d.]+)", src)}  # noqa: E731
        self.moon, self.warm, self.shaft = (np.array(num(rf"{k}: \[([^\]]*)\]")) for k in ("moon", "warm", "shaft"))
        self.angle = math.radians(num(r"angleDeg: ([\d.]+)")[0])
        self.sway = num(r"sway: ([\d.]+)")[0]
        self.beams = [obj(b) for b in re.findall(r"\{([^}]*)\}", ts(r"beams: \[(.*?)\]", body, "beams", re.S))]
        self.sheen, self.lamp, self.hero, self.boss = (obj(ts(rf"{k}: \{{([^}}]*)\}}", body, k)) for k in ("sheen", "lamp", "hero", "boss"))

    def beam(self, b, xx, yy, shift):
        sx, sy = math.sin(self.angle), math.cos(self.angle)
        dx = xx - b["x"]
        v = (dx * sx + yy * sy) / b["len"]
        u = (dx * sy - yy * sx - shift) / b["half"]
        start = np.where(v < 0.5, 0.12 + 1.76 * v, 1)
        ends = np.clip(np.minimum(v / 0.06, (1 - v) / 0.45), 0, 1)
        streak = 0.84 + 0.16 * np.cos(u * 9.4 + 1.1)
        return np.where((np.abs(u) < 1) & (v > 0) & (v < 1), smooth_edge(np.abs(u)) * streak * start * ends * ends * (3 - 2 * ends), 0) * b["k"]

    def sheen_at(self, xx, yy):
        s = self.sheen
        return smooth_pool(np.hypot((xx - s["x"]) / s["rx"], (yy - s["y"]) / s["ry"])) * s["k"]

    def shafts_at(self, xx, yy, shift=0.0):
        keep = 1.0
        for b in self.beams:
            keep = keep * (1 - self.beam(b, xx, yy, shift))
        return 1 - keep

    def over(self, img, lamps, shift=0.0, hero=0.0, boss=0.0, k=1.0):
        """A scene with the light on it, the pools of the hero and of a boss at these strengths everywhere; all of it x k."""
        yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]] + 0.5
        flat = lambda a: np.full(img.shape[:2], a)  # noqa: E731
        layers = [(self.moon, self.sheen_at(xx, yy)), (self.shaft, self.shafts_at(xx, yy, shift))]
        layers += [(self.warm, smooth_pool(np.hypot((xx - x) / self.lamp["rx"], (yy - y) / self.lamp["ry"])) * self.lamp["k"]) for x, y in lamps]
        for col, a in [*layers, (self.moon, flat(boss)), (self.warm, flat(hero))]:
            a = (a * k)[..., None]
            img = img * (1 - a) + col * a
        return img

    def check(self):
        """Is this the same light as the game's? (samples written by tests/light_v2.test.ts)"""
        q = json.load(open(os.path.join(ROOT, "tests", "fixtures", "light_v2_samples.json")))
        worst = max(max(abs(float(self.sheen_at(x, y)) - a), abs(float(self.shafts_at(np.float64(x), np.float64(y))) - b)) for x, y, a, b in q)
        if worst > 1e-3:
            raise SystemExit(f"check_readability: the light formula differs from src/render/lightV2.ts by {worst:.4f}")


def light_v2(floor, props, put, rgb, al, fog_mask, fog_rgb):
    """Section 6. Returns ok."""
    G = Light()
    G.check()
    lamps = lamp_places(props)
    lit = lambda shift, hero=0.0, boss=0.0: G.over(floor, lamps, shift, hero, boss)  # noqa: E731

    def seen(img):
        put(img, rgb("fog_overlay"), fa)
        put(img, rgb("vignette"), al.get("vignette", 1.0))
        put(img, rgb("vignette_outer"), al.get("vignette_outer", 1.0))
        put(img, rgb("forest_overhang"), OVERHANG_FADE)
        return lum_rgb(img)

    fa = al.get("fog_overlay", 1.0)
    man = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"]
    peak = G.hero["k"] + G.hero["parry"]
    rest = [seen(lit(s)) for s in (-G.sway, 0.0, G.sway)]
    pools = [seen(lit(0.0, hero=peak)), seen(lit(0.0, boss=G.boss["k"])), *(seen(lit(s, hero=peak, boss=G.boss["k"])) for s in (-G.sway, 0.0, G.sway))]
    ok = True
    print("light v2 (sheen, beams at rest and swaying, lamps | the hero's / a boss's pool at its strongest everywhere | both, and swaying | with the glows of effects v2):")
    for name, hue in PROJECTILES.items():
        if name not in man:
            continue
        w = man[name]["w"]
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        frames = [sheet[:, i * w:(i + 1) * w] for i in range(sheet.shape[1] // w)]
        run = lambda lum, g=None: sweep(lum, fog_mask, fog_rgb, fa, frames, hue, g).min()  # noqa: E731
        mins = [min(run(q) for q in rest), run(pools[0]), run(pools[1]), min(run(q) for q in pools[2:])]
        gl = GLOWS.get(name)
        if gl:
            glows = [load_idx(os.path.join(ASSETS, "sprites", f"{gl[0]}.png"))[:, i * 28:(i + 1) * 28] for i in ((0, 1) if gl[0] == "fx_glow_blood" else (gl[1],))]
            mins.append(min(run(rest[1], g) for g in glows))
        good = min(mins) >= TARGET[hue]
        ok &= good
        print(f"  {name:18s} ({hue:6s}) min " + " | ".join(f"{m:.2f}" for m in mins) + f" (>= {TARGET[hue]}) {'OK' if good else 'FAIL'}")
    bodies = [(n, HERO_MIN, [seen(lit(s, hero=peak)) for s in (-G.sway, 0.0, G.sway)]) for n in hero_bodies(man)]
    bodies += [(n, BOSS_MIN, [*rest, *(seen(lit(s, boss=G.boss["k"])) for s in (-G.sway, 0.0, G.sway))]) for n in BOSS_BODIES if n in man]
    x0, y0, x1, y1 = L.ARENA
    for name, need, scenes in bodies:
        f = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))[:, :man[name]["w"]]
        body = (f != -1) & (f != IDX["bg0"]) & ((f != IDX["bg1"]) | (need == HERO_MIN))
        l_body = float(lum_rgb(np.array([RGB[i] for i in f[body]], dtype=np.float64)).mean())
        h, w = f.shape
        silp = np.zeros((h + 6, w + 6), dtype=bool)
        silp[3:3 + h, 3:3 + w] = f != -1
        ring = np.zeros_like(silp)
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        worst = min(float(((l_body + 0.05) / (ring_lum(q, ring, np.arange(y0 - 3, y1 - h - 3), np.arange(x0 - 3, x1 - w - 3)) + 0.05)).min()) for q in scenes)
        good = worst >= need
        ok &= good
        print(f"  {name:22s} over its pool: min {worst:.2f} (>= {need}) {'OK' if good else 'FAIL'}")
    return ok


def live_look(scenes, floor, props, put, rgb, al, fog_mask, fog_rgb):
    """Section 7: `scenes` of section 5 and the plain floor, each under the light, a glow and a rim. Returns ok."""
    rd = lambda n: open(os.path.join(ROOT, "src", "render", n), encoding="utf-8").read()  # noqa: E731
    rim_px, rim_a = int(ts(r"\n  px: (\d+)", rd("threatRim.ts"), "RIM.px")), float(ts(r"\n  alpha: ([\d.]+)", rd("threatRim.ts"), "RIM.alpha"))
    beside, bank_a = float(ts(r"withFx: ([\d.]+)", rd("lightV2.ts"), "LIGHT.withFx")), float(ts(r"fog: \{ alpha: ([\d.]+)", rd("fxV2.ts"), "FX.fog.alpha"))
    hexcol = lambda k: ts(rf"\n  {k}: 0x([0-9a-f]{{6}})", rd("threatRim.ts"), f"RIM.{k}")  # noqa: E731
    shades = {hue: np.array([int(hexcol(k)[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64) for hue, k in (("violet", "violet"), ("blood", "red"))}
    for hue, col in shades.items():
        if not np.array_equal(col, np.array(RGB[IDX[f"{hue}_dark"]], dtype=np.float64)):
            raise SystemExit(f"check_readability: the rim under {hue} threats is not {hue}_dark of the palette")
    G, lamps, fa = Light(), lamp_places(props), al.get("fog_overlay", 1.0)

    def lums(img):
        """Its luminance under the overlays, without the rim and with each of its two shades: at each pixel the brightest of
        three moments of the sway."""
        out = {}
        for hue, col in ((None, 0.0), *shades.items()):
            shade = 0.0 if hue is None else rim_a
            each = []
            for s in (-G.sway, 0.0, G.sway):
                q = G.over(img, lamps, s, G.hero["k"] + G.hero["parry"], G.boss["k"], beside) * (1 - shade) + col * shade
                put(q, rgb("fog_overlay"), fa)
                put(q, rgb("vignette"), al.get("vignette", 1.0))
                put(q, rgb("vignette_outer"), al.get("vignette_outer", 1.0))
                put(q, rgb("forest_overhang"), OVERHANG_FADE)
                each.append(lum_rgb(q))
            out[hue] = np.maximum.reduce(each)
        return out

    def disc(r, h, w):
        """discRects of threatRim.ts in a box of h x w round its centre."""
        half = [math.floor(math.sqrt(max(0, r * r - (y + 0.5) ** 2)) + 0.5) if -r <= y < r else 0 for y in range(-(h // 2), h - h // 2)]
        return np.array([[-m <= x < m for x in range(-(w // 2), w - w // 2)] for m in half])

    views = {"plain": lums(floor), "in fog": lums(floor * (1 - bank_a) + np.array(RGB[IDX["fog"]]) * bank_a), **{k: lums(v) for k, v in scenes.items()}}
    man = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"]
    print("the live look, everything at once (" + " | ".join(views) + "): the lowest without the rim -> every scene with it:")
    ok = True
    for name, hue in PROJECTILES.items():
        w = man[name]["w"]
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        frames = [sheet[:, i * w:(i + 1) * w] for i in range(sheet.shape[1] // w)]
        gl = GLOWS.get(name)
        glows = [None] if gl is None else [load_idx(os.path.join(ASSETS, "sprites", f"{gl[0]}.png"))[:, i * 28:(i + 1) * 28] for i in ((0, 1) if gl[0] == "fx_glow_blood" else (gl[1],))]
        # a hedge has the rim along its whole band; a sigil that only warns is open in the middle (threatRims in threatRim.ts)
        warns = [name == "blood_sigil" and f[w // 2, w // 2] == -1 for f in frames]
        shape = lambda i, h, w_: (np.ones((h, w_), dtype=bool) if name.startswith("briar") else  # noqa: E731, B023
                                  disc(w // 2 + rim_px, h, w_) & ~(disc(w // 2 - rim_px, h, w_) if warns[i] else np.zeros((h, w_), dtype=bool)))  # noqa: B023
        has = name not in spec.READABILITY  # (chains, cracks and the soulfire's flame are no projectiles)
        run = lambda q, rim: min(sweep(q[None], fog_mask, fog_rgb, fa, frames, hue, g, (q[hue], shape, rim_a, shades[hue]) if rim else None).min() for g in glows)  # noqa: E731, B023
        without = min(run(q, False) for q in views.values())
        mins = [run(q, has) for q in views.values()]
        good = min(mins) >= TARGET[hue]
        ok &= good
        print(f"  {name:18s} ({hue:6s}) {without:.2f} -> {' | '.join(f'{v:.2f}' for v in mins)} (>= {TARGET[hue]}) {'OK' if good else 'FAIL'}")
    return ok


def main():
    W, H = L.SCREEN
    bgd = os.path.join(ASSETS, "backgrounds")
    lay = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["layout"]
    al = lay.get("alphas", {})
    rgb = lambda n: np.array(Image.open(os.path.join(bgd, f"{n}.png")).convert("RGBA"))  # noqa: E731

    def put(img, im, alpha=1.0):
        m = im[..., 3] == 255
        img[m] = img[m] * (1 - alpha) + im[..., :3][m] * alpha

    base = np.zeros((H, W, 3))
    base[:] = RGB[IDX["bg0"]]
    put(base, rgb("forest_far"))
    put(base, rgb("forest_mid"))
    put(base, rgb("forest_mist"), al.get("forest_mist", 1.0))
    put(base, rgb("arena_ground"))
    floor = base.copy()
    with_props = base.copy()
    props = json.load(open(os.path.join(ASSETS, "data", "arena_props.json"), encoding="utf-8"))["props"]
    for p in sorted(props, key=lambda q: q["baseY"]):
        sh = np.array(Image.open(os.path.join(ASSETS, "sprites", f"{p['sprite']}.png")).convert("RGBA"))
        spr = sh[:, p["frame"] * p["w"]:(p["frame"] + 1) * p["w"]]
        if p["flip"]:
            spr = spr[:, ::-1]
        layer = np.zeros((H, W, 4), dtype=np.uint8)
        x, y = p["x"], p["y"]
        hh, ww = spr.shape[:2]
        X0, Y0, X1, Y1 = max(0, x), max(0, y), min(W, x + ww), min(H, y + hh)
        if X1 > X0 and Y1 > Y0:
            layer[Y0:Y1, X0:X1] = spr[Y0 - y:Y1 - y, X0 - x:X1 - x]
            put(with_props, layer)
    fog = rgb("fog_overlay")
    fa = al.get("fog_overlay", 1.0)
    fog_mask = fog[..., 3] == 255
    fog_rgb = np.array(RGB[IDX["fog"]], dtype=np.float64)
    for img in (base, with_props):
        put(img, fog, fa)
        put(img, rgb("vignette"), al.get("vignette", 1.0))
        put(img, rgb("vignette_outer"), al.get("vignette_outer", 1.0))
        put(img, rgb("forest_near"))
        put(img, rgb("forest_overhang"), OVERHANG_FADE)
    # telegraph pass: every rune lit (brightest telegraph frame) -> threats must stay readable over glowing runes too
    with_tele = base.copy()
    for g_, rr_ in enumerate(lay["runes"]):
        sh_ = np.array(Image.open(os.path.join(ASSETS, "sprites", f"rune_glow_{g_}.png")).convert("RGBA"))
        fr = sh_[:, 3 * sh_.shape[0]:4 * sh_.shape[0]]
        layer = np.zeros((H, W, 4), dtype=np.uint8)
        x_, y_ = rr_["x"] - fr.shape[1] // 2, rr_["y"] - fr.shape[0] // 2
        layer[y_:y_ + fr.shape[0], x_:x_ + fr.shape[1]] = fr
        put(with_tele, layer)
    put(with_tele, fog, fa)
    lum_t = lum_rgb(with_tele)
    lum_g, lum_p = lum_rgb(base), lum_rgb(with_props)

    failed = False
    print(f"projectile contrast vs surroundings (every position in the arena; fog at alpha {fa} on top):")
    for name, hue in PROJECTILES.items():
        if not os.path.exists(os.path.join(ASSETS, "sprites", f"{name}.png")):
            continue
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        w = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"][name]["w"]  # frames need not be square
        frames = [sheet[:, i * w:(i + 1) * w] for i in range(sheet.shape[1] // w)]
        r = sweep(lum_g, fog_mask, fog_rgb, fa, frames, hue)
        rp = sweep(lum_p, fog_mask, fog_rgb, fa, frames, hue)
        rt = sweep(lum_t, fog_mask, fog_rgb, fa, frames, hue)
        ok = r.min() >= TARGET[hue] and rt.min() >= TARGET[hue]
        below = (rp < TARGET[hue]).mean()
        goal_ok = below < GOAL_OVER_PROPS[hue]
        failed |= not ok
        print(f"  {name:11s} ({hue:6s}) ground: min {r.min():.2f} p1 {np.percentile(r, 1):.2f} median {np.median(r):.2f}"
              f" (>= {TARGET[hue]}) {'OK' if ok else 'FAIL'} | over props: {below * 100:.1f}% below target"
              f" (goal < {GOAL_OVER_PROPS[hue] * 100:.0f}%) {'OK' if goal_ok else 'MISSED'} | lit runes: min {rt.min():.2f}")
    # hero: body (all opaque pixels except its dark outline) vs the ground under it, everywhere in the arena
    man = json.load(open(os.path.join(ASSETS, "atlas", "manifest.json")))["sprites"]
    for name in hero_bodies(man):
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        f = sheet[:, :man[name]["w"]]
        body = (f != -1) & (f != IDX["bg0"])
        cols = np.array([RGB[i] for i in f[body]], dtype=np.float64)
        l_body = float(lum_rgb(cols).mean())
        l_body_fog = float(lum_rgb(cols * (1 - fa) + fog_rgb * fa).mean())
        x0, y0, x1, y1 = L.ARENA
        fh, fw = f.shape
        sil = f != -1
        pad = 3
        silp = np.zeros((fh + 2 * pad, fw + 2 * pad), dtype=bool)
        silp[pad:pad + fh, pad:pad + fw] = sil
        ring = np.zeros_like(silp)
        for dy in range(-pad, pad + 1):
            for dx in range(-pad, pad + 1):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        ys, xs = np.arange(y0, y1 - fh), np.arange(x0, x1 - fw)
        fogged = shifted_sum(fog_mask.astype(float), body, ys, xs) / body.sum()
        bl = fogged * l_body_fog + (1 - fogged) * l_body
        rl = shifted_sum(lum_g, ring, ys - pad, xs - pad) / ring.sum()
        hr = (np.maximum(bl, rl) + 0.05) / (np.minimum(bl, rl) + 0.05)
        ok = hr.min() >= HERO_MIN
        failed |= not ok
        print(f"  hero {name:11s} body vs ground: min {hr.min():.2f} median {np.median(hr):.2f} (>= {HERO_MIN}) "
              f"{'OK' if ok else 'FAIL'}")
    for name in BOSS_BODIES:
        if name not in man:
            continue
        sheet = load_idx(os.path.join(ASSETS, "sprites", f"{name}.png"))
        f = sheet[:, :man[name]["w"]]
        body = (f != -1) & (f != IDX["bg0"]) & (f != IDX["bg1"])
        cols = np.array([RGB[i] for i in f[body]], dtype=np.float64)
        l_body = float(lum_rgb(cols).mean())
        l_body_fog = float(lum_rgb(cols * (1 - fa) + fog_rgb * fa).mean())
        x0, y0, x1, y1 = L.ARENA
        fh, fw = f.shape
        pad = 3
        silp = np.zeros((fh + 2 * pad, fw + 2 * pad), dtype=bool)
        silp[pad:pad + fh, pad:pad + fw] = f != -1
        ring = np.zeros_like(silp)
        for dy in range(-pad, pad + 1):
            for dx in range(-pad, pad + 1):
                ring |= np.roll(np.roll(silp, dy, 0), dx, 1)
        ring &= ~silp
        ys, xs = np.arange(y0, y1 - fh), np.arange(x0, x1 - fw)
        fogged = shifted_sum(fog_mask.astype(float), body, ys, xs) / body.sum()
        bl = fogged * l_body_fog + (1 - fogged) * l_body
        rl = shifted_sum(lum_g, ring, ys - pad, xs - pad) / ring.sum()
        br = (np.maximum(bl, rl) + 0.05) / (np.minimum(bl, rl) + 0.05)
        ok = br.min() >= BOSS_MIN
        failed |= not ok
        print(f"  boss {name:18s} body vs ground: min {br.min():.2f} median {np.median(br):.2f} (>= {BOSS_MIN}) "
              f"{'OK' if ok else 'FAIL'}")
    failed |= not effects_v2(floor, props, put, rgb, al, fog_mask, fog_rgb)
    ok, scenes = boss_scene(floor, props, put, rgb, al, fog_mask, fog_rgb)
    failed |= not ok
    failed |= not light_v2(floor, props, put, rgb, al, fog_mask, fog_rgb)
    failed |= not live_look(scenes, floor, props, put, rgb, al, fog_mask, fog_rgb)
    g = load_idx(os.path.join(bgd, "arena_ground.png"))
    cx0, cy0, cx1, cy1 = L.CALM_ZONE
    z = LUM[g[cy0:cy1, cx0:cx1]]
    worst = 0.0
    for a_, b_ in ((z[:, 1:], z[:, :-1]), (z[1:, :], z[:-1, :])):
        hi, lo = np.maximum(a_, b_), np.minimum(a_, b_)
        worst = max(worst, float(((hi + 0.05) / (lo + 0.05)).max()))
    ok = worst <= CALM_MAX
    failed |= not ok
    print(f"calm zone {L.CALM_ZONE}: max neighbour contrast {worst:.2f} (<= {CALM_MAX}) {'OK' if ok else 'FAIL'}"
          " (props in the calm zone: see check_layout.py)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
