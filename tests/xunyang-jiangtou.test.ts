// 第二十二章「浔阳江头」、第二十三章「江州劫法场」主线版（docs/game-design.md §15.22）。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Battle, type BattleEvent } from '../src/rules/battle.ts';
import { compileStage } from '../src/packs/build.ts';
import { chapterOf, chapterSequence } from '../src/rules/chapters.ts';
import { planAi } from '../src/rules/ai.ts';
import type { Unit } from '../src/rules/unit.ts';
import { loadPackFromDisk } from '../tools/sim-pack.ts';
import { DATA, NodeFiles } from '../tools/sim-lib.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';
import { insertTownIntro, insertTownName } from '../src/packs/towns.ts';

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('第二十二、二十三章 浔阳江头、江州劫法场', () => {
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

  it('章号；单位站在可通行的格子上、互不重叠；剧情里每个 move 都走得到；第二十二章我方不超过 5 人（江州劫法场按外传，负责人 2026-11-19 允许超过）', () => {
    for (const [id, ch] of [['jiangzhou-laocheng', 22], ['dufang', 22], ['pipating', 22], ['xunyanglou', 22], ['zhuangfeng', 22], ['fachang', 24], ['bailongmiao', 24]] as const) {
      expect(chapterOf(`mainline/${id}`)).toBe(ch);
      const s = stage(id), b = new Battle(compileStage(rt, s, files, { seed: 1 }));
      const seen = new Set<string>();
      for (const u of s.units.filter((x) => !x.offstage)) {
        expect(b.board.passable(u.x, u.y), `${id} ${u.id}`).toBe(true);
        if (!u.hidden) { expect(seen.has(`${u.x},${u.y}`), `${id} ${u.id} 重叠`).toBe(false); seen.add(`${u.x},${u.y}`); }
      }
      for (const blk of s.script) for (const op of blk.do) if (op[0] === 'move') expect(b.board.passable(op[2] as number, op[3] as number), `${id} ${op.join()}`).toBe(true);
      if (ch === 22) expect(s.units.filter((u) => u.side === 'player' && !u.offstage).length, id).toBeLessThanOrEqual(5);
    }
  });

  it('大闹清风寨打完（劫囚车）进清风山整备，开放霹雳火秦明第一关的全部我方', () => {
    expect(rt.stages.find((s) => s.id === 'jieqiuche')!.townAfter).toBe(11);
    expect(insertTownName('mainline/yekun')).toBe('清风山整备');
    expect(insertTownIntro('mainline/yekun').map((l) => l.actor)).toEqual(['huarong', 'sj-fugitive', 'wangying']);
  });

  it('有专名的插关城镇都有自己的入城对白，不落到阳谷的宋江、武松对白（负责人 2026-11-23：独龙冈下寨照抄了阳谷）', () => {
    const yanggu = JSON.stringify(insertTownIntro('mainline/shizipo'));
    expect(insertTownIntro('mainline/none')).toEqual([]);
    for (const next of ['mainline/shiyong', 'mainline/yuanyanglou', 'mainline/jieyangzhen', 'mainline/fachang', 'mainline/yekun', 'mainline/zhujiadian', 'mainline/panduolu', 'mainline/ruzhuang']) {
      expect(insertTownName(next), next).not.toBe('阳谷整备');
      expect(JSON.stringify(insertTownIntro(next)), next).not.toBe(yanggu);
    }
    const actors = new Set(rt.stages.find((s) => s.id === 'panduolu')!.units.filter((u) => u.side === 'player' && !u.hidden).map((u) => u.class));
    for (const l of insertTownIntro('mainline/panduolu')) expect(actors.has(l.actor), l.actor).toBe(true);
  });

  it('每个续篇城镇（townAfter）都有入城对白，不留空也不串到别的城镇（负责人 2026-11-23：去城镇的对白放在城镇里）', () => {
    const seq = chapterSequence().map((x) => x.key);
    const seen = new Map<string, string>();
    for (const s of rt.stages.filter((x) => x.townAfter)) {
      const i = seq.indexOf(`mainline/${s.id}`);
      expect(i, s.id).toBeGreaterThanOrEqual(0);
      const next = seq[i + 1];
      const lines = JSON.stringify(insertTownIntro(next));
      expect(insertTownIntro(next).length, next).toBeGreaterThan(0);
      expect(seen.get(lines), next).toBeUndefined();
      seen.set(lines, next);
    }
  });

  it('江州牢城、浔阳楼、佯狂演完就过关；浔阳楼演到蔡九差戴宗拿人，佯狂演装疯被识破、差戴宗上东京，梁山泊整备挪到假信露馅之后', () => {
    expect(open('jiangzhou-laocheng').b.status).toBe('won');
    const x = open('xunyanglou');
    expect(x.b.status).toBe('won');
    expect(text(x.ev)).toContain('捉拿那题反诗');
    const z = open('zhuangfeng');
    expect(z.b.status).toBe('won');
    for (const s of ['玉皇大帝的女婿', '必是诈风', '误写反诗', '投东京']) expect(text(z.ev)).toContain(s);
    expect(text(x.ev)).not.toContain('梁山泊报信');
    expect(stage('xunyanglou').townAfter).toBeUndefined();
    expect(stage('jiaxin').townAfter).toBe(11);
    expect(insertTownName('mainline/fachang')).toBe('梁山泊整备');
  });

  it('赌坊劝架：赌徒只会逃；走到李逵身边就过关；小张乙被打死判负', () => {
    const { b, get } = open('dufang');
    const zy = get('xiaozhangyi'), lk = get('likui');
    expect(zy.ai.mode).toBe(14);
    const plan = planAi(b, get('dutu-1'));
    expect(plan.skill).toBeUndefined();
    const end = plan.path?.at(-1) ?? get('dutu-1');
    const d = (c: { x: number; y: number }) => Math.abs(c.x - lk.x) + Math.abs(c.y - lk.y);
    expect(d(end)).toBeGreaterThanOrEqual(d(get('dutu-1')));
    const sj = get('songjiang'); sj.x = lk.x - 1; sj.y = lk.y; after(b);
    expect(b.status).toBe('won');
    const o = open('dufang');
    kill(o.b, o.get('xiaozhangyi')); after(o.b);
    expect(o.b.status).toBe('lost');
  });

  it('琵琶亭：张顺打到一半体力以下就转水战，李逵被困在水里；宋江等人赶到栈桥中段过关', () => {
    const { b, get } = open('pipating');
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(1);
    const zs = get('zhangshun'), lk = get('likui'), dz = get('daizong');
    // 栈桥中段要画在小地图上：区域区块只设标志 reach，由 { flag: reach } 区块过关
    expect(b.objectiveZones().filter((z) => z.kind === 'goal').map((z) => [z.x1, z.y1, z.x2, z.y2])).toEqual([[5, 10, 8, 11]]);
    expect(zs.present).toBe(true);
    dz.x = 6; dz.y = 10; after(b);
    expect(b.status).toBe('playing');
    zs.hp = Math.floor(zs.stats.maxHp * 0.4); after(b);
    expect(b.isBound(lk)).toBe(true);
    expect([zs.x, zs.y, lk.x, lk.y]).toEqual([4, 15, 5, 15]); // 都上了栈桥边泊着的渔船
    expect(get('songjiang').present).toBe(true);
    expect(get('lan-1').present).toBe(true);
    const sj = get('songjiang'); sj.x = 7; sj.y = 11; after(b);
    expect(b.status).toBe('playing'); // 区域回合结束才算【新】（负责人 2026-11-21）
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(50);
    expect(b.status).toBe('won');
    expect(b.isBound(lk)).toBe(false);
  });

  it('法场主线版：我方可控好汉 12 人，吕方、郭盛、燕顺、杜迁、宋万、王英改友军（负责人 2026-11-28，操作的人太多），李逵跳下来时武龙等客商就动手，阮氏三雄下一回合动手（负责人 2026-11-28）', () => {
    const { b, get, s } = open('fachang');
    expect(s.units.filter((u) => u.side === 'player')).toHaveLength(12);
    for (const id of ['lufang', 'guosheng', 'yanshun', 'duqian', 'songwan', 'wangying', 'shiyong', 'zhengtianshou']) expect(get(id).side, id).toBe('ally');
    // 撤退方向（第 4–9 回合南街）的援兵各队翻倍，右下街口的第 2、3 回合不加
    expect(s.units.filter((u) => u.side === 'enemy' && u.id.endsWith('b')).map((u) => u.id.split('_')[0])).not.toContain('x2');
    // 开场和各回合登场的 76 人，另有 5 个街口各 3 组（每组 4 人）轮着刷出来抢囚车
    expect(s.units.filter((u) => u.side === 'enemy' && !/^r[a-z]\d_\d$/.test(u.id))).toHaveLength(99); // 76 人 + 开场 4 个江州都头、6 个骑兵，第 3、6 回合车前各 6 个拦路骑兵（负责人 2026-11-28），第 9 回合加 1 个兵马都监（2026-11-29）
    expect(s.units.filter((u) => /^r[a-z]\d_\d$/.test(u.id))).toHaveLength(70); // 5 个街口各 3 组 × 4 人 + 车后 5 组 × 2 人
    expect(get('wulong').present).toBe(true);
    expect(get('chaogai').present).toBe(true);
    expect(get('ruanxiaoer').present).toBe(false);
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(1);
    expect(get('ruanxiaoer').present).toBe(true);
    expect(get('huarong').side).toBe('player');
    expect(get('zhugui').side).toBe('ally');
    // 乔装的好汉暴露前算围观：官兵选不到他们
    const guan = b.units.find((u) => u.side === 'enemy' && u.present && u.alive)!;
    const disguised = s.units.flatMap((u, i) => u.id.endsWith('_d') ? [b.units[i]] : []);
    expect(disguised.length).toBe(18);
    for (const d of disguised) expect(b.spectators.has(d.uid)).toBe(true);
    expect(b.foesOf(guan).some((t) => disguised.includes(t))).toBe(false);
  });

  it('法场抢囚车（负责人 2026-11-28）：宋江钉在囚车上不挨打；我方回合结束时车旁好汉多就往江边推，自己人挡路换位置', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    expect(b.cart?.uid).toBe(sj.uid);
    expect(b.isBound(sj)).toBe(true);
    const guan = b.units.find((u) => u.side === 'enemy' && u.present && u.alive)!;
    expect(b.foesOf(guan)).not.toContain(sj);
    // 只留三个好汉站在车旁，前面一格站着自己人（换位置），其余的人都不在场
    for (const u of b.units) if (u !== sj && u.present) { u.present = false; }
    const [lk, cg, hr] = [get('likui'), get('chaogai'), get('huarong')];
    for (const [u, x, y] of [[lk, 40, 13], [cg, 42, 13], [hr, 41, 14]] as const) Object.assign(u, { present: true, alive: true, x, y });
    expect(b.cartView()).toMatchObject({ at: 0, ours: 3, foes: 0 });
    (b as unknown as { cartTick: (w: string) => void }).cartTick('ours');
    expect(b.cartView()!.at).toBe(3); // 多 3 人推 3 格（上限 4 格，负责人 2026-11-29）
    expect([sj.x, sj.y]).toEqual([41, 16]);
    expect([hr.x, hr.y]).toEqual([41, 13]);
    // 车前站着官兵就推不动
    Object.assign(guan, { x: 41, y: 17, present: true, alive: true });
    for (const [u, x, y] of [[lk, 40, 16], [cg, 42, 16], [hr, 40, 15]] as const) Object.assign(u, { x, y });
    const ev = (b as unknown as { out: BattleEvent[] }).out;
    (b as unknown as { cartTick: (w: string) => void }).cartTick('ours');
    expect(b.cartView()!.at).toBe(3);
    expect(ev.some((e) => e.type === 'message' && e.text.includes('推不動'))).toBe(true);
    // 官兵回合结束时官兵多：往回拉，最多 4 格
    for (const u of [lk, cg, hr]) u.present = false;
    const foes = b.units.filter((u) => u.side === 'enemy' && u !== guan).slice(0, 2);
    for (const [u, x, y] of [[foes[0], 40, 17], [foes[1], 42, 17]] as const) Object.assign(u, { x, y, present: true, alive: true });
    (b as unknown as { cartTick: (w: string) => void }).cartTick('enemy');
    expect(b.cartView()!.at).toBe(0);
  });

  it('法场抢囚车：推到江边过关；好汉全倒下才输（车上的宋江不算）', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    const end = b.cart!.route.length - 1;
    (b as unknown as { cartAt: number }).cartAt = end - 1;
    Object.assign(sj, b.cart!.route[end - 1]);
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    const lk = get('likui');
    Object.assign(lk, { present: true, alive: true, x: sj.x - 1, y: sj.y });
    (b as unknown as { cartTick: (w: string) => void }).cartTick('ours');
    expect(b.status).toBe('won');
    const o = open('fachang');
    for (const u of o.b.units) if (u.side === 'player' && u !== o.get('songjiang')) u.alive = false;
    after(o.b);
    expect(o.b.status).toBe('lost');
  });

  it('法场抢囚车 AI：官兵先挑车旁能打到人的位置', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    const lk = get('likui');
    Object.assign(lk, { present: true, alive: true, x: 40, y: 14 });
    const g = b.units.find((u) => u.side === 'enemy' && b.data.classes[u.classId] && u.ai.mode === 0)!;
    Object.assign(g, { present: true, alive: true, x: 37, y: 15 });
    const plan = planAi(b, g);
    const end = plan.path?.at(-1) ?? g;
    expect(b.nextToCart(end)).toBe(true);
    expect(plan.target).toBe(lk);
  });

  it('法场抢囚车：戴宗开场也关在囚车里，李逵走到身边就放出来、当回合能动；李逵没有额外防御', () => {
    const { b, get, ev } = open('fachang');
    const dz = get('daizong'), lk = get('likui');
    expect(b.isBound(dz)).toBe(true);
    expect(b.prisonCarts.has(dz.uid)).toBe(true);
    expect(lk.buffs).toHaveLength(0);
    expect(text(ev)).not.toContain('神行法');
    const out = b.move(lk, dz.x, dz.y + 1);
    expect(b.isBound(dz)).toBe(false);
    expect(b.canAct(dz)).toBe(true);
    expect(out.some((e) => e.type === 'status' && e.uid === dz.uid && e.text === '解開')).toBe(true);
  });

  it('法场抢囚车 AI：车旁已有 4 个官兵时，别的官兵不再去挤车，改打车旁的好汉或打得到的人', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    const guards = b.units.filter((u) => u.side === 'enemy' && u.ai.mode === 0).slice(0, 5);
    for (const [k, [x, y]] of [[40, 12], [42, 12], [40, 13], [42, 13]].entries()) Object.assign(guards[k], { present: true, alive: true, x, y });
    const lk = get('likui');
    Object.assign(lk, { present: true, alive: true, x: 36, y: 13 });
    const g = guards[4];
    Object.assign(g, { present: true, alive: true, x: 33, y: 13 });
    const plan = planAi(b, g);
    expect(plan.target).toBe(lk);
  });

  it('法场抢囚车 AI：官兵不站在囚车往回拉的路上，站在那里的也会让开（负责人 2026-11-28）', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    (b as unknown as { cartAt: number }).cartAt = 2;
    Object.assign(sj, b.cart!.route[2]);
    const back = [b.cart!.route[1], b.cart!.route[0]].map((c) => `${c.x},${c.y}`);
    const lk = get('likui');
    // 李逵站在退路尽头：只有退路那一格既挨着车又打得到他
    Object.assign(lk, { present: true, alive: true, ...b.cart!.route[0] });
    const guards = b.units.filter((u) => u.side === 'enemy' && u.ai.mode === 0).slice(0, 2);
    Object.assign(guards[0], { present: true, alive: true, x: sj.x, y: sj.y - 1 });
    Object.assign(guards[1], { present: true, alive: true, x: sj.x, y: sj.y - 4 });
    for (const g of guards) {
      const end = planAi(b, g).path?.at(-1) ?? g;
      expect(back).not.toContain(`${end.x},${end.y}`);
      expect(b.nextToCart(end)).toBe(true);
    }
  });

  it('法场抢囚车 AI：友军照常打敌人，但不站在囚车往前要走的两格上（负责人 2026-11-28）', () => {
    const { b, get } = open('fachang');
    const sj = get('songjiang');
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    const ahead = [b.cart!.route[1], b.cart!.route[2]].map((c) => `${c.x},${c.y}`);
    const gs = get('guosheng');
    Object.assign(gs, { present: true, alive: true, ...b.cart!.route[2] });
    const g = b.units.find((u) => u.side === 'enemy' && u.ai.mode === 0)!;
    Object.assign(g, { present: true, alive: true, x: b.cart!.route[3].x, y: b.cart!.route[3].y });
    const plan = planAi(b, gs);
    const end = plan.path?.at(-1) ?? gs;
    expect(ahead).not.toContain(`${end.x},${end.y}`);
    expect(plan.target).toBe(g);
  });

  it('法场抢囚车：第 6 回合在囚车前方 5、7 格出一队 6 个拦路骑兵，行列各隔一格（负责人 2026-11-28 / 11-29）', () => {
    const { b, get, s } = open('fachang');
    const sj = get('songjiang');
    for (const u of b.units) if (u !== sj && u.present) u.present = false;
    (b as unknown as { cartAt: number }).cartAt = 10;
    Object.assign(sj, b.cart!.route[10]);
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(5);
    const qg = s.units.flatMap((u, i) => (/^qg\d$/.test(u.id) ? [b.units[i]] : []));
    expect(qg.filter((u) => u.present)).toHaveLength(6);
    const want = [15, 17].flatMap((k) => [-2, 0, 2].map((dx) => ({ x: b.cart!.route[k].x + dx, y: b.cart!.route[k].y })));
    for (const c of want) expect(qg.some((u) => u.x === c.x && u.y === c.y)).toBe(true);
  });

  it('法场抢囚车：两队拦路骑兵互不相邻（含斜角），一招范围技能清不掉一整队（负责人 2026-11-29）', () => {
    const { b, s } = open('fachang');
    const qf = s.units.flatMap((u, i) => (/^qf\d$/.test(u.id) ? [b.units[i]] : []));
    expect(qf).toHaveLength(6);
    for (const a of qf) for (const c of qf) if (a !== c) expect(Math.max(Math.abs(a.x - c.x), Math.abs(a.y - c.y))).toBeGreaterThanOrEqual(2);
  });

  it('法场抢囚车：每回合开始在囚车后方约 5 格补 2 个官兵（负责人 2026-11-28）', () => {
    const { b, get, s } = open('fachang');
    const sj = get('songjiang');
    (b as unknown as { cartAt: number }).cartAt = 10;
    Object.assign(sj, b.cart!.route[10]);
    const back = b.cart!.route[5];
    const rb = s.units.flatMap((u, i) => (/^rb\d_\d$/.test(u.id) ? [b.units[i]] : []));
    expect(rb.filter((u) => u.present)).toHaveLength(0);
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(3);
    const up = rb.filter((u) => u.present);
    expect(up).toHaveLength(2);
    for (const u of up) expect(Math.abs(u.x - back.x) + Math.abs(u.y - back.y)).toBeLessThanOrEqual(2);
  });

  it('法场：囚车还在起点时，车后补的兵往法场北边让开，离车 4 格以上（负责人 2026-11-28）', () => {
    const { b, s } = open('fachang');
    const cart = b.cart!.route[0];
    const rb = s.units.flatMap((u, i) => (/^rb\d_\d$/.test(u.id) ? [b.units[i]] : []));
    (b as unknown as { runTurnTriggers: (n: number) => void }).runTurnTriggers(2);
    const up = rb.filter((u) => u.present);
    expect(up).toHaveLength(2);
    for (const u of up) expect(Math.abs(u.x - cart.x) + Math.abs(u.y - cart.y)).toBeGreaterThanOrEqual(4);
  });

  it('法场：乔装的好汉和登场位置都不站在囚车要走的路上（负责人 2026-11-28）', () => {
    const { b, s } = open('fachang');
    const route = new Set(b.cart!.route.slice(1).map((c) => `${c.x},${c.y}`));
    for (const u of s.units) if (u.side !== 'enemy' && route.has(`${u.x},${u.y}`)) throw new Error(`${u.id} 开场站在车路上`);
    for (const u of b.units) if (u.side !== 'enemy' && u.present && route.has(`${u.x},${u.y}`)) throw new Error(`${u.name} 站在车路上`);
  });

  it('白龙庙主线版：可控好汉 19 人（负责人 2026-11-29：宋万、王英、朱武、陈达、阮小七、林冲、黄信、鲁智深改友军）；武龙开场就在庙旁；新做的穆弘等人用主线职业', () => {
    const { get, s } = open('bailongmiao');
    expect(s.units.filter((u) => u.side === 'player')).toHaveLength(19);
    for (const id of ['songwan', 'wangying', 'zhuwu', 'chenda', 'ruanxiaoqi', 'linchong', 'huangxin', 'luzhishen']) expect(get(id).side, id).toBe('ally');
    for (const id of ['baisheng', 'duqian', 'yangzhi', 'qinming', 'yangchun']) expect(get(id).side, id).toBe('player');
    expect(get('lijun').side).toBe('player');
    expect(get('zhangshun').side).toBe('ally');
    expect(get('wulong').present).toBe(true);
    for (const id of ['muhong', 'muchun', 'xueyong', 'tongwei', 'tongmeng', 'lili', 'lijun', 'zhangheng', 'zhangshun']) expect(s.units.find((u) => u.id === id)!.class, id).toBe(id);
  });
  it('白龙庙：都监亲随每回合带一名大头目，步军、马军交替；地图边的援兵少量带弓弩都头（负责人 2026-11-29）', () => {
    const s = stage('bailongmiao');
    for (let t = 1; t <= 20; t++) expect(s.units.find((u) => u.id === `boss-support-${t}-3`)!.class, String(t)).toBe(t % 2 ? 'qibing-chief' : 'guanbing-chief');
    // 都监左右两名大头目保镖，固守不出
    expect(s.units.filter((u) => u.id.startsWith('bodyguard-')).map((u) => [u.class, u.ai])).toEqual([['guanbing-chief', 3], ['qibing-chief', 3]]);
    const bows = s.units.filter((u) => u.class === 'gongshou');
    expect(bows.length).toBeGreaterThanOrEqual(4);
    expect(bows.length).toBeLessThanOrEqual(8);
  });
});
