// 水浒大富翁·靖康以后（§15.43）
import { describe, expect, it } from 'vitest';
import { BIG_BOARD, dateOf, Fuweng, JK_END, JK_START, tableZone, ZONE_TIMELINE, zoneOf } from '../src/rules/fuweng/index.ts';

const seats = (n: number) => (['songjiang', 'wusong', 'linchong', 'luzhishen', 'wuyong', 'daizong', 'shiqian', 'chaijin'] as const).slice(0, n).map((hero) => ({ hero, human: false }));

describe('水浒大富翁 · 靖康以后', () => {
  it('年号：靖康二年四月以前、五月改元建炎，第 192 轮是绍兴四年腊月', () => {
    expect(dateOf(JK_START)).toBe('靖康二年 正月');
    expect(dateOf(JK_START + 4)).toBe('建炎元年 五月');
    expect(dateOf(121)).toBe('建炎三年 正月');
    expect(dateOf(JK_END)).toBe('绍兴四年 腊月');
  });

  it('归属表的地名都在大棋盘上，金区只往外扩', () => {
    const names = new Set(BIG_BOARD.map((t) => t.name));
    for (const n of Object.keys(ZONE_TIMELINE)) expect(names.has(n), n).toBe(true);
    const jinAt = (r: number) => Object.keys(ZONE_TIMELINE).filter((n) => tableZone(n, r) === 'jin').length;
    let last = jinAt(JK_START);
    expect(last).toBeLessThanOrEqual(3);
    for (let r = JK_START + 1; r <= JK_END; r++) {
      expect(jinAt(r)).toBeGreaterThanOrEqual(last);
      last = jinAt(r);
    }
  });

  it('只有大棋盘才有：小棋盘照旧打到第 96 轮', () => {
    const g = new Fuweng({ seats: seats(4), rounds: 0, seed: 3, jk: 'full' });
    expect(g.s.jk).toBeUndefined();
  });

  it('打到绍兴四年：第 97 轮起有归属、宋廷，打完第 192 轮结束', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 5, board: 'big', jk: 'full' });
    const at = (n: string) => BIG_BOARD.findIndex((t) => t.name === n);
    expect(zoneOf(g.s, at('东京'))).toBeUndefined();
    let k = 0, sawJk = false;
    while (g.s.phase !== 'over' && k++ < 200000) {
      g.aiStep();
      if (g.s.round === JK_START && !sawJk) {
        sawJk = true;
        expect(zoneOf(g.s, at('蓟州'))).toBe('jin');
        expect(zoneOf(g.s, at('东京'))).toBe('song');
        expect(zoneOf(g.s, at('梁山泊'))).toBeDefined();
      }
    }
    expect(g.s.phase).toBe('over');
    if (g.s.players.filter((p) => !p.out).length > 1) {
      expect(sawJk).toBe(true);
      expect(g.s.round).toBe(JK_END);
    }
  });

  it('靖康以后开局：从第 97 轮开始，物价不再涨，宋江经过梁山泊不按第 97 轮多领', () => {
    const g = new Fuweng({ seats: seats(8), rounds: 0, seed: 7, board: 'big', jk: 'late' });
    expect(g.s.round).toBe(JK_START);
    expect(g.elapsed).toBe(1);
    let k = 0;
    while (g.s.phase !== 'over' && k++ < 200000) g.aiStep();
    expect(g.s.price).toBe(1);
  });
});
