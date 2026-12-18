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
  attackRange, attackSkill, chiefClass, computeStats, DIRS, dist, facingTowards, hostile, inAttackRange, refreshStats, resists, type Side, type Unit,
} from './unit.ts';
import { siegeMethods } from './battle-siege.ts';
import { cartMethods } from './battle-cart.ts';
import { ferryMethods } from './battle-ferry.ts';
import { escapeMethods, type EscapeInput } from './battle-escape.ts';
import { duelMethods } from './battle-duel.ts';
import { stealthMethods } from './battle-stealth.ts';
import { chainMethods } from './battle-chain.ts';
import { scriptMethods } from './battle-script.ts';
import { trapsMethods } from './battle-traps.ts';
import { royaleMethods } from './battle-royale.ts';
import { cujuMethods } from './battle-cuju.ts';
import { itemsMethods } from './battle-items.ts';
import { expMethods } from './battle-exp.ts';
import { rewindMethods } from './battle-rewind.ts';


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
export const AREA_HINT = '回合结束时生效';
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
  /** atStep：和前面那批剧本走位一起播，在走到第几格时发生（集体冲锋撞到人的那一下，指令 135）【新】 */
  | { type: 'move'; uid: number; path: Cell[]; facing: number; script?: boolean; atStep?: number }
  | { type: 'face'; uid: number; facing: number }
  /** 普通攻击与技能：cell 为施放点，area 为作用范围，hits 为每个受到攻击的单位的结算（回复/集气技为空） */
  | { type: 'attack'; uid: number; skill: SkillDef; cell: Cell; area: Cell[]; facing: number; hits: { uid: number; result: HitResult }[]; counter: boolean }
  | { type: 'hp'; uid: number; hp: number; mp: number; delta: number; /** 气的变化（回复时弹黄字） */ mpDelta?: number; text?: string; /** 同 move 的 atStep */ atStep?: number }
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
  /** 江湖快打：打倒后掉小药包（单位号 → 回最大体力的几成） */
  actionDrops?: Record<number, number>;
  /** 江湖快打：头目自己的招（单位号 → 招） */
  actionBoss?: Record<number, import('./action/engine.ts').BossMove[]>;
  /** 本关套大头目模板的敌人（ACT 索引）【新】：属性按 ClassDef.tier 'chief' 算，职业、技能、形象不变 */
  chiefs?: number[];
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
  /** 拦截追兵【新】（只身断追兵，src/rules/battle-escape.ts）：敌逃区、放走扣点 */
  escape?: EscapeInput;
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
  disguise?: { units: number[]; flag?: number; seers?: Record<number, number>; moves?: Record<number, number>; /** 掩护【新】（雪夜出沧州：混在柴进的猎队里）：离 uid 这个人 range 步以内（曼哈顿距离）的伪装的人，看得穿伪装的人也不盘查 */ cover?: { uid: number; range: number } };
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
  /** 不用选也一定出战的人（N-add15 的主角；梁山泊前夺路在场的主角，不退场） */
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
export const BOUND_TURNS = 9999;


/** 连环马（Battle.refreshChains，负责人 2026-11-28）：菱形半径、第一匹邻马的加成、每多一匹、封顶（百分比）、倒下时绊住紧挨着的马移动几格 */
/** Battle.occupancy 建的表：格子编号 → 站在那里的人（和他在 units 里的次序） */
export type Occupancy = Map<number, { t: Unit; i: number }[]> & { self?: { t: Unit; i: number } };

export const CHAIN_RADIUS = 4, CHAIN_FIRST = 30, CHAIN_EACH = 5, CHAIN_CAP = 60, CHAIN_TRIP = 3;
/** 连环分担【新】（负责人 2026-11-28）：连环马挨打时，4 格内每匹别的连环马替它挨 10%，最多 5 匹（50%）；分担的马撞不死（至少留 1 点） */
export const CHAIN_SHARE = 10, CHAIN_SHARE_MAX = 5;

/**
 * 一场战斗的全部状态和规则。主文件只放回合流程、移动、出手结算、AI 调度和查询；
 * 按玩法拆出去的方法在 src/rules/battle-*.ts（剧本 script、道具 items、经验 exp、时光倒流 rewind、
 * 潜行 stealth、路障 traps、连环马 chain、攻城 siege、囚车 cart、渡口 ferry、单挑 duel、吃鸡 royale、蹴鞠 cuju），
 * 文件末尾装回 Battle.prototype。新玩法照这个样子另开一个文件，字段仍声明在这里。
 */
export class Battle {
  readonly spectators: ReadonlySet<number>;
  /** 潜行关的哨兵：uid → 警戒半径【新】 */
  readonly watchers: ReadonlyMap<number, number>;
  readonly watchTrust: ReadonlyMap<number, number[]>;
  readonly watchQuestion: ReadonlySet<number>;
  /** 看得穿伪装的人：uid → 警戒半径【新】 */
  readonly seers: ReadonlyMap<number, number>;
  readonly disguiseFlag?: number;
  /** 伪装的掩护（StageInput.disguise.cover）【新】 */
  readonly disguiseCover?: { uid: number; range: number };
  /** 这一关有伪装（单位伪装或看得穿的人）【新】 */
  private readonly hasDisguise: boolean;
  /** 「哨兵:被盘问的人」→ 盘问的回合；盘问过以后两回合内放行 */
  questioned = new Map<string, number>();
  readonly patrols: Map<number, { x: number; y: number }[]>;
  readonly stealth?: { lose: string; flag?: number; walls?: boolean; hide?: [number, number, number, number][] };
  /** 起疑的哨兵（uid → 起疑半径、台词、惊醒就输）【新】 */
  readonly suspects: ReadonlyMap<number, { r: number; say?: string[]; calm?: string[]; wake?: string }>;
  /** 起了疑的哨兵：uid → 他看见动静的那一格（轮到他时走过去查看；学鼠叫消掉）【新】 */
  alerts: Record<number, Cell> = {};
  /** 被学鼠叫哄过去的哨兵：uid → 哪一回合（这一回合里不再起疑，警戒范围里照样发现）【新】 */
  calmed: Record<number, number> = {};
  readonly banquet?: { flag: number; sight: number };
  private readonly drinks: ReadonlyMap<number, { refuse: number; turns?: number; by?: number[]; light?: boolean }>;
  private readonly toasts: ReadonlyMap<number, string[]>;
  /** 劝酒【新】：已经推辞过几次（uid → 次数） */
  refused: Record<number, number> = {};
  /** 被蒙汗药麻翻、还没醒的人（醒来时提示、触发 did wake） */
  drugged = new Set<number>();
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
  royaleArea: Cell[] = [];
  turn = 0;
  phase: Side = 'player';
  turnLimit = 0;
  /** 正在做回合结束的检查（atTurnEnd 的区域）【新】 */
  turnEndCheck = false;
  /** 正在求值的 cond 区块写了 atTurnEnd【新】 */
  condAtTurnEnd = false;
  /** 回合结束才生效的区域已经提示过的「区块:回合」【新】 */
  /** 正在结算的这一步移动走过的格子（区域触发 pass 用）【新】 */
  private passed: { uid: number; path: Cell[] } | null = null;
  areaHinted = new Set<string>();
  /** 正在执行教学提示（did 区块）【新】 */
  teaching = false;
  /** 教学提示里只是说话的事件：不让这次移动锁住撤销【新】 */
  private soft = new WeakSet<BattleEvent>();
  status: 'playing' | 'won' | 'lost' = 'playing';
  objectives: string[] = [];
  readonly goals?: BattleGoal[];
  blocks: PasBlock[];
  fired = new Set<number>();
  /** 剧本放的火（指令 124，只是画面，不挡路、不烧人）【新】 */
  blaze: Cell[] = [];
  /** 潜行结束【新】（智取无为军：骗开大门以后，指令 125）：哨兵不再警戒、发现也不再判负 */
  stealthOver = false;
  /** 掩护的人（disguise.cover）这回合开始时站的格子和这回合走过的每一格【新】：他这回合挪过窝，走过的路周围的人也还算混在队里 */
  coverTrail: { x: number; y: number }[] = [];
  /** 剧本换过的背景曲歌单（指令 134）；null = 用关卡本来的 */
  bgm: string[] | null = null;
  sealed: { x: number; y: number; tile?: number }[] = [];
  /** 剧本临时摆的路障（指令 129，盘陀路）：跟着倒流、读档保存【新】 */
  trapSeals: { x: number; y: number; tile?: number }[] = [];
  /** 已打开的封死格子（y * 宽 + x） */
  unsealed = new Set<number>();
  /** 敌人的兵 / 将（enemyRanks）：发号乱敌（指令 132）只挑兵 */
  readonly ranks = new Map<number, EnemyRank>();
  /** 攻庄【新】 */
  readonly siege?: SiegeInput;
  /** 夺渡口【新】 */
  readonly ferries?: FerryInput;
  /** 拦截追兵【新】 */
  readonly escape?: EscapeInput;
  /** 已放走的敌人扣了几点【新】 */
  escaped = 0;
  ferry?: FerryState;
  /** 门：单位 → 第几座门 */
  readonly doors = new Map<number, number>();
  /** 门卫 */
  readonly gateGuards = new Set<number>();
  /** 开场的站位和 AI（respawn 重新刷出时用） */
  readonly homes = new Map<number, { x: number; y: number; ai: Unit['ai'] }>();
  /** 城楼格子（y * 宽 + x）和射程加成【新】 */
  readonly towerCells: ReadonlySet<number>;
  /** 会水的人（uid）【新】 */
  private readonly waders: ReadonlySet<number>;
  /** 炮位【新】 */
  private readonly cannons: readonly { x: number; y: number; gunner?: number }[];
  readonly towerBonus: number;
  /** 抢囚车【新】：配置和车在路线上的位置 */
  readonly cart: CartInput | undefined;
  cartAt = 0;
  /** 剧本区块是否已经触发过（试打工具用） */
  hasFired(index: number) {
    return this.fired.has(index);
  }
  /** 剧本指令 27 设置的全局标志（EXE 0x411d38，条件 3 读取）：选人期间为 true，选完清掉 */
  scriptFlag = false;
  /** 等待玩家选人（指令 27）；选完为 null */
  pendingPick: PickRequest | null = null;
  /** 剧情选项（指令 120）等玩家选：选好后调用 answer() */
  pendingChoice: ChoiceRequest | null = null;
  /** 因为没被选上而退场的人（不出战，不分全队经验，下一关照常归队） */
  benched = new Set<number>();
  /** 单挑选人（指令 27 的 keep）【新】：本关上过场的人；当前出战的人和他原来站的格子（下一次选人前走回去观战）；这次选上的人要走到哪 */
  fought = new Set<number>();
  duelist: { uid: number; x: number; y: number } | null = null;
  pickTo: { x: number; y: number } | null = null;
  /** 当前回合参数（条件 0：第 N + 1 回合开始时为 N） */
  turnParam = -1;
  /** 扩展包剧本的标志（指令 103 设上，条件 100 / 101 判断有没有）【新】 */
  flags = new Set<number>();
  pendingDeaths: number[] = [];
  /** 提前了的回合增援区块：区块序号 → 新的回合参数（stage-tune 的 rushOnDeath）【新】 */
  turnAt: Record<number, number> = {};
  readonly tune?: StageRules;
  /** 本关累计的全队经验（击倒经验的 35%），胜利后结算 */
  teamExp = 0;
  /** 开场时是敌人的单位（poolLeftoverExp 用） */
  readonly foesAtStart = new Set<number>();
  /** 收手时已经给身边的我方算过击败经验的单位 */
  credited = new Set<number>();
  /** 敌人最后一次被我方哪个人打到（收手时算谁打倒的，指令 121 的 reward）【新】 */
  lastHitBy: Record<number, number> = {};
  /** 过关奖励的银子（胜利时按地图名给，见 gold.ts），关卡结束时记进战役 */
  clearGold = 0;
  private clearGoldOverride?: number;
  tr: (s: string) => string;
  out: BattleEvent[] = [];
  /** 开场时有我方人物（纯过场的 Act 关卡没有，不做全军覆没判定） */
  private hadPlayers: boolean;
  /** 开局站在地面以外的场外占位单位（见构造函数） */
  private readonly offstage = new Set<number>();
  /** ACT 的编组号 → 单位（剧本用 1000 + 编组号指定单位） */
  groups = new Map<number, number>();
  /** 埋伏中的单位（EXE 标志 0x40000，AI 模式 6/9）：剧本点名不会让它们登场 */
  ambushers = new Set<number>();
  /** 时光倒流：最近 REWIND_TURNS 个我方回合开始时的完整状态（JSON，不含随机数状态），旧的在前【新】 */
  history: { turn: number; state: string }[] = [];
  /** 每次记下一份我方回合开始的状态后调用（网页版据此自动存档，刷新后能从这一回合接着打） */
  onRecord?: () => void;
  /** 每个单位出手用过的技能号（按顺序，含普通攻击和反击），扩展包的 used 触发用 */
  used: Record<number, number[]> = {};
  /** 刚做过、还没判过 did 触发的操作（教学关，§15.26）；判完就清空，不进存档 */
  didQueue: { uid: number; action: DidAction; item?: number }[] = [];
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
    this.disguiseCover = input.disguise?.cover;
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
    this.escape = input.escape;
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
      const cls0 = this.data.classes[a.type];
      if (!cls0) continue;
      const chief = !!input.chiefs?.includes(a.index);
      const cls = chief ? chiefClass(cls0) : cls0;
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
        ...(chief ? { chief: true } : {}),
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
  /**
   * 连招（AI 模式 22 combo）下一招【新】（负责人 2026-12-01，景阳冈老虎一扑、一掀、一剪）：aiPrefer 按顺序列的技能里，
   * 第一个本关还没用过的技能号；全用过了（或没列）返回 undefined。
   */
  nextCombo(u: Unit): number | undefined {
    const used = this.used[u.uid] ?? [];
    return this.aiPrefer[u.classId]?.find((id) => !used.includes(id));
  }
  /** 列在 aiPrefer 里的技能（连招的招式） */
  comboSkill(u: Unit, id: number): boolean {
    return !!this.aiPrefer[u.classId]?.includes(id);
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
  /**
   * 单挑（AI 模式 21）的对手【新】（负责人 2026-12-01）：写了 target 就是 target（在场才算）；
   * 没写（0）就看对面：能打的（没观战的）只剩一个人就是他，否则没有对手（这一下按默认行动）。
   */
  duelFoe(d: Unit): Unit | undefined {
    if (d.ai.mode !== 21 && d.ai.mode !== 22) return undefined;
    if (d.ai.target) return this.unitByChar(d.ai.target);
    const foes = this.foesOf(d);
    return foes.length === 1 ? foes[0] : undefined;
  }
  /** 正在单挑的人 → 和他单挑的人（一个人可以被几个人同时找上） */
  duelPairs(): Map<Unit, Set<Unit>> {
    const m = new Map<Unit, Set<Unit>>();
    const add = (a: Unit, b: Unit) => (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b);
    for (const d of this.active()) {
      const f = this.duelFoe(d);
      if (f && f !== d) { add(d, f); add(f, d); }
    }
    return m;
  }
  /** AI 眼里的敌人：去掉被绑住的，和正在跟别人单挑的（不插手别人的单挑） */
  aiFoesOf(u: Unit) {
    const duels = this.duelPairs();
    return this.foesOf(u).filter((t) => !this.isBound(t) && (duels.get(t)?.has(u) ?? true));
  }
  /** 剧情临时出镜（show）的人占的格子：只是画面，不算在场，但几个人别叫到同一格 */
  shown = new Map<number, Cell>();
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
          (!!this.escape && u.side === 'enemy' && t.side === 'enemy') ||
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

  // ───────────── 抢囚车【新】（法场劫人，负责人 2026-11-28） ─────────────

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

  /**
   * 作用范围固定的技能【新】（负责人 2026-12-07）：射程里点哪一格作用范围都一样（如八面威风、迴旋技），
   * 返回这个范围，否则 null。这种技能点自己、射程里或作用范围里任何一格都能施放（见 castCellFor）。
   * 援气、助阵按选的人定作用对象，蹴鞠按球定，不算。
   */
  fixedSkillArea(u: Unit, skill: SkillDef): Cell[] | null {
    if ((this.cuju && !isSupportSkill(skill)) || isAllyChargeSkill(skill) || skill.buffAlly) return null;
    const cells = this.skillCells(u, skill);
    if (!cells.length) return null;
    const w = this.board.width;
    const key = (a: Cell[]) => [...new Set(a.map((c) => c.y * w + c.x))].sort((p, q) => p - q).join(',');
    const area = this.skillArea(u, skill, cells[0]);
    const k = key(area);
    for (let i = 1; i < cells.length; i++) if (key(this.skillArea(u, skill, cells[i])) !== k) return null;
    return area;
  }
  /**
   * 点格子 c 时的施放点：c 本身能施放就用 c；作用范围固定的技能点自己、射程里或作用范围里任一格，
   * 按第一个能施放的格子放（作用范围一样）。不能施放返回 null。
   */
  castCellFor(u: Unit, skill: SkillDef, c: Cell): Cell | null {
    const targets = this.skillTargets(u, skill);
    const same = (a: Cell) => a.x === c.x && a.y === c.y;
    const hit = targets.find(same);
    if (hit) return hit;
    if (!targets.length) return null;
    const area = this.fixedSkillArea(u, skill);
    if (!area || !(same(u) || area.some(same) || this.skillCells(u, skill).some(same))) return null;
    return targets.find((t) => t.x === u.x && t.y === u.y) ?? targets[0];
  }
  /** 悬停 / 点格子 c 时显示哪个施放点的作用范围（射程里的格子是它自己；固定范围技能的作用范围格也算），不在射程里返回 null */
  previewCellFor(u: Unit, skill: SkillDef, c: Cell): Cell | null {
    const cells = this.skillCells(u, skill);
    const same = (a: Cell) => a.x === c.x && a.y === c.y;
    const hit = cells.find(same);
    if (hit) return hit;
    const area = this.fixedSkillArea(u, skill);
    if (!area || !(same(u) || area.some(same))) return null;
    return cells.find((t) => t.x === u.x && t.y === u.y) ?? cells[0];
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
    // 拦截追兵的敌逃区【新】
    const ez = this.escape;
    if (ez) out.push({ kind: 'danger', x1: ez.x1, y1: ez.y1, x2: ez.x2, y2: ez.y2, chars: [], label: ez.label ?? '敌逃' });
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
      if (u.side === 'enemy' || !u.alive || !u.present || picked.includes(u.uid) || p.required.includes(u.uid)) continue;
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

  // ───────────── 夺渡口【新】（白龙庙，src/rules/ferry.ts） ─────────────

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
      // 拦截追兵【新】：敌方回合结束，站在敌逃区里的敌人跑掉、扣点
      if (this.escape && side === 'enemy') {
        this.escapeTick();
        if (this.status !== 'playing') return this.flush();
      }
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

  startTurn(t: number) {
    this.turn = t;
    if (this.disguiseCover) {
      const c = this.unit(this.disguiseCover.uid);
      this.coverTrail = c ? [{ x: c.x, y: c.y }] : [];
    }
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
  actsLater(u: Unit) {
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

  flush() {
    const o = this.out;
    this.out = [];
    return o;
  }
  /** 正在执行剧本区块（>0）：这时发出的事件标上 script，画面双击快进时照常播放（负责人 2026-11-23：快进不跳剧情动画）【新】 */
  scriptDepth = 0;
  emit(e: BattleEvent) {
    if (this.scriptDepth > 0) Object.defineProperty(e, 'script', { value: true, enumerable: false });
    if (this.teaching && SOFT_EVENTS.has(e.type)) this.soft.add(e);
    if (e.type === 'move' && this.disguiseCover && e.uid === this.disguiseCover.uid) this.coverTrail.push(...e.path.map((p) => ({ x: p.x, y: p.y })));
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
  lockUndo() {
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

  endAction(u: Unit) {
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

  // ───────────── 结算 ─────────────

  walk(u: Unit, path: Cell[], script = false) {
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
  cast(u: Unit, skill: SkillDef, cell: Cell, counter: boolean) {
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
        if (skill.restoreMp) {
          // 神机助气（负责人 2026-11-30）：所选的人当场回最大气力 1/restoreMp
          const mp0 = t.mp;
          t.mp = Math.min(t.stats.maxMp, t.mp + Math.floor(t.stats.maxMp / skill.restoreMp));
          this.emit({ type: 'hp', uid: t.uid, hp: t.hp, mp: t.mp, delta: 0, mpDelta: t.mp - mp0, text: name });
        }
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
        if (skill.healBuffs?.length) this.addBuffs(t, skill.healBuffs, name);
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

  /** 按来源累计本关我方获得的经验（tools/sim-exp.ts 统计用；全队经验按入池时计） */
  expBySource: Partial<Record<ExpSource, { n: number; total: number }>> = {};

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

  afterAction() {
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
  areaHit(t: Extract<PasTrigger, { kind: 'area' }>): Unit | undefined {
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

  finish(result: 'won' | 'lost', text: string) {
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

  /** 试打工具：我方好汉倒下后接着打到只剩一人（看整局多长） */
  royaleWatch = false;

  // ───────────── 蹴鞠【新】（docs/game-design.md §15.25，负责人 2026-11-20） ─────────────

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

// 按玩法拆出去的方法（src/rules/battle-*.ts）装回 Battle 上
type Mixins = typeof siegeMethods & typeof cartMethods & typeof ferryMethods & typeof escapeMethods & typeof duelMethods & typeof stealthMethods & typeof chainMethods & typeof scriptMethods & typeof trapsMethods & typeof royaleMethods & typeof cujuMethods & typeof itemsMethods & typeof expMethods & typeof rewindMethods;
export interface Battle extends Mixins {}
Object.assign(Battle.prototype, siegeMethods, cartMethods, ferryMethods, escapeMethods, duelMethods, stealthMethods, chainMethods, scriptMethods, trapsMethods, royaleMethods, cujuMethods, itemsMethods, expMethods, rewindMethods);
