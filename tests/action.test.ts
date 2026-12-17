// 同步即时试玩（docs/design/15.44.md）：拍子、同时移动、朝面向出招、红格预警可躲、试打能打完。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStage } from '../src/packs/build.ts';
import { loadGameData } from '../src/rules/load.ts';
import { ActionBattle } from '../src/rules/action/engine.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { simGame } from '../tools/sim-action.ts';

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));
describe.skipIf(!has)('同步即时', () => {
  const files = new NodeFiles(DATA);
  const rt = loadPackFromDisk('mainline', loadGameData(files));
  const stage = rt.stages.find((s) => s.id === 'action-trial')!;
  const make = (seed: number, hero: number | string = 'wusong') =>
    ActionBattle.fromStage(compileStage(rt, { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: hero } : u)) }, files, { seed }), stage.action);

  it('关卡：一位好汉，敌人全在场，可选四位', () => {
    const b = make(1);
    expect(b.player.side).toBe('player');
    expect(b.enemies.length).toBe(stage.units.filter((u) => u.side === 'enemy').length);
    expect(stage.action!.heroes.length).toBe(4);
    expect(b.moves.length).toBeGreaterThan(1);
  });

  it('转身不推进时间；按住同方向才走一格', () => {
    const b = make(1);
    const p = b.player;
    const at = { x: p.x, y: p.y };
    const ev = b.turn(3);
    expect(ev).toEqual([{ type: 'face', uid: p.uid, facing: 3 }]);
    expect(b.beatNo).toBe(0);
    b.beat({ kind: 'move', dir: 3 });
    expect(b.beatNo).toBe(1);
    expect({ x: p.x, y: p.y }).toEqual({ x: at.x + 1, y: at.y });
  });

  it('点地图走路：一步步走到点的格子，点敌人走到他旁边', () => {
    const b = make(1);
    const p = b.player;
    const goal = { x: p.x - 3, y: p.y };
    for (let i = 0; i < 10; i++) {
      const d = b.routeDir(goal);
      if (d === null) break;
      b.beat({ kind: 'move', dir: d });
    }
    expect({ x: p.x, y: p.y }).toEqual(goal);
    const e = b.enemies[0];
    for (let i = 0; i < 40 && b.status === 'playing'; i++) {
      const d = b.routeDir(e);
      if (d === null) break;
      b.beat({ kind: 'move', dir: d });
    }
    expect(Math.abs(e.x - p.x) + Math.abs(e.y - p.y)).toBe(1);
  });

  it('好汉每拍慢慢回一点体力和气', () => {
    const b = make(1);
    const p = b.player;
    p.hp = Math.floor(p.stats.maxHp / 2);
    p.mp = 0;
    const hp0 = p.hp;
    for (let i = 0; i < 20; i++) b.beat({ kind: 'wait' });
    expect(p.hp).toBeGreaterThan(hp0);
    expect(p.hp - hp0).toBeLessThan(p.stats.maxHp * 0.05);
    expect(p.mp).toBeGreaterThan(0);
  });

  it('同一种子、同一串指令，结果一样', () => {
    const run = () => {
      const b = make(7);
      simGame(b, 200);
      return JSON.stringify(b.units.map((u) => [u.x, u.y, u.hp]));
    };
    expect(run()).toBe(run());
  });

  it('招式朝面向放：背对敌人打不到', () => {
    const b = make(1);
    const p = b.player;
    const e = b.enemies[0];
    e.x = p.x;
    e.y = p.y - 1;
    expect(b.aim(p, b.moves[0], 0).foes).toContain(e);
    expect(b.aim(p, b.moves[0], 2).foes).not.toContain(e);
  });

  it('红格：起手后走出去就打不中', () => {
    const b = make(1);
    const p = b.player;
    const jiang = b.enemies.find((e) => e.chief || e.name.includes('门神') || e.name.includes('門神'))!;
    for (const e of b.enemies) if (e !== jiang) { e.alive = false; e.present = false; }
    // 蒋门神贴到玩家身边，只留回旋技（打一圈，预警）
    jiang.x = p.x;
    jiang.y = p.y - 1;
    jiang.mp = jiang.stats.maxMp;
    b.rng.next = () => 0; // 有大招就用
    b.rng.int = (n: number) => n - 1; // 挑最后一招（打一片的，预警）
    const ev = b.beat({ kind: 'wait' });
    const warn = ev.find((x) => x.type === 'warn');
    expect(warn).toBeTruthy();
    expect(warn?.type === 'warn' && warn.area.some((c) => c.x === p.x && c.y === p.y)).toBe(true);
    const hp = p.hp;
    // 往后（+y）走一格躲开：回旋打身边四格，大范围的走一格躲不开就只验没卡住
    b.beat({ kind: 'move', dir: 2 });
    expect(p.hp).toBe(hp);
    expect(b.stats.dodged).toBe(1);
  });

  it('每位好汉试打都能把关打完（不卡住）', () => {
    for (const h of stage.action!.heroes) {
      const b = make(3, h);
      simGame(b);
      expect(b.status).not.toBe('playing');
    }
  });
});
