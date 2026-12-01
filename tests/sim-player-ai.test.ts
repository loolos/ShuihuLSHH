// 聪明的试打 AI（tools/sim-player-ai.ts，负责人 2026-12-01）：认出不能死的人、补刀优先
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { buildT2S, loadGameData, loadStage } from '../src/rules/load.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { smartPlan, vipUids } from '../tools/sim-player-ai.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('聪明的试打 AI', () => {
  const files = new NodeFiles(DATA);
  const tr = buildT2S(files);
  const data = loadGameData(files, tr);
  const open = (map: string) => {
    const input = loadStage(files, data, map, { seed: 1, text: tr });
    const b = new Battle(input);
    b.begin();
    return { b, input };
  };

  it('条件树里「或」连着的死亡判负（诱敌蓼儿洼的阮小五、阮小七）和主角都算不能死的人', () => {
    const { b, input } = open('N13');
    const names = [...vipUids(b, input)].map((uid) => b.units.find((u) => u.uid === uid)!.classId).sort((p, q) => p - q);
    const ruan = b.active().filter((u) => u.side === 'player' && /阮小[五七]/.test(u.name)).map((u) => u.classId);
    expect(ruan.length).toBe(2);
    for (const c of ruan) expect(names).toContain(c);
  });

  it('打得倒的人优先：一个敌人只剩 1 点体力、又打得到，就打他', () => {
    const { b } = open('N-add01');
    const me = b.active().find((u) => u.side === 'player' && b.canAct(u))!;
    const foes = b.foesOf(me).sort((p, q) => Math.abs(p.x - me.x) + Math.abs(p.y - me.y) - (Math.abs(q.x - me.x) + Math.abs(q.y - me.y)));
    // 把最近的两个敌人摆到他身边，一个只剩 1 点体力
    const [weak, strong] = foes;
    const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: me.x + dx, y: me.y + dy })).filter((c) => b.board.passable(c.x, c.y) && !b.unitAt(c.x, c.y));
    expect(free.length).toBeGreaterThanOrEqual(2);
    Object.assign(weak, free[0], { hp: 1 });
    Object.assign(strong, free[1]);
    const plan = smartPlan(b, me, new Set());
    expect(plan.target ?? (plan.cell && b.unitAt(plan.cell.x, plan.cell.y))).toBe(weak);
  });
});
