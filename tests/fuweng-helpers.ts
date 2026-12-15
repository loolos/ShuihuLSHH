// 水浒大富翁测试共用的小工具（§15.42）
import { afterAll, beforeAll } from 'vitest';
import { BOARD, Fuweng, HERO_REP, UNLOCK, type HeroId } from '../src/rules/fuweng/index.ts';
export const tile = (name: string) => BOARD.findIndex((t) => t.name === name);
/** 有选择就选最后一项（多半是「不」） */
export const declineAll = (g: Fuweng) => {
  while ((g.s.phase as string) === 'choice') g.choose(g.s.prompt!.options.length - 1);
};
/** 让第 who 家从 from 走 n 步（两颗骰子凑出 n） */
export const walk = (g: Fuweng, who: number, from: number, n: number) => {
  g.s.turn = who;
  g.s.players[who].pos = from;
  g.s.phase = 'rolled';
  g.s.dice = [Math.ceil(n / 2), Math.floor(n / 2)];
  g.go(false);
};

export const seats = (ids: HeroId[]) => ids.map((hero) => ({ hero, human: false }));

// 各机制的测试不管第几轮：先全部开放，分批开放另有一条测试用真的轮数
const REAL_UNLOCK = { ...UNLOCK };
const openAll = () => Object.assign(UNLOCK, Object.fromEntries(Object.keys(UNLOCK).map((k) => [k, 1])));
const realUnlock = () => Object.assign(UNLOCK, REAL_UNLOCK);

// 同理：各机制的测试从关系 0 起算，好汉开局关系另有一条测试
const REAL_HERO_REP = { ...HERO_REP };
const neutralRep = () => { for (const k of Object.keys(HERO_REP)) delete (HERO_REP as any)[k]; };
const realHeroRep = () => Object.assign(HERO_REP, REAL_HERO_REP);

/** 每个测试文件开头调一次：各机制测试先全部开放、关系从 0 起算，跑完还原 */
export function setupFuweng() {
  beforeAll(() => { openAll(); neutralRep(); });
  afterAll(() => { realUnlock(); realHeroRep(); });
}
export { openAll, realUnlock, neutralRep, realHeroRep };
