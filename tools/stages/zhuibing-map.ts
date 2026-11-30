// 只身断追兵（N-add15）重做的地图：林间狭路（负责人 2026-11-30）。原版 N-add15 是一大片树林，这里重拼成一条长 40、
// 能走的宽 6 格（y 3–8）的林间小路，两边是密林（不能走）。官兵从 x 大的一头（济州方向）进来，要走到 x 小的一头（石碣村）；
// 路上三处树丛把路收窄，好汉站上去就能用身子堵住。图块全取自原版 N-add15：草地 81、黄土路 29、两层的大树（833+834、822+821、820+819）。
// 运行：node --experimental-transform-types tools/stages/zhuibing-map.ts（tools/stages/zhuibing.ts 会先调用它）
import fs from 'node:fs';
import path from 'node:path';
import type { MapData, MapLayer } from '../../src/formats/map.ts';
import { formatMapJson } from '../../src/formats/stage-json.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
export const W = 40, H = 12;
/** 能走的路：y 3–8 */
export const ROAD_Y: [number, number] = [3, 8];
/** 官兵要去的那一头（地图上标「石碣村小路」） */
export const EXIT: [number, number, number, number] = [0, 3, 1, 8];
/** 官兵进来的那一头 */
export const ENTRY: [number, number, number, number] = [36, 3, 39, 8];

const L = (tile: number, flags = 0): MapLayer => ({ tile, flags });
/** 两层的大树（挡路） */
const TREES: MapLayer[][] = [
  [L(833), L(834, 64)],
  [L(822), L(821, 64)],
  [L(820), L(819, 64)],
];
/** 矮草丛、石头（能走 / 只作点缀） */
const BUSH = [891, 813, 893, 898];
const GRASS = 81, DIRT = 29;

/** 路上的树丛：[x, y] 一格一棵树。三处收窄：
 *  ① x 29–30 当中一丛（y 5–6），路分成两股、各宽 2；
 *  ② x 20–21 上下两丛（y 3–4、y 8），当中 y 5–7 留 3 格；
 *  ③ x 11–12 上面一丛（y 3–5）、下面一棵（y 8），当中 y 6–7 只剩 2 格。 */
export const CLUMPS: [number, number][] = [
  [29, 5], [29, 6], [30, 5], [30, 6],
  [20, 3], [20, 4], [21, 3], [21, 4], [20, 8], [21, 8],
  [11, 3], [11, 4], [11, 5], [12, 3], [12, 4], [12, 5], [11, 8], [12, 8],
];

export function buildZhuibingMap(): MapData {
  const cells: MapLayer[][] = [];
  let seed = 15;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const road = y >= ROAD_Y[0] && y <= ROAD_Y[1];
      // 黄土路：当中两格（y 5–6）一条土路，随 x 缓缓弯一下
      const mid = 5 + (x >= 14 && x <= 25 ? 1 : 0);
      const ground = road && (y === mid || y === mid - 1 + (x % 7 === 3 ? 1 : 0)) ? DIRT : GRASS;
      const c: MapLayer[] = [L(ground)];
      // 两边密林：紧挨着路的一排一定是树（挡死），外面几排树、草丛、空地参差（反正走不进去）
      const edge = y === ROAD_Y[0] - 1 || y === ROAD_Y[1] + 1;
      if (!road) {
        const r = rnd();
        if (edge || r < 0.6) c.push(...TREES[Math.floor(rnd() * TREES.length)]);
        else if (r < 0.8) c.push(L(BUSH[Math.floor(rnd() * BUSH.length)]));
      }
      else if (ground === GRASS && rnd() < 0.08) c.push(L(BUSH[Math.floor(rnd() * BUSH.length)]));
      cells.push(c);
    }
  for (const [x, y] of CLUMPS) cells[y * W + x] = [cells[y * W + x][0], ...TREES[(x * 7 + y * 3) % 3]];
  return { width: W, height: H, cells };
}

export function writeZhuibingMap(): string {
  const file = path.join(ROOT, 'gamedata/maps/N-add15.json');
  fs.writeFileSync(file, formatMapJson(buildZhuibingMap()));
  return file;
}

if (import.meta.main ?? process.argv[1]?.endsWith('zhuibing-map.ts')) console.log(writeZhuibingMap());
