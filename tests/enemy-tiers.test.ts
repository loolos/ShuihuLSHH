// 扩展包职业套敌兵模板（负责人 2026-11-29）：弓手头目 = 小头目档；官兵 / 绿林 / 骑兵大头目 = 大头目档
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Board } from '../src/rules/board.ts';
import { rangedFactor } from '../src/rules/combat.ts';
import { CHIEF, OFFICER, baseStat, statAt, tierOf } from '../src/rules/growth.ts';
import { areaCells } from '../src/rules/skills.ts';
import { baseMove, type Unit } from '../src/rules/unit.ts';
import { DATA } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));
describe.skipIf(!has)('扩展包敌兵模板档', () => {
  const rt = has ? loadPackFromDisk('mainline') : null!;
  const cls = (id: string) => rt.data.classes[rt.classIds.get(id)!];

  it('弓手头目按小头目模板算，和都頭同一档', () => {
    const g = cls('gongshou'), dutou = rt.data.classes[38];
    expect(tierOf(g)).toBe('officer');
    for (const L of [10, 30, 50]) expect(statAt(g, 'hp', L)).toBe(statAt(dutou, 'hp', L)); // 生命不偏移，含头目生命倍率
    expect(baseStat(g, 'hit')).toBe(Math.round(OFFICER.hit * 1.12));
    expect(baseMove(g, 20, 'enemy')).toBe(6);
  });

  it('弓手头目普攻 1–7 远射；箭雨宽 3 长 8，按敌军远程系数随距离打折', () => {
    const g = cls('gongshou'), [shot, rain] = g.skills;
    expect([shot.type, shot.rangeMin, shot.rangeMax]).toEqual([10, 1, 7]);
    expect([rain.type, rain.area, rain.volley, rain.learnLevel]).toEqual([14, 8, true, 10]);
    const from = { x: 10, y: 10 }, cells = areaCells(new Board(30, 30), from, rain, { x: 10, y: 9 });
    expect(cells).toHaveLength(24);
    const u = { x: 10, y: 10, stats: { rangeBonus: 0 } } as Unit;
    expect(rangedFactor(u, { x: 10, y: 9 }, rain)).toBeCloseTo(0.5);
    expect(rangedFactor(u, { x: 10, y: 2 }, rain)).toBeCloseTo(0.1);
  });

  it('三种大头目：生命比小头目多一档，大招是打折的群伤', () => {
    const dutou = rt.data.classes[38];
    for (const [id, area, cellsN] of [['guanbing-chief', 4, 25], ['lulin-chief', 5, 40], ['qibing-chief', 7, 25]] as const) {
      const c = cls(id);
      expect(tierOf(c)).toBe('chief');
      expect(statAt(c, 'hp', 30)).toBeGreaterThan(statAt(dutou, 'hp', 30) * 1.5);
      const big = c.skills.find((s) => s.damageScale !== undefined)!;
      expect(big.area).toBe(area);
      expect(big.volley).toBe(true);
      expect(big.damageScale).toBeLessThanOrEqual(0.4);
      expect(big.critMod).toBe(-10);
      const at = big.rangeMax === 0 ? { x: 15, y: 15 } : big.rangeMin >= 2 ? { x: 15, y: 11 } : { x: 15, y: 14 };
      expect(areaCells(new Board(40, 40), { x: 15, y: 15 }, big, at).filter((p) => p.x !== 15 || p.y !== 15)).toHaveLength(cellsN);
    }
    expect(baseStat(cls('guanbing-chief'), 'hp')).toBe(CHIEF.hp);
  });
});
