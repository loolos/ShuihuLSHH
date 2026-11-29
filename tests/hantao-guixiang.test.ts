// 大破连环马之后的过场「韩滔归降」（docs/game-design.md §15.39）：原著第 57 回宋江解缚、彭玘凌振劝降，
// 改写：几位原朝廷武将说各自上山的不得已（负责人 2026-11-29）
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { chapterOf } from '../src/rules/chapters.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('韩滔归降', () => {
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = rt.stages.find((s) => s.id === 'hantao-guixiang')!;

  it('接在大破连环马之后；单位站在可通行的格子上、互不重叠；演完就过关，韩滔作为我方留在厅上', () => {
    expect(chapterOf('mainline/hantao-guixiang')).toBe(chapterOf('mainline/polianma'));
    const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
    const seen = new Set<string>();
    for (const u of stage.units) {
      expect(b.board.passable(u.x, u.y), u.id).toBe(true);
      expect(seen.has(`${u.x},${u.y}`), `${u.id} 重叠`).toBe(false);
      seen.add(`${u.x},${u.y}`);
    }
    const ev = b.begin();
    expect(b.status).toBe('won');
    const ht = b.units[stage.units.findIndex((u) => u.id === 'hantao')];
    expect(ht.present).toBe(true);
    expect(ht.side).toBe('player');
    // 原朝廷武将都开了口：林冲、秦明、黄信、花荣、孙立、徐宁、彭玘、凌振
    const spoke = new Set(ev.filter((e) => e.type === 'say').map((e) => (e as { uid: number }).uid));
    for (const id of ['linchong', 'qinming', 'huangxin', 'huarong', 'sunli', 'xuning', 'pengqi', 'lingzhen'])
      expect(spoke.has(b.units[stage.units.findIndex((u) => u.id === id)].uid), id).toBe(true);
  });
});
