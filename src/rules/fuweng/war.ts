// 水浒大富翁·靖康以后（§15.43）：战火。一块地按战局时钟换归属那个月沦为战区，不管上面盖了什么都成了无主废墟；
// 换之前 WAR_WARN 个月是「战火将至」，地主轮到自己时可以变卖家产拿回一半（负责人 2026-12-11）。
import { BOARD, levelCost } from './board.ts';
import type { Fuweng } from './game.ts';
import { HERO_POWER } from './heroes.ts';
import type { Player, Prompt, PromptRules, StepResult } from './types.ts';
import { inJk, JK_DELAY_MAX, JK_DELAY_MIN, JK_PHASES, monthsToChange, type Zone, ZONE_NAMES, zoneOf } from './zones.ts';

/** 换归属前几个月算「战火将至」 */
export const WAR_WARN = 3;
/** 变卖家产拿回地价加楼钱的几成 */
export const WAR_SELL_RATE = 0.5;

/** 由盛转衰（§15.43）：梁山泊领钱打几折 */
export const JK_PASS_RATE = 0.5;
/** 事件、锦囊、传闻里得的钱打几折 */
export const JK_GAIN_RATE = 0.6;
/** 括钱：每几个月一回、金区每块地交地价加楼钱的几成（金国 +2 以上减半）；烧掉，不进黄泥冈 */
export const KUOQIAN_EVERY = 2, KUOQIAN_PCT = 0.08;
/** 兵火：无主区盖了楼的地每月有几成机会塌一级（地主绿林 +2 以上山寨兄弟照应，不塌） */
export const BINGHUO_P = 0.1;
/** 搜山检海：宋区盖了楼的地各有几成机会塌一级（地主金国 +2 以上不烧） */
export const SOUSHAN_P = 0.35;

/** 好汉拨战局的玩法（负责人 2026-12-11：捐钱抗金、带路降金等，影响金区扩张快慢）。银两跟着物价（靖康以后物价冻住） */
/** 捐钱抗金：停在宋区的地捐多少（宋廷 +1、金国 -1、推迟一个月） */
export const WAR_DONATE = 150;
/** 带路降金：停在挨着宋区的金区格子上，金人赏多少（金国 +2、宋廷 -2、提前一个月） */
export const WAR_GUIDE = 120;
/** 抗金比武：金兵兵力（第一、二、三段）；赢了得赏、宋廷 +1、金国 -2、推迟一个月；输了丢钱、金国 -1 */
export const JIN_ARMY = [0, 3, 4, 3];
export const WAR_FIGHT_WIN = 150, WAR_FIGHT_LOSS = 100;
/** 第 157 轮起：收复 / 献城几点翻一级；全场最多翻几格 */
export const WAR_FLIP_NEED = 3, WAR_FLIP_MAX = 3;
/** 降金献城：金人赏多少 */
export const WAR_YIELD = 100;
/** 带路要挨着宋区：前后几格以内有宋区的地 */
export const GUIDE_NEAR = 3;

/** 靖康以后的大事（照历史月份，§15.43）；war 拨战局时钟（正数 = 金兵南下推迟几个月） */
export interface JkEvent {
  round: number;
  title: string;
  text: string;
  war?: number;
  /** 宋区盖了楼的地遭兵火 */
  soushan?: boolean;
  /** 阮氏三雄得赏（水战） */
  ruan?: number;
  /** 身在宋区的各家得赏 */
  songGain?: number;
}
export const JK_EVENTS: JkEvent[] = [
  { round: 99, title: '宗泽留守东京', text: '老将宗泽留守东京，招抚河北义军，连上二十多道奏章请官家回銮。东京还守得住。' },
  { round: 115, title: '宗泽病逝', text: '宗泽忧愤成疾，临终连呼三声「过河」而死。接替的杜充只会决黄河挡金兵，河北义军散了大半。', war: -2 },
  { round: 131, title: '搜山检海', text: '金兀术渡江南下，一路追着官家「搜山检海」，江南也遭了兵火：宋区盖了楼的地有的被烧塌一级（跟金人交好的不烧）。', soushan: true },
  { round: 135, title: '黄天荡', text: '韩世忠在黄天荡以八千水军堵住金兀术十万大军四十八天，金兵从此不敢轻易渡江。', war: 2, ruan: 200 },
  { round: 138, title: '岳飞收复建康', text: '岳飞在牛头山夜袭金营，收复建康，江南的人心稳了些。', war: 1 },
  { round: 157, title: '宋金对峙', text: '绍兴二年，官家定都临安，宋金隔着淮河对峙。' },
  { round: 185, title: '收复襄阳六郡', text: '岳飞北伐，收复襄阳六郡。宋区各家都沾了光，各得赏银。', war: 2, songGain: 150 },
];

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

  /** 拨战局时钟：n 个月（正数推迟金兵南下，负数提前），有上下限 */
  shiftWar(this: Fuweng, n: number, why: string): void {
    const s = this.s, old = s.jkDelay ?? 0, now = Math.max(JK_DELAY_MIN, Math.min(JK_DELAY_MAX, old + n));
    if (now === old) return;
    s.jkDelay = now;
    this.log(`${why}，金兵南下${now > old ? '推迟' : '提前'} ${Math.abs(now - old)} 个月（战局现在${now > 0 ? `比历史晚 ${now} 个月` : now < 0 ? `比历史早 ${-now} 个月` : '和历史一样'}）。`);
  },

  /** 靖康以后每月：大事、括钱、无主区兵火 */
  warMonth(this: Fuweng): void {
    const s = this.s;
    for (const e of JK_EVENTS) if (e.round === s.round) this.jkEvent(e);
    if ((s.round - 1) % KUOQIAN_EVERY === 0) this.kuoqian();
    // 无主区兵火
    const burnt: string[] = [];
    BOARD.forEach((t, i) => {
      const o = s.owner[i];
      if (o === null || !s.level[i] || zoneOf(s, i) !== 'free' || s.players[o].rep.lulin >= 2) return;
      if (this.rand() >= BINGHUO_P) return;
      s.level[i]--;
      burnt.push(`${s.players[o].name}的${t.name}`);
    });
    if (burnt.length) this.event(s.turn, '兵火', `乱兵、溃军过境，无主之地烧了几处：${burnt.join('、')}塌了一级（绿林 +2 以上的有山寨兄弟照应，不烧）。`);
  },

  jkEvent(this: Fuweng, e: JkEvent): void {
    const s = this.s;
    this.event(s.turn, `${this.date} · ${e.title}`, e.text);
    if (e.soushan) {
      const burnt: string[] = [];
      BOARD.forEach((t, i) => {
        const o = s.owner[i];
        if (o === null || !s.level[i] || zoneOf(s, i) !== 'song' || s.players[o].rep.jin >= 2 || this.rand() >= SOUSHAN_P) return;
        s.level[i]--;
        burnt.push(`${s.players[o].name}的${t.name}`);
      });
      if (burnt.length) this.log(`被金兵烧塌一级：${burnt.join('、')}。`);
    }
    if (e.ruan) s.players.forEach((p, k) => {
      if (p.out || p.hero !== 'ruan') return;
      const n = this.inf(e.ruan!);
      this.log(`阮氏三雄驾着渔船跟韩世忠打水仗，得赏 ${n} 两。`, k);
      this.cash(k, n);
      this.repFx(k, 'gov', 1);
    });
    if (e.songGain) s.players.forEach((p, k) => {
      if (p.out || zoneOf(s, p.pos) !== 'song') return;
      const n = this.inf(e.songGain!);
      this.log(`${p.name}身在宋区，得赏 ${n} 两。`, k);
      this.cash(k, n);
    });
    if (e.war) this.shiftWar(e.war, e.title);
  },

  /** 括钱：金区的地按地价加楼钱交钱，金国 +2 以上减半；烧掉 */
  kuoqian(this: Fuweng): void {
    const s = this.s;
    const paid: string[] = [];
    s.players.forEach((p, k) => {
      if (p.out) return;
      let n = 0;
      BOARD.forEach((t, i) => {
        if (s.owner[i] === k && zoneOf(s, i) === 'jin') n += (t.price! + levelCost(i) * s.level[i]) * KUOQIAN_PCT;
      });
      if (p.rep.jin >= 2) n /= 2;
      n = Math.round(n / 5) * 5;
      if (!n) return;
      paid.push(`${p.name} ${n} 两`);
      this.charge(k, n, null, 0);
    });
    if (paid.length) this.event(s.turn, '金人括钱', `金人在占下的州县挨家括钱，金区有地产的按地价加楼钱交 ${KUOQIAN_PCT * 100}%（金国 +2 以上减半）：${paid.join('、')}。`);
  },

  /** 停在这里能做的抗金 / 降金选项（§15.43） */
  warOptions(this: Fuweng, who: number): { key: string; label: string }[] {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    if (!inJk(s) || !t.price || p.jail) return [];
    const z = zoneOf(s, i)!, late = s.round >= JK_PHASES[2], town = t.kind === 'town', out: { key: string; label: string }[] = [];
    const flipLeft = (s.jkFlips ?? 0) < WAR_FLIP_MAX;
    if (z === 'song' && p.cash >= this.inf(WAR_DONATE)) out.push({ key: 'donate', label: `捐钱抗金（${this.inf(WAR_DONATE)} 两，宋廷 +1、金国 -1，金兵南下推迟一个月）` });
    if (z === 'jin' || (z === 'free' && late && town && flipLeft)) out.push({ key: 'fight', label: `${z === 'jin' ? '抗金' : '收复'}（掷骰比武，约 ${Math.round(this.warOdds(who) * 100)}% 赢）` });
    if (z === 'jin' && this.nearSong(i)) out.push({ key: 'guide', label: `给金兵带路（得 ${this.inf(WAR_GUIDE)} 两，金国 +2、宋廷 -2，金兵南下提前一个月）` });
    if (z !== 'jin' && late && town && flipLeft) out.push({ key: 'yield', label: `降金献城（得 ${this.inf(WAR_YIELD)} 两，金国 +2、宋廷 -2，这里往金那边记 1 点）` });
    return out;
  },

  /** 前后 GUIDE_NEAR 格以内有宋区的地 */
  nearSong(this: Fuweng, i: number): boolean {
    const n = BOARD.length;
    for (let d = -GUIDE_NEAR; d <= GUIDE_NEAR; d++) {
      const k = (i + d + n) % n;
      if (d && BOARD[k].price && zoneOf(this.s, k) === 'song') return true;
    }
    return false;
  },

  /** 抗金比武：自己一颗骰子 + 本事 + 绿林 +2 义军接应 + 醉意，对金兵一颗骰子 + 兵力；平手算金兵赢 */
  warBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    let add = 0;
    const put = (name: string, n: number) => { if (n) { add += n; parts.push(`${name} +${n}`); } };
    put('本事', HERO_POWER[p.hero] ?? 0);
    put('义军接应', p.rep.lulin >= 2 ? 1 : 0);
    put('醉意', p.drunk?.n ?? 0);
    return { add, parts };
  },
  warArmy(this: Fuweng): number {
    return JIN_ARMY[Math.max(1, Math.min(3, [JK_PHASES[0], JK_PHASES[1], JK_PHASES[2]].filter((r) => this.s.round >= r).length))];
  },
  warOdds(this: Fuweng, who: number): number {
    const d = this.warBonus(who).add - this.warArmy();
    let w = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + d > b) w++;
    return w / 36;
  },

  /** 停下第 17 步：抗金、捐钱、带路、献城 */
  offerWar(this: Fuweng, who: number): StepResult {
    const opts = this.warOptions(who);
    if (!opts.length) return 'go';
    const s = this.s, i = s.players[who].pos, z = zoneOf(s, i)!, rec = s.recap?.[i] ?? 0;
    const head = z === 'song' ? `${BOARD[i].name}是宋区，官军正缺钱粮。` : z === 'jin' ? `${BOARD[i].name}落在金人手里。` : `${BOARD[i].name}是无主之地。`;
    return this.ask({
      kind: 'war', who, ref: i, title: '抗金还是降金',
      text: `${head}战局现在${(s.jkDelay ?? 0) > 0 ? `比历史晚 ${s.jkDelay} 个月` : (s.jkDelay ?? 0) < 0 ? `比历史早 ${-s.jkDelay!} 个月` : '和历史一样'}。${s.round >= JK_PHASES[2] && rec ? `这里已经记了${rec > 0 ? `收复 ${rec}` : `献城 ${-rec}`} 点（攒够 ${WAR_FLIP_NEED} 点翻一级）。` : ''}`,
      options: [...opts, { key: 'no', label: '不管' }],
    });
  },

  /** 第 157 轮起：给 i 记收复（+1）或献城（-1）点，攒够翻一级（废墟、楼拆光，和沦为战区一样） */
  warPoint(this: Fuweng, i: number, n: number): void {
    const s = this.s;
    if (s.round < JK_PHASES[2] || BOARD[i].kind !== 'town') return;
    const v = (s.recap?.[i] ?? 0) + n;
    s.recap = { ...s.recap, [i]: v };
    if (Math.abs(v) < WAR_FLIP_NEED || (s.jkFlips ?? 0) >= WAR_FLIP_MAX) return;
    const z = zoneOf(s, i)!;
    const to: Zone = v > 0 ? (z === 'jin' ? 'free' : 'song') : z === 'song' ? 'free' : 'jin';
    if (to === z) return;
    s.recap[i] = 0;
    s.zoneFlip = { ...s.zoneFlip, [i]: to };
    s.jkFlips = (s.jkFlips ?? 0) + 1;
    const lost = this.ruinLot(i);
    this.event(s.turn, v > 0 ? '收复失地' : '献城降金', `好汉们${v > 0 ? '一仗仗打下来' : '献了城'}，${BOARD[i].name}改归${ZONE_NAMES[to]}。打过仗的地方成了废墟${lost ? `：${lost}` : ''}。（全场还能翻 ${WAR_FLIP_MAX - s.jkFlips} 格）`);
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

export const warPrompts: PromptRules = {
  war: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      const s = this.s, p = s.players[who], i = pr.ref!, t = BOARD[i];
      if (key === 'donate') {
        const n = this.inf(WAR_DONATE);
        this.event(who, '捐钱抗金', `${p.name}在${t.name}捐了 ${n} 两给官军买粮造甲。`);
        this.charge(who, n, null, 0);
        this.repFx(who, 'gov', 1);
        this.repFx(who, 'jin', -1);
        this.shiftWar(1, `${p.name}捐钱抗金`);
      } else if (key === 'guide') {
        const n = this.inf(WAR_GUIDE);
        this.event(who, '带路降金', `${p.name}给金兵带路，指点宋军的虚实，金人赏了 ${n} 两。`);
        this.cash(who, n);
        this.repFx(who, 'jin', 2);
        this.repFx(who, 'gov', -2);
        this.shiftWar(-1, `${p.name}给金兵带路`);
      } else if (key === 'yield') {
        const n = this.inf(WAR_YIELD);
        this.event(who, '降金献城', `${p.name}暗中勾结金人，要把${t.name}献出去，金人先赏了 ${n} 两。`);
        this.cash(who, n);
        this.repFx(who, 'jin', 2);
        this.repFx(who, 'gov', -2);
        this.warPoint(i, -1);
      } else if (key === 'fight') {
        const z = zoneOf(s, i), x = this.die(), y = this.die(), { add, parts } = this.warBonus(who), army = this.warArmy();
        this.beats.push({ t: 'dice', who, dice: [x, y] });
        p.drunk = undefined;
        const how = `${p.name}掷 ${x}${parts.map((q) => `，${q}`).join('')}，共 ${x + add}；${z === 'jin' ? '金兵' : '乱兵'}掷 ${y}，兵力 +${army}，共 ${y + army}`;
        if (x + add > y + army) {
          const n = this.inf(WAR_FIGHT_WIN);
          this.event(who, z === 'jin' ? '抗金' : '收复', `${p.name}在${t.name}带着义军杀退${z === 'jin' ? '金兵' : '乱兵'}（${how}），得赏 ${n} 两。`);
          this.cash(who, n);
          this.repFx(who, 'gov', 1);
          this.repFx(who, 'jin', -2);
          this.shiftWar(1, `${p.name}抗金得胜`);
          this.warPoint(i, 1);
        } else {
          const n = this.inf(WAR_FIGHT_LOSS);
          this.event(who, z === 'jin' ? '抗金失利' : '收复失利', `${p.name}在${t.name}跟${z === 'jin' ? '金兵' : '乱兵'}打了一仗（${how}），败下阵来，丢了 ${n} 两。`);
          this.charge(who, n, null, 0);
          if (z === 'jin') this.repFx(who, 'jin', -1);
        }
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      // 自家还没沦陷、将来要沦陷的地：战局推迟对自己有好处
      const stake = s.owner.filter((o, i) => o === who && this.warIn(i) !== null).length * 25;
      if (key === 'no') return 0;
      if (key === 'donate') return -this.inf(WAR_DONATE) * (p.cash < this.inf(WAR_DONATE) * 4 ? 3 : 1) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -1) + stake;
      if (key === 'guide') return this.inf(WAR_GUIDE) + this.repValue(who, 'jin', 2) + this.repValue(who, 'gov', -2) - stake;
      if (key === 'yield') return this.inf(WAR_YIELD) + this.repValue(who, 'jin', 2) + this.repValue(who, 'gov', -2) - 40;
      const w = this.warOdds(who);
      return w * (this.inf(WAR_FIGHT_WIN) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -2) + stake) - (1 - w) * this.inf(WAR_FIGHT_LOSS);
    },
  },
};
