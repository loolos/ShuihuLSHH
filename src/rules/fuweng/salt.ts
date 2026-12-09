// 水浒大富翁（§15.42）：盐引——京城买、盐场兑，行价每月涨落。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD } from './board.ts';
import { REP_TOP } from './factions.ts';
import { RUAN_RIG, RUAN_RIG_GOV, RUAN_SALT_BONUS, RUAN_SMUGGLE } from './heroes.ts';
import type { Fuweng } from './game.ts';
import type { Player, Prompt, PromptRules } from './types.ts';

export const SALT_START = 100;
/** 停下以后问盐引是第几步（arrive.ts 的 ARRIVE 下标） */
export const SALT_STEP = 5;
export const SALT_MIN = 50, SALT_MAX = 200;
/** 每家最多攥着几张盐引 */
export const YIN_MAX = 6;
/** 在盐场兑出的利（盐引行价上加） */
export const SALT_PROFIT = 40;
/** 六月「盐池晒成」每张盐引分得行价的比例（负责人 2026-12-06：手持盐引每年特定时期按行价百分比分成） */
export const YIN_DIVIDEND = 0.15;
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
  /** 这一家买一张盐引要花多少（行价 × 商帮折扣） */
  saltBuy(this: Fuweng, who: number): number {
    const base = Math.round(this.s.salt * this.shangRate(who));
    return this.ownsHere(who) ? Math.max(OWN_SALT_MIN, base - OWN_SALT_OFF) : base;
  },

  /** 脚下这格是不是自己的（盐引买卖地的东家价） */
  ownsHere(this: Fuweng, who: number): boolean {
    return this.s.owner[this.s.players[who].pos] === who;
  },

  /** 这一家在盐场兑一张盐引得多少（行价 + 40，商帮 +2 以上再 +20） */
  saltSell(this: Fuweng, who: number): number {
    return this.s.salt + SALT_PROFIT + (this.s.players[who].rep.shang >= 2 ? SHANG_SALT_BONUS : 0) + (this.ownsHere(who) ? OWN_SALT_OFF : 0) + (this.s.players[who].hero === 'ruan' ? RUAN_SALT_BONUS : 0);
  },

  /** 京城买盐引；盐场兑出 */
  offerSalt(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], name = BOARD[p.pos].name;
    if (!this.open('salt')) return 'go';
    const buy = this.saltBuy(who);
    // 负责人 2026-12-09：阮氏三雄在水边随时能买卖盐引（渔船贩盐）；手里有引先问兑，没有才问买
    const ruan = p.hero === 'ruan' && this.waterZone(p.pos);
    // 负责人 2026-12-09：阮氏三雄在水边能操纵盐价（放私盐压价 / 放风抬价），先问这个，选完再问买卖
    if (ruan && !p.rigged) {
      const up = Math.min(SALT_MAX, s.salt + RUAN_RIG), down = Math.max(SALT_MIN, s.salt - RUAN_RIG);
      return this.ask({
        kind: 'rigSalt', who, title: '水上操纵盐价',
        text: `阮家兄弟在水上有门路：放一船私盐出去，盐引行价就跌；扣下盐船、放出风声，行价就涨。不管哪样都犯禁，官府 -${RUAN_RIG_GOV}。眼下行价每张 ${s.salt} 两，你手里 ${p.yin} 张盐引。`,
        options: [
          ...(up > s.salt ? [{ key: 'up', label: `放风抬价（行价涨到 ${up} 两，官府 -${RUAN_RIG_GOV}）` }] : []),
          { key: 'down', label: `贩一船私盐（得 ${this.inf(RUAN_SMUGGLE)} 两，${down < s.salt ? `行价跌到 ${down} 两` : '行价已经最低'}，官府 -${RUAN_RIG_GOV}）` },
          { key: 'no', label: '不动行市' },
        ],
      });
    }
    delete p.rigged;
    const canBuy = SALT_BUY_AT.includes(name) || (ruan && p.yin === 0), canSell = SALT_SELL_AT.includes(name) || ruan;
    if (canBuy && p.rep.shang <= -REP_TOP && p.yin < YIN_MAX) {
      this.log(`${p.name}被行会除了名，${SALT_BUY_NOTE[name] ?? name}不卖盐引给他。`, who);
    } else if (canBuy && p.yin < YIN_MAX && p.cash >= buy) {
      const options = [{ key: '1', label: `买 1 张（${buy} 两）` }];
      if (p.yin + 3 <= YIN_MAX && p.cash >= buy * 3) options.push({ key: '3', label: `买 3 张（${buy * 3} 两）` });
      options.push({ key: '0', label: '不买' });
      return this.ask({
        kind: 'buySalt', who, title: `${ruan && !SALT_BUY_AT.includes(name) ? '渔船上买盐引' : `${SALT_BUY_NOTE[name] ?? name}卖盐引`}`,
        text: `宋朝盐归官卖，商人在京城榷货务（各地交引铺也倒卖）买盐引，凭引到盐场支盐。行价每张 ${s.salt} 两${buy !== s.salt ? `（${this.ownsHere(who) ? `自家的地，东家价减 ${OWN_SALT_OFF}；` : ''}${this.shangRate(who) !== 1 ? `商帮关系${this.shangRate(who) < 1 ? '好；' : '差；'}` : ''}算你 ${buy} 两）` : ''}，每月涨落；到${SALT_SELL_AT.join('、')}的盐场兑出，每张多卖 ${SALT_PROFIT} 两。你手里 ${p.yin} 张（最多 ${YIN_MAX} 张）。`,
        options,
      });
    }
    if (canSell && p.yin > 0) {
      const each = this.saltSell(who);
      return this.ask({
        kind: 'sellSalt', who, title: ruan && !SALT_SELL_AT.includes(name) ? '渔船贩盐' : `${SALT_SELL_NOTE[name] ?? name}支盐`,
        text: `凭盐引在${SALT_SELL_NOTE[name] ?? name}支盐转卖，每张 ${each} 两（行价 ${s.salt} 两，加 ${SALT_PROFIT} 两${p.rep.shang >= 2 ? `，商帮照应再加 ${SHANG_SALT_BONUS} 两` : ''}${this.ownsHere(who) ? `，自家盐场再加 ${OWN_SALT_OFF} 两` : ''}${p.hero === 'ruan' ? `，阮家渔船贩盐再加 ${RUAN_SALT_BONUS} 两` : ''}）。你手里 ${p.yin} 张。`,
        options: [{ key: 'sell', label: `全部兑出（${each * p.yin} 两）` }, { key: 'keep', label: '留着等涨价' }],
      });
    }
    return 'go';
  },
};

/** 买盐引、兑盐引 */
export const saltPrompts: PromptRules = {
  rigSalt: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      const s = this.s, p = s.players[who];
      // 选完回到盐引这一步接着问买卖
      p.rigged = true;
      pr.resume = SALT_STEP;
      if (key === 'no') return;
      const was = s.salt;
      s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + (key === 'up' ? RUAN_RIG : -RUAN_RIG)));
      const got = key === 'down' ? this.inf(RUAN_SMUGGLE) : 0;
      if (got) this.cash(who, got);
      this.log(`${p.name}${key === 'up' ? '扣下盐船、放出风声' : `贩了一船私盐，得 ${got} 两`}，盐引行价从 ${was} 两${key === 'up' ? '涨' : '跌'}到 ${s.salt} 两。`, who);
      this.repFx(who, 'gov', -RUAN_RIG_GOV);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const s = this.s, gov = this.repValue(who, 'gov', -RUAN_RIG_GOV);
      // 手里有引：抬了马上兑；没引：压了马上买（最多 3 张，还得留够银子）
      const n = key === 'up' ? p.yin : p.yin ? 0 : Math.max(0, Math.min(3, Math.floor((p.cash - 300) / Math.max(1, s.salt))));
      const gain = n * Math.abs((key === 'up' ? Math.min(SALT_MAX, s.salt + RUAN_RIG) : Math.max(SALT_MIN, s.salt - RUAN_RIG)) - s.salt) * (key === 'up' ? 1 : 0.8);
      const total = gain + (key === 'down' ? this.inf(RUAN_SMUGGLE) : 0);
      // 犯禁要挨官差：电脑只在官府 +1 以上（扣了也不至于被通缉）才干
      return total > 0 && p.rep.gov >= 1 ? total + gov : -1000;
    },
  },
  buySalt: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const P = this.s.players;
      const each = this.saltBuy(mover);
      const n = Math.min(Number(key), YIN_MAX - P[mover].yin, Math.floor(P[mover].cash / each));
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
      return spare < 0 ? -1000 : n * (SALT_START + SALT_PROFIT - s.salt - 20);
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
      return key === 'sell' ? (p.cash < 200 ? 500 : s.salt - 80) : 0;
    },
  },
};
