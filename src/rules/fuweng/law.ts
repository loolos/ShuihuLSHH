// 水浒大富翁（§15.42）：官府——通缉、官差拿人、悬赏拿人、坐牢和出狱。
// 这些方法装到 Fuweng.prototype 上（game.ts 末尾），this 就是那一局；拆文件只是为了好找，规则不变。
import { BOARD, JAIL } from './board.ts';
import { REP_TOP } from './factions.ts';
import { CHAIJIN_GOV_MIN } from './heroes.ts';
import { inJk, zoneOf } from './zones.ts';
import type { Fuweng } from './game.ts';
import type { Player, Prompt, PromptRules, StepResult } from './types.ts';

/** 每颗通缉星的赏银 */
export const BOUNTY_PER_STAR = 80;
/** 满江红里拿人领赏打几折（负责人 2026-12-14：拿人领赏是后期最大的一笔凭空进账；拿细作照原价） */
export const JK_BOUNTY_RATE = 0.5;
/** 悬赏、举报赏按星数的倍数（负责人 2026-12-06：随星数非线性涨）：1–6 星（6 星负责人 2026-12-08 加） */
export const BOUNTY_STAR_K = [0, 1, 2.5, 4.5, 7, 10, 13.5];
/** 被通缉的停在别人州县上，每颗星被官差认出来押进牢城营的机会（原 12%，负责人 2026-12-05 嫌坐牢太多） */
export const ARREST_P = 0.06;
/** 精忠报国的人在金区被金兵官差拿人的机会乘这么多（负责人 2026-12-13） */
export const LOYAL_HIDE = 0.5;
/** 靖康以后（§15.43）：宋区里金国声望几点起算金国细作、金区里宋廷声望几点起算宋朝细作（到这一点算一星，每多一点多一星） */
export const JIN_SPY = 2, SONG_SPY = 3;
/** 拿住细作（负责人 2026-12-12）：被拿的人对方那边声望超过 SPY_REP 才算，额外赏 SPY_PAY 两（随物价）、拿人那边战功 +1 */
export const SPY_REP = 2, SPY_PAY = 100;
/** 官差在谁的州县上拿住人，地主每颗星领的举报赏（官府出钱；负责人 2026-12-05） */
export const REPORT_REWARD = 50;
/** 窝藏逃犯（负责人 2026-12-08）：通缉几星以上的人停在别家州县，地主可以窝藏；窝主钱是过路银的几倍、最少多少（随物价） */
export const HIDE_STARS = 5, HIDE_RATE = 1.5, HIDE_MIN = 50;
/** 电脑逃犯估坐一回牢城营值多少银两（决定求不求窝藏） */
export const HIDE_JAIL_VALUE = 400;
/** 瞒田漏税（负责人 2026-12-08）：掷几点以下被查出来，补交几倍 */
export const DODGE_CAUGHT = 2, DODGE_MUL = 2;
/** 吃官司花钱消灾（负责人 2026-12-10）：被通缉的停在吃官司，花自己的悬赏银子，最多消几颗星 */
export const ATONE_STARS = 2;
/** 拿人失手赔给对方的汤药钱 */
export const BOUNTY_FAIL = 60;
/** 打点出狱的底价（再乘通缉星数倍数、关系、物价） */
export const BAIL = 80; // 负责人 2026-12-07：打点出狱提高（原 50）
/** 打点出狱按通缉星数的倍数：0–6 星（负责人 2026-12-05；6 星 2026-12-08） */
export const BAIL_STAR_K = [1, 1, 3, 6, 10, 15, 21];
/** 最多几星 */
export const MAX_STARS = BAIL_STAR_K.length - 1;
/** 绿林 +3 / +4 / +5 / +6：坐牢时每回合开头被山寨兄弟劫牢的机会（负责人 2026-12-05） */
export const JAILBREAK_P: Record<number, number> = { 3: 0.06, 4: 0.08, 5: 0.1, 6: 0.12 };

/**
 * 「吃官司」格：官府随机安插一个罪名（负责人 2026-12-07，情节照原著编）。
 * gov = 官府扣几点（0 = 查无实据当堂开释，直接走；1–3 = 扣官府、发配牢城营，路上绿林兄弟照样能劫囚车）。
 */
export interface Charge {
  title: string;
  text: string;
  gov: 0 | 1 | 2 | 3;
}
export const CHARGES: Charge[] = [
  { title: '认错了贼', text: '县里丢了东西，做公的把你当贼拿了去。当堂对质，原来认错了人。', gov: 0 },
  { title: '孙孔目周全', text: '有人告你带刀闯了官府，当案的孙孔目一力周全，查明是诬告。', gov: 0 },
  { title: '朱仝放人', text: '都头奉命来拿你，美髯公朱仝念你是条好汉，故意放开一条路。', gov: 0 },
  { title: '杨志卖刀', text: '泼皮牛二夺刀撒泼，你失手杀了他，自去官府出首。街坊都替你说话，从轻发落。', gov: 1 },
  { title: '失陷花石纲', text: '押运的纲船在黄河里翻了，回不得东京交差，被拿去问罪。', gov: 1 },
  { title: '枷打白秀英', text: '白秀英辱骂老母，你一枷梢打死了她，知县的相好记下了这笔账。', gov: 1 },
  { title: '解珍解宝争虎', text: '射死的大虫滚进毛太公庄院，毛太公反告你白昼抢劫。', gov: 1 },
  { title: '张都监栽赃', text: '张都监把银酒器塞进你的箱笼，诬你做贼。', gov: 2 },
  { title: '私放晁盖', text: '做公的查出是你通风报信，放走了劫生辰纲的晁保正。', gov: 2 },
  { title: '拳打镇关西', text: '三拳打死了渭州的郑屠，经略府行文缉捕。', gov: 2 },
  { title: '误入白虎节堂', text: '高太尉设计赚你带刀进了白虎节堂，硬说你要行刺本官。', gov: 3 },
  { title: '题写反诗', text: '黄文炳把你酒后题在粉壁上的诗抄了去，告你谋反。', gov: 3 },
];

export const lawMethods = {
  /** 停在「吃官司」：抽一个罪名；没罪当堂开释，有罪扣官府、发配牢城营（绿林兄弟能劫囚车） */
  chargeAt(this: Fuweng, who: number): void {
    const p = this.s.players[who];
    const c = CHARGES[Math.floor(this.rand() * CHARGES.length)];
    if (!c.gov) {
      this.event(who, `吃官司 · ${c.title}`, `${c.text}无罪开释，当堂放了。`);
      return;
    }
    // 满江红（负责人 2026-12-12）：金区的吃官司是金兵问罪（扣金国、金兵关押），无主区没人问罪
    const f = inJk(this.s) ? this.localRep(p.pos) : 'gov';
    if (!f) {
      this.event(who, `吃官司 · ${c.title}`, `${c.text}可这一带兵荒马乱，没有衙门管事，不了了之。`);
      return;
    }
    if (p.rep[f] >= REP_TOP) {
      // 官府 +4 朝中有人：先说情，罪名不落下来（不扣官府）
      this.event(who, `吃官司 · ${c.title}`, `${c.text}${p.name}朝中有人，衙门里说了句情，当堂开释。`);
      return;
    }
    this.event(who, `吃官司 · ${c.title}`, `${c.text}${f === 'jin' ? '金国' : '官府'} -${c.gov}，${f === 'jin' ? '金兵押进' : '发配'}牢城营。`);
    this.repFx(who, f, -c.gov);
    if (this.rescued(who)) {
      this.log(`绿林兄弟半路劫了囚车，把${p.name}救走了！（绿林 -1）`, who);
      return;
    }
    this.sendToJail(who);
  },

  /** 通缉 星级 */
  /** 满江红里看人在哪一区（负责人 2026-12-12）：宋区看宋廷的负值，金区看金国的负值，无主区没人通缉；at 默认人站的格子 */
  wanted(this: Fuweng, who: number, at?: number): number {
    const p = this.s.players[who];
    if (!inJk(this.s)) return Math.max(0, -p.rep.gov);
    const f = this.localRep(at ?? p.pos);
    return f ? Math.max(0, -p.rep[f]) : 0;
  },

  /** 头上显示几颗星、悬赏按几星拿（负责人 2026-12-12：投金的在宋区常被通缉）：满江红里按站的格子算，
   *  宋区金国细作、金区宋朝细作也算星；靖康以前就是官府通缉 */
  stars(this: Fuweng, who: number): number {
    if (!inJk(this.s)) return this.wanted(who);
    if (this.s.players[who].jail) return this.jailStars(who);
    return this.lawAt(who, this.s.players[who].pos).stars;
  },

  /** 能不能在 i 拿人（负责人 2026-12-12）：满江红里要在该区的声望不为负（0 或以上；宋区宋廷、金区金国），无主区谁也不能拿 */
  canHunt(this: Fuweng, who: number, i: number): boolean {
    // 负责人 2026-12-14：不看拿人的自己停在哪、有没有被通缉，只看被拿的是谁通缉的——宋廷通缉要自己宋廷不为负，金兵通缉要自己金国不为负（靖康以前就是官府）
    if (!inJk(this.s)) return this.s.players[who].rep.gov >= 0;
    const f = this.localRep(i);
    return !!f && this.s.players[who].rep[f] >= 0;
  },

  /**
   * 停在 i 时谁会来拿、按几星算（§15.43 各区声望作用不同）：靖康以前就是官府通缉。
   * 宋区：宋廷通缉，金国 +2 以上算金国细作（金国每多 1 多一星）；金区：金国 -1 以下被金兵拿，宋廷 +3 以上算宋朝细作；无主区没人拿。
   */
  lawAt(this: Fuweng, who: number, i: number): { stars: number; by: 'song' | 'jin'; spy: boolean } {
    const r = this.s.players[who].rep, z = zoneOf(this.s, i);
    if (!z || z === 'song') {
      const spy = z ? Math.max(0, r.jin - JIN_SPY + 1) : 0, base = this.wanted(who, i);
      return { stars: Math.max(base, spy), by: 'song', spy: spy > base };
    }
    if (z === 'jin') {
      const spy = Math.max(0, r.gov - SONG_SPY + 1), base = this.wanted(who, i);
      return { stars: Math.max(base, spy), by: 'jin', spy: spy > base };
    }
    return { stars: 0, by: 'song', spy: false };
  },

  /** 满江红里是谁关的（负责人 2026-12-12）：在金区拿的归金兵管，别处归宋廷；靖康以前都是官府 */
  jailSide(this: Fuweng, who: number): 'song' | 'jin' {
    return inJk(this.s) && this.s.players[who].jailBy === 'jin' ? 'jin' : 'song';
  },

  /** 头顶的星画成金兵的黄星还是宋廷的红星：坐牢的看是谁关的（负责人 2026-12-12：地点一样、关的人不一样），别的看站在哪一区 */
  jinStars(this: Fuweng, who: number): boolean {
    const p = this.s.players[who];
    if (!inJk(this.s)) return false;
    return p.jail ? this.jailSide(who) === 'jin' : this.localRep(p.pos) === 'jin';
  },

  /** 坐牢的人头上挂的牌：满江红里写「宋牢」「金牢」，靖康以前不挂 */
  jailTag(this: Fuweng, who: number): string | undefined {
    const p = this.s.players[who];
    if (!p.jail || p.out || !inJk(this.s)) return undefined;
    return this.jailSide(who) === 'jin' ? '金牢' : '宋牢';
  },

  /** 关押那一方算的声望：宋廷关的看宋廷，金兵关的看金国 */
  jailRep(this: Fuweng, who: number): 'gov' | 'jin' {
    return this.jailSide(who) === 'jin' ? 'jin' : 'gov';
  },

  /** 坐牢时按几星算（对子点数、打点价钱、降星都看它；负责人 2026-12-12）：靖康以前就是官府通缉；
   *  满江红里看是谁关的——宋廷关的：宋廷负几点、金国细作几星，取大的；金兵关的：金国负几点、宋朝细作几星 */
  jailStars(this: Fuweng, who: number): number {
    if (!inJk(this.s)) return this.wanted(who);
    return this.sideCharge(who, this.jailSide(who)).stars;
  },

  /** 某一方通缉几星（负责人 2026-12-12：满江红里通缉分宋廷、金兵两份，不看人站在哪）：
   *  宋廷——宋廷负几点、金国细作几星取大的；金兵——金国负几点、宋朝细作几星取大的；spy = 大的那份是细作 */
  sideCharge(this: Fuweng, who: number, side: 'song' | 'jin'): { stars: number; spy: boolean } {
    const r = this.s.players[who].rep;
    if (!inJk(this.s)) return { stars: Math.max(0, -r.gov), spy: false };
    const jin = side === 'jin';
    const base = Math.max(0, -(jin ? r.jin : r.gov));
    const spy = jin ? Math.max(0, r.gov - SONG_SPY + 1) : Math.max(0, r.jin - JIN_SPY + 1);
    // 柴进（负责人 2026-12-06、12-14）：宋廷、金兵的通缉都最多两星，细作也算
    const cap = this.s.players[who].hero === 'chaijin' ? -CHAIJIN_GOV_MIN : Infinity;
    return { stars: Math.min(cap, Math.max(base, spy)), spy: spy > base };
  },

  /** 罪减一等：通缉的本方声望 +1，细作的对方声望 -1（靖康以前就是官府 +1） */
  sideEase(this: Fuweng, who: number, side: 'song' | 'jin', k = 1): void {
    for (let n = 0; n < k; n++) {
      const c = this.sideCharge(who, side), jin = side === 'jin';
      if (!c.stars) return;
      if (c.spy) this.repFx(who, jin ? 'gov' : 'jin', -1);
      else this.repFx(who, jin ? 'jin' : 'gov', 1);
    }
  },

  /** 坐牢时罪减一等（出狱、坐满两回合）：看是谁关的 */
  jailEase(this: Fuweng, who: number): void {
    if (!inJk(this.s)) return this.repFx(who, 'gov', 1);
    this.sideEase(who, this.jailSide(who));
  },

  /** 在 i 这块地归谁管：靖康以前、宋区算宋廷，金区算金兵，无主区没人管 */
  sideAt(this: Fuweng, i: number): 'song' | 'jin' | null {
    if (!inJk(this.s)) return 'song';
    const f = this.localRep(i);
    return f === 'jin' ? 'jin' : f ? 'song' : null;
  },

  /** 打点出狱要多少（负责人 2026-12-06：官府 -4 不再另外翻倍，星数倍数已经够了） */
  /** 打点出狱的价钱（负责人 2026-12-05：随通缉星数、官府、绿林关系浮动）：
   *  底价 50 × 星数倍数（1–6 星 1/3/6/10/15/21 倍）；官府每 +1 少一成；绿林只在负数时算，每 -1 多一成（同伙出卖）；
   *  官府 -4 以下再翻倍；按 5 两取整，最少 20 两 */
  bailCost(this: Fuweng, who?: number): number {
    who ??= this.s.turn;
    const r = this.s.players[who].rep;
    // 负责人 2026-12-05：打点钱也跟着物价涨
    let n = BAIL * BAIL_STAR_K[Math.min(MAX_STARS, this.jailStars(who))] * this.priceK;
    // 满江红：打点的是关你的那一方，宋廷关的看宋廷、金兵关的看金国，每 +1 少一成
    n *= 1 - 0.1 * Math.max(0, r[this.jailRep(who)]);
    n *= 1 + 0.1 * Math.max(0, -r.lulin);
    return Math.max(20, Math.round(n / 5) * 5);
  },

  /** 悬赏、举报赏：每星底价 × 星数倍数（BOUNTY_STAR_K，非线性）× 物价，凑到 5 的倍数 */
  starPay(this: Fuweng, base: number, stars: number): number {
    return Math.round((this.inf(base) * BOUNTY_STAR_K[Math.min(MAX_STARS, stars)]) / 5) * 5;
  },

  /** 拿住 who（在 at 拿的、按 stars 颗星算）领多少赏：满江红里只有细作照原价，别的减半 */
  bountyPay(this: Fuweng, who: number, at: number, stars: number): number {
    const n = this.starPay(BOUNTY_PER_STAR, stars);
    return !inJk(this.s) || this.lawAt(who, at).spy ? n : Math.round((n * JK_BOUNTY_RATE) / 5) * 5;
  },

  /** 坐牢时花银子打点出狱（之后照常掷骰） */
  bail(this: Fuweng): boolean {
    const p = this.cur;
    if (this.s.phase !== 'start' || !p.jail) return false;
    if (p.pardons) {
      p.pardons--;
      this.log(`${p.name}拿出柴大官人的书信，管营当即放人。`);
    } else {
      const n = this.bailCost();
      if (p.cash < n) return false;
      this.cash(this.s.turn, -n);
      this.potIn(n);
      this.log(`${p.name}使了 ${n} 两银子打点差拨，出了牢城营。`);
    }
    p.jail = 0;
    this.leaveJail(this.s.turn);
    return true;
  },

  /** 打点或掷对子出狱：通缉降一星（负责人 2026-12-05；进牢时不再降；坐满三回合也不再强制交钱） */
  leaveJail(this: Fuweng, who: number): void {
    if (this.jailStars(who)) this.jailEase(who);
  },

  /**
   * 劫寨、劫纲失手被对方当场拿住送官（负责人 2026-12-06）：送进牢城营之前，身上有通缉的，
   * 拿人的一方领官府赏银，和「拿人领赏」一样多（starPay）；守方有帮手就几人平分；主防的另加官府 +1，帮手不加（负责人同日追加）。朝中有人当堂开释的不算。
   */
  caughtBounty(this: Fuweng, captors: number[], who: number): void {
    // 满江红（负责人 2026-12-12）：按在哪一区拿的算哪一方的通缉、哪一方出赏银
    const P = this.s.players, side = this.sideAt(P[who].pos), got = captors.filter((k) => !P[k].out);
    if (!side) return;
    const stars = this.sideCharge(who, side).stars, f = side === 'jin' ? 'jin' : 'gov';
    if (!stars || P[who].rep[f] >= REP_TOP || !got.length) return;
    const n = this.bountyPay(who, P[who].pos, stars), each = Math.round(n / got.length);
    const names = got.map((k) => P[k].name).join('、');
    this.log(`${P[who].name}身上有${side === 'jin' ? '金兵' : ''}通缉${'★'.repeat(stars)}，${names}拿他送${side === 'jin' ? '金营' : '官'}，${side === 'jin' ? '金营' : '官府'}赏银 ${n} 两${got.length > 1 ? `，每人分 ${each} 两` : ''}。`, got[0]);
    for (const k of got) {
      this.cash(k, each);
      this.grudge(who, k, each, '拿他送官领赏');
    }
    this.repFx(got[0], f, 1); // 负责人同日追加：送官有功，只给主防的官府 +1（帮手只分钱）
  },

  sendToJail(this: Fuweng, who: number): void {
    const p = this.s.players[who];
    // 满江红（负责人 2026-12-12）：在金区被拿的归金兵关押，别处归宋廷；出狱的价钱、对子、降星都看这一方
    const by: 'song' | 'jin' = inJk(this.s) && zoneOf(this.s, p.pos) === 'jin' ? 'jin' : 'song';
    if (p.rep[by === 'jin' ? 'jin' : 'gov'] >= REP_TOP) {
      this.log(by === 'jin' ? `${p.name}在金营里有人，说了句情，当场放了，不用去牢城营。` : `${p.name}朝中有人，衙门里说了句情，当堂开释，不用去牢城营。`, who);
      return;
    }
    if (inJk(this.s)) p.jailBy = by;
    p.pos = JAIL;
    p.jail = 1;
    p.doubles = 0;
    this.beats.push({ t: 'move', who, path: [JAIL] });
    if (p.pardons) {
      p.pardons--;
      p.jail = 0;
      this.log(`${p.name}亮出柴大官人的书信，管营不敢收押。`, who);
    }
  },

  /** 押往牢城营路上，绿林兄弟劫不劫囚车：掷一颗骰子，点数小于绿林关系才劫成（负责人 2026-12-06：跟声望走，不是总一半；2026-12-07 从「不大于」收紧）；通缉星数不变 */
  rescued(this: Fuweng, who: number): boolean {
    const lulin = this.s.players[who].rep.lulin;
    if (lulin <= 1 || this.die() >= lulin) return false;
    this.repFx(who, 'lulin', -1); // 劫一次囚车欠兄弟一份人情，用掉 1 点绿林（负责人 2026-12-06）
    return true;
  },

  /** 停下第 1 步：被通缉的停在别人买下的州县上，可能被地主举报、官差拿人 */
  arrestStep(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], t = BOARD[p.pos];
    const stars = this.lawAt(who, p.pos).stars, owner = s.owner[p.pos];
    if (!stars || !this.open('law') || this.isFest('yuanxiao') || t.kind !== 'town' || owner === null || owner === who) return 'go';
    // 负责人 2026-12-08：通缉 5、6 星的要犯可以求地主窝藏（多交窝主钱代替过路银，官差这回不拿）；问的是逃犯自己，地主绿林 +1、不扣官府
    const o = s.players[owner];
    if (stars >= HIDE_STARS && !o.out && !o.jail) {
      const fee = this.hideFee(who, p.pos), rent = this.rentDue(who, p.pos);
      return this.ask({
        kind: 'hide', who, other: owner, ref: p.pos, title: '窝藏逃犯',
        text: `你是通缉${'★'.repeat(stars)}的要犯，停在了${o.name}在${t.name}的地方。求他窝藏：多交窝主钱 ${fee} 两（代替过路银 ${rent} 两），${this.sideAt(p.pos) === 'jin' ? '金兵' : '官差'}这回不拿你，${o.name}绿林 +1。不求：照交过路银，还可能被认出来拿去牢城营。`,
        options: [{ key: 'hide', label: `求窝藏（交 ${fee} 两）` }, { key: 'no', label: '不求' }],
      });
    }
    return this.arrestRoll(who);
  },

  /** 窝主钱 */
  hideFee(this: Fuweng, who: number, i: number): number {
    return Math.max(this.inf(HIDE_MIN), Math.round((this.rentDue(who, i) * HIDE_RATE) / 5) * 5);
  },

  /** 停在课税格：可以瞒报不交（负责人 2026-12-08） */
  offerDodge(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], i = p.pos;
    if (BOARD[i].kind !== 'tax' || !this.open('law') || p.rep.gov >= 2) return 'go';
    const n = this.taxOf(i, who);
    if (!n) return 'go';
    return this.ask({
      kind: 'dodge', who, ref: i, title: '瞒田漏税',
      text: `官府来收课税 ${n} 两。可以瞒报田产不交：掷一颗骰子，${DODGE_CAUGHT} 点以下被查出来，补交 ${DODGE_MUL} 倍 ${n * DODGE_MUL} 两、官府 -1（通缉多一星）；${DODGE_CAUGHT + 1} 点以上就混过去了。`,
      options: [{ key: 'pay', label: `照交（${n} 两）` }, { key: 'dodge', label: '瞒报' }],
    });
  },

  /** 停在吃官司：被通缉的可以花钱消灾（负责人 2026-12-10）——交自己的悬赏银子，消掉最多 2 颗星，这回不抽罪名；不交就照常抽罪名 */
  offerAtone(this: Fuweng, who: number): StepResult {
    const p = this.s.players[who], i = p.pos, side = this.sideAt(i);
    // 满江红（负责人 2026-12-12）：金区的吃官司打点金营、消金兵的星；无主区没人问罪
    const stars = side ? this.sideCharge(who, side).stars : 0;
    if (BOARD[i].kind !== 'gojail' || !stars || !this.open('law')) return 'go';
    const n = this.starPay(BOUNTY_PER_STAR, stars), k = Math.min(ATONE_STARS, stars);
    if (p.cash < n) return 'go';
    const who2 = side === 'jin' ? '金营' : '官府';
    return this.ask({
      kind: 'atone', who, ref: i, title: '花钱消灾',
      text: `你身上有${side === 'jin' ? '金兵' : ''}通缉${'★'.repeat(stars)}，${who2}悬赏 ${n} 两。花这笔银子上下打点：消掉 ${k} 颗星，这回不抽罪名。不花：照常抽罪名，有罪${side === 'jin' ? '扣金国、押进' : '扣官府、发配'}牢城营。`,
      options: [{ key: 'pay', label: `花钱消灾（${n} 两）` }, { key: 'no', label: '听天由命' }],
    });
  },

  /** 官差认人：每颗星 ARREST_P 的机会（三星以上按三星）被地主举报、官差拿人 */
  arrestRoll(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], t = BOARD[p.pos];
    // 通缉：停在别人买下的州县上（没主的不拿，负责人 2026-12-05），每颗星 ARREST_P 的机会被地主举报、官差拿人；元宵金吾不禁
    const { stars, by, spy } = this.lawAt(who, p.pos), owner = s.owner[p.pos]!;
    // 负责人 2026-12-13：精忠报国的人有百姓暗中护着，金兵拿人的机会减半
    const hide = by === 'jin' && this.loyal(who) ? LOYAL_HIDE : 1;
    if (this.rand() >= ARREST_P * Math.min(3, stars) * hide) return 'go';
    const on = s.players[owner].name;
    if (by === 'jin') this.event(who, '金兵拿人', spy ? `${p.name}在宋廷那边名声太响，停在${on}的${t.name}，被${on}当成宋朝细作报给了金营。` : `${p.name}得罪了金人（金国声望 ${p.rep.jin}），停在${on}的${t.name}，被${on}报给了金营。`);
    else if (spy) this.event(who, '拿金国细作', `${p.name}跟金人走得太近（金国声望 +${p.rep.jin}），停在${on}的${t.name}，被${on}当成金国细作报了官。`);
    else this.event(who, '官差拿人', `${p.name}是通缉${'★'.repeat(stars)}的要犯，停在${on}的${t.name}，被${on}对着官府张贴的海捕文书（通缉告示）认了出来，报了官。`);
    if (p.shield && by === 'song') {
      p.shield = 0;
      this.log(`高知府打过招呼，官差收了文书没拿${p.name}。`, who);
      return 'go';
    }
    if (this.rescued(who)) {
      this.log(`绿林兄弟半路劫了囚车，把${p.name}救走了！（绿林 -1）`, who);
      return 'go';
    }
    // 地主领举报赏（官府出钱）
    const reward = this.starPay(REPORT_REWARD, stars);
    this.log(`${s.players[owner].name}举报有功，${by === 'jin' ? '金营' : inJk(s) ? '宋廷' : '官府'}赏 ${reward} 两。`, owner);
    this.cash(owner, reward);
    this.grudge(who, owner, reward, '举报他让官差拿人');
    // 负责人 2026-12-06：被拿也得先交过路银（原先这回不交）
    this.payRent(who, p.pos);
    if (p.out) return 'stop';
    this.log(`${p.name}被拿下，押入牢城营。`, who);
    this.sendToJail(who);
    s.again = false;
    return 'stop';
  },
};

/** 悬赏拿人 */
export const lawPrompts: PromptRules = {
  hide: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s, o = pr.other!, i = pr.ref!;
      if (key === 'hide') {
        const fee = this.hideFee(who, i);
        this.event(who, '窝藏逃犯', `通缉要犯${s.players[who].name}求${s.players[o].name}把他藏在${BOARD[i].name}的后院，交了 ${fee} 两窝主钱，官差搜了一圈没找着。`);
        this.charge(who, fee, o);
        this.repFx(o, 'lulin', 1);
        this.raided = i; // 这回不再交过路银
      } else this.arrestRoll(who);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const i = pr.ref!;
      if (key === 'hide') return -this.hideFee(who, i);
      // 不求：照交过路银，还有三星封顶的机会被拿（坐牢折 HIDE_JAIL_VALUE 两）
      return -this.rentDue(who, i) - ARREST_P * 3 * this.inf(HIDE_JAIL_VALUE);
    },
  },
  atone: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      if (key !== 'pay') return;
      const p = this.s.players[who], side = this.sideAt(pr.ref!) ?? 'song', stars = this.sideCharge(who, side).stars;
      const n = this.starPay(BOUNTY_PER_STAR, stars), k = Math.min(ATONE_STARS, stars);
      this.atoned = pr.ref!;
      this.event(who, '花钱消灾', `${p.name}把 ${n} 两银子送进${side === 'jin' ? '金营' : '衙门'}，上下打点，海捕文书撤了 ${k} 道，这回没抽罪名。`);
      this.charge(who, n, null);
      this.sideEase(who, side, k);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const side = this.sideAt(pr.ref!) ?? 'song', stars = this.sideCharge(who, side).stars;
      if (key === 'pay') return -this.starPay(BOUNTY_PER_STAR, stars) + Math.min(ATONE_STARS, stars) * 80;
      // 不花：照常抽罪名（有罪的机会、平均扣几点官府；坐牢折 HIDE_JAIL_VALUE 两）
      const jail = CHARGES.filter((c) => c.gov).length / CHARGES.length, gov = CHARGES.reduce((a, c) => a + c.gov, 0) / CHARGES.length;
      return -jail * this.inf(HIDE_JAIL_VALUE) + this.repValue(who, 'gov', -Math.round(gov));
    },
  },
  dodge: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      if (key !== 'dodge') return;
      const s = this.s, p = s.players[who], i = pr.ref!, n = this.taxOf(i, who), d = this.die();
      this.taxDone = i;
      if (d <= DODGE_CAUGHT) {
        this.event(who, '瞒税被查', `掷出 ${d} 点：县里派人丈量田亩，查出${p.name}瞒报的田产，补交 ${n * DODGE_MUL} 两，官府 -1。`);
        this.charge(who, n * DODGE_MUL, null);
        this.repFx(who, 'gov', -1);
      } else this.log(`${p.name}掷出 ${d} 点，瞒报的田产没被查出来，省下 ${n} 两课税。`, who);
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const n = this.taxOf(pr.ref!, who), q = DODGE_CAUGHT / 6;
      if (key === 'pay') return -n;
      return q * (-n * DODGE_MUL * (p.cash < n * DODGE_MUL + 100 ? 3 : 1) + this.repValue(who, 'gov', -1));
    },
  },
  bounty: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number) {
      const s = this.s;
      if (key === 'hunt') s.fight = { kind: 'bounty', def: pr.other!, atk: who, defs: [], atks: [], resume: pr.resume, at: pr.at, ranged: pr.ranged };
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      if (key === 'no') return 0;
      const w = this.fightOdds({ kind: 'bounty', def: pr.other!, atk: who, defs: [], atks: [], resume: 0, at: 0, ranged: pr.ranged });
      return w * (this.bountyPay(pr.other!, this.s.players[pr.other!].pos, this.wanted(pr.other!)) + this.localValue(who, 1, this.s.players[pr.other!].pos) + this.repValue(who, 'lulin', -1)) - (1 - w) * this.inf(BOUNTY_FAIL);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key !== 'no') return { who: pr.other! };
      return null;
    },
  },
};
