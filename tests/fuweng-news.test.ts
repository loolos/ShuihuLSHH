import { describe, expect, it } from 'vitest';
import { Messages, NEWS_SHORT, shortNews } from '../src/game/fuweng/news.ts';

describe('水浒大富翁 · 好汉栏的被动消息（负责人 2026-12-10）', () => {
  it('常见的改写成短句', () => {
    expect(shortNews('武松在宋江的东京交过路银 120 两。', '宋江')).toBe('武松交来过路银 120 两');
    expect(shortNews('宋江和官府的关系 -1（现在 -2），通缉★★。', '宋江')).toBe('官府 -1，通缉★★');
    expect(shortNews('宋江和绿林的关系 +1（现在 +3）。', '宋江')).toBe('绿林 +1');
    expect(shortNews('时迁从宋江那里偷来 50 两。', '宋江')).toBe('被偷了 50 两');
    expect(shortNews('梁山好汉劫富济贫：从宋江手里取走 200 两，武松得 100 两，林冲得 100 两。', '林冲')).toBe('劫富济贫分得 100 两');
  });
  it('认不出的去掉名字、截短', () => {
    const s = shortNews('宋江：这是一句很长很长很长很长很长很长很长很长很长的话（说明）。', '宋江');
    expect(s.length).toBeLessThanOrEqual(NEWS_SHORT);
    expect(s.startsWith('宋江')).toBe(false);
  });
});

describe('水浒大富翁 · 消息系统分拣', () => {
  const players = [
    { name: '宋江', human: true },
    { name: '武松', human: false },
  ];
  it('自己回合的结果进大消息栏和好汉栏，牵连到别家的排到他那一栏，流水进日志', async () => {
    const m = new Messages(() => {}, 0);
    m.reset(players, '开局');
    expect(await m.take({ t: 'dice', who: 0, dice: [3, 4] }, { players, turn: 0, bigAt: 1000 })).toBe(true);
    await m.take({ t: 'log', who: 0, text: '宋江在武松的东京交过路银 120 两。' }, { players, turn: 0, bigAt: 1000 });
    expect(m.result).toBe('宋江在武松的东京交过路银 120 两。');
    await new Promise((r) => setTimeout(r, 5));
    expect(m.rows[1]).toBe('宋江交来过路银 120 两');
    expect(m.log.map((l) => l.text)).toEqual(['开局', '宋江在武松的东京交过路银 120 两。']);
    // 电脑回合里牵连到自己的，不进大消息栏
    await m.take({ t: 'dice', who: 1, dice: [1, 2] }, { players, turn: 1, bigAt: 1000 });
    await m.take({ t: 'log', who: 1, text: '武松付给宋江 50 两。' }, { players, turn: 1, bigAt: 1000 });
    expect(m.result).toBe('宋江在武松的东京交过路银 120 两。');
    await new Promise((r) => setTimeout(r, 5));
    expect(m.rows[0]).toBe('武松付来 50 两');
    m.stop();
  });
});
