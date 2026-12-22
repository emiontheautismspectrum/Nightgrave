"""The Monk (skin `monk`, a look only: docs/HERO_ART_SPEC.md). 20 x 20, side (facing right), front and back.

A lean, still monk of fog and wind: bald, a pale cloth blindfold with a warm light leaking from under it, a bare chest and
right shoulder, a torn gray robe over the left one, a sash, baggy trousers gathered over bandaged shins, dark sandals.
The beads hang from his RIGHT hand (the near one in the side view, left in the front view, right in the back view); the
LEFT hand is the open palm: held before the chest, thrust out in the parry. The long ends of the blindfold and of the sash
always stream: behind him (to the left) in the side view, to the right in the front and the back view.

He is built from layers of 20 columns: cloth ends, far arm, legs, torso, head, near arm. The cloth ends are travelling
waves, redrawn in every frame. The outline goes on last; only light and mist are drawn over it.

Palette: skin bone / moon, robe and trousers stone / stone_dark / fog, wraps bone / stone, cloth ends bone / moon / stone,
the light gold / amber. Moon has the 10% accent budget, the light the 6% warm cap.
"""
import math

import numpy as np

from . import canvas as C
from . import layers as L

W, H = 20, 20
FEET = 18  # the row of the sandals; their outline is row 19, the feet line
LEG = {"B": "bone", "M": "moon", "S": "stone", "D": "stone_dark", "F": "fog", "K": "bg0", "A": "amber", "G": "gold", "E": "ember"}
FAR = {"stone_dark": "fog", "stone": "stone_dark", "bone": "stone"}  # what lies on the far side is a shade darker
TURN = 2 * math.pi

# ---------------------------------------------------------------- the parts of each view: (first row, rows)

HEAD = {
    "side": (1, ["........BBBB........",
                 ".......BBBBBB.......",
                 ".......SMMMMM.......",
                 ".......BSMMAG.......",
                 "........MBBBB.......",
                 ".........MB........."]),
    "front": (1, ["........BBBB........",
                  ".......BBBBBB.......",
                  ".......MMMMMS.......",
                  ".......GSMMSA.......",
                  "........BBBB........",
                  ".........BM........."]),
    "back": (1, ["........BBBB........",
                 ".......BBBBBB.......",
                 ".......MMMMSM.......",
                 ".......ABBBBA.......",
                 "........BBBM........",
                 ".........BM........."]),
}
TORSO = {
    "side": (7, [".......SSBBB........",
                 "......SSDBBBB.......",
                 "......SDDBBBB.......",
                 ".......SDSBBM.......",
                 ".......BBMBB........"]),
    "front": (7, ["......BBBBSSSS......",
                  "......BBBBSSSD......",
                  "......MBBSSSSD......",
                  ".......BSSSSD.......",
                  ".......BBBBMS......."]),
    "back": (7, ["......SSSDBBBB......",
                 "......SSSSDBBB......",
                 "......SSSSSDBM......",
                 ".......SSSSDB.......",
                 ".......BBBBBM......."]),
}
STAND = {
    "side": (12, [".......SSSSDD.......",
                  "......SSSSSDDD......",
                  "......SSSSDSDDD.....",
                  ".......SSD..SDD.....",
                  ".......BS....BS.....",
                  ".......SB....SB.....",
                  ".......DDD...DDD...."]),
}
# one leg of the running side view in eight steps: contact, loading, under him, push, toe-off, heel up, passing, reach
STRIDE = [
    ["........SSSD........", "........SSSSSD......", ".........SSSSSD.....", "...........SSSD.....", ".............BS.....", "..............SB....", "..............DDD..."],
    ["........SSSD........", "........SSSSD.......", ".........SSSSD......", "..........SSSD......", "...........BS.......", "...........SB.......", "...........DDD......"],
    ["........SSSD........", "........SSSD........", "........SSSSD.......", "........SSSD........", ".........BS.........", ".........SB.........", ".........DDD........"],
    ["........SSSD........", ".......SSSSD........", ".......SSSSD........", "......SSSSD.........", "......BS............", ".....SB.............", ".....DDD............"],
    ["........SSSD........", "......SSSSSD........", ".....SSSSSD.........", "....SSSD............", "...SB...............", "...BD...............", "...D................"],
    ["........SSSD........", ".......SSSSD........", ".......SSSSD........", "....BSSSSD..........", "...DSB..............", "...D................", "...................."],
    ["........SSSSD.......", "........SSSSSD......", ".........SSSSD......", "........BSSSD.......", ".......DSB..........", ".......D............", "...................."],
    ["........SSSSD.......", "........SSSSSSD.....", "..........SSSSD.....", "............SSD.....", ".............BS.....", ".............SBD....", "..............D....."],
]


def _part(spec, dx=0, dy=0):
    """A part as a full canvas, moved by whole pixels."""
    a = C.new(W, H)
    y0, rows = spec
    C.paste(a, C.from_ascii(rows, LEG), dx, y0 + dy)
    return a


def _streamer(a, x, y, step, n, phase, tones, rise=0.0, amp=1.0, thick=0, wave=8.0):
    """A cloth end: n columns from (x, y) in the direction step (+-1), a wave that runs along it and grows to its tip.
    rise: rows up per column; tones: its colours from the knot to the tip; thick: so many first columns are 2 px high."""
    last = y
    for k in range(n):
        f = k / max(1, n - 1)
        yy = int(math.floor(y - rise * k + amp * min(1.0, 2 * f) * math.sin(phase - TURN * k / wave) + 0.5))
        yy = max(last - 1, min(last + 1, yy))  # it never tears
        col = LEG[tones[min(len(tones) - 1, int(f * len(tones)))]]
        C.put(a, x + step * k, yy, col)
        if k < thick:
            C.put(a, x + step * k, yy + 1, "stone")
        last = yy
    return a


def _limb(a, shoulder, elbow, hand, sleeve=False, palm=None):
    """An arm: the upper arm (skin or robe), the bandaged forearm (every second step a band), the hand (palm: its
    pixels; () = it is hidden)."""
    L.thick_line(a, *shoulder, *elbow, C.ci("stone" if sleeve else "bone"), C.ci("stone_dark" if sleeve else "moon"))
    b = C.new(W, H)
    L.thick_line(b, *elbow, *hand, C.ci("bone"))
    for y, x in np.argwhere(b != C.T):
        C.put(a, x, y, "stone" if (x + y) % 3 == 0 else "bone")
    x, y = hand
    for px, py in ((0, 0), (1, 0), (0, 1), (1, 1)) if palm is None else palm:
        C.put(a, x + px, y + py, "bone")
    return a


def _front_legs(lift=(0, 0)):
    """The legs of the front and back views: lift = how many rows each foot (left, right on the screen) is off the ground."""
    a = C.new(W, H)
    a[12, 6:14] = C.ci("stone")
    for x0, up, tones in ((5, lift[0], "SSSSD"), (10, lift[1], "SSSDD")):
        gather = 15 - up
        for y in range(13, max(13, gather) + 1):
            for k, t in enumerate(tones):
                if y == gather and k in (0, 4):
                    continue
                C.put(a, x0 + k, y, LEG[t])
        for y in range(gather + 1, FEET - up):
            for k in (0, 1):
                C.put(a, x0 + (1 if x0 == 5 else 2) + k, y, LEG["BS"[(y + k) % 2]])
        for k in range(3):
            C.put(a, x0 + (0 if x0 == 5 else 2) + k, FEET - up, "stone_dark")
    return a


def _finish(a):
    return C.outline(a, "bg0")


def _air(a, pts):
    """Light and mist over the finished sprite: {colour: [(x, y), ...]}. They never cover the body, only the outline and the air."""
    for col, at in pts.items():
        for x, y in at:
            if 0 <= x < W and 0 <= y < H and a[y, x] in (C.T, C.ci("bg0")):
                C.put(a, x, y, col)
    return a


def _beads(a, x, y, swing=0, n=3):
    """The short string of beads under the hand."""
    for k in range(n):
        C.put(a, x + (swing if k >= 2 else 0), y + k, "bone" if k % 2 == 0 else "stone")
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
    a[edge] = C.ci("stone")
    C.paste(a, part, 0, 0)
    return a


# where the cloth ends are tied: (x, y) of the first column of the blindfold's and of the sash's ends, their direction
KNOT = {"side": ((6, 3), (5, 11), -1), "front": ((13, 3), (14, 12), 1), "back": ((13, 3), (14, 12), 1)}


def _cloth(view, phase, up=(0, 0), hip=(0, 0), rise=0.0, amp=1.0, n=(7, 6)):
    """The long ends of the blindfold and of the sash, streaming in the wind."""
    a = C.new(W, H)
    (hx, hy), (sx, sy), step = KNOT[view]
    _streamer(a, sx + hip[0], sy + hip[1], step, n[1], phase + 0.9, "BBMS", rise - 0.1, amp, thick=2)
    _streamer(a, hx + up[0], hy + up[1], step, n[0], phase, "BBBMS", rise + 0.12, amp)
    return a


def _wisps(a, view, phase, up=(0, 0), hip=(0, 0), rise=0.0, amp=1.0, n=(5, 5)):
    """The short torn ends and the mist at the hem: thin gray wisps without an outline."""
    b = C.new(W, H)
    (hx, hy), (sx, sy), step = KNOT[view]
    _streamer(b, hx + up[0] + step, hy + up[1] + 2, step, n[0], phase + 2.6, "S", rise - 0.35, amp * 0.7)
    _streamer(b, sx + hip[0], sy + hip[1] + 3, step, n[1], phase + 2.2, "S", rise - 0.25, amp * 0.8)
    m = (b != C.T) & (a == C.T)
    a[m] = b[m]
    return a


def _arms(view, dy=0):
    """(behind the body, before the body): the beads' arm hangs, the palm is held before the chest."""
    far, near = C.new(W, H), C.new(W, H)
    if view == "side":
        _limb(far, (11, 8 + dy), (12, 10 + dy), (14, 8 + dy), sleeve=True, palm=((0, -1), (0, 0), (0, 1)))
        _limb(near, (7, 8 + dy), (6, 10 + dy), (5, 12 + dy))
        _beads(near, 5, 14 + dy)
    elif view == "front":
        _limb(near, (5, 8 + dy), (4, 10 + dy), (3, 12 + dy))
        _beads(near, 3, 14 + dy)
        _limb(near, (13, 8 + dy), (14, 9 + dy), (11, 9 + dy), sleeve=True, palm=((0, 0), (0, -1), (0, -2), (1, -1)))
    else:
        _limb(near, (13, 8 + dy), (14, 10 + dy), (15, 12 + dy))
        _beads(near, 16, 14 + dy)
        _limb(near, (5, 8 + dy), (4, 10 + dy), (5, 11 + dy), sleeve=True, palm=())  # the hand is before the chest
    return far, near


def _head(view, at, glow):
    h = _part(HEAD[view], *at)
    marks = [h == C.ci(c) for c in ("amber", "gold")]
    for m, col in zip(marks, glow):
        h[m] = C.ci(col)
    return h


def figure(view, legs, arms, phase, up=(0, 0), head=(0, 0), cloth=None, wisps=None, over=None, glow=("amber", "gold"), end=4):
    """One frame. legs: a canvas; arms: (behind, before) the body, where they are drawn; up: the move of the torso and the
    head; head: the extra move of the head; cloth, wisps: arguments of _cloth and _wisps (wisps=False: none); over: a last
    part in front of everything; glow: the light under the blindfold; end: how long the hanging end of the sash is."""
    hu = (up[0] + head[0], up[1] + head[1])
    a = _cloth(view, phase, up=hu, hip=up, **(cloth or {}))
    C.paste(a, arms[0], 0, 0)
    C.paste(a, legs, 0, 0)
    C.paste(a, _part(TORSO[view], *up), 0, 0)
    C.paste(a, _head(view, hu, glow), 0, 0)
    if view != "side":  # the torn end of the sash hangs down the middle; its tip swings
        tip = int(round(math.sin(phase)))
        for k, (x, y) in enumerate(((9, 12), (10, 12), (9 + max(0, tip), 13), (9 + tip, 14), (9 + tip, 15))[:end + 1]):
            C.put(a, x + up[0], y + up[1], "stone_dark" if k == 4 else "bone")
    _over(a, arms[1])
    if over is not None:
        a = _over(_finish_under(a, over), over)
    a = _finish(a)
    return a if wisps is False else _wisps(a, view, phase, up=hu, hip=up, **(wisps or {}))


def _finish_under(a, over):
    """The dark outline of a part that lies in front of the figure."""
    m = over != C.T
    ring = C.outline(over, "bg0")
    a[(ring != C.T) & ~m & (a != C.T)] = C.ci("bg0")
    return a


# ---------------------------------------------------------------- idle and run

PULSE = [("amber", "gold"), ("gold", "gold"), ("gold", "gold"), ("amber", "gold"), ("ember", "amber"), ("ember", "amber")]


def idle(view):
    """Still: a slow breath; only the cloth ends and the thin wisps move, all the time; the light pulses."""
    frames = []
    for i in range(6):
        dy = (0, 0, 1, 1, 1, 0)[i]
        legs = _part(STAND["side"]) if view == "side" else _front_legs()
        frames.append(figure(view, legs, _arms(view, dy), -i / 6 * TURN, up=(0, dy), glow=PULSE[i]))
    return frames


# the near arm of the running side view: (elbow, hand) while the near leg goes through STRIDE; the far arm is 4 steps ahead
SWING = [((5, 10), (3, 11)), ((5, 11), (4, 12)), ((7, 11), (7, 13)), ((9, 11), (11, 12)), ((9, 11), (13, 10)), ((9, 11), (12, 11)),
         ((8, 11), (9, 13)), ((6, 11), (5, 12))]


def run(view):
    """A light quick step, both feet off the ground twice in a cycle (frames 3 and 7); the cloth streams straight behind him."""
    frames = []
    for i in range(8):
        ph = -i / 4 * TURN
        far, near = C.new(W, H), C.new(W, H)
        if view == "side":
            dy = (0, 1, 1, 0, 0, 1, 1, 0)[i]
            legs = C.recolor(_part((12, STRIDE[(i + 4) % 8])), FAR)
            C.paste(legs, _part((12, STRIDE[i])), 0, 0)
            if i in (3, 7):
                legs = C.shifted(legs, 0, -1)
            (ex, ey), (hx, hy) = SWING[(i + 4) % 8]
            _limb(far, (11, 8 + dy), (ex + 3, ey + dy - 1), (hx + 2, hy + dy - 1), sleeve=True)
            (ex, ey), (hx, hy) = SWING[i]
            _limb(near, (8, 8 + dy), (ex, ey + dy), (hx, hy + dy))
            _beads(near, hx, hy + dy + 2, swing=(1, 0, -1, -1, -1, 0, 1, 1)[i], n=2)
            frames.append(figure(view, legs, (far, near), ph, up=(1, dy), head=(1, 0), cloth={"n": (9, 7), "amp": 1.2, "rise": 0.05},
                                 wisps={"n": (6, 5), "rise": 0.2}))
            continue
        lift = (0, 0, 0, 1, 2, 3, 2, 1)
        dy = (1, 1, 0, 0, 1, 1, 0, 0)[i]
        r, l = lift[i], lift[(i + 4) % 8]  # the leg on the left of the screen is up: the arm on that side goes down
        s = 1 if view == "front" else -1
        beads, palm = (l, r) if view == "front" else (r, l)
        if view == "front":
            _limb(near, (5, 8 + dy), (4, 10 + dy), (4 if beads > 1 else 3, 12 + dy - beads))
            _beads(near, 4 if beads > 1 else 3, 14 + dy - beads, swing=(0, 1, 1, 0, 0, -1, -1, 0)[i])
            _limb(near, (13, 8 + dy), (14, 10 + dy), (14 if palm < 2 else 13, 12 + dy - palm), sleeve=True)
        else:
            _limb(near, (13, 8 + dy), (14, 10 + dy), (15, 12 + dy - beads))
            _beads(near, 16, 14 + dy - beads, swing=(0, 1, 1, 0, 0, -1, -1, 0)[i])
            _limb(near, (5, 8 + dy), (4, 10 + dy), (4, 12 + dy - palm), sleeve=True)
        frames.append(figure(view, _front_legs((r, l)), (far, near), ph, up=(0, dy), cloth={"rise": 0.35 * s, "amp": 1.1},
                             wisps={"rise": 0.5 * s}, end=2))
    return frames


# ---------------------------------------------------------------- parry (the palm) and dash (the mist-step)

LUNGE = (12, [".......SSSSD........",
              ".....SSSSSSSD.......",
              "....SSSS.SSSSD......",
              "...SSD.....SSDD.....",
              "...BS.......BS......",
              "..SB........SB......",
              ".DDD........DDD....."])
PALM = ["BSBSB", "BSBSB", "BBBBB", "BBBBB", ".BBB."]  # the open hand towards the viewer


# the air of the front palm: it runs off along the ground on both sides, then lifts
GUST = [{"bone": [(3, 18), (2, 18), (1, 17), (16, 18), (17, 18), (18, 17)], "stone": [(0, 16), (19, 16)]},
        {"bone": [(1, 17), (0, 16), (18, 17), (19, 16)], "stone": [(3, 18), (2, 18), (16, 18), (17, 18), (0, 14), (19, 14)]}]
# the mist round the feet when he has landed
PUFF = [(1, 18), (2, 18), (3, 17), (4, 18), (15, 18), (16, 17), (17, 18), (18, 18)]


def _arc(a, cx, cy, r, half, col, turn=0.0, cover=1.0):
    """The pushed air: an arc of radius r round (cx, cy), +-half radians about the direction turn (0 = right). Not over the body."""
    pts = []
    for k in range(-24, 25):
        t = turn + half * k / 24
        pts.append((int(math.floor(cx + r * math.cos(t) + 0.5)), int(math.floor(cy + r * math.sin(t) + 0.5))))
    pts = [p for p in dict.fromkeys(pts) if 0 <= p[0] < W and 0 <= p[1] < H and C.BAYER4[p[1] % 4, p[0] % 4] < cover * 16]
    return _air(a, {col: pts})


def parry(view):
    """An open palm: drawn back, thrust towards the aim with the cloth flaring, held while the air spreads, withdrawn."""
    frames = []
    for i in range(4):
        ph = (0.4, 2.0, 3.4, 4.6)[i]
        far, near, over = C.new(W, H), C.new(W, H), None
        flare = ("gold", "gold") if i in (1, 2) else ("amber", "gold")
        cloth = {"amp": (0.6, 2.0, 2.4, 1.2)[i], "rise": (-0.1, 0.35, 0.2, 0.0)[i], "n": (7, 6)}
        if view == "side":
            up = ((-1, 1), (1, 1), (1, 1), (0, 0))[i]
            legs = _part(LUNGE) if i in (1, 2) else _part(STAND["side"])
            x, y = up
            elbow, hand = (((12, 11), (13, 9)), ((14, 9), (16, 9)), ((14, 9), (15, 9)), ((13, 10), (15, 8)))[i]
            _limb(far, (10 + x, 8 + y), elbow, hand, sleeve=True, palm=((1, -2), (1, -1), (0, 0), (1, 0), (0, 1), (1, 1)) if i in (1, 2) else ((0, -1), (0, 0), (0, 1)))
            elbow, hand = (((8, 11), (10, 11)), ((5, 10), (4, 12)), ((5, 10), (3, 12)), ((7, 11), (6, 13)))[i]
            _limb(near, (7 + x, 8 + y), elbow, hand)
            _beads(near, hand[0], hand[1] + 2, swing=(0, -1, 0, 1)[i])
            a = figure(view, legs, (far, near), ph, up=up, head=((0, 0), (1, 0), (1, 0), (0, 0))[i], cloth=cloth, wisps={"rise": cloth["rise"]}, glow=flare)
            if i == 1:
                _arc(a, 13, 9, 6.2, 0.62, "bone")
            elif i == 2:
                _arc(a, 11.6, 9, 7.6, 0.8, "bone", cover=0.55)
        elif view == "front":
            y = (0, 1, 1, 0)[i]
            legs = _front_legs()
            _limb(near, (5, 8 + y), (4, 10 + y), ((3, 12), (2, 10), (2, 10), (3, 11))[i])
            hx, hy = ((3, 14), (2, 12), (2, 12), (3, 13))[i]
            _beads(near, hx, hy, swing=(0, -1, 0, 1)[i])
            if i == 0:
                _limb(near, (13, 8), (15, 10), (13, 10), sleeve=True, palm=((0, 0), (1, 0), (0, -1), (1, -1)))
            elif i == 3:
                _limb(near, (13, 8), (15, 10), (12, 9), sleeve=True, palm=((0, 0), (0, -1), (0, -2), (1, -1)))
            else:
                _limb(near, (13, 8 + y), (14, 10 + y), (12, 10 + y), sleeve=True, palm=())
                over = _part((7 + y, PALM), 8)
            a = figure(view, legs, (far, near), ph, up=(0, y), cloth=cloth, wisps={"rise": cloth["rise"]}, glow=flare, over=over)
            if i in (1, 2):
                _air(a, GUST[i - 1])
        else:
            y = (1, 0, 0, 0)[i]
            legs = _front_legs()
            _limb(near, (13, 8 + y), (14, 10 + y), ((15, 12), (16, 11), (16, 11), (15, 12))[i])
            hx, hy = ((16, 14), (17, 13), (17, 13), (16, 14))[i]
            _beads(near, hx, hy, swing=(0, 1, 0, -1)[i])
            elbow, hand = (((3, 10), (4, 8)), ((2, 8), (3, 5)), ((2, 8), (3, 5)), ((2, 9), (3, 7)))[i]
            _limb(near, (5, 8 + y), elbow, hand, sleeve=True, palm=((0, 0), (1, 0), (-1, -1), (0, -1), (1, -1), (-1, -2), (1, -2)) if i in (1, 2) else None)
            a = figure(view, legs, (far, near), ph, up=(0, y), cloth=cloth, wisps={"rise": cloth["rise"]}, glow=flare)
            if i in (1, 2):
                _air(a, {"bone": [(0, 2), (1, 0), (3, 0), (5, 0), (6, 2)] if i == 1 else [(0, 4), (0, 1), (2, 0), (4, 0), (6, 1)]})
        frames.append(a)
    return frames


GHOST = {"bone": "stone", "moon": "stone", "stone": "stone_dark", "stone_dark": "stone_dark", "amber": "stone", "gold": "stone"}


def _faded(a, keep):
    """Ordered dither with a share per row / column (an array that broadcasts to the frame)."""
    out = a.copy()
    out[C.BAYER4[np.arange(H)[:, None] % 4, np.arange(W)[None, :] % 4] >= np.asarray(keep) * 16] = C.T
    return out


def _ghost(a, body, dx, dy, keep):
    """The gray afterimage: the body where it was, dithered, no outline, under the figure."""
    g = body.copy()
    for src, dst in GHOST.items():
        g[body == C.ci(src)] = C.ci(dst)
    g[body == C.ci("bg0")] = C.T
    g = C.dither_out(C.shifted(g, dx, dy), keep, ox=1)
    m = (a == C.T) & (g != C.T)
    a[m] = g[m]
    return a


def dash(view):
    """A short mist-step: he leans into it, is a gray afterimage, settles in a breath of mist."""
    frames = []
    for i in range(3):
        ph = (0.3, 1.6, 3.2)[i]
        far, near = C.new(W, H), C.new(W, H)
        if view == "side":
            x = (1, 2, 1)[i]
            y = (1, 2, 1)[i]
            _limb(far, (11 + x, 8 + y), (9, 11 + y), (6, 11 + y), sleeve=True)
            _limb(near, (8 + x, 8 + y), ((6, 10), (6, 11), (7, 11))[i], ((3, 10), (3, 11), (6, 13))[i])
            _beads(near, *((1, 11), (1, 12), (6, 15))[i], n=2)
            a = figure(view, _part(LUNGE) if i < 2 else _part(STAND["side"]), (far, near), ph, up=(x, y), head=((1, 0), (2, 1), (1, 0))[i],
                       cloth={"amp": (0.5, 0.3, 1.4)[i], "n": (9, 7), "rise": (0.05, 0.0, 0.3)[i]}, wisps=False)
            if i == 1:
                a = _ghost(_faded(a, 0.5 + np.arange(W)[None, :] / 16), a, -5, 0, 0.7)
        else:
            s = 1 if view == "front" else -1
            legs = _front_legs(((0, 2), (2, 1), (0, 0))[i])
            y = (1, 2, 1)[i]
            if view == "front":
                hand = (7, 7, 11)[i] + y  # flung up behind him, then down
                _limb(near, (5, 8 + y), (3, 9 + y), (2, hand))
                _beads(near, 2, hand + 2, swing=(0, 0, 1)[i])
                _limb(near, (13, 8 + y), (15, 9 + y), (15, hand), sleeve=True)
            else:
                _limb(near, (13, 8 + y), (15, 10 + y), (15, 12 + y))
                _beads(near, 16, 14 + y, swing=(0, 1, 0)[i], n=2 if i == 1 else 3)
                _limb(near, (5, 8 + y), (3, 10 + y), (3, 12 + y), sleeve=True)
            a = figure(view, legs, (far, near), ph, up=(0, y), cloth={"amp": 0.8, "rise": (0.7, 0.9, 0.3)[i] * s}, wisps=False, end=2)
            if i == 1:
                behind = np.arange(H) if s > 0 else H - 1 - np.arange(H)
                a = _ghost(_faded(a, 0.6 + behind[:, None] / 18), a, 0, -3 * s, 0.7)
        if i == 2:
            _air(a, {"stone": PUFF})
        frames.append(a)
    return frames


# ---------------------------------------------------------------- death (side only)

KNEEL = (15, [".......SSSSSD.......",
              "......SSSSSSSD......",
              ".....SSSSSSSSDD.....",
              "...DBSSSSD.SSSD....."])
SEAT = (16, ["......SSSSSSSD......",
             "....SSSSDSSSSSDD....",
             "...BSSSDDDSSSDDBB..."])  # cross-legged: the knees wide, the bandaged feet drawn in
HEAPS = [(14, ["........SSS.........",
               ".......SSDSD........",
               "......SSSDSSD.......",
               "....SSSSDSSSDDD.....",
               "...SSSDDSSSDSSDDD..."]),
         (16, [".......SSSD.........",
               ".....SSSDSSSDD......",
               "..SSSSDDSSSSDSDDD..."])]


def _slack(a, x, y, down, along, tones="BBBSS"):
    """A cloth end without wind: it hangs down from (x, y), then lies on the ground to the left."""
    path = [(x, y + k) for k in range(down)] + [(x - k, y + down) for k in range(along)]
    for k, (px, py) in enumerate(path):
        C.put(a, px, py, LEG[tones[min(len(tones) - 1, k * len(tones) // len(path))]])
    return a


def _mist(a, x, top, bottom, phase, tones=("stone", "bone", "stone"), amp=1.6):
    """A wisp that curls upwards. No outline: it is air."""
    for y in range(top, bottom + 1):
        k = bottom - y
        px = int(math.floor(x + amp * min(1.0, k / 4) * math.sin(k * 0.75 + phase) + 0.5))
        _air(a, {tones[k % len(tones)]: [(px, y)]})
    return a


def death():
    """Struck; he staggers, kneels, sits down as in meditation; the wind stops, robe and sash fall slack, the light goes out;
    he drifts away as mist and leaves the robe, the blindfold and the beads."""
    far, near = C.new(W, H), C.new(W, H)
    _limb(far, (10, 8), (13, 7), (15, 5), sleeve=True)
    _limb(near, (7, 8), (4, 8), (2, 6))
    struck = figure("side", _part(STAND["side"]), (far, near), 1.0, up=(-1, 0), head=(-1, 0), cloth={"amp": 1.6, "n": (5, 4)}, wisps=False)
    frames = [C.outline(L.flash(struck, keep=("bg0", "gold", "amber", "stone_dark")), "amber")]

    # he staggers back, the string of beads breaks
    far, near = C.new(W, H), C.new(W, H)
    _limb(far, (10, 9), (13, 10), (14, 12), sleeve=True)
    _limb(near, (7, 9), (5, 11), (3, 11))
    a = figure("side", _part((12, STRIDE[0][:1] + LUNGE[1][1:])), (far, near), 2.4, up=(-1, 1), head=(0, 1), cloth={"amp": 1.4, "rise": 0.3}, wisps=False)
    frames.append(_air(a, {"bone": [(2, 14), (0, 13), (1, 16), (4, 17)]}))

    # on his knees, the head up
    far, near = C.new(W, H), C.new(W, H)
    _limb(far, (11, 11), (13, 13), (13, 15), sleeve=True)
    _limb(near, (8, 11), (7, 13), (8, 15))
    a = figure("side", _part(KNEEL), (far, near), 3.4, up=(0, 3), cloth={"amp": 1.0, "rise": -0.35, "n": (6, 5)}, wisps=False)
    frames.append(_air(a, {"bone": [(1, 18), (3, 17), (0, 16)]}))

    def seated(head, light, keep=None, mist=()):
        """Cross-legged, the hands on the knees; light: the two pixels under the blindfold; keep: he fades (a share per row)."""
        a = C.new(W, H)
        far, near = C.new(W, H), C.new(W, H)
        _limb(far, (11, 13), (13, 15), (14, 16), sleeve=True)
        _limb(near, (7, 13), (6, 15), (5, 16))
        body = C.new(W, H)
        for part in (far, _part(SEAT), _part((TORSO["side"][0], TORSO["side"][1][:4]), 0, 5)):
            C.paste(body, part, 0, 0)
        C.paste(body, _head("side", head, light), 0, 0)
        _over(body, near)
        body = _finish(body)
        if keep is not None:
            body = _faded(body, np.array(keep)[:, None])
        _slack(a, 6 + head[0], 3 + head[1], 18 - 3 - head[1], 5)
        a = _finish(a)
        C.paste(a, body, 0, 0)
        for args in mist:
            _mist(a, *args)
        return a

    frames.append(seated((0, 5), ("amber", "gold")))
    frames.append(seated((1, 6), ("stone", "ember"), mist=((3, 8, 15, 0.5), (16, 9, 14, 2.0))))
    fade = [0.45 if y < 12 else 0.7 if y < 15 else 1.0 for y in range(H)]
    frames.append(seated((1, 7), ("stone", "stone"), keep=fade, mist=((4, 4, 13, 1.5), (9, 1, 7, 0.0), (15, 5, 13, 3.0))))

    for i, mist in enumerate((((6, 3, 12, 2.4), (11, 0, 11, 0.8), (15, 3, 10, 4.0)), ((9, 5, 14, 3.4),))):
        a = _part(HEAPS[i])
        y = 13 if i == 0 else 15
        for x, t in enumerate("SBBBM"):  # the blindfold on the empty robe, its ends down to the ground
            C.put(a, 7 + x, y, LEG[t])
        _slack(a, 6, y, 18 - y, 5, "BBBS")
        for x in (15, 17) if i == 0 else (16, 18):
            C.put(a, x, 18, "bone")
        a = _finish(a)
        for args in mist:
            _mist(a, *args)
        frames.append(a)
    return frames


SPRITES = {f"monk_{name}{suffix}": (lambda fn=fn, view=view: fn(view))
           for view, suffix in (("side", ""), ("front", "_dn"), ("back", "_up"))
           for name, fn in (("idle", idle), ("run", run), ("parry", parry), ("dash", dash))}
SPRITES["monk_death"] = death
