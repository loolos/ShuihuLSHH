// 水浒大富翁【新：负责人 2026-12-03 要求】：掷骰绕一圈棋盘、买州县和山寨收过路银、锦囊与江湖传闻、好汉各有一个本事。
// 纯规则，不依赖界面；界面在 src/game/fuweng.ts。设计见 docs/design/15.42.md。
import { EVENTS, FACTION_NAMES, REP_MAX, REP_MIN, REP_TOP, type Faction, type Fx, type PlaceEvent } from './fuweng-events.ts';
import {
  BOUNTY_FAIL, BOUNTY_PER_STAR, BOUNTY_STAR_K, SMUGGLE_SALT_DROP, ARREST_P, REPORT_REWARD, GUARD_COST, GUARD_POWER, HELP_FEE, HERO_POWER, HUASHI_ROUND, LEADER_SHARE, leaderLulin, ROB_JAIL_DIFF, LOOT_SHARE, MISSION_FINE, MISSIONS, NPC_ROB_P, NPC_ROB_POWER,
  ROB_FINE, SALT_BUY_AT, SALT_BUY_NOTE, SALT_MAX, SALT_MIN, SALT_PROFIT, SALT_SELL_AT, SALT_SELL_NOTE, SALT_START, SHANG_SALT_BONUS, SHANG_INN_BONUS, SHANG_PORTS, YIN_DIVIDEND, TAKEOVER_RATE, TAKEOVER_REP, WATER_TILES, YIN_MAX,
  JINGKANG_ROUND, dateOf, festivalOf, winChance,
} from './fuweng-song.ts';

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

/** 大棋盘：40 格（11 × 11 的外圈），给五到八家打（负责人 2026-12-06：做个八人地图）；四个角和小棋盘一样 */
export const BIG_BOARD: Tile[] = [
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
export type BoardId = 'small' | 'big';
/** 正在用的棋盘（一局开打或读档时选定；同一时间只有一局） */
export let BOARD: Tile[] = SMALL_BOARD;
export let JAIL = SMALL_BOARD.findIndex((t) => t.kind === 'jail');
let N = SMALL_BOARD.length;
/** 每家最多几人：小棋盘 4 家、大棋盘 8 家 */
export const MAX_SEATS: Record<BoardId, number> = { small: 4, big: 8 };
export function useBoard(id: BoardId) {
  BOARD = id === 'big' ? BIG_BOARD : SMALL_BOARD;
  JAIL = BOARD.findIndex((t) => t.kind === 'jail');
  N = BOARD.length;
}

// ---------------------------------------------------------------- 好汉

export type HeroId = 'songjiang' | 'wuyong' | 'linchong' | 'luzhishen' | 'chaijin' | 'wusong' | 'daizong' | 'shiqian' | 'huarong' | 'likui';

export interface HeroDef {
  id: HeroId;
  name: string;
  nick: string;
  /** 本事的名字和说明 */
  skill: string;
  text: string;
  /** 头像：原版职业号，或扩展包 mainline 的头像文件 */
  face: number | string;
}

export const HEROES: HeroDef[] = [
  { id: 'songjiang', name: '宋江', nick: '及时雨', skill: '仗义疏财', text: '经过或停在梁山泊领 230 两（别人 150 两），名声越传越远，每过一轮再多 5 两。', face: 6 },
  { id: 'wuyong', name: '吴用', nick: '智多星', skill: '运筹帷幄', text: '掷完、走之前可以重掷（会先标出落点）；开局 2 次，每经过梁山泊补 1 次，最多存 3 次。', face: 10 },
  { id: 'linchong', name: '林冲', nick: '豹子头', skill: '禁军教头', text: '别人停在他的地上，过路银多收四分之一；发配牢城营后下回合直接出狱。', face: 11 },
  { id: 'luzhishen', name: '鲁智深', nick: '花和尚', skill: '占山为王', text: '自己山寨的过路银翻倍。', face: 16 },
  { id: 'chaijin', name: '柴进', nick: '小旋风', skill: '大官人', text: '开局多带 300 两，买地、盖楼、扩建九折；停在自己的地上一次能连盖两级（别人一次一级）；家有丹书铁券，通缉最多 2 星。', face: 26 },
  { id: 'wusong', name: '武松', nick: '行者', skill: '打虎英雄', text: '有仇必报：谁收了他过路银、偷他劫他拿他害他，三回合内武松走过仇家可以寻仇比武，赢了讨回一倍半。三碗不过冈：停在酒店或酒肆以上的州县能喝酒，每碗下一场比武 +1，打完就醒，喝多了可能醉倒歇一回合。', face: 'faces/wusong.png' },
  { id: 'daizong', name: '戴宗', nick: '神行太保', skill: '神行法', text: '每次可选掷 1、2 或 3 颗骰子（只有掷 2 颗算对子）。', face: 'faces/daizong.png' },
  { id: 'shiqian', name: '时迁', nick: '鼓上蚤', skill: '飞檐走壁', text: '交过路银时有四成机会溜走不交；停在有别家好汉的格子上可以偷钱，掷骰定偷多少。', face: 'faces/shiqian.png' },
  { id: 'huarong', name: '花荣', nick: '小李广', skill: '神箭', text: '百步穿杨：劫纲、拿人不用走过对方，停下的地方往前 5 格内的也射得着，隔空放箭比武 +2。百发百中：比武时掷两颗骰子取大的。', face: 'faces/huarong.png' },
  { id: 'likui', name: '李逵', nick: '黑旋风', skill: '双斧开路', text: '走过别家好汉身边可以抡斧子打一架，赢了抢对方 5% 的现银，输了赔汤药钱，打不打得赢都官府 -1。掷出对子斧劲上来，下一场比武 +1。劫法场：走过牢城营可以掷骰把坐牢的人劫出来收谢银，失手自己下狱。只劫纲、不押运，也不帮人护送。天杀星：停在盖了楼的州县上（自己的也算）有五分之一的机会性起砍掉一级。', face: 'faces/likui.png' },
];
export const heroOf = (id: HeroId) => HEROES.find((h) => h.id === id)!;

// ---------------------------------------------------------------- 卡

export interface Card {
  title: string;
  text: string;
  fx: Fx;
  /** 另外的效果（如商帮关系） */
  also?: Fx[];
}

const at = (name: string) => BOARD.findIndex((t) => t.name === name);

export const CARDS: Record<Deck, Card[]> = {
  jinnang: [
    { title: '雪夜上梁山', text: '林冲风雪夜投梁山。前往梁山泊，领过路银。', fx: { t: 'to', tile: 0 } },
    { title: '神行千里', text: '戴宗作起神行法，一日八百里。前往江州。', fx: { t: 'to', tile: at('江州') } },
    { title: '浔阳楼题反诗', text: '醉后题了反诗，被黄文炳告发。押入牢城营。', fx: { t: 'jail' } },
    { title: '柴大官人的书信', text: '柴进修书给牢城管营，留着可免一次牢狱。', fx: { t: 'pardon' } },
    { title: '风雪山神庙', text: '草料场起火，连夜往回奔。后退 3 步。', fx: { t: 'back', n: 3 } },
    { title: '清风寨赏灯', text: '元宵节到清风寨看灯。前往清风寨。', fx: { t: 'to', tile: at('清风寨') } },
    { title: '高太尉陷害', text: '误入白虎节堂。罚银 150 两（堆到黄泥冈）。', fx: { t: 'pay', n: 150 } },
    { title: '大闹五台山', text: '醉打山门，要赔修缮钱。每一级建筑付 25 两。', fx: { t: 'repair', n: 25 } },
    { title: '浪里白条', text: '张顺在浔阳江上等你。前往浔阳楼。', fx: { t: 'to', tile: at('浔阳楼') } },
    { title: '七星聚义', text: '晁盖、吴用聚齐好汉。每位好汉送你 50 两。', fx: { t: 'collectEach', n: 50 } },
    { title: '梁山招兵', text: '投奔山寨入伙。前往前方最近的山寨。', fx: { t: 'nearestCamp' } },
    { title: '东京献艺', text: '御街卖艺得了赏钱。前往东京。', fx: { t: 'to', tile: at('东京') } },
    { title: '汴河纲船', text: '搭上汴河的纲船贩货进京，沿路客商都认得你了。前往东京，商帮 +1。', fx: { t: 'to', tile: at('东京') }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { title: '抢了行市', text: '压价抢了同行的大主顾，行会里都说你不讲规矩。商帮 -1。', fx: { t: 'rep', f: 'shang', n: -1 } },
    { title: '入中粮草', text: '替朝廷往边地运了一批粮草，官府拿盐引抵价。得盐引 2 张。', fx: { t: 'yin', n: 2 } },
  ],
  chuanwen: [
    { title: '景阳冈打虎', text: '阳谷县悬赏捕虎，你也分得赏银 150 两。', fx: { t: 'gain', n: 150 } },
    { title: '杨志卖刀', text: '祖传宝刀卖了个好价钱。得 120 两。', fx: { t: 'gain', n: 120 } },
    { title: '十字坡黑店', text: '吃了孙二娘的蒙汗药，歇一回合。', fx: { t: 'skip' } },
    { title: '时迁盗甲', text: '鼓上蚤顺手牵羊，从最富的好汉那里偷来 100 两。', fx: { t: 'steal', n: 100 } },
    { title: '及时雨', text: '仗义疏财，送每位好汉 50 两。', fx: { t: 'payEach', n: 50 } },
    { title: '倒拔垂杨柳', text: '泼皮们服了，凑钱孝敬 80 两。', fx: { t: 'gain', n: 80 } },
    { title: '阎婆惜讨招文袋', text: '被讹了一笔。付 100 两（堆到黄泥冈）。', fx: { t: 'pay', n: 100 } },
    { title: '梁山分金', text: '山寨大秤分金银。得 200 两。', fx: { t: 'gain', n: 200 } },
    { title: '柴进庄上做客', text: '大官人厚礼相送。得 100 两。', fx: { t: 'gain', n: 100 } },
    { title: '吃了官司', text: '打点衙门花了讼银 50 两（堆到黄泥冈）。', fx: { t: 'pay', n: 50 } },
    { title: '江湖救急', text: '路上救了一位好汉，他送你一张柴大官人的书信。', fx: { t: 'pardon' } },
    { title: '卖枣贩子', text: '跟着枣贩子把一车枣子卖完了，同行都认了你。得 60 两，商帮 +1。', fx: { t: 'gain', n: 60 }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { title: '赊欠货款', text: '赊了客商的货迟迟没还，被告到了行会。商帮 -1。', fx: { t: 'rep', f: 'shang', n: -1 } },
    { title: '蔡京改钞法', text: '蔡太师又改了盐钞法，旧盐引只认一半。各家的盐引作废一半。', fx: { t: 'saltCut' } },
    { title: '劫富济贫', text: '梁山好汉替天行道，从身家最多的那家取走一成现银，平分给身家最少的两家。', fx: { t: 'robin' } },
    { title: '西夏用兵', text: '西边打仗，边地缺粮，盐引行价涨 40 两。', fx: { t: 'saltPrice', n: 40 } },
  ],
};

// ---------------------------------------------------------------- 局面

export interface Player {
  hero: HeroId;
  name: string;
  human: boolean;
  cash: number;
  pos: number;
  /** 0 = 自由；>0 = 在牢城营，已坐了几回合（1 起） */
  jail: number;
  out: boolean;
  /** 吴用剩下的重掷次数 */
  rerolls: number;
  /** 吴用：重掷用掉以后经过梁山泊的次数（满两回补一次） */
  wit?: number;
  pardons: number;
  skip: boolean;
  /** 本回合掷出对子的次数 */
  doubles: number;
  /** 和官府、绿林、商帮的关系（-5 到 +5）；官府为负 = 被通缉，星级 = 负几 */
  rep: Record<Faction, number>;
  /** 正在押运的纲（MISSIONS 序号）；没有 = null */
  convoy: Convoy | null;
  /** 手里的盐引 */
  yin: number;
  /** 高唐州进奉换来的人情：下回被官差认出时放过一次（负责人 2026-12-06） */
  shield?: number;
  /** 武松记的仇（负责人 2026-12-06：有仇必报）：仇家、那笔账、到第几轮为止、怎么结的仇 */
  grudge?: { who: number; amt: number; until: number; why: string };
  /** 武松的醉意（三碗不过冈）：几碗（每碗比武 +1），打一架就用完（负责人 2026-12-06） */
  drunk?: { n: number };
  /** 李逵掷出对子：斧劲上来，下一场比武 +1，打一架就用完（负责人 2026-12-06） */
  fury?: boolean;
}

export interface Convoy {
  m: number;
  /** 还能走几回合（自己的回合结束时减一，到 0 没送到就失陷） */
  left: number;
  /** 已经过了 via（生辰纲的黄泥冈） */
  via: boolean;
  /** 雇了镖师 */
  guard: boolean;
}

export type PromptKind = 'event' | 'mission' | 'convoy' | 'join' | 'bounty' | 'buySalt' | 'sellSalt' | 'takeover' | 'raid' | 'troops' | 'bribe' | 'donate' | 'steal' | 'revenge' | 'drink' | 'axe' | 'rescue';

/** 等人做的选择；who 不一定是当前回合的人（路过的押运队、被拿的人、帮哪一边） */
export interface Prompt {
  kind: PromptKind;
  who: number;
  title: string;
  text: string;
  /** key 给规则用，label 给人看 */
  options: { key: string; label: string }[];
  /** event：EVENTS 序号；mission：MISSIONS 序号 */
  ref?: number;
  /** convoy / bounty：对手 */
  other?: number;
  /** convoy / bounty：花荣隔空放箭（对手在停下的地方前头） */
  ranged?: boolean;
  /** 选完以后当前回合的人从 arrive 的第几步接着走 */
  resume: number;
  /** 当前回合的人那时站的格子（被挪走就不再接着结算） */
  at: number;
}

/** 正在凑人的一场架：押运（护送 / 劫纲两派）或拿人 */
export interface Fight {
  kind: 'convoy' | 'bounty' | 'raid' | 'revenge' | 'axe';
  /** 花荣隔空放箭（停下的地方往前几格内的对手） */
  ranged?: boolean;
  /** 押运的调了官兵护纲 */
  troops?: boolean;
  /** 劫寨：哪一块地 */
  tile?: number;
  /** 寻仇：那笔账 */
  amt?: number;
  /** 防守方（押运的、被通缉的）和进攻方（劫纲的、拿人的）带头的 */
  def: number;
  atk: number;
  defs: number[];
  atks: number[];
  resume: number;
  at: number;
}

export type Beat =
  | { t: 'dice'; who: number; dice: number[] }
  | { t: 'move'; who: number; path: number[] }
  | { t: 'card'; who: number; deck: Deck; card: Card }
  /** 地点事件（奇遇、选择事的结果） */
  | { t: 'event'; who: number; title: string; text: string }
  | { t: 'log'; text: string; who?: number }
  | { t: 'cash'; who: number; delta: number }
  /** 比武（劫纲 / 护送、拿人 / 被通缉、七星聚义）：界面给卷进去的玩家放对决动画 */
  | { t: 'fight'; who: number; title: string; atk: FightSide; def: FightSide; atkWin: boolean };

export interface FightSide {
  /** 带头的在前；七星聚义这种没有玩家的是空的，用 npc 名字 */
  ids: number[];
  npc?: string;
  /** 这一方是干什么的，如「劫纲」「护送」「拿人」「被通缉」 */
  label: string;
  roll: number;
  power: number;
  /** 加值逐项列出（负责人 2026-12-05：写清楚每样加几），如「本事 +1」「帮手 1 人 +2」 */
  parts: string[];
}

export type Phase =
  /** 回合开始：能掷骰（坐牢时能打点）、能起建筑 */
  | 'start'
  /** 掷了骰子还没走：吴用可重掷 */
  | 'rolled'
  /** 停在没主的州县、山寨、酒店上，问买不买 */
  | 'buy'
  /** 等人做选择（s.prompt，选的人可能不是当前回合的人） */
  | 'choice'
  /** 这一步做完了：对子可再掷，否则结束回合 */
  | 'done'
  | 'over';

export interface GameOptions {
  seats: { hero: HeroId; human: boolean }[];
  /** 打满几轮按身家定胜负；0 = 打到只剩一家或靖康之变（第 96 轮） */
  rounds: number;
  seed?: number;
  /** 棋盘大小，默认小棋盘 */
  board?: BoardId;
}

export interface GameState {
  players: Player[];
  owner: (number | null)[];
  level: number[];
  turn: number;
  round: number;
  rounds: number;
  pot: number;
  phase: Phase;
  dice: number[];
  /** 再掷一次（对子） */
  again: boolean;
  decks: Record<Deck, number[]>;
  winner: number | null;
  seed: number;
  /** 旧存档：正在等的选择事（EVENTS 序号），读档时转成 prompt */
  choice?: number | null;
  /** 正在等的选择 */
  prompt?: Prompt | null;
  /** 后面排着的选择（劫纲时问其他人帮哪边） */
  queue?: Prompt[];
  fight?: Fight | null;
  /** 盐引行价（每引几两） */
  salt: number;
  /** 被官府查封的地：地块序号 → 封到第几轮（含） */
  sealed: Record<number, number>;
  /** 物价系数（每两年按场上总身家重算；旧档没有就按老算法） */
  price?: number;
  /** 开局时四家身家合计（算物价用） */
  worth0?: number;
  /** 棋盘大小（旧档没有 = 小棋盘） */
  board?: BoardId;
}

const START_CASH = 1500;
/** arrive() 的步数（选完事以后从哪一步接着走；走完就照常结算） */
const ARRIVE_STEPS = 13;
/** 停下拿钱换声望的地方（负责人 2026-12-06 挑的三处）：底价跟着物价涨，关系越高越贵（底价 × max(1, 1 + 关系/2)），一次停留换 1 点 */
export const DONATE_PLACES: Record<string, { f: Faction; base: number; title: string; text: string; label: string }> = {
  高唐州: { f: 'gov', base: 120, title: '高知府府上进奉', text: '高唐州知府高廉是高太尉的兄弟，府上收礼从不推辞。', label: '进奉' },
  十字坡酒店: { f: 'lulin', base: 100, title: '包下孙二娘的酒店', text: '十字坡孙二娘的酒店南来北往的好汉都认得，包下来请一回，江湖上传开你的名头。', label: '包店请客' },
  江州: { f: 'shang', base: 180, title: '浔阳楼宴请客商', text: '江州是江南的大码头，在浔阳楼摆一桌请各路客商，商帮记你一份情。', label: '摆酒' },
};
/** 停在牢城营探监：使钱买通差拨，给牢里的一家罪加一等（官府 -1、通缉多一星；负责人 2026-12-06），跟着物价涨 */
export const BRIBE_COST = 100;
/** 时迁停在有别家好汉的格子上可以偷钱：掷一颗骰子，每点偷对方现银的 STEAL_PCT（负责人 2026-12-06：按对方银两的比例） */
/** 武松有仇必报：记仇管几轮、寻仇赢了讨回几倍、输了赔多少（负责人 2026-12-06） */
export const GRUDGE_ROUNDS = 3, REVENGE_MUL = 1.5, REVENGE_FAIL = 60;
/** 武松三碗不过冈：最多几碗、醉意管几回合、每碗酒钱 */
export const DRUNK_MAX = 3, DRINK_COST = 10;
export const STEAL_PCT = 0.02;
/** 李逵双斧开路：赢了抢对方现银的几成、输了赔多少汤药钱（负责人 2026-12-06） */
export const AXE_PCT = 0.05, AXE_FAIL = 60;
/** 李逵劫法场：走过或停在牢城营时劫出坐牢的人，被救的给的谢银（随物价）（负责人 2026-12-06） */
export const RESCUE_FEE = 100;
/** 劫法场掷骰（负责人 2026-12-06）：一颗骰子 + 本事 + 斧劲 + 绿林 +2 以上兄弟接应 +1，到 RESCUE_NEED 才劫得成；不成李逵自己下狱、官府 -1 */
export const RESCUE_NEED = 6;
/** 李逵性起拆房（负责人 2026-12-06：不分敌我）：停在盖了楼的州县上，有这个机会砍掉一级（自己的也砍） */
export const RAZE_P = 0.2;
/** 砍了别人的楼赔多少：那一级盖楼钱的几成（负责人 2026-12-06：砍别人的楼才赔，但不多；自己的不赔） */
export const RAZE_PAY = 0.5;
/** 牢里每多关一家，劫法场要的点数多几（负责人 2026-12-06：必须都劫出来，人多要的点数多一点） */
export const RESCUE_NEED_EACH = 1;
/** 李逵越狱：坐牢时不掷对子，改掷一颗骰子加本事、斧劲、绿林接应，到这个点数就砍出牢城营（负责人 2026-12-06） */
export const BREAK_NEED = 6;
/** 花荣百步穿杨：停下的地方往前几格内都射得着、隔空放箭比武加几 */
export const ARROW_RANGE = 5, ARROW_POWER = 2;
/** 时迁交过路银时溜走的机会（负责人 2026-12-06：本事改成 0 后增强技能，1/4 → 0.4） */
export const SHIQIAN_DODGE = 0.4;
/** 劫寨（负责人 2026-12-05）：盖到第几级起别家能劫；最多拆几级；每点赢面抢走几成过路银；输了的汤药钱（每差一点再加一份）；输几点以上被庄客拿住送官 */
export const RAID_LEVEL = 3, RAID_MAX_DOWN = 3, RAID_LOOT = 0.2, RAID_FEE = 50, RAID_JAIL_DIFF = 3;
/** 劫寨要绿林几点、每劫一回用掉几点人情（负责人 2026-12-05：绿林 4 以上才能劫，要用掉人情；同日改成 +3） */
export const RAID_REP = 3, RAID_COST = 2;
/** 官府用掉人情（负责人 2026-12-05）：查封（要几点、用几点、封几轮）、陷害（要几点、用几点、对方官府降几）、调兵护纲（要几点、用几点、比武加几） */
/** 查封：官府 ≥3 用 1 点（负责人 2026-12-06：原 2 点太多）；封几回合掷一颗骰子（负责人 2026-12-05） */
export const SEAL_REP = 3, SEAL_COST = 1;
export const FRAME_REP = 4, FRAME_COST = 2, FRAME_HIT = 2;
export const TROOP_REP = 2, TROOP_COST = 1, TROOP_POWER = 2;
const PASS_GO = 150;
/** 物价 = (总身家 ÷ 开局总身家) 的几次方（负责人 2026-12-06：原先平方根，略调低） */
export const PRICE_POW = 0.4;
/** 吴用重掷：开局几次、经过梁山泊补几次、最多存几次（负责人 2026-12-06：整局 2 次太少）：原先开局 1 次、每两回梁山泊补 1 次、最多 1 次；本事改成 0 后（同日）开局 2 次、每回梁山泊补 1 次、最多 3 次 */
export const WUYONG_REROLLS = 2, WUYONG_REFILL_LAPS = 1, WUYONG_MAX = 3;
/** 柴进买地、盖楼、扩建的折扣（负责人 2026-12-05：八折 → 六五折；2026-12-06 连盖两级成了柴进专属，回调到九折） */
export const CHAIJIN_RATE = 0.9;
/** 宋江在梁山泊多领：70 + 每轮 5 两（负责人 2026-12-06 要宋江再强一点，原 100 + 每轮 2；及时雨名声越传越远，长局更值钱） */
export const SONGJIANG_BONUS = 80, SONGJIANG_PER_ROUND = 5;
/** 仗义疏财（负责人 2026-12-06：第二年起，身家第一的领梁山泊银子少、最后一名多）：从这一轮起，第一名 ×LEAD、最后一名 ×LAST */
export const AID_ROUND = 13, AID_LEAD = 0.8, AID_LAST = 1.5;
/** 分批开放（负责人 2026-12-06：开局信息太多，新手看不过来）：这些机制从第几轮（月）起才有 */
export const UNLOCK = {
  /** 押运、劫纲；官差拿人、悬赏拿人 */
  convoy: 4,
  law: 4,
  /** 盐引买卖、节令 */
  salt: 7,
  fest: 7,
  /** 各势力的本事（查封、劫寨、陷害、调兵护纲、托眼线、强买、劫牢）、花钱结交、买通差拨（负责人 2026-12-06 由第二年提前到七月） */
  power: 7,
  /** 贩私盐（负责人 2026-12-06：放到第二年） */
  smuggle: 13,
} as const;
export type UnlockId = keyof typeof UNLOCK;
export const UNLOCK_NOTES: { round: number; text: string }[] = [
  { round: UNLOCK.convoy, text: '各地开始托人押运纲运（路上会有人劫纲），官府也开始按海捕文书拿人、悬赏捉拿被通缉的。' },
  { round: UNLOCK.salt, text: '京城榷货务开卖盐引，盐场能兑盐；各月的节令也开始了。官府、绿林、商帮的关系够了能使本事（查封、陷害、劫寨、托眼线、强买……），几处地方能花钱结交，牢城营能买通差拨。' },
  { round: HUASHI_ROUND, text: '到了第四年：官家修艮岳，花石纲越运越多，无为军开始有人托运花石纲（赏银 800 两，天下第一等的大纲；劫下来的主犯绿林 +4）。' },
  { round: UNLOCK.smuggle, text: '到了第二年：江上有了李俊的私盐船，停在江州、石碣村可能碰上，能一起卖也能告官。' },
];
/** 劫富济贫（传闻）：取身家第一那家现银的一成，平分给身家最低的两家 */
export const ROBIN_SHARE = 0.1;
/** 电脑找第一名的麻烦（负责人 2026-12-06）：对第一名下手估值 ×1.3 再加一点，第二名以下互相下手减一点 */
/** 柴进丹书铁券：官府关系最低 -2（通缉最多 2 星） */
export const CHAIJIN_GOV_MIN = -2;
const AI_LEAD_MUL = 1.3, AI_LEAD_ADD = 40, AI_PEER_SUB = 30;
const BAIL = 50;
/** 打点出狱按通缉星数的倍数：0–5 星（负责人 2026-12-05） */
export const BAIL_STAR_K = [1, 1, 3, 6, 10, 15];
/** 绿林 +3 / +4 / +5：坐牢时每回合开头被山寨兄弟劫牢的机会（负责人 2026-12-05） */
export const JAILBREAK_P: Record<number, number> = { 3: 0.06, 4: 0.08, 5: 0.1 };
/** 物价：每 PRICE_YEARS 轮（两年）按场上总身家重算一次：系数 = √(没出局各家身家合计 ÷ 开局合计)，取一位小数，最低 1（负责人 2026-12-06；原来是两年固定涨 PRICE_STEP） */
export const PRICE_YEARS = 24, PRICE_STEP = 0.1;
/** 强买另付几次过路银 */
export const TAKEOVER_RENTS = 3;
/** 停在自己的州县上一次最多连盖几级 */
export const BUILD_PER_STOP = 1;
/** 柴进家大业大，停一次能连盖两级（负责人 2026-12-06：连盖两级改成柴进专属，别人一次一级） */
export const CHAIJIN_BUILD_PER_STOP = 2;
/** 绿林 -4 以下停在别人的山寨被抢多少 */
const LULIN_FOE_ROB = 100;

export class Fuweng {
  s: GameState;
  beats: Beat[] = [];

  /** 接着打存下来的一局 */
  static load(state: GameState): Fuweng {
    const g = new Fuweng({ seats: state.players.map((p) => ({ hero: p.hero, human: p.human })), rounds: state.rounds, seed: 1, board: state.board });
    g.s = structuredClone(state);
    // 旧存档没有的字段
    for (const p of g.s.players) {
      p.rep ??= { gov: 0, lulin: 0, shang: 0 };
      // 2026-12-05 柴家庄换成商帮
      const old = p.rep as typeof p.rep & { chai?: number };
      if (old.chai !== undefined) delete old.chai;
      p.rep.shang ??= 0;
      p.convoy ??= null;
      p.yin ??= 0;
    }
    g.s.salt ??= SALT_START;
    g.s.sealed ??= {};
    g.s.queue ??= [];
    g.s.fight ??= null;
    if (g.s.phase === 'choice' && !g.s.prompt && g.s.choice != null) {
      const e = EVENTS[g.s.choice];
      g.s.prompt = { kind: 'event', who: g.s.turn, title: e.title, text: e.text, options: e.options!.map((o, j) => ({ key: String(j), label: o.label })), ref: g.s.choice, resume: ARRIVE_STEPS, at: g.s.players[g.s.turn].pos };
    }
    delete g.s.choice;
    return g;
  }

  constructor(o: GameOptions) {
    const seed = (o.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    useBoard(o.board ?? 'small');
    this.s = {
      players: o.seats.map((x) => ({
        hero: x.hero,
        name: heroOf(x.hero).name,
        human: x.human,
        cash: START_CASH + (x.hero === 'chaijin' ? 300 : 0),
        pos: 0,
        jail: 0,
        out: false,
        rerolls: x.hero === 'wuyong' ? WUYONG_REROLLS : 0,
        pardons: 0,
        skip: false,
        doubles: 0,
        rep: { gov: 0, lulin: 0, shang: 0 },
        convoy: null,
        yin: 0,
      })),
      owner: BOARD.map(() => null),
      level: BOARD.map(() => 0),
      turn: 0,
      round: 1,
      rounds: o.rounds,
      pot: 0,
      phase: 'start',
      dice: [],
      again: false,
      decks: { jinnang: [], chuanwen: [] },
      winner: null,
      seed,
      prompt: null,
      queue: [],
      fight: null,
      salt: SALT_START,
      sealed: {},
      board: o.board ?? 'small',
      price: 1,
    };
    this.s.worth0 = this.s.players.reduce((a, _p, k) => a + this.worth(k), 0);
    this.s.decks.jinnang = this.shuffle(CARDS.jinnang.length);
    this.s.decks.chuanwen = this.shuffle(CARDS.chuanwen.length);
  }

  // -------------------------------------------------------------- 随机数（mulberry32，局面里存种子，读档可续）
  private rand(): number {
    let t = (this.s.seed = (this.s.seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** 押往牢城营路上，绿林兄弟劫不劫囚车：掷一颗骰子，点数不大于绿林关系才劫成（负责人 2026-12-06：跟声望走，不是总一半）；通缉星数不变 */
  private rescued(who: number) {
    const lulin = this.s.players[who].rep.lulin;
    if (lulin <= 0 || this.die() > lulin) return false;
    this.repFx(who, 'lulin', -1); // 劫一次囚车欠兄弟一份人情，用掉 1 点绿林（负责人 2026-12-06）
    return true;
  }
  private die = () => 1 + Math.floor(this.rand() * 6);
  private shuffle(n: number): number[] {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  get cur(): Player {
    return this.s.players[this.s.turn];
  }
  /** 取走并清空待播放的事件 */
  take(): Beat[] {
    const b = this.beats;
    this.beats = [];
    return b;
  }
  private log(text: string, who = this.s.turn) {
    this.beats.push({ t: 'log', text, who });
  }
  private cash(who: number, delta: number) {
    if (!delta) return;
    this.s.players[who].cash += delta;
    this.beats.push({ t: 'cash', who, delta });
  }

  // -------------------------------------------------------------- 查询

  /** 某组的格子 */
  groupTiles(g: number): number[] {
    return BOARD.flatMap((t, i) => (t.kind === 'town' && t.group === g ? [i] : []));
  }
  /** 一组州县全归一家 */
  ownsGroup(who: number, g: number): boolean {
    return this.groupTiles(g).every((i) => this.s.owner[i] === who);
  }
  countKind(who: number, kind: TileKind): number {
    return BOARD.filter((t, i) => t.kind === kind && this.s.owner[i] === who).length;
  }
  /** 这一轮的节令（没有就是平常月份） */
  /** 物价：每过两年（24 轮）按场上总身家重算（负责人 2026-12-05 两年涨一成；2026-12-06 改成看身家，同日改成 0.4 次方、除地价和过路银外都跟着涨）；地价、过路银、盐引不跟着涨 */
  get priceK(): number {
    return this.s.price ?? 1 + PRICE_STEP * Math.floor(Math.max(0, this.s.round - 1) / PRICE_YEARS);
  }
  /** 两年一次：按场上总身家重算物价 */
  private repriceByWorth(): number {
    const s = this.s, w0 = s.worth0 ?? s.players.length * 1500;
    const total = s.players.reduce((a, p, k) => a + (p.out ? 0 : this.worth(k)), 0);
    return Math.max(1, Math.round(Math.pow(total / w0, PRICE_POW) * 10) / 10);
  }
  /** 按物价折算的银两（事件、卡、押运、悬赏、罚银……） */
  inf(n: number): number {
    return Math.round(n * this.priceK);
  }
  /** 把说明里的「N 两」按物价改写 */
  infText(text: string): string {
    return this.priceK === 1 ? text : text.replace(/(\d+) 两/g, (_, n) => `${this.inf(Number(n))} 两`);
  }
  get festival() {
    return this.open('fest') ? festivalOf(this.s.round) : undefined;
  }
  /** 这个机制开放了没有（UNLOCK） */
  open(id: UnlockId): boolean {
    return this.s.round >= UNLOCK[id];
  }
  /** 这一轮的年月 */
  get date(): string {
    return dateOf(this.s.round);
  }
  private isFest(id: string): boolean {
    return this.festival?.id === id;
  }
  /** 课税多少（秋税翻倍；官府 -4 以下画影图形，再翻倍） */
  taxOf(i: number, who = this.s.turn): number {
    return this.inf((BOARD[i].tax ?? 0) * (this.isFest('qiushui') ? 2 : 1) * (this.s.players[who].rep.gov <= -REP_TOP ? 2 : 1));
  }
  /** 打点出狱要多少（负责人 2026-12-06：官府 -4 不再另外翻倍，星数倍数已经够了） */
  /** 打点出狱的价钱（负责人 2026-12-05：随通缉星数、官府、绿林关系浮动）：
   *  底价 50 × 星数倍数（1–5 星 1/3/6/10/15 倍）；官府每 +1 少一成；绿林只在负数时算，每 -1 多一成（同伙出卖）；
   *  官府 -4 以下再翻倍；按 5 两取整，最少 20 两 */
  bailCost(who = this.s.turn): number {
    const r = this.s.players[who].rep;
    // 负责人 2026-12-05：打点钱也跟着物价涨
    let n = BAIL * BAIL_STAR_K[Math.min(5, this.wanted(who))] * this.priceK;
    n *= 1 - 0.1 * Math.max(0, r.gov);
    n *= 1 + 0.1 * Math.max(0, -r.lulin);
    return Math.max(20, Math.round(n / 5) * 5);
  }
  /** 悬赏、举报赏：每星底价 × 星数倍数（BOUNTY_STAR_K，非线性）× 物价，凑到 5 的倍数 */
  starPay(base: number, stars: number): number {
    return Math.round((this.inf(base) * BOUNTY_STAR_K[Math.min(5, stars)]) / 5) * 5;
  }
  /** 这块地正被官府查封（不收过路银） */
  isSealed(i: number): boolean {
    return (this.s.sealed?.[i] ?? 0) >= this.s.round;
  }
  /** 停在 i 要交的过路银（inn 要骰点） */
  rent(i: number, roll = 7): number {
    const o = this.s.owner[i];
    if (o === null || this.isSealed(i)) return 0;
    const r = this.baseRent(i, o, roll);
    return this.s.players[o].hero === 'linchong' ? Math.round(r * 1.25) : r;
  }
  private baseRent(i: number, o: number, roll: number): number {
    const t = BOARD[i];
    if (t.kind === 'town') {
      const base = Math.round(t.price! / 6);
      const lv = this.s.level[i];
      return base * LEVEL_MULT[lv] * (!lv && this.ownsGroup(o, t.group!) ? 2 : 1);
    }
    // 山寨、酒店：扩建过翻倍，跟着物价涨（负责人 2026-12-05）
    const ex = (this.s.level[i] ? 2 : 1) * this.priceK;
    if (t.kind === 'camp') {
      const r = Math.round(40 * 2 ** (this.countKind(o, 'camp') - 1) * (this.isFest('chongyang') ? 2 : 1) * ex);
      return this.s.players[o].hero === 'luzhishen' ? r * 2 : r;
    }
    // 商帮 -2 以下：客商绕着走，酒店过路银减半（负责人 2026-12-05）
    if (t.kind === 'inn') return Math.round(roll * (this.countKind(o, 'inn') >= 2 ? 12 : 5) * (this.isFest('yuanxiao') ? 2 : 1) * ex * (this.s.players[o].rep.shang <= -REP_TOP ? 0 : this.s.players[o].rep.shang <= -2 ? 0.5 : 1));
    return 0;
  }
  /** 身家排名：活着的人按身家从高到低 */
  ranking(): number[] {
    return this.s.players.map((_, k) => k).filter((k) => !this.s.players[k].out).sort((a, b) => this.worth(b) - this.worth(a));
  }
  /** 身家第一（并列不算，返回 -1） */
  leader(): number {
    const r = this.ranking();
    return r.length > 1 && this.worth(r[0]) > this.worth(r[1]) ? r[0] : -1;
  }
  /** 身家最后一名（并列不算，返回 -1） */
  laggard(): number {
    const r = this.ranking(), n = r.length;
    return n > 1 && this.worth(r[n - 1]) < this.worth(r[n - 2]) ? r[n - 1] : -1;
  }
  /** 身家 = 现银 + 地价 + 建筑花费 + 盐引行价 */
  worth(who: number): number {
    let w = this.s.players[who].cash + this.s.players[who].yin * this.s.salt;
    BOARD.forEach((t, i) => {
      if (this.s.owner[i] !== who) return;
      w += t.price ?? 0;
      w += this.s.level[i] * levelCost(i);
    });
    return w;
  }
  /** 停在自己的州县（山寨、酒店）上能不能加盖一级（像大富翁：走到自己的地上才能盖） */
  canBuild(i: number): boolean {
    const s = this.s;
    if (s.owner[i] !== s.turn || s.level[i] >= maxLevelOf(i)) return false;
    return this.cur.cash >= this.buildCost(i);
  }
  /** 这一家在 i 加盖一级要花多少（柴进九折） */
  buildCost(i: number, who = this.s.turn): number {
    return Math.round(this.inf(levelCost(i)) * (this.s.players[who].hero === 'chaijin' ? CHAIJIN_RATE : 1) * (this.s.players[who].rep.shang >= REP_TOP ? 0.9 : 1));
  }
  /** 商帮关系折扣：+4 以上九折，+2 以上九五折，-2 以下贵一成 */
  shangRate(who: number): number {
    const r = this.s.players[who].rep.shang;
    return r >= REP_TOP ? 0.9 : r >= 2 ? 0.95 : r <= -2 ? 1.1 : 1;
  }
  /** 这一家买一张盐引要花多少（行价 × 商帮折扣） */
  saltBuy(who: number): number {
    return Math.round(this.s.salt * this.shangRate(who));
  }
  /** 这一家在盐场兑一张盐引得多少（行价 + 40，商帮 +2 以上再 +20） */
  saltSell(who: number): number {
    return this.s.salt + SALT_PROFIT + (this.s.players[who].rep.shang >= 2 ? SHANG_SALT_BONUS : 0);
  }
  /** 这一家买 i 要花多少（柴进九折，清明九折，商帮 +2 九五折、-2 贵一成） */
  priceFor(i: number, who = this.s.turn): number {
    const p = (BOARD[i].price ?? 0) * (this.s.players[who].hero === 'chaijin' ? CHAIJIN_RATE : 1) * (this.isFest('qingming') ? 0.9 : 1) * this.shangRate(who);
    return Math.round(p);
  }
  /** 现在问的是买地还是盖楼 */
  get offer(): 'buy' | 'build' | null {
    if (this.s.phase !== 'buy') return null;
    return this.s.owner[this.cur.pos] === null ? 'buy' : 'build';
  }
  /** 这回合能掷几颗骰子 */
  diceChoices(): number[] {
    return this.cur.hero === 'daizong' && !this.cur.jail ? [1, 2, 3] : [2];
  }

  // -------------------------------------------------------------- 动作

  private build(i: number): boolean {
    if (!this.canBuild(i)) return false;
    const cost = this.buildCost(i);
    this.cash(this.s.turn, -cost);
    this.s.level[i]++;
    this.log(`${this.cur.name}在${BOARD[i].name}${BOARD[i].kind === 'town' ? '盖起' : '扩建'}${levelName(i, this.s.level[i])}（花 ${cost} 两）。`);
    // 盖到酒楼、庄园，买卖做大了，商帮 +1（负责人 2026-12-05）
    if (BOARD[i].kind === 'town' && (this.s.level[i] === 3 || this.s.level[i] === 5)) this.repFx(this.s.turn, 'shang', 1);
    return true;
  }

  /** 坐牢时花银子打点出狱（之后照常掷骰） */
  bail(): boolean {
    const p = this.cur;
    if (this.s.phase !== 'start' || !p.jail) return false;
    if (p.pardons) {
      p.pardons--;
      this.log(`${p.name}拿出柴大官人的书信，管营当即放人。`);
    } else {
      const n = this.bailCost();
      if (p.cash < n) return false;
      this.cash(this.s.turn, -n);
      this.s.pot += n;
      this.log(`${p.name}使了 ${n} 两银子打点差拨，出了牢城营。`);
    }
    p.jail = 0;
    this.leaveJail(this.s.turn);
    return true;
  }

  /** 李逵坐牢时可以不掷对子，抡斧子砍出去 */
  canBreakOut(): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && p.jail > 0 && p.hero === 'likui';
  }
  breakOdds(who = this.s.turn): number {
    const need = BREAK_NEED - this.rescueBonus(who).add;
    return Math.max(0, Math.min(6, 7 - Math.max(1, need))) / 6;
  }
  /** 越狱：掷一颗骰子加本事、斧劲、绿林接应，到 BREAK_NEED 点砍出去（官府 -1，接着照常掷骰）；不到就再挨一回合 */
  breakOut(): boolean {
    if (!this.canBreakOut()) return false;
    const s = this.s, p = this.cur, x = this.die();
    const { add, parts } = this.rescueBonus(s.turn);
    p.fury = undefined;
    this.beats.push({ t: 'dice', who: s.turn, dice: [x] });
    const how = `掷 ${x}${parts.map((t) => `，${t}`).join('')}，共 ${x + add}（要 ${BREAK_NEED}）`;
    if (x + add >= BREAK_NEED) {
      p.jail = 0;
      this.event(s.turn, '越狱', `${p.name}在牢里发起性来，扭断枷锁，抡起板斧砍翻牢子，杀出了牢城营（${how}）。官府又记下一桩罪。`);
      this.repFx(s.turn, 'gov', -1);
      s.dice = [];
      return true;
    }
    p.jail++;
    this.log(`${p.name}想砍出牢城营（${how}），被众牢子死死按住，又挨一回合。`);
    if ((p.jail - 1) % 2 === 0 && this.wanted(s.turn) > 1) {
      this.log(`${p.name}在牢里吃了两回合官司，罪减一等。`);
      this.repFx(s.turn, 'gov', 1);
    }
    s.phase = 'done';
    s.again = false;
    return true;
  }

  /** 掷骰；n = 颗数（只有戴宗能选 1 或 3） */
  roll(n = 2): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'start') return false;
    if (!this.diceChoices().includes(n)) n = 2;
    s.dice = Array.from({ length: n }, this.die);
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    const dbl = n === 2 && s.dice[0] === s.dice[1];
    if (p.jail) {
      // 负责人 2026-12-05：被通缉的，对子的点数还得不小于通缉星数才出得去
      const stars = this.wanted(s.turn);
      if (dbl && s.dice[0] >= stars) {
        p.jail = 0;
        this.log(`${p.name}掷出对子，趁乱出了牢城营。`);
        this.leaveJail(s.turn);
        s.phase = 'rolled';
        return this.go(false);
      }
      p.jail++;
      this.log(dbl ? `${p.name}掷出 ${s.dice[0]} 点的对子，可通缉${'★'.repeat(stars)}看得紧，没出得去，又挨一回合。` : `${p.name}没掷出对子，在牢城营里又挨一回合。`);
      // 负责人 2026-12-05：每坐满两回合牢，通缉降一星（最多降到一星）
      if ((p.jail - 1) % 2 === 0 && stars > 1) {
        this.log(`${p.name}在牢里吃了两回合官司，罪减一等。`);
        this.repFx(s.turn, 'gov', 1);
      }
      s.phase = 'done';
      s.again = false;
      return true;
    }
    if (dbl) {
      p.doubles++;
      if (p.hero === 'likui' && !p.fury && p.doubles < 3) {
        p.fury = true;
        this.log(`${p.name}掷出对子，斧劲上来了（下一场比武 +1）。`);
      }
      if (p.doubles >= 3) {
        this.log(`${p.name}连掷三次对子，惹人起疑，被拿下发配牢城营。`);
        this.sendToJail(s.turn);
        s.phase = 'done';
        s.again = false;
        return true;
      }
    }
    s.again = dbl;
    s.phase = 'rolled';
    return true;
  }

  /** 绿林 +4 以上：用掉 1 点绿林，江湖眼线指路，这一步走几点自己定（2–12，负责人 2026-12-05）；不算对子 */
  canFixRoll(): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && !p.jail && this.open('power') && p.rep.lulin >= REP_TOP;
  }
  fixRoll(total: number): boolean {
    const s = this.s, p = this.cur;
    if (!this.canFixRoll() || !Number.isInteger(total) || total < 2 || total > 12) return false;
    let a = Math.min(6, total - 1), b = total - a;
    if (a === b && total > 2 && total < 12) (a += 1), (b -= 1);
    s.dice = [a, b];
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    this.log(`${p.name}托绿林的眼线探好了路，这一步走 ${total} 点。`);
    this.repFx(s.turn, 'lulin', -1);
    s.again = false;
    s.phase = 'rolled';
    return true;
  }

  /** 吴用重掷 */
  reroll(): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'rolled' || p.rerolls <= 0) return false;
    p.rerolls--;
    if (s.again) p.doubles--;
    s.dice = s.dice.map(this.die);
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    this.log(`${p.name}略施小计，重掷一次（还剩 ${p.rerolls} 次）。`);
    const dbl = s.dice.length === 2 && s.dice[0] === s.dice[1];
    if (dbl) p.doubles++;
    s.again = dbl;
    if (dbl && p.doubles >= 3) {
      this.log(`${p.name}连掷三次对子，惹人起疑，被拿下发配牢城营。`);
      this.sendToJail(s.turn);
      s.phase = 'done';
      s.again = false;
    }
    return true;
  }

  /** 按骰点走（掷完之后） */
  go(keepAgain = true): boolean {
    const s = this.s;
    if (s.phase !== 'rolled') return false;
    if (!keepAgain) s.again = false;
    const steps = s.dice.reduce((a, b) => a + b, 0);
    this.lastPath = this.advance(s.turn, steps);
    this.passedJail = this.lastPath.includes(JAIL);
    this.land(s.turn);
    return true;
  }

  /** 这回合走过或停在牢城营（李逵劫法场用） */
  private passedJail = false;
  /** 这回合掷骰走过的格子（含停下的），路上碰见别家用 */
  private lastPath: number[] = [];
  /** 这一停已经连盖了几级 */
  private builtHere = 0;
  /** 刚劫寨得手的地块：这回不交过路银 */
  private raided = -1;
  /** 劫寨出手前的绿林（加值按这个算） */
  private raidLulin: number | null = null;

  /** 一步步走；路上领梁山泊的钱、押运过关卡时先把走过的这段放出去 */
  private advance(who: number, steps: number): number[] {
    const p = this.s.players[who];
    const all: number[] = [];
    let seg: number[] = [];
    const flush = () => {
      if (seg.length) this.beats.push({ t: 'move', who, path: seg });
      seg = [];
    };
    const dir = steps < 0 ? -1 : 1;
    for (let k = 0; k < Math.abs(steps); k++) {
      p.pos = (p.pos + dir + N) % N;
      seg.push(p.pos);
      all.push(p.pos);
      if (dir > 0 && p.pos === 0) {
        flush();
        this.passGo(who);
      }
      if (dir > 0 && p.convoy) this.convoyStep(who, flush);
      if (p.out) break;
    }
    flush();
    return all;
  }

  /** 押运的走到一格：过了生辰纲的黄泥冈（七星聚义可能来劫）、到了地方就交差 */
  private convoyStep(who: number, flush: () => void) {
    const p = this.s.players[who], c = p.convoy!, m = MISSIONS[c.m], name = BOARD[p.pos].name;
    if (m.via && !c.via && name === m.via) {
      c.via = true;
      if (this.rand() < NPC_ROB_P) {
        flush();
        this.npcRob(who);
        return;
      }
    }
    if (name === m.to && (!m.via || c.via)) {
      flush();
      this.deliver(who);
    }
  }

  /** 花荣百发百中：比武掷两颗骰子取大的（负责人 2026-12-06） */
  private sureShot(who: number, v: number): number {
    const p = this.s.players[who];
    if (p.hero !== 'huarong') return v;
    const n = this.die(), best = Math.max(v, n);
    this.log(`${p.name}百发百中：掷了 ${v} 和 ${n}，取 ${best}。`, who);
    return best;
  }

  private npcRob(who: number) {
    const p = this.s.players[who], c = p.convoy!, m = MISSIONS[c.m];
    const parts: string[] = [];
    if (HERO_POWER[p.hero]) parts.push(`本事 +${HERO_POWER[p.hero]}`);
    if (c.guard) parts.push(`镖师 +${GUARD_POWER}`);
    if (p.rep.gov >= 2) parts.push('官府派兵接应 +1');
    if (p.drunk) {
      parts.push(`醉意 +${p.drunk.n}`);
      p.drunk = undefined;
    }
    if (p.fury) {
      parts.push('斧劲 +1');
      p.fury = undefined;
    }
    const d = parts.reduce((t, x) => t + Number(x.split('+').pop()), 0);
    const x = this.die(), y = this.sureShot(who, this.die());
    this.beats.push({
      t: 'fight', who, title: `七星聚义 · 劫${m.name}`, atkWin: x + NPC_ROB_POWER > y + d,
      atk: { ids: [], npc: '晁盖等七星', label: '劫纲', roll: x, power: NPC_ROB_POWER, parts: [`七条好汉 +${NPC_ROB_POWER}`] },
      def: { ids: [who], label: '押运', roll: y, power: d, parts },
    });
    this.event(who, '七星聚义', `晁盖、吴用七条好汉扮作贩枣客人，在${m.via}上拿蒙汗药酒等着${p.name}的${m.name}。比武：好汉们掷 ${x}，七条好汉 +${NPC_ROB_POWER}，共 ${x + NPC_ROB_POWER}；${p.name}掷 ${y}${parts.map((t) => `，${t}`).join('')}，共 ${y + d}。`);
    if (x + NPC_ROB_POWER > y + d) {
      p.convoy = null;
      this.log(`${m.name}被劫走了！${p.name}失陷官物，和误期一样罚银 ${this.inf(MISSION_FINE)} 两。`, who);
      this.charge(who, this.inf(MISSION_FINE), null);
      this.repFx(who, 'gov', -1);
    } else this.log(`${p.name}识破了蒙汗药，${m.name}保住了。`, who);
  }

  private deliver(who: number) {
    const p = this.s.players[who], m = MISSIONS[p.convoy!.m];
    p.convoy = null;
    const reward = Math.round(this.inf(m.reward) * (p.rep.gov >= REP_TOP ? 1.5 : 1));
    this.event(who, `${m.name}送到`, `${p.name}把${m.name}平安送到${m.to}，领赏银 ${reward} 两${reward > this.inf(m.reward) ? '（朝中有人，多给五成）' : ''}${m.yin ? `，另给盐引 ${m.yin} 张` : ''}。`);
    this.cash(who, reward);
    if (m.yin && this.open('salt')) p.yin = Math.min(YIN_MAX, p.yin + m.yin);
    this.repFx(who, 'gov', 1);
    this.repFx(who, 'shang', 1); // 纲里也有商货，送到了商帮也认
  }

  private repFx(who: number, f: Faction, n: number) {
    this.applyFx(who, { t: 'rep', f, n });
  }
  private moveTo(who: number, tile: number) {
    const p = this.s.players[who];
    this.advance(who, (tile - p.pos + N) % N || N);
  }
  private passGo(who: number) {
    const p = this.s.players[who];
    // 负责人 2026-12-06：梁山泊领钱也跟着物价涨（宋江每轮多的那份本来就随轮数涨，不再乘物价）
    const base = this.inf((p.hero === 'songjiang' ? PASS_GO + SONGJIANG_BONUS : PASS_GO) + (this.isFest('zhongqiu') ? 100 : 0)) + (p.hero === 'songjiang' ? SONGJIANG_PER_ROUND * this.s.round : 0);
    // 仗义疏财：第二年起，身家第一的少领、最后一名多领
    let n = base, aid = '';
    if (this.s.round >= AID_ROUND) {
      if (who === this.leader()) {
        n = Math.round((base * AID_LEAD) / 5) * 5;
        aid = `（树大招风，山寨仗义疏财，身家第一少领 ${base - n} 两）`;
      } else if (who === this.laggard()) {
        n = Math.round((base * AID_LAST) / 5) * 5;
        aid = `（山寨仗义疏财，周济身家最少的，多领 ${n - base} 两）`;
      }
    }
    this.cash(who, n);
    this.log(`${p.name}回到梁山泊，领 ${n} 两${this.isFest('zhongqiu') ? '（中秋分金多 100 两）' : ''}${aid}。`, who);
    if (p.hero === 'wuyong' && p.rerolls < WUYONG_MAX && (p.wit = (p.wit ?? 0) + 1) >= WUYONG_REFILL_LAPS) {
      p.wit = 0;
      p.rerolls++;
      this.log(`${p.name}回山和众头领商议，又想出一条计策（重掷还有 ${p.rerolls} 次）。`, who);
    }
  }
  /** 打点或掷对子出狱：通缉降一星（负责人 2026-12-05；进牢时不再降；坐满三回合也不再强制交钱） */
  private leaveJail(who: number) {
    if (this.wanted(who)) this.repFx(who, 'gov', 1);
  }

  private sendToJail(who: number) {
    const p = this.s.players[who];
    if (p.rep.gov >= REP_TOP) {
      this.log(`${p.name}朝中有人，衙门里说了句情，当堂开释，不用去牢城营。`, who);
      return;
    }
    p.pos = JAIL;
    p.jail = 1;
    p.doubles = 0;
    this.beats.push({ t: 'move', who, path: [JAIL] });
    if (p.pardons) {
      p.pardons--;
      p.jail = 0;
      this.log(`${p.name}亮出柴大官人的书信，管营不敢收押。`, who);
    }
  }

  /** 停下以后：先看地点事件（通缉、奇遇、选择），再照常结算；events = false 时（卡、事件把人挪过来）不再触发事件 */
  private land(who: number, events = true) {
    const s = this.s;
    s.phase = 'done';
    if (events && this.arrive(who)) {
      if (s.winner !== null) s.phase = 'over';
      return;
    }
    this.settle(who, !events);
  }

  /** 通缉 星级 */
  wanted(who: number): number {
    return Math.max(0, -this.s.players[who].rep.gov);
  }

  /** 事件的条件 */
  private eventOk(e: PlaceEvent, who: number): boolean {
    const s = this.s, p = s.players[who], i = p.pos;
    if (!e.at.includes(BOARD[i].name)) return false;
    if (e.hero && e.hero !== p.hero) return false;
    if (e.notHero && e.notHero === p.hero) return false;
    if ((e.from && s.round < e.from) || (e.until && s.round > e.until)) return false;
    // 盐引还没开放：碰不上跟盐有关的事
    if (!this.open('salt') && (e.options ?? []).some((o) => o.fx.some(isSaltFx))) return false;
    if (!this.open('smuggle') && (e.options ?? []).some((o) => o.fx.some((f) => f.t === 'smuggle'))) return false;
    for (const w of e.when ?? []) {
      if (w === 'unowned' && s.owner[i] !== null) return false;
      if (w === 'others' && s.owner[i] === who) return false;
      if (w === 'pot' && !s.pot) return false;
      if (w === 'wanted' && !this.wanted(who)) return false;
      if (w === 'notFriend' && p.rep.lulin >= 1) return false;
      if (w === 'govLow' && p.rep.gov >= 2) return false;
    }
    return true;
  }

  /**
   * 到了一个地方，按顺序：0 路上碰见别家（劫纲、拿人）、1 被官差拿下、2 柴家庄收留、3 节令（端午水边）、4 接押运、5 盐引买卖、6 奇遇或选择事。
   * 从第 from 步开始（做完选择接着走）。返回 true = 这一步到此为止（被抓、被挪走或要做选择）
   */
  private arrive(who: number, from = 0): boolean {
    const s = this.s;
    for (let k = from; k < ARRIVE_STEPS; k++) {
      const r = this.arriveStep(k, who);
      if (r === 'go') continue;
      if (r === 'ask') {
        s.prompt!.resume = k + 1;
        s.prompt!.at = s.players[who].pos;
        s.phase = 'choice';
      }
      return true;
    }
    return false;
  }

  private ask(pr: Omit<Prompt, 'resume' | 'at'>): 'ask' {
    this.s.prompt = { ...pr, resume: ARRIVE_STEPS, at: -1 };
    return 'ask';
  }

  private arriveStep(k: number, who: number): 'go' | 'stop' | 'ask' {
    const s = this.s, p = s.players[who], t = BOARD[p.pos];
    switch (k) {
      case 0:
        return this.encounter(who);
      case 1: {
        // 通缉：停在别人买下的州县上（没主的不拿，负责人 2026-12-05），每颗星 ARREST_P 的机会被地主举报、官差拿人；元宵金吾不禁
        const stars = this.wanted(who), owner = s.owner[p.pos];
        if (!stars || !this.open('law') || this.isFest('yuanxiao') || t.kind !== 'town' || owner === null || owner === who || this.rand() >= ARREST_P * Math.min(3, stars)) return 'go';
        this.event(who, '官差拿人', `${s.players[owner].name}在${t.name}认出了${p.name}的海捕文书（通缉${'★'.repeat(stars)}），报了官。`);
        if (p.shield) {
          p.shield = 0;
          this.log(`高知府打过招呼，官差收了文书没拿${p.name}。`, who);
          return 'go';
        }
        if (this.rescued(who)) {
          this.log(`绿林兄弟半路劫了囚车，把${p.name}救走了！（绿林 -1）`, who);
          return 'go';
        }
        // 地主领举报赏（官府出钱）
        const reward = this.starPay(REPORT_REWARD, stars);
        this.log(`${s.players[owner].name}举报有功，官府赏 ${reward} 两。`, owner);
        this.cash(owner, reward);
        this.grudge(who, owner, reward, '举报他让官差拿人');
        // 负责人 2026-12-06：被拿也得先交过路银（原先这回不交）
        this.payRent(who, p.pos);
        if (p.out) return 'stop';
        this.log(`${p.name}被拿下，押入牢城营。`, who);
        this.sendToJail(who);
        s.again = false;
        return 'stop';
      }
      case 2:
        // 商帮 +3：用光人情，强买别人的地（负责人 2026-12-05）；原先这一步是柴家庄
        return this.offerTakeover(who);
      case 3:
        if (this.isFest('duanwu') && WATER_TILES.has(t.name)) {
          this.log(`端午在${t.name}看龙舟争标，押中了头标，得 ${this.inf(100)} 两。`, who);
          this.cash(who, this.inf(100));
        }
        return 'go';
      case 4:
        return this.offerMission(who);
      case 5:
        return this.offerSalt(who);
      case 7:
        return t.kind === 'jail' ? this.offerBribe(who) : this.offerRaid(who);
      case 8:
        return this.offerDonate(who);
      case 9:
        return this.offerSteal(who);
      case 10:
        return this.offerDrink(who);
      case 11:
        return this.offerRescue(who);
      case 12:
        this.likuiRaze(who);
        return p.out ? 'stop' : 'go';
      case 6:
        // 依次：好汉专属、要选择的、随机的；碰上一件就停
        for (const e of EVENTS) {
          if (!this.eventOk(e, who) || this.rand() >= e.p) continue;
          const ref = EVENTS.indexOf(e);
          if (e.options) {
            const text = this.infText(e.text);
            this.event(who, e.title, text);
            return this.ask({ kind: 'event', who, title: e.title, text, options: e.options.map((o, j) => ({ key: String(j), label: this.infText(o.label) })), ref });
          }
          this.event(who, e.title, this.infText(e.text));
          return this.applyAll(who, e.fx ?? []) ? 'stop' : 'go';
        }
        return 'go';
    }
    return 'go';
  }

  /** 这回合路上（走过的和停下的格子）碰上的别家：押运队可以劫，被通缉的可以拿；一回合只碰一回 */
  private encounter(who: number): 'go' | 'ask' {
    const s = this.s, me = s.players[who];
    const path = new Set(this.lastPath);
    this.lastPath = [];
    if (!path.size) return 'go';
    // 花荣百步穿杨（负责人 2026-12-06）：停下的地方往前 ARROW_RANGE 格内的也射得着（只算劫纲、拿人）
    const ahead = new Set<number>();
    if (me.hero === 'huarong') for (let k = 1; k <= ARROW_RANGE; k++) ahead.add((me.pos + k) % N);
    for (let d = 1; d < s.players.length; d++) {
      const j = (who + d) % s.players.length, q = s.players[j];
      if (q.out || q.jail) continue;
      const near = path.has(q.pos), ranged = !near && ahead.has(q.pos);
      if (!near && !ranged) continue;
      // 负责人 2026-12-06：武松有仇必报，三回合内武松走过仇家（原先谁走到谁都算）
      const avenger = near && this.grudgeOn(who, j) ? who : -1; // 负责人 2026-12-06 改：必须武松自己走过仇家
      if (avenger >= 0) {
        const foe = avenger === who ? j : who, g = s.players[avenger].grudge!;
        const fr: Fight = { kind: 'revenge', def: foe, atk: avenger, defs: [], atks: [], resume: 0, at: 0 };
        const pc = Math.round(this.fightOdds(fr) * 100);
        return this.ask({
          kind: 'revenge', who: avenger, other: foe, title: '有仇必报',
          text: `${s.players[foe].name}${g.why}，这笔账武松还记着（${g.amt} 两）。寻仇比武各掷一颗骰子再加：${this.powerText(fr)}。赢了讨回 ${Math.round(g.amt * REVENGE_MUL)} 两、官府 -1；输了赔 ${this.inf(REVENGE_FAIL)} 两汤药钱。不管寻不寻，这笔仇都算了结。胜算约 ${pc}%。`,
          options: [{ key: 'go', label: `寻仇（讨回 ${Math.round(g.amt * REVENGE_MUL)} 两）` }, { key: 'no', label: '算了' }],
        });
      }
      // 负责人 2026-12-06：和拿人一样，要劫的人自己走过押运的才算；押运的走过别人身边不问
      if (!me.convoy && q.convoy) {
        const carrier = j, robber = who;
        const c = s.players[carrier].convoy!, m = MISSIONS[c.m];
        const fc: Fight = { kind: 'convoy', def: carrier, atk: robber, defs: [], atks: [], resume: 0, at: 0, ranged };
        const pc = Math.round(this.fightOdds(fc) * 100);
        return this.ask({
          kind: 'convoy', who: robber, other: carrier, ranged,
          title: `撞上${m.name}`,
          text: `${s.players[carrier].name}押着${m.name}（赏银 ${this.inf(m.reward)} 两${c.guard ? '，雇了镖师' : ''}）${ranged ? '就在前头，花荣隔空放箭射得着' : '从这里过'}。劫下来能分走 ${Math.round(this.inf(m.reward) * LOOT_SHARE)} 两，你是主犯再另拿 ${Math.round(this.inf(m.reward) * LEADER_SHARE)} 两、绿林 +${leaderLulin(m.reward)}，但官府 -1、商帮 -1；没劫成赔 ${this.inf(ROB_FINE)} 两、官府 -1，输 ${ROB_JAIL_DIFF} 点以上当场被拿住坐牢；别家会选边站，帮着劫或帮着护送（每个帮手 +2）。比武各掷一颗骰子再加：${this.powerText(fc)}。眼下胜算约 ${pc}%。`,
          options: [{ key: 'rob', label: '劫纲（官府 -1，绿林 +1）' }, { key: 'no', label: '不理，走自己的路' }],
        });
      }
      // 负责人 2026-12-05：只有拿人的一方走动、路过被通缉的人时才能拿；被通缉的自己走过别人身边不算
      const wm = this.wanted(who), wj = this.wanted(j);
      if (!wm && wj && this.open('law')) {
        const hunter = who, target = j, stars = wj;
        const fb: Fight = { kind: 'bounty', def: target, atk: hunter, defs: [], atks: [], resume: 0, at: 0, ranged };
        const pc = Math.round(this.fightOdds(fb) * 100);
        return this.ask({
          kind: 'bounty', who: hunter, other: target, ranged,
          title: '悬赏拿人',
          text: `${ranged ? '花荣看见前头有个要犯，隔空一箭就能射倒。' : ''}${s.players[target].name}是通缉${'★'.repeat(stars)}的要犯，官府悬赏 ${this.starPay(BOUNTY_PER_STAR, stars)} 两。拿住送官：官府 +1、绿林 -1；拿不住要赔 ${this.inf(BOUNTY_FAIL)} 两汤药钱。比武各掷一颗骰子再加：${this.powerText(fb)}。胜算约 ${pc}%。`,
          options: [{ key: 'hunt', label: `拿人领赏（${this.starPay(BOUNTY_PER_STAR, stars)} 两）` }, { key: 'no', label: '放他一马' }],
        });
      }
      // 李逵双斧开路（负责人 2026-12-06）：走过别家好汉身边，抡斧子打一架
      if (near && me.hero === 'likui') {
        const fa: Fight = { kind: 'axe', def: j, atk: who, defs: [], atks: [], resume: 0, at: 0 };
        const pc = Math.round(this.fightOdds(fa) * 100), amt = Math.round(q.cash * AXE_PCT);
        return this.ask({
          kind: 'axe', who, other: j, title: '双斧开路',
          text: `${q.name}就在路边，黑旋风手痒。抡斧子打一架：赢了抢走他 ${Math.round(AXE_PCT * 100)}% 的现银（${amt} 两），输了赔 ${this.inf(AXE_FAIL)} 两汤药钱；打不打得赢都官府 -1。比武各掷一颗骰子再加：${this.powerText(fa)}。胜算约 ${pc}%。`,
          options: [{ key: 'go', label: `抡斧子（抢 ${amt} 两）` }, { key: 'no', label: '忍了' }],
        });
      }
    }
    return 'go';
  }

  /** 拿钱换声望要花多少 */
  donateCost(who: number, name: string): number {
    const d = DONATE_PLACES[name], r = this.s.players[who].rep[d.f];
    return Math.round((this.inf(d.base) * Math.max(1, 1 + r / 2)) / 5) * 5;
  }
  private offerDonate(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], t = BOARD[p.pos], d = DONATE_PLACES[t.name];
    if (!d || !this.open('power') || p.rep[d.f] >= REP_MAX) return 'go';
    const cost = this.donateCost(who, t.name);
    if (p.cash < cost) return 'go';
    const o = s.owner[p.pos], toOwner = d.f === 'lulin' && o !== null && o !== who;
    const extra = d.f === 'gov' && this.wanted(who) ? '被通缉的送了礼，下回被官差认出时高知府打个招呼放过一次。' : '';
    return this.ask({
      kind: 'donate', who, ref: p.pos, title: d.title,
      text: `${d.text}花 ${cost} 两${toOwner ? `（给店主${s.players[o!].name}）` : ''}，${FACTION_NAMES[d.f]} +1。关系越高，要花的越多。${extra}`,
      options: [{ key: 'pay', label: `${d.label}（${cost} 两，${FACTION_NAMES[d.f]} +1）` }, { key: 'no', label: '不了' }],
    });
  }

  /** 武松（avenger）这会儿记着 foe 的仇 */
  private grudgeOn(avenger: number, foe: number): boolean {
    const g = this.s.players[avenger].grudge;
    return !!g && g.who === foe && g.until >= this.s.round && !this.s.players[avenger].jail;
  }
  /** 武松吃了亏就记仇（只记最近一笔） */
  private grudge(victim: number, foe: number | null, amt: number, why: string) {
    const s = this.s, p = s.players[victim];
    if (p.hero !== 'wusong' || foe === null || foe === victim || p.out || s.players[foe].out || amt <= 0) return;
    p.grudge = { who: foe, amt, until: s.round + GRUDGE_ROUNDS, why };
    this.log(`${p.name}记下了${s.players[foe].name}的仇（${amt} 两），${GRUDGE_ROUNDS} 回合内碰上可以寻仇。`, victim);
  }

  /** 武松停在酒店或酒肆以上的州县：三碗不过冈（负责人 2026-12-06） */
  private offerDrink(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    if (p.hero !== 'wusong' || p.jail || p.out) return 'go';
    if (!(t.kind === 'inn' || (t.kind === 'town' && s.level[i] >= 2))) return 'go';
    const have = p.drunk?.n ?? 0, room = DRUNK_MAX - have, cost = this.inf(DRINK_COST);
    if (room <= 0 || p.cash < cost * 3) return 'go';
    const opts = [1, 2, 3].filter((b) => b <= room).map((b) => ({ key: String(b), label: `喝 ${b} 碗（${cost * b} 两${b > 1 ? `，${b - 1}/6 醉倒` : ''}）` }));
    return this.ask({
      kind: 'drink', who, title: '三碗不过冈',
      text: `${t.name}有好酒。武松每喝一碗，比武（劫纲、护纲、拿人、寻仇、劫寨）+1，最多 ${DRUNK_MAX} 碗，醉意留到下一场比武，打完就用完。一次喝两碗以上，掷骰不大于碗数减一就醉倒，下回合歇一回合。${have ? `现在已经有 ${have} 碗的醉意。` : ''}`,
      options: [...opts, { key: 'no', label: '不喝' }],
    });
  }

  /** 时迁停在有别家好汉的格子上：可以偷钱，掷骰定偷多少（负责人 2026-12-06） */
  private offerSteal(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who];
    if (p.hero !== 'shiqian' || p.jail) return 'go';
    const targets = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && !s.players[k].jail && s.players[k].pos === p.pos && s.players[k].cash > 0);
    if (!targets.length) return 'go';
    const pct = STEAL_PCT * 100;
    return this.ask({
      kind: 'steal', who, title: '鼓上蚤',
      text: `${targets.map((k) => s.players[k].name).join('、')}也在${BOARD[p.pos].name}。时迁可以趁夜摸进他的住处偷钱：掷一颗骰子，每点偷走他现银的 ${pct}%（掷 6 偷 ${+(pct * 6).toFixed(1)}%），官府 -1。`,
      options: [...targets.map((k) => ({ key: String(k), label: `偷${s.players[k].name}的（现银 ${s.players[k].cash} 两，官府 -1）` })), { key: 'no', label: '不偷' }],
    });
  }

  /** 停在牢城营（探监，自己没坐牢）：牢里有别家，可以使钱买通差拨给他罪加一等 */
  private offerBribe(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], cost = this.inf(BRIBE_COST);
    if (p.jail || !this.open('power') || p.cash < cost) return 'go';
    const targets = s.players.map((q, k) => k).filter((k) => k !== who && !s.players[k].out && s.players[k].jail > 0 && s.players[k].rep.gov > REP_MIN);
    if (!targets.length) return 'go';
    return this.ask({
      kind: 'bribe', who, title: '买通差拨',
      text: `牢里关着${targets.map((k) => s.players[k].name).join('、')}。使 ${cost} 两银子买通差拨，在案卷上给他添一桩罪：官府 -1，通缉多一颗星，打点出狱更贵，掷对子出狱也更难。`,
      options: [...targets.map((k) => ({ key: String(k), label: `给${s.players[k].name}罪加一等（${cost} 两）` })), { key: 'no', label: '不了' }],
    });
  }

  /** 李逵劫法场（负责人 2026-12-06）：走过或停在牢城营，可以杀进去劫出一家坐牢的 */
  private offerRescue(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], passed = this.passedJail;
    this.passedJail = false;
    if (p.hero !== 'likui' || p.jail || p.out || !passed) return 'go';
    const targets = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out && s.players[k].jail > 0);
    if (!targets.length) return 'go';
    const fee = this.inf(RESCUE_FEE), { add, parts } = this.rescueBonus(who), need = this.rescueNeed(who);
    const pc = Math.round(this.rescueOdds(who) * 100), names = targets.map((k) => s.players[k].name).join('、');
    return this.ask({
      kind: 'rescue', who, title: '劫法场',
      text: `牢城营里关着${names}。黑旋风抡起板斧杀进去，要劫就全劫出来：掷一颗骰子${parts.length ? `（${parts.join('、')}，共 +${add}）` : ''}，到 ${need} 点就劫得成（${RESCUE_NEED} 点起，牢里每多一家多要 ${RESCUE_NEED_EACH} 点），被救的马上出狱，每家给你 ${fee} 两谢银（不够就有多少给多少），你绿林 +1、官府 -1；不到就被官兵拿住，自己下狱、官府 -1。胜算约 ${pc}%。`,
      // 负责人 2026-12-06：必须都劫出来，不能挑
      options: [
        { key: 'all', label: `劫法场（${names}，谢银共 ${targets.reduce((t, k) => t + Math.min(fee, s.players[k].cash), 0)} 两）` },
        { key: 'no', label: '不管' },
      ],
    });
  }

  /** 李逵性起拆房：不分敌我，停在盖了楼的州县上有 RAZE_P 的机会砍掉一级，不退钱 */
  private likuiRaze(who: number) {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (p.hero !== 'likui' || p.jail || p.out || t.kind !== 'town' || o === null || !s.level[i] || this.rand() >= RAZE_P) return;
    const from = levelName(i, s.level[i]);
    s.level[i]--;
    const mine = o === who, pay = mine ? 0 : Math.round(this.inf(levelCost(i)) * RAZE_PAY);
    this.event(who, '黑旋风性起', `${p.name}在${t.name}吃醉了酒，不分青红皂白抡起板斧，把${mine ? '自家' : `${s.players[o].name}家`}的${from}砍塌了一层${s.level[i] ? `，只剩${levelName(i, s.level[i])}` : '，成了空地'}。${pay ? `赔给${s.players[o].name} ${pay} 两。` : ''}`);
    if (pay) this.charge(who, pay, o);
    if (!mine) this.grudge(o, who, this.inf(levelCost(i)), '砍了他家的楼');
  }

  /** 劫法场掷骰的加值：本事、斧劲、绿林兄弟接应 */
  private rescueBonus(who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    if (HERO_POWER[p.hero]) parts.push(`本事 +${HERO_POWER[p.hero]}`);
    if (p.fury) parts.push('斧劲 +1');
    if (p.rep.lulin >= 2) parts.push('绿林兄弟接应 +1');
    return { add: parts.reduce((t, x) => t + Number(x.split('+').pop()), 0), parts };
  }
  /** 牢里关着的别家 */
  private jailedOthers(who: number): number[] {
    const P = this.s.players;
    return P.map((_, j) => j).filter((j) => j !== who && !P[j].out && P[j].jail > 0);
  }
  /** 劫法场要掷到几点：牢里每多一家多要 RESCUE_NEED_EACH */
  rescueNeed(who: number): number {
    return RESCUE_NEED + RESCUE_NEED_EACH * Math.max(0, this.jailedOthers(who).length - 1);
  }
  rescueOdds(who: number): number {
    const need = this.rescueNeed(who) - this.rescueBonus(who).add;
    return Math.max(0, Math.min(6, 7 - Math.max(1, need))) / 6;
  }

  /** 强买别人的地要花多少：地价 1.5 倍 + 建筑花费 */
  takeoverCost(i: number): number {
    const t = BOARD[i];
    // 负责人 2026-12-05：再加三次过路银，后期盘下高楼不再便宜
    return Math.round((t.price ?? 0) * TAKEOVER_RATE) + this.s.level[i] * this.inf(levelCost(i)) + TAKEOVER_RENTS * this.rent(i);
  }
  /** 劫寨：停在别家盖到酒楼（3 级）以上的州县，可以不交过路银去劫（负责人 2026-12-05）；
   *  查封：官府 +3 以上，停在别家的州县、山寨、酒店，用掉 1 点官府人情告官查封（负责人 2026-12-05） */
  private offerRaid(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (o === null || o === who || s.players[o].out || this.isSealed(i)) return 'go';
    if (!this.open('power')) return 'go';
    const canRaid = t.kind === 'town' && s.level[i] >= RAID_LEVEL && p.rep.lulin >= RAID_REP;
    const rent = this.rentDue(who, i), O = s.players[o];
    const canSeal = ['town', 'camp', 'inn'].includes(t.kind) && p.rep.gov >= SEAL_REP && rent > 0;
    if (!canRaid && !canSeal) return 'go';
    const options = [{ key: 'pay', label: `照常交过路银（${rent} 两）` }];
    const text: string[] = [`${O.name}的${t.name}${s.level[i] ? `盖到了${levelName(i, s.level[i])}` : ''}，要交过路银 ${rent} 两。`];
    if (canSeal) {
      options.unshift({ key: 'seal', label: `告官查封（官府 -${SEAL_COST}，免 ${rent} 两）` });
      text.push(`你在官府里有人，可以用掉 ${SEAL_COST} 点官府人情告官查封：这回不交过路银（免 ${rent} 两），再掷一颗骰子，掷几点${t.name}就贴几回合封条，谁来都不收过路银；楼不拆。`);
    }
    if (canRaid) {
      const f: Fight = { kind: 'raid', tile: i, def: o, atk: who, defs: [], atks: [], resume: 0, at: 0 };
      const pc = Math.round(this.fightOdds(f) * 100);
      options.unshift({ key: 'raid', label: `劫寨（绿林 -${RAID_COST}，赢了免 ${rent} 两）` });
      text.push(`你在绿林里叫得响，可以用掉 ${RAID_COST} 点绿林人情，带山寨兄弟劫寨：两边各掷一颗骰子再加：${this.powerText(f)}。赢了这回不交过路银（免 ${rent} 两），每赢一点抢走过路银的两成（赢 1 点 ${Math.round(rent * RAID_LOOT)} 两），每赢两点拆掉一级（最多 ${RAID_MAX_DOWN} 级），官府 -1。输了照交过路银，另赔汤药钱（平手 ${this.inf(RAID_FEE) * 2} 两，每多输一点加 ${this.inf(RAID_FEE)} 两）、官府 -1；输 ${RAID_JAIL_DIFF} 点以上被庄客拿住送官。眼下胜算约 ${pc}%。`);
    }
    return this.ask({
      kind: 'raid', who, other: o, ref: i, title: canRaid && canSeal ? `对付${O.name}的${t.name}` : canRaid ? `劫${O.name}的${t.name}` : `查封${O.name}的${t.name}`,
      text: text.join(''), options,
    });
  }

  /** 官府 +4 以上：用掉 2 点官府人情（负责人 2026-12-06 由 3 改 2），买通衙门陷害一家，对方官府 -2（负责人 2026-12-05） */
  canFrame(): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && !p.jail && this.open('power') && p.rep.gov >= FRAME_REP && s.players.some((q, k) => k !== s.turn && !q.out);
  }
  frame(target: number): boolean {
    const s = this.s, p = this.cur, q = s.players[target];
    if (!this.canFrame() || target === s.turn || !q || q.out) return false;
    this.event(s.turn, '陷害', `${p.name}买通衙门，在${q.name}名下栽了一桩官司。`);
    this.repFx(s.turn, 'gov', -FRAME_COST);
    this.repFx(target, 'gov', -FRAME_HIT);
    this.grudge(target, s.turn, this.inf(100), '买通衙门陷害他');
    return true;
  }

  private offerTakeover(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (!this.open('power') || p.rep.shang < TAKEOVER_REP || o === null || o === who || !['town', 'camp', 'inn'].includes(t.kind)) return 'go';
    const cost = this.takeoverCost(i), rent = this.rentDue(who, i);
    if (p.cash < cost) return 'go';
    return this.ask({
      kind: 'takeover', who, other: o, ref: i, title: '商帮作保',
      text: `商帮的行老都认得你，愿意作保替你出面，把${s.players[o].name}的${t.name}${s.level[i] ? `（连${levelName(i, s.level[i])}）` : ''}盘下来，对方不能不卖。要付 ${cost} 两（地价一倍半${s.level[i] ? ' + 建筑花费' : ''} + ${TAKEOVER_RENTS} 次过路银），用掉商帮的人情（商帮 -${TAKEOVER_REP}）。盘下来这回就不用交过路银（免 ${rent} 两）。`,
      options: [{ key: 'buy', label: `盘下来（${cost} 两，商帮 -${TAKEOVER_REP}，免 ${rent} 两过路银）` }, { key: 'no', label: '算了' }],
    });
  }

  /** 在接镖的地方：没押着纲、没被通缉，七成机会有人托你押运 */
  private offerMission(who: number): 'go' | 'ask' {
    const p = this.s.players[who], name = BOARD[p.pos].name;
    const ref = MISSIONS.findIndex((m) => m.from === name);
    // 负责人 2026-12-06：李逵不押运，只劫纲
    if (!this.open('convoy') || ref < 0 || p.convoy || p.hero === 'likui' || this.wanted(who) || this.rand() >= 0.5) return 'go';
    const m = MISSIONS[ref];
    if (m.fromRound && this.s.round < m.fromRound) return 'go';
    const options = [{ key: 'self', label: '自己押运' }, { key: 'no', label: '不接' }];
    if (p.cash >= this.inf(GUARD_COST)) options.unshift({ key: 'guard', label: `雇镖师押运（${this.inf(GUARD_COST)} 两，比武 +${GUARD_POWER}）` });
    return this.ask({
      kind: 'mission', who, ref, title: `押运${m.name}`,
      text: `${m.text}从${m.from}送到${m.to}${m.via ? `（要先取道${m.via}）` : ''}，限 ${m.turns} 回合，赏银 ${this.inf(m.reward)} 两${m.yin ? `、盐引 ${m.yin} 张` : ''}，官府 +1、商帮 +1。路上别家可能劫纲；纲被劫走或误了期限，都罚 ${this.inf(MISSION_FINE)} 两、官府 -1。`,
      options,
    });
  }

  /** 京城买盐引；盐场兑出 */
  private offerSalt(who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], name = BOARD[p.pos].name;
    if (!this.open('salt')) return 'go';
    const buy = this.saltBuy(who);
    if (SALT_BUY_AT.includes(name) && p.rep.shang <= -REP_TOP && p.yin < YIN_MAX) {
      this.log(`${p.name}被行会除了名，${SALT_BUY_NOTE[name] ?? name}不卖盐引给他。`, who);
    } else if (SALT_BUY_AT.includes(name) && p.yin < YIN_MAX && p.cash >= buy) {
      const options = [{ key: '1', label: `买 1 张（${buy} 两）` }];
      if (p.yin + 3 <= YIN_MAX && p.cash >= buy * 3) options.push({ key: '3', label: `买 3 张（${buy * 3} 两）` });
      options.push({ key: '0', label: '不买' });
      return this.ask({
        kind: 'buySalt', who, title: `${SALT_BUY_NOTE[name] ?? name}卖盐引`,
        text: `宋朝盐归官卖，商人在京城榷货务（各地交引铺也倒卖）买盐引，凭引到盐场支盐。行价每张 ${s.salt} 两${buy !== s.salt ? `（商帮关系${buy < s.salt ? '好，算你' : '差，要你'} ${buy} 两）` : ''}，每月涨落；到${SALT_SELL_AT.join('、')}的盐场兑出，每张多卖 ${SALT_PROFIT} 两。你手里 ${p.yin} 张（最多 ${YIN_MAX} 张）。`,
        options,
      });
    }
    if (SALT_SELL_AT.includes(name) && p.yin > 0) {
      const each = this.saltSell(who);
      return this.ask({
        kind: 'sellSalt', who, title: `${SALT_SELL_NOTE[name] ?? name}支盐`,
        text: `凭盐引在${SALT_SELL_NOTE[name] ?? name}支盐转卖，每张 ${each} 两（行价 ${s.salt} 两，加 ${SALT_PROFIT} 两${each > s.salt + SALT_PROFIT ? `，商帮照应再加 ${SHANG_SALT_BONUS} 两` : ''}）。你手里 ${p.yin} 张。`,
        options: [{ key: 'sell', label: `全部兑出（${each * p.yin} 两）` }, { key: 'keep', label: '留着等涨价' }],
      });
    }
    return 'go';
  }

  /** 架两边的力气：一颗骰子 + 本事 + 帮手各 +2 + 镖师 + 关系 */
  private fightPower(f: Fight): { a: number; d: number; aParts: string[]; dParts: string[] } {
    const P = this.s.players;
    const aParts: string[] = [], dParts: string[] = [];
    const add = (parts: string[], label: string, n: number) => n && parts.push(`${label} +${n}`);
    const base = (parts: string[], lead: number, help: number) => {
      add(parts, '本事', HERO_POWER[P[lead].hero] ?? 0);
      add(parts, '醉意', P[lead].drunk?.n ?? 0);
      add(parts, '斧劲', P[lead].fury ? 1 : 0);
      add(parts, `帮手 ${help} 人`, 2 * help);
    };
    base(aParts, f.atk, f.atks.length);
    base(dParts, f.def, f.defs.length);
    if (f.ranged) add(aParts, '百步穿杨', ARROW_POWER);
    if (f.kind === 'raid') {
      const lu = this.raidLulin ?? P[f.atk].rep.lulin;
      add(aParts, '山寨兄弟助阵', lu >= REP_MAX ? 2 : lu >= 2 ? 1 : 0);
      add(aParts, `自家山寨 ${this.countKind(f.atk, 'camp')} 座出人`, this.countKind(f.atk, 'camp'));
      if (P[f.def].rep.gov >= 2) add(dParts, '官府派兵', 1);
      if (this.s.level[f.tile!] >= MAX_LEVEL) add(dParts, '庄客护院', 1);
    } else if (f.kind === 'convoy') {
      if (P[f.def].convoy?.guard) add(dParts, '镖师', GUARD_POWER);
      if (f.troops) add(dParts, '调兵护纲', TROOP_POWER);
      if (P[f.def].rep.gov >= 2) add(dParts, '官府派兵接应', 1);
      // 负责人 2026-12-06：押运的商帮 +4 以上也 +1（纲里也有商货，客商盼世道太平）
      if (P[f.def].rep.shang >= REP_TOP) add(dParts, '商帮雇人护纲', 1);
      if (P[f.atk].rep.lulin >= 2) add(aParts, '绿林兄弟助阵', 1);
      // 负责人 2026-12-05：自己每有一座山寨，劫纲、劫寨时 +1
      add(aParts, `自家山寨 ${this.countKind(f.atk, 'camp')} 座出人`, this.countKind(f.atk, 'camp'));
    } else if (f.kind === 'bounty') {
      if (P[f.def].rep.lulin >= 2) add(dParts, '绿林兄弟相助', 1);
      if (P[f.atk].rep.gov >= 2) add(aParts, '官府派人', 1);
      // 负责人 2026-12-06：商帮 +4 以上也 +1，客商盼着世道太平
      if (P[f.atk].rep.shang >= REP_TOP) add(aParts, '商帮出资悬赏', 1);
    }
    const sum = (parts: string[]) => parts.reduce((t, x) => t + Number(x.split('+').pop()), 0);
    return { a: sum(aParts), d: sum(dParts), aParts, dParts };
  }
  /** 比武加值说明：「武松：本事 +1；宋江：镖师 +2」 */
  private powerText(f: Fight): string {
    const { aParts, dParts } = this.fightPower(f), P = this.s.players;
    const one = (k: number, parts: string[]) => `${P[k].name}：${parts.length ? parts.join('、') : '不加'}`;
    return `${one(f.atk, aParts)}；${one(f.def, dParts)}；平手算${f.kind === 'convoy' ? '押运' : f.kind === 'raid' ? '守寨' : f.kind === 'revenge' ? '仇家' : f.kind === 'axe' ? '挨打' : '被拿'}的赢`;
  }
  /** 进攻方赢的机会 */
  fightOdds(f: Fight): number {
    const { a, d } = this.fightPower(f), P = this.s.players;
    return winChance(a, d, P[f.atk].hero === 'huarong', P[f.def].hero === 'huarong');
  }

  /** 劫纲开打前问其他人帮哪边（排队，一人一问） */
  private queueJoin() {
    const s = this.s, f = s.fight!, m = MISSIONS[s.players[f.def].convoy!.m];
    // 官府 +2 以上：押运的可以用掉 1 点官府人情调兵护纲（负责人 2026-12-05；先定 +1，嫌电脑次次都用改 +2）
    const D = s.players[f.def];
    if (D.rep.gov >= TROOP_REP && !D.out && this.open('power')) {
      s.queue!.push({
        kind: 'troops', who: f.def, other: f.atk, resume: ARRIVE_STEPS, at: -1,
        title: `${s.players[f.atk].name}要劫你的${m.name}`,
        text: `${s.players[f.atk].name}要劫你押的${m.name}。你在官府里说得上话，可以用掉 ${TROOP_COST} 点官府人情调兵护纲，比武 +${TROOP_POWER}。眼下：${this.powerText(f)}。`,
        options: [{ key: 'troops', label: `调兵护纲（官府 -${TROOP_COST}）` }, { key: 'no', label: '不调兵' }],
      });
    }
    s.players.forEach((q, j) => {
      if (j === f.atk || j === f.def || q.out || q.jail) return;
      s.queue!.push({
        kind: 'join', who: j, resume: ARRIVE_STEPS, at: -1,
        title: `${s.players[f.atk].name}劫${s.players[f.def].name}的${m.name}`,
        text: `江湖上传开了：${s.players[f.atk].name}要劫${s.players[f.def].name}押的${m.name}（赏银 ${this.inf(m.reward)} 两）。帮劫纲的：劫成了一起平分六成赏银、绿林 +1，官府只追主犯，帮手不扣官府和商帮（主犯另拿两成、绿林 +${leaderLulin(m.reward)}、官府 -1、商帮 -1）；没劫成每人赔押运的 ${this.inf(ROB_FINE)} 两、官府 -1（输 ${ROB_JAIL_DIFF} 点以上主犯坐牢，帮手不坐）。帮护送的：护住了得 ${this.inf(HELP_FEE)} 两谢银（不加声望）；被劫走也不受罚。每个帮手比武 +2。`,
        // 李逵只帮劫、不帮护送（负责人 2026-12-06）
        options: [{ key: 'atk', label: '帮着劫纲' }, ...(q.hero === 'likui' ? [] : [{ key: 'def', label: '帮着护送' }]), { key: 'no', label: '袖手旁观' }],
      });
    });
  }

  private resolveFight() {
    const s = this.s, f = s.fight!, P = s.players;
    s.fight = null;
    const { a, d, aParts, dParts } = this.fightPower(f);
    // 负责人 2026-12-06：醉意打一架就用完
    for (const k of [f.atk, f.def]) if (P[k].drunk) {
      P[k].drunk = undefined;
      this.log(`${P[k].name}这一架打完，酒劲也过了。`, k);
    }
    for (const k of [f.atk, f.def]) P[k].fury = undefined;
    const x = this.sureShot(f.atk, this.die()), y = this.sureShot(f.def, this.die());
    const side = (lead: number, help: number[]) => [lead, ...help].map((k) => P[k].name).join('、');
    const atkWin = x + a > y + d;
    const convoy = f.kind === 'convoy';
    this.raidLulin = null;
    if (f.kind === 'raid') return this.resolveRaid(f, x + a - (y + d), x, y, a, d, aParts, dParts);
    this.beats.push({
      t: 'fight', who: f.atk, atkWin,
      title: convoy ? `劫${MISSIONS[P[f.def].convoy!.m].name}` : f.kind === 'revenge' ? '有仇必报' : f.kind === 'axe' ? '双斧开路' : `悬赏拿人（通缉${'★'.repeat(this.wanted(f.def))}）`,
      atk: { ids: [f.atk, ...f.atks], label: convoy ? '劫纲' : f.kind === 'revenge' ? '寻仇' : f.kind === 'axe' ? '抡斧' : '拿人', roll: x, power: a, parts: aParts },
      def: { ids: [f.def, ...f.defs], label: convoy ? '护送' : f.kind === 'revenge' ? '仇家' : f.kind === 'axe' ? '挨打' : '被通缉', roll: y, power: d, parts: dParts },
    });
    const how = (roll: number, parts: string[]) => `掷 ${roll}${parts.map((t) => `，${t}`).join('')}，共 ${roll + sum(parts)}`;
    const sum = (parts: string[]) => parts.reduce((t, x) => t + Number(x.split('+').pop()), 0);
    const score = `${side(f.atk, f.atks)}${how(x, aParts)}；${side(f.def, f.defs)}${how(y, dParts)}`;
    if (f.kind === 'convoy') {
      const c = P[f.def].convoy!, m = MISSIONS[c.m];
      if (atkWin) {
        const robbers = [f.atk, ...f.atks], loot = Math.round(this.inf(m.reward) * LOOT_SHARE), share = Math.floor(loot / robbers.length);
        const extra = Math.round(this.inf(m.reward) * LEADER_SHARE);
        this.event(f.atk, `${m.name}被劫`, `${score}。${side(f.atk, f.atks)}劫走了${P[f.def].name}的${m.name}，${robbers.length > 1 ? `每人分得 ${share} 两，主犯${P[f.atk].name}另拿 ${extra} 两、共 ${share + extra} 两` : `得 ${share + extra} 两`}。`);
        P[f.def].convoy = null;
        for (const k of robbers) {
          this.cash(k, k === f.atk ? share + extra : share);
          // 负责人 2026-12-06：劫成了官府只追主犯，帮手不扣官府、商帮
          if (k === f.atk) {
            this.repFx(k, 'gov', -1);
            this.repFx(k, 'shang', -1); // 纲里也有商货
          }
          this.repFx(k, 'lulin', k === f.atk ? leaderLulin(m.reward) : 1); // 主犯在绿林里出了名，劫大纲名气更大
        }
        this.log(`${P[f.def].name}失陷官物，和误期一样罚银 ${this.inf(MISSION_FINE)} 两。`, f.def);
        this.charge(f.def, this.inf(MISSION_FINE), null);
        this.repFx(f.def, 'gov', -1);
        this.grudge(f.def, f.atk, this.inf(MISSION_FINE), `劫了他押的${m.name}`);
      } else {
        const caught = y + d - (x + a) >= ROB_JAIL_DIFF;
        this.event(f.def, `${m.name}保住了`, `${score}。${side(f.def, f.defs)}打退了劫纲的，劫匪每人赔 ${this.inf(ROB_FINE)} 两${caught ? `，主犯${P[f.atk].name}输了 ${ROB_JAIL_DIFF} 点以上，当场被拿住送了官` : ''}${f.defs.length ? `；${P[f.def].name}谢帮手${f.defs.map((k) => P[k].name).join('、')}每人 ${this.inf(HELP_FEE)} 两` : ''}。`);
        for (const k of [f.atk, ...f.atks]) {
          this.charge(k, this.inf(ROB_FINE), f.def);
          this.repFx(k, 'gov', -1);
        }
        for (const k of f.defs) {
          this.charge(f.def, this.inf(HELP_FEE), k); // 帮手只拿谢银，不加声望（负责人 2026-12-06）
        }
        // 负责人 2026-12-06：骰子输得多，主犯直接坐牢（帮手不坐）
        if (caught && !P[f.atk].out) {
          this.sendToJail(f.atk);
          if (f.atk === s.turn) s.again = false;
        }
      }
    } else if (f.kind === 'axe') {
      const amt = Math.round(P[f.def].cash * AXE_PCT);
      if (atkWin) {
        this.event(f.atk, '双斧开路', `${score}。${P[f.atk].name}抡着板斧砍翻了${P[f.def].name}，抢走 ${amt} 两。官府 -1。`);
        this.charge(f.def, amt, f.atk);
        this.grudge(f.def, f.atk, amt, '被他抡斧子抢了银子');
      } else {
        this.event(f.def, '黑旋风吃了亏', `${score}。${P[f.def].name}打退了${P[f.atk].name}，${P[f.atk].name}赔 ${this.inf(AXE_FAIL)} 两汤药钱。官府 -1。`);
        this.charge(f.atk, this.inf(AXE_FAIL), f.def);
      }
      this.repFx(f.atk, 'gov', -1);
    } else if (f.kind === 'revenge') {
      const amt = f.amt ?? 0;
      if (atkWin) {
        this.event(f.atk, '有仇必报', `${score}。${P[f.atk].name}打翻了${P[f.def].name}，讨回 ${Math.round(amt * REVENGE_MUL)} 两。官府 -1。`);
        this.charge(f.def, Math.round(amt * REVENGE_MUL), f.atk);
        this.repFx(f.atk, 'gov', -1);
      } else {
        this.event(f.def, '寻仇不成', `${score}。${P[f.def].name}挡住了${P[f.atk].name}，${P[f.atk].name}赔 ${this.inf(REVENGE_FAIL)} 两汤药钱。`);
        this.charge(f.atk, this.inf(REVENGE_FAIL), f.def);
      }
    } else {
      const stars = this.wanted(f.def);
      if (atkWin) {
        const n = this.starPay(BOUNTY_PER_STAR, stars);
        this.event(f.atk, '拿人领赏', `${score}。${P[f.atk].name}拿住了${P[f.def].name}，押送官府，领赏 ${n} 两。`);
        this.cash(f.atk, n);
        this.repFx(f.atk, 'gov', 1);
        this.repFx(f.atk, 'lulin', -1);
        this.grudge(f.def, f.atk, n, '拿他送官领赏');
        // 负责人 2026-12-05：路上被拿住照样坐牢；和官差拿人一样，可能被绿林兄弟劫了囚车（rescued）
        if (this.rescued(f.def)) {
          this.log(`绿林兄弟半路劫了囚车，把${P[f.def].name}救走了！（绿林 -1）`, f.def);
        } else {
          this.sendToJail(f.def);
          if (f.def === s.turn) s.again = false;
        }
      } else {
        this.event(f.def, '拿人不成', `${score}。${P[f.def].name}打翻了来拿人的${P[f.atk].name}，扬长而去；${P[f.atk].name}赔 ${this.inf(BOUNTY_FAIL)} 两汤药钱。`);
        this.charge(f.atk, this.inf(BOUNTY_FAIL), f.def);
      }
    }
  }

  /** 劫寨结算：diff = 进攻方总点数 - 防守方总点数 */
  private resolveRaid(f: Fight, diff: number, x: number, y: number, a: number, d: number, aParts: string[], dParts: string[]) {
    const s = this.s, P = s.players, i = f.tile!, t = BOARD[i], A = P[f.atk], D = P[f.def];
    const atkWin = diff > 0;
    this.beats.push({
      t: 'fight', who: f.atk, atkWin, title: `劫寨 · ${t.name}`,
      atk: { ids: [f.atk], label: '劫寨', roll: x, power: a, parts: aParts },
      def: { ids: [f.def], label: '守寨', roll: y, power: d, parts: dParts },
    });
    const how = (roll: number, parts: string[], tot: number) => `掷 ${roll}${parts.map((q) => `，${q}`).join('')}，共 ${tot}`;
    const score = `${A.name}${how(x, aParts, x + a)}；${D.name}${how(y, dParts, y + d)}`;
    if (atkWin) {
      const rent = this.rent(i), loot = Math.round(rent * RAID_LOOT * diff), saved = this.rentDue(f.atk, i);
      const down = Math.min(RAID_MAX_DOWN, Math.ceil(diff / 2), s.level[i]);
      const from = s.level[i];
      s.level[i] -= down;
      this.event(f.atk, `劫了${t.name}`, `${score}。${A.name}赢了 ${diff} 点，打进${D.name}的${t.name}，抢走 ${loot} 两，${LEVEL_NAMES[from]}拆成了${s.level[i] ? LEVEL_NAMES[s.level[i]] : '空地'}（降 ${down} 级），这回不交过路银（免了 ${saved} 两）。`);
      this.log(`${D.name}被劫走 ${loot} 两。`, f.def);
      this.charge(f.def, loot, f.atk);
      this.raided = i;
      this.repFx(f.atk, 'gov', -1);
    } else {
      const fee = this.inf(RAID_FEE) * (2 - diff);
      const caught = -diff >= RAID_JAIL_DIFF;
      this.event(f.def, `${t.name}守住了`, `${score}。${D.name}的庄客打退了${A.name}，${A.name}赔汤药钱 ${fee} 两，过路银照交${caught ? '，还被庄客拿住送了官' : ''}。`);
      this.charge(f.atk, fee, f.def);
      this.repFx(f.atk, 'gov', -1);
      if (caught && !A.out) {
        // 负责人 2026-12-05：送牢城营之前过路银也照交
        this.payRent(f.atk, i);
        if (A.out) return;
        this.sendToJail(f.atk);
        if (f.atk === s.turn) s.again = false;
      }
    }
  }

  private event(who: number, title: string, text: string) {
    this.beats.push({ t: 'event', who, title, text });
    this.log(`【${title}】${text}`, who);
  }

  /** 依次生效；人被挪走、下狱或出局就返回 true */
  private applyAll(who: number, fxs: Fx[]): boolean {
    const p = this.s.players[who], pos = p.pos;
    for (const fx of fxs) {
      if (p.out) return true;
      this.applyFx(who, fx);
    }
    return p.out || p.jail > 0 || p.pos !== pos;
  }

  /** 做选择：选第 k 项（谁选看 s.prompt.who） */
  choose(k: number): boolean {
    const s = this.s, pr = s.prompt;
    if (s.phase !== 'choice' || !pr?.options[k]) return false;
    const { key, label } = pr.options[k];
    const who = pr.who, mover = s.turn, P = s.players;
    s.prompt = null;
    s.phase = 'done';
    this.log(`${P[who].name}：${label}`, who);
    switch (pr.kind) {
      case 'event':
        this.applyAll(mover, EVENTS[pr.ref!].options![Number(key)].fx);
        break;
      case 'mission':
        if (key !== 'no') this.takeMission(mover, pr.ref!, key === 'guard');
        break;
      case 'takeover':
        if (key === 'buy') {
          const i = pr.ref!, o = s.owner[i]!, cost = this.takeoverCost(i), saved = this.rentDue(mover, i);
          this.log(`${P[mover].name}请商帮作保，花 ${cost} 两把${P[o].name}的${BOARD[i].name}盘了下来，这回不交过路银（免了 ${saved} 两）。`, mover);
          this.cash(mover, -cost);
          this.cash(o, cost);
          s.owner[i] = mover;
          this.repFx(mover, 'shang', -TAKEOVER_REP);
        }
        break;
      case 'buySalt': {
        const each = this.saltBuy(mover);
        const n = Math.min(Number(key), YIN_MAX - P[mover].yin, Math.floor(P[mover].cash / each));
        if (n > 0) {
          this.cash(mover, -n * each);
          P[mover].yin += n;
          this.log(`${P[mover].name}买了 ${n} 张盐引（每张 ${each} 两，共 ${n * each} 两）。`, mover);
        }
        break;
      }
      case 'sellSalt':
        if (key === 'sell') {
          const n = P[mover].yin, each = this.saltSell(mover);
          P[mover].yin = 0;
          this.cash(mover, n * each);
          this.log(`${P[mover].name}兑出 ${n} 张盐引，得 ${n * each} 两。`, mover);
          // 卖盐引，商帮认你（负责人 2026-12-05：卖了就 +1）
          this.repFx(mover, 'shang', 1);
        }
        break;
      case 'convoy':
        if (key === 'rob') {
          s.fight = { kind: 'convoy', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, ranged: pr.ranged };
          this.queueJoin();
        }
        break;
      case 'raid':
        if (key === 'raid') {
          // 先算加值（看出手前的绿林），再用掉人情
          s.fight = { kind: 'raid', tile: pr.ref!, def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
          this.raidLulin = P[who].rep.lulin;
          this.repFx(who, 'lulin', -RAID_COST);
        } else if (key === 'seal') {
          const i = pr.ref!, o = pr.other!, saved = this.rentDue(who, i);
          const n = this.die();
          s.sealed[i] = s.round + n;
          this.raided = i;
          this.beats.push({ t: 'dice', who, dice: [n] });
          this.event(who, `查封${BOARD[i].name}`, `${P[who].name}告到官府，掷了 ${n} 点：${P[o].name}的${BOARD[i].name}贴上封条，${n} 回合里不收过路银；这回免了 ${saved} 两。`);
          this.repFx(who, 'gov', -SEAL_COST);
        }
        break;
      case 'donate':
        if (key === 'pay') {
          const i = pr.ref!, name = BOARD[i].name, d = DONATE_PLACES[name], cost = this.donateCost(who, name);
          const o = s.owner[i], to = d.f === 'lulin' && o !== null && o !== who ? o : null;
          this.log(`${P[who].name}在${name}${d.label}，花了 ${cost} 两${to !== null ? `（进了${P[to].name}的腰包）` : ''}。`, who);
          this.charge(who, cost, to);
          if (d.f === 'gov' && this.wanted(who)) {
            P[who].shield = 1;
            this.log(`高知府收了礼，${P[who].name}下回被官差认出可以放过一次。`, who);
          }
          this.repFx(who, d.f, 1);
        }
        break;
      case 'revenge': {
        const amt = P[who].grudge?.amt ?? 0;
        P[who].grudge = undefined;
        if (key === 'go') s.fight = { kind: 'revenge', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, amt };
        break;
      }
      case 'axe':
        if (key === 'go') s.fight = { kind: 'axe', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
        break;
      case 'drink':
        if (key !== 'no') {
          const b = Number(key), cost = this.inf(DRINK_COST) * b, o = s.owner[P[who].pos];
          const n = Math.min(DRUNK_MAX, (P[who].drunk?.n ?? 0) + b);
          P[who].drunk = { n };
          this.log(`${P[who].name}连喝 ${b} 碗，付酒钱 ${cost} 两${o !== null && o !== who ? `给${P[o].name}` : ''}，醉意 ${n} 碗（下一场比武 +${n}）。`, who);
          this.charge(who, cost, o !== null && o !== who ? o : null);
          if (b > 1) {
            const d = this.die();
            if (d <= b - 1) {
              P[who].skip = true;
              this.log(`掷 ${d} 点，${P[who].name}醉倒了，下回合歇一回合。`, who);
            } else this.log(`掷 ${d} 点，${P[who].name}酒量好，没醉倒。`, who);
          }
        }
        break;
      case 'steal':
        if (key !== 'no') {
          const k = Number(key), d = this.die(), n = Math.max(0, Math.round(P[k].cash * STEAL_PCT * d));
          this.event(who, '鼓上蚤', `${P[who].name}夜里摸进${P[k].name}的住处，掷 ${d} 点，偷走他现银的 ${+(STEAL_PCT * 100 * d).toFixed(1)}%，共 ${n} 两。官府 -1。`);
          if (n > 0) this.charge(k, n, who);
          this.grudge(k, who, n, '偷了他的钱');
          this.repFx(who, 'gov', -1); // 负责人 2026-12-06：偷钱扣官府
        }
        break;
      case 'rescue':
        if (key !== 'no') {
          const ks = this.jailedOthers(who), need = this.rescueNeed(who);
          const names = ks.map((j) => P[j].name).join('、');
          const { add, parts } = this.rescueBonus(who), x = this.die();
          P[who].fury = undefined;
          const how = `掷 ${x}${parts.map((t) => `，${t}`).join('')}，共 ${x + add}（要 ${need}）`;
          if (x + add >= need) {
            const fees = ks.map((j) => Math.min(this.inf(RESCUE_FEE), P[j].cash));
            this.event(who, '劫法场', `${P[who].name}抡着两把板斧杀进牢城营（${how}），劫出了${names}。${ks.map((j, n) => `${P[j].name}谢他 ${fees[n]} 两`).join('，')}。`);
            ks.forEach((j, n) => {
              P[j].jail = 0;
              if (fees[n] > 0) this.charge(j, fees[n], who);
            });
            this.repFx(who, 'lulin', 1);
          } else {
            this.event(who, '劫法场失手', `${P[who].name}杀进牢城营（${how}），寡不敌众，被官兵拿住，自己也关了进去。`);
            this.sendToJail(who);
            if (who === s.turn) s.again = false;
          }
          this.repFx(who, 'gov', -1);
        }
        break;
      case 'bribe':
        if (key !== 'no') {
          const k = Number(key), cost = this.inf(BRIBE_COST);
          this.event(who, '罪加一等', `${P[who].name}使了 ${cost} 两银子买通差拨，给${P[k].name}的案卷上添了一桩罪。`);
          this.charge(who, cost, null);
          this.repFx(k, 'gov', -1);
          this.grudge(k, who, cost, '买通差拨给他罪加一等');
        }
        break;
      case 'troops':
        if (key === 'troops' && s.fight) {
          s.fight.troops = true;
          this.log(`${P[who].name}托官府调兵接应押运。`, who);
          this.repFx(who, 'gov', -TROOP_COST);
        }
        break;
      case 'bounty':
        if (key === 'hunt') s.fight = { kind: 'bounty', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, ranged: pr.ranged };
        break;
      case 'join':
        if (key === 'atk') s.fight?.atks.push(who);
        else if (key === 'def') s.fight?.defs.push(who);
        break;
    }
    if (s.winner === null && s.queue!.length) {
      s.prompt = s.queue!.shift()!;
      s.phase = 'choice';
      return true;
    }
    let resume = pr.resume, at = pr.at;
    if (s.fight && s.winner === null) {
      ({ resume, at } = s.fight);
      this.resolveFight();
    }
    s.fight = null;
    s.queue = [];
    if (s.winner === null) {
      const p = P[mover];
      s.phase = 'done';
      if (!p.out && !p.jail && p.pos === at && !this.arrive(mover, resume)) this.settle(mover, false);
    }
    if (s.winner !== null) s.phase = 'over';
    return true;
  }

  private takeMission(who: number, ref: number, guard: boolean) {
    const p = this.s.players[who], m = MISSIONS[ref];
    if (guard && p.cash >= this.inf(GUARD_COST)) this.cash(who, -this.inf(GUARD_COST));
    else guard = false;
    p.convoy = { m: ref, left: m.turns + 1, via: false, guard };
    this.log(`${p.name}接下${m.name}${guard ? `，花 ${this.inf(GUARD_COST)} 两雇了镖师` : ''}，限 ${m.turns} 回合送到${m.to}。`, who);
  }

  /** 押运还剩几回合（显示用） */
  convoyLeft(who: number): number {
    const c = this.s.players[who].convoy;
    return c ? Math.min(c.left, MISSIONS[c.m].turns) : 0;
  }

  /** 照常结算：买地、交过路银、抽卡、课税……；autoPot = 黄泥冈直接劫（没经过选择事时） */
  private settle(who: number, autoPot: boolean) {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    s.phase = 'done';
    switch (t.kind) {
      case 'town':
      case 'camp':
      case 'inn': {
        const o = s.owner[i];
        if (t.kind === 'camp' && o !== who && p.rep.lulin <= -REP_TOP) {
          this.log(`${p.name}是绿林的仇家，${t.name}的喽啰一拥而上，抢走 ${this.inf(LULIN_FOE_ROB)} 两。`, who);
          this.charge(who, this.inf(LULIN_FOE_ROB), o);
          if (p.out) break;
        }
        if (o === null) {
          if (p.cash >= this.priceFor(i, who)) s.phase = 'buy';
          else this.log(`${p.name}来到${t.name}，可惜银子不够 ${this.priceFor(i, who)} 两，买不下。`, who);
        } else if (o !== who) {
          if (this.raided === i) this.raided = -1;
          else this.payRent(who, i);
        }
        else {
          // 商帮 +2 以上：停在自己的酒店，过往客商住店（负责人 2026-12-05）
          // 停在自家山寨、酒店：照应兄弟、招呼客商，对应势力 +1（负责人 2026-12-05）
          if (t.kind === 'camp') this.repFx(who, 'lulin', 1);
          if (t.kind === 'inn') this.repFx(who, 'shang', 1);
          if (t.kind === 'inn' && p.rep.shang >= 2) {
            this.log(`商帮的客商都住进${p.name}的${t.name}，进账 ${this.inf(SHANG_INN_BONUS)} 两。`, who);
            this.cash(who, this.inf(SHANG_INN_BONUS));
          }
          if (this.canBuild(i)) s.phase = 'buy';
        }
        break;
      }
      case 'card':
        this.drawCard(who, t.deck!);
        break;
      case 'tax':
        if (p.rep.gov >= 2) {
          this.log(`官府上下都认得${p.name}，课税免了。`, who);
          break;
        }
        this.log(`${p.name}被官府课税 ${this.taxOf(i, who)} 两${this.isFest('qiushui') ? '（秋税翻倍）' : ''}${p.rep.gov <= -REP_TOP ? '（画影图形的要犯，加倍）' : ''}。`, who);
        this.charge(who, this.taxOf(i, who), null);
        break;
      case 'pot':
        if (!autoPot) {
          if (!s.pot) this.log(`${p.name}在黄泥冈歇脚，这回没有生辰纲可劫。`, who);
        } else if (s.pot) {
          this.log(`${p.name}在黄泥冈智取生辰纲，劫得 ${s.pot} 两！`, who);
          this.cash(who, s.pot);
          s.pot = 0;
        } else this.log(`${p.name}在黄泥冈歇脚，这回没有生辰纲可劫。`, who);
        break;
      case 'gojail':
        this.log(`${p.name}吃了官司，发配牢城营。`, who);
        this.sendToJail(who);
        s.again = false;
        break;
      default:
        break;
    }
    if (s.winner !== null) s.phase = 'over';
  }

  /** 这回停下要交多少过路银（不算时迁溜单这种碰运气的）：给查封、强买、劫寨的询问写「能免多少」用 */
  rentDue(who: number, i: number): number {
    const s = this.s, p = s.players[who], o = s.owner[i], t = BOARD[i];
    if (o === null || o === who || this.isSealed(i)) return 0;
    let n = this.rent(i, s.dice.reduce((a, b) => a + b, 0) || 7);
    if (t.kind === 'camp' && p.rep.lulin >= 2) n = Math.ceil(n / 2);
    if (s.players[o].jail) n = Math.ceil(n / 2);
    return n;
  }

  private payRent(who: number, i: number) {
    const s = this.s, p = s.players[who], o = s.owner[i]!, t = BOARD[i];
    const owner = s.players[o];
    if (this.isSealed(i)) {
      this.log(`${owner.name}的${t.name}贴着官府的封条，${p.name}不用交过路银。`, who);
      return;
    }
    const roll = s.dice.reduce((a, b) => a + b, 0);
    let n = this.rent(i, roll);
    if (t.kind === 'camp' && p.rep.lulin >= 2) {
      n = Math.ceil(n / 2);
      this.log(`山上认得${p.name}是绿林兄弟，过路银减半。`, who);
    }
    if (owner.jail) {
      // 负责人 2026-12-05：地主坐牢，没人张罗，过路银减半
      n = Math.ceil(n / 2);
      this.log(`${owner.name}还在牢城营里，${t.name}没人张罗，过路银减半。`, who);
    }
    if (p.hero === 'shiqian' && this.rand() < SHIQIAN_DODGE) {
      this.log(`${p.name}飞檐走壁，没交${owner.name} ${n} 两过路银就溜了。`, who);
      return;
    }
    this.log(`${p.name}在${owner.name}的${t.name}交过路银 ${n} 两。`, who);
    this.charge(who, n, o);
    this.grudge(who, o, n, `在${t.name}收了他的过路银`);
    if (p.out) return;
    // 酒店各有绝活（负责人 2026-12-05）：十字坡下蒙汗药，浔阳楼酒后题诗
    if (t.name === '十字坡酒店' && p.hero !== 'wusong' && this.rand() < INN_TRICK_P) {
      this.log(`${owner.name}的十字坡酒店里，孙二娘在酒里下了蒙汗药，${p.name}歇一回合。`, who);
      p.skip = true;
    }
    if (t.name === '浔阳楼' && this.rand() < INN_TRICK_P) {
      this.log(`${p.name}在${owner.name}的浔阳楼上喝多了，在粉壁上题了几句歪诗，被人告到官府。`, who);
      this.repFx(who, 'gov', -1);
    }
  }

  /** who 付 n 两给 to（null = 堆到黄泥冈）；不够就变卖，还不够就出局（能凑出多少给多少） */
  private charge(who: number, n: number, to: number | null) {
    this.cash(who, -n);
    const got = n - this.settleDebt(who);
    // 负责人 2026-12-05：所有银两变动都要进日志；凑不齐的写明实际给了多少
    if (got < n) this.log(`${this.s.players[who].name}只凑出 ${got} 两${to === null ? '' : `给${this.s.players[to].name}`}。`, who);
    if (to === null) this.s.pot += got;
    else this.cash(to, got);
  }

  /** 现银为负：先拆建筑（退一半），再典当地产（退一半、地归公），还不够就出局；返回最后还欠多少 */
  private settleDebt(who: number): number {
    const s = this.s, p = s.players[who];
    if (p.cash >= 0) return 0;
    const mine = () => BOARD.map((_, i) => i).filter((i) => s.owner[i] === who);
    // 欠债变卖，生意人不信欠债的：商帮 -1（负责人 2026-12-05）
    if (!p.out && mine().length) this.repFx(who, 'shang', -1);
    // 拆建筑：从最高的楼、最贵的组开始
    while (p.cash < 0) {
      const b = mine().filter((i) => s.level[i] > 0).sort((a, b) => s.level[b] - s.level[a] || BOARD[b].price! - BOARD[a].price!)[0];
      if (b === undefined) break;
      const back = levelCost(b) / 2;
      s.level[b]--;
      this.cash(who, back);
      this.log(`${p.name}缺银子，拆了${BOARD[b].name}的一级建筑，换回 ${back} 两。`, who);
    }
    // 典当：从便宜的开始
    while (p.cash < 0) {
      const m = mine().sort((a, b) => BOARD[a].price! - BOARD[b].price!)[0];
      if (m === undefined) break;
      const back = BOARD[m].price! / 2;
      s.owner[m] = null;
      this.cash(who, back);
      this.log(`${p.name}缺银子，把${BOARD[m].name}典当了，换回 ${back} 两。`, who);
    }
    if (p.cash >= 0) return 0;
    const short = -p.cash;
    p.out = true;
    p.cash = 0;
    p.jail = 0;
    this.log(`${p.name}倾家荡产，退出江湖！`, who);
    if (who === s.turn) s.again = false;
    this.checkWinner();
    return short;
  }

  private drawCard(who: number, deck: Deck) {
    const s = this.s, p = s.players[who];
    if (!s.decks[deck].length) s.decks[deck] = this.shuffle(CARDS[deck].length);
    // 盐引还没开放：跟盐有关的卡放回牌底，换下一张
    for (let k = 0; k < s.decks[deck].length && !this.open('salt'); k++) {
      const c = CARDS[deck][s.decks[deck][0]];
      if (![c.fx, ...(c.also ?? [])].some(isSaltFx)) break;
      s.decks[deck].push(s.decks[deck].shift()!);
    }
    const c = CARDS[deck][s.decks[deck].shift()!];
    this.beats.push({ t: 'card', who, deck, card: { ...c, text: this.infText(c.text) } });
    for (const f of c.also ?? []) this.applyFx(who, f);
    this.applyFx(who, c.fx);
  }

  private applyFx(who: number, fx: Fx) {
    const s = this.s, p = s.players[who];
    const others = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out);
    switch (fx.t) {
      case 'gain':
        this.cash(who, this.inf(fx.n));
        break;
      case 'pay':
        this.charge(who, this.inf(fx.n), null);
        break;
      case 'to':
        this.moveTo(who, fx.tile);
        this.land(who, false);
        break;
      case 'goto':
        this.moveTo(who, BOARD.findIndex((t) => t.name === fx.name));
        this.land(who, false);
        break;
      case 'back':
        this.advance(who, -fx.n);
        this.land(who, false);
        break;
      case 'payOwner': {
        const o = s.owner[p.pos];
        this.charge(who, this.inf(fx.n), o === null || o === who ? null : o);
        break;
      }
      case 'rep': {
        const old = p.rep[fx.f];
        // 负责人 2026-12-06：柴进有丹书铁券，通缉不超过 2 星
        const min = fx.f === 'gov' && p.hero === 'chaijin' ? CHAIJIN_GOV_MIN : REP_MIN;
        p.rep[fx.f] = Math.max(Math.min(min, old), Math.min(REP_MAX, old + fx.n));
        if (min !== REP_MIN && old + fx.n < min && old >= min) this.log(`${p.name}家有太祖御赐的丹书铁券，官府不敢再往上加罪（通缉最多 ${-min} 星）。`, who);
        const d = p.rep[fx.f] - old;
        if (d) this.log(`${p.name}和${FACTION_NAMES[fx.f]}的关系 ${d > 0 ? '+' : ''}${d}（现在 ${p.rep[fx.f] > 0 ? '+' : ''}${p.rep[fx.f]}）${fx.f === 'gov' && p.rep.gov < 0 ? `，通缉${'★'.repeat(-p.rep.gov)}` : ''}。`, who);
        break;
      }
      case 'pot':
        if (s.pot) {
          this.log(`${p.name}劫走生辰纲 ${s.pot} 两！`, who);
          this.cash(who, s.pot);
          s.pot = 0;
        }
        break;
      case 'claim': {
        const i = fx.name ? BOARD.findIndex((t) => t.name === fx.name) : p.pos;
        if (s.owner[i] === null && BOARD[i].price) {
          s.owner[i] = who;
          this.log(`${BOARD[i].name}归了${p.name}。`, who);
        } else {
          this.log(`${BOARD[i].name}已经有主，${p.name}改得 ${this.inf(fx.n)} 两。`, who);
          this.cash(who, this.inf(fx.n));
        }
        break;
      }
      case 'jail':
        this.sendToJail(who);
        s.again = false;
        break;
      case 'pardon':
        p.pardons++;
        break;
      case 'payEach':
        for (const k of others) {
          if (p.out) break;
          this.log(`${p.name}付给${s.players[k].name} ${this.inf(fx.n)} 两。`, who);
          this.charge(who, this.inf(fx.n), k);
        }
        break;
      case 'collectEach':
        for (const k of others) {
          this.log(`${s.players[k].name}付给${p.name} ${this.inf(fx.n)} 两。`, k);
          this.charge(k, this.inf(fx.n), who);
        }
        break;
      case 'repair': {
        const lv = BOARD.reduce((a, _, i) => a + (s.owner[i] === who ? s.level[i] : 0), 0);
        if (lv) {
          this.log(`${p.name}有 ${lv} 级建筑，赔 ${lv * this.inf(fx.n)} 两。`, who);
          this.charge(who, lv * this.inf(fx.n), null);
        }
        else this.log(`${p.name}没有建筑，不用赔。`, who);
        break;
      }
      case 'skip':
        p.skip = true;
        s.again = false;
        break;
      case 'steal': {
        const rich = others.sort((a, b) => s.players[b].cash - s.players[a].cash)[0];
        if (rich === undefined) break;
        const n = Math.min(this.inf(fx.n), s.players[rich].cash);
        this.cash(rich, -n);
        this.cash(who, n);
        this.log(`从${s.players[rich].name}那里偷来 ${n} 两。`, who);
        break;
      }
      case 'saltPrice':
        s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + fx.n));
        this.log(`盐引行价变成每张 ${s.salt} 两。`, who);
        break;
      case 'gamble': {
        const stake = this.inf(fx.n), d = this.die(), back = this.inf(fx.step) * (d - 1);
        this.charge(who, stake, null);
        this.beats.push({ t: 'dice', who, dice: [d] });
        this.log(`${p.name}押了 ${stake} 两，掷出 ${d} 点，${back ? `拿回 ${back} 两` : '本钱输光了'}。`, who);
        if (back) this.cash(who, back);
        break;
      }
      case 'robin': {
        const r = this.ranking();
        if (r.length < 2) break;
        const rich = r[0], poor = r.slice(-2).filter((k) => k !== rich);
        const take = Math.round((s.players[rich].cash * ROBIN_SHARE) / poor.length / 5) * 5 * poor.length;
        if (!take) {
          this.log(`${s.players[rich].name}手头没现银，好汉们空手而回。`, rich);
          break;
        }
        this.cash(rich, -take);
        this.log(`梁山好汉劫富济贫：从${s.players[rich].name}手里取走 ${take} 两，${poor.map((k) => `${s.players[k].name}得 ${take / poor.length} 两`).join('，')}。`, rich);
        for (const k of poor) this.cash(k, take / poor.length);
        break;
      }
      case 'smuggle': {
        const old = s.salt;
        s.salt = Math.max(SALT_MIN, s.salt - SMUGGLE_SALT_DROP);
        this.log(`私盐冲了官盐的行市，盐引行价 ${old} → ${s.salt} 两。`, who);
        break;
      }
      case 'saltCut':
        for (const q of s.players) q.yin = Math.floor(q.yin / 2);
        this.log('各家的盐引都作废了一半。', who);
        break;
      case 'yin': {
        const n = Math.min(fx.n, YIN_MAX - p.yin);
        p.yin += n;
        this.log(n ? `${p.name}得了 ${n} 张盐引（现有 ${p.yin} 张）。` : `${p.name}的盐引已经攥满 ${YIN_MAX} 张，没再多拿。`, who);
        break;
      }
      case 'nearestCamp': {
        let k = p.pos;
        do k = (k + 1) % N;
        while (BOARD[k].kind !== 'camp');
        this.moveTo(who, k);
        this.land(who, false);
        break;
      }
    }
  }

  /** 停在无主地产上买或不买；停在自己的州县上盖或不盖 */
  buy(yes: boolean): boolean {
    const s = this.s, p = this.cur, i = p.pos, t = BOARD[i];
    if (s.phase !== 'buy') return false;
    if (s.owner[i] === s.turn) {
      // 停一次盖一级；柴进能连盖两级（负责人 2026-12-06；12-05 曾经人人两级）
      if (yes && this.build(i) && ++this.builtHere < (p.hero === 'chaijin' ? CHAIJIN_BUILD_PER_STOP : BUILD_PER_STOP) && this.canBuild(i)) return true;
      this.builtHere = 0;
      s.phase = 'done';
      return true;
    }
    const price = this.priceFor(i);
    if (yes && p.cash >= price) {
      this.cash(s.turn, -price);
      s.owner[i] = s.turn;
      // 商埠：头一回在商埠置产才算入行，商帮 +1（只算一次，免得商帮涨得太容易）
      const join = SHANG_PORTS.includes(t.name) && !SHANG_PORTS.some((n) => n !== t.name && s.owner[BOARD.findIndex((b) => b.name === n)] === s.turn);
      this.log(`${p.name}花 ${price} 两买下${t.name}${join ? '，在商埠入了行' : ''}。`);
      if (join) this.repFx(s.turn, 'shang', 1);
      // 买下山寨算入伙（绿林 +1），买下酒店算入行（商帮 +1）（负责人 2026-12-05）
      if (t.kind === 'camp') this.repFx(s.turn, 'lulin', 1);
      if (t.kind === 'inn') this.repFx(s.turn, 'shang', 1);
    } else this.log(`${p.name}没买${t.name}。`);
    s.phase = 'done';
    return true;
  }

  /** 这一步做完：对子就再掷，否则轮到下一家 */
  next(): boolean {
    const s = this.s;
    if (s.phase !== 'done') return false;
    if (s.winner !== null) {
      s.phase = 'over';
      return true;
    }
    if (s.again && !this.cur.out && !this.cur.jail) {
      s.again = false;
      s.phase = 'start';
      this.log(`${this.cur.name}掷出对子，再掷一次。`);
      return true;
    }
    return this.finishTurn();
  }

  private finishTurn(): boolean {
    const s = this.s;
    s.again = false;
    this.cur.doubles = 0;
    // 押运误了期限
    const c = this.cur.convoy;
    if (c && !this.cur.out && --c.left <= 0) {
      const m = MISSIONS[c.m];
      this.cur.convoy = null;
      this.event(s.turn, '误了期限', `${this.cur.name}没能按期把${m.name}送到${m.to}，罚银 ${this.inf(MISSION_FINE)} 两，官府 -1。`);
      this.repFx(s.turn, 'gov', -1);
      this.charge(s.turn, this.inf(MISSION_FINE), null);
      if (s.winner !== null) {
        s.phase = 'over';
        return true;
      }
    }
    for (let k = 0; k < s.players.length; k++) {
      s.turn = (s.turn + 1) % s.players.length;
      if (s.turn === 0) {
        s.round++;
        if (s.round > (s.rounds || JINGKANG_ROUND)) return this.endByWorth();
        if (s.round > 1 && (s.round - 1) % PRICE_YEARS === 0) {
          const old = this.priceK;
          s.price = this.repriceByWorth();
          const d = s.price > old ? '涨了' : s.price < old ? '落了' : '没变';
          this.log(`又过了两年，按各家身家重算物价，${d}：事件、锦囊、押运、悬赏、罚银的银两现在是当初的 ${Math.round(s.price * 100)}%（${Math.round(old * 100)}% → ${Math.round(s.price * 100)}%）。`);
        }
        this.newMonth();
      }
      const p = this.cur;
      if (p.out) continue;
      if (p.skip) {
        p.skip = false;
        this.log(`${p.name}还没醒过来，歇这一回合。`);
        continue;
      }
      break;
    }
    const p = this.cur;
    if (p.jail && p.hero === 'linchong') {
      p.jail = 0;
      this.log(`${p.name}刺配惯了，管营不为难，直接出了牢城营。`);
    } else if (p.jail && this.open('power') && this.rand() < (JAILBREAK_P[p.rep.lulin] ?? 0)) {
      // 绿林 +3 以上：山寨兄弟劫牢，出狱照常掷骰，通缉加一星（负责人 2026-12-05）
      p.jail = 0;
      this.event(s.turn, '劫牢', `${p.name}的山寨兄弟夜里打进牢城营，把他劫了出来。官府又记下一桩罪。`);
      this.repFx(s.turn, 'gov', -1);
    }
    s.phase = 'start';
    s.dice = [];
    return true;
  }

  /** 新的一个月：盐引行价涨落，报节令，年关收租 */
  private newMonth() {
    const s = this.s;
    const drift = Math.round((this.rand() - 0.5) * 40) + Math.round((SALT_START - s.salt) * 0.15);
    s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + drift));
    // 分批开放：到了那个月弹一张「新玩法」卡
    for (const u of UNLOCK_NOTES) if (u.round === s.round) this.event(s.turn, `${this.date} · 新玩法`, u.text);
    const f = this.festival;
    if (!f) return;
    this.event(s.turn, `${this.date} · ${f.name}`, `${f.text}本月：${f.rule}。`);
    if (f.id === 'nianguan') {
      s.players.forEach((p, k) => {
        const n = p.out ? 0 : this.inf(p.rep.shang >= REP_TOP ? 40 : p.rep.shang >= 2 ? 30 : 20) * s.owner.filter((o) => o === k).length;
        if (n) {
          this.cash(k, n);
          this.log(`${p.name}收来年租 ${n} 两。`, k);
        }
      });
    }
    if (f.id === 'yanli') {
      const each = Math.round(s.salt * YIN_DIVIDEND);
      s.players.forEach((p, k) => {
        if (p.out || !p.yin) return;
        this.cash(k, each * p.yin);
        this.log(`${p.name}手里 ${p.yin} 张盐引，每张分得 ${each} 两，共 ${each * p.yin} 两。`, k);
      });
    }
  }

  private checkWinner() {
    const alive = this.s.players.map((_, k) => k).filter((k) => !this.s.players[k].out);
    if (alive.length === 1) {
      this.s.winner = alive[0];
      this.s.phase = 'over';
      this.log(`江湖上只剩${this.s.players[alive[0]].name}一家，大获全胜！`, alive[0]);
    }
  }

  private endByWorth(): boolean {
    const s = this.s;
    const alive = s.players.map((_, k) => k).filter((k) => !s.players[k].out);
    const best = alive.sort((a, b) => this.worth(b) - this.worth(a))[0];
    s.winner = best;
    s.phase = 'over';
    if (s.rounds) {
      s.round = s.rounds;
      this.log(`${s.rounds} 轮打满，${s.players[best].name}身家 ${this.worth(best)} 两，富甲江湖！`, best);
    } else {
      s.round = JINGKANG_ROUND;
      this.event(best, '靖康之变', '靖康二年，金兵攻破东京，掳走徽、钦二帝，江湖从此散了。');
      this.log(`${s.players[best].name}身家 ${this.worth(best)} 两，富甲江湖！`, best);
    }
    return true;
  }

  // -------------------------------------------------------------- 电脑

  /** 电脑走一步；返回 false 表示这一步该真人来 */
  aiStep(): boolean {
    const s = this.s, p = this.cur;
    if (s.phase === 'over') return false;
    if (s.phase === 'choice') return !s.players[s.prompt!.who].human && this.choose(this.aiPrompt());
    if (p.human) return false;
    switch (s.phase) {
      case 'start': {
        if (p.jail && (p.pardons || (p.cash > 250 + this.bailCost() && (s.round < 12 || p.jail >= 3)))) this.bail();
        if (p.jail && this.canBreakOut() && this.breakOdds() > 1 / 6) return this.breakOut();
        const tgt = this.aiFrameTarget();
        if (tgt >= 0) this.frame(tgt);
        const fix = this.aiFixRoll();
        if (fix) return this.fixRoll(fix);
        return this.roll(this.aiDice());
      }
      case 'rolled':
        if (p.rerolls > 0 && this.aiBadLanding()) return this.reroll();
        return this.go();
      case 'buy': {
        const t = BOARD[p.pos];
        if (this.offer === 'build') return this.buy(p.cash - this.buildCost(p.pos) >= 150);
        const reserve = 120 + s.round * 8;
        return this.buy(p.cash - this.priceFor(p.pos) >= reserve || this.completesGroup(s.turn, p.pos));
      }
      case 'done':
        return this.next();
    }
    return false;
  }

  private completesGroup(who: number, i: number): boolean {
    const t = BOARD[i];
    if (t.kind !== 'town') return false;
    return this.groupTiles(t.group!).every((j) => j === i || this.s.owner[j] === who);
  }

  /** 关系变化折成银子（通缉越重越怕） */
  private repValue(who: number, f: Faction, n: number): number {
    const p = this.s.players[who];
    if (f === 'gov') {
      const gov = p.rep.gov, after = Math.max(REP_MIN, Math.min(REP_MAX, gov + n));
      return (after - gov) * (Math.min(gov, after) < 0 ? 80 + 20 * this.wanted(who) : 35);
    }
    const d = Math.max(REP_MIN, Math.min(REP_MAX, p.rep[f] + n)) - p.rep[f];
    return d * (f === 'lulin' ? (p.hero === 'chaijin' ? 30 : 45) : f === 'shang' ? 55 : 40);
  }

  /** 电脑做选择：银子 + 关系折成银子比一比，再加一点随机（各家脾气不一样）；返回选项序号 */
  aiPrompt(): number {
    const s = this.s, pr = s.prompt!, who = pr.who, p = s.players[who];
    const vals = pr.options.map(({ key }) => this.aiOptionValue(pr, key, who, p) + this.aiLeadBias(pr, key, who) + (this.rand() - 0.5) * 60);
    return vals.indexOf(Math.max(...vals));
  }

  private aiOptionValue(pr: Prompt, key: string, who: number, p: Player): number {
    const s = this.s, P = s.players;
    switch (pr.kind) {
      case 'event': {
        let v = 0, gov = p.rep.gov;
        for (const fx of EVENTS[pr.ref!].options![Number(key)].fx) {
          if (fx.t === 'gain') v += this.inf(fx.n);
          else if (fx.t === 'pay' || fx.t === 'payOwner') v -= this.inf(fx.n) * (p.cash < this.inf(fx.n) + 100 ? 3 : 1);
          else if (fx.t === 'pot') v += s.pot;
          else if (fx.t === 'gamble') v += this.inf(fx.step) * 2.5 - this.inf(fx.n) * (p.cash < this.inf(fx.n) + 100 ? 3 : 1);
          else if (fx.t === 'jail') v -= 200;
          else if (fx.t === 'saltPrice') v += p.yin * fx.n;
          else if (fx.t === 'smuggle') v -= p.yin * SMUGGLE_SALT_DROP;
          else if (fx.t === 'skip') v -= 100;
          else if (fx.t === 'rep') {
            if (fx.f === 'gov') {
              const after = Math.max(REP_MIN, Math.min(REP_MAX, gov + fx.n));
              v += (after - gov) * (Math.min(gov, after) < 0 ? 80 + 20 * Math.max(0, -gov) : 35);
              gov = after;
            } else v += this.repValue(who, fx.f, fx.n);
          }
        }
        return v;
      }
      case 'mission': {
        if (key === 'no') return 0;
        const m = MISSIONS[pr.ref!];
        const odds = 1 - (m.via ? 0.25 : 0.1);
        const v = odds * (this.inf(m.reward) + (m.yin ?? 0) * s.salt + 35) - (1 - odds) * (this.inf(MISSION_FINE) + 60) - 80;
        return key === 'guard' ? v + 60 - this.inf(GUARD_COST) * (p.cash < 400 ? 2 : 1) : v;
      }
      case 'convoy': {
        if (key === 'no') return 0;
        const m = MISSIONS[P[pr.other!].convoy!.m];
        const w = this.fightOdds({ kind: 'convoy', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0, ranged: pr.ranged });
        return w * this.inf(m.reward) * (LOOT_SHARE + LEADER_SHARE) - (1 - w) * this.inf(ROB_FINE) + this.repValue(who, 'gov', -1) + (w > 0.4 ? this.repValue(who, 'lulin', leaderLulin(m.reward)) : 0) - (1 - w) * 0.3 * 120;
      }
      case 'join': {
        if (key === 'no') return 0;
        const f = s.fight!, m = MISSIONS[P[f.def].convoy!.m];
        if (key === 'atk') {
          const w = this.fightOdds({ ...f, atks: [...f.atks, who] });
          return (w * this.inf(m.reward) * LOOT_SHARE) / (f.atks.length + 2) - (1 - w) * (this.inf(ROB_FINE) - this.repValue(who, 'gov', -1)) + w * this.repValue(who, 'lulin', 1);
        }
        const w = 1 - this.fightOdds({ ...f, defs: [...f.defs, who] });
        return w * this.inf(HELP_FEE);
      }
      case 'bounty': {
        if (key === 'no') return 0;
        const w = this.fightOdds({ kind: 'bounty', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0, ranged: pr.ranged });
        return w * (this.starPay(BOUNTY_PER_STAR, this.wanted(pr.other!)) + this.repValue(who, 'gov', 1) + this.repValue(who, 'lulin', -1)) - (1 - w) * this.inf(BOUNTY_FAIL);
      }
      case 'buySalt': {
        // 便宜就多买；留够银子
        const n = Number(key);
        if (!n) return 0;
        const spare = p.cash - n * this.saltBuy(who) - 300;
        return spare < 0 ? -1000 : n * (SALT_START + SALT_PROFIT - s.salt - 20);
      }
      case 'sellSalt':
        return key === 'sell' ? (p.cash < 200 ? 500 : s.salt - 80) : 0;
      case 'donate': {
        if (key === 'no') return 0;
        const name = BOARD[pr.ref!].name, d = DONATE_PLACES[name], cost = this.donateCost(who, name);
        if (p.cash < cost * 3) return -100;
        return this.repValue(who, d.f, 1) + (d.f === 'gov' && this.wanted(who) ? 60 : 0) - cost * 0.8;
      }
      case 'revenge': {
        if (key === 'no') return 0;
        const g = p.grudge!, w = this.fightOdds({ kind: 'revenge', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 });
        return w * (Math.round(g.amt * REVENGE_MUL) + this.repValue(who, 'gov', -1)) - (1 - w) * this.inf(REVENGE_FAIL);
      }
      case 'axe': {
        if (key === 'no') return 0;
        const w = this.fightOdds({ kind: 'axe', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 });
        return w * P[pr.other!].cash * AXE_PCT - (1 - w) * this.inf(AXE_FAIL) + this.repValue(who, 'gov', -1);
      }
      case 'drink': {
        if (key === 'no') return 0;
        const b = Number(key), want = p.grudge || P.some((q) => q.convoy && !q.out) ? 40 : 12;
        return want * b - this.inf(DRINK_COST) * b - ((b - 1) / 6) * 80;
      }
      case 'steal':
        return key === 'no' ? 0 : P[Number(key)].cash * STEAL_PCT * 3.5 + this.repValue(who, 'gov', -1);
      case 'rescue': {
        // 谢银 + 绿林 − 官府；放出比自己富的人要掂量
        if (key === 'no') return 0;
        const ks = this.jailedOthers(who);
        const w = this.rescueOdds(who);
        const gain = ks.reduce((t, k) => t + Math.min(this.inf(RESCUE_FEE), P[k].cash) - Math.max(0, Math.min(200, (this.worth(k) - this.worth(who)) / 8)), 0);
        return w * (gain + this.repValue(who, 'lulin', 1)) - (1 - w) * 150 + this.repValue(who, 'gov', -1);
      }
      case 'bribe': {
        // 只给身家比自己高的加罪：对方多坐几回合、出狱多花钱
        if (key === 'no') return 0;
        const k = Number(key), lead = this.worth(k) - this.worth(who);
        if (lead <= 0 || p.cash < this.inf(BRIBE_COST) * 3) return -100;
        return Math.min(150, lead / 10) - this.inf(BRIBE_COST) * 0.6;
      }
      case 'raid': {
        // 赢了：省下过路银 + 抢的 + 对手拆楼（按一份过路银算）；输了：汤药钱（还可能坐牢）
        if (key === 'pay') return 0;
        const i = pr.ref!, rent = this.rent(i);
        if (key === 'seal') {
          // 省下这回的过路银 + 地主几回合收不到（对手越富越值）
          const others = P.filter((q, k) => k !== pr.other && !q.out).length;
          const lead = this.worth(pr.other!) > this.worth(who) ? 1 : 0.5;
          return rent + lead * (rent * others * 3.5) / 28 * 4 + this.repValue(who, 'gov', -SEAL_COST) - 40;
        }
        const f: Fight = { kind: 'raid', tile: i, def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 };
        const w = this.fightOdds(f);
        return w * rent * 1.6 - (1 - w) * (this.inf(RAID_FEE) * 3 + 60) + this.repValue(who, 'gov', -1) + this.repValue(who, 'lulin', -RAID_COST) - (p.cash < rent + 200 ? 0 : 50);
      }
      case 'troops': {
        if (key !== 'troops') return 0;
        const f = s.fight!, m = MISSIONS[p.convoy!.m];
        const dw = this.fightOdds(f) - this.fightOdds({ ...f, troops: true });
        return dw * (this.inf(m.reward) + this.inf(MISSION_FINE) + 70) + this.repValue(who, 'gov', -TROOP_COST);
      }
      case 'takeover': {
        // 盘下来以后：别家停这里交给我、我自己停这里不再交；按剩下的轮数折算（每家每回合约 1/28 停在这一格）
        if (key !== 'buy') return 0;
        const i = pr.ref!, cost = this.takeoverCost(i);
        if (p.cash - cost < 300) return -1000;
        const left = Math.max(0, (s.rounds || JINGKANG_ROUND) - s.round);
        const others = P.filter((q, k) => k !== who && !q.out).length;
        const flow = (left * (others + 1) * this.rent(i)) / 28;
        const group = this.completesGroup(who, i) ? 250 : 0;
        return flow + group - (cost - (BOARD[i].price ?? 0)) + this.repValue(who, 'shang', -TAKEOVER_REP);
      }
    }
    return 0;
  }

  /** 电脑都找第一名的麻烦（负责人 2026-12-06）：劫纲、帮劫、劫寨、查封、拿人、买通差拨对第一名更起劲，帮第一名守纲不起劲；第二名以下互相下手没那么起劲 */
  private aiLeadBias(pr: Prompt, key: string, who: number): number {
    const lead = this.leader();
    if (lead < 0 || lead === who) return 0;
    let target = -1, help = false;
    switch (pr.kind) {
      case 'convoy':
      case 'bounty':
        if (key !== 'no') target = pr.other!;
        break;
      case 'raid':
        if (key === 'raid' || key === 'seal') target = pr.other!;
        break;
      case 'bribe':
      case 'steal':
        if (key !== 'no') target = Number(key);
        break;
      case 'revenge':
      case 'axe':
        if (key === 'go') target = pr.other!;
        break;
      case 'join':
        if (key === 'atk') target = this.s.fight!.def;
        else if (key !== 'no') (target = this.s.fight!.def), (help = true);
        break;
      default:
        return 0;
    }
    if (target < 0) return 0;
    const v = this.aiOptionValue(pr, key, who, this.s.players[who]);
    if (help) return target === lead ? -AI_LEAD_ADD : 0;
    return target === lead ? Math.max(0, v) * (AI_LEAD_MUL - 1) + AI_LEAD_ADD : -AI_PEER_SUB;
  }

  /** 官府 +4：陷害身家最高、比自己富两成以上、官府还没跌到底的对手；返回 -1 = 不用 */
  private aiFrameTarget(): number {
    if (!this.canFrame()) return -1;
    const s = this.s, me = s.turn;
    const rivals = s.players.map((q, k) => k).filter((k) => k !== me && !s.players[k].out && s.players[k].rep.gov > REP_MIN + 1);
    if (!rivals.length) return -1;
    const best = rivals.sort((a, b) => this.worth(b) - this.worth(a))[0];
    return this.worth(best) > this.worth(me) * 1.2 ? best : -1;
  }

  /** 吴用：照现在的骰点会停在别人很贵的地上就重掷 */
  private aiBadLanding(): boolean {
    const s = this.s, p = this.cur;
    const i = (p.pos + s.dice.reduce((a, b) => a + b, 0)) % N;
    const o = s.owner[i];
    return (o !== null && o !== s.turn && this.rent(i) >= 100) || BOARD[i].kind === 'gojail';
  }

  /** 绿林 +4：挑一个点数，比照常掷骰的期望好出关系值（1 点绿林）再多 40 两才用；返回 0 = 不用 */
  private aiFixRoll(): number {
    if (!this.canFixRoll()) return 0;
    const p = this.cur, val = (sum: number) => this.tileValue((p.pos + sum) % N) + 6 * sum;
    let normal = 0;
    sumDist(2).forEach((pr, sum) => {
      if (pr) normal += pr * val(sum);
    });
    let best = 0, bestV = -Infinity;
    for (let t = 2; t <= 12; t++) if (val(t) > bestV) (bestV = val(t)), (best = t);
    return bestV - normal + this.repValue(this.s.turn, 'lulin', -1) > 40 ? best : 0;
  }

  /** 戴宗：按每种颗数的落点期望挑一个 */
  private aiDice(): number {
    const ch = this.diceChoices();
    if (ch.length === 1) return ch[0];
    const p = this.cur;
    let best = 2, bestV = -Infinity;
    for (const n of ch) {
      const dist = sumDist(n);
      let v = 0;
      dist.forEach((pr, sum) => {
        if (pr) v += pr * (this.tileValue((p.pos + sum) % N) + 6 * sum);
      });
      if (v > bestV) (bestV = v), (best = n);
    }
    return best;
  }
  private tileValue(i: number): number {
    const t = BOARD[i], o = this.s.owner[i], me = this.s.turn;
    if (t.kind === 'gojail') return -150;
    if (t.kind === 'tax') return -this.taxOf(i);
    if (t.kind === 'pot') return this.s.pot;
    if (t.kind === 'card') return 20;
    if (t.price) {
      if (o === null) return this.cur.cash > t.price + 150 ? 60 : 0;
      if (o !== me) return -this.rent(i);
    }
    return 0;
  }
}

/** 跟盐引有关的效果（盐引没开放前不出） */
function isSaltFx(fx: Fx): boolean {
  return fx.t === 'yin' || fx.t === 'saltCut' || fx.t === 'saltPrice' || fx.t === 'smuggle';
}

/** n 颗骰子的点数分布：下标 = 点数和 */
function sumDist(n: number): number[] {
  let d = [1];
  for (let k = 0; k < n; k++) {
    const nd = new Array(d.length + 6).fill(0);
    d.forEach((v, s) => {
      for (let f = 1; f <= 6; f++) nd[s + f] += v / 6;
    });
    d = nd;
  }
  return d;
}
