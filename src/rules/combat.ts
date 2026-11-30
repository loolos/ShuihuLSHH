// 战斗结算（docs/game-design.md §4、§5；原版 EXE 0x406c60）。
import type { SkillDef } from './data.ts';
import type { Rng } from './rng.ts';
import { GRUNT_CLASSES, OFFICER_CLASSES } from './growth.ts';
import { dist, facingTowards, type Unit } from './unit.ts';

/** 攻守双方朝向关系：相同 = 打背后，相反 = 打正面，其余 = 侧面 */
export function facingRelation(attackerFacing: number, defenderFacing: number): 'back' | 'side' | 'front' {
  if (attackerFacing === defenderFacing) return 'back';
  if ((attackerFacing + 2) % 4 === defenderFacing) return 'front';
  return 'side';
}

/** 潜行关的哨兵只看得见正前方（站在格子 c 的人打他算「正面」）、警戒半径以内的格子；背后和侧面摸过去不会被发现（负责人 2026-11-19）【新】 */
export function watcherSees(w: { x: number; y: number; facing: number }, c: { x: number; y: number }, r: number): boolean {
  const d = Math.abs(c.x - w.x) + Math.abs(c.y - w.y);
  return d > 0 && d <= r && facingRelation(facingTowards(c, w), w.facing) === 'front';
}

const FACING_FACTOR = { back: 2.5, side: 1.6, front: 1 } as const;
const DEFEND_HIT_FACTOR = 0.4;
/** 正的技能命中修正：命中 × (1 + 修正 / 20)【新】（负责人 2026-11-13） */
const POSITIVE_HIT_MOD_STEP = 20;
const FACING_DAMAGE_FACTOR = { back: 1.25, side: 1.1, front: 1 } as const;
/** 偷袭没发现我方的哨兵（Unit.unaware）：背后 ×3、侧面 ×2（负责人 2026-11-19，穆家庄夜遁）【新】 */
const SNEAK_DAMAGE_FACTOR = { back: 3, side: 2, front: 1 } as const;

/**
 * 命中率（%）【新】（负责人 2026-11-13）：所有修正都作用在攻方的"命中"属性上，再代入比例公式：
 * 有效命中 = 命中 × (1 + 正修正/20) 或 (命中 + 负修正)，再 × 朝向系数(背 2.5 / 侧 1.6) × 防御系数(0.4)，命中率 = 有效命中 / (有效命中 + 守方敏捷/2) × 100，最高 100。
 * 敌我同一公式、没有保底。原版是"命中 − 敏捷/2 + 修正"，我方保底 80、其它保底 30（EXE 0x406c60）。
 */
/** 计入技能命中修正后的命中属性（还没乘朝向、防御系数）：加命中的技能按倍数放大（每 +10 → 命中 +50%，+40 → ×3）；减命中的直接从命中里减 */
export function skillHitStat(att: Unit, skill: SkillDef): number {
  const m = skill.hitMod;
  return m > 0 ? att.stats.hit * (1 + m / POSITIVE_HIT_MOD_STEP) : Math.max(0, att.stats.hit + m);
}

export function effectiveHit(att: Unit, def: Unit, skill: SkillDef): number {
  let hv = skillHitStat(att, skill);
  hv *= FACING_FACTOR[facingRelation(facingTowards(att, def, att.facing), def.facing)];
  if (def.defending) hv *= DEFEND_HIT_FACTOR;
  return hv;
}

export function hitChance(att: Unit, def: Unit, skill: SkillDef): number {
  const hv = effectiveHit(att, def, skill);
  if (hv <= 0) return 0;
  return Math.min(100, Math.floor((100 * hv) / (hv + Math.max(0, def.stats.agility) / 2)));
}

/** 必杀率曲线的半值点：必杀（含技能修正）到 70 时必杀率 50%【新】（负责人 2026-11-13） */
export const CRIT_HALF = 70;

/**
 * 必杀率（%）【新】（负责人 2026-11-13）：x = 必杀 + 技能必杀修正（修正直接加减），必杀率 = x² / (x² + 70²) × 100。
 * S 形曲线：x 小时涨得慢，中段涨得快，越高越接近 100% 但永远不到；必杀属性随等级不封顶成长。
 * 原版是 (必杀 + 修正) / 2，直线，到 200 就是 100%（EXE 0x406c60）。
 */
/** 敌方名将（不是杂兵、小头目模板的敌方人物）计算必杀率时 x 打八折【新】（负责人 2026-11-13："适当调低敌方英雄的必杀率"） */
export const ENEMY_HERO_CRIT = 0.8;

export const isEnemyHero = (u: Unit): boolean => u.side === 'enemy' && u.team === undefined && !u.officer && !GRUNT_CLASSES.has(u.classId) && !OFFICER_CLASSES.has(u.classId);

/**
 * 我方、友方的好汉（不是杂兵、小头目模板的人物）【新】（负责人 2026-11-30）：借敌兵模板的远程技（远射技 volley、
 * 不写 rangedDamage 的类型 10 远程）站在我方、友方时不再按敌兵削弱：远射技不乘 damageScale、负必杀修正归 0，
 * 类型 10 按好汉的 100%→60% 距离衰减。同一个人当敌人时照旧削弱。标了 hero 的扩展包职业载入时已经去掉（heroPackSkill），这里管其余的人（穆弘）。
 */
export const isFriendlyHero = (u: Unit): boolean => (u.side === 'player' || u.side === 'ally') && u.team === undefined && !u.officer && !GRUNT_CLASSES.has(u.classId) && !OFFICER_CLASSES.has(u.classId);
export const HERO_RANGED: [number, number] = [1, 0.6];

export function critChance(att: Unit, skill: SkillDef): number {
  const mod = skill.volley && skill.critMod < 0 && isFriendlyHero(att) ? 0 : skill.critMod;
  const x = Math.max(0, att.stats.crit + mod) * (isEnemyHero(att) ? ENEMY_HERO_CRIT : 1);
  return Math.floor((100 * x * x) / (x * x + CRIT_HALF * CRIT_HALF));
}

/**
 * 伤害公式【新】（负责人 2026-11-12 选，比例公式）：设 A = 攻 + 技能威力，D = 防，
 * 普通伤害 = A² / (A + 2D)；必杀再加 (1 + 实际必杀率) × A² / (A + 3D)，之后统一乘其他系数。
 * 防御权重取 2，是为了让前 5 章的伤害与原版相近（负责人要求前期节奏不变）。
 * 原版是 A − D（必杀 2A − D），≤ 0 时改为 10–59 随机（EXE 0x406c60）。防御每级 ×1.10、攻击只有 ×1.04–1.05，
 * 后期攻防都到 255 封顶后普通攻击几乎都落到这个随机数上；比例公式在任何阶段攻防都起作用。
 */
export const DEFENSE_WEIGHT = 2;

export function ratioDamage(a: number, d: number): number {
  return a > 0 ? (a * a) / (a + DEFENSE_WEIGHT * Math.max(0, d)) : 0;
}

/**
 * 远程攻击（技能类型 10：弓箭手的普通攻击、白勝 監守自盜、富安 笑裏藏刀）按距离打折【新】（负责人 2026-11-12）：
 * 距离 1 为 50%，到最远射程线性降到 10%。原版远程与近战同一公式，不打折。
 */
export const RANGED_MAX = 0.5;
export const RANGED_MIN = 0.1;

export function rangedFactor(att: Unit, def: { x: number; y: number }, skill: SkillDef): number {
  // 敌兵远射技：固定系数，不再按距离打折（§6.6）
  const friendly = isFriendlyHero(att);
  if (skill.damageScale !== undefined && !(skill.volley && friendly)) return skill.damageScale;
  if (skill.type !== 10 && !skill.rangedDamage) return 1;
  const hi = Math.max(1, skill.rangeMax + att.stats.rangeBonus);
  const [near, far] = skill.rangedDamage ?? (friendly ? HERO_RANGED : [RANGED_MAX, RANGED_MIN]);
  if (hi <= 1) return near;
  const d = Math.min(hi, Math.max(1, dist(att, def)));
  return near - ((near - far) * (d - 1)) / (hi - 1);
}

/** 不含随机部分的伤害：返回 [普通, 必杀]（未取整），已乘远程距离系数和侧背攻击加成（守方防御时无侧背加成） */
export function baseDamage(att: Unit, def: Unit, skill: SkillDef): [number, number] {
  const power = skill.type === 8 || skill.type === 9 || skill.type === 11 ? 0 : skill.power;
  const a = att.stats.attack + power;
  const relation = facingRelation(facingTowards(att, def, att.facing), def.facing);
  // 骑兵气功技伤害减半；按施术职业限定，避免影响借用同一原版技能的好汉。
  const cavalryQigong = att.classId === 43 && skill.skillId === 226 && skill.type === 0 ? 0.5 : 1;
  const f = rangedFactor(att, def, skill) * (def.defending ? 1 : (def.unaware ? SNEAK_DAMAGE_FACTOR : FACING_DAMAGE_FACTOR)[relation]) * cavalryQigong
    * (skill.vsStunned && def.stunTurns > 0 ? skill.vsStunned : 1)
    // 连环马【新】：加成 b% 时受伤 ×100/(100+b)，和体力多 b% 一样耐打，血条不用跟着变（负责人 2026-11-28）
    * (def.chainBonus ? 100 / (100 + def.chainBonus) : 1);
  const d = Math.max(0, def.stats.defense);
  const normal = ratioDamage(a, d);
  const critical = a > 0 ? normal + (1 + critChance(att, skill) / 100) * a * a / (a + 3 * d) : 0;
  return [normal * f, critical * f];
}

export interface AttackPreview {
  hit: number;
  crit: number;
  damage: number; // 普通命中时的期望伤害（不计浮动）
  critDamage: number;
  /** 分几段结算（多段时命中、必杀每段单独判定，伤害为各段全中时的总和） */
  parts: number;
}

/** 参与结算的分段（和 rollAttack 一致：只取第一段方向的分段） */
export const attackParts = (skill: SkillDef) => (skill.hits.length ? skill.hits.filter((h) => h.dir === skill.hits[0].dir) : [{ frame: 0, percent: 100, dir: 0 }]);

export function previewAttack(att: Unit, def: Unit, skill: SkillDef): AttackPreview {
  const [n, c] = baseDamage(att, def, skill);
  const k = def.defending ? 0.7 : 1;
  return { hit: hitChance(att, def, skill), crit: critChance(att, skill), damage: Math.floor(n * k), critDamage: Math.floor(c * k), parts: attackParts(skill).length };
}

export interface HitResult {
  hit: boolean; // 至少一段命中
  crit: boolean; // 至少一段必杀
  damage: number; // 总伤害（各段之和）
  parts: number[]; // 多段伤害（落空的段为 0）
  partHit: boolean[];
  partCrit: boolean[];
  poisoned: boolean;
  stunned: boolean;
  backstab: 'back' | 'side' | 'front';
}

/**
 * 一次攻击的结算（不改动单位状态）。forceHit：反击必定命中。
 * 多段攻击【新】（负责人 2026-11-12）：先算出总伤害，按各段比例拆开，每段再单独判定命中和必杀。
 * 原版只判定一次，多段只是把同一次伤害分段显示。
 */
export function rollAttack(att: Unit, def: Unit, skill: SkillDef, rng: Rng, forceHit = false): HitResult {
  const rel = facingRelation(facingTowards(att, def, att.facing), def.facing);
  const hits = attackParts(skill);
  const total = hits.reduce((s, h) => s + h.percent, 0) || 100;
  const hitRate = hitChance(att, def, skill);
  const critRate = critChance(att, skill);
  const partHit: boolean[] = [];
  const partCrit: boolean[] = [];
  for (let i = 0; i < hits.length; i++) {
    const h = forceHit || rng.chance(hitRate);
    partHit.push(h);
    partCrit.push(h && rng.chance(critRate));
  }
  const hit = partHit.some(Boolean);
  if (!hit) return { hit, crit: false, damage: 0, parts: hits.map(() => 0), partHit, partCrit, poisoned: false, stunned: false, backstab: rel };
  const [n, c] = baseDamage(att, def, skill);
  let k = def.defending ? 0.7 : 1;
  k *= 0.9 + rng.next() * 0.2; // D-9【新】：±10% 浮动（原版无浮动）
  const split = (v: number) => {
    const ps = hits.map((h) => Math.floor((v * h.percent) / total));
    ps[ps.length - 1] += v - ps.reduce((s, p) => s + p, 0);
    return ps;
  };
  const normal = split(Math.max(0, Math.floor(n * k)));
  const critical = split(Math.max(0, Math.floor(c * k)));
  const parts = hits.map((_, i) => (!partHit[i] ? 0 : partCrit[i] ? critical[i] : normal[i]));
  const poisonRate = skill.poison + att.stats.poison;
  const stunRate = skill.stun + att.stats.stun;
  return {
    hit,
    crit: partCrit.some(Boolean),
    damage: parts.reduce((s, p) => s + p, 0),
    parts,
    partHit,
    partCrit,
    poisoned: poisonRate > 0 && rng.chance(poisonRate),
    stunned: stunRate > 0 && rng.chance(stunRate),
    backstab: rel,
  };
}

/** 防御中闪避了正交相邻的攻击：50% 反击（原版） */
export function canCounter(att: Unit, def: Unit): boolean {
  return def.defending && def.alive && dist(att, def) === 1;
}

