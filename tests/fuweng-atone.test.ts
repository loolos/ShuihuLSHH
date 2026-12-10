import { describe, expect, it } from 'vitest';
import { BOARD, Fuweng } from '../src/rules/fuweng/index.ts';

describe('水浒大富翁 · 吃官司花钱消灾（负责人 2026-12-10）', () => {
  it('被通缉的停在吃官司能花悬赏银子消 2 颗星，不抽罪名', () => {
    const g = new Fuweng({ seats: [{ hero: 'songjiang', human: true }, { hero: 'wusong', human: false }], rounds: 0, seed: 3 });
    (g as any).open = () => true;
    const p = g.s.players[0];
    p.rep.gov = -3;
    p.cash = 2000;
    p.pos = BOARD.findIndex((t) => t.kind === 'gojail');
    expect(g.offerAtone(0)).toBe('ask');
    const cost = g.starPay(80, 3);
    g.s.phase = 'choice';
    g.choose(0);
    expect(p.rep.gov).toBe(-1);
    expect(p.jail).toBe(0);
    expect(p.cash).toBe(2000 - cost);
  });
  it('没被通缉不问', () => {
    const g = new Fuweng({ seats: [{ hero: 'songjiang', human: true }, { hero: 'wusong', human: false }], rounds: 0, seed: 3 });
    (g as any).open = () => true;
    const p = g.s.players[0];
    p.pos = BOARD.findIndex((t) => t.kind === 'gojail');
    expect(g.offerAtone(0)).toBe('go');
  });
});
