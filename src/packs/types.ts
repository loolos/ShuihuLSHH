// 扩展包的 JSON 格式（docs/game-design.md §15.2）。包放在仓库 packs/<包名>/，内容用字符串 id，
// 载入时（src/packs/build.ts）接到原版编号后面。原版素材一律按编号引用，不复制。

import type { RecolorGroup } from './recolor.ts';
import type { AiRef } from '../rules/ai-modes.ts';
import type { BuffStat, HitFx } from '../rules/data.ts';

export type StatBlock = { hp: number; mp: number; attack: number; defense: number; hit: number; agility: number; crit: number };

export interface PackJson {
  id: string;
  name: string;
  description?: string;
  /**
   * 在游戏流程里的位置：standalone = 外传，从标题「选关」单独进入，等级固定，不碰主线存档；
   * mainline = 主线插关与续篇（docs/game-design.md §15.8），插在哪里、属于哪一章写在章节表 src/rules/chapters.ts
   */
  entry: 'standalone' | 'mainline';
  /** 素材来源与署名（CC-BY 的必须写） */
  credits?: string[];
  /** 载入后的职业；pack.json 里只写 id，内容在 classes/<id>.json（source.ts） */
  classes: PackClassJson[];
  items?: PackItemJson[];
  /** 关卡文件（相对包目录，如 stages/jingyanggang.json）。pack.json 里可以不写（按 stages/ 目录自动登记），见 source.ts */
  stages: string[];
}

export interface PackClassJson {
  id: string;
  name: string;
  /** 1 级时的属性；之后按 §5 的成长公式（growth.ts）涨。写了 tier 就不用写（写了也不看） */
  base?: StatBlock;
  /** 套敌兵模板【新】：'officer' = 小头目模板（和都頭同一档）；'chief' = 大头目模板（再硬一档）。属性、生命倍率、移动力都按模板算 */
  tier?: 'officer' | 'chief';
  /** 套模板时的属性偏移（百分比 pct / 点数 add），同 growth.ts CLASS_TWEAKS */
  tweak?: { pct?: Partial<StatBlock>; add?: Partial<StatBlock> };
  move: number;
  /** 武器类型（同原版职业表，1 = 棍） */
  weaponType?: number;
  /** 默认装备与随身物品：原版道具号，或本包道具的字符串 id */
  items?: (number | string)[];
  /** 好汉（我方可操作的人物）：技能不带命中修正，载入时改成 0 并折算威力（heroSkillNoHitMod，负责人 2026-11-22） */
  hero?: boolean;
  /** 连环马【新】（呼延灼挂帅）：4 格内有同阵营的连环马就防御 +30%、受伤按体力 +30% 折算，每多一匹再 +5%，封顶 +60%；倒下时紧挨着的连环马移动 −3 一回合 */
  chain?: boolean;
  /** 第一项是普通攻击 */
  skills: PackSkillJson[];
  /** 形象：包里的精灵图条（SheetSprite），或者借原版职业的动画并换色（BorrowSprite） */
  sprite: SheetSprite | BorrowSprite;
  /** 对话头像：借原版 Head.lib 第几张，或者包里自己的图（相对包目录，宽 140、透明底，tools/make-portrait.py 生成）；null = 不显示 */
  face?: { fromHead: number } | { file: string } | null;
}

/** 精灵图条目录（相对包目录，含 sprites.json），和动作对应 */
export interface SheetSprite {
  sheet: string;
  /** 待机、走路、受击、防御用哪个动作（sprites.json 里的名字） */
  idle: string;
  walk: string;
  hurt: string;
  defend: string;
  /** 头顶状态条的高度（像素，脚下往上），不填用普通身材 */
  head?: number;
}

/**
 * 借原版职业（Man.lib）的全部动作，按调色板换色（src/packs/recolor.ts）。
 * 技能的 anim 写原版职业第几个出手动作（0 = 动作 3，通常是普通攻击），命中帧沿用 from 技能的原版数据。
 */
export interface BorrowSprite {
  fromClass: number;
  recolor?: RecolorGroup[];
  head?: number;
  /**
   * 个别动作改借别的原版职业（混搭）：键是 walk / hurt / defend，或技能 anim 的数字（0 = 第一个出手动作）。
   * 宋江原版只有走路：走路用自己的，受击、防御、出手借王伦、公孙胜（docs/game-design.md §15.2）。
   */
  parts?: Record<string, BorrowPart>;
  /** parts 用的换色方案，按名字引用 */
  recolors?: Record<string, RecolorGroup[]>;
  /** walk = 待机姿势用走路第 1 帧（出手动作是别人的身体时，站着仍是自己的样子） */
  idle?: 'walk';
  /** parts 里写了 shoes 的动作，把脚染成这个色阶（如红鞋 36–46），按形状找脚，见 recolor.ts paintShoes */
  shoes?: { dst: [number, number]; k?: number };
}

export interface BorrowPart {
  fromClass: number;
  /** 被借职业的 Man.lib 动作号：0 走路、1 受击、2 防御，3 起出手 */
  action: number;
  /** 换色：recolors 里的名字，或直接写换色组 */
  recolor?: string | RecolorGroup[];
  shoes?: boolean;
}

export interface PackSkillJson {
  /** 本包内的字符串 id，剧本里用它指技能 */
  id: string;
  name: string;
  /** 借哪个原版技能（技能号）的类型、范围、特效和声音；下面的字段覆盖它 */
  from: number;
  /** 出手动画：sprites.json 里的名字；借原版动画的职业写原版第几个出手动作（0 起） */
  anim: string | number;
  /** 在出手动画的什么位置命中（0–1，一段一个数）；借原版动画的职业不用写 */
  hitAt?: number[];
  /** 和 hitAt 一一对应的伤害百分比（合计 100）；省略 = 平均分 */
  hitPercent?: number[];
  power?: number;
  mpCost?: number;
  learnLevel?: number;
  /** 可在距离内的整个菱形选点，不限四条直线。 */
  targetShape?: 'diamond';
  /** 类型 8 的回气技作用于队友，而非自己。 */
  chargeTarget?: 'ally';
  /** 远程技能的距离伤害系数：[最近、最远]；未指定用通用50%→10%。 */
  rangedDamage?: [number, number];
  /** 一次施放连续重复出手动作的次数；默认1，命中帧按完整动作周期配置。 */
  castCycles?: number;
  /** 长方形范围以选中格为第一排中心；不填仍从施放者身前开始。 */
  areaOrigin?: 'target';
  /** 相对选中格的范围偏移：[横向,前方]，随施放方向旋转。 */
  areaPattern?: [number, number][];
  /** 范围按层衰减：往外每层伤害少几成（见 SkillDef.ringFalloff） */
  ringFalloff?: number;
  /** 出手动作与命中帧的播放倍率，默认1；不改变规则伤害。 */
  castSpeed?: number;
  /** 命中时受击者身上的简单画面效果：blood = 溅血、explosion = 爆炸（Effect.lib 第 40 组）（只是画面） */
  hitFx?: HitFx;
  /** 遠程技飞行中的箭的画面效果：fire = 火箭（只是画面） */
  arrowFx?: 'fire';
  /** 穿透：从施放者身前一格起整条直线都受击（长 max(area, 到施放点的距离)） */
  pierce?: boolean;
  rangeMin?: number;
  rangeMax?: number;
  area?: number;
  /** 施放后给自己加的限时增益【新】（§6.5.3）：固定点数；集气技（from 借集气技）写 power 0 就是只加增益的架势技 */
  selfBuffs?: { stat: BuffStat; value: number; turns: number }[];
  /** 架势技可给自己或相邻一格的队友用（另写 rangeMin 0、rangeMax 1）【新】 */
  buffAlly?: boolean;
  /** buffAlly 集气技把回气、回体（最大体力 1/restoreHp）、增益都给所选的人【新】（扈三娘 红颜回春） */
  restoreHp?: number;
  /** 架势技顺带给所选的人回最大气力 1/restoreMp【新】（朱武 神机助气） */
  restoreMp?: number;
  /** 回复技附加持续回体：之后 turns 回合每回合回最大体力的 1/divisor【新】 */
  /** 回复技给每个受回复的人加的限时增益（负责人 2026-11-30：及时雨LV2） */
  healBuffs?: { stat: BuffStat; value: number; turns: number }[];
  healRegen?: { divisor: number; turns: number };
  /** 回复技顺带解毒、解昏迷 */
  cure?: boolean;
  stun?: number;
  /** 蒙汗药酒【新】：不伤人、必定喝下，敌人麻翻这么多回合（已经麻翻的不能再劝）；用在没被麻翻的人身上以外的攻击，见关卡 banquet */
  drug?: number;
  /** 劝酒类技能命中后飘的字（默认「麻翻了！」）【新】 */
  drugText?: string;
  /** 学鼠叫【新】（时迁盗甲）：不伤人、不惊动，范围里起了疑的哨兵疑心消掉 */
  calm?: boolean;
  /** 火炮：只有站在关卡的炮位（stage.cannons）上才能放【新】（轰天雷，负责人 2026-11-28） */
  cannon?: boolean;
  /** 齐射类范围技【新】（弓手头目 箭雨）：AI 只在打得到 2 人以上时用（同敌兵远射技） */
  volley?: boolean;
  /** 敌兵远射技式的固定伤害系数【新】（大头目大招）：正常公式 × 它，不再按距离打折 */
  damageScale?: number;
  /** 暗中才能用【新】：有伪装的关卡里，施放者被识破 / 去掉伪装后就不能用（乐和铁叫子；没有伪装的关卡照常用） */
  covert?: boolean;
  /** 打昏固定几回合【新】（1 = 只误掉对方接下来的一次行动） */
  stunFor?: number;
  /** 勾连【新】：打中连环马时它和连着的连环马（4 格内递推）一齐昏迷几回合 */
  hookChain?: number;
  /** 打昏迷（含被麻翻）的目标伤害倍数【新】 */
  vsStunned?: number;
  poison?: number;
  hitMod?: number;
  critMod?: number;
  /** 范围类型：14 = 前方长方形；15 = 正前、前两格及左右前方，共四格；16 = 身前一格为柄，其前方展开三条各 area 格的射线；17 = 前方倒锥形，area行，第一排2×area−1格，逐排减2至1格【新】。 */
  type?: number;
  /** 特效：Effect.lib 组号 + 1 */
  effect?: number;
  /** 后续两段特效：组号+1；显式0禁用借用技能的后续段。 */
  effect2?: number;
  effect3?: number;
  /** 命中段（借原版动画时用）：原版帧号、伤害百分比、方向（迴旋技 0–3 四个方向） */
  hits?: { frame: number; percent: number; dir: number }[];
}

export interface PackItemJson {
  id: string;
  name: string;
  /** 借哪个原版道具（道具号）的全部字段（图标、类型等）；下面的字段覆盖它 */
  from: number;
  description?: string;
  attack?: number;
  defense?: number;
  agility?: number;
  hit?: number;
  crit?: number;
  maxHp?: number;
  maxMp?: number;
  regenHp?: number;
  regenMp?: number;
  /** 装备移动加成 */
  moveBonus?: number;
  /** 装备射程加成（普攻和射程大于 0 的技能） */
  range?: number;
  /** 装备攻击带毒 / 昏迷几率（%） */
  poison?: number;
  stun?: number;
  /** 消耗品：回体 / 回气（−1 = 回满） */
  healHp?: number;
  healMp?: number;
  /** 剧情道具【新】：用了没有回复效果、不报「沒有效果」，由剧本 {did, action: "item", item} 触发处理（神兵困公明的天书） */
  story?: boolean;
  /** 群体药：自己和相邻友方都回复（Item.area） */
  area?: boolean;
  /** 卖在哪家店（原版大类：1 酒店、2 武器店、4 药铺）；不写 = 武器店 */
  category?: number;
  /** 续篇商店分档（Item.shopTier）：1 = 续篇二档、2 = 续篇三档 */
  shopTier?: number;
  /** 道具类型码（0–12 武器类，如 11 = 弓）；不写沿用 from */
  type?: number;
  /** 买价；卖价取一半 */
  buyPrice?: number;
  /** 在哪些城镇（原版城镇号）的武器店有卖 */
  shop?: number[];
  /** 27×27 图标 PNG（包内路径）；没有这张图时沿用 from 的原版图标 */
  icon?: string;
}

/** 剧本里指单位用关卡 units 的 id */
export interface PackStageJson {
  id: string;
  title: string;
  /**
   * 故事视角标签（切到武松等人物）。主线插关仍读写连续存档；独立外传才隔离主线资产。
   * 主线通过packParty/recordPackResult保存原版及包职业，不再由此字段跳过结算
   */
  pov?: boolean;
  /** 教学关（序章「禁军教场」，§15.26）【新】：不读也不写存档里的人物（等级、经验、装备、道具）和银子，人物按关卡写的等级出场 */
  tutorial?: boolean;
  /** 主线按本场实际队伍平均等级调整敌友，已有队友等级不重置。 */
  dynamicLevels?: boolean;
  /** 胜利后进入续篇城镇整备（原版商品表号）。 */
  townAfter?: number;
  /** 潜行关【新】：被哨兵发现后，没在期限内打倒发现的人就判负（lose 是判负文字）；flag 是被发现时设上的剧本标志 */
  /** walls【新】（时迁盗甲）：哨兵的视线被不能走的格子（墙、家具）挡住；hide = 藏身格 [x1, y1, x2, y2]（博风板边），站在里面谁都看不见 */
  stealth?: { lose: string; flag?: string; walls?: boolean; hide?: [number, number, number, number][] };
  /**
   * 默认装备、药品按每个人的等级表生成。"none" 禁用自动配装（剧情中装备由关卡指定）。
   * 旧存档/包中的主线地图名仍可读取，但不再影响配装。
   */
  gearAt?: string;
  /** 外传：过关后「下一关」按钮进哪一关（本包关卡 id）；主线插关的先后按章节表 */
  next?: string;
  /** 过关奖励：银子（代替原版关卡的过关奖励表，视角关不给） */
  rewards?: { gold?: number };
  /** 地图：借原版地图（地表、地上物、通行都照原版），或用重制版自拼地图 */
  /** base：借用的原版地图；custom：自拼地图 packs/maps/<名字>.json（§15.15）；crop：只用其中一块 [x, y, 宽, 高]（格子坐标，单位坐标相对这一块）；
   *  open：改成可通行的格子 [[x, y], …]（坐标同单位，例如让人从原版堵死的大门走出来） */
  map: ({ base: string; custom?: undefined } | { custom: string; base?: undefined }) & { crop?: [number, number, number, number]; open?: [number, number][]; /** 封死的格子（关着的大门），剧本 ["unseal", 格子] 打开【新】（智取无为军）；第三项写地上物图块号时画面上在这格摆它（盘陀路的路障），不写就用地图本来的图块 */ seal?: ([number, number] | [number, number, number])[] };
  /** 城楼【新】（三打祝家庄，§15.34）：站在这些格子上的敌人，射程 ≥ 2 的攻击和招式再远 bonus 格（远程伤害按加长后的射程递减） */
  towers?: { cells: [number, number][]; bonus: number };
  /** 炮位：站在这些格子上才能放火炮技（skill.cannon）；gunner = 守炮的炮手（单位 id），他倒下炮架就算推翻；地图上标「炮位」【新】（轰天雷，负责人 2026-11-28） */
  cannons?: { at: [number, number]; gunner?: string }[];
  /**
   * 夺渡口【新】（白龙庙，负责人 2026-11-28，§15.23.1）：zones 渡口（rect = [x1, y1, x2, y2]，含边界）；整回合结束比人数定归属，
   * 占着的一边每回合在渡口从 pools 里刷 spawn[0]–spawn[1] 个兵（pools.ours / enemy 按渡口顺序各一组单位 id，同组同时最多活这么多人）；
   * 渡口守满 hold 人后新刷的兵去进攻；守渡的人只理会 radius 格内的对手（AI 17）。我方每占一个渡口每回合攒 1 点，
   * 到 waves[k].at 就让 units 登场并设上标志 flag；援军到齐后每再攒 revive 点复活一位倒下的好汉；held：我方占着至少 n 个渡口时设上 flag（不够就清掉）。单位字段 ferry = 开场守哪个渡口（渡口名）
   */
  ferries?: {
    zones: { name: string; rect: [number, number, number, number] }[];
    radius?: number;
    hold?: number;
    spawn?: [number, number];
    pools: { ours: string[][]; enemy: string[][] };
    waves: { at: number; name: string; units: string[]; flag: string }[];
    held?: { n: number; flag: string }[];
    /** 援军到齐后每再攒这么多点复活一位倒下的好汉 */
    revive?: number;
    /** 我方刚占齐全部渡口的那个回合末，在开场位置刷出这些人（藏着的单位 id；还活着的不重刷） */
    allHeld?: string[];
    /** 每个敌方回合刷完兵后，我方手里的每处渡口，by 喊一声，从还没任务的敌兵（不属于渡口、不在主动进攻：AI 2 / 18）里挑最近的人改成去夺它：刚丢的那回合 n[0]–n[1] 个，之后每回合 then 个 */
    dispatch?: { by: string; n: [number, number]; then?: number };
  };
  /**
   * 抢囚车【新】（法场劫人，负责人 2026-11-28，§15.9）：unit 坐在囚车上（写 prisonCart + spectator，开场绑住），沿 route 走
   * （拐点 [[x, y], …]，相邻两点要同一行或同一列，中间的格子自动补上；第一个点是车开场的格子）。
   * 我方回合结束时车旁一格（周围 8 格）里我方 + 友军比敌人多，就往终点推 min(多出的人数, forward) 格（默认 3）；
   * 敌方回合结束时敌人多，就拉回 min(多出的人数, back) 格（默认 1）；推到终点设上 flag。label 是终点旁写的字。
   * 敌人（和 AI 模式 0 的友军、试打的我方）改用抢车 AI：先挑车旁一格能打到人的位置，再挤到车旁，挤不过去才顺路打人。
   */
  cart?: { unit: string; route: [number, number][]; forward?: number; back?: number; flag: string; label?: string };
  /**
   * 拦截追兵【新】（只身断追兵，负责人 2026-11-30，§15.41）：area = 敌逃区 [x1, y1, x2, y2]，label 是区域旁写的字。
   * 敌方回合结束时站在区里的敌人离开地图，按 points（职业 → 点数，没写的扣 base 点，默认 1）扣点；单位字段 escapePoints 优先。
   * 扣到 limit 点判负，lose 是判负的话。这一关敌人能从别的敌人身上穿过（不能停）；AI 模式 dash（20）的敌人一心往敌逃区跑。
   * hold：试打的我方 AI 每人守一格（真人玩家不受影响）。
   */
  escape?: { area: [number, number, number, number]; label?: string; points?: Record<string, number>; base?: number; limit: number; lose: string; hold?: [number, number][] };
  /**
   * 攻庄【新】（三打祝家庄，§15.34）：gates = 庄门（door 是站在门板格上、AI 8 的敌人，体力固定 hp；cells 是整扇门的格子，要写进 map.seal；
   * guards 是门卫，不受墙外 y > wallY 的人伤害，都不在场了、回合结束时我方有人站在 inner 格上就从里面开门；开门设上 flag）；
   * carts = 囚车格，snare.skills 打中体力 pct% 以下的我方好汉（spare 职业除外）拖进空囚车，囚车旁刷出 cartGuards 里还没在场的一组；
   * 我方或友军走到囚车旁边放人（开场就关在车里的人写 prisonCart + spectator，站在囚车格上）
   */
  siege?: {
    gates: { door: string; cells: [number, number][]; guards: string[]; inner: [number, number][]; flag?: string; name: string }[];
    hp: number;
    wallY: number;
    carts: [number, number][];
    cartGuards: string[][];
    snare?: { skills: string[]; pct: number; spare: (string | number)[] };
  };
  /** 路障候选路口【新】（盘陀路）：剧本 ["trap", …] 从这里挑离我方最近的堵上；tag 给 exclude 用 */
  traps?: { cells: [number, number][]; tag?: string; /** 这处路障的图块（不填用 trap 指令的 tile） */ tile?: number }[];
  /** 蹴鞠关（§15.25）【新】：攻击只能踢球；球场、球门、开球点、几球获胜、回合数 */
  cuju?: import('../rules/cuju.ts').CujuRules;
  /**
   * 好汉聚义（吃鸡，§15.31）【新】：玩家从出场过的好汉里选一人，另外随机 opponents 人，各自为战，活到最后获胜。
   * 参赛好汉和小头目在开打前按地图自动摆（src/packs/royale.ts），units 里只写别的东西（通常为空）。
   * 道具写原版道具号或本包道具 id；小头目的职业写原版职业号或本包职业 id。
   */
  royale?: Omit<import('../rules/royale.ts').RoyaleRules, 'chestItems' | 'npcs' | 'heroDrops'> & {
    chestItems: (number | string)[];
    heroDrops?: { chance: number; items: (number | string)[] };
    npcs: { classes: (number | string)[]; count: number; level: number; drops: (number | string)[] };
    /**
     * 开局可选的人数【新：负责人 2026-11-27】：每档换一张地图（人越多地图越大），并覆盖毒圈半径、宝箱数、小头目数等；
     * 对手人数 = players − 1。不写就只有上面这一档（opponents + 1 人、关卡的 map）。
     */
    sizes?: RoyaleSize[];
  };
  /**
   * 江湖快打（§15.44）【新：负责人 2026-12-16】：格子步进的动作战斗（src/rules/action/engine.ts，画面 src/game/action/）。
   * heroes = 选将面板里可选的好汉（职业号或本包职业 id），level = 他们的等级，intro = 开场说明；其余是 ActionRules 的数值。
   * units 里 side 为 player 的那一个换成玩家选的好汉。
   */
  action?: Partial<import('../rules/action/engine.ts').ActionRules> & {
    heroes: (number | string)[];
    level?: number;
    intro?: string;
    /** 多关闯荡（负责人 2026-12-18）：这一关打完接着打哪几关（同一个包的关卡号）；后面的关 heroes 留空，用第一关选的好汉 */
    run?: string[];
  };
  /** 主线包里的独立外传【新】：不进章节表，列在选关的「外传」组，等级固定、不碰主线存档（蹴鞠） */
  sideStory?: boolean;
  /**
   * 酒席【新】（杯酒救铁牛）：标志 flag 没设上之前，我方对敌人出手（劝酒以外的攻击、技能），
   * 只要目标身边 sight 格（默认 2）内有醒着的敌人（目标自己醒着也算），就设上 flag（惊动了押解的人）；打已经麻翻、身边没人醒着的不惊动
   */
  banquet?: { flag: string; sight?: number };
  /** 伪装【新】：有人被识破时设上这个剧本标志；cover = 掩护【新】（雪夜出沧州）：离这个人（单位 id）range 步以内的伪装的人，看得穿伪装的人也不盘查 */
  disguise?: { flag?: string; cover?: { unit: string; range: number } };
  /** 天色滤镜（§15.15）：夜、雪、黄昏、雪夜（带飘雪）；只改画面，不改规则 */
  tint?: 'night' | 'snow' | 'dusk' | 'snownight';
  /**
   * 视野迷雾【新】（lolo 2026-11-28，探穴救柴进）：开场整张地图黑着，我方人物周围 radius 格（切比雪夫距离，默认 2 = 5×5）探开，
   * 探开过的格子一直亮着；没探开的格子上的人、宝箱不画，小地图同样。只改画面，不改规则（敌人照常行动）
   */
  fog?: { radius?: number };
  /** 背景音乐（music.ts 的曲目名；数组 = 轮放的歌单） */
  bgm?: string | string[];
  /**
   * 分阶段的胜负条件和提示【新】（lolo 2026-11-25：多阶段的关卡只显示当前这一步）。
   * 按剧本标志随时重算：win / lose 各取最后一个满足 if / unless 且写了这一项的条目（空串 = 这一阶段不显示），
   * hint 把所有满足条件的条目都列出来（一条条互不相干的提示，各自用 if / unless 管什么时候显示）；
   * 显示成「胜利条件：」「失败条件：」「提示：」几行，内容一变（剧情演完以后）就弹出新的条件。
   * 写了 goals 的关卡剧本里不能再用 ["objective", …]。
   */
  goals?: PackGoalJson[];
  units: PackUnitJson[];
  script: PackBlockJson[];
  /** AI 优先轮着用的技能：单位 id → 技能 id（老虎的三招） */
  aiPrefer?: Record<string, string[]>;
}

/** 一个阶段的胜负条件（见 PackStageJson.goals）；数组 = 几行 */
export interface PackGoalJson {
  /** 这些剧本标志都已设上（写数组 = 都要） */
  if?: string | string[];
  /** 这些剧本标志都还没设上 */
  unless?: string | string[];
  win?: string | string[];
  lose?: string | string[];
  hint?: string | string[];
}

export interface PackUnitJson {
  /** 分组标签【新】：剧本指令的第一项写 "@标签" 就对组里每个人各执行一次（如 ["appear", "@连环马"]、["setAi", "@伏兵", 0]） */
  tags?: string[];
  id: string;
  /** 本包职业的字符串 id，或原版职业号 */
  class: string | number;
  side: 'player' | 'ally' | 'enemy';
  x: number;
  y: number;
  /** 0 背向右上、1 背向左上、2 面向左下、3 面向右下（同原版） */
  facing?: number;
  level: number;
  /** 本关最大体力倍率，含模板与装备；不改变其他属性，默认1。 */
  hpMultiplier?: number;
  /** 江湖快打：打倒后掉一个小药包，好汉踩上去自动回最大体力的这么多（如 0.15） */
  drop?: number;
  /** 江湖快打：头目自己的招（冲撞、跺脚，见 docs/design/15.44.md） */
  bossMoves?: import('../rules/action/engine.ts').BossMove[];
  /** 相对本场队伍平均等级的偏移（动态关卡敌人/友军）。 */
  levelOffset?: number;
  /** 明确区分借杂兵模型的头领与普通兵；省略时按职业分类。 */
  enemyRank?: 'troop' | 'leader';
  /** 开局不在场，剧本点名（appear / say）时登场 */
  hidden?: boolean;
  /** 被押送者的囚车外观；解开绑缚后移除，只影响画面。 */
  prisonCart?: boolean;
  /** 夺渡口【新】：开场守哪个渡口（stage.ferries.zones 的 name），配 AI 17 */
  ferry?: string;
  /** 观战演员：不可行动、不可成为攻击或技能的目标；仍占据自己的格子。 */
  spectator?: boolean;
  /** 只在对话里出声、不上地图：开局隐藏，say 点名时也不登场（例如景阳冈的酒家） */
  offstage?: boolean;
  /** AI 模式（§8），名字（src/rules/ai-modes.ts，如 "intercept"）或数字，默认 default（0） */
  ai?: AiRef;
  /** AI 12（守屋）的屋子范围 [x1, y1, x2, y2]（含边界）：有敌人进来之前原地驻守，进来后转为模式 0 出战 */
  guardArea?: [number, number, number, number];
  /** AI 模式 1/5/10 的目标人物（单位 id；按职业找人，所以目标的职业要唯一） */
  target?: string;
  /** AI 模式 4 先走到的格子 */
  point?: [number, number];
  /** 潜行关的哨兵【新】：警戒半径（格子步数），我方有人进来就被发现（§15.21 穆家庄夜遁） */
  watch?: number;
  /** 潜行关哨兵认得的人（职业）：他们进了警戒范围也不算被发现（黄文炳家门子认得侯健）【新】 */
  trusts?: (string | number)[];
  /** 认得的人（trusts）走进警戒范围时拦下盘问：不算被发现，但这回合剩下的行动作废（石秀探庄巡庄庄客）【新】 */
  question?: boolean;
  /** 起疑【新】（时迁盗甲）：警戒半径外、这么多格以内（同样只看正前方）看见人，先起疑一回合：转身看过去，轮到他时走过去查看；
   *  时迁的「学鼠叫」（技能 calm）能把疑心消掉。suspectSay / calmSay = 起疑、消疑时说的话（轮着说） */
  suspect?: number;
  suspectSay?: string[];
  calmSay?: string[];
  /** 会水（本关水军）：深水能走；人在水里谁都打不着，自己也不能攻击、用技能，摸上岸才行【新】（轰天雷，负责人 2026-11-28） */
  wade?: boolean;
  /** 惊醒就输【新】（时迁盗甲的徐宁、娘子）：他发现了人，或起了疑没被消掉、轮到他查看，当场判负，旁白是这句 */
  wake?: string;
  /** 伪装【新】（劫牢的顾大嫂、三打的孙立一伙）：敌人认不出、不打他；主动出手打敌人就被识破 */
  disguise?: boolean;
  /** 伪装时移动力加减【新】（负责人 2026-11-24：伪装的顾大嫂 −3，不能走太快）；去掉伪装就恢复 */
  disguiseMove?: number;
  /** 看得穿伪装【新】（劫牢的包节级）：正前方这么多格以内的伪装的人（trusts 里的职业除外）当场识破 */
  seer?: number;
  /** AI 13 巡逻的路线【新】：依次走过这些格子，走完回到第一个 */
  patrol?: [number, number][];
  /** 劝酒【新】：refuse = 头几次推辞不喝；turns = 麻翻几回合（覆盖技能的 drug）；by = 只肯喝这些职业劝的酒（别人劝一律推辞） */
  drink?: { refuse?: number; turns?: number; by?: (string | number)[]; /** 只吃了一点：挨打就醒 */ light?: boolean };
  /** 劝酒时说的话，轮着说【新】 */
  toasts?: string[];
  /** 本关临时会的技能【新】（技能 id），只在这一关有，如朱贵扮酒保会劝酒 */
  skills?: (string | number)[];
  /** 拦截追兵：这个人放走了扣几点（覆盖 escape.points）【新】 */
  escapePoints?: number;
  /** 显示的名字，不填用职业名 */
  name?: string;
  /** 各自为战的阵营号【新】（好汉聚义）：设了的人只和同号的人一伙、不看 side；参赛好汉各自一号，小头目共用 -1 */
  team?: number;
  /** 装备与物品，覆盖职业默认（7 格：武器、衣服、头饰、物品×4） */
  items?: (number | string)[];
}

export type PackTrigger =
  | 'start'
  /** 选人（["pick", …]）选完以后【新】（只身断追兵）：原版条件 3、参数 0 */
  | 'picked'
  /** 在场的敌人全部倒下（还没登场的隐藏单位不算，要等他们登场后也倒下） */
  | 'enemiesDefeated'
  /** 本关全部敌人战败，包含尚未登场的隐藏增援。 */
  | 'allEnemiesDefeated'
  /** 同 enemiesDefeated，但被蒙汗药麻翻、还睡着的敌人不算【新】（杯酒救铁牛） */
  | 'awakeEnemiesDefeated'
  /** enemyPhase【新】：第 turn 回合的敌军回合开始时触发（敌人行动之前；破高廉作法，招出来的当回合就动） */
  /** turn 写 [从, 到]【新】：从第「从」回合到第「到」回合，每回合开始（或敌军回合开始）都检查一次，默认第一次条件满足时执行一次；区块写 repeat: true 时每回合都可以再执行 */
  | { turn: number | [number, number]; enemyPhase?: boolean }
  | { dead: string }
  /** 进入区域；写数组时这几个人都到了区域里才触发 */
  /** label：这个区域算过关目标、在地图上标出时旁边写的字（默认「撤退」，教学关写「目标」「将台」） */
  /** enter: "player" = 我方任何一个在场的人进去都算【新】；"ours" = 我方或友军【新】；"all" = 在场的我方全都进去才算【新】 */
  | { enter: string | string[]; area: [number, number, number, number]; label?: string; /** 回合结束（敌方行动完、下回合开始前）人还在里面才触发【新】 */ atTurnEnd?: boolean; /** 走路时路过区域里任何一格就触发，不必停在里面（射虎的窝弓）【新】 */ pass?: boolean } /* 可配 if / unless：标志不满足时不触发，也不在地图上标出 */
  /** 在场我方走到这个人身边（相邻一格）；by 可限定为指定角色 */
  | { near: string; by?: string; playerPhase?: boolean; /** 几格以内算走近（默认 1）【新】 */ range?: number; /** 友军走近也算【新】 */ ours?: boolean; /** 回合结束（敌方行动完、下回合开始前）还在身边才触发【新】 */ atTurnEnd?: boolean }
  /** 剧本标志设上时（["flag", 名字] 或 ["choice", ...] 选中某项） */
  | { flag: string }
  /** 这种职业（包里职业 id 或原版职业号）的敌人倒下了至少 count 个（默认 1）【新】（呼延灼挂帅：打倒 8 匹连环马），可配 if / unless */
  | { killed: string | number; count?: number }
  /** 我方（不算观战的人）倒下了至少这么多人【新】（呼延灼挂帅：阵亡到 4 人就输），可配 if / unless */
  | { fallen: number }
  /** 目标生命低于最大值的 below%（可配 if / unless）；spare = 区块没执行时这人挨打至少留 1 点体力，不会在触发前被一下打死 */
  | { hp: string; below: number; spare?: boolean }
  /** 出手之后：用过全部 skills，或累计出手 count 次 */
  | { used: string; skills?: string[]; count?: number }
  /** 这个人刚做了某个操作（教学关，§15.26）：只看操作发生那一刻，可配 if / unless */
  | { did: string; action: import('../formats/pas.ts').DidAction; /** action 为 item 时只认用了这件道具（包里道具 id）【新】 */ item?: string };

/**
 * 指令（数组，第一项是名字）：
 * ["narrate", 文字] 旁白；["say", 单位, 文字] 对白；["appear", 单位] 登场（["appear", 单位, {near: 另一个人}]：登场在那人身边；{at: [x, y]}：登场在这一格）；["leave", 单位] 退场（之后 appear / say 点名时再登场）；["move", 单位, x, y] 走过去；
 * ["objective", 文字] 胜负条件；["turnLimit", n]；["victory", 文字] 过关；["defeat", 文字] 失败；
 * ["setEquip", 单位, 格号, 道具（0 = 卸掉）]；["transform", 单位, 职业, 新名字（可省）] 换成另一个职业（样子、属性、头像都换，血气回满）；["buff", 单位, 属性, {"pct"|"add", "turns"}]；["sound", 原版音效名]；["flag", 名字] 设剧本标志（配合区块的 if / unless）；
 * ["show", 单位, 站在谁身边（可省）] 已倒下 / 退场的人临时回到地图上（只放画面，不复活，战后对话用）；["hide", 单位] 收起；
 * ["portrait", 职业, 头像文件或原版职业号] 本关里这个职业改用包里另一张头像（空串恢复，只放画面，如武松扮行者）；
 * ["shoot", 单位, x, y, 落点文字] / ["shoot", 单位, 目标单位, 落点文字] 剧情射箭（只有动画声音，不结算伤害或耗气；末尾加 {cannon: true} = 放火炮：用这人的火炮技能动作，落点爆炸，轰天雷开场三炮【新】）；
 * ["approach", 单位, 目标] 走到目标身边一格（自动挑空格，走不到就不动）；
 * ["capture", 单位] 擒获并押离战场（退出敌方、绑住退场，不代表归顺、不复活）；
 * ["defect", 单位, 阵营] 换阵营（player / ally / enemy，如黄信归降）；
 * ["bind", 单位] 绑住（不能行动，直到 cleanse）；["cleanse", 单位] 解开绑缚、昏迷、中毒和减益，本回合马上能行动
 * ["choice", 提示, [选项文字, 标志], ...] 剧情选项（必须是区块最后一条）：玩家选一项就设那个标志，接着执行 { flag } 触发的区块；
 * ["setAi", 单位, 模式] 改 AI 模式；
 * ["bgm", 歌单 | null, {sting}] 换背景曲【新】（指令 134）：歌单写一首曲名或几首的数组（gamedata/bgm/index.json 的 tracks），null = 不换；
 *   sting = 先插播一段短曲（如三打发号）。时光倒流会跟着换回。只在关键剧情用（负责人 2026-11-25：用多了乱）；
 * ["recover", 单位, 百分比] 剧情回血：生命回到最大值的这个百分比（已经更高就不动）【新】（指令 136，呼延灼挂帅败回本阵的将领）；
 * ["wound", 单位, 百分比] 剧情受伤：生命降到最大值的这个百分比（已经更低就不动，至少留 1 点），飘「重伤」【新】（李应中箭）；
 * ["fire", [[x, y], ...], {panic, turns, spare, focus}] 放火：格子冒火，离火最近的 panic 个敌人逃窜 turns 回合（spare = 不逃的职业）；
 * ["gust", {style, radius, turns, panic, spare, x, y, focus}] 黑尘（dust）/ 怪风（wind）：区域中心（或 x, y）radius 格内的敌人逃窜 turns 回合；
 * ["stealthEnd"] 潜行结束：哨兵不再警戒，发现也不再判负；
 * ["trap", [伏兵…], {count, min, exclude, tile}] 就近摆路障、放伏兵【新】（盘陀路，指令 129）：从关卡 traps 的候选路口里挑离我方最近（至少 min 步）的 count 处
 *   堵上路障（画 tile 号地上物，["unseal", 格子] 可再打开），列出的人里没登场的从路障靠我方一侧杀出来；exclude = 跳过这些 tag 的路口；
 * ["standDown", 单位, 参数（可省）] 收手：敌人不再参战，原地不动（改成友军、不能被选中，不算敌军全灭）；参数 {reward: 身边没我方也照打倒给经验, leave: 收手后离开地图, quiet: 不飘字（一起收手时一起淡出）, goldPct: 交出击退银子的百分之几}
 */
export type PackOpJson = [string, ...unknown[]];

export interface PackBlockJson {
  on: PackTrigger;
  /** 对 enemiesDefeated / allEnemiesDefeated / near / hp / turn / flag / did 有效：还要求某个剧本标志（["flag", 名字] 设上）已经设上 / 还没设上 */
  /** 写数组时每个标志都要满足（AND）【新】 */
  if?: string | string[];
  unless?: string | string[];
  /** 配 on.turn 的 [从, 到]：区间里每回合都可以执行（相当于每回合抄一份区块）；不写只执行一次【新】 */
  repeat?: boolean;
  do: PackOpJson[];
}

/** 好汉聚义的一档人数（§15.31.1） */
export interface RoyaleSize {
  /** 参赛好汉总数（含玩家） */
  players: number;
  /** 这一档用的地图（写法同关卡 map） */
  map: PackStageJson['map'];
  radii: number[];
  shrinkEvery?: number;
  chestStart?: number;
  chestCount?: number;
  /** 小头目个数（职业按 npcs.classes 轮流） */
  npcCount?: number;
}
