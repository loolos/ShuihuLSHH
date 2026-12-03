// 王進三招分级 + 横枪调息（负责人 2026-12-03，game-design §6.5.2）
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA } from '../tools/sim-lib.ts';
import { areaCells } from '../src/rules/skills.ts';
import { statAt } from '../src/rules/growth.ts';
import type { Board } from '../src/rules/board.ts';

const available = fs.existsSync(path.join(DATA, 'Data/Human.hum'));
describe.skipIf(!available)('王進技能分级', () => {
  const cls = loadPackFromDisk('mainline').data.classes[1];
  const tiers = (base: string) => cls.skills.filter((s) => s.name.startsWith(base));
  const open = { inBounds: () => true } as unknown as Board;
  const cells = (s: (typeof cls.skills)[number]) => areaCells(open, { x: 0, y: 0 }, s, { x: 0, y: 1 }).length;

  it('一柱擎天每级多一段', () => {
    const t = tiers('一柱擎天');
    expect(t.map((s) => s.name)).toEqual(['一柱擎天LV1', '一柱擎天LV2', '一柱擎天LV3', '一柱擎天LV4', '一柱擎天LV5']);
    expect(t.map((s) => s.hits.length)).toEqual([1, 2, 3, 4, 5]);
    for (const s of t) expect(s.hits.reduce((a, h) => a + h.percent, 0)).toBe(100);
  });

  it('石破天驚每级一线更长', () => {
    expect(tiers('石破天驚').map(cells)).toEqual([6, 8, 10, 12]);
  });

  it('氣蓋山河扇形往后长，LV3 起按级衰减', () => {
    const t = tiers('氣蓋山河');
    expect(t.map(cells)).toEqual([13, 18, 25, 32]);
    expect(t.map((s) => !!s.tierAreas)).toEqual([false, false, true, true]);
  });

  it('补了回气技，耗气不超过学会那一级的气上限', () => {
    const charge = cls.skills.find((s) => s.name === '横枪调息');
    expect(charge?.type).toBe(8);
    expect(charge?.learnLevel).toBe(6);
    for (const s of cls.skills) expect(s.mpCost).toBeLessThanOrEqual(statAt(cls, 'mp', s.learnLevel));
  });
});
