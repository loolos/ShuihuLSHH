// 水浒大富翁棋盘的格子排布（§15.42）：正方形小 / 大棋盘按外圈算，照地理画的大棋盘读 geo-map.json。
// 排布是可变的模块状态（换棋盘时 layoutBoard 重算），画图在 board.ts。
import { BIG_BOARD, BIG_BOARD_V1, BOARD, SMALL_BOARD_V1 } from '../../rules/fuweng/index.ts';
import { HALF_H, HALF_W } from '../iso.ts';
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
export const GEO = geoMapJson as unknown as GeoMap;
/** 现在用的是不是照地理画的大棋盘 */
export const isGeo = () => BOARD === BIG_BOARD;

// 路用浅色石板（负责人 2026-12-06：原来的黄土路 29 在草地上不显眼）
export const ROAD = 62, GRASS = 81, WATER = 314, STONE = 278;
/** 每边几步（小棋盘 7、大棋盘 10）；棋盘边长（格）N：角 3 格，每边 SIDE - 1 块地各 2 格宽，3 格深（外面一格是路，里面 2 × 2 是地块） */
export let SIDE = 7, N = 18;
/** 格子范围（正方形棋盘 = N × N；地理地图 = GEO.w × GEO.h）和湖心岛的格子 */
export let GW = 18, GH = 18, HALL = { x: 8.5, y: 8.5 };
/** 世界坐标范围（地图像素）：左右各 N 格半宽，上面给最上一排的楼留出高度 */
export let WX0 = 0, WY0 = -190, WORLD_W = 0, WORLD_H = 0;

/** 一块地在 SIDE + 1 段里的格子起点和长度：两头的角 3 格，当中 2 格 */
const span = (s: number): [number, number] => (s === 0 ? [0, 3] : s === SIDE ? [N - 3, 3] : [3 + 2 * (s - 1), 2]);

/**
 * 第 i 块地在 (SIDE + 1) × (SIDE + 1) 外圈上的行列（梁山泊在右下角，沿底边往左走）。
 * 按真实方位排的棋盘（2026-12-06 以后的小棋盘、大棋盘的格子图）要从南角往东（屏幕右边）走，行列对调（镜像）；旧存档的排法不对调。
 */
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
export let CELL_TILE = new Int8Array(0);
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
