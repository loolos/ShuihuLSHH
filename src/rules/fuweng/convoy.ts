// 水浒大富翁（§15.42）：押运纲运——接镖、限期、七星劫生辰纲、劫纲和帮哪一边。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD, SMALL_BOARD_V1 } from './board.ts';
import { type Faction, REP_TOP, TROOP_COST } from './factions.ts';
import type { Fuweng } from './game.ts';
import { HERO_POWER, JOIN_LEAN } from './heroes.ts';
import type { GameState, Player, Prompt, PromptRules } from './types.ts';
import { inJk, JK_START, lotZone } from './zones.ts';
import { SALT_FADE, SHANG_PORTS } from './salt.ts';
import { repName } from './factions.ts';

/** 满江红：金纲送到金战功、劫成纲记对面的战功（负责人 2026-12-13） */
export const JIN_CONVOY_PTS = 3, ROB_CONVOY_PTS = 1;

export interface Mission {
  name: string;
  /** 接镖的地方、送到的地方（地名） */
  from: string;
  to: string;
  /** 要先经过这里才算送到（生辰纲取道黄泥冈） */
  via?: string;
  /** 赏银；军饷另给盐引 */
  reward: number;
  yin?: number;
  /** 接下以后还能走几回合 */
  turns: number;
  /** 第几轮起才有人托（负责人 2026-12-06：超大纲花石纲第四年起才出） */
  fromRound?: number;
  /** 到第几轮为止（负责人 2026-12-11：后期身家大了，小纲换成大纲） */
  untilRound?: number;
  /** 送去前线（靖康以后）：送到了金国 -1，金兵南下推迟一个月 */
  front?: boolean;
  /** 靖康以后是金人的纲（岁币纲） */
  jin?: boolean;
  /** 金纲从金区起运（北运金帛） */
  fromJin?: boolean;
  /** 商帮纲（满江红，负责人 2026-12-23）：谁都能接，不看宋廷、金国声望，可以穿过战区；送到商帮 +1，劫、误期动商帮声望 */
  shang?: boolean;
  /** 满江红前线军需（负责人 2026-12-23）：送到的那处战场（Front 的第一格） */
  frontAt?: number;
  text: string;
}

/** 满江红（§15.43，负责人 2026-12-12）：靖康以后岁币纲是送给金人的「金纲」，劫、护、误期动金国声望；其余是宋纲，动宋廷（官府） */
export const convoyRep = (s: GameState, m: Mission): Faction => (m.shang ? 'shang' : inJk(s) && m.jin ? 'jin' : 'gov');
/** 满江红临时拼出来的纲（前线军需、商帮纲）的编号从这里起，存在 GameState.dyn 里 */
export const DYN_BASE = 1000;
/** 纲的编号 → 纲：固定的在 MISSIONS，临时拼的在 s.dyn */
export const missionOf = (s: GameState, ref: number): Mission => (ref >= DYN_BASE ? s.dyn![ref - DYN_BASE] : MISSIONS[ref]);
/** 这一轮有没有人托这趟纲 */
export const missionOpen = (m: Mission, round: number, s?: GameState) => (!m.fromRound || round >= m.fromRound) && (!m.untilRound || round <= m.untilRound) && (!s || missionZoneOk(s, m));

/** 满江红：宋纲起止都不在金区；金纲送到金区（北运金帛还要从金区起运）（负责人 2026-12-12） */
function missionZoneOk(s: GameState, m: Mission): boolean {
  if (!inJk(s)) return true;
  const z = (name: string) => lotZone(s, BOARD.findIndex((t) => t.name === name));
  if (m.jin) return z(m.to) === 'jin' && (!m.fromJin || z(m.from) === 'jin');
  return z(m.from) !== 'jin' && z(m.to) !== 'jin';
}

/** 超大纲花石纲第几轮起有（第四年正月） */
export const HUASHI_ROUND = 37;

// 负责人 2026-12-06：劫纲好处要多些，纲的额度整体上调约四成（劫纲分的、押到的赏银都按这个算）：花石 800 → 1100、茶 250 → 350、生辰 500 → 700、军饷 200 → 280
export const MISSIONS: Mission[] = [
  {
    name: '花石纲', from: '无为军', to: '东京', reward: 1100, turns: 2, fromRound: HUASHI_ROUND, untilRound: JK_START - 1,
    text: '朱勔在苏杭设应奉局，搜罗太湖石、奇花异木，用纲船运往东京给官家修艮岳；这几年越运越多，是天下第一等的大纲。',
  },
  {
    name: '茶纲', from: '江州', to: '大名府', reward: 350, turns: 2, untilRound: HUASHI_ROUND - 1,
    text: '江南的茶凭茶引运往河北，宋朝拿茶和边地换战马（茶马互市）。',
  },
  {
    name: '生辰纲', from: '大名府', to: '东京', via: '黄泥冈', reward: 700, turns: 5, untilRound: JK_START - 1,
    text: '梁中书给岳父蔡太师贺寿的十万贯金珠宝贝，要取道黄泥冈送到东京。',
  },
  {
    name: '军饷', from: '东京', to: '沧州', reward: 280, yin: 2, turns: 4, untilRound: HUASHI_ROUND - 1,
    text: '「入中」：替朝廷把粮草运到边地，除了脚钱，还拿盐引抵价。',
  },
  // 负责人 2026-12-11：第四年起茶纲、军饷这样的小纲对身家上万的人无关紧要，换成大纲（同一起点、终点；加在末尾，旧存档的编号不变）
  {
    name: '盐纲', from: '江州', to: '大名府', reward: 600, turns: 2, fromRound: HUASHI_ROUND, untilRound: JK_START + SALT_FADE - 1,
    text: '淮南、江南的官盐装上纲船运往河北，盐利是朝廷的命根子，押运的油水也大。',
  },
  {
    name: '岁币纲', from: '东京', to: '沧州', reward: 800, turns: 4, fromRound: HUASHI_ROUND, jin: true,
    text: '每年送给北边的岁币银绢，从东京押往边关交割；如今辽、金都要，一年比一年多。靖康以后是送给金人的「金纲」：送到了金国 +1、宋廷 -1；劫纲、护纲、误期动的都是金国声望。',
  },
  // 靖康以后（§15.43）：花石纲、生辰纲停了，改送前线军饷，送到了金国 -1、金兵南下推迟一个月
  {
    // 负责人 2026-12-23：前线军需改成临时拼的（frontMissions），这趟不再开；留着是为了旧存档的编号
    name: '前线军饷', from: '无为军', to: '东京', reward: 500, turns: 3, fromRound: JK_START, untilRound: JK_START - 1, front: true,
    text: '江南的粮饷钱帛运去东京前线，宗泽、岳飞这些守将就指望它守住城池。',
  },
  // 满江红（负责人 2026-12-12：纲的种类跟着变）：宋纲起止都不能在金区，金纲送到金区；东京丢了就换江防的纲
  {
    name: '南渡辎重', from: '东京', to: '江州', reward: 600, turns: 2, fromRound: JK_START, untilRound: JK_START + 23,
    text: '建炎南渡，朝廷的府库、档册、宗室家眷装车南下，从东京一路护送到江南。',
  },
  {
    name: '江防军需', from: '揭阳镇', to: '无为军', reward: 500, turns: 2, fromRound: JK_START, untilRound: JK_START - 1, front: true,
    text: '金兵搜山检海以后，朝廷沿江设防，韩世忠、岳飞的水陆兵马等着这批军器粮草。',
  },
  {
    // 负责人 2026-12-12：加一趟短的金纲，北边头几处一丢就有
    name: '燕山军需', from: '蓟州', to: '曾头市', reward: 300, turns: 1, fromRound: JK_START, untilRound: JK_START - 1, jin: true, fromJin: true,
    text: '金兵从燕山府往南边的营寨运粮草、军械，路不远，金人肯出赏钱雇人押送。是「金纲」：送到了金国 +1、宋廷 -1；劫纲、护纲、误期动的都是金国声望。',
  },
  {
    name: '北运金帛', from: '大名府', to: '蓟州', reward: 900, turns: 4, fromRound: JK_START, jin: true, fromJin: true,
    text: '金兵把从中原掳掠来的金银、绢帛、工匠一车车押回北边，沿路要人护送。是「金纲」：送到了金国 +1、宋廷 -1；劫纲、护纲、误期动的都是金国声望。',
  },
];

/**
 * 押运限几回合：按路程算（每 7 格 1 回合再宽限 1 回合；旧的小棋盘这样算正好就是 Mission.turns），旧小棋盘的存档照 turns。
 */
export function missionTurns(m: Mission): number {
  if (BOARD === SMALL_BOARD_V1) return m.turns;
  const at = (x: string) => BOARD.findIndex((t) => t.name === x);
  const d = (a: string, b: string) => (at(b) - at(a) + BOARD.length) % BOARD.length;
  return Math.round((m.via ? d(m.from, m.via) + d(m.via, m.to) : d(m.from, m.to)) / 7) + 1;
}

/** 雇镖师的银子和加的力气 */
export const GUARD_COST = 100;
export const GUARD_POWER = 2;
/** 押运限期过了：罚银、官府 -1 */
export const MISSION_FINE = 150;
/** 劫纲得手分走赏银的几成 */
export const LOOT_SHARE = 0.6;
/** 劫纲得手，主犯在平分之外另拿赏银的几成（负责人 2026-12-06） */
export const LEADER_SHARE = 0.2;
/** 劫纲得手主犯加的绿林：超大纲（花石纲，赏银 ≥ HUGE_CONVOY）+4，大纲（生辰纲，≥ BIG_CONVOY）+3，别的 +2（负责人 2026-12-06：大纲主犯声望加成更多） */
export const BIG_CONVOY = 400, HUGE_CONVOY = 1000;
export const leaderLulin = (reward: number) => (reward >= HUGE_CONVOY ? 4 : reward >= BIG_CONVOY ? 3 : 2);
/** 劫纲输了这么多点以上，主犯当场被拿住送牢城营（负责人 2026-12-06） */
export const ROB_JAIL_DIFF = 3;
/** 劫纲失手，每个劫匪赔给押运的 */
export const ROB_FINE = 80;
/** 帮着护送赢了，押运的谢每位帮手 */
export const HELP_FEE = 50;
/** 每个帮手比武加几（负责人 2026-12-11：原先每人 +2，站边人数对胜负影响太大，改成每人 +1；鲁智深另 +1） */
export const HELP_POWER = 1;
/** 帮护纲的谢银（押运的出）和官府赏（凭空来）都是一份，几个帮手平分：人越少每人拿得越多（负责人 2026-12-11） */
export const HELP_BONUS = 60;
/** 押运赏银除了物价，还跟身家第一那家比开局身家涨了多少走：× (第一名身家 ÷ 开局每家身家) ^ CONVOY_LEAD_POW（不低于 1；负责人 2026-12-11） */
export const CONVOY_LEAD_POW = 0.15;
/** 押纲的一方比武另加（负责人 2026-12-11：一趟要被劫好几回，太难送到；随纲的官兵）：四人以下 +1，五人以上路上劫匪多 +2。试下来送到和被劫的次数差不多 */
export const CARRIER_POWER = 1, CARRIER_POWER_BIG = 2;
/** 五家以上（八人局）劫纲时只问离押运队最近的几家帮哪边（负责人 2026-12-06：八人局只让最近的三家选） */
export const JOIN_NEAR = 3, JOIN_NEAR_FROM = 5;
/** 黄泥冈上七星聚义劫生辰纲的机会和力气 */
export const NPC_ROB_P = 0.5;
export const NPC_ROB_POWER = 3;

/** 杨志停下或路过接纲的地方，有人托他押纲的机会（别人要停下、五成；负责人 2026-12-22 从 35% 提到 70%） */
export const YZ_MISSION_P = 0.7;
/** 杨志送到纲领的赏银打几折：押纲是他的本职（负责人 2026-12-22 六成，同日晚提到七成） */
export const YZ_PAY = 0.75;
/** 杨志第一颗骰子大于几识破七星聚义的蒙汗药 */
export const YZ_SPOT_DIE = 4;
/** 官府 +4 朝中有人：别人送到多给五成，杨志只多给两成（负责人 2026-12-22） */
export const YZ_GOV_BONUS = 1.2;

/**
 * 满江红临时拼的纲（负责人 2026-12-23：前线军需不设固定地点；另开商帮纲）：
 * 前线军需从自家区（宋区 / 金区）的州县送到正开着的一处战场，往前 DYN_MIN–DYN_MAX 格、挑最接近 DYN_AIM 的；
 * 商帮纲从酒店或商埠送到往前 DYN_MIN–DYN_MAX 格的随便一处州县，可以穿过战区。赏银按路程。
 */
export const DYN_MIN = 6, DYN_MAX = 20, DYN_AIM = 12;
export const FRONT_PAY_BASE = 100, FRONT_PAY_STEP = 15, SHANG_PAY_BASE = 80, SHANG_PAY_STEP = 15; // 负责人 2026-12-23：满江红里钱涨得太快（押纲进账是前 96 轮的 3.4 倍），原 150 + 25 × 格数 / 120 + 25 × 格数
/** 前线军需送到，那处战场记几点战功 */
export const FRONT_SUPPLY_PTS = 3;
/** 临时拼的纲停下时有人托的机会（固定的纲五成；临时的几乎处处都有，少给点；杨志照 YZ_MISSION_P） */
export const DYN_OFFER_P = 0.3;

const fwd = (a: number, b: number) => (b - a + BOARD.length) % BOARD.length;

/** 站在 at 这格能拼出来的临时纲 */
export function dynMissionsAt(s: GameState, at: number, rand: () => number): Mission[] {
  if (!inJk(s)) return [];
  const t = BOARD[at], out: Mission[] = [];
  const z = lotZone(s, at);
  // 负责人 2026-12-24：宋纲从不在金区的州县出发，金纲从不在宋区的州县出发（无主区两种都可能），地盘缩了也有纲接
  if (t.kind === 'town' && s.fronts?.length) {
    const opts = s.fronts.map((f) => f.tiles[0]).filter((ft) => fwd(at, ft) >= DYN_MIN && fwd(at, ft) <= DYN_MAX);
    if (opts.length) {
      const ft = opts.sort((a, b) => Math.abs(fwd(at, a) - DYN_AIM) - Math.abs(fwd(at, b) - DYN_AIM))[0], d = fwd(at, ft);
      const jin = z === 'jin' || (z === 'free' && rand() < 0.5);
      out.push({
        name: jin ? '金营粮草' : '前线军需', from: t.name, to: BOARD[ft].name, reward: FRONT_PAY_BASE + FRONT_PAY_STEP * d, turns: 0, frontAt: ft, ...(jin ? { jin: true } : { front: true }),
        text: jin ? `金兵在${BOARD[ft].name}一带打仗，从${t.name}征了粮草军械，雇人押去前线。是「金纲」：送到了金国 +1、宋廷 -1，那处战场金战功 +${FRONT_SUPPLY_PTS}；劫纲、护纲、误期动的都是金国声望。` : `${BOARD[ft].name}一带正在打仗，${t.name}凑了一批粮饷军器送去前线。送到了宋廷 +1、商帮 +1、金国 -1，那处战场宋战功 +${FRONT_SUPPLY_PTS}。`,
      });
    }
  }
  if (t.kind === 'inn' || SHANG_PORTS.includes(t.name)) {
    const towns = BOARD.map((b, i) => i).filter((i) => BOARD[i].kind === 'town' && fwd(at, i) >= DYN_MIN && fwd(at, i) <= DYN_MAX);
    if (towns.length) {
      const to = towns[Math.floor(rand() * towns.length)], d = fwd(at, to);
      out.push({
        name: '商帮货纲', from: t.name, to: BOARD[to].name, reward: SHANG_PAY_BASE + SHANG_PAY_STEP * d, turns: 0, shang: true,
        text: '兵荒马乱，客商不敢自己上路，商帮凑了一批货雇人押送。谁都能接，不看宋廷、金国的声望，也能穿过打仗的地方；送到了商帮 +1，被劫或误期商帮 -1。',
      });
    }
  }
  return out;
}

/** 官府差拨的纲（负责人 2026-12-23）：从脚下送到往前 DYN_MIN–DYN_MAX 格里随便一处州县；满江红里在金区派的是金纲 */
export function conscriptMission(s: GameState, at: number, rand: () => number): Mission | null {
  const towns = BOARD.map((b, i) => i).filter((i) => BOARD[i].kind === 'town' && fwd(at, i) >= DYN_MIN && fwd(at, i) <= DYN_MAX);
  if (!towns.length) return null;
  const to = towns[Math.floor(rand() * towns.length)], d = fwd(at, to), jin = inJk(s) && lotZone(s, at) === 'jin';
  return {
    name: jin ? '金营差纲' : '官差纲', from: BOARD[at].kind === 'town' ? BOARD[at].name : '半路', to: BOARD[to].name, reward: CONSCRIPT_PAY_BASE + CONSCRIPT_PAY_STEP * d, turns: 0, ...(jin ? { jin: true } : {}),
    text: jin ? '金营的差人拦住你，硬派你押一批军资。' : '官府的差人拿着公文找上门来，硬派你押一批官物，通缉犯也一样拉来充数。',
  };
}
export const CONSCRIPT_PAY_BASE = 100, CONSCRIPT_PAY_STEP = 20;

export const convoyMethods = {
  /** 在接镖的地方：没押着纲、没被通缉，七成机会有人托你押运 */
  offerMission(this: Fuweng, who: number): 'go' | 'ask' {
    const p = this.s.players[who], names = this.yzMissionTiles(who), yz = p.hero === 'yangzhi';
    // 官府差拨派下来的纲：必须接，只能选加不加镖师（负责人 2026-12-23）
    if (p.conscript !== undefined) {
      const ref = p.conscript, m = missionOf(this.s, ref), cr = convoyRep(this.s, m);
      delete p.conscript;
      if (p.convoy || p.out || p.jail) return 'go';
      const options = [{ key: 'self', label: '自己押运' }];
      if (p.cash >= this.inf(GUARD_COST)) options.unshift({ key: 'guard', label: `雇镖师押运（${this.inf(GUARD_COST)} 两，比武 +${GUARD_POWER}）` });
      return this.ask({
        kind: 'mission', who, ref, title: `官府差拨：${this.mName(m)}`,
        text: `${m.text}从${m.from}送到${m.to}，限 ${missionTurns(m)} 回合，赏银 ${Math.round(this.missionPay(m) * (yz ? YZ_PAY : 1))} 两，${repName(cr, this.s)} +1。不接也得接，只能选雇不雇镖师。纲被劫走或误了期限，罚 ${this.inf(MISSION_FINE)} 两、${repName(cr, this.s)} -1。`,
        options,
      });
    }
    // 同一地有几趟纲能接时随机挑一趟（负责人 2026-12-19：杨志路过接纲的地方也能接，次次有人托）
    const refs = MISSIONS.map((m, k) => k).filter((k) => names.includes(MISSIONS[k].from) && missionOpen(MISSIONS[k], this.s.round, this.s));
    // 满江红临时拼的纲（负责人 2026-12-23）：前线军需、商帮纲
    // 前线军需杨志也是路过就能接；商帮货纲谁都要停下才接（负责人 2026-12-23）
    const tiles = yz ? [...new Set([...this.passPath, p.pos])] : [p.pos];
    const dyn = p.convoy || !this.open('convoy') ? [] : tiles.flatMap((i) => dynMissionsAt(this.s, i, () => this.rand()).filter((m) => !m.shang || i === p.pos));
    const pick = Math.floor(this.rand() * (refs.length + dyn.length));
    // 负责人 2026-12-06：李逵不押运，只劫纲
    if (!this.open('convoy') || refs.length + dyn.length === 0 || p.convoy || p.hero === 'likui') return 'go';
    const isDyn = pick >= refs.length;
    if (this.rand() >= (yz ? YZ_MISSION_P : isDyn ? DYN_OFFER_P : 0.5)) return 'go';
    const m = isDyn ? dyn[pick - refs.length] : MISSIONS[refs[pick]];
    // 被通缉的不托付（负责人 2026-12-12：满江红里宋纲看宋廷的通缉，金纲看金兵的通缉）；商帮纲谁都能接
    if (!m.shang && this.sideCharge(who, convoyRep(this.s, m) === 'jin' ? 'jin' : 'song').stars) return 'go';
    // 金纲要金国声望不为负才肯托付（负责人 2026-12-12）
    if (convoyRep(this.s, m) === 'jin' && p.rep.jin < 0) return 'go';
    const ref = isDyn ? this.addDyn(m) : refs[pick];
    const cr = convoyRep(this.s, m), gain = m.shang ? '商帮 +1' : cr === 'jin' ? '金国 +1、宋廷 -1' : `官府 +1、商帮 +1${m.frontAt !== undefined ? '、金国 -1' : ''}`;
    const options = [{ key: 'self', label: '自己押运' }, { key: 'no', label: '不接' }];
    if (p.cash >= this.inf(GUARD_COST)) options.unshift({ key: 'guard', label: `雇镖师押运（${this.inf(GUARD_COST)} 两，比武 +${GUARD_POWER}）` });
    return this.ask({
      kind: 'mission', who, ref, title: `押运${this.mName(m)}`,
      text: `${m.text}从${m.from}送到${m.to}${m.via ? `（要先取道${m.via}）` : ''}，限 ${missionTurns(m)} 回合，赏银 ${Math.round(this.missionPay(m) * (yz ? YZ_PAY : 1))} 两${yz ? '（押纲是本职，只给七成半）' : ''}${m.yin && this.open('salt') ? `、盐引 ${m.yin} 张` : ''}，${gain}${m.frontAt !== undefined ? `，那处战场${m.jin ? '金' : '宋'}战功 +${FRONT_SUPPLY_PTS}` : ''}。路上别家可能劫纲；纲被劫走或误了期限，都罚 ${this.inf(MISSION_FINE)} 两、${repName(cr, this.s)} -1。`,
      options,
    });
  },

  /** 临时拼的纲存进 s.dyn，占一个没人用的空位（押着的、正在问的、排队要问的都算在用） */
  addDyn(this: Fuweng, m: Mission): number {
    const s = this.s, used = new Set<number>();
    s.players.forEach((p) => {
      if (p.convoy) used.add(p.convoy.m);
      if (p.conscript !== undefined) used.add(p.conscript);
    });
    for (const pr of [s.prompt, ...(s.queue ?? [])]) if (pr && pr.kind === 'mission' && pr.ref !== undefined) used.add(pr.ref);
    const dyn = (s.dyn ??= []);
    let k = dyn.findIndex((_, i) => !used.has(DYN_BASE + i));
    if (k < 0) k = dyn.length;
    dyn[k] = m;
    return DYN_BASE + k;
  },

  takeMission(this: Fuweng, who: number, ref: number, guard: boolean): void {
    const p = this.s.players[who], m = missionOf(this.s, ref);
    if (guard && p.cash >= this.inf(GUARD_COST)) this.cash(who, -this.inf(GUARD_COST));
    else guard = false;
    p.convoy = { m: ref, left: missionTurns(m) + 1, via: false, guard };
    if (m.jin) this.markJinAid(who, `接下了${m.name}`);
    this.log(`${p.name}接下${this.mName(m)}${guard ? `，花 ${this.inf(GUARD_COST)} 两雇了镖师` : ''}，限 ${missionTurns(m)} 回合送到${m.to}。`, who);
  },

  /** 押运还剩几回合（显示用） */
  convoyLeft(this: Fuweng, who: number): number {
    const c = this.s.players[who].convoy;
    return c ? Math.min(c.left, missionTurns(missionOf(this.s, c.m))) : 0;
  },

  /** 押运的走到一格：过了生辰纲的黄泥冈（七星聚义可能来劫）、到了地方就交差 */
  convoyStep(this: Fuweng, who: number, flush: () => void): void {
    const p = this.s.players[who], c = p.convoy!, m = missionOf(this.s, c.m), name = BOARD[p.pos].name;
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
  },

  npcRob(this: Fuweng, who: number): void {
    const p = this.s.players[who], c = p.convoy!, m = missionOf(this.s, c.m);
    // 负责人 2026-12-23：杨志当回合第一颗骰子大于 3，识破蒙汗药，七星劫不成
    const d0 = this.s.dice?.[0] ?? 0;
    if (p.hero === 'yangzhi' && this.s.turn === who && d0 > YZ_SPOT_DIE) {
      this.event(who, '识破蒙汗药', `晁盖、吴用七条好汉扮作贩枣客人，在${m.via}上拿蒙汗药酒等着。杨志第一颗骰子 ${d0}，一眼看破酒里有药，喝令军汉不许喝，${this.mName(m)}保住了。`);
      return;
    }
    const parts: string[] = [];
    if (HERO_POWER[p.hero]) parts.push(`本事 +${HERO_POWER[p.hero]}`);
    if (c.guard) parts.push(`镖师 +${GUARD_POWER}`);
    if (p.rep.gov >= 2) parts.push('官府派兵接应 +1');
    if (p.drunk) {
      parts.push(`醉意 +${p.drunk.n}`);
      p.drunk = undefined;
    }
    if (p.fist) {
      parts.push(`好汉助拳 +${p.fist}`);
      p.fist = undefined;
    }
    if (p.fury) {
      parts.push('斧劲 +1');
      p.fury = undefined;
    }
    const d = parts.reduce((t, x) => t + Number(x.split('+').pop()), 0);
    this.shots.clear();
    const x = this.die(), y = this.sureShot(who, this.die());
    this.beats.push({
      t: 'fight', who, title: `七星聚义 · 劫${this.mName(m)}`, atkWin: x + NPC_ROB_POWER > y + d,
      atk: { ids: [], npc: '晁盖等七星', label: '劫纲', roll: x, power: NPC_ROB_POWER, parts: [`七条好汉 +${NPC_ROB_POWER}`] },
      def: { ids: [who], label: '押运', roll: y, power: d, parts, ...this.shotOf(who) },
    });
    this.event(who, '七星聚义', `晁盖、吴用七条好汉扮作贩枣客人，在${m.via}上拿蒙汗药酒等着${p.name}的${this.mName(m)}。比武：好汉们掷 ${x}，七条好汉 +${NPC_ROB_POWER}，共 ${x + NPC_ROB_POWER}；${p.name}掷 ${y}${parts.map((t) => `，${t}`).join('')}，共 ${y + d}。`);
    if (x + NPC_ROB_POWER > y + d) {
      p.convoy = null;
      const fine = this.convoyFine(c);
      this.log(`${this.mName(m)}被劫走了！${p.name}失陷官物，和误期一样罚银 ${fine} 两。`, who);
      this.charge(who, fine, null);
      this.repFx(who, 'gov', -1);
      this.yzLost(who, 'gov');
    } else this.log(`${p.name}识破了蒙汗药，${this.mName(m)}保住了。`, who);
  },

  deliver(this: Fuweng, who: number): void {
    const p = this.s.players[who], c = p.convoy!, m = missionOf(this.s, c.m);
    p.convoy = null;
    const yz = p.hero === 'yangzhi', govMul = p.rep.gov >= REP_TOP ? (yz ? YZ_GOV_BONUS : 1.5) : 1;
    const reward = Math.round(this.missionPay(m) * govMul * (yz ? YZ_PAY : 1));
    this.event(who, `${this.mName(m)}送到`, `${p.name}把${this.mName(m)}平安送到${m.to}，领赏银 ${reward} 两${p.rep.gov >= REP_TOP ? (yz ? '（朝中有人，多给两成）' : '（朝中有人，多给五成）') : ''}${p.hero === 'yangzhi' ? '（押纲是本职，只给七成半）' : ''}${m.yin && this.open('salt') ? `，另给盐引 ${m.yin} 张` : ''}。`);
    this.cash(who, reward);
    if (m.yin && this.open('salt')) p.yin = Math.min(this.yinMax(who), p.yin + m.yin);
    // 商帮纲：只动商帮声望（负责人 2026-12-23）
    if (m.shang) {
      this.repFx(who, 'shang', 1);
      return;
    }
    // 前线军需送到那处战场：战功都记在那里；那处已经打完就平分给各处（负责人 2026-12-23）
    const front = m.frontAt !== undefined ? this.s.fronts?.find((f) => f.tiles.includes(m.frontAt!)) : undefined;
    if (inJk(this.s) && m.jin) {
      // 靖康以后金纲（岁币纲、北运金帛）是给金人的（§15.43）：金国 +1、宋廷 -1
      this.repFx(who, 'jin', 1);
      this.repFx(who, 'gov', -1);
      // 负责人 2026-12-13：金纲送到也记金战功
      if (this.s.fronts?.length) this.log(`${p.name}送到的${this.mName(m)}充了金营军资，${this.heroWar('jin', m.frontAt !== undefined ? FRONT_SUPPLY_PTS : JIN_CONVOY_PTS, who, front)}。`);
      return;
    }
    this.repFx(who, 'gov', 1);
    this.repFx(who, 'shang', 1); // 纲里也有商货，送到了商帮也认
    if (m.front) {
      // 前线军饷送到：金国 -1，最急的战区宋军多撑 2 个月（§15.43）
      this.repFx(who, 'jin', -1);
      if (this.s.fronts?.length) this.log(`${p.name}送到的军饷到了前线宋军手里，${this.heroWar('song', FRONT_SUPPLY_PTS, who, front)}。`);
    }
  },
};

/** 接镖、劫纲、帮哪边、调兵护纲 */
export const convoyPrompts: PromptRules = {
  mission: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      if (key !== 'no') this.takeMission(mover, pr.ref!, key === 'guard');
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      if (key === 'no') return 0;
      const m = missionOf(this.s, pr.ref!);
      const odds = 1 - (m.via ? 0.25 : 0.1);
      const v = odds * (this.missionPay(m) * (p.hero === 'yangzhi' ? YZ_PAY : 1) + (m.yin ?? 0) * this.saltPrice + 35) - (1 - odds) * (this.inf(MISSION_FINE) + 60) - 80;
      return key === 'guard' ? v + 60 - this.inf(GUARD_COST) * (p.cash < 400 ? 2 : 1) : v;
    },
  },
  convoy: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s;
      if (key === 'rob') {
        s.fight = { kind: 'convoy', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, ranged: pr.ranged };
        this.queueJoin();
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      if (key === 'no') return 0;
      const m = missionOf(this.s, P[pr.other!].convoy!.m);
      const w = this.fightOdds({ kind: 'convoy', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0, ranged: pr.ranged });
      return w * this.missionPay(m) * (LOOT_SHARE + LEADER_SHARE) - (1 - w) * this.inf(ROB_FINE) + this.repValue(who, convoyRep(this.s, m), -1) + (w > 0.4 ? this.repValue(who, 'lulin', leaderLulin(m.reward)) : 0) - (1 - w) * 0.3 * 120;
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key !== 'no') return { who: pr.other! };
      return null;
    },
  },
  join: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s;
      // 负责人 2026-12-11：同时站边，选了先不亮出来，开打时一起揭晓（后问的人看不到前面的人站哪边）
      const f = s.fight;
      if (f && key === 'atk') (f.joinAtks ??= []).push(who);
      else if (f && key === 'def') (f.joinDefs ??= []).push(who);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s, P = s.players;
      if (key === 'no') return 0;
      const f = s.fight!, m = missionOf(this.s, P[f.def].convoy!.m);
      const lean = JOIN_LEAN[p.hero] ?? 0;
      if (key === 'atk') {
        const w = this.fightOdds({ ...f, atks: [...f.atks, who] });
        return (w * this.missionPay(m) * LOOT_SHARE) / (f.atks.length + 2) - (1 - w) * (this.inf(ROB_FINE) - this.repValue(who, convoyRep(s, m), -1)) + w * this.repValue(who, 'lulin', 1) + lean;
      }
      const w = 1 - this.fightOdds({ ...f, defs: [...f.defs, who] });
      return w * ((this.inf(HELP_FEE) + this.inf(HELP_BONUS)) / 2 + (this.repValue(who, convoyRep(s, m), 1) + this.repValue(who, 'shang', 1)) / 2) - lean;
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'atk') return { who: this.s.fight!.def };
      if (key !== 'no') return { who: this.s.fight!.def, help: true };
      return null;
    },
  },
  troops: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key === 'troops' && s.fight) {
        s.fight.troops = true;
        const f = convoyRep(s, missionOf(this.s, P[who].convoy!.m));
        this.log(`${P[who].name}托${f === 'jin' ? '金营派兵' : '官府调兵'}接应押运。`, who);
        this.repFx(who, f, -TROOP_COST);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      if (key !== 'troops') return 0;
      const f = s.fight!, m = missionOf(this.s, p.convoy!.m);
      const dw = this.fightOdds(f) - this.fightOdds({ ...f, troops: true });
      return dw * (this.missionPay(m) + this.inf(MISSION_FINE) + 70) + this.repValue(who, convoyRep(s, m), -TROOP_COST);
    },
  },
};
