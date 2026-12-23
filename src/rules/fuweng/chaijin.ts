// 水浒大富翁（§15.42）：柴进「大官人」花钱结交（负责人 2026-12-23：柴进弱，给他两处拿钱换声望的地方）——
// 经过或停在梁山泊，拿钱换绿林；停在官府课税，拿钱换官府（满江红里按所在区：宋区宋廷、金区金国，无主区没人收）。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局。
import { BOARD } from './board.ts';
import { type Faction, FACTION_NAMES, REP_MAX } from './factions.ts';
import type { Fuweng } from './game.ts';
import type { Player, Prompt, PromptRules } from './types.ts';
import { inJk } from './zones.ts';

/** 底价（跟着物价涨，关系越高越贵：底价 × max(1, 1 + 关系/2)，和高唐州、十字坡一样；一次换 1 点） */
export const CJ_LULIN_BASE = 100, CJ_GOV_BASE = 120;

export const chaijinMethods = {
  /** 柴进这一步能结交哪一方（null = 没有） */
  chaiRep(this: Fuweng, who: number): Faction | null {
    const s = this.s, p = s.players[who], t = BOARD[p.pos];
    if (p.hero !== 'chaijin' || p.jail || p.out || !this.open('power')) return null;
    if (t.kind === 'tax') return inJk(s) ? this.localRep(p.pos) : 'gov';
    if (p.pos === 0 || this.passPath.includes(0)) return 'lulin';
    return null;
  },

  chaiCost(this: Fuweng, who: number, f: Faction): number {
    const r = this.s.players[who].rep[f];
    return Math.max(5, Math.round((this.inf(f === 'lulin' ? CJ_LULIN_BASE : CJ_GOV_BASE) * Math.max(1, 1 + r / 2)) / 5) * 5);
  },

  offerChai(this: Fuweng, who: number): 'go' | 'ask' {
    const p = this.s.players[who], f = this.chaiRep(who);
    if (f === null || p.rep[f] >= REP_MAX) return 'go';
    const cost = this.chaiCost(who, f), name = FACTION_NAMES[f];
    if (p.cash < cost) return 'go';
    const lulin = f === 'lulin';
    return this.ask({
      kind: 'chai', who, ref: f === 'lulin' ? 0 : f === 'gov' ? 1 : f === 'jin' ? 2 : 3,
      title: lulin ? '大官人结交好汉' : '大官人打点衙门',
      text: `${lulin ? '路过梁山泊，柴大官人备了酒礼送上山去，结交众头领' : '官府课税的衙门里，柴大官人顺手打点上下'}：花 ${cost} 两，${name} +1。关系越高，要花的越多。`,
      options: [{ key: 'pay', label: `${lulin ? '送礼' : '打点'}（${cost} 两，${name} +1）` }, { key: 'no', label: '不了' }],
    });
  },
};

const REF: Faction[] = ['lulin', 'gov', 'jin', 'shang'];

export const chaijinPrompts: PromptRules = {
  chai: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key !== 'pay') return;
      const f = REF[pr.ref ?? 0], cost = this.chaiCost(who, f), p = this.s.players[who];
      this.log(`${p.name}${f === 'lulin' ? '给梁山泊送了酒礼' : '打点了衙门'}，花了 ${cost} 两。`, who);
      this.charge(who, cost, null);
      this.repFx(who, f, 1);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key !== 'pay') return 0;
      const f = REF[pr.ref ?? 0], cost = this.chaiCost(who, f);
      if (p.cash < cost * 3) return -100;
      return this.repValue(who, f, 1) + ((f === 'gov' || f === 'jin') && this.wanted(who) ? 60 : 0) - cost * 0.4;
    },
  },
};
