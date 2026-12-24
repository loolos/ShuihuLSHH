// 水浒大富翁（§15.42）：局面、选择、比武、播放事件的类型；PromptRule = 一种选择怎么结算、电脑怎么估值。
import type { BoardId, Deck } from './board.ts';
import type { Card } from './cards.ts';
import type { Faction } from './factions.ts';
import type { Fuweng } from './game.ts';
import type { HeroId } from './heroes.ts';

export interface Player {
  hero: HeroId;
  /** 满江红：这一局累计给宋、给金出的战功（负责人 2026-12-12：铁杆帮宋的有额外好处） */
  warPts?: [number, number];
  /** 满江红：劫过宋纲、押过或护过金纲（负责人 2026-12-13：劫纲里帮金也算帮过金，不能精忠报国） */
  jinAid?: boolean;
  /** 柴进：头一回要破产时好汉代付过了（负责人 2026-12-09） */
  saved?: boolean;
  /** 杨志：祖传宝刀卖过了（负责人 2026-12-19） */
  saber?: boolean;
  name: string;
  human: boolean;
  /** 几个真人轮流时是第几位玩家（从 1 数；负责人 2026-12-10） */
  player?: number;
  cash: number;
  pos: number;
  /** 0 = 自由；>0 = 在牢城营，已坐了几回合（1 起） */
  jail: number;
  /** 满江红：谁关的（金区被拿的归金兵，别处归宋廷；负责人 2026-12-12） */
  jailBy?: 'song' | 'jin';
  /** 上回被鲁智深募化是第几轮（一年最多一次） */
  almsAt?: number;
  out: boolean;
  /** 吴用剩下的重掷次数 */
  rerolls: number;
  /** 吴用：重掷用掉以后经过梁山泊的次数（满两回补一次） */
  wit?: number;
  /** 戴宗四甲马（负责人 2026-12-10）：还能用几次一次掷 4 颗骰子；经过梁山泊补满，最多 1 次 */
  jiama?: number;
  /** 时迁还能偷几回高级房（负责人 2026-12-21）；没有 = 满的 HOUSE_NIGHTS */
  night?: number;
  /** 林冲火并王伦还能用几次（负责人 2026-12-22）；没有 = 满的 LC_HUOBING_MAX */
  huobing?: number;
  /** 鲁智深倒拔垂杨柳还能用几次 */
  willow?: number;
  /** 宋江的义气（§15.42 及时雨，负责人 2026-12-15） */
  favor?: number;
  /** 宋江义气换的好汉助拳：下一次比武 +n，打完就没了 */
  fist?: number;
  pardons: number;
  skip: boolean;
  /** 本回合掷出对子的次数 */
  doubles: number;
  /** 和官府、绿林、商帮的关系（-5 到 +5）；官府为负 = 被通缉，星级 = 负几 */
  rep: Record<Faction, number>;
  /** 正在押运的纲（MISSIONS 序号）；没有 = null */
  convoy: Convoy | null;
  /** 官府差拨（江湖奇遇）派下来、这回合要接的纲（临时纲编号；负责人 2026-12-23：必须接，只能选加不加镖师） */
  conscript?: number;
  /** 手里的盐引 */
  yin: number;
  /** 高唐州进奉换来的人情：下回被官差认出时放过一次（负责人 2026-12-06） */
  shield?: number;
  /** 武松记的仇（负责人 2026-12-06：有仇必报）：仇家、那笔账、到第几轮为止、怎么结的仇 */
  grudge?: { who: number; amt: number; until: number; why: string };
  /** 负责人 2026-12-10：最多记金额最大的两个仇家（按仇家座次），各管各的回合；旧档的 grudge 读档时搬进来 */
  grudges?: Record<number, { amt: number; until: number; why: string }>;
  /** 武松的醉意（三碗不过冈）：几碗（每碗比武 +1），打一架就用完（负责人 2026-12-06） */
  drunk?: { n: number };
  /** 李逵掷出对子：斧劲上来，下一场比武 +1，打一架就用完（负责人 2026-12-06） */
  fury?: boolean;
}

export interface Convoy {
  m: number;
  /** 还能走几回合（自己的回合结束时减一，到 0 没送到就失陷） */
  left: number;
  /** 已经过了 via（生辰纲的黄泥冈） */
  via: boolean;
  /** 雇了镖师 */
  guard: boolean;
  /** 杨志押纲攒的怨气，满了军汉哗变 */
  grumble?: number;
  /** 杨志押纲：军汉不肯出力，到下回掷骰前押纲比武 -1 */
  weak?: number;
  /** 杨志押纲：这回合（到下回掷骰前）护纲比武另加（第一颗骰子掷 3、5） */
  boost?: number;
  /** 杨志押纲：`power` 还管几回合（每掷一次骰子减 1，到 0 清掉） */
  powerTurns?: number;
  /** 这趟纲一路上多的护纲比武（杨志事件：梁中书拨兵等） */
  power?: number;
}

export type PromptKind = 'event' | 'feast' | 'mission' | 'convoy' | 'join' | 'bounty' | 'buySalt' | 'sellSalt' | 'takeover' | 'raid' | 'troops' | 'bribe' | 'donate' | 'steal' | 'revenge' | 'drink' | 'axe' | 'rescue' | 'dodge' | 'hide' | 'rigSalt' | 'atone' | 'boat' | 'willow' | 'zhen' | 'war' | 'jin' | 'jiyu' | 'favor' | 'huobing' | 'chai';

/** 等人做的选择；who 不一定是当前回合的人（路过的押运队、被拿的人、帮哪一边） */
export interface Prompt {
  kind: PromptKind;
  who: number;
  title: string;
  text: string;
  /** key 给规则用，label 给人看 */
  options: { key: string; label: string }[];
  /** event：EVENTS 序号；mission：MISSIONS 序号 */
  ref?: number;
  /** convoy / bounty：对手 */
  other?: number;
  /** convoy / bounty：花荣隔空放箭（对手在停下的地方前头） */
  ranged?: boolean;
  /** 选完以后当前回合的人从 arrive 的第几步接着走 */
  resume: number;
  /** 当前回合的人那时站的格子（被挪走就不再接着结算） */
  at: number;
}

/** 正在凑人的一场架：押运（护送 / 劫纲两派）或拿人 */
export interface Fight {
  kind: 'convoy' | 'bounty' | 'raid' | 'revenge' | 'axe' | 'seize' | 'zhen' | 'huobing';
  /** 鲁智深拳打镇关西打赢后逃往五台山：要往前走的步数（选完结算新落脚的格子） */
  flee?: number;
  /** 花荣隔空放箭（停下的地方往前几格内的对手） */
  ranged?: boolean;
  /** 押运的调了官兵护纲 */
  troops?: boolean;
  /** 劫寨：哪一块地 */
  tile?: number;
  /** 寻仇：那笔账 */
  amt?: number;
  /** 防守方（押运的、被通缉的）和进攻方（劫纲的、拿人的）带头的 */
  def: number;
  atk: number;
  defs: number[];
  atks: number[];
  /** 劫纲站边是同时选的（负责人 2026-12-11）：选完先记在这里，开打时才亮出来并进 atks / defs */
  joinAtks?: number[];
  joinDefs?: number[];
  resume: number;
  at: number;
}

export type Beat =
  | { t: 'dice'; who: number; dice: number[] }
  | { t: 'move'; who: number; path: number[] }
  | { t: 'card'; who: number; deck: Deck; card: Card }
  /** 地点事件（奇遇、选择事的结果） */
  | { t: 'event'; who: number; title: string; text: string }
  | { t: 'log'; text: string; who?: number }
  | { t: 'cash'; who: number; delta: number }
  /** 比武（劫纲 / 护送、拿人 / 被通缉、七星聚义）：界面给卷进去的玩家放对决动画 */
  | { t: 'fight'; who: number; title: string; atk: FightSide; def: FightSide; atkWin: boolean };

export interface FightSide {
  /** 带头的在前；七星聚义这种没有玩家的是空的，用 npc 名字 */
  ids: number[];
  npc?: string;
  /** 这一方是干什么的，如「劫纲」「护送」「拿人」「被通缉」 */
  label: string;
  roll: number;
  power: number;
  /** 加值逐项列出（负责人 2026-12-05：写清楚每样加几），如「本事 +1」「帮手 1 人 +2」 */
  parts: string[];
  /** 花荣百发百中掷的两颗骰子（roll 是大的那颗） */
  dice?: number[];
}

export type Phase =
  /** 回合开始：能掷骰（坐牢时能打点）、能起建筑 */
  | 'start'
  /** 掷了骰子还没走：吴用可重掷 */
  | 'rolled'
  /** 停在没主的州县、山寨、酒店上，问买不买 */
  | 'buy'
  /** 等人做选择（s.prompt，选的人可能不是当前回合的人） */
  | 'choice'
  /** 这一步做完了：对子可再掷，否则结束回合 */
  | 'done'
  | 'over';

export interface GameOptions {
  seats: { hero: HeroId; human: boolean; player?: number }[];
  /** 打满几轮按身家定胜负；0 = 打到只剩一家或靖康之变（第 96 轮） */
  rounds: number;
  seed?: number;
  /** 棋盘大小，默认小棋盘 */
  board?: BoardId;
  /** 靖康以后（§15.43，只有大棋盘）：full = 从第 1 轮打到第 192 轮；late = 直接从第 97 轮开局 */
  jk?: 'full' | 'late';
}

export interface GameState {
  players: Player[];
  /** 这一步的点数是用绿林定的（杨志押纲时第一颗骰子不再加减步数） */
  fixedRoll?: boolean;
  owner: (number | null)[];
  level: number[];
  turn: number;
  round: number;
  rounds: number;
  /** 靖康以后（§15.43）：有这一段就打到第 192 轮；late = 从第 97 轮开局 */
  jk?: 'full' | 'late';
  /** 打过仗换了归属的地（格号 → 归属），盖过开局的归属（§15.43） */
  zone?: Record<number, import('./zones.ts').Zone>;
  /** 战力条（§15.43）：-10 到 +10，正数宋强、负数金强 */
  bar?: number;
  /** 正在打的战区 */
  fronts?: import('./war.ts').Front[];
  /** 满江红临时拼的纲（前线军需、商帮纲；编号 DYN_BASE + 下标，负责人 2026-12-23） */
  dyn?: import('./convoy.ts').Mission[];
  /** 战役立功的人可以半价买的废墟：格号 → 座位 */
  merit?: Record<number, number>;
  /** 前 48 轮金兵还没打的（FALL_ORDER 序号，按这局的先后） */
  fallQ?: number[];
  /** 金营伪官（§15.43，负责人 2026-12-11）：谁当、当到第几轮；别家在金区交的过路银他抽一成 */
  official?: { who: number; until: number };
  /** 拉锯战里宋廷封的官（宋区过路银抽一成） */
  songOfficial?: { who: number; until: number };
  /** 沦陷表打完，进入宋金拉锯（§15.43，负责人 2026-12-11：不等第 145 轮） */
  stale?: boolean;
  /** 拉锯战上一回是谁攻、连着攻了几回（负责人 2026-12-13：轮流进攻） */
  borderLast?: { att: 'song' | 'jin'; n: number };
  /** 已经出过的江湖奇遇（史事一局只出一回） */
  aidDone?: string[];
  pot: number;
  phase: Phase;
  dice: number[];
  /** 再掷一次（对子） */
  again: boolean;
  /** 再掷一次不是因为对子（如神行千里）：这里写原因，日志照它说 */
  againWhy?: string;
  decks: Record<Deck, number[]>;
  winner: number | null;
  seed: number;
  /** 旧存档：正在等的选择事（EVENTS 序号），读档时转成 prompt */
  choice?: number | null;
  /** 正在等的选择 */
  prompt?: Prompt | null;
  /** 后面排着的选择（劫纲时问其他人帮哪边） */
  queue?: Prompt[];
  fight?: Fight | null;
  /** 盐引行价（每引几两） */
  salt: number;
  /** 被官府查封的地：地块序号 → 封到第几轮（含） */
  sealed: Record<number, number>;
  /** 第二级选了第二路的地（负责人 2026-12-08）：酒店 = 黑店，山寨 = 投名状；地块序号 → true；旧档没有 */
  black?: Record<number, boolean>;
  /** 靖康以后沦为战区成了废墟的地（重新买下就不算了，§15.43） */
  ruin?: Record<number, boolean>;
  /** 满江红：第 17 步的选单已经把花声望的几样一起列了（谁），第 19 步就跳过 */
  warMenu?: number;
  /** 物价系数（每两年按场上总身家重算；旧档没有就按老算法） */
  price?: number;
  /** 开局时四家身家合计（算物价用） */
  worth0?: number;
  /** 棋盘大小（旧档没有 = 小棋盘） */
  board?: BoardId;
  /** 棋盘排法版本（2026-12-06）：没有 = 最早的排法（small1 / big1），true = 大棋盘正方形按方位排的 big2，2 = 现在按真实地理的这版 */
  geo?: boolean | 2;
}

/**
 * 一种选择（Prompt.kind）的规则：选中以后怎么结算、电脑怎么估值。
 * 加新的选择：在 PromptKind 里加个名字，在玩法文件里写一条 PromptRule，再加进 prompts.ts 的 PROMPTS（少了编译不过）。
 */
export interface PromptRule {
  /** 选了 key 以后结算；who = 做选择的人，mover = 当前回合的人 */
  choose(this: Fuweng, key: string, pr: Prompt, who: number, mover: number): void;
  /** 电脑估这个选项值多少两（关系折成银子；aiPrompt 再加一点随机） */
  ai(this: Fuweng, pr: Prompt, key: string, who: number, p: Player): number;
  /** 这个选项是冲着谁去的（电脑找第一名的麻烦用）；help = 帮他 */
  target?(this: Fuweng, pr: Prompt, key: string): { who: number; help?: boolean } | null;
}
export type PromptRules = Partial<Record<PromptKind, PromptRule>>;
/** 停下以后的一步：go = 接着下一步，stop = 停（人挪走、下狱），ask = 等人选 */
export type StepResult = 'go' | 'stop' | 'ask';
