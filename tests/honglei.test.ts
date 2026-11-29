// 第三十五章「水擒轰天雷」（docs/game-design.md §15.38）：炮位、会水的水军、凌振入伙。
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

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('第三十五章 水擒轰天雷', () => {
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
  const text = (ev: BattleEvent[]) => ev.filter((e) => e.type === 'say' || e.type === 'narrate').map((e) => ('text' in e ? e.text : '')).join('');

  it('章号 35；单位站在可通行的格子上、互不重叠；我方 3 个会水 + 2 个陆战', () => {
    expect(chapterOf('mainline/honglei')).toBe(35);
    const { s, b } = open('honglei');
    const seen = new Set<string>();
    for (const u of s.units.filter((x) => !x.hidden)) {
      expect(b.board.passable(u.x, u.y), u.id).toBe(true);
      expect(seen.has(`${u.x},${u.y}`), `${u.id} 重叠`).toBe(false);
      seen.add(`${u.x},${u.y}`);
    }
    const players = s.units.filter((u) => u.side === 'player');
    expect(players.map((u) => u.id)).toEqual(['lijun', 'zhangheng', 'ruanxiaoer', 'zhutong', 'leiheng']);
    expect(players.filter((u) => u.wade).length).toBe(3);
    expect(b.liveCannons().length).toBe(3);
    expect(b.objectiveZones().filter((z) => z.label === '炮位').length).toBe(3);
  });

  it('开场凌振和两个炮手各放一炮（剧情炮击，不伤人），凌振身边 2 个头目、2 个骑兵', () => {
    const { b, ev, get } = open('honglei');
    const shots = ev.filter((e) => e.type === 'shot' && e.cannon);
    expect(shots.map((e) => e.type === 'shot' && e.uid)).toEqual([get('pA').uid, get('pB').uid, get('lingzhen').uid]);
    expect(b.units.filter((u) => u.side !== 'enemy' && u.present).every((u) => u.hp === u.stats.maxHp)).toBe(true);
    const lz = get('lingzhen');
    const guards = b.units.filter((u) => u.side === 'enemy' && u.present && u !== lz && Math.abs(u.x - lz.x) + Math.abs(u.y - lz.y) <= 2);
    expect(guards.length).toBe(4);
  });

  it('陆路友军好汉每回合从沙堤南头来一个（第 2 回合燕顺，第 3 回合王英）', () => {
    const { b, get } = open('honglei');
    expect(get('lh-yanshun').present).toBe(false);
    b.endPlayerPhase();
    expect(get('lh-yanshun').present).toBe(true);
    expect(get('lh-yanshun').side).toBe('ally');
    expect(get('lh-wangying').present).toBe(false);
  });

  it('会水的人能下深水，别人不能；人在水里打不着、也不能出手', () => {
    const { b, get } = open('honglei');
    const lj = get('lijun'), zt = get('zhutong');
    const water = (u: Unit) => [...b.reachOf(u, 6).keys()].filter((k) => { const [x, y] = k.split(',').map(Number); return b.board.isWater(x, y); });
    expect(water(lj).length).toBeGreaterThan(0);
    expect(water(zt).length).toBe(0);
    // 水里一格花 2：站在深水正中，6 点移动力只走得到 3 格远；移动力本身不变
    const mv = lj.stats.move;
    lj.x = 10; lj.y = 15;
    const far = Math.max(...[...b.reachOf(lj, 6).values()].map((n) => Math.abs(n.x - 10) + Math.abs(n.y - 15)));
    expect(far).toBe(3);
    expect(b.reachOf(lj, 6).get('10,12')?.cost).toBe(6);
    expect(lj.stats.move).toBe(mv);
    // 李俊下水，贴着一个敌人
    lj.x = 14; lj.y = 9;
    const foe = get('gB2');
    foe.x = 14; foe.y = 8;
    expect(b.submerged(lj)).toBe(true);
    expect(b.attackTargets(lj)).toEqual([]);
    expect(b.skillsOf(lj).every((m) => !m.usable)).toBe(true);
    expect(b.foesOf(foe).includes(lj)).toBe(false);
    expect(b.attackTargets(foe).includes(lj)).toBe(false);
    // 上岸就能打、也能被打
    lj.x = 13; lj.y = 8;
    expect(b.submerged(lj)).toBe(false);
    expect(b.foesOf(foe).includes(lj)).toBe(true);
  });

  it('火炮只能在没推翻的炮位上放；打倒炮手就推翻炮架', () => {
    const { b, get } = open('honglei');
    const pa = get('pA');
    const pao = b.skillsOf(pa).find((m) => m.skill.cannon)!.skill;
    expect(b.skillCells(pa, pao).length).toBeGreaterThan(0);
    expect(b.skillCells(pa, pao, { x: pa.x + 1, y: pa.y + 1 })).toEqual([]);
    // 火炮打得到我方岸上
    expect(b.skillCells(pa, pao).some((c) => c.y >= 22)).toBe(true);
    kill(b, pa);
    after(b);
    expect(b.liveCannons().length).toBe(2);
    expect(b.onCannon({ x: 4, y: 4 })).toBe(false);
    expect(b.status).toBe('playing');
  });

  it('推翻两处炮架、凌振败走被阮小二活捉就赢', () => {
    const { b, get } = open('honglei');
    const lz = get('lingzhen');
    // 凌振守东北角的炮位，身边护卫比别处多
    expect(lz.x).toBeGreaterThan(24);
    kill(b, get('pA')); after(b);
    expect(b.status).toBe('playing');
    lz.hp = Math.floor(lz.stats.maxHp * 0.2);
    const ev: BattleEvent[] = [];
    const orig = (b as unknown as { emit: (e: BattleEvent) => void }).emit.bind(b);
    (b as unknown as { emit: (e: BattleEvent) => void }).emit = (e) => { ev.push(e); orig(e); };
    after(b);
    expect(text(ev)).toContain('下了水可就由不得你了');
    expect(lz.present).toBe(false);
    expect(b.liveCannons().length).toBe(1);
    expect(b.status).toBe('playing');
    kill(b, get('pB')); after(b);
    expect(b.status).toBe('won');
  });

  it('火炮威力调低，两个炮手是正常血量', () => {
    const { b, get } = open('honglei');
    const pa = get('pA'), lz = get('lingzhen');
    const pao = (u: Unit) => b.skillsOf(u).find((m) => m.skill.cannon)!.skill.power;
    expect(pao(pa)).toBeLessThanOrEqual(40);
    expect(pao(lz)).toBeLessThanOrEqual(45);
    expect(pa.stats.maxHp).toBeLessThan(lz.stats.maxHp / 1.5);
  });

  it('汤隆献计开头凌振入伙', () => {
    const { s, ev } = open('xianji');
    expect(s.units.find((u) => u.id === 'lingzhen')?.side).toBe('player');
    expect(text(ev)).toContain('只得从命');
  });
});
