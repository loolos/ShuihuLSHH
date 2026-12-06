// 水浒大富翁（§15.42）：棋盘——格子、两种棋盘、建筑等级。
// 一局开打或读档时用 useBoard() 选棋盘；BOARD、JAIL 是活的绑定，别的文件 import 进去也跟着变。

export type TileKind = 'start' | 'town' | 'camp' | 'inn' | 'card' | 'tax' | 'jail' | 'pot' | 'gojail';

export type Deck = 'jinnang' | 'chuanwen';

export interface Tile {
  kind: TileKind;
  name: string;
  /** 一句话来历，点格子时显示 */
  note: string;
  /** 州县、山寨、酒店的买价 */
  price?: number;
  /** 州县：同组的两处凑齐才能起建筑 */
  group?: number;
  deck?: Deck;
  /** 课税的银子 */
  tax?: number;
}

/** 州县分组的颜色（棋盘上格子顶边的色条） */
export const GROUP_COLORS = ['#8d6e4a', '#5f9f4f', '#3f8fb0', '#b05f9a', '#d08a2e', '#c0453a', '#6a5acd', '#2f9e8f'];

/** 每组建一级要花的银子 */
export const BUILD_COST = [50, 50, 100, 100, 150, 150, 200, 200];

/** 建筑等级的名字（州县） */
export const LEVEL_NAMES = ['', '茶坊', '酒肆', '酒楼', '客栈', '庄园'];

/** 最高几级（负责人 2026-12-05：三级加到五级） */
export const MAX_LEVEL = LEVEL_NAMES.length - 1;

/** 州县过路银倍数：空地（凑齐一组 ×2）、1–5 级（盖了楼凑齐一组不再翻倍，和原版大富翁一样） */
export const LEVEL_MULT = [1, 4, 10, 20, 30, 40];

/** 山寨、酒店能扩建一次（负责人 2026-12-05）：山寨扩成水寨、酒店加盖客房，过路银翻倍 */
export const EXPAND_NAMES: Partial<Record<TileKind, string>> = { camp: '水寨', inn: '客房' };

export const EXPAND_COST = 150;

/** 别人停在有主的十字坡、浔阳楼，碰上酒店绝活的机会 */
export const INN_TRICK_P = 0.25;

/** 这块地的第 lv 级叫什么（州县：茶坊……庄园；山寨、酒店：水寨、客房） */
export function levelName(i: number, lv: number): string {
  const t = BOARD[i];
  return t.kind === 'town' ? LEVEL_NAMES[lv] : lv ? EXPAND_NAMES[t.kind] ?? '' : '';
}

/** 这块地最多几级 */
export function maxLevelOf(i: number): number {
  const k = BOARD[i].kind;
  return k === 'town' ? MAX_LEVEL : k === 'camp' || k === 'inn' ? 1 : 0;
}

/** 这块地盖一级的原价 */
export function levelCost(i: number): number {
  const t = BOARD[i];
  return t.group !== undefined ? BUILD_COST[t.group] : EXPAND_COST;
}

const town = (name: string, price: number, group: number, note: string): Tile => ({ kind: 'town', name, price, group, note });
const camp = (name: string, note: string): Tile => ({ kind: 'camp', name, price: 200, note });
const inn = (name: string, note: string): Tile => ({ kind: 'inn', name, price: 150, note });
const card = (deck: Deck): Tile =>
  deck === 'jinnang'
    ? { kind: 'card', deck, name: '锦囊', note: '抽一张锦囊：多是走动、吃官司或意外之财。' }
    : { kind: 'card', deck, name: '江湖传闻', note: '抽一张江湖传闻：银钱往来、江湖恩怨。' };

/** 小棋盘：28 格绕一圈（8 × 8 的外圈），从梁山泊出发顺时针走 */
export const SMALL_BOARD: Tile[] = [
  { kind: 'start', name: '梁山泊', note: '起点。每次经过或停下领 150 两（宋江 230 两起，每过一轮多 5 两）。' },
  town('石碣村', 60, 0, '阮氏三雄打鱼的地方。'),
  card('chuanwen'),
  town('东溪村', 60, 0, '晁盖做保正的村子。'),
  camp('少华山', '史进、朱武落草的山寨。'),
  town('阳谷县', 100, 1, '武松做都头的县城。'),
  town('景阳冈', 120, 1, '武松打虎的山冈。'),
  { kind: 'jail', name: '牢城营', note: '路过只是探监。被发配到这里的要坐牢：打点差拨，或掷出对子出狱（被通缉的对子点数要不小于星数）。' },
  town('孟州', 140, 2, '武松醉打蒋门神、血溅鸳鸯楼的地方。'),
  inn('十字坡酒店', '孙二娘、张青开的酒店。过路银 = 骰点 × 5（两家都有 × 12）。'),
  town('快活林', 160, 2, '施恩的酒肉买卖商埠：买下商帮 +1。'),
  camp('二龙山', '鲁智深、杨志、武松占的山寨。'),
  card('jinnang'),
  town('清风寨', 180, 3, '花荣做知寨的寨子。'),
  { kind: 'pot', name: '黄泥冈', note: '智取生辰纲。罚银和课税都堆在这里，谁停下谁劫走。' },
  town('青州', 200, 3, '慕容知府的州城。'),
  card('chuanwen'),
  town('江州', 220, 4, '宋江刺配的地方，戴宗做院长商埠：买下商帮 +1。'),
  inn('浔阳楼', '宋江题反诗的酒楼。过路银 = 骰点 × 5（两家都有 × 12）。'),
  camp('桃花山', '李忠、周通的山寨。'),
  town('无为军', 240, 4, '黄文炳的老家。'),
  { kind: 'gojail', name: '吃官司', note: '停在这里就被拿下，发配牢城营，不经过梁山泊。' },
  town('沧州', 260, 5, '林冲刺配、柴进庄院所在。'),
  town('高唐州', 280, 5, '高廉的州城。'),
  card('jinnang'),
  town('大名府', 320, 6, '卢俊义的家乡，北京大名府商埠：买下商帮 +1。'),
  { kind: 'tax', name: '官府课税', tax: 150, note: '交 150 两课税（银子堆到黄泥冈）。' },
  town('东京', 400, 6, '天子脚下，高太尉的地盘商埠：买下商帮 +1。'),
];

/**
 * 大棋盘：40 格（11 × 11 的外圈），给五到八家打（负责人 2026-12-06：做个八人地图）；四个角和小棋盘一样。
 * 按真实方位排（负责人 2026-12-06）：当中的湖是梁山泊，屏幕上方是北。从梁山泊（南角）出发往东走：
 * 东南边江州一带和梁山脚下 → 东角牢城营 → 东北边青州、登州 → 北角黄泥冈 → 西北边河北、大名府 →
 * 西角吃官司 → 西南边华州、孟州 → 东京。同一组是同一片地方，买价还是越走越贵。
 */
export const BIG_BOARD: Tile[] = [
  SMALL_BOARD[0],
  camp('芒砀山', '樊瑞、项充、李衮的山寨（梁山正南）。'),
  town('揭阳镇', 60, 0, '穆弘、穆春兄弟横行的镇子，去江州的路上。'),
  card('chuanwen'),
  town('江州', 60, 0, '宋江刺配的地方，戴宗做院长商埠：买下商帮 +1。'),
  inn('浔阳楼', '宋江题反诗的酒楼。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  town('无为军', 80, 0, '黄文炳的老家，在江州下游。'),
  card('jinnang'),
  town('东溪村', 100, 1, '晁盖做保正的村子（郓城县）。'),
  town('石碣村', 120, 1, '阮氏三雄打鱼的地方，就在梁山泊边上。'),
  SMALL_BOARD[7],
  town('祝家庄', 140, 1, '独龙冈上的庄子，三打祝家庄。'),
  inn('朱贵酒店', '李家道口梁山的眼线酒店。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  town('清风寨', 160, 2, '花荣做知寨的寨子（青州）。'),
  camp('二龙山', '鲁智深、杨志、武松占的山寨（青州）。'),
  town('青州', 170, 2, '慕容知府的州城。'),
  camp('桃花山', '李忠、周通的山寨（青州）。'),
  town('登州', 180, 2, '解珍、解宝打虎，孙立劫牢的地方（海边）。'),
  card('chuanwen'),
  town('蓟州', 200, 3, '公孙胜修道的地方，杨雄、石秀在这里结义（最北边）。'),
  SMALL_BOARD[14],
  town('沧州', 210, 3, '林冲刺配、柴进庄院所在。'),
  card('jinnang'),
  town('曾头市', 220, 4, '曾家五虎的地盘，晁盖中箭的地方。'),
  town('高唐州', 240, 4, '高廉的州城。'),
  card('chuanwen'),
  town('景阳冈', 250, 5, '武松打虎的山冈。'),
  town('阳谷县', 260, 5, '武松做都头的县城。'),
  card('jinnang'),
  town('大名府', 270, 5, '卢俊义的家乡，北京大名府商埠：买下商帮 +1。'),
  SMALL_BOARD[21],
  town('史家村', 290, 6, '九纹龙史进的庄子（华阴县）。'),
  camp('少华山', '史进、朱武落草的山寨。'),
  town('华州', 300, 6, '贺太守强抢民女，史进行刺不成的地方。'),
  inn('十字坡酒店', '孙二娘、张青开的酒店，去孟州的路上。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  town('孟州', 320, 7, '武松醉打蒋门神、血溅鸳鸯楼的地方。'),
  town('快活林', 350, 7, '施恩的酒肉买卖商埠：买下商帮 +1。'),
  card('chuanwen'),
  SMALL_BOARD[26],
  town('东京', 400, 7, '天子脚下，高太尉的地盘商埠：买下商帮 +1。'),
];

/** 旧的大棋盘（2026-12-06 按方位重排以前；只给读旧存档用）：40 格（11 × 11 的外圈），给五到八家打（负责人 2026-12-06：做个八人地图）；四个角和小棋盘一样 */
export const BIG_BOARD_V1: Tile[] = [
  SMALL_BOARD[0],
  town('石碣村', 60, 0, '阮氏三雄打鱼的地方。'),
  card('chuanwen'),
  town('东溪村', 60, 0, '晁盖做保正的村子。'),
  town('史家村', 80, 0, '九纹龙史进的庄子。'),
  camp('少华山', '史进、朱武落草的山寨。'),
  town('阳谷县', 100, 1, '武松做都头的县城。'),
  card('jinnang'),
  town('景阳冈', 120, 1, '武松打虎的山冈。'),
  inn('十字坡酒店', '孙二娘、张青开的酒店。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  SMALL_BOARD[7],
  town('孟州', 140, 2, '武松醉打蒋门神、血溅鸳鸯楼的地方。'),
  town('快活林', 160, 2, '施恩的酒肉买卖商埠：买下商帮 +1。'),
  camp('二龙山', '鲁智深、杨志、武松占的山寨。'),
  card('chuanwen'),
  town('祝家庄', 170, 3, '独龙冈上的庄子，三打祝家庄。'),
  town('清风寨', 180, 3, '花荣做知寨的寨子。'),
  card('jinnang'),
  town('青州', 200, 3, '慕容知府的州城。'),
  town('揭阳镇', 210, 4, '穆弘、穆春兄弟横行的镇子。'),
  SMALL_BOARD[14],
  town('江州', 220, 4, '宋江刺配的地方，戴宗做院长商埠：买下商帮 +1。'),
  inn('浔阳楼', '宋江题反诗的酒楼。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  camp('桃花山', '李忠、周通的山寨。'),
  town('无为军', 240, 4, '黄文炳的老家。'),
  card('chuanwen'),
  town('蓟州', 250, 5, '公孙胜修道的地方，杨雄、石秀在这里结义。'),
  camp('芒砀山', '樊瑞、项充、李衮的山寨。'),
  town('曾头市', 260, 5, '曾家五虎的地盘，晁盖中箭的地方。'),
  inn('朱贵酒店', '李家道口梁山的眼线酒店。过路银 = 骰点 × 5（有两家以上 × 12）。'),
  SMALL_BOARD[21],
  town('沧州', 270, 6, '林冲刺配、柴进庄院所在。'),
  town('高唐州', 290, 6, '高廉的州城。'),
  card('jinnang'),
  town('华州', 300, 6, '贺太守强抢民女，史进行刺不成的地方。'),
  town('大名府', 320, 7, '卢俊义的家乡，北京大名府商埠：买下商帮 +1。'),
  card('chuanwen'),
  SMALL_BOARD[26],
  town('登州', 350, 7, '解珍、解宝打虎，孙立劫牢的地方。'),
  town('东京', 400, 7, '天子脚下，高太尉的地盘商埠：买下商帮 +1。'),
];

/** big1 = 旧的大棋盘排法（读档时才会用到） */
export type BoardId = 'small' | 'big' | 'big1';

/** 正在用的棋盘（一局开打或读档时选定；同一时间只有一局） */
export let BOARD: Tile[] = SMALL_BOARD;
export let JAIL = SMALL_BOARD.findIndex((t) => t.kind === 'jail');

/** 每家最多几人：小棋盘 4 家、大棋盘 8 家 */
export const MAX_SEATS: Record<BoardId, number> = { small: 4, big: 8, big1: 8 };

export function useBoard(id: BoardId) {
  BOARD = id === 'big' ? BIG_BOARD : id === 'big1' ? BIG_BOARD_V1 : SMALL_BOARD;
  JAIL = BOARD.findIndex((t) => t.kind === 'jail');
}
