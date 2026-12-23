// 水浒大富翁（§15.42）：停下以后依次问的事（Fuweng.arrive 一步步走）。
import { BOARD } from './board.ts';
import type { Fuweng } from './game.ts';
import type { StepResult } from './types.ts';

/**
 * 停下以后依次问的事（arrive）。下标就是 Prompt.resume 的步号，存档里有：别改顺序，新的一步加在末尾。
 * 每一步返回 go（接着下一步）、stop（人挪走、下狱，不再结算）、ask（等人选，选完从下一步接着）。
 */
export const ARRIVE: ((this: Fuweng, who: number) => StepResult)[] = [
  /* 0 路上碰上别家：寻仇、劫纲、拿人、抡斧子 */ function (who) { return this.encounter(who); },
  /* 1 官差拿人 */ function (who) { return this.arrestStep(who); },
  /* 2 （原商帮强买，2026-12-14 并进第 7 步） */ function (who) { return this.offerTakeover(who); },
  /* 3 端午龙舟 */ function (who) { return this.duanwuStep(who); },
  /* 4 接镖 */ function (who) { return this.offerMission(who); },
  /* 5 盐引 */ function (who) { return this.offerSalt(who); },
  /* 6 地点事件 */ function (who) { return this.placeEvent(who); },
  /* 7 牢城营买通差拨 / 别处劫寨、查封、夺店、掳掠、袭扰、商帮强买（选一样） */ function (who) { return BOARD[this.s.players[who].pos].kind === 'jail' ? this.offerBribe(who) : this.offerRaid(who); },
  /* 8 结交 */ function (who) { return this.offerDonate(who); },
  /* 9 时迁偷钱 */ function (who) { return this.offerSteal(who); },
  /* 10 武松喝酒 */ function (who) { return this.offerDrink(who); },
  /* 11 李逵劫法场 */ function (who) { return this.offerRescue(who); },
  /* 12 李逵天杀星 */ function (who) { this.likuiRaze(who); return this.s.players[who].out ? 'stop' : 'go'; },
  /* 13 课税格瞒田漏税 */ function (who) { return this.offerDodge(who); },
  /* 14 吃官司花钱消灾 */ function (who) { return this.offerAtone(who); },
  /* 15 朱贵酒店店主号箭送船 */ function (who) { return this.offerArrow(who); },
  /* 16 鲁智深倒拔垂杨柳 */ function (who) { return this.offerWillow(who); },
  /* 17 靖康以后：抗金、捐钱、带路、献城（§15.43） */ function (who) { return this.offerWar(who); },
  /* 18 靖康以后：停在废墟上碰上溃兵、瓦砾 */ function (who) { return this.ruinVisit(who); },
  /* 19 靖康以后：封官、引金兵 / 北伐（掳掠、袭扰在第 7 步） */ function (who) { return this.offerJin(who); },
  /* 20 宋江及时雨济困（负责人 2026-12-15） */ function (who) { return this.offerJiyu(who); },
  /* 21 宋江回梁山泊兑义气 */ function (who) { return this.offerFavor(who); },
  /* 22 杨志犒赏军汉 */ function (who) { return this.offerFeast(who); },
  /* 23 林冲火并王伦（负责人 2026-12-22） */ function (who) { return this.offerHuobing(who); },
  /* 24 柴进梁山泊结交好汉、课税打点衙门（负责人 2026-12-23） */ function (who) { return this.offerChai(who); },
];
/** 走完所有步骤（选完事以后不用再接着问了） */
export const ARRIVE_STEPS = ARRIVE.length;
