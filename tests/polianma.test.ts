// 第三十七章「大破连环马」（docs/game-design.md §15.39）：徐宁勾连枪法钩倒连着的一串连环马。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle, type BattleEvent } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { chapterOf } from '../src/rules/chapters.ts';
import type { Unit } from '../src/rules/unit.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('第三十七章 大破连环马', () => {
  useDiskCustomMaps();
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = (id: string) => rt.stages.find((s) => s.id === id)!;
  const open = (id: string) => {
    const s = stage(id), b = new Battle(compileStage(rt, s, files, { seed: 1 }));
    const ev: BattleEvent[] = [...b.begin()];
    return { s, b, ev, get: (uid: string) => b.units[s.units.findIndex((u) => u.id === uid)] };
  };
  const after = (b: Battle) => (b as unknown as { afterAction: () => void }).afterAction();
  const kill = (b: Battle, u: Unit) => {
    u.hp = 0; u.alive = false; u.present = false;
    (b as unknown as { pendingDeaths: number[] }).pendingDeaths.push(u.classId);
  };

  it('章号 37；单位站在可通行的格子上、互不重叠', () => {
    expect(chapterOf('mainline/polianma')).toBe(37);
    const { s, b } = open('polianma');
    const seen = new Set<string>();
    for (const u of s.units) {
      expect(b.board.passable(u.x, u.y), u.id).toBe(true);
      if (u.hidden) continue;
      expect(seen.has(`${u.x},${u.y}`), `${u.id} 重叠`).toBe(false);
      seen.add(`${u.x},${u.y}`);
    }
  });

  it('勾连枪法：打中一匹连环马，4 格内递推连着的整串都昏迷，隔得远的那串不受影响', () => {
    const { s, b, get } = open('polianma');
    // 第一队开场就冲过来了；这里把它们放回冲锋前的队形再试钩
    for (let i = 0; i < 12; i++) { const m = get(`ma${i}`), u = s.units.find((x) => x.id === `ma${i}`)!; m.x = u.x; m.y = u.y; m.stunTurns = 0; }
    const xn = get('xuning');
    const hook = b.skillsOf(xn).find((m) => m.skill.hookChain)!.skill;
    expect(hook.name).toBe('勾连枪法');
    // 第一队 12 匹锯齿一字阵，每匹紧挨斜前 / 斜后一匹，连成一串；第二队就在后面，也连着
    const ma0 = get('ma0');
    expect(b.chainGroup(ma0).length).toBe(24);
    // 把第二队挪远：只剩第一队一串
    for (let i = 0; i < 12; i++) { const m = get(`mb${i}`); m.x = 28 + (i % 6); m.y = 26 + Math.floor(i / 6); }
    // 第一队最东边的三匹也挪开，隔 5 格以上就不算连着
    const ma9 = get('ma9');
    ma9.x = 33; ma9.y = 13;
    get('ma10').x = 32; get('ma10').y = 27;
    get('ma11').x = 33; get('ma11').y = 27;
    expect(b.chainGroup(ma0).length).toBe(9);
    xn.x = ma0.x; xn.y = ma0.y + 1;
    xn.mp = xn.stats.maxMp;
    let ev: BattleEvent[] = [];
    for (let k = 0; k < 20 && !ev.some((e) => e.type === 'message' && e.text.includes('鉤倒')); k++) {
      (xn as { acted: boolean; ended: boolean }).acted = false; (xn as { ended: boolean }).ended = false; xn.mp = xn.stats.maxMp;
      ev = b.useSkill(xn, hook, { x: ma0.x, y: ma0.y });
    }
    expect(ev.some((e) => e.type === 'message' && e.text.includes('鉤倒了連著的 9 匹'))).toBe(true);
    for (let i = 1; i < 9; i++) expect(get(`ma${i}`).stunTurns, `ma${i}`).toBe(1);
    expect(ma9.stunTurns).toBe(0);
    expect(get('mb0').stunTurns).toBe(0);
    // 敌方回合整串跳过行动，再下一个我方回合就醒
    b.endPlayerPhase();
    for (let i = 1; i < 9; i++) expect(get(`ma${i}`).stunTurns).toBe(0);
  });

  it('第一队连环马在开场对白后（我方回合之前）就冲进芦苇、冲到阵前喽啰跟前，冲完顺手刺一枪铁甲长枪', () => {
    const { b, get, ev } = open('polianma');
    const horses = new Set(Array.from({ length: 12 }, (_, i) => get(`ma${i}`).uid));
    const thrusts = ev.filter((e) => e.type === 'attack' && horses.has(e.uid) && e.skill.name === '铁甲长枪');
    expect(thrusts.length).toBeGreaterThan(0);
    expect(Math.max(...[...horses].map((uid) => b.units.find((u) => u.uid === uid)!.y))).toBeGreaterThanOrEqual(20);
  });

  it('第一队倒下一半，接下来的敌方回合第二队就冲；没到一半就等第 3 回合', () => {
    {
      const { b, get } = open('polianma');
      const y0 = get('mb0').y;
      for (let i = 0; i < 6; i++) { kill(b, get(`ma${i}`)); after(b); }
      b.endPlayerPhase();
      expect(get('mb0').y).toBeGreaterThan(y0 + 5);
    }
    {
      const { b, get } = open('polianma');
      const y0 = get('mb0').y;
      for (let i = 0; i < 5; i++) { kill(b, get(`ma${i}`)); after(b); }
      b.endPlayerPhase();
      expect(get('mb0').y).toBe(y0);
    }
  });

  it('打倒 20 匹连环马、擒了韩滔、打退呼延灼才赢，韩滔入伙', () => {
    const { b, get } = open('polianma');
    for (let i = 0; i < 10; i++) { kill(b, get(`ma${i}`)); after(b); }
    for (let i = 0; i < 10; i++) { kill(b, get(`mb${i}`)); after(b); }
    expect(b.status).toBe('playing');
    const ht = get('hantao');
    ht.hp = Math.floor(ht.stats.maxHp * 0.2);
    after(b);
    expect(b.status).toBe('playing');
    const hy = get('huyanzhuo');
    hy.hp = Math.floor(hy.stats.maxHp * 0.2);
    after(b);
    expect(hy.present).toBe(false);
    expect(b.status).toBe('won');
    expect(get('hantao-p').present).toBe(true);
  });

  it('四队伏兵头领带钩镰枪手藏在芦苇里，第 4 回合（两队连环马都冲过以后）才出场；第一波连环马的冲锋路线上没有挡路的东西', () => {
    const { s, b, get } = open('polianma');
    for (const id of ['duqian', 'muhong', 'muchun', 'jiezhen', 'jiebao', 'wangying', 'husanniang', 'gl0']) {
      expect(s.units.find((u) => u.id === id)?.hidden, id).toBe(true);
      expect(get(id).present, id).toBe(false);
    }
    for (let i = 0; i < 12; i++) {
      const m = get(`ma${i}`);
      for (let y = m.y + 1; y <= 24; y++) expect(b.board.passable(m.x, y), `${m.x},${y}`).toBe(true);
    }
    // 好汉阵前一排喽啰先扛冲锋
    expect(s.units.filter((u) => u.id.startsWith("ll")).length).toBe(8);
  });
});
