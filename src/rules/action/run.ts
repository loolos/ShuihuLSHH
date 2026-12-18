/**
 * 江湖快打·多关闯荡（docs/design/15.44.md「多关闯荡」；负责人 2026-12-18）：
 * 选一位好汉连打几关，过一关从三样强化里挑一样；体力、药带到下一关（先回一些）。
 */
import type { ActionRules } from './engine.ts';

/** 强化：伤害、最大体力、药包回复的倍数，冷却少几拍，吃药多回几成，平时回复的倍数（叠在每关自己的规则上） */
export interface RunBoost {
  heroDamage: number;
  heroHp: number;
  cdCut: number;
  dropHeal: number;
  potionHealAdd: number;
  regenMul: number;
}

export interface Upgrade {
  id: string;
  name: string;
  note: string;
  /** 在当前强化上叠这一样 */
  apply: (b: RunBoost, run: RunState) => void;
}

export interface RunState {
  /** 这一趟要打的关（包里的关卡号），第一关是起点 */
  stages: string[];
  /** 正在打第几关（0 起） */
  index: number;
  /** 选的好汉（职业号） */
  hero: number;
  boost: RunBoost;
  /** 已经挑过的强化（按顺序） */
  picked: string[];
  /** 带到下一关的体力比例、药 */
  hp: number;
  potions: number;
}

/** 过关后先回这么多最大体力再进下一关 */
export const RUN_REST_HEAL = 0.3;

export const BASE_BOOST: RunBoost = { heroDamage: 1, heroHp: 1, cdCut: 0, dropHeal: 1, potionHealAdd: 0, regenMul: 1 };

export const UPGRADES: Upgrade[] = [
  { id: 'hp', name: '筋骨强健', note: '最大体力 +20%', apply: (b) => void (b.heroHp += 0.2) },
  { id: 'dmg', name: '拳脚精进', note: '出手伤害 +15%', apply: (b) => void (b.heroDamage += 0.15) },
  { id: 'potions', name: '多带金疮药', note: '药 +2', apply: (_, r) => void (r.potions += 2) },
  { id: 'potion-heal', name: '上好金疮药', note: '吃一次药多回一成体力', apply: (b) => void (b.potionHealAdd += 0.1) },
  { id: 'cd', name: '招式纯熟', note: '技能冷却少 1 拍', apply: (b) => void (b.cdCut += 1) },
  { id: 'regen', name: '内息绵长', note: '平时回体力、回气快一倍', apply: (b) => void (b.regenMul *= 2) },
  { id: 'drop', name: '江湖郎中', note: '地上的药包多回一半', apply: (b) => void (b.dropHeal += 0.5) },
  { id: 'rest', name: '歇一歇脚', note: '体力回满', apply: (_, r) => void (r.hp = 1) },
];

export function newRun(stages: string[], hero: number, potions: number): RunState {
  return { stages, index: 0, hero, boost: { ...BASE_BOOST }, picked: [], hp: 1, potions };
}

/** 随机挑三样给玩家选（不重复；「歇一歇脚」只在体力不满七成时出现，「招式纯熟」最多两次） */
export function offerUpgrades(run: RunState, rand: () => number, n = 3): Upgrade[] {
  const pool = UPGRADES.filter((u) => (u.id !== 'rest' || run.hp < 0.7) && (u.id !== 'cd' || run.picked.filter((x) => x === 'cd').length < 2));
  const out: Upgrade[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return out;
}

/** 打完一关：记下剩的体力、药，回一些体力，叠上挑的强化，进下一关 */
export function advanceRun(run: RunState, left: { hp: number; potions: number }, pick: Upgrade | null): RunState {
  const next: RunState = { ...run, boost: { ...run.boost }, picked: [...run.picked], index: run.index + 1, hp: Math.min(1, left.hp + RUN_REST_HEAL), potions: left.potions };
  if (pick) {
    pick.apply(next.boost, next);
    next.picked.push(pick.id);
  }
  return next;
}

/** 这一关的规则：关卡自己的 action 再叠上强化和带过来的体力、药 */
export function runRules(run: RunState, stage: ActionRules): Partial<ActionRules> {
  const b = run.boost;
  return {
    heroDamage: b.heroDamage, heroHp: b.heroHp, cdCut: b.cdCut, dropHeal: b.dropHeal,
    potionHeal: stage.potionHeal + b.potionHealAdd,
    hpRegen: stage.hpRegen * b.regenMul, mpRegen: stage.mpRegen * b.regenMul,
    startHp: run.hp, potions: run.potions,
  };
}
