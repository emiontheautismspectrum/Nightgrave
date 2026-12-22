"""Deterministic shelf packer producing a Phaser 3 'JSON hash' atlas.

Frames are sorted by height and placed first-fit into shelves (a frame goes into the first shelf that still has room
for it, so the ends of earlier rows are filled). Frames whose name starts with one of `trim` are stored TRIMMED to
their opaque bounding box (Phaser restores the full frame from `spriteSourceSize` / `sourceSize`, so origins and
positions are unchanged); every other frame keeps its full rectangle, as before. Frames whose name starts with one of
`fill` are placed last, each at the first free spot (top to bottom, left to right) of what the shelves leave empty.
The height is the power of two that holds the shelves, never less than `min_height` (a taller atlas moves no frame: the
room is at the bottom).
"""
import numpy as np

from . import canvas as C

PAD = 1


def _bbox(f):
    op = f != C.T
    if not op.any():
        return 0, 0, f.shape[1], f.shape[0]
    ys = np.flatnonzero(op.any(axis=1))
    xs = np.flatnonzero(op.any(axis=0))
    return int(xs[0]), int(ys[0]), int(xs[-1] - xs[0] + 1), int(ys[-1] - ys[0] + 1)


def _first_free(used, w, h):
    """Top-left corner (x, y) of the first free w x h box in `used` (bool array), or None. Summed-area table."""
    s = np.zeros((used.shape[0] + 1, used.shape[1] + 1), dtype=np.int32)
    s[1:, 1:] = used.cumsum(0).cumsum(1)
    if used.shape[0] < h or used.shape[1] < w:
        return None
    box = s[h:, w:] - s[:-h, w:] - s[h:, :-w] + s[:-h, :-w]
    hit = np.argwhere(box == 0)
    return (int(hit[0][1]), int(hit[0][0])) if len(hit) else None


def pack(sheets, width=256, trim=(), fill=(), min_height=1):
    """sheets: dict name -> list of frames. Returns (atlas_array, json_dict)."""
    items = []
    late = []
    for name, frames in sheets.items():
        for i, f in enumerate(frames):
            box = _bbox(f) if name.startswith(tuple(trim)) and trim else (0, 0, f.shape[1], f.shape[0])
            (late if fill and name.startswith(tuple(fill)) else items).append((f"{name}_{i}", f, box))
    for part in (items, late):
        part.sort(key=lambda it: (-it[2][3], -it[2][2], it[0]))
    shelves = []  # [y, height, next x]
    placed = []
    y_next = 0
    for key, f, (bx, by, bw, bh) in items:
        for sh in shelves:
            if sh[1] >= bh and sh[2] + bw + PAD <= width:
                break
        else:
            sh = [y_next, bh, 0]
            shelves.append(sh)
            y_next += bh + PAD
        placed.append((key, f, sh[2], sh[0], (bx, by, bw, bh)))
        sh[2] += bw + PAD
    height = y_next - PAD
    hp = 1
    while hp < max(height, min_height):
        hp *= 2
    if late:
        used = np.zeros((hp + PAD, width + PAD), dtype=bool)  # the padding of the last row / column may hang out
        for _, _, fx, fy, (_, _, bw, bh) in placed:
            used[max(0, fy - PAD):fy + bh + PAD, max(0, fx - PAD):fx + bw + PAD] = True
        for key, f, (bx, by, bw, bh) in late:
            at = _first_free(used[:hp, :width], bw, bh)
            assert at, f"{key} does not fit in the {width} x {hp} atlas"
            fx, fy = at
            placed.append((key, f, fx, fy, (bx, by, bw, bh)))
            used[max(0, fy - PAD):fy + bh + PAD, max(0, fx - PAD):fx + bw + PAD] = True
            height = max(height, fy + bh)
    atlas = C.new(width, hp)
    frames = {}
    for key, f, fx, fy, (bx, by, bw, bh) in sorted(placed, key=lambda p: p[0]):
        h, w = f.shape
        atlas[fy:fy + bh, fx:fx + bw] = f[by:by + bh, bx:bx + bw]
        frames[key] = {
            "frame": {"x": fx, "y": fy, "w": bw, "h": bh},
            "rotated": False, "trimmed": (bw, bh) != (w, h),
            "spriteSourceSize": {"x": bx, "y": by, "w": bw, "h": bh},
            "sourceSize": {"w": w, "h": h},
        }
    meta = {"app": "nightgrave tools/gen_assets.py", "version": "1", "image": "nightgrave.png",
            "format": "RGBA8888", "size": {"w": width, "h": hp}, "scale": "1", "usedHeight": height}
    return atlas, {"frames": frames, "meta": meta}
