// 关卡生成工具 tools/stage-kit（可维护性改进第 2 条）
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI, StageKit } from '../tools/stage-kit/kit.ts';
import { buildExample } from '../tools/stage-kit/example.ts';
import { compileStage } from '../src/packs/build.ts';
import { Battle } from '../src/rules/battle.ts';
import { buildT2S, loadGameData } from '../src/rules/load.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));

describe.skipIf(!has)('stage-kit', () => {
  const blank = () => new StageKit({ id: 't', title: 't', map: { base: 'N07' }, bgm: [] });

  it('示例关没有问题，编译后能开打，第 4 回合伏兵整组登场', () => {
    const k = buildExample();
    expect(k.check()).toEqual([]);
    const files = new NodeFiles(DATA);
    const tr = buildT2S(files);
    const rt = loadPackFromDisk('mainline', loadGameData(files, tr));
    const b = new Battle(compileStage(rt, k.stage, files, { seed: 1, text: tr }));
    b.begin();
    const fb = (n: number) => b.units[k.units.findIndex((u) => u.id === `fb${n}`)];
    expect(fb(1).present).toBe(false);
    while (b.status === 'playing' && b.turn < 4) {
      for (const u of b.units) if (u.side === 'player') u.hp = 99999;
      b.endPlayerPhase();
    }
    for (let i = 1; i <= 6; i++) expect(fb(i).present, `fb${i}`).toBe(true);
  });

  it('阵型：前排横着排开、后排在身后、骑兵在两翼；同组的人朝向一致、都带标签', () => {
    const k = blank();
    k.formation({ prefix: 'e', side: 'enemy', at: [20, 40], face: [20, 10], front: { cls: 40, n: 4 }, back: { cls: 34, n: 2 }, flanks: { cls: 43, n: 2 } });
    const us = k.units;
    expect(us.length).toBe(8);
    expect(new Set(us.map((u) => `${u.x},${u.y}`)).size).toBe(8);
    for (const u of us) expect(k.passable(u.x, u.y)).toBe(true);
    expect(new Set(us.map((u) => u.facing))).toEqual(new Set([0])); // 朝 −y
    expect(us.every((u) => u.tags?.includes('e'))).toBe(true);
    const front = us.filter((u) => u.class === 40), back = us.filter((u) => u.class === 34), flanks = us.filter((u) => u.class === 43);
    // 朝 −y：后排 y 比前排大，骑兵比前排靠前（y 小）且在左右两头
    expect(Math.min(...back.map((u) => u.y))).toBeGreaterThan(Math.max(...front.map((u) => u.y)));
    expect(Math.max(...flanks.map((u) => u.y))).toBeLessThan(Math.min(...front.map((u) => u.y)));
    const [l, r] = flanks.map((u) => u.x).sort((a, b) => a - b);
    expect(l).toBeLessThan(Math.min(...front.map((u) => u.x)));
    expect(r).toBeGreaterThan(Math.max(...front.map((u) => u.x)));
  });

  it('找空格：挪到最近能站的空格，不重叠；id 重复直接报错', () => {
    const k = blank();
    k.enemy('a', 40, 20, 40, { exact: true });
    k.enemy('b', 40, 20, 40);
    expect([k.units[1].x, k.units[1].y]).not.toEqual([20, 40]);
    expect(Math.abs(k.units[1].x - 20) + Math.abs(k.units[1].y - 40)).toBe(1);
    expect(() => k.enemy('a', 40, 10, 10)).toThrow(/重复/);
    expect(() => k.enemy('c', 40, 0, 0, { exact: true })).toThrow(/不能走/);
  });

  it('检查：被墙围死、走不到我方的敌人会报出来；写进 unreachableOk 就不报', () => {
    const k = blank();
    k.player('hero', 0, 8, 40);
    k.enemy('ok', 40, 20, 40);
    k.enemy('stuck', 40, 0, 2, { exact: true }); // N07 左上角 (0,2) 四面是墙
    expect(k.check().map((p) => p.kind)).toEqual(['unreachable']);
    expect(k.check(['stuck'])).toEqual([]);
  });

  it('亲兵围在头领身边，AI 保镖、目标是头领', () => {
    const k = blank();
    k.enemy('boss', 38, 20, 40);
    const ids = k.bodyguard('boss', { prefix: 'qb', cls: 40, n: 3 });
    expect(ids).toEqual(['qb1', 'qb2', 'qb3']);
    for (const u of k.units.slice(1)) {
      expect(u.ai).toBe(AI.bodyguard);
      expect(u.target).toBe('boss');
      expect(Math.abs(u.x - 20) + Math.abs(u.y - 40)).toBeLessThanOrEqual(3);
    }
  });
});
