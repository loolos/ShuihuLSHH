// 水浒大富翁·靖康以后（§15.43，负责人 2026-12-11）：战役和战力条。
// 一处战区 = 一场打几个月的「大比武」：宋、金两边每月按兵力攒战功，好汉停在附近可以出手帮一边；
// 哪个月金兵攒的战功比宋多（金兵占了上风，攻进城里放火），战区里的楼烧塌一级。打完：沦陷战（前期）战区是一条血，金兵按战力条砍完就沦陷，迟早沦陷；
// 沦陷表打完以后是拉锯战，谁战功多谁赢。换归属时按地主的声望结算（献地保产、抚恤、附逆），赢的一方出力最多的立功。
// 好汉怎么出手在 war-help.ts，拿声望换好处在 war-rep.ts。
import { LOYAL_DONATE } from './war-help.ts';
import { BOARD, levelCost } from './board.ts';
import { monthOf } from './calendar.ts';
import type { Fuweng } from './game.ts';
import { FALL_ORDER, inStale, JK_START, lotZone, type Zone, ZONE_NAMES, zoneOf } from './zones.ts';

/** 一场战役：att 打赢了这几块地归 to；left = 还剩几个月；song / jin = 两边攒的战功 */
export interface Front {
  tiles: number[];
  att: 'jin' | 'song';
  to: Zone;
  why: string;
  left: number;
  song: number;
  jin: number;
  /** 这个月两边新攒的（比谁多决定塌不塌楼） */
  mSong: number;
  mJin: number;
  /** 前 48 轮宋领先又拖了几个月 */
  drag: number;
  /** 开战时要打几个月（打到一半开下一场） */
  len?: number;
  /** 各家出的力：座位 → [宋, 金] */
  credit: Record<number, [number, number]>;
  /** 林冲在这场战役里操练过禁军、鲁智深募化过（每场一次） */
  drill?: number[];
  alms?: number[];
}

/** 战力条上下限、开局值（金强） */
export const BAR_MAX = 10, BAR_START = -4;
/** 战力条决定沦陷快慢：每月战役倒数走多少个月（金强 10 时 2 个月，宋强 10 时半个月） */
export function warPace(bar: number): number {
  return bar < 0 ? 1 + -bar / 10 : 1 - bar / 20;
}
/** 战功、月数显示一位小数 */
export const pts = (x: number) => String(Math.round(x * 10) / 10);
/** 拉锯时一场打几个月；每月有几成机会在边境开一场、最多同时几场 */
/** 拉锯战：战力条偏一边到这么多，那边可以连攻两回（负责人 2026-12-13） */
export const STALE_DOUBLE_BAR = 6;
export const STALE_LEN = 6, STALE_OPEN_P = 0.3, STALE_FRONTS = 2;
/** 花声望请兵（引金兵 / 北伐）时，同时最多几场（自己开打的仍是 STALE_FRONTS 场；负责人 2026-12-14） */
export const LURE_FRONTS = 3;
/** 结算：金兵打下来金国到几保住所有权；宋廷到几朝廷抚恤地价几成；乱兵打下来绿林到几保住 */
export const JIN_KEEP = 2, SONG_AID = 2, SONG_AID_PCT = 0.25, LULIN_KEEP = 2;
/** 立功：赢的一方出力最多的得多少赏、半价买这场打出来的废墟 */
export const MERIT_PAY = 150;
/** 沦陷战金大胜：献地保产的地主每保住一块，按地价这么多给金这边的首功送献礼（负责人 2026-12-12） */
export const KEEP_TRIBUTE = 0.25;
/** 战役结算按战功分档（负责人 2026-12-11）：出过力的每点赏多少（乘物价）、算大胜的差距、宋领先时抚恤占地价几成 */
export const WAR_PT_PAY = 30, WAR_PT_PAY_LOW = 20, BIG_WIN = 4, SONG_AID_HOLD_PCT = 0.5;
/** 沦陷战宋领先这么多，金兵占不住，成了无主之地（负责人 2026-12-11：小概率） */
export const FALL_FREE_LEAD = 14;
/** 逃难盘缠：钱数（乘物价）、绿林多少以上减半、留下被劫的机会和比例（负责人 2026-12-13） */
export const REFUGEE_COST = 150, REFUGEE_LULIN = 3, REFUGEE_ROB_P = 0.3, REFUGEE_ROB = 0.2;
/** 满江红过关钱：跨宋金区交的钱（乘物价），进的那边声望多少以上减半（负责人 2026-12-13；12-14 起减半不免） */
export const BORDER_TOLL = 50, BORDER_FREE = 2;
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
/** 满江红里每年几月固定「金兵南下」、每家交身家的几成（负责人 2026-12-23：原来是江湖奇遇里的一张牌，碰上全看运气；改成每年固定刮一次钱） */
export const JIN_RAID_MONTH = 9, JIN_RAID_PCT = 0.15;
/** 搜山检海：宋区盖了楼的地各有几成机会塌一级（地主金国 +2 以上不烧） */
export const SOUSHAN_P = 0.35;

/** 整体局势（负责人 2026-12-12）：全图宋区、金区能买的地相比，少 MAP_GAP 块以上的那边，比武赢了、捐钱、带路、献粮的战功各多 1 点 */
export const MAP_GAP = 5;
/** 靖康以后的大事（照历史月份，§15.43）；bar 推战力条（正数往宋那边） */
export interface JkEvent {
  round: number;
  title: string;
  text: string;
  bar?: number;
  /** 宋区盖了楼的地遭兵火 */
  soushan?: boolean;
  /** 阮氏三雄得赏（水战） */
  ruan?: number;
  /** 身在宋区的各家得赏 */
  songGain?: number;
}
export const JK_EVENTS: JkEvent[] = [
  { round: 99, title: '宗泽留守东京', text: '老将宗泽留守东京，招抚河北义军，连上二十多道奏章请官家回銮。', bar: 2 },
  // 负责人 2026-12-11：建炎年间多几件金势上升的史事
  { round: 104, title: '李纲罢相', text: '主战的李纲只当了七十五天宰相就被罢官，官家听黄潜善、汪伯彦的，一路往南退。', bar: -1 },
  { round: 115, title: '宗泽病逝', text: '宗泽忧愤成疾，临终连呼三声「过河」而死。接替的杜充只会决黄河挡金兵，河北义军散了大半。', bar: -3 },
  { round: 122, title: '维扬之变', text: '金兵奔袭扬州，官家披甲骑马仓皇渡江，扬州城里军民死伤无数，朝廷攒下的粮草军械丢了个干净。', bar: -1 },
  { round: 123, title: '苗刘兵变', text: '杭州的苗傅、刘正彦兵变，逼官家让位，乱了一个多月才平定。', bar: -1 },
  { round: 131, title: '搜山检海', bar: -1, text: '杜充降金，建康失守，金兀术渡江南下，一路追着官家「搜山检海」，江南也遭了兵火：宋区盖了楼的地有的被烧塌一级（跟金人交好的不烧）。', soushan: true },
  { round: 135, title: '黄天荡', text: '韩世忠在黄天荡以八千水军堵住金兀术十万大军四十八天，金兵从此不敢轻易渡江。', bar: 2, ruan: 200 },
  { round: 138, title: '岳飞收复建康', text: '岳飞在牛头山夜袭金营，收复建康，江南的人心稳了些。', bar: 1 },
  { round: 141, title: '富平之败', text: '张浚在富平集合五路大军跟金兵决战，一败涂地，陕西从此丢了大半。', bar: -1 },
  { round: 154, title: '和尚原大捷', text: '吴玠、吴璘兄弟在和尚原大破金兀术，金兵入川的路被堵住了。', bar: 2 },
  { round: 182, title: '仙人关大捷', text: '吴玠在仙人关挡住金兀术十万大军，金兵从此不敢再打四川的主意。', bar: 2 },
  { round: 185, title: '收复襄阳六郡', text: '岳飞北伐，收复襄阳六郡。宋区各家都沾了光，各得赏银。', bar: 2, songGain: 150 },
];

/** 背水一战（负责人 2026-12-14）：拉锯战里宋区或金区能买的地只剩这么多（含）以下，好汉给那一边涨的声望翻倍 */
export const LAST_STAND_LOTS = 3;

export const frontMethods = {
  /** 这一边能买的地还剩几块 */
  sideLots(this: Fuweng, side: 'song' | 'jin'): number {
    let n = 0;
    BOARD.forEach((t, i) => { if (t.price && lotZone(this.s, i) === side) n++; });
    return n;
  },
  /** 背水一战：拉锯战里这一边地快丢光了（只在拉锯战，负责人 2026-12-14） */
  lastStand(this: Fuweng, side: 'song' | 'jin'): boolean {
    return inStale(this.s) && this.sideLots(side) <= LAST_STAND_LOTS;
  },

  /** 第 i 格所在的战役（没有 -1）；不能买的格子跟着前面最近的一块地 */
  frontAt(this: Fuweng, i: number): number {
    const n = BOARD.length;
    let k = i;
    for (let d = 0; d < n && !BOARD[k].price; d++) k = (i - d - 1 + n) % n;
    return (this.s.fronts ?? []).findIndex((f) => f.tiles.includes(k));
  },

  /** 第 i 格在打仗、还剩几个月（不在战区 null） */
  warIn(this: Fuweng, i: number): number | null {
    const f = this.s.fronts?.[this.frontAt(i)];
    return f && BOARD[i].price ? Math.ceil(f.left) : null;
  },

  /** 沦陷时自动变卖拿回多少（地价加剩下的楼钱的一半，不跟物价涨，和欠债变卖一样） */
  warSellValue(this: Fuweng, i: number): number {
    const n = (BOARD[i].price! + levelCost(i) * this.s.level[i]) * WAR_SELL_RATE;
    return Math.round(n / 5) * 5;
  },

  /** 推战力条（正数往宋那边），有上下限 */
  barShift(this: Fuweng, n: number, why: string): void {
    const s = this.s, old = s.bar ?? BAR_START, now = Math.max(-BAR_MAX, Math.min(BAR_MAX, old + n));
    if (now === old) return;
    s.bar = now;
    this.log(`${why}，战力条往${now > old ? '宋' : '金'}那边走了 ${bar2(Math.abs(now - old))}（现在${barText(now)}）。`);
  },

  /** 前 48 轮同时最多几场：金很强（-6 以下）两场，不然一场一场打（负责人：前 48 轮金区慢慢往前推） */
  frontsMax(this: Fuweng): number {
    // 负责人 2026-12-11：同时打两场，头一场打到一半再开第二场
    return 2;
  },

  /** 两边每月的兵力：看战力条 */
  frontBase(this: Fuweng): { song: number; jin: number } {
    const b = this.s.bar ?? BAR_START;
    // 拉锯时两边差不多（负责人 2026-12-11）：两边各 2，战力条只管快慢和谁进攻
    if (inStale(this.s)) return { song: 2, jin: 2 };
    return { song: b >= 4 ? 3 : b >= -2 ? 2 : 1, jin: b <= -4 ? 3 : b <= 2 ? 2 : 1 };
  },

  newFront(this: Fuweng, tiles: number[], att: 'jin' | 'song', to: Zone, why: string): Front {
    const stale = inStale(this.s), b = this.s.bar ?? BAR_START;
    const left = stale ? STALE_LEN : 5 + (b >= 0 ? 1 : 0) + Math.floor(this.rand() * 2);
    return { tiles, att, to, why, left, len: left, song: 0, jin: 0, mSong: 0, mJin: 0, drag: 0, credit: {} };
  },

  /** 开战役：前 48 轮照这局的先后补满；拉锯时偶尔在边境开一场 */
  openFronts(this: Fuweng): void {
    const s = this.s;
    s.fronts ??= [];
    const opened: Front[] = [];
    // 沦陷表上的战役全打完，马上进入拉锯（负责人 2026-12-11：不用等第 145 轮）
    if (!s.stale && s.fallQ && !s.fallQ.length && !s.fronts.length) {
      s.stale = true;
      this.event(s.turn, `${this.date} · 宋金对峙`, '官家在临安站住了脚，金兵也打不动了，宋金隔着淮河对峙。从此两边在边境拉锯：交界处的地两边都会去打，打完谁战功多就归谁。');
    }
    // 前 48 轮：最新开的那场打到一半（剩下的月数不到开战时的一半）才开下一场
    const half = () => { const l = s.fronts!.at(-1); return !l || l.left * 2 <= (l.len ?? 0); };
    while (s.fallQ?.length && s.fronts.length < (inStale(s) ? STALE_FRONTS : this.frontsMax()) && (inStale(s) || half())) {
      const o = FALL_ORDER[s.fallQ.shift()!];
      const tiles = o.names.map((n) => BOARD.findIndex((t) => t.name === n)).filter((i) => i >= 0 && lotZone(s, i) !== o.to && this.frontAt(i) < 0);
      if (!tiles.length) continue;
      const f = this.newFront(tiles, 'jin', o.to, o.why);
      s.fronts.push(f);
      opened.push(f);
    }
    if (inStale(s) && !s.fallQ?.length && s.fronts.length < STALE_FRONTS && this.rand() < STALE_OPEN_P) {
      const f = this.borderFront();
      if (f) { s.fronts.push(f); opened.push(f); }
    }
    for (const f of opened) {
      const names = f.tiles.map((i) => BOARD[i].name).join('、');
      const who = f.att === 'jin' ? (f.to === 'jin' ? '金兵' : '乱兵') : '宋军';
      this.event(s.turn, `${this.date} · ${f.att === 'jin' ? (f.to === 'jin' ? '金兵来攻' : '兵荒马乱') : '宋军北伐'}`, `${who}打${names}，要打 ${f.left} 个月。两边每月按兵力攒战功；好汉捐钱、献粮的战功平分给所有在打的战役，到战区附近真去打、带路的全归这一场，都会推战力条，战力条越偏金，这里沦陷得越快；哪个月金兵这边攒的战功比宋多，就是金兵占了上风，攻进城里放火，战区的楼烧塌一级。${inStale(s) ? '打完谁战功多谁赢' : '剩下的月数就是血，金兵砍完就沦陷'}。保不住的地沦陷时自动贱卖，拿回地价加剩下的楼钱的一半。`);
      if (!inStale(s)) this.refugees(f);
    }
  },

  /** 逃难盘缠（负责人 2026-12-13：满江红要有更多只花钱的事）：沦陷战新开的战役，站在战区或紧挨着的人，花钱逃难，或者留下赌一把被乱兵劫 */
  refugees(this: Fuweng, f: Front): void {
    const s = this.s, n = BOARD.length;
    const near = new Set(f.tiles.flatMap((i) => [i, (i + 1) % n, (i - 1 + n) % n]));
    s.players.forEach((p, k) => {
      if (p.out || p.jail || !near.has(p.pos)) return;
      const cost = this.refugeeCost(k);
      // 逃难钱比留下的期望损失（三成机会劫两成）少就逃
      if (p.cash >= cost && cost <= REFUGEE_ROB_P * REFUGEE_ROB * p.cash) {
        this.event(k, '逃难盘缠', `战火烧到${BOARD[p.pos].name}，${p.name}花了 ${cost} 两盘缠逃难${p.rep.lulin >= REFUGEE_LULIN ? '（绿林弟兄沿路照应，减半）' : ''}，钱没了。`);
        this.charge(k, cost, null, 0);
      } else if (this.rand() < REFUGEE_ROB_P) {
        const lost = Math.round((p.cash * REFUGEE_ROB) / 5) * 5;
        this.event(k, '乱兵劫掠', `战火烧到${BOARD[p.pos].name}，${p.name}没走，撞上乱兵，被抢走 ${lost} 两。`);
        this.charge(k, lost, null, 0);
      } else this.log(`战火烧到${BOARD[p.pos].name}，${p.name}没走，躲过了乱兵。`, k);
    });
  },
  refugeeCost(this: Fuweng, who: number): number {
    const n = this.inf(REFUGEE_COST);
    return this.s.players[who].rep.lulin >= REFUGEE_LULIN ? Math.round(n / 2 / 5) * 5 : n;
  },

  /** 拉锯：在宋和金交界处挑一块地开战役。宋金轮流进攻；战力条偏哪边 STALE_DOUBLE_BAR 以上，那边可以连攻两回（负责人 2026-12-13） */
  borderFront(this: Fuweng): Front | null {
    const s = this.s, n = BOARD.length, b = s.bar ?? BAR_START;
    const strong = b <= -STALE_DOUBLE_BAR ? 'jin' : b >= STALE_DOUBLE_BAR ? 'song' : null;
    const last = s.borderLast;
    const first: 'song' | 'jin' = !last ? (strong ?? (this.rand() < 0.5 ? 'jin' : 'song'))
      : last.att === strong && last.n < 2 ? last.att : last.att === 'jin' ? 'song' : 'jin';
    // 负责人 2026-12-14：一边一块地都没了，轮到它进攻时可以打对方任何一块地
    const none = (z: Zone) => !BOARD.some((t, k) => t.price && lotZone(s, k) === z);
    const near = (i: number, z: Zone) => {
      if (none(z)) return true;
      for (let d = -3; d <= 3; d++) {
        const k = (i + d + n) % n;
        if (d && BOARD[k].price && lotZone(s, k) === z) return true;
      }
      return false;
    };
    // 对方一块地都没了（全被这边占了）：这边进攻时可以打无主区的地（负责人 2026-12-14）
    const candOf = (jinAtt: boolean) => {
      const mine: Zone = jinAtt ? 'jin' : 'song', theirs: Zone = jinAtt ? 'song' : 'jin', tz: Zone = none(theirs) ? 'free' : theirs;
      return BOARD.map((t, i) => ({ t, i })).filter(({ t, i }) => t.price && this.frontAt(i) < 0 && lotZone(s, i) === tz && (tz === 'free' || near(i, mine)));
    };
    // 该攻的那边没地可打，这一回跳过，下一回轮到另一边（负责人 2026-12-14；原来是直接换另一边打）
    const jinAtt = first === 'jin', cand = candOf(jinAtt);
    const att = jinAtt ? 'jin' : 'song';
    s.borderLast = { att, n: last?.att === att ? last.n + 1 : 1 };
    if (!cand.length) return null;
    const { i } = cand[Math.floor(this.rand() * cand.length)];
    return jinAtt ? this.newFront([i], 'jin', 'jin', '金兵越过边境') : this.newFront([i], 'song', 'song', '宋军北伐');
  },

  /** 给一场战役一边加战功（who 出的力记下来） */
  warAdd(this: Fuweng, f: Front, side: 'song' | 'jin', n: number, who?: number): void {
    if (side === 'song') { f.song += n; f.mSong += n; } else { f.jin += n; f.mJin += n; }
    if (who !== undefined) {
      const c = (f.credit[who] ??= [0, 0]);
      const me = side === 'song' ? 0 : 1, other = 1 - me;
      c[me] += n;
      const p = this.s.players[who], was = this.loyal(who);
      const w = (p.warPts ??= [0, 0]);
      w[me] += n;
      if (!was && this.loyal(who)) this.event(who, '精忠报国', `${p.name}一心抗金，累计宋战功 ${pts(w[0])} 点，从没帮过金兵：从此捐钱打${LOYAL_DONATE * 10}折，抗金比武 +1。`);
      // 改帮另一边：这个人原来给那边的战功每加 1 就扣 1，扣到 0 为止（负责人 2026-12-11）
      const back = Math.min(n, c[other]);
      if (back > 0) {
        c[other] -= back;
        if (side === 'song') { f.jin -= back; f.mJin = Math.max(0, f.mJin - back); } else { f.song -= back; f.mSong = Math.max(0, f.mSong - back); }
      }
    }
  },

  /** 每月：两边按兵力攒战功；金多的月份楼塌一级；打完判胜负、结算 */
  frontMonth(this: Fuweng): void {
    const s = this.s, stale = inStale(s), base = this.frontBase();
    const done: Front[] = [];
    for (const f of s.fronts ?? []) {
      this.warAdd(f, 'song', base.song);
      this.warAdd(f, 'jin', base.jin);
      // 负责人 2026-12-11：不再按声望自动「站边」加战功，只看兵力和好汉出手
      if (f.mJin > f.mSong) {
        const razed: string[] = [];
        for (const i of f.tiles) if (s.level[i] > 0) {
          s.level[i]--;
          const o = s.owner[i];
          razed.push(`${o === null ? '' : `${s.players[o].name}的`}${BOARD[i].name}`);
        }
        if (razed.length) this.log(`这个月金兵占了上风（宋 ${pts(f.mSong)} : 金 ${pts(f.mJin)}），攻进城里放了一把火，${razed.join('、')}烧塌一级。`);
      }
      f.mSong = f.mJin = 0;
      // 战力条越偏金，倒数走得越快（负责人 2026-12-11）
      f.left -= warPace(s.bar ?? BAR_START);
      if (f.left > 1e-9) continue;
      const names = f.tiles.map((i) => BOARD[i].name).join('、');
      if (!stale && f.att === 'jin') {
        // 前期血砍完就沦陷，不再看战功拖延（负责人 2026-12-11）
        done.push(f);
        this.settleFront(f, true);
        continue;
      }
      done.push(f);
      const attWins = f.att === 'jin' ? f.jin > f.song : f.song > f.jin;
      this.settleFront(f, attWins);
    }
    if (done.length) s.fronts = s.fronts!.filter((f) => !done.includes(f));
    this.openFronts();
  },

  /** 打下来以后 i 的地主能不能保住所有权（献地保产 / 山寨护着 / 回到宋区） */
  keepsLot(this: Fuweng, f: Front, i: number): boolean {
    const o = this.s.owner[i];
    if (o === null) return false;
    const r = this.s.players[o].rep;
    // 拉锯战两边一样（负责人 2026-12-14）：新主那边声望 +2 以上保住，其余照样贱卖，不再充公
    if (inStale(this.s) && f.to === 'song') return r.gov >= JIN_KEEP;
    return f.to === 'jin' ? r.jin >= JIN_KEEP : f.to === 'free' ? r.lulin >= LULIN_KEEP : r.jin < JIN_KEEP && r.gov >= 0;
  },

  /** 战区两边紧挨着的地（各取最近一块能买的），只算还归宋、不在打仗的 */
  fallNeighbors(this: Fuweng, f: Front): number[] {
    const s = this.s, n = BOARD.length, out: number[] = [];
    const busy = new Set((s.fronts ?? []).filter((x) => x !== f).flatMap((x) => x.tiles));
    // 负责人 2026-12-12：只乱离战区最近的一块（原来两边各一块）；一样近的随机挑
    const cand: { k: number; d: number }[] = [];
    for (const dir of [-1, 1]) {
      const from = dir < 0 ? Math.min(...f.tiles) : Math.max(...f.tiles);
      for (let d = 1; d < n; d++) {
        const k = (((from + dir * d) % n) + n) % n;
        if (f.tiles.includes(k)) continue;
        if (!BOARD[k].price) continue;
        if (lotZone(s, k) === 'song' && !busy.has(k)) cand.push({ k, d });
        break;
      }
    }
    cand.sort((a, b) => a.d - b.d || this.rand() - 0.5);
    if (cand.length) out.push(cand[0].k);
    return out;
  },

  /** 打完结算：攻方赢了换归属，按地主声望保住 / 抚恤 / 充公；赢的一方出力最多的立功 */
  settleFront(this: Fuweng, f: Front, attWins: boolean): void {
    const s = this.s, names = f.tiles.map((i) => BOARD[i].name).join('、');
    const score = `宋 ${pts(f.song)} : 金 ${pts(f.jin)}`;
    const lines: string[] = [];
    // 沦陷战（前期金兵来攻）按战功差分三档：宋领先 / 金领先不到 BIG_WIN / 金大胜（负责人 2026-12-11）
    const d = f.song - f.jin, fall = !inStale(s) && f.att === 'jin';
    // 平手算守方（宋）的（负责人 2026-12-12）
    const tier = !fall ? null : d >= 0 ? 'hold' : d > -BIG_WIN ? 'close' : 'rout';
    const freed = fall && f.to === 'jin' && d >= FALL_FREE_LEAD;
    if (freed) f.to = 'free';
    // 抚恤只在宋这边战功领先（或打平）时给（负责人 2026-12-12）：拉锯战被攻下、沦陷战金领先都没有
    const aidPct = tier === 'hold' ? SONG_AID_HOLD_PCT : 0;
    const ruined: number[] = [], kept: number[] = [];
    if (attWins) {
      for (const i of f.tiles) {
        const o = s.owner[i], p = o === null ? null : s.players[o];
        s.zone = { ...s.zone, [i]: f.to };
        if (o === null || !p) { this.ruinLot(i); ruined.push(i); continue; }
        const keep = this.keepsLot(f, i);
        if (keep && f.to === 'jin') { kept.push(i); lines.push(`${p.name}早跟金人交好（金国 +${JIN_KEEP} 以上），${BOARD[i].name}献地保产，地还是他的`); continue; }
        if (keep && f.to === 'free') { lines.push(`${p.name}有山寨兄弟护着（绿林 +${LULIN_KEEP} 以上），${BOARD[i].name}保住了`); continue; }
        if (keep && inStale(s)) { kept.push(i); lines.push(`${p.name}早跟宋廷交好（宋廷 +${JIN_KEEP} 以上），${BOARD[i].name}回到宋区，地还是他的`); continue; }
        if (keep) { lines.push(`${p.name}的${BOARD[i].name}回到宋区，地还是他的`); continue; }
        // 保不住的自动变卖：拿回地价加剩下的楼钱的一半（负责人 2026-12-11）；附逆的充公不给
        const fuNi = f.to === 'song' && !inStale(s);
        const back = fuNi ? 0 : this.warSellValue(i);
        // 抚恤：虽败犹荣时宋廷 +2 以上的地主另给地价一半；和贱卖合成一笔「朝廷照价收购」（负责人 2026-12-13，钱数不变）
        const aid = (f.to === 'jin' || freed) && aidPct && p.rep.gov >= SONG_AID ? Math.round((BOARD[i].price! * aidPct) / 5) * 5 : 0;
        const lost = this.ruinLot(i);
        ruined.push(i);
        lines.push(lost + (aid ? `，朝廷照价收购，付给${p.name} ${back + aid} 两（宋廷 +${SONG_AID} 以上、守军战功领先：地价全额加楼钱一半）` : back ? `，${p.name}趁早贱卖拿回 ${back} 两` : ''));
        if (back + aid) this.cash(o, back + aid);
        if (fuNi) { lines.push(`${p.name}附逆，地被充公`); this.repFx(o, 'gov', -1); }
      }
    }
    // 沦陷战金兵大胜（领先 BIG_WIN 以上，负责人 2026-12-12；原来金不落后就算）：离战区最近的一块宋区地也乱了，变成无主区（负责人 2026-12-11）；地主照旧，只换归属
    if (fall && attWins && f.to === 'jin' && tier === 'rout') {
      // 负责人 2026-12-13：地主金国 +2 以上，金兵不伤他的地，旁边那块照旧
      const all = this.fallNeighbors(f);
      const spared = all.filter((i) => { const o = s.owner[i]; return o !== null && s.players[o].rep.jin >= JIN_KEEP; });
      const near = all.filter((i) => !spared.includes(i));
      for (const i of near) s.zone = { ...s.zone, [i]: 'free' };
      if (near.length) lines.push(`金兵过处，${near.map((i) => BOARD[i].name).join('、')}也乱了，成了无主之地`);
      for (const i of spared) lines.push(`金兵过处，${BOARD[i].name}的地主${s.players[s.owner[i]!].name}跟金人有交情（金国 +${s.players[s.owner[i]!].rep.jin}），金兵秋毫无犯，那里照旧`);
    }
    const winSide: 'song' | 'jin' = attWins === (f.att === 'jin') ? 'jin' : 'song';
    const loseSide = winSide === 'song' ? 'jin' : 'song';
    const ix = (x: 'song' | 'jin') => (x === 'song' ? 0 : 1);
    const repOf = (x: 'song' | 'jin') => (x === 'song' ? 'gov' : 'jin');
    // 论功：哪一边的出力的好汉领赏、每点多少、首功有没有、推不推战力条
    let side = winSide, per = WAR_PT_PAY, head1 = true, bar = 0, repAll = false, grudge = false;
    if (fall) {
      if (tier === 'hold') { side = 'song'; bar = 0.5; repAll = true; }
      else if (tier === 'close') { side = 'jin'; per = WAR_PT_PAY_LOW; head1 = false; }
      else { side = 'jin'; bar = -0.5; }
    } else {
      grudge = true;
      if (Math.abs(d) >= BIG_WIN) { bar = winSide === 'song' ? 1 : -1; repAll = true; }
    }
    const who = Object.entries(f.credit).map(([k, c]) => ({ k: +k, v: c[ix(side)] })).filter((x) => x.v > 0 && !s.players[x.k].out).sort((a, b) => b.v - a.v);
    const paid: string[] = [];
    for (const { k, v } of who) {
      const n = Math.round(this.inf(per * v) / 5) * 5;
      if (n > 0) { this.cash(k, n); paid.push(`${s.players[k].name} ${n} 两`); }
      if (repAll) this.repFx(k, repOf(side), 1);
    }
    if (paid.length) lines.push(`${side === 'song' ? '朝廷' : '金人'}按战功论赏（每点 ${this.inf(per)} 两${repAll ? `，各人${side === 'song' ? '宋廷' : '金国'} +1` : ''}）：${paid.join('、')}`);
    if (head1 && who.length) {
      const best = who[0].k, n = this.inf(MERIT_PAY), p = s.players[best];
      // 沦陷战金大胜：打下来的废墟直接赏给金这边的首功（负责人 2026-12-11）；别的情况半价买
      const gifts = tier === 'rout' ? ruined.filter((i) => this.mayOwn(best, i)) : [], gift = gifts.length > 0;
      // 半价买废墟只能买归自己这边或无主的（宋首功不能买归金的，金首功不能买归宋的；负责人 2026-12-12）
      const buyable = tier === 'rout' ? [] : ruined.filter((i) => s.zone?.[i] !== (side === 'song' ? 'jin' : 'song') && this.mayOwn(who[0].k, i));
      lines.push(`${p.name}立了首功（${pts(who[0].v)} 点），另赏 ${n} 两${gift ? `，打下来的${gifts.map((i) => BOARD[i].name).join('、')}金人直接赏给了他` : buyable.length ? `，${buyable.map((i) => BOARD[i].name).join('、')}的废墟他可以半价买` : ''}`);
      this.cash(best, n);
      if (!repAll) this.repFx(best, repOf(side), 1);
      for (const i of gifts) s.owner[i] = best;
      for (const i of buyable) s.merit = { ...s.merit, [i]: best };
      // 金大胜时献地保产的地主给首功送献礼（首功本人不送）
      if (tier === 'rout') for (const i of kept) {
        const o = s.owner[i];
        if (o === null || o === best) continue;
        const t = Math.round(this.inf(BOARD[i].price! * KEEP_TRIBUTE) / 5) * 5;
        lines.push(`${s.players[o].name}献地保产，给首功${p.name}送了 ${t} 两献礼`);
        this.charge(o, t, best);
      }
    }
    // 拉锯：输的一边出力最多的被对方记恨
    if (grudge) {
      const foe = Object.entries(f.credit).map(([k, c]) => ({ k: +k, v: c[ix(loseSide)] })).filter((x) => x.v > 0 && !s.players[x.k].out).sort((a, b) => b.v - a.v)[0];
      if (foe) { lines.push(`${s.players[foe.k].name}给输的一边出力最多，被${winSide === 'song' ? '宋廷' : '金人'}记恨`); this.repFx(foe.k, repOf(winSide), -1); }
    }
    if (bar) this.barShift(bar, fall ? (tier === 'hold' ? `${names}的守军虽败犹荣` : `${names}一触即溃`) : `${names}一场大胜`);
    const title = attWins ? (f.att === 'song' ? '收复失地' : f.to === 'jin' ? '金兵南下' : '兵荒马乱') : f.att === 'jin' ? '守住了' : '北伐受挫';
    const verdict = fall ? (freed ? `守军死战，领先 ${pts(d)} 点，金兵也占不住，成了无主之地` : tier === 'hold' ? '守军战功领先，虽败犹荣' : tier === 'close' ? '守军尽力了' : '一触即溃') : Math.abs(d) >= BIG_WIN ? '大胜' : '险胜';
    const head = attWins ? `${f.att === 'jin' ? f.why : '宋军打了回来'}（${score}，${verdict}）：${names}归${ZONE_NAMES[f.to]}。打过仗没人保的地方成了废墟。` : `${names}${f.att === 'jin' ? '的守军撑住了，金兵退兵' : '的金兵守住了，宋军退兵'}（${score}，${verdict}）。`;
    this.event(s.turn, `${this.date} · ${title}`, head + (lines.filter(Boolean).length ? lines.filter(Boolean).join('；') + '。' : ''));
  },

  /** 靖康以后每月：大事、战区、括钱、无主区兵火 */
  warMonth(this: Fuweng): void {
    const s = this.s;
    for (const e of JK_EVENTS) if (e.round === s.round) this.jkEvent(e);
    if (s.round > JK_START) this.frontMonth();
    if ((s.round - 1) % KUOQIAN_EVERY === 0) this.kuoqian();
    if (monthOf(s.round) === JIN_RAID_MONTH) {
      this.event(s.turn, `${this.date} · 金兵南下`, `秋高马肥，金兵铁骑又一次南下，各路勤王都要钱粮：每家交身家的 ${Math.round(JIN_RAID_PCT * 100)}%。`);
      this.applyFx(s.turn, { t: 'levy', pct: JIN_RAID_PCT });
    }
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
    if (e.bar) this.barShift(e.bar, e.title);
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

  /** 全图宋区、金区各有几块能买的地 */
  zoneLots(this: Fuweng): { song: number; jin: number } {
    const out = { song: 0, jin: 0 };
    BOARD.forEach((t, i) => { if (t.price) { const z = lotZone(this.s, i); if (z === 'song' || z === 'jin') out[z]++; } });
    return out;
  },
  mapNote(this: Fuweng): string {
    const n = this.zoneLots(), side = this.mapBehind('song') ? '宋' : this.mapBehind('jin') ? '金' : '';
    return side ? `全图宋区 ${n.song} 块、金区 ${n.jin} 块，${side}这边地少，出手战功多 1 点。` : '';
  },
  /** 这一边全图的地比对方少 MAP_GAP 块以上：出手战功 +1 */
  mapBehind(this: Fuweng, side: 'song' | 'jin'): number {
    const n = this.zoneLots();
    return (side === 'song' ? n.jin - n.song : n.song - n.jin) >= MAP_GAP ? 1 : 0;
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

/** 战力条的说法 */
/** 战力条最多两位小数（负责人 2026-12-11） */
export const bar2 = (x: number) => String(Math.round(x * 100) / 100);
export function barText(b: number): string {
  const r = Math.round(b * 100) / 100;
  return r > 0 ? `宋强 ${bar2(r)}` : r < 0 ? `金强 ${bar2(-r)}` : '两边相持';
}

/** 一场战役的说法 */
export function frontText(f: Front): string {
  const names = f.tiles.map((k) => BOARD[k].name).join('、');
  return `${f.att === 'song' ? '宋军北伐' : f.to === 'jin' ? '金兵来攻' : '乱兵来攻'}${names}，战功宋 ${pts(f.song)} : 金 ${pts(f.jin)}，还要打大约 ${Math.ceil(f.left)} 个月。`;
}

