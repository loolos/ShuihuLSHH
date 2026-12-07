import { expect, it } from 'vitest';
import { bigMoney } from '../src/game/fuweng/common.ts';

it('大富翁日志：一笔进出 ≥ 门槛（随物价）才加粗，身家、地产、奖池这类数不算（负责人 2026-12-07）', () => {
  expect(bigMoney('宋江交了过路银 1200 两给武松。', 1000)).toBe(true);
  expect(bigMoney('宋江交了过路银 999 两。', 1000)).toBe(false);
  expect(bigMoney('生辰纲有 1500 两，押送的军汉戒备森严', 1000)).toBe(false);
  expect(bigMoney('30 轮打满，武松身家 20000 两，富甲江湖！', 1000)).toBe(false);
  expect(bigMoney('武松名下地产 3000 两，交方田税 150 两。', 1000)).toBe(false);
  expect(bigMoney('劫走 1300 两', 1400)).toBe(false);
});
