"""黄狗图条：把 packs/mainline/sprites/wolf/ 的狼按亮度换成原版 Default.pal 的黄褐色阶（160–173），写到 sprites/dog/。
轮廓黑线（亮度 ≤ 12）和影子（第 159 色）不动。用法：python3 tools/recolor-dog.py"""
import json, os, shutil
from PIL import Image

src, dst = 'packs/mainline/sprites/wolf', 'packs/mainline/sprites/dog'
pal = json.load(open('gamedata/tables/palette.json'))
shadow = tuple(pal[159])
ramp = [tuple(pal[i]) for i in range(173, 159, -1)]  # 暗 → 亮
os.makedirs(dst, exist_ok=True)
for f in sorted(os.listdir(src)):
    if not f.endswith('.png'):
        shutil.copy(os.path.join(src, f), os.path.join(dst, f))
        continue
    im = Image.open(os.path.join(src, f)).convert('RGBA')
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0 or (r, g, b) == shadow:
                continue
            l = (r * 30 + g * 59 + b * 11) // 100
            if l <= 12:
                continue
            t = min(max((l - 15) / 128, 0), 1)
            px[x, y] = ramp[round(t * (len(ramp) - 1))] + (a,)
    im.save(os.path.join(dst, f), optimize=True)
