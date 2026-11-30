import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '../src/rules/battle.ts';
import { atStepRun, batchLength, walkBatch } from '../src/game/event-batch.ts';

const status = (uid: number, text = '收手'): BattleEvent => ({ type: 'status', uid, text });
const look = (uid: number): BattleEvent => ({ type: 'look', uid, classId: 1 });
const msg: BattleEvent = { type: 'message', text: 'x' };

describe('连着的状态变化一起播放', () => {
  it('多人收手（状态 + 换样子）合成一批', () => {
    const ev = [status(1), look(1), status(2), look(2), status(3), look(3), msg];
    expect(batchLength(ev, 0)).toBe(6); // 尾巴上的文字不算进来
  });
  it('只有一个人不成批', () => {
    expect(batchLength([status(1), look(1), msg], 0)).toBe(0);
  });
  it('同一个人再出现同一种事件就断开', () => {
    expect(batchLength([status(1), status(2), status(1)], 0)).toBe(2);
  });
  it('对白打断一批', () => {
    const say: BattleEvent = { type: 'say', uid: 1, speaker: 'a', text: 'b' };
    expect(batchLength([status(1), say, status(2)], 0)).toBe(0);
  });
  it('群体回复的数字一起弹，中间夹的状态条更新不打断', () => {
    const ev: BattleEvent[] = [
      { type: 'hp', uid: 1, hp: 9, mp: 0, delta: 3, text: '回復' },
      { type: 'hp', uid: 9, hp: 9, mp: 0, delta: 0 },
      { type: 'hp', uid: 2, hp: 9, mp: 0, delta: 3, text: '回復' },
    ];
    expect(batchLength(ev, 0)).toBe(3);
  });
  it('几个人一起倒下，中间的战败文字、银子不打断', () => {
    expect(batchLength([{ type: 'die', uid: 1 }, msg, msg, { type: 'die', uid: 2 }], 0)).toBe(4);
  });
  it('剧本走位一起走，战斗里的移动照旧一个个', () => {
    const mv = (uid: number, script?: boolean): BattleEvent => ({ type: 'move', uid, path: [{ x: 0, y: 0 }, { x: 0, y: 1 }], facing: 2, script });
    expect(batchLength([mv(1, true), mv(2, true), mv(3, true)], 0)).toBe(3);
    expect(batchLength([mv(1), mv(2)], 0)).toBe(0);
    // 走位和之后的绑缚不混在一批
    expect(batchLength([mv(1, true), mv(2, true), status(1, '被綁')], 0)).toBe(2);
  });
  it('一起倒地的动作合成一批，你来我往的对打不合', () => {
    const act = (uid: number, action: 'attack' | 'hurt' | 'defend'): BattleEvent => ({ type: 'act', uid, action, facing: 0 });
    expect(batchLength([act(1, 'hurt'), act(2, 'hurt'), act(3, 'hurt')], 0)).toBe(3);
    expect(batchLength([act(1, 'attack'), act(2, 'defend'), act(2, 'attack'), act(1, 'defend')], 0)).toBe(0);
  });
});

describe('AI 回合里连着走路的人一起走', () => {
  const walk = (uid: number, x = 0, script = false): BattleEvent => ({ type: 'move', uid, path: [{ x, y: 0 }, { x: x + 1, y: 0 }], facing: 3, ...(script ? { script } : {}) });
  const attack = { type: 'attack', uid: 3 } as unknown as BattleEvent;
  const rest = (uid: number): BattleEvent => ({ type: 'hp', uid, hp: 9, mp: 0, delta: 3, text: '休息' });
  it('几个人走路合成一批，出手的人走完后单独出手', () => {
    const w = walkBatch([walk(1), walk(2), walk(3), attack, walk(4)], 0)!;
    expect(w.n).toBe(3);
    expect(w.walks.map((e) => (e as { uid: number }).uid)).toEqual([1, 2, 3]);
  });
  it('边走边休息：休息挪到大家走完以后', () => {
    const w = walkBatch([walk(1), rest(1), msg, walk(2), rest(2), walk(3)], 0)!;
    expect(w.n).toBe(6);
    expect(w.after.map((e) => e.type)).toEqual(['hp', 'message', 'hp']);
  });
  it('别人的状态变化（发现了！）、剧本走位、同一个人走第二次都会断开', () => {
    expect(walkBatch([walk(1), walk(2), status(9, '发现'), walk(3)], 0)!.n).toBe(2);
    expect(walkBatch([walk(1), walk(2, 0, true)], 0)).toBeNull();
    expect(walkBatch([walk(1), walk(2), walk(1)], 0)!.n).toBe(2);
  });
  it('只有一个人走、或放不进一个画面时分批', () => {
    expect(walkBatch([walk(1), attack], 0)).toBeNull();
    const fits = (cells: { x: number }[]) => Math.max(...cells.map((c) => c.x)) < 10;
    expect(walkBatch([walk(1), walk(2, 3), walk(3, 20), walk(4)], 0, fits)!.n).toBe(2);
  });
});

describe('集体冲锋：撞上那一刹那掉血（atStep）', () => {
  const run = (uid: number): BattleEvent => ({ type: 'move', uid, path: [{ x: uid, y: 0 }, { x: uid, y: 1 }, { x: uid, y: 2 }], facing: 2, script: true });
  const push: BattleEvent = { type: 'move', uid: 9, path: [{ x: 1, y: 2 }, { x: 0, y: 2 }], facing: 0, script: true, atStep: 2 };
  const hit: BattleEvent = { type: 'hp', uid: 9, hp: 10, mp: 0, delta: -30, text: '被撞', atStep: 2 };
  it('挤开和掉血不并进走位那一批，跟着走位按格数播', () => {
    const ev = [run(1), run(2), push, hit, msg];
    expect(batchLength(ev, 0)).toBe(2);
    expect(atStepRun(ev, 0)).toEqual({ moves: 2, hits: 2 });
    expect(atStepRun([run(1), hit], 0)).toEqual({ moves: 1, hits: 1 });
  });
  it('没撞到人就照常', () => {
    expect(atStepRun([run(1), run(2), msg], 0)).toBeNull();
  });
});
