// 水浒大富翁（§15.42）：杨志「押纲」——路过就能接纲、加注、押纲时第一颗骰子定路上的事、怨气满了军汉哗变、破产前卖刀（负责人 2026-12-19）。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局。
import { BOARD } from './board.ts';
import { convoyRep, MISSION_FINE, MISSIONS } from './convoy.ts';
import type { Fuweng } from './game.ts';
import type { Convoy } from './types.ts';

/** 加注押运：赏银、罚银都乘几 */
export const YZ_BET = 2;
/** 怨气攒到几军汉哗变（纲丢了，和被劫一样罚） */
export const YZ_MUTINY = 3;
/** 卖祖传宝刀换几两（跟着物价涨；一局一回，现银不够付账时自动卖） */
export const YZ_SABER = 300;
/** 帮别家护纲比武另加（负责人 2026-12-19） */
export const YZ_HELP_POWER = 1;

/** 押纲时第一颗骰子 1–6：多走几步、这回合押纲比武加减、怨气加几 */
export const YZ_MARCH: { steps: number; power: number; grumble: number; text: string }[] = [
  { steps: 0, power: -1, grumble: 1, text: '军汉们怨声载道，不肯出力：在下回掷骰之前，押纲比武 -1，怨气 +1' },
  { steps: -1, power: 0, grumble: 0, text: '日头毒，军汉们躲在树荫下歇脚：少走 1 步' },
  { steps: 0, power: 0, grumble: 0, text: '一路平安无事' },
  { steps: 0, power: 0, grumble: 0, text: '一路平安无事' },
  { steps: 1, power: 0, grumble: 0, text: '催着军汉加紧赶路：多走 1 步' },
  { steps: 2, power: 0, grumble: 1, text: '拿藤条抽着军汉赶路：多走 2 步，怨气 +1' },
];

/** 纲丢了（被劫、误期、哗变）罚多少：加注的翻倍 */
export function convoyFine(this: Fuweng, c: Convoy): number {
  return this.inf(MISSION_FINE) * (c.bet ? YZ_BET : 1);
}

export const yangzhiMethods = {
  convoyFine,

  /** 杨志押纲掷完骰子：按第一颗骰子定路上的事，返回多走（少走）几步；怨气满了当场哗变 */
  yzMarch(this: Fuweng, who: number): number {
    const s = this.s, p = s.players[who], c = p.convoy;
    if (p.hero !== 'yangzhi' || !c || !s.dice.length) return 0;
    const e = YZ_MARCH[s.dice[0] - 1];
    c.weak = e.power < 0 ? true : undefined;
    c.grumble = (c.grumble ?? 0) + e.grumble;
    const total = s.dice.reduce((a, b) => a + b, 0);
    const steps = Math.max(1, total + e.steps) - total;
    this.log(`${p.name}押着${this.mName(MISSIONS[c.m])}，第一颗骰子 ${s.dice[0]}：${e.text}${c.grumble ? `（怨气 ${c.grumble}/${YZ_MUTINY}）` : ''}。`, who);
    if (c.grumble >= YZ_MUTINY) {
      const m = MISSIONS[c.m], cr = convoyRep(s, m), fine = this.convoyFine(c);
      p.convoy = null;
      this.event(who, '军汉哗变', `杨志一路打骂，军汉们忍不下去，一哄而散，${this.mName(m)}也丢了。失陷官物，罚银 ${fine} 两${c.bet ? '（加了注，翻倍）' : ''}，${cr === 'jin' ? '金国' : '官府'} -1。`);
      this.repFx(who, cr, -1);
      this.charge(who, fine, null);
      return 0;
    }
    return steps;
  },

  /** 杨志路过就能接纲：这回合走过的格子（含停下的）里能接的纲 */
  yzMissionTiles(this: Fuweng, who: number): string[] {
    const p = this.s.players[who];
    if (p.hero !== 'yangzhi') return [BOARD[p.pos].name];
    return [...new Set([...this.lastPath, p.pos].map((i) => BOARD[i].name))];
  },

  /** 杨志现银不够付账：卖祖传宝刀（一局一回） */
  yzSaber(this: Fuweng, who: number): void {
    const p = this.s.players[who];
    if (p.hero !== 'yangzhi' || p.saber || p.out || p.cash >= 0) return;
    p.saber = true;
    const n = this.inf(YZ_SABER);
    this.event(who, '杨志卖刀', `${p.name}盘缠使尽，只得把祖传宝刀插了草标上街去卖，换回 ${n} 两（一局只能卖这一回）。`);
    this.cash(who, n);
  },
};
