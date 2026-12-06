# 水浒大富翁大棋盘的「真实地理」地图（§15.42，负责人 2026-12-06）：
# 按各地大致的经纬度（远处往里收、扎堆处拉开）摆 40 格，连成环路，再铺湖、河、海，撒山、林、石头，写上山河的名字。
# 产物 src/game/fuweng/geo-map.json（随代码打包，地图画法见 src/game/fuweng/board.ts）。改了这里重新跑：
#   python3 tools/fuweng-geo-map.py
# 格子号顺序必须和 src/rules/fuweng/board.ts 的 BIG_BOARD 一致（JSON 里存了地名，读的时候会核对）。
import json, math, os, random

HW, HH = 45, 23  # 等距格子半宽、半高（src/game/iso.ts）
NAMES = ['梁山泊', '石碣村', '江湖传闻', '祝家庄', '二龙山', '清风寨', '青州', '桃花山', '锦囊', '登州',
         '江湖传闻', '蓟州', '沧州', '牢城营', '曾头市', '高唐州', '锦囊', '阳谷县', '景阳冈', '大名府',
         '江湖传闻', '史家村', '少华山', '华州', '锦囊', '十字坡酒店', '孟州', '快活林', '官府课税', '东京',
         '吃官司', '江湖传闻', '揭阳镇', '浔阳楼', '江州', '无为军', '芒砀山', '黄泥冈', '东溪村', '朱贵酒店']
# 每格的位置（屏幕像素：东 +x、南 +y；梁山泊湖心在原点附近）
POS = [(40, 150), (250, -110), (430, -210), (610, -260), (800, -160), (990, -250), (1010, -450), (1200, -370),
       (1380, -520), (1560, -720), (1110, -1060), (640, -1400), (420, -1150), (380, -960), (330, -780), (190, -600),
       (10, -480), (-170, -390), (-340, -520), (-560, -420), (-900, -230), (-1300, -60), (-1500, 90), (-1420, 310),
       (-1240, 340), (-1060, 260), (-900, 190), (-740, 280), (-610, 390), (-470, 510), (-400, 730), (-300, 960),
       (-200, 1220), (-40, 1380), (140, 1330), (480, 1100), (210, 770), (-60, 560), (-200, 370), (-240, 160)]
LAKE = ((0, -40), 230, 130)  # 梁山泊（八百里水泊）：中心、东西半径、南北半径
RIVERS = {
    '黄河': [(-1800, 120), (-1350, 150), (-1100, 90), (-820, 60), (-560, 330), (-420, 120), (-380, -280), (-200, -700), (100, -1000), (450, -1250), (800, -1330)],
    '长江': [(-1000, 1260), (-500, 1170), (-150, 1190), (120, 1220), (450, 1230), (800, 1060), (1200, 940)],
}
SEA = [(720, -1900), (2200, -1900), (2200, 1800), (1050, 1800), (1000, 900), (1300, 420), (1520, 30), (1780, -380),
       (1820, -640), (1640, -860), (1320, -760), (1000, -820), (760, -1120), (700, -1350)]
# 山：名字、中心、半径（像素）、高低（越大悬崖越多）
MOUNTAINS = [('泰山', (560, -430), 150, 2), ('太行山', (-800, -1000), 260, 2), ('太行山', (-950, -650), 200, 1),
             ('华山', (-1520, 580), 190, 2), ('嵩山', (-850, 560), 150, 1), ('庐山', (330, 1560), 150, 1),
             ('燕山', (230, -1640), 220, 1), ('沂山', (1150, -100), 130, 1), ('芒砀山', (380, 760), 90, 0),
             ('景阳冈', (-330, -700), 110, 0), ('黄泥冈', (-60, 720), 80, 0), ('少华山', (-1650, 330), 120, 1),
             ('二龙山', (830, 20), 100, 0), ('桃花山', (1330, -250), 90, 0), ('揭阳岭', (-420, 1400), 110, 0)]
FORESTS = [('野猪林', (-150, -920), 170), ('景阳冈', (-450, -620), 120), ('黄泥冈', (100, 600), 90),
           ('', (900, -700), 160), ('', (-1150, 700), 200), ('', (700, 400), 220), ('', (-650, -1350), 150),
           ('', (-1600, -300), 200), ('', (700, 1500), 150), ('', (-700, 1000), 160), ('', (1300, -1000), 0)]
LABELS = [('黄河', (-620, -40), 'water'), ('黄河', (40, -1000), 'water'), ('长江', (-640, 1250), 'water'), ('长江', (900, 1080), 'water'),
          ('渤 海', (1250, -1350), 'sea'), ('东 海', (1700, 500), 'sea'), ('八百里水泊', (-30, -215), 'lake')]
# 整体缩放（负责人 2026-12-06：八人地图太大，缩小一点）：上面的位置都按原来的大小写，这里统一乘 K
K = 0.75
sc = lambda p: (round(p[0] * K), round(p[1] * K))
POS = [sc(p) for p in POS]
LAKE = (sc(LAKE[0]), round(LAKE[1] * K), round(LAKE[2] * K))
RIVERS = {n: [sc(p) for p in r] for n, r in RIVERS.items()}
SEA = [sc(p) for p in SEA]
MOUNTAINS = [(n, sc(c), round(r * K), h) for n, c, r, h in MOUNTAINS]
FORESTS = [(n, sc(c), round(r * K)) for n, c, r in FORESTS]
LABELS = [(n, sc(c), k) for n, c, k in LABELS]
# 景物（原版地上物图块：[图块, 高度, 图块, 高度 …]）
PINE = [[835, 0, 836, 64]]
TREES = [[33, 0, 34, 64], [31, 0, 32, 64], [822, 0, 821, 64], [833, 0, 834, 64], [825, 0, 826, 64], [827, 0, 828, 64]]
BIG_TREES = [[60, 0, 61, 64, 62, 128], [44, 0, 45, 64, 46, 128]]
ROCKS = [[510, 0], [509, 0], [513, 0], [511, 0], [512, 0], [520, 0], [521, 0], [516, 0, 517, 64], [66, 0]]
CLIFFS = [[99, 0, 100, 64, 101, 128], [116, 0, 117, 64], [109, 0, 110, 64], [96, 0, 97, 64, 98, 128], [104, 0, 105, 64, 106, 128]]
SHRUBS = [[10, 0], [9, 0], [205, 0], [206, 0], [207, 0], [12, 0]]
GRASS = [[813, 0], [498, 0], [1, 0], [2, 0], [499, 0], [815, 0], [816, 0]]

rnd = random.Random(1042)
cell = lambda sx, sy: (round((sx / HW + sy / HH) / 2), round((sy / HH - sx / HW) / 2))
scr = lambda x, y: ((x - y) * HW, (x + y) * HH)
assert len(NAMES) == len(POS) == 40
stand = [cell(*p) for p in POS]
assert len(set(stand)) == 40, '两格挤在同一个格子上'


def line(a, b):
    """两格之间的路：4 连通，每一步挑离直线最近的走法"""
    (x0, y0), (x1, y1) = a, b
    out, x, y = [a], x0, y0
    L = math.hypot(x1 - x0, y1 - y0)
    while (x, y) != (x1, y1):
        best = None
        for dx, dy in ((1 if x1 > x else -1 if x1 < x else 0, 0), (0, 1 if y1 > y else -1 if y1 < y else 0)):
            if not dx and not dy:
                continue
            nx, ny = x + dx, y + dy
            d = abs((x1 - x0) * (y0 - ny) - (x0 - nx) * (y1 - y0)) / L
            if best is None or d < best[0] - 1e-9:
                best = (d, nx, ny)
        x, y = best[1], best[2]
        out.append((x, y))
    return out


road = set()
for i in range(40):
    road.update(line(stand[i], stand[(i + 1) % 40]))
occ = set(road)
# 地块 2 × 2：贴着棋子站的格子，避开路和别的地块；尽量摆在棋子后面（屏幕上方），离路远一点
CAND = [(1, -1), (-1, -2), (0, -2), (-2, 0), (-2, -1), (1, 0), (-2, -2), (1, -2), (0, 1), (-1, 1), (-2, 1), (1, 1)]
lots = []
for i in range(40):
    x, y = stand[i]
    best = None
    for k, (dx, dy) in enumerate(CAND):
        cs = [(x + dx + a, y + dy + b) for a in (0, 1) for b in (0, 1)]
        if any(c in occ for c in cs):
            continue
        cy = scr(x + dx + 0.5, y + dy + 0.5)[1] - scr(x, y)[1]
        near = sum(1 for c in cs for d in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (c[0] + d[0], c[1] + d[1]) in road)
        score = cy / HH + near * 0.6 + k * 0.01
        if best is None or score < best[0]:
            best = (score, (x + dx, y + dy), cs)
    assert best, f'{NAMES[i]} 旁边摆不下地块'
    lots.append(best[1])
    occ.update(best[2])
# 地块、站的格子四周空一圈，不种树不放石头
keep = set()
for c in occ:
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            keep.add((c[0] + dx, c[1] + dy))

xs = [p[0] for p in POS]
ys = [p[1] for p in POS]
X0, X1, Y0, Y1 = min(xs) - 260, max(xs) + 260, min(ys) - 330, max(ys) + 220


def inpoly(px, py, poly):
    c = False
    for i in range(len(poly)):
        (ax, ay), (bx, by) = poly[i], poly[i - 1]
        if (ay > py) != (by > py) and px < (bx - ax) * (py - ay) / (by - ay) + ax:
            c = not c
    return c


def segd(px, py, a, b):
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


terrain = {}
for x in range(-120, 120):
    for y in range(-120, 120):
        sx, sy = scr(x, y)
        # 画面矩形外面再多铺一圈，裁掉以后边缘是直的
        if not (X0 - HW <= sx <= X1 + HW and Y0 - HH <= sy <= Y1 + HH):
            continue
        if (x, y) in road:
            t = 'R'
        elif (x, y) in occ:
            t = '.'
        else:
            (lx, ly), rx, ry = LAKE
            if ((sx - lx) / rx) ** 2 + ((sy - ly) / ry) ** 2 <= 1:
                t = 'L'
            elif inpoly(sx, sy, SEA):
                t = 'W'
            elif any(segd(sx, sy, r[j], r[j + 1]) < 36 for r in RIVERS.values() for j in range(len(r) - 1)):
                t = 'W'
            else:
                t = '.'
        terrain[(x, y)] = t

deco = {}


def put(c, stack):
    if c in terrain and terrain[c] == '.' and c not in keep and c not in deco:
        deco[c] = stack


hall = cell(*LAKE[0])
for name, (mx, my), r, high in MOUNTAINS:
    for c, t in terrain.items():
        sx, sy = scr(*c)
        d = math.hypot((sx - mx) / r, (sy - my) / (r * 0.8))
        if d > 1:
            continue
        p = rnd.random()
        if high and d < 0.45 and p < 0.75:
            put(c, rnd.choice(CLIFFS))
        elif d < 0.8 and p < 0.55:
            put(c, rnd.choice(ROCKS if p < 0.35 else PINE))
        elif p < 0.35:
            put(c, rnd.choice(PINE + SHRUBS))
for name, (fx, fy), r in FORESTS:
    for c, t in terrain.items():
        sx, sy = scr(*c)
        d = math.hypot((sx - fx) / max(r, 1), (sy - fy) / (max(r, 1) * 0.8))
        if d <= 1 and rnd.random() < 0.6 - d * 0.3:
            put(c, rnd.choice(PINE * 3 + TREES + BIG_TREES))
# 其余的草地上零星撒一点树、灌木、草，水边多些草
for c, t in sorted(terrain.items()):
    if t != '.':
        continue
    wet = any(terrain.get((c[0] + dx, c[1] + dy)) in ('W', 'L') for dx in (-1, 0, 1) for dy in (-1, 0, 1))
    p = rnd.random()
    if wet and p < 0.3:
        put(c, rnd.choice(GRASS[:5]))
    elif p < 0.03:
        put(c, rnd.choice(TREES + PINE))
    elif p < 0.06:
        put(c, rnd.choice(SHRUBS))
    elif p < 0.12:
        put(c, rnd.choice(GRASS))
deco.pop(hall, None)

mx0 = min(x for x, y in terrain)
my0 = min(y for x, y in terrain)
W = max(x for x, y in terrain) - mx0 + 1
H = max(y for x, y in terrain) - my0 + 1
o = scr(mx0, my0)  # 新原点（左上格）在旧坐标里的屏幕位置
sh = lambda c: [c[0] - mx0, c[1] - my0]
out = {
    '说明': '由 tools/fuweng-geo-map.py 生成，不要手改',
    'names': NAMES,
    'w': W, 'h': H,
    # 地图画面的像素矩形（以新原点那一格的中心为 0）
    'view': [X0 - o[0], Y0 - o[1], X1 - X0, Y1 - Y0],
    'rows': [''.join(terrain.get((x, y), ' ') for x in range(mx0, mx0 + W)) for y in range(my0, my0 + H)],
    'stand': [sh(c) for c in stand],
    'lot': [sh(c) for c in lots],
    'hall': sh(hall),
    'deco': [[*sh(c), *s] for c, s in sorted(deco.items(), key=lambda kv: (kv[0][0] + kv[0][1], kv[0][0]))],
    'labels': [[n, round((sx - o[0]) * 1), round((sy - o[1]) * 1), k] for n, (sx, sy), k in LABELS]
             + [[n, round(mx - o[0]), round(my - o[1] - 10), 'mountain'] for n, (mx, my), r, h in MOUNTAINS if h and n not in ('少华山',)]
             + [[n, round(fx - o[0]), round(fy - o[1]), 'forest'] for n, (fx, fy), r in FORESTS if n == '野猪林'],
}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'game', 'fuweng', 'geo-map.json')
with open(path, 'w') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print(f'{W} × {H} 格，画面 {X1 - X0} × {Y1 - Y0} 像素，景物 {len(deco)} 处 → {os.path.relpath(path)}')
