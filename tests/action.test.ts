// 江湖快打（docs/design/15.44.md）：拍子、同时移动、朝面向出招、红格预警可躲、试打能打完。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStage } from '../src/packs/build.ts';
import { loadGameData } from '../src/rules/load.ts';
import { ActionBattle, splitRings, splitWaves } from '../src/rules/action/engine.ts';
import { attackSkill, DIRS } from '../src/rules/unit.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { simGame } from '../tools/sim-action.ts';
import { advanceRun, newRun, offerUpgrades, runRules, UPGRADES } from '../src/rules/action/run.ts';
import { DEFAULT_ACTION_RULES } from '../src/rules/action/engine.ts';

const has = fs.existsSync(path.join(DATA, 'ShuiHu.exe'));
describe.skipIf(!has)('江湖快打', () => {
  const files = new NodeFiles(DATA);
  const rt = loadPackFromDisk('mainline', loadGameData(files));
  const stage = rt.stages.find((s) => s.id === 'action-trial')!;
  const make = (seed: number, hero: number | string = 'wusong') =>
    ActionBattle.fromStage(compileStage(rt, { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: hero } : u)) }, files, { seed }), stage.action);

  it('关卡：一位好汉，敌人全在场，可选九位', () => {
    const b = make(1);
    expect(b.player.side).toBe('player');
    expect(b.enemies.length).toBe(stage.units.filter((u) => u.side === 'enemy').length);
    expect(stage.action!.heroes.length).toBe(9);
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

  const makeAt = (hero: number | string) =>
    ActionBattle.fromStage(
      compileStage(rt, { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: hero, level: stage.action!.level ?? u.level } : u)) }, files, { seed: 1 }),
      stage.action,
    );
  /** 把一个敌人挪到好汉正前方一格 */
  const foeInFront = (b: ActionBattle) => {
    const p = b.player;
    const e = b.enemies[0];
    e.x = p.x;
    e.y = p.y - 1;
    p.facing = 0;
    return e;
  };

  it('招式节奏按好汉不同：一拍打完的招不锁，带后摇的锁一拍', () => {
    const b = makeAt('wusong');
    const quick = b.moves.findIndex((_, i) => i > 0 && b.moveTiming(i).windup === 0 && b.moveTiming(i).recovery === 0);
    const slow = b.moves.findIndex((_, i) => i > 0 && b.moveTiming(i).recovery === 1);
    expect(quick).toBeGreaterThan(0);
    expect(slow).toBeGreaterThan(0);
    b.player.mp = b.player.stats.maxMp;
    b.beat({ kind: 'skill', slot: quick });
    expect(b.playerBusy).toBe(false);
    b.beat({ kind: 'skill', slot: slow });
    expect(b.playerBusy).toBe(true);
    b.beat({ kind: 'wait' });
    expect(b.playerBusy).toBe(false);
  });

  it('要选落点的招不蓄力：当场打中，打中的人晕几拍，蓄力折成收招', () => {
    // 武松：擒虎镇岳 晕 2；这里故意写成蓄 1，也一样折成收 1
    const b = ActionBattle.fromStage(
      compileStage(rt, { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: 'wusong', level: stage.action!.level ?? u.level } : u)) }, files, { seed: 1 }),
      { ...stage.action, moveTiming: { ...stage.action!.moveTiming, 擒虎镇岳: { windup: 1, stun: 2 } } },
    );
    const slot = b.moves.findIndex((s) => s.name.startsWith('擒虎镇岳'));
    expect(b.moveTiming(slot)).toMatchObject({ windup: 0, recovery: 1, stun: 2 });
    const e = foeInFront(b);
    b.player.mp = b.player.stats.maxMp;
    const ev = b.beat({ kind: 'skill', slot });
    const hit = ev.find((x) => x.type === 'hit' && x.uid === e.uid);
    expect(hit).toBeDefined();
    if (e.alive) {
      expect(hit && hit.type === 'hit' && hit.stun).toBe(2);
      const at = { x: e.x, y: e.y };
      b.beat({ kind: 'wait' });
      expect({ x: e.x, y: e.y }).toEqual(at); // 晕着不走
    }
  });

  it('以自己为中心的招还能蓄力：先亮金格，下一拍落下', () => {
    const b = makeAt(16); // 鲁智深：佛法無邊 周身 13 格，蓄 1、收 1
    const slot = b.moves.findIndex((s) => s.name.startsWith('佛法無邊'));
    expect(b.moveTiming(slot)).toMatchObject({ windup: 1, recovery: 1 });
    const e = foeInFront(b);
    b.player.mp = b.player.stats.maxMp;
    const ev1 = b.beat({ kind: 'skill', slot });
    expect(ev1.some((x) => x.type === 'warn' && x.uid === b.player.uid)).toBe(true);
    expect(ev1.some((x) => x.type === 'hit' && x.uid === e.uid)).toBe(false);
    e.x = b.player.x; // 敌人这一拍可能挪动过：放回格子里
    e.y = b.player.y - 1;
    const ev2 = b.beat({ kind: 'wait' });
    expect(ev2.some((x) => x.type === 'hit' && x.uid === e.uid)).toBe(true);
  });

  it('关卡指定的招：林冲用回旋技風雪交加（按职业号认）', () => {
    const b = makeAt(11);
    expect(b.moves.slice(1).map((s) => s.name.replace(/LV\d+$/, ''))).toEqual(stage.action!.heroMoves!['11']);
  });

  it('技能耗气减半，用完要冷却几拍才能再用', () => {
    const b = makeAt('wusong');
    const slot = 1;
    expect(b.mpCost(slot)).toBe(Math.ceil(b.moves[slot].mpCost * 0.5));
    const cd = b.moveTiming(slot).cd;
    expect(cd).toBeGreaterThanOrEqual(3);
    b.player.mp = b.player.stats.maxMp;
    b.beat({ kind: 'skill', slot });
    expect(b.canUse(slot)).toBe(false);
    expect(b.cooldown(slot)).toBe(cd);
    for (let i = 0; i < cd; i++) b.beat({ kind: 'wait' });
    expect(b.cooldown(slot)).toBe(0);
    expect(b.canUse(slot)).toBe(true);
  });

  it('击退：把人往远处推开，打断他起手的招', () => {
    const b = makeAt('wusong');
    const slot = b.moves.findIndex((s) => s.name.startsWith('玉环鸳鸯脚'));
    expect(b.moveTiming(slot).knock).toBe(2);
    const e = foeInFront(b);
    for (const o of b.enemies) if (o !== e) { o.alive = false; o.present = false; } // 只留一个，别挡路
    const before = { x: e.x, y: e.y };
    b.player.mp = b.player.stats.maxMp;
    const ev = b.beat({ kind: 'skill', slot });
    if (e.alive) {
      expect(ev.some((x) => x.type === 'knock' && x.uid === e.uid)).toBe(true);
      expect(before.y - e.y).toBeGreaterThanOrEqual(1);
    }
  });

  it('杨志：快刀斩乱麻晕 2；没到等级的青面飞刃也能带', () => {
    const b = makeAt(14);
    expect(b.player.level).toBeLessThan(27);
    expect(b.moves.slice(1).map((m) => m.name.replace(/LV\d+$/, ''))).toEqual(['快刀斬亂麻', '青面飞刃', '一刀兩斷']);
    expect(b.moveTiming(1).stun).toBe(2);
  });

  it('扈三娘飞马踏阵：往前冲 6 格，第 6 格有人就再往前；路上的人挨打，收 1 拍', () => {
    const b = makeAt('husanniang');
    const slot = b.moves.findIndex((s) => s.name === '飞马踏阵');
    expect(slot).toBe(3);
    const p = b.player;
    // 找一个往前 8 格都能走的方向
    const dir = [0, 1, 2, 3].find((f) => Array.from({ length: 8 }, (_, i) => i + 1).every((i) => b.board.passable(p.x + DIRS[f].x * i, p.y + DIRS[f].y * i)))!;
    expect(dir).toBeDefined();
    p.facing = dir;
    const d = DIRS[dir];
    const [e1, e6] = b.enemies;
    for (const o of b.enemies) if (o !== e1 && o !== e6) { o.alive = false; o.present = false; }
    for (const e of [e1, e6]) e.hp = e.stats.maxHp = 99999;
    e1.x = p.x + d.x * 2; e1.y = p.y + d.y * 2;
    e6.x = p.x + d.x * 6; e6.y = p.y + d.y * 6;
    const start = { x: p.x, y: p.y };
    p.mp = p.stats.maxMp;
    const ev = b.beat({ kind: 'skill', slot });
    expect({ x: p.x, y: p.y }).toEqual({ x: start.x + d.x * 7, y: start.y + d.y * 7 });
    const hits = ev.flatMap((x) => (x.type === 'hit' ? [x.uid] : []));
    expect(hits).toContain(e1.uid);
    expect(hits).toContain(e6.uid);
    expect(ev.some((x) => x.type === 'dash' && x.uid === p.uid)).toBe(true);
    expect(b.playerBusy).toBe(true);
  });

  it('击退一排人：只要最前面有空位就一起退', () => {
    const b = makeAt('wusong');
    const slot = b.moves.findIndex((s) => s.name.startsWith('玉环鸳鸯脚'));
    const p = b.player;
    const dir = [0, 1, 2, 3].find((f) => Array.from({ length: 6 }, (_, i) => i + 1).every((i) => b.board.passable(p.x + DIRS[f].x * i, p.y + DIRS[f].y * i)))!;
    p.facing = dir;
    const d = DIRS[dir];
    const line = b.enemies.slice(0, 2);
    for (const o of b.enemies) if (!line.includes(o)) { o.alive = false; o.present = false; }
    line.forEach((e, i) => { e.x = p.x + d.x * (i + 1); e.y = p.y + d.y * (i + 1); e.hp = e.stats.maxHp = 99999; });
    p.mp = p.stats.maxMp;
    const ev = b.beat({ kind: 'skill', slot });
    const knocked = ev.flatMap((x) => (x.type === 'knock' ? [x] : []));
    const hitUids = ev.flatMap((x) => (x.type === 'hit' ? [x.uid] : []));
    for (const e of line.filter((e) => hitUids.includes(e.uid))) {
      const k = knocked.find((x) => x.uid === e.uid)!;
      expect(Math.abs(k.to.x - k.from.x) + Math.abs(k.to.y - k.from.y)).toBe(2);
    }
    expect(hitUids.length).toBe(2);
  });

  it('回旋技击退往四面八方推（史进神龙摆尾）', () => {
    const b = makeAt(3);
    const slot = b.moves.findIndex((s) => /^神[龍龙][擺摆]尾/.test(s.name));
    expect(slot).toBeGreaterThan(0);
    const p = b.player;
    const spots = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, 1], [-1, -1]].filter(([dx, dy]) => b.board.passable(p.x + dx, p.y + dy) && b.board.passable(p.x + 2 * dx, p.y + 2 * dy));
    const foes = b.enemies.slice(0, spots.length);
    for (const o of b.enemies) if (!foes.includes(o)) { o.alive = false; o.present = false; }
    foes.forEach((e, i) => { e.x = p.x + spots[i][0]; e.y = p.y + spots[i][1]; e.hp = e.stats.maxHp = 99999; });
    b.player.mp = b.player.stats.maxMp;
    const ev = b.beat({ kind: 'skill', slot });
    const pushes = ev.flatMap((x) => (x.type === 'knock' ? [x] : []));
    const hitFoes = foes.filter((e) => pushes.some((k) => k.uid === e.uid));
    expect(hitFoes.length).toBeGreaterThanOrEqual(3);
    for (const k of pushes) {
      const off = { x: k.from.x - p.x, y: k.from.y - p.y };
      expect(k.d).toEqual({ x: Math.sign(off.x), y: Math.sign(off.y) }); // 从史进往外推
    }
    expect(new Set(pushes.map((k) => `${k.d.x},${k.d.y}`)).size).toBe(pushes.length);
  });

  it('分波：连珠飞星切成 4 块，从前往后一拍落一块，射完人就能动', () => {
    const area = Array.from({ length: 8 }, (_, i) => [-1, 0, 1].map((x) => ({ x: 10 + x, y: 9 - i }))).flat();
    const bands = splitWaves({ x: 10, y: 10 }, 0, area, 4);
    expect(bands.map((b) => b.length)).toEqual([6, 6, 6, 6]);
    expect(Math.max(...bands[0].map((c) => c.y))).toBe(9);
    const b = makeAt('huarong');
    const slot = b.moves.findIndex((s) => s.name.startsWith('连珠飞星'));
    expect(b.moveTiming(slot).waves).toBe(4);
    b.player.mp = b.player.stats.maxMp;
    const casts = (ev: { type: string; uid?: number }[]) => ev.filter((x) => x.type === 'cast' && x.uid === b.player.uid).length;
    expect(casts(b.beat({ kind: 'skill', slot }))).toBe(1);
    // 射完就能动：后三波自己往前推，一拍一块
    expect(b.playerBusy).toBe(false);
    let n = 0;
    for (let i = 0; i < 4; i++) n += casts(b.beat({ kind: 'charge' }));
    expect(n).toBe(3);
  });

  it('箭沿一条线飞，射中线上第一个人：前后挪躲不开，往旁边让才躲得开', () => {
    const setup = () => {
      const b = makeAt('wusong');
      const archer = b.enemies.find((e) => e.classId === 34)!;
      for (const o of b.enemies) if (o !== archer) { o.alive = false; o.present = false; }
      const ok = (x: number, y: number) => b.board.passable(x, y);
      // 找一处：好汉站的格、后一格、左右一格和往上 4 格都能站
      for (let y = 6; y < b.board.height - 2; y++)
        for (let x = 2; x < b.board.width - 2; x++) {
          if (![0, 1, 2, 3, 4].every((k) => ok(x, y - k)) || !ok(x, y + 1) || !ok(x + 1, y) || !ok(x - 1, y)) continue;
          b.player.x = x; b.player.y = y; b.player.facing = 0;
          archer.x = x; archer.y = y - 4; archer.facing = 2;
          return { b, archer };
        }
      throw new Error('没找到空地');
    };
    // 往后退一格：还在线上，照样中箭
    {
      const { b, archer } = setup();
      const ev = b.beat({ kind: 'wait' });
      const warn = ev.find((x) => x.type === 'warn' && x.uid === archer.uid);
      expect(warn && warn.type === 'warn' && warn.area.length).toBeGreaterThan(1); // 红格是整条线
      const hp = b.player.hp;
      b.beat({ kind: 'move', dir: 2 });
      expect(b.player.hp).toBeLessThan(hp);
    }
    // 往旁边让一格：箭飞过去，没中
    {
      const { b } = setup();
      b.beat({ kind: 'wait' });
      const hp = b.player.hp;
      b.turn(1);
      b.beat({ kind: 'move', dir: 1 });
      expect(b.player.hp).toBe(hp);
    }
  });

  it('小头目倒下掉药包，好汉缺血踩上去自动回血', () => {
    const b = makeAt('wusong');
    const boss = b.enemies.find((e) => e.classId === 67)!;
    // 留一个最远的敌人，免得打倒小头目就赢了
    const far = b.enemies.filter((o) => o !== boss).sort((x, y) => Math.abs(y.x - b.player.x) + Math.abs(y.y - b.player.y) - Math.abs(x.x - b.player.x) - Math.abs(x.y - b.player.y))[0];
    for (const o of b.enemies) if (o !== boss && o !== far) { o.alive = false; o.present = false; }
    b.player.facing = 0;
    boss.x = b.player.x; boss.y = b.player.y - 1; boss.hp = 1;
    const ev = b.beat({ kind: 'skill', slot: 0 });
    if (boss.alive) return; // 没打中（看种子）
    expect(ev.some((x) => x.type === 'drop')).toBe(true);
    expect(b.items.length).toBe(1);
    const it = b.items[0];
    b.player.hp = Math.floor(b.player.stats.maxHp / 2);
    b.player.x = it.x; b.player.y = it.y;
    const hp = b.player.hp;
    const ev2 = b.beat({ kind: 'wait' });
    const pick = ev2.find((x) => x.type === 'pickup');
    expect(pick).toBeDefined();
    expect(b.player.hp).toBeGreaterThan(hp);
    expect(b.items.length).toBe(0);
  });

  it('往外扩：回风返火破阵一拍扩一圈，扩过的圈里没挨的人也打，每人只挨一次', () => {
    const rings = splitRings({ x: 5, y: 5 }, [{ x: 5, y: 4 }, { x: 6, y: 5 }, { x: 5, y: 3 }, { x: 7, y: 5 }, { x: 8, y: 5 }]);
    expect(rings.map((r) => r.length)).toEqual([2, 2, 1]);
    const b = makeAt(2);
    const slot = b.moves.findIndex((s) => s.name.startsWith('回風返火破陣'));
    expect(b.moveTiming(slot)).toMatchObject({ spread: true, windup: 0 });
    b.player.mp = b.player.stats.maxMp;
    const hits = new Map<number, number>();
    const count = (ev: { type: string; uid?: number }[]) => { for (const x of ev) if (x.type === 'hit') hits.set(x.uid!, (hits.get(x.uid!) ?? 0) + 1); };
    count(b.beat({ kind: 'skill', slot }));
    for (let i = 0; i < 12 && b.status === 'playing'; i++) count(b.beat({ kind: 'wait' }));
    expect(Math.max(0, ...hits.values())).toBeLessThanOrEqual(1);
  });

  it('弓箭手射箭先亮红格', () => {
    const b = makeAt('wusong');
    const archer = b.enemies.find((e) => e.classId === 34)!;
    expect(b.warns(archer, attackSkill(archer, b.data), [])).toBe(true);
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
    (b as unknown as { bossOf: Map<number, unknown> }).bossOf.clear(); // 这里只看原版招，不用头目的冲撞、跺脚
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

  it('头目冲撞：先亮一条红线，下一拍冲过来；往旁边让开就撞空', () => {
    const setup = () => {
      const b = make(1);
      const p = b.player;
      const jiang = b.enemies.find((e) => e.name.includes('门神') || e.name.includes('門神'))!;
      for (const e of b.enemies) if (e !== jiang) { e.alive = false; e.present = false; }
      const ok = (x: number, y: number) => b.board.passable(x, y);
      for (let y = 6; y < b.board.height - 2; y++)
        for (let x = 2; x < b.board.width - 2; x++) {
          if (![0, 1, 2, 3].every((k) => ok(x, y - k)) || !ok(x + 1, y)) continue;
          p.x = x; p.y = y; jiang.x = x; jiang.y = y - 3; jiang.facing = 2;
          b.rng.next = () => 0;
          return { b, p, jiang };
        }
      throw new Error('没找到空地');
    };
    {
      const { b, p, jiang } = setup();
      const ev = b.beat({ kind: 'wait' });
      const warn = ev.find((x) => x.type === 'warn' && x.uid === jiang.uid);
      expect(warn && warn.type === 'warn' && warn.area.length).toBeGreaterThan(1);
      const hp = p.hp;
      const ev2 = b.beat({ kind: 'wait' });
      expect(ev2.some((x) => x.type === 'dash')).toBe(true);
      expect(p.hp).toBeLessThan(hp);
    }
    {
      const { b, p } = setup();
      b.beat({ kind: 'wait' });
      const hp = p.hp;
      b.turn(3);
      b.beat({ kind: 'move', dir: 3 });
      expect(p.hp).toBe(hp);
    }
  });

  it('扈三娘红锦套索把远处的人拽到身边', () => {
    const b = makeAt('husanniang');
    const slot = b.moves.findIndex((s) => s.name.startsWith('红锦套索'));
    expect(b.moveTiming(slot).knock).toBe(-3);
    const e = foeInFront(b);
    for (const o of b.enemies) if (o !== e) { o.alive = false; o.present = false; }
    if (!b.board.passable(b.player.x, b.player.y - 3) || !b.board.passable(b.player.x, b.player.y - 2)) return;
    e.y = b.player.y - 3;
    b.player.mp = b.player.stats.maxMp;
    b.beat({ kind: 'skill', slot });
    if (e.alive) expect(e.y).toBe(b.player.y - 1);
  });

  it('机关：酒缸挡路、打碎了砸身边的人并点着草垛；草垛烧人、会蔓延、烧完成灰', () => {
    const b = make(1);
    const jar = b.props.find((o) => o.kind === 'jar' && b.props.some((g) => g.kind === 'grass' && Math.abs(g.x - o.x) + Math.abs(g.y - o.y) === 1))!;
    expect(b.board.passable(jar.x, jar.y)).toBe(false);
    const p = b.player;
    // 好汉站在酒缸正下方、面朝它，旁边放个敌人
    p.x = jar.x; p.y = jar.y + 1; p.facing = 0;
    const e = b.enemies[0];
    for (const o of b.enemies) if (o !== e) { o.alive = false; o.present = false; }
    const nb = [[1, 0], [-1, 0], [0, -1]].map(([dx, dy]) => ({ x: jar.x + dx, y: jar.y + dy })).find((c) => b.board.passable(c.x, c.y))!;
    e.x = nb.x; e.y = nb.y;
    const hp = e.hp;
    const ev = b.beat({ kind: 'skill', slot: 0 });
    expect(ev.some((x) => x.type === 'prop' && x.id === jar.id && x.state === 'break')).toBe(true);
    expect(jar.broken).toBe(true);
    expect(b.board.passable(jar.x, jar.y)).toBe(true);
    expect(e.hp).toBeLessThan(hp);
    const lit = b.props.filter((g) => g.kind === 'grass' && g.fire > 0);
    expect(lit.length).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) b.beat({ kind: 'charge' });
    expect(lit.every((g) => g.fire === -1)).toBe(true);
  });

  it('木栅挡箭：箭射到木栅前就停', () => {
    const b = makeAt('huarong');
    const wall = b.props.find((o) => o.kind === 'wall')!;
    const p = b.player;
    p.x = wall.x; p.y = wall.y + 2; p.facing = 0;
    if (!b.board.passable(p.x, p.y) || !b.board.passable(wall.x, wall.y + 1)) return;
    const e = b.enemies[0];
    e.x = wall.x; e.y = wall.y - 1;
    const a = b.aim(p, b.moves[0], 0);
    expect(a.foes).not.toContain(e);
  });

  it('每位好汉试打都能把关打完（不卡住）', () => {
    for (const h of stage.action!.heroes) {
      const b = make(3, h);
      simGame(b);
      expect(b.status).not.toBe('playing');
    }
  });

  it('多关闯荡：三关连起来，后面的关能用第一关选的好汉打', () => {
    expect(stage.action!.run).toEqual(['action-feiyunpu', 'action-yuanyang']);
    for (const id of stage.action!.run!) {
      const st = rt.stages.find((s) => s.id === id)!;
      expect(st.action!.heroes).toEqual([]);
      const b = ActionBattle.fromStage(compileStage(rt, { ...st, units: st.units.map((u) => (u.side === 'player' ? { ...u, class: 'likui' } : u)) }, files, { seed: 2 }), st.action);
      expect(b.enemies.length).toBe(st.units.filter((u) => u.side === 'enemy').length);
      simGame(b);
      expect(b.status).not.toBe('playing');
    }
  });

  it('多关闯荡：后面的关沿用第一关的招式设定（同一位好汉三关招式、节奏一样）', () => {
    for (const id of stage.action!.run!) {
      const st = rt.stages.find((s) => s.id === id)!;
      expect(st.action!.skillSlots).toBe(stage.action!.skillSlots);
      expect(st.action!.heroMoves).toEqual(stage.action!.heroMoves);
      for (const hero of [11, 14, 'husanniang']) {
        const mk = (x: typeof stage) => ActionBattle.fromStage(compileStage(rt, { ...x, units: x.units.map((u) => (u.side === 'player' ? { ...u, class: hero, level: 20 } : u)) }, files, { seed: 1 }), x.action);
        const a = mk(stage), b = mk(st);
        expect(b.moves.map((m) => m.name)).toEqual(a.moves.map((m) => m.name));
        expect(b.moves.map((_, i) => b.moveTiming(i))).toEqual(a.moves.map((_, i) => a.moveTiming(i)));
      }
    }
  });

  it('多关闯荡：体力、药带到下一关（先回三成），强化叠在规则上', () => {
    let run = newRun(['a', 'b', 'c'], 16, 5);
    const hp = UPGRADES.find((u) => u.id === 'hp')!;
    const cd = UPGRADES.find((u) => u.id === 'cd')!;
    run = advanceRun(run, { hp: 0.4, potions: 2 }, hp);
    expect(run.index).toBe(1);
    expect(run.hp).toBeCloseTo(0.7);
    expect(run.potions).toBe(2);
    run = advanceRun(run, { hp: 0.9, potions: 1 }, cd);
    expect(run.hp).toBe(1);
    expect(run.picked).toEqual(['hp', 'cd']);
    const rules = { ...stage.action!, ...runRules({ ...run, hp: 0.5 }, { ...DEFAULT_ACTION_RULES, ...stage.action! }) };
    const plain = make(1);
    const b = ActionBattle.fromStage(compileStage(rt, { ...stage, units: stage.units.map((u) => (u.side === 'player' ? { ...u, class: 'wusong' } : u)) }, files, { seed: 1 }), rules);
    expect(b.player.stats.maxHp).toBe(Math.round(plain.player.stats.maxHp * 1.2));
    expect(b.player.hp).toBe(Math.round(b.player.stats.maxHp * 0.5));
    expect(b.potions).toBe(1);
    // 招式纯熟：冷却少 1 拍
    const slot = b.moves.findIndex((m, i) => i > 0 && plain.moveTiming(i).cd > 1);
    b.player.mp = b.player.stats.maxMp;
    b.beat({ kind: 'skill', slot });
    expect(b.cooldown(slot)).toBe(plain.moveTiming(slot).cd - 1);
  });

  it('多关闯荡：三选一不重复；体力够多时不给「歇一歇脚」', () => {
    let x = 0;
    const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 30; i++) {
      const offers = offerUpgrades({ ...newRun(['a', 'b'], 1, 5), hp: 0.95 }, rand);
      expect(offers.length).toBe(3);
      expect(new Set(offers.map((u) => u.id)).size).toBe(3);
      expect(offers.some((u) => u.id === 'rest')).toBe(false);
    }
  });
});
