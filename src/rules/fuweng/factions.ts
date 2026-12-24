// 水浒大富翁（§15.42）：三方势力（官府、绿林、商帮）——关系上下限，和关系够了能使的本事：托眼线、查封、劫寨、陷害、强买、结交、买通差拨。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD, LEVEL_NAMES, levelCost, levelName } from './board.ts';
import { JINGKANG_ROUND } from './calendar.ts';
import type { Fuweng } from './game.ts';
import { seizeValue } from './inns.ts';
import type { Fight, GameState, Player, Prompt, PromptRules } from './types.ts';
import { inJk, zoneOf } from './zones.ts';

/** 三方势力：官府（负数 = 通缉星级）、绿林（各山头）、商帮（负责人 2026-12-05 换掉了柴家庄：买地、盐引、年关） */
export type Faction = 'gov' | 'lulin' | 'shang' | 'jin';
export const FACTION_NAMES: Record<Faction, string> = { gov: '官府', lulin: '绿林', shang: '商帮', jin: '金国' };
/** 靖康以后（§15.43）官府改叫宋廷；金国声望也从那时才有 */
export const repName = (f: Faction, s: GameState) => (f === 'gov' && inJk(s) ? '宋廷' : FACTION_NAMES[f]);
/** 这一局现在用得上的几种声望（界面、检查都按这个列） */
export const factionsOf = (s: GameState): Faction[] => (inJk(s) ? ['gov', 'lulin', 'shang', 'jin'] : ['gov', 'lulin', 'shang']);
/** 关系上下限（负责人 2026-12-05：±3 改成 ±5；2026-12-08 改成 ±6）；到 ±REP_TOP 有额外效果 */
export const REP_MIN = -6, REP_MAX = 6, REP_TOP = 4;

/** 停下拿钱换声望的地方（负责人 2026-12-06 挑的三处）：底价跟着物价涨，关系越高越贵（底价 × max(1, 1 + 关系/2)），一次停留换 1 点 */
export const DONATE_PLACES: Record<string, { f: Faction; base: number; title: string; text: string; label: string }> = {
  高唐州: { f: 'gov', base: 120, title: '高知府府上进奉', text: '高唐州知府高廉是高太尉的兄弟，府上收礼从不推辞。', label: '进奉' },
  十字坡酒店: { f: 'lulin', base: 100, title: '包下孙二娘的酒店', text: '十字坡孙二娘的酒店南来北往的好汉都认得，包下来请一回，江湖上传开你的名头。', label: '包店请客' },
  江州: { f: 'shang', base: 180, title: '浔阳楼宴请客商', text: '江州是江南的大码头，在浔阳楼摆一桌请各路客商，商帮记你一份情。', label: '摆酒' },
};
/** 结交的那块地是自己的：价钱打几折（负责人 2026-12-08：减半） */
export const DONATE_OWN_RATE = 0.5;
/** 停在牢城营探监：使钱买通差拨，给牢里的一家罪加一等（官府 -1、通缉多一星；负责人 2026-12-06），跟着物价涨 */
export const BRIBE_COST = 50; // 负责人 2026-12-06：100 → 50
/** 劫寨（负责人 2026-12-05）：盖到第几级起别家能劫；最多拆几级；每点赢面抢走几成过路银；输了的汤药钱（每差一点再加一份）；输几点以上被庄客拿住送官 */
export const RAID_LEVEL = 3, RAID_MAX_DOWN = 3, RAID_LOOT = 0.2, RAID_FEE = 50, RAID_JAIL_DIFF = 3;
/** 劫寨要绿林几点、每劫一回用掉几点人情（负责人 2026-12-05：绿林 4 以上才能劫，要用掉人情；同日改成 +3） */
export const RAID_REP = 3, RAID_COST = 2;
/** 官府用掉人情（负责人 2026-12-05）：查封（要几点、用几点、封几轮）、陷害（要几点、用几点、对方官府降几）、调兵护纲（要几点、用几点、比武加几） */
/** 查封：官府 ≥3 用 1 点（负责人 2026-12-06：原 2 点太多）；封几回合掷一颗骰子（负责人 2026-12-05） */
export const SEAL_REP = 3, SEAL_COST = 1;
export const FRAME_REP = 4, FRAME_COST = 2, FRAME_HIT = 2;
export const TROOP_REP = 2, TROOP_COST = 1, TROOP_POWER = 2;
/** 商帮作保强买：要商帮几点、用掉几点；价钱是地价的几倍（另加建筑花费） */
export const TAKEOVER_REP = 4;
export const TAKEOVER_RATE = 1.5;
/** 强买另付几次过路银 */
export const TAKEOVER_RENTS = 3;
/** 绿林 -4 以下停在别人的山寨被抢多少 */
export const LULIN_FOE_ROB = 100;

export const factionMethods = {
  /** 商帮在 i 管多大用（§15.43）：靖康以后出了宋区作用减半（只剩榷场），不在 i 就看人站在哪 */
  shangAt(this: Fuweng, who: number, i?: number): number {
    const p = this.s.players[who], r = p.rep.shang;
    const z = zoneOf(this.s, i ?? p.pos);
    // 打仗的地块上商帮完全不管用（负责人 2026-12-11）
    if (z && this.frontAt(i ?? p.pos) >= 0) return 0;
    // 负责人 2026-12-14（简化）：商帮全图一样，原来出了宋区减半
    return r;
  },

  /** 绿林 +4 以上：用掉 1 点绿林，江湖眼线指路，这一步走几点自己定（2–12，负责人 2026-12-05）；不算对子 */
  canFixRoll(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && !p.jail && this.open('power') && p.rep.lulin >= REP_TOP;
  },

  fixRoll(this: Fuweng, total: number): boolean {
    const s = this.s, p = this.cur;
    if (!this.canFixRoll() || !Number.isInteger(total) || total < 2 || total > 12) return false;
    let a = Math.min(6, total - 1), b = total - a;
    if (a === b && total > 2 && total < 12) (a += 1), (b -= 1);
    s.dice = [a, b];
    s.fixedRoll = true;
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    this.log(`${p.name}托绿林的眼线探好了路，这一步走 ${total} 点。`);
    this.repFx(s.turn, 'lulin', -1);
    s.again = false;
    s.phase = 'rolled';
    return true;
  },

  /** 拿钱换声望要花多少；这块地是自己的减半（负责人 2026-12-08） */
  donateCost(this: Fuweng, who: number, name: string): number {
    const d = DONATE_PLACES[name], r = this.s.players[who].rep[this.donateRep(name) ?? d.f];
    const own = this.s.owner[BOARD.findIndex((t) => t.name === name)] === who;
    return Math.max(5, Math.round((this.inf(d.base) * Math.max(1, 1 + r / 2) * (own ? DONATE_OWN_RATE : 1)) / 5) * 5);
  },

  /** 结交的是哪一方：高唐州送礼按所在区——宋区宋廷、金区金国，无主区没人收（null；负责人 2026-12-12） */
  donateRep(this: Fuweng, name: string): Faction | null {
    const d = DONATE_PLACES[name];
    // 满江红里高唐州不再收礼（负责人 2026-12-12：开战以后不用花钱买宋廷声望，要出力）
    if (d.f === 'gov' && inJk(this.s)) return null;
    return d.f;
  },

  offerDonate(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], t = BOARD[p.pos], d0 = DONATE_PLACES[t.name];
    const df = d0 ? this.donateRep(t.name) : null;
    if (!d0 || df === null || !this.open('power') || p.rep[df] >= REP_MAX) return 'go';
    const d = { ...d0, f: df };
    const cost = this.donateCost(who, t.name);
    if (p.cash < cost) return 'go';
    const o = s.owner[p.pos], toOwner = d.f === 'lulin' && o !== null && o !== who;
    const extra = d.f === 'gov' && this.wanted(who) ? '被通缉的送了礼，下回被官差认出时高知府打个招呼放过一次。' : '';
    return this.ask({
      kind: 'donate', who, ref: p.pos, title: d.title,
      text: `${d.text}花 ${cost} 两${toOwner ? `（给店主${s.players[o!].name}）` : o === who ? '（自家的地方，半价）' : ''}，${FACTION_NAMES[d.f]} +1。关系越高，要花的越多。${extra}`,
      options: [{ key: 'pay', label: `${d.label}（${cost} 两，${FACTION_NAMES[d.f]} +1）` }, { key: 'no', label: '不了' }],
    });
  },

  /** 停在牢城营（探监，自己没坐牢）：牢里有别家，可以使钱买通差拨给他罪加一等 */
  offerBribe(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], cost = this.inf(BRIBE_COST);
    if (p.jail || !this.open('power') || p.cash < cost) return 'go';
    const targets = s.players.map((q, k) => k).filter((k) => k !== who && !s.players[k].out && s.players[k].jail > 0 && s.players[k].rep.gov > REP_MIN);
    if (!targets.length) return 'go';
    return this.ask({
      kind: 'bribe', who, title: '买通差拨',
      text: `牢里关着${targets.map((k) => s.players[k].name).join('、')}。使 ${cost} 两银子买通差拨，在案卷上给他添一桩罪：官府 -1，通缉多一颗星，打点出狱更贵，掷对子出狱也更难。`,
      options: [...targets.map((k) => ({ key: String(k), label: `给${s.players[k].name}罪加一等（${cost} 两）` })), { key: 'no', label: '不了' }],
    });
  },

  /** 强买别人的地要花多少：地价 1.5 倍 + 建筑花费 */
  takeoverCost(this: Fuweng, i: number): number {
    const t = BOARD[i];
    // 负责人 2026-12-05：再加三次过路银，后期盘下高楼不再便宜
    return Math.round((t.price ?? 0) * TAKEOVER_RATE) + this.s.level[i] * this.inf(levelCost(i)) + TAKEOVER_RENTS * this.rent(i);
  },

  /** 能不能请商帮作保强买眼下这块地 */
  canTakeover(this: Fuweng, who: number): boolean {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (!this.open('power') || this.shangAt(who, i) < TAKEOVER_REP || o === null || o === who || s.players[o].out || !['town', 'camp', 'inn'].includes(t.kind) || !this.mayOwn(who, i)) return false;
    return p.cash >= this.takeoverCost(i);
  },

  /** 第 2 步原来单独问强买；负责人 2026-12-14 并进第 7 步的选单（劫寨、查封、掳掠、袭扰、夺店、强买选一样），这一步不再问 */
  offerTakeover(this: Fuweng, who: number): 'go' | 'ask' {
    void who;
    return 'go';
  },

  /** 劫寨：停在别家盖到酒楼（3 级）以上的州县，可以不交过路银去劫（负责人 2026-12-05）；
   *  查封：官府 +3 以上，停在别家的州县、山寨、酒店，用掉 1 点官府人情告官查封（负责人 2026-12-05） */
  offerRaid(this: Fuweng, who: number): 'go' | 'ask' {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i], o = s.owner[i];
    if (o === null || o === who || s.players[o].out) return 'go';
    if (!this.open('power')) return 'go';
    // 贴了封条的只能强买（负责人 2026-12-14：强买也放进这个选单）
    const sealed = this.isSealed(i), canBuy = this.canTakeover(who);
    // 快活林（负责人 2026-12-10）：来客可以学武松醉打蒋门神，和店主打一架夺店；店主本事之外护店 +2
    const canSeize = !sealed && t.name === '快活林' && p.cash >= this.seizeCost(i) + 100;
    const canRaid = !sealed && t.kind === 'town' && s.level[i] >= RAID_LEVEL && p.rep.lulin >= RAID_REP;
    const rent = this.rentDue(who, i), O = s.players[o];
    // 满江红：查封找的是这一区的官府——宋区宋廷、金区金国，无主区没人能查封（负责人 2026-12-12）
    const sf = this.localRep(i), sn = sf === 'jin' ? '金国' : '官府';
    const canSeal = !sealed && ['town', 'camp', 'inn'].includes(t.kind) && sf !== null && p.rep[sf] >= SEAL_REP && rent > 0;
    // 负责人 2026-12-14：金兵掳掠、宋军袭扰也免过路银，跟劫寨、查封放在同一个界面选一样
    const loot = sealed ? { opts: [], text: [] } : this.lootOptions(who);
    if (!canRaid && !canSeal && !canSeize && !canBuy && !loot.opts.length) return 'go';
    const options = [...loot.opts, { key: 'pay', label: `照常交过路银（${rent} 两）` }];
    const text: string[] = [`${O.name}的${t.name}${s.level[i] ? `盖到了${levelName(i, s.level[i], this.isAlt(i))}` : ''}，要交过路银 ${rent} 两。`, ...loot.text];
    if (canSeal) {
      options.unshift({ key: 'seal', label: `告官查封（${sn} -${SEAL_COST}，免 ${rent} 两）` });
      text.push(`你在${sf === 'jin' ? '金营' : '官府'}里有人，可以用掉 ${SEAL_COST} 点${sn}人情告官查封：这回不交过路银（免 ${rent} 两），再掷一颗骰子，掷几点${t.name}就贴几回合封条，谁来都不收过路银；楼不拆。`);
    }
    if (canRaid) {
      const f: Fight = { kind: 'raid', tile: i, def: o, atk: who, defs: [], atks: [], resume: 0, at: 0 };
      const pc = Math.round(this.fightOdds(f) * 100);
      options.unshift({ key: 'raid', label: `劫寨（绿林 -${RAID_COST}，赢了免 ${rent} 两）` });
      text.push(`你在绿林里叫得响，可以用掉 ${RAID_COST} 点绿林人情，带山寨兄弟劫寨：两边各掷一颗骰子再加：${this.powerText(f)}。赢了这回不交过路银（免 ${rent} 两），每赢一点抢走过路银的两成（赢 1 点 ${Math.round(rent * RAID_LOOT)} 两），每赢两点拆掉一级（最多 ${RAID_MAX_DOWN} 级），官府 -1。输了照交过路银，另赔汤药钱（平手 ${this.inf(RAID_FEE) * 2} 两，每多输一点加 ${this.inf(RAID_FEE)} 两）、官府 -1；输 ${RAID_JAIL_DIFF} 点以上被庄客拿住送官（身上有通缉，寨主还领悬赏、官府 +1）。眼下胜算约 ${pc}%。`);
    }
    if (canSeize) {
      const f: Fight = { kind: 'seize', tile: i, def: o, atk: who, defs: [], atks: [], resume: 0, at: 0 };
      const pc = Math.round(this.fightOdds(f) * 100), cost = this.seizeCost(i);
      options.unshift({ key: 'seize', label: `打一架夺店（赢了付 ${cost} 两，胜算约 ${pc}%）` });
      text.push(`你可以学武松醉打蒋门神，和${O.name}打一架夺店：两边各掷一颗骰子再加：${this.powerText(f)}。赢了付 ${cost} 两（地价${s.level[i] ? ' + 一半建筑花费' : ''}）给${O.name}，店归你，这回不交过路银；输了赔汤药钱 ${this.inf(RAID_FEE) * 2} 两，过路银照交。眼下胜算约 ${pc}%。`);
    }
    if (canBuy) {
      const cost = this.takeoverCost(i);
      options.unshift({ key: 'buy', label: `商帮作保盘下来（${cost} 两，商帮 -${TAKEOVER_REP}，免 ${rent} 两）` });
      text.push(`商帮的行老愿意作保，把${O.name}的${t.name}${s.level[i] ? `（连${levelName(i, s.level[i], this.isAlt(i))}）` : ''}盘下来，对方不能不卖：付 ${cost} 两（地价一倍半${s.level[i] ? ' + 建筑花费' : ''} + ${TAKEOVER_RENTS} 次过路银），商帮 -${TAKEOVER_REP}，这回不交过路银。`);
    }
    return this.ask({
      kind: 'raid', who, other: o, ref: i, title: [canRaid, canSeal, canSeize, canBuy, loot.opts.length > 0].filter(Boolean).length > 1 || loot.opts.length > 1 ? `对付${O.name}的${t.name}` : canBuy ? '商帮作保' : canSeize ? `醉打蒋门神` : canRaid ? `劫${O.name}的${t.name}` : canSeal ? `查封${O.name}的${t.name}` : loot.opts[0].key === 'loot' ? '金兵掳掠' : '宋军袭扰',
      text: text.join(''), options,
    });
  },

  /** 劫寨结算：diff = 进攻方总点数 - 防守方总点数 */
  resolveRaid(this: Fuweng, f: Fight, diff: number, x: number, y: number, a: number, d: number, aParts: string[], dParts: string[]): void {
    const s = this.s, P = s.players, i = f.tile!, t = BOARD[i], A = P[f.atk], D = P[f.def];
    const atkWin = diff > 0;
    this.beats.push({
      t: 'fight', who: f.atk, atkWin, title: `劫寨 · ${t.name}`,
      atk: { ids: [f.atk], label: '劫寨', roll: x, power: a, parts: aParts, ...this.shotOf(f.atk) },
      def: { ids: [f.def], label: '守寨', roll: y, power: d, parts: dParts, ...this.shotOf(f.def) },
    });
    const how = (roll: number, parts: string[], tot: number) => `掷 ${roll}${parts.map((q) => `，${q}`).join('')}，共 ${tot}`;
    const score = `${A.name}${how(x, aParts, x + a)}；${D.name}${how(y, dParts, y + d)}`;
    if (atkWin) {
      const rent = this.rent(i), loot = Math.round(rent * RAID_LOOT * diff), saved = this.rentDue(f.atk, i);
      const down = Math.min(RAID_MAX_DOWN, Math.ceil(diff / 2), s.level[i]);
      const from = s.level[i];
      s.level[i] -= down;
      this.event(f.atk, `劫了${t.name}`, `${score}。${A.name}赢了 ${diff} 点，打进${D.name}的${t.name}，抢走 ${loot} 两，${LEVEL_NAMES[from]}拆成了${s.level[i] ? LEVEL_NAMES[s.level[i]] : '空地'}（降 ${down} 级），这回不交过路银（免了 ${saved} 两）。`);
      this.log(`${D.name}被劫走 ${loot} 两。`, f.def);
      this.charge(f.def, loot, f.atk);
      this.raided = i;
      this.localFx(f.atk, -1, i);
    } else {
      const fee = this.inf(RAID_FEE) * (2 - diff);
      const caught = -diff >= RAID_JAIL_DIFF;
      this.event(f.def, `${t.name}守住了`, `${score}。${D.name}的庄客打退了${A.name}，${A.name}赔汤药钱 ${fee} 两，过路银照交${caught ? '，还被庄客拿住送了官' : ''}。`);
      this.charge(f.atk, fee, f.def);
      this.localFx(f.atk, -1, i);
      if (caught && !A.out) {
        // 负责人 2026-12-05：送牢城营之前过路银也照交
        this.payRent(f.atk, i);
        if (A.out) return;
        this.caughtBounty([f.def], f.atk);
        this.sendToJail(f.atk);
        if (f.atk === s.turn) s.again = false;
      }
    }
  },

  /** 官府 +4 以上：用掉 2 点官府人情（负责人 2026-12-06 由 3 改 2），买通衙门陷害一家，对方官府 -2（负责人 2026-12-05） */
  canFrame(this: Fuweng): boolean {
    const s = this.s, p = this.cur;
    return s.phase === 'start' && !p.jail && this.open('power') && p.rep.gov >= FRAME_REP && s.players.some((q, k) => k !== s.turn && !q.out);
  },

  frame(this: Fuweng, target: number): boolean {
    const s = this.s, p = this.cur, q = s.players[target];
    if (!this.canFrame() || target === s.turn || !q || q.out) return false;
    this.event(s.turn, '陷害', `${p.name}买通衙门，在${q.name}名下栽了一桩官司。`);
    this.repFx(s.turn, 'gov', -FRAME_COST);
    this.repFx(target, 'gov', -FRAME_HIT);
    this.grudge(target, s.turn, this.inf(100), '买通衙门陷害他');
    return true;
  },
};

/** 强买、劫寨 / 查封、结交、买通差拨 */
export const factionPrompts: PromptRules = {
  takeover: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key === 'buy') {
        const i = pr.ref!, o = s.owner[i]!, cost = this.takeoverCost(i), saved = this.rentDue(mover, i);
        this.log(`${P[mover].name}请商帮作保，花 ${cost} 两把${P[o].name}的${BOARD[i].name}盘了下来，这回不交过路银（免了 ${saved} 两）。`, mover);
        this.cash(mover, -cost);
        this.cash(o, cost);
        s.owner[i] = mover;
        delete s.sealed[i]; // 封条是封原主的，地易了主就揭掉
        this.repFx(mover, 'shang', -TAKEOVER_REP);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s, P = s.players;
      // 盘下来以后：别家停这里交给我、我自己停这里不再交；按剩下的轮数折算（每家每回合约 1/28 停在这一格）
      if (key !== 'buy') return 0;
      const i = pr.ref!, cost = this.takeoverCost(i);
      if (p.cash - cost < 300) return -1000;
      const left = Math.max(0, (s.rounds || JINGKANG_ROUND) - s.round);
      const others = P.filter((q, k) => k !== who && !q.out).length;
      const flow = (left * (others + 1) * this.rent(i)) / 28;
      const group = this.completesGroup(who, i) ? 250 : 0;
      return flow + group - (cost - (BOARD[i].price ?? 0)) + this.repValue(who, 'shang', -TAKEOVER_REP);
    },
  },
  raid: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key === 'buy') {
        factionPrompts.takeover!.choose.call(this, key, pr, who, mover);
      } else if (key === 'loot' || key === 'sloot') {
        this.doLoot(who, key, pr.ref!);
      } else if (key === 'seize') {
        s.fight = { kind: 'seize', tile: pr.ref!, def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
      } else if (key === 'raid') {
        // 先算加值（看出手前的绿林），再用掉人情
        s.fight = { kind: 'raid', tile: pr.ref!, def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at };
        this.raidLulin = P[who].rep.lulin;
        this.repFx(who, 'lulin', -RAID_COST);
      } else if (key === 'seal') {
        const i = pr.ref!, o = pr.other!, saved = this.rentDue(who, i);
        const n = this.die();
        s.sealed[i] = s.round + n;
        this.raided = i;
        this.beats.push({ t: 'dice', who, dice: [n] });
        this.event(who, `查封${BOARD[i].name}`, `${P[who].name}告到官府，掷了 ${n} 点：${P[o].name}的${BOARD[i].name}贴上封条，${n} 回合里不收过路银；这回免了 ${saved} 两。`);
        this.repFx(who, this.localRep(i) ?? 'gov', -SEAL_COST);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const P = this.s.players;
      // 赢了：省下过路银 + 抢的 + 对手拆楼（按一份过路银算）；输了：汤药钱（还可能坐牢）
      if (key === 'pay') return 0;
      const i = pr.ref!, rent = this.rent(i);
      if (key === 'loot' || key === 'sloot') return this.lootValue(who, key, i);
      if (key === 'buy') return factionPrompts.takeover!.ai!.call(this, pr, key, who, p);
      if (key === 'seize') {
        const f: Fight = { kind: 'seize', tile: i, def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 };
        return seizeValue.call(this, i, who, p, this.fightOdds(f));
      }
      if (key === 'seal') {
        // 省下这回的过路银 + 地主几回合收不到（对手越富越值）
        const others = P.filter((q, k) => k !== pr.other && !q.out).length;
        const lead = this.worth(pr.other!) > this.worth(who) ? 1 : 0.5;
        return rent + lead * (rent * others * 3.5) / 28 * 4 + this.repValue(who, this.localRep(i) ?? 'gov', -SEAL_COST) - 40;
      }
      const f: Fight = { kind: 'raid', tile: i, def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0 };
      const w = this.fightOdds(f);
      return w * rent * 1.6 - (1 - w) * (this.inf(RAID_FEE) * 3 + 60) + this.localValue(who, -1, i) + this.repValue(who, 'lulin', -RAID_COST) - (p.cash < rent + 200 ? 0 : 50);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'raid' || key === 'seal' || key === 'seize' || key === 'loot' || key === 'sloot' || key === 'buy') return { who: pr.other! };
      return null;
    },
  },
  donate: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, P = s.players;
      if (key === 'pay') {
        const i = pr.ref!, name = BOARD[i].name, d = { ...DONATE_PLACES[name], f: this.donateRep(name) ?? DONATE_PLACES[name].f }, cost = this.donateCost(who, name);
        const o = s.owner[i], to = d.f === 'lulin' && o !== null && o !== who ? o : null;
        this.log(`${P[who].name}在${name}${d.label}，花了 ${cost} 两${to !== null ? `（进了${P[to].name}的腰包）` : ''}。`, who);
        this.charge(who, cost, to);
        if (d.f === 'gov' && this.wanted(who)) {
          P[who].shield = 1;
          this.log(`高知府收了礼，${P[who].name}下回被官差认出可以放过一次。`, who);
        }
        this.repFx(who, d.f, 1);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const name = BOARD[pr.ref!].name, d = { ...DONATE_PLACES[name], f: this.donateRep(name) ?? DONATE_PLACES[name].f }, cost = this.donateCost(who, name);
      if (p.cash < cost * 3) return -100;
      return this.repValue(who, d.f, 1) + (d.f === 'gov' && this.wanted(who) ? 60 : 0) - cost * 0.8;
    },
  },
  bribe: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const P = this.s.players;
      if (key !== 'no') {
        const k = Number(key), cost = this.inf(BRIBE_COST);
        this.event(who, '罪加一等', `${P[who].name}使了 ${cost} 两银子买通差拨，给${P[k].name}的案卷上添了一桩罪。`);
        this.charge(who, cost, null);
        this.repFx(k, 'gov', -1);
        this.grudge(k, who, cost, '买通差拨给他罪加一等');
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      // 只给身家比自己高的加罪：对方多坐几回合、出狱多花钱
      if (key === 'no') return 0;
      const k = Number(key), lead = this.worth(k) - this.worth(who);
      if (lead <= 0 || p.cash < this.inf(BRIBE_COST) * 3) return -100;
      return Math.min(150, lead / 10) - this.inf(BRIBE_COST) * 0.6;
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key !== 'no') return { who: Number(key) };
      return null;
    },
  },
};
