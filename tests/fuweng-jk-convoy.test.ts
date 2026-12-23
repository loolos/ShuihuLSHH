// 水浒大富翁·满江红临时拼的纲（负责人 2026-12-23：前线军需不设固定地点、商帮纲谁都能接）
import { describe, expect, it } from 'vitest';
import { BIG_BOARD, DYN_BASE, DYN_MAX, DYN_MIN, dynMissionsAt, FRONT_PAY_BASE, FRONT_PAY_STEP, FRONT_SUPPLY_PTS, Fuweng, JK_START, JK_ZHEN_PCT, missionOf, ZHEN_PCT } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));
const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
const fwd = (a: number, b: number) => (b - a + BIG_BOARD.length) % BIG_BOARD.length;

function mk() {
  const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 7, board: 'big', jk: 'late' });
  g.s.round = JK_START + 10;
  g.s.fronts = [];
  return g;
}

describe('水浒大富翁 · 满江红临时拼的纲', () => {
  it('前线军需从自家区的州县送到往前 6–20 格的战场，路越远赏银越多', () => {
    const g = mk(), from = at('青州'), ft = at('大名府');
    g.s.zone = { ...g.s.zone, [from]: 'song' };
    const f = g.newFront([ft], 'jin', 'jin', '测试');
    g.s.fronts!.push(f);
    const ms = dynMissionsAt(g.s, from, () => 0).filter((m) => !m.shang);
    expect(ms.length).toBe(1);
    expect(ms[0].to).toBe('大名府');
    expect(ms[0].front).toBe(true);
    expect(ms[0].reward).toBe(FRONT_PAY_BASE + FRONT_PAY_STEP * fwd(from, ft));
    // 金区的州县拼出来的是金纲
    g.s.zone = { ...g.s.zone, [from]: 'jin' };
    expect(dynMissionsAt(g.s, from, () => 0)[0].jin).toBe(true);
    // 没仗打就没有
    g.s.fronts = [];
    expect(dynMissionsAt(g.s, from, () => 0).length).toBe(0);
  });

  it('前线军需送到，战功记在那处战场', () => {
    const g = mk(), from = at('青州'), ft = at('大名府'), other = at('东京');
    g.s.zone = { ...g.s.zone, [from]: 'song' };
    const f1 = g.newFront([ft], 'jin', 'jin', '测试'), f2 = g.newFront([other], 'jin', 'jin', '测试');
    g.s.fronts!.push(f1, f2);
    const m = dynMissionsAt(g.s, from, () => 0).find((x) => !x.shang)!;
    const ref = g.addDyn(m);
    expect(ref).toBeGreaterThanOrEqual(DYN_BASE);
    const p = g.s.players[0];
    p.convoy = { m: ref, left: 3, via: false, guard: false };
    const s1 = f1.song, s2 = f2.song, jin = p.rep.jin;
    g.deliver(0);
    expect(f1.song - s1).toBeCloseTo(FRONT_SUPPLY_PTS);
    expect(f2.song).toBe(s2);
    expect(p.rep.jin).toBe(jin - 1);
  });

  it('商帮纲谁都能接（被通缉也行），送到只加商帮', () => {
    const g = mk(), inn = at('十字坡酒店');
    const ms = dynMissionsAt(g.s, inn, () => 0.5).filter((m) => m.shang);
    expect(ms.length).toBe(1);
    const d = fwd(inn, at(ms[0].to));
    expect(d).toBeGreaterThanOrEqual(DYN_MIN);
    expect(d).toBeLessThanOrEqual(DYN_MAX);
    const p = g.s.players[0];
    p.pos = inn;
    p.convoy = null;
    p.rep.gov = -3;
    p.rep.jin = -3;
    let asked = 0;
    for (let k = 0; k < 60; k++) {
      if (g.offerMission(0) === 'ask' && missionOf(g.s, g.s.prompt!.ref!).shang) asked++;
      g.s.prompt = undefined;
      g.s.phase = 'start';
    }
    expect(asked).toBeGreaterThan(0);
    const ref = g.addDyn(ms[0]);
    p.convoy = { m: ref, left: 3, via: false, guard: false };
    const gov = p.rep.gov, shang = p.rep.shang;
    g.deliver(0);
    expect(p.rep.gov).toBe(gov);
    expect(p.rep.shang).toBe(shang + 1);
  });

  it('临时纲的空位：押完的位子会再用，押着的不动', () => {
    const g = mk(), inn = at('十字坡酒店');
    const m = dynMissionsAt(g.s, inn, () => 0)[0];
    const a = g.addDyn(m);
    g.s.players[1].convoy = { m: a, left: 3, via: false, guard: false };
    const b = g.addDyn(m);
    expect(b).not.toBe(a);
    g.s.players[1].convoy = null;
    expect(g.addDyn(m)).toBe(a);
  });
});

describe('满江红里削弱鲁智深、时迁', () => {
  it('拳打镇关西满江红里只打一成', () => {
    const g = mk();
    expect(g.zhenPct()).toBe(JK_ZHEN_PCT);
    g.s.round = 50;
    expect(g.zhenPct()).toBe(ZHEN_PCT);
  });
});
