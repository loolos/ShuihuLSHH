// 水浒大富翁棋盘上的建筑【新】：从原版地图上截一块（地上物图层），缩小摆到棋盘的地块上。
// 每个建筑 = 几块截图拼起来：map 地图、[x, y, 宽, 高] 截取的格子范围、dx/dy 在地块里的格子偏移。
// 截取范围是对着 extracted/ 里渲染的预览挑的（tools 不入库），换建筑只改这里。

export interface StampPart {
  map: string;
  rect: [x: number, y: number, w: number, h: number];
}
export type StampId =
  | 'teahouse' | 'shop' | 'tavern' | 'lodge' | 'manor' | 'fence'
  | 'inn-shizipo' | 'inn-xunyang'
  | 'camp' | 'jail' | 'liangshan' | 'huangnigang' | 'court' | 'tax'
  | 'jinnang' | 'chuanwen' | 'hall';

export const STAMPS: Record<StampId, StampPart[]> = {
  // 州县五级（负责人 2026-12-05 从三级加到五级）：茶坊（小屋）、酒肆（挂青灯笼、门口摆筐的屋）、酒楼（带廊的屋）、
  // 客栈（挂灯笼的大屋带树）、庄园（挂灯笼的两层楼，紫石街狮子楼那一类）
  teahouse: [{ map: 'N05', rect: [19, 25, 2, 2] }],
  shop: [{ map: 'N05', rect: [34, 38, 1, 3] }],
  tavern: [{ map: 'N05', rect: [34, 26, 1, 3] }],
  lodge: [{ map: 'N05', rect: [24, 39, 4, 2] }],
  manor: [{ map: 'N05', rect: [30, 20, 4, 3] }],
  // 买下还没盖楼：一口水井 + 一垛草捆，开好的地基（负责人 2026-12-05：空地不要栅栏）
  fence: [{ map: 'Act5-2', rect: [8, 6, 1, 1] }, { map: 'N09', rect: [1, 1, 1, 1] }],
  'inn-shizipo': [{ map: 'N05', rect: [11, 16, 6, 4] }],
  'inn-xunyang': [{ map: 'N05', rect: [18, 1, 10, 6] }],
  // 山寨：山石 + 兵器架、寨栅
  camp: [{ map: 'N01', rect: [12, 49, 2, 2] }, { map: 'N14', rect: [11, 31, 2, 2] }],
  jail: [{ map: 'N14', rect: [43, 31, 3, 1] }, { map: 'N05', rect: [3, 10, 2, 4] }],
  liangshan: [{ map: 'N-add05', rect: [17, 2, 6, 4] }],
  huangnigang: [{ map: 'N07', rect: [47, 33, 3, 3] }],
  court: [{ map: 'N05', rect: [2, 44, 2, 4] }],
  tax: [{ map: 'N03', rect: [9, 3, 7, 4] }],
  jinnang: [{ map: 'N12', rect: [7, 31, 2, 2] }],
  chuanwen: [{ map: 'N05', rect: [30, 26, 2, 4] }],
  // 棋盘当中的湖心岛：山石青松
  hall: [{ map: 'N07', rect: [27, 46, 3, 2] }],
};
