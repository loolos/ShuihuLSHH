// 水浒大富翁·靖康以后（§15.43）：战火。一块地按战局时钟换归属那个月沦为战区，不管上面盖了什么都成了无主废墟；
// 换之前 WAR_WARN 个月是「战火将至」，地主轮到自己时可以变卖家产拿回一半（负责人 2026-12-11）。
import { BOARD, levelCost } from './board.ts';
import type { Fuweng } from './game.ts';
import { monthsToChange } from './zones.ts';

/** 换归属前几个月算「战火将至」 */
export const WAR_WARN = 3;
/** 变卖家产拿回地价加楼钱的几成 */
export const WAR_SELL_RATE = 0.5;

export const warMethods = {
  /** 第 i 格还有几个月沦为战区（不会再换的、不能买的、被好汉翻过的 null） */
  warIn(this: Fuweng, i: number): number | null {
    const t = BOARD[i];
    if (!t.price || this.s.zoneFlip?.[i] !== undefined) return null;
    return monthsToChange(this.s, t.name);
  },

  /** 战火将至：WAR_WARN 个月内要沦为战区 */
  warSoon(this: Fuweng, i: number): boolean {
    const m = this.warIn(i);
    return m !== null && m <= WAR_WARN;
  },

  /** 变卖家产能拿回多少（地价加楼钱的一半，不跟物价涨，和欠债变卖一样） */
  warSellValue(this: Fuweng, i: number): number {
    const n = (BOARD[i].price! + levelCost(i) * this.s.level[i]) * WAR_SELL_RATE;
    return Math.round(n / 5) * 5;
  },

  /** 这一家能变卖的地（战火将至、是自己的） */
  warSellable(this: Fuweng, who: number): number[] {
    return BOARD.map((_, i) => i).filter((i) => this.s.owner[i] === who && this.warSoon(i));
  },

  /** 轮到自己、掷骰以前：变卖一块战火将至的地 */
  warSell(this: Fuweng, i: number): boolean {
    const s = this.s, who = s.turn, p = s.players[who];
    if (s.phase !== 'start' || p.jail || s.owner[i] !== who || !this.warSoon(i)) return false;
    const n = this.warSellValue(i), t = BOARD[i];
    this.event(who, '变卖家产', `${t.name}眼看要打仗，${p.name}趁早把家产贱卖了，拿回 ${n} 两（地价加楼钱的一半），地空了出来。`);
    this.cash(who, n);
    this.clearLot(i);
    return true;
  },

  /** 地上清空：没主、楼拆光、黑店剪径寨、封条都没了 */
  clearLot(this: Fuweng, i: number): void {
    const s = this.s;
    s.owner[i] = null;
    s.level[i] = 0;
    if (s.black) delete s.black[i];
    if (s.sealed) delete s.sealed[i];
  },

  /** 沦为战区：不管上面有什么都成了无主废墟 */
  ruinLot(this: Fuweng, i: number): string {
    const s = this.s, o = s.owner[i], t = BOARD[i];
    const lost = o === null ? '' : `${s.players[o].name}的${t.name}${s.level[i] ? '连楼带地' : ''}毁于兵火`;
    this.clearLot(i);
    s.ruin = { ...s.ruin, [i]: true };
    return lost;
  },
};
