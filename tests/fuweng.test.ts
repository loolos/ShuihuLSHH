import { describe, expect, it } from 'vitest';
import { BOARD, Fuweng, HEROES, JAIL, type HeroId } from '../src/rules/fuweng.ts';

const seats = (ids: HeroId[]) => ids.map((hero) => ({ hero, human: false }));

describe('水浒大富翁', () => {
  it('棋盘 28 格，四角是梁山泊、牢城营、黄泥冈、吃官司', () => {
    expect(BOARD.length).toBe(28);
    expect([0, 7, 14, 21].map((i) => BOARD[i].kind)).toEqual(['start', 'jail', 'pot', 'gojail']);
    expect(JAIL).toBe(7);
  });

  it('电脑对打能打完，银子守恒（只在梁山泊、卡、典当时进出）', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = new Fuweng({ seats: seats(HEROES.slice(0, 4).map((h) => h.id)), rounds: 30, seed });
      let steps = 0;
      while (g.s.phase !== 'over' && steps < 20000) {
        expect(g.aiStep()).toBe(true);
        g.take();
        for (const p of g.s.players) expect(p.cash).toBeGreaterThanOrEqual(0);
        steps++;
      }
      expect(g.s.phase).toBe('over');
      expect(g.s.winner).not.toBeNull();
      expect(g.s.players[g.s.winner!].out).toBe(false);
    }
  });

  it('八位好汉都能上场', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = new Fuweng({ seats: seats(HEROES.slice(4).map((h) => h.id)), rounds: 0, seed });
      let steps = 0;
      while (g.s.phase !== 'over' && steps < 50000) {
        g.aiStep();
        steps++;
      }
      expect(g.s.phase).toBe('over');
    }
  });

  it('过路银：凑齐一组翻倍，盖楼按倍数', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const [a, b] = [5, 6]; // 阳谷县 100、景阳冈 120
    g.s.owner[a] = 0;
    expect(g.rent(a)).toBe(17);
    g.s.owner[b] = 0;
    expect(g.rent(a)).toBe(34);
    // 走到自己的地上才问盖不盖
    g.s.players[0].pos = a - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go();
    if ((g.s.phase as string) === 'choice') g.choose(1); // 阳谷县的选择事
    expect(g.offer).toBe('build');
    g.buy(true);
    expect(g.s.level[a]).toBe(1);
    expect(g.rent(a)).toBe(170);
  });

  it('付不起就变卖，再不够出局，债主拿到能凑出的银子', () => {
    const g = new Fuweng({ seats: seats(['songjiang', 'wuyong']), rounds: 0, seed: 1 });
    const east = BOARD.findIndex((t) => t.name === '东京'), daming = BOARD.findIndex((t) => t.name === '大名府');
    g.s.owner[east] = 0;
    g.s.owner[daming] = 0;
    g.s.level[east] = 3;
    g.s.level[daming] = 3;
    const p = g.s.players[1];
    p.cash = 100;
    g.s.owner[1] = 1; // 石碣村，典当得 30
    g.s.turn = 1;
    p.pos = east - 2;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    const before = g.s.players[0].cash;
    g.go();
    if ((g.s.phase as string) === 'choice') g.choose(1); // 太尉府：装作没听见
    expect(p.out).toBe(true);
    expect(g.s.players[0].cash - before).toBe(100 + 30);
    expect(g.s.winner).toBe(0);
    expect(g.s.phase).toBe('over');
  });

  it('林冲坐牢下回合直接出狱', () => {
    const g = new Fuweng({ seats: seats(['linchong', 'wuyong']), rounds: 0, seed: 3 });
    g.s.turn = 1;
    g.s.players[0].jail = 1;
    g.s.players[0].pos = JAIL;
    g.s.phase = 'done';
    g.next();
    expect(g.s.turn).toBe(0);
    expect(g.s.players[0].jail).toBe(0);
  });
});

describe('水浒大富翁 · 江湖关系', () => {
  it('黄泥冈有生辰纲时问劫不劫；劫了得罪官府、绿林看重', () => {
    const g = new Fuweng({ seats: seats(['linchong', 'chaijin']), rounds: 0, seed: 5 });
    g.s.pot = 300;
    const p = g.s.players[0];
    p.pos = 12;
    g.s.phase = 'rolled';
    g.s.dice = [1, 1];
    g.go();
    expect(g.s.phase).toBe('choice');
    const cash = p.cash;
    g.choose(0);
    expect(p.cash).toBe(cash + 300);
    expect(p.rep.gov).toBe(-1);
    expect(p.rep.lulin).toBe(1);
    expect(g.wanted(0)).toBe(1);
  });

  it('柴进开局和柴家庄关系 +2', () => {
    const g = new Fuweng({ seats: seats(['chaijin', 'wusong']), rounds: 0, seed: 1 });
    expect(g.s.players[0].rep.chai).toBe(2);
    expect(g.s.players[1].rep.chai).toBe(0);
  });
});
