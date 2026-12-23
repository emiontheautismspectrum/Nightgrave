"""The Monk (skin `monk`, a look only: docs/HERO_ART_SPEC.md). 20 x 20, side (facing right), front and back.

A lean, calm monk of fog and wind. He stands upright: a bald head, a pale worn blindfold with a warm light burning under
it, a bare chest and right shoulder, a loose ash-gray robe draped over the LEFT shoulder and tied with a sash; its torn hem
hangs to the shins and fades into mist. The prayer beads hang in his RIGHT hand, whose arm is bare with a bandaged forearm
(the near one in the side view, left in the front view, right in the back view): the arm that thrusts the open palm in the
parry. The LEFT hand is held upright before the chest. The wind blows to the right in the front and the back view and from
the front in the side view: the two thin ends of the blindfold and the shreds of the hem always drift that way.

Gray: the palette has no neutral gray between `stone` and `bone`, and `moon` is blue and capped at 10%. The skirt is
pleated: narrow folds of bone, moon and stone side by side, which mix to ash from afar; the cloth over the shoulder is one
pale fold on stone. Skin is plain bone without folds; the dark sash parts it from the skirt.

He is built from layers of 20 columns: far arm, feet, robe, torso, head, near arm. The dark outline goes on the body only;
cloth ends, hem shreds and mist are air: they have none.
"""
import math

import numpy as np

from . import canvas as C
from . import layers as L

W, H = 20, 20
FEET = 18  # the row of the sandals; their outline is row 19, the feet line
LEG = {"B": "bone", "M": "moon", "S": "stone", "D": "stone_dark", "A": "amber", "G": "gold"}
TURN = 2 * math.pi

# ---------------------------------------------------------------- the parts of each view: (first row, rows)

HEAD = {
    "side": (1, ["........BBBB........",
                 ".......BBBBBB.......",
                 ".......BBBBBM.......",
                 "......BSMSBMS.......",
                 ".......BSAGGA.......",
                 "........BBBB........"]),
    "front": (1, ["........BBBB........",
                  ".......BBBBBB.......",
                  ".......BBBBBM.......",
                  ".......SMSBMSB......",
                  ".......GASSAG.......",
                  "........BBBM........"]),
    "back": (1, ["........BBBB........",
                 ".......BBBBBB.......",
                 ".......BBBBBM.......",
                 ".......SSMSSBB......",
                 ".......BMSSBA.......",
                 "........BSBM........"]),
}
TORSO = {
    "side": (7, [".......SBMBBM.......",
                 "......BSBBBBMS......",
                 "......BSBBBBBS......",
                 "......MSBBBBSS......",
                 ".......BSBBBS......."]),
    "front": (7, [".....BBBBBMSBS......",
                  ".....BBBBMSBBSS.....",
                  ".....BBBMSBBSSD.....",
                  "......BMSBBSSS......",
                  ".......SBBSSD......."]),
    "back": (7, ["......SBBMSBBBB.....",
                 ".....SSSBBMSBBB.....",
                 ".....DSSSBBMSBB.....",
                 "......SBBBBBMSB.....",
                 ".......SSBBBBM......"]),
}
# the robe from the dark sash (row 12, its knot and one hanging end pale) to the hem (row 17): pale folds, narrow shades
ROBE = {
    "side": [".......DDDDBB.......",
             "......BMSBBSBS......",
             "......BMSBBSBBS.....",
             ".....BBMSBBSSBB.....",
             ".....BBMSBBSSBBD....",
             "....BBM.SBBS.BBSD..."],
    "front": [".......DDBBDD.......",
              "......BMSBBSBS......",
              "......BMSBBSBBS.....",
              ".....BBMSBBSBBSS....",
              ".....BBMSBBSSBBSD...",
              "....BBM.SBBS.BBBSD.."],
    "back": [".......DDDDDD.......",
             "......BMSBBBSB......",
             "......BMSBBBSBS.....",
             ".....BBMSBBBSBBS....",
             ".....BBMSBBBSSBBSD..",
             "....BBMSB.BBB.SBBS.."],
}
STAND = {"side": [(7, 0), (11, 0)], "front": [(6, 0), (11, 0)], "back": [(6, 0), (11, 0)]}  # the sandals: (first column, rows off the ground)
GLOW = ("amber", "gold")


def _part(spec, dx=0, dy=0):
    """A part as a full canvas, moved by whole pixels."""
    a = C.new(W, H)
    y0, rows = spec
    C.paste(a, C.from_ascii(rows, LEG), dx, y0 + dy)
    return a


def _air(a, pts, free=False):
    """Light and mist over the finished sprite: {colour: [(x, y), ...]}. They never cover the body, only the air and (unless
    free) the outline."""
    for col, at in pts.items():
        for x, y in at:
            if 0 <= x < W and 0 <= y < H and (a[y, x] == C.T or (a[y, x] == C.ci("bg0") and not free)):
                C.put(a, x, y, col)
    return a


def _robe(view, phase, wind=0.0, amp=0.6, sink=0, flare=0):
    """The skirt of the robe. wind: how far the hem is blown (px, + = right); amp: the wave that runs down the cloth;
    flare: how far the hem opens on either side; sink: this many rows lower (the hem goes into the ground)."""
    a = _part((12, ROBE[view]))
    out = C.new(W, H)
    for k in range(6):
        f = k / 5
        dx = int(math.floor(wind * f * f + amp * f * math.sin(phase - 0.8 * k) + 0.5))
        open_ = int(flare * f + 0.5)
        y = 12 + k + sink
        if y > FEET:
            continue
        for x in range(W):
            t = a[12 + k, x]
            if t != C.T:
                C.put(out, x + dx + (open_ if x >= 10 else -open_), y, t)
        for x in range(10 - open_, 10 + open_):
            C.put(out, x + dx, y, "stone" if (x + k) % 3 else "stone_dark")
    return out


def _limb(a, shoulder, elbow, hand, palm=None):
    """A bare arm: skin to the elbow, the bandaged forearm (every second step a band), the hand (palm: its pixels)."""
    L.thick_line(a, *shoulder, *elbow, C.ci("bone"))
    b = C.new(W, H)
    L.thick_line(b, *elbow, *hand, C.ci("bone"))
    for y, x in np.argwhere(b != C.T):
        C.put(a, x, y, "stone" if (x + y) % 3 == 0 else "bone")
    x, y = hand
    for px, py in ((0, 0), (1, 0)) if palm is None else palm:
        C.put(a, x + px, y + py, "bone")
    return a


def _beads(a, x, y, swing=0):
    """The loop of prayer beads under the hand: four beads round a dark gap; the lowest swings."""
    for px, py in ((x, y), (x - 1, y + 1), (x + 1, y + 1), (x + swing, y + 2)):
        C.put(a, px, py, "bone")
    C.put(a, x, y + 1, "bg0")
    return a


def _strand(a, x, y, swing=0):
    """The beads slid down to the wrist of the raised arm: seen from the edge, three beads under each other."""
    for k in range(3):
        C.put(a, x + (swing if k == 2 else 0), y + k, "bone" if k % 2 == 0 else "stone")
    return a


def _over(a, part):
    """Paste a limb that crosses the body: where it would melt into skin or pale cloth, a dark edge parts them."""
    m = part != C.T
    near = np.zeros_like(m)
    near[:, 1:] |= m[:, :-1]
    near[:, :-1] |= m[:, 1:]
    near[1:] |= m[:-1]
    near[:-1] |= m[1:]
    edge = near & ~m & np.isin(a, (C.ci("bone"), C.ci("moon")))
    a[edge] = C.ci("stone_dark")
    C.paste(a, part, 0, 0)
    return a


KNOT = {"side": (5, 4, -1), "front": (14, 4, 1), "back": (14, 4, 1)}  # where the ends of the blindfold leave the head, their direction


def _tails(a, view, phase, at=(0, 0), n=(6, 5), rise=-0.2, amp=0.8):
    """The two thin ends of the blindfold: waves of one pixel, bone at the knot, mist at the tip. No outline: they are cloth
    the wind has taken."""
    x0, y0, step = KNOT[view]
    for k0, (length, dy, lift, tones, ph) in enumerate(((n[0], 0, rise, "BBMSS", 0.0), (n[1], 1, rise - 0.45, "BSSS", 1.9))):
        last = y0 + at[1] + dy
        for k in range(length):
            f = k / max(1, length - 1)
            y = int(math.floor(y0 + at[1] + dy - lift * k + amp * min(1.0, 1.6 * f) * math.sin(phase + ph - TURN * k / 7) + 0.5))
            y = max(last - 1, min(last + 1, y))  # it never tears
            _air(a, {LEG[tones[min(len(tones) - 1, int(f * len(tones)))]]: [(x0 + at[0] + step * k, y)]})
            last = y
    return a


def _hem(a, view, phase, shift=0):
    """The torn hem: shreds of the pleats below the robe that thin out into mist (ordered dither) and wisps that drift off
    with the wind."""
    step = KNOT[view][2]
    l, r = (4, 15) if step < 0 else (4, 16)
    for x in range(l + shift, r + shift + 1):
        for y, keep in ((17, 10), (18, 5)):
            if C.BAYER4[y % 4, (x + 1) % 4] < keep:
                _air(a, {"stone": [(x, y)]})
    x0 = (r if step > 0 else l) + shift
    for row, length, ph, tones in ((15, 3, 0.0, "MS"), (17, 4, 2.2, "S")):
        for k in range(length):
            y = int(math.floor(row + 0.8 * math.sin(phase + ph - 1.1 * k) + 0.5))
            if (k + int(-phase * 2)) % 4 != 3:
                _air(a, {LEG[tones[min(len(tones) - 1, k)]]: [(x0 + step * k, y)]})
    return a


def _feet(view, feet):
    """The sandalled feet under the hem, [(first column, rows off the ground)]: a bandaged ankle and the dark sole."""
    a = C.new(W, H)
    for x, up in feet:
        for k in range(3):
            C.put(a, x + k, FEET - up, "stone_dark")
        for k in (0, 1):  # the bandage
            C.put(a, x + k + (view != "side" and x > 9), FEET - 1 - up, "bone" if k == 0 else "stone")
    return a


def _head(view, at, glow, glint=None):
    """glow: the two tones of the light under the band; glint: the column of the band where it shines through."""
    h = _part(HEAD[view], *at)
    marks = [h == C.ci(c) for c in ("amber", "gold")]
    for m, col in zip(marks, glow):
        h[m] = C.ci(col)
    if glint is not None:
        C.put(h, glint + at[0], 4 + at[1], "amber")
    return h


def _body(view, arms, phase, up=(0, 0), head=(0, 0), feet=None, glow=GLOW, glint=None, wind=0.6, amp=0.6, flare=0, sink=0):
    """The solid parts without an outline. arms: (behind, before) the body, where they are drawn; up: the move of the torso
    and the head; head: the extra move of the head; sink: the robe and the sash this many rows lower."""
    step = KNOT[view][2]
    a = C.new(W, H)
    C.paste(a, arms[0], 0, 0)
    C.paste(a, _feet(view, STAND[view] if feet is None else feet), 0, 0)
    C.paste(a, _part(TORSO[view], *up), 0, 0)
    C.paste(a, _robe(view, phase, wind=wind * step, amp=amp, sink=sink, flare=flare), 0, 0)
    C.paste(a, _head(view, (up[0] + head[0], up[1] + head[1]), glow, glint), 0, 0)
    return _over(a, arms[1])


def figure(view, arms, phase, tails=None, over=None, **body):
    """One frame: the body, its outline, then the cloth and the mist the wind has taken. over: a last part before everything."""
    a = _body(view, arms, phase, **body)
    if over is not None:
        ring = C.outline(over, "bg0")
        a[ring != C.T] = ring[ring != C.T]
    gap = a == C.ci("bg0")  # the dark gap in the loop of beads: no mist in it
    a = C.outline(a, "bg0")
    up, head = body.get("up", (0, 0)), body.get("head", (0, 0))
    _tails(a, view, phase, at=(up[0] + head[0], up[1] + head[1]), **(tails or {}))
    _hem(a, view, phase, shift=int(round(body.get("wind", 0.6) * KNOT[view][2])))
    a[gap] = C.ci("bg0")
    return a


def _arms(view, dy=0, swing=0, hand=(0, 0), salute=True):
    """(behind, before) the body: the beads' arm hangs (hand: the move of its hand), the other hand is held upright before
    the chest (salute)."""
    far, near = C.new(W, H), C.new(W, H)
    hx, hy = hand
    if view == "side":
        if salute:
            for y in (8, 9, 10):
                C.put(far, 15, y + dy, "bone")
            for x, y in ((14, 10), (14, 11), (13, 11), (12, 11)):  # the forearm, from the robe
                C.put(far, x, y + dy, "stone" if x == 13 else "bone")
        _limb(near, (8, 8 + dy), (8 - (hx < -1), 10 + dy), (8 + hx, 12 + hy + dy))
        _beads(near, 8 + hx, 13 + hy + dy, swing)
    elif view == "front":
        _limb(near, (4, 8 + dy), (4, 10 + dy), (3 + hx, 13 + hy + dy))
        _beads(near, 3 + hx, 14 + hy + dy, swing)
        if salute:
            for y in (8, 9, 10):
                C.put(near, 11, y + dy, "bone")
            C.put(near, 12, 11 + dy, "bone")
            C.put(near, 13, 11 + dy, "bone")
    else:
        _limb(near, (14, 8 + dy), (14, 10 + dy), (15 + hx, 13 + hy + dy))
        _beads(near, 16 + hx, 14 + hy + dy, swing)
    return far, near


# ---------------------------------------------------------------- idle and run

GLINT = {"side": (8, 9, 10, 11, 12, 11), "front": (8, 9, 10, 11, 12, 10), "back": (12, 11, 10, 9, 8, 10)}


def idle(view):
    """Still: a slow breath; the cloth ends and the hem drift in the wind all the time; the light under the band is steady,
    a glint of it runs along the band."""
    frames = []
    for i in range(6):
        dy = (0, 0, 1, 1, 1, 0)[i]
        frames.append(figure(view, _arms(view, dy, swing=(0, 0, 0, 1, 0, 0)[i]), -i / 6 * TURN, up=(0, dy), glint=GLINT[view][i]))
    return frames


def run(view):
    """A light quick glide: the robe streams behind him and hides the legs, only the soles flicker under the hem."""
    frames = []
    for i in range(8):
        ph = -i / 8 * TURN
        dy = (0, 1, 1, 0, 0, 1, 1, 0)[i]
        if view == "side":
            stride = ((12, 0), (11, 0), (9, 0), (7, 0), (5, 0), (5, 1), (7, 1), (10, 1))
            arms = _arms(view, dy, swing=(-1, 0, 0, -1, -1, 0, 0, -1)[i], hand=((-3, -1), (-3, -1), (-2, 0), (-1, 0), (0, 0), (-1, 0), (-2, 0), (-3, -1))[i])
            near = C.shifted(arms[1], 1, 0)
            frames.append(figure(view, (C.shifted(arms[0], 1, 0), near), ph, up=(1, dy), head=(1, 0), feet=[stride[(i + 4) % 8], stride[i]],
                                 wind=2.6, amp=0.9, tails={"n": (8, 7), "rise": 0.0, "amp": 1.1}))
            continue
        s = 1 if view == "front" else -1
        lift = (0, 0, 0, 0, 1, 2, 2, 1)
        l, r = lift[i], lift[(i + 4) % 8]
        arms = _arms(view, dy, swing=(0, 1, 1, 0, 0, -1, -1, 0)[i], hand=(0, -(0, 0, 0, 1, 1, 1, 1, 0)[i]))
        (lx, _), (rx, _) = STAND[view]
        frames.append(figure(view, arms, ph, up=(0, dy), feet=[(lx + (l > 1), l), (rx - (r > 1), r)], wind=0.6 + 0.8 * math.sin(i / 8 * TURN), amp=1.0,
                             tails={"rise": 0.45 if s > 0 else -0.55, "amp": 0.9}))
    return frames


# ---------------------------------------------------------------- parry (the palm) and dash (the mist-step)

PALM = (9, ["....B.B.B...........",
            "....BSBSB.B.........",
            "....BBBBBB..........",
            "....BBBBB...........",
            ".....BBB............"])  # his open right hand towards the viewer, before his ribs; the thumb is on the right


RING = (("moon", "bone", "bone", None), ("moon", "bone", None, "stone", None))  # the tones of the shock: at the palm, breaking up


def _ripple(a, cx, cy, rx, ry, tones, x0=0):
    """The shock in the air: a broken ring round (cx, cy), seen from the side a thin ellipse. tones: its colours one after
    the other (None = a gap). It lies in the free air, never on the outline (it would grow out of the head) nor on the feet
    line; x0: the first column it may use."""
    pts = {}
    for k in range(240):
        t = TURN * k / 240
        pts.setdefault((int(math.floor(cx + rx * math.cos(t) + 0.5)), int(math.floor(cy + ry * math.sin(t) + 0.5))))
    for k, (x, y) in enumerate(pts):
        tone = tones[k % len(tones)]
        if tone is None or not (x0 <= x < W and 0 <= y <= FEET):
            continue
        _air(a, {tone: [(x, y)]}, free=True)
    return a


def parry(view):
    """The bare arm: drawn back, thrust towards the aim with an open palm while the robe flares, held while the ring spreads,
    withdrawn."""
    frames = []
    for i in range(4):
        ph = (0.4, 2.0, 3.4, 4.6)[i]
        hot = i in (1, 2)
        far, near, over = C.new(W, H), C.new(W, H), None
        kw = {"glow": ("gold", "gold") if hot else ("amber", "gold"), "flare": (0, 2, 2, 1)[i], "amp": (0.4, 0.4, 0.8, 0.6)[i]}
        tails = {"rise": (-0.2, 0.3, 0.15, -0.1)[i], "amp": (0.6, 1.2, 1.2, 0.9)[i]}
        if view == "side":
            up = ((-1, 0), (0, 0), (0, 0), (0, 0))[i]
            if i == 0:  # the hand at the ribs, the palm forward
                _limb(near, (7, 8), (6, 10), (9, 10), palm=((1, -1), (1, 0), (1, 1), (0, 0)))
                _beads(near, 9, 12)
            elif hot:
                for x in range(7, 16):  # the whole arm: shoulder, bare upper arm, bandaged forearm
                    C.put(near, x, 8, "stone" if x in (11, 14) else "bone")
                    C.put(near, x, 9, "stone" if x in (10, 13) else "bone")
                C.put(near, 7, 10, "bone")
                for x, y in ((16, 6), (16, 7), (16, 8), (16, 9), (15, 7), (15, 10)):
                    C.put(near, x, y, "bone")
                _strand(near, 13, 10, i - 1)
            else:
                _limb(near, (8, 8), (9, 11), (12, 10), palm=((1, -2), (1, -1), (0, 0), (1, 0)))
                _beads(near, 12, 12, swing=1)
            a = figure(view, (far, near), ph, up=up, tails=tails, wind=(0.2, 1.4, 1.2, 0.8)[i], **kw)
            if hot:
                _ripple(a, 17, 8, *((2.0, 3.4) if i == 1 else (2.4, 5.4)), RING[i - 1])
        elif view == "front":
            y = (0, 1, 1, 0)[i]
            if hot:
                _limb(near, (4, 8 + y), (4, 9 + y), (5, 10 + y), palm=())
                over = _part(PALM)
                _strand(over, 3, 13, 1 - i)
            else:
                _limb(near, (4, 8), (3, 10), ((5, 10), (6, 11))[i > 0], palm=((0, 0), (1, 0), (1, -1), (2, -1), (2, 0)))
                _beads(near, 5, 12, swing=(0, 1)[i > 0])
            a = figure(view, (far, near), ph, up=(0, y), tails=tails, over=over, wind=0.4, **kw)
            if hot:
                _ripple(a, 7, 11, *((5.8, 5.8) if i == 1 else (7.4, 7.4)), RING[i - 1])
        else:
            tails = {"rise": (-0.4, -0.9, -0.8, -0.5)[i], "n": (5, 4)}
            if hot:
                _limb(near, (14, 9), (15, 8), (15, 7), palm=((0, 0), (1, 0), (0, -1), (1, -1), (2, -1), (0, -2), (1, -2), (2, -2), (0, -3), (2, -3)))
                for x, y in ((15, 8), (16, 9)):  # the bandages of the raised arm
                    C.put(near, x, y, "stone")
                _strand(near, 18, 9, i - 1)
            else:
                _limb(near, (14, 8), (16, 10), (16, 8), palm=((0, 0), (1, 0), (0, -1), (1, -1)))
                _beads(near, 17, 11, swing=(0, 1)[i > 0])
            a = figure(view, (far, near), ph, up=(0, (1, 0, 0, 0)[i]), tails=tails, wind=0.4, **kw)
            if hot:
                _ripple(a, 16, 5, *((3.4, 4.0) if i == 1 else (4.4, 5.4)), RING[i - 1], x0=14)
        frames.append(a)
    return frames


def _streak(b, step, lengths, lines=()):
    """The mist-step: every line of the body b is drawn out against the move (step: the way it trails, (dx, dy)) into gray
    mist that thins out (ordered dither). lengths: of the lines 0 ... 19; lines: pale speed lines in it, (line, how far from
    the body, length). Returns the mist alone."""
    out = C.new(W, H)
    dx, dy = step
    for n, length in enumerate(lengths):
        solid = [(x, y) for y, x in np.argwhere(b != C.T) if (y if dx else x) == n]
        if not solid:
            continue
        x, y = min(solid) if dx + dy < 0 else max(solid)
        pale = {k for m, at, ln in lines if m == n for k in range(at, at + ln)}
        for k in range(1, length + 1):
            px, py = x + dx * k, y + dy * k
            if not (0 <= px < W and 0 <= py < H):
                break
            if k in pale:
                C.put(out, px, py, "bone")
            elif C.BAYER4[py % 4, px % 4] < (1.25 - 0.95 * k / length) * 16:
                C.put(out, px, py, "stone")
    return out


def _faded(a, keep):
    """Ordered dither with a share per row / column (an array that broadcasts to the frame)."""
    out = a.copy()
    warm = np.isin(a, [C.ci(c) for c in ("amber", "gold", "ember")])
    out[(C.BAYER4[np.arange(H)[:, None] % 4, np.arange(W)[None, :] % 4] >= np.asarray(keep) * 16) & ~warm] = C.T
    return out


def _under(a, part):
    m = (a == C.T) & (part != C.T)
    a[m] = part[m]
    return a


# the mist round the feet when he has landed
PUFF = [(1, 18), (2, 18), (3, 17), (4, 18), (15, 18), (16, 17), (17, 18), (18, 18)]


def dash(view):
    """The mist-step: he leans into it, is only a streak of mist with the light in it, settles in a breath of mist."""
    return [_lean(view), _mist_step(view), _settle(view)]


def _lean(view):
    if view == "side":
        arms = tuple(C.shifted(p, 1, 0) for p in _arms(view, hand=(-2, 0)))
        return figure(view, arms, 0.3, up=(1, 0), head=(1, 0), wind=3.4, amp=0.4, tails={"n": (8, 7), "rise": 0.0, "amp": 0.6})
    y = 1 if view == "front" else 0
    return figure(view, _arms(view, y, hand=(0, -1)), 0.3, up=(0, y), wind=0.4, amp=0.5, tails={"rise": 0.7 if view == "front" else -0.8})


def _settle(view):
    if view == "side":
        arms = tuple(C.shifted(p, 1, 0) for p in _arms(view, hand=(-1, 0)))
        a = figure(view, arms, 3.2, up=(1, 0), wind=1.4, amp=0.4, tails={"n": (8, 7), "rise": 0.2, "amp": 0.6})
    else:
        a = figure(view, _arms(view), 3.2, wind=0.4, amp=0.5, flare=1, tails={"rise": 0.2 if view == "front" else -0.3})
    return _air(a, {"stone": PUFF, "bone": [(0, 17), (19, 17)]})


def _mist_step(view):
    """The side he comes from has no outline any more: it is drawn out into mist."""
    rows, cols = np.mgrid[0:H, 0:W]
    if view == "side":
        arms = tuple(C.shifted(p, 3, 2) for p in _arms(view, hand=(-3, -1), salute=False))
        b = _body(view, arms, 1.6, up=(3, 2), head=(1, 0), feet=[], wind=3.0, amp=0.2, sink=1)
        b[cols < 7 + (rows * 5) % 4] = C.T
        gone, step = cols < 11, (-1, 0)
        lengths = [0, 0, 0, 4, 7, 9, 12, 9, 7, 11, 8, 12, 9, 7, 10, 8, 11, 7, 10, 5]
        lines = ((4, 3, 3), (6, 4, 5), (9, 2, 4), (12, 3, 5), (15, 2, 4), (18, 3, 4))
    elif view == "front":
        b = _body(view, _arms(view, 3, hand=(0, -2)), 1.6, up=(0, 3), feet=[], wind=0.2, amp=0.2, sink=3)
        skull = (cols > 6) & (cols < 13) & (rows < 10)
        b[~skull & (C.BAYER4[rows % 4, cols % 4] >= 3 + 13 * (rows - 6) / 8)] = C.T  # the shoulders dissolve
        gone, step = (rows < 12) & ((cols < 6) | (cols > 13)), (0, -1)
        lengths = [0, 0, 8, 10, 9, 12, 11, 3, 4, 4, 4, 4, 4, 11, 12, 9, 10, 6, 0, 0]
        lines = ((3, 3, 4), (5, 5, 4), (14, 3, 5), (16, 3, 4), (9, 2, 2))
    else:
        b = _body(view, _arms(view, hand=(0, -1)), 1.6, feet=[], wind=0.2, amp=0.2)
        b[12:] = C.T
        C.put(b, 12, 6, "amber")  # the light draws a line, too
        gone, step = rows > 10, (0, 1)
        lengths = [0, 0, 0, 3, 4, 6, 8, 9, 11, 12, 12, 11, 10, 8, 6, 5, 3, 2, 0, 0]
        lines = ((6, 4, 2), (8, 2, 3), (10, 5, 3), (12, 2, 3))
    a = C.outline(b, "bg0")
    a[(a == C.ci("bg0")) & gone] = C.T
    return _under(a, _streak(b, step, lengths, lines))


# ---------------------------------------------------------------- death (side only)

KNEEL = (15, ["......SBBBBBB.......",
              ".....SBMSSBSMDD.....",
              "....SBMSSBSSBMSD....",
              "..SBBMSSSBSSSBMSD..."])
HEAPS = [(14, ["........SBS.........",
               ".......SBMSD........",
               "......SBMSBSD.......",
               ".....SBMSSBSMD......",
               "...SBBMSSBSSBMSDD..."]),
         (15, ["........SBSD........",
               "......SBMSBSD.......",
               "....SBBMSSBSMDD.....",
               "..SBBMSSSBSSBMSDD..."]),
         (17, [".....SBMSSBSSD......",
               "..SBBMSSSBSSBMSDDD.."])]


def _mist(a, x, top, bottom, phase, tones=("stone", "bone", "stone"), amp=1.6):
    """A wisp of ash that curls upwards. No outline: it is air."""
    for y in range(top, bottom + 1):
        k = bottom - y
        px = int(math.floor(x + amp * min(1.0, k / 4) * math.sin(k * 0.75 + phase) + 0.5))
        _air(a, {tones[k % len(tones)]: [(px, y)]})
    return a


def _fallen(a, x, y, light=None, tail=3):
    """The blindfold alone: a strip of cloth with its two ends, for a moment still with the light in it."""
    b = _part((y, ["." * x + "BBMSB" + "." * (W - x - 5)]))
    for k in range(tail):
        C.put(b, x - 1 - k, y + (k + 1) // 2, LEG["BSS"[k]])
    if light:
        C.put(b, x + 2, y, light)
    ring = C.outline(b, "bg0")
    a[ring != C.T] = ring[ring != C.T]
    return a


def _loop(a, x, y):
    """The beads alone."""
    b = _beads(C.new(W, H), x, y)
    ring = C.outline(b, "bg0")
    a[ring != C.T] = ring[ring != C.T]
    return a


def death():
    """Struck; he staggers, kneels, bows; from the head down he turns to ash that the wind carries up; the empty robe falls,
    and last of all the blindfold and the beads."""
    far, near = C.new(W, H), C.new(W, H)
    _limb(far, (13, 8), (15, 7), (16, 5))
    _limb(near, (7, 8), (4, 8), (2, 6))
    struck = _body("side", (far, near), 1.0, up=(-1, 0), head=(-1, 0), wind=1.0, flare=1)
    frames = [C.outline(L.flash(C.outline(struck, "bg0"), keep=("bg0", "gold", "amber", "stone_dark")), "amber")]

    # he staggers back, the hand on the chest
    far, near = C.new(W, H), C.new(W, H)
    _limb(near, (6, 9), (6, 11), (10, 10))
    _beads(near, 10, 12, swing=1)
    frames.append(figure("side", (far, near), 2.4, up=(-1, 1), head=(-1, 0), wind=-0.6, flare=1, tails={"rise": 0.3, "amp": 1.2}))

    def kneeling(head, up, light, keep=None, beads=(15, 13)):
        """On his knees: the head, the torso and the pool of the robe stay three shapes. keep: he fades (a share per row)."""
        near = C.new(W, H)
        _limb(near, (8 + up[0], 9 + up[1]), (9 + up[0], 11 + up[1]), (12, 14))
        a = _part(TORSO["side"], *up)
        C.paste(a, _part(KNEEL), 0, 0)
        C.paste(a, _head("side", (up[0] + head[0], up[1] + head[1]), light), 0, 0)
        _over(a, near)
        a = C.outline(a, "bg0")
        if keep is not None:
            a[(a == C.ci("bg0")) & (np.arange(H)[:, None] < 15)] = C.T
            a = _faded(a, np.array(keep)[:, None])
        return _loop(a, *beads)

    a = kneeling((0, 0), (0, 4), ("amber", "gold"))
    frames.append(_tails(a, "side", 3.4, at=(0, 4), n=(6, 5), rise=-0.5))
    a = kneeling((2, 1), (1, 4), ("ember", "amber"))
    _tails(a, "side", 4.4, at=(3, 5), n=(5, 4), rise=-0.8)
    for args in ((5, 5, 10, 0.5), (9, 1, 4, 2.0)):
        _mist(a, *args)
    frames.append(a)

    fade = [0.3 if y < 9 else 0.5 if y < 12 else 0.75 if y < 15 else 1.0 for y in range(H)]
    a = kneeling((2, 1), (1, 4), ("stone", "stone"), keep=fade)
    for args in ((5, 2, 10, 1.5), (10, 0, 6, 0.0), (15, 3, 11, 3.0)):
        _mist(a, *args)
    frames.append(_fallen(a, 9, 9, "ember"))

    for i, (mist, band, beads) in enumerate(((((6, 3, 13, 2.4), (12, 0, 9, 0.8), (16, 4, 11, 4.0)), (8, 11, "ember"), (15, 14)),
                                             (((7, 3, 10, 3.4), (13, 5, 12, 1.0)), (7, 13, None), (17, 16)),
                                             (((12, 8, 14, 3.4),), (7, 16, None), (17, 16)))):
        a = C.outline(_part(HEAPS[i]), "bg0")
        for args in mist:
            _mist(a, *args)
        _fallen(a, *band)
        frames.append(_loop(a, *beads))
    return frames


SPRITES = {f"monk_{name}{suffix}": (lambda fn=fn, view=view: fn(view))
           for view, suffix in (("side", ""), ("front", "_dn"), ("back", "_up"))
           for name, fn in (("idle", idle), ("run", run), ("parry", parry), ("dash", dash))}
SPRITES["monk_death"] = death
