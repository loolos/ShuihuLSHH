// 水浒大富翁里的宋代玩法【新：负责人 2026-12-04】：押运纲运（护送 / 劫纲两派）、节令日历、悬赏拿人、盐引。
// 只放数据和小工具；规则在 src/rules/fuweng.ts，设计见 docs/design/15.42.md。

// ---------------------------------------------------------------- 押运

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
  text: string;
}

/** 超大纲花石纲第几轮起有（第四年正月） */
export const HUASHI_ROUND = 37;

export const MISSIONS: Mission[] = [
  {
    name: '花石纲', from: '无为军', to: '东京', reward: 800, turns: 2, fromRound: HUASHI_ROUND,
    text: '朱勔在苏杭设应奉局，搜罗太湖石、奇花异木，用纲船运往东京给官家修艮岳；这几年越运越多，是天下第一等的大纲。',
  },
  {
    name: '茶纲', from: '江州', to: '大名府', reward: 250, turns: 2,
    text: '江南的茶凭茶引运往河北，宋朝拿茶和边地换战马（茶马互市）。',
  },
  {
    name: '生辰纲', from: '大名府', to: '东京', via: '黄泥冈', reward: 500, turns: 5,
    text: '梁中书给岳父蔡太师贺寿的十万贯金珠宝贝，要取道黄泥冈送到东京。',
  },
  {
    name: '军饷', from: '东京', to: '沧州', reward: 200, yin: 2, turns: 4,
    text: '「入中」：替朝廷把粮草运到边地，除了脚钱，还拿盐引抵价。',
  },
];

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
export const BIG_CONVOY = 400, HUGE_CONVOY = 700;
export const leaderLulin = (reward: number) => (reward >= HUGE_CONVOY ? 4 : reward >= BIG_CONVOY ? 3 : 2);
/** 劫纲输了这么多点以上，主犯当场被拿住送牢城营（负责人 2026-12-06） */
export const ROB_JAIL_DIFF = 3;
/** 劫纲失手，每个劫匪赔给押运的 */
export const ROB_FINE = 80;
/** 帮着护送赢了，押运的谢每位帮手 */
export const HELP_FEE = 50;
/** 黄泥冈上七星聚义劫生辰纲的机会和力气 */
export const NPC_ROB_P = 0.5;
export const NPC_ROB_POWER = 3;

/** 比武的本事（加在一颗骰子上） */
export const HERO_POWER: Record<string, number> = {
  wusong: 1, luzhishen: 2, linchong: 2, wuyong: 0, shiqian: 0, daizong: 1, songjiang: 0, chaijin: 0, huarong: 1, likui: 2,
};
/** 掷一颗骰子比武：进攻方 a 点本事、防守方 d 点本事，平手算防守方赢；返回进攻方赢的机会 */
/** 花荣百发百中（负责人 2026-12-06）：比武时自己掷出 SURE_SHOT_MAX 以下可以重掷一次 */
export const SURE_SHOT_MAX = 2;
/** 一颗骰子各点的机会（重掷一次掷出 SURE_SHOT_MAX 以下的） */
export function dieOdds(reroll = false): number[] {
  return [1, 2, 3, 4, 5, 6].map((v) => (reroll ? (v <= SURE_SHOT_MAX ? SURE_SHOT_MAX / 36 : (6 + SURE_SHOT_MAX) / 36) : 1 / 6));
}
export function winChance(a: number, d: number, aReroll = false, dReroll = false): number {
  const pa = dieOdds(aReroll), pd = dieOdds(dReroll);
  let w = 0;
  for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) if (x + a > y + d) w += pa[x - 1] * pd[y - 1];
  return w;
}

// ---------------------------------------------------------------- 悬赏

/** 每颗通缉星的赏银 */
export const BOUNTY_PER_STAR = 80;
/** 悬赏、举报赏按星数的倍数（负责人 2026-12-06：随星数非线性涨）：1–5 星 */
export const BOUNTY_STAR_K = [0, 1, 2.5, 4.5, 7, 10];
/** 被通缉的停在别人州县上，每颗星被官差认出来押进牢城营的机会（原 12%，负责人 2026-12-05 嫌坐牢太多） */
export const ARREST_P = 0.06;
/** 官差在谁的州县上拿住人，地主每颗星领的举报赏（官府出钱；负责人 2026-12-05） */
export const REPORT_REWARD = 50;
/** 拿人失手赔给对方的汤药钱 */
export const BOUNTY_FAIL = 60;

// ---------------------------------------------------------------- 盐引

export const SALT_START = 100;
export const SALT_MIN = 50, SALT_MAX = 200;
/** 每家最多攥着几张盐引 */
export const YIN_MAX = 6;
/** 在盐场兑出的利（盐引行价上加） */
export const SALT_PROFIT = 40;
/** 六月「盐池晒成」每张盐引分得行价的比例（负责人 2026-12-06：手持盐引每年特定时期按行价百分比分成） */
export const YIN_DIVIDEND = 0.15;
/** 商帮 +2 以上兑盐引每张再多给的 */
export const SHANG_SALT_BONUS = 20;
/** 商帮 +2 以上停在自己的酒店多收的 */
export const SHANG_INN_BONUS = 50;
/** 商帮作保强买：要商帮几点、用掉几点；价钱是地价的几倍（另加建筑花费） */
export const TAKEOVER_REP = 4;
export const TAKEOVER_RATE = 1.5;
/** 商埠：买下这几处在当地入了行，商帮 +1（负责人 2026-12-05 要地格也能影响商帮） */
export const SHANG_PORTS = ['东京', '大名府', '江州', '快活林'];
/** 京城榷货务卖盐引，大名府、江州有交引铺倒卖（负责人 2026-12-05 嫌盐引少见，多开两处）；盐场兑盐 */
export const SALT_BUY_AT = ['东京', '大名府', '江州'];
export const SALT_SELL_AT = ['沧州', '无为军'];
/** 贩私盐（负责人 2026-12-06：停在这格的人可以一起卖或者举报，影响盐引行价）：一起卖，私盐冲了行市，行价跌多少；举报，私盐船被查，行价涨多少 */
export const SMUGGLE_SALT_DROP = 20;
export const SALT_SELL_NOTE: Record<string, string> = { 沧州: '长芦盐场', 无为军: '淮南盐场' };
export const SALT_BUY_NOTE: Record<string, string> = { 东京: '榷货务', 大名府: '交引铺', 江州: '交引铺' };

// ---------------------------------------------------------------- 节令

export type FestivalId = 'yuanxiao' | 'qingming' | 'duanwu' | 'zhongqiu' | 'chongyang' | 'qiushui' | 'nianguan' | 'yanli';

export interface Festival {
  id: FestivalId;
  month: number;
  name: string;
  /** 这个月的规则 */
  rule: string;
  text: string;
}

export const FESTIVALS: Festival[] = [
  { id: 'yuanxiao', month: 1, name: '元宵', rule: '酒店过路银翻倍，官差不拿人', text: '东京张灯五夜，金吾不禁，满城看灯的人挤得水泄不通。' },
  { id: 'qingming', month: 3, name: '清明', rule: '买地九折', text: '汴河两岸清明上河，四方客商云集，地价也好商量。' },
  { id: 'duanwu', month: 5, name: '端午', rule: '停在水边（梁山泊、石碣村、江州、浔阳楼）得 100 两', text: '金明池上龙舟争标，水边人家都赶来看热闹。' },
  { id: 'yanli', month: 6, name: '盐池晒成', rule: `月初手里每张盐引分得行价的 ${YIN_DIVIDEND * 100}%`, text: '解州盐池夏天南风一起，池盐晒成，盐引正吃香，持引的客商都分到利钱。' },
  { id: 'zhongqiu', month: 8, name: '中秋', rule: '经过梁山泊多领 100 两', text: '八月十五赏月，梁山泊上大秤分金。' },
  { id: 'chongyang', month: 9, name: '重阳', rule: '山寨过路银翻倍', text: '九九登高，山寨上的喽啰都守在路口。' },
  { id: 'qiushui', month: 10, name: '秋税', rule: '官府课税翻倍', text: '宋朝一年收夏、秋两税，十月秋税催得正紧。' },
  { id: 'nianguan', month: 12, name: '年关', rule: '月初每处地产收 20 两年租', text: '腊月年关，各处佃户、店家送来一年的租子。' },
];
export const WATER_TILES = new Set(['梁山泊', '石碣村', '江州', '浔阳楼']);

const MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
/** 宣和元年（1119）起；年号依次往下排 */
const ERAS: [string, number][] = [['宣和', 7], ['靖康', 2], ['建炎', 4], ['绍兴', 32]];
const NUM = ['', '元', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const yearName = (n: number) => (n <= 10 ? NUM[n] : n < 20 ? `十${NUM[n - 10]}` : `${NUM[Math.floor(n / 10)]}十${n % 10 ? NUM[n % 10] : ''}`).replace(/^元(?=十)/, '');

/** 第几轮是几月（1–12） */
export const monthOf = (round: number) => ((Math.max(1, round) - 1) % 12) + 1;
export const festivalOf = (round: number): Festival | undefined => FESTIVALS.find((f) => f.month === monthOf(round));

/** 第几轮的年月，如「宣和元年 正月」 */
export function dateOf(round: number): string {
  let y = Math.floor((Math.max(1, round) - 1) / 12);
  for (const [era, len] of ERAS) {
    if (y < len) return `${era}${yearName(y + 1)}年 ${MONTHS[monthOf(round) - 1]}`;
    y -= len;
  }
  return `绍兴${yearName(32)}年 ${MONTHS[monthOf(round) - 1]}`;
}

/** 「不限轮数」打到靖康之变：靖康二年正月（宣和元年正月起第 97 轮）金兵破东京，按身家定胜负 */
export const JINGKANG_ROUND = 96;
