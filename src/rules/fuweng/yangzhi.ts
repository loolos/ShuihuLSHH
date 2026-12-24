// 水浒大富翁（§15.42）：杨志「押纲」——路过就能接纲、护纲自带 +1、押纲时第一颗骰子定路上的事、怨气满了军汉哗变、破产前卖刀（负责人 2026-12-19）。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局。
import { BOARD } from './board.ts';
import { missionOf, convoyRep, MISSION_FINE, MISSIONS } from './convoy.ts';
import type { Fuweng } from './game.ts';
import { type Faction, repName } from './factions.ts';
import type { Convoy, Player, Prompt, PromptRules } from './types.ts';

/** 怨气攒到几军汉哗变（纲丢了，和被劫一样罚） */
export const YZ_MUTINY = 5;
/** 卖祖传宝刀换几两（跟着物价涨；一局一回，现银不够付账时自动卖） */
export const YZ_SABER = 300;
/** 杨志护纲比武另加：自己押的、帮别家护的都算（负责人 2026-12-19：自带 +2） */
export const YZ_HELP_POWER = 1;

/** 押纲时第一颗骰子 1–6：多走几步、这回合押纲比武加减、怨气加几（负责人 2026-12-19 第二版） */
export const YZ_MARCH: { steps: number; power: number; grumble: number; text: string }[] = [
  { steps: 0, power: -2, grumble: 1, text: '军汉们怨声载道，死活不肯出力：在下回掷骰之前，押纲比武 -2，怨气 +1' },
  { steps: 0, power: -1, grumble: 1, text: '军汉们磨磨蹭蹭，嘴里嘟囔：在下回掷骰之前，押纲比武 -1，怨气 +1' },
  { steps: -1, power: 1, grumble: 0, text: '日头毒，军汉们躲在树荫下歇脚，养足了精神：少走 1 步，在下回掷骰之前押纲比武 +1' },
  { steps: 2, power: 0, grumble: 0, text: '赶着凉快上路：多走 2 步' },
  { steps: 4, power: 1, grumble: 0, text: '军汉们士气正旺，加紧赶路：多走 4 步，在下回掷骰之前押纲比武 +1' },
  { steps: 6, power: 0, grumble: 1, text: '拿藤条抽着军汉赶路：多走 6 步，怨气 +1' },
]
/** 丢纲掷骰：认罪扣几点、落草扣几点换几点绿林 */
export const YZ_LOST_REP = 2, YZ_LOST_OUTLAW = 3, YZ_LOST_LULIN = 2;
/** 犒赏军汉：每点怨气花几两（跟着物价涨） */
export const YZ_FEAST = 30;

/** 纲丢了（被劫、误期、哗变）罚多少（负责人 2026-12-19：去掉了加注） */
export function convoyFine(this: Fuweng, c: Convoy): number {
  return this.inf(MISSION_FINE);
}

export const yangzhiMethods = {
  convoyFine,

  /** 杨志押纲掷完骰子：按第一颗骰子定路上的事，返回多走（少走）几步；怨气满了当场哗变 */
  yzMarch(this: Fuweng, who: number): number {
    const s = this.s, p = s.players[who], c = p.convoy;
    if (p.hero !== 'yangzhi' || !c || !s.dice.length) return 0;
    const e = YZ_MARCH[s.dice[0] - 1];
    c.weak = e.power < 0 ? -e.power : undefined;
    c.boost = e.power > 0 ? e.power : undefined;
    if (c.powerTurns && --c.powerTurns <= 0) c.power = c.powerTurns = undefined;
    c.grumble = (c.grumble ?? 0) + e.grumble;
    const total = s.dice.reduce((a, b) => a + b, 0);
    // 负责人 2026-12-24：用绿林定了点数，第一颗骰子就不再加减步数（护纲、怨气照算）
    const steps = s.fixedRoll ? 0 : Math.max(1, total + e.steps) - total;
    this.log(`${p.name}押着${this.mName(missionOf(this.s, c.m))}，第一颗骰子 ${s.dice[0]}：${e.text}${s.fixedRoll && e.steps ? '（这一步是托绿林定的点数，不加减步数）' : ''}${c.grumble ? `（怨气 ${c.grumble}/${YZ_MUTINY}）` : ''}。`, who);
    if (c.grumble >= YZ_MUTINY) {
      const m = missionOf(this.s, c.m), cr = convoyRep(s, m), fine = this.convoyFine(c);
      p.convoy = null;
      this.event(who, '军汉哗变', `杨志一路打骂，军汉们忍不下去，一哄而散，${this.mName(m)}也丢了。失陷官物，罚银 ${fine} 两，${cr === 'jin' ? '金国' : '官府'} -1。`);
      this.repFx(who, cr, -1);
      this.charge(who, fine, null);
      this.yzLost(who, cr);
      return 0;
    }
    return steps;
  },

  /** 杨志丢了纲（被劫、误期、哗变），照常罚过以后再掷一颗骰子定额外的罪（负责人 2026-12-19）：1–2 再罚一份，3–4 认罪，5–6 落草 */
  yzLost(this: Fuweng, who: number, cr: Faction): void {
    const p = this.s.players[who];
    if (p.hero !== 'yangzhi' || p.out) return;
    const d = this.die(), side = repName(cr, this.s);
    if (d <= 2) {
      const n = this.inf(MISSION_FINE);
      this.event(who, '追赔官物', `掷 ${d}：上头不肯罢休，要杨志赔补失陷的官物，再罚 ${n} 两。`);
      this.charge(who, n, null);
    } else if (d <= 4) {
      this.event(who, '认罪受罚', `掷 ${d}：杨志回去请罪，挨了一顿板子，丢了差使。${side} -${YZ_LOST_REP}。`);
      this.repFx(who, cr, -YZ_LOST_REP);
    } else {
      this.event(who, '落草为寇', `掷 ${d}：杨志想道「如今闪得俺有家难奔，有国难投」，索性上山落了草。${side} -${YZ_LOST_OUTLAW}，绿林 +${YZ_LOST_LULIN}。`);
      this.repFx(who, cr, -YZ_LOST_OUTLAW);
      this.repFx(who, 'lulin', YZ_LOST_LULIN);
    }
  },

  /** 杨志路过就能接纲：这回合走过的格子（含停下的）里能接的纲 */
  yzMissionTiles(this: Fuweng, who: number): string[] {
    const p = this.s.players[who];
    if (p.hero !== 'yangzhi') return [BOARD[p.pos].name];
    // 负责人 2026-12-21 发现接不到：lastPath 在第 0 步（路上碰人）就清掉了，这里用 passPath
    return [...new Set([...this.passPath, p.pos].map((i) => BOARD[i].name))];
  },

  /** 杨志押着纲、有怨气，停在酒店或酒楼以上的州县：可以犒赏军汉，怨气清零（负责人 2026-12-19：原来是随机事件） */
  offerFeast(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], c = p.convoy;
    if (p.hero !== 'yangzhi' || !c || !c.grumble || p.jail || p.out) return 'go';
    if (!(t.kind === 'inn' || (t.kind === 'town' && s.level[i] >= 2))) return 'go';
    const cost = this.inf(YZ_FEAST) * c.grumble;
    if (p.cash < cost) return 'go';
    return this.ask({
      kind: 'feast', who, title: '犒赏军汉',
      text: `${t.name}有酒有肉。军汉们现在怨气 ${c.grumble}/${YZ_MUTINY}（满了就哗变，纲丢了照罚）。摆几桌酒肉犒赏他们，每点怨气 ${this.inf(YZ_FEAST)} 两，一共 ${cost} 两，怨气全消${t.kind === 'town' && s.owner[i] !== null && s.owner[i] !== who ? `，钱付给店主${s.players[s.owner[i]!].name}` : ''}。`,
      options: [{ key: 'go', label: `犒赏（${cost} 两）` }, { key: 'no', label: '不犒赏' }],
    });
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

export const yangzhiPrompts: PromptRules = {
  feast: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      const s = this.s, p = s.players[who], c = p.convoy;
      if (key !== 'go' || !c) return;
      const cost = this.inf(YZ_FEAST) * (c.grumble ?? 0), o = s.owner[p.pos];
      const to = BOARD[p.pos].kind === 'town' && o !== null && o !== who ? o : null;
      this.log(`${p.name}摆酒犒赏军汉，花 ${cost} 两${to !== null ? `给${s.players[to].name}` : ''}，怨气全消。`, who);
      c.grumble = 0;
      this.charge(who, cost, to);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const g = p.convoy?.grumble ?? 0, cost = this.inf(YZ_FEAST) * g;
      // 离哗变还差两点以内就犒赏；钱多时差三点也犒赏
      return g >= YZ_MUTINY - 2 || (g >= YZ_MUTINY - 3 && p.cash > cost * 10) ? 1 : -1;
    },
  },
};
