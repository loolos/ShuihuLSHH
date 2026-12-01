import { describe, expect, it } from 'vitest';
import { duelAttack, moveValue, planAi } from '../src/rules/ai.ts';
import { aiMode } from '../src/rules/ai-modes.ts';
import { Battle } from '../src/rules/battle.ts';
import { Board } from '../src/rules/board.ts';
import type { ActUnit } from '../src/formats/act.ts';
import type { ClassDef, GameData, SkillDef } from '../src/rules/data.ts';

// 单挑 AI（模式 21，§8）
const skill = (id: number, o: Partial<SkillDef> = {}): SkillDef => ({
  skillId: id, name: `S${id}`, type: 7, group: 0, hidden: false, effect: 0, effect2: 0, effect3: 0, power: 0, mpCost: 0, learnLevel: 1,
  hitMod: 0, critMod: 0, stun: 0, poison: 0, area: 1, rangeMin: 1, rangeMax: 1, hits: [{ frame: 1, percent: 100, dir: 0 }], raw: '', ...o,
});
const basic = skill(1);
const g = (base: number) => ({ base, growth: 100 });
const cls = (id: number, sk: SkillDef[], move: number): ClassDef => ({ id, name: `C${id}`, hp: g(1000), mp: g(100), attack: g(50), defense: g(10), hit: g(100), agility: g(0), crit: g(0), move, weaponType: 0, goldCap: 0, defaultItems: [], skills: sk });
const act = (index: number, type: number, side: ActUnit['side'], x: number, y: number, mode = 0, target = 0): ActUnit =>
  ({ index, type, side, x, y, level: 1, flags: mode << 8, group: index + 1, facing: 2, extra: [target, 0, 0], items: [], raw: [] });
function battle(sk: SkillDef[], units: ActUnit[], move = 0) {
  const data: GameData = { classes: [cls(0, sk, move), cls(1, [basic], 0), cls(2, [basic], 0), cls(3, [basic], 3)], items: [], charNames: ['甲', '乙', '丙', '丁'], heroName: '乙' };
  const b = new Battle({ name: 'duel-test', board: new Board(12, 12), data, seed: 1, blocks: [], units });
  b.begin();
  return b;
}

describe('单挑 AI（模式 21）', () => {
  it('名字 duel = 21', () => expect(aiMode('duel')).toBe(21));

  it('只打单挑的对手，旁边站着的人不理', () => {
    const b = battle([basic], [act(0, 0, 'enemy', 5, 5, 21, 2), act(1, 1, 'player', 5, 4), act(2, 2, 'player', 5, 7)], 2);
    const u = b.units[0];
    const p = planAi(b, u);
    expect(p.target?.classId).toBe(2);
  });

  it('看对方的敏捷挑招：对方难打中时不用威力大、命中低的招（普通 AI 只看自己的威力）', () => {
    const wild = skill(3, { power: 60, hitMod: -95 });
    const b = battle([basic, wild], [act(0, 0, 'enemy', 5, 5, 21, 1), act(1, 1, 'player', 5, 4)]);
    const [u, t] = b.units;
    t.stats.agility = 200;
    expect(moveValue(u, wild)).toBeGreaterThan(moveValue(u, basic));
    expect(duelAttack(b, u, t)?.skill).toBe(basic);
    t.stats.agility = 0;
    expect(duelAttack(b, u, t)?.skill).toBe(wild);
  });

  it('别的 AI 不插手：不打正在单挑的两个人', () => {
    // 丁（敌方默认 AI）身边只有单挑中的乙，不去打他
    const b = battle([basic], [act(0, 0, 'enemy', 5, 5, 21, 1), act(1, 1, 'player', 5, 4), act(2, 3, 'enemy', 4, 4)]);
    const [, t, d] = b.units;
    expect(b.aiFoesOf(d)).not.toContain(t);
    expect(planAi(b, d).target).toBeUndefined();
    expect(b.aiFoesOf(b.units[0])).toContain(t);
  });

  it('写了对手的：对手倒下后改默认，加入战团', () => {
    const b = battle([basic], [act(0, 0, 'enemy', 5, 5, 21, 1), act(1, 1, 'player', 5, 4), act(2, 2, 'player', 4, 5)]);
    const u = b.units[0];
    b.units[1].alive = false;
    expect(planAi(b, u).target?.classId).toBe(2);
    expect(u.ai.mode).toBe(0);
  });

  it('没写对手：对面只有一个能打的人就跟他单挑，不止一个就按默认', () => {
    const b = battle([basic], [act(0, 0, 'enemy', 5, 5, 21), act(1, 1, 'player', 5, 4), act(2, 2, 'player', 4, 5)]);
    const u = b.units[0];
    expect(b.duelFoe(u)).toBeUndefined();
    (b.spectators as Set<number>).add(b.units[2].uid);
    expect(b.duelFoe(u)).toBe(b.units[1]);
    expect(planAi(b, u).target).toBe(b.units[1]);
    expect(u.ai.mode).toBe(21);
  });
});
