// 水浒大富翁（§15.42）：盐引——京城买、盐场兑，行价每月涨落。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD } from './board.ts';
import { REP_TOP } from './factions.ts';
import { inJk, JK_START } from './zones.ts';
import { RUAN_LOT, RUAN_YIN_MAX, RUAN_RIG, RUAN_RIG_GOV, RUAN_SALT_BONUS, RUAN_SMUGGLE, RUAN_SMUGGLE_DROP } from './heroes.ts';
import type { Fuweng } from './game.ts';
import type { Player, Prompt, PromptRules } from './types.ts';

export const SALT_START = 100;
export const SALT_MIN = 50, SALT_MAX = 200;
/** 每家最多攥着几张盐引 */
export const YIN_MAX = 6;
/** 在盐场兑出的利（盐引行价上加） */
export const SALT_PROFIT = 40;
/** 盐引行价 = 基价 × 物价 × (1 + SALT_LATE × (物价 − 1))：物价越高，盐引涨得比别的东西还多（负责人 2026-12-10） */
export const SALT_LATE = 0.5;
/** 六月「盐池晒成」每张盐引分得行价的比例（负责人 2026-12-06：手持盐引每年特定时期按行价百分比分成） */
export const YIN_DIVIDEND = 0.15;
/** 满江红：盐引从第 97 轮起多少个月贬到 0、然后作废（负责人 2026-12-12：沦陷战期间 24 回合） */
export const SALT_FADE = 24;
/** 商帮 +2 以上兑盐引每张再多给的 */
export const SHANG_SALT_BONUS = 20;
/** 商帮 +2 以上停在自己的酒店多收的 */
export const SHANG_INN_BONUS = 50;
/** 商埠：买下这几处在当地入了行，商帮 +1（负责人 2026-12-05 要地格也能影响商帮） */
export const SHANG_PORTS = ['东京', '大名府', '江州', '快活林'];
/** 京城榷货务卖盐引，大名府、江州有交引铺倒卖（负责人 2026-12-05 嫌盐引少见，多开两处）；盐场兑盐 */
/** 盐引买卖地归自己：在自家买入地买每张便宜 OWN_SALT_OFF（最低 OWN_SALT_MIN），在自家盐场兑每张多 OWN_SALT_OFF（负责人 2026-12-07） */
export const OWN_SALT_OFF = 20, OWN_SALT_MIN = 10;
export const SALT_BUY_AT = ['东京', '大名府', '江州'];
export const SALT_SELL_AT = ['沧州', '无为军'];
/** 贩私盐（负责人 2026-12-06：停在这格的人可以一起卖或者举报，影响盐引行价）：一起卖，私盐冲了行市，行价跌多少；举报，私盐船被查，行价涨多少 */
export const SMUGGLE_SALT_DROP = 20;
export const SALT_SELL_NOTE: Record<string, string> = { 沧州: '长芦盐场', 无为军: '淮南盐场' };
export const SALT_BUY_NOTE: Record<string, string> = { 东京: '榷货务', 大名府: '交引铺', 江州: '交引铺' };

export const saltMethods = {
  /** 盐引基价换成现在的行价 */
  saltAt(this: Fuweng, base: number): number {
    return Math.round(base * this.saltK);
  },

  /** 满江红：盐引从第 97 轮起 SALT_FADE 个月贬到 0，之后彻底退出（负责人 2026-12-12） */
  saltGone(this: Fuweng): boolean {
    return inJk(this.s) && this.s.round >= JK_START + SALT_FADE;
  },

  /** 盐引彻底退出：手里的盐引作废 */
  saltEnd(this: Fuweng) {
    const held = this.s.players.filter((p) => !p.out && p.yin).map((p) => `${p.name} ${p.yin} 张`);
    this.event(this.s.turn, `${this.date} · 盐引作废`, `兵荒马乱，盐场、榷货务都散了，盐引成了废纸，再也买不到、兑不出。${held.length ? `作废的：${held.join('、')}。` : ''}`);
    for (const p of this.s.players) p.yin = 0;
  },

  /** 这一家最多攥几张盐引（阮氏三雄 10 张，负责人 2026-12-09） */
  yinMax(this: Fuweng, who: number): number {
    return this.s.players[who].hero === 'ruan' ? RUAN_YIN_MAX : YIN_MAX;
  },

  /** 这一家买一张盐引要花多少（行价 × 商帮折扣） */
  saltBuy(this: Fuweng, who: number): number {
    const base = Math.round(this.saltPrice * this.shangRate(who));
    return this.ownsHere(who) ? Math.max(this.saltAt(OWN_SALT_MIN), base - this.saltAt(OWN_SALT_OFF)) : base;
  },

  /** 脚下这格是不是自己的（盐引买卖地的东家价） */
  ownsHere(this: Fuweng, who: number): boolean {
    return this.s.owner[this.s.players[who].pos] === who;
  },

  /** 这一家在盐场兑一张盐引得多少（行价 + 40，商帮 +2 以上再 +20） */
  saltSell(this: Fuweng, who: number): number {
    return this.saltPrice + this.saltAt(SALT_PROFIT + (this.shangAt(who) >= 2 ? SHANG_SALT_BONUS : 0) + (this.ownsHere(who) ? OWN_SALT_OFF : 0) + (this.s.players[who].hero === 'ruan' ? RUAN_SALT_BONUS : 0));
  },

  /** 京城买盐引；盐场兑出 */
  offerSalt(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], name = BOARD[p.pos].name;
    if (!this.open('salt')) return 'go';
    const buy = this.saltBuy(who);
    // 负责人 2026-12-09：阮氏三雄在水边能买、能兑盐引，能抬价、压价、贩私盐——每回停下只能挑一样做
    // 负责人 2026-12-14（简化）：满江红里盐引只能卖，不再买进、扣船抬价、贩私盐（第 121 轮作废前把手里的卖掉）
    const late = inJk(s);
    const ruan = p.hero === 'ruan' && this.waterZone(p.pos) && !late;
    if (ruan) {
      const up = Math.min(SALT_MAX, s.salt + RUAN_RIG), down = Math.max(SALT_MIN, s.salt - RUAN_SMUGGLE_DROP);
      const options: Prompt['options'] = [];
      const barred = this.shangAt(who) <= -REP_TOP;
      const nb = barred ? 0 : Math.min(RUAN_LOT, this.yinMax(who) - p.yin, Math.floor(p.cash / buy)), ns = p.yin;
      if (nb > 0) options.push({ key: 'buy', label: `买 ${nb} 张盐引（${nb * buy} 两）` });
      if (ns > 0) options.push({ key: 'sell', label: `兑出 ${ns} 张盐引（每张 ${this.saltSell(who)} 两）` });
      if (up > s.salt) options.push({ key: 'up', label: `扣船抬价（行价涨到 ${this.saltAt(up)} 两，官府 -${RUAN_RIG_GOV}）` });
      options.push({ key: 'smuggle', label: `贩一船私盐（得 ${this.inf(RUAN_SMUGGLE)} 两，${down < s.salt ? `行价跌到 ${this.saltAt(down)} 两` : '行价已经最低'}，官府 -${RUAN_RIG_GOV}）` });
      options.push({ key: 'no', label: '什么都不做' });
      return this.ask({
        kind: 'rigSalt', who, title: '渔船贩盐',
        text: `阮家兄弟在水上有门路，这回只能挑一样做：买最多 ${RUAN_LOT} 张盐引、把手里的盐引全部兑出（每张比别人多 ${this.saltAt(RUAN_SALT_BONUS)} 两），或者犯禁搅动行市——扣下盐船抬价、自己贩一船私盐压价（都官府 -${RUAN_RIG_GOV}）。行价每张 ${this.saltPrice} 两，你手里 ${p.yin} 张盐引（最多 ${this.yinMax(who)} 张）。${barred ? '你被行会除了名，买不到盐引。' : ''}`,
        options,
      });
    }
    const canBuy = SALT_BUY_AT.includes(name) && !late, canSell = SALT_SELL_AT.includes(name) || (late && p.hero === 'ruan' && this.waterZone(p.pos));
    if (canBuy && this.shangAt(who) <= -REP_TOP && p.yin < this.yinMax(who)) {
      this.log(`${p.name}被行会除了名，${SALT_BUY_NOTE[name] ?? name}不卖盐引给他。`, who);
    } else if (canBuy && p.yin < this.yinMax(who) && p.cash >= buy) {
      const options = [{ key: '1', label: `买 1 张（${buy} 两）` }];
      if (p.yin + 3 <= this.yinMax(who) && p.cash >= buy * 3) options.push({ key: '3', label: `买 3 张（${buy * 3} 两）` });
      options.push({ key: '0', label: '不买' });
      return this.ask({
        kind: 'buySalt', who, title: `${SALT_BUY_NOTE[name] ?? name}卖盐引`,
        text: `宋朝盐归官卖，商人在京城榷货务（各地交引铺也倒卖）买盐引，凭引到盐场支盐。行价每张 ${this.saltPrice} 两${buy !== this.saltPrice ? `（${this.ownsHere(who) ? `自家的地，东家价减 ${this.saltAt(OWN_SALT_OFF)}；` : ''}${this.shangRate(who) !== 1 ? `商帮关系${this.shangRate(who) < 1 ? '好；' : '差；'}` : ''}算你 ${buy} 两）` : ''}，每月涨落；到${SALT_SELL_AT.join('、')}的盐场兑出，每张多卖 ${this.saltAt(SALT_PROFIT)} 两。你手里 ${p.yin} 张（最多 ${this.yinMax(who)} 张）。`,
        options,
      });
    }
    if (canSell && p.yin > 0) {
      const each = this.saltSell(who);
      return this.ask({
        kind: 'sellSalt', who, title: `${SALT_SELL_NOTE[name] ?? name}支盐`,
        text: `凭盐引在${SALT_SELL_NOTE[name] ?? name}支盐转卖，每张 ${each} 两（行价 ${this.saltPrice} 两，再加 ${each - this.saltPrice} 两：盐场差价${p.rep.shang >= 2 ? '、商帮照应' : ''}${this.ownsHere(who) ? '、自家盐场' : ''}${p.hero === 'ruan' ? '、阮家门路' : ''}）。你手里 ${p.yin} 张。`,
        options: [{ key: 'sell', label: `全部兑出（${each * p.yin} 两）` }, { key: 'keep', label: '留着等涨价' }],
      });
    }
    return 'go';
  },
};

/** 买盐引、兑盐引 */
export const saltPrompts: PromptRules = {
  rigSalt: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, p = s.players[who];
      if (key === 'buy') return saltPrompts.buySalt!.choose.call(this, String(RUAN_LOT), pr, who, mover);
      if (key === 'sell') {
        const n = p.yin, each = this.saltSell(who);
        p.yin -= n;
        this.cash(who, n * each);
        this.log(`${p.name}兑出 ${n} 张盐引，得 ${n * each} 两。`, who);
        this.repFx(who, 'shang', 1);
        return;
      }
      if (key === 'no') return;
      const was = this.saltPrice;
      s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + (key === 'up' ? RUAN_RIG : -RUAN_SMUGGLE_DROP)));
      const got = key === 'smuggle' ? this.inf(RUAN_SMUGGLE) : 0;
      if (got) this.cash(who, got);
      const what = key === 'up' ? '扣下盐船、囤着不放' : `贩了一船私盐，得 ${got} 两`;
      this.log(`${p.name}${what}，盐引行价${this.saltPrice === was ? `还是 ${was} 两` : `从 ${was} 两${this.saltPrice > was ? '涨' : '跌'}到 ${this.saltPrice} 两`}。`, who);
      this.localFx(who, -RUAN_RIG_GOV);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'buy') return saltPrompts.buySalt!.ai.call(this, pr, String(Math.min(RUAN_LOT, this.yinMax(who) - p.yin)), who, p);
      // 兑：这回兑出的利（比行价多的部分）；只能挑一样，所以和买比着来
      if (key === 'sell') return p.cash < 200 ? 500 : p.yin * (this.saltSell(who) - this.saltPrice) * 0.6;
      if (key === 'no') return 0;
      // 犯禁要挨官差：电脑只在官府 +1 以上（扣了也不至于被通缉）才干。抬价是给下回兑铺路，按一半算
      if (p.rep.gov < 1) return -1000;
      const gov = this.localValue(who, -RUAN_RIG_GOV);
      if (key === 'smuggle') return this.inf(RUAN_SMUGGLE) + gov;
      return p.yin * (this.saltAt(Math.min(SALT_MAX, this.s.salt + RUAN_RIG)) - this.saltPrice) * 0.5 + gov;
    },
  },
  buySalt: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const P = this.s.players;
      const each = this.saltBuy(mover);
      const n = Math.min(Number(key), this.yinMax(mover) - P[mover].yin, Math.floor(P[mover].cash / each));
      if (n > 0) {
        this.cash(mover, -n * each);
        P[mover].yin += n;
        this.log(`${P[mover].name}买了 ${n} 张盐引（每张 ${each} 两，共 ${n * each} 两）。`, mover);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      // 便宜就多买；留够银子
      const n = Number(key);
      if (!n) return 0;
      const spare = p.cash - n * this.saltBuy(who) - 300;
      return spare < 0 ? -1000 : n * this.saltAt(SALT_START + SALT_PROFIT - s.salt - 20);
    },
  },
  sellSalt: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const P = this.s.players;
      if (key === 'sell') {
        const n = P[mover].yin, each = this.saltSell(mover);
        P[mover].yin = 0;
        this.cash(mover, n * each);
        this.log(`${P[mover].name}兑出 ${n} 张盐引，得 ${n * each} 两。`, mover);
        // 卖盐引，商帮认你（负责人 2026-12-05：卖了就 +1）
        this.repFx(mover, 'shang', 1);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      return key === 'sell' ? (p.cash < 200 ? 500 : this.saltAt(s.salt - 80)) : 0;
    },
  },
};
