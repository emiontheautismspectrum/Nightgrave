"""The Mage skin (stage HERO ART; docs/HERO_ART_SPEC.md): a tall, slim sorceress, 16 x 24, three facings.

A look only: no rules, no sim data. Read at this size by shape: a very tall pointed wide-brim hat (bent tip), long wavy
silver hair, a narrow waist between hanging bell sleeves, a long skirt that flares at a trimmed hem, and a staff with an
amber orb in her RIGHT hand. Side faces right (the game mirrors it); front and back are drawn, never mirrored.
Light from the top-left in every view.

Built from parts (tools/nglib/layers.py): every part is hand-drawn ASCII on its own layer; an animation moves whole
parts (breath, lean), shifts rows (hat tip, hair, cuffs, hem) or swaps a part (raised arm, fallen hat, the collapsed
gown). Whole-pixel moves only; dissolves use the bayer helper of canvas.py.

Colours: gown stone_dark with stone lit folds and fog shade, cream `bone` trim, silver hair = bone lights, `moon` mids
and stone shade (moon and dry are the decor-only accents, together <= 10%), face and hands bone, staff grey wood
(stone) with dry knots. The only warm spots: the orb and the chest rune (plus the ground rune of the cast).
"""
import math

from . import canvas as C
from . import layers as L

W, H = 16, 24
OUTLINE = "bg0"  # like the other heroes: the silhouette cuts cleanly out of the floor

LEG = {"K": "bg0", "k": "bg1", "F": "fog", "D": "stone_dark", "S": "stone", "M": "moon", "B": "bone",
       "A": "amber", "G": "gold", "E": "ember", "r": "dry"}

SIDE, FRONT, BACK = "side", "front", "back"


def art(rows, y):
    """A full-canvas layer holding `rows` (each 16 wide) from row y down."""
    a = C.new(W, H)
    assert all(len(r) == W for r in rows), [r for r in rows if len(r) != W]
    C.paste(a, C.from_ascii(rows, LEG), 0, y)
    return a


# ---------------------------------------------------------------- hat (rows 1-6; the brim is at most 14 px)

HAT = {
    SIDE: [
        "...SS...........",
        ".....SSD........",
        "......SSDD......",
        "......SSBDD.....",
        ".....BBBBBB.....",
        "..BBSSSSSDDDDBB.",
    ],
    FRONT: [
        "..........SD....",
        "........SSD.....",
        ".......SSDD.....",
        "......SSBBDD....",
        ".....BBBBBB.....",
        ".BBSSSSSDDDDDBB.",
    ],
    BACK: [
        "....SD..........",
        ".....SSD........",
        ".....SSSDD......",
        "......SSSDDD....",
        ".....BBBBBB.....",
        ".BBSSSSSDDDDDBB.",
    ],
}

# ---------------------------------------------------------------- face (rows 7-10)

FACE = {
    SIDE: [
        ".........BB.....",
        ".........BKB....",
        ".........BB.....",
        "........BB......",
    ],
    FRONT: [
        "......BBBB......",
        "......KBBK......",
        "......BBBB......",
        ".......BB.......",
    ],
}

# ---------------------------------------------------------------- hair (rows 7-15), long and wavy

HAIR = {
    SIDE: [
        "......MBS.......",
        ".....BMBSS......",
        "....BMBBSM......",
        "....MBMBS.......",
        "...BMSBBS.......",
        "...BBMBM........",
        "..BMBBS.........",
        "..MBBM..........",
        "...MM...........",
    ],
    FRONT: [
        "....BS....SB....",
        "...BBS....SBM...",
        "...MBS....SBB...",
        "...BBM....MBM...",
        "...MB......BB...",
        "...BM......MB...",
        "...MB......BM...",
        "....B......M....",
    ],
    BACK: [
        ".....BMBBMS.....",
        "....BBMBBMBS....",
        "....BBBMBBMS....",
        ".....BBMBBS.....",
        "....BBMBBMBS....",
        "....BMBBMBBS....",
        ".....MBBMBS.....",
        ".....B.MB.S.....",
    ],
}

# ---------------------------------------------------------------- bodice (rows 10-13): the narrow waist

TORSO = {
    SIDE: [
        "........DB......",
        "........SDAB....",
        "........SDAD....",
        "........BB......",
    ],
    FRONT: [
        "......BSSB......",
        ".....SSAADF.....",
        "......SDAF......",
        "......BBBB......",
    ],
    BACK: [
        "......DDDD......",
        ".....SSDDDF.....",
        "......SDDF......",
        "......BBBB......",
    ],
}

# ---------------------------------------------------------------- skirt (rows 14-22): hips, then the flare

SKIRT = {
    SIDE: [
        ".......SDDD.....",
        "......SSDDB.....",
        "......SDDDB.....",
        "......SDDDBF....",
        ".....SSDDDBF....",
        "....SSDFDDBBF...",
        "...SSDDFDDDBF...",
        "..SSDDFDDDBDBF..",
        "..BBBBBBBBBBBB..",
    ],
    FRONT: [
        ".....SSBDDF.....",
        ".....SSBDDF.....",
        "....SSDBSDDF....",
        "....SDDBSDDF....",
        "....SDDBSDDF....",
        "...SSDSBSSDDF...",
        "...SDDBBBSDDF...",
        "..SBDBSBBSBDBF..",
        "..BBBBBBBBBBBB..",
    ],
    BACK: [
        ".....SSDDDF.....",
        ".....SSDDDF.....",
        "....SSDFFDDF....",
        "....SSDFFDDF....",
        "....SDDFFDSF....",
        "...SSDSFFSDDF...",
        "...SBDSBBSDBF...",
        "..SBBSDBBDSBDF..",
        "..BBBBBBBBBBBB..",
    ],
}

# ---------------------------------------------------------------- arms: wide bell sleeves (rows 11-16)

# `hold`: the right arm on the staff (front: viewer's left, back: viewer's right, side: reaching forward).
HOLD = {
    SIDE: [
        "........SS......",
        ".........SSSB...",
        "..........SSS...",
        "...........SS...",
        "..........SSB...",
    ],
    FRONT: [
        "....SS..........",
        "...SS...........",
        "..BSS...........",
        "...SSD..........",
        "...SSB..........",
    ],
    BACK: [
        "..........SD....",
        "...........SD...",
        "...........SSB..",
        "..........SSD...",
        "..........BSD...",
    ],
}
# the staff arm raised high (the wind-up of the cast): rows 7-12
RAISE = {
    SIDE: [
        "............BB..",
        "...........SSB..",
        "..........SSD...",
        ".........SSD....",
        "........SB......",
        "........B.......",
    ],
    FRONT: [
        "..BB............",
        "..BSS...........",
        "...SSS..........",
        "....SSD.........",
        "...BBSS.........",
        "...B............",
    ],
    BACK: [
        "............BB..",
        "...........SSB..",
        "..........SSD...",
        ".........SSD....",
        ".........SDBB...",
        "............B...",
    ],
}
# the free left arm, front and back views (the side view hides it behind the body): rows 11-16
HANG = {
    FRONT: [
        "..........DS....",
        "...........SD...",
        "...........SSD..",
        "...........SSDD.",
        "............SBB.",
        "...........B....",
    ],
    BACK: [
        "....SD..........",
        "...SD...........",
        "..SSD...........",
        ".SSSD...........",
        ".BBS............",
        "...B............",
    ],
}
# ... and flung out with the strike: rows 11-15
FLING = {
    FRONT: [
        "..........DF....",
        "...........DDF..",
        "............DBB.",
        "...........BBF..",
        "............B...",
    ],
    BACK: [
        "....SS..........",
        "..SSD...........",
        ".BBD............",
        "..SBB...........",
        "...B............",
    ],
}

# ---------------------------------------------------------------- the staff

STAFF_X = {SIDE: 13, FRONT: 2, BACK: 13}
ORB_LEFT = {SIDE: 12, FRONT: 1, BACK: 12}  # the 2 x 2 orb
# where the one glow pixel sits, round the orb (dx, dy from its top-left): it walks with the glint
GLOW = ((0, -1), (2, 0), (1, -1), (2, 1))


def staff(view, top=9, foot=22, lean=0, glint=0, flare=False, dim=False):
    """Grey gnarled wood with dry knots; the orb's top row is `top`, the wood ends at `foot`; `lean` moves the top."""
    a = C.new(W, H)
    x = STAFF_X[view]
    ox = ORB_LEFT[view] + lean
    y0 = top + 2
    for y in range(max(0, y0), foot + 1):
        dx = int(round(lean * (foot - y) / max(1, foot - y0)))
        C.put(a, x + dx, y, "dry" if (y - y0) in (1, 6) else "stone")
    prong = 1 if view != BACK else -1
    C.put(a, x + prong + lean, y0 - 1, "dry")  # the gnarled prong that cradles the orb
    core = "ember" if dim else "amber"
    for dy in (0, 1):
        for dx in (0, 1):
            C.put(a, ox + dx, top + dy, core)
    if not dim:
        C.put(a, ox + (glint % 2), top + (glint // 2) % 2, "gold")
        gx, gy = GLOW[glint % 4]
        C.put(a, ox + gx, top + gy, "amber")
    if flare:
        for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
            C.put(a, ox + dx, top + dy, "gold")
        for dx, dy in ((0, -1), (2, -1)):
            C.put(a, ox + dx, top + dy, "amber")
    return a


# ---------------------------------------------------------------- the figure

def offsets(spec_):
    """Per-row dx from {row: dx}."""
    out = [0] * H
    for y, dx in spec_.items():
        if 0 <= y < H:
            out[y] = dx
    return out


def rows(a, spec_):
    return L.shift_rows(a, offsets(spec_))


def finish(a):
    """Outline a figure. Its fill keeps 1 px off the canvas edge (a swung cuff or brim end is trimmed there), so the
    outline closes on every side."""
    a = a.copy()
    a[0, :] = a[-1, :] = a[:, 0] = a[:, -1] = C.T
    return C.outline(a, color=OUTLINE)


def stack(parts):
    """[(layer, dx, dy)] composed back to front, outlined."""
    a = C.new(W, H)
    for layer, dx, dy in parts:
        if layer is None:
            continue
        C.paste(a, layer, dx, dy)
    return finish(a)


def figure(view, bob=0, lean=0, tip=0, hair=0.0, amp=1.0, stream=0, hem=0.0, hem_amp=1.0, train=0, flare=0, cuff=0,
           arm="hold", free="hang", staff_top=9, staff_foot=22, staff_lean=0, glint=0, orb_flare=False, lift=()):
    """One standing pose, not yet outlined, as parts. bob / lean move the upper body; tip shifts the hat's point;
    hair / hem are wave phases; stream drags the lower hair back (side view); train drags the hem back; flare widens
    the hem; cuff shifts the sleeve ends; lift: hem columns pulled up one row (the glide)."""
    hat = rows(art(HAT[view], 1), {1: tip, 2: tip // 2 if tip > 1 else tip})
    hair_dx = L.sway(H, 8, 15, amp, 6.0, hair)
    if stream:
        hair_dx = [d - (stream if y >= 13 else (stream + 1) // 2 if y >= 10 else 0) for y, d in enumerate(hair_dx)]
    locks = L.shift_rows(art(HAIR[view], 7), hair_dx)
    if view == SIDE:
        for y in range(7, 10):
            C.put(locks, 8, y, "stone")

    skirt = art(SKIRT[view], 14)
    wave = L.sway(H, 17, 22, hem_amp, 7.0, hem)
    if train:
        wave = [d - (train if y >= 21 else (train + 1) // 2 if y >= 19 else 0) for y, d in enumerate(wave)]
    skirt = L.shift_rows(skirt, wave)
    if flare:
        for y in range(19, 23):
            xs = [x for x in range(W) if skirt[y, x] != C.T]
            if xs:
                edge = "bone" if y == 22 else "stone"
                for k in range(1, flare + 1):
                    C.put(skirt, xs[0] - k, y, edge)
                    C.put(skirt, xs[-1] + k, y, "bone" if y == 22 else "fog")
    for x in lift:  # a fold of the hem rides up: the robe glides, no feet
        if skirt[22, x] != C.T:
            skirt[21, x] = skirt[22, x]
            skirt[22, x] = C.T

    torso = art(TORSO[view], 10)
    cuffs = {14: cuff, 15: cuff, 16: cuff}
    if arm == "raise":
        hold = art(RAISE[view], 7)
    else:
        hold = rows(art(HOLD[view], 11), cuffs)
    stick = staff(view, staff_top, staff_foot, staff_lean, glint, orb_flare)

    ux, uy = lean, bob
    out = []
    if view == SIDE:
        out += [(locks, ux, uy), (skirt, 0, 0), (torso, ux, uy), (art(FACE[SIDE], 7), ux, uy), (hat, ux, uy),
                (stick, 0, 0), (hold, ux, uy)]
    else:
        loose = art(FLING[view], 11) if free == "fling" else rows(art(HANG[view], 11), {14: -cuff, 15: -cuff, 16: -cuff})
        if view == FRONT:
            out += [(skirt, 0, 0), (torso, ux, uy), (locks, ux, uy), (art(FACE[FRONT], 7), ux, uy), (hat, ux, uy),
                    (loose, ux, uy), (stick, 0, 0), (hold, ux, uy)]
        else:
            out += [(skirt, 0, 0), (torso, ux, uy), (loose, ux, uy), (stick, 0, 0), (hold, ux, uy), (locks, ux, uy),
                    (hat, ux, uy)]
    return out


def pose(view, **kw):
    return stack(figure(view, **kw))


# ---------------------------------------------------------------- idle (6): breath, hem and hat-tip sway, orb glint

def idle(view):
    breath = (0, 0, 1, 1, 1, 0)
    tips = (0, 0, 0, 1, 1, 1)
    cuffs = (0, 0, 1, 1, 0, -1)
    out = []
    for i in range(6):
        th = i / 6 * 2 * math.pi
        out.append(pose(view, bob=breath[i], tip=tips[i], hair=th, hem=th + 1.6, cuff=cuffs[i],
                        glint=(0, 1, 1, 2, 3, 3)[i], staff_top=9 + breath[i]))
    return out


# ---------------------------------------------------------------- run (8): a gliding step, robe flutter, hair streaming

def run(view):
    bob = (0, 0, 1, 1, 0, 0, 1, 1)
    out = []
    for i in range(8):
        th = i / 8 * 2 * math.pi
        cuff = (0, 1, 1, 0, 0, -1, -1, 0)[i]
        if view == SIDE:
            front_fold = ((12, 13), (11,), (), (9, 10), (7,), (5, 6), (), (3, 4))[i]
            out.append(pose(view, bob=bob[i], lean=1, tip=-1 if i % 4 in (1, 2) else 0, hair=-th, stream=1 + (i % 4 > 1),
                            hem=-th, hem_amp=1.0, train=1, cuff=-1 if i % 4 < 2 else -2, lift=front_fold,
                            staff_top=9 + bob[i], staff_lean=0 if i % 4 < 2 else -1, glint=i // 2))
        else:
            fold = ((3, 4), (4,), (), (10, 11), (11, 12), (11,), (), (4, 5))[i]
            sway_x = (0, 1, 1, 0, 0, -1, -1, 0)[i]
            out.append(pose(view, bob=bob[i], tip=sway_x, hair=-th, amp=1.0, hem=-th, hem_amp=1.2, cuff=cuff, lift=fold,
                            staff_top=9 + bob[i], glint=i // 2))
    return out


# ---------------------------------------------------------------- cast (4): raise, strike the ground, rune, recover

def rune(a, view, stage):
    """The amber rune at the staff's foot (drawn over the outline: it is light on the ground)."""
    x = STAFF_X[view]
    put = lambda dx, dy, col: C.put(a, max(0, min(W - 1, x + dx)), 22 + dy, col)  # noqa: E731
    if stage == 1:
        for dx, dy, col in ((0, 0, "gold"), (-1, 0, "gold"), (1, 0, "gold"), (0, -1, "amber"), (-2, -1, "amber"),
                            (2, -1, "amber"), (-2, 1, "ember"), (2, 1, "ember")):
            put(dx, dy, col)
    elif stage == 2:
        for dx, dy, col in ((-3, 0, "amber"), (-2, -2, "amber"), (0, -3, "gold"), (2, -2, "amber"), (2, 0, "amber"),
                            (-1, 1, "amber"), (1, 1, "amber"), (0, 0, "gold"), (-4, 1, "ember"), (-1, -1, "ember")):
            put(dx, dy, col)
    elif stage == 3:
        for dx, dy in ((-3, -1), (2, -2), (-1, 1), (1, 1), (-4, 0)):
            put(dx, dy, "ember")
    return a


def cast(view):
    side = view == SIDE
    wind = pose(view, lean=-1 if side else 0, bob=0, tip=-1 if side else 0, hair=4.2, hem=0.6, cuff=-1, arm="raise",
                staff_top=2, staff_foot=18, glint=2)
    strike = pose(view, lean=1 if side else 0, bob=1, tip=2 if side else 1, hair=1.2, amp=1.6, stream=1 if side else 0,
                  hem=2.4, flare=1, cuff=1, free="fling", staff_top=11, glint=0, orb_flare=True)
    burst = pose(view, lean=1 if side else 0, bob=1, tip=1, hair=2.6, amp=1.6, hem=3.8, flare=1, cuff=1, free="fling",
                 staff_top=11, glint=1, orb_flare=True)
    settle = pose(view, bob=0, tip=0 if side else -1, hair=5.0, hem=5.2, cuff=0, staff_top=9, glint=3)
    return [wind, rune(strike, view, 1), rune(burst, view, 2), rune(settle, view, 3)]


# ---------------------------------------------------------------- blink (3): motes, a thin streak, re-form

def _motes(a, pts):
    for x, y, col in pts:
        if 0 <= x < W and 0 <= y < H and a[y, x] == C.T:
            C.put(a, x, y, col)
    return a


def _dissolve(a, split, upper, lower, ox):
    """Ordered dithering, thinner below row `split` (the body comes apart from the hem upwards)."""
    top = C.dither_out(a, upper, ox=ox, oy=0)
    low = C.dither_out(a, lower, ox=ox, oy=1)
    top[split:] = low[split:]
    return top


STREAK = [  # side view, moving right: pointed tail on the left, the amber heart at the head
    "...........BB...",
    ".....MSSSBBBGB..",
    ".SSBBBBBBBBBAAB.",
    "...FDDDSSSBBB...",
    ".......FDD......",
]
STREAK_V = [  # front view (moving down): a needle of light, the head at the bottom; the back view flips it
    ".......S........",
    ".......S........",
    ".......S........",
    ".......M........",
    ".......M........",
    ".......B........",
    ".......BF.......",
    "......SBF.......",
    "......BBD.......",
    "......BBD.......",
    "......BBD.......",
    "......BABD......",
    "......BGBD......",
    ".......BB.......",
]


def streak(view):
    if view == SIDE:
        a = art(STREAK, 11)
    elif view == FRONT:
        a = art(STREAK_V, 7)
    else:
        a = art(STREAK_V[::-1], 7)
    a = C.outline(a, color=OUTLINE)
    trail = {SIDE: ((0, 10, "amber"), (2, 17, "stone"), (6, 9, "bone")),
             FRONT: ((5, 3, "amber"), (10, 5, "bone"), (9, 1, "stone")),
             BACK: ((5, 22, "amber"), (10, 21, "bone"), (9, 23, "stone"))}[view]
    return _motes(a, trail)


def blink(view):
    side = view == SIDE
    gone = pose(view, lean=1 if side else 0, hair=2.0, stream=1 if side else 0, hem=1.0, train=1 if side else 0,
                cuff=-1, glint=0)
    gone = _dissolve(gone, 13, 0.82, 0.4, ox=0)
    back = pose(view, hair=4.0, hem=4.0, cuff=1, glint=1)
    back = _dissolve(back, 13, 0.86, 0.66, ox=2)
    if side:
        out_pts = ((1, 4, "bone"), (0, 13, "amber"), (1, 18, "bone"), (3, 2, "amber"), (0, 8, "stone"),
                   (1, 21, "stone"), (5, 0, "stone"))
        in_pts = ((15, 4, "amber"), (1, 7, "bone"), (15, 17, "bone"), (0, 19, "amber"), (13, 1, "bone"),
                  (3, 1, "stone"))
    else:
        sgn = 0 if view == FRONT else 1  # motes trail behind the movement: above (moving down) or below
        out_pts = ((2, 1 + sgn * 21, "bone"), (12, 0 + sgn * 22, "amber"), (0, 4 + sgn * 17, "bone"),
                   (15, 3 + sgn * 18, "stone"), (5, 0 + sgn * 23, "stone"), (15, 11, "amber"))
        in_pts = ((0, 5, "amber"), (15, 7, "bone"), (0, 16, "bone"), (15, 18, "amber"), (3, 1, "bone"),
                  (13, 2, "stone"))
    return [_motes(gone, out_pts), streak(view), _motes(back, in_pts)]


# ---------------------------------------------------------------- death (8, side): the gown collapses, the hat falls

HAT_TILT = [  # the hat coming off, point thrown back
    "................",
    ".SS.............",
    "..SSD...........",
    "...SSSBB........",
    "...BBBSDDBB.....",
    "..BSSSSDBB......",
]
HAT_FALL = [  # tumbling: brim almost on edge
    "......BB........",
    ".SSSS.SB........",
    "..SSSSBD........",
    "....SSBDD.......",
    ".......SDB......",
    "........SBB.....",
]
HAT_DOWN = [  # come to rest on the floor, point folded over
    "....SS..........",
    "...SSDD.........",
    "...SSSDD........",
    "...BBBBBB.......",
    "BBSSSSDDDDBB....",
]
HEAP = [
    [  # d3: she is on her knees, the skirt pooling (rows 15-22)
        "................",
        ".........DB.....",
        ".......SSDDB....",
        "......SSDDAB....",
        ".....SSDDDBB....",
        "....SSDFDDDDBF..",
        "..SSSDDFDDDDDBF.",
        ".BBBBBBBBBBBBBB.",
    ],
    [  # d4: the body gives way (rows 17-22)
        "................",
        "......SSSDB.....",
        "....SSDDDDDB....",
        "...SSDFDDFDDBF..",
        "..SSDDDFFDDDDBF.",
        ".BBBBBBBBBBBBBB.",
    ],
    [  # d5: an empty gown (rows 19-22)
        "......SSD.......",
        "....SSDDDDSB....",
        "..SSDFDDDFDDBF..",
        ".BBBBBBBBBBBBBB.",
    ],
]


def fallen_staff(a, x0, y0, x1, y1):
    """A dropped staff as a line from its foot (x0, y0) to the orb end (x1, y1)."""
    C.line(a, x0, y0, x1, y1, "stone")
    C.put(a, (x0 + x1) // 2, (y0 + y1) // 2, "dry")
    return a


def orb(a, x, y, hot=True):
    for dx in (0, 1):
        for dy in (0, 1):
            C.put(a, x + dx, y + dy, "amber" if hot else "ember")
    if hot:
        C.put(a, x, y, "gold")
    return a


def death():
    face = art(FACE[SIDE], 7)
    # 0: the blow: thrown back, hair whipping forward, the hat jolted off her head, the rune flares
    f0 = figure(SIDE, lean=-1, bob=0, tip=1, hair=0.6, amp=2.0, hem=2.0, flare=1, cuff=1, glint=0, orb_flare=True)
    f0 = [(layer, dx - 1 if i == 4 else dx, dy) for i, (layer, dx, dy) in enumerate(f0)]  # part 4 = the hat
    d0 = stack(f0)
    C.put(d0, 9, 12, "gold")
    C.put(d0, 10, 11, "gold")

    # 1: knees buckle; the staff tips forward out of her grip
    body = figure(SIDE, lean=-1, bob=2, tip=0, hair=3.4, amp=1.5, hem=3.0, flare=1, cuff=-1, staff_top=10, staff_lean=1,
                  glint=1)
    d1 = stack([p for i, p in enumerate(body) if i != 4] + [(art(HAT[SIDE], 1), -2, 1)])

    # 2: she sinks; the hat stays behind in the air
    body = figure(SIDE, lean=0, bob=5, hair=4.6, amp=1.5, stream=1, hem=4.0, flare=2, cuff=-1, staff_top=12,
                  staff_lean=1, glint=2)
    d2 = stack([p for i, p in enumerate(body) if i != 4] + [(art(HAT_TILT, 3), -1, 0)])

    # 3: on her knees, head bowed; the hat tumbles behind, the staff falls
    a = C.new(W, H)
    C.paste(a, art(HAT_FALL, 6), -1, 0)
    C.paste(a, rows(art(HAIR[SIDE][:7], 12), {17: -1, 18: -1}), 0, 0)
    C.paste(a, art(HEAP[0], 15), 0, 0)
    C.paste(a, face, 1, 6)
    fallen_staff(a, 12, 22, 14, 12)
    orb(a, 13, 10)
    d3 = finish(a)

    # 4: the body gives way, silver hair spread over the gown
    a = C.new(W, H)
    C.paste(a, art(HEAP[1], 17), 0, 0)
    C.paste(a, art([
        ".....BBBM.......",
        "...BBMBBBBM.....",
        "..BBSBMBS.......",
        "..MB............",
    ], 17), 1, 0)
    C.paste(a, face, 2, 9)
    C.paste(a, art(HAT_TILT, 11), -1, 0)
    fallen_staff(a, 9, 22, 14, 17)
    orb(a, 13, 15)
    d4 = _motes(finish(a), ((12, 12, "amber"), (5, 8, "ember")))

    # 5: an empty gown; the hat has landed on it, the staff lies flat
    a = C.new(W, H)
    C.paste(a, art(HEAP[2], 19), 0, 0)
    C.paste(a, art(["..BBBMB.........", ".BMBS..BB......."], 20), 2, 0)
    C.paste(a, art(HAT_DOWN, 15), 1, 0)
    fallen_staff(a, 8, 22, 13, 21)
    orb(a, 13, 20)
    d5 = _motes(finish(a), ((11, 15, "amber"), (13, 11, "gold"), (7, 12, "amber"), (3, 9, "ember")))

    # 6: the gown sinks away into motes
    a = C.new(W, H)
    C.paste(a, C.dither_out(art(HEAP[2], 19), 0.7, ox=1), 0, 0)
    C.paste(a, art(["..BBM...........", ".BM.....B......."], 20), 2, 0)
    C.paste(a, art(HAT_DOWN, 17), 1, 0)
    fallen_staff(a, 9, 22, 13, 22)
    orb(a, 13, 21)
    d6 = _motes(finish(a), ((11, 12, "amber"), (13, 7, "ember"), (7, 9, "gold"), (3, 5, "amber"),
                                              (9, 15, "amber"), (5, 13, "ember")))

    # 7: what is left (held on screen): the hat, the hem's trim, the dimmed staff; the last motes high up
    a = C.new(W, H)
    C.paste(a, C.dither_out(art(HEAP[2], 19), 0.3, ox=2, oy=1), 0, 0)
    C.paste(a, art([".BBBB.B.BB.BBB.."], 22), 0, 0)
    C.paste(a, art(HAT_DOWN, 18), 0, 0)
    fallen_staff(a, 9, 22, 13, 22)
    orb(a, 13, 21, hot=False)
    d7 = _motes(finish(a), ((11, 8, "ember"), (13, 3, "amber"), (7, 4, "amber"), (3, 1, "ember"),
                                              (10, 12, "amber"), (5, 10, "ember")))
    return [d0, d1, d2, d3, d4, d5, d6, d7]


# ---------------------------------------------------------------- extras: the ward she leaves, the blink motes

WARD_RUNE = [  # her sign: an open diamond on a forked stem
    "...A...",
    "..A.A..",
    ".A...A.",
    "..A.A..",
    "A..A..A",
    ".A.A.A.",
    "..AAA..",
]


def ward():
    """A thin dithered amber ring with a small rune, pulsing slowly: a mark on the ground, clearly not a hazard."""
    out = []
    xx, yy = C.grid(24, 24)
    d = ((xx - 12) ** 2 + (yy - 12) ** 2) ** 0.5
    ring = (d > 10.0) & (d <= 11.0)
    for i, (cover, ring_col, rune_col, core) in enumerate((
            (0.5, "ember", "ember", "amber"), (0.7, "amber", "ember", "amber"),
            (0.9, "amber", "amber", "gold"), (0.7, "amber", "ember", "gold"))):
        a = C.new(24, 24)
        a[ring & C.bayer_mask(24, 24, cover, ox=i, oy=0)] = C.ci(ring_col)
        for y, row in enumerate(WARD_RUNE):
            for x, ch in enumerate(row):
                if ch == "A":
                    C.put(a, 9 + x, 9 + y, rune_col)
        C.put(a, 12, 11, core)
        C.put(a, 12, 12, core)
        for k, (x, y) in enumerate(((12, 3), (20, 12), (12, 20), (3, 12))):  # four ticks, one lit at a time
            C.put(a, x, y, "gold" if k == i else "ember")
        out.append(a)
    return out


def blink_flash():
    """Motes where she left / arrives: a dense flash, a widening ring, then a few sparks rising."""
    f0 = C.new(16, 16)
    for x, y, col in ((7, 7, "gold"), (8, 7, "gold"), (7, 8, "gold"), (8, 8, "amber"), (6, 7, "amber"),
                      (9, 8, "amber"), (7, 6, "amber"), (8, 9, "amber"), (5, 9, "bone"), (10, 6, "bone"),
                      (6, 5, "bone"), (9, 10, "bone"), (7, 4, "stone"), (8, 11, "stone"), (4, 7, "stone"),
                      (11, 8, "stone")):
        C.put(f0, x, y, col)
    f1 = C.new(16, 16)
    cols = ("bone", "amber", "stone", "gold", "bone", "ember")
    for k in range(12):
        ang = k / 12 * 2 * math.pi + 0.2
        r = 5.2 if k % 2 == 0 else 4.0
        C.put(f1, int(8 + math.cos(ang) * r), int(8 + math.sin(ang) * r), cols[k % 6])
    C.put(f1, 7, 8, "amber")
    C.put(f1, 8, 7, "bone")
    f2 = C.new(16, 16)
    for x, y, col in ((2, 7, "ember"), (13, 5, "amber"), (5, 2, "stone"), (10, 1, "amber"), (3, 12, "stone"),
                      (12, 11, "ember"), (8, 3, "bone"), (7, 13, "stone")):
        C.put(f2, x, y, col)
    return [f0, f1, f2]


def _by_view(fn):
    return {v: (lambda v=v: fn(v)) for v in (SIDE, FRONT, BACK)}


SUFFIX = {SIDE: "", FRONT: "_dn", BACK: "_up"}
SPRITES = {f"mage_{name}{SUFFIX[v]}": build
           for name, fn in (("idle", idle), ("run", run), ("cast", cast), ("blink", blink))
           for v, build in _by_view(fn).items()}
SPRITES["mage_death"] = death
SPRITES["mage_ward"] = ward
SPRITES["mage_blink_flash"] = blink_flash
