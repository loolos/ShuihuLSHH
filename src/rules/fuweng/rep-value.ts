// 水浒大富翁（§15.42）：电脑给声望定价的「台阶表」（负责人 2026-12-23：每个好汉、每一级声望值的钱不一样）
// 一级声望的价 = 底价（能花掉的那部分）+ 到了这一级解锁的好处 × 剩下的时间，再乘好汉系数。
// 官府掉到负数是通缉，代价单独算（通缉星数越多越贵）。
import { type Faction, REP_MAX, REP_MIN, REP_TOP } from './factions.ts';
import type { HeroId } from './heroes.ts';
import type { GameState as State } from './types.ts';
import { JK_START, lastRound } from './zones.ts';

/** 每一点声望的底价（两）：能花掉换东西的那部分（结交、封官、宋江义气、商帮折扣以外的杂用） */
export const REP_BASE = 30;
/** 到了这一级解锁的好处（两，按还剩一整段 48 轮算） */
export const REP_STEPS: Record<Faction, Record<number, number>> = {
  // 官府 2：免课税、官兵接应、抚恤；3：北伐、封官（满江红）；4：陷害对手
  gov: { 1: 40, 2: 220, 3: 80, 4: 120 },
  // 绿林 1：山寨不抢；2：劫牢、救人、献地保产；3：劫寨；4：好汉投奔
  lulin: { 1: 60, 2: 200, 3: 100, 4: 80 },
  // 商帮 -1：-2 买地贵一成；2：买地九五折；4：九折、盖楼九折
  shang: { [-1]: 160, 2: 160, 4: 180 },
  // 金国（满江红）1：掳掠、帮盖楼；2：金区不抓、献地保产；3：封官、引金兵
  jin: { 1: 60, 2: 220, 3: 100 },
};
/** 好汉系数：自己的本事要靠哪种声望，那种声望就更值钱 */
export const HERO_REP_W: Partial<Record<HeroId, Partial<Record<Faction, number>>>> = {
  songjiang: { lulin: 0.5, gov: 0.5, shang: 0.5, jin: 0.5 }, // 义气能换声望
  likui: { lulin: 1.3 }, // 劫法场
  luzhishen: { lulin: 1.2 },
  shiqian: { lulin: 1.2, gov: 0.8 }, // 偷东西本来就掉官府
  ruan: { lulin: 1.2 },
  wusong: { lulin: 1.1 },
};

/** 满江红里声望整体打折（试打：照前 96 轮的价，宋江掉到最后） */
export const REP_JK_MUL = 0.5;

/** 剩下的时间：还剩 48 轮以上算满，越到后面越不值钱（最少两成） */
export function repTime(s: State): number {
  const left = lastRound(s) - s.round;
  return Math.max(0.2, Math.min(1, left / 48));
}

/** 声望从 from 到 to 值多少两（降就是负数）；官府负数那段不算，另算通缉 */
export function repStepValue(s: State, hero: HeroId, f: Faction, from: number, to: number): number {
  if (f === 'jin' && s.round < JK_START) return 0;
  const w = HERO_REP_W[hero]?.[f] ?? 1, t = repTime(s), steps = REP_STEPS[f];
  const lv = (l: number) => (l > REP_TOP ? REP_BASE * 0.5 : REP_BASE) + (steps[l] ?? 0) * t;
  let v = 0;
  for (let l = from + 1; l <= to; l++) v += lv(l);
  for (let l = from; l > to; l--) v -= lv(l);
  return Math.round(v * w * (s.round >= JK_START ? REP_JK_MUL : 1));
}

export function clampRep(n: number): number {
  return Math.max(REP_MIN, Math.min(REP_MAX, n));
}
