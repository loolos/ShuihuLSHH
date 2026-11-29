// 第三十六章「时迁盗甲」（docs/game-design.md §15.37）：过场汤隆献计、潜行关鼓上蚤夜盗金甲、过场汤隆赚徐宁上山。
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

describe.skipIf(!fs.existsSync(path.join(DATA, 'Data/Human.hum')))('第三十六章 时迁盗甲', () => {
  useDiskCustomMaps();
  const rt = loadPackFromDisk('mainline'), files = new NodeFiles(DATA);
  const stage = (id: string) => rt.stages.find((s) => s.id === id)!;
  const open = (id: string) => {
    const s = stage(id), b = new Battle(compileStage(rt, s, files, { seed: 1 }));
    const ev: BattleEvent[] = [...b.begin()];
    return { s, b, ev, get: (uid: string) => b.units[s.units.findIndex((u) => u.id === uid)] };
  };
  const after = (b: Battle) => (b as unknown as { afterAction: () => void }).afterAction();
  const put = (b: Battle, u: Unit, x: number, y: number) => {
    u.x = x; u.y = y;
    after(b);
  };
  const text = (ev: BattleEvent[]) => ev.filter((e) => e.type === 'say' || e.type === 'narrate').map((e) => ('text' in e ? e.text : '')).join('');
  /** 我方回合直接结束，友军、敌方行动完，回到下一个我方回合 */
  const pass = (b: Battle) => b.endPlayerPhase();

  it('章号 36；单位站在可通行的格子上、互不重叠；只有时迁一个我方', () => {
    for (const id of ['xianji', 'daojia', 'shijia', 'zhuigan', 'zhuanxuning']) {
      expect(chapterOf(`mainline/${id}`)).toBe(36);
      const s = stage(id), b = new Battle(compileStage(rt, s, files, { seed: 1 }));
      const seen = new Set<string>();
      for (const u of s.units.filter((x) => !x.offstage)) {
        if (!u.hidden) {
          expect(b.board.passable(u.x, u.y), `${id} ${u.id}`).toBe(true);
          expect(seen.has(`${u.x},${u.y}`), `${id} ${u.id} 重叠`).toBe(false);
          seen.add(`${u.x},${u.y}`);
        }
      }
    }
    expect(stage('daojia').units.filter((u) => u.side === 'player').map((u) => u.id)).toEqual(['shiqian']);
  });

  it('起疑：起疑范围里先起疑、不算发现；学鼠叫消掉疑心；警戒范围里照样发现', () => {
    const { b, get } = open('daojia');
    const sq = get('shiqian'), y1 = get('yahuan1');
    // 丫鬟在外间朝 −x 看：4 格外起疑
    put(b, sq, 2, 7);
    expect(b.alerts[y1.uid]).toEqual({ x: 2, y: 7 });
    expect(Object.keys(b.spotters)).toEqual([]);
    const shu = b.skillsOf(sq).find((m) => m.skill.calm)!;
    expect(shu).toBeTruthy();
    expect(b.affected(sq, shu.skill, y1).map((t) => t.uid)).toEqual([y1.uid]);
    const ev = b.useSkill(sq, shu.skill, { x: y1.x, y: y1.y });
    expect(text(ev)).toContain('老鼠');
    expect(b.alerts[y1.uid]).toBeUndefined();
    expect(Object.keys(b.spotters)).toEqual([]);
    // 走到丫鬟眼前两格：发现
    put(b, sq, 3, 8);
    expect(Object.keys(b.spotters)).toContain(String(y1.uid));
  });

  it('视线被墙挡住；柏树下、博风板边谁也看不见', () => {
    const { b, get } = open('daojia');
    const xy1 = get('xy1');
    // 院墙里面隔着墙：巷子里的禁军看不见
    expect(b.sees({ x: 6, y: 24, facing: 0 }, { x: 6, y: 21 }, 6)).toBe(false);
    expect(b.sees({ x: 6, y: 26, facing: 0 }, { x: 6, y: 24 }, 6)).toBe(true);
    expect(b.sees({ x: 4, y: 25, facing: 1 }, { x: 1, y: 25 }, 6)).toBe(false);
    expect(b.sees({ x: 3, y: 6, facing: 1 }, { x: 1, y: 6 }, 6)).toBe(false);
    expect(xy1.present).toBe(true);
  });

  it('起了疑没被消掉：轮到他时走过去查看', () => {
    const { b, get } = open('daojia');
    const sq = get('shiqian'), y1 = get('yahuan1');
    put(b, sq, 2, 7);
    expect(b.alerts[y1.uid]).toBeTruthy();
    put(b, sq, 1, 6); // 躲进博风板边
    pass(b);
    expect(y1.x !== 5 || y1.y !== 8).toBe(true);
    expect(b.alerts[y1.uid]).toBeUndefined();
    expect(b.status).toBe('playing');
  });

  it('整关流程：躲上博风板 → 三更 → 四更徐宁出门 → 解皮匣、娘子起疑、学鼠叫 → 出班门过关', () => {
    const { b, get } = open('daojia');
    const sq = get('shiqian'), xu = get('xuning'), nz = get('niangzi');
    expect(b.board.passable(11, 23)).toBe(false);
    // 先翻堂屋、厢房两处都没有（负责人 2026-11-28），没翻完上博风板不算躲好
    put(b, sq, 1, 6);
    expect((b as unknown as { flags: Set<number> }).flags.size).toBe(0);
    const ev0: BattleEvent[] = [];
    const at = (x: number, y: number) => { sq.x = x; sq.y = y; ev0.push(...((b as unknown as { afterAction: () => BattleEvent[] }).afterAction() ?? [])); };
    at(21, 1); at(9, 1);
    expect(b.status).toBe('playing');
    put(b, sq, 1, 6);
    // 回合结束躲好：听见夫妻说话，接着下回合开始三更；再下回合开始四更
    let ev = pass(b);
    expect(text(ev)).toContain('明日正是天子驾幸龙符宫');
    expect(text(ev)).toContain('梁上皮匣');
    expect(text(ev)).toContain('三更');
    expect(text(ev)).not.toContain('捱到四更');
    ev = pass(b);
    expect(text(ev)).toContain('捱到四更');
    expect(b.board.passable(11, 23)).toBe(true);
    // 徐宁出门快些（负责人 2026-11-28）：四更以后几回合就出了班门
    for (let i = 0; i < 5 && xu.present; i++) pass(b);
    expect(xu.present).toBe(false);
    expect(b.status).toBe('playing');
    // 皮匣
    const move0 = sq.stats.move;
    put(b, sq, 1, 1);
    expect(b.alerts[nz.uid]).toBeTruthy();
    expect(sq.stats.move).toBe(move0 - 2);
    const shu = b.skillsOf(sq).find((m) => m.skill.calm)!;
    b.useSkill(sq, shu.skill, { x: nz.x, y: nz.y });
    expect(b.alerts[nz.uid]).toBeUndefined();
    // 出班门（回合结束时）
    for (const t of b.units) if (t.side === 'enemy' && t !== nz) { t.present = false; }
    put(b, sq, 22, 25);
    pass(b);
    expect(b.status).toBe('won');
  });

  it('解了皮匣不学鼠叫：轮到娘子她就惊醒，判负', () => {
    const { b, get } = open('daojia');
    const sq = get('shiqian'), xu = get('xuning');
    put(b, sq, 21, 1); put(b, sq, 9, 1); put(b, sq, 1, 6);
    pass(b); pass(b);
    for (let i = 0; i < 12 && xu.present; i++) pass(b);
    put(b, sq, 1, 1);
    pass(b);
    expect(b.status).toBe('lost');
  });

  it('徐宁过场入队；汤隆献计里吴用派时迁', () => {
    expect(stage('zhuanxuning').units.find((u) => u.id === 'xuning')!.side).toBe('player');
    const { ev } = open('xianji');
    expect(text(ev)).toContain('雁翎砌就圈金甲');
  });
  it('赚徐宁分三处演（负责人 2026-11-28）：徐宁家、东京往山东路上、梁山聚义厅；过场演完就过关', () => {
    expect(stage('shijia').map).toMatchObject({ custom: 'jinqiangban' });
    expect(stage('zhuigan').map).toMatchObject({ custom: 'shandong-lu' });
    expect(stage('zhuanxuning').map).toMatchObject({ base: 'Act14-2' });
    for (const id of ['xianji', 'shijia', 'zhuigan', 'zhuanxuning']) {
      const { b, ev } = open(id);
      expect(b.status, id).toBe('won');
      // 过场里每个 move 都走到了（没被挡住停在半路）
      const s = stage(id);
      const last = new Map<string, [number, number]>();
      for (const blk of s.script) for (const op of blk.do as unknown[][]) if (op[0] === 'move') last.set(op[1] as string, [op[2] as number, op[3] as number]);
      for (const [id2, [x, y]] of last) {
        const u = b.units[s.units.findIndex((x2) => x2.id === id2)];
        if (u.present) expect([u.x, u.y], `${id} ${id2}`).toEqual([x, y]);
      }
      expect(ev.some((e) => e.type === 'say'), id).toBe(true);
    }
    expect(text(open('zhuigan').ev)).toContain('白粉圈');
    expect(text(open('zhuigan').ev)).toContain('铁叫子乐和');
    // 武龙吐槽又使断人退路的手段（负责人 2026-11-28）
    expect(text(open('zhuanxuning').ev)).toContain('怎么又是这一手');
  });
});
