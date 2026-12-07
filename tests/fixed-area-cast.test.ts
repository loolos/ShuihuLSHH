// 作用范围固定的技能（八面威风等）点自己或作用范围里任一格都能施放（负责人 2026-12-07）
import { describe, expect, it } from 'vitest';
import type { ActUnit } from '../src/formats/act.ts';
import { Board } from '../src/rules/board.ts';
import { Battle } from '../src/rules/battle.ts';
import type { ClassDef, GameData, SkillDef } from '../src/rules/data.ts';

const basic: SkillDef = {
  name: '普通攻擊', skillId: 221, type: 5, group: 0, hidden: false,
  power: 0, mpCost: 0, learnLevel: 1, rangeMin: 1, rangeMax: 1, area: 1,
  hitMod: 0, critMod: 0, stun: 0, poison: 0, effect: 0, effect2: 0, effect3: 0,
  hits: [{ frame: 10, percent: 100, dir: 0 }], raw: '',
};
const around: SkillDef = { ...basic, skillId: 401, name: '八面威風', type: 12, mpCost: 10, rangeMin: 0, rangeMax: 0, area: 1 };
const spin: SkillDef = { ...basic, skillId: 402, name: '迴旋', type: 2, mpCost: 10, rangeMin: 1, rangeMax: 1, area: 1 };
const line: SkillDef = { ...basic, skillId: 403, name: '直線', type: 5, mpCost: 10, rangeMin: 1, rangeMax: 1, area: 2 };
const cls = (id: number, skills: SkillDef[] = [basic]): ClassDef => ({
  id, name: `角色${id}`, hp: { base: 300, growth: 100 }, mp: { base: 120, growth: 100 },
  attack: { base: 50, growth: 100 }, defense: { base: 20, growth: 100 }, hit: { base: 90, growth: 100 },
  agility: { base: 10, growth: 100 }, crit: { base: 10, growth: 100 }, move: 4,
  weaponType: 0, goldCap: 0, defaultItems: [], skills,
});
const act = (index: number, type: number, side: ActUnit['side'], x: number, y: number): ActUnit => ({
  index, type, side, x, y, level: 30, facing: 0, group: index, flags: 0,
  items: [0, 0, 0, 0, 0, 0, 0], extra: [0, 0, 0], raw: [],
});
const data: GameData = { classes: [cls(0, [basic, around, spin, line]), cls(1)], items: [], charNames: ['甲', '乙'], heroName: '甲' };
const battle = () => {
  const b = new Battle({ name: 'test-fixed-area', board: new Board(20, 20), data, units: [act(0, 0, 'player', 5, 5), act(1, 1, 'enemy', 6, 6)], blocks: [], seed: 1 });
  b.begin();
  return b;
};

describe('作用范围固定的技能', () => {
  it('周身技：点自己、范围里任一格都按自己施放；范围外不行', () => {
    const b = battle();
    const me = b.unit(0)!;
    expect(b.fixedSkillArea(me, around)).toHaveLength(8);
    for (const c of [{ x: 5, y: 5 }, { x: 4, y: 4 }, { x: 6, y: 6 }, { x: 5, y: 6 }]) expect(b.castCellFor(me, around, c)).toEqual({ x: 5, y: 5 });
    expect(b.castCellFor(me, around, { x: 7, y: 7 })).toBeNull();
    expect(b.previewCellFor(me, around, { x: 4, y: 6 })).toEqual({ x: 5, y: 5 });
  });

  it('射程 1 的迴旋技：选哪格都打身边四格，点自己也能放', () => {
    const b = battle();
    const me = b.unit(0)!;
    b.unit(1)!.x = 5; b.unit(1)!.y = 6;
    expect(b.fixedSkillArea(me, spin)).toHaveLength(4);
    expect(b.castCellFor(me, spin, { x: 5, y: 5 })).not.toBeNull();
    expect(b.castCellFor(me, spin, { x: 5, y: 6 })).toEqual({ x: 5, y: 6 });
  });

  it('选哪格范围不同的技能不变', () => {
    const b = battle();
    const me = b.unit(0)!;
    b.unit(1)!.x = 5; b.unit(1)!.y = 6;
    expect(b.fixedSkillArea(me, line)).toBeNull();
    expect(b.castCellFor(me, line, { x: 5, y: 5 })).toBeNull();
    expect(b.castCellFor(me, line, { x: 5, y: 7 })).toBeNull();
    expect(b.castCellFor(me, line, { x: 5, y: 6 })).toEqual({ x: 5, y: 6 });
  });
});
