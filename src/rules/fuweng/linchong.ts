// 水浒大富翁（§15.42）：林冲「火并王伦」——停在别家的山寨，可以和寨主比武，赢了把山寨（连水寨）夺过来（负责人 2026-12-22：
// 林冲不要过路银加成了，要一个主动的、符合他身份的本事）。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局。
import { BOARD, levelCost, levelName } from './board.ts';
import { JINGKANG_ROUND } from './calendar.ts';
import { RAID_FEE } from './factions.ts';
import type { Fuweng } from './game.ts';
import type { Fight, Player, Prompt, PromptRules } from './types.ts';

/** 火并能存几次（开局就有；经过梁山泊补满） */
export const LC_HUOBING_MAX = 1;
/** 寨主守自家山寨，喽啰助阵 +几（平手也算寨主赢；电脑对打：+1 时林冲八家 96 轮名次 3.90，+2 再加付盖楼钱 4.34） */
export const LC_HOLD = 2;
/** 路过也能火并（负责人 2026-12-22 第一版试过：路过也算时八家 96 轮名次 3.51、四家 30 轮 2.34，太强，只算停下的那一格） */
export const LC_PASS = false;
/** 夺下山寨给原寨主的盘缠：地价的几倍（地价不跟物价涨，和快活林夺店一样）+ 扩建花费的几成（跟着物价涨） */
export const LC_PAY = 1, LC_BUILD = 1;
/** 输了赔几份汤药钱（一份 RAID_FEE，跟着物价涨） */
export const LC_FAIL = 2;

export const linchongMethods = {
  /** 林冲这回合能火并的别家山寨（只看停下的那一格；LC_PASS 时走过的也算，挑扩建得最高的一座） */
  huobingTile(this: Fuweng, who: number): number {
    const s = this.s, p = s.players[who];
    if (p.hero !== 'linchong' || p.jail || p.out || (p.huobing ?? LC_HUOBING_MAX) <= 0) return -1;
    const tiles = [...new Set([...(LC_PASS ? this.passPath : []), p.pos])].filter((i) => {
      const o = s.owner[i];
      return BOARD[i].kind === 'camp' && o !== null && o !== who && !s.players[o].out && this.warIn(i) === null && this.mayOwn(who, i);
    });
    if (!tiles.length) return -1;
    return tiles.sort((a, b) => s.level[b] - s.level[a] || (b === p.pos ? 1 : 0) - (a === p.pos ? 1 : 0))[0];
  },

  /** 火并夺下来付多少：地价 × LC_PAY */
  huobingPay(this: Fuweng, i: number): number {
    return Math.round(((BOARD[i].price ?? 0) * LC_PAY + this.s.level[i] * this.inf(levelCost(i)) * LC_BUILD) / 5) * 5;
  },

  /** 第 23 步：林冲火并王伦 */
  offerHuobing(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = this.huobingTile(who);
    if (i < 0) return 'go';
    const o = s.owner[i]!, O = s.players[o], pay = this.huobingPay(i);
    if (p.cash < pay + 50) return 'go';
    const f: Fight = { kind: 'huobing', tile: i, def: o, atk: who, defs: [], atks: [], resume: 0, at: 0 };
    const pc = Math.round(this.fightOdds(f) * 100), here = i === p.pos;
    const camp = `${O.name}的${BOARD[i].name}${s.level[i] ? `（${levelName(i, s.level[i])}）` : ''}`;
    return this.ask({
      kind: 'huobing', who, other: o, ref: i, title: '火并王伦',
      text: `${here ? '停在' : '路过'}${camp}。林冲可以学当年水亭上火并王伦，和寨主比武夺寨：赢了山寨连同${s.level[i] ? '水寨' : '寨栅'}归你，付 ${pay} 两（地价${s.level[i] ? ' + 扩建花费' : ''}）打发${O.name}下山，绿林 +1${here ? '，这回不交过路银' : ''}；输了赔 ${this.inf(RAID_FEE) * LC_FAIL} 两汤药钱${here ? '，过路银照交' : ''}。不扣官府（绿林里的事，官府不管）。火并一回用掉一次，经过梁山泊补上（最多 ${LC_HUOBING_MAX} 次）。比武各掷一颗骰子再加：${this.powerText(f)}。胜算约 ${pc}%。`,
      options: [{ key: 'go', label: `火并夺寨（赢了付 ${pay} 两，胜算约 ${pc}%）` }, { key: 'no', label: '算了' }],
    });
  },

  /** 火并结算 */
  resolveHuobing(this: Fuweng, f: Fight, atkWin: boolean, score: string): void {
    const s = this.s, P = s.players, i = f.tile!, t = BOARD[i], A = P[f.atk], D = P[f.def];
    A.huobing = Math.max(0, (A.huobing ?? LC_HUOBING_MAX) - 1);
    if (atkWin) {
      const pay = Math.min(this.huobingPay(i), Math.max(0, A.cash));
      this.event(f.atk, `火并${t.name}`, `${score}。${A.name}在聚义厅上打翻了${D.name}，夺了${t.name}${s.level[i] ? `（连${levelName(i, s.level[i])}）` : ''}，给他 ${pay} 两盘缠打发下山。绿林 +1。`);
      this.cash(f.atk, -pay);
      this.cash(f.def, pay);
      s.owner[i] = f.atk;
      delete s.sealed[i];
      this.repFx(f.atk, 'lulin', 1);
      this.grudge(f.def, f.atk, this.inf(t.price ?? 0), `火并夺了他的${t.name}`);
    } else {
      const fee = this.inf(RAID_FEE) * LC_FAIL;
      this.event(f.def, `${t.name}守住了`, `${score}。${D.name}的喽啰一拥而上，打退了${A.name}，${A.name}赔汤药钱 ${fee} 两。`);
      this.charge(f.atk, fee, f.def);
    }
  },
};

export const linchongPrompts: PromptRules = {
  huobing: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key === 'go') this.s.fight = { kind: 'huobing', tile: pr.ref!, def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
    },
    /** 电脑算账：夺过来以后这座山寨往后的进账（自己山寨多一座，过路银翻倍）+ 对手少了的，减去盘缠；输了赔汤药钱 */
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const s = this.s, i = pr.ref!, o = pr.other!;
      const w = this.fightOdds({ kind: 'huobing', tile: i, def: o, atk: who, defs: [], atks: [], resume: 0, at: 0 });
      const pay = this.huobingPay(i);
      if (p.cash - pay < 200) return -1000;
      const left = Math.max(0, (s.rounds || JINGKANG_ROUND) - s.round);
      const others = s.players.filter((q, k) => k !== who && !q.out).length;
      const flow = Math.min(900, (left * others * this.rent(i) * 1.5) / BOARD.length);
      const saved = i === p.pos ? this.rentDue(who, i) : 0;
      const hurt = this.ahead(o) ? 80 : 20;
      return w * (flow + saved + hurt - pay + (BOARD[i].price ?? 0) + this.repValue(who, 'lulin', 1)) - (1 - w) * this.inf(RAID_FEE) * LC_FAIL;
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'go') return { who: pr.other! };
      return null;
    },
  },
};
