"""Pack the v4 Skunkie frames (turnaround, dance, ladder and rocket) into one WebGL atlas.

Run: python scripts/build-skunkie-atlas-v4.py
Sources are generated strips in assets/skunkie-motion-v4 (transparent PNG, one row of
poses each). Figures are cut at the empty columns between them; touching figures are cut
at the emptiest column. Draws no artwork: it only cuts, mirrors, scales and places frames.
Writes public/assets/skunkie/skunkie-atlas-v4.webp and skunkie-atlas-v4.json.
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'assets/skunkie-motion-v4'
OUT = ROOT / 'public/assets/skunkie'
CW, CH, COLS, BASE = 400, 640, 8, 624  # cell size, atlas columns, feet line in a cell

def split(path, n):
    im = Image.open(path).convert('RGBA'); a = np.array(im)[..., 3]
    dens = (a > 24).sum(0); col = dens > 2
    runs, x, W = [], 0, len(col)
    while x < W:
        if col[x]:
            s = x
            while x < W and col[x]: x += 1
            runs.append([s, x])
        x += 1
    while len(runs) > n:  # rejoin specks split off a figure
        gaps = [runs[i + 1][0] - runs[i][1] for i in range(len(runs) - 1)]
        i = int(np.argmin(gaps)); runs[i][1] = runs[i + 1][1]; del runs[i + 1]
    med = float(np.median([e - s for s, e in runs]))
    cut = []
    for s, e in runs:  # a run holding touching figures is cut at its emptiest columns
        k = max(1, round((e - s) / med)) if len(runs) < n else 1
        edges = [s]
        for j in range(1, k):
            c = s + (e - s) * j // k; w = (e - s) // (3 * k)
            edges.append(c - w + int(np.argmin(dens[c - w:c + w])))
        edges.append(e)
        cut += [(edges[i], edges[i + 1]) for i in range(k)]
    assert len(cut) == n, f'{path.name}: expected {n} figures, found {len(cut)}'
    frames = []
    for s, e in cut:
        f = keep_main(im.crop((s, 0, e, im.height)))
        rows = np.nonzero((np.array(f)[..., 3] > 24).sum(1))[0]
        cols = np.nonzero((np.array(f)[..., 3] > 24).sum(0))[0]
        frames.append(f.crop((cols[0], rows[0], cols[-1] + 1, rows[-1] + 1)))
    return frames

def keep_main(f):
    """Drop specks and slivers of a neighbouring figure: keep the large connected parts."""
    a = np.array(f)
    small = np.array(Image.fromarray(a[..., 3]).resize((max(1, f.width // 4), max(1, f.height // 4)))) > 24
    h, w = small.shape
    label = np.zeros((h, w), int); sizes = [0]
    for y in range(h):
        for x in range(w):
            if small[y, x] and not label[y, x]:
                n = len(sizes); stack = [(y, x)]; label[y, x] = n; count = 0
                while stack:
                    cy, cx = stack.pop(); count += 1
                    for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                        if 0 <= ny < h and 0 <= nx < w and small[ny, nx] and not label[ny, nx]:
                            label[ny, nx] = n; stack.append((ny, nx))
                sizes.append(count)
    keep = [i for i, c in enumerate(sizes) if i and c >= .12 * max(sizes)]
    mask = np.isin(label, keep).astype(np.uint8) * 255
    mask = np.array(Image.fromarray(mask).resize(f.size).point(lambda v: 255 if v else 0))
    a[..., 3] = np.minimum(a[..., 3], mask)
    return Image.fromarray(a)

turn_front = split(SRC / 'turn-front.png', 4)        # 0, 45, 90, 135 degrees
between = split(SRC / 'turn-between.png', 4)        # 22.5, 67.5, 112.5, 157.5 degrees
back = split(SRC / 'turn-a.png', 6)[5]                # 180 degrees
mirror = ImageOps.mirror
near = [turn_front[0], between[0], turn_front[1], between[1], turn_front[2], between[2], turn_front[3], between[3]]
SETS = {
    # sixteen views, 22.5 degrees apart; the far side is the near side mirrored
    'turn': near + [back] + [mirror(f) for f in near[:0:-1]],
    'dance': split(SRC / 'dance.png', 6),
    'slide': split(SRC / 'slide.png', 4),
    'climb': split(SRC / 'climb.png', 4),
    'rocket': split(SRC / 'rocket.png', 4),
}
# One scale per set: standing sets match a 520px standing height, the others fit the cell.
STAND = 520
def scale_for(name, frames):
    if name == 'turn':
        return None  # each view is scaled to the standing height
    if name == 'dance':
        return STAND / 830  # same generator scale as the turnaround, whose standing height is 830px
    return min((CH - 24) / max(f.height for f in frames), (CW - 16) / max(f.width for f in frames))

atlas_frames, sets, i = [], {}, 0
for name, frames in SETS.items():
    s = scale_for(name, frames)
    sets[name] = []
    for f in frames:
        k = (STAND / f.height) if s is None else s
        k = min(k, (CW - 8) / f.width, (CH - 8) / f.height)
        g = f.resize((max(1, round(f.width * k)), max(1, round(f.height * k))), Image.LANCZOS)
        cell = Image.new('RGBA', (CW, CH))
        x = (CW - g.width) // 2
        y = BASE - g.height if name in ('turn', 'dance') else (CH - g.height) // 2
        cell.alpha_composite(g, (x, max(0, y)))
        atlas_frames.append(cell); sets[name].append(i); i += 1
NOTES = {'turn': 'sixteen views 22.5 degrees apart, starting front and turning to his left'}

def write(name, keep):
    """Pack the chosen sets into name.webp and name.json."""
    cells, out = [], {}
    for set_name in keep:
        out[set_name] = []
        for k in sets[set_name]:
            out[set_name].append(len(cells)); cells.append(atlas_frames[k])
    rows = -(-len(cells) // COLS)
    atlas = Image.new('RGBA', (COLS * CW, rows * CH))
    for n, cell in enumerate(cells):
        atlas.alpha_composite(cell, ((n % COLS) * CW, (n // COLS) * CH))
    atlas.save(OUT / f'{name}.webp', quality=82, method=6)
    json.dump({'cell': [CW, CH], 'columns': COLS, 'rows': rows, 'frames': len(cells),
               'baseline': BASE, 'sets': out, 'notes': NOTES},
              open(OUT / f'{name}.json', 'w'), indent=1)
    print(name, 'frames', len(cells), 'atlas', atlas.size, out)

OUT.mkdir(parents=True, exist_ok=True)
write('skunkie-atlas-v4', list(sets))           # every set
write('skunkie-atlas-v4-site', ['turn', 'rocket'])  # just what skunkworksau.com plays
