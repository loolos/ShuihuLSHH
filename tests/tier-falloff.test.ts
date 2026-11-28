import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/rules/board.ts';
import { areaCells, falloffSkill, skillBaseName } from '../src/rules/skills.ts';
import { TIER_FALLOFF_SKILLS } from '../src/rules/tier-falloff.ts';
import { isHeroClass } from '../src/rules/data.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA } from '../tools/sim-lib.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('扩范围技按级衰减（§6.5.4）', () => {
  const d = loadPackFromDisk('mainline').data;
  const board = new Board(60, 60);
  const from = { x: 30, y: 30 };
  const factors = (s: (typeof d.classes)[number]['skills'][number]) => {
    const at = s.rangeMax === 0 ? from : { x: 30, y: 30 + Math.max(1, s.rangeMin) };
    return areaCells(board, from, s, at).map((t) => Math.round((falloffSkill(s, from, at, t).damageScale ?? 1) * 1000) / 1000);
  };

  it('表里每个技能都找得到，只有 20 格以上的那几级挂了低级范围', () => {
    for (const [name, skills] of Object.entries(TIER_FALLOFF_SKILLS))
      for (const n of skills) {
        const cls = d.classes.find((c) => c?.name === name && c.skills.some((s) => s.tierAreas && skillBaseName(s.name) === n));
        expect(cls, `${name} ${n}`).toBeDefined();
        const tiers = cls!.skills.filter((s) => skillBaseName(s.name) === n);
        expect(tiers.length, `${name} ${n}`).toBeGreaterThan(1);
        // 范围到 20 格的那几级才衰减
        for (const s of tiers) expect(!!s.tierAreas?.length, s.name).toBe(factors(s).length >= 20);
      }
  });

  it('五雷咒 LV4：LV2 的 13 格 100%、LV3 多的 12 格 90%、LV4 多的 16 格 81%', () => {
    const lv4 = d.classes[2].skills.find((s) => s.name === '五雷咒LV4')!;
    const f = factors(lv4);
    expect([1, 0.9, 0.81].map((x) => f.filter((v) => v === x).length)).toEqual([13, 12, 16]);
    for (const n of ['五雷咒LV2']) expect(factors(d.classes[2].skills.find((s) => s.name === n)!).every((v) => v === 1), n).toBe(true);
    const wy = d.classes[10].skills.filter((s) => skillBaseName(s.name) === '星羅棋布');
    expect(wy.map((s) => !!s.tierAreas)).toEqual([false, false, false, true]);
  });

  it('横江断浪 LV5（25 格）比 LV4（18 格）多的 7 格 90%；敌方同名职业、萬夫莫敵不按级衰减', () => {
    const ws = d.classes.find((c) => c?.name === '武松')!;
    const lv5 = ws.skills.find((s) => s.name.startsWith('横江断浪') && s.tierAreas)!;
    expect(factors(lv5).filter((v) => v === 0.9)).toHaveLength(7);
    expect(Math.min(...factors(lv5))).toBe(0.9);
    for (const c of d.classes) if (c && !isHeroClass(c.id) && c.id < 72) for (const s of c.skills) expect(s.tierAreas, `${c.id} ${s.name}`).toBeUndefined();
    for (const s of d.classes[0].skills) expect(s.tierAreas).toBeUndefined();
  });
});
