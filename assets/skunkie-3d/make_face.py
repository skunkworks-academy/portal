"""Turn the approved front render of Skunkie into a clean, symmetric face texture
and a head silhouette for build_skunkie.py.  Run: python make_face.py skunkie-front.png
Writes skunkie-face.png and head-profile.json next to this script."""
import json, sys, os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
CX, X0, X1, Y0, Y1, S = 478, 308, 648, 170, 480, 4   # face axis and crop of the 1024px render
src = Image.open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'skunkie-front.png')).convert('RGBA')
a = np.array(src).astype(float)
# mirror the fuller (viewer's right) half so the face is symmetric
for x in range(X0, CX):
    a[:, x] = a[:, 2 * CX - x]
crop = Image.fromarray(a.astype(np.uint8)).crop((X0, Y0, X1, Y1))
big = crop.resize((crop.width * S, crop.height * S), Image.LANCZOS)
b = np.array(big).astype(float)
L = b[..., 0] * .3 + b[..., 1] * .59 + b[..., 2] * .11
L = np.array(Image.fromarray(L.astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.5))).astype(float)
H, W = L.shape
yy, xx = np.mgrid[0:H, 0:W]
def box(x0, x1, y0, y1):  # box in render pixels -> mask in texture pixels
    return (xx >= (x0 - X0) * S) & (xx < (x1 - X0) * S) & (yy >= (y0 - Y0) * S) & (yy < (y1 - Y0) * S)
eyes = box(2 * CX - 584, 2 * CX - 522, 315, 388) | box(522, 584, 315, 388)
nose = box(442, 514, 425, 455)
out = np.zeros((H, W, 3), np.uint8)
out[:] = (46, 46, 50)                      # charcoal fur
out[L > 135] = (236, 236, 234)             # white markings
out[(L < 40) & (eyes | nose)] = (10, 10, 12)  # glossy black eyes and nose
out = np.array(Image.fromarray(out).filter(ImageFilter.ModeFilter(7)))
# drop the anti-aliased rim (it carries the render's white background)
bg = np.array(Image.fromarray(((b[..., 3] > 128) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(15))) < 128
# grow the colours outward so the model's silhouette never samples the background
o = out.astype(float); known = ~bg
for _ in range(80):
    acc = np.zeros_like(o); n = np.zeros(known.shape)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        k = np.roll(known, (dy, dx), (0, 1)); acc += np.roll(o, (dy, dx), (0, 1)) * k[..., None]; n += k
    grow = ~known & (n > 0)
    o[grow] = acc[grow] / n[grow][:, None]; known = known | grow
o[~known] = (46, 46, 50)
o[:(235 - Y0) * S] = (46, 46, 50)  # crown above the blaze is plain fur (ears are modelled)
Image.fromarray(o.astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(HERE, 'skunkie-face.png'))
# half-width of the head (ears excluded) per render row, from the mirrored silhouette
alpha = a[..., 3] > 128
prof = {}
for y in range(Y0, 469):
    row = np.nonzero(alpha[y, CX:X1])[0]
    prof[y] = int(row.max()) if len(row) else 0
json.dump({'cx': CX, 'crop': [X0, Y0, X1, Y1], 'half': prof}, open(os.path.join(HERE, 'head-profile.json'), 'w'))
print('ok', W, H)
