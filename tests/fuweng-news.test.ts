import { describe, expect, it } from 'vitest';
import { NEWS_SHORT, shortNews } from '../src/game/fuweng/news.ts';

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
