// 水浒大富翁（§15.42）：日历——一轮一个月、年号、节令；分批开放的玩法。
import { HUASHI_ROUND } from './convoy.ts';
import { YIN_DIVIDEND } from './salt.ts';
import { RUAN_WATER } from './heroes.ts';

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
  { id: 'duanwu', month: 5, name: '端午', rule: '停在水边（梁山泊、石碣村、朱贵酒店、登州、景阳冈、少华山、江州）得 100 两', text: '金明池上龙舟争标，水边人家都赶来看热闹。' },
  { id: 'yanli', month: 6, name: '盐池晒成', rule: `月初手里每张盐引分得行价的 ${YIN_DIVIDEND * 100}%`, text: '解州盐池夏天南风一起，池盐晒成，盐引正吃香，持引的客商都分到利钱。' },
  { id: 'zhongqiu', month: 8, name: '中秋', rule: '经过梁山泊多领 100 两', text: '八月十五赏月，梁山泊上大秤分金。' },
  { id: 'chongyang', month: 9, name: '重阳', rule: '山寨过路银翻倍', text: '九九登高，山寨上的喽啰都守在路口。' },
  { id: 'qiushui', month: 10, name: '秋税', rule: '官府课税翻倍', text: '宋朝一年收夏、秋两税，十月秋税催得正紧。' },
  { id: 'nianguan', month: 12, name: '年关', rule: '月初每家是负数的声望各 +1（辞旧迎新）', text: '腊月年关，辞旧迎新，旧怨旧账都往开里看。' },
];
export const WATER_TILES = new Set(RUAN_WATER);

const MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
/** 宣和元年（1119）起；年号依次往下排 */
// 1127 年五月改元建炎：那一年正月到四月还是靖康二年（dateOf 里单独处理）
const ERAS: [string, number][] = [['宣和', 7], ['靖康', 1], ['建炎', 4], ['绍兴', 32]];
const NUM = ['', '元', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const yearName = (n: number) => (n <= 10 ? NUM[n] : n < 20 ? `十${NUM[n - 10]}` : `${NUM[Math.floor(n / 10)]}十${n % 10 ? NUM[n % 10] : ''}`).replace(/^元(?=十)/, '');

/** 第几轮是几月（1–12） */
export const monthOf = (round: number) => ((Math.max(1, round) - 1) % 12) + 1;
export const festivalOf = (round: number): Festival | undefined => FESTIVALS.find((f) => f.month === monthOf(round));

/** 第几轮的年月，如「宣和元年 正月」 */
export function dateOf(round: number): string {
  let y = Math.floor((Math.max(1, round) - 1) / 12);
  if (y === 8 && monthOf(round) < 5) return `靖康二年 ${MONTHS[monthOf(round) - 1]}`;
  for (const [era, len] of ERAS) {
    if (y < len) return `${era}${yearName(y + 1)}年 ${MONTHS[monthOf(round) - 1]}`;
    y -= len;
  }
  return `绍兴${yearName(32)}年 ${MONTHS[monthOf(round) - 1]}`;
}

/** 「不限轮数」打到靖康之变：靖康二年正月（宣和元年正月起第 97 轮）金兵破东京，按身家定胜负 */
export const JINGKANG_ROUND = 96;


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
