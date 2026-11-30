// 雪夜出沧州（N-add11）的地图：从原版 Map/N-add11.map 改出 gamedata/maps/N-add11.json（负责人 2026-11-30，§9.2.1）。
// 原图和刺配沧州道（N-add09a）几乎是同一张：黄土路、灰石路、大片棕榈。这里
//   1. 棕榈换成松、杉（挡路的照样挡路，不挡路的矮棕榈换成草），配上雪夜天色不再像热带；
//   2. y = 25 横着砌一道黑砖关墙，(15–17, 25) 三个拱门是关口，关前两边各一段木栅、两个火盆。
// 运行：node --experimental-transform-types tools/stages/xueye-map.ts（tools/stages/xueye.ts 会先调用它）
import fs from 'node:fs';
import path from 'node:path';
import { parseMap, type MapData, type MapLayer } from '../../src/formats/map.ts';
import { formatMapJson } from '../../src/formats/stage-json.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
export const WALL_Y = 25;
/** 关口（拱门）的格子 */
export const GATE: [number, number][] = [[15, WALL_Y], [16, WALL_Y], [17, WALL_Y]];

/** 挡路的棕榈 → 松 / 杉（交替）；不挡路的矮棕榈 → 草 */
const PALM_BLOCK = new Set([28]);
const PALM_LOW = new Set([203, 817, 897, 832]);
const PINES = [835, 836];
const GRASS = [891, 813, 893];

export function buildXueyeMap(): MapData {
  const src = fs.readdirSync(path.join(ROOT, 'gamedata/original/Map')).find((f) => f.toLowerCase() === 'n-add11.map')!;
  const m = parseMap(fs.readFileSync(path.join(ROOT, 'gamedata/original/Map', src)), src);
  const at = (x: number, y: number) => m.cells[y * m.width + x];
  const set = (x: number, y: number, layers: MapLayer[]) => (m.cells[y * m.width + x] = layers);
  const L = (tile: number, flags = 0): MapLayer => ({ tile, flags });

  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++) {
      const c = at(x, y);
      if (c.length < 2) continue;
      const u = c[1].tile;
      if (PALM_BLOCK.has(u)) set(x, y, [c[0], L(PINES[(x + y) % 2])]);
      else if (PALM_LOW.has(u)) set(x, y, [c[0], L(GRASS[(x * 7 + y) % 3])]);
    }

  // 关墙：黑砖高墙两层（445 + 445@64），关口三格拱门 449；墙前后一格清掉地上物
  for (let x = 0; x < m.width; x++) {
    const g = at(x, WALL_Y)[0];
    const gate = GATE.some(([gx]) => gx === x);
    set(x, WALL_Y, [g, L(gate ? 449 : x === 0 ? 619 : 445), L(445, 64)]);
    for (const y of [WALL_Y - 1, WALL_Y + 1]) if (x >= 8 && x <= 24) set(x, y, [at(x, y)[0]]);
  }
  // 关前：两段木栅把路收窄到关口前（x 10–12、20–22），关口两边火盆
  for (let y = WALL_Y - 3; y <= WALL_Y - 1; y++) for (let x = 8; x <= 24; x++) set(x, y, [at(x, y)[0]]);
  for (const x of [10, 11, 12, 20, 21, 22]) set(x, WALL_Y - 2, [at(x, WALL_Y - 2)[0], L(580)]);
  for (const x of [13, 19]) set(x, WALL_Y - 1, [at(x, WALL_Y - 1)[0], L(837)]);
  // 关外（墙南）路面清出来
  for (let y = WALL_Y + 1; y <= WALL_Y + 8; y++) for (let x = 12; x <= 20; x++) if (at(x, y)[1] && ![948, 949, 950, 951, 961, 962, 963, 964].includes(at(x, y)[1].tile)) set(x, y, [at(x, y)[0]]);
  return m;
}

export function writeXueyeMap(): string {
  const file = path.join(ROOT, 'gamedata/maps/N-add11.json');
  fs.writeFileSync(file, formatMapJson(buildXueyeMap()));
  return file;
}

if (import.meta.main ?? process.argv[1]?.endsWith('xueye-map.ts')) console.log(writeXueyeMap());
