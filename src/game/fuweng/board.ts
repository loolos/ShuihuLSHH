// 水浒大富翁的棋盘【新：负责人 2026-12-03】：用原版地图图块画成一张等距小地图，州县、酒店、山寨摆原版地图上截下来缩小的建筑，
// 棋子是好汉的人物小人（走路动画）。纯 Canvas 2D，不经过 Phaser。设计见 docs/design/15.42.md。
import { mapFromJson, cropMap, type MapJson } from '../../formats/map.ts';
import type { Frame } from '../../formats/image.ts';
import { recolorLut, type RecolorGroup } from '../../packs/recolor.ts';
import { BIG_BOARD, BIG_BOARD_V1, BOARD, GROUP_COLORS, inWater, RUAN_WATER, SMALL_BOARD_V1, levelName, pts, type GameState, type HeroId, zoneOf } from '../../rules/fuweng/index.ts';
import { frameToCanvas, manClassOf, type Assets } from '../assets.ts';
import { cellToWorld, worldToCell, HALF_H, HALF_W } from '../iso.ts';
import { packFaceUrl } from '../packs.ts';
import { idleAction } from '../sprites.ts';
import { STAMPS, type StampId } from './stamps.ts';
import shiqianClass from '../../../packs/mainline/classes/shiqian.json';
import huarongClass from '../../../packs/mainline/classes/huarong.json';
import geoMapJson from './geo-map.json';

/**
 * 大棋盘的地图照真实地理画（负责人 2026-12-06），由 tools/fuweng-geo-map.py 生成：
 * rows = 每格地形（R 路、. 草地、L 湖、W 河海、空格 = 画面外），stand / lot = 每块地棋子站的格子和 2 × 2 地块左上格，
 * deco = 景物 [x, y, 图块, 高度, …]，labels = 山河名字 [字, 像素 x, 像素 y, 种类]，view = 画面矩形 [x, y, 宽, 高]（像素，以 (0, 0) 格中心为原点）。
 */
interface GeoMap {
  names: string[];
  w: number;
  h: number;
  view: [number, number, number, number];
  rows: string[];
  stand: [number, number][];
  lot: [number, number][];
  hall: [number, number];
  deco: number[][];
  labels: [string, number, number, string][];
}
const GEO = geoMapJson as unknown as GeoMap;
/** 现在用的是不是照地理画的大棋盘 */
const isGeo = () => BOARD === BIG_BOARD;

// 路用浅色石板（负责人 2026-12-06：原来的黄土路 29 在草地上不显眼）
const ROAD = 62, GRASS = 81, WATER = 314, STONE = 278;
/** 每边几步（小棋盘 7、大棋盘 10）；棋盘边长（格）N：角 3 格，每边 SIDE - 1 块地各 2 格宽，3 格深（外面一格是路，里面 2 × 2 是地块） */
let SIDE = 7, N = 18;
/** 格子范围（正方形棋盘 = N × N；地理地图 = GEO.w × GEO.h）和湖心岛的格子 */
let GW = 18, GH = 18, HALL = { x: 8.5, y: 8.5 };
/** 世界坐标范围（地图像素）：左右各 N 格半宽，上面给最上一排的楼留出高度 */
let WX0 = 0, WY0 = -190, WORLD_W = 0, WORLD_H = 0;

/** 好汉的人物小人：原版职业的动画，或扩展包的 3D 渲染图条 */
type Look = { kind: 'man'; cls: number; recolor?: RecolorGroup[] } | { kind: 'sheet'; sheet: string };
const LOOKS: Record<HeroId, Look> = {
  songjiang: { kind: 'man', cls: 6 },
  wuyong: { kind: 'man', cls: 10 },
  linchong: { kind: 'man', cls: 11 },
  luzhishen: { kind: 'man', cls: 16 },
  chaijin: { kind: 'man', cls: 26 },
  // 时迁借白胜（4 号）的动画换色，同扩展包 mainline 的时迁
  shiqian: { kind: 'man', cls: 4, recolor: (shiqianClass as unknown as { sprite: { recolor: RecolorGroup[] } }).sprite.recolor },
  wusong: { kind: 'sheet', sheet: 'wusong' },
  daizong: { kind: 'sheet', sheet: 'daizong' },
  // 花荣同扩展包 mainline：借弓箭手（34 号）的动画换色；李逵用扩展包的 3D 渲染图条
  huarong: { kind: 'man', cls: 34, recolor: (huarongClass as unknown as { sprite: { recolor: RecolorGroup[] } }).sprite.recolor },
  likui: { kind: 'sheet', sheet: 'likui' },
  // 阮氏三雄用原版阮小二（7 号）的动画
  ruan: { kind: 'man', cls: 7 },
};
/** 扩展包图条：每帧 160 × 160，脚底锚点 (80, 120)，正面 / 背面两条，另两个朝向水平镜像 */
const SHEET = { w: 160, h: 160, ax: 80, ay: 120, frames: 8, walkMs: 167, idleMs: 150 };
const WALK_MS = 120;
/** 棋子比地图原比例放大一些（建筑缩小了，人要看得清） */
const TOKEN_K = 1.3;

/** 一块地在 SIDE + 1 段里的格子起点和长度：两头的角 3 格，当中 2 格 */
const span = (s: number): [number, number] => (s === 0 ? [0, 3] : s === SIDE ? [N - 3, 3] : [3 + 2 * (s - 1), 2]);

/**
 * 第 i 块地在 (SIDE + 1) × (SIDE + 1) 外圈上的行列（梁山泊在右下角，沿底边往左走）。
 * 按真实方位排的棋盘（2026-12-06 以后的小棋盘、大棋盘的格子图）要从南角往东（屏幕右边）走，行列对调（镜像）；旧存档的排法不对调。
 */
/** 靖康以后地名牌上的「战区 N 月」「废墟」（§15.43） */
export function warTag(s: GameState, i: number): string {
  const f = s.fronts?.find((x) => x.tiles.includes(i));
  if (f) return `战 宋${pts(f.song)}:金${pts(f.jin)} 剩${Math.ceil(f.left)}月`;
  if (s.ruin?.[i]) return '废墟';
  return '';
}
/** 在战区里（地名牌描战火色） */
export const inFront = (s: GameState, i: number) => !!s.fronts?.some((f) => f.tiles.includes(i));

export function tileCell(i: number): [row: number, col: number] {
  const S = BOARD.length / 4;
  const rc: [number, number] = i < S ? [S, S - i] : i < 2 * S ? [S - (i - S), 0] : i < 3 * S ? [0, i - 2 * S] : [i - 3 * S, S];
  return BOARD === SMALL_BOARD_V1 || BOARD === BIG_BOARD_V1 ? rc : [rc[1], rc[0]];
}
/** 现在的棋盘每边几步（格子棋盘排版用） */
export const boardSide = () => BOARD.length / 4;

interface Spot {
  /** 地块占的格子范围 */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** 棋子站的格子（路上） */
  stand: { x: number; y: number };
  /** 建筑摆的 2 × 2 地块左上格 */
  lot: { x: number; y: number };
}

function spotOf(i: number): Spot {
  const [r, c] = tileCell(i);
  const [x0, w] = span(c), [y0, h] = span(r);
  // 路在外圈：x 或 y 贴着棋盘边
  const outX = c === 0 ? 0 : c === SIDE ? N - 1 : null;
  const outY = r === 0 ? 0 : r === SIDE ? N - 1 : null;
  const stand = { x: outX ?? x0 + (w - 1) / 2, y: outY ?? y0 + (h - 1) / 2 };
  const lot = { x: c === 0 ? 1 : c === SIDE ? N - 3 : x0, y: r === 0 ? 1 : r === SIDE ? N - 3 : y0 };
  return { x0, y0, w, h, stand, lot };
}
export let SPOTS: Spot[] = [];
/** SPOTS 是按哪一张棋盘排的 */
let laidOut: readonly unknown[] | null = null;
/** 格子 → 哪一块地（不在棋盘外圈上的是 -1） */
let CELL_TILE = new Int8Array(0);
/** 按现在用的棋盘（小 28 格 / 大 40 格）重算格子排布；棋盘没换就不动 */
export function layoutBoard(): boolean {
  if (laidOut === BOARD) return false;
  laidOut = BOARD;
  if (isGeo()) {
    BOARD.forEach((t, i) => {
      if (GEO.names[i] !== t.name) throw new Error(`geo-map.json 第 ${i} 格是 ${GEO.names[i]}，棋盘上是 ${t.name}：改了棋盘要重跑 tools/fuweng-geo-map.py`);
    });
    SIDE = BOARD.length / 4;
    N = Math.max(GEO.w, GEO.h);
    GW = GEO.w;
    GH = GEO.h;
    [WX0, WY0, WORLD_W, WORLD_H] = GEO.view;
    HALL = { x: GEO.hall[0], y: GEO.hall[1] };
    SPOTS = BOARD.map((_, i) => {
      const [sx, sy] = GEO.stand[i], [lx, ly] = GEO.lot[i];
      return { x0: lx, y0: ly, w: 2, h: 2, stand: { x: sx, y: sy }, lot: { x: lx, y: ly } };
    });
  } else {
    SIDE = BOARD.length / 4;
    N = 2 * SIDE + 4;
    GW = GH = N;
    WX0 = -N * HALF_W - 10;
    WY0 = -190;
    WORLD_W = 2 * (N * HALF_W + 10);
    WORLD_H = (2 * N - 1) * HALF_H + 20 - WY0;
    HALL = { x: (N - 1) / 2, y: (N - 1) / 2 };
    SPOTS = BOARD.map((_, i) => spotOf(i));
  }
  CELL_TILE = new Int8Array(GW * GH).fill(-1);
  SPOTS.forEach((s, i) => {
    for (let y = s.y0; y < s.y0 + s.h; y++) for (let x = s.x0; x < s.x0 + s.w; x++) CELL_TILE[y * GW + x] = i;
    CELL_TILE[s.stand.y * GW + s.stand.x] = i;
  });
  return true;
}
layoutBoard();

/** 这块地上摆什么建筑 */
function stampFor(i: number, s: GameState): StampId | null {
  const t = BOARD[i];
  switch (t.kind) {
    case 'start':
      return 'liangshan';
    case 'jail':
      return 'jail';
    case 'pot':
      return 'huangnigang';
    case 'gojail':
      return 'court';
    case 'tax':
      return 'tax';
    case 'card':
      return t.deck === 'jinnang' ? 'jinnang' : 'chuanwen';
    case 'camp':
      return 'camp';
    case 'inn':
      return t.name === '浔阳楼' ? 'inn-xunyang' : 'inn-shizipo';
    case 'town': {
      if (s.owner[i] === null) return null;
      return (['fence', 'teahouse', 'shop', 'tavern', 'lodge', 'manor'] as const)[s.level[i]];
    }
  }
}

interface Pic {
  c: HTMLCanvasElement;
  ax: number;
  ay: number;
}

/** 押运路线（负责人 2026-12-04：地图上看得出谁在押运、怎么走、送到哪） */
export interface RouteView {
  color: string;
  /** 从现在的格子起，一格一格到目的地（含两头） */
  path: number[];
  /** 要先经过的格子（生辰纲的黄泥冈），没有就是 null */
  via: number | null;
  dest: number;
  /** 目的地上写的字，如「茶纲终点」 */
  label: string;
}

export interface TokenView {
  hero: HeroId;
  color: string;
  /** 位置（格子坐标，走路时是两块地之间的插值） */
  x: number;
  y: number;
  facing: number;
  walking: boolean;
  current: boolean;
  out: boolean;
  /** 通缉星级（头顶画红星） */
  stars: number;
  /** 金区的通缉（金兵拿人）用黄星，宋区红星（负责人 2026-12-12） */
  jinStars?: boolean;
  /** 满江红坐牢的：星前面写「宋牢」或「金牢」（负责人 2026-12-12） */
  jailTag?: string;
  /** 押运的纲（旗上写一个字，如「花」） */
  flag?: string;
  /** 真人玩家的好汉：头顶挂的字（「你」或玩家号），脚下白圈（负责人 2026-12-12：高亮再明显些） */
  me?: string;
}

export class FuwengBoard {
  readonly canvas = document.createElement('canvas');
  private bg: HTMLCanvasElement | null = null;
  private layer: HTMLCanvasElement | null = null;
  private layerKey = '';
  private stamps = new Map<StampId, Pic>();
  private frames = new Map<string, Pic>();
  private images = new Map<string, HTMLImageElement>();
  private ready = false;
  selected: number | null = null;
  /** 吴用掷完还没走：这一步会落到哪一格（负责人 2026-12-06：先标出来再决定走不走） */
  target: number | null = null;

  constructor(private assets: Assets) {
    this.canvas.className = 'fw-canvas';
  }

  /** 下载这张棋盘要用的图块、建筑、人物（只第一次） */
  async load(progress?: (msg: string, r?: number) => void) {
    if (this.ready) return;
    const a = this.assets;
    const parts = Object.values(STAMPS).flat();
    const maps = new Map(parts.map((p) => [p.map, mapFromJson(a.files.json(`maps/${p.map}.json`) as MapJson)]));
    const upper = new Set<number>();
    for (const p of parts) for (const cell of cropMap(maps.get(p.map)!, ...p.rect).cells) for (const l of cell.slice(1)) upper.add(l.tile);
    for (const [, , ...layers] of GEO.deco) for (let k = 0; k < layers.length; k += 2) upper.add(layers[k]);
    const paths = [...new Set([...[ROAD, GRASS, WATER, STONE].map((t) => a.ground.sheetOf(t)), ...[...upper].map((t) => a.upper.sheetOf(t))])];
    for (const look of Object.values(LOOKS)) {
      if (look.kind !== 'man') continue;
      const c = a.man.classes[manClassOf(a, look.cls)];
      for (const act of [0, idleAction(a, look.cls)]) for (let d = 0; d < 4; d++) if (c.first + act * 4 + d <= c.last) paths.push(a.man.sheetOf(c.first + act * 4 + d));
    }
    await a.files.ensure(paths, progress, '下载棋盘素材');
    await Promise.all(
      Object.values(LOOKS).flatMap((look) =>
        look.kind === 'sheet'
          ? ['walk', 'idle'].flatMap((act) =>
              ['front', 'back'].map(async (side) => {
                const file = `sprites/${look.sheet}/${act}-${side}.png`;
                const url = packFaceUrl('mainline', file);
                if (!url) return;
                const img = new Image();
                img.src = url;
                await img.decode().catch(() => {});
                this.images.set(file, img);
              }),
            )
          : [],
      ),
    );
    for (const [id, ps] of Object.entries(STAMPS) as [StampId, typeof parts][]) this.stamps.set(id, this.renderStamp(ps, maps));
    this.ready = true;
  }

  private tileFrame(kind: 'ground' | 'upper', t: number): Pic {
    const k = `${kind}:${t}`;
    let p = this.frames.get(k);
    if (!p) {
      const fr: Frame = (kind === 'ground' ? this.assets.ground : this.assets.upper).frame(t);
      p = { c: frameToCanvas(fr, this.assets.palette), ax: fr.anchorX, ay: fr.anchorY };
      this.frames.set(k, p);
    }
    return p;
  }

  /** 截一块原版地图的地上物，画成一张图；锚点 = 截取范围最下面那个格子的中心 */
  private renderStamp(parts: { map: string; rect: [number, number, number, number] }[], maps: Map<string, ReturnType<typeof mapFromJson>>): Pic {
    const draws: { p: Pic; x: number; y: number }[] = [];
    // 几块截图左右排开：第 k 块往右挪
    let shift = 0;
    for (const part of parts) {
      const m = cropMap(maps.get(part.map)!, ...part.rect);
      const [, , w, h] = part.rect;
      for (let d = 0; d < w + h - 1; d++)
        for (let x = 0; x < w; x++) {
          const y = d - x;
          if (y < 0 || y >= h) continue;
          // 截取范围的底角对齐原点
          const o = cellToWorld(x - (w - 1), y - (h - 1));
          for (const l of m.cells[y * w + x].slice(1)) draws.push({ p: this.tileFrame('upper', l.tile), x: o.x + shift, y: o.y - l.flags });
        }
      shift += (w + h) * HALF_W * 0.45;
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const d of draws) {
      x0 = Math.min(x0, d.x - d.p.ax);
      y0 = Math.min(y0, d.y - d.p.ay);
      x1 = Math.max(x1, d.x - d.p.ax + d.p.c.width);
      y1 = Math.max(y1, d.y - d.p.ay + d.p.c.height);
    }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(x1 - x0));
    c.height = Math.max(1, Math.ceil(y1 - y0));
    const ctx = c.getContext('2d')!;
    for (const d of draws) ctx.drawImage(d.p.c, Math.round(d.x - d.p.ax - x0), Math.round(d.y - d.p.ay - y0));
    // 锚点：底边中点往上一点（建筑底座落在地块中心偏下）
    return { c, ax: c.width / 2, ay: c.height - 14 };
  }

  /** 换了棋盘（大 / 小）：重排格子、重画地面和建筑层 */
  relayout() {
    if (!layoutBoard() && this.bg) return;
    this.bg = isGeo() ? this.renderGeoGround() : this.renderGround();
    this.layer = null;
    this.layerKey = '';
  }

  private world(x: number, y: number) {
    const p = cellToWorld(x, y);
    return { x: p.x - WX0, y: p.y - WY0 };
  }

  /** 地面：外圈黄土路、地块草地、当中一片湖（梁山泊） */
  private renderGround(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    // 当中一片湖、湖心一个 2 × 2 的岛（大棋盘的湖大一些）
    const m = N / 2 - 1, lake = (x: number, y: number) => x >= 6 && x <= N - 7 && y >= 6 && y <= N - 7 && !(x >= m && x <= m + 1 && y >= m && y <= m + 1);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const road = x === 0 || y === 0 || x === N - 1 || y === N - 1;
        const t = road ? ROAD : lake(x, y) ? WATER : GRASS;
        const p = this.tileFrame('ground', t), w = this.world(x, y);
        ctx.drawImage(p.c, w.x - p.ax, w.y - p.ay);
      }
    return c;
  }

  /** 照地理画的大棋盘：路、草地、湖、河海，再摆山石树木，写上山河的名字 */
  private renderGeoGround(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#2c4a2a';
    ctx.fillRect(0, 0, c.width, c.height);
    const TILE: Record<string, number> = { R: ROAD, '.': GRASS, L: WATER, W: WATER };
    GEO.rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const t = TILE[row[x]];
        if (t === undefined) continue;
        const p = this.tileFrame('ground', t), w = this.world(x, y);
        ctx.drawImage(p.c, w.x - p.ax, w.y - p.ay);
      }
    });
    // 景物按远近排好了（x + y 从小到大）
    for (const [x, y, ...layers] of GEO.deco) {
      const w = this.world(x, y);
      for (let k = 0; k < layers.length; k += 2) {
        const p = this.tileFrame('upper', layers[k]);
        ctx.drawImage(p.c, w.x - p.ax, w.y - p.ay - layers[k + 1]);
      }
    }
    // 山河的名字：水是蓝字，山是赭石色
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [text, px, py, kind] of GEO.labels) {
      const x = px - WX0, y = py - WY0;
      const big = kind === 'sea' || kind === 'lake';
      ctx.font = `bold ${big ? 46 : 36}px "Noto Serif SC", "Songti SC", serif`;
      ctx.lineWidth = 6;
      ctx.strokeStyle = kind === 'mountain' || kind === 'forest' ? 'rgba(30,22,12,0.75)' : 'rgba(10,30,50,0.6)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = kind === 'mountain' ? '#e3c08a' : kind === 'forest' ? '#b9d98a' : '#cfe8ff';
      ctx.fillText(text, x, y);
    }
    return c;
  }

  /** 地块的菱形路径（格子范围） */
  private diamond(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, inset = 0) {
    const a = this.world(x0 - 0.5 + inset, y0 - 0.5 + inset), b = this.world(x0 + w - 0.5 - inset, y0 - 0.5 + inset);
    const c = this.world(x0 + w - 0.5 - inset, y0 + h - 0.5 - inset), d = this.world(x0 - 0.5 + inset, y0 + h - 0.5 - inset);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
  }

  /** 废墟：烧黑的地、半截断墙、几根焦木、一地瓦砾；按格子号定随机数，每次画得一样 */
  private drawRuin(ctx: CanvasRenderingContext2D, i: number) {
    const sp = SPOTS[i];
    let seed = (i + 1) * 9301 + 49297;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    ctx.save();
    // 烧黑的地
    this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.2);
    ctx.fillStyle = 'rgba(28,20,14,0.6)';
    ctx.fill();
    const c = this.world(sp.lot.x + 0.5, sp.lot.y + 0.5);
    const cx = c.x, cy = c.y + HALF_H * 0.5;
    // 整体放大一点，地名牌挡不住
    ctx.translate(cx, cy);
    ctx.scale(1.3, 1.3);
    ctx.translate(-cx, -cy);
    for (let k = 0; k < 5; k++) {
      ctx.beginPath();
      ctx.ellipse(cx + (rnd() - 0.5) * 90, cy + (rnd() - 0.5) * 40, 14 + rnd() * 16, 6 + rnd() * 6, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(70,66,60,0.45)';
      ctx.fill();
    }
    // 半截断墙（左后方）：砖墙，上沿参差
    const wx = cx - 38, wy = cy - 14, ww = 44, wh = 34;
    const top = [0, 6, 2, 12, 5, 16, 9].map((d) => d + rnd() * 4);
    const edge = (side: 'front' | 'top') => {
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww, wy - ww / 2);
      top.slice().reverse().forEach((d, k) => {
        const t = 1 - k / (top.length - 1);
        ctx.lineTo(wx + ww * t, wy - (ww * t) / 2 - wh + d * (side === 'top' ? 1 : 1));
      });
      ctx.closePath();
    };
    edge('front');
    ctx.fillStyle = '#7d5c40';
    ctx.fill();
    ctx.strokeStyle = '#3a2a1e';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 砖缝
    ctx.strokeStyle = 'rgba(40,28,20,0.6)';
    ctx.lineWidth = 1;
    for (let r = 1; r < 4; r++) {
      ctx.beginPath();
      ctx.moveTo(wx, wy - r * 8);
      ctx.lineTo(wx + ww, wy - ww / 2 - r * 8);
      ctx.stroke();
    }
    // 熏黑的墙头
    ctx.fillStyle = 'rgba(20,14,10,0.55)';
    ctx.beginPath();
    ctx.moveTo(wx, wy - wh + top[0]);
    top.forEach((d, k) => ctx.lineTo(wx + (ww * k) / (top.length - 1), wy - (ww * k) / (top.length - 1) / 2 - wh + d));
    top.slice().reverse().forEach((d, k) => {
      const t = 1 - k / (top.length - 1);
      ctx.lineTo(wx + ww * t, wy - (ww * t) / 2 - wh + d + 10);
    });
    ctx.closePath();
    ctx.fill();
    // 一根烧剩的立柱（右后方）
    const px = cx + 30, py = cy - 10;
    ctx.fillStyle = '#2a1c13';
    ctx.beginPath();
    ctx.moveTo(px - 4, py);
    ctx.lineTo(px + 4, py);
    ctx.lineTo(px + 3, py - 46);
    ctx.lineTo(px - 1, py - 52);
    ctx.lineTo(px - 4, py - 44);
    ctx.closePath();
    ctx.fill();
    // 横七竖八的焦木
    for (let k = 0; k < 4; k++) {
      const bx = cx + (rnd() - 0.5) * 80, by = cy + (rnd() - 0.3) * 26, len = 40 + rnd() * 34, ang = (rnd() - 0.5) * 1.4;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang);
      ctx.fillStyle = '#2b1d14';
      ctx.fillRect(-len / 2, -4, len, 8);
      ctx.fillStyle = '#4a3122';
      ctx.fillRect(-len / 2, -4, len, 2);
      // 余烬
      ctx.fillStyle = 'rgba(214,92,30,0.85)';
      ctx.fillRect(len / 2 - 6 - rnd() * 10, -1, 4 + rnd() * 4, 2);
      ctx.restore();
    }
    // 瓦砾：碎砖、碎瓦
    const stones = Array.from({ length: 16 }, () => ({ x: cx + (rnd() - 0.5) * 110, y: cy + (rnd() - 0.5) * 46, r: 3 + rnd() * 5, tile: rnd() < 0.4 }));
    stones.sort((a, b) => a.y - b.y);
    for (const st of stones) {
      ctx.beginPath();
      ctx.moveTo(st.x - st.r, st.y);
      ctx.lineTo(st.x - st.r * 0.3, st.y - st.r * 0.9);
      ctx.lineTo(st.x + st.r, st.y - st.r * 0.4);
      ctx.lineTo(st.x + st.r * 0.6, st.y + st.r * 0.5);
      ctx.closePath();
      ctx.fillStyle = st.tile ? '#4d4f55' : '#8b6a4b';
      ctx.fill();
      ctx.strokeStyle = 'rgba(25,18,12,0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 建筑、地主颜色、地名：地产或建筑变了才重画 */
  private renderLayer(s: GameState, colors: string[]): HTMLCanvasElement {
    // 查封也要进缓存键：封上、到期都得重画（原先漏了，封了看不出来）
    const sealedNow = BOARD.map((_, i) => ((s.sealed?.[i] ?? 0) >= s.round ? 1 : 0)).join('');
    // 玩家是阮氏三雄：标出水边（负责人 2026-12-09）
    const water = s.players.some((p) => p.human && p.hero === 'ruan');
    // 靖康以后的宋、金归属（§15.43）
    const zones = BOARD.map((t, i) => (t.price ? `${zoneOf(s, i) ?? ''}${warTag(s, i)}` : '')).join(',');
    const key = `${s.owner.join(',')}|${s.level.join(',')}|${s.pot}|${this.selected}|${sealedNow}|${water}|${zones}`;
    if (this.layer && key === this.layerKey) return this.layer;
    const c = this.layer ?? document.createElement('canvas');
    c.width = WORLD_W;
    c.height = WORLD_H;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    // 地块底色：无主的描同组颜色；有主的整块铺满主人的颜色、粗边也是主人的颜色（负责人 2026-12-04：买过的地和玩家同色），里面再描一圈细细的组色
    BOARD.forEach((t, i) => {
      const sp = SPOTS[i], o = s.owner[i];
      this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.08);
      if (o !== null) {
        ctx.fillStyle = colors[o] + 'c0';
        ctx.fill();
        ctx.lineWidth = 9;
        ctx.strokeStyle = colors[o];
        ctx.stroke();
        if (t.group !== undefined) {
          this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.2);
          ctx.lineWidth = 3;
          ctx.strokeStyle = GROUP_COLORS[t.group];
          ctx.stroke();
        }
      } else if (t.group !== undefined) {
        ctx.lineWidth = 5;
        ctx.strokeStyle = GROUP_COLORS[t.group];
        ctx.stroke();
      }
    });
    // 水边：地块里面描一圈水蓝的虚线，水边的格子本身再铺一层浅蓝
    if (water) BOARD.forEach((t, i) => {
      if (!inWater(i)) return;
      const sp = SPOTS[i];
      this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.3);
      if (RUAN_WATER.includes(t.name)) {
        ctx.fillStyle = 'rgba(80,170,230,0.28)';
        ctx.fill();
      }
      ctx.save();
      ctx.setLineDash([18, 10]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#5ec2f2';
      ctx.stroke();
      ctx.restore();
    });
    // 湖心岛
    const hall = this.stamps.get('hall')!;
    const order = BOARD.map((_, i) => i).sort((a, b) => SPOTS[a].lot.x + SPOTS[a].lot.y - (SPOTS[b].lot.x + SPOTS[b].lot.y));
    const drawStamp = (p: Pic, cx: number, cy: number, maxW: number, maxH: number) => {
      const k = Math.min(1, maxW / p.c.width, maxH / p.c.height);
      const w = this.world(cx, cy);
      ctx.drawImage(p.c, w.x - p.ax * k, w.y + HALF_H * 1.3 - p.ay * k, p.c.width * k, p.c.height * k);
    };
    drawStamp(hall, HALL.x, HALL.y, 190, 170);
    for (const i of order) {
      // 满江红的废墟（负责人 2026-12-15：要跟空地不一样的图）：烧黑的地、断墙、焦木、瓦砾
      if (s.ruin?.[i] && s.level[i] === 0) {
        this.drawRuin(ctx, i);
        continue;
      }
      const id = stampFor(i, s);
      if (!id) continue;
      const lot = SPOTS[i].lot;
      drawStamp(this.stamps.get(id)!, lot.x + 0.5, lot.y + 0.5, 190, 165);
    }
    // 查封的地：整块压暗，交叉贴两道封条，当中盖红「封」字（负责人 2026-12-06：地图上要看得出来）
    BOARD.forEach((_, i) => {
      if ((s.sealed?.[i] ?? 0) < s.round) return;
      const sp = SPOTS[i];
      this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.08);
      ctx.fillStyle = 'rgba(15,12,10,0.5)';
      ctx.fill();
      const c = this.world(sp.lot.x + 0.5, sp.lot.y + 0.5);
      const cy = c.y - 40;
      for (const ang of [-0.5, 0.5]) {
        ctx.save();
        ctx.translate(c.x, cy);
        ctx.rotate(ang);
        ctx.fillStyle = '#f3ead2';
        ctx.strokeStyle = '#8a6d3b';
        ctx.lineWidth = 2;
        ctx.fillRect(-70, -11, 140, 22);
        ctx.strokeRect(-70, -11, 140, 22);
        ctx.fillStyle = '#1b1610';
        ctx.font = 'bold 14px "Noto Serif SC", "Songti SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ang < 0 ? '官府封条' : '不得擅启', 0, 1);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(c.x, cy, 20, 0, Math.PI * 2);
      ctx.fillStyle = '#b3261e';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f3ead2';
      ctx.stroke();
      ctx.fillStyle = '#f3ead2';
      ctx.font = 'bold 28px "Noto Serif SC", "Songti SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('封', c.x, cy + 1);
    });
    // 地名牌：地块前面（靠路一侧）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    BOARD.forEach((t, i) => {
      const sp = SPOTS[i];
      const w = this.world(sp.lot.x + 0.5, sp.lot.y + 0.5);
      const y = w.y + HALF_H * 1.45;
      const sealed = (s.sealed?.[i] ?? 0) >= s.round;
      let sub = t.price ? (s.level[i] ? levelName(i, s.level[i], !!s.black?.[i]) : s.owner[i] === null ? `${t.price}` : '') : t.kind === 'pot' && s.pot ? `${s.pot} 两` : '';
      if (sealed) sub = `封到第 ${s.sealed[i]} 轮${sub ? ` · ${sub}` : ''}`;
      // 靖康以后：废墟、战火将至（§15.43）
      const wt = t.price ? warTag(s, i) : '';
      if (wt) sub = `${wt}${sub ? ` · ${sub}` : ''}`;
      // 地理大地图比正方形棋盘大得多，地名牌放大一些
      ctx.save();
      ctx.translate(w.x, y);
      if (isGeo()) ctx.scale(1.15, 1.15);
      ctx.font = 'bold 26px "Noto Serif SC", "Songti SC", serif';
      const tw = Math.max(ctx.measureText(t.name).width, sub ? ctx.measureText(sub).width * 0.8 : 0) + 14;
      const h = sub ? 52 : 32;
      const own = s.owner[i];
      // 有主的地名牌也换成主人的颜色
      ctx.fillStyle = own !== null ? colors[own] : 'rgba(20,17,13,0.78)';
      const war = inFront(s, i);
      ctx.strokeStyle = this.selected === i ? '#fff' : war ? '#ff5a2a' : own !== null ? '#1b1610' : '#7a6446';
      ctx.lineWidth = this.selected === i || war ? 4 : 2;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -16, tw, h, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = own !== null ? '#1b1610' : t.kind === 'town' || t.kind === 'camp' || t.kind === 'inn' ? '#f1e6d0' : '#e7b85a';
      ctx.fillText(t.name, 0, 0);
      if (sub) {
        ctx.font = '21px "Noto Serif SC", "Songti SC", serif';
        ctx.fillStyle = own !== null ? '#1b1610' : '#f0c860';
        ctx.fillText(sub, 0, 23);
      }
      // 阮氏三雄的水边：地名牌左边挂一枚蓝色「水」字
      if (water && inWater(i)) {
        ctx.beginPath();
        ctx.arc(-tw / 2 - 16, -2, 15, 0, Math.PI * 2);
        ctx.fillStyle = RUAN_WATER.includes(t.name) ? '#1f7fc4' : '#2f5f86';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#bfe6ff';
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 19px "Noto Serif SC", "Songti SC", serif';
        ctx.fillText('水', -tw / 2 - 16, -1);
      }
      // 靖康以后：地名牌右边挂宋（红）、金（黑底金字）；无主不挂
      const z = t.price ? zoneOf(s, i) : undefined;
      if (z === 'song' || z === 'jin') {
        ctx.beginPath();
        ctx.arc(tw / 2 + 16, -2, 15, 0, Math.PI * 2);
        ctx.fillStyle = z === 'song' ? '#b3261e' : '#22201c';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = z === 'song' ? '#f6d2c8' : '#e9c25a';
        ctx.stroke();
        ctx.fillStyle = z === 'song' ? '#fff' : '#e9c25a';
        ctx.font = 'bold 19px "Noto Serif SC", "Songti SC", serif';
        ctx.fillText(z === 'song' ? '宋' : '金', tw / 2 + 16, -1);
      }
      ctx.restore();
    });
    this.layer = c;
    this.layerKey = key;
    return c;
  }

  /** 人物一帧：walk = 走路循环，否则待机 */
  private heroFrame(hero: HeroId, facing: number, walking: boolean, now: number): Pic | null {
    const look = LOOKS[hero], a = this.assets;
    if (look.kind === 'sheet') {
      const front = (facing & 3) >= 2, flip = (facing & 3) === 1 || (facing & 3) === 3;
      const act = walking ? 'walk' : 'idle';
      const file = `sprites/${look.sheet}/${act}-${front ? 'front' : 'back'}.png`;
      const k = Math.floor(now / (walking ? SHEET.walkMs : SHEET.idleMs)) % SHEET.frames;
      const key = `${file}:${k}:${flip}`;
      let p = this.frames.get(key);
      if (!p) {
        const img = this.images.get(file);
        if (!img) return null;
        const c = document.createElement('canvas');
        c.width = SHEET.w;
        c.height = SHEET.h;
        const ctx = c.getContext('2d')!;
        if (flip) {
          ctx.translate(SHEET.w, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(img, k * SHEET.w, 0, SHEET.w, SHEET.h, 0, 0, SHEET.w, SHEET.h);
        p = { c, ax: flip ? SHEET.w - SHEET.ax : SHEET.ax, ay: SHEET.ay };
        this.frames.set(key, p);
      }
      return p;
    }
    const c = a.man.classes[manClassOf(a, look.cls)];
    const act = walking ? 0 : idleAction(a, look.cls);
    const g = c.first + act * 4 + (facing & 3);
    const range = g <= c.last ? a.man.actions[g] : undefined;
    if (!range) return null;
    const n = range.last - range.first + 1;
    const i = range.first + (walking ? Math.floor(now / WALK_MS) % n : 0);
    const key = `man:${hero}:${i}`;
    let p = this.frames.get(key);
    if (!p) {
      const fr = a.man.frame(i);
      const lut = look.recolor ? recolorLut(a.palette, look.recolor) : null;
      const c2 = frameToCanvas(lut ? { ...fr, pixels: fr.pixels.map((x) => lut[x]) } : fr, a.palette);
      p = { c: c2, ax: fr.anchorX, ay: fr.anchorY };
      this.frames.set(key, p);
    }
    return p;
  }

  /** 画一帧：cssW = 画布在页面上的宽度（像素） */
  /** 战区：地块一圈红光一明一暗，四角几簇火苗，中间一柱狼烟往上飘 */
  private drawWarFx(ctx: CanvasRenderingContext2D, s: GameState, now: number) {
    if (!s.fronts?.length) return;
    const tiles = new Set(s.fronts.flatMap((f) => f.tiles));
    for (const i of tiles) {
      const sp = SPOTS[i];
      if (!sp) continue;
      const glow = 0.55 + 0.45 * Math.sin(now / 260 + i);
      ctx.save();
      this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.04);
      ctx.fillStyle = `rgba(255,70,20,${0.16 + 0.12 * glow})`;
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = `rgba(255,${90 + Math.round(60 * glow)},30,${0.6 + 0.4 * glow})`;
      ctx.stroke();
      ctx.restore();
      const c = this.world(sp.lot.x + 0.5, sp.lot.y + 0.5);
      // 狼烟：几团灰烟从中间往上飘、慢慢变大变淡
      for (let k = 0; k < 6; k++) {
        const t = ((now / 2600 + k / 6 + i * 0.13) % 1);
        const x = c.x + Math.sin(t * 5 + k + i) * 14 + t * 24;
        const y = c.y - 40 - t * 190;
        const r = 18 + t * 46;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${40 + k * 8},${36 + k * 7},${34 + k * 6},${0.78 * (1 - t) * Math.min(1, t * 6)})`;
        ctx.fill();
      }
      // 火苗：地块四周几簇，忽高忽低
      // 只放在地块靠后的半边，别挡住前面的地名牌
      const spots = [this.world(sp.lot.x - 0.1, sp.lot.y + 0.6), this.world(sp.lot.x + 0.6, sp.lot.y - 0.1), this.world(sp.lot.x - 0.1, sp.lot.y - 0.1), this.world(sp.lot.x + 0.3, sp.lot.y + 0.3), c];
      spots.forEach((w, k) => {
        const h = 34 + 16 * Math.sin(now / 90 + k * 1.7 + i) + 8 * Math.sin(now / 37 + k);
        this.flame(ctx, w.x, w.y, k === 4 ? 26 : 18, k === 4 ? h * 1.4 : h);
      });
    }
  }

  /** 一簇火苗：外红内黄的水滴形 */
  private flame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const layer = (ww: number, hh: number, color: string) => {
      ctx.beginPath();
      ctx.moveTo(x - ww, y);
      ctx.quadraticCurveTo(x - ww, y - hh * 0.55, x, y - hh);
      ctx.quadraticCurveTo(x + ww, y - hh * 0.55, x + ww, y);
      ctx.quadraticCurveTo(x, y + ww * 0.5, x - ww, y);
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.save();
    layer(w, h, 'rgba(220,40,10,0.85)');
    layer(w * 0.65, h * 0.72, 'rgba(255,140,20,0.95)');
    layer(w * 0.35, h * 0.42, 'rgba(255,230,120,0.95)');
    ctx.restore();
  }

  draw(s: GameState, tokens: TokenView[], colors: string[], cssW: number, now: number, routes: RouteView[] = []) {
    if (!this.ready) return;
    this.relayout();
    if (!this.bg) return;
    // 放大以后画布别太大（最长 4096 像素）
    const dpr = Math.min(2, window.devicePixelRatio || 1, 4096 / cssW);
    const cssH = (cssW * WORLD_H) / WORLD_W;
    const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const ctx = this.canvas.getContext('2d')!;
    const k = W / WORLD_W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.bg, 0, 0, W, H);
    ctx.drawImage(this.renderLayer(s, colors), 0, 0, W, H);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (this.target !== null) {
      // 落点：地块描一圈闪动的金色虚线（垫一圈深色好认），上方浮着「▼ 落点」
      const sp = SPOTS[this.target], a = 0.7 + 0.3 * Math.sin(now / 200);
      ctx.save();
      this.diamond(ctx, sp.lot.x, sp.lot.y, 2, 2, 0.12);
      ctx.fillStyle = `rgba(255,230,110,${0.22 * a})`;
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(20,17,13,0.6)';
      ctx.stroke();
      ctx.setLineDash([22, 12]);
      ctx.lineDashOffset = -now / 30;
      ctx.lineWidth = 8;
      ctx.strokeStyle = `rgba(255,224,102,${a})`;
      ctx.stroke();
      ctx.restore();
      const w = this.world(sp.lot.x + 0.5, sp.lot.y + 0.5), bob = 6 * Math.sin(now / 200);
      ctx.font = 'bold 34px "Noto Serif SC", "Songti SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(20,17,13,0.9)';
      ctx.strokeText('▼ 落点', w.x, w.y - 70 - bob);
      ctx.fillStyle = '#ffe066';
      ctx.fillText('▼ 落点', w.x, w.y - 70 - bob);
    }
    // 满江红：正在打仗的地块冒火、起狼烟（负责人 2026-12-11：战火要更明显）
    this.drawWarFx(ctx, s, now);
    // 同一块地上站几个人时错开
    this.drawRoutes(ctx, routes, now);
    const crowd = new Map<string, number>();
    // 正在行动的人最后画，站在一堆人里也在最上面
    // 他占最前面的位子，别人往两边、后面让
    const list = tokens.filter((t) => !t.out).sort((a, b) => +!!b.current - +!!a.current || a.x + a.y - (b.x + b.y));
    const slot = new Map<TokenView, number>();
    for (const t of list) {
      const key = `${Math.round(t.x * 2)},${Math.round(t.y * 2)}`;
      const n = crowd.get(key) ?? 0;
      crowd.set(key, n + 1);
      slot.set(t, n);
    }
    list.sort((a, b) => +!!a.current - +!!b.current || a.x + a.y - (b.x + b.y));
    for (const t of list) {
      const n = slot.get(t)!;
      const w = this.world(t.x, t.y);
      const ox = [0, 26, -26, 0][n % 4], oy = [0, -8, -8, -16][n % 4];
      // 同一格站好几个人时，头顶的星、牢牌一人一行往上错开，免得字叠在一起
      const cnt = crowd.get(`${Math.round(t.x * 2)},${Math.round(t.y * 2)}`) ?? 1;
      const lift = cnt > 1 ? n * 24 : 0, topLift = cnt > 1 ? (cnt - 1) * 24 : 0;
      const p = this.heroFrame(t.hero, t.facing, t.walking, now);
      if (t.current) {
        // 正在行动的人（负责人 2026-12-06 要高亮）：脚下一圈一圈往外扩的光环 + 一道淡淡的光柱
        const pulse = (now % 1200) / 1200;
        ctx.save();
        for (const ph of [pulse, (pulse + 0.5) % 1]) {
          ctx.beginPath();
          ctx.ellipse(w.x + ox, w.y + oy, 30 + 34 * ph, 15 + 17 * ph, 0, 0, Math.PI * 2);
          ctx.lineWidth = 5;
          ctx.strokeStyle = `rgba(255,236,150,${0.85 * (1 - ph)})`;
          ctx.stroke();
        }
        const glow = ctx.createLinearGradient(0, w.y + oy - 130, 0, w.y + oy);
        glow.addColorStop(0, 'rgba(255,236,150,0)');
        glow.addColorStop(1, `rgba(255,236,150,${0.3 + 0.12 * Math.sin(now / 250)})`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(w.x + ox, w.y + oy, 30, 15, 0, 0, Math.PI);
        ctx.lineTo(w.x + ox - 30, w.y + oy - 130);
        ctx.lineTo(w.x + ox + 30, w.y + oy - 130);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // 脚下一圈本家的颜色
      ctx.beginPath();
      ctx.ellipse(w.x + ox, w.y + oy, 26, 13, 0, 0, Math.PI * 2);
      ctx.fillStyle = t.color + (t.current || t.me ? 'dd' : '88');
      ctx.fill();
      if (t.me) {
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = t.color;
        ctx.beginPath();
        ctx.ellipse(w.x + ox, w.y + oy, 32, 16, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (t.current) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#fff6c8';
        ctx.stroke();
      }
      if (t.flag) {
        // 押运的镖旗：背后一根旗杆挂一面三角旗
        const fx = w.x + ox + 20, fy = w.y + oy - 4;
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#3a2a18';
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx, fy - 96);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fx, fy - 96);
        ctx.lineTo(fx + 40, fy - 82);
        ctx.lineTo(fx, fy - 66);
        ctx.closePath();
        ctx.fillStyle = '#f2c94c';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#b3261e';
        ctx.stroke();
        ctx.font = 'bold 17px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#b3261e';
        ctx.fillText(t.flag, fx + 14, fy - 75);
      }
      if (p) ctx.drawImage(p.c, w.x + ox - p.ax * TOKEN_K, w.y + oy - p.ay * TOKEN_K, p.c.width * TOKEN_K, p.c.height * TOKEN_K);
      if (t.stars || t.jailTag) {
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#1b1610';
        // 满江红坐牢的：星前面写「宋牢」「金牢」，颜色跟关押方（负责人 2026-12-12）
        const txt = (t.jailTag ?? '') + '★'.repeat(t.stars);
        ctx.strokeText(txt, w.x + ox, w.y + oy - 100 - lift);
        ctx.fillStyle = t.jinStars ? '#f2c94c' : '#ff4a3a';
        ctx.fillText(txt, w.x + ox, w.y + oy - 100 - lift);
      }
      if (t.me) {
        // 真人玩家：头顶一块「你」字牌，轮到他时上下跳
        const bob = t.current ? Math.sin(now / 180) * 5 : 0;
        const cy = w.y + oy - 128 + bob - (t.stars || t.jailTag || cnt > 1 ? 22 + topLift : 0);
        ctx.font = 'bold 32px sans-serif';
        const tw = Math.max(44, ctx.measureText(t.me).width + 18);
        ctx.beginPath();
        ctx.roundRect(w.x + ox - tw / 2, cy - 20, tw, 38, 9);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = t.color;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w.x + ox - 10, cy + 18);
        ctx.lineTo(w.x + ox + 10, cy + 18);
        ctx.lineTo(w.x + ox, cy + 30);
        ctx.closePath();
        ctx.fillStyle = t.color;
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#1b1610';
        ctx.fillText(t.me, w.x + ox, cy);
        ctx.textBaseline = 'alphabetic';
      } else if (t.current) {
        // 头顶一个上下跳的小三角
        const bob = Math.sin(now / 180) * 5;
        const top = w.y + oy - 112 + bob - (t.stars || t.jailTag || cnt > 1 ? 22 + topLift : 0);
        ctx.beginPath();
        ctx.moveTo(w.x + ox - 12, top);
        ctx.lineTo(w.x + ox + 12, top);
        ctx.lineTo(w.x + ox, top + 16);
        ctx.closePath();
        ctx.fillStyle = t.color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#1b1610';
        ctx.stroke();
      }
    }
  }

  /** 押运路线：沿路画一条本家颜色的流动虚线，目的地立一块牌子 */
  private drawRoutes(ctx: CanvasRenderingContext2D, routes: RouteView[], now: number) {
    routes.forEach((r, n) => {
      const off = (n - (routes.length - 1) / 2) * 13; // 几条路线叠在一起时错开一点
      ctx.save();
      ctx.beginPath();
      r.path.forEach((i, k) => {
        const w = this.world(SPOTS[i].stand.x, SPOTS[i].stand.y);
        if (k) ctx.lineTo(w.x, w.y + off);
        else ctx.moveTo(w.x, w.y + off);
      });
      ctx.lineWidth = 11;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(20,17,13,0.55)';
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.setLineDash([18, 12]);
      ctx.lineDashOffset = -now / 40;
      ctx.strokeStyle = r.color;
      ctx.stroke();
      ctx.restore();
      const mark = (i: number, text: string, big: boolean) => {
        const lot = SPOTS[i].lot;
        const w = this.world(lot.x + 0.5, lot.y + 0.5);
        const y = w.y - 70 - (big ? Math.sin(now / 300) * 4 : 0);
        ctx.font = `bold ${big ? 24 : 20}px "Noto Serif SC", "Songti SC", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(text).width + 16;
        ctx.fillStyle = r.color;
        ctx.strokeStyle = '#1b1610';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(w.x - tw / 2, y - 16, tw, 32, 5);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w.x - 8, y + 16);
        ctx.lineTo(w.x + 8, y + 16);
        ctx.lineTo(w.x, y + 28);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1b1610';
        ctx.fillText(text, w.x, y + 1);
      };
      if (r.via !== null) mark(r.via, '先过此地', false);
      mark(r.dest, r.label, true);
    });
  }

  /** 页面上的点 → 哪一块地 */
  tileAt(cssX: number, cssY: number, cssW: number): number | null {
    const k = cssW / WORLD_W;
    const c = worldToCell(cssX / k + WX0, cssY / k + WY0);
    if (c.x < 0 || c.y < 0 || c.x >= GW || c.y >= GH) return null;
    const i = CELL_TILE[c.y * GW + c.x];
    return i < 0 ? null : i;
  }

  /** 第 i 块地棋子站的位置在画布上的坐标（视角跟着棋子） */
  standAt(i: number, cssW: number): { x: number; y: number } {
    const st = SPOTS[i].stand, w = this.world(st.x, st.y);
    return { x: (w.x * cssW) / WORLD_W, y: (w.y * cssW) / WORLD_W };
  }
  /** 棋盘高宽比 */
  aspect(): number {
    return WORLD_H / WORLD_W;
  }
}

/** 两块地之间走一步时的朝向（同 battle 的约定：x 增 3、x 减 1、y 增 2、y 减 0） */
export function facingBetween(a: number, b: number): number {
  // 格子棋盘读档接着玩时地图还没画过，SPOTS 还是开局默认的小棋盘（28 格）：朝向只有地图用得上，找不到就随便给一个
  // （负责人 2026-12-12：大棋盘走到 28 格以后卡住，没有掷骰按钮）
  const p = SPOTS[a]?.stand, q = SPOTS[b]?.stand;
  if (!p || !q) return 2;
  const dx = q.x - p.x, dy = q.y - p.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 3 : 1;
  return dy > 0 ? 2 : 0;
}
