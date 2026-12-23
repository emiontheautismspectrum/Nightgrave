#!/usr/bin/env python3
"""Regenerate every Nightgrave art asset from scratch. Deterministic: same code => byte-identical PNGs.

Usage: python3 tools/gen_assets.py
"""
import io
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gen_arena  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from nglib import arena_previews as AP  # noqa: E402
from nglib import board, bosses, bosses2, effects, fx_v2, heroes, knight, lich_king, mage, monk, shell, thorn_queen, threats, toller_fx, wisp  # noqa: E402
from nglib import canvas as C  # noqa: E402
from nglib import spec  # noqa: E402
from nglib.pack import pack  # noqa: E402

SCREENSHOT_PREFIXES = ("boss_fight_", "menu_", "death_panel", "touch_layout", "crisp_", "dash_chevron", "best_scores", "first_run_hint",
                       "intro_frame", "desktop_layout", "phone_",
                       # made by check_noise.py, not by this script: keep them across a regeneration
                       "noise_compare", "arena_v4_compare", "arena_v3_compare", "ground_closeup", "wagon_closeup")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")


def read_title():
    """TITLE lives in src/config.ts (one constant). Fall back to the working title before it exists."""
    path = os.path.join(ROOT, "src", "config.ts")
    if os.path.exists(path):
        m = re.search(r"TITLE\s*=\s*['\"]([^'\"]+)['\"]", open(path, encoding="utf-8").read())
        if m:
            return m.group(1)
    return "Nightgrave"


# Atlas frames stored trimmed to their opaque box (tools/nglib/pack.py): the big, mostly empty frames of the DARK
# boss art and the DARK effects v2 only (never a production sprite, a tile or a shell part).
ATLAS_TRIM = ("thorn_mother_", "lich_king_", "toller_tp_", "toller_throw", "toller_strike", "fx_")
# Frames packed LAST, into the free space the others leave (the ends of rows, gaps under low frames): adding one of them
# never moves another frame.
ATLAS_FILL = ("fx_",)
ATLAS_WIDTH = 512
# Stage H0: 1024 -> 2048, room for the hero sets of docs/HERO_ART_SPEC.md (~106k px with their gaps; ~38k were free at 1024).
ATLAS_HEIGHT = 2048


def png_bytes(a):
    buf = io.BytesIO()
    C.to_image(a).save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def json_text(data):
    return json.dumps(data, indent=1, sort_keys=True) + "\n"


def save(a, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fp:
        fp.write(png_bytes(a))


def gameplay_sprites():
    builders = {}
    for mod in (heroes.SPRITES, knight.SPRITES, wisp.SPRITES, mage.SPRITES, monk.SPRITES, threats.SPRITES, effects.SPRITES, bosses.SPRITES, bosses2.SPRITES, thorn_queen.SPRITES,
                lich_king.SPRITES, toller_fx.SPRITES, fx_v2.SPRITES):
        builders.update(mod)
    assert set(builders) == set(spec.SPRITES), set(builders) ^ set(spec.SPRITES)
    sprites = {}
    for name in spec.SPRITES:  # spec order = stable order
        frames = builders[name]()
        fw, fh, n = spec.SPRITES[name]
        assert len(frames) == n, f"{name}: {len(frames)} frames, expected {n}"
        for f in frames:
            assert f.shape == (fh, fw), f"{name}: frame {f.shape}, expected {(fh, fw)}"
        sprites[name] = frames
    return sprites


def shell_sprites():
    """The phone-portrait shell pieces (group "shell", own colour rule), sizes from spec.SHELL."""
    assert set(shell.SPRITES) == set(spec.SHELL), set(shell.SPRITES) ^ set(spec.SHELL)
    out = {}
    for name in spec.SHELL:
        frames = shell.SPRITES[name]()
        fw, fh, n = spec.SHELL[name]
        assert len(frames) == n, f"{name}: {len(frames)} frames, expected {n}"
        for f in frames:
            assert f.shape == (fh, fw), f"{name}: frame {f.shape}, expected {(fh, fw)}"
        out[name] = frames
    return out


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fp:
        fp.write(json_text(data))


def build_all():
    """Every sprite, its group and the packed atlas, in memory (nothing is written)."""
    game = gameplay_sprites()
    art = gen_arena.build()
    shells = shell_sprites()
    overlap = (set(game) & set(art["sprites"])) | (set(shells) & (set(game) | set(art["sprites"])))
    assert not overlap, overlap
    sprites = {**game, **art["sprites"], **shells}
    groups = {**{n: "gameplay" for n in game}, **art["groups"], **{n: "shell" for n in shells}}
    atlas, atlas_json = pack(sprites, width=ATLAS_WIDTH, trim=ATLAS_TRIM, fill=ATLAS_FILL, min_height=ATLAS_HEIGHT)
    assert atlas.shape == (ATLAS_HEIGHT, ATLAS_WIDTH), f"the atlas grew to {atlas.shape}: more texture memory is a decision"
    return game, art, shells, sprites, groups, atlas, atlas_json


def digest():
    """The digests (tools/nglib/repro.py: encoded bytes and decoded pixels) of every sprite sheet and of the atlas,
    by path under assets/, built in memory. tools/check_repro.py compares two fresh processes with each other (bytes)
    and with the files on disk (decoded pixels for the PNGs, exact bytes for the JSON)."""
    from nglib import repro
    _, _, _, sprites, _, atlas, atlas_json = build_all()
    files = {f"sprites/{n}.png": png_bytes(C.strip(f)) for n, f in sprites.items()}
    files["atlas/nightgrave.png"] = png_bytes(atlas)
    files["atlas/nightgrave.json"] = json_text(atlas_json).encode("utf-8")
    return repro.digests(files)


def boss_board(art, game):
    """Both bosses (all frames), the beam, the boss bar with 12 drawn segments and the pickups, at 3x."""
    from nglib.palette import RGB
    pal = np.array(RGB + [(11, 13, 18)], dtype=np.uint8)
    rows = [["eye_sentinel_idle", "eye_sentinel_charge", "eye_sentinel_hit"], ["eye_sentinel_death"],
            ["lich_mage_idle", "lich_mage_cast", "lich_mage_hit"], ["lich_mage_teleport_out", "lich_mage_teleport_in"],
            ["lich_mage_death"], ["eye_beam", "pickup_slow_time", "pickup_double_score", "pickup_glow"],
            ["thorn_mother_idle", "thorn_mother_cast"], ["thorn_mother_hedge", "thorn_mother_lash", "thorn_mother_hit"], ["thorn_mother_death"],
            ["thorn_mother_sink", "thorn_mother_emerge"],
            ["lich_king_idle", "lich_king_cast", "lich_king_hit"], ["lich_king_grasp", "lich_king_teleport_out", "lich_king_teleport_in"],
            ["lich_king_death", "lich_king_soulfire"],
            ["toller_idle", "toller_cast", "toller_hit"], ["toller_death", "toller_throw"], ["toller_tp_out", "toller_tp_in", "toller_strike"],
            ["root_bloom", "bell_ring", "briar_tile", "briar_post", "bone_hand", "grasp_crack", "chain_iron", "chain_violet",
             "chain_wrap_iron", "chain_wrap_violet"]]
    W_, pad = 640, 4
    blocks = []
    for row in rows:
        row = [n for n in row if n in game]
        if not row:
            continue
        h = max(game[n][0].shape[0] for n in row) + pad
        line = np.full((h, W_), C.ci("fog"), dtype=np.int16)
        x = pad
        for n in row:
            for f in game[n]:
                fh, fw = f.shape
                m = f != C.T
                line[pad // 2:pad // 2 + fh, x:x + fw][m] = f[m]
                x += fw + 2
            x += 6
        blocks.append(line)
    bar = np.full((14, W_), C.ci("fog"), dtype=np.int16)
    frame_ = art["sprites"]["boss_bar"][0] if "boss_bar" in art["sprites"] else None
    if frame_ is not None:
        fw = min(W_ - 8, frame_.shape[1])
        m = frame_[:, :fw] != C.T
        bar[2:12, 4:4 + fw][m] = frame_[:, :fw][m]
        seg_w = (fw - 4) / 12
        for k in range(12):
            x0 = int(4 + 2 + k * seg_w) + 1
            x1 = int(4 + 2 + (k + 1) * seg_w) - 1
            bar[4:10, x0:x1] = C.ci("violet_dark" if k >= 9 else "bone")
    blocks.append(bar)
    a = np.concatenate(blocks, 0)
    a = np.where(a < 0, len(RGB), a)
    img = pal[a]
    return np.repeat(np.repeat(img, 3, 0), 3, 1)


# The icon of the site: the Wisp without the crown, 16 x 16 (the size of the favicon; his sprite of 16 x 18 does not fit).
ICON_WISP = [
    "................",
    "................",
    ".......KK.......",
    "......KAAK......",
    "...A..KGGK......",
    ".....KEGGEK.....",
    "....KEAGGAEK....",
    "....KEAGGAEK....",
    "...KEAAGGAAEK...",
    "...KEAGGGGAEK...",
    "...KEAKGGKAEK...",
    "...KEAAGGAAEK...",
    "...KEEAAAAEEK...",
    "....KEEEEEEK....",
    ".....KKKKKK.....",
    "................",
]


def write_web_manifest(title):
    """public/manifest.webmanifest + home-screen icons (the wisp on the night colour), so "Add to Home Screen" opens the
    game fullscreen (any orientation: portrait has its own layout). Name comes from the TITLE constant."""
    pub = os.path.join(ROOT, "public")
    icons = os.path.join(pub, "icons")
    os.makedirs(icons, exist_ok=True)
    from nglib.palette import RGB
    pal = np.array(RGB, dtype=np.uint8)
    spr = C.from_ascii(ICON_WISP, {"K": "bg0", "E": "ember", "A": "amber", "G": "gold"})
    for size in (192, 512):
        k = size // 24  # 16 px sprite with a margin, integer scaled
        img = np.zeros((size, size, 3), dtype=np.uint8)
        img[:] = pal[C.ci("bg0")]
        big = np.repeat(np.repeat(spr, k, 0), k, 1)
        o = (size - big.shape[0]) // 2
        m = big != C.T
        region = img[o:o + big.shape[0], o:o + big.shape[1]]
        region[m] = pal[big[m]]
        Image.fromarray(img).save(os.path.join(icons, f"icon-{size}.png"), optimize=False)
    # favicons and the iOS home-screen icon: the same wisp, integer scaled (16 px sprite)
    for size, name in ((16, "favicon-16"), (32, "favicon-32"), (180, "apple-touch-icon")):
        k = max(1, size // 24) if size >= 48 else size // 16
        img = np.zeros((size, size, 3), dtype=np.uint8)
        img[:] = pal[C.ci("bg0")]
        big = np.repeat(np.repeat(spr, k, 0), k, 1)
        oy = (size - big.shape[0]) // 2
        ox = (size - big.shape[1]) // 2
        m = big != C.T
        region = img[oy:oy + big.shape[0], ox:ox + big.shape[1]]
        region[m] = pal[big[m]]
        Image.fromarray(img).save(os.path.join(icons, f"{name}.png"), optimize=False)
    # tiny 8x8 board icons (palette colours): knight helmet, wisp flame, the mage's hat, the monk's palm, phone (zoomed portrait runs)
    icon_art = {
        "hero-knight": ["..AAA...", ".BBBB...", ".BKKKS..", ".BBBBS..", "..SBBS..", ".BBBBBS.", ".BB.SS..", "........"],
        "hero-wisp": ["....A...", "...AE...", "..AEEA..", ".AEGGEA.", ".EGBGBE.", ".EGGGGE.", "..EEEE..", "........"],
        "hero-mage": [".....M..", "...MS...", "...MSS..", "..AAAA..", "MMMSSSSS", "..KBBK..", "..BBBB..", "...BB..."],
        "hero-monk": ["..G.G...", "..G.G.G.", "G.G.G.G.", "G.GGGGG.", "GGGGGGG.", ".GGGGA..", "..BBB...", "........"],
        "view-zoomed": [".SSSSS..", ".SBBBS..", ".SBBBS..", ".SBBBS..", ".SBBBS..", ".SSSSS..", ".SSASS..", "........"],
    }
    leg = {"A": "amber", "B": "bone", "K": "bg0", "S": "stone", "M": "moon", "E": "ember", "G": "gold"}
    for name, rows in icon_art.items():
        img = np.zeros((8, 8, 4), dtype=np.uint8)
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch in leg:
                    img[y, x, :3] = pal[C.ci(leg[ch])]
                    img[y, x, 3] = 255
        Image.fromarray(img, "RGBA").save(os.path.join(icons, f"{name}.png"), optimize=False)
    manifest = {
        "name": title, "short_name": title, "start_url": "./", "scope": "./", "display": "fullscreen",
        "orientation": "any", "background_color": "#0b0d12", "theme_color": "#0b0d12",
        "icons": [{"src": f"icons/icon-{s_}.png", "sizes": f"{s_}x{s_}", "type": "image/png"} for s_ in (192, 512)],
    }
    with open(os.path.join(pub, "manifest.webmanifest"), "w", encoding="utf-8") as fp:
        json.dump(manifest, fp, indent=1)
        fp.write("\n")


def px8_text(img, x, y, s, scale, rgb):
    """Blit text with the game's own bitmap font (public/fonts/px8.png + .xml, made by gen_font.py) at an integer scale."""
    import xml.etree.ElementTree as ET
    root = ET.parse(os.path.join(ROOT, "public", "fonts", "px8.xml")).getroot()
    chars = {int(c.get("id")): c for c in root.iter("char")}
    sheet = np.array(Image.open(os.path.join(ROOT, "public", "fonts", "px8.png")).convert("RGBA"))
    for ch in s:
        c = chars.get(ord(ch))
        if c is None:  # an Element without children is falsy: compare with None
            c = chars[32]
        gx, gy, gw, gh = (int(c.get(k)) for k in ("x", "y", "width", "height"))
        m = sheet[gy:gy + gh, gx:gx + gw, 3] > 127
        m = np.repeat(np.repeat(m, scale, 0), scale, 1)
        oy = y + int(c.get("yoffset")) * scale
        ox = x + int(c.get("xoffset")) * scale
        region = img[oy:oy + m.shape[0], ox:ox + m.shape[1]]
        region[m[:region.shape[0], :region.shape[1]]] = rgb
        x += int(c.get("xadvance")) * scale
    return x


def og_image(art, game, title):
    """public/og-image.png (1200x630, link previews): the composed arena at 3x, a dark band and the title logo."""
    from nglib.palette import RGB
    scene = AP.scene_only(art, game)  # 480x270 RGB
    crop = scene[24:24 + 210, 40:40 + 400]
    img = np.repeat(np.repeat(crop, 3, 0), 3, 1).copy()  # 1200x630
    pal = np.array(RGB, dtype=np.uint8)
    band = img[215:415].astype(np.float64)
    img[215:415] = (band * 0.25 + pal[C.ci("bg0")] * 0.75).astype(np.uint8)
    img[215:218] = pal[C.ci("stone")]
    img[412:415] = pal[C.ci("stone")]
    sc = 10
    w = len(title) * 8 * sc
    px8_text(img, (1200 - w) // 2 + 6, 245 + 6, title, sc, pal[C.ci("bg0")])  # drop shadow
    px8_text(img, (1200 - w) // 2, 245, title, sc, pal[C.ci("gold")])
    sub = "PARRY. DASH. SURVIVE THE NIGHT."
    w2 = len(sub) * 8 * 3
    px8_text(img, (1200 - w2) // 2, 352, sub, 3, pal[C.ci("bone")])
    Image.fromarray(img).save(os.path.join(ROOT, "public", "og-image.png"), optimize=True)
    Image.fromarray(img).save(os.path.join(ASSETS, "preview", "og-image.png"), optimize=True)  # review copy


def heroes_compare(game):
    """Knight (left) and Wisp (right), every animation (+ their parry and dash effects), at 4x."""
    from nglib.palette import RGB
    pal = np.array(RGB + [(28, 35, 48)], dtype=np.uint8)
    left = ["knight_idle", "knight_run", "knight_parry", "knight_dash", "knight_death", "knight_bash", "knight_cloak_trail", "dust_puff"]
    right = ["wisp_idle", "wisp_pulse", "wisp_dash", "wisp_death", "parry_pulse", "dash_trail"]
    def column(names):
        rows = []
        for n in names:
            fr = game[n]
            h = max(f.shape[0] for f in fr) + 2
            row = np.full((h, 8 * 34), len(RGB), dtype=np.int16)
            for i, f in enumerate(fr[:8]):
                row[1:1 + f.shape[0], i * 34 + 1:i * 34 + 1 + f.shape[1]] = np.where(f < 0, len(RGB), f)
            rows.append(row)
        return np.concatenate(rows, 0)
    a, b = column(left), column(right)
    h = max(a.shape[0], b.shape[0])
    pad = lambda m: np.concatenate([m, np.full((h - m.shape[0], m.shape[1]), len(RGB), dtype=np.int16)], 0)  # noqa: E731
    out = np.concatenate([pad(a), np.full((h, 6), C.ci("bg0"), dtype=np.int16), pad(b)], 1)
    return np.repeat(np.repeat(pal[out], 4, 0), 4, 1)


def main():
    if "--digest" in sys.argv:
        print(json.dumps(digest(), sort_keys=True))
        return
    # gameplay/menu screenshots are captured from the running game (tests-e2e/smoke.cjs), not generated: keep them
    pdir = os.path.join(ASSETS, "preview")
    keep = {n: open(os.path.join(pdir, n), "rb").read() for n in (os.listdir(pdir) if os.path.isdir(pdir) else [])
            if n.startswith(SCREENSHOT_PREFIXES)}
    for sub in ("sprites", "backgrounds", "atlas", "preview", "data"):
        shutil.rmtree(os.path.join(ASSETS, sub), ignore_errors=True)
    os.makedirs(pdir, exist_ok=True)
    for n, b in keep.items():
        with open(os.path.join(pdir, n), "wb") as fp:
            fp.write(b)

    game, art, shells, sprites, groups, atlas, atlas_json = build_all()
    for name, frames in sprites.items():
        save(C.strip(frames), os.path.join(ASSETS, "sprites", f"{name}.png"))

    backgrounds = art["backgrounds"]
    assert set(backgrounds) == set(spec.BACKGROUNDS), set(backgrounds) ^ set(spec.BACKGROUNDS)
    for name, (w, h) in spec.BACKGROUNDS.items():
        assert backgrounds[name].shape == (h, w), f"{name}: {backgrounds[name].shape}"
        save(backgrounds[name], os.path.join(ASSETS, "backgrounds", f"{name}.png"))

    save(atlas, os.path.join(ASSETS, "atlas", "nightgrave.png"))
    write_json(os.path.join(ASSETS, "atlas", "nightgrave.json"), atlas_json)
    manifest = {
        "sprites": {n: {"w": f[0].shape[1], "h": f[0].shape[0], "frames": len(f), "group": groups[n]}
                    for n, f in sprites.items()},
        "backgrounds": {n: {"w": w, "h": h} for n, (w, h) in spec.BACKGROUNDS.items()},
        "layout": art["layout"],
    }
    write_json(os.path.join(ASSETS, "atlas", "manifest.json"), manifest)
    write_json(os.path.join(ASSETS, "data", "arena_props.json"), {"props": art["props"], "layout": art["layout"]})
    # gameplay-relevant layout for the sim (portal, hollows, runes, arena rect): read by src/data/arena.ts
    lay = art["layout"]
    write_json(os.path.join(ASSETS, "data", "arena_layout.json"), {
        "arena": lay["arena"], "heroSpawn": lay["heroSpawn"], "calmZone": lay["calmZone"], "portal": lay["portal"],
        "portalClearRadius": lay["portalClearRadius"], "hollows": lay["hollows"], "runes": lay["runes"],
        # ground anchors of solid-looking props (pickups never spawn on them): [x, baseY, radius]
        "propAnchors": [[pr["x"] + pr["w"] // 2, pr["baseY"], max(4, min(20, pr["w"] // 2))] for pr in art["props"]
                        if pr["kind"] in ("landmark", "grave", "tree")]})
    os.makedirs(os.path.join(ASSETS, "data"), exist_ok=True)

    title = read_title().upper()
    pv = lambda n: os.path.join(ASSETS, "preview", n)  # noqa: E731
    os.makedirs(os.path.join(ASSETS, "preview"), exist_ok=True)
    rgb = lambda a, n: Image.fromarray(a).save(pv(n), optimize=False)  # noqa: E731
    rgb(board.style_board(art, game, list(spec.SPRITES), title), "style_board.png")
    rgb(board.stress_board(art, game, title), "stress_board.png")
    ab = AP.arena_board(art, game)
    rgb(ab, "arena_board.png")
    rgb(AP.squint_test(ab), "squint_test.png")
    scene = AP.scene_only(art, game)  # the composed arena without threats, for close-ups
    rgb(np.repeat(np.repeat(scene[0:70, 140:400], 2, 0), 2, 1), "forest_top_closeup.png")
    rgb(np.repeat(np.repeat(scene[176:270, 0:120], 4, 0), 4, 1), "cabin_closeup.png")
    rgb(AP.translucency_demo(art, game), "translucency_demo.png")
    save(AP.variation_board(art), pv("variation_board.png"))
    save(AP.animation_strips(art), pv("animation_strips.png"))
    rgb(boss_board(art, game), "boss_board.png")
    rgb(heroes_compare(game), "heroes_compare.png")
    rgb(shell.board(shells, title), "shell_parts.png")
    write_web_manifest(read_title())
    import gen_font  # noqa: E402  pixel-exact bitmap font for the game's text
    gen_font.main()
    og_image(art, game, read_title().upper())
    for n in art["notes"]:
        print("note:", n)
    print(f"generated {len(sprites)} sprites ({len(art['sprites'])} arena), {len(art['props'])} placed props, "
          f"{len(backgrounds)} backgrounds, atlas {atlas.shape[1]}x{atlas.shape[0]}")


if __name__ == "__main__":
    main()
