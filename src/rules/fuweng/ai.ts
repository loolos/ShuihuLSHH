// 水浒大富翁（§15.42）：电脑——掷骰、买地、做选择。各种选择的估值在各玩法文件的 PromptRule.ai 里。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD } from './board.ts';
import { type Faction, REP_MAX, REP_MIN } from './factions.ts';
import { CHARGES } from './law.ts';
import { POT_NEED, POT_ROLL, POT_WANTED } from './estate.ts';
import type { Fuweng } from './game.ts';
import { JOIN_NOISE } from './heroes.ts';
import { PROMPTS } from './prompts.ts';
import type { Player, Prompt } from './types.ts';
import { JK_START, zoneOf } from './zones.ts';

/** 吃官司：判下来的机会和平均扣几点官府 */
const CHARGE_JAIL_P = CHARGES.filter((c) => c.gov).length / CHARGES.length;
const CHARGE_GOV_AVG = CHARGES.reduce((a, c) => a + c.gov, 0) / CHARGES.length;

/** 电脑找第一名的麻烦（负责人 2026-12-06）：对第一名下手估值 ×1.3 再加一点，第二名以下互相下手减一点 */
export const AI_LEAD_MUL = 1.3, AI_LEAD_ADD = 40, AI_PEER_SUB = 30;

/** 电脑给声望的估价倍数（负责人 2026-12-23：电脑不重视声望。试打量出开局多 1 点声望约值 150–250 两，原来只算 30–55 两；前 96 轮翻倍，满江红里翻倍会让宋江垫底，照旧） */
const REP_VALUE_MUL = 2;
export const aiMethods = {
  /** 电脑走一步；返回 false 表示这一步该真人来 */
  aiStep(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    if (s.phase === 'over') return false;
    if (s.phase === 'choice') return !s.players[s.prompt!.who].human && this.choose(this.aiPrompt());
    if (p.human) return false;
    switch (s.phase) {
      case 'start': {
        if (p.jail && (p.pardons || (p.cash > 250 + this.bailCost() && (s.round < 12 || p.jail >= 3)))) this.bail();
        if (p.jail && this.canLulinOut() && (p.jail >= 2 || this.jailStars(s.turn) >= 2)) this.lulinOut();
        if (p.jail && this.canFavorOut() && (p.jail >= 2 || this.jailStars(s.turn) >= 2)) this.favorOut();
        if (p.jail && this.canRivalOut() && (p.jail >= 2 || this.jailStars(s.turn) >= 2)) this.rivalOut();
        if (p.jail && this.canBreakOut() && this.breakOdds() > 1 / 6) return this.breakOut();
        const tgt = this.aiFrameTarget();
        if (tgt >= 0) this.frame(tgt);
        const fix = this.aiFixRoll();
        if (fix) return this.fixRoll(fix);
        return this.roll(this.aiDice());
      }
      case 'rolled':
        if (p.rerolls > 0 && this.aiBadLanding()) return this.reroll();
        return this.go();
      case 'buy': {
        // 第二级两路：酒店官府 +2 以上才开黑店（每麻翻一人掉一点官府）；山寨官府 +2 以上开剪径寨（每抢一次掉一点），不然投名状
        // 战区里的地不买、不盖（§15.43）
        if (this.warIn(p.pos) !== null) return this.buy(false);
        // 满江红·无主区（山寨除外）的地收不到过路银，不买不盖
        if (zoneOf(s, p.pos) === 'free' && BOARD[p.pos].kind !== 'camp') return this.buy(false);
        if (this.offer === 'build') return this.buy(p.cash - this.buildCost(p.pos) >= 150, BOARD[p.pos].kind === 'camp' ? p.rep.gov < 2 : p.rep.gov >= 2);
        const reserve = 120 + Math.min(96, this.elapsed) * 8;
        return this.buy(p.cash - this.priceFor(p.pos) >= reserve || this.completesGroup(s.turn, p.pos));
      }
      case 'done':
        return this.next();
    }
    return false;
  },

  completesGroup(this: Fuweng, who: number, i: number): boolean {
    const t = BOARD[i];
    if (t.kind !== 'town') return false;
    return this.groupTiles(t.group!).every((j) => j === i || this.s.owner[j] === who);
  },

  /** 关系变化折成银子（通缉越重越怕） */
  repValue(this: Fuweng, who: number, f: Faction, n: number): number {
    const p = this.s.players[who];
    const RM = this.s.round >= JK_START ? 1 : REP_VALUE_MUL;
    if (f === 'gov') {
      const gov = p.rep.gov, after = Math.max(REP_MIN, Math.min(REP_MAX, gov + n));
      return (after - gov) * (Math.min(gov, after) < 0 ? 80 + 20 * this.wanted(who) : 35 * RM);
    }
    const d = Math.max(REP_MIN, Math.min(REP_MAX, p.rep[f] + n)) - p.rep[f];
    return d * RM * (f === 'lulin' ? (p.hero === 'chaijin' ? 30 : 45) : f === 'shang' ? 55 : 40);
  },

  /** 电脑做选择：银子 + 关系折成银子比一比，再加一点随机（各家脾气不一样）；返回选项序号 */
  aiPrompt(this: Fuweng): number {
    const s = this.s, pr = s.prompt!, who = pr.who, p = s.players[who];
    // 帮劫 / 帮护送多一些随机（负责人 2026-12-10：别一边倒）
    const noise = pr.kind === 'join' ? JOIN_NOISE : 60;
    const vals = pr.options.map(({ key }) => this.aiOptionValue(pr, key, who, p) + this.aiLeadBias(pr, key, who) + (this.rand() - 0.5) * noise);
    return vals.indexOf(Math.max(...vals));
  },

  aiOptionValue(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
    return PROMPTS[pr.kind].ai.call(this, pr, key, who, p);
  },

  /** 电脑都找第一名的麻烦（负责人 2026-12-06）：劫纲、帮劫、劫寨、查封、拿人、买通差拨对第一名更起劲，帮第一名守纲不起劲；第二名以下互相下手没那么起劲 */
  aiLeadBias(this: Fuweng, pr: Prompt, key: string, who: number): number {
    const lead = this.leader();
    if (lead < 0 || lead === who) return 0;
    const t = PROMPTS[pr.kind].target?.call(this, pr, key);
    if (!t || t.who < 0) return 0;
    const target = t.who, help = !!t.help;
    const v = this.aiOptionValue(pr, key, who, this.s.players[who]);
    if (help) return target === lead ? -AI_LEAD_ADD : 0;
    return target === lead ? Math.max(0, v) * (AI_LEAD_MUL - 1) + AI_LEAD_ADD : -AI_PEER_SUB;
  },

  /** 官府 +4：陷害身家最高、比自己富两成以上、官府还没跌到底的对手；返回 -1 = 不用 */
  aiFrameTarget(this: Fuweng): number {
    if (!this.canFrame()) return -1;
    const s = this.s, me = s.turn;
    const rivals = s.players.map((q, k) => k).filter((k) => k !== me && !s.players[k].out && s.players[k].rep.gov > REP_MIN + 1);
    if (!rivals.length) return -1;
    const best = rivals.sort((a, b) => this.worth(b) - this.worth(a))[0];
    return this.worth(best) > this.worth(me) * 1.2 ? best : -1;
  },

  /** 吴用：照现在的骰点会停在别人很贵的地上就重掷 */
  aiBadLanding(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    const i = (p.pos + s.dice.reduce((a, b) => a + b, 0)) % BOARD.length;
    const o = s.owner[i];
    return (o !== null && o !== s.turn && this.rent(i) >= 100) || BOARD[i].kind === 'gojail';
  },

  /** 绿林 +4：挑一个点数，比照常掷骰的期望好出关系值（1 点绿林）再多 40 两才用；返回 0 = 不用 */
  aiFixRoll(this: Fuweng): number {
    if (!this.canFixRoll()) return 0;
    const p = this.cur, val = (sum: number) => this.tileValue((p.pos + sum) % BOARD.length) + 6 * sum;
    let normal = 0;
    sumDist(2).forEach((pr, sum) => {
      if (pr) normal += pr * val(sum);
    });
    let best = 0, bestV = -Infinity;
    for (let t = 2; t <= 12; t++) if (val(t) > bestV) (bestV = val(t)), (best = t);
    return bestV - normal + this.repValue(this.s.turn, 'lulin', -1) > 40 ? best : 0;
  },

  /** 戴宗：按每种颗数的落点期望挑一个 */
  aiDice(this: Fuweng): number {
    const ch = this.diceChoices();
    if (ch.length === 1) return ch[0];
    const p = this.cur;
    let best = 2, bestV = -Infinity;
    for (const n of ch) {
      const dist = sumDist(n);
      let v = 0;
      dist.forEach((pr, sum) => {
        if (pr) v += pr * (this.tileValue((p.pos + sum) % BOARD.length) + 6 * sum);
      });
      if (v > bestV) (bestV = v), (best = n);
    }
    return best;
  },

  /** 劫生辰纲值多少（数目大要掷骰、多一星通缉） */
  potValue(this: Fuweng, who: number, sure = false): number {
    const pot = this.s.pot;
    if (pot <= this.inf(POT_ROLL)) return pot;
    return pot * (sure ? 1 : (7 - POT_NEED) / 6) + this.repValue(who, 'gov', -POT_WANTED);
  },

  tileValue(this: Fuweng, i: number): number {
    const t = BOARD[i], o = this.s.owner[i], me = this.s.turn;
    if (t.kind === 'gojail') return -150 * CHARGE_JAIL_P + this.repValue(me, 'gov', -CHARGE_GOV_AVG); // 吃官司：按罪名的平均算
    if (t.kind === 'tax') return -this.taxOf(i);
    if (t.kind === 'pot') return this.potValue(me);
    if (t.kind === 'card') return 20;
    if (o === me && this.ownRent(i)) return this.ownRent(i);
    if (t.price) {
      if (o === null) return this.cur.cash > t.price + 150 ? 60 : 0;
      if (o !== me) return -this.rent(i);
    }
    return 0;
  },
};

/** n 颗骰子的点数分布：下标 = 点数和 */
function sumDist(n: number): number[] {
  let d = [1];
  for (let k = 0; k < n; k++) {
    const nd = new Array(d.length + 6).fill(0);
    d.forEach((v, s) => {
      for (let f = 1; f <= 6; f++) nd[s + f] += v / 6;
    });
    d = nd;
  }
  return d;
}
