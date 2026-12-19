// 水浒大富翁（§15.42）：杨志「押纲」（负责人 2026-12-19）
import { describe, expect, it } from 'vitest';
import { BOARD, Fuweng, MISSIONS } from '../src/rules/fuweng/index.ts';
import { seats, setupFuweng, tile, walk } from './fuweng-helpers.ts';

setupFuweng();

const yz = () => new Fuweng({ seats: seats(['yangzhi', 'songjiang']), rounds: 0, seed: 1 });
const ref = (g: Fuweng) => MISSIONS.findIndex((m) => !m.jin && !m.fromRound && tile(m.from) >= 0 && tile(m.to) >= 0);

describe('杨志押纲', () => {
  it('路过接纲的地方就能接，还可以加注', () => {
    const g = yz(), k = ref(g), from = tile(MISSIONS[k].from);
    g.s.turn = 0;
    g.s.players[0].pos = (from + 2) % BOARD.length;
    g.lastPath = [from, (from + 1) % BOARD.length];
    for (let i = 0; i < 20 && g.offerMission(0) !== 'ask'; i++);
    expect(g.s.prompt?.kind).toBe('mission');
    expect(g.s.prompt!.options.map((o) => o.key)).toContain('bet');
  });

  it('别的好汉只看停下的那一格', () => {
    const g = yz();
    g.s.players[1].pos = 0;
    g.lastPath = [1, 2, 3];
    expect(g.yzMissionTiles(1)).toEqual([BOARD[0].name]);
  });

  it('加注赏罚翻倍', () => {
    const g = yz(), k = ref(g);
    g.takeMission(0, k, false, true);
    const c = g.s.players[0].convoy!;
    expect(c.bet).toBe(true);
    expect(g.convoyFine(c)).toBe(2 * g.convoyFine({ ...c, bet: undefined }));
  });

  it('押纲时第一颗骰子定路上的事', () => {
    const g = yz(), k = ref(g);
    g.takeMission(0, k, false);
    const c = g.s.players[0].convoy!;
    g.s.turn = 0;
    g.s.dice = [1, 3];
    expect(g.yzMarch(0)).toBe(0);
    expect(c.weak).toBe(true);
    expect(c.grumble).toBe(1);
    g.s.dice = [5, 2];
    expect(g.yzMarch(0)).toBe(1);
    expect(c.weak).toBeUndefined();
    g.s.dice = [2, 1];
    expect(g.yzMarch(0)).toBe(-1);
  });

  it('怨气满 3 点军汉哗变：纲丢了、照罚', () => {
    const g = yz(), k = ref(g);
    g.takeMission(0, k, false);
    const p = g.s.players[0], cash = p.cash, fine = g.convoyFine(p.convoy!);
    p.convoy!.grumble = 2;
    g.s.turn = 0;
    g.s.dice = [6, 1];
    g.yzMarch(0);
    expect(p.convoy).toBeNull();
    expect(p.cash).toBe(cash - fine);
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
