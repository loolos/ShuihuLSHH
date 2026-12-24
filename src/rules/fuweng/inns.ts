// 水浒大富翁（§15.42）：几家有名的酒店各自的绝活（负责人 2026-12-10）。
// 十字坡、浔阳楼的在 estate.ts payRent 里；这里是朱贵酒店、快活林、景阳冈。
import { BOARD, INN_TRICK_P, levelCost } from './board.ts';
import { JINGKANG_ROUND } from './calendar.ts';
import { RAID_FEE } from './factions.ts';
import type { Fuweng } from './game.ts';
import { HERO_POWER, RUAN_WATER } from './heroes.ts';
import type { Fight, Player, Prompt, PromptRules } from './types.ts';

/** 朱贵酒店：官府 +2 以上的来客被当成官府的人麻翻，劫走现银的 5%（最多 400 两），店主绿林 +1 */
export const ZHUGUI_GOV = 2, ZHUGUI_PCT = 0.05, ZHUGUI_MAX = 400;
/** 快活林夺店：店主护店 +2；夺下来付地价 + 一半建筑花费；输了赔两份汤药钱 */
export const SEIZE_DEF = 2, SEIZE_BUILD_SHARE = 0.5;
/** 武松来夺快活林，醉打蒋门神，比武再 +2（负责人 2026-12-11） */
export const WUSONG_SEIZE = 2;
/** 景阳冈打虎：掷一颗骰子 + 本事 + 醉意够 TIGER_NEED 就打死，赏 TIGER_REWARD 两、官府 +1；打不过照常往回跑，再丢 TIGER_LOSS 两 */
export const TIGER_NEED = 6, TIGER_REWARD = 100, TIGER_LOSS = 60;
/** 号箭送船不去离店不到几步的水边（梁山泊、石碣村就在店旁边；负责人 2026-12-24：去处五个上下、分散各处） */
export const BOAT_MIN_STEPS = 3;
export const TIGER_SURE: string[] = ['wusong', 'likui'];

export const innMethods = {
  /** 交完过路银以后：朱贵酒店劫官府客人 */
  innTrick(this: Fuweng, who: number, i: number): void {
    const s = this.s, p = s.players[who], o = s.owner[i]!, t = BOARD[i], owner = s.players[o];
    if (t.name === '朱贵酒店' && p.rep.gov >= ZHUGUI_GOV && this.rand() < INN_TRICK_P) {
      const take = Math.min(ZHUGUI_MAX, Math.round((p.cash * ZHUGUI_PCT) / 5) * 5);
      if (take > 0) {
        this.log(`朱贵看${p.name}是官府里走动的人，在酒里下了蒙汗药，从他身上搜走 ${take} 两送到${owner.name}手里，山寨记下一功。`, who);
        this.charge(who, take, o);
        this.repFx(o, 'lulin', 1);
      }
    }
  },

  /** 景阳冈碰上大虫：打（武松、李逵必胜）或者逃；逃了、打输了都往回跑，有主时丢下过路银 */
  tiger(this: Fuweng, who: number, flee: boolean): void {
    const s = this.s, p = s.players[who], i = p.pos, o = s.owner[i];
    if (!flee) {
      let win = TIGER_SURE.includes(p.hero);
      if (win) this.log(`${p.name}三拳两脚，把大虫打死在冈上。`, who);
      else {
        const d = this.die(), bonus = this.tigerBonus(who);
        this.beats.push({ t: 'dice', who, dice: [d] });
        win = d + bonus >= TIGER_NEED;
        this.log(`${p.name}上去打虎：掷 ${d}${bonus ? ` + ${bonus}` : ''} = ${d + bonus}，${win ? '打死了大虫' : `不够 ${TIGER_NEED}，被大虫扑伤`}。`, who);
        if (p.drunk) p.drunk = undefined;
      }
      if (win) {
        const n = this.inf(TIGER_REWARD);
        this.log(`阳谷县赏 ${p.name} ${n} 两打虎的赏银。`, who);
        this.cash(who, n);
        this.localFx(who, 1);
        return;
      }
    }
    if (!flee) {
      // 负责人 2026-12-10：打不过照常往回跑，慌乱里还丢了些银子（有主时落进店主手里）
      const lost = Math.min(p.cash, this.inf(TIGER_LOSS));
      const to = o !== null && o !== who ? o : null;
      this.log(`${p.name}被大虫扑伤，慌乱里丢了 ${lost} 两${to !== null ? `，被${s.players[to].name}店里的猎户拾去` : ''}。`, who);
      this.charge(who, lost, to);
      if (p.out) return;
    }
    if (o !== null && o !== who) this.applyFx(who, { t: 'dropRent' });
    if (p.out) return;
    const n = 2 + Math.floor(this.rand() * 5);
    this.log(`${p.name}往回跑了 ${n} 步。`, who);
    this.advance(who, -n);
    this.land(who, false);
  },

  /** 打虎的加值：本事 + 醉意 */
  tigerBonus(this: Fuweng, who: number): number {
    const p = this.s.players[who];
    return (HERO_POWER[p.hero] ?? 0) + (p.drunk?.n ?? 0);
  },

  /** 电脑算打虎 / 逃命值多少 */
  tigerValue(this: Fuweng, who: number, flee: boolean): number {
    const s = this.s, p = s.players[who], i = p.pos, o = s.owner[i];
    const rent = o !== null && o !== who ? this.rentDue(who, i) : 0;
    const run = -rent - 40;
    if (flee) return run;
    const w = TIGER_SURE.includes(p.hero) ? 1 : Math.max(0, Math.min(1, (7 - (TIGER_NEED - this.tigerBonus(who))) / 6));
    return w * (this.inf(TIGER_REWARD) + 35 - rent) + (1 - w) * (run - this.inf(TIGER_LOSS));
  },

  /** 快活林：夺店要付多少（地价 + 一半建筑花费） */
  seizeCost(this: Fuweng, i: number): number {
    return (BOARD[i].price ?? 0) + Math.round((this.s.level[i] * this.inf(levelCost(i)) * SEIZE_BUILD_SHARE) / 5) * 5;
  },

  /** 快活林夺店结算：diff = 来客总点数 - 店主总点数（平手算店主赢） */
  resolveSeize(this: Fuweng, f: Fight, diff: number, x: number, y: number, a: number, d: number, aParts: string[], dParts: string[]): void {
    const s = this.s, P = s.players, i = f.tile!, t = BOARD[i], A = P[f.atk], D = P[f.def];
    const atkWin = diff > 0;
    this.beats.push({
      t: 'fight', who: f.atk, atkWin, title: `醉打蒋门神 · ${t.name}`,
      atk: { ids: [f.atk], label: '夺店', roll: x, power: a, parts: aParts, ...this.shotOf(f.atk) },
      def: { ids: [f.def], label: '店主', roll: y, power: d, parts: dParts, ...this.shotOf(f.def) },
    });
    const how = (roll: number, parts: string[], tot: number) => `掷 ${roll}${parts.map((q) => `，${q}`).join('')}，共 ${tot}`;
    const score = `${A.name}${how(x, aParts, x + a)}；${D.name}${how(y, dParts, y + d)}`;
    if (atkWin) {
      const cost = this.seizeCost(i), saved = this.rentDue(f.atk, i);
      this.event(f.atk, `夺了${t.name}`, `${score}。${A.name}打翻了${D.name}，付 ${cost} 两把${t.name}夺了过来，这回不交过路银（免了 ${saved} 两）。`);
      this.cash(f.atk, -cost);
      this.cash(f.def, cost);
      s.owner[i] = f.atk;
      delete s.sealed[i];
      this.raided = i;
      this.grudge(f.def, f.atk, cost, `夺了他的${t.name}`);
    } else {
      const fee = this.inf(RAID_FEE) * 2;
      this.event(f.def, `${t.name}守住了`, `${score}。${D.name}守住了${t.name}，${A.name}赔汤药钱 ${fee} 两，过路银照交。`);
      this.charge(f.atk, fee, f.def);
    }
  },

  /** 朱贵酒店的店主停在自家店里：射一支号箭，叫船送到水边的哪一处 */
  offerArrow(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    if (t.name !== '朱贵酒店' || s.owner[i] !== who || p.jail || p.out) return 'go';
    const n = BOARD.length;
    const dests = BOARD.map((_, k) => k).filter((k) => (k - i + n) % n >= BOAT_MIN_STEPS && RUAN_WATER.includes(BOARD[k].name)).sort((x, y) => ((x - i + n) % n) - ((y - i + n) % n));
    if (!dests.length) return 'go';
    return this.ask({
      kind: 'boat', who, title: '号箭送船',
      text: `朱贵在水亭上射出一支响箭，对港芦苇里摇出一只快船。可以坐船顺水去一处水边（一路往前走，经过梁山泊照领银子，到了照常买地、交过路银），也可以留在店里照应。`,
      // 负责人 2026-12-11：每个去处写明是谁的地
      options: [...dests.map((k) => {
        const o = this.s.owner[k], whose = o === who ? '，自家的' : o !== null && o !== undefined ? `，${this.s.players[o].name}的` : BOARD[k].price ? '，没主' : '';
        return { key: String(k), label: `坐船去${BOARD[k].name}（${(k - i + n) % n} 步${whose}）` };
      }), { key: 'no', label: '留在店里' }],
    });
  },
};

export const innPrompts: PromptRules = {
  boat: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      if (key === 'no') return;
      const k = Number(key);
      this.log(`${this.s.players[who].name}坐上梁山的快船，顺水去了${BOARD[k].name}。`, who);
      this.moveTo(who, k);
      this.land(who, false);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 10; // 留在店里：商帮 +1
      const s = this.s, k = Number(key), o = s.owner[k];
      if (o === null) return BOARD[k].price && p.cash >= this.priceFor(k, who) + 200 ? 60 : 0;
      if (o === who) return 20;
      return -this.rentDue(who, k);
    },
  },
};

/** 快活林夺店的电脑算账：赢了以后这家店往后的进账 + 这回免的过路银，减去多付的；输了赔汤药钱 */
export function seizeValue(this: Fuweng, i: number, who: number, p: Player, w: number): number {
  const s = this.s, P = s.players;
  const cost = this.seizeCost(i);
  if (p.cash - cost < 300) return -1000;
  const left = Math.max(0, (s.rounds || JINGKANG_ROUND) - s.round);
  const others = P.filter((q, k) => k !== who && !q.out).length;
  const flow = Math.min(800, (left * others * this.rent(i)) / BOARD.length);
  return w * (flow + this.rentDue(who, i) - (cost - (BOARD[i].price ?? 0))) - (1 - w) * this.inf(RAID_FEE) * 2 - 30;
}
