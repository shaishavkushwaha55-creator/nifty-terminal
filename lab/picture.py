# picture.py <days.json> <out.png> [minutes per candle] : candles and volume, one row a day
import json, sys
from PIL import Image, ImageDraw
days = json.load(open(sys.argv[1])); k = int(sys.argv[3]) if len(sys.argv) > 3 else 5; W, H, V = 1500, 300, 50
im = Image.new('RGB', (W, (H + V + 24) * len(days)), '#0f1117'); g = ImageDraw.Draw(im)
for r, day in enumerate(days):
    c = [[day[i][0], max(x[1] for x in day[i:i+k]), min(x[2] for x in day[i:i+k]), day[min(i+k, len(day))-1][3], sum(x[4] for x in day[i:i+k])] for i in range(0, len(day), k)]
    hi, lo, vm, y0 = max(x[1] for x in c), min(x[2] for x in c), max(x[4] for x in c), r * (H + V + 24); w = W / (len(c) + 3); Y = lambda p: y0 + 14 + (hi - p) / (hi - lo) * (H - 20)
    for p in range(int(lo // 50 + 1) * 50, int(hi) + 1, 50): g.line([(0, Y(p)), (W, Y(p))], fill='#1d212b'); g.text((W - 40, Y(p) - 6), str(p), fill='#6b7280')
    for i, x in enumerate(c):
        col = '#2ec4a6' if x[3] >= x[0] else '#ff5c72'; cx = (i + 0.5) * w; g.line([(cx, Y(x[1])), (cx, Y(x[2]))], fill=col); a, b = sorted((Y(x[0]), Y(x[3]))); g.rectangle([cx - w * 0.36, a, cx + w * 0.36, max(b, a + 1)], fill=col); h = x[4] / vm * V; g.rectangle([cx - w * 0.36, y0 + H + V - h, cx + w * 0.36, y0 + H + V], fill='#33405a')
    g.text((6, y0 + 2), f'day {r + 1}   range {hi - lo:.0f}   lots {sum(x[4] for x in c):,.0f}', fill='#c9ced8')
im.save(sys.argv[2])
