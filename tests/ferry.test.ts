// 夺渡口（白龙庙，负责人 2026-11-28，docs/game-design.md §15.23.1）：回合末 3×3 比人数定归属、占着的一边刷兵、
// 援军点数招好汉、到齐后复活、占齐三处加刷马军；AI 17 守渡 / 夺渡、AI 18 都监亲随
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { planAi, takeFerry } from '../src/rules/ai.ts';
import { inZone, zoneDist } from '../src/rules/ferry.ts';
import { attackRange } from '../src/rules/unit.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';
import type { Unit } from '../src/rules/unit.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('白龙庙夺渡口', () => {
  useDiskCustomMaps();
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = rt.stages.find((s) => s.id === 'bailongmiao')!;
  const ids = stage.units.map((u) => u.id);
  const make = () => {
    const b = new Battle(compileStage(rt, stage, files, { seed: 1 }));
    b.begin();
    return b;
  };
  const byId = (b: Battle, id: string) => b.units[ids.indexOf(id)];
  /** 把渡口里的人都挪走（敌人挪去地图角落藏起来），再放几个我方的人进去 */
  const seize = (b: Battle, zone: number, heroes: Unit[]) => {
    const z = b.ferries!.zones[zone];
    for (const u of b.active()) if (u.side === 'enemy' && inZone(z, u)) u.present = false;
    const cells: { x: number; y: number }[] = [];
    for (let y = z.y1; y <= z.y2; y++) for (let x = z.x1; x <= z.x2; x++) cells.push({ x, y });
    heroes.forEach((u, k) => { u.x = cells[k].x; u.y = cells[k].y; });
  };
  const tickOf = (b: Battle) => () => (b as unknown as { ferryTick(): void }).ferryTick();
  const spawn = (b: Battle, side: 'ally' | 'enemy') => (b as unknown as { ferrySpawn(s: string): void }).ferrySpawn(side);
  const heroes = (b: Battle) => b.active().filter((u) => u.side === 'player' && !u.name.includes('宋江'));

  it('开场三处渡口都在官军手里，援军按点数来', () => {
    const b = make();
    expect(b.ferries!.zones.map((z) => z.name)).toEqual(['庙前渡', '北塘渡', '东湾渡']);
    expect(b.ferry!.owner).toEqual(['enemy', 'enemy', 'enemy']);
    expect(b.ferryInfo()).toMatchObject({ points: 0, held: 0, next: { at: 2 } });
    expect(b.objectiveZones().filter((z) => z.kind === 'ferryFoe')).toHaveLength(3);
    // 开场守渡口的官军有任务字样
    const g = b.active().find((u) => u.side === 'enemy' && u.ai.mode === 17)!;
    expect(b.ferryTaskLabel(g)?.short).toBe('守');
  });

  it('夺渡的兵离渡口还远时，顺路打得到人就顺道打，要往回走才打得到的不打', () => {
    const b = make();
    const z = b.ferries!.zones[0];
    const u = b.active().find((x) => x.side === 'enemy' && x.ai.mode === 17 && attackRange(x, b.data)[1] === 1)!;
    const h = heroes(b)[0];
    for (const x of b.active()) if (x !== u && x !== h) x.present = false;
    u.x = 24; u.y = 51;
    h.x = 19; h.y = 51; // 在去渡口的路上
    expect(takeFerry(b, u, z).target).toBe(h);
    h.x = 31; h.y = 51; // 在背后，要往回走才打得到（原地掷枪也够不着）
    expect(takeFerry(b, u, z).target).toBeUndefined();
  });

  it('我方回合一结束就判归属：占下的渡口敌方回合开始不刷官兵', () => {
    const b = make();
    seize(b, 0, heroes(b).slice(0, 3));
    const garrison = new Set(b.active().filter((u) => u.side === 'enemy').map((u) => u.uid));
    for (const u of b.active().filter((x) => x.side === 'player')) if (b.canAct(u)) b.defend(u);
    const ev = b.endPlayerPhase();
    expect(ev.some((e) => e.type === 'ferry' && e.zone === 0 && e.owner === 'ours')).toBe(true);
    const pool = new Set(b.ferries!.pools.enemy[0]);
    const spawned = b.units.filter((u) => !garrison.has(u.uid) && pool.has(u.uid) && u.present);
    expect(spawned).toHaveLength(0);
  });

  it('回合末我方人多就夺下渡口：攒点、刷梁山喽啰，攒够了庙旁来援军', () => {
    const b2 = make();
    seize(b2, 0, heroes(b2).slice(0, 3));
    // 直接结算（不让敌人行动）；刷兵在友军 / 敌方回合开始时
    tickOf(b2)();
    expect(b2.ferry!.owner[0]).toBe('ours');
    spawn(b2, 'ally');
    spawn(b2, 'enemy');
    expect(b2.ferry!.points).toBe(1);
    expect(byId(b2, 'ruanxiaoer').present).toBe(false);
    const louluo = b2.active().filter((u) => u.side === 'ally' && u.name === '梁山喽啰');
    expect(louluo.length).toBeGreaterThanOrEqual(1);
    expect(louluo.length).toBeLessThanOrEqual(2);
    expect(b2.ferryTaskLabel(louluo[0])?.text).toBe('守·庙前渡');
    // 官军占着的渡口每回合刷官兵，同一渡口同时最多 4 个
    const spawned = b2.active().filter((u) => ids[u.uid].startsWith('ferry-enemy-1-'));
    expect(spawned.length).toBeGreaterThanOrEqual(1);
    // 援军随机落在一处渡口旁，落在官军渡口时可能当场多夺一处，点数按占着的渡口数加
    (b2 as unknown as { ferryTick(): void }).ferryTick();
    // 2 点：阮氏三雄等梁山弟兄来援（开场只有庙旁几个人）
    expect(byId(b2, 'ruanxiaoer').present).toBe(true);
    while (b2.ferry!.points < 5) (b2 as unknown as { ferryTick(): void }).ferryTick();
    // 5 点：清风山众好汉登场
    expect(byId(b2, 'yanshun').present).toBe(true);
    expect(byId(b2, 'huangxin').present).toBe(true);
    expect(b2.ferryInfo()!.next!.at).toBe(b2.ferry!.points >= 12 ? 16 : b2.ferry!.points >= 9 ? 12 : 9);
  });

  it('好汉援军只在我方渡口登场，没有就等；有几处时换一处', () => {
    const b = make();
    const tick = tickOf(b);
    b.ferry!.points = 2;
    tick();
    expect(byId(b, 'ruanxiaoer').present).toBe(false);
    seize(b, 1, heroes(b).slice(0, 3));
    tick();
    const r = byId(b, 'ruanxiaoer');
    expect(r.present).toBe(true);
    expect(zoneDist(b.ferries!.zones[1], r)).toBeLessThanOrEqual(3);
    // 两处在手：清风山那拨换另一处（庙前渡）
    seize(b, 0, heroes(b).slice(3, 6));
    b.ferry!.points = 4;
    tick();
    const y = byId(b, 'yanshun');
    expect(y.present).toBe(true);
    expect(zoneDist(b.ferries!.zones[0], y)).toBeLessThanOrEqual(3);
  });

  it('守满 3 人后新刷的兵去进攻；人数一样多不换主人', () => {
    const b = make();
    seize(b, 0, heroes(b).slice(0, 3));
    const tick = tickOf(b);
    for (let k = 0; k < 4; k++) { tick(); spawn(b, 'ally'); }
    const mine = b.active().filter((u) => ids[u.uid].startsWith('ferry-ours-0-'));
    expect(mine.length).toBe(4);
    expect(mine.filter((u) => b.ferry!.role[u.uid] === 'd').length).toBe(3);
    const raider = mine.find((u) => b.ferry!.role[u.uid] === 'a')!;
    expect(b.ferryTaskLabel(raider)?.short).toBe('夺');
    // 一样多：归属不变
    const z = b.ferries!.zones[0];
    const n = b.ferryCount(0);
    expect(n.ours).toBeGreaterThan(0);
    for (const u of b.active()) if (u.side !== 'enemy' && inZone(z, u)) u.present = false;
    tick();
    expect(b.ferry!.owner[0]).toBe('ours');
  });

  it('AI 17 守渡的官军附近没人时不出渡口，AI 18 亲随在我方有渡口时去夺', () => {
    const b = make();
    const g = b.active().find((u) => u.side === 'enemy' && u.ai.mode === 17 && b.ferry!.home[u.uid] === 1)!;
    const plan = planAi(b, g);
    const end = plan.path?.at(-1) ?? g;
    // 只往自己的渡口走（能穿过待命的同伴，可能走进渡口里），不出渡口
    expect(zoneDist(b.ferries!.zones[1], end)).toBeLessThanOrEqual(1);
    const boss = b.active().find((u) => u.ai.mode === 18)!;
    expect(b.ferryTask(boss)).toBeNull();
    seize(b, 0, heroes(b).slice(0, 3));
    (b as unknown as { ferryTick(): void }).ferryTick();
    expect(b.ferryTask(boss)).toEqual({ kind: 'take', zone: 0 });
  });

  it('占齐三处：都监身边加刷马军；援军到齐后攒点复活倒下的好汉；撑满 40 回合要有两处渡口', () => {
    const b = make();
    const hs = heroes(b);
    seize(b, 0, hs.slice(0, 3));
    seize(b, 1, hs.slice(3, 5));
    seize(b, 2, hs.slice(5, 7));
    const tick = tickOf(b);
    tick();
    expect(b.ferry!.owner).toEqual(['ours', 'ours', 'ours']);
    expect(b.active().filter((u) => ids[u.uid].startsWith('ferry-allheld-'))).toHaveLength(0);
    spawn(b, 'enemy');
    expect(b.active().filter((u) => ids[u.uid].startsWith('ferry-allheld-'))).toHaveLength(6);
    expect((b as unknown as { flags: Set<number> }).flags.size).toBeGreaterThan(0);
    // 援军到齐（20 点）后每再攒 2 点复活一个（负责人 2026-11-29，原 5 点）
    const dead = byId(b, 'liutang');
    for (let k = 0; k < 7; k++) tick();
    expect(b.ferry!.points).toBe(24);
    expect(b.ferryInfo()!.next).toEqual({ at: 22, name: '复活两位倒下的友军好汉' });
    dead.alive = false;
    dead.present = false;
    expect(b.ferryInfo()!.next).toEqual({ at: 22, name: '复活一位倒下的好汉' });
    tick();
    expect(dead.alive).toBe(true);
    expect(dead.hp).toBe(dead.stats.maxHp);
    expect(b.ferryInfo()!.next!.at).toBe(24);
  });

  it('援军到齐后我方好汉都活着时，攒够点数复活两位倒下的友军好汉（等级高的先，负责人 2026-12-01）', () => {
    const b = make();
    const hs = heroes(b);
    seize(b, 0, hs.slice(0, 3));
    seize(b, 1, hs.slice(3, 5));
    seize(b, 2, hs.slice(5, 7));
    const tick = tickOf(b);
    for (let k = 0; k < 8; k++) tick();
    expect(b.ferry!.points).toBe(24);
    expect(b.units.filter((u) => u.side === 'player' && !u.alive)).toHaveLength(0);
    const lin = byId(b, 'linchong'), lu = byId(b, 'luzhishen'), zhu = byId(b, 'zhugui');
    expect(lin.side).toBe('ally');
    for (const u of [lin, lu, zhu]) { u.alive = false; u.present = false; }
    const lo = Math.min(lin.level, lu.level, zhu.level);
    const revived0 = b.ferry!.revived ?? 0;
    tick();
    expect(b.ferry!.revived).toBe(revived0 + 1);
    const back = [lin, lu, zhu].filter((u) => u.alive);
    expect(back).toHaveLength(2);
    // 剩下没救回的是等级最低的那个（同级时随排序）
    expect([lin, lu, zhu].find((u) => !u.alive)!.level).toBe(lo);
  });
  it('守渡的官兵让去夺渡 / 出击的自己人穿过，不会把他们堵死在渡口里（负责人 2026-11-29）', () => {
    const b = make();
    const guard = b.active().find((u) => b.ferryTask(u)?.kind === 'hold' && b.ferryTask(u)?.zone === 0)!;
    const other = b.active().find((u) => u.side === 'enemy' && u !== guard && !b.ferryTask(u))!;
    const st = b.ferry!;
    for (const u of b.active()) if (u !== guard && u !== other && Math.abs(u.y - 50) <= 1 && u.x >= 14 && u.x <= 19) { u.present = false; }
    guard.x = 16; guard.y = 50;
    other.x = 15; other.y = 50;
    // 守渡的刚出过手（不是待命）：没有渡口任务的（本阵）照旧被挡
    guard.standby = false;
    expect(b.reachOf(other, 2).has('17,50')).toBe(false);
    // 去夺渡口的能穿过守渡的，但不能停在他身上
    st.owner[2] = 'ours';
    other.ai.mode = 18;
    expect(b.ferryTask(other)?.kind).toBe('take');
    expect(b.reachOf(other, 2).has('17,50')).toBe(true);
    expect(b.reachOf(other, 2).has('16,50')).toBe(false);
    // 守渡的不在守了，就照旧挡路
    const home = st.home[guard.uid];
    delete st.home[guard.uid];
    expect(b.reachOf(other, 2).has('17,50')).toBe(false);
    st.home[guard.uid] = home;
  });
  it('敌方回合刷完兵后，都监从没任务的戒备兵 / 亲随里就近派人去夺我方渡口（刚丢 3–6 个，之后每回合 2 个）；有任务、在进攻的不再派', () => {
    const b = make();
    const dispatch = () => (b as unknown as { ferryDispatch(): void }).ferryDispatch();
    seize(b, 1, heroes(b).slice(0, 3));
    tickOf(b)();
    expect(b.ferry!.owner[1]).toBe('ours');
    const attackers = b.active().filter((u) => u.side === 'enemy' && u.ai.mode === 0);
    dispatch();
    const sent = b.active().filter((u) => b.ferry!.sent?.[u.uid]);
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(sent.length).toBeLessThanOrEqual(6);
    for (const u of sent) {
      expect(u.ai.mode).toBe(17);
      expect(b.ferryTask(u)).toEqual({ kind: 'take', zone: 1 });
      expect(ids[u.uid]).not.toBe('dujian');
    }
    // 之后仍在我方手里每回合再派 2 个，已派的不变；主动进攻的不派
    dispatch();
    const sent2 = b.active().filter((u) => b.ferry!.sent?.[u.uid]);
    expect(sent2.length).toBe(sent.length + 2);
    for (const u of sent) expect(b.ferryTask(u)?.zone).toBe(1);
    for (const u of attackers) expect(b.ferry!.sent?.[u.uid]).toBeUndefined();
  });
});
