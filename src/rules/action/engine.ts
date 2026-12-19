// 江湖快打（§15.44）：格子步进的动作战斗。玩家每做一件事（走一格、出一招、回气、吃药），全场同时推进一拍；
// 玩家不操作，引擎不推进。纯规则，不依赖 Phaser；同一个种子、同一串指令结果一样。
import type { Board, Cell } from '../board.ts';
import { Battle, type StageInput } from '../battle.ts';
import type { GameData, SkillDef } from '../data.ts';
import { rollAttack } from '../combat.ts';
import { GRUNT_CLASSES } from '../growth.ts';
import { Rng } from '../rng.ts';
import { areaCells, castRange, isChargeSkill, isHealSkill, learnedSkills } from '../skills.ts';
import { DIRS, attackSkill, dist, type Unit } from '../unit.ts';

/** 关卡 `action` 字段（都有默认值） */
export interface ActionRules {
  /** 双方最大体力倍数（一拍就能出一招，比回合制打得快） */
  hpScale: number;
  /** 回气一拍回最大气力的几成 */
  qiRestore: number;
  /** 带红格预警的招从起手到落下几拍（起手那一拍算第 1 拍） */
  warnBeats: number;
  /** 敌人普攻、不预警的招占几拍（出手那一拍算第 1 拍） */
  enemyAttackBeats: number;
  /** 敌人打人的伤害倍数（敌人人多、一起动，比回合制挨打的次数多得多） */
  enemyDamage: number;
  /** 敌人发现玩家的距离（步） */
  aggro: number;
  /** 敌人同一招再用要隔几拍 */
  enemyCooldown: number;
  /** 随身的药：几个、一个回最大体力的几成 */
  potions: number;
  potionHeal: number;
  /** 玩家技能键最多几个 */
  skillSlots: number;
  /** 好汉每拍自己慢慢回的体力、气（最大值的比例；负责人 2026-12-17「气血会慢慢回」，敌人不回） */
  hpRegen: number;
  mpRegen: number;
  /**
   * 好汉每招的节奏（负责人 2026-12-17：不要所有技能都两拍，每位好汉不同）。键是招式名去掉 LVn；
   * 写了就整条替换默认值（{} = 一拍打完）。没写的按范围给默认值，见 moveTiming()。
   */
  moveTiming: Record<string, MoveTiming>;
  /**
   * 指定某位好汉用哪几招（键是职业号，也认好汉名；值是招式名去掉 LVn，按顺序放到技能键）；没写的好汉用最后学会的几招。
   * 负责人 2026-12-17：林冲要有范围和回旋技（他学会了風雪交加，但默认挑不到）。
   */
  heroMoves: Record<string, string[]>;
  /** 好汉技能耗气倍数（负责人 2026-12-17：气用少一些，改靠冷却） */
  mpScale: number;
  /** 场地机关（负责人 2026-12-18）：酒缸、挡箭木栅、草垛 */
  props: ActionPropDef[];
  /** 多关闯荡（负责人 2026-12-18）的强化：好汉伤害倍数、最大体力倍数、技能冷却少几拍、药包回复倍数 */
  heroDamage: number;
  heroHp: number;
  cdCut: number;
  dropHeal: number;
  /** 多关闯荡带过来的体力（开场体力 = 最大体力 × 这个比例） */
  startHp: number;
  /** 敌人最大体力再乘的倍数：小兵（GRUNT_CLASSES）和其余敌人（都头、头目……）（负责人 2026-12-19：小喽啰两三下打死，人多些） */
  gruntHp: number;
  leaderHp: number;
}

/** 一招的节奏：前摇几拍（站着不动、地上亮金格，落下时打格子里的人）、后摇几拍、打中的人晕几拍 */
export interface MoveTiming {
  windup?: number;
  recovery?: number;
  stun?: number;
  /** 冷却：用完要隔几拍才能再用（没写按原版气数算，见 moveTiming()） */
  cd?: number;
  /** 击退几格：打中的人往远离出手者的方向推开（撞到墙、人就停），正在起手的招被打断 */
  knock?: number;
  /** 拉过来几格：打中的人往出手者这边拽（拽到身边为止），这一拍站不稳（负责人 2026-12-18 加扈三娘的红锦套索） */
  pull?: number;
  /** 分几波打：范围按离出手者的远近切成几块，从前往后每拍落一块（负责人 2026-12-17：连珠飞星分 4 块） */
  waves?: number;
  /** 从自己脚下一圈圈往外扩：每拍外扩一格，扩到的人挨打（扩过的圈里每人只挨一次；负责人 2026-12-18：回风返火破阵） */
  spread?: boolean;
  /**
   * 往前冲几格（负责人 2026-12-19，扈三娘 飞马踏阵）：沿面向冲出去，落在第 dash 格；那格有人就再往前一格，以此类推；
   * 撞到地形挡格就停在挡格前最后一个空格。冲过的格子上的对手都挨打（打的是冲过的路，不看技能自己的范围）
   */
  dash?: number;
}

/** 按离 from 的步数切成一圈一圈（近的在前） */
export function splitRings(from: Cell, area: Cell[]): Cell[][] {
  const d = (c: Cell) => Math.abs(c.x - from.x) + Math.abs(c.y - from.y);
  return [...new Set(area.map(d))].sort((a, b) => a - b).map((r) => area.filter((c) => d(c) === r));
}

/** 把范围按沿朝向的远近切成 n 块（同一排不拆开），近的在前 */
export function splitWaves(from: Cell, facing: number, area: Cell[], n: number): Cell[][] {
  const d = DIRS[facing];
  const depth = (c: Cell) => (c.x - from.x) * d.x + (c.y - from.y) * d.y;
  const rows = [...new Set(area.map(depth))].sort((a, b) => a - b);
  const k = Math.max(1, Math.min(n, rows.length));
  const out: Cell[][] = [];
  for (let i = 0; i < k; i++) {
    const pick = new Set(rows.slice(Math.floor((i * rows.length) / k), Math.floor(((i + 1) * rows.length) / k)));
    out.push(area.filter((c) => pick.has(depth(c))));
  }
  return out;
}

/**
 * 头目自己的招（负责人 2026-12-18「头目战」）：都先亮红格、下一拍落下。
 * charge = 冲撞：沿面向冲 range 格，撞上第一个对手就打并击退，撞墙或撞上同伙就停；往旁边让开躲得掉。
 * stomp = 跺脚：身边 range 步内一圈全打，可带晕。
 */
export interface BossMove {
  kind: 'charge' | 'stomp';
  name: string;
  range: number;
  /** 加在攻击力上的威力（同招式的 power） */
  power: number;
  /** 用完隔几拍才能再用 */
  cd: number;
  stun?: number;
  knock?: number;
}

/**
 * 场地机关（负责人 2026-12-18「可以推倒的酒缸、着火的草地、挡箭的墙」）：
 * jar 酒缸：挡路挡箭；被任何招打到（范围里有它）就碎，砸到身边一圈出手者的对手，点着身边的草垛。
 * wall 木栅：挡路挡箭，打不坏。
 * grass 草垛：不挡路；被技能（普攻不算）打到、或挨着着火的草垛 / 碎掉的酒缸就着火，烧 burnBeats 拍，
 * 每拍末站在上面的人掉最大体力的 burnDamage，火往相邻草垛蔓延；烧完成灰，不再着。
 */
export interface ActionPropDef {
  kind: 'jar' | 'wall' | 'grass';
  x: number;
  y: number;
}
export interface ActionProp extends ActionPropDef {
  id: number;
  /** 草垛：烧到第几拍（含）；0 = 没着；-1 = 烧完了 */
  fire: number;
  broken: boolean;
}
export const PROP_RULES = { burnBeats: 4, burnDamage: 0.06, jarPower: 25 };

/** 挡路时最多比直走多绕几步（负责人 2026-12-17：有限度的绕远） */
export const DETOUR_STEPS = 3;

export const DEFAULT_ACTION_RULES: ActionRules = {
  hpScale: 3,
  qiRestore: 0.15,
  warnBeats: 2,
  enemyAttackBeats: 3,
  enemyDamage: 0.6,
  aggro: 6,
  enemyCooldown: 6,
  potions: 5,
  potionHeal: 0.35,
  skillSlots: 4,
  hpRegen: 0.0015,
  mpRegen: 0.005,
  moveTiming: {},
  heroMoves: {},
  mpScale: 0.5,
  props: [],
  heroDamage: 1,
  heroHp: 1,
  cdCut: 0,
  dropHeal: 1,
  startHp: 1,
  gruntHp: 1,
  leaderHp: 1,
};

/** 没写冷却的招：按原版气数，每 12 气一拍，3–10 拍 */
const defaultCd = (mpCost: number) => Math.max(3, Math.min(10, Math.round(mpCost / 12)));

/** 招式名去掉档次（横江断浪LV2 → 横江断浪） */
export const moveKey = (name: string) => name.replace(/\s*LV\d+$/i, '');

/** 玩家这一拍的指令。move 的 dir 是格子方向（DIRS 的下标：0 = −y，1 = −x，2 = +y，3 = +x） */
export type ActionCommand =
  | { kind: 'move'; dir: number }
  | { kind: 'skill'; slot: number } // 0 = 普攻，1… = 技能键
  | { kind: 'charge' }
  | { kind: 'potion' }
  | { kind: 'wait' };

export type ActionEvent =
  | { type: 'move'; uid: number; from: Cell; to: Cell; facing: number }
  | { type: 'face'; uid: number; facing: number }
  /** 出手（玩家、不预警的敌招在这一拍立刻结算；预警的招在落下那一拍发） beats = 这一招占几拍，画面按它放慢 / 加快出手动作 */
  | { type: 'cast'; uid: number; skill: SkillDef; facing: number; at: Cell; area: Cell[]; beats: number; wave?: Cell }
  /** 敌人起手（红格），landAt = 第几拍落下 */
  | { type: 'warn'; uid: number; skill: SkillDef; facing: number; at: Cell; area: Cell[]; landAt: number }
  /** stun = 打中后晕几拍（0 = 不晕） */
  | { type: 'hit'; uid: number; by: number; damage: number; crit: boolean; hp: number; stun: number }
  | { type: 'restore'; uid: number; hp: number; mp: number; gainHp: number; gainMp: number }
  /** 被击退：从 from 滑到 to（不是走路） */
  | { type: 'knock'; uid: number; from: Cell; to: Cell; /** 推的方向（每格挪多少，可以斜着） */ d: Cell }
  /** 头目冲撞：从 from 冲到 to */
  | { type: 'dash'; uid: number; from: Cell; to: Cell }
  | { type: 'die'; uid: number }
  /** 机关变了：酒缸碎了、草垛着火 / 烧完 */
  | { type: 'prop'; id: number; state: 'break' | 'burn' | 'ash' }
  /** 打倒的敌人掉了个小药包（地上，heal = 回最大体力的几成） */
  | { type: 'drop'; id: number; at: Cell; heal: number; from: number }
  /** 好汉踩上药包，自动回血 */
  | { type: 'pickup'; id: number; uid: number; gain: number; hp: number }
  | { type: 'end'; result: 'won' | 'lost' };

interface Windup {
  skill: SkillDef;
  facing: number;
  at: Cell;
  area: Cell[];
  landAt: number;
  /** 起手时玩家站在红格里（落下时没打中就算躲开） */
  threat: boolean;
  /** 落下时打中的人晕几拍 */
  stun: number;
  knock: number;
  /** 后面还没落的几波（每拍落一块） */
  rest?: Cell[][];
  /** 箭：area 是整条线（画红格用），落下时射中线上第一个对手 */
  line?: Cell[];
  /** 分波的招：出手时站的格子（后面几波从这里往外推，人已经走开了也一样） */
  origin?: Cell;
  /** 头目冲撞：落下时沿 area 这条线冲过去，撞上第一个对手 */
  dash?: boolean;
  /** 往外扩的招：已经扩过的格子和挨过的人（扩过的圈里还站着没挨的人也打，挨过的不再打） */
  swept?: Cell[];
  hitUids?: number[];
}

interface ActorState {
  /** 还要再锁几拍（出手的后续拍；不能行动） */
  busy: number;
  windup: Windup | null;
  /** 敌人：招式号 → 第几拍以后才能再用 */
  ready: Map<number, number>;
  awake: boolean;
  /** 晕到第几拍（含）：这几拍不出手、不走 */
  stunUntil: number;
}

export interface ActionInput {
  board: Board;
  units: Unit[];
  data: GameData;
  seed?: number;
  rules?: Partial<ActionRules>;
  /** 打倒后掉小药包的人：单位号 → 回最大体力的几成（关卡单位的 drop 字段） */
  drops?: Record<number, number>;
  /** 头目的招：单位号 → 招（关卡单位的 bossMoves 字段） */
  boss?: Record<number, BossMove[]>;
}

/** 地上的小药包 */
export interface ActionItem {
  id: number;
  x: number;
  y: number;
  heal: number;
}

/** 能拿来打人的招（不含集气、回复、增益、剧情用的特殊招） */
export function isStrikeSkill(s: SkillDef): boolean {
  return !isChargeSkill(s) && !isHealSkill(s) && s.power > 0 && !s.buffAlly && !s.drug && !s.calm && !s.cannon && !s.covert;
}

/** 玩家的技能键：已学会的攻击招里最近学会的几招，按学会的先后排 */
export function playerSkills(u: Unit, data: GameData, slots: number): SkillDef[] {
  const all = learnedSkills(u, data).filter(isStrikeSkill);
  return all
    .sort((a, b) => b.learnLevel - a.learnLevel)
    .slice(0, slots)
    .sort((a, b) => a.learnLevel - b.learnLevel);
}

export class ActionBattle {
  readonly board: Board;
  readonly units: Unit[];
  readonly data: GameData;
  readonly rules: ActionRules;
  readonly rng: Rng;
  readonly player: Unit;
  /** 玩家的招：0 = 普攻，后面是技能键 */
  readonly moves: SkillDef[];
  potions: number;
  beatNo = 0;
  status: 'playing' | 'won' | 'lost' = 'playing';
  private st = new Map<number, ActorState>();
  /** 统计：受伤次数、躲开的红格 */
  stats = { hurt: 0, dodged: 0, kills: 0, pickups: 0 };
  /** 地上的小药包 */
  items: ActionItem[] = [];
  /** 已经放出去、还在往前推的后几波（出手的人不用站着等） */
  private volleys: { uid: number; w: Windup }[] = [];
  private nextItem = 1;
  private dropOf = new Map<number, number>();
  private bossOf = new Map<number, BossMove[]>();
  /** 场地机关 */
  props: ActionProp[] = [];
  private regenHp = 0;
  /** 技能键 → 第几拍起能再用 */
  private cdUntil = new Map<number, number>();
  private regenMp = 0;

  /** 从扩展包关卡（compileStage）开打：单位的属性、装备照回合制战斗算（借 Battle 的构造） */
  static fromStage(input: StageInput, rules?: Partial<ActionRules>): ActionBattle {
    const b = new Battle(input);
    return new ActionBattle({ board: b.board, units: b.units, data: b.data, seed: input.seed, rules, drops: input.actionDrops, boss: input.actionBoss });
  }

  constructor(input: ActionInput) {
    this.board = input.board;
    this.data = input.data;
    this.rules = { ...DEFAULT_ACTION_RULES, ...(input.rules ?? {}) };
    for (const [uid, heal] of Object.entries(input.drops ?? {})) this.dropOf.set(Number(uid), heal);
    for (const [uid, ms] of Object.entries(input.boss ?? {})) this.bossOf.set(Number(uid), ms);
    this.rng = new Rng(input.seed ?? Date.now());
    this.units = input.units.filter((u) => u.present && u.alive && (u.side === 'player' || u.side === 'enemy'));
    const p = this.units.find((u) => u.side === 'player');
    if (!p) throw new Error('江湖快打关卡没有我方好汉');
    this.player = p;
    this.rules.props.forEach((d, i) => {
      if (!this.board.passable(d.x, d.y) || this.units.some((u) => u.x === d.x && u.y === d.y)) return;
      this.props.push({ ...d, id: i + 1, fire: 0, broken: false });
      // 酒缸、木栅挡路：当成地形挡格（酒缸碎了再放开）
      if (d.kind !== 'grass') this.board.blocked[d.y * this.board.width + d.x] = 1;
    });
    for (const u of this.units) {
      const foe = u.side === 'enemy' ? (GRUNT_CLASSES.has(u.classId) ? this.rules.gruntHp : this.rules.leaderHp) : 1;
      u.stats.maxHp = Math.max(1, Math.round(u.stats.maxHp * this.rules.hpScale * (u === p ? this.rules.heroHp : foe)));
      u.hp = u === p ? Math.max(1, Math.round(u.stats.maxHp * Math.min(1, this.rules.startHp))) : u.stats.maxHp;
      u.mp = u.stats.maxMp;
      this.st.set(u.uid, { busy: 0, windup: null, ready: new Map(), awake: false, stunUntil: 0 });
    }
    // 键用职业号（网页版里单位名可能是简体，对不上），也认好汉名
    const pick = this.rules.heroMoves[String(p.classId)] ?? this.rules.heroMoves[p.name];
    const learned = learnedSkills(p, this.data).filter(isStrikeSkill);
    // 指定的招还没到学会的等级也能用（负责人 2026-12-19：杨志 20 级带 27 级才学会的青面飞刃），取最低一级
    const unlearned = (k: string) => (this.data.classes[p.classId]?.skills ?? []).slice(1).filter((s) => !s.hidden && moveKey(s.name) === k && isStrikeSkill(s)).sort((a, b) => a.learnLevel - b.learnLevel)[0];
    const chosen = pick
      ? pick.map((k) => learned.filter((s) => moveKey(s.name) === k).sort((a, b) => b.learnLevel - a.learnLevel)[0] ?? unlearned(k)).filter((s): s is SkillDef => !!s)
      : playerSkills(p, this.data, this.rules.skillSlots);
    this.moves = [attackSkill(p, this.data), ...chosen.slice(0, this.rules.skillSlots)];
    this.potions = this.rules.potions;
  }

  get enemies() {
    return this.units.filter((u) => u.side === 'enemy' && u.alive);
  }
  unit(uid: number) {
    return this.units.find((u) => u.uid === uid);
  }
  /** 玩家还在出手的后续拍里（画面自动推进，不收指令） */
  get playerBusy() {
    const ps = this.st.get(this.player.uid)!;
    return ps.busy > 0 || ps.stunUntil > this.beatNo;
  }
  /** 正在起手的敌招（画红格用） */
  windups(): { uid: number; w: Windup }[] {
    return this.units.flatMap((u) => {
      const w = this.st.get(u.uid)?.windup;
      return u.alive && w ? [{ uid: u.uid, w }] : [];
    }).concat(this.volleys);
  }
  /** 这个人这一拍还晕着 */
  stunned(uid: number): boolean {
    return (this.st.get(uid)?.stunUntil ?? 0) > this.beatNo;
  }

  /**
   * 玩家一招的节奏：关卡写了就照写的；没写的按范围——普攻、单体、原地回旋一拍打完；
   * 要选落点的范围招后摇一拍；要选落点的招一律不蓄力（写了蓄力也折成收招），只有以自己为中心的招能蓄力。
   */
  moveTiming(slot: number): Omit<Required<MoveTiming>, 'pull' | 'dash'> & { dash: number } {
    const s0 = this.moves[slot];
    const t0 = this.baseTiming(slot);
    const set = slot === 0 ? undefined : this.rules.moveTiming[moveKey(s0.name)];
    return { ...t0, knock: set?.knock ?? (set?.pull ? -set.pull : 0), waves: Math.max(1, set?.waves ?? 1), spread: !!set?.spread, dash: set?.dash ?? 0, cd: slot === 0 ? 0 : (this.rules.moveTiming[moveKey(s0.name)]?.cd ?? defaultCd(s0.mpCost)) };
  }

  /** 这一招要多少气（原版气数 × mpScale，普攻不要气） */
  mpCost(slot: number): number {
    const s = this.moves[slot];
    return slot === 0 ? 0 : Math.ceil(s.mpCost * this.rules.mpScale);
  }

  /** 技能键还要冷却几拍（0 = 能用） */
  cooldown(slot: number): number {
    return Math.max(0, (this.cdUntil.get(slot) ?? 0) - this.beatNo);
  }

  private baseTiming(slot: number): Omit<Required<MoveTiming>, 'cd' | 'knock' | 'waves' | 'spread' | 'pull' | 'dash'> {
    const s = this.moves[slot];
    const set = this.rules.moveTiming[moveKey(s.name)];
    const t: MoveTiming = set ?? (() => {
      if (slot === 0) return {};
      const [, hi] = castRange(this.player, s, this.data);
      const n = areaCells(this.board, this.player, s, { x: this.player.x, y: this.player.y }, this.player.facing).length;
      if (n <= 1 || hi <= 0) return {};
      return { recovery: 1 };
    })();
    // 要选落点的招（射程 ≥ 1）不蓄力：蓄一拍敌人就走开了，改成同样拍数的收招（负责人 2026-12-18）。
    // 只有以自己为中心的招（射程 0）还能先亮金格蓄力
    if (slot > 0 && (t.windup ?? 0) > 0 && castRange(this.player, s, this.data)[1] >= 1) {
      return { windup: 0, recovery: (t.recovery ?? 0) + (t.windup ?? 0), stun: t.stun ?? 0 };
    }
    return { windup: t.windup ?? 0, recovery: t.recovery ?? 0, stun: t.stun ?? 0 };
  }

  /** 技能键能不能按（气够不够） */
  canUse(slot: number): boolean {
    const s = this.moves[slot];
    return !!s && this.player.mp >= this.mpCost(slot) && this.cooldown(slot) === 0;
  }

  private occupied(x: number, y: number, except?: Unit) {
    return this.units.some((u) => u.alive && u !== except && u.x === x && u.y === y);
  }

  /** 朝 facing 放招：施放点在面向的那条线上挑打得到对手最多的一格（一样多取近的；打不到人就取最近的一格） */
  aim(u: Unit, s: SkillDef, facing: number): { at: Cell; area: Cell[]; foes: Unit[]; line?: Cell[] } {
    const [lo, hi] = castRange(u, s, this.data);
    const d = DIRS[facing];
    if (this.isArrow(u, s)) {
      // 箭：沿面向飞，射中这条线上第一个对手（负责人 2026-12-18：不是只打一个点，前后挪躲不开，往旁边让才躲得开）
      const line = this.arrowLine(u, facing, lo, hi);
      if (!line.length) return { at: { x: u.x, y: u.y }, area: [], foes: [], line };
      const at = this.firstFoe(u, line) ?? line[line.length - 1];
      const area = areaCells(this.board, u, s, at, facing);
      return { at, area, foes: this.foesIn(u, area), line };
    }
    const ks: number[] = [];
    if (hi <= 0) ks.push(0);
    else for (let k = Math.max(1, lo); k <= hi; k++) ks.push(k);
    let best: { at: Cell; area: Cell[]; foes: Unit[] } | null = null;
    for (const k of ks) {
      const at = { x: u.x + d.x * k, y: u.y + d.y * k };
      if (!this.board.inBounds(at.x, at.y)) break;
      const area = areaCells(this.board, u, s, at, facing);
      const foes = this.foesIn(u, area);
      if (!best || foes.length > best.foes.length) best = { at, area, foes };
    }
    return best ?? { at: { x: u.x, y: u.y }, area: [], foes: [] };
  }

  /** 弓箭类的招：会射箭的人（普攻射程 ≥ 2）射程 ≥ 2、不穿透、打的范围不大（≤ 5 格）的招 */
  isArrow(u: Unit, s: SkillDef): boolean {
    if (s.pierce || castRange(u, s, this.data)[1] < 2) return false;
    if (castRange(u, attackSkill(u, this.data), this.data)[1] < 2) return false;
    return areaCells(this.board, u, s, { x: u.x, y: u.y }, u.facing).length <= 5;
  }

  /** 箭飞过的格子：面向一条线，射程从近到远（出了地图就停） */
  private arrowLine(u: Unit, facing: number, lo: number, hi: number): Cell[] {
    const d = DIRS[facing];
    const out: Cell[] = [];
    for (let k = Math.max(1, lo); k <= hi; k++) {
      const c = { x: u.x + d.x * k, y: u.y + d.y * k };
      if (!this.board.inBounds(c.x, c.y)) break;
      // 酒缸、木栅挡箭：射到酒缸就停在那（会射碎它），木栅前面就停
      const solid = this.solidAt(c.x, c.y);
      if (solid?.kind === 'wall') break;
      out.push(c);
      if (solid) break;
    }
    return out;
  }

  /** 这一格立着的酒缸 / 木栅 */
  private solidAt(x: number, y: number): ActionProp | undefined {
    return this.props.find((o) => o.kind !== 'grass' && !o.broken && o.x === x && o.y === y);
  }

  /** 招打到的机关：酒缸碎、草垛着火（普攻点不着草） */
  private hitProps(u: Unit, s: SkillDef, area: Cell[], ev: ActionEvent[]) {
    if (!this.props.length) return;
    const set = new Set(area.map((c) => `${c.x},${c.y}`));
    const basic = s === attackSkill(u, this.data);
    for (const o of this.props) {
      if (!set.has(`${o.x},${o.y}`)) continue;
      if (o.kind === 'jar' && !o.broken) this.breakJar(u, o, ev);
      else if (o.kind === 'grass' && !basic) this.ignite(o, ev);
    }
  }

  /** 酒缸碎了：砸身边一圈出手者的对手，点着身边的草垛 */
  private breakJar(u: Unit, o: ActionProp, ev: ActionEvent[]) {
    o.broken = true;
    this.board.blocked[o.y * this.board.width + o.x] = 0;
    ev.push({ type: 'prop', id: o.id, state: 'break' });
    const ring: Cell[] = [];
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) ring.push({ x: o.x + dx, y: o.y + dy });
    const splash: SkillDef = { ...attackSkill(u, this.data), name: '酒缸', power: PROP_RULES.jarPower };
    this.strike(u, splash, ring, ev);
    for (const g of this.props) if (g.kind === 'grass' && Math.abs(g.x - o.x) + Math.abs(g.y - o.y) <= 1) this.ignite(g, ev);
  }

  private ignite(o: ActionProp, ev: ActionEvent[]) {
    if (o.fire !== 0) return;
    o.fire = this.beatNo + PROP_RULES.burnBeats;
    ev.push({ type: 'prop', id: o.id, state: 'burn' });
  }

  /** 拍末：火烧站在上面的人、往相邻草垛蔓延、烧完成灰 */
  private burnTick(ev: ActionEvent[]) {
    const burning = this.props.filter((o) => o.kind === 'grass' && o.fire > 0);
    if (!burning.length) return;
    for (const o of burning) {
      for (const t of this.units) {
        if (!t.alive || t.x !== o.x || t.y !== o.y) continue;
        const damage = Math.max(1, Math.round(t.stats.maxHp * PROP_RULES.burnDamage));
        t.hp = Math.max(0, t.hp - damage);
        ev.push({ type: 'hit', uid: t.uid, by: -1, damage, crit: false, hp: t.hp, stun: 0 });
        if (t === this.player) this.stats.hurt++;
        if (t.hp <= 0) {
          t.alive = false;
          t.present = false;
          this.st.get(t.uid)!.windup = null;
          ev.push({ type: 'die', uid: t.uid });
          if (t.side === 'enemy') this.stats.kills++;
          this.dropItem(t, ev);
        }
      }
    }
    // 蔓延：这一拍已经在烧的点着相邻的（新点着的下一拍才再蔓延）
    for (const o of burning)
      for (const g of this.props) if (g.kind === 'grass' && g.fire === 0 && Math.abs(g.x - o.x) + Math.abs(g.y - o.y) === 1) this.ignite(g, ev);
    for (const o of burning)
      if (o.fire <= this.beatNo) {
        o.fire = -1;
        ev.push({ type: 'prop', id: o.id, state: 'ash' });
      }
  }

  /** 线上第一个对手站的格子（自己人不挡箭） */
  private firstFoe(u: Unit, line: Cell[]): Cell | undefined {
    return line.find((c) => this.units.some((t) => t.alive && t.side !== u.side && t.x === c.x && t.y === c.y));
  }

  private foesIn(u: Unit, area: Cell[]) {
    const set = new Set(area.map((c) => `${c.x},${c.y}`));
    return this.units.filter((t) => t.alive && t.side !== u.side && set.has(`${t.x},${t.y}`));
  }

  /** 打一招：按现在的位置结算作用格里的对手 */
  private strike(u: Unit, s: SkillDef, area: Cell[], ev: ActionEvent[], stun = 0, knock = 0, skip: number[] = []): Unit[] {
    const hit = this.foesIn(u, area).filter((t) => !skip.includes(t.uid));
    this.hitProps(u, s, area, ev);
    for (const t of hit) {
      const r = rollAttack(u, t, s, this.rng, true);
      const damage = Math.max(1, Math.round(r.damage * (u.side === 'enemy' ? this.rules.enemyDamage : this.rules.heroDamage)));
      t.hp = Math.max(0, t.hp - damage);
      ev.push({ type: 'hit', uid: t.uid, by: u.uid, damage, crit: r.crit, hp: t.hp, stun: t.hp > 0 ? stun : 0 });
      if (t === this.player) this.stats.hurt++;
      const ts = this.st.get(t.uid)!;
      ts.awake = true;
      if (stun > 0 && t.hp > 0) {
        // 晕：这一拍还没出手的就不出手了，之后再晕 stun 拍（不出手、不走）；正在起手的招被打断
        ts.stunUntil = Math.max(ts.stunUntil, this.beatNo + stun);
        ts.windup = null;
      }
      if (t.hp <= 0) {
        t.alive = false;
        t.present = false;
        ts.windup = null;
        ev.push({ type: 'die', uid: t.uid });
        if (t.side === 'enemy') this.stats.kills++;
        this.dropItem(t, ev);
      }
    }
    // 击退一起算（负责人 2026-12-19）：一招打中的一排人互不挡路，推的先推最远的、拉的先拉最近的，
    // 只要最前面有空位整排都退
    if (knock !== 0) {
      const dist = (t: Unit) => Math.max(Math.abs(t.x - u.x), Math.abs(t.y - u.y));
      const order = hit.filter((t) => t.hp > 0).sort((a, b) => (knock > 0 ? dist(b) - dist(a) : dist(a) - dist(b)));
      for (const t of order) this.knockBack(u, t, knock, ev);
    }
    return hit;
  }

  /**
   * 击退：沿出手者到目标的方向（斜着的按差得多的那一轴；正好对角按出手者面向）推 n 格，
   * 撞到墙或人就停；被推的人起手的招被打断（负责人 2026-12-17）
   */
  private knockBack(from: Unit, t: Unit, n: number, ev: ActionEvent[]) {
    // 从出手的人往外推（负责人 2026-12-18：回旋技要往各个方向推，不能都推向同一边）：
    // 偏横的往横推、偏竖的往竖推，正斜角上的往斜角推；站在同一格（不会有）才按出手者的面向
    const dx = t.x - from.x, dy = t.y - from.y;
    let d = { x: Math.sign(dx), y: Math.sign(dy) };
    if (Math.abs(dx) > Math.abs(dy)) d.y = 0;
    else if (Math.abs(dy) > Math.abs(dx)) d.x = 0;
    if (!d.x && !d.y) d = { ...DIRS[from.facing] };
    // n < 0：拉过来（往出手者那边走 |n| 格，到他身边就停）
    if (n < 0) d = { x: -d.x, y: -d.y };
    const start = { x: t.x, y: t.y };
    for (let i = 0; i < Math.abs(n); i++) {
      const nx = t.x + d.x, ny = t.y + d.y;
      if (!this.board.passable(nx, ny) || this.occupied(nx, ny, t)) break;
      t.x = nx;
      t.y = ny;
    }
    const ts = this.st.get(t.uid)!;
    ts.windup = null;
    // 被打退的这一拍站不稳：不出手、不走（不然马上又走回来，看不出退了；负责人 2026-12-17）
    ts.stunUntil = Math.max(ts.stunUntil, this.beatNo);
    // 撞墙没推动也发事件：画面上往后一晃再弹回来
    ev.push({ type: 'knock', uid: t.uid, from: start, to: { x: t.x, y: t.y }, d });
  }

  /** 原地转身（不推进时间） */
  turn(dir: number): ActionEvent[] {
    if (this.status !== 'playing' || this.playerBusy || this.player.facing === dir) return [];
    this.player.facing = dir;
    return [{ type: 'face', uid: this.player.uid, facing: dir }];
  }

  /** 推进一拍。返回这一拍的事件（画面同时播放） */
  beat(cmd: ActionCommand): ActionEvent[] {
    const ev: ActionEvent[] = [];
    if (this.status !== 'playing') return ev;
    this.beatNo++;
    const p = this.player;
    const ps = this.st.get(p.uid)!;
    const moves = new Map<Unit, number>();
    /** 这一拍才开始锁定的人（这一拍不减） */
    const fresh = new Set<Unit>();

    // 1. 玩家（被晕住的那几拍也不能动，画面自动走过去）
    if (ps.busy <= 0 && ps.stunUntil < this.beatNo) {
      if (cmd.kind === 'move') {
        if (p.facing !== cmd.dir) {
          p.facing = cmd.dir;
          ev.push({ type: 'face', uid: p.uid, facing: cmd.dir });
        }
        moves.set(p, cmd.dir);
      } else if (cmd.kind === 'skill' && this.canUse(cmd.slot)) {
        const s = this.moves[cmd.slot];
        const { at, area } = this.aim(p, s, p.facing);
        p.mp -= this.mpCost(cmd.slot);
        const t = this.moveTiming(cmd.slot);
        // 冷却从出手这一拍算：cd 拍以后才能再按
        const cd = t.cd > 0 ? Math.max(1, t.cd - this.rules.cdCut) : 0;
        if (cd > 0) this.cdUntil.set(cmd.slot, this.beatNo + cd);
        if (t.dash > 0) this.dashStrike(p, s, t, ev);
        else {
          // 分波的招：第一块照常（立刻打或蓄力后落），后面每拍落一块
          const bands = t.spread ? splitRings(p, area) : t.waves > 1 ? splitWaves(p, p.facing, area, t.waves) : [area];
          const more = (first: number, rest: Cell[][], swept?: Cell[], hitUids?: number[]): Windup => ({ skill: s, facing: p.facing, at, area: rest[0], rest: rest.slice(1), landAt: first, threat: false, stun: t.stun, knock: t.knock, origin: { x: p.x, y: p.y }, ...(t.spread ? { swept: swept ?? [], hitUids: hitUids ?? [] } : {}) });
          if (t.windup > 0) {
            // 前摇：先亮格子，站着蓄力，第 windup 拍落下（打那时站在格子里的人）
            ps.windup = more(this.beatNo + t.windup, bands);
            ev.push({ type: 'warn', uid: p.uid, skill: s, facing: p.facing, at, area, landAt: ps.windup.landAt });
          } else {
            ev.push({ type: 'cast', uid: p.uid, skill: s, facing: p.facing, at, area: bands[0], beats: bands.length > 1 ? 1 : 1 + t.recovery });
            const hit = this.strike(p, s, bands[0], ev, t.stun, t.knock);
            // 后几波自己往前推，一拍一块；好汉下一拍就能动（负责人 2026-12-18）
            if (bands.length > 1) this.volleys.push({ uid: p.uid, w: more(this.beatNo + 1, bands.slice(1), bands[0], hit.map((x) => x.uid)) });
          }
        }
        ps.busy = t.windup + t.recovery;
        fresh.add(p);
      } else if (cmd.kind === 'charge') {
        const gain = Math.min(p.stats.maxMp - p.mp, Math.ceil(p.stats.maxMp * this.rules.qiRestore));
        p.mp += gain;
        ev.push({ type: 'restore', uid: p.uid, hp: p.hp, mp: p.mp, gainHp: 0, gainMp: gain });
      } else if (cmd.kind === 'potion' && this.potions > 0 && p.hp < p.stats.maxHp) {
        this.potions--;
        const gain = Math.min(p.stats.maxHp - p.hp, Math.ceil(p.stats.maxHp * this.rules.potionHeal));
        p.hp += gain;
        ev.push({ type: 'restore', uid: p.uid, hp: p.hp, mp: p.mp, gainHp: gain, gainMp: 0 });
      }
    }

    // 2. 敌人想这一拍做什么（按这一拍开始时玩家的位置）；不预警的招立刻结算
    const field = this.distanceField(p);
    // 绕开人的远近：这一拍开始时站着人的格子当墙（挡路时有限度地绕远用）
    const around = this.distanceField(p, true);
    for (const e of this.units) {
      if (!e.alive || e.side !== 'enemy' || !p.alive) continue;
      const es = this.st.get(e.uid)!;
      if (es.busy > 0 || es.windup || es.stunUntil >= this.beatNo) continue;
      if (!es.awake) {
        const near = dist(e, p) <= this.rules.aggro || this.units.some((o) => o.alive && o.side === 'enemy' && o !== e && this.st.get(o.uid)!.awake && dist(o, e) <= 3);
        if (!near) continue;
        es.awake = true;
      }
      // 头目先看自己的招（冲撞、跺脚）
      const bw = this.bossPlan(e);
      if (bw) {
        e.facing = bw.facing;
        es.windup = bw;
        ev.push({ type: 'warn', uid: e.uid, skill: bw.skill, facing: bw.facing, at: bw.at, area: bw.area, landAt: bw.landAt });
        continue;
      }
      const plan = this.enemyAttack(e);
      if (plan) {
        e.facing = plan.facing;
        e.mp -= plan.skill.mpCost;
        if (plan.skill !== attackSkill(e, this.data)) es.ready.set(plan.skill.skillId, this.beatNo + this.rules.enemyCooldown);
        if (plan.warn) {
          // 箭：红格画整条线，落下时再看线上第一个是谁
          const area = plan.line ?? plan.area;
          es.windup = { skill: plan.skill, facing: plan.facing, at: plan.at, area, landAt: this.beatNo + this.rules.warnBeats - 1, threat: true, stun: 0, knock: 0, ...(plan.line ? { line: plan.line } : {}) };
          ev.push({ type: 'warn', uid: e.uid, skill: plan.skill, facing: plan.facing, at: plan.at, area, landAt: es.windup.landAt });
        } else {
          ev.push({ type: 'cast', uid: e.uid, skill: plan.skill, facing: plan.facing, at: plan.at, area: plan.area, beats: this.rules.enemyAttackBeats });
          this.strike(e, plan.skill, plan.area, ev);
          es.busy = this.rules.enemyAttackBeats - 1;
          fresh.add(e);
        }
        continue;
      }
      const dir = this.chaseDir(e, field, around);
      if (dir !== null) moves.set(e, dir);
    }

    // 3. 移动：玩家先走，敌人按序；目标格这时有人就走不过去（只转身）
    for (const [u, dir] of moves) {
      if (!u.alive) continue;
      const d = DIRS[dir];
      const to = { x: u.x + d.x, y: u.y + d.y };
      const from = { x: u.x, y: u.y };
      if (u.facing !== dir) {
        u.facing = dir;
        if (u !== p) ev.push({ type: 'face', uid: u.uid, facing: dir });
      }
      if (!this.board.passable(to.x, to.y) || this.occupied(to.x, to.y, u)) continue;
      u.x = to.x;
      u.y = to.y;
      ev.push({ type: 'move', uid: u.uid, from, to, facing: dir });
    }

    // 3b. 好汉踩上药包：缺血就自动吃掉（满血留在地上）
    this.pickUp(ev);

    // 4. 这一拍落下的预警招：按走完以后的位置结算
    for (const u of this.units) {
      const us = this.st.get(u.uid)!;
      const w = us.windup;
      if (!u.alive || !w || w.landAt > this.beatNo) continue;
      us.windup = null;
      if (w.rest?.length) this.volleys.push({ uid: u.uid, w: { ...w, area: w.rest[0], rest: w.rest.slice(1), landAt: this.beatNo + 1 } });
      const before = this.stats.hurt;
      if (w.dash) {
        this.landDash(u, w, ev);
        us.busy = Math.max(us.busy, 1);
        if (w.threat && p.alive && this.stats.hurt === before) this.stats.dodged++;
        continue;
      }
      let at = w.at, area = w.area;
      if (w.line) {
        // 箭落下这一拍才定射中谁：线上第一个对手（都让开了就飞到底，谁也不中）
        const first = this.firstFoe(u, w.line);
        at = first ?? w.line[w.line.length - 1];
        area = first ? areaCells(this.board, u, w.skill, at, w.facing) : [];
      }
      ev.push({ type: 'cast', uid: u.uid, skill: w.skill, facing: w.facing, at, area: area.length ? area : [at], beats: 1 });
      this.strike(u, w.skill, area, ev, w.stun, w.knock);
      // 敌人预警的普攻（弓箭手的箭）落下后收一拍，和不预警的普攻一样每 3 拍最多打一次
      if (u.side === 'enemy' && w.skill === attackSkill(u, this.data)) us.busy = Math.max(us.busy, this.rules.enemyAttackBeats - this.rules.warnBeats);
      if (w.threat && p.alive && this.stats.hurt === before) this.stats.dodged++;
    }

    // 4b. 放出去的后几波往前推一块（这一拍刚放出的下一拍才落）
    for (const v of this.volleys.filter((x) => x.w.landAt <= this.beatNo)) {
      const u = this.unit(v.uid);
      this.volleys.splice(this.volleys.indexOf(v), 1);
      if (!u) continue;
      const w = v.w;
      ev.push({ type: 'cast', uid: u.uid, skill: w.skill, facing: w.facing, at: w.at, area: w.area, beats: 1, wave: w.origin ?? { x: u.x, y: u.y } });
      // 往外扩的：扩过的圈里还站着没挨过的人也打（往里走躲不开），挨过的不再打
      const swept = w.swept ? [...w.swept, ...w.area] : undefined;
      const hit = this.strike(u, w.skill, swept ?? w.area, ev, w.stun, w.knock, w.hitUids ?? []);
      if (w.rest?.length) this.volleys.push({ uid: v.uid, w: { ...w, area: w.rest[0], rest: w.rest.slice(1), landAt: this.beatNo + 1, ...(swept ? { swept, hitUids: [...(w.hitUids ?? []), ...hit.map((x) => x.uid)] } : {}) } });
    }

    // 4c. 草垛的火
    this.burnTick(ev);

    // 5. 好汉慢慢回体力和气（零头攒着，不显示飘字）
    if (p.alive) {
      this.regenHp += p.stats.maxHp * this.rules.hpRegen;
      this.regenMp += p.stats.maxMp * this.rules.mpRegen;
      const h = Math.floor(this.regenHp), m = Math.floor(this.regenMp);
      this.regenHp -= h;
      this.regenMp -= m;
      p.hp = Math.min(p.stats.maxHp, p.hp + h);
      p.mp = Math.min(p.stats.maxMp, p.mp + m);
    }

    // 6. 锁定拍数减一；胜负
    for (const u of this.units) {
      const us = this.st.get(u.uid)!;
      if (us.busy > 0 && !fresh.has(u)) us.busy--;
    }
    if (!p.alive) {
      this.status = 'lost';
      ev.push({ type: 'end', result: 'lost' });
    } else if (!this.enemies.length) {
      this.status = 'won';
      ev.push({ type: 'end', result: 'won' });
    }
    return ev;
  }

  /** 头目这一拍要不要放自己的招（冷却好了、玩家在范围里，六成机会） */
  private bossPlan(e: Unit): Windup | null {
    const ms = this.bossOf.get(e.uid);
    if (!ms) return null;
    const p = this.player;
    const es = this.st.get(e.uid)!;
    const basic = attackSkill(e, this.data);
    for (const [i, m] of ms.entries()) {
      if ((es.ready.get(-1 - i) ?? 0) > this.beatNo || this.rng.next() >= 0.6) continue;
      const skill: SkillDef = { ...basic, name: m.name, power: m.power };
      const base = { skill, landAt: this.beatNo + this.rules.warnBeats - 1, threat: true, stun: m.stun ?? 0, knock: m.knock ?? 0 };
      if (m.kind === 'stomp') {
        if (Math.abs(p.x - e.x) + Math.abs(p.y - e.y) > m.range) continue;
        const area: Cell[] = [];
        for (let dy = -m.range; dy <= m.range; dy++)
          for (let dx = -m.range; dx <= m.range; dx++) {
            const x = e.x + dx, y = e.y + dy;
            if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= m.range && this.board.passable(x, y)) area.push({ x, y });
          }
        es.ready.set(-1 - i, this.beatNo + m.cd);
        return { ...base, facing: e.facing, at: { x: e.x, y: e.y }, area };
      }
      // 冲撞：玩家要在同一行 / 列、range 格内，中间没有墙
      if (p.x !== e.x && p.y !== e.y) continue;
      const n = Math.abs(p.x - e.x) + Math.abs(p.y - e.y);
      if (n > m.range || n < 1) continue;
      const facing = p.x > e.x ? 3 : p.x < e.x ? 1 : p.y > e.y ? 2 : 0;
      const line: Cell[] = [];
      for (let k = 1; k <= m.range; k++) {
        const c = { x: e.x + DIRS[facing].x * k, y: e.y + DIRS[facing].y * k };
        if (!this.board.passable(c.x, c.y)) break;
        line.push(c);
      }
      if (!line.some((c) => c.x === p.x && c.y === p.y)) continue;
      es.ready.set(-1 - i, this.beatNo + m.cd);
      return { ...base, facing, at: line[line.length - 1], area: line, dash: true };
    }
    return null;
  }

  /** 冲撞落下：沿线冲过去，撞上第一个人停下；是对手就打、击退 */
  /** 好汉往前冲（MoveTiming.dash）：落在第 n 格，有人占着就再往前，撞墙停在墙前；冲过的格子上的对手挨打 */
  private dashStrike(u: Unit, s: SkillDef, t: { dash: number; stun: number; knock: number; recovery: number }, ev: ActionEvent[]) {
    const d = DIRS[u.facing];
    const from = { x: u.x, y: u.y };
    const path: Cell[] = [];
    let land: Cell = from;
    for (let i = 1; ; i++) {
      const c = { x: from.x + d.x * i, y: from.y + d.y * i };
      if (!this.board.passable(c.x, c.y)) break;
      path.push(c);
      if (!this.occupied(c.x, c.y, u)) {
        land = c;
        if (i >= t.dash) break;
      }
    }
    // 冲过的路：出发格到落脚格之间（落脚格是空的）
    const steps = Math.max(Math.abs(land.x - from.x), Math.abs(land.y - from.y));
    const swept = path.slice(0, steps);
    u.x = land.x;
    u.y = land.y;
    if (steps > 0) ev.push({ type: 'dash', uid: u.uid, from, to: land });
    ev.push({ type: 'cast', uid: u.uid, skill: s, facing: u.facing, at: land, area: swept, beats: 1 + t.recovery });
    this.strike(u, s, swept, ev, t.stun, t.knock);
  }

  private landDash(u: Unit, w: Windup, ev: ActionEvent[]) {
    const from = { x: u.x, y: u.y };
    let target: Unit | undefined;
    for (const c of w.area) {
      const o = this.units.find((t) => t.alive && t !== u && t.x === c.x && t.y === c.y);
      if (o) {
        if (o.side !== u.side) target = o;
        break;
      }
      u.x = c.x;
      u.y = c.y;
    }
    if (u.x !== from.x || u.y !== from.y) ev.push({ type: 'dash', uid: u.uid, from, to: { x: u.x, y: u.y } });
    const at = target ? { x: target.x, y: target.y } : { x: u.x, y: u.y };
    ev.push({ type: 'cast', uid: u.uid, skill: w.skill, facing: w.facing, at, area: [at], beats: 1 });
    if (target) this.strike(u, w.skill, [at], ev, w.stun, w.knock);
  }

  /** 敌人这一拍原地打得到玩家的招：有冷却好、气够的招（30% 机会先不用，免得一照面全放大招）就用，否则普攻 */
  private enemyAttack(e: Unit): { skill: SkillDef; facing: number; at: Cell; area: Cell[]; line?: Cell[]; warn: boolean } | null {
    const basic = attackSkill(e, this.data);
    const es = this.st.get(e.uid)!;
    const skills = learnedSkills(e, this.data).filter((s) => isStrikeSkill(s) && e.mp >= s.mpCost && (es.ready.get(s.skillId) ?? 0) <= this.beatNo);
    const tryMove = (s: SkillDef) => {
      for (let f = 0; f < 4; f++) {
        const facing = (e.facing + f) % 4;
        const a = this.aim(e, s, facing);
        if (a.foes.includes(this.player)) return { skill: s, facing, at: a.at, area: a.area, line: a.line, warn: this.warns(e, s, a.area) };
      }
      return null;
    };
    const special = skills.map(tryMove).filter((x) => x !== null);
    if (special.length && this.rng.next() < 0.7) return special[this.rng.int(special.length)];
    return tryMove(basic) ?? special[0] ?? null;
  }

  /** 预警的招：打一片的（作用格 ≥ 2）和大头目的招；普攻、单打一格的直接打（负责人 2026-12-16：有的提前红格警告，有的直接伤害） */
  warns(e: Unit, s: SkillDef, area: Cell[]): boolean {
    // 远程（射程 2 格以上的，弓箭手的箭）也先亮红格再射（负责人 2026-12-17）
    if (castRange(e, s, this.data)[1] >= 2) return true;
    if (s === attackSkill(e, this.data)) return false;
    return area.length >= 2 || !!e.chief;
  }

  /**
   * 点地图走路（负责人 2026-12-17）：朝 goal 走的下一步方向（DIRS 下标）；已经到了或走不过去返回 null。
   * goal 上站着别人（点了敌人）就走到他旁边。绕开站着的人。
   */
  /** 打倒的人掉药包：落在他倒下的格子，那里已经有药包就放到最近的空格 */
  private dropItem(t: Unit, ev: ActionEvent[]) {
    const heal = this.dropOf.get(t.uid);
    if (!heal) return;
    const taken = (x: number, y: number) => this.items.some((it) => it.x === x && it.y === y);
    let at: Cell | null = null;
    for (let r = 0; r <= 3 && !at; r++)
      for (let dy = -r; dy <= r && !at; dy++)
        for (let dx = -r; dx <= r && !at; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue;
          const x = t.x + dx, y = t.y + dy;
          if (this.board.inBounds(x, y) && this.board.passable(x, y) && !taken(x, y)) at = { x, y };
        }
    if (!at) return;
    const it = { id: this.nextItem++, ...at, heal };
    this.items.push(it);
    ev.push({ type: 'drop', id: it.id, at, heal, from: t.uid });
  }

  private pickUp(ev: ActionEvent[]) {
    const p = this.player;
    if (!p.alive || p.hp >= p.stats.maxHp) return;
    const i = this.items.findIndex((it) => it.x === p.x && it.y === p.y);
    if (i < 0) return;
    const [it] = this.items.splice(i, 1);
    const gain = Math.min(p.stats.maxHp - p.hp, Math.ceil(p.stats.maxHp * it.heal * this.rules.dropHeal));
    p.hp += gain;
    this.stats.pickups++;
    ev.push({ type: 'pickup', id: it.id, uid: p.uid, gain, hp: p.hp });
  }

  routeDir(goal: Cell): number | null {
    const p = this.player;
    const { width: w } = this.board;
    const blocked = (x: number, y: number) => !this.board.passable(x, y) || this.occupied(x, y, p);
    const goals = blocked(goal.x, goal.y)
      ? DIRS.map((d) => ({ x: goal.x + d.x, y: goal.y + d.y })).filter((c) => !blocked(c.x, c.y) || (c.x === p.x && c.y === p.y))
      : [goal];
    if (goals.some((c) => c.x === p.x && c.y === p.y)) return null;
    const f = new Int32Array(w * this.board.height).fill(-1);
    const q: number[] = [];
    for (const c of goals) if (this.board.inBounds(c.x, c.y)) { f[c.y * w + c.x] = 0; q.push(c.y * w + c.x); }
    for (let i = 0; i < q.length; i++) {
      const c = q[i], x = c % w, y = (c / w) | 0;
      for (const d of DIRS) {
        const nx = x + d.x, ny = y + d.y;
        if (!this.board.inBounds(nx, ny) || f[ny * w + nx] >= 0) continue;
        if (blocked(nx, ny) && !(nx === p.x && ny === p.y)) continue;
        f[ny * w + nx] = f[c] + 1;
        q.push(ny * w + nx);
      }
    }
    let best: { dir: number; v: number } | null = null;
    DIRS.forEach((d, i) => {
      const nx = p.x + d.x, ny = p.y + d.y;
      if (!this.board.inBounds(nx, ny) || blocked(nx, ny)) return;
      const v = f[ny * w + nx];
      if (v >= 0 && (!best || v < best.v)) best = { dir: i, v };
    });
    return (best as { dir: number; v: number } | null)?.dir ?? null;
  }

  /** 到玩家的步数（只看地形，不看人） */
  private distanceField(p: Unit, avoidUnits = false): Int32Array {
    const { width: w, height: h } = this.board;
    const f = new Int32Array(w * h).fill(-1);
    const q = [p.y * w + p.x];
    f[q[0]] = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i], x = c % w, y = (c / w) | 0;
      for (const d of DIRS) {
        const nx = x + d.x, ny = y + d.y;
        if (!this.board.passable(nx, ny)) continue;
        if (avoidUnits && this.occupied(nx, ny)) continue;
        const n = ny * w + nx;
        if (f[n] >= 0) continue;
        f[n] = f[c] + 1;
        q.push(n);
      }
    }
    return f;
  }

  /**
   * 追：走向离玩家更近的空格。近的格子都被同伴占了，就有限度地绕远（负责人 2026-12-17）：
   * 绕开站着人的格子走，总步数比直走最多多 DETOUR_STEPS 步；再远就往同样远的空格挪，没有就原地等。
   */
  private chaseDir(e: Unit, f: Int32Array, around: Int32Array): number | null {
    const w = this.board.width;
    const here = f[e.y * w + e.x];
    if (here < 0) return null;
    // 远程（普攻最近打 2 格起）贴脸时后撤一步
    const [lo] = castRange(e, attackSkill(e, this.data), this.data);
    const retreat = lo >= 2 && here < lo;
    if (!retreat && here === 1) return null; // 已经贴着玩家（打不到是招式朝向问题，下拍转身再打）
    const open: { dir: number; v: number; a: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const d = DIRS[i];
      const nx = e.x + d.x, ny = e.y + d.y;
      if (!this.board.passable(nx, ny) || this.occupied(nx, ny, e)) continue;
      const v = f[ny * w + nx];
      if (v < 0) continue;
      open.push({ dir: i, v, a: around[ny * w + nx] });
    }
    const pick = (xs: typeof open, key: (x: (typeof open)[number]) => number) => {
      let best: (typeof open)[number] | null = null;
      for (const x of xs) if (!best || key(x) < key(best) || (key(x) === key(best) && this.rng.next() < 0.5)) best = x;
      return best?.dir ?? null;
    };
    if (retreat) return pick(open, (x) => -x.v);
    const closer = open.filter((x) => x.v < here);
    if (closer.length) return pick(closer, (x) => x.v);
    const detour = open.filter((x) => x.a >= 0 && x.a + 1 <= here + DETOUR_STEPS);
    if (detour.length) return pick(detour, (x) => x.a);
    return pick(open.filter((x) => x.v === here), (x) => x.v);
  }
}
