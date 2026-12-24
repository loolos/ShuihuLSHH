// 水浒大富翁（§15.42）：杨志「押纲」（负责人 2026-12-19）
import { describe, expect, it } from 'vitest';
import { BOARD, EVENTS, Fuweng, MISSIONS } from '../src/rules/fuweng/index.ts';
import { seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

const yz = () => new Fuweng({ seats: seats(['yangzhi', 'songjiang']), rounds: 0, seed: 1 });
const ref = (g: Fuweng) => MISSIONS.findIndex((m) => !m.jin && !m.fromRound && tile(m.from) >= 0 && tile(m.to) >= 0);

describe('杨志押纲', () => {
  it('路过接纲的地方就能接', () => {
    const g = yz(), k = ref(g), from = tile(MISSIONS[k].from);
    g.s.turn = 0;
    g.s.players[0].pos = (from + 2) % BOARD.length;
    g.passPath = [from, (from + 1) % BOARD.length];
    for (let i = 0; i < 20 && g.offerMission(0) !== 'ask'; i++);
    expect(g.s.prompt?.kind).toBe('mission');
  });

  it('真走一趟：走过接纲的地方，停下时问接不接（不能被路上碰人清掉）', () => {
    const g = yz(), k = ref(g), from = tile(MISSIONS[k].from), n = BOARD.length;
    g.s.players[1].pos = (from + 3) % n;
    let asked = false;
    for (let i = 0; i < 20 && !asked; i++) {
      g.s.prompt = null;
      walk(g, 0, (from - 1 + n) % n, 3);
      asked = (g.s.prompt as { kind: string } | null)?.kind === 'mission' || ((g.s.queue ?? []) as { kind: string }[]).some((q) => q.kind === 'mission');
    }
    expect(asked).toBe(true);
  });

  it('别的好汉只看停下的那一格', () => {
    const g = yz();
    g.s.players[1].pos = 0;
    g.passPath = [1, 2, 3];
    expect(g.yzMissionTiles(1)).toEqual([BOARD[0].name]);
  });

  it('押纲时第一颗骰子定路上的事', () => {
    const g = yz(), k = ref(g);
    g.takeMission(0, k, false);
    const c = g.s.players[0].convoy!;
    g.s.turn = 0;
    g.s.dice = [1, 3];
    expect(g.yzMarch(0)).toBe(0);
    expect(c.weak).toBe(2);
    expect(c.grumble).toBe(1);
    g.s.dice = [2, 3];
    expect(g.yzMarch(0)).toBe(0);
    expect(c.weak).toBe(1);
    expect(c.grumble).toBe(2);
    g.s.dice = [3, 1];
    expect(g.yzMarch(0)).toBe(-1);
    expect(c.boost).toBe(1);
    expect(c.weak).toBeUndefined();
    g.s.dice = [4, 1];
    expect(g.yzMarch(0)).toBe(2);
    expect(c.boost).toBeUndefined();
    g.s.dice = [5, 1];
    expect(g.yzMarch(0)).toBe(4);
    expect(c.boost).toBe(1);
    g.s.dice = [6, 2];
    expect(g.yzMarch(0)).toBe(6);
    expect(c.grumble).toBe(3);
  });

  it('怨气满 5 点军汉哗变：纲丢了、照罚', () => {
    const g = yz(), k = ref(g);
    g.takeMission(0, k, false);
    const p = g.s.players[0], cash = p.cash, fine = g.convoyFine(p.convoy!);
    p.convoy!.grumble = 4;
    g.die = () => 3; // 丢纲掷骰掷 3：认罪，不再罚钱
    g.s.turn = 0;
    g.s.dice = [6, 1];
    g.yzMarch(0);
    expect(p.convoy).toBeNull();
    expect(p.cash).toBe(cash - fine);
  });

  it('押着纲有怨气，停在酒店可以犒赏军汉', () => {
    const g = yz(), k = ref(g), p = g.s.players[0];
    g.takeMission(0, k, false);
    p.convoy!.grumble = 3;
    p.pos = BOARD.findIndex((t) => t.kind === 'inn');
    g.s.turn = 0;
    expect(g.offerFeast(0)).toBe('ask');
    const cash = p.cash;
    g.s.phase = 'choice';
    g.choose(0);
    expect(p.convoy!.grumble).toBe(0);
    expect(p.cash).toBe(cash - 90);
  });

  it('押纲时的事件改这趟纲：限期、护纲比武', () => {
    const g = yz(), k = ref(g), p = g.s.players[0];
    g.takeMission(0, k, false);
    const left = p.convoy!.left;
    (g as any).applyFx(0, { t: 'march', power: 2, left: -1, grumble: 1 });
    expect(p.convoy!.power).toBe(2);
    expect(p.convoy!.left).toBe(left - 1);
    expect(p.convoy!.grumble).toBe(1);
  });

  it('梁中书拨兵的护纲 +2 管两回合', () => {
    const g = yz(), p = g.s.players[0];
    g.takeMission(0, ref(g), false);
    (g as any).applyFx(0, { t: 'march', power: 2 });
    g.s.turn = 0;
    g.s.dice = [3, 1];
    g.yzMarch(0);
    expect(p.convoy!.power).toBe(2);
    g.yzMarch(0);
    expect(p.convoy!.power).toBeUndefined();
  });

  it('杨志不劫纲：走过押纲的人不问劫不劫', () => {
    const robOffered = (hero: 'linchong' | 'yangzhi') => {
      const g = new Fuweng({ seats: seats([hero, 'songjiang']), rounds: 0, seed: 1 });
      g.takeMission(1, ref(g), false);
      g.s.players[1].pos = 3;
      walk(g, 0, 1, 4);
      return g.s.prompt?.options.some((o) => o.key === 'rob') ?? false;
    };
    expect(robOffered('linchong')).toBe(true);
    expect(robOffered('yangzhi')).toBe(false);
  });

  it('头一回缺钱先卖刀，只卖一回', () => {
    const g = yz(), p = g.s.players[0];
    p.cash = -100;
    g.settleDebt(0);
    expect(p.saber).toBe(true);
    expect(p.cash).toBe(200);
    p.cash = -100;
    g.yzSaber(0);
    expect(p.cash).toBe(-100);
  });
});

describe('杨志押纲路上的事', () => {
  it('军汉染病：押着纲才碰上，到下回掷骰前护纲 -1', () => {
    const g = new Fuweng({ seats: seats(['yangzhi', 'songjiang']), rounds: 0, seed: 1 });
    const k = MISSIONS.findIndex((m) => !m.jin && !m.fromRound && tile(m.from) >= 0 && tile(m.to) >= 0);
    const p = g.s.players[0], ev = EVENTS.find((e) => e.title === '军汉染病')!;
    p.pos = ev.at.map(tile).find((i) => i >= 0)!;
    expect(g.eventOk(ev, 0)).toBe(false);
    g.takeMission(0, k, false);
    expect(g.eventOk(ev, 0)).toBe(true);
    (g as any).applyFx(0, ev.fx![0]);
    expect(p.convoy!.weak).toBe(1);
  });
});

describe('杨志丢纲掷骰', () => {
  const lost = (d: number) => {
    const g = new Fuweng({ seats: seats(['yangzhi', 'songjiang']), rounds: 0, seed: 1 });
    const p = g.s.players[0];
    g.die = () => d;
    const cash = p.cash;
    g.yzLost(0, 'gov');
    return { p, cash };
  };
  it('1–2 再罚一份，3–4 认罪，5–6 落草', () => {
    const a = lost(1);
    expect(a.p.cash).toBeLessThan(a.cash);
    const b = lost(3);
    expect(b.p.rep.gov).toBe(-2);
    const c = lost(6);
    expect(c.p.rep.gov).toBe(-3);
    expect(c.p.rep.lulin).toBe(2);
  });
});

describe('杨志赏银', () => {
  it('押纲是本职，送到只领七成半赏银；官府 +4 只多给两成', () => {
    const g = yz(), k = ref(g), p = g.s.players[0];
    p.rep.gov = 0;
    p.convoy = { m: k, left: 9 } as never;
    const cash = p.cash, pay = g.missionPay(MISSIONS[k]);
    g.deliver(0);
    expect(p.cash - cash).toBe(Math.round(pay * 0.75));
    p.rep.gov = 4;
    p.convoy = { m: k, left: 9 } as never;
    const c2 = p.cash, pay2 = g.missionPay(MISSIONS[k]);
    g.deliver(0);
    expect(p.cash - c2).toBe(Math.round(pay2 * 1.2 * 0.75));
  });
});

describe('杨志事件', () => {
  it('强人踩盘子：停在自家山寨不触发', () => {
    const g = yz(), ev = EVENTS.find((e) => e.title === '强人踩盘子')!, at = ev.at.map(tile).find((i) => i >= 0)!;
    const p = g.s.players[0];
    p.pos = at;
    p.convoy = { m: ref(g), left: 9 } as never;
    g.s.owner[at] = 1;
    expect(g.eventOk(ev, 0)).toBe(true);
    g.s.owner[at] = 0;
    expect(g.eventOk(ev, 0)).toBe(false);
  });

  it('第一颗骰子大于 4 识破七星的蒙汗药，4 以下照常比武', () => {
    const g = yz(), k = ref(g), p = g.s.players[0];
    g.s.turn = 0;
    p.convoy = { m: k, left: 9 } as never;
    g.s.dice = [5, 1];
    g.npcRob(0);
    expect(p.convoy).not.toBeNull();
    expect(g.beats.some((b) => b.t === 'event' && b.title === '识破蒙汗药')).toBe(true);
    expect(g.beats.some((b) => b.t === 'fight')).toBe(false);
    g.s.dice = [4, 1];
    g.npcRob(0);
    expect(g.beats.some((b) => b.t === 'fight')).toBe(true);
  });

  it('用绿林定了点数，第一颗骰子不再加减步数', () => {
    const g = yz(), k = ref(g), p = g.s.players[0];
    g.s.turn = 0;
    p.convoy = { m: k, left: 9 } as never;
    g.s.dice = [6, 4];
    g.s.fixedRoll = true;
    expect(g.yzMarch(0)).toBe(0);
    g.s.fixedRoll = undefined;
    expect(g.yzMarch(0)).toBeGreaterThan(0);
  });
});
