// 战斗状态机：回合、指令、AI 行动、PAS 事件与胜负。只改状态并输出事件流，画面由 game/ 播放。
import { markLine } from '../i18n/index.ts';
import type { ActUnit } from '../formats/act.ts';
import type { DidAction, PasBlock, PasCond, PasHeader, PasOp, PasTrigger } from '../formats/pas.ts';
import type { ExePrompt } from '../formats/exe.ts';
import type { Item } from '../formats/goo.ts';
import { alertRadius, planAi } from './ai.ts';
import type { Member } from './campaign.ts';
import { Board, key, pathTo, type Cell } from './board.ts';
import { attackParts, canCounter, previewAttack, rollAttack, watcherSees, type AttackPreview, type HitResult } from './combat.ts';
import { killGold, stageClearGold } from './gold.ts';
import { counterExp, dodgeExp, expToNext, healExp, hitExp, itemExp, killDamage, killerShare, killExp, restExp, splitTeamExp, takenExp, teamShare } from './exp.ts';
import { applyBuffs, BAG_SLOTS, buffName, buffShort, type Buff, type BuffStat, canEquip, EQUIP_SLOTS, equipSlotOf, freeBagSlot, SLOT_COUNT, isUsable, itemBuffs, itemOf, type GameData, type SkillDef } from './data.ts';
import { areaCells, castCells, falloffSkill, castRange, isAllyChargeSkill, isChargeSkill, isRechargeSkill, isSelfChargeSkill, isHealSkill, isStanceSkill, isSupportSkill, learnedSkills, minSkillCost, skillById, skillCost, skillsLearnedAt } from './skills.ts';
import { Rng } from './rng.ts';
import { Fire, type FireInput } from './fire.ts';
import { inZone as inFerry, zoneCenter, zoneDist, type FerryInput, type FerrySide, type FerryState, type FerryZone } from './ferry.ts';
import { basicReaches, canStand, inField as fieldHas, kickCritChance, kickDistance, kickHitChance, kickPower, MISS_FACTOR, otherTeam, resolveBall, rollKick, throwIn, traceLine, type BallPlayer, type BallResult, type CujuRules, type Team } from './cuju.ts';
import { cujuPhase } from './cuju-ai.ts';
import { firstZone, inZone, mainArea, nextZone, openCells, NPC_TEAM, type RoyaleRules, type RoyaleState, type Zone } from './royale.ts';
import { planRoyale, royaleBoostSlot, royaleHealSlot } from './royale-ai.ts';
import { relativeEnemyLevel, type EnemyRank, enemyFloor, ENEMY_LEVEL } from './enemy-level.ts';
import type { StageRules } from '../formats/stage-json.ts';
import {
  attackRange, attackSkill, computeStats, DIRS, dist, facingTowards, hostile, inAttackRange, refreshStats, resists, type Side, type Unit,
} from './unit.ts';

/** 三打祝家庄放囚车的对白【新】（负责人 2026-11-25） */
const RESCUE_LINES = ['{who}兄弟，我来救你了！', '{who}兄弟莫慌，我这就砸开囚车！', '{who}兄弟，受苦了！快出来！'];
const FREED_LINES = ['多谢相救！这口鸟气，正要去找祝家庄讨回来！', '好兄弟！且拿件兵器来，与他们厮杀一场！', '憋死我了！祝家庄的鸟人，吃我一顿好打！'];

export { expToNext } from './exp.ts';
/** 强行军：黄色范围 = 剩余移动力 + 移动力的一半（向上取整）。原版固定 +1，负责人决定用这个【新】 */
export const forcedExtra = (u: Unit) => Math.ceil(u.stats.move / 2);
/** 休息：体力、气力各恢复上限的 1/5（负责人 2026-11-12 决定；原版恢复得更少）【新】 */
export const REST_DIVISOR = 5;
/** 归队补级：老队员开场不低于本场我方平均等级减这么多（负责人 2026-11-25 定 5；吴用在三打祝家庄 29 级 vs 队伍 43） */
export const CATCH_UP_GAP = 5;

/**
 * 开局多带的道具【新】（负责人 2026-11-12）：第一关 N01 里武龍（0）、王進（1）各带 2 个狗皮膏藥（156），
 * 原版默认只有 1 个。只对没有延续状态的人物生效；按"补足到 N 个"处理，放进随身物品栏的空位。
 */
export const START_ITEMS: Record<string, Record<number, [item: number, count: number][]>> = {
  n01: { 0: [[156, 2]], 1: [[156, 2]] },
};

export function addStartItems(stage: string, classId: number, slots: number[]) {
  for (const [item, count] of START_ITEMS[stage.toLowerCase()]?.[classId] ?? []) {
    let have = slots.filter((s, k) => k >= EQUIP_SLOTS && s === item).length;
    for (const k of BAG_SLOTS) {
      if (have >= count) break;
      if (slots[k]) continue;
      slots[k] = item;
      have++;
    }
  }
}

/** 走进回合结束才生效的区域时的提示（不算触发剧情，还能撤销移动） */
const AREA_HINT = '回合结束时生效';
/** 教学提示里不改局面的事件 */
const SOFT_EVENTS = new Set<BattleEvent['type']>(['say', 'narrate', 'objective', 'subtitle', 'focus', 'wait', 'sound', 'message']);

export type BattleEvent =
  | { type: 'say'; uid: number | null; speaker: string; text: string }
  | { type: 'narrate'; text: string }
  | { type: 'objective'; lines: string[] }
  | { type: 'phase'; side: Side; turn: number }
  /** ambush：埋伏的人现身，或开打后敌方新冒出来（重制版插播「伏兵」短曲用） */
  | { type: 'appear'; uid: number; x: number; y: number; ambush?: boolean }
  /** 剧情里退场或埋伏（离开地图，不算战败） */
  | { type: 'leave'; uid: number }
  /** 二选一：伏兵号令（EXE 0x407af3：AI 模式 9 的单位行动时弹出）。选第一项时调用 signal() */
  | { type: 'ask'; prompt: ExePrompt }
  /** 剧情选项（扩展包指令 120）：选好后调用 answer() */
  | { type: 'choice'; choice: ChoiceRequest }
  /** 选人（剧本指令 27，见 PickRequest）：选好后调用 choose() */
  | { type: 'pick'; pick: PickRequest }
  /** script：剧本让人走位（指令 17 / 116），连着几个一起走【新】 */
  | { type: 'move'; uid: number; path: Cell[]; facing: number; script?: boolean }
  | { type: 'face'; uid: number; facing: number }
  /** 普通攻击与技能：cell 为施放点，area 为作用范围，hits 为每个受到攻击的单位的结算（回复/集气技为空） */
  | { type: 'attack'; uid: number; skill: SkillDef; cell: Cell; area: Cell[]; facing: number; hits: { uid: number; result: HitResult }[]; counter: boolean }
  | { type: 'hp'; uid: number; hp: number; mp: number; delta: number; /** 气的变化（回复时弹黄字） */ mpDelta?: number; text?: string }
  | { type: 'status'; uid: number; text: string }
  /** 换了职业（扩展包指令 102）：重画人物、状态条 */
  | { type: 'look'; uid: number; classId: number }
  | { type: 'defend'; uid: number; on: boolean }
  | { type: 'die'; uid: number }
  | { type: 'message'; text: string }
  /** 夺渡口【新】：渡口换了主人（画面重画渡口颜色） */
  | { type: 'ferry'; zone: number; owner: FerrySide }
  | { type: 'subtitle'; text: string }
  /** 剧情演出（扩展包指令 109–113【新】）：只放画面，不改战斗状态 */
  | { type: 'uproot'; cells: { x: number; y: number }[] }
  /** 指令 127 打开封死的格子（门板消失）【新】 */
  | { type: 'unseal'; cells: { x: number; y: number }[] }
  /** 剧本临时摆路障（指令 129，盘陀路）：这些格子被路障堵住，画面上摆 tile 号地上物【新】 */
  | { type: 'seal'; cells: { x: number; y: number }[]; tile?: number }
  | { type: 'flourish'; uid: number; facing: number }
  | { type: 'shot'; uid: number; x: number; y: number; facing: number; target?: number; text: string; /** 火炮（剧情炮击，不结算伤害） */ cannon?: boolean }
  | { type: 'act'; uid: number; action: 'attack' | 'hurt' | 'defend'; facing: number }
  | { type: 'tint'; tint: string }
  /** 火势蔓延【新】：现在正在烧的全部格子（画面照这份同步） */
  | { type: 'fire'; cells: Cell[] }
  /** 黑尘 / 怪风【新】（还道村玄女庙，指令 126）：以 (x, y) 为中心、radius 格内的画面效果 */
  | { type: 'gust'; x: number; y: number; radius: number; style: 'dust' | 'wind' }
  | { type: 'focus'; x: number; y: number }
  | { type: 'wait'; ms: number }
  /** 换头像（扩展包指令 114【新】）：本关里这个职业的对白、面板改用包里的另一张图；file 空 = 恢复 */
  | { type: 'portrait'; classId: number; file: string }
  /** 原版音效（Sound/ 里的名字，不含扩展名） */
  | { type: 'sound'; name: string }
  /** 剧情换背景曲（扩展包指令 134【新】，负责人 2026-11-25：只在关键剧情用）：tracks 新歌单（空 = 不换），sting 先插播的短曲 */
  | { type: 'bgm'; tracks: string[]; sting?: string }
  | { type: 'pickup'; uid: number; x: number; y: number; item: number }
  /** 地上新冒出一个宝箱【新】（好汉聚义刷宝箱、小头目掉药） */
  | { type: 'chest'; x: number; y: number; item: number }
  /** 好汉聚义：缩圈时圈外的宝箱消失 */
  | { type: 'chestGone'; x: number; y: number }
  /** 毒圈变了【新】（好汉聚义）：现在的圈和下一个圈 */
  | { type: 'zone'; zone: Zone; next: Zone | null }
  | { type: 'end'; result: 'won' | 'lost'; text: string }
  /** 蹴鞠【新】：球滚过 path 停在 (x, y)；result 见 BallResult；by = 拦下球的人；score = 进球后的比分 */
  | { type: 'ball'; path: Cell[]; x: number; y: number; result: BallResult['kind'] | 'place'; by?: number; text?: string; score?: Record<Team, number> };

/** 蹴鞠的场上状态（docs/game-design.md §15.25） */
export interface CujuState {
  rules: CujuRules;
  ball: Cell;
  score: Record<Team, number>;
  /** 本方回合里球被对方拦下：这回合球踢不动了（还能走位） */
  locked: boolean;
  /** 出界或进球：本方回合已经结束 */
  over: boolean;
  /** 开球站位（进球后双方回到这里） */
  starts: Record<number, { x: number; y: number; facing: number }>;
  /** AI 用的分工：守门、后卫、前锋 */
  roles: Record<number, 'keeper' | 'back' | 'forward'>;
}

/** 踢球预览：命中率、必杀率、命中 / 必杀 / 踢偏时大约踢几格，以及正中时球会怎么走 */
export interface KickPreview {
  hit: number;
  crit: number;
  distance: number;
  critDistance: number;
  missDistance: number;
  line: BallResult;
}

export interface GroundItem {
  x: number;
  y: number;
  item: number;
  /** ACT 里标了"开局隐藏"的宝物：地图上不画，但照样能拾（原版只清掉显示标志 0x2，仍挂在格子上，0x4033e8 → 0x40c240） */
  hidden: boolean;
}

/** 胜利条件只看回合数、原版文字又容易误解的关卡，胜利条件后面补一句回合提示（见 objectiveHint）【新】 */
export const TURN_HINT_STAGES = ['N13'] as const;

/**
 * 胜负条件里的区域（格子坐标，含两端）【新：画在小地图和地图上】。
 * goal = 某人进入就过关（指令 29，如 N01 王母、N12 晁蓋、N-add16 主角的撤退出口）；
 * danger = 某人进入就判负（指令 30，如 N13 何濤、N-add03 嘍囉逃走的出口）。
 * trap = 写了字、要敌人走进去的区域（登州山射虎的窝弓：老虎踩着就中箭）【新】，换一种颜色，免得和要我方走到的格子混在一起。
 * chars 是要进去的角色号（劫法场这类要几个人都到的，列出全部）。
 */
/**
 * 抢囚车【新】（法场劫人，负责人 2026-11-28，§15.9）：uid 是坐在囚车上的人（绑着、不能行动、不挨打），沿 route 一格格走。
 * 我方回合（我方 + 友军）结束时，车旁一格（周围 8 格）里我方 + 友军比敌人多，就往终点推 min(多出的人数, forward) 格；
 * 敌方回合结束时敌人多，就往起点拉回 min(多出的人数, back) 格；一样多不动。下一格站着敌人（或不相干的人）就停住，
 * 站着自己人就和他换位置。推到终点设上 flag（剧本里接 { flag } 区块过关）。
 */
export interface CartInput {
  uid: number;
  route: Cell[];
  forward: number;
  back: number;
  flag: number;
  /** 终点旁写的字（默认「终点」） */
  label?: string;
}

/** 囚车现在的情形（画面、AI 用） */
export interface CartView {
  uid: number;
  route: readonly Cell[];
  /** 车在 route 的第几格 */
  at: number;
  /** 车旁一格里我方 + 友军、敌人的人数 */
  ours: number;
  foes: number;
}

export interface ObjectiveZone {
  /** ferryOurs / ferryFoe：夺渡口的渡口（我方 / 敌方占着）【新】 */
  kind: 'goal' | 'danger' | 'trap' | 'ferryOurs' | 'ferryFoe';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  chars: number[];
  /** 区域旁写的字；没有时按 kind（撤退 / 敌逃） */
  label?: string;
  /** 在场的我方全都要进去（区域触发 side all）【新】 */
  all?: boolean;
}

/** 条件树里"选定某人（4）且坐标在范围内（5–10）"的部分 → 矩形；"或"的两边各算一个 */
export function condZones(c: PasCond): { char: number; x1: number; y1: number; x2: number; y2: number }[] {
  if ('op' in c && c.op === 'or') return [...condZones(c.a), ...condZones(c.b)];
  const leaves: { type: number; arg: number }[] = [];
  const walk = (n: PasCond): boolean => ('op' in n ? n.op === 'and' && walk(n.a) && walk(n.b) : (leaves.push(n), true));
  if (!walk(c)) return 'op' in c ? [...condZones(c.a), ...condZones(c.b)] : [];
  const sel = leaves.find((l) => l.type === 4);
  if (!sel) return [];
  const r = { char: sel.arg, x1: 0, y1: 0, x2: 0xffff, y2: 0xffff };
  for (const l of leaves) {
    if (l.type === 5) r.x1 = r.x2 = l.arg;
    else if (l.type === 6) r.y1 = r.y2 = l.arg;
    else if (l.type === 7) r.x1 = l.arg;
    else if (l.type === 8) r.y1 = l.arg;
    else if (l.type === 9) r.x2 = l.arg;
    else if (l.type === 10) r.y2 = l.arg;
  }
  return [r];
}

/** 条件树里「标志设上」（条件 100）的标志号，只看 and 连着的叶子 */
function flagLeaves(c: PasCond): number[] {
  if ('op' in c) return c.op === 'and' ? [...flagLeaves(c.a), ...flagLeaves(c.b)] : [];
  return c.type === 100 ? [c.arg] : [];
}

export interface StageInput {
  /** 酒店请客【新】（src/rules/feast.ts）：开场时在场的我方全员加这些增益 */
  feast?: Buff[];
  /**
   * 等级调整【新】（负责人 2026-11-29，主菜单「等级调整」）：直接定我方、敌方的平均等级（不填 = 默认）。开场先按规则定好每个人的等级
   * （存档、归队补级、入队等级、敌人兵将区间与保底），再算出默认平均等级和设定值差几级，整方每个人都加减这么多，最低 1 级；
   * 我方 = 我方好汉和友军（平均按我方出战好汉算），敌方含开场就建好的援军、埋伏。装备、药品不变。
   * 加上的级数记在 Unit.levelShift，结算存档时减回去（campaign.ts recordResult），免得一关关累加
   */
  levelTarget?: { player?: number; enemy?: number };
  /** 仅战斗敌人：最终等级按实际参战好汉均级限制到兵种区间。 */
  enemyRanks?: Record<number, EnemyRank>;
  /** 本关单位体力倍率：ACT索引→倍率。 */
  hpMultipliers?: Record<number, number>;
  /** 观战演员的ACT索引，不参与战斗。 */
  spectators?: number[];
  /** 潜行关【新】：哨兵的 ACT 索引 → 警戒半径（格子步数，不看墙）。我方有人进了半径就被发现，见 Battle.checkSpotted */
  watchers?: Record<number, number>;
  /** 哨兵认得的职业（ACT 索引 → 职业号），这些人进了范围不算被发现【新】 */
  watchTrust?: Record<number, number[]>;
  /** 认得人的哨兵会盘问【新】（石秀探庄巡庄庄客）：认得的人进了警戒范围不算被发现，但被拦下盘问，这回合剩下的行动作废（每回合每个哨兵对每人只盘问一次） */
  watchQuestion?: number[];
  /** 潜行关【新】：AI 13 巡逻的路线（ACT 索引 → 依次走过的格子，走完回到第一个） */
  patrols?: Record<number, { x: number; y: number }[]>;
  /** 潜行关【新】：被发现后没在期限内打倒发现的人就判负；flag：被发现时设上的剧本标志 */
  stealth?: { lose: string; flag?: number; walls?: boolean; hide?: [number, number, number, number][] };
  /** 起疑的哨兵【新】（时迁盗甲）：ACT 索引 → 起疑半径 r（警戒半径外、r 以内先起疑）、起疑 / 消疑时说的话、惊醒就输的旁白 */
  suspects?: Record<number, { r: number; say?: string[]; calm?: string[]; wake?: string }>;
  /** 扩展包 map.seal 封死的格子（打开的记在 Battle.unsealed，读档 / 倒流时据此恢复）【新】 */
  sealed?: { x: number; y: number; /** 画面上摆的地上物（路障），不填就是地图本来的图块（门板） */ tile?: number }[];
  /** 囚车外观的 ACT 序号，只影响表现。 */
  prisonCarts?: number[];
  /** 城楼【新】（三打祝家庄，负责人 2026-11-25）：站在这些格子上的敌人，射程 ≥ 2 的普通攻击和招式射程再加 bonus 格 */
  towers?: { cells: { x: number; y: number }[]; bonus: number };
  /** 会水的人（单位序号）：深水能走；人在水里谁都打不着，自己也不能攻击、用技能【新】（轰天雷，负责人 2026-11-28） */
  waders?: number[];
  /** 炮位：火炮技（skill.cannon）只有站在这些格子上才能放；gunner = 守这门炮的炮手（单位序号），他倒下炮架就算推翻【新】（轰天雷） */
  cannons?: { x: number; y: number; gunner?: number }[];
  /** 抢囚车【新】（法场劫人，负责人 2026-11-28）：见 CartInput */
  cart?: CartInput;
  /** 攻庄【新】（三打祝家庄，§15.34）：庄门、门卫、囚车、挠钩拖人 */
  siege?: SiegeInput;
  /** 夺渡口【新】（白龙庙，src/rules/ferry.ts） */
  ferries?: FerryInput;
  /** 火势蔓延【新】（rules.fire 换成格子号，见 src/rules/fire.ts） */
  fire?: FireInput;
  name: string;
  /** 过关奖励银子；不写时按关卡名查 STAGE_CLEAR_GOLD（扩展包关卡用 rewards.gold） */
  clearGold?: number;
  board: Board;
  units: ActUnit[];
  /** 剧本区块（原版关卡来自 gamedata/stages，文字已是简体） */
  blocks: PasBlock[];
  /** 关卡特例规则（增援提前、全灭要连增援一起算等，见 StageRules） */
  rules?: StageRules;
  data: GameData;
  seed?: number;
  /** 文字转换（繁→简等），用于原版字符串以外的名字 */
  text?: (s: string) => string;
  /** 前面关卡延续下来的我方人物（按角色号） */
  party?: Map<number, Member>;
  /** 新入伙的我方人物的入队等级（当前队伍的平均等级，见 campaign.ts joinLevel）；不低于剧本等级 */
  joinLevel?: number;
  /** .pab 文件头：城镇号、下一关 */
  header?: PasHeader;
  /**
   * 扩展包【新】：AI 优先用还没用过的这些技能（角色号 → 技能号）。如老虎的一扑、一掀、一剪要轮着用，
   * 三招都用过才触发"气势减半"（docs/game-design.md §15.3）。
   */
  aiPrefer?: Record<number, number[]>;
  /** 扩展包【新】：单位显示的名字（ACT 序号 → 名字），不填用职业名 */
  names?: Record<number, string>;
  /** 本关临时会的技能（单位序号 → 技能号）【新】 */
  extraSkills?: Record<number, number[]>;
  /** 蹴鞠外传【新】：有这一项就是蹴鞠关（攻击只能踢球，见 cuju.ts） */
  cuju?: CujuRules;
  /** 伪装【新】：开场伪装的人（ACT 索引）；被识破时设上 flag；seers = 看得穿伪装的人（ACT 索引 → 警戒半径，只看正前方，他认得的人 watchTrust 不算） */
  disguise?: { units: number[]; flag?: number; seers?: Record<number, number>; moves?: Record<number, number> };
  /** 酒席【新】（杯酒救铁牛）：flag 没设上之前，我方出手时目标身边 sight 格内有醒着的敌人就设上 flag */
  banquet?: { flag: number; sight: number };
  /** 劝酒【新】：ACT 索引 → 推辞几次、麻翻几回合、只喝谁劝的（职业号） */
  drinks?: Record<number, { refuse: number; turns?: number; by?: number[]; light?: boolean }>;
  /** 劝酒时说的话（单位序号 → 台词，轮着说）【新】 */
  toasts?: Record<number, string[]>;
  /** 好汉聚义（吃鸡，§15.31）【新】：规则，和各单位的阵营号（ACT 序号 → 阵营；参赛好汉各自一号，小头目共用 NPC_TEAM） */
  royale?: { rules: RoyaleRules; teams: Record<number, number> };
  /** 分阶段的胜负条件【新】（扩展包 goals）：按剧本标志随时重算，见 Battle.syncGoals */
  goals?: BattleGoal[];
}

/**
 * 攻庄【新】（三打祝家庄，负责人 2026-11-25，docs/game-design.md §15.34）。
 * 庄门：门板格子（map.seal 封死）上站一个不会动的敌人「门」（door，体力固定 hp），挡住我方；敌人可以从关着的门里穿过、不能停在门上。
 * 门被打到 0，或者这座门的门卫（guards）都不在场了、回合结束时我方有人站在门里侧（inner），门就打开（unseal，门板去掉），不再关上；设上 flag。
 * 门卫不受墙外（y > wallY）的人伤害。挠钩（snare.skills）打中体力 pct% 以下的我方好汉（spare 除外），当场拖进一辆空囚车（carts），
 * 囚车旁刷出一组看守（cartGuards 里还没在场的一组）；我方或友军走到囚车旁边就放出来。
 */
export interface SiegeInput {
  gates: { door: number; cells: Cell[]; guards: number[]; inner: Cell[]; flag?: number; name: string }[];
  hp: number;
  wallY: number;
  carts: Cell[];
  cartGuards: number[][];
  snare?: { skills: number[]; pct: number; spare: number[] };
}

/** 一个阶段的胜负条件：if 的标志都设上、unless 的都没设上时有效；win / lose 各取最后一个有效且写了这一项的（空数组 = 不显示），hint 列出全部有效的 */
export interface BattleGoal {
  if: number[];
  unless: number[];
  win?: string[];
  lose?: string[];
  hint?: string[];
}

const GOAL_LABEL = { win: '胜利条件：', lose: '失败条件：', hint: '提示：' } as const;

/**
 * 选人（剧本指令 27，EXE 0x411d38 置标志 0x100 → 玩家在地图上点一个我方人物 0x405d10 → 0x40de90 让其余我方、友军全部退场）。
 * 原版只出现在三关：Train1/Train2 选一人与王進过招，N-add15 主角先退场、选一人和主角一起断后（主角随后被剧本点名回到场上）。
 */
/** 剧情选项（扩展包指令 120） */
export interface ChoiceRequest {
  prompt: string;
  options: { label: string; flag: number }[];
}

export interface PickRequest {
  /** 面板标题（原版旁白"請選擇留下的人"；训练关原版没有提示，用重制版的文字） */
  prompt: string;
  /** 可以选的人（在场、活着的我方人物） */
  candidates: number[];
  /** 不用选也一定出战的人（N-add15 的主角），只用来显示 */
  required: number[];
  /** 要选几个人（原版点一个人就定了，所以是 1） */
  count: number;
  /** 默认选中的人：等级最高的 */
  recommended: number[];
  /** 没选上的人留在场上观战（叫阵晁家庄单挑）【新】 */
  watch?: boolean;
}

/** 时光倒流最多能回到几个回合之前（记录最近几个我方回合开始时的状态）【新】 */
export const REWIND_TURNS = 2;

export type ExpSource = 'hit' | 'counter' | 'taken' | 'dodge' | 'heal' | 'item' | 'rest' | 'kill' | 'team';

/** 被绑（指令 103）的昏迷回合数：足够大，等剧本 104 解开 */
const BOUND_TURNS = 9999;

/** 哨兵盘问时说的话（石秀探庄） */
const QUESTIONS = ['站住！卖柴的，你往哪里去？', '兀那汉子，哪里来的？把担子放下看看！', '卖柴的，这条路不许乱走！', '你是哪个村的？怎地面生？']

/** Battle.occupancy 建的表：格子编号 → 站在那里的人（和他在 units 里的次序） */
export type Occupancy = Map<number, { t: Unit; i: number }[]> & { self?: { t: Unit; i: number } };

/** 连环马（Battle.refreshChains，负责人 2026-11-28）：菱形半径、第一匹邻马的加成、每多一匹、封顶（百分比）、倒下时绊住紧挨着的马移动几格 */
export const CHAIN_RADIUS = 4, CHAIN_FIRST = 30, CHAIN_EACH = 5, CHAIN_CAP = 60, CHAIN_TRIP = 3;
/** 连环分担【新】（负责人 2026-11-28）：连环马挨打时，4 格内每匹别的连环马替它挨 10%，最多 5 匹（50%）；分担的马撞不死（至少留 1 点） */
export const CHAIN_SHARE = 10, CHAIN_SHARE_MAX = 5;
const CHAIN_SOURCE = '连环马';

export class Battle {
  readonly spectators: ReadonlySet<number>;
  /** 潜行关的哨兵：uid → 警戒半径【新】 */
  readonly watchers: ReadonlyMap<number, number>;
  private readonly watchTrust: ReadonlyMap<number, number[]>;
  private readonly watchQuestion: ReadonlySet<number>;
  /** 看得穿伪装的人：uid → 警戒半径【新】 */
  private readonly seers: ReadonlyMap<number, number>;
  private readonly disguiseFlag?: number;
  /** 这一关有伪装（单位伪装或看得穿的人）【新】 */
  private readonly hasDisguise: boolean;
  /** 「哨兵:被盘问的人」→ 盘问的回合；盘问过以后两回合内放行 */
  private questioned = new Map<string, number>();
  private readonly patrols: Map<number, { x: number; y: number }[]>;
  private readonly stealth?: { lose: string; flag?: number; walls?: boolean; hide?: [number, number, number, number][] };
  /** 起疑的哨兵（uid → 起疑半径、台词、惊醒就输）【新】 */
  private readonly suspects: ReadonlyMap<number, { r: number; say?: string[]; calm?: string[]; wake?: string }>;
  /** 起了疑的哨兵：uid → 他看见动静的那一格（轮到他时走过去查看；学鼠叫消掉）【新】 */
  alerts: Record<number, Cell> = {};
  /** 被学鼠叫哄过去的哨兵：uid → 哪一回合（这一回合里不再起疑，警戒范围里照样发现）【新】 */
  private calmed: Record<number, number> = {};
  private readonly banquet?: { flag: number; sight: number };
  private readonly drinks: ReadonlyMap<number, { refuse: number; turns?: number; by?: number[]; light?: boolean }>;
  private readonly toasts: ReadonlyMap<number, string[]>;
  /** 劝酒【新】：已经推辞过几次（uid → 次数） */
  private refused: Record<number, number> = {};
  /** 被蒙汗药麻翻、还没醒的人（醒来时提示、触发 did wake） */
  private drugged = new Set<number>();
  /** 发现了我方的哨兵：uid → 要在第几回合的我方回合结束前打倒他（否则判负），即发现时的下一回合【新】 */
  spotters: Record<number, number> = {};
  readonly prisonCarts: ReadonlySet<number>;
  /** 火势蔓延【新】（火烧草料场） */
  readonly fire?: Fire;
  readonly name: string;
  /** .pab 文件头（城镇号、下一关）；没有剧本时为 undefined */
  readonly header?: PasHeader;
  readonly board: Board;
  readonly data: GameData;
  readonly rng: Rng;
  readonly units: Unit[] = [];
  readonly items: GroundItem[] = [];
  /** 蹴鞠关的场上状态；不是蹴鞠关为 null */
  cuju: CujuState | null = null;
  /** 好汉聚义的场上状态（毒圈、出局顺序）；不是吃鸡关为 null */
  royale: RoyaleState | null = null;
  readonly royaleRules?: RoyaleRules;
  /** 吃鸡：地图上最大的一块可走区域（刷宝箱、挑圆心用） */
  private royaleArea: Cell[] = [];
  turn = 0;
  phase: Side = 'player';
  turnLimit = 0;
  /** 正在做回合结束的检查（atTurnEnd 的区域）【新】 */
  private turnEndCheck = false;
  /** 正在求值的 cond 区块写了 atTurnEnd【新】 */
  private condAtTurnEnd = false;
  /** 回合结束才生效的区域已经提示过的「区块:回合」【新】 */
  /** 正在结算的这一步移动走过的格子（区域触发 pass 用）【新】 */
  private passed: { uid: number; path: Cell[] } | null = null;
  private areaHinted = new Set<string>();
  /** 正在执行教学提示（did 区块）【新】 */
  private teaching = false;
  /** 教学提示里只是说话的事件：不让这次移动锁住撤销【新】 */
  private soft = new WeakSet<BattleEvent>();
  status: 'playing' | 'won' | 'lost' = 'playing';
  objectives: string[] = [];
  private readonly goals?: BattleGoal[];
  private blocks: PasBlock[];
  private fired = new Set<number>();
  /** 剧本放的火（指令 124，只是画面，不挡路、不烧人）【新】 */
  private blaze: Cell[] = [];
  /** 潜行结束【新】（智取无为军：骗开大门以后，指令 125）：哨兵不再警戒、发现也不再判负 */
  private stealthOver = false;
  /** 剧本换过的背景曲歌单（指令 134）；null = 用关卡本来的 */
  bgm: string[] | null = null;
  private sealed: { x: number; y: number; tile?: number }[] = [];
  /** 剧本临时摆的路障（指令 129，盘陀路）：跟着倒流、读档保存【新】 */
  private trapSeals: { x: number; y: number; tile?: number }[] = [];
  /** 已打开的封死格子（y * 宽 + x） */
  private unsealed = new Set<number>();
  /** 敌人的兵 / 将（enemyRanks）：发号乱敌（指令 132）只挑兵 */
  private readonly ranks = new Map<number, EnemyRank>();
  /** 攻庄【新】 */
  readonly siege?: SiegeInput;
  /** 夺渡口【新】 */
  readonly ferries?: FerryInput;
  ferry?: FerryState;
  /** 门：单位 → 第几座门 */
  private readonly doors = new Map<number, number>();
  /** 门卫 */
  private readonly gateGuards = new Set<number>();
  /** 开场的站位和 AI（respawn 重新刷出时用） */
  private readonly homes = new Map<number, { x: number; y: number; ai: Unit['ai'] }>();
  /** 城楼格子（y * 宽 + x）和射程加成【新】 */
  readonly towerCells: ReadonlySet<number>;
  /** 会水的人（uid）【新】 */
  private readonly waders: ReadonlySet<number>;
  /** 炮位【新】 */
  private readonly cannons: readonly { x: number; y: number; gunner?: number }[];
  private readonly towerBonus: number;
  /** 抢囚车【新】：配置和车在路线上的位置 */
  readonly cart: CartInput | undefined;
  private cartAt = 0;
  /** 剧本区块是否已经触发过（试打工具用） */
  hasFired(index: number) {
    return this.fired.has(index);
  }
  /** 剧本指令 27 设置的全局标志（EXE 0x411d38，条件 3 读取）：选人期间为 true，选完清掉 */
  private scriptFlag = false;
  /** 等待玩家选人（指令 27）；选完为 null */
  pendingPick: PickRequest | null = null;
  /** 剧情选项（指令 120）等玩家选：选好后调用 answer() */
  pendingChoice: ChoiceRequest | null = null;
  /** 因为没被选上而退场的人（不出战，不分全队经验，下一关照常归队） */
  private benched = new Set<number>();
  /** 单挑选人（指令 27 的 keep）【新】：本关上过场的人；当前出战的人和他原来站的格子（下一次选人前走回去观战）；这次选上的人要走到哪 */
  private fought = new Set<number>();
  private duelist: { uid: number; x: number; y: number } | null = null;
  private pickTo: { x: number; y: number } | null = null;
  /** 当前回合参数（条件 0：第 N + 1 回合开始时为 N） */
  private turnParam = -1;
  /** 扩展包剧本的标志（指令 103 设上，条件 100 / 101 判断有没有）【新】 */
  private flags = new Set<number>();
  private pendingDeaths: number[] = [];
  /** 提前了的回合增援区块：区块序号 → 新的回合参数（stage-tune 的 rushOnDeath）【新】 */
  private turnAt: Record<number, number> = {};
  readonly tune?: StageRules;
  /** 本关累计的全队经验（击倒经验的 35%），胜利后结算 */
  teamExp = 0;
  /** 开场时是敌人的单位（poolLeftoverExp 用） */
  private readonly foesAtStart = new Set<number>();
  /** 收手时已经给身边的我方算过击败经验的单位 */
  private credited = new Set<number>();
  /** 敌人最后一次被我方哪个人打到（收手时算谁打倒的，指令 121 的 reward）【新】 */
  private lastHitBy: Record<number, number> = {};
  /** 过关奖励的银子（胜利时按地图名给，见 gold.ts），关卡结束时记进战役 */
  clearGold = 0;
  private clearGoldOverride?: number;
  private tr: (s: string) => string;
  private out: BattleEvent[] = [];
  /** 开场时有我方人物（纯过场的 Act 关卡没有，不做全军覆没判定） */
  private hadPlayers: boolean;
  /** 开局站在地面以外的场外占位单位（见构造函数） */
  private readonly offstage = new Set<number>();
  /** ACT 的编组号 → 单位（剧本用 1000 + 编组号指定单位） */
  private groups = new Map<number, number>();
  /** 埋伏中的单位（EXE 标志 0x40000，AI 模式 6/9）：剧本点名不会让它们登场 */
  private ambushers = new Set<number>();
  /** 时光倒流：最近 REWIND_TURNS 个我方回合开始时的完整状态（JSON，不含随机数状态），旧的在前【新】 */
  private history: { turn: number; state: string }[] = [];
  /** 每个单位出手用过的技能号（按顺序，含普通攻击和反击），扩展包的 used 触发用 */
  private used: Record<number, number[]> = {};
  /** 刚做过、还没判过 did 触发的操作（教学关，§15.26）；判完就清空，不进存档 */
  private didQueue: { uid: number; action: DidAction; item?: number }[] = [];
  /** 扩展包：AI 优先用的技能（StageInput.aiPrefer） */
  private readonly aiPrefer: Record<number, number[]>;

  private feast?: Buff[];
  /** 这一关开场加了请客的增益（打赢后存档里的请客才清掉） */
  readonly feastUsed: boolean;
  constructor(input: StageInput) {
    this.feast = input.feast;
    this.feastUsed = !!input.feast?.length;
    this.spectators = new Set(input.spectators ?? []);
    this.watchers = new Map(Object.entries(input.watchers ?? {}).map(([k, v]) => [Number(k), v]));
    this.watchTrust = new Map(Object.entries(input.watchTrust ?? {}).map(([k, v]) => [Number(k), v]));
    this.watchQuestion = new Set(input.watchQuestion ?? []);
    this.seers = new Map(Object.entries(input.disguise?.seers ?? {}).map(([k, v]) => [Number(k), v]));
    this.disguiseFlag = input.disguise?.flag;
    this.hasDisguise = !!input.disguise;
    this.patrols = new Map(Object.entries(input.patrols ?? {}).map(([k, v]) => [Number(k), v]));
    this.stealth = input.stealth;
    this.suspects = new Map(Object.entries(input.suspects ?? {}).map(([k, v]) => [Number(k), v]));
    this.banquet = input.banquet;
    this.goals = input.goals?.length ? input.goals : undefined;
    this.drinks = new Map(Object.entries(input.drinks ?? {}).map(([k, v]) => [Number(k), v]));
    this.toasts = new Map(Object.entries(input.toasts ?? {}).map(([k, v]) => [Number(k), v]));
    this.sealed = input.sealed ?? [];
    this.prisonCarts = new Set(input.prisonCarts ?? []);
    this.towerCells = new Set((input.towers?.cells ?? []).map((c) => c.y * input.board.width + c.x));
    this.towerBonus = input.towers?.bonus ?? 0;
    this.waders = new Set(input.waders ?? []);
    this.cannons = input.cannons ?? [];
    this.cart = input.cart?.route.length ? input.cart : undefined;
    this.siege = input.siege;
    this.ferries = input.ferries;
    input.siege?.gates.forEach((g, i) => {
      this.doors.set(g.door, i);
      for (const id of g.guards) this.gateGuards.add(id);
    });
    if (input.fire) this.fire = new Fire(input.fire, input.board);
    this.name = input.name;
    this.clearGoldOverride = input.clearGold;
    this.header = input.header;
    this.board = input.board;
    this.data = input.data;
    this.rng = new Rng(input.seed);
    this.blocks = input.blocks;
    this.tr = input.text ?? ((s) => s);
    this.aiPrefer = input.aiPrefer ?? {};
    this.tune = input.rules;
    for (const a of input.units) if (a.side === 'enemy') this.foesAtStart.add(a.index);
    // 开场时我方的等级（与下面逐个建单位时同一算法），用来给敌人等级保底
    const playerLevel = (a: ActUnit) => {
      const kept = input.party?.get(a.type);
      return kept?.level ?? Math.max(1, a.level, input.joinLevel ?? 0);
    };
    const fighters = input.units.filter((a) => a.side === 'player' && !this.spectators.has(a.index) && !this.prisonCarts.has(a.index) && this.board.onGround(a.x,a.y) && this.data.classes[a.type]?.skills.length);
    // 归队补级【新】（负责人 2026-11-25）：好几章没出场的老队员（如三打祝家庄才回来的吴用）还是离队时的等级，
    // 存档里的等级低于本场我方较高一半人的平均 − CATCH_UP_GAP 的，开场抬到这条线（经验清零）；新入伙的人另按 joinLevel
    // 基准取等级较高的一半人的平均：好几个老队员一起归队时（如劫法场的晁盖、三阮、刘唐、白胜，离队时 28 级），
    // 按全场平均会被他们自己拉低，补不上来（负责人 2026-11-29）
    const raw = fighters.map(playerLevel).sort((a,b)=>b-a);
    const top = raw.slice(0, Math.ceil(raw.length/2));
    const catchUp = top.length ? Math.round(top.reduce((sum,n)=>sum+n,0)/top.length) - CATCH_UP_GAP : 0;
    const keptLevel = (kept: { level: number }) => Math.max(kept.level, catchUp);
    const mine = fighters.map((a) => { const kept = input.party?.get(a.type); return kept ? keptLevel(kept) : playerLevel(a); });
    const heroAverage = mine.length ? mine.reduce((sum,n)=>sum+n,0)/mine.length : 0;
    const floor = enemyFloor(mine);
    // 主菜单等级调整（levelTarget）：我方默认平均 = 本场出战好汉的平均（与归队补级后的等级一致），敌方默认平均 = 全部敌人（含援军）的平均
    const target = input.cuju || input.royale ? undefined : input.levelTarget;
    const ours = mine.length ? mine : input.units.filter((a) => a.side === 'player' && this.data.classes[a.type]).map((a) => { const kept = input.party?.get(a.type); return kept ? keptLevel(kept) : playerLevel(a); });
    const playerShift = target?.player !== undefined && ours.length ? Math.round(target.player - ours.reduce((x, y) => x + y, 0) / ours.length) : 0;
    const enemyBase = (a: ActUnit) => {
      const rank = input.enemyRanks?.[a.index];
      return rank && heroAverage > 0 && ENEMY_LEVEL.floor ? relativeEnemyLevel(a.level, heroAverage, rank) : a.level > 1 ? Math.max(a.level, floor) : Math.max(1, a.level);
    };
    const foes = input.units.filter((a) => a.side === 'enemy' && this.data.classes[a.type]).map(enemyBase);
    const foeShift = target?.enemy !== undefined && foes.length ? Math.round(target.enemy - foes.reduce((x, y) => x + y, 0) / foes.length) : 0;
    for (const a of input.units) {
      if (a.side === 'object') {
        if (a.type > 0 && a.type <= this.data.items.length) this.items.push({ x: a.x, y: a.y, item: a.type, hidden: (a.flags & 0xff) !== 0 });
        continue;
      }
      if (a.side === 'unknown') continue;
      const cls = this.data.classes[a.type];
      if (!cls) continue;
      const slots = cls.defaultItems.slice(0, 7);
      while (slots.length < SLOT_COUNT) slots.push(0);
      a.items.forEach((id, k) => id && (slots[k] = id));
      // 原版会按ACT调高；重制版已有好汉保持存档等级、经验和装备，不再强制抬级。
      const kept = a.side === 'player' ? input.party?.get(a.type) : undefined;
      if (kept) {
        slots.splice(0, slots.length, ...kept.slots);
        while (slots.length < SLOT_COUNT) slots.push(0); // 旧存档只有 7 格
      } else if (a.side === 'player') addStartItems(input.name, a.type, slots);
      const forge = slots.map((_, k) => kept?.forge?.[k] ?? 0);
      // 新入伙的人（之前没出现过）按当前队伍的平均等级入队，不低于剧本等级【新】
      const join = a.side === 'player' && !kept ? (input.joinLevel ?? 0) : 0;
      // 正式战斗用兵/将相对区间；无角色策略的旧自定义输入仍保留原有等级保底。
      const rank = input.enemyRanks?.[a.index];
      if (rank) this.ranks.set(a.index, rank);
      const baseLevel = a.side === 'enemy' && rank && heroAverage > 0 && ENEMY_LEVEL.floor
        ? relativeEnemyLevel(a.level, heroAverage, rank)
        : (kept ? keptLevel(kept) : undefined) ?? (a.side === 'enemy' && a.level > 1 ? Math.max(a.level, floor) : Math.max(1,a.level,join));
      const exp = kept && keptLevel(kept) > kept.level ? 0 : kept?.exp ?? 0;
      const level = Math.max(1, baseLevel + (a.side === 'enemy' ? foeShift : playerShift));
      // ACT 读入（EXE 0x4032cc 起）：flags 低字节非 0 → 隐藏（0x20000）；模式 7 → 隐藏并改为 0；模式 6/9 → 埋伏（0x40000）
      let mode = a.flags >> 8;
      let hidden = (a.flags & 0xff) !== 0;
      if (mode === 7) {
        mode = 0;
        hidden = true;
      }
      // 起始格在地面以外（越界或地表图块号为 0）的单位当作场外占位，开局不登场【新】：
      // 原版 Act9-1 的 ACT 里有两条主角记录摆在 (0,0)，那一格没有地面，剧本也没有点名，重制版原样摆出来就悬在地图外的黑底上。
      // 仍保留单位本身，剧本点名时由 appear() 挪到最近的可通行空格
      const offstage = !this.board.onGround(a.x, a.y);
      if (offstage) {
        hidden = true;
        this.offstage.add(a.index);
      }
      if (mode === 6 || mode === 9) this.ambushers.add(a.index);
      if (a.group && !this.groups.has(a.group)) this.groups.set(a.group, a.index);
      const team = input.royale?.teams[a.index];
      // 蹴鞠两队、吃鸡的参赛好汉都按我方算属性（一样的移动力加成、命中必杀不打折）
      const statSide = input.cuju || (team !== undefined && team !== NPC_TEAM) ? 'player' : a.side;
      const stats = computeStats(cls, level, slots, this.data, false, forge, [], statSide);
      const hpMultiplier = input.hpMultipliers?.[a.index] ?? 1;
      if (!Number.isFinite(hpMultiplier) || hpMultiplier <= 0) throw new Error(`单位 ${a.index} 的体力倍率必须为正数`);
      stats.maxHp = Math.max(1, Math.round(stats.maxHp * hpMultiplier));
      this.units.push({
        uid: a.index, classId: a.type, name: input.names?.[a.index] ?? this.charName(a.type), side: a.side, x: a.x, y: a.y, facing: a.facing & 3,
        level, exp, hp: stats.maxHp, mp: stats.maxMp, stats, slots, forge, gold: 0,
        ...(hpMultiplier !== 1 ? { hpMultiplier } : {}),
        ...(level !== baseLevel ? { levelShift: level - baseLevel } : {}), // 中途转到我方的人结算时也减回去
        ...(cls.tier ? { officer: true } : {}),
        ...(input.extraSkills?.[a.index]?.length ? { extraSkills: [...input.extraSkills[a.index]] } : {}),
        ...(statSide !== a.side ? { statSide } : {}),
        ...(team !== undefined ? { team } : {}),
        ai: { mode, target: a.extra[0], point: { x: a.extra[1], y: a.extra[2] } },
        present: !hidden && !this.ambushers.has(a.index), alive: true, defending: false, poisonTurns: 0, stunTurns: 0, buffs: [],
        movementRemaining: stats.move, forcedMarch: false, acted: false, ended: false, turnStart: null,
      });
    }
    this.hadPlayers = this.units.some((u) => u.side === 'player' && !this.offstage.has(u.uid));
    if (input.cuju) this.setupCuju(input.cuju);
    if (input.royale) {
      this.royaleRules = input.royale.rules;
      this.setupRoyale();
    }
    for (const uid of this.watchers.keys()) if (this.units[uid]) this.units[uid].unaware = true;
    for (const u of this.units) this.homes.set(u.uid, { x: u.x, y: u.y, ai: { ...u.ai, point: { ...u.ai.point } } });
    if (input.ferries) this.setupFerries(input.ferries);
    // 庄门体力固定（不随等级变）【新】
    for (const uid of this.doors.keys()) {
      const u = this.unit(uid);
      if (!u || !input.siege) continue;
      u.hpMultiplier = (input.siege.hp * (u.hpMultiplier ?? 1)) / u.stats.maxHp;
      refreshStats(u, this.data);
      u.stats.maxHp = input.siege.hp;
      u.hp = input.siege.hp;
    }
    for (const uid of input.disguise?.units ?? []) {
      const u = this.unit(uid);
      if (u) u.disguised = true;
    }
    for (const [uid, d] of Object.entries(input.disguise?.moves ?? {})) {
      const u = this.unit(Number(uid));
      if (!u) continue;
      u.disguiseMove = d;
      refreshStats(u, this.data);
      if (u.disguised) u.movementRemaining = Math.min(u.movementRemaining, u.stats.move);
    }
  }

  // ───────────── 查询 ─────────────

  charName(id: number): string {
    if (id === 0 || id === 1000) return this.data.heroName;
    return this.tr(this.data.charNames[id] ?? `#${id}`);
  }
  unit(uid: number) {
    return this.units.find((u) => u.uid === uid);
  }
  /** 角色号 → 在场单位；1000 = 主角（角色 0） */
  unitByChar(char: number, includeAbsent = false) {
    const id = char === 1000 ? 0 : char;
    return this.units.find((u) => u.classId === id && u.alive && (includeAbsent || u.present));
  }
  active() {
    return this.units.filter((u) => u.alive && u.present);
  }
  /** 扩展包：AI 是否该优先用这个技能（列在 aiPrefer 里、本关还没用过） */
  prefers(u: Unit, skill: SkillDef): boolean {
    return !!this.aiPrefer[u.classId]?.includes(skill.skillId) && !this.used[u.uid]?.includes(skill.skillId);
  }
  unitAt(x: number, y: number) {
    return this.active().find((u) => u.x === x && u.y === y);
  }
  foesOf(u: Unit) {
    return this.active().filter((t) => !this.spectators.has(t.uid) && hostile(u, t) && !(t.disguised && u.side === 'enemy') && !this.submerged(t));
  }
  /** 会水（本关水军）【新】（轰天雷，负责人 2026-11-28） */
  wades(u: { uid: number }) {
    return this.waders.has(u.uid);
  }
  /** 人在水里（会水的人站在深水格上）：谁都打不着，自己也不能攻击、用技能【新】 */
  submerged(u: Unit, at: Cell = u) {
    return this.waders.has(u.uid) && this.board.isWater(at.x, at.y);
  }
  /** 还没推翻的炮位（守炮的炮手还在）【新】 */
  liveCannons(): Cell[] {
    return this.cannons.filter((c) => c.gunner === undefined || (this.units[c.gunner]?.alive && this.units[c.gunner]?.present)).map((c) => ({ x: c.x, y: c.y }));
  }
  /** 站在还没推翻的炮位上【新】 */
  onCannon(at: Cell) {
    return this.liveCannons().some((c) => c.x === at.x && c.y === at.y);
  }
  /** 被剧情绑住（bind）的人：AI 默认跳过，不追、不打、技能也不波及（负责人 2026-11-16，青州道劫囚的宋江）【新】 */
  isBound(u: Unit) {
    return u.stunTurns >= BOUND_TURNS - 1000; // 每回合照常减 1，留足余量
  }
  /** AI 眼里的敌人：去掉被绑住的 */
  aiFoesOf(u: Unit) {
    return this.foesOf(u).filter((t) => !this.isBound(t));
  }
  /** 剧情临时出镜（show）的人占的格子：只是画面，不算在场，但几个人别叫到同一格 */
  private shown = new Map<number, Cell>();
  occupied(except?: Unit) {
    return new Set(this.active().filter((u) => u !== except).map((u) => key(u.x, u.y)));
  }
  /**
   * 移动范围。【新：负责人 2026-11-13】我方和友军互不阻挡：可以穿过对方所在的格子，但不能停在上面；
   * 敌人照旧挡住所有人，敌人之间也互相阻挡。
   */
  reachOf(u: Unit, budget: number) {
    const blocked = new Set<string>(), pass = new Set<string>();
    for (const t of this.active()) {
      if (t === u) continue;
      // 攻庄：门由下面的 ghost 管，敌人能穿过
      if (u.side === 'enemy' && this.doors.has(t.uid)) continue;
      // 蹴鞠：两队一样，队友互相穿过、对手挡路
      // 夺渡口：守渡的官兵让自己人穿过，免得把夺渡、出击的官兵堵死在渡口里（负责人 2026-11-29；我方本来就能穿过自己人）
      // 待命的敌人（既不移动也不出手，负责人 2026-11-29）：其他敌人能穿过
      const through = this.cuju
        ? t.side === u.side
        : (u.side !== 'enemy' && t.side !== 'enemy') ||
          (u.side === 'enemy' && t.side === 'enemy' && this.isStandby(t)) ||
          (!!this.ferry && u.side === 'enemy' && t.side === 'enemy' && this.ferryTask(t)?.kind === 'hold' && !!this.ferryTask(u) && this.ferryTask(u)!.kind !== 'hold');
      (through ? pass : blocked).add(key(t.x, t.y));
    }
    if (this.siege && u.side === 'enemy') {
      const ghost = new Set(this.closedGateCells().map((i) => key(i % this.board.width, Math.floor(i / this.board.width))));
      return this.board.reach(u, budget, blocked, pass, ghost, this.wades(u));
    }
    if (this.cuju) {
      // 蹴鞠：球所在的格子能走过、不能停；最多走出球场一格（球门口不能站）
      pass.add(key(this.cuju.ball.x, this.cuju.ball.y));
      for (let y = 0; y < this.board.height; y++) for (let x = 0; x < this.board.width; x++) if (!canStand(this.cuju.rules, { x, y })) blocked.add(key(x, y));
    }
    return this.board.reach(u, budget, blocked, pass, undefined, this.wades(u));
  }
  /**
   * 待命【新】（负责人 2026-11-29）：敌人既不移动也不出手（原地守着、没被惊动的迎击兵、都监身边的亲随……）就是待命，
   * 其他敌人能从他那格穿过（不能停）；在积极行动的照旧挡路。上一次轮到他时有没有移动 / 出手记在 Unit.standby；
   * 还没轮到过的按 AI 模式猜（STANDBY_MODES）。门、囚车、蹴鞠、吃鸡不算。
   */
  isStandby(u: Unit): boolean {
    if (u.side !== 'enemy' || !u.alive || !u.present || this.cuju || this.royale || u.panicTurns) return false;
    if (this.isDoor(u.uid) || this.prisonCarts.has(u.uid) || u.uid === this.cart?.uid) return false;
    return u.standby ?? Battle.STANDBY_MODES.has(u.ai.mode);
  }
  /** 一开场就站着不动的 AI 模式：2/6 迎击、3 固守、8 原地不动、11 驻守、12 守屋、17 守渡、19 炮手 */
  static readonly STANDBY_MODES: ReadonlySet<number> = new Set([2, 3, 6, 8, 11, 12, 17, 19]);
  pathOf(reach: ReturnType<Board['reach']>, c: Cell) {
    return pathTo(reach, c.x, c.y);
  }

  /** 玩家移动范围：green 为普通移动，yellow 为强行军 */
  moveRange(u: Unit): { green: Cell[]; yellow: Cell[] } {
    if (!this.canMove(u)) return { green: [], yellow: [] };
    const all = this.reachOf(u, u.movementRemaining + (u.forcedMarch ? 0 : forcedExtra(u)));
    const green: Cell[] = [], yellow: Cell[] = [];
    for (const n of all.values()) {
      if (n.cost === 0) continue;
      (n.cost <= u.movementRemaining ? green : yellow).push({ x: n.x, y: n.y });
    }
    return { green, yellow };
  }
  canMove(u: Unit) {
    return this.status === 'playing' && !this.spectators.has(u.uid) && u.side === this.phase && !u.ended && !u.acted && u.alive && u.present;
  }
  canAct(u: Unit) {
    return this.status === 'playing' && !this.spectators.has(u.uid) && u.side === this.phase && !u.ended && u.alive && u.present;
  }
  /** 我方回合里已经没有能行动的我方人物（死亡、未登场、昏迷、行动完毕的都不算） */
  playerPhaseDone() {
    return this.status === 'playing' && this.phase === 'player' && !this.units.some((u) => u.side === 'player' && this.canAct(u));
  }
  attackTargets(u: Unit): Unit[] {
    if (!this.canAct(u) || u.acted || this.cuju || this.submerged(u)) return [];
    const r = this.onTower(u, attackRange(u, this.data));
    return this.foesOf(u).filter((t) => inAttackRange(u, t, r));
  }
  /** 当前位置的攻击范围格子（显示用） */
  attackCells(u: Unit): Cell[] {
    const [lo, hi] = this.onTower(u, attackRange(u, this.data));
    const out: Cell[] = [];
    for (const d of DIRS)
      for (let k = lo; k <= hi; k++) if (this.board.inBounds(u.x + d.x * k, u.y + d.y * k)) out.push({ x: u.x + d.x * k, y: u.y + d.y * k });
    return out;
  }
  /** cell：技能施放点（扇形按行衰减的技能要用它算目标在第几行） */
  preview(u: Unit, t: Unit, skill = attackSkill(u, this.data), cell?: Cell): AttackPreview {
    this.refreshChains();
    return previewAttack(u, t, cell ? falloffSkill(skill, u, cell, t) : skill);
  }

  /** 暗中才能用的招式（skill.covert）【新】：有伪装的关卡里，自己已经被识破 / 去掉伪装就用不了（乐和的铁叫子：开打以后没人听得入神） */
  covertLocked(u: Unit, skill: SkillDef) {
    return !!skill.covert && this.hasDisguise && !u.disguised;
  }

  /**
   * 技能菜单：已习得的技能。usable = 现在能选（能行动、没出过手、气力足够），
   * 范围里没有目标也能选来查看射程和作用范围（lolo 2026-11-13）【新】；hasTarget = 有可施放的位置。
   */
  skillsOf(u: Unit): { skill: SkillDef; usable: boolean; hasTarget: boolean }[] {
    return learnedSkills(u, this.data).map((skill) => {
      const usable = this.canAct(u) && !u.acted && u.mp >= minSkillCost(skill) && !this.covertLocked(u, skill) && !this.submerged(u);
      return { skill, usable, hasTarget: usable && this.skillTargets(u, skill).length > 0 };
    });
  }
  /** 施放距离内的全部格子（显示用）；at 为假设的站位 */
  skillCells(u: Unit, skill: SkillDef, at: Cell = u): Cell[] {
    // 火炮只有站在炮位上才能放；人在水里什么招都放不了【新】（轰天雷）
    if ((skill.cannon && !this.onCannon(at)) || this.submerged(u, at)) return [];
    return castCells(this.board, at, this.onTower(u, castRange(u, skill, this.data), at), skill.targetShape);
  }
  // ───────────── 攻庄【新】（三打祝家庄，§15.34） ─────────────

  /** 第 i 座门开了没有（门板格子打开了） */
  gateOpen(i: number): boolean {
    const c = this.siege?.gates[i]?.cells[0];
    return !c || this.unsealed.has(c.y * this.board.width + c.x);
  }
  /** 关着的门的格子号 */
  private closedGateCells(): number[] {
    return (this.siege?.gates ?? []).flatMap((g, i) => (this.gateOpen(i) ? [] : g.cells.map((c) => c.y * this.board.width + c.x)));
  }
  /** 这个人是不是门（画面上不画人，只画体力条） */
  isDoor(uid: number) {
    return this.doors.has(uid);
  }
  /** AI 用的地形距离场：敌人把关着的门当能走 */
  fieldFor(u: Unit, goals: Cell[]): Float32Array {
    const ghost = this.siege && u.side === 'enemy' ? this.closedGateCells() : undefined;
    // 缓存（负责人 2026-11-28）：敌方回合里好汉不动，几十个敌兵往同一批好汉赶路，距离场每人重算太费；
    // 键 = 目标格子 + 门；地形（blocked）改过就作废。返回的场只读
    const swim = this.wades(u);
    const k = goals.map((g) => g.y * this.board.width + g.x).join(',') + (ghost ? '|' + ghost.join(',') : '') + (swim ? '~' : '');
    const hit = this.fieldCache.get(k);
    const bl = this.board.blocked;
    if (hit && hit.snap.length === bl.length && hit.snap.every((v, i) => v === bl[i])) return hit.field;
    const field = this.board.distanceField(goals, ghost ? new Set(ghost) : undefined, swim);
    if (this.fieldCache.size >= 32) this.fieldCache.delete(this.fieldCache.keys().next().value!);
    this.fieldCache.set(k, { snap: bl.slice(), field });
    return field;
  }
  private fieldCache = new Map<string, { snap: Uint8Array; field: Float32Array }>();
  /** 门卫不受墙外的人伤害：t 是门卫、出手的人站在 at（墙外） */
  walled(t: Unit, at: Cell): boolean {
    return !!this.siege && this.gateGuards.has(t.uid) && at.y > this.siege.wallY;
  }
  /** 站在城楼上出手：射程加成也算进远程伤害的递减（1 格最高，加长后的最远一格最低）（负责人 2026-11-25 方案 2） */
  towerSelf<T extends Unit>(u: T): T {
    if (u.side !== 'enemy' || !this.towerBonus || !this.towerCells.has(u.y * this.board.width + u.x)) return u;
    return { ...u, stats: { ...u.stats, rangeBonus: u.stats.rangeBonus + this.towerBonus } };
  }
  /** 开门：门板去掉、门（还在的话）退场、设上标志 */
  private openGate(i: number, how: string) {
    const g = this.siege?.gates[i];
    if (!g || this.gateOpen(i)) return;
    for (const c of g.cells) {
      const k = c.y * this.board.width + c.x;
      this.board.blocked[k] = 0;
      this.unsealed.add(k);
    }
    const door = this.unit(g.door);
    if (door?.alive && door.present) {
      door.alive = false;
      this.emit({ type: 'leave', uid: door.uid });
    }
    this.emit({ type: 'unseal', cells: g.cells.map((c) => ({ x: c.x, y: c.y })) });
    this.emit({ type: 'message', text: `${g.name}${how}！` });
    this.emit({ type: 'subtitle', text: `${g.name}${how}` });
    if (g.flag !== undefined) this.flags.add(g.flag);
  }
  /** 回合结束：门卫都不在场、我方有人站在门里侧 → 开门 */
  private insiderGates() {
    this.siege?.gates.forEach((g, i) => {
      if (this.gateOpen(i)) return;
      if (g.guards.some((id) => { const u = this.unit(id); return u?.alive && u.present; })) return;
      const hero = this.active().find((u) => u.side === 'player' && !this.spectators.has(u.uid) && !this.isBound(u) && g.inner.some((c) => c.x === u.x && c.y === u.y));
      if (hero) this.openGate(i, `被${hero.name}从里面打开了`);
    });
  }
  /** 重新刷出（已倒下或还没登场的）一个人：回到开场位置附近，血气回满，AI 照开场 */
  /**
   * 囚车前方第 k 格（负数 = 后方）再偏 (dx, dy)；那格走不通就取路线上那格。超过终点夹在终点；
   * 后方不够 k 格（囚车还在起点附近）就顺着第一段路线反方向往起点外面延伸，走不通的格子停下
   * （负责人 2026-11-28：后方刷的兵要离囚车约 5 格，不能挤在车边）
   */
  private cartCell([k, dx, dy]: [number, number, number]): Cell {
    const r = this.cart!.route;
    const i = this.cartAt + k;
    let c = r[Math.max(0, Math.min(i, r.length - 1))];
    if (i < 0 && r.length > 1) {
      const sx = Math.sign(r[0].x - r[1].x), sy = Math.sign(r[0].y - r[1].y);
      for (let n = 1; n <= -i && this.board.passable(r[0].x + sx * n, r[0].y + sy * n); n++) c = { x: r[0].x + sx * n, y: r[0].y + sy * n };
    }
    if (this.board.passable(c.x + dx, c.y + dy)) return { x: c.x + dx, y: c.y + dy };
    // 偏出去那格走不通（街边房子）：先在路线上前后挪一格、保持同样的偏移，免得几个人都挤回路线上（法场拦路骑兵隔格站开，负责人 2026-11-29）
    if (dx || dy) for (const j of [i + 1, i - 1]) {
      const d = r[j];
      if (j >= 0 && j < r.length && this.board.passable(d.x + dx, d.y + dy)) return { x: d.x + dx, y: d.y + dy };
    }
    return { x: c.x, y: c.y };
  }
  private respawn(u: Unit, near?: Unit, cell?: Cell) {
    const home = this.homes.get(u.uid)!;
    // near【新】（三打祝家庄祝氏三杰复活）：在这个人身边出来，不回开场位置；cell：在这格附近出来（白龙庙援军好汉复活回渡口）
    const at = near && near.alive && near.present ? near : cell ?? home;
    Object.assign(u, { alive: true, defending: false, poisonTurns: 0, stunTurns: 0, panicTurns: 0, standby: undefined, buffs: [], x: at.x, y: at.y, ai: { ...home.ai, point: { ...home.ai.point } } });
    this.ambushers.delete(u.uid);
    const fs = this.ferry;
    if (fs?.sent?.[u.uid]) { delete fs.sent[u.uid]; delete fs.home[u.uid]; delete fs.role[u.uid]; }
    refreshStats(u, this.data);
    u.hp = u.stats.maxHp;
    u.mp = u.stats.maxMp;
    this.appear(u);
  }
  private offField(id: number) {
    const u = this.unit(id);
    return !!u && (!u.alive || (!u.present && !this.ambushers.has(u.uid)));
  }
  /**
   * 133 刷兵 / 补位【新】：sets = 几组人（ACT 序号），gates = 每组属于第几座门（门开了这组就不刷）。
   * 默认：挑第一组全都不在场的，整组刷出（每座门的一波出击）。one：只刷一个人，从第 (回合数 % 组数) 组起轮着找、
   * 不在场且开场位置没人占的那个（弓手补位，每回合最多一个）。
   */
  /** 返回刷出来的第一个人（没刷出来是 undefined），喊话用 */
  private respawnSets(sets: number[][], gates: number[] = [], one = false, near?: Unit, cell?: Cell): Unit | undefined {
    const ok = (k: number) => gates[k] === undefined || gates[k] < 0 || !this.gateOpen(gates[k]);
    if (!one) {
      const k = sets.findIndex((ids, j) => ok(j) && ids.every((id) => this.offField(id)));
      if (k >= 0) for (const id of sets[k]) this.respawn(this.unit(id)!, near, cell);
      return k >= 0 ? this.unit(sets[k][0]) : undefined;
    }
    const occ = this.occupied();
    for (let n = 0; n < sets.length; n++) {
      const k = (this.turn + n) % sets.length;
      if (!ok(k)) continue;
      const id = sets[k].find((x) => {
        const h = this.homes.get(x);
        return this.offField(x) && h && !occ.has(key(h.x, h.y));
      });
      if (id !== undefined) { const u = this.unit(id)!; this.respawn(u); return u; }
    }
    return undefined;
  }
  /** 挠钩拖翻：拖进一辆空囚车，囚车旁刷出一组看守 */
  private snare(t: Unit) {
    const sg = this.siege!;
    const occ = this.occupied(t);
    const cart = sg.carts.find((c) => !occ.has(key(c.x, c.y)));
    if (!cart) return;
    this.emit({ type: 'status', uid: t.uid, text: '被挠钩拖翻！' });
    this.emit({ type: 'message', text: `${t.name}被挠钩拖翻，押进了后院的囚车！` });
    t.defending = false;
    t.present = false;
    this.emit({ type: 'leave', uid: t.uid });
    t.x = cart.x;
    t.y = cart.y;
    t.present = true;
    t.stunTurns = BOUND_TURNS;
    t.turnStart = null;
    (this.spectators as Set<number>).add(t.uid);
    (this.prisonCarts as Set<number>).add(t.uid);
    this.emit({ type: 'appear', uid: t.uid, x: t.x, y: t.y, ambush: false });
    const set = sg.cartGuards.find((ids) => ids.every((id) => this.offField(id)));
    for (const id of set ?? []) {
      const g = this.unit(id)!;
      this.homes.set(g.uid, { ...this.homes.get(g.uid)!, x: cart.x, y: cart.y });
      this.respawn(g);
    }
  }
  /** 我方或友军站到囚车旁边：放出车里的人 */
  private freeCaptives() {
    if (!this.siege) return;
    for (const c of this.units) {
      if (!c.alive || !c.present || !this.prisonCarts.has(c.uid) || !this.isBound(c)) continue;
      const by = this.active().find((u) => (u.side === 'player' || u.side === 'ally') && u !== c && !this.spectators.has(u.uid) && !this.isBound(u) && dist(u, c) === 1);
      if (!by) continue;
      by.turnStart = null;
      c.stunTurns = 0;
      c.hp = Math.ceil(c.stats.maxHp / 2); // 放出来是半血【新】（负责人 2026-11-25）：开场关着的、后来被拖进去的都一样
      (this.spectators as Set<number>).delete(c.uid);
      if (c.side === this.phase) {
        c.ended = false;
        c.acted = false;
        c.movementRemaining = c.stats.move;
      }
      this.emit({ type: 'status', uid: c.uid, text: '解開' });
      this.emit({ type: 'hp', uid: c.uid, hp: c.hp, mp: c.mp, delta: 0 });
      // 放人有对白（负责人 2026-11-25）：救人的、被救的各一句；伪装的内应动手放人，旁边的庄客当场喊破
      const k = this.turn + c.uid;
      this.emit({ type: 'say', uid: by.uid, speaker: by.name, text: RESCUE_LINES[k % RESCUE_LINES.length].replace('{who}', c.name) });
      this.emit({ type: 'message', text: `${by.name}打开囚车，救出了${c.name}！` });
      this.emit({ type: 'say', uid: c.uid, speaker: c.name, text: FREED_LINES[k % FREED_LINES.length] });
      if (by.disguised) {
        const foes = this.active().filter((u) => u.side === 'enemy' && !this.isDoor(u.uid) && !this.spectators.has(u.uid) && u.stunTurns === 0);
        const w = foes.sort((p, q) => dist(p, by) - dist(q, by))[0];
        if (w) this.emit({ type: 'say', uid: w.uid, speaker: w.name, text: '有人劫囚车！那厮不是自家人，是梁山泊的奸细！' });
        this.unmask(by, '识破');
      }
    }
  }

  // ───────────── 抢囚车【新】（法场劫人，负责人 2026-11-28） ─────────────

  /** 车旁一格（周围 8 格）：c 是不是挨着囚车 */
  nextToCart(c: Cell, at?: Cell): boolean {
    const v = this.cart && (at ?? this.cart.route[this.cartAt]);
    return !!v && Math.max(Math.abs(c.x - v.x), Math.abs(c.y - v.y)) === 1;
  }
  /** 算人数的人：在场、没倒下、没被绑、不是观战的 */
  private cartCrowd(at: Cell): { ours: number; foes: number } {
    let ours = 0, foes = 0;
    for (const u of this.active()) {
      if (this.spectators.has(u.uid) || this.isBound(u) || this.isDoor(u.uid) || !this.nextToCart(u, at)) continue;
      if (u.side === 'enemy') foes++;
      else ours++;
    }
    return { ours, foes };
  }
  cartView(): CartView | null {
    const c = this.cart;
    if (!c) return null;
    const u = this.unit(c.uid);
    if (!u?.alive || !u.present) return null;
    return { uid: c.uid, route: c.route, at: this.cartAt, ...this.cartCrowd(u) };
  }
  private cartTick(who: 'ours' | 'enemy') {
    const c = this.cart!;
    const u = this.unit(c.uid);
    if (!u?.alive || !u.present || this.cartAt >= c.route.length - 1) return;
    const { ours, foes } = this.cartCrowd(u);
    const diff = who === 'ours' ? ours - foes : foes - ours;
    if (diff <= 0) return;
    const dir = who === 'ours' ? 1 : -1;
    const steps = Math.min(diff, who === 'ours' ? c.forward : c.back);
    const path: Cell[] = [{ x: u.x, y: u.y }];
    const swaps: { t: Unit; to: Cell }[] = [];
    let blocker: Unit | undefined;
    for (let k = 0; k < steps; k++) {
      const i = this.cartAt + dir;
      if (i < 0 || i >= c.route.length) break;
      const next = c.route[i];
      const t = this.unitAt(next.x, next.y);
      // 推车时前面站着自己人就换位置；敌人（拉车时是我方）挡着就走不动
      if (t && !(t.side !== 'enemy' && who === 'ours' && !this.spectators.has(t.uid) && !this.isBound(t))) {
        blocker = t;
        break;
      }
      const from = { x: u.x, y: u.y };
      if (t) {
        t.x = from.x;
        t.y = from.y;
        swaps.push({ t, to: from });
      }
      u.x = next.x;
      u.y = next.y;
      this.cartAt = i;
      path.push({ x: next.x, y: next.y });
    }
    const moved = path.length - 1;
    if (moved > 0) {
      const last = path[moved], prev = path[moved - 1];
      // 车头朝向终点（拉回时也不掉头）
      const dx = (last.x - prev.x) * dir, dy = (last.y - prev.y) * dir;
      u.facing = dx > 0 ? 3 : dx < 0 ? 1 : dy > 0 ? 2 : 0;
      this.emit({ type: 'move', uid: u.uid, path, facing: u.facing, script: true });
      for (const sw of swaps) this.emit({ type: 'move', uid: sw.t.uid, path: [sw.to], facing: sw.t.facing, script: true });
    }
    const left = c.route.length - 1 - this.cartAt;
    if (who === 'ours') {
      if (moved) this.emit({ type: 'status', uid: u.uid, text: `推進 ${moved} 格` });
      if (blocker) this.emit({ type: 'message', text: `${blocker.name}擋在囚車前面，車推不動了！` });
      else if (moved && left > 0) this.emit({ type: 'message', text: `好漢們推著囚車往前走了 ${moved} 格，還有 ${left} 格。` });
    } else {
      if (moved) {
        this.emit({ type: 'status', uid: u.uid, text: `被拉回 ${moved} 格` });
        this.emit({ type: 'message', text: `官兵把囚車往回拉了 ${moved} 格，還有 ${left} 格。` });
      }
    }
    if (this.cartAt >= c.route.length - 1) {
      this.flags.add(c.flag);
      this.runCondBlocks();
    }
  }

  /** 城楼加射程【新】（三打祝家庄）：敌人站在城楼格上，射程上限 ≥ 2 的再远 towerBonus 格（近战不变） */
  onTower(u: Unit, [lo, hi]: [number, number], at: Cell = u): [number, number] {
    return u.side === 'enemy' && hi >= 2 && this.towerCells.has(at.y * this.board.width + at.x) ? [lo, hi + this.towerBonus] : [lo, hi];
  }
  /** 施放点 cell 的作用范围 */
  skillArea(u: Unit, skill: SkillDef, cell: Cell, at: Cell = u): Cell[] {
    return areaCells(this.board, at, skill, cell);
  }
  /** 攻击技只影响敌人；回复与援气只影响同阵营，援气不含满气目标（可以给自己）。 */
  affected(u: Unit, skill: SkillDef, cell: Cell, at: Cell = u, occ?: Occupancy): Unit[] {
    if (isSelfChargeSkill(skill)) return [u];
    const w = this.board.width;
    const cells = this.skillArea(u, skill, cell, at);
    const allyCharge = isAllyChargeSkill(skill);
    const heal = isHealSkill(skill) || allyCharge || !!skill.buffAlly;
    // occ（AI 一次决策里先建好的「格子 → 人」表）：只看作用范围里的格子，不必每个落点把全场几百人过一遍【新】（三打祝家庄手机上卡）
    let pool: Unit[];
    if (occ) {
      const found: { t: Unit; i: number }[] = [];
      for (const c of cells) {
        const k = c.y * w + c.x;
        for (const e of occ.get(k) ?? []) if (e.t !== u) found.push(e);
        if (c.x === at.x && c.y === at.y && occ.self) found.push(occ.self);
      }
      found.sort((p, q) => p.i - q.i);
      pool = found.filter((e, n) => n === 0 || found[n - 1].i !== e.i).map((e) => e.t); // 范围格子有重复时同一个人只算一次
    } else pool = this.active();
    const area = new Set(cells.map((c) => c.y * w + c.x));
    return pool.filter((t) => {
      if (this.spectators.has(t.uid)) return false;
      const pos = t === u ? at : t;
      if (skill.drug && t.stunTurns > 0) return false; // 已经麻翻的不用再劝
      if (skill.calm && !this.alerts[t.uid]) return false; // 学鼠叫只对起了疑的人
      if (t !== u && this.submerged(t)) return false; // 人在水里谁都打不着（治疗也够不着）【新】
      if (!heal && t.disguised && u.side === 'enemy') return false; // 敌人认不出伪装的人，招式也不打他【新】
      return area.has(pos.y * w + pos.x) && (heal ? !hostile(u, t) : hostile(u, t))
        && (!allyCharge || t.mp < t.stats.maxMp);
    });
  }
  /** 在场、没观战的人按格子编号（y × 宽 + x）分好，带上在 units 里的次序；self = 出手的人自己（他会挪到施放点，另算） */
  occupancy(u: Unit): Occupancy {
    const m: Occupancy = new Map();
    this.units.forEach((t, i) => {
      if (!t.alive || !t.present || this.spectators.has(t.uid)) return;
      if (t === u) { m.self = { t, i }; return; }
      const k = t.y * this.board.width + t.x;
      const list = m.get(k);
      if (list) list.push({ t, i }); else m.set(k, [{ t, i }]);
    });
    return m;
  }
  /** 技能显示名（增益的来源名就是它，见 addBuffs） */
  skillLabel(skill: SkillDef): string {
    return this.tr(skill.name);
  }
  /** 能施放的格子（范围内至少有一个可作用的单位） */
  skillTargets(u: Unit, skill: SkillDef, at: Cell = u): Cell[] {
    if (this.cuju && !isSupportSkill(skill)) return this.kickCells(u, skill, at);
    return this.skillCells(u, skill, at).filter((c) => u.mp >= skillCost(skill, at, c) && this.affected(u, skill, c, at).length > 0);
  }

  // ───────────── 流程 ─────────────

  /** 开战：执行开战事件，进入第 1 回合我方阶段 */
  begin(): BattleEvent[] {
    this.out = [];
    if (this.fire) this.emit({ type: 'fire', cells: this.fireCells() });
    this.runTurnTriggers(0);
    this.applyFeast();
    // 开场剧本要求选人：等 choose() 选完再进第 1 回合（这样时光倒流不会回到选人之前）
    if (this.pendingPick || this.pendingChoice) return this.flush();
    this.startTurn(1);
    this.record();
    return this.flush();
  }

  /**
   * 现在还有效的区域胜负条件（见 ObjectiveZone）：区块没执行过、要进去的人还活着（在不在场都算，可能还没登场）。
   * 区域由地图尺寸截断（条件只写了一边时另一边到地图边缘）。
   */
  /** 地图上正在烧的格子：火势蔓延（rules.fire）加剧本放的火（指令 124） */
  fireCells(): Cell[] {
    return [...(this.fire?.cells() ?? []), ...this.blaze];
  }

  objectiveZones(): ObjectiveZone[] {
    if (this.status !== 'playing') return [];
    const out: ObjectiveZone[] = [];
    const W = this.board.width, H = this.board.height;
    const wins = (b: (typeof this.blocks)[number]) => b.ops.some((o) => o.op === 29 || (o.op === 115 && o.value === 1));
    // 区域只设个标志、由 { flag } 区块再过关的（琵琶亭：赶到栈桥中段设 reach，水战标志也设了才过关）也算过关区域
    const winFlags = new Set<number>();
    for (const b of this.blocks) if (!this.fired.has(b.index) && b.cond && wins(b)) for (const f of flagLeaves(b.cond)) winFlags.add(f);
    for (const b of this.blocks) {
      if (this.fired.has(b.index)) continue;
      // 只设标志的区域（怒破何观察放火点：几个人都能点）标志已经设上了，就不再标出【新】
      if (b.ops.length && b.ops.every((o) => o.op === 103 && this.flags.has(o.value))) continue;
      // 敌人走进去就退场（火烧草料场：富安、洪教头从侧门逃走）也标成敌逃【新】
      const flees = (b: (typeof this.blocks)[number]) =>
        b.trigger.kind === 'area' && b.ops.some((o) => o.op === 17 && o.value & 2) && this.units.some((u) => b.trigger.kind === 'area' && u.classId === b.trigger.char && u.side === 'enemy');
      // 写了字、只有敌人进去才算的区域（射虎的窝弓）【新】
      const enemyOnly = (b: (typeof this.blocks)[number]) => {
        const t = b.trigger;
        if (t.kind !== 'area' || t.side) return false;
        const cs = t.chars ?? [t.char];
        return cs.length > 0 && cs.every((c) => this.units.some((u) => u.classId === c && u.side === 'enemy') && !this.units.some((u) => u.classId === c && u.side !== 'enemy'));
      };
      // 放火点（指令 124，怒破何观察）不是胜利条件，也标出来【新】
      const kind = wins(b) || b.ops.some((o) => o.op === 124) ? 'goal' : flees(b) ? 'danger' : b.ops.some((o) => o.op === 103 && winFlags.has(o.value)) ? 'goal' : b.ops.some((o) => o.op === 30) ? 'danger' : b.trigger.kind === 'area' && b.trigger.label ? (enemyOnly(b) ? 'trap' : 'goal') /* 写了字的区域（智取无为军的探查点）也标出【新】；要敌人进去的（窝弓）另换颜色 */ : null;
      if (!kind) continue;
      const t = b.trigger;
      // 写了 if / unless 的区域：标志不满足时还没轮到，不标出（教学关的将台，§15.26）
      if (t.kind === 'area' && t.flagged && !this.flagsOk(b)) continue;
      const rects =
        t.kind === 'area'
          ? [{ chars: t.side ? [] : t.chars ?? [t.char], x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2, label: t.label, all: t.side === 'all' }]
          : t.kind === 'cond'
            ? condZones(b.cond).map((r) => ({ ...r, chars: [r.char >= 1000 ? r.char - 1000 : r.char] }))
            : [];
      for (const r of rects) {
        const chars = r.chars.map((c) => (c === 1000 ? 0 : c));
        if (!chars.every((c) => this.units.some((u) => u.classId === c && u.alive))) continue;
        const z: ObjectiveZone = {
          kind,
          x1: Math.max(0, Math.min(r.x1, r.x2)),
          y1: Math.max(0, Math.min(r.y1, r.y2)),
          x2: Math.min(W - 1, Math.max(r.x1, r.x2)),
          y2: Math.min(H - 1, Math.max(r.y1, r.y2)),
          chars,
          ...('label' in r && r.label ? { label: r.label } : {}),
          ...('all' in r && r.all ? { all: true } : {}),
        };
        if (z.x1 > z.x2 || z.y1 > z.y2) continue;
        // N-add03：两种嘍囉各有一个区块指向同一个出口，合成一个
        const same = out.find((o) => o.kind === z.kind && o.x1 === z.x1 && o.y1 === z.y1 && o.x2 === z.x2 && o.y2 === z.y2);
        if (same) same.chars.push(...chars.filter((c) => !same.chars.includes(c)));
        else out.push(z);
      }
    }
    // 夺渡口【新】：渡口按归属上色，旁边写渡口名
    for (const c of this.liveCannons()) out.push({ kind: 'danger', x1: c.x, y1: c.y, x2: c.x, y2: c.y, chars: [], label: '炮位' });
    this.ferries?.zones.forEach((z, i) => out.push({ kind: this.ferry!.owner[i] === 'ours' ? 'ferryOurs' : 'ferryFoe', x1: z.x1, y1: z.y1, x2: z.x2, y2: z.y2, chars: [], label: z.name }));
    // 抢囚车的终点【新】
    const cv = this.cartView();
    if (cv) {
      const end = cv.route[cv.route.length - 1];
      out.push({ kind: 'goal', x1: end.x, y1: end.y, x2: end.x, y2: end.y, chars: [this.unit(cv.uid)!.classId], label: this.cart!.label ?? '終點' });
    }
    return out;
  }

  /** 剧情选项选好（第 k 项）：设标志，接着执行 { flag } 区块；开场的选项选完才进第 1 回合【新】 */
  answer(k: number): BattleEvent[] {
    this.out = [];
    const c = this.pendingChoice;
    if (!c) return [];
    const o = c.options[k];
    if (!o) throw new Error(`没有第 ${k} 个选项`);
    this.pendingChoice = null;
    this.flags.add(o.flag);
    this.runCondBlocks();
    if (this.pendingChoice || this.pendingPick) return this.flush();
    if (this.turn === 0 && this.status === 'playing') {
      this.startTurn(1);
      this.record();
    } else this.afterAction();
    return this.flush();
  }

  /** 本关因为没被选上而退场的我方人物 */
  get benchedUids(): number[] {
    return [...this.benched];
  }

  /**
   * 选人完成（EXE 0x405d10 → 0x40de90）：没被选上的我方、友军全部退场，清掉剧本标志，
   * 于是条件 3（参数 0）的区块接着执行（回合限制、条件文字；N-add15 主角被点名回到场上）。
   */
  choose(uids: number[]): BattleEvent[] {
    this.out = [];
    const p = this.pendingPick;
    if (!p) return [];
    const picked = [...new Set(uids)].filter((id) => p.candidates.includes(id));
    if (picked.length !== Math.min(p.count, p.candidates.length)) throw new Error(`要选 ${p.count} 人`);
    if (this.pickTo) return this.chooseDuelist(picked);
    for (const u of this.units) {
      if (u.side === 'enemy' || !u.alive || !u.present || picked.includes(u.uid)) continue;
      this.hide(u, false);
      if (u.side === 'player') this.benched.add(u.uid);
    }
    this.pendingPick = null;
    this.scriptFlag = false;
    this.runCondBlocks();
    if (this.turn === 0 && this.status === 'playing') {
      this.startTurn(1);
      this.record();
    } else this.afterAction();
    return this.flush();
  }

  /**
   * 单挑选人选好【新】（叫阵晁家庄）：其余在场的我方原地观战（不能行动、不能被打），选上的人出列走到擂台，
   * 开场选的进第 1 回合；回合中间选的把本回合开始的时光倒流记录换成选好之后的（免得倒流回到没人出战的时候）。
   */
  private chooseDuelist(picked: number[]): BattleEvent[] {
    const to = this.pickTo!;
    this.pickTo = null;
    this.pendingPick = null;
    this.scriptFlag = false;
    const sp = this.spectators as Set<number>;
    for (const u of this.units) {
      if (u.side !== 'player' || !u.alive || !u.present) continue;
      if (picked.includes(u.uid)) continue;
      if (!sp.has(u.uid)) {
        sp.add(u.uid);
        u.defending = false;
        this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
      }
    }
    for (const id of picked) {
      const u = this.unit(id);
      if (!u) continue;
      sp.delete(u.uid);
      this.fought.add(u.uid);
      this.duelist = { uid: u.uid, x: u.x, y: u.y };
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
      this.walkNear(u, to.x, to.y);
      if (u.side === this.phase) {
        u.ended = u.stunTurns > 0;
        u.acted = false;
        u.movementRemaining = u.stats.move;
        u.turnStart = null;
      }
    }
    this.runCondBlocks();
    if (this.turn === 0 && this.status === 'playing') {
      this.startTurn(1);
      this.record();
    } else {
      this.afterAction();
      if (this.status === 'playing' && this.phase === 'player' && this.history.at(-1)?.turn === this.turn) {
        this.history.pop();
        this.record();
      }
    }
    return this.flush();
  }

  // ───────────── 夺渡口【新】（白龙庙，src/rules/ferry.ts） ─────────────

  private setupFerries(f: FerryInput) {
    const st: FerryState = { owner: f.zones.map((_, i) => f.owner?.[i] ?? 'enemy'), points: 0, wave: 0, role: {}, home: {} };
    for (const [uid, i] of Object.entries(f.bind)) { st.home[Number(uid)] = i; st.role[Number(uid)] = 'd'; }
    for (const side of ['ours', 'enemy'] as const) f.pools[side].forEach((ids, i) => ids.forEach((uid) => { st.home[uid] = i; st.role[uid] = 'd'; }));
    this.ferry = st;
    this.ferryFlags();
  }

  /** 算在哪一边：我方、友军（梁山喽啰）一边，敌方一边 */
  ferrySide(u: Unit): FerrySide {
    return u.side === 'enemy' ? 'enemy' : 'ours';
  }

  /** 渡口里两边各有几个人（被绑的、观战的不算） */
  ferryCount(i: number): Record<FerrySide, number> {
    const z = this.ferries!.zones[i];
    const n = { ours: 0, enemy: 0 };
    for (const u of this.active()) if (!this.spectators.has(u.uid) && !this.isBound(u) && inFerry(z, u)) n[this.ferrySide(u)]++;
    return n;
  }

  /** 正在守这个渡口的人（属于这个渡口、分派去守的，活着在场） */
  private ferryDefenders(i: number, side: FerrySide) {
    const st = this.ferry!;
    return this.active().filter((u) => st.home[u.uid] === i && st.role[u.uid] === 'd' && this.ferrySide(u) === side);
  }

  /**
   * 这人的任务（AI 17 / 18 和状态栏用）：守 / 夺哪个渡口。守的人渡口丢了就去夺回来；
   * 攻的人去最近一个在对方手里的渡口，都在自己手里就回去守自己的渡口。
   * AI 18（都监亲随）不属于哪个渡口：对方占着渡口就去夺最近的一处，没有就没有任务（照常主动进攻）。
   */
  ferryTask(u: Unit): { kind: 'hold' | 'take'; zone: number } | null {
    const st = this.ferry;
    if (!st || !u.alive || !u.present) return null;
    const side = this.ferrySide(u);
    const raider = st.home[u.uid] === undefined && u.ai.mode === 18;
    if (st.home[u.uid] === undefined && !raider) return null;
    const home = st.home[u.uid];
    if (raider || st.role[u.uid] === 'a') {
      let best = -1, bd = Infinity;
      this.ferries!.zones.forEach((z, i) => {
        if (st.owner[i] === side) return;
        const d = zoneDist(z, u);
        if (d < bd) { bd = d; best = i; }
      });
      if (best >= 0) return { kind: 'take', zone: best };
      // AI 18（都监亲随，负责人 2026-11-28）：对方一处渡口都没有就照常主动进攻
      if (raider) return null;
    }
    return { kind: st.owner[home] === side ? 'hold' : 'take', zone: home };
  }

  /** 状态栏、头顶上的任务字样 */
  ferryTaskLabel(u: Unit): { short: string; text: string } | null {
    const t = this.ferryTask(u);
    if (!t) return null;
    const name = this.ferries!.zones[t.zone].name;
    return t.kind === 'hold' ? { short: '守', text: `守·${name}` } : { short: '夺', text: `夺·${name}` };
  }

  /** 援军到齐后下一次复活要攒到几点；不复活的关是 null */
  private nextRevive(): number | null {
    const f = this.ferries!, st = this.ferry!;
    if (!f.revive || st.wave < f.waves.length) return null;
    return (f.waves.at(-1)?.at ?? 0) + f.revive * ((st.revived ?? 0) + 1);
  }

  /** 顶栏：援军点数和下一拨（援军到齐后是复活） */
  ferryInfo(): { points: number; next?: { at: number; name: string }; held: number } | null {
    const st = this.ferry;
    if (!st) return null;
    const w = this.ferries!.waves[st.wave];
    const nr = w ? null : this.nextRevive();
    const next = w ? { at: w.at, name: w.name } : nr !== null ? { at: nr, name: '复活一位倒下的好汉' } : undefined;
    return { points: st.points, held: st.owner.filter((o) => o === 'ours').length, ...(next ? { next } : {}) };
  }

  private ferryFlags() {
    const held = this.ferry!.owner.filter((o) => o === 'ours').length;
    for (const h of this.ferries!.heldFlags) {
      if (held >= h.n) this.flags.add(h.flag);
      else this.flags.delete(h.flag);
    }
  }

  /**
   * 比人数定归属（负责人 2026-11-28：两方回合结束都判）：我方（含友军）行动完、敌方回合开始前判一次，敌方行动完、下一回合开始时再判一次。
   * 判完守的人不够就叫攻的人回来。
   */
  private ferryJudge() {
    const f = this.ferries!, st = this.ferry!;
    const before = st.owner.filter((o) => o === 'ours').length;
    f.zones.forEach((z, i) => {
      const n = this.ferryCount(i);
      const now: FerrySide = n.ours > n.enemy ? 'ours' : n.enemy > n.ours ? 'enemy' : st.owner[i];
      if (now === st.owner[i]) return;
      st.owner[i] = now;
      if (now === 'ours') st.fresh = [...(st.fresh ?? []).filter((k) => k !== i), i];
      this.emit({ type: 'message', text: now === 'ours' ? `梁山好漢奪下了${z.name}！` : `官軍奪回了${z.name}！` });
      this.emit({ type: 'ferry', zone: i, owner: now });
    });
    const held = st.owner.filter((o) => o === 'ours').length;
    // 刚占齐全部渡口：下个敌方回合开始时都监身边加刷一队马军
    if (held === f.zones.length && before < held && f.allHeld?.length) st.allHeldDue = true;
    // 守的人不够了：离渡口最近的攻的人回来补位
    f.zones.forEach((z, i) => {
      const side = st.owner[i];
      const away = this.active().filter((u) => st.home[u.uid] === i && st.role[u.uid] === 'a' && this.ferrySide(u) === side).sort((a, b) => zoneDist(z, a) - zoneDist(z, b));
      for (let k = this.ferryDefenders(i, side).length; k < f.hold && away.length; k++) st.role[away.shift()!.uid] = 'd';
    });
    this.ferryFlags();
  }

  /** 整回合结束（下一回合开始、我方回合之前）：再判一次归属 → 攒援军点数、来援军（或复活）。刷兵在我方 / 敌方回合开始时（ferrySpawn） */
  private ferryTick() {
    const f = this.ferries!, st = this.ferry!;
    this.ferryJudge();
    const held = st.owner.filter((o) => o === 'ours').length;
    st.points += held;
    // 好汉援军只在我方手里的渡口登场；一处都没有就先等着，下回合再看（负责人 2026-11-28）
    while (st.wave < f.waves.length && st.points >= f.waves[st.wave].at) {
      const z = this.ourFerryZone();
      if (!z) { this.emit({ type: 'message', text: `${f.waves[st.wave].name}已到江邊，渡口卻都在官軍手裡，只得等奪下渡口再上岸。` }); break; }
      this.landWave(f.waves[st.wave++], z);
    }
    // 援军到齐后攒够点数复活一位倒下的好汉（一次一个）
    const nr = this.nextRevive();
    if (nr !== null && st.points >= nr) {
      // 开场就在庙旁的好汉回庙旁；后来的援军好汉随机回一处我方渡口，我方一处渡口都没有时援军好汉先不复活
      const fromWave = (u: Unit) => f.waves.some((w) => w.units.includes(u.uid));
      const anyOurs = st.owner.includes('ours');
      const fallen = this.units.filter((u) => u.side === 'player' && !u.alive && this.homes.has(u.uid) && (anyOurs || !fromWave(u))).sort((a, b) => b.level - a.level)[0];
      if (fallen) {
        const z = fromWave(fallen) ? this.ourFerryZone() : null;
        this.respawn(fallen, undefined, z ? zoneCenter(z) : undefined);
        st.revived = (st.revived ?? 0) + 1;
        this.emit({ type: 'message', text: `援軍點數到了 ${nr}：${fallen.name}重整旗鼓，回到${z ? z.name : '廟旁'}再戰！` });
        this.emit({ type: 'hp', uid: fallen.uid, hp: fallen.hp, mp: fallen.mp, delta: 0 });
      }
    }
  }

  /**
   * 渡口刷兵（负责人 2026-11-28：刷出来要能立刻行动）：我方回合开始时我方渡口刷梁山喽啰（和加点数、好汉援军同一时机，喽啰是友军，当回合友军段就动），敌方回合开始时官军渡口刷官兵
   * （和刚占齐渡口时加刷的马军）。新刷的兵：渡口守的人不到 hold 个就守，否则去进攻。
   */
  private ferrySpawn(phase: Side) {
    const f = this.ferries!, st = this.ferry!;
    const side: FerrySide = phase === 'enemy' ? 'enemy' : 'ours';
    const ready = (u: Unit) => { u.ended = false; u.acted = false; u.movementRemaining = u.stats.move; u.forcedMarch = false; u.turnStart = null; };
    f.zones.forEach((_, i) => {
      if (st.owner[i] !== side) return;
      const [lo, hi] = f.spawn;
      let n = lo + this.rng.int(hi - lo + 1);
      for (const uid of f.pools[side][i] ?? []) {
        if (n <= 0) break;
        if (!this.offField(uid)) continue;
        const u = this.unit(uid)!;
        st.role[uid] = this.ferryDefenders(i, side).length < f.hold ? 'd' : 'a';
        this.respawn(u);
        ready(u);
        n--;
      }
    });
    if (side === 'enemy' && st.allHeldDue) {
      st.allHeldDue = false;
      const who = (f.allHeld ?? []).filter((uid) => this.offField(uid));
      for (const uid of who) { const u = this.unit(uid)!; this.respawn(u); ready(u); }
      if (who.length) this.emit({ type: 'message', text: '渡口盡失，都監大怒，又遣一隊馬軍殺來！' });
    }
  }

  /**
   * 都监就近派兵夺渡口（负责人 2026-11-28）：每个敌方回合开始、刷完兵之后，我方手里的每处渡口，
   * 都监从还没有任务的敌兵里挑离它最近的几个去夺：刚丢的那回合 3–6 个（随机），之后仍在我方手里每回合再派 2 个（改 AI 17，归这处渡口：夺回后就守）。
   * 没有任务 = 不属于哪个渡口、也不在主动进攻：本阵还在戒备的（AI 2）和都监身边刷出来的亲随（AI 18）。
   * 已经有夺渡任务的不再改，已经主动进攻的也不重新派。
   */
  private ferryDispatch() {
    const f = this.ferries!, st = this.ferry!, d = f.dispatch!;
    const by = this.unit(d.by);
    f.zones.forEach((z, i) => {
      if (st.owner[i] !== 'ours') return;
      const pool = this.active().filter((u) => u.side === 'enemy' && u.uid !== d.by && st.home[u.uid] === undefined && (u.ai.mode === 2 || u.ai.mode === 18))
        .sort((a, b) => zoneDist(z, a) - zoneDist(z, b));
      const first = !!st.fresh?.includes(i);
      const n = Math.min(pool.length, first ? d.n[0] + this.rng.int(d.n[1] - d.n[0] + 1) : d.then ?? 0);
      if (!n) return;
      for (const u of pool.slice(0, n)) {
        st.home[u.uid] = i;
        st.role[u.uid] = 'd';
        (st.sent ??= {})[u.uid] = true;
        u.ai.mode = 17;
      }
      if (by && by.alive && by.present) this.emit({ type: 'say', uid: by.uid, speaker: by.name, text: first ? `${z.name}落在賊人手裡！離得近的${n}個，速速給我奪回來！` : `${z.name}還沒奪回來？再去${n}個！` });
      else this.emit({ type: 'message', text: `官軍${n}人轉去奪${z.name}！` });
    });
    st.fresh = [];
  }

  /** 随机挑一处我方手里的渡口，有几处时尽量不挑上一次登场的那处（负责人 2026-11-28）；一处都没有是 null */
  private ourFerryZone(): FerryZone | null {
    const st = this.ferry!, zones = this.ferries!.zones;
    const mine = zones.map((_, i) => i).filter((i) => st.owner[i] === 'ours');
    if (!mine.length) return null;
    const fresh = mine.length > 1 ? mine.filter((i) => i !== st.lastLand) : mine;
    const i = fresh[this.rng.int(fresh.length)];
    st.lastLand = i;
    return zones[i];
  }

  /** 一拨好汉援军在渡口 z 旁登场 */
  private landWave(w: FerryInput['waves'][number], z: FerryZone) {
    const c = zoneCenter(z);
    for (const uid of w.units) {
      const u = this.unit(uid);
      if (!u || !u.alive || u.present) continue;
      u.x = c.x;
      u.y = c.y;
      this.appear(u);
    }
    this.emit({ type: 'message', text: `援軍點數到了 ${w.at}：${w.name}趕到${z.name}！` });
    this.flags.add(w.flag);
  }

  /** 上一阵出战的人走回出列前的位置（站不了就站最近的空格），改成观战 */
  private sendDuelistBack() {
    const d = this.duelist;
    this.duelist = null;
    const u = d && this.unit(d.uid);
    if (!d || !u || !u.alive || !u.present || u.side !== 'player') return;
    (this.spectators as Set<number>).add(u.uid);
    u.defending = false;
    this.walkNear(u, d.x, d.y);
    this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
  }

  /** 走到 (x, y)，或走得到的、离它最近的空格（剧本演出，不耗移动力） */
  private walkNear(u: Unit, x: number, y: number) {
    const reach = this.reachOf(u, 99);
    const taken = this.occupied(u);
    let best: Cell[] = [], bestD = Math.abs(u.x - x) + Math.abs(u.y - y);
    for (const k of reach.keys()) {
      if (taken.has(k)) continue;
      const [cx, cy] = k.split(',').map(Number);
      const d = Math.abs(cx - x) + Math.abs(cy - y);
      if (d > bestD) continue;
      const path = pathTo(reach, cx, cy);
      if (path.length > 1 && (d < bestD || path.length < best.length)) { best = path; bestD = d; }
    }
    if (best.length) this.walk(u, best, true);
  }

  /** 我方回合结束：友军、敌方依次行动，然后进入下一回合 */
  endPlayerPhase(): BattleEvent[] {
    this.out = [];
    if (this.status !== 'playing' || this.phase !== 'player') return [];
    // 潜行关：发现我方的人到期还站着，就喊醒了全庄【新】
    if (this.stealth && !this.stealthOver && Object.entries(this.spotters).some(([uid, t]) => t <= this.turn && this.units[Number(uid)].alive && this.units[Number(uid)].present)) {
      this.finish('lost', this.stealth.lose);
      return this.flush();
    }
    if (this.cuju) {
      this.startPhase('enemy');
      this.runCujuAi('enemy');
      if (this.status !== 'playing') return this.flush();
      this.startTurn(this.turn + 1);
      this.record();
      return this.flush();
    }
    for (const side of ['ally', 'enemy'] as const) {
      this.startPhase(side);
      if (this.ferry && side === 'enemy') { this.ferryJudge(); this.ferrySpawn(side); }
      if (side === 'enemy') this.enemyPhaseTriggers();
      if (side === 'enemy' && this.ferries?.dispatch) this.ferryDispatch();
      if (this.status !== 'playing') return this.flush();
      for (const u of this.units.filter((x) => x.side === side && x.alive && !this.spectators.has(x.uid) && (x.present || this.ambushers.has(x.uid)))) {
        if (this.status !== 'playing') break;
        if (!u.alive || u.ended) continue;
        if (!u.present) {
          if (this.ambushers.has(u.uid)) this.ambushTurn(u);
          continue;
        }
        this.runAi(u);
      }
      if (this.status !== 'playing') return this.flush();
      // 抢囚车【新】：我方（含友军）回合结束推车，敌方回合结束拉车
      if (this.cart) {
        this.cartTick(side === 'ally' ? 'ours' : 'enemy');
        if (this.status !== 'playing') return this.flush();
      }
    }
    this.startTurn(this.turn + 1);
    this.record();
    return this.flush();
  }

  // ───────────── 时光倒流【新】 ─────────────

  /** 会随战斗变化的全部状态（地图、剧本、编组是固定的；随机数单独处理） */
  private state(): string {
    return JSON.stringify({
      units: this.units, items: this.items, turn: this.turn, phase: this.phase, turnLimit: this.turnLimit, status: this.status,
      objectives: this.objectives, fired: [...this.fired], scriptFlag: this.scriptFlag, turnParam: this.turnParam, flags: [...this.flags],
      pendingDeaths: this.pendingDeaths, teamExp: this.teamExp, clearGold: this.clearGold, ambushers: [...this.ambushers],
      expBySource: this.expBySource, benched: [...this.benched], used: this.used, turnAt: this.turnAt, spectators: [...this.spectators],
      spotters: this.spotters, alerts: this.alerts, calmed: this.calmed, cuju: this.cuju, royale: this.royale, credited: [...this.credited], lastHitBy: this.lastHitBy, fire: this.fire?.save(), blaze: this.blaze, stealthOver: this.stealthOver, bgm: this.bgm, unsealed: [...this.unsealed], trapSeals: this.trapSeals.map((c) => ({ ...c })),
      fought: [...this.fought], duelist: this.duelist, refused: this.refused, drugged: [...this.drugged],
      ...(this.siege ? { carts: [...this.prisonCarts], homes: [...this.homes] } : {}),
      ...(this.ferry ? { ferry: this.ferry } : {}),
      ...(this.cart ? { cartAt: this.cartAt } : {}),
    });
  }

  /** 我方回合开始时记一份状态，只留最近 REWIND_TURNS 份 */
  private record() {
    if (this.status !== 'playing' || this.phase !== 'player') return;
    this.history.push({ turn: this.turn, state: this.state() });
    while (this.history.length > REWIND_TURNS) this.history.shift();
  }

  /** 本回合开始后有没有变化（行动过、或者已经分出胜负） */
  private changedSinceTurnStart() {
    const top = this.history.at(-1);
    return !!top && this.state() !== top.state;
  }

  /**
   * 时光倒流会回到第几回合的开始；不能倒流时为 null。
   * 本回合动过（或打输了）就回到本回合开始，否则回到上一回合开始。
   */
  rewindTarget(): number | null {
    if (this.status === 'won') return null;
    if (this.changedSinceTurnStart()) return this.history.at(-1)!.turn;
    return this.history.length >= 2 ? this.history.at(-2)!.turn : null;
  }

  /** 时光倒流：恢复到 rewindTarget() 那一回合的我方回合开始，换种子重新掷随机数 */
  rewind(seed?: number): BattleEvent[] {
    this.out = [];
    if (this.rewindTarget() === null) return [];
    if (!this.changedSinceTurnStart()) this.history.pop();
    const s = JSON.parse(this.history.at(-1)!.state);
    // 单位按原对象原地恢复（画面和 AI 拿着的引用不失效）
    s.units.forEach((u: Unit, i: number) => Object.assign(this.units[i], u));
    this.items.splice(0, this.items.length, ...s.items);
    this.turn = s.turn;
    this.phase = s.phase;
    this.turnLimit = s.turnLimit;
    this.status = s.status;
    this.objectives = s.objectives;
    this.fired = new Set(s.fired);
    this.scriptFlag = s.scriptFlag;
    this.turnParam = s.turnParam;
    this.flags = new Set(s.flags ?? []);
    this.pendingDeaths = s.pendingDeaths;
    this.turnAt = s.turnAt ?? {};
    this.teamExp = s.teamExp;
    this.clearGold = s.clearGold;
    this.ambushers = new Set(s.ambushers);
    this.expBySource = s.expBySource;
    this.benched = new Set(s.benched ?? []);
    this.used = s.used ?? {};
    this.spotters = s.spotters ?? {};
    this.credited = new Set(s.credited ?? []);
    this.lastHitBy = s.lastHitBy ?? {};
    this.fought = new Set(s.fought ?? []);
    this.duelist = s.duelist ?? null;
    this.refused = s.refused ?? {};
    this.drugged = new Set(s.drugged ?? []);
    if (this.cuju && s.cuju) this.cuju = s.cuju;
    if (this.ferry && s.ferry) this.ferry = s.ferry;
    if (this.royale && s.royale) this.royale = s.royale;
    if (this.fire && s.fire) this.fire.load(s.fire);
    this.blaze = s.blaze ?? [];
    this.stealthOver = s.stealthOver ?? false;
    this.alerts = s.alerts ?? {};
    this.calmed = s.calmed ?? {};
    this.bgm = s.bgm ?? null;
    this.unsealed = new Set(s.unsealed ?? []);
    for (const c of this.trapSeals) this.board.blocked[c.y * this.board.width + c.x] = 0;
    this.trapSeals = (s.trapSeals ?? []).map((c: { x: number; y: number; tile?: number }) => ({ ...c }));
    for (const c of [...this.sealed, ...this.trapSeals]) {
      const i = c.y * this.board.width + c.x;
      this.board.blocked[i] = this.unsealed.has(i) ? 0 : 1;
    }
    if (this.fire || this.blaze.length) this.emit({ type: 'fire', cells: this.fireCells() });
    if (s.spectators) { const sp = this.spectators as Set<number>; sp.clear(); for (const id of s.spectators) sp.add(id); }
    if (s.carts) { const pc = this.prisonCarts as Set<number>; pc.clear(); for (const id of s.carts) pc.add(id); }
    if (s.homes) for (const [id, h] of s.homes) this.homes.set(id, h);
    if (s.cartAt !== undefined) this.cartAt = s.cartAt;
    this.rng.reseed(seed);
    this.emit({ type: 'phase', side: 'player', turn: this.turn });
    const prompt = this.data.prompts?.[0];
    if (this.awaitingSignal && prompt) this.emit({ type: 'ask', prompt });
    return this.flush();
  }

  /**
   * 酒店请客的增益【新】（src/rules/feast.ts）：开场剧本演完后在场的我方全员都加上（半路登场的不算）。
   * 第 1 回合开始时增益也会扣一回合，所以多记一回合，正好管满 FEAST_TURNS 个我方回合。
   */
  private applyFeast() {
    const list = this.feast;
    this.feast = undefined;
    if (!list?.length) return;
    const who = this.units.filter((u) => u.side === 'player' && u.present && u.alive && !this.spectators.has(u.uid));
    if (!who.length) return;
    for (const u of who) {
      u.buffs = applyBuffs(u.buffs, list.map((b) => ({ ...b, turns: b.turns + 1 })), list[0].source ?? '请客');
      refreshStats(u, this.data);
    }
    const text = list.map((b) => `${buffName(b.stat)}+${b.value}`).join('、');
    this.emit({ type: 'message', text: `酒足飯飽，眾人${text}，持續 ${Math.max(...list.map((b) => b.turns))} 回合。` });
  }

  private startTurn(t: number) {
    this.turn = t;
    if (t > 1) this.insiderGates();
    if (t > 1 && this.ferry) this.ferryTick();
    if (t > 1) this.runTurnTriggers(t - 1);
    if (this.status !== 'playing') return;
    if (this.cuju && this.cujuClock(t)) return;
    if (this.royale) {
      this.royaleTick(t);
      if (this.status !== 'playing') return;
    }
    if (this.turnLimit && t > this.turnLimit) return this.finish('lost', '限制回合數已到，未完成任務，遊戲失敗！');
    // 火势蔓延【新】：每回合开始烧开一圈（有人站着的格子不点着）
    const fire = this.fire;
    if (fire && t > 1) {
      fire.spread(new Set(this.active().map((u) => u.y * this.board.width + u.x)));
      this.emit({ type: 'fire', cells: this.fireCells() });
    }
    // 回合开始：装备回复 → 火燎 → 中毒 → 状态回合数 −1
    const burned: string[] = [];
    for (const u of this.active()) {
      const hp0 = u.hp, mp0 = u.mp;
      u.hp = Math.min(u.stats.maxHp, u.hp + u.stats.regenHp);
      u.mp = Math.min(u.stats.maxMp, u.mp + u.stats.regenMp);
      // 火旁边的人掉血，不会烧死【新】
      if (fire && t > 1 && !this.spectators.has(u.uid) && fire.scorches(u.x, u.y)) {
        u.hp = Math.max(1, u.hp - Math.max(1, Math.floor((u.stats.maxHp * fire.input.damagePct) / 100)));
        burned.push(u.name);
      }
      if (u.poisonTurns > 0) {
        const loss = Math.max(1, Math.floor(u.stats.maxHp / 20));
        u.hp = Math.max(1, u.hp - loss); // 毒不致死【待核】
        this.emit({ type: 'message', text: `${u.name}毒發，生命力損失 ${loss} 點。` });
      }
      if (u.hp !== hp0 || u.mp !== mp0) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: u.hp - hp0, mpDelta: u.mp - mp0 });
      if (u.poisonTurns > 0 && --u.poisonTurns === 0) refreshStats(u, this.data);
      if (u.stunTurns > 0) u.stunTurns--;
      // 蒙汗药的劲过了【新】
      if (u.stunTurns === 0 && this.drugged.delete(u.uid)) {
        this.emit({ type: 'status', uid: u.uid, text: '醒過來了' });
        this.noteDid(u, 'wake');
      }
      if (u.panicTurns && --u.panicTurns === 0) this.emit({ type: 'status', uid: u.uid, text: '回過神來' });
      if (u.buffs.length) {
        // 0 表示本关持续；限时效果扣到 0 时立即移除，不转成本关持续。
        u.buffs = u.buffs.filter((b) => b.turns === 0 || --b.turns > 0);
        refreshStats(u, this.data);
      }
    }
    if (burned.length) this.emit({ type: 'message', text: `${burned.join('、')}離火太近，被燒傷了。` });
    this.checkDid();
    if (this.status !== 'playing') return;
    this.startPhase('player');
    // 夺渡口：我方回合开始时我方渡口刷梁山喽啰，和加点数、好汉援军同一个时机（负责人 2026-11-28）
    if (this.ferry) this.ferrySpawn('player');
  }

  /** 这个人本回合还会轮到自己行动吗（顺序：我方 → 友军 → 敌方） */
  private actsLater(u: Unit) {
    const order = { player: 0, ally: 1, enemy: 2 } as const;
    return order[u.side] > order[this.phase];
  }

  private startPhase(side: Side) {
    this.phase = side;
    if (this.cuju) {
      this.cuju.locked = false;
      this.cuju.over = false;
    }
    for (const u of this.units.filter((x) => x.side === side)) {
      if (u.defending) {
        u.defending = false;
        this.emit({ type: 'defend', uid: u.uid, on: false });
      }
      u.movementRemaining = u.stats.move;
      u.forcedMarch = false;
      u.acted = false;
      u.turnStart = null;
      u.ended = u.stunTurns > 0;
    }
    this.refreshChains();
    this.emit({ type: 'phase', side, turn: this.turn });
    const prompt = this.data.prompts?.[0];
    if (side === 'player' && this.awaitingSignal && prompt) this.emit({ type: 'ask', prompt });
  }

  private flush() {
    const o = this.out;
    this.out = [];
    return o;
  }
  /** 正在执行剧本区块（>0）：这时发出的事件标上 script，画面双击快进时照常播放（负责人 2026-11-23：快进不跳剧情动画）【新】 */
  private scriptDepth = 0;
  private emit(e: BattleEvent) {
    if (this.scriptDepth > 0) Object.defineProperty(e, 'script', { value: true, enumerable: false });
    if (this.teaching && SOFT_EVENTS.has(e.type)) this.soft.add(e);
    this.out.push(e);
  }

  // ───────────── 指令 ─────────────

  move(u: Unit, x: number, y: number): BattleEvent[] {
    this.out = [];
    if (!this.canMove(u)) return [];
    const reach = this.reachOf(u, u.movementRemaining + (u.forcedMarch ? 0 : forcedExtra(u)));
    let n = reach.get(key(x, y));
    if (!n || n.cost === 0) return [];
    if (!u.turnStart) u.turnStart = { x: u.x, y: u.y, facing: u.facing, movement: u.movementRemaining };
    let path = pathTo(reach, x, y);
    // 盘问【新】：走进会盘问的哨兵眼前，就在那一格被拦下（后面的路不走了）
    // 伪装的人路过看得穿伪装的人眼前，也在那一格停下、被识破（负责人 2026-11-24：不只看停下的位置）【新】
    const stops = [this.questionStop(u, path), this.seerStop(u, path)].filter((i) => i > 0);
    const stop = stops.length ? Math.min(...stops) : 0;
    if (stop > 0 && stop < path.length - 1) {
      path = path.slice(0, stop + 1);
      n = reach.get(key(path[stop].x, path[stop].y))!;
    }
    const forced = n.cost > u.movementRemaining;
    this.walk(u, path);
    if (forced) {
      u.forcedMarch = true;
      u.movementRemaining = 0;
      u.ended = true;
    } else u.movementRemaining -= n.cost;
    if (u.side === 'player') this.noteDid(u, 'move');
    this.passed = { uid: u.uid, path };
    try {
      this.afterAction();
    } finally {
      this.passed = null;
    }
    // 移动中出了任何事（剧情区块、被哨兵发现、开宝箱、提示以外的消息……），这次移动就定下来，不能撤销【新】（负责人 2026-11-22）
    if (this.out.some((e) => !(e.type === 'move' && e.uid === u.uid) && !(e.type === 'status' && e.text === AREA_HINT) && !this.soft.has(e))) u.turnStart = null;
    return this.flush();
  }

  /** 这条路上第一格被会盘问、这回合还会拦人的哨兵看见的位置（0 = 没有） */
  private questionStop(u: Unit, path: { x: number; y: number }[]): number {
    if (u.side !== 'player' || !this.watchQuestion.size || this.stealthOver) return 0;
    for (let i = 1; i < path.length; i++)
      for (const [uid, r] of this.watchers) {
        const w = this.units[uid];
        if (!this.watchQuestion.has(uid) || !w?.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0 || uid in this.spotters) continue;
        if (!this.watchTrust.get(uid)?.includes(u.classId) || !this.mayQuestion(uid, u.uid)) continue;
        if (this.sees(w, path[i], r)) return i;
      }
    return 0;
  }

  /** 伪装的人这条路上第一格走进看得穿伪装的人（劫牢的包节级、巡逻兵丁）视线的位置（0 = 没有）【新】 */
  private seerStop(u: Unit, path: { x: number; y: number }[]): number {
    if (!u.disguised || !this.seers.size) return 0;
    for (let i = 1; i < path.length; i++)
      for (const [uid, r] of this.seers) {
        const w = this.unit(uid);
        if (!w || !w.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0 || this.watchTrust.get(uid)?.includes(u.classId)) continue;
        if (this.sees(w, path[i], r)) return i;
      }
    return 0;
  }

  private mayQuestion(watcher: number, who: number) {
    const last = this.questioned.get(`${watcher}:${who}`);
    return last === undefined || this.turn - last > 2;
  }

  /**
   * 撤销移动【新】（负责人 2026-11-22）：本回合移动过、还没出手；原来的格子没被别人占住；
   * 移动后没有触发剧情、没开宝箱、没用 / 给 / 收道具（这些都会清掉 turnStart，见 lockUndo、move、pickup、useItem、giveItem）。
   */
  canUndo(u: Unit) {
    const s = u.turnStart;
    if (!s || u.acted || u.side !== this.phase || this.status !== 'playing') return false;
    return !this.units.some((t) => t !== u && t.alive && t.present && t.x === s.x && t.y === s.y);
  }

  /** 剧情一发生，本回合这一方已经走过的人都不能再撤销移动（剧情可能已经按他们的位置改了局面）【新】 */
  private lockUndo() {
    for (const t of this.units) if (t.side === this.phase) t.turnStart = null;
  }
  undoMove(u: Unit): BattleEvent[] {
    if (!this.canUndo(u)) return [];
    const s = u.turnStart!;
    u.x = s.x;
    u.y = s.y;
    u.facing = s.facing;
    u.movementRemaining = s.movement;
    u.forcedMarch = false;
    u.ended = false;
    u.turnStart = null;
    return [{ type: 'move', uid: u.uid, path: [{ x: u.x, y: u.y }], facing: u.facing }];
  }

  attack(u: Unit, t: Unit): BattleEvent[] {
    this.out = [];
    if (!this.attackTargets(u).includes(t)) return [];
    this.cast(u, attackSkill(u, this.data), t, false);
    this.endAction(u);
    return this.flush();
  }

  /** 使用技能：消耗气力，攻击后用完剩余移动力 */
  useSkill(u: Unit, skill: SkillDef, cell: Cell): BattleEvent[] {
    this.out = [];
    if (!this.canAct(u) || u.acted || u.mp < skillCost(skill, u, cell)) return [];
    if (!learnedSkills(u, this.data).includes(skill)) return [];
    if (this.covertLocked(u, skill)) return [];
    if (!this.skillTargets(u, skill).some((c) => c.x === cell.x && c.y === cell.y)) return [];
    this.cast(u, skill, cell, false);
    this.endAction(u);
    return this.flush();
  }

  private endAction(u: Unit) {
    u.acted = true;
    u.ended = true;
    u.movementRemaining = 0;
    this.afterAction();
  }

  defend(u: Unit): BattleEvent[] {
    this.out = [];
    if (!this.canAct(u)) return [];
    u.defending = true;
    u.ended = true;
    this.emit({ type: 'defend', uid: u.uid, on: true });
    this.noteDid(u, 'defend');
    this.checkDid();
    return this.flush();
  }

  rest(u: Unit): BattleEvent[] {
    this.out = [];
    if (!this.canAct(u) || u.acted) return [];
    this.applyRest(u);
    u.ended = true;
    this.noteDid(u, 'rest');
    this.checkDid();
    return this.flush();
  }

  private applyRest(u: Unit) {
    const hp0 = u.hp;
    const mp0 = u.mp;
    u.hp = Math.min(u.stats.maxHp, u.hp + Math.max(1, Math.floor(u.stats.maxHp / REST_DIVISOR)));
    u.mp = Math.min(u.stats.maxMp, u.mp + Math.max(1, Math.floor(u.stats.maxMp / REST_DIVISOR)));
    this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: u.hp - hp0, mpDelta: u.mp - mp0, text: '休息' });
    this.gainExp(u, restExp(u.hp - hp0, u.mp - mp0, this.rng), 'rest');
  }

  /**
   * 回合终了时还没行动的我方人物的默认行动【新】（负责人 2026-11-13，第 2 条 2026-11-14 改为用回气技能）：
   * 体力不满 → 休息；只有气力不满 → 有能用的集气技（回气的技能）就对自己用，没有就休息；都满 → 防御。
   * 道具不会被自动使用。
   */
  autoAct(u: Unit): BattleEvent[] {
    if (u.side !== 'player' || !this.canAct(u)) return [];
    const note = (text: string): BattleEvent => ({ type: 'message', text });
    const rest = () => [note(`${u.name}自動休息。`), ...this.rest(u)];
    const defend = () => [note(`${u.name}自動防禦。`), ...this.defend(u)];
    if (!u.acted && u.hp < u.stats.maxHp) return rest();
    if (u.mp < u.stats.maxMp) {
      const skill = this.mpSkill(u);
      if (skill) return [note(`${u.name}自動使用${this.tr(skill.name)}。`), ...this.useSkill(u, skill, u)];
      if (!u.acted) return rest();
    }
    return defend();
  }

  /** 我方还没行动、回合终了时会自动行动的人物 */
  autoActUnits(): Unit[] {
    return this.phase === 'player' ? this.units.filter((u) => u.side === 'player' && this.canAct(u)) : [];
  }

  /**
   * 回合终了自动用的回气技能：已习得、气力付得起、能对自己施放、用完气力净增的集气技里，
   * 挑用完后气力最多的；一样多就挑耗气少的。没有返回 undefined。
   */
  mpSkill(u: Unit): SkillDef | undefined {
    if (!this.canAct(u) || u.acted) return undefined;
    const cost = (s: SkillDef) => skillCost(s, u, u);
    const after = (s: SkillDef) => Math.min(u.stats.maxMp, u.mp - cost(s) + Math.floor(u.stats.maxMp / Math.max(1, s.power)));
    return learnedSkills(u, this.data)
      .filter((s) => isRechargeSkill(s) && u.mp >= cost(s) && after(s) > u.mp)
      .filter((s) => this.skillTargets(u, s).some((c) => c.x === u.x && c.y === u.y))
      .sort((a, b) => after(b) - after(a) || cost(a) - cost(b))[0];
  }

  wait(u: Unit): BattleEvent[] {
    if (!this.canAct(u)) return [];
    u.ended = true;
    return [];
  }

  /** 可以使用的道具槽（回复、解毒解昏、抗毒抗昏、增益；类型 15–22） */
  usableSlots(u: Unit): number[] {
    if (!this.canAct(u) || this.cuju) return [];
    return u.slots.flatMap((id, k) => (isUsable(itemOf(this.data, id)) ? [k] : []));
  }

  /**
   * 道具能用在谁身上：自己和上下左右相邻格的非敌方单位。
   * 原版"使用"指令（0x409618）调 0x40d5d0(位置, 0, 1)，沿 4 个方向标出距离 0–1 的格子；
   * 执行时（0x409798）只要光标处的单位不是敌方（unit+0x3b ≠ 2）就交给 0x408dc0。
   */
  itemTargets(u: Unit, slot: number): Unit[] {
    if (!this.usableSlots(u).includes(slot)) return [];
    return this.active().filter((t) => dist(u, t) <= 1 && !hostile(u, t));
  }

  /** 使用道具：不算行动、不消耗移动力、不限次数（原版 0x409798 → 0x408dc0 → 0x4094e0，不碰行动结束标志） */
  useItem(u: Unit, slot: number, target: Unit = u): BattleEvent[] {
    this.out = [];
    if (!this.itemTargets(u, slot).includes(target)) return [];
    const area = itemOf(this.data, u.slots[slot])?.area ? this.areaTargets(u) : [];
    const used = u.slots[slot];
    this.applyItem(u, slot, target);
    this.gainExp(u, itemExp(this.rng), 'item');
    u.turnStart = null;
    target.turnStart = null; // 用在别人身上：对方也不能再撤销移动
    for (const x of area) x.turnStart = null;
    this.noteDid(u, 'item', used);
    const fired = this.fired.size;
    this.checkDid();
    // 剧情道具设了标志（公孙胜照天书三回破尽妖法）：flag 区块立刻接着演，不等下一次行动【新】
    if (this.fired.size > fired && this.status === 'playing') this.runCondBlocks();
    return this.flush();
  }

  /**
   * 给予的对象：上下左右相邻的我方人物。原版"給予"指令（0x4095ec）调 0x40d5d0(位置, 1, 1)，
   * 执行时（0x409752）要求对方是我方（unit+0x3b = 0）。
   */
  giveTargets(u: Unit, slot: number): Unit[] {
    if (!this.canAct(u) || u.side !== 'player' || !u.slots[slot] || u.slots[slot] > 200) return [];
    return this.active().filter((t) => t !== u && t.side === 'player' && dist(u, t) === 1);
  }

  /**
   * 给予：放进对方随身物品栏的第一个空位（装备也一样，交过去再由对方装上），打铁次数跟着走；
   * 对方道具栏满了就不给（0x409460 返回 0）。不算行动（0x409752 不碰行动结束标志）。
   */
  giveItem(u: Unit, slot: number, target: Unit): BattleEvent[] {
    this.out = [];
    if (!this.giveTargets(u, slot).includes(target)) return [];
    const it = itemOf(this.data, u.slots[slot])!;
    const k = freeBagSlot(target.slots);
    if (k < 0) {
      this.emit({ type: 'message', text: `${target.name}的道具已滿。` });
      return this.flush();
    }
    target.slots[k] = u.slots[slot];
    target.forge[k] = u.forge[slot] ?? 0;
    this.clearSlot(u, slot);
    u.turnStart = null;
    target.turnStart = null; // 收东西的人也不能再撤销移动（负责人 2026-11-22）
    this.emit({ type: 'message', text: `${u.name}把${this.tr(it.name)}交給了${target.name}。` });
    this.noteDid(u, 'give');
    this.checkDid();
    return this.flush();
  }

  /** 丢弃【新：原版战斗菜单里的丟棄未核对】 */
  discardItem(u: Unit, slot: number): BattleEvent[] {
    this.out = [];
    const it = itemOf(this.data, u.slots[slot]);
    if (!this.canAct(u) || u.side !== 'player' || !it) return [];
    this.clearSlot(u, slot);
    this.emit({ type: 'message', text: `${u.name}丟棄了${this.tr(it.name)}。` });
    return this.flush();
  }

  /**
   * 装备 / 卸下（原版命令 8"裝備"在菜单里直接完成，不算行动）：
   * 物品栏里的装备换进对应的装备栏（原来的换到这一格）；装备栏里的则卸到第一个空的物品栏。
   */
  equipItem(u: Unit, slot: number): BattleEvent[] {
    this.out = [];
    const it = itemOf(this.data, u.slots[slot]);
    if (!this.canAct(u) || u.side !== 'player' || !it) return [];
    let to: number;
    if (slot < EQUIP_SLOTS) {
      to = freeBagSlot(u.slots);
      if (to < 0) {
        this.emit({ type: 'message', text: '道具已滿，無法卸下。' });
        return this.flush();
      }
    } else {
      to = equipSlotOf(it);
      if (to < 0 || !canEquip(this.data.classes[u.classId], it, this.data)) {
        this.emit({ type: 'message', text: `${u.name}不能裝備${this.tr(it.name)}。` });
        return this.flush();
      }
    }
    if (u.storyGear?.[slot] || u.storyGear?.[to]) {
      this.emit({ type: 'message', text: '本场暂以拳脚应战，原武器已妥善保管。' });
      return this.flush();
    }
    [u.slots[slot], u.slots[to]] = [u.slots[to] ?? 0, u.slots[slot]];
    [u.forge[slot], u.forge[to]] = [u.forge[to] ?? 0, u.forge[slot] ?? 0];
    const before = u.stats.move;
    refreshStats(u, this.data);
    this.adjustMovement(u, u.stats.move - before);
    u.turnStart = null;
    this.emit({ type: 'message', text: `${u.name}${slot < EQUIP_SLOTS ? '卸下' : '裝備'}了${this.tr(it.name)}。` });
    this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    return this.flush();
  }

  canEquipItem(u: Unit, slot: number): boolean {
    const it = itemOf(this.data, u.slots[slot]);
    if (!it || u.side !== 'player' || !this.canAct(u)) return false;
    if (u.storyGear?.[slot] || u.storyGear?.[equipSlotOf(it)]) return false;
    if (slot < EQUIP_SLOTS) return freeBagSlot(u.slots) >= 0;
    return equipSlotOf(it) >= 0 && canEquip(this.data.classes[u.classId], it, this.data);
  }

  private clearSlot(u: Unit, slot: number) {
    u.slots[slot] = 0;
    u.forge[slot] = 0;
    if (slot < EQUIP_SLOTS) {
      const before = u.stats.move;
      refreshStats(u, this.data);
      this.adjustMovement(u, u.stats.move - before);
    }
  }

  /** 移动力变了（换装备、增益）时，本回合还没走完的部分跟着变 */
  private adjustMovement(u: Unit, delta: number) {
    if (!delta || u.side !== this.phase || u.ended || u.acted) return;
    u.movementRemaining = Math.max(0, u.movementRemaining + delta);
  }

  /** 道具效果（EXE 0x408dc0）：回复、解毒解昏、限时效果；战报按原版"甲使用了某某，乙生命力恢復了 N 點。" */
  private applyItem(u: Unit, slot: number, t: Unit = u) {
    const it = itemOf(this.data, u.slots[slot])!;
    this.clearSlot(u, slot);
    this.emit({ type: 'sound', name: 'm10' }); // 使用道具音（EXE 0x408dc0）
    // 群体药（萬靈藥、回春丹，负责人 2026-11-26）：自己和上下左右相邻的友方各按本药回复，选谁都一样
    for (const x of it.area ? this.areaTargets(u) : [t]) this.itemEffect(u, it, x);
  }

  /** 群体药的对象：使用者和相邻的非敌对单位 */
  areaTargets(u: Unit): Unit[] {
    return [u, ...this.active().filter((x) => x !== u && dist(u, x) === 1 && !hostile(u, x))];
  }

  private itemEffect(u: Unit, it: Item, t: Unit) {
    const name = this.tr(it.name);
    const hp0 = t.hp, mp0 = t.mp;
    if (it.healHp) t.hp = it.healHp < 0 ? t.stats.maxHp : Math.min(t.stats.maxHp, t.hp + it.healHp);
    if (it.healMp) t.mp = it.healMp < 0 ? t.stats.maxMp : Math.min(t.stats.maxMp, t.mp + it.healMp);
    const who = `${u.name}使用了${name}，${t === u ? '' : t.name}`;
    if (it.healHp) this.emit({ type: 'message', text: it.healHp < 0 ? `${who}生命力全部恢復` : `${who}生命力恢復了${t.hp - hp0}點。` });
    if (it.healMp) this.emit({ type: 'message', text: it.healMp < 0 ? `${who}氣力全部恢復` : `${who}氣力恢復了${t.mp - mp0}點。` });
    let cured = false;
    if ((it.type === 18 || it.curePoison) && t.poisonTurns > 0) (t.poisonTurns = 0), (cured = true);
    if ((it.type === 19 || it.cureStun) && t.stunTurns > 0) {
      t.stunTurns = 0;
      cured = true;
      // 昏迷时这回合本来不能行动；解昏后照常行动【新】
      if (t.side === this.phase && !t.acted) t.ended = false;
    }
    if (cured) this.emit({ type: 'message', text: `${who}狀態恢復正常了！` });
    const buffs = itemBuffs(it);
    const move0 = t.stats.move;
    // 同一道具再用一次：只刷新回合，不叠加【新】
    if (buffs.length) t.buffs = applyBuffs(t.buffs, buffs, name);
    refreshStats(t, this.data);
    this.adjustMovement(t, t.stats.move - move0);
    if (buffs.length) this.emit({ type: 'message', text: `${who}${buffs.map((b) => `${buffName(b.stat)}${b.value ? `+${b.value}` : ''}`).join('、')}，持續 ${Math.max(...buffs.map((b) => b.turns))} 回合。` });
    if (!it.healHp && !it.healMp && !cured && !buffs.length && !it.story) this.emit({ type: 'message', text: `${who}沒有效果。` });
    this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: t.hp - hp0, mpDelta: t.mp - mp0, text: name });
  }

  // ───────────── 结算 ─────────────

  private walk(u: Unit, path: Cell[], script = false) {
    if (path.length < 2) return;
    const last = path[path.length - 1], prev = path[path.length - 2];
    u.x = last.x;
    u.y = last.y;
    u.facing = facingTowards(prev, last, u.facing);
    this.emit(script ? { type: 'move', uid: u.uid, path, facing: u.facing, script } : { type: 'move', uid: u.uid, path, facing: u.facing });
    this.refreshChains();
    if (this.siege && u.side !== 'enemy') this.freeCaptives();
    // 原版只有我方在移动的每一帧检查脚下的格子（0x405500 → 0x409c30），踩上宝箱才拾起。
    // 重制版【新：负责人 2026-11-12】：只有我方，走到宝箱上或上下左右相邻的格子（路过也算）就自动打开
    if (u.side !== 'player' && !this.royale) return; // 吃鸡：谁都能开宝箱
    const full = new Set<GroundItem>();
    for (const c of path.slice(1))
      for (const g of this.items.filter((g) => dist(g, c) <= 1)) if (!full.has(g) && !this.pickup(u, g)) full.add(g);
  }

  /**
   * 打开宝箱（原版拾取 EXE 0x4054e0 / 0x409460）：物品号 ≤ 200 才能拾，放进随身物品栏的第一个空位；
   * 物品栏满了就留着，提示一句（原版不提示）【新】。返回是否拾到。
   */
  private pickup(u: Unit, g: GroundItem): boolean {
    if (g.item > 200 || !this.items.includes(g)) return false;
    const slot = freeBagSlot(u.slots);
    if (slot < 0) {
      if (u.side === 'player') this.emit({ type: 'message', text: `${u.name}的道具已滿，打不開寶箱。` });
      return false;
    }
    this.items.splice(this.items.indexOf(g), 1);
    u.slots[slot] = g.item;
    u.forge[slot] = 0;
    u.turnStart = null; // 拾取后不能撤销移动
    refreshStats(u, this.data);
    this.emit({ type: 'pickup', uid: u.uid, x: g.x, y: g.y, item: g.item });
    this.emit({ type: 'message', text: `${u.name}得到了${this.tr(itemOf(this.data, g.item)!.name)}。` });
    return true;
  }

  /**
   * 普通攻击与技能的结算。范围内每个目标各自判定命中、必杀与伤害（原版逐个目标调用 0x406c60），
   * 多段技能只是把这一次的伤害按比例分段显示。
   */
  private cast(u: Unit, skill: SkillDef, cell: Cell, counter: boolean) {
    if (this.cuju && !isSupportSkill(skill)) return this.kickCast(u, skill, cell);
    const targets = this.affected(u, skill, cell);
    const area = this.skillArea(u, skill, cell);
    if (cell.x !== u.x || cell.y !== u.y) u.facing = facingTowards(u, cell, u.facing);
    const cost = skillCost(skill, u, cell);
    u.mp -= cost;
    (this.used[u.uid] ??= []).push(skill.skillId);
    const basic = skill === attackSkill(u, this.data);
    // 教学关的 did 触发：从背后 / 侧面出手（flank）记在 attack / skill 前面，先判「打到背后了」再判「出手了」
    const did = counter ? 'counter' : basic ? 'attack' : 'skill';
    if (skill.drug) return this.serveDrug(u, skill, targets, area, cell);
    if (skill.calm) return this.calmCast(u, skill, targets, area, cell);
    // 伪装的人主动出手打敌人就被识破【新】（反击不算：防御时被打才会反击，敌人本来不打他）
    if (u.disguised && !counter && !isSupportSkill(skill) && targets.some((t) => t.side === 'enemy')) this.unmask(u, '识破');
    if (this.banquet && u.side === 'player' && !this.flags.has(this.banquet.flag)) this.checkAlarm(targets);
    if (isSupportSkill(skill)) {
      this.noteDid(u, did);
      this.emit({ type: 'attack', uid: u.uid, skill, cell, area, facing: u.facing, hits: [], counter });
      if (cost && !targets.includes(u)) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
      const name = this.tr(skill.name);
      let healed = 0;
      if (isStanceSkill(skill)) {
        if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
        this.emit({ type: 'message', text: `${u.name}使出${name}！` });
        const t = targets[0] ?? u; // buffAlly：自己或相邻队友
        if (t !== u) t.turnStart = null;
        return this.addBuffs(t, skill.selfBuffs, name);
      }
      if (skill.buffAlly && isChargeSkill(skill) && skill.restoreHp) {
        // 红颜回春（负责人 2026-11-28）：气、体力、增益都给所选的人（自己或相邻队友）
        const t = targets[0] ?? u;
        if (t !== u) t.turnStart = null;
        const hp0 = t.hp, mp0 = t.mp;
        t.mp = Math.min(t.stats.maxMp, t.mp + Math.floor(t.stats.maxMp / Math.max(1, skill.power)));
        t.hp = Math.min(t.stats.maxHp, t.hp + Math.floor(t.stats.maxHp / skill.restoreHp));
        this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: t.hp - hp0, mpDelta: t.mp - mp0, text: name });
        if (u.side === 'player') this.gainExp(u, healExp(t.hp - hp0, this.rng), 'heal');
        return this.addBuffs(t, skill.selfBuffs, name);
      }
      if (skill.buffAlly && isChargeSkill(skill)) {
        // 可给队友的集气技（晁盖 天王聚义式、吴用 运筹帷幄）：气回给施放者自己，增益加在所选的人（自己或相邻队友）身上
        const t = targets[0] ?? u;
        if (t !== u) t.turnStart = null;
        const mp0 = u.mp;
        u.mp = Math.min(u.stats.maxMp, u.mp + Math.floor(u.stats.maxMp / Math.max(1, skill.power)));
        this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0, mpDelta: u.mp - mp0, text: name });
        return this.addBuffs(t, skill.selfBuffs, name);
      }
      for (const t of targets) {
        if (t !== u) t.turnStart = null; // 被队友的回复 / 集气技照顾到，就不能再撤销移动（同给别人用道具）【新】（负责人 2026-11-22）
        const hp0 = t.hp, mp0 = t.mp;
        const div = Math.max(1, skill.power);
        if (isChargeSkill(skill)) t.mp = Math.min(t.stats.maxMp, t.mp + Math.floor(t.stats.maxMp / div));
        else t.hp = Math.min(t.stats.maxHp, t.hp + Math.floor(t.stats.maxHp / div));
        healed += t.hp - hp0;
        this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: t.hp - hp0, mpDelta: t.mp - mp0, text: name });
        const r = skill.healRegen;
        if (r) this.addBuffs(t, [{ stat: 'regenHp', value: Math.max(1, Math.floor(t.stats.maxHp / r.divisor)), turns: r.turns }], name);
        if (skill.cure && (t.poisonTurns > 0 || t.stunTurns > 0)) {
          t.poisonTurns = 0;
          if (t.stunTurns > 0) {
            t.stunTurns = 0;
            if (t.side === this.phase && !t.acted) t.ended = false; // 同解昏迷的道具：解了就能照常行动
          }
          this.emit({ type: 'status', uid: t.uid, text: '狀態恢復' });
          this.emit({ type: 'message', text: `${t.name}狀態恢復正常了！` });
        }
      }
      if (isHealSkill(skill) && u.side === 'player') this.gainExp(u, healExp(healed, this.rng), 'heal');
      // 援气的增益只给受援的队友，对自己用不加（神行渡气 移动 +1，负责人 2026-11-28）
      if (isAllyChargeSkill(skill)) { for (const t of targets) if (t !== u) this.addBuffs(t, skill.selfBuffs, name); return; }
      return this.addBuffs(u, skill.selfBuffs, name);
    }
    const feint = this.tune?.feint;
    this.refreshChains();
    const att = this.towerSelf(u);
    const hits = targets.map((t) => ({ t, r: feint && u.classId === feint.by && t.classId === feint.target ? feintHit(skill) : this.walled(t, u) ? wallHit(skill) : rollAttack(att, t, falloffSkill(skill, u, cell, t), this.rng, counter) }));
    if (feint?.flag !== undefined && hits.some(({ t }) => u.classId === feint.by && t.classId === feint.target)) this.flags.add(feint.flag);
    if (!counter && hits.some(({ r }) => r.backstab !== 'front')) this.noteDid(u, 'flank');
    this.noteDid(u, did);
    for (const { t } of hits) if (t.defending) this.noteDid(t, 'guard');
    this.emit({ type: 'attack', uid: u.uid, skill, cell, area, facing: u.facing, hits: hits.map(({ t, r }) => ({ uid: t.uid, result: r })), counter });
    if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    if (counter) this.emit({ type: 'message', text: `${u.name}施展反擊技，` });
    else if (!basic) this.emit({ type: 'message', text: `${u.name}使出${this.tr(skill.name)}！` });
    let total = 0;
    let counterBy: Unit | undefined;
    let exp = 0;
    for (const { t, r } of hits) {
      if (!r.hit) {
        if (hits.length === 1) this.emit({ type: 'message', text: `${u.name}的攻擊落空了。` });
        // 防御中闪避相邻攻击：50% 反击，必定命中
        if (!counter && !counterBy && canCounter(u, t) && this.rng.chance(50)) counterBy = t;
        if (t.side === 'player') this.gainExp(t, dodgeExp(t.defending, this.rng), 'dodge');
        continue;
      }
      const hp0 = t.hp;
      const own = this.chainShare(t, r.damage);
      t.hp = Math.max(this.spared(t) ? 1 : 0, t.hp - own);
      total += r.damage;
      if (u.side === 'player' && t.side === 'enemy' && r.damage > 0) this.lastHitBy[t.uid] = u.uid;
      t.facing = facingTowards(t, u, t.facing); // 受击时转向攻击者
      this.emit({ type: 'face', uid: t.uid, facing: t.facing });
      this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: t.hp - hp0 });
      if (hits.length === 1) {
        const n = r.partHit.length, got = r.partHit.filter(Boolean).length;
        const seg = n > 1 && got < n ? `（${n} 段命中 ${got} 段）` : ''; // 多段攻击每段单独判定【新】
        this.emit({ type: 'message', text: r.damage > 0 ? `${r.crit ? '必殺！' : ''}${r.damage} 點傷害。${seg}` : '未造成敵方傷害。' });
      }
      if (skill.hookChain && r.hit && this.data.classes[t.classId]?.chain) this.hookChain(t, skill.hookChain);
      if (t.hp === 0) {
        // 击倒的这一下也给伤害经验，与击倒经验合在一起按 65/35 分；溢出的伤害最多算目标最大生命的 20%【新】（负责人 2026-11-13）
        this.kill(u, t, u.side === 'player' ? hitExp(killDamage(r.damage, hp0, t.stats.maxHp), this.rng) : 0);
        if (counter && u.side === 'player') exp += counterExp(this.rng);
        continue;
      }
      if (r.poisoned && t.poisonTurns === 0 && !resists(t, 'resistPoison') && !this.doors.has(t.uid)) {
        t.poisonTurns = this.rng.range(2, 4);
        refreshStats(t, this.data);
        this.emit({ type: 'status', uid: t.uid, text: '中毒了！' });
      }
      // 只吃了一点药酒的人（李云）挨打就醒【新】
      if (r.damage > 0 && this.drinks.get(t.uid)?.light && this.drugged.delete(t.uid)) {
        t.stunTurns = 0;
        this.emit({ type: 'status', uid: t.uid, text: '醒過來了' });
        this.noteDid(t, 'wake');
      }
      if (r.stunned && t.stunTurns === 0 && !resists(t, 'resistStun') && !this.doors.has(t.uid)) {
        // stunFor【新】= 被打的人要跳过几次自己的行动（负责人 2026-11-27：芦哨昏迷一回合，到我方回合就醒了等于没效果）。
        // 回合开始先减 1：本回合他已经动过（敌人打我方 / 友军），要多记 1 回合；他还没轮到（我方打敌人）就照记
        t.stunTurns = skill.stunFor !== undefined ? skill.stunFor + (this.actsLater(t) ? 0 : 1) : this.rng.range(2, 4);
        this.emit({ type: 'status', uid: t.uid, text: '昏迷了！' });
        // did stunned【新】（云坠蓟州衙：李逵被狗血淋头泼倒时说话）
        this.noteDid(t, 'stunned');
      }
      if (!this.doors.has(t.uid)) exp += hitExp(r.damage, this.rng) + (counter ? counterExp(this.rng) : 0);
      if (t.side === 'player') this.gainExp(t, takenExp(r.damage, t.defending, this.rng), 'taken');
      // 挠钩拖翻【新】（三打祝家庄）
      const sn = this.siege?.snare;
      if (sn && t.side === 'player' && t.alive && sn.skills.includes(skill.skillId) && !sn.spare.includes(t.classId) && t.hp * 100 <= t.stats.maxHp * sn.pct) this.snare(t);
    }
    if (hits.length > 1) this.emit({ type: 'message', text: total > 0 ? `造成敵方總共 ${total} 點傷害。` : `${u.name}的攻擊落空了。` });
    if (u.side === 'player' && exp && u.alive) this.gainExp(u, exp, counter ? 'counter' : 'hit');
    if (!counter) this.addBuffs(u, skill.selfBuffs, this.tr(skill.name));
    if (counterBy && counterBy.alive && u.alive) this.cast(counterBy, attackSkill(counterBy, this.data), u, true);
  }

  /**
   * 技能附带的增益【新】（负责人 2026-11-26，§6.5.3）：出手结算完给施放者（buffAlly 架势技给所选的人、回复技的持续回体给每个受回复的人）加上；同一技能再放只刷新回合、不叠加（applyBuffs），不同增益效果相加。
   * 回合数按回合开始倒数（同道具增益），本回合放的 3 回合增益护住接下来 3 个敌方阶段。
   */
  private addBuffs(u: Unit, list: Buff[] | undefined, source: string) {
    if (!list?.length || !u.alive) return;
    u.buffs = applyBuffs(u.buffs, list, source);
    refreshStats(u, this.data);
    this.emit({ type: 'status', uid: u.uid, text: buffShort(list) });
    this.emit({ type: 'message', text: `${u.name}${list.map((b) => `${buffName(b.stat)}+${b.value}`).join('、')}，持續 ${Math.max(...list.map((b) => b.turns))} 回合。` });
  }

  /**
   * 劝酒（蒙汗药酒）【新】（杯酒救铁牛）：不掷命中、不伤人；目标喝下就麻翻（stunTurns），
   * 单位的 drink 设定可以推辞几次、只喝某些人劝的酒（李云只认徒弟朱富）、改麻翻的回合数。
   */
  private serveDrug(u: Unit, skill: SkillDef, targets: Unit[], area: Cell[], cell: Cell) {
    this.noteDid(u, 'skill');
    // 劝酒的台词轮着说（第几次劝酒按本关用过的劝酒技能数，倒流也一样）；劝有 drink 设定的人（李云）由剧本自己写台词
    const lines = this.toasts.get(u.uid);
    if (lines?.length && !targets.some((t) => this.drinks.has(t.uid))) {
      const n = (this.used[u.uid] ?? []).filter((id) => skillById(this.data, id)?.drug).length - 1;
      this.emit({ type: 'say', uid: u.uid, speaker: u.name, text: lines[Math.max(0, n) % lines.length] });
    }
    this.emit({ type: 'attack', uid: u.uid, skill, cell, area, facing: u.facing, hits: [], counter: false });
    if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    this.emit({ type: 'message', text: `${u.name}使出${this.tr(skill.name)}！` });
    let exp = 0;
    for (const t of targets) {
      const d = this.drinks.get(t.uid);
      const picky = !!d?.by?.length && !d.by.includes(u.classId);
      if (picky || (d && (this.refused[t.uid] ?? 0) < d.refuse)) {
        if (!picky) this.refused[t.uid] = (this.refused[t.uid] ?? 0) + 1;
        this.emit({ type: 'status', uid: t.uid, text: '推辭不飲' });
        this.noteDid(t, 'refuse');
        continue;
      }
      t.stunTurns = Math.max(t.stunTurns, d?.turns ?? skill.drug ?? 1);
      t.defending = false;
      this.drugged.add(t.uid);
      this.emit({ type: 'status', uid: t.uid, text: skill.drugText ?? '麻翻了！' });
      this.noteDid(t, 'drunk');
      if (u.side === 'player') exp += hitExp(Math.floor(t.stats.maxHp / 4), this.rng);
    }
    if (exp && u.alive) this.gainExp(u, exp, 'hit');
  }

  /** 酒席上动手【新】：被打的人身边 sight 格内有醒着的敌人（自己醒着也算），就惊动了（设上 banquet.flag） */
  private checkAlarm(targets: Unit[]) {
    const b = this.banquet!;
    const awake = this.active().filter((w) => w.side === 'enemy' && w.stunTurns === 0 && !this.spectators.has(w.uid));
    if (targets.some((t) => t.side === 'enemy' && awake.some((w) => dist(w, t) <= b.sight))) this.flags.add(b.flag);
  }

  /** dmgExp：击倒那一下的伤害经验，并入击倒经验一起按 65/35 分 */
  private kill(u: Unit, t: Unit, dmgExp = 0) {
    t.alive = false;
    t.defending = false;
    this.emit({ type: 'die', uid: t.uid });
    this.emit({ type: 'message', text: `${t.name}戰敗了。` });
    this.pendingDeaths.push(t.classId);
    if (this.data.classes[t.classId]?.chain) this.tripChain(t);
    if (this.royale) return this.royaleOut(t, u);
    // 庄门打破【新】：不给银子、经验
    const gate = this.doors.get(t.uid);
    if (gate !== undefined) return this.openGate(gate, '被打破了');
    if (u.side === 'player' && t.side === 'enemy') {
      const gold = killGold(t.classId, this.data, this.rng);
      if (gold) {
        u.gold += gold;
        this.emit({ type: 'message', text: `擊退了敵人，得到銀子 ${gold} 兩！` });
      }
    }
    if (u.side !== 'enemy' && t.side === 'enemy') {
      const total = killExp(u, t, this.rng) + dmgExp;
      this.gainExp(u, killerShare(total, u.side === 'player'), 'kill');
      this.teamExp += teamShare(total);
      this.tallyExp('team', teamShare(total));
    }
  }

  /** 连环分担：返回目标自己承担的伤害，其余分给 4 格内别的连环马（近的先分） */
  private chainShare(t: Unit, damage: number): number {
    if (damage <= 0 || !this.data.classes[t.classId]?.chain) return damage;
    const mates = this.units
      .filter((m) => m !== t && m.alive && m.present && m.side === t.side && !this.spectators.has(m.uid) && this.data.classes[m.classId]?.chain && Math.abs(m.x - t.x) + Math.abs(m.y - t.y) <= CHAIN_RADIUS)
      .sort((p, q) => Math.abs(p.x - t.x) + Math.abs(p.y - t.y) - (Math.abs(q.x - t.x) + Math.abs(q.y - t.y)))
      .slice(0, CHAIN_SHARE_MAX);
    let own = damage;
    for (const m of mates) {
      const part = Math.min(m.hp - 1, Math.floor((damage * CHAIN_SHARE) / 100));
      if (part <= 0) continue;
      own -= part;
      m.hp -= part;
      this.emit({ type: 'hp', uid: m.uid, hp: m.hp, mp: m.mp, delta: -part, text: '分担' });
    }
    return own;
  }

  /**
   * 连环马【新】（呼延灼挂帅，负责人 2026-11-28）：菱形 4 格内有同阵营的连环马（职业 chain），就防御 +30%、受伤按体力 +30% 折算（×100/130），
   * 每多一匹再 +5%，封顶 +60%。邻马倒下、走开立刻重算：走路、倒下、登场、剧本、每次出手前都算一遍。防御挂成增益「连环马」，状态栏看得到
   */
  refreshChains() {
    const chain = this.units.filter((u) => u.alive && u.present && this.data.classes[u.classId]?.chain);
    if (!chain.length && !this.units.some((u) => u.chainBonus)) return;
    for (const u of this.units) {
      if (!this.data.classes[u.classId]?.chain) continue;
      const n = u.alive && u.present ? chain.filter((v) => v !== u && v.side === u.side && Math.abs(v.x - u.x) + Math.abs(v.y - u.y) <= CHAIN_RADIUS).length : 0;
      const bonus = n ? Math.min(CHAIN_CAP, CHAIN_FIRST + CHAIN_EACH * (n - 1)) : 0;
      const old = u.buffs.find((b) => b.source?.startsWith(CHAIN_SOURCE));
      const source = `${CHAIN_SOURCE}×${n + 1}`;
      if ((u.chainBonus ?? 0) === bonus && (bonus === 0 ? !old : old?.source === source)) continue;
      u.chainBonus = bonus;
      const def0 = u.stats.defense - (old?.value ?? 0);
      u.buffs = u.buffs.filter((b) => b !== old);
      if (bonus) u.buffs.push({ stat: 'defense', value: Math.round((def0 * bonus) / 100), turns: 0, source });
      refreshStats(u, this.data);
    }
  }

  /** 连在一起的连环马【新】：从 t 起，同阵营的连环马 4 格内一匹接一匹往外找（递推），含 t 自己（活着的） */
  chainGroup(t: Unit): Unit[] {
    const pool = this.active().filter((v) => v.side === t.side && !this.spectators.has(v.uid) && this.data.classes[v.classId]?.chain);
    const seen = new Set<Unit>([t]), queue: Unit[] = [t];
    while (queue.length) {
      const a = queue.shift()!;
      for (const v of pool) if (!seen.has(v) && Math.abs(v.x - a.x) + Math.abs(v.y - a.y) <= CHAIN_RADIUS) { seen.add(v); queue.push(v); }
    }
    return [...seen].filter((v) => v.alive && v.present);
  }

  /** 勾连枪法【新】（负责人 2026-11-28）：打中一匹连环马，连着的整串马一齐昏迷 turns 回合（同 stunFor 的记法） */
  private hookChain(t: Unit, turns: number) {
    const group = this.chainGroup(t);
    for (const v of group) {
      if (resists(v, 'resistStun')) continue;
      v.stunTurns = Math.max(v.stunTurns, turns + (this.actsLater(v) ? 0 : 1));
      if (v.side === this.phase) v.ended = true;
    }
    if (group.length) this.emit({ type: 'message', text: `鉤倒了連著的 ${group.length} 匹連環馬！` });
    for (const v of group) this.emit({ type: 'status', uid: v.uid, text: '被鉤倒了！' });
  }

  /** 连环马倒下【新】（负责人 2026-11-28）：铁环连着，紧挨着它的连环马被绊住，移动 −3 一回合（还能出手） */
  private tripChain(t: Unit) {
    for (const v of this.active()) {
      if (v.side !== t.side || !this.data.classes[v.classId]?.chain || Math.abs(v.x - t.x) + Math.abs(v.y - t.y) !== 1) continue;
      v.buffs = applyBuffs(v.buffs, [{ stat: 'move', value: -CHAIN_TRIP, turns: 1 }], '连环绊');
      refreshStats(v, this.data);
      if (v.side === this.phase && !v.acted) v.movementRemaining = Math.min(v.movementRemaining, v.stats.move);
      this.emit({ type: 'status', uid: v.uid, text: '被絆住' });
    }
    this.refreshChains();
  }

  /**
   * 集体冲锋【新】（呼延灼挂帅，负责人 2026-11-28）：units 这几个人一齐朝 dir 方向笔直冲 dist 格（离前头近的先冲）。撞到我方 / 友军：
   * 按冲锋的人普通攻击必中结算伤害（hurt 倍，撞不死人，至少留 1 点体力），把人挤到冲锋方向的左右空格（挤不开就停在他跟前）；自己人挡路就从身边穿过去（停在最后一个空格），走不通就停。
   * 我方回合以外冲锋，冲过的人本回合不再行动。panic = 冲锋时在场的友军小兵（ally 里 classes 这几种职业）逃窜几回合
   */
  private charge(a: { units?: number[]; dir?: number; dist?: number; hurt?: number; panic?: number; classes?: number[] }) {
    const d = DIRS[a.dir ?? 2]; // 朝向：0 = −y、1 = −x、2 = +y、3 = +x
    const who = (a.units ?? []).map((i) => this.units[i]).filter((u) => u?.alive && u.present);
    who.sort((p, q) => (q.x - p.x) * d.x + (q.y - p.y) * d.y);
    const hurt = a.hurt ?? 1;
    const moves: { u: Unit; path: Cell[] }[] = [];
    const hits: { u: Unit; t: Unit; damage: number }[] = [];
    const pushes: { t: Unit; path: Cell[] }[] = [];
    for (const u of who) {
      const path: Cell[] = [{ x: u.x, y: u.y }];
      // 自己人挡在前面就从他身边穿过去（只是不能停在他那一格），最后停在走过的最后一个空格
      let cur = { x: u.x, y: u.y }, stop = 0;
      for (let s = 0; s < (a.dist ?? 6); s++) {
        const n = { x: cur.x + d.x, y: cur.y + d.y };
        if (!this.board.inBounds(n.x, n.y) || !this.board.passable(n.x, n.y)) break;
        const t = this.unitAt(n.x, n.y);
        if (t && (t.side === u.side || this.spectators.has(t.uid) || !hostile(u, t))) {
          cur = n;
          path.push(n);
          continue;
        }
        if (t) {
          // 撞上了：先算伤害，再往两边挤（左右随机先后）
          const r = rollAttack(u, t, attackSkill(u, this.data), this.rng, true);
          hits.push({ u, t, damage: Math.max(1, Math.round(r.damage * hurt)) });
          const sides = [{ x: d.y, y: -d.x }, { x: -d.y, y: d.x }];
          if (this.rng.chance(50)) sides.reverse();
          const to = sides.map((o) => ({ x: t.x + o.x, y: t.y + o.y })).find((c) => this.board.inBounds(c.x, c.y) && this.board.passable(c.x, c.y) && !this.unitAt(c.x, c.y));
          if (!to) break;
          pushes.push({ t, path: [{ x: t.x, y: t.y }, to] });
          t.x = to.x;
          t.y = to.y;
        }
        cur = n;
        path.push(n);
        stop = path.length - 1;
      }
      path.length = stop + 1;
      u.x = path[stop].x;
      u.y = path[stop].y;
      u.facing = a.dir ?? u.facing;
      if (path.length > 1) moves.push({ u, path });
    }
    if (who[0]) this.emit({ type: 'focus', x: who[0].x, y: who[0].y });
    for (const m of moves) this.emit({ type: 'move', uid: m.u.uid, path: m.path, facing: m.u.facing, script: true });
    for (const p of pushes) this.emit({ type: 'move', uid: p.t.uid, path: p.path, facing: p.t.facing, script: true });
    for (const h of hits) {
      if (!h.t.alive) continue;
      const hp0 = h.t.hp;
      // 冲锋撞不死人（至少留 1 点体力），撞倒了交给之后的厮杀
      h.t.hp = Math.max(1, h.t.hp - h.damage);
      this.emit({ type: 'hp', uid: h.t.uid, hp: h.t.hp, mp: h.t.mp, delta: h.t.hp - hp0, text: '被撞' });
      if (h.t.side === 'player') this.gainExp(h.t, takenExp(h.damage, false, this.rng), 'taken');
    }
    if (hits.length) this.emit({ type: 'message', text: `連環馬衝撞了 ${new Set(hits.map((h) => h.t.uid)).size} 人！` });
    if (a.panic) {
      for (const u of this.active()) {
        if (u.side !== 'ally' || this.spectators.has(u.uid) || this.isBound(u) || !(a.classes ?? []).includes(u.classId)) continue;
        u.panicTurns = Math.max(u.panicTurns ?? 0, a.panic);
        if (u.defending) {
          u.defending = false;
          this.emit({ type: 'defend', uid: u.uid, on: false });
        }
        this.emit({ type: 'status', uid: u.uid, text: '逃竄' });
      }
    }
    this.refreshChains();
    // 冲到跟前就顺手砍一下（负责人 2026-11-28：冲锋完要攻击）：打得到谁就打体力最少的那个，照常结算反击和经验。
    // 这一下不限直线：周围菱形 2 格（射程更远就按射程）内的都打得到（负责人 2026-11-28）
    for (const u of who) {
      if (!u.alive || !u.present) continue;
      const [lo, hi] = this.onTower(u, attackRange(u, this.data));
      const reach = Math.max(2, hi);
      const foes = this.foesOf(u).filter((t) => !this.spectators.has(t.uid) && dist(u, t) >= lo && dist(u, t) <= reach);
      if (!foes.length) continue;
      foes.sort((p, q) => p.hp - q.hp);
      this.cast(u, attackSkill(u, this.data), foes[0], false);
    }
    this.refreshChains();
    // 敌军回合冲锋的人（连同顺手的这一下）这一回合不再行动
    for (const u of who) {
      if (this.phase !== 'player' && u.side === this.phase) {
        u.acted = true;
        u.ended = true;
        u.movementRemaining = 0;
      }
    }
  }

  /** 按来源累计本关我方获得的经验（tools/sim-exp.ts 统计用；全队经验按入池时计） */
  expBySource: Partial<Record<ExpSource, { n: number; total: number }>> = {};
  private tallyExp(src: ExpSource, n: number) {
    if (!n) return;
    const e = (this.expBySource[src] ??= { n: 0, total: 0 });
    e.n++;
    e.total += n;
  }

  /** src 为 null 表示调用方已经自己统计过 */
  private gainExp(u: Unit, n: number, src: ExpSource | null) {
    // 吃鸡不涨经验：升级会回满体力，对 AI 不公平
    if (u.side !== 'player' || !n || this.royale) return;
    if (src) this.tallyExp(src, n);
    u.exp += n;
    while (u.exp >= expToNext(u.level)) {
      u.exp -= expToNext(u.level);
      u.level++;
      refreshStats(u, this.data);
      u.hp = u.stats.maxHp;
      u.mp = u.stats.maxMp;
      this.emit({ type: 'sound', name: 'm04' }); // 升级音（EXE 0x406990）
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0, text: '升級了！' });
      this.emit({ type: 'message', text: `${u.name}升級了！（Lv${u.level}）` });
      for (const s of skillsLearnedAt(u, this.data, u.level)) {
        const text = `${u.name}領悟了${this.tr(s.name)}！`;
        this.emit({ type: 'message', text });
        this.emit({ type: 'subtitle', text });
      }
    }
  }

  /**
   * 埋伏中的单位轮到行动（EXE AI 跳转表 0x407bac）：
   * 模式 6 用与模式 2 相同的检查（0x407dd0 + 0x407fa0：警戒半径内有敌人），成立就现身（0x408450，模式改为 0）并照常行动；
   * 警戒半径见 ai.ts alertRadius。模式 9 是等玩家号令，由我方阶段开始时的 ask 事件处理。
   */
  /** 战后结算全队经验：本关出过场的我方人物（含战败的）按注水式分配，先补落后的人。胜利时自动调用 */
  settleTeamExp() {
    const pool = this.teamExp;
    this.teamExp = 0;
    const team = this.units.filter((u) => u.side === 'player' && (u.present || !u.alive));
    if (!pool || !team.length) return;
    this.emit({ type: 'message', text: `全隊分得經驗 ${pool}。` });
    splitTeamExp(team, pool).forEach((n, i) => {
      if (!n) return;
      this.emit({ type: 'message', text: `${team[i].name}得到經驗 ${n}。` });
      this.gainExp(team[i], n, null);
    });
  }

  /**
   * poolLeftoverExp【新】（负责人 2026-11-20）：不用打光敌人就能过关的关，过关时还没打倒的敌人（在场、埋伏中、收手或归顺了但没人拿到经验的；
   * 还没登场的增援不算）按击败经验整份放进全队经验，随后一起分掉
   */
  private poolLeftover() {
    const ref = this.units.find((u) => u.side === 'player');
    if (!ref) return;
    let sum = 0;
    for (const u of this.units) {
      if (!this.foesAtStart.has(u.uid) || !u.alive || this.credited.has(u.uid) || !(u.present || this.ambushers.has(u.uid))) continue;
      sum += killExp(ref, u, this.rng);
    }
    if (!sum) return;
    this.teamExp += sum;
    this.tallyExp('team', sum);
    this.emit({ type: 'message', text: `其餘敵人的經驗 ${sum} 併入全隊經驗。` });
  }

  private ambushTurn(u: Unit) {
    if (u.ai.mode !== 6) return void (u.ended = true);
    const r = alertRadius(this, u);
    if (!this.aiFoesOf(u).some((t) => Math.abs(t.x - u.x) + Math.abs(t.y - u.y) <= r)) return void (u.ended = true);
    u.ai.mode = 0;
    this.appear(u);
    u.ended = false;
    this.runAi(u);
  }

  /** 是否有等待号令的伏兵（AI 模式 9） */
  get awaitingSignal() {
    return this.status === 'playing' && this.units.some((u) => u.alive && u.side !== 'enemy' && u.ai.mode === 9);
  }

  /**
   * 伏兵号令（选"好！大家上！"，EXE 0x40de20）：我方与友军的隐藏、埋伏单位全部登场，AI 模式都改为 0；
   * 然后执行 w8 = 2 的区块（N-add03 "有埋伏！"，推测）。
   */
  signal(): BattleEvent[] {
    this.out = [];
    if (!this.awaitingSignal) return [];
    for (const u of this.units) {
      if (u.side === 'enemy' || !u.alive) continue;
      if (!u.present) {
        this.appear(u);
        u.ended = false;
      }
      u.ai.mode = 0;
    }
    for (const b of this.blocks) if (b.trigger.kind === 'signal' && b.trigger.type === 2) this.runBlock(b);
    this.afterAction();
    return this.flush();
  }

  /** 试打工具：我方回合里让 AI 替这个人行动（好汉聚义用吃鸡 AI） */
  aiAct(u: Unit): BattleEvent[] {
    this.out = [];
    if (!this.canAct(u) || u.acted) return [];
    this.runAi(u);
    return this.flush();
  }

  private runAi(u: Unit) {
    // 吃鸡：吃药不算行动，吃完照样走、打（AI 单独一套，要跑圈）
    if (this.royale) {
      const slot = royaleHealSlot(this, u);
      if (slot >= 0) this.applyItem(u, slot);
      const boost = royaleBoostSlot(this, u);
      if (boost >= 0) this.applyItem(u, boost);
    }
    // 起了疑、没被学鼠叫消掉的「惊醒就输」的人（娘子）：轮到她就起来查看，判负【新】
    const alert = this.alertOf(u);
    const wake = alert && this.suspects.get(u.uid)?.wake;
    if (wake) {
      this.emit({ type: 'status', uid: u.uid, text: '惊醒' });
      this.finish('lost', wake);
      return;
    }
    const plan = this.royale ? planRoyale(this, u) : planAi(this, u);
    // 起疑的人这一回合去查看过了：疑心消掉（还看见人的话 checkSpotted 已经算发现了）
    if (alert) delete this.alerts[u.uid];
    // 待命【新】：这一回合既没移动也没出手（吃药、休息、原地给人回血不算出手）
    let busy = false;
    if (plan.healSlot !== undefined) {
      this.applyItem(u, plan.healSlot);
    } else {
      if (plan.path && plan.path.length > 1) {
        busy = true;
        // 路程超过移动力就是强行军（跟随型 AI 才会这样走）
        if (plan.path.length - 1 > u.stats.move) u.forcedMarch = true;
        this.walk(u, plan.path);
        this.afterAction();
      }
      if (this.status === 'playing' && plan.skill && plan.cell && u.alive && u.mp >= skillCost(plan.skill, u, plan.cell)) {
        const ok = this.skillCells(u, plan.skill).some((c) => c.x === plan.cell!.x && c.y === plan.cell!.y);
        if (ok && this.affected(u, plan.skill, plan.cell).length) {
          if (!isSupportSkill(plan.skill)) busy = true;
          this.cast(u, plan.skill, plan.cell, false);
        }
      }
      if (this.status === 'playing' && plan.rest && u.alive) this.applyRest(u);
    }
    u.standby = !busy;
    u.ended = true;
    this.afterAction();
  }

  // ───────────── 事件与胜负 ─────────────

  private afterAction() {
    if (this.status !== 'playing') return;
    if (this.royale && this.royaleEnd()) return;
    while (this.pendingDeaths.length) {
      const c = this.pendingDeaths.shift()!;
      // 每倒下一次只执行一个还没执行过的区块：Train1/2 有 25 个"王進死亡"区块，每次被打倒说一句、换下一个分身上场
      // （原版 0x412000 每次只执行一个条件成立的区块，执行后分身已登场，下一个区块的条件就不成立了）
      const b = this.blocks.find(
        (x) => x.trigger.kind === 'death' && !this.fired.has(x.index) && (x.trigger.char === c || (x.trigger.char === 1000 && c === 0)),
      );
      if (b) this.runBlock(b);
      if (this.status !== 'playing') return;
      if (c === this.tune?.rushOnDeath) this.rushWaves();
      if (this.status !== 'playing') return;
    }
    // 角色号 255：敌方全灭（推测：只在全灭时出现，如 N-add01 的胜利区块）。
    // clearAllWaves 的关卡【新】：还没登场的回合增援也要打倒，增援没出完不算全灭（N14）
    if (!this.units.some((u) => u.side === 'enemy' && u.alive && u.present) && !(this.tune?.clearAllWaves && this.pendingWaves().length))
      for (const b of this.blocks) if (b.trigger.kind === 'death' && b.trigger.char === 255) this.runBlock(b);
    if (this.status !== 'playing') return;
    this.checkSpotted();
    if (this.status !== 'playing') return;
    this.checkSeers();
    if (this.status !== 'playing') return;
    this.checkDid();
    if (this.status !== 'playing') return;
    // 扩展包：出手之后的触发（用过某几招 / 出手满几次）
    for (const b of this.blocks) {
      const t = b.trigger;
      if (t.kind !== 'used' || this.fired.has(b.index)) continue;
      const u = this.units.find((x) => x.classId === t.char && x.alive);
      const list = u ? (this.used[u.uid] ?? []) : [];
      if (u && (t.skills ? t.skills.every((s) => list.includes(s)) : list.length >= (t.count ?? 1))) this.runBlock(b);
      if (this.status !== 'playing') return;
    }
    for (const b of this.blocks) {
      const t = b.trigger;
      if (t.kind !== 'area' || this.fired.has(b.index)) continue;
      if (t.flagged && !this.flagsOk(b)) continue;
      const who = this.areaHit(t);
      if (t.atTurnEnd) {
        // 回合结束才生效的区域：我方回合里走进去先在头上提示一次（每回合每个区块一次）【新】
        const key = `${b.index}:${this.turn}`;
        if (who && who.side === 'player' && this.phase === 'player' && !this.areaHinted.has(key)) {
          this.areaHinted.add(key);
          this.emit({ type: 'status', uid: who.uid, text: AREA_HINT });
        }
        continue;
      }
      if (who) this.runBlock(b);
      if (this.status !== 'playing') return;
    }
    if (!this.checkNear()) return;
    // 扩展包：某人生命低于一定比例【新】
    let hpFired = false;
    for (const b of this.blocks) {
      const t = b.trigger;
      if (t.kind !== 'hp' || this.fired.has(b.index)) continue;
      const who = this.units.find((u) => (t.uid !== undefined ? u.uid === t.uid : u.classId === t.char) && u.alive && u.present);
      if (who && who.hp * 100 < who.stats.maxHp * t.below && this.flagsOk(b)) {
        this.runBlock(b);
        hpFired = true;
      }
      if (this.status !== 'playing') return;
    }
    // 体力区块刚设了标志（山径收草寇：头领伤重才能劝降），身边的人不用再动一下就能触发【新】
    if (hpFired && !this.checkNear()) return;
    this.runCondBlocks();
    if (this.status !== 'playing') return;
    // 选人关没被选上的人这一关不再登场，不算
    if (this.hadPlayers && !this.royale && !this.units.some((u) => u.side === 'player' && u.alive && !this.benched.has(u.uid) && u.uid !== this.cart?.uid))
      this.finish('lost', '我方全軍覆沒。');
  }

  /**
   * 区域触发（区块头 w0 = 4：选人 且 坐标范围）里进了范围的人，没有就 undefined。原版条件 4 只选单位表里这个角色的第一个单位
   * （EXE 0x410ff0 → 0x40c360，不论死活），所以 N-add03 往 (10,0) 逃的那个嘍囉（不是第一个）跑到出口也不算。重制版【新】：这个角色
   * 任何一个在场的人进了范围都触发（只影响 N-add03"敵人從畫面端逃跑"；其它关只有一个这样的人：N01 王母、N13 何濤、N-add16 主角）。
   * side：这一方任何一个能动的人；chars：这几个人都得进去（返回最后一个）。
   */
  private areaHit(t: Extract<PasTrigger, { kind: 'area' }>): Unit | undefined {
    const cellIn = (c: Cell) => c.x >= Math.min(t.x1, t.x2) && c.x <= Math.max(t.x1, t.x2) && c.y >= Math.min(t.y1, t.y2) && c.y <= Math.max(t.y1, t.y2);
    // pass【新】：刚走的这一步路过区域里任何一格也算（射虎：大虫路过窝弓就中箭）
    const inside = (u: Unit) => cellIn(u) || (!!t.pass && this.passed?.uid === u.uid && this.passed.path.some(cellIn));
    // all【新】（呼延灼挂帅：在场的好汉全部退进水寨）：在场能动的我方全都在里面（至少一个人），返回最后一个
    if (t.side === 'all') {
      const ps = this.units.filter((u) => u.side === 'player' && u.alive && u.present && !this.spectators.has(u.uid) && !this.prisonCarts.has(u.uid));
      return ps.length && ps.every(inside) ? ps[ps.length - 1] : undefined;
    }
    if (t.side) return this.units.find((u) => (t.side === 'ours' ? u.side !== 'enemy' : u.side === t.side) && u.alive && u.present && !this.spectators.has(u.uid) && !this.isBound(u) && inside(u));
    if (t.chars) {
      let last: Unit | undefined;
      for (const c of t.chars) {
        last = this.units.find((u) => u.classId === c && u.alive && u.present && inside(u));
        if (!last) return undefined;
      }
      return last;
    }
    const id = t.char === 1000 ? 0 : t.char;
    return this.units.find((u) => u.classId === id && u.alive && u.present && inside(u));
  }

  /** 走到某人身边的触发；返回 false 表示已经分出胜负 */
  private checkNear(turnEnd = false): boolean {
    // 扩展包：任一我方单位走到某人身边（劫法场走过去松绑）
    for (const b of this.blocks) {
      const t = b.trigger;
      if (t.kind !== 'near' || this.fired.has(b.index)) continue;
      // atTurnEnd【新】：只在回合结束时看（turnEnd = true 的那一遍只看这种）
      if (!!t.atTurnEnd !== turnEnd) {
        if (!t.atTurnEnd) continue;
      } else if (t.playerPhase && this.phase !== 'player') continue;
      const who = this.units.find((u) => (t.uid !== undefined ? u.uid === t.uid : u.classId === t.char) && u.alive && u.present);
      const by = who && this.units.find((u) => u !== who && (t.ours ? u.side !== 'enemy' && !this.spectators.has(u.uid) : u.side === 'player') && (t.by === undefined || u.classId === t.by) && u.alive && u.present && !this.isBound(u) && dist(u, who) >= 1 && dist(u, who) <= (t.range ?? 1));
      if (by && t.atTurnEnd && !turnEnd) {
        // 我方回合里走到身边先提示一次（每回合每个区块一次）
        const key = `${b.index}:${this.turn}`;
        if (this.phase === 'player' && !this.areaHinted.has(key) && this.flagsOk(b)) {
          this.areaHinted.add(key);
          this.emit({ type: 'status', uid: by.uid, text: AREA_HINT });
        }
        continue;
      }
      if (by && this.flagsOk(b)) this.runBlock(b);
      if (this.status !== 'playing') return false;
    }
    return true;
  }

  /** map.seal 封死的格子和现在开没开（画面据此显示 / 隐藏门板） */
  sealState(): { x: number; y: number; tile?: number; open: boolean }[] {
    return [...this.sealed, ...this.trapSeals].map((c) => ({ ...c, open: this.unsealed.has(c.y * this.board.width + c.x) }));
  }

  private runTurnTriggers(param: number) {
    this.turnEndCheck = true;
    try {
      this.turnTriggers(param);
    } finally {
      this.turnEndCheck = false;
    }
  }

  private turnTriggers(param: number) {
    this.turnParam = param;
    // 区域触发 atTurnEnd【新】（智赚二龙山，负责人 2026-11-20；2026-11-21 推广到撤退、好汉登场等关）：回合结束才看人到没到，
    // 下回合开始时大家一起行动。条件树里的坐标判断（N12 晁盖撤退）由 cond 区块的 atTurnEnd 管，见 evalCond 的条件 4
    for (const b of this.blocks) {
      const t = b.trigger;
      if (t.kind !== 'area' || !t.atTurnEnd || this.fired.has(b.index) || (t.flagged && !this.flagsOk(b))) continue;
      if (this.areaHit(t)) this.runBlock(b);
      if (this.status !== 'playing') return;
    }
    if (!this.checkNear(true)) return;
    for (const b of this.blocks) {
      if (b.trigger.kind !== 'turn' || b.trigger.enemyPhase || this.status !== 'playing') continue;
      // 回合 −1【新】：第 2 回合起任何一回合开始时，标志满足就执行（叫阵晁家庄：教头认输后，下一回合开始接着比下一阵）
      const at = b.trigger.turn === -1 && b.trigger.flagged ? param > 0 : (this.turnAt[b.index] ?? b.trigger.turn) === param;
      if (at && (!b.trigger.flagged || this.flagsOk(b))) this.runBlock(b);
    }
    this.runCondBlocks();
  }

  /**
   * 敌军回合开始时的回合区块【新】（破高廉，负责人 2026-11-28：高廉在敌军回合一开始作法，招出来的神兵猛兽当回合就动）：
   * {turn: n, enemyPhase: true} 在第 n 回合的敌军回合开始、敌人行动之前执行
   */
  private enemyPhaseTriggers() {
    // 这时候登场的人（平常敌军回合登场要等下回合）当回合就跟着行动
    const away = this.units.filter((u) => u.side === 'enemy' && !u.present);
    for (const b of this.blocks) {
      if (b.trigger.kind !== 'turn' || !b.trigger.enemyPhase || this.fired.has(b.index) || this.status !== 'playing') continue;
      if (b.trigger.turn + 1 === this.turn && (!b.trigger.flagged || this.flagsOk(b))) this.runBlock(b);
    }
    if (this.status === 'playing') this.runCondBlocks();
    for (const u of away) if (u.present && u.alive && u.side === 'enemy') u.ended = u.stunTurns > 0;
  }

  /** 还没执行的回合增援区块（回合触发、点名放人、不判胜负），按（可能提前了的）回合先后排 */
  private pendingWaves(): PasBlock[] {
    const at = (b: PasBlock) => this.turnAt[b.index] ?? (b.trigger.kind === 'turn' ? b.trigger.turn : 0);
    return this.blocks
      .filter((b) => b.trigger.kind === 'turn' && b.trigger.turn > 0 && !this.fired.has(b.index))
      .filter((b) => b.ops.some((o) => o.op === 12) && !b.ops.some((o) => o.op === 29 || o.op === 30))
      .sort((a, b) => at(a) - at(b) || a.index - b.index);
  }

  /**
   * stage-tune 的 rushOnDeath【新】（负责人 2026-11-15，N14 王倫）：那人倒下时下一波增援马上登场，
   * 再下一波在下一回合开始时登场，依此类推；本来就更早的不推后。
   */
  private rushWaves() {
    const [first, ...rest] = this.pendingWaves();
    if (!first) return;
    rest.forEach((b, i) => {
      const at = this.turnAt[b.index] ?? (b.trigger.kind === 'turn' ? b.trigger.turn : 0);
      this.turnAt[b.index] = Math.min(at, this.turn + i);
    });
    this.runBlock(first);
  }

  /** 记下刚做的操作，等 checkDid 判 did 触发（只记剧本里用得到的人，免得队列白长） */
  private noteDid(u: Unit, action: DidAction, item?: number) {
    if (this.blocks.some((b) => b.trigger.kind === 'did' && !this.fired.has(b.index))) this.didQueue.push({ uid: u.uid, action, ...(item !== undefined ? { item } : {}) });
  }

  /**
   * did 触发（教学关，§15.26）：按做的先后，每个操作执行配得上的、还没执行过、标志满足的区块。
   * 只判刚做的操作：判完就清空，所以先做了某个操作、后来才设上标志的不算。
   */
  private checkDid() {
    while (this.didQueue.length && this.status === 'playing') {
      const { uid, action, item } = this.didQueue.shift()!;
      const u = this.unit(uid);
      if (!u) continue;
      for (const b of this.blocks) {
        const t = b.trigger;
        if (t.kind !== 'did' || t.action !== action || this.fired.has(b.index)) continue;
        if (t.item !== undefined && t.item !== item) continue;
        if (t.uid !== undefined ? t.uid !== uid : t.char !== u.classId) continue;
        if (!this.flagsOk(b)) continue;
        // 教学提示（did 区块）只是讲解刚做的操作，说话、旁白不锁撤销移动；真改了局面（登场、退场……）的照样锁
        this.teaching = true;
        try {
          this.runBlock(b);
        } finally {
          this.teaching = false;
        }
        if (this.status !== 'playing') break;
      }
    }
    this.didQueue = [];
  }

  /** 组合条件等其它区块：状态满足就执行（EXE 0x412000 逐块调用 0x411410 求值） */
  /** near / hp 区块的 if / unless 标志（没写时条件是默认的 {type 0}，不判） */
  /** 比武点到为止【新】：这人有还没执行、标志也满足的 spare 体力区块，挨打至少留 1 点体力（区块随后照常触发认输） */
  private spared(t: Unit): boolean {
    return this.blocks.some((b) => {
      const g = b.trigger;
      return g.kind === 'hp' && !!g.spare && !this.fired.has(b.index) && (g.uid !== undefined ? g.uid === t.uid : g.char === t.classId) && this.flagsOk(b);
    });
  }

  private flagsOk(b: PasBlock): boolean {
    const c = b.cond;
    if (!('op' in c) && c.type !== 100 && c.type !== 101) return true;
    let sel: Unit | undefined;
    return this.evalCond(c, (u) => (sel = u), () => sel);
  }

  /**
   * 哨兵看不看得见这一格【新】：正前方、半径以内（watcherSees）；时迁盗甲（stealth.walls）另外要求视线不被墙、家具挡住，
   * 藏身格（stealth.hide，博风板边）谁都看不见
   */
  sees(w: { x: number; y: number; facing: number }, c: { x: number; y: number }, r: number): boolean {
    if (!watcherSees(w, c, r)) return false;
    const st = this.stealth;
    if (!st) return true;
    if (st.hide?.some(([x1, y1, x2, y2]) => c.x >= x1 && c.x <= x2 && c.y >= y1 && c.y <= y2)) return false;
    if (!st.walls) return true;
    // 视线：从哨兵到这一格连一条线，路过的格子（两头不算）都要能走；斜着正好擦过格角时两边有一边通就算看得见
    const dx = c.x - w.x, dy = c.y - w.y;
    const n = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
    for (let i = 1; i < n; i++) {
      const fx = w.x + (dx * i) / n, fy = w.y + (dy * i) / n;
      const xs = Math.abs(fx - Math.round(fx)) === 0.5 ? [Math.floor(fx), Math.ceil(fx)] : [Math.round(fx)];
      const ys = Math.abs(fy - Math.round(fy)) === 0.5 ? [Math.floor(fy), Math.ceil(fy)] : [Math.round(fy)];
      const cells = xs.flatMap((x) => ys.map((y) => ({ x, y }))).filter((p) => !(p.x === w.x && p.y === w.y) && !(p.x === c.x && p.y === c.y));
      if (cells.length && !cells.some((p) => this.board.passable(p.x, p.y))) return false;
    }
    return true;
  }

  /** 起了疑的哨兵要去查看的格子【新】（AI 用） */
  alertOf(u: Unit): Cell | undefined {
    return this.stealthOver ? undefined : this.alerts[u.uid];
  }

  /** AI 13 巡逻的路线【新】 */
  patrolOf(u: Unit): readonly { x: number; y: number }[] | undefined {
    return this.patrols.get(u.uid);
  }

  /** 还在警戒的哨兵（活着、在场、没被发现过的敌人）和他们的警戒半径，画面上画警戒范围用【新】 */
  watchZones(): { uid: number; x: number; y: number; facing: number; r: number; spotted: boolean; /** 起疑半径（比 r 大才有）、已经起疑 */ r2?: number; alert?: boolean }[] {
    if (this.status !== 'playing') return [];
    // 看得穿伪装的人（劫牢的包节级）：还有人伪装着就画他的视线【新】
    const seers = this.units.some((t) => t.disguised && t.alive && t.present)
      ? [...this.seers].flatMap(([uid, r]) => {
          const w = this.units[uid];
          return w && w.alive && w.present && w.side === 'enemy' && !(w.stunTurns > 0) ? [{ uid, x: w.x, y: w.y, facing: w.facing, r, spotted: false }] : [];
        })
      : [];
    if (this.stealthOver) return seers;
    return [...this.watchers].flatMap(([uid, r]) => {
      const w = this.units[uid];
      const r2 = this.suspects.get(uid)?.r ?? 0;
      return w && w.alive && w.present && w.side === 'enemy'
        ? [{ uid, x: w.x, y: w.y, facing: w.facing, r, spotted: uid in this.spotters, ...(r2 > r && !(uid in this.spotters) ? { r2 } : {}), ...(this.alerts[uid] ? { alert: true } : {}) }]
        : [];
    }).concat(seers);
  }

  /** 去掉伪装【新】：text = 飘的字（空串不飘）；被识破（不是剧本去掉）时设上关卡的 disguise.flag 并判条件区块 */
  private unmask(u: Unit, text: string, reveal = true) {
    if (!u.disguised) return;
    u.disguised = false;
    if (u.disguiseMove) refreshStats(u, this.data);
    this.lockUndo();
    if (text) this.emit({ type: 'status', uid: u.uid, text });
    if (reveal && this.disguiseFlag !== undefined && !this.flags.has(this.disguiseFlag)) {
      this.flags.add(this.disguiseFlag);
      this.runCondBlocks();
    }
  }

  /** 看得穿伪装的人（劫牢的包节级）正前方警戒半径里有伪装的人（他认得的不算）就识破【新】 */
  private checkSeers() {
    for (const [uid, r] of this.seers) {
      const w = this.unit(uid);
      if (!w || !w.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0) continue;
      for (const t of this.active()) {
        if (!t.disguised || this.watchTrust.get(uid)?.includes(t.classId) || !this.sees(w, t, r)) continue;
        this.emit({ type: 'say', uid, speaker: w.name, text: '且慢！你是什么人？' });
        this.unmask(t, '识破');
        if (this.status !== 'playing') return;
      }
    }
  }

  /** 剧本把伪装的人现出原形（op 130）或扮上（op 131）【新】；all = 全部伪装的人 */
  scriptDisguise(on: boolean, u?: Unit, quiet = false) {
    if (!on) {
      for (const t of u ? [u] : this.units.filter((x) => x.disguised)) this.unmask(t, quiet ? '' : '现出原形', false);
      return;
    }
    if (u && !u.disguised) {
      u.disguised = true;
      if (u.disguiseMove) refreshStats(u, this.data);
      if (!quiet) this.emit({ type: 'status', uid: u.uid, text: '伪装' });
    }
  }

  /**
   * 潜行关【新】：哨兵（活着、在场、没被打昏的敌人）正前方警戒半径内（watcherSees）有我方或友军的人，或者他挨了打，就被发现。发现的人喊起来、转为出战（AI 0），
   * 要在下个我方回合结束前打倒他（见 endPlayerPhase）。
   */
  private checkSpotted() {
    if (this.stealthOver) return;
    for (const [uid, r] of this.watchers) {
      const w = this.units[uid];
      if (!w || uid in this.spotters || !w.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0) continue;
      // 张千、李万这样跟着走的友军进了范围也算（负责人 2026-11-19）
      const seen = this.units.find(
        (t) => (t.side === 'player' || t.side === 'ally') && t.alive && t.present && !this.spectators.has(t.uid) && !this.watchTrust.get(uid)?.includes(t.classId) && this.sees(w, t, r),
      );
      // 盘问【新】：认得的人走进会盘问的哨兵眼前，拦下问话。我方回合：这回合剩下的行动作废；
      // 敌方回合（巡逻的走过来看见他）：下个我方回合整回合动不了（负责人 2026-11-23）
      if (!seen && w.hp >= w.stats.maxHp && this.watchQuestion.has(uid)) {
        const asked = this.units.find(
          (t) => t.side === 'player' && t.alive && t.present && this.watchTrust.get(uid)?.includes(t.classId) && this.mayQuestion(uid, t.uid) && this.sees(w, t, r),
        );
        if (asked) {
          this.questioned.set(`${uid}:${asked.uid}`, this.turn);
          this.lockUndo();
          if (this.phase === 'player') {
            asked.acted = true;
            asked.ended = true;
            asked.movementRemaining = 0;
          } else asked.stunTurns = Math.max(asked.stunTurns, 2); // 回合开始减 1，剩 1 → 下个我方回合跳过
          this.emit({ type: 'status', uid: asked.uid, text: '盘问' });
          this.emit({ type: 'say', uid, speaker: w.name, text: QUESTIONS[(this.turn + uid) % QUESTIONS.length] });
        }
      }
      // 起疑【新】（时迁盗甲）：警戒半径外、起疑半径以内看见人，先转身看过去，轮到他时走过去查看（学鼠叫能消掉）
      if (!seen && w.hp >= w.stats.maxHp) {
        const sus = this.suspects.get(uid);
        const odd = sus?.r && this.calmed[uid] !== this.turn ? this.units.find(
          (t) => (t.side === 'player' || t.side === 'ally') && t.alive && t.present && !this.spectators.has(t.uid) && !this.watchTrust.get(uid)?.includes(t.classId) && this.sees(w, t, sus.r),
        ) : undefined;
        if (odd) this.raiseAlert(w, odd);
        continue;
      }
      this.spotters[uid] = this.turn + 1;
      delete this.alerts[uid];
      this.lockUndo();
      w.unaware = false;
      w.ai.mode = 0;
      this.emit({ type: 'status', uid, text: '发现' });
      this.emit({ type: 'say', uid, speaker: w.name, text: this.phase === 'player' ? '有贼！快来人——' : '甚么人在那里？！' });
      // 惊醒就输的人（徐宁、娘子）【新】
      const wake = this.suspects.get(uid)?.wake;
      if (wake) {
        this.finish('lost', wake);
        return;
      }
      if (this.stealth?.flag) {
        this.flags.add(this.stealth.flag);
        this.runCondBlocks();
      }
    }
  }

  /** 哨兵起疑【新】：转身朝那一格看，飘「起疑」说一句；已经在疑那一格就不再说 */
  private raiseAlert(w: Unit, t: Cell) {
    const old = this.alerts[w.uid];
    if (old && old.x === t.x && old.y === t.y) return;
    this.alerts[w.uid] = { x: t.x, y: t.y };
    this.lockUndo();
    w.facing = facingTowards(w, t, w.facing);
    this.emit({ type: 'face', uid: w.uid, facing: w.facing });
    if (old) return;
    const lines = this.suspects.get(w.uid)?.say ?? ['嗯？那边甚么响动？', '谁在那里？', '咦，方才好像有个影子……'];
    this.emit({ type: 'status', uid: w.uid, text: '起疑' });
    this.emit({ type: 'say', uid: w.uid, speaker: w.name, text: lines[(this.turn + w.uid) % lines.length] });
  }

  /** 学鼠叫【新】（时迁盗甲）：不伤人、不惊动；作用到的起了疑的哨兵疑心消掉，说一句「原来是老鼠」 */
  private calmCast(u: Unit, skill: SkillDef, targets: Unit[], area: Cell[], cell: Cell) {
    this.noteDid(u, 'skill');
    this.emit({ type: 'attack', uid: u.uid, skill, cell, area, facing: u.facing, hits: [], counter: false });
    if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    this.emit({ type: 'message', text: `${u.name}使出${this.tr(skill.name)}！` });
    let exp = 0;
    for (const t of targets) {
      if (!this.alerts[t.uid]) continue;
      delete this.alerts[t.uid];
      this.calmed[t.uid] = this.turn;
      const lines = this.suspects.get(t.uid)?.calm ?? ['原来是老鼠厮打。', '嗐，老鼠闹梁。', '想是猫儿捉老鼠，没事。'];
      this.emit({ type: 'status', uid: t.uid, text: '疑心消了' });
      this.emit({ type: 'say', uid: t.uid, speaker: t.name, text: lines[(this.turn + t.uid) % lines.length] });
      if (u.side === 'player') exp += hitExp(Math.floor(t.stats.maxHp / 6), this.rng);
    }
    if (exp && u.alive) this.gainExp(u, exp, 'hit');
  }

  private runCondBlocks() {
    for (const b of this.blocks) {
      if (this.status !== 'playing') return;
      if (b.trigger.kind !== 'cond' || this.fired.has(b.index)) continue;
      let sel: Unit | undefined;
      this.condAtTurnEnd = !!b.trigger.atTurnEnd;
      const ok = this.evalCond(b.cond, (u) => (sel = u), () => sel);
      this.condAtTurnEnd = false;
      if (ok) this.runBlock(b);
    }
    this.syncGoals();
  }

  /** 分阶段胜负条件（goals）按当前剧本标志算出要显示的几行 */
  private goalLines(): string[] {
    const g = this.goals!;
    const on = (x: BattleGoal) => x.if.every((f) => this.flags.has(f)) && x.unless.every((f) => !this.flags.has(f));
    const lines: string[] = [];
    for (const k of ['win', 'lose', 'hint'] as const) {
      // 胜负条件取最后一个有效的；提示是几条互不相干的，有效的全列出来
      const hits = k === 'hint' ? g.filter((x) => x[k] && on(x)) : [...g].reverse().filter((x) => x[k] && on(x)).slice(0, 1);
      for (const t of hits.flatMap((x) => x[k]!)) lines.push(GOAL_LABEL[k] + t.replace(/%[NX]/g, this.data.heroName).replace(/%M/g, this.data.heroNickname ?? ''));
    }
    return lines;
  }

  /**
   * 分阶段胜负条件【新】（lolo 2026-11-25）：剧本跑完一段、标志变了以后重算，和正在显示的不一样就换上并弹出来。
   * 剧本还在跑（嵌套的区块）时先不算，等这一段剧情演完再弹，免得插在对白中间。
   */
  private syncGoals() {
    if (!this.goals || this.scriptDepth > 0 || this.status !== 'playing') return;
    const lines = this.goalLines();
    if (lines.join('\n') === this.objectives.join('\n')) return;
    // 只是收起了用不着的提示（已经惊动、绳索已割断）就悄悄换掉，不弹窗
    const quiet = lines.every((l) => this.objectives.includes(l));
    this.objectives = lines;
    if (!quiet) this.emit({ type: 'objective', lines });
  }

  /**
   * 条件求值（EXE 0x411220）。0 回合；1 死亡（0x400 = 我方全灭、0xFF = 敌方全灭）；2 某人已现身；3 指令 27 的标志；
   * 4 选定某人（之后 5–10 比较他的坐标：5 x =、6 y =、7 x ≥、8 y ≥、9 x ≤、10 y ≤）；11 某人活着（0xFF = 我方无人阵亡）。
   * 角色号 ≥ 1000 时为 角色号 − 1000，且不论是否隐藏；< 1000 时隐藏的人算不在。
   * "隐藏"只指退场标志 0x20000（EXE 0x411020 只看这一位）：埋伏中的单位（0x40000，AI 模式 6/9）虽然不在地图上，
   * 也算在。N12 的朱仝开场就被剧本改成埋伏，以前被当成"已死"，一开场就过关；N02 的"所有嘍囉死亡"也会漏算埋伏的嘍囉。
   */
  private evalCond(c: PasCond, select: (u: Unit | undefined) => void, selected: () => Unit | undefined): boolean {
    if ('op' in c) {
      const a = this.evalCond(c.a, select, selected), b = this.evalCond(c.b, select, selected);
      return c.op === 'and' ? a && b : a || b;
    }
    const find = (arg: number) => {
      const id = arg >= 1000 ? arg - 1000 : arg;
      return this.units.find((u) => u.classId === id && u.alive && (arg >= 1000 || u.present || this.ambushers.has(u.uid)));
    };
    const s = selected();
    switch (c.type) {
      case 0:
        return this.turnParam === c.arg;
      // 100 / 101：扩展包剧本标志已设上 / 还没设（指令 103）【新】
      case 100:
        return this.flags.has(c.arg);
      case 101:
        return !this.flags.has(c.arg);
      // 103：编号 arg 的那个人已经倒下（智赚二龙山：打倒山门头领）【新】
      case 103:
        return !!this.units.find((u) => u.uid === c.arg && !u.alive);
      // 104：职业 arg 的敌人倒下了至少 n 个【新】（呼延灼挂帅：打倒 8 匹连环马才能撤）
      case 104:
        return this.units.filter((u) => u.classId === c.arg && u.side === 'enemy' && !u.alive).length >= ('n' in c ? (c.n ?? 1) : 1);
      // 105：我方倒下了至少 n 人【新】（呼延灼挂帅：阵亡到 4 人就输），不算观战、囚车里的人
      case 105:
        return this.units.filter((u) => u.side === 'player' && !u.alive && !this.spectators.has(u.uid) && !this.prisonCarts.has(u.uid)).length >= ('n' in c ? (c.n ?? 1) : 1);
      // 扩展包全敌战败：尚未登场的隐藏增援也必须打倒。
      case 102:
        return !this.units.some(u => u.side === 'enemy' && u.alive);
      case 1:
        // 我方全灭（EXE 0x4111d0 → 0x408380）：只数在场的我方，退场（0x20000）、埋伏（0x40000）的不算。
        // 训练关选人后其余人退场，所以出场的人被打倒就是"全灭"，触发"回合 25 或我方全灭"的过关区块
        if (c.arg === 0x400) return !this.units.some((u) => u.side === 'player' && u.alive && u.present);
        if (c.arg === 0xff) return !this.units.some((u) => u.side === 'enemy' && u.alive && u.present);
        // 0xfe【新】（杯酒救铁牛）：被蒙汗药麻翻、还睡着的敌人不算
        if (c.arg === 0xfe) return !this.units.some((u) => u.side === 'enemy' && u.alive && u.present && !(this.drugged.has(u.uid) && u.stunTurns > 0));
        return !find(c.arg);
      case 2:
        return false; // 伏兵号令后由 signal() 执行（推测）
      case 3:
        return this.scriptFlag === (c.arg === 1);
      case 4: {
        // cond 区块写了 atTurnEnd【新】：坐标判断只在回合结束时算（N12 晁盖撤退）
        if (this.condAtTurnEnd && !this.turnEndCheck) return false;
        const u = this.unitByChar(c.arg);
        select(u);
        return !!u;
      }
      case 5:
        return !!s && s.x === c.arg;
      case 6:
        return !!s && s.y === c.arg;
      case 7:
        return !!s && s.x >= c.arg;
      case 8:
        return !!s && s.y >= c.arg;
      case 9:
        return !!s && s.x <= c.arg;
      case 10:
        return !!s && s.y <= c.arg;
      case 11:
        if (c.arg === 0xff) return !this.units.some((u) => u.side === 'player' && !u.alive);
        return !!find(c.arg);
    }
    return false;
  }

  /**
   * 胜利条件后面的提示【新】：原版文字没说清楚怎么达成、实际只看回合数的关卡，补一句第几回合。
   * N13「引诱何涛深入蓼儿洼」：区块 2 只有条件「回合 = 10」（没有坐标判断），第 11 回合开始时伏兵登场、胜利条件换成打败所有敌人。
   */
  private objectiveHint(b: PasBlock): string {
    if (!(TURN_HINT_STAGES as readonly string[]).includes(this.name.toUpperCase())) return '';
    const next = this.blocks.find(
      (x) => x.index > b.index && x.trigger.kind === 'turn' && x.trigger.turn > 0 && x.ops.some((o) => o.op === 32),
    );
    if (!next || next.trigger.kind !== 'turn') return '';
    return this.tr(`（堅持到第 ${next.trigger.turn + 1} 回合，伏兵出現）`);
  }

  /**
   * 执行一个 PAS 区块（指令 12–21 由 EXE 0x411690 分派）：12 选人（隐藏的随之登场）、13 说话、14/15 坐标、16 AI 模式、
   * 17 动作（见下）、29 过关旁白（区块结束后判胜）、30 失败结局、31–33 条件、35 回合限制。28 = 区块结束（0x411cf9）。
   */
  private runBlock(b: PasBlock) {
    if (this.fired.has(b.index)) return;
    this.scriptDepth++;
    try {
      this.runBlockOps(b);
    } finally {
      this.scriptDepth--;
    }
    this.refreshChains();
    this.syncGoals();
  }

  private runBlockOps(b: PasBlock) {
    this.fired.add(b.index);
    if (!this.teaching) this.lockUndo();
    const textOf = (i: number) => {
      const orig = b.ops[i].text ?? '';
      let t = orig;
      // rushOnDeath 那人已倒下才来的增援：换掉喊"谁敢动我大哥"之类的对白
      const rt = this.tune?.rushText;
      if (rt && this.units.some((u) => u.classId === this.tune!.rushOnDeath && !u.alive)) t = rt[this.tr(t)] ?? t;
      // EXE 0x4106b4：%N、%X = 主角名（名字表第 0 项），%M = 主角绰号（绰号表第 0 项）
      const zh = t.replace(/%[NX]/g, this.data.heroName).replace(/%M/g, this.data.heroNickname ?? '');
      // 多语言：带上这句的编号，显示时查译文（换过的增援台词没有编号）
      return t === orig ? markLine(b.ops[i].tid, zh) : zh;
    };
    let sel: Unit | undefined;
    let selName = '';
    let px = 0, py = 0;
    let mode = 0;
    let ending: string | null = null;
    let cleared = false;
    let objective: string[] = [];
    let quietGold = 0;
    // 一起收手（quiet）的经验和银子等这串收手指令跑完再给：升级字幕之类别插在退场中间，画面才能一次淡出
    let quietExp: [Unit, number][] = [];
    const flushQuiet = () => {
      for (const [u, n] of quietExp) this.gainExp(u, n, 'kill');
      quietExp = [];
      if (quietGold) this.emit({ type: 'message', text: `收手的敵人一共交出銀子 ${quietGold} 兩。` });
      quietGold = 0;
    };
    const flushObjective = () => {
      if (objective.length) {
        this.objectives = objective;
        this.emit({ type: 'objective', lines: objective });
        objective = [];
      }
    };
    b.ops.forEach((op, i) => {
      if (op.op < 31 || op.op > 33) flushObjective();
      if (op.op !== 12 && op.op !== 121) flushQuiet();
      switch (op.op) {
        case 12:
          // 1001 起为 1000 + ACT 编组号（N-add03 开场 1006 = 王進下令、1007/1008 = 莊客应答；N03 第 11 回合 1030–1037 = 编组 30–37 的伏兵）
          if (op.value > 1000 && op.value < 0x10000) sel = this.unit(this.groups.get(op.value - 1000) ?? -1);
          // args.side / stunned【新】（智赚二龙山倒戈、混乱时喽啰喊话）：只挑这一方在场的、还呆着的人，nth 挑第几个；没有就只剩名字没人
          else if (op.value <= 1000) {
            const a = op.args;
            const hits = this.units.filter(
              (u) => u.classId === (op.value === 1000 ? 0 : op.value) && (u.alive || !!op.actor) &&
                (!a?.side || (u.side === a.side && u.alive && u.present)) && (!a?.stunned || u.stunTurns > 0),
            );
            sel = hits[Math.min(a?.nth ?? 0, hits.length - 1)]; // nth：换个人说（只有一个时还是他）
          }
          else sel = undefined; // 0xFFFFFFFF：旁白
          selName = sel ? sel.name : op.value <= 1000 ? this.charName(op.value) : '';
          if (sel && op.actor?.action === 'show') {
            if (sel.present && sel.alive) break; // 本来就在场：不挪位置
            // near 也可以是只在对白里露面（show）的人（夜走东溪村：朱仝站到雷横旁边）【新】
            const shownNear = [...this.shown].map(([uid, c]) => ({ u: this.units.find((x) => x.uid === uid)!, c })).find(({ u }) => u.classId === op.actor!.near)?.c;
            const near = this.active().find(u => u.classId === op.actor!.near) ?? shownNear ?? sel;
            const taken = this.occupied();
            for (const c of this.shown.values()) taken.add(key(c.x, c.y));
            const at = this.board.nearestFree(near.x, near.y, taken) ?? sel;
            this.shown.set(sel.uid, { x: at.x, y: at.y });
            // 只发画面事件：不改alive/present/体力、掉落或经验，战败不会被撤销。
            this.emit({ type: 'appear', uid: sel.uid, x: at.x, y: at.y, ambush: false });
          } else if (sel && op.actor?.action === 'hide') {
            this.shown.delete(sel.uid);
            this.emit({ type: 'leave', uid: sel.uid });
          }
          // 被点名的隐藏人物随之登场（EXE 0x41154b：标志 0x20000 时调用 0x408430），埋伏中的不受影响
          if (sel && !op.quiet && !sel.present && sel.alive && !this.ambushers.has(sel.uid)) {
            // args.toward【新】（火烧祝家店：挠钩手钩走时迁）：登场在这个人身边，不在自己的开场格
            const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
            if (t?.present) (sel.x = t.x), (sel.y = t.y);
            // args.x / y【新】（夜斧松鹤轩：李逵夜里从侧门、次日从山门进来）：在这一格（被占就最近的空格）登场，不在退场时的位置
            else if (op.args?.x !== undefined && op.args?.y !== undefined) (sel.x = op.args.x), (sel.y = op.args.y);
            // args.cartAhead【新】（法场抢囚车，负责人 2026-11-28）：囚车前方第 k 格（沿路线，最远到终点）再偏 (dx, dy)；那格走不通就站路线上那格（被占由 appear 挪到最近的空格）
            else if (op.args?.cartAhead && this.cart) {
              const c = this.cartCell(op.args.cartAhead);
              (sel.x = c.x), (sel.y = c.y);
            }
            // args.ring【新】（妖法困宋江，负责人 2026-11-27）：在离我方 / 友军最近的人 [min, max] 步的空格里随机挑一格冒出来（飞天神兵突然杀出）
            const ring = op.args?.ring;
            if (ring) {
              // 同时给了 toward：按离那个人的步数算（护法神兵在高廉身边散开）
              const mine = t?.present ? [t] : this.active().filter((u) => u.side !== 'enemy' && !this.spectators.has(u.uid));
              const f = this.board.distanceField(mine.map((u) => ({ x: u.x, y: u.y })));
              const occ = this.occupied(sel);
              const W = this.board.width;
              const cand: Cell[] = [];
              for (let y = 0; y < this.board.height; y++)
                for (let x = 0; x < W; x++) {
                  const dd = f[y * W + x];
                  if (dd >= ring[0] && dd <= ring[1] && this.board.passable(x, y) && !occ.has(key(x, y))) cand.push({ x, y });
                }
              if (cand.length) {
                const c = cand[this.rng.int(cand.length)];
                (sel.x = c.x), (sel.y = c.y);
              }
            }
            this.appear(sel);
          }
          break;
        case 13:
          this.emit({ type: 'say', uid: sel?.uid ?? null, speaker: selName, text: textOf(i) });
          break;
        case 14:
          px = op.value;
          break;
        case 15:
          py = op.value;
          break;
        case 16:
          mode = op.value;
          break;
        case 17: {
          // 动作位（EXE 0x411580，按这个顺序）：8 改 AI 模式；4 设 AI 目标点；0x10 设 AI 目标角色；2 退场；1 走到 (14, 15)
          if (!sel || !sel.alive) break;
          // args.awake【新】（杯酒救铁牛）：只对醒着的人（没被麻翻、没昏迷）
          if (op.args?.awake && sel.stunTurns > 0) break;
          const v = op.value;
          if (v & 8) {
            sel.ai.mode = mode;
            if (mode === 7) {
              sel.ai.mode = 0;
              if (sel.present) this.hide(sel, false);
            } else if (mode === 6 || mode === 9) {
              if (sel.present) this.hide(sel, true);
              else this.ambushers.add(sel.uid);
            }
          }
          if (v & 4) sel.ai.point = { x: px, y: py };
          if (v & 0x10) sel.ai.target = px;
          if (v & 2) {
            if (sel.present) this.hide(sel, false);
          } else if (v & 1 && sel.present) {
            // args.through【新】（破高廉：高廉退城是剧情走位，被围住也照退）：不管谁挡路，穿人过去，只是不停在有人的格子上
            const reach = op.args?.through ? this.board.reach(sel, 99, new Set()) : this.reachOf(sel, 99);
            let path = reach.has(key(px, py)) && !this.occupied(sel).has(key(px, py)) ? pathTo(reach, px, py) : [];
            // args.nearFree【新】：目标格被占了或走不到，就去离它最近（同样近取路短）的空格
            if (path.length <= 1 && op.args?.nearFree && (sel.x !== px || sel.y !== py)) {
              const taken = this.occupied(sel);
              let bestD = Infinity;
              for (const k of reach.keys()) {
                if (taken.has(k)) continue;
                const [x, y] = k.split(',').map(Number);
                const d = Math.abs(x - px) + Math.abs(y - py);
                const p = pathTo(reach, x, y);
                if (d < bestD || (d === bestD && p.length < path.length)) { bestD = d; path = p; }
              }
            }
            // args.steps【新】：只走前几步（破高廉：高廉往城下退两步）
            if (op.args?.steps && path.length > op.args.steps + 1) {
              // 穿人走时停在有人的格子上就往回找最近的空格，前面都没有就往前找
              const taken = op.args.through ? this.occupied(sel) : new Set<string>();
              const free = (c: { x: number; y: number }) => !taken.has(key(c.x, c.y));
              let end = op.args.steps;
              while (end > 0 && !free(path[end])) end--;
              if (end === 0) { end = op.args.steps; while (end < path.length - 1 && !free(path[end])) end++; }
              path = path.slice(0, end + 1);
            }
            if (path.length > 1) this.walk(sel, path, true);
          }
          break;
        }
        // 18/19：换背景音乐（EXE 0x411710 → 0x423970：曲目号经 0x447cb3 表映射，交给 0x448768 播放器；18 的值一并传入，推测为是否循环）。重制版用自己的配乐，忽略
        // 27：值为 1 时置全局标志（EXE 0x411d38），出现在 N-add15"請選擇留下的人"和训练关开场的末尾，推测是打开选人界面、
        // 选完后清掉标志，于是条件 3（参数 0）的下一个区块（回合限制、条件文字）才执行。重制版还没有选人界面，视为立即选完
        case 27:
          if (op.value === 1) this.openPick(b, i, textOf, op.args);
          break;
        // 21：播放音效，名字在载荷里（全部是 m08"某某加入了"；EXE 0x411748）。20 的载荷是 0x01，推测为播放标志
        case 21:
          if (op.text) this.emit({ type: 'sound', name: op.text });
          break;
        case 29:
          this.emit({ type: 'sound', name: 'm12' }); // 过关音（EXE 0x4117d0）
          this.emit({ type: 'narrate', text: textOf(i) });
          cleared = true;
          break;
        case 30:
          this.emit({ type: 'sound', name: 'm05' }); // 失败音（EXE 0x411a90）
          ending = textOf(i);
          break;
        case 31:
        case 33:
          objective.push(textOf(i));
          break;
        case 32:
          objective.push(textOf(i) + this.objectiveHint(b));
          break;
        case 35:
          this.turnLimit = op.value & 0xffff;
          break;
        // 100 起：扩展包的新指令【新】（src/packs/script.ts）
        // 100 换装备：flag = 格号（0 武器、1 衣服、2 头饰），value = 道具号，0 = 卸掉（武松的哨棒折断）
        case 107:
          if (sel && op.flag === -1) {
            const k = freeBagSlot(sel.slots);
            op = { ...op, flag: k >= 0 ? k : SLOT_COUNT - 1 };
          }
          if (sel) {
            const slot = op.flag ?? 0;
            sel.storyGear ??= {};
            sel.storyGear[slot] ??= { item: sel.slots[slot], forge: sel.forge[slot] ?? 0 };
          }
          // fall through: change this battle’s gear, keeping the original for settlement
        case 100:
          if (!sel) break;
          sel.slots[op.flag ?? 0] = op.value;
          sel.forge[op.flag ?? 0] = 0;
          refreshStats(sel, this.data);
          this.emit({ type: 'hp', uid: sel.uid, hp: sel.hp, mp: sel.mp, delta: 0 });
          break;
        // 108–113 剧情演出（扩展包【新】，挑帘裁衣等纯剧情关）：只改朝向或放画面，不动血量、位置和胜负
        // 108 转身：value = 朝向 0–3，或 args.toward = 朝向某个编组的人
        case 108: {
          if (!sel || !sel.present) break;
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          sel.facing = t ? facingTowards(sel, t, sel.facing) : op.value & 3;
          this.emit({ type: 'face', uid: sel.uid, facing: sel.facing });
          break;
        }
        // 109 做一个动作（出手、受击、防御），args.toward 先转向那人
        case 109: {
          if (!sel || !sel.present) break;
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          if (t) sel.facing = facingTowards(sel, t, sel.facing);
          const action = op.args?.action === 'hurt' || op.args?.action === 'defend' ? op.args.action : 'attack';
          this.emit({ type: 'act', uid: sel.uid, action, facing: sel.facing });
          break;
        }
        // 拔树在规则层同步清除占格，演出由场景完成；不修改原地图资源。
        case 118: {
          const cells = (op.args?.cells ?? []).filter(c=>this.board.inBounds(c.x,c.y));
          for (const c of cells) this.board.blocked[c.y*this.board.width+c.x]=0;
          this.emit({type:'uproot',cells});
          break;
        }
        case 119:
          if(sel?.present&&sel.alive)this.emit({type:'flourish',uid:sel.uid,facing:sel.facing});
          break;
        // 117 剧情射箭：仅记录演出，不走战斗攻击、耗气或经验结算。
        case 117: {
          if (!sel?.present || !sel.alive) break;
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          if (op.args?.toward !== undefined && (!t?.present || !t.alive)) break;
          const x = t?.x ?? op.args?.x ?? -1, y = t?.y ?? op.args?.y ?? -1;
          if (!this.board.inBounds(x, y)) break;
          sel.facing = facingTowards(sel, { x, y }, sel.facing);
          this.emit({ type: 'shot', uid: sel.uid, x, y, facing: sel.facing, target: t?.uid, text: op.text ?? '', ...(op.args?.cannon ? { cannon: true } : {}) });
          break;
        }
        // 110 换天色（text = night / dusk / snow，空 = 恢复白天）
        case 110:
          this.emit({ type: 'tint', tint: op.text ?? '' });
          break;
        // 111 场景字幕（画面中间的大字，如「次日」「当夜」）
        case 111:
          this.emit({ type: 'subtitle', text: op.text ?? '' });
          break;
        // 112 镜头移到某格
        case 112: {
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          this.emit({ type: 'focus', x: t?.x ?? op.args?.x ?? 0, y: t?.y ?? op.args?.y ?? 0 });
          break;
        }
        // 113 停顿（毫秒）
        case 113:
          this.emit({ type: 'wait', ms: op.value });
          break;
        // 114 换头像（value = 职业号，text = 包内头像文件；只放画面）
        case 114:
          this.emit({ type: 'portrait', classId: op.value, file: op.text ?? '' });
          break;
        // 120 剧情选项（扩展包【新】）：编译时保证是区块最后一条；等 answer()
        case 120:
          if (!op.args?.options?.length) break;
          this.pendingChoice = { prompt: textOf(i), options: op.args.options.map((o) => ({ label: markLine(o.tid, o.label), flag: o.flag })) };
          this.emit({ type: 'choice', choice: this.pendingChoice });
          break;
        // 121 收手（扩展包【新】，梁山截路被宋江劝住的喽啰）：改成友军、原地不动、不能被选中，不再算敌人
        case 121: {
          // 已经归顺 / 收手过的不再收手（山径收草寇：被别的头领带走归顺的手下）
          if (!sel || !sel.alive || !sel.present || sel.side !== 'enemy') break;
          // 劝住也算击败：身边的我方（梁山截路里是宋江）按正常击败算法拿经验（负责人 2026-11-20）【新】
          // args.reward（负责人 2026-11-20）：身边没有我方时算最后打到他的人、再不行算最近的我方，照正常打倒给经验；
          // args.goldPct：再交出击退银子的这么多百分比（只有剪径赤松林给 150）；args.leave：收手后直接离开地图；
          // args.quiet：不飘「收手」字
          const s0 = sel, a = op.args ?? {};
          const players = this.active().filter((t) => t.side === 'player');
          let by = s0.side === 'enemy' ? players.find((t) => dist(t, s0) === 1) : undefined;
          if (!by && a.reward && s0.side === 'enemy') {
            const last = this.lastHitBy[s0.uid];
            by = players.find((t) => t.uid === last) ?? players.reduce<Unit | undefined>((m, t) => (!m || dist(t, s0) < dist(m, s0) ? t : m), undefined);
          }
          if (by && !this.credited.has(s0.uid)) {
            this.credited.add(s0.uid);
            const total = killExp(by, sel, this.rng);
            if (a.quiet) quietExp.push([by, killerShare(total, true)]);
            else this.gainExp(by, killerShare(total, true), 'kill');
            this.teamExp += teamShare(total);
            this.tallyExp('team', teamShare(total));
            const gold = a.goldPct ? Math.round((killGold(s0.classId, this.data, this.rng) * a.goldPct) / 100) : 0;
            if (gold) {
              by.gold += gold;
              // 不飘字的（一起收手）银子合成一句，放在区块最后，免得打断连着的退场
              if (a.quiet) quietGold += gold;
              else this.emit({ type: 'message', text: `${s0.name}交出銀子 ${gold} 兩。` });
            }
          }
          sel.side = 'ally';
          sel.ai.mode = 8;
          sel.ended = true;
          sel.defending = false;
          (this.spectators as Set<number>).add(sel.uid);
          if (!a.quiet) this.emit({ type: 'status', uid: sel.uid, text: '收手' });
          if (a.leave) this.hide(sel, false);
          else this.emit({ type: 'look', uid: sel.uid, classId: sel.classId });
          break;
        }
        // 123 观战 / 出战【新】（叫阵晁家庄单挑）：value 1 = 改成观战演员（不能行动、不能被打），0 = 回来参战；
        // args.side = 这一方在场的人全部（翻脸混战时观战的好汉一起上；下一阵开始前全队观战），否则只改点名的人
        case 123: {
          const sp = this.spectators as Set<number>;
          // 整队改的时候，正在出战的人先走回出列前的位置（输了一阵的人别留在教头跟前；下一阵的教头进场前让出擂台）
          if (op.args?.side === 'player') this.sendDuelistBack();
          const who = op.args?.side ? this.units.filter((u) => u.side === op.args!.side && u.alive && u.present) : sel ? [sel] : [];
          for (const u of who) {
            if (op.value === 1) {
              if (sp.has(u.uid)) continue;
              sp.add(u.uid);
              u.defending = false;
            } else {
              if (!sp.has(u.uid)) continue;
              sp.delete(u.uid);
              if (u.side === this.phase && !u.acted) {
                u.ended = u.stunTurns > 0;
                u.movementRemaining = u.stats.move;
              }
            }
            this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
          }
          break;
        }
        // 124 放火【新】（怒破何观察，负责人 2026-11-21）：args.cells 上冒火（只是画面，不挡路、不烧人）；
        // 离火（区块的区域，或 args.x / y）最近的 args.panic 个敌人逃窜 args.turns 回合（乱走、不攻击），args.spare 列的职业不会逃窜。
        // 之后的指令 13 由离火最近的敌人（先挑逃窜的）来喊
        case 124: {
          const a = op.args ?? {};
          const t = b.trigger;
          const at = t.kind === 'area' ? { x: (t.x1 + t.x2) / 2, y: (t.y1 + t.y2) / 2 } : { x: a.x ?? 0, y: a.y ?? 0 };
          const d = (u: Cell) => Math.abs(u.x - at.x) + Math.abs(u.y - at.y);
          // 有人站着的格子不冒火（放火的人就站在旁边）
          const cells = (a.cells ?? []).filter((c) => this.board.inBounds(c.x, c.y) && !this.unitAt(c.x, c.y) && !this.blaze.some((o) => o.x === c.x && o.y === c.y));
          if (cells.length) {
            if (a.focus) this.emit({ type: 'focus', x: Math.round(at.x), y: Math.round(at.y) });
            this.blaze.push(...cells);
            this.emit({ type: 'fire', cells: this.fireCells() });
          }
          const foes = this.active()
            .filter((u) => u.side === 'enemy' && !this.spectators.has(u.uid) && !this.isBound(u))
            .sort((p, q) => d(p) - d(q) || p.uid - q.uid);
          // 攻庄的门（看不见的敌人）不会被吓跑
          const fled = foes.filter((u) => !a.spare?.includes(u.classId) && !u.panicTurns && !this.isDoor(u.uid)).slice(0, a.panic ?? 0);
          for (const u of fled) {
            u.panicTurns = a.turns ?? 3;
            if (u.defending) {
              u.defending = false;
              this.emit({ type: 'defend', uid: u.uid, on: false });
            }
            this.emit({ type: 'status', uid: u.uid, text: '逃竄' });
          }
          sel = fled[0] ?? foes[0];
          selName = sel?.name ?? '';
          break;
        }
        // 126 黑尘 / 怪风【新】（还道村受天书，负责人 2026-11-21）：以区块的区域中心（或 args.x / y）为中心，
        // args.radius 格（步数）以内的敌人逃窜 args.turns 回合（同 124 放火的逃窜；args.panic 限人数，args.spare 不逃的职业）；
        // args.style = dust（黑尘迷眼）/ wind（怪风）只管画面。之后的指令 13 由离中心最近的逃窜者来喊
        case 126: {
          const a = op.args ?? {};
          // 吹散【新】（神兵困公明的天书，负责人 2026-11-27）：场上这几种职业的敌人随机吹散 banish%（至少 1 个），各起一阵风后一起退场
          if (a.banish) {
            const pool = this.active().filter((u) => u.side === 'enemy' && (a.classes ?? []).includes(u.classId));
            const n = pool.length ? Math.min(pool.length, Math.max(1, Math.round((pool.length * a.banish) / 100))) : 0;
            const gone: Unit[] = [];
            while (gone.length < n) gone.push(pool.splice(this.rng.int(pool.length), 1)[0]);
            for (const u of gone) this.emit({ type: 'gust', x: u.x, y: u.y, radius: 0, style: 'wind' });
            for (const u of gone) this.hide(u, false);
            break;
          }
          // 五雷降神兵【新】（入云龙斗法破高廉，负责人 2026-11-28）：施法的人 radius 步以内这几种职业的敌人，体力一齐降到最大体力的 wither%
          if (a.wither) {
            const c = a.caster !== undefined ? this.unit(this.groups.get(a.caster) ?? -1) : undefined;
            if (!c?.present || !c.alive) break;
            // drain = [近, 远]【新】（负责人 2026-11-28）：全场都打到，掉最大体力的百分之几，紧挨着掉「近」、离 radius 步及以外掉「远」，
            // 中间按步数线性过渡；体力最低留到 wither%（已经更低的不动）。没写 drain 时照旧：radius 步以内直接降到 wither%
            const drain = a.drain;
            const r = a.radius ?? (drain ? 16 : 8);
            const dist = (u: Unit) => Math.abs(u.x - c.x) + Math.abs(u.y - c.y);
            const hit = this.active().filter((u) => u.side === 'enemy' && (a.classes ?? []).includes(u.classId) && (drain || dist(u) <= r));
            this.emit({ type: 'focus', x: c.x, y: c.y });
            for (const u of hit) this.emit({ type: 'gust', x: u.x, y: u.y, radius: 0, style: a.style === 'dust' ? 'dust' : 'wind' });
            for (const u of hit) {
              const floor = Math.max(1, Math.floor((u.stats.maxHp * a.wither) / 100));
              const lossPct = drain ? drain[0] + ((drain[1] - drain[0]) * Math.min(1, Math.max(0, dist(u) - 1) / Math.max(1, r - 1))) : 100;
              const hp = drain ? Math.max(floor, u.hp - Math.round((u.stats.maxHp * lossPct) / 100)) : floor;
              if (u.hp > hp) {
                const delta = hp - u.hp;
                u.hp = hp;
                this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta });
              }
            }
            break;
          }
          const t = b.trigger;
          let at = t.kind === 'area' && a.x === undefined ? { x: Math.round((t.x1 + t.x2) / 2), y: Math.round((t.y1 + t.y2) / 2) } : { x: a.x ?? 0, y: a.y ?? 0 };
          const radius = a.radius ?? 3;
          const d = (u: Cell) => Math.abs(u.x - at.x) + Math.abs(u.y - at.y);
          // 妖风【新】（飞天神兵）：施法的人（args.caster 编组）把风刮到离他最近的我方 / 友军身上，范围内的我方、友军昏迷、掉血
          const c = a.caster !== undefined ? this.unit(this.groups.get(a.caster) ?? -1) : undefined;
          if (a.caster !== undefined && (!c?.present || !c.alive)) break;
          // back：风被吹回施法的人那边（宋江回风返火），照旧吹散他身边的敌人
          if (c && a.back) at = { x: c.x, y: c.y };
          else if (c && (a.pick || a.push)) {
            // 妖法点人【新】（妖法困宋江，负责人 2026-11-27）：随机挑场上我方 / 友军的 pick%（至少 1 人），
            // 黑气 = 中毒 poison 回合，飞沙走石 = 昏迷 stun 回合；不看远近
            const pool = this.active().filter((u) => u.side !== 'enemy' && !this.spectators.has(u.uid));
            // 只有 push 没有 pick（近身护法：神兵冒出来的同时把最近的几人吹开）：不点人，只吹
            const n = a.pick ? Math.min(pool.length, Math.max(1, Math.round((pool.length * a.pick) / 100))) : 0;
            const hit: Unit[] = [];
            while (hit.length < n) hit.push(pool.splice(this.rng.int(pool.length), 1)[0]);
            if (!hit.length && !a.push) break;
            if (hit.length) this.emit({ type: 'focus', x: hit[0].x, y: hit[0].y });
            // 先一起刮风，再一起掉血、上状态：同类事件挨着，画面上所有人同时生效（负责人 2026-11-27）
            for (const u of hit) this.emit({ type: 'gust', x: u.x, y: u.y, radius: 0, style: a.style === 'wind' ? 'wind' : 'dust' });
            for (const u of hit) {
              if (a.hurt) {
                const loss = Math.min(u.hp - 1, Math.floor((u.stats.maxHp * a.hurt) / 100));
                if (loss > 0) {
                  u.hp -= loss;
                  this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: -loss });
                }
              }
            }
            for (const u of hit) {
              if (a.poison && !resists(u, 'resistPoison')) {
                u.poisonTurns = Math.max(u.poisonTurns, a.poison);
                refreshStats(u, this.data);
                this.emit({ type: 'status', uid: u.uid, text: '黑氣入體' });
              }
              if (a.stun) {
                u.stunTurns = Math.max(u.stunTurns, a.stun);
                u.defending = false;
                this.emit({ type: 'status', uid: u.uid, text: '飛沙迷眼' });
              }
            }
            // 吹开【新】（负责人 2026-11-27：飞沙走石把离高廉最近的 5 个好汉往外吹，越近吹得越远）：
            // 最近的吹 push+1 格、依次少一格；每一步沿离施法者更远的方向挑空格，走不动就停；几个人一起移动
            if (a.push) {
              const dc = (u: Cell) => Math.abs(u.x - c.x) + Math.abs(u.y - c.y);
              const near = this.active().filter((u) => u.side !== 'enemy' && !this.spectators.has(u.uid)).sort((p, q) => dc(p) - dc(q) || p.uid - q.uid).slice(0, a.push);
              if (!a.pick) for (const u of near) this.emit({ type: 'gust', x: u.x, y: u.y, radius: 0, style: a.style === 'dust' ? 'dust' : 'wind' });
              near.forEach((u, i) => {
                const path: Cell[] = [{ x: u.x, y: u.y }];
                let at = { x: u.x, y: u.y };
                for (let s = a.push! + 1 - i; s > 0; s--) {
                  const dx = Math.sign(at.x - c.x), dy = Math.sign(at.y - c.y);
                  const pref = (p: Cell) => ((p.y === at.y) === (Math.abs(at.x - c.x) >= Math.abs(at.y - c.y)) ? 0 : 1);
                  const steps: Cell[] = [dx ? { x: at.x + dx, y: at.y } : null, dy ? { x: at.x, y: at.y + dy } : null]
                    .filter((n): n is Cell => !!n && this.board.inBounds(n.x, n.y) && this.board.passable(n.x, n.y) && !this.unitAt(n.x, n.y))
                    // 先沿离得远的那根轴吹（大致是直线往外）
                    .sort((p, q) => pref(p) - pref(q));
                  if (!steps.length) break;
                  at = steps[0];
                  path.push(at);
                  u.x = at.x;
                  u.y = at.y;
                }
                if (path.length > 1) this.emit({ type: 'move', uid: u.uid, path, facing: u.facing, script: true });
              });
            }
            sel = hit[0] ?? c;
            selName = sel.name;
            break;
          } else if (c) {
            const dc = (u: Cell) => Math.abs(u.x - c.x) + Math.abs(u.y - c.y);
            const near = this.active().filter((u) => u.side !== 'enemy' && !this.spectators.has(u.uid)).sort((p, q) => dc(p) - dc(q) || p.uid - q.uid)[0];
            if (!near) break;
            at = { x: near.x, y: near.y };
            this.emit({ type: 'focus', x: at.x, y: at.y });
            this.emit({ type: 'gust', x: at.x, y: at.y, radius, style: a.style === 'dust' ? 'dust' : 'wind' });
            const hit = this.active().filter((u) => u.side !== 'enemy' && !this.spectators.has(u.uid) && d(u) <= radius).sort((p, q) => d(p) - d(q) || p.uid - q.uid);
            for (const u of hit) {
              if (a.hurt) {
                const loss = Math.min(u.hp - 1, Math.floor((u.stats.maxHp * a.hurt) / 100));
                if (loss > 0) {
                  u.hp -= loss;
                  this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: -loss });
                }
              }
              if (a.stun) {
                u.stunTurns = Math.max(u.stunTurns, a.stun);
                u.defending = false;
                this.emit({ type: 'status', uid: u.uid, text: '飛沙迷眼' });
              }
            }
            sel = hit[0] ?? sel;
            selName = sel?.name ?? selName;
            break;
          }
          if (a.focus) this.emit({ type: 'focus', x: at.x, y: at.y });
          // style none【新】（盘陀路灯落）：没有风尘画面，只让人乱逃
          if (a.style !== 'none') this.emit({ type: 'gust', x: at.x, y: at.y, radius, style: a.style === 'wind' ? 'wind' : 'dust' });
          const foes = this.active()
            .filter((u) => u.side === 'enemy' && !this.spectators.has(u.uid) && !this.isBound(u) && d(u) <= radius)
            .sort((p, q) => d(p) - d(q) || p.uid - q.uid);
          const fled = foes.filter((u) => !a.spare?.includes(u.classId) && !u.panicTurns).slice(0, a.panic ?? foes.length);
          for (const u of fled) {
            u.panicTurns = a.turns ?? 3;
            if (u.defending) {
              u.defending = false;
              this.emit({ type: 'defend', uid: u.uid, on: false });
            }
            this.emit({ type: 'status', uid: u.uid, text: '逃竄' });
          }
          sel = fled[0] ?? foes[0] ?? sel;
          selName = sel?.name ?? selName;
          break;
        }
        // 125 潜行结束【新】（智取无为军，负责人 2026-11-21）：骗开大门后不用再躲，哨兵不再警戒，已发现的也不再判负
        // 127 打开 map.seal 封死的格子【新】（智取无为军：侯健骗开大门）
        case 127:
          for (const c of op.args?.cells ?? []) {
            if (!this.board.inBounds(c.x, c.y)) continue;
            const i = c.y * this.board.width + c.x;
            this.board.blocked[i] = 0;
            this.unsealed.add(i);
          }
          this.emit({ type: 'unseal', cells: (op.args?.cells ?? []).map((c) => ({ x: c.x, y: c.y })) });
          if (op.args?.reach) this.openTrapsToward(op.args.reach);
          break;
        // 129 就近摆路障、放伏兵【新】（盘陀路：举灯庄客照灯号叫人）：在离我方最近（至少 min 步）的路口候选里挑 count 处，
        // 堵上路障，groups 里还没登场的人从路障靠我方的一侧杀出来
        case 129:
          this.trap(op.args ?? {});
          break;
        case 125:
          this.stealthOver = true;
          this.spotters = {};
          for (const uid of this.watchers.keys()) if (this.units[uid]) this.units[uid].unaware = false;
          break;
        // 128 剧情受伤（扩展包【新】，李应中祝彪的回马箭）：生命降到最大值的 value%，已经更低就不动，至少留 1 点
        case 137: {
          // 剧情起疑【新】（时迁盗甲：娘子问「梁上甚么响」）
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          if (!sel?.present || !sel.alive || !t || this.stealthOver) break;
          this.raiseAlert(sel, t);
          break;
        }
        case 136: {
          // 剧情回血【新】：回到最大体力的 value%（已经更高就不动）
          if (!sel?.present || !sel.alive) break;
          const hp = Math.max(sel.hp, Math.round((sel.stats.maxHp * op.value) / 100));
          const delta = hp - sel.hp;
          if (!delta) break;
          sel.hp = hp;
          this.emit({ type: 'hp', uid: sel.uid, hp: sel.hp, mp: sel.mp, delta });
          break;
        }
        case 128: {
          if (!sel?.present || !sel.alive) break;
          const hp = Math.max(1, Math.min(sel.hp, Math.round((sel.stats.maxHp * op.value) / 100)));
          const delta = hp - sel.hp;
          sel.hp = hp;
          this.emit({ type: 'hp', uid: sel.uid, hp: sel.hp, mp: sel.mp, delta });
          this.emit({ type: 'status', uid: sel.uid, text: '重傷' });
          break;
        }
        // 132 发号乱敌【新】（三打祝家庄：乐和按约定吹铁叫子，内应一齐动手，负责人 2026-11-25）：在场的敌方小兵（enemyRanks 为兵）里
        // 随机 args.stun% 昏迷 args.turns 回合，另外随机 args.panic% 逃窜 args.turns 回合（两拨不重叠）；args.spare 不受影响的职业
        case 132: {
          const a = op.args ?? {};
          const turns = a.turns ?? 2;
          const pool = this.active().filter((u) => u.side === 'enemy' && !this.spectators.has(u.uid) && !this.isBound(u) && this.ranks.get(u.uid) === 'troop' && !a.spare?.includes(u.classId));
          for (let i = pool.length - 1; i > 0; i--) {
            const j = this.rng.int(i + 1);
            [pool[i], pool[j]] = [pool[j], pool[i]];
          }
          const nStun = Math.round((pool.length * (a.stun ?? 0)) / 100), nPanic = Math.round((pool.length * (a.panic ?? 0)) / 100);
          for (const u of pool.slice(0, nStun)) {
            u.stunTurns = Math.max(u.stunTurns, turns);
            if (u.defending) {
              u.defending = false;
              this.emit({ type: 'defend', uid: u.uid, on: false });
            }
            this.emit({ type: 'status', uid: u.uid, text: '昏迷了！' });
          }
          for (const u of pool.slice(nStun, nStun + nPanic)) {
            u.panicTurns = turns;
            if (u.defending) {
              u.defending = false;
              this.emit({ type: 'defend', uid: u.uid, on: false });
            }
            this.emit({ type: 'status', uid: u.uid, text: '逃竄' });
          }
          break;
        }
        // 133 刷兵 / 补位【新】（三打祝家庄）：见 respawnSets
        case 133: {
          const a = op.args ?? {};
          // args.cartAhead【新】（法场，负责人 2026-11-28）：在囚车前方第 k 格（负数 = 后方，沿路线，夹在起点终点之间）再偏 (dx, dy) 刷出来
          const ca = a.cartAhead as [number, number, number] | undefined;
          const cell = ca && this.cart ? this.cartCell(ca) : undefined;
          const who = this.respawnSets(a.sets ?? [], a.gates, !!a.one, a.near !== undefined ? this.unit(a.near) : undefined, cell);
          // args.say【新】（负责人 2026-11-25：刷兵、补位要有一句喊话）：刷出来的第一个人按回合轮着喊一句
          const lines: string[] = a.say ?? [];
          if (who && lines.length) this.emit({ type: 'say', uid: who.uid, speaker: who.name, text: lines[this.turn % lines.length] });
          break;
        }
        // 130 去掉伪装 / 131 扮上伪装（扩展包【新】，劫牢、三打）：value 1 = 全部伪装的人；args.quiet = 不飘字
        case 130:
          this.scriptDisguise(false, op.value ? undefined : sel, !!op.args?.quiet);
          break;
        case 131:
          if (sel) this.scriptDisguise(true, sel, !!op.args?.quiet);
          break;
        // 134 换背景曲【新】（负责人 2026-11-25：关卡打到一半按剧情换曲，只给关键剧情用）：args.tracks 新歌单（空 = 不换），args.sting 先插播短曲
        case 134: {
          const tracks: string[] = op.args?.tracks ?? [];
          if (tracks.length) this.bgm = [...tracks];
          this.emit({ type: 'bgm', tracks, ...(op.args?.sting ? { sting: op.args.sting } : {}) });
          break;
        }
        // 135 集体冲锋【新】（呼延灼挂帅的连环马）：见 charge
        case 135:
          this.charge(op.args ?? {});
          break;
        // 122 改 AI 模式（扩展包【新】）
        case 122:
          // 白龙庙：都监已派去夺渡口的人，本阵逐排出击的命令不再改它
          if (sel && !this.ferry?.sent?.[sel.uid]) sel.ai.mode = op.value;
          break;
        // 103 设剧本标志（扩展包【新】）：之后条件 100 成立、101 不成立
        case 103:
          if (op.args?.clear) this.flags.delete(op.value);
          else this.flags.add(op.value);
          break;
        // 105 绑住（扩展包【新】，劫法场的宋江、戴宗）：当成一直昏迷，不能行动，照样会挨打；106 解开
        case 105:
          if (!sel) break;
          // args.turns【新】：只呆住几回合（智赚二龙山山门守军措手不及），text 是头上的字；不在场、已倒下的不算
          if (op.args?.turns && (!sel.alive || !sel.present)) break;
          sel.stunTurns = op.args?.turns ?? BOUND_TURNS;
          if (sel.side === this.phase) sel.ended = true;
          this.emit({ type: 'status', uid: sel.uid, text: op.text ?? '被綁' });
          break;
        // 106 解开：清掉绑缚、昏迷、中毒和减益；是这一方的回合就马上能行动
        case 106: {
          if (!sel) break;
          sel.stunTurns = 0;
          sel.poisonTurns = 0;
          sel.buffs = sel.buffs.filter((x) => x.value > 0);
          refreshStats(sel, this.data);
          if (sel.side === this.phase && !sel.acted) {
            sel.ended = false;
            sel.movementRemaining = sel.stats.move;
          }
          this.emit({ type: 'status', uid: sel.uid, text: '解開' });
          break;
        }
        // 102 换职业（扩展包【新】，如披虎皮的猎户现出原形）：样子、属性、头像都换，血气回满；text 是新名字
        case 102:
          if (!sel || !this.data.classes[op.value]) break;
          sel.classId = op.value;
          sel.name = op.text ?? this.charName(op.value);
          refreshStats(sel, this.data);
          sel.hp = sel.stats.maxHp;
          sel.mp = sel.stats.maxMp;
          selName = sel.name;
          this.emit({ type: 'look', uid: sel.uid, classId: op.value });
          this.emit({ type: 'hp', uid: sel.uid, hp: sel.hp, mp: sel.mp, delta: 0 });
          break;
        // 116 走到某人身边（扩展包【新】，夜过清风山喽啰围上来）：args.toward = 目标编组；挑走得到、没人占、离目标最近的格子（同样近取路短的）；
        // 已经挨着就不动，走不近也不动（不在场或已倒下的人跳过）
        case 116: {
          const t = op.args?.toward !== undefined ? this.unit(this.groups.get(op.args.toward) ?? -1) : undefined;
          if (!sel || !t || !sel.present || !sel.alive || !t.present || dist(sel, t) === 1) break;
          const reach = this.reachOf(sel, 99);
          const taken = this.occupied(sel);
          // 身边四格都被占了（已经围满）就挤到离目标最近的空格
          let best: Cell[] = [], bestD = dist(sel, t);
          for (const k of reach.keys()) {
            if (taken.has(k)) continue;
            const [x, y] = k.split(',').map(Number);
            const d = Math.abs(x - t.x) + Math.abs(y - t.y);
            if (d === 0 || d > bestD) continue;
            const path = pathTo(reach, x, y);
            if (path.length > 1 && (d < bestD || path.length < best.length)) { best = path; bestD = d; }
          }
          if (best.length) this.walk(sel, best, true);
          break;
        }
        // 115 换阵营（扩展包【新】，黄信归降）：text = player / ally / enemy；换了以后本回合不再行动，血条换色
        case 115: {
          if (!sel || !op.text) break;
          const from = sel.side, s0 = sel;
          // args.nearest【新】（山径收草寇，负责人 2026-11-20）：连带身边 range 格内最近的 nearest 个同阵营手下（classes 限定职业）一起换
          // args.fraction：改成按比例（智赚二龙山：头领倒下，剩下的小兵一半归顺）；args.crewOnly：只换手下，不换选中的人本身（头领已倒下）
          const frac = op.args?.fraction, range = op.args?.range ?? 3, classes = op.args?.classes, only = op.args?.only; // only：只在这些编号里挑（开场就在的守军，不含增援）
          const pool = op.args?.nearest || frac
            ? this.active()
                .filter((u) => u !== s0 && u.side === from && dist(u, s0) <= range && (!classes || classes.includes(u.classId)) && (!only || only.includes(u.uid)))
                .sort((a, b) => dist(a, s0) - dist(b, s0) || a.uid - b.uid)
            : [];
          const crew = pool.slice(0, frac ? Math.round(pool.length * frac) : (op.args?.nearest ?? 0));
          for (const u of op.args?.crewOnly ? crew : [sel, ...crew]) {
            // 我方好汉转成友军（李应中箭后自己往回撤）：还按我方好汉算属性，免得移动、体力跟着换成友军模板【新】
            if (from === 'player' && op.text !== 'player' && !u.statSide) {
              u.statSide = 'player';
              refreshStats(u, this.data);
            }
            u.side = op.text as Unit['side'];
            u.ended = true;
            this.emit({ type: 'status', uid: u.uid, text: op.value === 1 ? '被擒' : this.spectators.has(u.uid) ? (u.side === 'ally' ? '观战' : '归队') : u.side === 'enemy' ? '倒戈' : from === 'player' ? '撤離' : '歸順' });
            // 观战/归队不换模型，避免重复播放逐人淡出淡入。
            if (!this.spectators.has(u.uid)) this.emit({ type: 'look', uid: u.uid, classId: u.classId });
          }
          break;
        }
        // 101 限时增减益：args.stat 属性，pct 按当前值的百分比（-50 = 减半）或 add 直接加，turns 回合（0 = 本关一直有效）
        case 101: {
          if (!sel || !op.args?.stat) break;
          const stat = op.args.stat as BuffStat;
          const cur = (sel.stats as unknown as Record<string, number>)[stat] ?? 0;
          const value = op.args.pct ? Math.round((cur * op.args.pct) / 100) : (op.args.add ?? 0);
          sel.buffs.push({ stat, value, turns: op.args.turns ?? 0 });
          refreshStats(sel, this.data);
          this.emit({ type: 'status', uid: sel.uid, text: buffShort([{ stat, value, turns: 0 }]) });
          break;
        }
      }
    });
    flushObjective();
    flushQuiet();
    if (ending !== null) return this.finish('lost', ending);
    if (cleared) this.finish('won', '');
  }

  /** 指令 27：打开选人（提示取同一区块里指令 27 之前最后一句旁白，没有就用重制版的文字） */
  private openPick(b: PasBlock, at: number, textOf: (i: number) => string, args?: PasOp['args']) {
    this.scriptFlag = true;
    let prompt = '';
    for (let i = at - 1; i >= 0 && !prompt; i--) {
      if (b.ops[i].op !== 13) continue;
      const who = b.ops.slice(0, i).filter((o) => o.op === 12).pop();
      if (who && who.value === 0xffffffff) prompt = textOf(i);
      break;
    }
    const mine = this.units.filter((u) => u.side === 'player' && u.alive);
    let candidates = mine.filter((u) => u.present);
    this.pickTo = null;
    if (args?.keep) {
      // 单挑【新】：上一阵出战的人走回原来的位置观战；选过的不再选；必须出场的人剩下的机会不多了就只能选他
      this.sendDuelistBack();
      if (args.fresh) candidates = candidates.filter((u) => !this.fought.has(u.uid));
      const must = candidates.filter((u) => args.must?.includes(u.classId));
      if (must.length && must.length >= (args.left ?? Infinity)) candidates = must;
      this.pickTo = { x: args.x ?? 0, y: args.y ?? 0 };
    }
    const best = candidates.reduce<Unit | undefined>((a, u) => (!a || u.level > a.level ? u : a), undefined);
    this.pendingPick = {
      prompt: prompt || (/^train/i.test(this.name) ? '請選擇與王進過招的人' : '請選擇出戰的人'),
      candidates: candidates.map((u) => u.uid),
      required: args?.keep ? [] : mine.filter((u) => !u.present && u.classId === 0).map((u) => u.uid),
      count: 1,
      recommended: best ? [best.uid] : [],
      ...(args?.keep ? { watch: true } : {}),
    };
    this.emit({ type: 'pick', pick: this.pendingPick });
  }

  /** 127 + reach【新】（盘陀路石秀带路，负责人 2026-11-23）：一处一处拽开 trap 设下的路障，直到原来能走的每一格路都通得到 goal；只开需要的 */
  private openTrapsToward(goal: Cell) {
    const W = this.board.width;
    const closed = () => this.trapSeals.map((c) => c.y * W + c.x).filter((i) => !this.unsealed.has(i) && this.board.blocked[i]);
    // 连在一起的路障格算一处
    const pieces: number[][] = [];
    for (const i of closed()) {
      const p = pieces.find((q) => q.some((j) => Math.abs((j % W) - (i % W)) + Math.abs(Math.floor(j / W) - Math.floor(i / W)) === 1));
      if (p) p.push(i); else pieces.push([i]);
    }
    const all = pieces.flat();
    for (const i of all) this.board.blocked[i] = 0;
    const want = this.board.distanceField([goal]);
    for (const i of all) this.board.blocked[i] = 1;
    const opened: Cell[] = [];
    for (let guard = 0; guard < pieces.length; guard++) {
      const f = this.board.distanceField([goal]);
      const shut = new Set(all.filter((i) => this.board.blocked[i]));
      if (want.every((d, i) => !Number.isFinite(d) || shut.has(i) || Number.isFinite(f[i]))) break;
      const nb = (i: number) => [i - 1, i + 1, i - W, i + W];
      const p = pieces.find((q) => this.board.blocked[q[0]] && q.some((i) => nb(i).some((j) => Number.isFinite(f[j]))) && q.some((i) => nb(i).some((j) => !shut.has(j) && Number.isFinite(want[j]) && !Number.isFinite(f[j]))));
      if (!p) break;
      for (const i of p) { this.board.blocked[i] = 0; this.unsealed.add(i); opened.push({ x: i % W, y: Math.floor(i / W) }); }
    }
    if (opened.length) this.emit({ type: 'unseal', cells: opened });
  }

  /** 指令 129：就近摆路障、放伏兵（盘陀路）【新】 */
  private trap(a: NonNullable<PasOp['args']>) {
    const W = this.board.width;
    const heroes = this.units.filter((u) => u.side === 'player' && u.present && u.alive && !this.spectators.has(u.uid));
    if (!heroes.length) return;
    const dHero = this.board.distanceField(heroes.map((u) => ({ x: u.x, y: u.y })));
    const taken = this.occupied();
    const sealedNow = new Set([...this.sealed, ...this.trapSeals].map((c) => c.y * W + c.x).filter((i) => !this.unsealed.has(i)));
    const sites = (a.sites ?? [])
      .filter((s) => !(s.tag && a.exclude?.includes(s.tag)))
      .filter((s) => s.cells.every((c) => this.board.inBounds(c.x, c.y) && !sealedNow.has(c.y * W + c.x) && !taken.has(key(c.x, c.y))))
      .map((s) => ({ s, d: Math.min(...s.cells.map((c) => dHero[c.y * W + c.x])) }))
      .filter((o) => Number.isFinite(o.d) && o.d >= (a.min ?? 2))
      .sort((p, q) => p.d - q.d);
    const groupUnits = (a.groups ?? []).map((g) => this.unit(this.groups.get(g) ?? -1)).filter((u): u is Unit => !!u && u.alive && !u.present);
    // 一次设几处时，尽量各找不同的好汉（分散的几波人各挨一处），找不够再照远近补
    const heroField = new Map(heroes.map((h) => [h.uid, this.board.distanceField([{ x: h.x, y: h.y }])]));
    const nearestHero = (st: (typeof sites)[number]['s']) => heroes.reduce((b, h) => {
      const dd = (v: Unit) => Math.min(...st.cells.map((c) => heroField.get(v.uid)![c.y * W + c.x]));
      return dd(h) < dd(b) ? h : b;
    });
    const want = a.count ?? 1;
    const chosen: typeof sites = [];
    const hit: Unit[] = [];
    // reach：连同已挑的几处一起堵上以后，每个好汉都还走得到 reach 这一格才挑
    const keeps = (o: (typeof sites)[number]) => {
      if (!a.reach) return true;
      // 不光好汉站的格子：原来通得到出口的每一格路，堵上以后也都要还通得到（负责人 2026-11-23：所有的路都至少能到出口）
      const cells = [...chosen, o].flatMap((v) => v.s.cells).map((c) => c.y * W + c.x).filter((i) => !this.board.blocked[i]);
      const before = this.board.distanceField([a.reach]);
      for (const i of cells) this.board.blocked[i] = 1;
      const f = this.board.distanceField([a.reach]);
      for (const i of cells) this.board.blocked[i] = 0;
      const shut = new Set(cells);
      return before.every((d, i) => !Number.isFinite(d) || shut.has(i) || Number.isFinite(f[i])) && heroes.every((h) => Number.isFinite(f[h.y * W + h.x]));
    };
    for (const o of sites) {
      if (chosen.length >= want) break;
      if (!keeps(o)) continue;
      const h = nearestHero(o.s);
      if (hit.some((v) => Math.abs(v.x - h.x) + Math.abs(v.y - h.y) <= 4)) continue;
      chosen.push(o);
      hit.push(h);
    }
    for (const o of sites) if (chosen.length < want && !chosen.includes(o) && keeps(o)) chosen.push(o);
    for (const [k, { s, d }] of chosen.entries()) {
      const tile = s.tile ?? a.tile;
      for (const c of s.cells) {
        const i = c.y * W + c.x;
        this.unsealed.delete(i);
        this.board.blocked[i] = 1;
        this.trapSeals = this.trapSeals.filter((t) => t.x !== c.x || t.y !== c.y);
        this.trapSeals.push({ x: c.x, y: c.y, ...(tile !== undefined ? { tile } : {}) });
      }
      this.emit({ type: 'seal', cells: s.cells.map((c) => ({ x: c.x, y: c.y })), ...(tile !== undefined ? { tile } : {}) });
      // 伏兵：分到这处的人前后包抄离路障最近的好汉（负责人 2026-11-23：别挤在一处，从前后围上来）。
      // 以那人为中心，走 3–6 步的空格里取两个落点：一个靠路障（前），一个离前点最远（后）；人马交替分到两边。
      const mine = groupUnits.filter((_, n) => n % chosen.length === k);
      if (!mine.length) continue;
      const fromSite = this.board.distanceField(s.cells.map((c) => ({ x: c.x, y: c.y })));
      const target = heroes.reduce((b, v) => (fromSite[v.y * W + v.x] < fromSite[b.y * W + b.x] ? v : b));
      const fromT = this.board.distanceField([{ x: target.x, y: target.y }]);
      const occ = this.occupied();
      // 落点不够（好汉被路障关在小块地方）就放宽距离，最后退到贴身
      let near: Cell[] = [];
      for (const [lo, hi, gap] of [[3, 6, 2], [3, 9, 2], [2, 12, 1], [1, 99, 1]]) {
        near = [];
        for (let y = 0; y < this.board.height; y++)
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (!this.board.passable(x, y) || occ.has(key(x, y)) || !(fromT[i] >= lo && fromT[i] <= hi) || !(dHero[i] >= gap)) continue;
            near.push({ x, y });
          }
        if (near.length >= mine.length) break;
      }
      if (!near.length) continue;
      const front = near.reduce((b, c) => (fromSite[c.y * W + c.x] < fromSite[b.y * W + b.x] ? c : b));
      const far = (c: Cell) => (c.x - front.x) ** 2 + (c.y - front.y) ** 2;
      const back = near.reduce((b, c) => (far(c) > far(b) ? c : b));
      const used = new Set<string>();
      const pick = (anchor: Cell) => {
        const c = near.filter((v) => !used.has(key(v.x, v.y))).sort((p, q) => Math.abs(p.x - anchor.x) + Math.abs(p.y - anchor.y) - (Math.abs(q.x - anchor.x) + Math.abs(q.y - anchor.y)) || fromT[q.y * W + q.x] - fromT[p.y * W + p.x])[0];
        if (c) used.add(key(c.x, c.y));
        return c;
      };
      // scatter：一个个散开站，每人挑离已站好的人最远的格子（开场第一波，负责人 2026-11-23：尽量分散）
      const spread = (): Cell | undefined => {
        const placed = near.filter((v) => used.has(key(v.x, v.y)));
        if (!placed.length) return pick(front);
        const gap = (c: Cell) => Math.min(...placed.map((v) => Math.abs(v.x - c.x) + Math.abs(v.y - c.y)));
        const c = near.filter((v) => !used.has(key(v.x, v.y))).sort((p, q) => gap(q) - gap(p))[0];
        if (c) used.add(key(c.x, c.y));
        return c;
      };
      for (const [n, u] of mine.entries()) {
        const c = a.scatter ? spread() : pick(n % 2 === 0 ? front : back);
        if (!c) break;
        u.x = c.x;
        u.y = c.y;
        this.ambushers.delete(u.uid);
        this.appear(u);
        const h = heroes.reduce((b, v) => (Math.abs(v.x - u.x) + Math.abs(v.y - u.y) < Math.abs(b.x - u.x) + Math.abs(b.y - u.y) ? v : b));
        u.facing = facingTowards(u, h);
      }
    }
  }

  /** 登场格：从 u 的位置走得到、没人占、路最短的格子（盘陀路石秀到宋江身边，别出在墙那边）；起点不可走就交给 nearestFree */
  private nearestReachableFree(u: Unit): Cell | null {
    if (!this.board.passable(u.x, u.y)) return null;
    const W = this.board.width;
    const occ = this.occupied(u);
    if (!occ.has(key(u.x, u.y))) return { x: u.x, y: u.y };
    const f = this.board.distanceField([{ x: u.x, y: u.y }]);
    let best: Cell | null = null;
    let bd = Infinity;
    for (let y = 0; y < this.board.height; y++)
      for (let x = 0; x < W; x++) {
        const d = f[y * W + x];
        if (d < bd && d > 0 && this.board.passable(x, y) && !occ.has(key(x, y))) { bd = d; best = { x, y }; }
      }
    return best;
  }

  private appear(u: Unit) {
    const c = this.nearestReachableFree(u) ?? this.board.nearestFree(u.x, u.y, this.occupied(u)) ?? u;
    u.x = c.x;
    u.y = c.y;
    u.present = true;
    const ambush = this.ambushers.has(u.uid) || (u.side === 'enemy' && this.turn > 1);
    this.ambushers.delete(u.uid);
    u.ended = u.side === this.phase;
    this.emit({ type: 'appear', uid: u.uid, x: u.x, y: u.y, ambush });
  }

  private hide(u: Unit, ambush: boolean) {
    u.present = false;
    u.defending = false;
    if (ambush) this.ambushers.add(u.uid);
    this.emit({ type: 'leave', uid: u.uid });
  }

  private finish(result: 'won' | 'lost', text: string) {
    if (this.status !== 'playing') return;
    if (result === 'won') {
      if (this.tune?.poolLeftoverExp) this.poolLeftover();
      this.settleTeamExp();
      this.clearGold = this.hadPlayers ? (this.clearGoldOverride ?? stageClearGold(this.name)) : 0;
      if (this.clearGold) this.emit({ type: 'message', text: `過關獎勵：得到銀子 ${this.clearGold} 兩！` });
    }
    this.status = result;
    this.emit({ type: 'end', result, text });
  }

  // ───────────── 好汉聚义【新】（吃鸡，docs/game-design.md §15.31，负责人 2026-11-22） ─────────────

  private setupRoyale() {
    const r = this.royaleRules!;
    // 宝箱只刷在开阔的格子上（不刷到地图边上石头后面的角落）
    const area = mainArea(this.board);
    const open = openCells(this.board, area);
    this.royaleArea = open.length ? open : area;
    // 参赛好汉不带药：随身物品栏清空，装备照等级表（编译关卡时配好）
    for (const u of this.units)
      if (u.team !== undefined && u.team !== NPC_TEAM)
        for (const k of BAG_SLOTS) {
          u.slots[k] = 0;
          u.forge[k] = 0;
        }
    this.royale = { zone: firstZone(area), next: null, shrinkAt: 1 + r.shrinkEvery, step: 0, out: [], kills: {}, npcKills: {} };
    this.planShrink();
    this.spawnChests(r.chestStart, false);
  }

  /** 试打工具：我方好汉倒下后接着打到只剩一人（看整局多长） */
  royaleWatch = false;

  /** 还活着的参赛好汉（小头目不算） */
  royaleHeroes(): Unit[] {
    return this.units.filter((u) => u.alive && u.team !== undefined && u.team !== NPC_TEAM);
  }

  /** 还要几回合缩圈（不再缩了为 null） */
  royaleCountdown(): number | null {
    const st = this.royale;
    return st?.next ? Math.max(0, st.shrinkAt - this.turn) : null;
  }

  /** 公布下一个圈（radii 用完就不再缩） */
  private planShrink() {
    const st = this.royale!, r = this.royaleRules!;
    const radius = r.radii[st.step];
    st.next = radius === undefined ? null : nextZone(this.royaleArea, st.zone, Math.min(radius, st.zone.r), this.rng);
  }

  /**
   * 回合开始：圈外的人先掉血（最大体力的 1/damageDivisor，能掉死），再缩圈、公布下一个圈，再刷宝箱。
   * 先掉血后缩圈：缩圈那一回合新落到圈外的人还有一个回合往里跑（下一个圈早就公布了）。
   */
  private royaleTick(t: number) {
    const st = this.royale!, r = this.royaleRules!;
    const dead: Unit[] = [];
    let hurt = 0;
    for (const u of this.active()) {
      if (this.spectators.has(u.uid) || inZone(st.zone, u)) continue;
      const hp0 = u.hp;
      // 小头目不跑圈，在圈外直接倒下（负责人 2026-11-27）；好汉掉最大体力的 1/damageDivisor
      u.hp = u.team === NPC_TEAM ? 0 : Math.max(0, u.hp - Math.max(1, Math.floor(u.stats.maxHp / r.damageDivisor)));
      if (u.team !== NPC_TEAM) hurt++;
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: u.hp - hp0, text: '毒圈' });
      if (u.hp <= 0) dead.push(u);
    }
    if (hurt) this.emit({ type: 'message', text: `圈外 ${hurt} 人中了毒，各掉 1/${r.damageDivisor} 体力。` });
    this.royalePoisoned(dead);
    if (this.status !== 'playing') return;
    if (st.next && t >= st.shrinkAt) {
      st.zone = st.next;
      st.step++;
      st.shrinkAt = t + r.shrinkEvery;
      this.planShrink();
      this.emit({ type: 'zone', zone: st.zone, next: st.next });
      this.emit({ type: 'message', text: `毒圈缩小了！${st.next ? `下一圈已经标出，${r.shrinkEvery} 回合后再缩。` : '这是最后一圈。'}` });
      // 缩圈后落在圈外的小头目当场倒下
      const npcs = this.active().filter((u) => u.team === NPC_TEAM && !this.spectators.has(u.uid) && !inZone(st.zone, u));
      for (const u of npcs) {
        this.emit({ type: 'hp', uid: u.uid, hp: 0, mp: u.mp, delta: -u.hp, text: '毒圈' });
        u.hp = 0;
      }
      this.royalePoisoned(npcs);
      if (this.status !== 'playing') return;
      // 被圈甩在外面的宝箱（含掉在地上的药）消失（负责人 2026-11-27：没人能开，留着只占地图）
      const gone = this.items.filter((g) => !inZone(st.zone, g));
      if (gone.length) {
        for (const g of gone) this.items.splice(this.items.indexOf(g), 1);
        for (const g of gone) this.emit({ type: 'chestGone', x: g.x, y: g.y });
        this.emit({ type: 'message', text: `圈外的 ${gone.length} 个宝箱被毒雾吞没了。` });
      }
    }
    if (t > 1 && r.chestEvery > 0 && (t - 1) % r.chestEvery === 0) this.spawnChests(this.royaleChestRefill(), true);
  }

  /**
   * 这一批刷几个宝箱（负责人 2026-11-27：原来每批固定 chestCount 个，人越打越少宝箱越堆越多）：
   * 按还活着的好汉占开局人数的比例缩（向上取整），圈里（下一圈）没开的宝箱已经够每人一个就少刷 / 不刷。
   */
  private royaleChestRefill(): number {
    const st = this.royale!, r = this.royaleRules!;
    const alive = this.royaleHeroes().length;
    const total = this.units.filter((u) => u.team !== undefined && u.team !== NPC_TEAM).length;
    const want = Math.ceil((r.chestCount * alive) / Math.max(1, total));
    const zone = st.next ?? st.zone;
    const waiting = this.items.filter((g) => inZone(zone, g)).length;
    return Math.max(0, Math.min(want, alive - waiting));
  }

  /** 在下一个圈里（没有就现在的圈）随机的空格上刷宝箱 */
  private spawnChests(n: number, announce: boolean) {
    const st = this.royale!, r = this.royaleRules!;
    if (!r.chestItems.length || n <= 0) return;
    const busy = new Set([...this.active().map((u) => key(u.x, u.y)), ...this.items.map((g) => key(g.x, g.y))]);
    const free = (z: Zone) => this.royaleArea.filter((c) => inZone(z, c) && !busy.has(key(c.x, c.y)));
    let cells = free(st.next ?? st.zone);
    if (!cells.length) cells = free(st.zone);
    let placed = 0;
    for (; placed < n && cells.length; placed++) {
      const c = cells.splice(this.rng.int(cells.length), 1)[0];
      const item = r.chestItems[this.rng.int(r.chestItems.length)];
      this.items.push({ x: c.x, y: c.y, item, hidden: false });
      if (announce) this.emit({ type: 'chest', x: c.x, y: c.y, item });
    }
    if (announce && placed) this.emit({ type: 'message', text: `地上冒出了 ${placed} 个宝箱。` });
  }

  /** 毒圈里倒下的人（体力已经是 0） */
  private royalePoisoned(dead: Unit[]) {
    for (const u of dead) {
      u.alive = false;
      u.defending = false;
      this.emit({ type: 'die', uid: u.uid });
      this.emit({ type: 'message', text: `${u.name}倒在了毒圈里。` });
      this.pendingDeaths.push(u.classId);
      this.royaleOut(u, null);
    }
    if (dead.length) this.afterAction();
  }

  /** 有人出局：小头目掉药（打倒他的人包里有空就直接拿到，否则落在地上成宝箱）；好汉记进出局顺序 */
  private royaleOut(t: Unit, by: Unit | null) {
    const st = this.royale!;
    if (by && by !== t) {
      const tally = t.team === NPC_TEAM ? (st.npcKills ??= {}) : (st.kills ??= {});
      tally[by.uid] = (tally[by.uid] ?? 0) + 1;
    }
    if (t.team === NPC_TEAM) {
      // 毒死的小头目不掉（掉了也在圈外，马上被吞掉）
      const drops = this.royaleRules!.npcs.drops;
      if (by && drops.length) this.royaleLoot(t, by, drops[this.rng.int(drops.length)]);
      return;
    }
    st.out.push(t.uid);
    this.emit({ type: 'message', text: `${t.name}出局${by ? `（被${by.name}打倒）` : ''}，还剩 ${this.royaleHeroes().length} 位好汉。` });
    // 打倒好汉：有机会搜出药、药酒（毒死的不掉）
    const hd = this.royaleRules!.heroDrops;
    if (by && by !== t && hd?.items.length && this.rng.next() < hd.chance) this.royaleLoot(t, by, hd.items[this.rng.int(hd.items.length)]);
  }

  /** 战利品：打倒 t 的好汉包里有空就直接拿到，否则落在 t 旁边的地上成宝箱 */
  private royaleLoot(t: Unit, by: Unit | null, item: number) {
    const name = this.tr(itemOf(this.data, item)?.name ?? '');
    const slot = by && by.alive && by.team !== NPC_TEAM ? freeBagSlot(by.slots) : -1;
    if (by && slot >= 0) {
      by.slots[slot] = item;
      by.forge[slot] = 0;
      this.emit({ type: 'message', text: `${by.name}从${t.name}身上搜出了${name}。` });
      return;
    }
    const taken = new Set([...this.active().map((u) => key(u.x, u.y)), ...this.items.map((g) => key(g.x, g.y))]);
    const c = this.board.nearestFree(t.x, t.y, taken);
    if (!c) return;
    this.items.push({ x: c.x, y: c.y, item, hidden: false });
    this.emit({ type: 'chest', x: c.x, y: c.y, item });
    this.emit({ type: 'message', text: `${t.name}掉下了${name}。` });
  }

  private killText(u: Unit) {
    const k = this.royaleKills(u);
    return `亲手击败 ${k.heroes} 位好汉${k.npcs ? `、${k.npcs} 个小头目` : ''}`;
  }

  /** 这个人亲手打倒的好汉数、小头目数 */
  royaleKills(u: Unit): { heroes: number; npcs: number } {
    return { heroes: this.royale?.kills?.[u.uid] ?? 0, npcs: this.royale?.npcKills?.[u.uid] ?? 0 };
  }

  /** 胜负：我方的好汉倒下就输（报名次），对手全部出局就赢 */
  private royaleEnd(): boolean {
    const me = this.units.find((u) => u.side === 'player' && u.team !== undefined);
    if (!me) return false;
    const left = this.royaleHeroes();
    if (!me.alive && this.royaleWatch && left.length > 1) return false;
    if (!me.alive) {
      this.finish('lost', `${me.name}倒下了，名列第 ${left.length + 1} 名（共 ${this.units.filter((u) => u.team !== undefined && u.team !== NPC_TEAM).length} 人），${this.killText(me)}。`);
      return true;
    }
    if (left.length === 1) {
      this.finish('won', `${me.name}力压群雄，成为最后站着的好汉！${this.killText(me)}。`);
      return true;
    }
    return false;
  }

  // ───────────── 蹴鞠【新】（docs/game-design.md §15.25，负责人 2026-11-20） ─────────────

  private setupCuju(rules: CujuRules) {
    const starts: CujuState['starts'] = {};
    const roles: CujuState['roles'] = {};
    for (const team of ['player', 'enemy'] as const) {
      const g = rules.goals[team];
      const gy = (g.y1 + g.y2) / 2;
      const mine = this.units.filter((u) => u.side === team && u.present && !this.spectators.has(u.uid));
      mine.sort((a, b) => Math.abs(a.x - g.x) + Math.abs(a.y - gy) - (Math.abs(b.x - g.x) + Math.abs(b.y - gy)));
      mine.forEach((u, i) => {
        starts[u.uid] = { x: u.x, y: u.y, facing: u.facing };
        roles[u.uid] = i === 0 ? 'keeper' : i <= 2 ? 'back' : 'forward';
      });
    }
    this.cuju = { rules, ball: { x: rules.kickoff[0], y: rules.kickoff[1] }, score: { player: 0, enemy: 0 }, locked: false, over: false, starts, roles };
  }

  /** 格子在不在球场里（不是蹴鞠关时 = 在地图上） */
  inField(c: Cell): boolean {
    return this.cuju ? fieldHas(this.cuju.rules, c) : this.board.inBounds(c.x, c.y);
  }

  /** 场上踢球的人（踢球的人可以假设站在 at） */
  ballPlayers(kicker?: Unit, at?: Cell): BallPlayer[] {
    return this.active()
      .filter((u) => !this.spectators.has(u.uid) && (u.side === 'player' || u.side === 'enemy'))
      .map((u) => ({ uid: u.uid, side: u.side, x: u === kicker && at ? at.x : u.x, y: u === kicker && at ? at.y : u.y, defending: u.defending }));
  }

  /** 这个人现在还能不能踢球（能行动、没出过手、球没被拦下锁住、本方回合没因出界 / 进球结束） */
  canKick(u: Unit): boolean {
    const c = this.cuju;
    return !!c && this.canAct(u) && !u.acted && !c.locked && !c.over;
  }

  /** 普通攻击能不能踢到球（at = 假设的站位） */
  kickable(u: Unit, at: Cell = u): boolean {
    return this.canKick(u) && basicReaches(at, this.cuju!.ball, attackRange(u, this.data));
  }

  /** 技能能踢到球的施放点：作用范围盖到球的格子 */
  kickCells(u: Unit, skill: SkillDef, at: Cell = u): Cell[] {
    if (!this.canKick(u) || isSupportSkill(skill)) return [];
    const b = this.cuju!.ball;
    if (skill === attackSkill(u, this.data)) return this.kickable(u, at) ? [{ ...b }] : [];
    return this.skillCells(u, skill, at).filter((c) => this.skillArea(u, skill, c, at).some((a) => a.x === b.x && a.y === b.y));
  }

  /** 踢球预览（at = 假设的站位） */
  kickPreview(u: Unit, skill: SkillDef = attackSkill(u, this.data), at: Cell = u): KickPreview {
    const ball = this.cuju!.ball;
    const bonus = this.kickBonus(u);
    const [n, c] = kickPower(u, skill, at, ball, bonus);
    const distance = kickDistance(n);
    const line = resolveBall(this.cuju!.rules, ball, traceLine(ball, ball.x - at.x, ball.y - at.y, 0, distance), u.side, this.ballPlayers(u, at));
    return { hit: kickHitChance(u, skill, bonus), crit: kickCritChance(u, skill), distance, critDistance: kickDistance(c), missDistance: kickDistance(n * MISS_FACTOR), line };
  }

  /** 这一队踢球的加成（CujuRules.bonus） */
  kickBonus(u: Unit) {
    return u.side === 'player' || u.side === 'enemy' ? this.cuju?.rules.bonus?.[u.side] : undefined;
  }

  /** 普通攻击踢球 */
  kick(u: Unit): BattleEvent[] {
    this.out = [];
    if (!this.kickable(u)) return [];
    this.cast(u, attackSkill(u, this.data), { ...this.cuju!.ball }, false);
    this.endAction(u);
    return this.flush();
  }

  /** 一方的回合交给 AI 踢（试打工具让我方也这样打） */
  autoPhase(side: Team): BattleEvent[] {
    this.out = [];
    if (this.cuju && this.phase === side && this.status === 'playing') this.runCujuAi(side);
    return this.flush();
  }

  private runCujuAi(side: Team) {
    // AI 调的是公开指令（它们会清空事件流），这里把每一步的事件接到当前事件流后面
    const nest = (fn: () => BattleEvent[]) => {
      const saved = this.out;
      const ev = fn();
      this.out = saved;
      this.out.push(...ev);
    };
    cujuPhase(this, side, {
      move: (u, c) => nest(() => this.move(u, c.x, c.y)),
      kick: (u) => nest(() => this.kick(u)),
      skill: (u, s, c) => nest(() => this.useSkill(u, s, c)),
      defend: (u) => nest(() => this.defend(u)),
      rest: (u) => nest(() => this.rest(u)),
    });
    for (const u of this.units) if (u.side === side) u.ended = true;
  }

  private kickCast(u: Unit, skill: SkillDef, cell: Cell) {
    const c = this.cuju!;
    const ball = { ...c.ball };
    u.facing = facingTowards(u, ball, u.facing);
    u.mp -= skill.mpCost;
    (this.used[u.uid] ??= []).push(skill.skillId);
    const basic = skill === attackSkill(u, this.data);
    this.emit({ type: 'attack', uid: u.uid, skill, cell, area: basic ? [ball] : this.skillArea(u, skill, cell), facing: u.facing, hits: [], counter: false });
    if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    if (!basic) this.emit({ type: 'message', text: `${u.name}使出${this.tr(skill.name)}！` });
    const r = rollKick(u, skill, u, ball, this.rng, this.kickBonus(u));
    const res = resolveBall(c.rules, ball, traceLine(ball, ball.x - u.x, ball.y - u.y, r.deviation, r.distance), u.side, this.ballPlayers());
    const how = r.crit ? '大力抽射！' : r.hits === 0 ? '踢偏了，' : r.hits < r.parts ? '踢得有点偏，' : '';
    this.emit({ type: 'message', text: `${how}球飞出 ${r.distance} 格。` });
    const name = (uid: number) => this.unit(uid)?.name ?? '';
    switch (res.kind) {
      case 'stop':
        c.ball = res.at;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'stop' });
        break;
      case 'intercept':
        c.ball = res.at;
        c.locked = true;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'intercept', by: res.by, text: '拦截！' });
        this.emit({ type: 'message', text: `球被${name(res.by)}拦下了！本回合球踢不动了，只能走位。` });
        break;
      case 'out': {
        this.emit({ type: 'ball', path: res.path, x: res.path.at(-1)!.x, y: res.path.at(-1)!.y, result: 'out', text: '出界！' });
        const t = throwIn(c.rules, res.at, u.side, this.ballPlayers());
        if (t) c.ball = t.at;
        this.emit({ type: 'ball', path: [], x: c.ball.x, y: c.ball.y, result: 'place' });
        this.emit({ type: 'message', text: `出界！${t ? `球交给${name(t.to)}，` : ''}本回合结束。` });
        this.endCujuPhase(u.side);
        break;
      }
      case 'goal': {
        c.score[res.scorer]++;
        const own = res.scorer !== u.side;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'goal', text: own ? '乌龙球！' : '进球！', score: { ...c.score } });
        this.emit({ type: 'message', text: `${own ? `${u.name}踢进了自家球门！` : `${u.name}进球！`}比分 ${c.score.player} : ${c.score.enemy}。` });
        if (c.score[res.scorer] >= c.rules.goalsToWin || this.turn > c.rules.turns) {
          this.cujuResult();
          return;
        }
        this.cujuKickoff();
        this.endCujuPhase(u.side);
        break;
      }
    }
  }

  /** 出界、进球：这一方本回合立刻结束 */
  private endCujuPhase(side: Side) {
    this.cuju!.over = true;
    for (const u of this.units)
      if (u.side === side) {
        u.ended = true;
        u.movementRemaining = 0;
        u.turnStart = null;
      }
  }

  /** 进球后：双方回到开球站位，球放回开球点 */
  private cujuKickoff() {
    const c = this.cuju!;
    for (const u of this.active()) {
      const s = c.starts[u.uid];
      if (!s) continue;
      if (u.defending) {
        u.defending = false;
        this.emit({ type: 'defend', uid: u.uid, on: false });
      }
      u.x = s.x;
      u.y = s.y;
      u.facing = s.facing;
      this.emit({ type: 'move', uid: u.uid, path: [{ x: s.x, y: s.y }], facing: s.facing });
    }
    c.ball = { x: c.rules.kickoff[0], y: c.rules.kickoff[1] };
    this.emit({ type: 'ball', path: [], x: c.ball.x, y: c.ball.y, result: 'place' });
  }

  /** 按比分判胜负 */
  private cujuResult() {
    const { player, enemy } = this.cuju!.score;
    if (player > enemy) this.finish('won', `比分 ${player} : ${enemy}，我方获胜！`);
    else if (enemy > player) this.finish('lost', `比分 ${player} : ${enemy}，输给了对手。`);
    else this.finish('lost', `比分 ${player} : ${enemy}，加时也没分出胜负，本场算输。`);
  }

  /** 回合开始时看时间：常规回合打完领先的赢；平局进加时（先进球的赢）；加时打完还平算输。分出胜负时返回 true */
  private cujuClock(t: number): boolean {
    const c = this.cuju!;
    const tied = c.score.player === c.score.enemy;
    if (t > c.rules.turns && !tied) return this.cujuResult(), true;
    if (t > c.rules.turns + c.rules.extraTurns) return this.cujuResult(), true;
    if (t === c.rules.turns + 1) this.emit({ type: 'message', text: `常规 ${c.rules.turns} 回合打完，比分相同，进入加时：先进球者胜！` });
    return false;
  }
}

/** 手下留情（rules.feint）：必定打中、没有伤害的一下 */
function feintHit(skill: SkillDef): HitResult {
  const n = attackParts(skill).length;
  return { hit: true, crit: false, damage: 0, parts: Array(n).fill(0), partHit: Array(n).fill(true), partCrit: Array(n).fill(false), poisoned: false, stunned: false, backstab: 'front' };
}

/** 墙外打门卫【新】（三打祝家庄）：隔着庄墙打不着，算落空 */
function wallHit(skill: SkillDef): HitResult {
  const n = attackParts(skill).length;
  return { hit: false, crit: false, damage: 0, parts: Array(n).fill(0), partHit: Array(n).fill(false), partCrit: Array(n).fill(false), poisoned: false, stunned: false, backstab: 'front' };
}
