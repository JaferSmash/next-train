# Draws the app icon: a mosquito with a line through it. Usage: python3 tools/icon.py app/res/mipmap/ic.png
import sys
from PIL import Image, ImageDraw
k = 4; S = 192 * k; im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im); W = (255, 255, 255, 255); G = (31, 111, 74, 255)
p = lambda *v: [x * k for x in v]
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=44 * k, fill=G)
wing = Image.new('RGBA', (S, S), (0, 0, 0, 0)); w = ImageDraw.Draw(wing); w.ellipse(p(84, 34, 108, 92), fill=(255, 255, 255, 150))
for a in (62, -62): im.alpha_composite(wing.rotate(a, center=p(96, 88)))
d.ellipse(p(88, 84, 104, 146), fill=W); d.ellipse(p(84, 70, 108, 98), fill=W); d.ellipse(p(87, 52, 105, 72), fill=W)
d.line(p(96, 54, 96, 28), fill=W, width=4 * k)
for s in (-1, 1):
    for y0, x1, y1, x2, y2 in ((78, 34, 58, 50, 34), (86, 44, 104, 56, 132), (94, 30, 122, 36, 158)):
        d.line(p(96, y0, 96 + s * x1, y1, 96 + s * x2, y2), fill=W, width=4 * k, joint='curve')
im.resize((192, 192), Image.LANCZOS).save(sys.argv[1])
