// 分级范围技按级衰减【新】（负责人 2026-11-28，docs/game-design.md §6.5.4）：
// 范围随等级成倍扩大的技能，到满 20 格的那一级起衰减：上一级（不到 20 格）的格子打 100%，这一级多出来的 ×0.9，再下一级多出来的 ×0.81，依此类推。
import type { ClassDef, SkillDef } from './data.ts';
import type { Board } from './board.ts';
import { areaCells, skillBaseName } from './skills.ts';

export { TIER_FALLOFF } from './skills.ts';
/** 这一级范围达到几格才衰减（负责人 2026-11-28：如星羅棋布只有 LV4 的 25 格衰减，LV3 的 13 格不变） */
export const TIER_FALLOFF_MIN_CELLS = 20;
const openBoard = { inBounds: () => true } as unknown as Board;
/** 在空地上的范围格数 */
const areaSize = (s: SkillDef) => areaCells(openBoard, { x: 0, y: 0 }, s, s.rangeMax === 0 ? { x: 0, y: 0 } : { x: 0, y: Math.max(1, s.rangeMin) }).length;

/** 职业名 → 按级衰减的技能（去掉 LVn 的名字）；整招最高一级不到 20 格的不列（负责人 2026-11-28：阮小二、陳達、朱武、鸳鸯脚、插翅飞涧）。萬夫莫敵（按行）、母大虫旋刀（按层）另有衰减，不在这里 */
export const TIER_FALLOFF_SKILLS: Record<string, string[]> = {
  王進: ['氣蓋山河'],
  公孫勝: ['五雷咒'],
  史進: ['狂龍出海'],
  吳用: ['星羅棋布'],
  楊春: ['靈蛇出洞'],
  阮小五: ['翻江倒海'],
  李俊: ['天罗地网'],
  武松: ['横江断浪'],
  秦明: ['霹雳火'],
  孙立: ['病尉迟枪'],
};

/** 只留决定范围形状的字段 */
export type TierArea = Pick<SkillDef, 'type' | 'area' | 'areaPattern' | 'pierce' | 'targetShape' | 'areaOrigin'>;
const shapeOf = (s: SkillDef): TierArea => ({ type: s.type, area: s.area, areaPattern: s.areaPattern, pierce: s.pierce, targetShape: s.targetShape, areaOrigin: s.areaOrigin });

/**
 * 给好汉（isHero）表里的技能各级挂上低级的范围（SkillDef.tierAreas，从 1 级起），falloffSkill 按它算衰减。
 * 敌方同名职业（如 46 公孫勝）和借了这些技能的别的职业不衰减：挂上的 tierAreas 一律去掉。
 */
export function withTierFalloff(classes: ClassDef[], isHero: (c: ClassDef) => boolean): ClassDef[] {
  return classes.map((c) => {
    if (!c) return c;
    const names = isHero(c) ? TIER_FALLOFF_SKILLS[c.name] : undefined;
    if (!names) return c.skills.some((s) => s.tierAreas) ? { ...c, skills: c.skills.map(({ tierAreas: _t, ...s }) => s) } : c;
    const tiers = (n: string) => c.skills.slice(1).filter((s) => skillBaseName(s.name) === n).sort((a, b) => a.learnLevel - b.learnLevel);
    const lower = new Map<SkillDef, TierArea[]>();
    for (const n of names) {
      const all = tiers(n);
      // 最后一个不到 20 格的那一级（没有就是 1 级）打 100%，之后每级多出来的格子 ×0.9
      const sizes = all.map(areaSize);
      all.forEach((s, i) => {
        if (i === 0 || sizes[i] < TIER_FALLOFF_MIN_CELLS) return;
        let small = i - 1;
        while (small > 0 && sizes[small] >= TIER_FALLOFF_MIN_CELLS) small--;
        lower.set(s, all.slice(small, i).map(shapeOf));
      });
    }
    return { ...c, skills: c.skills.map(({ tierAreas: _t, ...s }, i) => (lower.has(c.skills[i]) ? { ...s, tierAreas: lower.get(c.skills[i]) } : s)) };
  });
}
