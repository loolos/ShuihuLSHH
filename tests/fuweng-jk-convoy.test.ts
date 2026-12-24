// 水浒大富翁·满江红临时拼的纲（负责人 2026-12-23：前线军需不设固定地点、商帮纲谁都能接）
import { describe, expect, it } from 'vitest';
import { BIG_BOARD, DYN_BASE, DYN_MAX, DYN_MIN, dynMissionsAt, FRONT_PAY_BASE, FRONT_PAY_STEP, FRONT_SUPPLY_PTS, Fuweng, JK_START, missionOf } from '../src/rules/fuweng/index.ts';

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
  it('前线军需从不在金区的州县送到往前 6–20 格的战场，路越远赏银越多', () => {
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
    // 无主区的州县两种都可能（负责人 2026-12-24）
    g.s.zone = { ...g.s.zone, [from]: 'free' };
    expect(dynMissionsAt(g.s, from, () => 0)[0].jin).toBe(true);
    expect(dynMissionsAt(g.s, from, () => 0.9)[0].front).toBe(true);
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


describe('惩罚事件多样化（负责人 2026-12-23）', () => {
  it('丢一处地：挑最便宜的那种地，连楼一起变回没主', () => {
    const g = mk(), p = g.s.players[0];
    const camps = BIG_BOARD.map((t, i) => (t.kind === 'camp' ? i : -1)).filter((i) => i >= 0);
    for (const i of camps) g.s.owner[i] = null; // 直接开局会分到山寨，先清掉
    for (const i of camps.slice(0, 2)) {
      g.s.owner[i] = 0;
      g.s.level[i] = 1;
    }
    g.applyFx(0, { t: 'loseLot', kind: 'camp' });
    const left = camps.slice(0, 2).filter((i) => g.s.owner[i] === 0);
    expect(left.length).toBe(1);
    const lost = camps.slice(0, 2).find((i) => g.s.owner[i] === null)!;
    expect(g.s.level[lost]).toBe(0);
    expect(p.out).toBeFalsy();
  });

  it('杨志路过只接前线军需，商帮货纲要停下才接', () => {
    const g = mk(), p = g.s.players[0];
    p.hero = 'yangzhi';
    const inn = at('十字坡酒店'), stop = inn + 1;
    p.pos = stop;
    g.passPath = [inn];
    let shang = 0;
    for (let k = 0; k < 60; k++) {
      if (g.offerMission(0) === 'ask' && missionOf(g.s, g.s.prompt!.ref!).shang) shang++;
      g.s.prompt = undefined;
      g.s.phase = 'start';
      g.passPath = [inn];
    }
    expect(shang).toBe(0);
  });
});

describe('发钱、收钱的牌按身家排名（负责人 2026-12-23）', () => {
  it('及时雨：后 25% 抽不到、前 25% 不收；七星聚义：前 25% 抽不到、后 25% 不用给', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 3, board: 'big' });
    g.s.round = 20;
    const reset = () => g.s.players.forEach((p, j) => { p.cash = 5000 - j * 500; p.jail = 0; p.out = false; });
    reset();
    for (let k = 0; k < 40; k++) {
      g.drawCard(7, 'chuanwen');
      const last = g.beats.filter((b) => b.t === 'card').pop() as { card: { title: string } };
      expect(last.card.title).not.toBe('及时雨');
      reset();
    }
    const before = g.s.players.map((p) => p.cash);
    g.applyFx(3, { t: 'payEach', n: 50 });
    const after = g.s.players.map((p) => p.cash);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[2]).toBeGreaterThan(before[2]);
    expect(after[7]).toBeGreaterThan(before[7]);
    reset();
    for (let k = 0; k < 40; k++) {
      g.drawCard(0, 'jinnang');
      const last = g.beats.filter((b) => b.t === 'card').pop() as { card: { title: string } };
      expect(last.card.title).not.toBe('七星聚义');
      reset();
      g.s.players[0].pos = 0;
    }
    const b2 = g.s.players.map((p) => p.cash);
    g.applyFx(3, { t: 'collectEach', n: 50 });
    const a2 = g.s.players.map((p) => p.cash);
    expect(a2[0]).toBeLessThan(b2[0]);
    expect(a2[6]).toBe(b2[6]);
    expect(a2[7]).toBe(b2[7]);
  });
});

describe('官府差拨（负责人 2026-12-23）', () => {
  it('必须接，只能选雇不雇镖师；通缉犯也派', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 5, board: 'big' });
    g.s.round = 20;
    const p = g.s.players[0];
    p.rep.gov = -3;
    p.cash = 2000;
    g.applyFx(0, { t: 'conscript' });
    expect(p.conscript).toBeGreaterThanOrEqual(DYN_BASE);
    expect(g.offerMission(0)).toBe('ask');
    const keys = g.s.prompt!.options.map((o) => o.key);
    expect(keys).toContain('guard');
    expect(keys).toContain('self');
    expect(keys).not.toContain('no');
    g.s.phase = 'choice';
    g.choose(keys.indexOf('self'));
    expect(p.convoy).not.toBeNull();
    expect(missionOf(g.s, p.convoy!.m).name).toBe('官差纲');
  });
});
