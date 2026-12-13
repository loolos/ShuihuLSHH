// 水浒大富翁·靖康以后（§15.43，负责人 2026-12-11）：战役和战力条。
// 一处战区 = 一场打几个月的「大比武」：宋、金两边每月按兵力攒战功，好汉停在附近可以出手帮一边；
// 哪个月金兵攒的战功比宋多（金兵占了上风，攻进城里放火），战区里的楼烧塌一级。打完：沦陷战（前期）战区是一条血，金兵按战力条砍完就沦陷，迟早沦陷；
// 沦陷表打完以后是拉锯战，谁战功多谁赢。换归属时按地主的声望结算（献地保产、抚恤、附逆），赢的一方出力最多的立功。
import { BOARD, levelCost, levelName, MAX_LEVEL } from './board.ts';
import type { Fuweng } from './game.ts';
import { HERO_POWER, type HeroId } from './heroes.ts';
import type { Player, Prompt, PromptRules, StepResult } from './types.ts';
import { FALL_ORDER, inJk, inStale, JK_PHASES, JK_START, lastRound, lotZone, type Zone, ZONE_NAMES, zoneOf } from './zones.ts';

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
/** 前 48 轮宋领先最多再拖几个月 */
export const DRAG_MAX = 3;
/** 好汉每出 1 点战功，战力条往那边走多少（负责人 2026-12-11：好汉做的事都推战力条） */
export const BAR_PER_PT = 0.1;
/** 前期在战区真去打（比武、带路）的每点战功补 / 砍这处多少个月的血 */
export const HP_PER_PT = 0.25;
/** 战力条决定沦陷快慢：每月战役倒数走多少个月（金强 10 时 2 个月，宋强 10 时半个月） */
export function warPace(bar: number): number {
  return bar < 0 ? 1 + -bar / 10 : 1 - bar / 20;
}
/** 战功、月数显示一位小数 */
export const pts = (x: number) => String(Math.round(x * 10) / 10);
/** 拉锯时一场打几个月；每月有几成机会在边境开一场、最多同时几场 */
/** 拉锯战战力条偏宋这么多，助金比武 +1「金兵告急」（负责人 2026-12-13） */
export const JIN_WEAK_BAR = 4;
/** 拉锯战：战力条偏一边到这么多，那边可以连攻两回（负责人 2026-12-13） */
export const STALE_DOUBLE_BAR = 6;
export const STALE_LEN = 6, STALE_OPEN_P = 0.3, STALE_FRONTS = 2;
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
/**
 * 拉锯战里金国声望的用处（负责人 2026-12-11：后面用途要多些）：
 * 掳掠：金国 +1 起，花 1 点，停在别家盖了楼的宋区地上，拆一级楼拿一半的楼钱，这回不交过路银（整个靖康以后都能用）；
 * 封官：金国 +3 起，停在金区的州县花 2 点当 6 个月伪官，别家在金区交的过路银抽一成；
 * 引金兵：金国 +4 起，停在金区花 3 点，引金兵打挨着金区的别家的宋区地，开头给金记 2 点在你名下。
 */
export const JIN_LOOT_COST = 1, JIN_LOOT_PAY = 0.5;
/** 金人帮盖楼（负责人 2026-12-12）：停在金区自家的州县，花这么多金国声望白盖一级 */
export const JIN_BUILD_COST = 1;
/** 掳掠一次算的金战功（平分给在打的战役；负责人 2026-12-12） */
export const JIN_LOOT_PTS = 1;
/** 逃难盘缠：钱数（乘物价）、绿林多少以上减半、留下被劫的机会和比例（负责人 2026-12-13） */
export const REFUGEE_COST = 150, REFUGEE_LULIN = 3, REFUGEE_ROB_P = 0.3, REFUGEE_ROB = 0.2;
/** 满江红过关钱：跨宋金区交的钱（乘物价），进的那边声望多少以上免（负责人 2026-12-13） */
export const BORDER_TOLL = 100, BORDER_FREE = 2;
export const JIN_OFFICIAL_REP = 3, JIN_OFFICIAL_COST = 2, JIN_OFFICIAL_MONTHS = 6, JIN_OFFICIAL_CUT = 0.1;
export const JIN_LURE_REP = 4, JIN_LURE_COST = 3, JIN_LURE_PTS = 2;
/** 请宋军北伐的门槛（负责人 2026-12-12 从 +4 降到 +3） */
export const SONG_LURE_REP = 3;
/** 阮氏凿船劫粮（负责人 2026-12-12）：停在水边、有战役在打时，不花钱抢金营粮船 SINK_PAY 两，宋战功 +1；金国 +2 以上的不干（试过另扣金国 1 点：阮氏常在金区的水边被金兵拿，反倒更弱） */
export const SINK_PAY = 100;
/** 精忠报国（负责人 2026-12-12：铁杆帮宋的拿到战功时给些好处）：整局没帮过金、累计宋战功 LOYAL_PTS 以上，
 *  捐钱打 LOYAL_DONATE 折，比武 +1 */
export const LOYAL_PTS = 4, LOYAL_DONATE = 0.7;
/** 别家停在废墟上碰上坏事的机会；溃兵抢走多少（地主分一半）、瓦砾里开路钱（归地主）（负责人 2026-12-11） */
export const RUIN_EVENT_P = 0.35, RUIN_ROB = 60, RUIN_TOLL = 40;
/** 停在战区或前后几格以内能出手 */
export const FRONT_NEAR = 2;
/** 帮宋好汉的实利（负责人 2026-12-12）：花荣城头放箭能打几格外的战役、斩金将另赏多少；林冲操练禁军的战功、饷银；宋江呼保义分给同场帮宋的人每人多少 */
export const ARROW_WAR_RANGE = 5, ARROW_WAR_PAY = 150, DRILL_PTS = 2, DRILL_PAY = 150;
/** 宋江呼保义：每次一笔宋廷赏银，宋江和同场帮过宋的别家平分（负责人 2026-12-13：原来别家每人固定 30、宋江没有） */
export const SONGJIANG_POT = 120;
/** 宋江捐钱由富户摊派的份额（负责人 2026-12-13 从一半改三成） */
export const SJ_SHARE = 0.3;
/** 柴进「柴大官人」（负责人 2026-12-13）：帮哪边都行，捐钱、献粮打折 */
export const CHAIJIN_WAR = 0.6;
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

/** 出手（银两跟着物价）：捐钱宋 +1；比武赢了宋 +2、得赏，输了金 +1、丢钱；带路金 +2、得赏；献粮金 +1 */
/** 军需所（满江红）：路过或停在这几座城时，宋军军需所（还在宋区时）可以捐钱抗金，金营粮台（已归金时）可以献粮（负责人 2026-12-12） */
export const SONG_DEPOTS = ['大名府', '东京', '江州'], JIN_DEPOTS = ['蓟州', '沧州'];
export const WAR_DEPOTS = [...SONG_DEPOTS, ...JIN_DEPOTS];
export const WAR_DONATE = 250, WAR_GUIDE = 60, WAR_GRAIN = 80;
/** 追赶（负责人 2026-12-12：哪边战功低有额外优势）：这一场落后 CATCH_GAP 点以上的那边，
 *  捐钱、献粮打折（catchPrice），比武 +1「前线告急」，带路金战功多 1 点 */
export const CATCH_GAP = 2, CATCH_PRICE = 0.5;
/** 负责人 2026-12-13：落后 CATCH_GAP 点以上只打 CATCH_PRICE_LOW 八折，落后 CATCH_DEEP 点以上才半价 */
export const CATCH_PRICE_LOW = 0.8, CATCH_DEEP = 6;
/** 捐钱 / 献粮这一场落后的折扣，1 是不打折 */
export function catchPrice(f: Front, side: 'song' | 'jin'): number {
  const d = behind(f, side);
  return d >= CATCH_DEEP ? CATCH_PRICE : d >= CATCH_GAP ? CATCH_PRICE_LOW : 1;
}
/** 这一场里 side 落后对方几点 */
export function behind(f: Front, side: 'song' | 'jin'): number {
  return side === 'song' ? f.jin - f.song : f.song - f.jin;
}
export function catchUp(f: Front, side: 'song' | 'jin'): boolean {
  return behind(f, side) >= CATCH_GAP;
}
/** 整体局势（负责人 2026-12-12）：全图宋区、金区能买的地相比，少 MAP_GAP 块以上的那边，比武赢了、捐钱、带路、献粮的战功各多 1 点 */
export const MAP_GAP = 3;
/** 停在正在打仗的格子上金宋都不帮，强征军费：身家的 2%（负责人 2026-12-12） */
export const WAR_TAX_PCT = 0.02;
/**
 * 好汉的心向（负责人 2026-12-11：选边除了利益还看性格）：正数向宋，负数投机。电脑估值时帮宋的选项每点 +WAR_HEART_PT、帮金的每点 -WAR_HEART_PT。
 * 推测（照小说性格定）：宋江一心招安报国，只能帮宋（真人也一样，没有带路、献粮）；武松、林冲、鲁智深、李逵、花荣恨金兵；阮氏三雄、戴宗偏宋；
 * 吴用、柴进（后周柴家子孙）看利害；时迁只认钱。
 */
export const WAR_HEART: Partial<Record<HeroId, number>> = {
  songjiang: 3, wusong: 1, linchong: 1, luzhishen: 1, likui: 1, huarong: 1, ruan: 0, daizong: 0, wuyong: 0, chaijin: 0, shiqian: -1,
};
export const WAR_HEART_PT = 60;
/**
 * 招抚无主地（负责人 2026-12-12）：停在无主区的州县、酒店、山寨（正在打仗的不行），花 ZHAOFU_COST 点宋廷 / 金国，
 * 这块地归宋 / 归金；地是别家的，还可以顺手强买下来：地价 × ZHAOFU_BUY_RATE + 楼钱 + ZHAOFU_BUY_RENTS 次过路银（比商帮强买略低）。
 */
export const ZHAOFU_COST = 4, ZHAOFU_BUY_RATE = 1.3, ZHAOFU_BUY_RENTS = 2;
/** 宋江「招安」（负责人 2026-12-12）：招抚可以改花绿林声望，只要这么多点，地一定归宋 */
export const SONGJIANG_ZHAOFU = 2;
/**
 * 看局势（负责人 2026-12-12：不要都帮宋，更多人看情况站边）：电脑估值时战力条每偏一点，向强的那边 +WAR_TREND_PT；
 * 人在金区帮金、在宋区帮宋各 +WAR_ZONE_PT（就近靠拢）。
 */
export const WAR_TREND_PT = 8, WAR_ZONE_PT = 25;
/** 鲁智深募化：同一家几个月内只化一次 */
export const ALMS_GAP = 12;
/** 心向宋到几点起，拿金国 +2 以上的人「锄奸」+1（负责人 2026-12-12；同日心向调淡后门槛从 2 改 1，名单不变） */
export const TRAITOR_HEART = 1;
/** 只能帮宋的好汉 */
export const SONG_ONLY: HeroId[] = ['songjiang'];

/** 抗金比武：金兵兵力（第一、二、三段；负责人 2026-12-13：第 120 轮以前 +2，以后 +1） */
export const JIN_ARMY = [0, 2, 1, 1];
export const WAR_FIGHT_WIN = 60, WAR_FIGHT_LOSS = 150;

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

export const warMethods = {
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
    const near = (i: number, z: Zone) => {
      for (let d = -3; d <= 3; d++) {
        const k = (i + d + n) % n;
        if (d && BOARD[k].price && lotZone(s, k) === z) return true;
      }
      return false;
    };
    const candOf = (jinAtt: boolean) => BOARD.map((t, i) => ({ t, i })).filter(({ t, i }) => t.price && this.frontAt(i) < 0
      && (jinAtt ? lotZone(s, i) === 'song' && near(i, 'jin') : lotZone(s, i) === 'jin' && near(i, 'song')));
    // 该攻的那边没地可打就换另一边
    let jinAtt = first === 'jin', cand = candOf(jinAtt);
    if (!cand.length) { jinAtt = !jinAtt; cand = candOf(jinAtt); }
    if (!cand.length) return null;
    const att = jinAtt ? 'jin' : 'song';
    s.borderLast = { att, n: last?.att === att ? last.n + 1 : 1 };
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

  /** 精忠报国：整局没帮过金、累计宋战功够了 */
  loyal(this: Fuweng, who: number): boolean {
    const p = this.s.players[who], w = p.warPts;
    return !!w && !p.jinAid && w[1] === 0 && w[0] >= LOYAL_PTS;
  },

  /** 劫纲里帮了金（劫宋纲、押金纲、帮护金纲）：记下，从此不能精忠报国 */
  markJinAid(this: Fuweng, who: number, what: string): void {
    const p = this.s.players[who];
    if (p.jinAid || !inJk(this.s)) return;
    const was = this.loyal(who);
    p.jinAid = true;
    if (was) this.event(who, '晚节不保', `${p.name}${what}，帮了金人，从此算不得精忠报国。`);
  },

  /** 好汉出的力：推战力条；捐钱、献粮（at 不给）平分给所有在打的战役，真去打的（at）全归那一场（负责人 2026-12-11） */
  heroWar(this: Fuweng, side: 'song' | 'jin', n: number, who: number, at?: Front): string {
    const s = this.s, fs = at ? [at] : s.fronts ?? [];
    for (const f of fs) {
      this.warAdd(f, side, n / fs.length, who);
      // 前期真去打的：每点战功补 / 砍这处的血 HP_PER_PT 个月，补不过开战时的血（负责人 2026-12-11：战区像一条血槽）
      if (at && !inStale(s) && f.att === 'jin') f.left = Math.max(0, Math.min(f.len ?? f.left, f.left + (side === 'song' ? 1 : -1) * n * HP_PER_PT));
    }
    if (side === 'song' && n > 0 && s.players[who]?.hero === 'songjiang') this.huBaoyi(who, fs);
    const where = at ? '' : fs.length > 1 ? `，平分给 ${fs.length} 场战役各 ${pts(n / fs.length)}` : '';
    // 沦陷战里宋的战功不推战力条，只有金的推（负责人 2026-12-13）
    if (side === 'song' && !inStale(s)) return `宋战功 +${n}${where}`;
    const old = s.bar ?? BAR_START;
    s.bar = Math.max(-BAR_MAX, Math.min(BAR_MAX, old + (side === 'song' ? 1 : -1) * n * BAR_PER_PT));
    return `${side === 'song' ? '宋' : '金'}战功 +${n}${where}，战力条往${side === 'song' ? '宋' : '金'}那边走了 ${pts(Math.abs(s.bar - old))}（${barText(s.bar)}）`;
  },

  /** 宋江呼保义（负责人 2026-12-12、12-13）：宋江帮宋得战功时，一笔宋廷赏银 SONGJIANG_POT 由宋江（两份）和同场帮过宋的别家（各一份）分，宋江宋廷 +1 */
  huBaoyi(this: Fuweng, who: number, fs: Front[]): void {
    const P = this.s.players;
    const got = [...new Set(fs.flatMap((f) => Object.entries(f.credit).filter(([k, c]) => +k !== who && c[0] > 0 && !P[+k].out).map(([k]) => +k)))];
    // 宋江自己拿两份（负责人 2026-12-13）
    const n = Math.round(this.inf(SONGJIANG_POT) / (got.length + 2) / 5) * 5;
    if (got.length) {
      this.event(who, '呼保义', `${P[who].name}在前线振臂一呼，四方好汉都来相投。宋廷赏银 ${this.inf(SONGJIANG_POT)} 两，${P[who].name}和同场帮过宋的${got.map((k) => P[k].name).join('、')}分，${P[who].name}拿两份 ${2 * n} 两，别人每人 ${n} 两；${P[who].name}宋廷 +1。`);
      for (const k of got) this.cash(k, n);
    } else this.log(`${P[who].name}在前线振臂一呼，宋廷赏银 ${2 * n} 两、宋廷 +1（呼保义）。`, who);
    this.cash(who, 2 * n);
    this.repFx(who, 'gov', 1);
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
        if (razed.length) this.log(`这个月金兵占了上风（宋 ${f.mSong} : 金 ${f.mJin}），攻进城里放了一把火，${razed.join('、')}烧塌一级。`);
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
        if (keep) { lines.push(`${p.name}的${BOARD[i].name}回到宋区，地还是他的`); continue; }
        // 保不住的自动变卖：拿回地价加剩下的楼钱的一半（负责人 2026-12-11）；附逆的充公不给
        const back = f.to === 'song' ? 0 : this.warSellValue(i);
        // 抚恤：虽败犹荣时宋廷 +2 以上的地主另给地价一半；和贱卖合成一笔「朝廷照价收购」（负责人 2026-12-13，钱数不变）
        const aid = (f.to === 'jin' || freed) && aidPct && p.rep.gov >= SONG_AID ? Math.round((BOARD[i].price! * aidPct) / 5) * 5 : 0;
        const lost = this.ruinLot(i);
        ruined.push(i);
        lines.push(lost + (aid ? `，朝廷照价收购，付给${p.name} ${back + aid} 两（宋廷 +${SONG_AID} 以上、守军战功领先：地价全额加楼钱一半）` : back ? `，${p.name}趁早贱卖拿回 ${back} 两` : ''));
        if (back + aid) this.cash(o, back + aid);
        if (f.to === 'song') { lines.push(`${p.name}附逆，地被充公`); this.repFx(o, 'gov', -1); }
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
      const gift = tier === 'rout' && ruined.length > 0;
      // 半价买废墟只能买归自己这边或无主的（宋首功不能买归金的，金首功不能买归宋的；负责人 2026-12-12）
      const buyable = gift ? [] : ruined.filter((i) => s.zone?.[i] !== (side === 'song' ? 'jin' : 'song'));
      lines.push(`${p.name}立了首功（${pts(who[0].v)} 点），另赏 ${n} 两${gift ? `，打下来的${ruined.map((i) => BOARD[i].name).join('、')}金人直接赏给了他` : buyable.length ? `，${buyable.map((i) => BOARD[i].name).join('、')}的废墟他可以半价买` : ''}`);
      this.cash(best, n);
      if (!repAll) this.repFx(best, repOf(side), 1);
      if (gift) for (const i of ruined) s.owner[i] = best;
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

  /** 鲁智深募化军粮：最有钱、钱够的别家（没有就是 null；不是鲁智深就是自己） */
  almsFrom(this: Fuweng, who: number, n: number): number | null {
    const P = this.s.players;
    if (P[who].hero !== 'luzhishen') return who;
    // 每场战役只化一次缘（看最吃紧的那场；化过就自己掏钱）
    const t = this.warTarget(who);
    if (t?.f.alms?.includes(who)) return P[who].cash >= n ? who : null;
    // 同一家 ALMS_GAP 个月内只化一次（负责人 2026-12-12）
    const rich = P.map((q, k) => k).filter((k) => k !== who && !P[k].out && P[k].cash >= n && (P[k].almsAt ?? -99) + ALMS_GAP <= this.s.round).sort((a, b) => P[b].cash - P[a].cash)[0];
    return rich ?? (P[who].cash >= n ? who : null);
  },

  /** 宋江替天行道（负责人 2026-12-13）：宋江捐钱抗金，一半由其他好汉里身家前一半的人平摊。返回 [宋江自己出, 摊派的人, 每人出] */
  sjDonate(this: Fuweng, who: number, n: number): [number, number[], number] {
    const P = this.s.players;
    if (P[who].hero !== 'songjiang') return [n, [], 0];
    const others = P.map((q, k) => k).filter((k) => k !== who && !P[k].out).sort((a, b) => this.worth(b) - this.worth(a));
    const top = others.slice(0, Math.ceil(others.length / 2));
    if (!top.length) return [n, [], 0];
    const each = Math.round(n * SJ_SHARE / top.length / 5) * 5;
    return [n - each * top.length, top, each];
  },

  /** 林冲能不能在这场战役操练禁军（每场一次） */
  canDrill(this: Fuweng, who: number, f: Front): boolean {
    return this.s.players[who].hero === 'linchong' && !f.drill?.includes(who);
  },

  /** 停在第 i 格能帮的战役：在战区里，或前后 FRONT_NEAR 格以内（最近的那场） */
  frontNear(this: Fuweng, i: number, range = FRONT_NEAR): Front | null {
    const s = this.s, n = BOARD.length;
    for (let d = 0; d <= range; d++) for (const k of d ? [(i + d) % n, (i - d + n) % n] : [i]) {
      const f = s.fronts?.find((x) => x.tiles.includes(k));
      if (f) return f;
    }
    return null;
  },

  /** 停在这里能帮哪场战役：战区附近什么都能做；不在附近时（负责人 2026-12-11）
   *  宋区的州县能捐钱给宋军最吃紧的那场，金区的格子能献粮给金兵最吃紧的那场 */
  warTarget(this: Fuweng, who: number): { f: Front; remote: 'song' | 'jin' | null; depot?: number; arrow?: boolean } | null {
    const s = this.s, p = s.players[who];
    if (!inJk(s) || p.jail || !s.fronts?.length) return null;
    const f = this.frontNear(p.pos);
    if (f) return { f, remote: null };
    // 花荣城头放箭（负责人 2026-12-12）：战区前后 ARROW_WAR_RANGE 格内也能抗金比武
    const af = p.hero === 'huarong' ? this.frontNear(p.pos, ARROW_WAR_RANGE) : null;
    if (af) return { f: af, remote: null, arrow: true };
    // 远程捐钱 / 献粮只在路过或停在军需所时问（负责人 2026-12-12：原来停在哪块宋区都问，太频繁）
    const dep = who === s.turn ? this.passedDepots : [];
    const worst = (side: 'song' | 'jin') => [...s.fronts!].sort((a, b) =>
      (side === 'song' ? (b.jin - b.song) - (a.jin - a.song) : (b.song - b.jin) - (a.song - a.jin)) || a.left - b.left)[0];
    const sd = dep.find((i) => SONG_DEPOTS.includes(BOARD[i].name) && lotZone(s, i) === 'song');
    if (sd !== undefined) return { f: worst('song'), remote: 'song', depot: sd };
    const jd = dep.find((i) => JIN_DEPOTS.includes(BOARD[i].name) && lotZone(s, i) === 'jin');
    if (jd !== undefined && !SONG_ONLY.includes(p.hero)) return { f: worst('jin'), remote: 'jin', depot: jd };
    return null;
  },

  /** 停在这里能做的出手选项（§15.43） */
  warOptions(this: Fuweng, who: number): { key: string; label: string }[] {
    const s = this.s, p = s.players[who];
    const t = this.warTarget(who);
    if (!t) return [];
    const out: { key: string; label: string }[] = [];
    const dc = this.warCost(t.f, 'donate', who), gc = this.warCost(t.f, 'grain', who), cut = (side: 'song' | 'jin') => catchPrice(t.f, side) === CATCH_PRICE ? '，这一场落后 6 点以上半价' : '，这一场落后八折';
    const alms = this.almsFrom(who, dc);
    if (t.remote === 'song' && alms !== null && alms !== who) out.push({ key: 'donate', label: `募化军粮（${s.players[alms].name}出 ${dc} 两，他商帮 +1；宋战功 +${1 + this.mapBehind('song')}，宋廷 +1、金国 -1）` });
    else if (t.remote === 'song' && p.cash >= this.sjDonate(who, dc)[0]) out.push({ key: 'donate', label: `捐钱抗金（${this.sjDonate(who, dc)[1].length ? `${dc} 两，你出 ${this.sjDonate(who, dc)[0]} 两，其余由富户摊派` : `${dc} 两`}${catchUp(t.f, 'song') ? cut('song') : ''}${this.loyal(who) ? '，精忠报国七折' : ''}${p.hero === 'chaijin' ? '，柴大官人六折' : ''}，宋战功 +${1 + this.mapBehind('song')}，宋廷 +1、金国 -1）` });
    if (t.remote === 'song' && this.canDrill(who, t.f)) out.push({ key: 'drill', label: `操练禁军（不花钱，宋战功 +${DRILL_PTS}，宋廷发饷 ${this.inf(DRILL_PAY)} 两；每场战役一次）` });
    if (t.remote === 'jin' && p.cash >= gc) out.push({ key: 'grain', label: `献粮给金营（${gc} 两${catchUp(t.f, 'jin') ? cut('jin') : ''}${p.hero === 'chaijin' ? '，柴大官人六折' : ''}，金战功 +${1 + this.mapBehind('jin')}，金国 +1）` });
    // 拉锯战战力条弱的一边：捐钱 / 献粮可以加倍（负责人 2026-12-13）
    const weak = this.weakSide();
    if (t.remote === 'song' && weak === 'song' && p.cash >= this.sjDonate(who, 2 * dc)[0]) out.push({ key: 'donate2', label: `倾囊抗金（加倍：${2 * dc} 两${this.sjDonate(who, 2 * dc)[1].length ? `，你出 ${this.sjDonate(who, 2 * dc)[0]} 两` : ''}，宋战功 +${2 * (1 + this.mapBehind('song'))}，宋廷 +2、金国 -2）` });
    if (t.remote === 'jin' && weak === 'jin' && p.cash >= 2 * gc) out.push({ key: 'grain2', label: `倾囊献粮（加倍：${2 * gc} 两，金战功 +${2 * (1 + this.mapBehind('jin'))}，金国 +2）` });
    if (t.remote) return out;
    out.push({ key: 'fight', label: `${t.arrow ? '城头放箭，' : ''}抗金比武（约 ${Math.round(this.warOdds(who) * 100)}% 赢；赢了宋战功 +${2 + this.mapBehind('song')}、得 ${this.inf(WAR_FIGHT_WIN) + (p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0)} 两，输了金战功 +1${this.fightLoss(who) ? `、丢 ${this.fightLoss(who)} 两` : '、不丢钱'}）` });
    if (SONG_ONLY.includes(p.hero) || t.arrow) return out;
    // 拉锯战里两边都靠比武攒战功，不再带路（负责人 2026-12-13）
    if (inStale(s)) {
      out.push({ key: 'jfight', label: `助金比武（约 ${Math.round(this.warOdds(who, 'jin') * 100)}% 赢；赢了金战功 +${2 + this.mapBehind('jin')}、金人赏 ${this.inf(WAR_FIGHT_WIN)} 两，输了宋战功 +1、丢 ${this.inf(WAR_FIGHT_LOSS)} 两）` });
      return out;
    }
    out.push({ key: 'guide', label: `给金兵带路（金战功 +${this.guidePts(t.f)}${catchUp(t.f, 'jin') ? '，金兵落后多 1 点' : ''}，得 ${this.inf(WAR_GUIDE)} 两，金国 +2、宋廷 -2）` });
    return out;
  },

  /** 抗金比武：自己一颗骰子 + 本事 + 绿林 +2 义军接应 + 醉意，对金兵一颗骰子 + 兵力；平手算金兵赢 */
  warBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    let add = 0;
    const put = (name: string, n: number) => { if (n) { add += n; parts.push(`${name} +${n}`); } };
    put('本事', HERO_POWER[p.hero] ?? 0);
    put('义军接应', p.rep.lulin >= 2 ? 1 : 0);
    // 负责人 2026-12-11：鲁智深、武松抗金比武额外 +1
    put('花和尚抗金', p.hero === 'luzhishen' ? 1 : 0);
    put('行者抗金', p.hero === 'wusong' ? 1 : 0);
    put('醉意', p.drunk?.n ?? 0);
    const t = this.warTarget(who);
    put('前线告急', t && !t.remote && catchUp(t.f, 'song') ? 1 : 0);
    put('精忠报国', this.loyal(who) ? 1 : 0);
    return { add, parts };
  },
  /** 拉锯战里战力条上弱的一边（0 时没有） */
  weakSide(this: Fuweng): 'song' | 'jin' | null {
    if (!inStale(this.s)) return null;
    const b = this.s.bar ?? BAR_START;
    return b < 0 ? 'song' : b > 0 ? 'jin' : null;
  },
  /** 拉锯战助金比武（负责人 2026-12-13）：自己一颗骰子 + 本事 + 金国 +2 金营接应 + 醉意 + 金这边落后「前线告急」，对宋军一颗骰子 + 兵力 */
  jinBonus(this: Fuweng, who: number): { add: number; parts: string[] } {
    const p = this.s.players[who], parts: string[] = [];
    let add = 0;
    const put = (name: string, n: number) => { if (n) { add += n; parts.push(`${name} +${n}`); } };
    put('本事', HERO_POWER[p.hero] ?? 0);
    put('金营接应', p.rep.jin >= 2 ? 1 : 0);
    put('醉意', p.drunk?.n ?? 0);
    const t = this.warTarget(who);
    put('前线告急', t && !t.remote && catchUp(t.f, 'jin') ? 1 : 0);
    // 负责人 2026-12-13（选 B）：拉锯战战力条偏宋 JIN_WEAK_BAR 以上，金营派兵接应
    put('金兵告急', inStale(this.s) && (this.s.bar ?? BAR_START) >= JIN_WEAK_BAR ? 1 : 0);
    return { add, parts };
  },
  /** 抗金比武输了丢多少：花荣城头放箭，输了退得回来，不丢钱（负责人 2026-12-12） */
  fightLoss(this: Fuweng, who: number): number {
    return this.s.players[who].hero === 'huarong' ? 0 : this.inf(WAR_FIGHT_LOSS);
  },
  /** 捐钱 / 献粮的价钱：这一场那边落后 2 点以上八折、6 点以上半价 */
  warCost(this: Fuweng, f: Front, key: 'donate' | 'grain', who?: number): number {
    const side = key === 'donate' ? 'song' : 'jin';
    let k = catchPrice(f, side);
    if (key === 'donate' && who !== undefined && this.loyal(who)) k *= LOYAL_DONATE;
    if (who !== undefined && this.s.players[who].hero === 'chaijin') k *= CHAIJIN_WAR;
    const n = this.inf(key === 'donate' ? WAR_DONATE : WAR_GRAIN);
    return k === 1 ? n : Math.round((n * k) / 5) * 5;
  },
  guidePts(this: Fuweng, f: Front): number {
    return (catchUp(f, 'jin') ? 3 : 2) + this.mapBehind('jin');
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
  warArmy(this: Fuweng): number {
    return JIN_ARMY[Math.max(1, Math.min(3, JK_PHASES.filter((r) => this.s.round >= r).length))];
  },
  warOdds(this: Fuweng, who: number, side: 'song' | 'jin' = 'song'): number {
    const d = (side === 'song' ? this.warBonus(who) : this.jinBonus(who)).add - this.warArmy(), two = this.s.players[who].hero === 'huarong';
    let w = 0, n = 0;
    for (let a = 1; a <= 6; a++) for (let a2 = 1; a2 <= (two ? 6 : 1); a2++) for (let b = 1; b <= 6; b++) {
      n++;
      if (Math.max(a, two ? a2 : 0) + d > b) w++;
    }
    return w / n;
  },

  /** 停下第 17 步：帮宋还是帮金 */
  offerWar(this: Fuweng, who: number): StepResult {
    const opts = this.warOptions(who);
    if (!opts.length) return 'go';
    const s = this.s, { f, remote, depot } = this.warTarget(who)!;
    this.passedDepots = [];
    const at = depot !== undefined ? BOARD[depot].name : '';
    const far = remote === 'song' ? `路过${at}的宋军军需所，可以捐钱给宋军最吃紧的这一场。` : remote === 'jin' ? `路过${at}的金营粮台，可以给金兵最吃紧的这一场送粮。` : '';
    return this.ask({
      kind: 'war', who, ref: f.tiles[0], title: remote === 'song' ? '捐钱抗金' : remote === 'jin' ? '献粮金营' : '帮宋还是帮金',
      text: `${far}${frontText(f)}战力条${barText(s.bar ?? BAR_START)}。${this.mapNote()}`,
      options: [...opts, { key: 'no', label: this.warTax(who) ? `都不帮（强征军费 ${this.warTax(who)} 两）` : '不管' }],
    });
  },

  /** 停在正在打仗的格子上金宋都不帮要交的军费（不在战区的远处出手不收；地主停在自家的地上可以跳过，不收） */
  warTax(this: Fuweng, who: number): number {
    const i = this.s.players[who].pos;
    if (this.frontAt(i) < 0 || this.s.owner[i] === who) return 0;
    return Math.max(0, Math.round((this.worth(who) * WAR_TAX_PCT) / 5) * 5);
  },

  /** 地上清空：没主、楼拆光、黑店剪径寨、封条都没了 */
  clearLot(this: Fuweng, i: number): void {
    const s = this.s;
    s.owner[i] = null;
    s.level[i] = 0;
    if (s.black) delete s.black[i];
    if (s.sealed) delete s.sealed[i];
  },

  /** 现在的伪官（没有或过期了是 null） */
  /** 现在的伪官（金区）/ 宋官（宋区，拉锯战里宋廷封的；负责人 2026-12-12 两边对称） */
  officialNow(this: Fuweng, side: 'jin' | 'song' = 'jin'): number | null {
    const o = side === 'jin' ? this.s.official : this.s.songOfficial;
    return o && o.until >= this.s.round && !this.s.players[o.who]?.out ? o.who : null;
  },

  /** 引金兵能打的：挨着金区（前后 3 格）、还归宋、没在打仗、别家的地 */
  /** side = 'song'：宋廷北伐能打的，挨着宋区、归金、别家的地（负责人 2026-12-12 两边对称） */
  lureTargets(this: Fuweng, who: number, side: 'jin' | 'song' = 'jin'): number[] {
    const s = this.s, n = BOARD.length, mine = side, theirs = side === 'jin' ? 'song' : 'jin';
    const nearJin = (i: number) => {
      for (let d = -3; d <= 3; d++) {
        const k = (i + d + n) % n;
        if (d && BOARD[k].price && lotZone(s, k) === mine) return true;
      }
      return false;
    };
    return BOARD.map((t, i) => i).filter((i) => BOARD[i].price && lotZone(s, i) === theirs && this.frontAt(i) < 0
      && s.owner[i] !== null && s.owner[i] !== who && nearJin(i))
      .sort((a, b) => this.lotWorth(b) - this.lotWorth(a)).slice(0, 3);
  },
  /** 掳掠拆一级楼拿多少 */
  lootPay(this: Fuweng, i: number): number {
    return Math.round((this.inf(levelCost(i)) * JIN_LOOT_PAY) / 5) * 5;
  },
  lotWorth(this: Fuweng, i: number): number {
    return (BOARD[i].price ?? 0) + this.s.level[i] * levelCost(i);
  },

  /** 停下第 19 步：拉锯战里花金国声望（负责人 2026-12-11） */
  /** 招抚以后强买别家无主地的价钱 */
  zhaofuCost(this: Fuweng, i: number): number {
    return Math.round((BOARD[i].price ?? 0) * ZHAOFU_BUY_RATE) + this.s.level[i] * this.inf(levelCost(i)) + ZHAOFU_BUY_RENTS * this.rent(i);
  },

  offerJin(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], i = p.pos;
    if (!inJk(s) || p.jail) return 'go';
    const z = zoneOf(s, i), o = s.owner[i], opts: { key: string; label: string }[] = [];
    const stale = inStale(s);
    if (z === 'song' && o !== null && o !== who && s.level[i] > 0 && p.rep.jin >= JIN_LOOT_COST && this.raided !== i && !this.isSealed(i))
      opts.push({ key: 'loot', label: `金兵掳掠（金国 -${JIN_LOOT_COST}、宋廷 -1，拆一级楼得 ${this.lootPay(i)} 两，免过路银 ${this.rentDue(who, i)} 两）` });
    // 拉锯战里宋这边也能掳掠：花 1 点宋廷，拆别家金区的一级楼（负责人 2026-12-12）
    if (stale && z === 'jin' && o !== null && o !== who && s.level[i] > 0 && p.rep.gov >= JIN_LOOT_COST && this.raided !== i && !this.isSealed(i))
      opts.push({ key: 'sloot', label: `宋军袭扰（宋廷 -${JIN_LOOT_COST}、金国 -1，拆一级楼得 ${this.lootPay(i)} 两，免过路银 ${this.rentDue(who, i)} 两）` });
    if (z === 'jin' && o === who && BOARD[i].kind === 'town' && !s.ruin?.[i] && s.level[i] < MAX_LEVEL && this.warIn(i) === null && p.rep.jin >= JIN_BUILD_COST)
      opts.push({ key: 'build', label: `金人帮盖楼（金国 -${JIN_BUILD_COST}，白盖到${levelName(i, s.level[i] + 1)}，省 ${this.buildCost(i, who)} 两）` });
    // 拉锯战里宋这边对称的三样：宋廷帮盖楼、宋廷封官、北伐（负责人 2026-12-12）
    if (stale && z === 'song' && o === who && BOARD[i].kind === 'town' && !s.ruin?.[i] && s.level[i] < MAX_LEVEL && this.warIn(i) === null && p.rep.gov >= JIN_BUILD_COST)
      opts.push({ key: 'sbuild', label: `朝廷帮盖楼（宋廷 -${JIN_BUILD_COST}，白盖到${levelName(i, s.level[i] + 1)}，省 ${this.buildCost(i, who)} 两）` });
    if (stale && z === 'song' && BOARD[i].kind === 'town' && p.rep.gov >= JIN_OFFICIAL_REP && this.officialNow('song') === null)
      opts.push({ key: 'sofficial', label: `宋廷封官（宋廷 -${JIN_OFFICIAL_COST}，${JIN_OFFICIAL_MONTHS} 个月）` });
    if (stale && z === 'song' && p.rep.gov >= SONG_LURE_REP && (s.fronts?.length ?? 0) <= STALE_FRONTS)
      for (const k of this.lureTargets(who, 'song')) opts.push({ key: `slure:${k}`, label: `请宋军北伐${s.players[s.owner[k]!].name}的${BOARD[k].name}（宋廷 -${JIN_LURE_COST}）` });
    if (stale && z === 'jin' && BOARD[i].kind === 'town' && p.rep.jin >= JIN_OFFICIAL_REP && this.officialNow() === null)
      opts.push({ key: 'official', label: `金营封官（金国 -${JIN_OFFICIAL_COST}，${JIN_OFFICIAL_MONTHS} 个月）` });
    if (stale && z === 'jin' && p.rep.jin >= JIN_LURE_REP && (s.fronts?.length ?? 0) <= STALE_FRONTS)
      for (const k of this.lureTargets(who)) opts.push({ key: `lure:${k}`, label: `引金兵打${s.players[s.owner[k]!].name}的${BOARD[k].name}（金国 -${JIN_LURE_COST}）` });
    // 山寨开局算无主，但也能被招抚、在拉锯战里被打（负责人 2026-12-12）
    if (z === 'free' && ['town', 'inn', 'camp'].includes(BOARD[i].kind) && this.warIn(i) === null) {
      const buy = o !== null && o !== who ? this.zhaofuCost(i) : 0;
      for (const [side, rf, nm] of [['song', 'gov', '宋廷'], ['jin', 'jin', '金国']] as const) {
        if (p.rep[rf] < ZHAOFU_COST) continue;
        const to = side === 'song' ? '宋区' : '金区';
        opts.push({ key: `z${side}`, label: `招抚归${to}（${nm} -${ZHAOFU_COST}）` });
        if (buy && p.cash >= buy) opts.push({ key: `z${side}:buy`, label: `招抚归${to}，再把${s.players[o!].name}的地强买下来（${nm} -${ZHAOFU_COST}，付他 ${buy} 两）` });
      }
      if (p.hero === 'songjiang' && p.rep.lulin >= SONGJIANG_ZHAOFU) {
        opts.push({ key: 'zsongL', label: `招安归宋区（绿林 -${SONGJIANG_ZHAOFU}）` });
        if (buy && p.cash >= buy) opts.push({ key: 'zsongL:buy', label: `招安归宋区，再把${s.players[o!].name}的地强买下来（绿林 -${SONGJIANG_ZHAOFU}，付他 ${buy} 两）` });
      }
    }
    // 两边都能凿（负责人 2026-12-13）：凿金营粮船帮宋，凿宋军粮船帮金
    if (p.hero === 'ruan' && this.waterZone(i) && s.fronts?.length) {
      opts.push({ key: 'sink', label: `凿金营粮船（得 ${this.inf(SINK_PAY)} 两，宋战功 +1）` });
      opts.push({ key: 'jsink', label: `凿宋军粮船（得 ${this.inf(SINK_PAY)} 两，金战功 +1）` });
    }
    if (!opts.length) return 'go';
    const isSong = (k: string) => k.startsWith('s') || k.startsWith('zsong');
    const onlySong = opts.every((x) => isSong(x.key)), both = !onlySong && opts.some((x) => isSong(x.key) && x.key !== 'sink');
    const text: string[] = opts.every((x) => x.key === 'sink' || x.key === 'jsink') ? [] : [both ? `你在宋廷、金营都有面子（宋廷 ${p.rep.gov > 0 ? '+' : ''}${p.rep.gov}、金国 ${p.rep.jin > 0 ? '+' : ''}${p.rep.jin}），可以花掉一些：` : onlySong ? `你在宋廷有面子（宋廷 +${p.rep.gov}），可以花掉一些：` : `你在金营里有面子（金国 ${p.rep.jin > 0 ? '+' : ''}${p.rep.jin}），可以花掉一些：`];
    if (opts.some((x) => x.key.startsWith('zsongL'))) text.push(`招安：宋江花 ${SONGJIANG_ZHAOFU} 点绿林，说动这一带的绿林人马受朝廷招安，这块无主之地就归宋区。`);
    if (opts.some((x) => x.key.startsWith('z') && !x.key.startsWith('zsongL'))) text.push(`招抚：${BOARD[i].name}是无主之地，花 ${ZHAOFU_COST} 点声望请${opts.some((x) => /^zsong(:|$)/.test(x.key)) ? '宋廷' : ''}${opts.some((x) => /^zsong(:|$)/.test(x.key)) && opts.some((x) => x.key.startsWith('zjin')) ? '或' : ''}${opts.some((x) => x.key.startsWith('zjin')) ? '金营' : ''}派官来管，这块地就归过去，地主照收过路银、不再遭抢${o !== null && o !== who ? `；还可以按地价 ${ZHAOFU_BUY_RATE} 倍加楼钱、两次过路银把地从${s.players[o].name}手里强买下来` : ''}。`);
    if (opts.some((x) => x.key === 'sbuild')) text.push(`盖楼：朝廷拨来工匠，在${BOARD[i].name}白盖一级楼，不用花钱。`);
    if (opts.some((x) => x.key === 'sofficial')) text.push(`封官：做 ${JIN_OFFICIAL_MONTHS} 个月宋官，这期间别家在宋区交的过路银，你抽一成（从地主那份里出）。`);
    if (opts.some((x) => x.key.startsWith('slure:'))) text.push(`北伐：宋军去打挨着宋区的一块金区地，开一场拉锯战，开头给宋记 ${JIN_LURE_PTS} 点在你名下；金国 -2。`);
    if (opts.some((x) => x.key === 'sloot')) text.push(`袭扰：引宋军把${s.players[o!].name}的${BOARD[i].name}拆掉一级，你拿一半的楼钱，这回也不交过路银${s.fronts?.length ? `，还算宋战功 +${JIN_LOOT_PTS}（平分给在打的战役）` : ''}。`);
    if (opts.some((x) => x.key === 'loot')) text.push(`掳掠：引金兵把${s.players[o!].name}的${BOARD[i].name}拆掉一级，你拿一半的楼钱，这回也不交过路银${s.fronts?.length ? `，还算金战功 +${JIN_LOOT_PTS}（平分给在打的战役）` : ''}。`);
    if (opts.some((x) => x.key === 'sink')) text.push(`凿船劫粮：阮家兄弟潜到水底，凿沉金营或宋军运粮的船，捞起 ${this.inf(SINK_PAY)} 两的财货；凿哪边的船，另一边战功 +1（平分给在打的战役）。`);
    if (opts.some((x) => x.key === 'build')) text.push(`盖楼：金人派工匠来，在${BOARD[i].name}白盖一级楼，不用花钱。`);
    if (opts.some((x) => x.key === 'official')) text.push(`封官：当 ${JIN_OFFICIAL_MONTHS} 个月伪官，这期间别家在金区交的过路银，你抽一成（从地主那份里出）。`);
    if (opts.some((x) => x.key.startsWith('lure:'))) text.push(`引金兵：金兵来打挨着金区的一块宋区地，开一场拉锯战，开头给金记 ${JIN_LURE_PTS} 点在你名下；宋廷 -2。`);
    return this.ask({ kind: 'jin', who, ref: i, title: both ? '宋营、金营' : onlySong ? '宋营' : '金营', text: text.join(''), options: [...opts, { key: 'no', label: '不用' }] });
  },

  /** 停在废墟上：别家可能碰上溃兵、瓦砾（地主自己不会碰上，还能分到钱；负责人 2026-12-11） */
  ruinVisit(this: Fuweng, who: number): StepResult {
    const s = this.s, p = s.players[who], i = p.pos, o = s.owner[i];
    if (!s.ruin?.[i] || o === who || this.rand() >= RUIN_EVENT_P) return 'go';
    const name = BOARD[i].name, host = o === null ? null : s.players[o];
    if (this.rand() < 0.5) {
      const n = Math.min(p.cash, this.inf(RUIN_ROB)), half = host ? Math.round(n / 2 / 5) * 5 : 0;
      this.charge(who, n, null, 0);
      if (half) this.cash(o!, half);
      this.event(who, '废墟里的溃兵', `${name}的废墟里藏着一伙溃兵，抢走${p.name} ${n} 两${half ? `，${host!.name}收留了他们，分到 ${half} 两` : ''}。`);
    } else {
      const n = Math.min(p.cash, this.inf(RUIN_TOLL));
      this.charge(who, n, o, 0);
      this.event(who, '瓦砾挡路', `${name}的废墟瓦砾遍地，${p.name}${host ? `只好花 ${n} 两雇${host.name}的人开路` : `花了 ${n} 两雇人开路`}。`);
    }
    return p.out ? 'stop' : 'go';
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

export const warPrompts: PromptRules = {
  jin: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      const s = this.s, p = s.players[who], i = pr.ref!;
      if (key === 'sink' || key === 'jsink') {
        const n = this.inf(SINK_PAY), song = key === 'sink';
        this.cash(who, n);
        const how = this.heroWar(song ? 'song' : 'jin', 1, who);
        this.event(who, '凿船劫粮', `${p.name}潜到${BOARD[i].name}的水底，凿沉了${song ? '金营' : '宋军'}的运粮船，捞起 ${n} 两的财货，${how}。`);
        return;
      }
      if (key.startsWith('z')) {
        const song = key.startsWith('zsong'), flag = key.startsWith('zsongL'), o = s.owner[i];
        const rf = flag ? 'lulin' : song ? 'gov' : 'jin', need = flag ? SONGJIANG_ZHAOFU : ZHAOFU_COST;
        if (zoneOf(s, i) !== 'free' || p.rep[rf] < need) return;
        this.repFx(who, rf, -need);
        s.zone = { ...s.zone, [i]: song ? 'song' : 'jin' };
        let bought = '';
        if (key.endsWith(':buy') && o !== null && o !== who) {
          const cost = this.zhaofuCost(i);
          if (p.cash >= cost) {
            this.cash(who, -cost);
            this.cash(o, cost);
            s.owner[i] = who;
            delete s.sealed[i];
            bought = `，又付给${s.players[o].name} ${cost} 两把地强买了下来`;
          }
        }
        if (flag) this.event(who, '招安', `${p.name}说动${BOARD[i].name}一带的绿林人马受了招安（绿林 -${need}），这块无主之地归顺宋廷，归了宋区${bought}。`);
        else this.event(who, song ? '宋廷招抚' : '金营招抚', `${p.name}花了 ${ZHAOFU_COST} 点${song ? '宋廷' : '金国'}声望，请${song ? '宋廷' : '金营'}派官来管${BOARD[i].name}，这块无主之地归了${song ? '宋区' : '金区'}${bought}。`);
        return;
      }
      if (key === 'loot' || key === 'sloot') {
        const song = key === 'sloot';
        const o = s.owner[i]!, n = this.lootPay(i), saved = this.rentDue(who, i);
        this.repFx(who, song ? 'gov' : 'jin', -JIN_LOOT_COST);
        // 负责人 2026-12-12：引兵掳掠，那一边的声望也掉（金兵掳掠宋廷 -1，宋军袭扰金国 -1）
        this.repFx(who, song ? 'jin' : 'gov', -1);
        s.level[i]--;
        this.raided = i;
        this.cash(who, n);
        // 负责人 2026-12-12：沦陷战里也帮金打仗——金战功 +1，平分给在打的战役
        const how = s.fronts?.length ? `；${this.heroWar(song ? 'song' : 'jin', JIN_LOOT_PTS, who)}` : '';
        this.event(who, song ? '宋军袭扰' : '金兵掳掠', `${p.name}引来一队${song ? '宋军' : '金兵'}，把${s.players[o].name}的${BOARD[i].name}拆了一级（剩${levelName(i, s.level[i])}），抢得 ${n} 两，这回也不交过路银（免了 ${saved} 两）${how}。`);
      } else if (key === 'sbuild') {
        if (s.owner[i] !== who || s.level[i] >= MAX_LEVEL) return;
        this.repFx(who, 'gov', -JIN_BUILD_COST);
        s.level[i]++;
        this.event(who, '朝廷帮盖楼', `${p.name}请朝廷拨来工匠，在${BOARD[i].name}白盖起${levelName(i, s.level[i])}，一文没花。`);
        if (s.level[i] === 3 || s.level[i] === 5) this.repFx(who, 'shang', 1);
      } else if (key === 'sofficial') {
        this.repFx(who, 'gov', -JIN_OFFICIAL_COST);
        s.songOfficial = { who, until: s.round + JIN_OFFICIAL_MONTHS - 1 };
        this.event(who, '宋廷封官', `${p.name}在${BOARD[i].name}受了朝廷的官，${JIN_OFFICIAL_MONTHS} 个月里别家在宋区交的过路银，他抽一成。`);
      } else if (key.startsWith('slure:')) {
        const k = Number(key.slice(6)), o = s.owner[k];
        if (lotZone(s, k) !== 'jin' || this.frontAt(k) >= 0) return;
        this.repFx(who, 'gov', -JIN_LURE_COST);
        this.repFx(who, 'jin', -2);
        const f = this.newFront([k], 'song', 'song', `${p.name}请宋军北伐`);
        this.warAdd(f, 'song', JIN_LURE_PTS, who);
        (s.fronts ??= []).push(f);
        this.event(who, '请宋军北伐', `${p.name}上书请战，宋军越过边境来打${o === null ? '' : `${s.players[o].name}的`}${BOARD[k].name}，要打 ${f.left} 个月（宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
      } else if (key === 'build') {
        if (s.owner[i] !== who || s.level[i] >= MAX_LEVEL) return;
        this.repFx(who, 'jin', -JIN_BUILD_COST);
        s.level[i]++;
        this.event(who, '金人帮盖楼', `${p.name}请金营派来工匠，在${BOARD[i].name}白盖起${levelName(i, s.level[i])}，一文没花。`);
        if (s.level[i] === 3 || s.level[i] === 5) this.repFx(who, 'shang', 1);
      } else if (key === 'official') {
        this.repFx(who, 'jin', -JIN_OFFICIAL_COST);
        s.official = { who, until: s.round + JIN_OFFICIAL_MONTHS - 1 };
        this.event(who, '金营封官', `${p.name}在${BOARD[i].name}受了金人的官，${JIN_OFFICIAL_MONTHS} 个月里别家在金区交的过路银，他抽一成。`);
      } else if (key.startsWith('lure:')) {
        const k = Number(key.slice(5)), o = s.owner[k];
        if (lotZone(s, k) !== 'song' || this.frontAt(k) >= 0) return;
        this.repFx(who, 'jin', -JIN_LURE_COST);
        this.repFx(who, 'gov', -2);
        const f = this.newFront([k], 'jin', 'jin', `${p.name}引金兵来攻`);
        this.warAdd(f, 'jin', JIN_LURE_PTS, who);
        f.mJin = 0;
        (s.fronts ??= []).push(f);
        this.event(who, '引金兵来攻', `${p.name}给金营递了消息，金兵越过边境来打${o === null ? '' : `${s.players[o].name}的`}${BOARD[k].name}，要打 ${f.left} 个月（宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s;
      if (key === 'no') return 0;
      if (key === 'sink' || key === 'jsink') {
        // 看性格和局势挑凿哪边的船，跟上阵选边一样
        const z = zoneOf(s, p.pos);
        const heart = (WAR_HEART[p.hero] ?? 0) * WAR_HEART_PT + (s.bar ?? 0) * WAR_TREND_PT + (z === 'song' ? WAR_ZONE_PT : z === 'jin' ? -WAR_ZONE_PT : 0);
        return this.inf(SINK_PAY) + 15 + (key === 'sink' ? heart : -heart);
      }
      if (key.startsWith('z')) {
        const i = pr.ref!, o = s.owner[i], song = key.startsWith('zsong');
        const left = Math.max(0, lastRound(s) - s.round), others = s.players.filter((q, k) => k !== who && !q.out).length;
        const flow = (left * others * this.rent(i)) / 28;
        const cost = key.startsWith('zsongL') ? this.repValue(who, 'lulin', -SONGJIANG_ZHAOFU) : this.repValue(who, song ? 'gov' : 'jin', -ZHAOFU_COST);
        if (key.endsWith(':buy')) {
          const c = this.zhaofuCost(i);
          if (p.cash - c < 300) return -1000;
          return flow - (c - (BOARD[i].price ?? 0)) + (this.completesGroup(who, i) ? 250 : 0) + cost;
        }
        if (o === who) return flow + cost;
        if (o === null) return 20 + cost;
        return -50 + cost;
      }
      if (key === 'loot' || key === 'sloot') {
        const i = pr.ref!, o = s.owner[i]!;
        return this.lootPay(i) + this.rentDue(who, i) + (this.ranking()[0] === o ? 60 : 20) + this.repValue(who, key === 'sloot' ? 'gov' : 'jin', -JIN_LOOT_COST) + this.repValue(who, key === 'sloot' ? 'jin' : 'gov', -1) + (s.fronts?.length ? 15 : 0);
      }
      if (key === 'build' || key === 'sbuild') return this.buildCost(pr.ref!, who) * 1.2 + this.repValue(who, key === 'sbuild' ? 'gov' : 'jin', -JIN_BUILD_COST);
      if (key === 'official' || key === 'sofficial') {
        // 估一估：别家在那一区停下的机会 × 过路银一成
        const zz = key === 'official' ? 'jin' : 'song', rf = key === 'official' ? 'jin' : 'gov';
        const lots = BOARD.filter((t, i) => t.price && lotZone(s, i) === zz && s.owner[i] !== null && s.owner[i] !== who).length;
        return lots * 12 * JIN_OFFICIAL_MONTHS * JIN_OFFICIAL_CUT * (s.players.length - 1) / 2 + this.repValue(who, rf, -JIN_OFFICIAL_COST);
      }
      const song = key.startsWith('slure:');
      const k = Number(key.slice(song ? 6 : 5)), o = s.owner[k]!;
      const foe = this.ranking()[0] === o ? 2 : 1;
      return (this.lotWorth(k) * 0.15 + 30) * foe + this.repValue(who, song ? 'gov' : 'jin', -JIN_LURE_COST) + this.repValue(who, song ? 'jin' : 'gov', -2);
    },
    target(this: Fuweng, pr: Prompt, key: string) {
      if (key === 'loot' || key === 'sloot') { const o = this.s.owner[pr.ref!]; return o === null ? null : { who: o }; }
      if (!key.startsWith('lure:') && !key.startsWith('slure:')) return null;
      const o = this.s.owner[Number(key.slice(key.startsWith('s') ? 6 : 5))];
      return o === null ? null : { who: o };
    },
  },

  war: {
    choose(this: Fuweng, key: string, pr: Prompt, who: number) {
      const s = this.s, p = s.players[who], i = pr.ref!, f = s.fronts?.[this.frontAt(i)];
      if (!f) return;
      if (key === 'no') {
        const n = this.warTax(who);
        if (n > 0) {
          this.charge(who, n, null, 0);
          this.event(who, '强征军费', `${p.name}在${BOARD[p.pos].name}金宋都不帮，被两边的兵丁强征军费 ${n} 两（身家的 ${WAR_TAX_PCT * 100}%）。`);
        }
        return;
      }
      const names = f.tiles.map((k) => BOARD[k].name).join('、');
      if (key === 'donate2') {
        // 拉锯战战力条弱的一边加倍（负责人 2026-12-13）：两倍的钱、两倍声望、两倍战功
        const n = 2 * this.warCost(f, 'donate', who), [own, top, each] = this.sjDonate(who, n);
        this.charge(who, own, null, 0);
        for (const k of top) this.charge(k, each, null, 0);
        const how = this.heroWar('song', 2 * (1 + this.mapBehind('song')), who);
        this.event(who, '倾囊抗金', `${p.name}见宋军势弱，加倍捐了 ${n} 两${top.length ? `（自己出 ${own} 两，${top.map((k) => s.players[k].name).join('、')}每家摊 ${each} 两）` : ''}给前线，${how}。`);
        this.repFx(who, 'gov', 2);
        this.repFx(who, 'jin', -2);
        return;
      }
      if (key === 'grain2') {
        const n = 2 * this.warCost(f, 'grain', who);
        this.charge(who, n, null, 0);
        const how = this.heroWar('jin', 2 * (1 + this.mapBehind('jin')), who);
        this.event(who, '倾囊献粮', `${p.name}见金兵势弱，加倍给金营送了 ${n} 两的粮草，${how}。`);
        this.repFx(who, 'jin', 2);
        return;
      }
      if (key === 'donate') {
        const n = this.warCost(f, 'donate', who), alms = this.almsFrom(who, n);
        if (alms !== null && alms !== who) {
          // 鲁智深募化军粮（负责人 2026-12-12）：钱由最有钱的那家出，那家商帮 +1，战功算鲁智深的
          const q = s.players[alms];
          for (const g of s.fronts ?? []) (g.alms ??= []).push(who);
          this.charge(alms, n, null, 0);
          q.almsAt = s.round;
          this.repFx(alms, 'shang', 1);
          const how = this.heroWar('song', 1 + this.mapBehind('song'), who);
          this.event(who, '募化军粮', `${p.name}托着钵盂上门，硬是从${q.name}那里化来 ${n} 两给前线买粮造甲（${q.name}商帮 +1），${how}。`);
        } else {
          const [own, top, each] = this.sjDonate(who, n);
          this.charge(who, own, null, 0);
          for (const k of top) this.charge(k, each, null, 0);
          const how = this.heroWar('song', 1 + this.mapBehind('song'), who);
          if (top.length) this.event(who, '替天行道', `${p.name}为前线筹饷 ${n} 两：自己出 ${own} 两，其余向富户摊派，${top.map((k) => s.players[k].name).join('、')}每家出 ${each} 两；${how}。`);
          else this.event(who, '捐钱抗金', `${p.name}捐了 ${n} 两给前线的官军买粮造甲，${how}。`);
        }
        this.repFx(who, 'gov', 1);
        this.repFx(who, 'jin', -1);
      } else if (key === 'drill') {
        const n = this.inf(DRILL_PAY);
        for (const g of s.fronts ?? []) (g.drill ??= []).push(who);
        this.cash(who, n);
        const how = this.heroWar('song', DRILL_PTS, who);
        this.event(who, '操练禁军', `${p.name}在${BOARD[p.pos].name}的校场操练禁军，八十万禁军教头的枪棒一传，新兵都像了样子。宋廷发饷 ${n} 两，${how}。`);
      } else if (key === 'guide') {
        const n = this.inf(WAR_GUIDE);
        this.cash(who, n);
        const how = this.heroWar('jin', this.guidePts(f), who, f);
        this.event(who, '带路降金', `${p.name}给打${names}的金兵带路，指点宋军的虚实，金人赏了 ${n} 两，${how}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
        this.repFx(who, 'jin', 2);
        this.repFx(who, 'gov', -2);
      } else if (key === 'grain') {
        const n = this.warCost(f, 'grain', who);
        this.charge(who, n, null, 0);
        const how = this.heroWar('jin', 1 + this.mapBehind('jin'), who);
        this.event(who, '献粮金营', `${p.name}给金营送了 ${n} 两的粮草，${how}。`);
        this.repFx(who, 'jin', 1);
      } else if (key === 'jfight') {
        const x = this.sureShot(who, this.die()), y = this.die(), { add, parts } = this.jinBonus(who), army = this.warArmy();
        this.beats.push({
          t: 'fight', who, title: `助金 · ${names}`, atkWin: x + add > y + army,
          atk: { ids: [who], label: '助金', roll: x, power: add, parts, ...this.shotOf(who) },
          def: { ids: [], npc: '宋军', label: '宋军', roll: y, power: army, parts: [`兵力 +${army}`] },
        });
        this.shots.clear();
        p.drunk = undefined;
        const how = `${p.name}掷 ${x}${parts.map((q) => `，${q}`).join('')}，共 ${x + add}；宋军掷 ${y}，兵力 +${army}，共 ${y + army}`;
        if (x + add > y + army) {
          const n = this.inf(WAR_FIGHT_WIN);
          this.cash(who, n);
          const got = this.heroWar('jin', 2 + this.mapBehind('jin'), who, f);
          this.event(who, '助金', `${p.name}在${names}替金兵冲阵，杀退一路宋军（${how}），金人赏了 ${n} 两，${got}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
          this.repFx(who, 'jin', 1);
          this.repFx(who, 'gov', -2);
        } else {
          const n = this.inf(WAR_FIGHT_LOSS);
          this.charge(who, n, null, 0);
          this.warAdd(f, 'song', 1);
          this.event(who, '助金失利', `${p.name}在${names}替金兵冲阵（${how}），被宋军打了回来，丢了 ${n} 两，宋战功 +1（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
          this.repFx(who, 'gov', -1);
        }
      } else if (key === 'fight') {
        // 负责人 2026-12-12：花荣抗金比武也百发百中（掷两颗取大的）
        const x = this.sureShot(who, this.die()), y = this.die(), { add, parts } = this.warBonus(who), army = this.warArmy();
        // 跟金兵比武也用对决画面（负责人 2026-12-11）
        this.beats.push({
          t: 'fight', who, title: `抗金 · ${names}`, atkWin: x + add > y + army,
          atk: { ids: [who], label: '抗金', roll: x, power: add, parts, ...this.shotOf(who) },
          def: { ids: [], npc: '金兵', label: '金兵', roll: y, power: army, parts: [`兵力 +${army}`] },
        });
        this.shots.clear();
        p.drunk = undefined;
        const how = `${p.name}掷 ${x}${parts.map((q) => `，${q}`).join('')}，共 ${x + add}；金兵掷 ${y}，兵力 +${army}，共 ${y + army}`;
        if (x + add > y + army) {
          // 花荣射杀金将，首级另赏（负责人 2026-12-12）
          const head = p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0, n = this.inf(WAR_FIGHT_WIN) + head;
          this.cash(who, n);
          const got = this.heroWar('song', 2 + this.mapBehind('song'), who, f);
          this.event(who, '抗金', `${p.name}在${names}${p.hero === 'huarong' ? '城头张弓，一箭射落金将' : '带着义军杀退一路金兵'}（${how}），得赏 ${n} 两${head ? `（其中金将首级 ${head} 两）` : ''}，${got}（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
          this.repFx(who, 'gov', 1);
          this.repFx(who, 'jin', -2);
        } else {
          const n = this.fightLoss(who);
          if (n) this.charge(who, n, null, 0);
          this.warAdd(f, 'jin', 1);
          this.event(who, '抗金失利', `${p.name}在${names}跟金兵打了一仗（${how}），败下阵来，${n ? `丢了 ${n} 两` : '退回城头，一文没丢（花荣城头放箭）'}，金战功 +1（这一场宋 ${pts(f.song)} : 金 ${pts(f.jin)}）。`);
          this.repFx(who, 'jin', -1);
        }
      }
    },
    ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number {
      const s = this.s, f = s.fronts?.[this.frontAt(pr.ref!)];
      if (!f) return 0;
      if (key === 'no') return -this.warTax(who);
      // 自家在这场战役里的地：宋这边赢（或拖）对自己有好处；能献地保产的反过来
      const stakeOf = (g: Front) => {
        let v = 0;
        for (const i of g.tiles) if (s.owner[i] === who) {
          const keep = g.to === 'jin' ? p.rep.jin >= JIN_KEEP : g.to === 'free' ? p.rep.lulin >= LULIN_KEEP : p.rep.gov >= 0;
          v += (keep ? -1 : 1) * (40 + 30 * s.level[i]) * (g.att === 'jin' ? 1 : -1);
        }
        return v;
      };
      // 捐钱、献粮平分给所有战役；真去打、带路只管这一场
      const all = s.fronts ?? [f];
      const stake = key === 'donate' || key === 'grain' || key === 'donate2' || key === 'grain2' ? all.reduce((a, g) => a + stakeOf(g), 0) / all.length : stakeOf(f);
      const poor = (n: number) => (p.cash < n * 4 ? 3 : 1);
      // 性格：向宋的帮宋加分、帮金减分
      const zoneHere = zoneOf(s, p.pos);
      const heart = (WAR_HEART[p.hero] ?? 0) * WAR_HEART_PT + (s.bar ?? 0) * WAR_TREND_PT + (zoneHere === 'song' ? WAR_ZONE_PT : zoneHere === 'jin' ? -WAR_ZONE_PT : 0);
      const dc = this.warCost(f, 'donate', who), gc = this.warCost(f, 'grain', who), alms = this.almsFrom(who, dc);
      if (key === 'drill') return heart + this.inf(DRILL_PAY) + 40 + stake;
      if (key === 'donate' && alms !== null && alms !== who) return heart + 30 + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -1) + stake;
      if (key === 'donate') return heart - this.sjDonate(who, dc)[0] * poor(this.sjDonate(who, dc)[0]) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -1) + stake;
      if (key === 'guide') return -heart + this.inf(WAR_GUIDE) + this.repValue(who, 'jin', 2) + this.repValue(who, 'gov', -2) - stake * 2;
      if (key === 'grain') return -heart - gc * poor(gc) + this.repValue(who, 'jin', 1) - stake;
      if (key === 'grain2') return -heart * 1.5 - 2 * gc * poor(2 * gc) + this.repValue(who, 'jin', 2) - stake * 1.5;
      if (key === 'donate2') { const o = this.sjDonate(who, 2 * dc)[0]; return heart * 1.5 - o * poor(o) + this.repValue(who, 'gov', 2) + this.repValue(who, 'jin', -2) + stake * 1.5; }
      if (key === 'jfight') {
        const wj = this.warOdds(who, 'jin');
        return -heart + wj * (this.inf(WAR_FIGHT_WIN) + this.repValue(who, 'jin', 1) + this.repValue(who, 'gov', -2) - stake * 2) - (1 - wj) * (this.inf(WAR_FIGHT_LOSS) - this.repValue(who, 'gov', -1) - stake);
      }
      const w = this.warOdds(who);
      return heart + w * (this.inf(WAR_FIGHT_WIN) + (p.hero === 'huarong' ? this.inf(ARROW_WAR_PAY) : 0) + this.repValue(who, 'gov', 1) + this.repValue(who, 'jin', -2) + stake * 2) - (1 - w) * (this.fightLoss(who) - this.repValue(who, 'jin', -1) + stake);
    },
  },
};
