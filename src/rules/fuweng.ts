// 水浒大富翁【新：负责人 2026-12-03 要求】：掷骰绕一圈棋盘、买州县和山寨收过路银、锦囊与江湖传闻、好汉各有一个本事。
// 纯规则，不依赖界面；界面在 src/game/fuweng.ts。设计见 docs/design/15.42.md。

export type TileKind = 'start' | 'town' | 'camp' | 'inn' | 'card' | 'tax' | 'jail' | 'pot' | 'gojail';
export type Deck = 'jinnang' | 'chuanwen';

export interface Tile {
  kind: TileKind;
  name: string;
  /** 一句话来历，点格子时显示 */
  note: string;
  /** 州县、山寨、酒店的买价 */
  price?: number;
  /** 州县：同组的两处凑齐才能起建筑 */
  group?: number;
  deck?: Deck;
  /** 课税的银子 */
  tax?: number;
}

/** 州县分组的颜色（棋盘上格子顶边的色条） */
export const GROUP_COLORS = ['#8d6e4a', '#5f9f4f', '#3f8fb0', '#b05f9a', '#d08a2e', '#c0453a', '#6a5acd'];
/** 每组建一级要花的银子 */
export const BUILD_COST = [50, 50, 100, 100, 150, 150, 200];
/** 建筑等级的名字（州县） */
export const LEVEL_NAMES = ['', '茶坊', '酒楼', '庄园'];
/** 州县过路银倍数：无建筑（凑齐一组 ×2 另算）、1–3 级 */
const LEVEL_MULT = [1, 5, 15, 40];

const town = (name: string, price: number, group: number, note: string): Tile => ({ kind: 'town', name, price, group, note });
const camp = (name: string, note: string): Tile => ({ kind: 'camp', name, price: 200, note });
const inn = (name: string, note: string): Tile => ({ kind: 'inn', name, price: 150, note });
const card = (deck: Deck): Tile =>
  deck === 'jinnang'
    ? { kind: 'card', deck, name: '锦囊', note: '抽一张锦囊：多是走动、吃官司或意外之财。' }
    : { kind: 'card', deck, name: '江湖传闻', note: '抽一张江湖传闻：银钱往来、江湖恩怨。' };

/** 棋盘：28 格绕一圈（8 × 8 的外圈），从梁山泊出发顺时针走 */
export const BOARD: Tile[] = [
  { kind: 'start', name: '梁山泊', note: '起点。每次经过或停下领 150 两（宋江 300 两）。' },
  town('石碣村', 60, 0, '阮氏三雄打鱼的地方。'),
  card('chuanwen'),
  town('东溪村', 60, 0, '晁盖做保正的村子。'),
  camp('少华山', '史进、朱武落草的山寨。'),
  town('阳谷县', 100, 1, '武松做都头的县城。'),
  town('景阳冈', 120, 1, '武松打虎的山冈。'),
  { kind: 'jail', name: '牢城营', note: '路过只是探监。被发配到这里的要坐牢：打点差拨 50 两，或掷出对子出狱，三回合后必须交银子出来。' },
  town('孟州', 140, 2, '武松醉打蒋门神、血溅鸳鸯楼的地方。'),
  inn('十字坡酒店', '孙二娘、张青开的酒店。过路银 = 骰点 × 5（两家都有 × 12）。'),
  town('快活林', 160, 2, '施恩的酒肉买卖。'),
  camp('二龙山', '鲁智深、杨志、武松占的山寨。'),
  card('jinnang'),
  town('清风寨', 180, 3, '花荣做知寨的寨子。'),
  { kind: 'pot', name: '黄泥冈', note: '智取生辰纲。罚银和课税都堆在这里，谁停下谁劫走。' },
  town('青州', 200, 3, '慕容知府的州城。'),
  card('chuanwen'),
  town('江州', 220, 4, '宋江刺配的地方，戴宗做院长。'),
  inn('浔阳楼', '宋江题反诗的酒楼。过路银 = 骰点 × 5（两家都有 × 12）。'),
  camp('桃花山', '李忠、周通的山寨。'),
  town('无为军', 240, 4, '黄文炳的老家。'),
  { kind: 'gojail', name: '吃官司', note: '停在这里就被拿下，发配牢城营，不经过梁山泊。' },
  town('沧州', 260, 5, '林冲刺配、柴进庄院所在。'),
  town('高唐州', 280, 5, '高廉的州城。'),
  card('jinnang'),
  town('大名府', 320, 6, '卢俊义的家乡，北京大名府。'),
  { kind: 'tax', name: '官府课税', tax: 150, note: '交 150 两课税（银子堆到黄泥冈）。' },
  town('东京', 400, 6, '天子脚下，高太尉的地盘。'),
];
export const JAIL = BOARD.findIndex((t) => t.kind === 'jail');
const N = BOARD.length;

// ---------------------------------------------------------------- 好汉

export type HeroId = 'songjiang' | 'wuyong' | 'linchong' | 'luzhishen' | 'chaijin' | 'wusong' | 'daizong' | 'shiqian';

export interface HeroDef {
  id: HeroId;
  name: string;
  nick: string;
  /** 本事的名字和说明 */
  skill: string;
  text: string;
  /** 头像：原版职业号，或扩展包 mainline 的头像文件 */
  face: number | string;
}

export const HEROES: HeroDef[] = [
  { id: 'songjiang', name: '宋江', nick: '及时雨', skill: '仗义疏财', text: '经过或停在梁山泊领 300 两（别人 150 两）。', face: 6 },
  { id: 'wuyong', name: '吴用', nick: '智多星', skill: '运筹帷幄', text: '每局可重掷骰子 3 次（掷完、走之前用）。', face: 10 },
  { id: 'linchong', name: '林冲', nick: '豹子头', skill: '禁军教头', text: '别人停在他的地上，过路银多收四分之一；发配牢城营后下回合直接出狱。', face: 11 },
  { id: 'luzhishen', name: '鲁智深', nick: '花和尚', skill: '占山为王', text: '自己山寨的过路银翻倍。', face: 16 },
  { id: 'chaijin', name: '柴进', nick: '小旋风', skill: '大官人', text: '开局多带 500 两，买地八折。', face: 26 },
  { id: 'wusong', name: '武松', nick: '行者', skill: '打虎英雄', text: '在阳谷县、景阳冈、孟州、快活林不交过路银。', face: 'faces/wusong.png' },
  { id: 'daizong', name: '戴宗', nick: '神行太保', skill: '神行法', text: '每次可选掷 1、2 或 3 颗骰子（只有掷 2 颗算对子）。', face: 'faces/daizong.png' },
  { id: 'shiqian', name: '时迁', nick: '鼓上蚤', skill: '飞檐走壁', text: '交过路银时有四分之一的机会溜走不交。', face: 'faces/shiqian.png' },
];
const WUSONG_FREE = new Set(['阳谷县', '景阳冈', '孟州', '快活林']);
export const heroOf = (id: HeroId) => HEROES.find((h) => h.id === id)!;

// ---------------------------------------------------------------- 卡

type CardFx =
  | { t: 'gain'; n: number }
  | { t: 'pay'; n: number }
  | { t: 'to'; tile: number }
  | { t: 'back'; n: number }
  | { t: 'jail' }
  | { t: 'pardon' }
  | { t: 'payEach'; n: number }
  | { t: 'collectEach'; n: number }
  | { t: 'repair'; n: number }
  | { t: 'skip' }
  | { t: 'steal'; n: number }
  | { t: 'nearestCamp' };

export interface Card {
  title: string;
  text: string;
  fx: CardFx;
}

const at = (name: string) => BOARD.findIndex((t) => t.name === name);

export const CARDS: Record<Deck, Card[]> = {
  jinnang: [
    { title: '雪夜上梁山', text: '林冲风雪夜投梁山。前往梁山泊，领过路银。', fx: { t: 'to', tile: 0 } },
    { title: '神行千里', text: '戴宗作起神行法，一日八百里。前往江州。', fx: { t: 'to', tile: at('江州') } },
    { title: '浔阳楼题反诗', text: '醉后题了反诗，被黄文炳告发。押入牢城营。', fx: { t: 'jail' } },
    { title: '柴大官人的书信', text: '柴进修书给牢城管营，留着可免一次牢狱。', fx: { t: 'pardon' } },
    { title: '风雪山神庙', text: '草料场起火，连夜往回奔。后退 3 步。', fx: { t: 'back', n: 3 } },
    { title: '清风寨赏灯', text: '元宵节到清风寨看灯。前往清风寨。', fx: { t: 'to', tile: at('清风寨') } },
    { title: '高太尉陷害', text: '误入白虎节堂。罚银 150 两（堆到黄泥冈）。', fx: { t: 'pay', n: 150 } },
    { title: '大闹五台山', text: '醉打山门，要赔修缮钱。每一级建筑付 25 两。', fx: { t: 'repair', n: 25 } },
    { title: '浪里白条', text: '张顺在浔阳江上等你。前往浔阳楼。', fx: { t: 'to', tile: at('浔阳楼') } },
    { title: '七星聚义', text: '晁盖、吴用聚齐好汉。每位好汉送你 50 两。', fx: { t: 'collectEach', n: 50 } },
    { title: '梁山招兵', text: '投奔山寨入伙。前往前方最近的山寨。', fx: { t: 'nearestCamp' } },
    { title: '东京献艺', text: '御街卖艺得了赏钱。前往东京。', fx: { t: 'to', tile: at('东京') } },
  ],
  chuanwen: [
    { title: '景阳冈打虎', text: '阳谷县悬赏捕虎，你也分得赏银 150 两。', fx: { t: 'gain', n: 150 } },
    { title: '杨志卖刀', text: '祖传宝刀卖了个好价钱。得 120 两。', fx: { t: 'gain', n: 120 } },
    { title: '十字坡黑店', text: '吃了孙二娘的蒙汗药，歇一回合。', fx: { t: 'skip' } },
    { title: '时迁盗甲', text: '鼓上蚤顺手牵羊，从最富的好汉那里偷来 100 两。', fx: { t: 'steal', n: 100 } },
    { title: '及时雨', text: '仗义疏财，送每位好汉 50 两。', fx: { t: 'payEach', n: 50 } },
    { title: '倒拔垂杨柳', text: '泼皮们服了，凑钱孝敬 80 两。', fx: { t: 'gain', n: 80 } },
    { title: '阎婆惜讨招文袋', text: '被讹了一笔。付 100 两（堆到黄泥冈）。', fx: { t: 'pay', n: 100 } },
    { title: '梁山分金', text: '山寨大秤分金银。得 200 两。', fx: { t: 'gain', n: 200 } },
    { title: '柴进庄上做客', text: '大官人厚礼相送。得 100 两。', fx: { t: 'gain', n: 100 } },
    { title: '吃了官司', text: '打点衙门花了讼银 50 两（堆到黄泥冈）。', fx: { t: 'pay', n: 50 } },
    { title: '江湖救急', text: '路上救了一位好汉，他送你一张柴大官人的书信。', fx: { t: 'pardon' } },
    { title: '卖枣贩子', text: '把枣子卖完了。得 60 两。', fx: { t: 'gain', n: 60 } },
  ],
};

// ---------------------------------------------------------------- 局面

export interface Player {
  hero: HeroId;
  name: string;
  human: boolean;
  cash: number;
  pos: number;
  /** 0 = 自由；>0 = 在牢城营，已坐了几回合（1 起） */
  jail: number;
  out: boolean;
  /** 吴用剩下的重掷次数 */
  rerolls: number;
  pardons: number;
  skip: boolean;
  /** 本回合掷出对子的次数 */
  doubles: number;
}

export type Beat =
  | { t: 'dice'; who: number; dice: number[] }
  | { t: 'move'; who: number; path: number[] }
  | { t: 'card'; who: number; deck: Deck; card: Card }
  | { t: 'log'; text: string; who?: number }
  | { t: 'cash'; who: number; delta: number };

export type Phase =
  /** 回合开始：能掷骰（坐牢时能打点）、能起建筑 */
  | 'start'
  /** 掷了骰子还没走：吴用可重掷 */
  | 'rolled'
  /** 停在没主的州县、山寨、酒店上，问买不买 */
  | 'buy'
  /** 这一步做完了：对子可再掷，否则结束回合 */
  | 'done'
  | 'over';

export interface GameOptions {
  seats: { hero: HeroId; human: boolean }[];
  /** 打满几轮按身家定胜负；0 = 打到只剩一家 */
  rounds: number;
  seed?: number;
}

export interface GameState {
  players: Player[];
  owner: (number | null)[];
  level: number[];
  turn: number;
  round: number;
  rounds: number;
  pot: number;
  phase: Phase;
  dice: number[];
  /** 再掷一次（对子） */
  again: boolean;
  decks: Record<Deck, number[]>;
  winner: number | null;
  seed: number;
}

const START_CASH = 1500;
const PASS_GO = 150;
const BAIL = 50;

export class Fuweng {
  s: GameState;
  beats: Beat[] = [];

  /** 接着打存下来的一局 */
  static load(state: GameState): Fuweng {
    const g = new Fuweng({ seats: state.players.map((p) => ({ hero: p.hero, human: p.human })), rounds: state.rounds, seed: 1 });
    g.s = structuredClone(state);
    return g;
  }

  constructor(o: GameOptions) {
    const seed = (o.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    this.s = {
      players: o.seats.map((x) => ({
        hero: x.hero,
        name: heroOf(x.hero).name,
        human: x.human,
        cash: START_CASH + (x.hero === 'chaijin' ? 500 : 0),
        pos: 0,
        jail: 0,
        out: false,
        rerolls: x.hero === 'wuyong' ? 3 : 0,
        pardons: 0,
        skip: false,
        doubles: 0,
      })),
      owner: BOARD.map(() => null),
      level: BOARD.map(() => 0),
      turn: 0,
      round: 1,
      rounds: o.rounds,
      pot: 0,
      phase: 'start',
      dice: [],
      again: false,
      decks: { jinnang: [], chuanwen: [] },
      winner: null,
      seed,
    };
    this.s.decks.jinnang = this.shuffle(CARDS.jinnang.length);
    this.s.decks.chuanwen = this.shuffle(CARDS.chuanwen.length);
  }

  // -------------------------------------------------------------- 随机数（mulberry32，局面里存种子，读档可续）
  private rand(): number {
    let t = (this.s.seed = (this.s.seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private die = () => 1 + Math.floor(this.rand() * 6);
  private shuffle(n: number): number[] {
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
  private log(text: string, who = this.s.turn) {
    this.beats.push({ t: 'log', text, who });
  }
  private cash(who: number, delta: number) {
    if (!delta) return;
    this.s.players[who].cash += delta;
    this.beats.push({ t: 'cash', who, delta });
  }

  // -------------------------------------------------------------- 查询

  /** 某组的格子 */
  groupTiles(g: number): number[] {
    return BOARD.flatMap((t, i) => (t.kind === 'town' && t.group === g ? [i] : []));
  }
  /** 一组州县全归一家 */
  ownsGroup(who: number, g: number): boolean {
    return this.groupTiles(g).every((i) => this.s.owner[i] === who);
  }
  countKind(who: number, kind: TileKind): number {
    return BOARD.filter((t, i) => t.kind === kind && this.s.owner[i] === who).length;
  }
  /** 停在 i 要交的过路银（inn 要骰点） */
  rent(i: number, roll = 7): number {
    const o = this.s.owner[i];
    if (o === null) return 0;
    const r = this.baseRent(i, o, roll);
    return this.s.players[o].hero === 'linchong' ? Math.round(r * 1.25) : r;
  }
  private baseRent(i: number, o: number, roll: number): number {
    const t = BOARD[i];
    if (t.kind === 'town') {
      const base = Math.round(t.price! / 6);
      return base * LEVEL_MULT[this.s.level[i]] * (this.ownsGroup(o, t.group!) ? 2 : 1);
    }
    if (t.kind === 'camp') {
      const r = 40 * 2 ** (this.countKind(o, 'camp') - 1);
      return this.s.players[o].hero === 'luzhishen' ? r * 2 : r;
    }
    if (t.kind === 'inn') return roll * (this.countKind(o, 'inn') >= 2 ? 12 : 5);
    return 0;
  }
  /** 身家 = 现银 + 地价 + 建筑花费 */
  worth(who: number): number {
    let w = this.s.players[who].cash;
    BOARD.forEach((t, i) => {
      if (this.s.owner[i] !== who) return;
      w += t.price ?? 0;
      if (t.group !== undefined) w += this.s.level[i] * BUILD_COST[t.group];
    });
    return w;
  }
  /** 停在自己的州县上能不能加盖一级（像大富翁：走到自己的地上才能盖） */
  canBuild(i: number): boolean {
    const t = BOARD[i], s = this.s;
    if (t.kind !== 'town' || s.owner[i] !== s.turn || s.level[i] >= 3) return false;
    return this.cur.cash >= BUILD_COST[t.group!];
  }
  /** 这一家买 i 要花多少（柴进八折） */
  priceFor(i: number, who = this.s.turn): number {
    const p = BOARD[i].price ?? 0;
    return this.s.players[who].hero === 'chaijin' ? Math.round(p * 0.8) : p;
  }
  /** 现在问的是买地还是盖楼 */
  get offer(): 'buy' | 'build' | null {
    if (this.s.phase !== 'buy') return null;
    return this.s.owner[this.cur.pos] === null ? 'buy' : 'build';
  }
  /** 这回合能掷几颗骰子 */
  diceChoices(): number[] {
    return this.cur.hero === 'daizong' && !this.cur.jail ? [1, 2, 3] : [2];
  }

  // -------------------------------------------------------------- 动作

  private build(i: number): boolean {
    if (!this.canBuild(i)) return false;
    const g = BOARD[i].group!;
    this.cash(this.s.turn, -BUILD_COST[g]);
    this.s.level[i]++;
    this.log(`${this.cur.name}在${BOARD[i].name}盖起${LEVEL_NAMES[this.s.level[i]]}（花 ${BUILD_COST[g]} 两）。`);
    return true;
  }

  /** 坐牢时花银子打点出狱（之后照常掷骰） */
  bail(): boolean {
    const p = this.cur;
    if (this.s.phase !== 'start' || !p.jail) return false;
    if (p.pardons) {
      p.pardons--;
      this.log(`${p.name}拿出柴大官人的书信，管营当即放人。`);
    } else {
      if (p.cash < BAIL) return false;
      this.cash(this.s.turn, -BAIL);
      this.s.pot += BAIL;
      this.log(`${p.name}使了 ${BAIL} 两银子打点差拨，出了牢城营。`);
    }
    p.jail = 0;
    return true;
  }

  /** 掷骰；n = 颗数（只有戴宗能选 1 或 3） */
  roll(n = 2): boolean {
    const s = this.s, p = this.cur;
    if (s.phase !== 'start') return false;
    if (!this.diceChoices().includes(n)) n = 2;
    s.dice = Array.from({ length: n }, this.die);
    this.beats.push({ t: 'dice', who: s.turn, dice: s.dice });
    const dbl = n === 2 && s.dice[0] === s.dice[1];
    if (p.jail) {
      if (dbl) {
        p.jail = 0;
        this.log(`${p.name}掷出对子，趁乱出了牢城营。`);
        s.phase = 'rolled';
        return this.go(false);
      }
      if (p.jail >= 3) {
        p.jail = 0;
        this.log(`${p.name}坐满三回合，交了 ${BAIL} 两出狱。`);
        this.charge(s.turn, BAIL, null);
        if (p.out) {
          s.phase = s.winner === null ? 'done' : 'over';
          return true;
        }
        s.phase = 'rolled';
        return this.go(false);
      }
      p.jail++;
      this.log(`${p.name}没掷出对子，在牢城营里又挨一回合。`);
      s.phase = 'done';
      s.again = false;
      return true;
    }
    if (dbl) {
      p.doubles++;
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
    this.advance(s.turn, steps);
    this.land(s.turn);
    return true;
  }

  private advance(who: number, steps: number) {
    const p = this.s.players[who];
    const path: number[] = [];
    const dir = steps < 0 ? -1 : 1;
    for (let k = 0; k < Math.abs(steps); k++) {
      p.pos = (p.pos + dir + N) % N;
      path.push(p.pos);
      if (dir > 0 && p.pos === 0) this.passGo(who);
    }
    this.beats.push({ t: 'move', who, path });
  }
  private moveTo(who: number, tile: number) {
    const p = this.s.players[who];
    this.advance(who, (tile - p.pos + N) % N || N);
  }
  private passGo(who: number) {
    const p = this.s.players[who];
    const n = p.hero === 'songjiang' ? PASS_GO + 150 : PASS_GO;
    this.cash(who, n);
    this.log(`${p.name}回到梁山泊，领 ${n} 两。`, who);
  }
  private sendToJail(who: number) {
    const p = this.s.players[who];
    p.pos = JAIL;
    p.jail = 1;
    p.doubles = 0;
    this.beats.push({ t: 'move', who, path: [JAIL] });
    if (p.pardons) {
      p.pardons--;
      p.jail = 0;
      this.log(`${p.name}亮出柴大官人的书信，管营不敢收押。`, who);
    }
  }

  /** 停下以后的结算 */
  private land(who: number) {
    const s = this.s, p = s.players[who], i = p.pos, t = BOARD[i];
    s.phase = 'done';
    switch (t.kind) {
      case 'town':
      case 'camp':
      case 'inn': {
        const o = s.owner[i];
        if (o === null) {
          if (p.cash >= this.priceFor(i, who)) s.phase = 'buy';
          else this.log(`${p.name}来到${t.name}，可惜银子不够 ${this.priceFor(i, who)} 两，买不下。`, who);
        } else if (o !== who) this.payRent(who, i);
        else if (this.canBuild(i)) s.phase = 'buy';
        break;
      }
      case 'card':
        this.drawCard(who, t.deck!);
        break;
      case 'tax':
        this.log(`${p.name}被官府课税 ${t.tax} 两。`, who);
        this.charge(who, t.tax!, null);
        break;
      case 'pot':
        if (s.pot) {
          this.log(`${p.name}在黄泥冈智取生辰纲，劫得 ${s.pot} 两！`, who);
          this.cash(who, s.pot);
          s.pot = 0;
        } else this.log(`${p.name}在黄泥冈歇脚，这回没有生辰纲可劫。`, who);
        break;
      case 'gojail':
        this.log(`${p.name}吃了官司，发配牢城营。`, who);
        this.sendToJail(who);
        s.again = false;
        break;
      default:
        break;
    }
    if (s.winner !== null) s.phase = 'over';
  }

  private payRent(who: number, i: number) {
    const s = this.s, p = s.players[who], o = s.owner[i]!, t = BOARD[i];
    const owner = s.players[o];
    if (p.hero === 'wusong' && WUSONG_FREE.has(t.name)) {
      this.log(`${p.name}是打虎英雄，${owner.name}的${t.name}不收他的过路银。`, who);
      return;
    }
    const roll = s.dice.reduce((a, b) => a + b, 0);
    const n = this.rent(i, roll);
    if (p.hero === 'shiqian' && this.rand() < 1 / 4) {
      this.log(`${p.name}飞檐走壁，没交${owner.name} ${n} 两过路银就溜了。`, who);
      return;
    }
    this.log(`${p.name}在${owner.name}的${t.name}交过路银 ${n} 两。`, who);
    this.charge(who, n, o);
  }

  /** who 付 n 两给 to（null = 堆到黄泥冈）；不够就变卖，还不够就出局（能凑出多少给多少） */
  private charge(who: number, n: number, to: number | null) {
    this.cash(who, -n);
    const got = n - this.settleDebt(who);
    if (to === null) this.s.pot += got;
    else this.cash(to, got);
  }

  /** 现银为负：先拆建筑（退一半），再典当地产（退一半、地归公），还不够就出局；返回最后还欠多少 */
  private settleDebt(who: number): number {
    const s = this.s, p = s.players[who];
    if (p.cash >= 0) return 0;
    const mine = () => BOARD.map((_, i) => i).filter((i) => s.owner[i] === who);
    // 拆建筑：从最高的楼、最贵的组开始
    while (p.cash < 0) {
      const b = mine().filter((i) => s.level[i] > 0).sort((a, b) => s.level[b] - s.level[a] || BOARD[b].price! - BOARD[a].price!)[0];
      if (b === undefined) break;
      const back = BUILD_COST[BOARD[b].group!] / 2;
      s.level[b]--;
      this.cash(who, back);
      this.log(`${p.name}缺银子，拆了${BOARD[b].name}的一级建筑，换回 ${back} 两。`, who);
    }
    // 典当：从便宜的开始
    while (p.cash < 0) {
      const m = mine().sort((a, b) => BOARD[a].price! - BOARD[b].price!)[0];
      if (m === undefined) break;
      const back = BOARD[m].price! / 2;
      s.owner[m] = null;
      this.cash(who, back);
      this.log(`${p.name}缺银子，把${BOARD[m].name}典当了，换回 ${back} 两。`, who);
    }
    if (p.cash >= 0) return 0;
    const short = -p.cash;
    p.out = true;
    p.cash = 0;
    p.jail = 0;
    this.log(`${p.name}倾家荡产，退出江湖！`, who);
    if (who === s.turn) s.again = false;
    this.checkWinner();
    return short;
  }

  private drawCard(who: number, deck: Deck) {
    const s = this.s, p = s.players[who];
    if (!s.decks[deck].length) s.decks[deck] = this.shuffle(CARDS[deck].length);
    const c = CARDS[deck][s.decks[deck].shift()!];
    this.beats.push({ t: 'card', who, deck, card: c });
    const fx = c.fx;
    const others = s.players.map((_, k) => k).filter((k) => k !== who && !s.players[k].out);
    switch (fx.t) {
      case 'gain':
        this.cash(who, fx.n);
        break;
      case 'pay':
        this.charge(who, fx.n, null);
        break;
      case 'to':
        this.moveTo(who, fx.tile);
        this.land(who);
        break;
      case 'back':
        this.advance(who, -fx.n);
        this.land(who);
        break;
      case 'jail':
        this.sendToJail(who);
        s.again = false;
        break;
      case 'pardon':
        p.pardons++;
        break;
      case 'payEach':
        for (const k of others) {
          if (p.out) break;
          this.charge(who, fx.n, k);
        }
        break;
      case 'collectEach':
        for (const k of others) this.charge(k, fx.n, who);
        break;
      case 'repair': {
        const lv = BOARD.reduce((a, _, i) => a + (s.owner[i] === who ? s.level[i] : 0), 0);
        if (lv) this.charge(who, lv * fx.n, null);
        else this.log(`${p.name}没有建筑，不用赔。`, who);
        break;
      }
      case 'skip':
        p.skip = true;
        s.again = false;
        break;
      case 'steal': {
        const rich = others.sort((a, b) => s.players[b].cash - s.players[a].cash)[0];
        if (rich === undefined) break;
        const n = Math.min(fx.n, s.players[rich].cash);
        this.cash(rich, -n);
        this.cash(who, n);
        this.log(`从${s.players[rich].name}那里偷来 ${n} 两。`, who);
        break;
      }
      case 'nearestCamp': {
        let k = p.pos;
        do k = (k + 1) % N;
        while (BOARD[k].kind !== 'camp');
        this.moveTo(who, k);
        this.land(who);
        break;
      }
    }
  }

  /** 停在无主地产上买或不买；停在自己的州县上盖或不盖 */
  buy(yes: boolean): boolean {
    const s = this.s, p = this.cur, i = p.pos, t = BOARD[i];
    if (s.phase !== 'buy') return false;
    if (s.owner[i] === s.turn) {
      if (yes) this.build(i);
      s.phase = 'done';
      return true;
    }
    const price = this.priceFor(i);
    if (yes && p.cash >= price) {
      this.cash(s.turn, -price);
      s.owner[i] = s.turn;
      this.log(`${p.name}花 ${price} 两买下${t.name}。`);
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
      this.log(`${this.cur.name}掷出对子，再掷一次。`);
      return true;
    }
    return this.finishTurn();
  }

  private finishTurn(): boolean {
    const s = this.s;
    s.again = false;
    this.cur.doubles = 0;
    for (let k = 0; k < s.players.length; k++) {
      s.turn = (s.turn + 1) % s.players.length;
      if (s.turn === 0) {
        s.round++;
        if (s.rounds && s.round > s.rounds) return this.endByWorth();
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
    if (p.jail && p.hero === 'linchong') {
      p.jail = 0;
      this.log(`${p.name}刺配惯了，管营不为难，直接出了牢城营。`);
    }
    s.phase = 'start';
    s.dice = [];
    return true;
  }

  private checkWinner() {
    const alive = this.s.players.map((_, k) => k).filter((k) => !this.s.players[k].out);
    if (alive.length === 1) {
      this.s.winner = alive[0];
      this.s.phase = 'over';
      this.log(`江湖上只剩${this.s.players[alive[0]].name}一家，大获全胜！`, alive[0]);
    }
  }

  private endByWorth(): boolean {
    const s = this.s;
    const alive = s.players.map((_, k) => k).filter((k) => !s.players[k].out);
    const best = alive.sort((a, b) => this.worth(b) - this.worth(a))[0];
    s.winner = best;
    s.round = s.rounds;
    s.phase = 'over';
    this.log(`${s.rounds} 轮打满，${s.players[best].name}身家 ${this.worth(best)} 两，富甲江湖！`, best);
    return true;
  }

  // -------------------------------------------------------------- 电脑

  /** 电脑走一步；返回 false 表示这一步该真人来 */
  aiStep(): boolean {
    const s = this.s, p = this.cur;
    if (p.human || s.phase === 'over') return false;
    switch (s.phase) {
      case 'start': {
        if (p.jail && (p.pardons || (p.cash > 300 && s.round < 12))) this.bail();
        return this.roll(this.aiDice());
      }
      case 'rolled':
        if (p.rerolls > 0 && this.aiBadLanding()) return this.reroll();
        return this.go();
      case 'buy': {
        const t = BOARD[p.pos];
        if (this.offer === 'build') return this.buy(p.cash - BUILD_COST[t.group!] >= 150);
        const reserve = 120 + s.round * 8;
        return this.buy(p.cash - this.priceFor(p.pos) >= reserve || this.completesGroup(s.turn, p.pos));
      }
      case 'done':
        return this.next();
    }
    return false;
  }

  private completesGroup(who: number, i: number): boolean {
    const t = BOARD[i];
    if (t.kind !== 'town') return false;
    return this.groupTiles(t.group!).every((j) => j === i || this.s.owner[j] === who);
  }

  /** 吴用：照现在的骰点会停在别人很贵的地上就重掷 */
  private aiBadLanding(): boolean {
    const s = this.s, p = this.cur;
    const i = (p.pos + s.dice.reduce((a, b) => a + b, 0)) % N;
    const o = s.owner[i];
    return (o !== null && o !== s.turn && this.rent(i) >= 100) || BOARD[i].kind === 'gojail';
  }

  /** 戴宗：按每种颗数的落点期望挑一个 */
  private aiDice(): number {
    const ch = this.diceChoices();
    if (ch.length === 1) return ch[0];
    const p = this.cur;
    let best = 2, bestV = -Infinity;
    for (const n of ch) {
      const dist = sumDist(n);
      let v = 0;
      dist.forEach((pr, sum) => {
        if (pr) v += pr * this.tileValue((p.pos + sum) % N);
      });
      if (v > bestV) (bestV = v), (best = n);
    }
    return best;
  }
  private tileValue(i: number): number {
    const t = BOARD[i], o = this.s.owner[i], me = this.s.turn;
    if (t.kind === 'gojail') return -150;
    if (t.kind === 'tax') return -t.tax!;
    if (t.kind === 'pot') return this.s.pot;
    if (t.kind === 'card') return 20;
    if (t.price) {
      if (o === null) return this.cur.cash > t.price + 150 ? 60 : 0;
      if (o !== me) return -this.rent(i);
    }
    return 0;
  }
}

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
