// 水浒大富翁（§15.42）：一局的规则核心——开局 / 读档、掷骰走路、停下结算、轮转、做选择。
// 纯规则，不依赖界面（界面在 src/game/fuweng/）；设计见 docs/design/15.42.md。
// 各玩法拆在同目录的文件里（law / convoy / salt / factions / fight / skills / estate / fx / ai），方法装回 Fuweng.prototype。
import { aiMethods } from './ai.ts';
import { ARRIVE, ARRIVE_STEPS } from './arrive.ts';
import { BOARD, JAIL, LEVEL_NAMES, levelCost, maxLevelOf, useBoard } from './board.ts';
import { FALL_ORDER, fallOrder, inJk, inStale, JK_END, JK_START, lastRound, zoneOf, ZONE_NAMES } from './zones.ts';
/** 满江红沦陷战期间兵荒马乱，逃狱的机会翻倍（负责人 2026-12-12）：掷对子之外再碰一次同样的运气，劫牢的机会也 ×2 */
export const FALL_JAIL_MUL = 2;
import { BAR_START, BORDER_FREE, BORDER_TOLL, JK_PASS_RATE } from './war.ts';
import { depotsOf } from './war-help.ts';
import { dateOf, festivalOf, JINGKANG_ROUND, UNLOCK, UNLOCK_NOTES, type UnlockId, WATER_TILES } from './calendar.ts';
import { CARDS } from './cards.ts';
import { CONVOY_LEAD_POW, convoyMethods, convoyRep, MISSION_FINE, MISSIONS } from './convoy.ts';
import { AID_LAST, AID_LEAD, AID_ROUND, BUILD_PER_STOP, PASS_GO, PRICE_POW, PRICE_STEP, PRICE_YEARS, START_CASH } from './economy.ts';
import { estateMethods } from './estate.ts';
import { EVENTS, type Fx } from './events.ts';
import { type Faction, factionMethods, LULIN_FOE_ROB, REP_TOP } from './factions.ts';
import { fightMethods } from './fight.ts';
import { fxMethods } from './fx.ts';
import { CHAIJIN_BUILD_PER_STOP, CHAIJIN_GIFT, CHAIJIN_GIFT_BIG, heroOf, type HeroId, SONGJIANG_BONUS, SONGJIANG_LULIN_CAP, SONGJIANG_PER_ROUND, startRep, JIAMA_MAX, WILLOW_MAX, WUYONG_MAX, WUYONG_REFILL_LAPS, WUYONG_REROLLS } from './heroes.ts';
import { BAIL, JAILBREAK_P, lawMethods } from './law.ts';
import { PROMPTS } from './prompts.ts';
import { SALT_FADE, SALT_LATE, SALT_MAX, SALT_MIN, SALT_START, saltMethods, SHANG_INN_BONUS, SHANG_PORTS, YIN_DIVIDEND } from './salt.ts';
import { skillMethods } from './skills.ts';
import { innMethods } from './inns.ts';
import { frontMethods } from './war.ts';
import { helpMethods } from './war-help.ts';
import { repMethods } from './war-rep.ts';
import type { Beat, GameOptions, GameState, Player, Prompt, StepResult } from './types.ts';

/** 直接从靖康以后开局：分出去的州县占几成、楼最高几级（负责人 2026-12-11） */
export const JK_DEAL_SHARE = 0.85, JK_DEAL_TOP = 4, JK_CASH_BONUS = 1000;
/**
 * 满江红开局（直接从第 97 轮开局）各人的身家、声望加减（负责人 2026-12-12：要符合人物身份）。
 * 鲁智深、武松六和寺出家，李逵粗莽不存钱，花荣、林冲做官的俸禄有限：少带现银；
 * 柴进大周皇族、家大业大、庄上养着江湖好汉：多带现银，商帮、绿林 +1；
 * 吴用招安后做过官、又是梁山军师：宋廷、绿林 +1，多带现银；戴宗两院节级出身、梁山总探声息：宋廷、绿林 +1，多带现银；
 * 时迁梁山旧部、江湖人头熟：绿林 +1、多带现银；阮氏打鱼为生、水上人缘好：绿林 +1、多带现银。
 * 宋江本来开局三样各 +1，林冲、时迁、李逵、戴宗绿林 +1（HERO_REP），这里是在那之上再加。
 */
export const JK_HERO_START: Partial<Record<HeroId, { cash?: number; gov?: number; lulin?: number; shang?: number; jin?: number }>> = {
  luzhishen: { cash: -800 },
  wusong: { cash: -500 },
  likui: { cash: -500 },
  huarong: { cash: -300 },
  linchong: { cash: -200 },
  chaijin: { cash: 1500, lulin: 1, shang: 1 },
  wuyong: { cash: 800, gov: 1, lulin: 1 },
  daizong: { cash: 800, gov: 1, lulin: 1 },
  shiqian: { cash: 500, lulin: 1 },
  ruan: { cash: 400, lulin: 1 },
};

export class Fuweng {
  s: GameState;

  beats: Beat[] = [];

  // 一回合里的临时记号（不进存档）
  /** 这回合走过或停在牢城营（李逵劫法场用） */
  passedJail = false;
  /** 这一步路过或停下的军需所（满江红捐钱 / 献粮，§15.43） */
  passedDepots: number[] = [];
  /** 这回合掷骰走过的格子（含停下的），路上碰见别家用 */
  lastPath: number[] = [];
  /** 这一停已经连盖了几级 */
  builtHere = 0;
  /** 刚劫寨得手的地块：这回不交过路银 */
  raided = -1;
  /** 这一格瞒税瞒过去了（或被查出补交过了）：照常结算时不再收课税 */
  taxDone = -1;
  /** 这一格吃官司花钱消了灾：照常结算时不再抽罪名 */
  atoned = -1;
  /** 花荣百发百中这一架掷的两颗骰子（比武动画里两颗都显示；负责人 2026-12-06） */
  shots = new Map<number, number[]>();
  /** 劫寨出手前的绿林（加值按这个算） */
  raidLulin: number | null = null;

  /** 接着打存下来的一局 */
  static load(state: GameState): Fuweng {
    // 2026-12-06 按真实地理重排：没有 geo 的旧档照旧排法（小棋盘 small1、大棋盘 big1），大棋盘第二版 geo = true（big2）
    const id = state.board ?? 'small';
    const board = state.geo === 2 || (id !== 'small' && id !== 'big') ? id : id === 'small' ? 'small1' : state.geo ? 'big2' : 'big1';
    const g = new Fuweng({ seats: state.players.map((p) => ({ hero: p.hero, human: p.human })), rounds: state.rounds, seed: 1, board });
    g.s = structuredClone(state);
    g.s.board = board;
    // 旧存档没有的字段
    for (const p of g.s.players) {
      p.rep ??= { gov: 0, lulin: 0, shang: 0, jin: 0 };
      // 2026-12-05 柴家庄换成商帮
      const old = p.rep as typeof p.rep & { chai?: number };
      if (old.chai !== undefined) delete old.chai;
      p.rep.shang ??= 0;
      p.rep.jin ??= 0; // 2026-12-11 靖康以后加了金国声望
      p.convoy ??= null;
      p.yin ??= 0;
      // 2026-12-10 武松的仇改成各记一笔
      if (p.grudge) {
        const { who, ...rest } = p.grudge;
        p.grudges = { ...p.grudges, [who]: rest };
        delete p.grudge;
      }
    }
    g.s.salt ??= SALT_START;
    for (const p of g.s.players) if (p.hero === 'luzhishen') p.willow ??= WILLOW_MAX; // 2026-12-11 以前的存档没有倒拔垂杨柳
    g.s.sealed ??= {};
    g.s.queue ??= [];
    g.s.fight ??= null;
    // 2026-12-10 景阳冈、快活林改成酒店：旧档里盖过的楼最多算扩建一次
    BOARD.forEach((t, i) => { if (t.kind === 'inn' && g.s.level[i] > 1) g.s.level[i] = 1; });
    if (g.s.phase === 'choice' && !g.s.prompt && g.s.choice != null) {
      const e = EVENTS[g.s.choice];
      g.s.prompt = { kind: 'event', who: g.s.turn, title: e.title, text: e.text, options: e.options!.map((o, j) => ({ key: String(j), label: o.label })), ref: g.s.choice, resume: ARRIVE_STEPS, at: g.s.players[g.s.turn].pos };
    }
    delete g.s.choice;
    return g;
  }

  constructor(o: GameOptions) {
    const seed = (o.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    useBoard(o.board ?? 'small');
    // 靖康以后只有大棋盘（负责人 2026-12-11）
    const jk = o.board === 'big' ? o.jk : undefined;
    this.s = {
      players: o.seats.map((x) => ({
        hero: x.hero,
        name: heroOf(x.hero).name,
        human: x.human,
        ...(x.player ? { player: x.player } : {}),
        cash: START_CASH + (x.hero === 'chaijin' ? 300 : 0),
        pos: 0,
        jail: 0,
        out: false,
        rerolls: x.hero === 'wuyong' ? WUYONG_REROLLS : 0,
        jiama: x.hero === 'daizong' ? JIAMA_MAX : undefined,
        willow: x.hero === 'luzhishen' ? WILLOW_MAX : undefined,
        pardons: 0,
        skip: false,
        doubles: 0,
        rep: startRep(x.hero),
        convoy: null,
        yin: 0,
      })),
      owner: BOARD.map(() => null),
      level: BOARD.map(() => 0),
      turn: 0,
      round: jk === 'late' ? JK_START : 1,
      rounds: jk ? 0 : o.rounds,
      ...(jk ? { jk } : {}),
      pot: 0,
      phase: 'start',
      dice: [],
      again: false,
      decks: { jinnang: [], chuanwen: [] },
      winner: null,
      seed,
      prompt: null,
      queue: [],
      fight: null,
      salt: SALT_START,
      sealed: {},
      board: o.board ?? 'small',
      geo: 2,
      price: 1,
    };
    this.s.worth0 = this.s.players.reduce((a, _p, k) => a + this.worth(k), 0);
    this.s.decks.jinnang = this.shuffle(CARDS.jinnang.length);
    this.s.decks.chuanwen = this.shuffle(CARDS.chuanwen.length);
    if (jk === 'late') {
      this.jkDeal();
      this.s.worth0 = this.s.players.reduce((a, _p, k) => a + this.worth(k), 0);
      this.jkIntro();
    }
  }

  /**
   * 直接从靖康以后开局：大约一半的州县事先分给各家（负责人 2026-12-11：不都是空地，适当平均分，但还有空地）。
   * 每家块数一样；按地价从高到低蛇形轮着挑，地价总和接近；不让一家凑齐一整组；每家挑的第二、四……块盖一级。
   */
  jkDeal() {
    // 负责人 2026-12-11：直接从靖康以后开局时，大部分州县（约八成五）都已经有主，楼高高低低；
    // 每家分到的块数一样、楼的层数是同一组（0 到 4 级打散），地价和楼钱的差额用现银补齐
    const s = this.s, n = s.players.length;
    const all = BOARD.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'town');
    const per = Math.max(1, Math.floor((all.length * JK_DEAL_SHARE) / n));
    // 开局头一场要打的地空着不分（负责人 2026-12-11）
    s.fallQ ??= fallOrder(() => this.rand());
    const first = new Set(FALL_ORDER[s.fallQ[0]]?.names ?? []);
    const towns = all.filter(({ t }) => !first.has(t.name)).sort((a, b) => b.t.price! - a.t.price! || this.rand() - 0.5);
    const order = s.players.map((_, k) => k).sort(() => this.rand() - 0.5);
    const mine: number[][] = s.players.map(() => []);
    for (let r = 0; r < per; r++) {
      const seq = r % 2 ? [...order].reverse() : order;
      for (const k of seq) {
        const free = towns.filter(({ i }) => s.owner[i] === null);
        const pick = free.find(({ t, i }) => !this.groupTiles(t.group!).every((j) => j === i || s.owner[j] === k)) ?? free[0];
        if (!pick) continue;
        s.owner[pick.i] = k;
        mine[k].push(pick.i);
      }
    }
    // 楼的层数：每家同一组，0 到 JK_DEAL_TOP 级摊开，再随机分给自家的地
    const lv = Array.from({ length: per }, (_, j) => Math.min(JK_DEAL_TOP, Math.floor((j * (JK_DEAL_TOP + 1)) / per)));
    mine.forEach((tiles) => {
      const ls = [...lv].sort(() => this.rand() - 0.5);
      tiles.forEach((i, j) => (s.level[i] = Math.min(ls[j] ?? 0, maxLevelOf(i))));
    });
    // 酒店、山寨也分（负责人 2026-12-12）：每家 ⌊总数 ÷ 人数⌋ 处，随机蛇形，空地
    const spots = BOARD.map((t, i) => ({ t, i })).filter(({ t }) => (t.kind === 'inn' || t.kind === 'camp') && !first.has(t.name)).sort(() => this.rand() - 0.5);
    const per2 = Math.floor(spots.length / n);
    for (let r = 0; r < per2; r++) {
      const seq = r % 2 ? [...order].reverse() : order;
      for (const k of seq) {
        const pick = spots.find(({ i }) => s.owner[i] === null);
        if (pick) s.owner[pick.i] = k;
      }
    }
    // 开局现银多给（负责人 2026-12-12）
    s.players.forEach((p) => {
      p.cash += JK_CASH_BONUS;
      // 各人开局的身家、声望照身份调（负责人 2026-12-12：满江红开局用银两和势力调平衡）
      const d = JK_HERO_START[p.hero];
      if (!d) return;
      p.cash += d.cash ?? 0;
      for (const f of ['gov', 'lulin', 'shang', 'jin'] as const) if (d[f]) p.rep[f] += d[f]!;
    });
    // 地价不一样的差额用现银补齐（只补分到的地，柴进本来多带的钱照旧）
    const top = Math.max(...s.players.map((_, k) => this.estateOf(k)));
    s.players.forEach((p, k) => (p.cash += top - this.estateOf(k)));
    this.log(`开局分了家产：每家 ${per} 块州县、${per2} 处酒店山寨，楼从空地到${LEVEL_NAMES[JK_DEAL_TOP]}高高低低，每家的层数一样；地价和楼钱少的多给现银补齐，剩下 ${all.length - per * n} 块还空着（${[...first].join('、')}马上要打仗，没人要）。`);
  }

  /** 这一局打了几轮（直接从靖康以后开局的从第 97 轮算第 1 轮） */
  get elapsed(): number {
    return this.s.round - (this.s.jk === 'late' ? JK_START - 1 : 0);
  }

  /** 进入靖康以后（第 97 轮）：二帝北狩，地图分成宋、金、无主三区 */
  jkIntro() {
    const s = this.s;
    s.bar ??= BAR_START;
    s.fallQ ??= fallOrder(() => this.rand());
    s.fronts ??= [];
    this.event(this.s.turn, `${this.date} · 二帝北狩`, '金兵攻破东京，掳走徽、钦二帝。北边的州县归了金国，宋廷退守，各地还有不少无主之地。从此官府改叫宋廷，多了一种金国声望；格子分宋、金、无主三区，各区的规矩不一样。物价不再上涨。金兵还会一处处往南打，打到哪里哪里就成战区。');
    this.openFronts();
  }

  rand(): number {
    let t = (this.s.seed = (this.s.seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  die = () => 1 + Math.floor(this.rand() * 6);

  shuffle(n: number): number[] {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  get cur(): Player {
    return this.s.players[this.s.turn];
  }

  /** 取走并清空待播放的事件 */
  take(): Beat[] {
    const b = this.beats;
    this.beats = [];
    return b;
  }

  /** 满江红里不说「官府」，说宋廷（负责人 2026-12-12） */
  era(text: string): string {
    return inJk(this.s) ? text.replace(/官府/g, '宋廷') : text;
  }

  log(text: string, who = this.s.turn) {
    this.beats.push({ t: 'log', text: this.era(text), who });
  }

  cash(who: number, delta: number) {
    if (!delta) return;
    this.s.players[who].cash += delta;
    this.beats.push({ t: 'cash', who, delta });
  }

  /** 这一轮的节令（没有就是平常月份） */
  /** 物价：每过两年（24 轮）按场上总身家重算（负责人 2026-12-05 两年涨一成；2026-12-06 改成看身家，同日改成 0.4 次方、除地价和过路银外都跟着涨）；地价、过路银不跟着涨；盐引另有 saltK */
  get priceK(): number {
    return this.s.price ?? 1 + PRICE_STEP * Math.floor(Math.max(0, this.s.round - 1) / PRICE_YEARS);
  }

  /** 盐引的物价系数（负责人 2026-12-10：盐引跟着物价涨，物价越高涨得越多）：物价 × (1 + SALT_LATE × (物价 − 1)) */
  get saltK(): number {
    const k = this.priceK;
    return k * (1 + SALT_LATE * (k - 1)) * this.saltFade;
  }

  /** 盐引基价换成现在的行价 */
  saltAt(base: number): number {
    return Math.round(base * this.saltK);
  }

  /** 盐引眼下的行价（基价 s.salt 按 saltK 涨） */
  get saltPrice(): number {
    return this.saltAt(this.s.salt);
  }

  /** 两年一次：按场上总身家重算物价 */
  repriceByWorth(): number {
    const s = this.s, w0 = s.worth0 ?? s.players.length * 1500;
    const total = s.players.reduce((a, p, k) => a + (p.out ? 0 : this.worth(k)), 0);
    return Math.max(1, Math.round(Math.pow(total / w0, PRICE_POW) * 10) / 10);
  }

  /** 按物价折算的银两（事件、卡、押运、悬赏、罚银……） */
  inf(n: number): number {
    return Math.round(n * this.priceK);
  }

  /** 纲的名字：满江红里标上是宋纲还是金纲（负责人 2026-12-12：要说清楚是哪边的） */
  mName(m: { name: string; jin?: boolean }): string {
    return inJk(this.s) ? `${m.name}（${m.jin ? '金纲' : '宋纲'}）` : m.name;
  }

  /** 押运赏银：物价 × 身家第一那家比开局每家身家涨了几倍的 CONVOY_LEAD_POW 次方（负责人 2026-12-11） */
  missionPay(m: { reward: number }): number {
    const s = this.s, n = s.players.length, w0 = (s.worth0 ?? n * START_CASH) / n;
    const top = Math.max(...s.players.map((p, k) => (p.out ? 0 : this.worth(k))));
    return Math.round(this.inf(m.reward) * Math.pow(Math.max(1, top / w0), CONVOY_LEAD_POW) / 5) * 5;
  }

  /** 把说明里的「N 两」按物价改写 */
  infText(text: string): string {
    return this.priceK === 1 ? text : text.replace(/(\d+) 两/g, (_, n) => `${this.inf(Number(n))} 两`);
  }

  get festival() {
    const f = this.open('fest') ? festivalOf(this.s.round) : undefined;
    // 盐引退出以后没有「盐池晒成」
    return f?.id === 'yanli' && !this.open('salt') ? undefined : f;
  }

  /** 这个机制开放了没有（UNLOCK） */
  open(id: UnlockId): boolean {
    if (id === 'salt' && this.saltGone()) return false;
    return this.s.round >= UNLOCK[id];
  }

  /** 满江红：盐引从第 97 轮起 SALT_FADE 个月贬到 0，之后彻底退出（负责人 2026-12-12） */
  saltGone(): boolean {
    return inJk(this.s) && this.s.round >= JK_START + SALT_FADE;
  }

  /** 盐引还剩几成价（靖康以前 1；第 97 轮 1，往后每月少 1/SALT_FADE） */
  get saltFade(): number {
    return inJk(this.s) ? Math.max(0, Math.min(1, (JK_START + SALT_FADE - this.s.round) / SALT_FADE)) : 1;
  }

  /** 这一轮的年月 */
  get date(): string {
    return dateOf(this.s.round);
  }

  isFest(id: string): boolean {
    return this.festival?.id === id;
  }

  /** 身家排名：活着的人按身家从高到低 */
  ranking(): number[] {
    return this.s.players.map((_, k) => k).filter((k) => !this.s.players[k].out).sort((a, b) => this.worth(b) - this.worth(a));
  }

  /** 身家排在前一半（活着的人里） */
  ahead(who: number): boolean {
    const r = this.ranking();
    return r.indexOf(who) < r.length / 2;
  }

  /** 身家第一（并列不算，返回 -1） */
  leader(): number {
    const r = this.ranking();
    return r.length > 1 && this.worth(r[0]) > this.worth(r[1]) ? r[0] : -1;
  }

  /** 身家最后一名（并列不算，返回 -1） */
  laggard(): number {
    const r = this.ranking(), n = r.length;
    return n > 1 && this.worth(r[n - 1]) < this.worth(r[n - 2]) ? r[n - 1] : -1;
  }

  /** 身家 = 现银 + 地价 + 建筑花费 + 盐引行价 */
  worth(who: number): number {
    let w = this.s.players[who].cash + this.s.players[who].yin * this.saltPrice;
    BOARD.forEach((t, i) => {
      if (this.s.owner[i] !== who) return;
      w += t.price ?? 0;
      w += this.s.level[i] * levelCost(i);
    });
    return w;
  }

  /** 现在问的是买地还是盖楼 */
  get offer(): 'buy' | 'build' | null {
    if (this.s.phase !== 'buy') return null;
    return this.s.owner[this.cur.pos] === null ? 'buy' : 'build';
  }

  /** 这回合能掷几颗骰子 */
  diceChoices(): number[] {
    const p = this.cur;
    // 负责人 2026-12-10：戴宗拴上四个甲马可以一次掷 4 颗，经过梁山泊补一次，最多存 1 次
    return p.hero === 'daizong' && !p.jail ? [1, 2, 3, ...((p.jiama ?? 0) > 0 ? [4] : [])] : [2];
  }

  /** 掷骰；n = 颗数（只有戴宗能选 1 或 3） */
  roll(n = 2): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'start') return false;
    if (!this.diceChoices().includes(n)) n = 2;
    if (n === 4) {
      p.jiama = (p.jiama ?? 0) - 1;
      this.log(`${p.name}腿上拴了四个甲马，作起神行法，一次掷 4 颗骰子。`);
    }
    s.dice = Array.from({ length: n }, this.die);
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    let dbl = n === 2 && s.dice[0] === s.dice[1];
    if (p.jail) {
      // 负责人 2026-12-05：被通缉的，对子的点数还得不小于通缉星数才出得去
      const stars = this.jailStars(s.turn);
      // 沦陷战期间：没掷出够格的对子，还有一样大的机会趁乱跑出去（对子够格的机会 (7 − 星数) / 36）
      const chaos = this.fallWar() && !(dbl && s.dice[0] >= stars) && this.rand() < (7 - Math.max(1, stars)) / 36 * (FALL_JAIL_MUL - 1);
      if (chaos) {
        p.jail = 0;
        this.log(`金兵逼近，牢城营兵荒马乱，看守都跑了，${p.name}趁乱逃了出来。`);
        this.leaveJail(s.turn);
        s.phase = 'rolled';
        return this.go(false);
      }
      if (!(dbl && s.dice[0] >= stars) && n === 2 && p.hero === 'huarong') {
        // 花荣坐牢，百发百中，射断枷锁的对子每回合掷两次（负责人 2026-12-12 只给金牢；2026-12-14 起整局、哪边的牢都算）
        this.log(`${p.name}没掷出够格的对子，再瞄一箭（花荣坐牢掷两次）。`);
        s.dice = Array.from({ length: n }, this.die);
        this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
        dbl = s.dice[0] === s.dice[1];
      }
      if (dbl && s.dice[0] >= stars) {
        p.jail = 0;
        this.log(`${p.name}掷出对子，趁乱出了牢城营。`);
        this.leaveJail(s.turn);
        s.phase = 'rolled';
        return this.go(false);
      }
      p.jail++;
      this.log(dbl ? `${p.name}掷出 ${s.dice[0]} 点的对子，可通缉${'★'.repeat(stars)}看得紧，没出得去，又挨一回合。` : `${p.name}没掷出对子，在牢城营里又挨一回合。`);
      // 负责人 2026-12-05：每坐满两回合牢，通缉降一星（最多降到一星）
      if ((p.jail - 1) % 2 === 0 && stars > 1) {
        this.log(`${p.name}在牢里吃了两回合官司，罪减一等。`);
        this.jailEase(s.turn);
      }
      s.phase = 'done';
      s.again = false;
      return true;
    }
    if (dbl) {
      p.doubles++;
      if (p.hero === 'likui' && !p.fury && p.doubles < 3) {
        p.fury = true;
        this.log(`${p.name}掷出对子，斧劲上来了（下一场比武 +1）。`);
      }
      if (p.doubles >= 3) {
        this.log(`${p.name}连掷三次对子，惹人起疑，被拿下发配牢城营。`);
        this.sendToJail(s.turn);
        s.phase = 'done';
        s.again = false;
        return true;
      }
    }
    s.again = dbl;
    s.phase = 'rolled';
    return true;
  }

  /** 吴用重掷 */
  reroll(): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'rolled' || p.rerolls <= 0) return false;
    p.rerolls--;
    if (s.again) p.doubles--;
    s.dice = s.dice.map(this.die);
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    this.log(`${p.name}略施小计，重掷一次（还剩 ${p.rerolls} 次）。`);
    const dbl = s.dice.length === 2 && s.dice[0] === s.dice[1];
    if (dbl) p.doubles++;
    s.again = dbl;
    if (dbl && p.doubles >= 3) {
      this.log(`${p.name}连掷三次对子，惹人起疑，被拿下发配牢城营。`);
      this.sendToJail(s.turn);
      s.phase = 'done';
      s.again = false;
    }
    return true;
  }

  /** 按骰点走（掷完之后） */
  go(keepAgain = true): boolean {
    const s = this.s;
    if (s.phase !== 'rolled') return false;
    if (!keepAgain) s.again = false;
    const steps = s.dice.reduce((a, b) => a + b, 0);
    const from = s.players[s.turn].pos;
    this.lastPath = this.advance(s.turn, steps);
    this.borderToll(s.turn, from);
    this.passedJail = this.lastPath.includes(JAIL);
    this.passedDepots = inJk(this.s) ? this.lastPath.filter((i) => depotsOf(this.s, 'song').includes(i) || depotsOf(this.s, 'jin').includes(i)) : [];
    this.land(s.turn);
    return true;
  }

  /** 满江红过关钱（负责人 2026-12-13）：上回合和这回合停的地方不在一个区、这回合进了宋区或金区，交过关钱，钱没了；进的那边声望 +2 以上减半 */
  borderToll(who: number, from: number): void {
    const s = this.s, p = s.players[who];
    if (!inJk(s) || p.out) return;
    const a = zoneOf(s, from), b = zoneOf(s, p.pos);
    // 负责人 2026-12-13：从无主区进宋区、金区也交；进无主区不交
    if (a === b || (b !== 'song' && b !== 'jin')) return;
    const f = b === 'jin' ? 'jin' : 'gov', side = b === 'jin' ? '金区' : '宋区';
    // 负责人 2026-12-14：那边声望 +2 以上不再免交，交一半
    const half = p.rep[f] >= BORDER_FREE;
    const n = this.inf(BORDER_TOLL), m = half ? Math.round(n / 2 / 5) * 5 : n;
    this.event(who, '过关钱', `${p.name}${a === 'free' ? '从无主之地' : '过了宋金边界'}进了${side}，关卡上交过关钱 ${m} 两${half ? `（${f === 'jin' ? '金国' : '宋廷'} +${p.rep[f]}，减半）` : ''}。`);
    this.charge(who, m, null, 0);
  }

  /** 一步步走；路上领梁山泊的钱、押运过关卡时先把走过的这段放出去 */
  advance(who: number, steps: number): number[] {
    const p = this.s.players[who];
    const all: number[] = [];
    let seg: number[] = [];
    const flush = () => {
      if (seg.length) this.beats.push({ t: 'move', who, path: seg });
      seg = [];
    };
    const dir = steps < 0 ? -1 : 1;
    for (let k = 0; k < Math.abs(steps); k++) {
      p.pos = (p.pos + dir + BOARD.length) % BOARD.length;
      seg.push(p.pos);
      all.push(p.pos);
      if (dir > 0 && p.pos === 0) {
        flush();
        this.passGo(who);
      }
      if (dir > 0 && p.convoy) this.convoyStep(who, flush);
      if (p.out) break;
    }
    flush();
    return all;
  }

  repFx(who: number, f: Faction, n: number) {
    this.applyFx(who, { t: 'rep', f, n, fixed: true });
  }

  /** 第 i 格归谁管（满江红）：宋区宋廷 'gov'、金区金国 'jin'、无主区没人管 null；靖康以前都是官府 */
  localRep(i: number): Faction | null {
    const z = zoneOf(this.s, i);
    return z === undefined || z === 'song' ? 'gov' : z === 'jin' ? 'jin' : null;
  }

  /** 在某地犯事、立功动「官府」：按所在区换成宋廷 / 金国，无主区不动（负责人 2026-12-12）；at 默认人站的格子 */
  localFx(who: number, n: number, at?: number) {
    this.applyFx(who, { t: 'rep', f: 'gov', n, at });
  }

  /** localFx 的估值（给电脑用） */
  localValue(who: number, n: number, at?: number): number {
    const f = this.localRep(at ?? this.s.players[who].pos);
    return f === null ? 0 : this.repValue(who, f, n);
  }

  moveTo(who: number, tile: number) {
    const p = this.s.players[who];
    this.advance(who, (tile - p.pos + BOARD.length) % BOARD.length || BOARD.length);
  }

  passGo(who: number) {
    const p = this.s.players[who];
    // 负责人 2026-12-06：梁山泊领钱也跟着物价涨（宋江每轮多的那份本来就随轮数涨，不再乘物价）
    // 负责人 2026-12-07：梁山泊领钱不跟物价涨（原先 2026-12-06 起跟着涨）
    const base = (p.hero === 'songjiang' ? PASS_GO + SONGJIANG_BONUS : PASS_GO) + (this.isFest('zhongqiu') ? 100 : 0) + (p.hero === 'songjiang' ? SONGJIANG_PER_ROUND * Math.min(JK_START - 1, this.elapsed) : 0);
    // 仗义疏财：第二年起，身家第一的少领、最后一名多领
    // 靖康以后梁山泊领钱减半（§15.43 由盛转衰）
    let n = inJk(this.s) ? Math.round(base * JK_PASS_RATE / 5) * 5 : base, aid = '';
    const full = n;
    if (this.s.round >= AID_ROUND) {
      if (who === this.leader()) {
        n = Math.round((full * AID_LEAD) / 5) * 5;
        aid = `（树大招风，山寨仗义疏财，身家第一少领 ${full - n} 两）`;
      } else if (who === this.laggard()) {
        n = Math.round((full * AID_LAST) / 5) * 5;
        aid = `（山寨仗义疏财，周济身家最少的，多领 ${n - full} 两）`;
      }
    }
    this.cash(who, n);
    this.log(`${p.name}回到梁山泊，领 ${n} 两${this.isFest('zhongqiu') ? '（中秋分金多 100 两）' : ''}${inJk(this.s) ? '（兵荒马乱，山寨只分得出一半）' : ''}${aid}。`, who);
    // 负责人 2026-12-10：柴进仗义疏财，第二年起（AID_ROUND）经过梁山泊发钱（每份四人局 50、五人以上 25，跟着物价涨）：
    // 身家第一给其他每家一份，绿林 +1、商帮 +1；四人局第二、五人以上第二到第四，只给最后一名一份，声望不变
    if (p.hero === 'chaijin' && !p.out && this.s.round >= AID_ROUND) {
      const P = this.s.players, r = this.ranking(), at = r.indexOf(who), big = P.length > 4;
      const each = this.inf(big ? CHAIJIN_GIFT_BIG : CHAIJIN_GIFT);
      const to = at === 0 ? r.filter((k) => k !== who) : at >= 1 && at <= (big ? 3 : 1) ? [r[r.length - 1]].filter((k) => k !== who) : [];
      const per = to.length ? Math.floor(Math.min(each, p.cash / to.length) / 5) * 5 : 0;
      if (per > 0) {
        this.log(at === 0 ? `柴大官人身家第一，仗义疏财，给其他各家每家送 ${per} 两，共 ${per * to.length} 两。` : `柴大官人周济身家最少的${P[to[0]].name}，送去 ${per} 两。`, who);
        this.cash(who, -per * to.length);
        for (const k of to) this.cash(k, per);
        if (at === 0) {
          this.repFx(who, 'lulin', 1);
          this.repFx(who, 'shang', 1);
        }
      }
    }
    // 负责人 2026-12-09：宋江每回经过梁山泊绿林 +1（众头领越发敬服），加到 SONGJIANG_LULIN_CAP 为止
    if (p.hero === 'songjiang' && p.rep.lulin < SONGJIANG_LULIN_CAP) {
      this.log(`山寨众头领越发敬服${p.name}。`, who);
      this.repFx(who, 'lulin', 1);
    }
    if (p.hero === 'luzhishen' && (p.willow ?? 0) < WILLOW_MAX) {
      p.willow = WILLOW_MAX;
      this.log(`${p.name}回到梁山泊歇了口气，又攒足了倒拔垂杨柳的力气。`, who);
    }
    if (p.hero === 'daizong' && (p.jiama ?? 0) < JIAMA_MAX) {
      p.jiama = JIAMA_MAX;
      this.log(`${p.name}回到梁山泊，又备好了四个甲马。`, who);
    }
    if (p.hero === 'wuyong' && p.rerolls < WUYONG_MAX && (p.wit = (p.wit ?? 0) + 1) >= WUYONG_REFILL_LAPS) {
      p.wit = 0;
      p.rerolls++;
      this.log(`${p.name}回山和众头领商议，又想出一条计策（重掷还有 ${p.rerolls} 次）。`, who);
    }
  }

  /** 停下以后：先看地点事件（通缉、奇遇、选择），再照常结算；events = false 时（卡、事件把人挪过来）不再触发事件 */
  land(who: number, events = true) {
    const s = this.s;
    s.phase = 'done';
    if (events && this.arrive(who)) {
      if (s.winner !== null) s.phase = 'over';
      return;
    }
    this.settle(who, !events);
  }

  /**
   * 到了一个地方，按顺序：0 路上碰见别家（劫纲、拿人）、1 被官差拿下、2 柴家庄收留、3 节令（端午水边）、4 接押运、5 盐引买卖、6 奇遇或选择事。
   * 从第 from 步开始（做完选择接着走）。返回 true = 这一步到此为止（被抓、被挪走或要做选择）
   */
  arrive(who: number, from = 0): boolean {
    const s = this.s;
    for (let k = from; k < ARRIVE_STEPS; k++) {
      // 前一步（如七星劫纲罚银）把人弄出局了：后面的不再问
      if (s.players[who].out) return true;
      const r = ARRIVE[k].call(this, who);
      if (r === 'go') continue;
      if (r === 'ask') {
        s.prompt!.resume = k + 1;
        s.prompt!.at = s.players[who].pos;
        s.phase = 'choice';
      }
      return true;
    }
    return false;
  }

  ask(pr: Omit<Prompt, 'resume' | 'at'>): 'ask' {
    this.s.prompt = { ...pr, title: pr.title && this.era(pr.title), text: pr.text && this.era(pr.text), options: pr.options.map((o) => ({ ...o, label: this.era(o.label) })), resume: ARRIVE_STEPS, at: -1 };
    return 'ask';
  }

  event(who: number, title: string, text: string) {
    title = this.era(title);
    text = this.era(text);
    this.beats.push({ t: 'event', who, title, text });
    this.log(`【${title}】${text}`, who);
  }

  /** 依次生效；人被挪走、下狱或出局就返回 true */
  applyAll(who: number, fxs: Fx[]): boolean {
    const p = this.s.players[who], pos = p.pos;
    for (const fx of fxs) {
      if (p.out) return true;
      this.applyFx(who, fx);
    }
    return p.out || p.jail > 0 || p.pos !== pos;
  }

  /** 做选择：选第 k 项（谁选看 s.prompt.who） */
  choose(k: number): boolean {
    const s = this.s, pr = s.prompt;
    if (s.phase !== 'choice' || !pr?.options[k]) return false;
    const { key, label } = pr.options[k];
    const who = pr.who, mover = s.turn, P = s.players;
    s.prompt = null;
    s.phase = 'done';
    this.log(`${P[who].name}：${label}`, who);
    PROMPTS[pr.kind].choose.call(this, key, pr, who, mover);
    if (s.winner === null && s.queue!.length) {
      s.prompt = s.queue!.shift()!;
      s.phase = 'choice';
      return true;
    }
    let resume = pr.resume, at = pr.at;
    if (s.fight && s.winner === null) {
      ({ resume, at } = s.fight);
      this.resolveFight();
    }
    s.fight = null;
    s.queue = [];
    if (s.winner === null) {
      const p = P[mover];
      s.phase = 'done';
      if (!p.out && !p.jail && p.pos === at && !this.arrive(mover, resume)) this.settle(mover, false);
    }
    if (s.winner !== null) s.phase = 'over';
    return true;
  }

  /** 照常结算：买地、交过路银、抽卡、课税……；autoPot = 黄泥冈直接劫（没经过选择事时） */
  settle(who: number, autoPot: boolean) {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    s.phase = 'done';
    switch (t.kind) {
      case 'town':
      case 'camp':
      case 'inn': {
        const o = s.owner[i];
        if (t.kind === 'camp' && o !== who && p.rep.lulin <= -REP_TOP) {
          this.log(`${p.name}是绿林的仇家，${t.name}的喽啰一拥而上，抢走 ${this.inf(LULIN_FOE_ROB)} 两。`, who);
          this.charge(who, this.inf(LULIN_FOE_ROB), o);
          if (p.out) break;
        }
        // 满江红：正在打仗的地不能买、不能盖（负责人 2026-12-12）
        const atWar = this.warIn(i) !== null;
        if (o === null && atWar) this.log(`${t.name}正在打仗，兵荒马乱，没人敢买卖。`, who);
        else if (o === null) {
          if (p.cash >= this.priceFor(i, who)) s.phase = 'buy';
          else this.log(`${p.name}来到${t.name}，可惜银子不够 ${this.priceFor(i, who)} 两，买不下。`, who);
        } else if (o !== who) {
          if (this.raided === i) this.raided = -1;
          else if (atWar) this.log(`${t.name}正在打仗，${s.players[o].name}收不上过路银。`, who);
          else this.payRent(who, i);
        }
        else {
          // 商帮 +2 以上：停在自己的酒店，过往客商住店（负责人 2026-12-05）
          // 停在自家山寨、酒店：照应兄弟、招呼客商，对应势力 +1（负责人 2026-12-05）
          if (t.kind === 'camp') this.repFx(who, 'lulin', 1);
          if (t.kind === 'inn') this.repFx(who, 'shang', 1);
          if (t.kind === 'inn' && this.shangAt(who) >= 2) {
            this.log(`商帮的客商都住进${p.name}的${t.name}，进账 ${this.inf(SHANG_INN_BONUS)} 两。`, who);
            this.cash(who, this.inf(SHANG_INN_BONUS));
          }
          // 负责人 2026-12-07：自家州县盖满了，停上去佃户交租
          const own = this.ownRent(i);
          if (own) {
            this.log(`${p.name}回到自家的${t.name}，佃户、店家交上租子 ${own} 两。`, who);
            this.cash(who, own);
          }
          if (this.canBuild(i) && atWar) this.log(`${t.name}正在打仗，${p.name}盖不了楼。`, who);
          else if (this.canBuild(i)) s.phase = 'buy';
        }
        break;
      }
      case 'start':
        // 负责人 2026-12-15：自己掷骰正好停在梁山泊，跟众头领叙旧，绿林 +1（事件挪过来的不算）
        if (autoPot) break;
        this.log(`${p.name}正好停在梁山泊，跟众头领叙了一回旧。`, who);
        this.repFx(who, 'lulin', 1);
        break;
      case 'card':
        this.drawCard(who, t.deck!);
        break;
      case 'tax':
        if (this.taxDone === i) {
          this.taxDone = -1;
          break;
        }
        if (p.rep.gov >= 2) {
          this.log(`官府上下都认得${p.name}，课税免了。`, who);
          break;
        }
        this.log(`${p.name}被官府课税 ${this.taxOf(i, who)} 两${this.isFest('qiushui') ? '（秋税翻倍）' : ''}${p.rep.gov <= -REP_TOP ? '（画影图形的要犯，加倍）' : ''}。`, who);
        this.charge(who, this.taxOf(i, who), null);
        break;
      case 'pot':
        if (!autoPot) {
          if (!s.pot) this.log(`${p.name}在黄泥冈歇脚，这回没有生辰纲可劫。`, who);
        } else if (s.pot) this.grabPot(who);
        else this.log(`${p.name}在黄泥冈歇脚，这回没有生辰纲可劫。`, who);
        break;
      case 'gojail':
        if (this.atoned === i) {
          this.atoned = -1;
          break;
        }
        this.chargeAt(who);
        if (p.jail) s.again = false;
        break;
      default:
        break;
    }
    if (s.winner !== null) s.phase = 'over';
  }

  /** 停在无主地产上买或不买；停在自己的州县上盖或不盖 */
  buy(yes: boolean, black = false): boolean {
    const s = this.s, p = this.cur, i = p.pos, t = BOARD[i];
    if (s.phase !== 'buy') return false;
    if (s.owner[i] === s.turn) {
      // 停一次盖一级；柴进能连盖两级（负责人 2026-12-06；12-05 曾经人人两级）
      if (yes && this.build(i, black) && ++this.builtHere < (p.hero === 'chaijin' && t.kind === 'town' ? CHAIJIN_BUILD_PER_STOP : BUILD_PER_STOP) && this.canBuild(i)) return true;
      this.builtHere = 0;
      s.phase = 'done';
      return true;
    }
    const price = this.priceFor(i);
    if (yes && p.cash >= price) {
      this.cash(s.turn, -price);
      s.owner[i] = s.turn;
      if (s.merit?.[i] !== undefined) delete s.merit[i];
      // 商埠：头一回在商埠置产才算入行，商帮 +1（只算一次，免得商帮涨得太容易）
      const join = SHANG_PORTS.includes(t.name) && !SHANG_PORTS.some((n) => n !== t.name && s.owner[BOARD.findIndex((b) => b.name === n)] === s.turn);
      this.log(`${p.name}花 ${price} 两买下${t.name}${join ? '，在商埠入了行' : ''}。`);
      if (join) this.repFx(s.turn, 'shang', 1);
      // 买下山寨算入伙（绿林 +1），买下酒店算入行（商帮 +1）（负责人 2026-12-05）
      if (t.kind === 'camp') this.repFx(s.turn, 'lulin', 1);
      if (t.kind === 'inn') this.repFx(s.turn, 'shang', 1);
    } else this.log(`${p.name}没买${t.name}。`);
    s.phase = 'done';
    return true;
  }

  /** 这一步做完：对子就再掷，否则轮到下一家 */
  next(): boolean {
    const s = this.s;
    if (s.phase !== 'done') return false;
    if (s.winner !== null) {
      s.phase = 'over';
      return true;
    }
    if (s.again && !this.cur.out && !this.cur.jail) {
      s.again = false;
      s.phase = 'start';
      this.log(s.againWhy ? `${this.cur.name}${s.againWhy}，再掷一次。` : `${this.cur.name}掷出对子，再掷一次。`);
      s.againWhy = undefined;
      return true;
    }
    return this.finishTurn();
  }

  finishTurn(): boolean {
    const s = this.s;
    s.again = false;
    this.cur.doubles = 0;
    // 押运误了期限
    const c = this.cur.convoy;
    if (c && !this.cur.out && --c.left <= 0) {
      const m = MISSIONS[c.m];
      this.cur.convoy = null;
      const cr = convoyRep(s, m);
      this.event(s.turn, '误了期限', `${this.cur.name}没能按期把${this.mName(m)}送到${m.to}，罚银 ${this.inf(MISSION_FINE)} 两，${cr === 'jin' ? '金国' : '官府'} -1。`);
      this.repFx(s.turn, cr, -1);
      this.charge(s.turn, this.inf(MISSION_FINE), null);
      if (s.winner !== null) {
        s.phase = 'over';
        return true;
      }
    }
    for (let k = 0; k < s.players.length; k++) {
      s.turn = (s.turn + 1) % s.players.length;
      if (s.turn === 0) {
        s.round++;
        if (s.round > lastRound(s)) return this.endByWorth();
        // 负责人 2026-12-13：满江红里物价照样每两年按身家重算（原来靖康以后冻住）
        if (s.round > 1 && (s.round - 1) % PRICE_YEARS === 0) {
          const old = this.priceK;
          s.price = this.repriceByWorth();
          const d = s.price > old ? '涨了' : s.price < old ? '落了' : '没变';
          this.log(`又过了两年，按各家身家重算物价，${d}：事件、锦囊、押运、悬赏、罚银的银两现在是当初的 ${Math.round(s.price * 100)}%（${Math.round(old * 100)}% → ${Math.round(s.price * 100)}%）。`);
        }
        this.newMonth();
      }
      const p = this.cur;
      if (p.out) continue;
      if (p.skip) {
        p.skip = false;
        this.log(`${p.name}还没醒过来，歇这一回合。`);
        continue;
      }
      break;
    }
    const p = this.cur;
    // 负责人 2026-12-07：林冲一回合出狱照旧，但自动交打点的底价（不乘通缉星数）；不够钱就和别人一样打点或掷对子
    if (p.jail && p.hero === 'linchong' && p.cash < this.inf(BAIL)) {
      this.log(`${p.name}凑不出 ${this.inf(BAIL)} 两常例钱，只好和别人一样等着出牢城营。`);
    } else if (p.jail && p.hero === 'linchong') {
      const fee = this.inf(BAIL);
      p.jail = 0;
      this.log(`${p.name}刺配惯了，管营不为难，交了 ${fee} 两常例钱，直接出了牢城营。`);
      this.charge(s.turn, fee, null);
    } else if (p.jail && this.open('power') && this.rand() < (JAILBREAK_P[p.rep.lulin] ?? 0) * (this.fallWar() ? FALL_JAIL_MUL : 1)) {
      // 绿林 +3 以上：山寨兄弟劫牢，出狱照常掷骰，通缉加一星（负责人 2026-12-05）
      p.jail = 0;
      this.event(s.turn, '劫牢', `${p.name}的山寨兄弟夜里打进牢城营，把他劫了出来。${this.jailSide(s.turn) === 'jin' ? '金兵' : '官府'}又记下一桩罪。`);
      this.repFx(s.turn, this.jailRep(s.turn), -1);
    }
    s.phase = 'start';
    s.dice = [];
    return true;
  }

  /** 盐引彻底退出：手里的盐引作废 */
  saltEnd() {
    const held = this.s.players.filter((p) => !p.out && p.yin).map((p) => `${p.name} ${p.yin} 张`);
    this.event(this.s.turn, `${this.date} · 盐引作废`, `兵荒马乱，盐场、榷货务都散了，盐引成了废纸，再也买不到、兑不出。${held.length ? `作废的：${held.join('、')}。` : ''}`);
    for (const p of this.s.players) p.yin = 0;
  }

  /** 满江红沦陷战期间（靖康以后、还没到拉锯战） */
  fallWar(): boolean {
    return inJk(this.s) && !inStale(this.s);
  }

  /** 新的一个月：盐引行价涨落，报节令，年关收租 */
  newMonth() {
    const s = this.s;
    const drift = Math.round((this.rand() - 0.5) * 40) + Math.round((SALT_START - s.salt) * 0.15);
    s.salt = Math.max(SALT_MIN, Math.min(SALT_MAX, s.salt + drift));
    // 分批开放：到了那个月弹一张「新玩法」卡
    for (const u of UNLOCK_NOTES) if (u.round === s.round) this.event(s.turn, `${this.date} · 新玩法`, u.text);
    if (s.jk && s.round === JK_START) this.jkIntro();
    if (s.jk && s.round === JK_START + SALT_FADE) this.saltEnd();
    if (inJk(s)) this.warMonth();
    if (s.round > 12 && (s.round - 1) % 12 === 0) this.suixiu();
    const f = this.festival;
    if (!f) return;
    this.event(s.turn, `${this.date} · ${f.name}`, `${f.text}本月：${f.rule}。`);
    if (f.id === 'nianguan') {
      s.players.forEach((p, k) => {
        // 靖康以后金区的地年租减半（§15.43）
        const per = this.inf(p.rep.shang >= REP_TOP ? 40 : p.rep.shang >= 2 ? 30 : 20);
        const n = p.out ? 0 : s.owner.reduce<number>((a, o, i) => a + (o === k ? (zoneOf(s, i) === 'jin' ? Math.round(per / 2) : per) : 0), 0);
        if (n) {
          this.cash(k, n);
          this.log(`${p.name}收来年租 ${n} 两。`, k);
        }
      });
    }
    if (f.id === 'yanli' && this.open('salt')) {
      const each = Math.round(this.saltPrice * YIN_DIVIDEND);
      s.players.forEach((p, k) => {
        if (p.out || !p.yin) return;
        this.cash(k, each * p.yin);
        this.log(`${p.name}手里 ${p.yin} 张盐引，每张分得 ${each} 两，共 ${each * p.yin} 两。`, k);
      });
    }
  }

  checkWinner() {
    const alive = this.s.players.map((_, k) => k).filter((k) => !this.s.players[k].out);
    if (alive.length === 1) {
      this.s.winner = alive[0];
      this.s.phase = 'over';
      this.log(`江湖上只剩${this.s.players[alive[0]].name}一家，大获全胜！`, alive[0]);
    }
  }

  endByWorth(): boolean {
    const s = this.s;
    const alive = s.players.map((_, k) => k).filter((k) => !s.players[k].out);
    const best = alive.sort((a, b) => this.worth(b) - this.worth(a))[0];
    s.winner = best;
    s.phase = 'over';
    if (s.jk) {
      s.round = JK_END;
      this.event(best, '绍兴四年', '绍兴四年，岳飞收复襄阳六郡，宋金隔着淮河对峙，江湖上的好汉也各自散了。');
      this.log(`${s.players[best].name}身家 ${this.worth(best)} 两，乱世里富甲一方！`, best);
    } else if (s.rounds) {
      s.round = s.rounds;
      this.log(`${s.rounds} 轮打满，${s.players[best].name}身家 ${this.worth(best)} 两，富甲江湖！`, best);
    } else {
      s.round = JINGKANG_ROUND;
      this.event(best, '靖康之变', '靖康二年，金兵攻破东京，掳走徽、钦二帝，江湖从此散了。');
      this.log(`${s.players[best].name}身家 ${this.worth(best)} 两，富甲江湖！`, best);
    }
    return true;
  }

  /** 停下第 3 步：端午停在水边看龙舟 */
  duanwuStep(who: number): StepResult {
    const t = BOARD[this.s.players[who].pos];
    if (this.isFest('duanwu') && WATER_TILES.has(t.name)) {
      this.log(`端午在${t.name}看龙舟争标，押中了头标，得 ${this.inf(100)} 两。`, who);
      this.cash(who, this.inf(100));
    }
    return 'go';
  }
}

// 按玩法拆出去的方法装回 Fuweng 上
type Mixins = typeof lawMethods & typeof convoyMethods & typeof saltMethods & typeof factionMethods & typeof fightMethods & typeof skillMethods & typeof estateMethods & typeof fxMethods & typeof aiMethods & typeof innMethods & typeof frontMethods & typeof helpMethods & typeof repMethods;
export interface Fuweng extends Mixins {}
Object.assign(Fuweng.prototype, lawMethods, convoyMethods, saltMethods, factionMethods, fightMethods, skillMethods, estateMethods, fxMethods, aiMethods, innMethods, frontMethods, helpMethods, repMethods);

