// AI 模式的名字（§8）：扩展包关卡 JSON 的 units[].ai 和 ["setAi", 谁, 模式] 可以写名字，也可以照旧写数字。
// 读包时（src/packs/source.ts）和编译关卡时（src/packs/build.ts）换成数字，游戏里只用数字（与原版 ACT 同一套编号）。
// 一个数字只有一个名字；原版里行为相同的 1 / 10、2 / 6 的另一个号仍可直接写数字。

export const AI_MODES = {
  /** 0 默认：打得到就打，否则朝最近的对手走（抢囚车关改为抢车） */
  default: 0,
  /** 2 迎击：警戒半径内有对手才出动，否则原地待命 */
  intercept: 2,
  /** 3 固守：只打「移动 + 射程」内的，打不到不动 */
  hold: 3,
  /** 4 先走到 point，到了转为迎击 */
  goto: 4,
  /** 5 跟随 target，不打人（target 不写 = 主角） */
  follow: 5,
  /** 6 埋伏：开局不在地图上，对手进入警戒半径时现身 */
  ambush: 6,
  /** 7 开局隐藏，被剧本放出后按默认行动 */
  reserve: 7,
  /** 8 原地不动（剧情演员、不出手的守卫） */
  still: 8,
  /** 9 我方 / 友军伏兵：等「好！大家上！」号令 */
  awaitSignal: 9,
  /** 10 追击 target，只认目标（与 1 相同） */
  chase: 10,
  /** 11 驻守：不移动，只从原位打射程内的 */
  guard: 11,
  /** 12 守屋：guardArea 里没对手时驻守，有人进来就出战 */
  guardRoom: 12,
  /** 13 巡逻：按 patrol 路线走（潜行关），被发现后改默认 */
  patrol: 13,
  /** 14 逃跑：6 格内有对手就往远处跑，不打人 */
  flee: 14,
  /** 15 保镖：跟着 target，target 身边有对手就出手 */
  bodyguard: 15,
  /** 16 直扑 target，顺路就打 */
  rush: 16,
  /** 17 守渡 / 夺渡（白龙庙，配 ferry） */
  ferry: 17,
  /** 18 都监亲随：对方占着渡口就去夺，没有就主动进攻 */
  ferryRaider: 18,
  /** 19 炮手：守在炮位上放炮 */
  gunner: 19,
  /** 20 赶路（拦截追兵）：一心往敌逃区跑，顺路打得到人才打 */
  dash: 20,
  /** 21 单挑：只打 target，招式不波及旁人；别的 AI 不插手这一对；target 不在了改默认 */
  duel: 21,
  /** 22 连招（景阳冈老虎）：按单挑找对手，按关卡 aiPrefer 的顺序一招一招出（一扑 → 一掀 → 一剪），出完照单挑打 */
  combo: 22,
} as const;

export type AiName = keyof typeof AI_MODES;
/** 关卡 JSON 里 AI 模式的写法 */
export type AiRef = number | AiName;

const NAME_OF = new Map<number, AiName>(Object.entries(AI_MODES).map(([k, v]) => [v, k as AiName]));

/** 名字 → 数字；数字原样返回；不认识的名字抛错 */
export function aiMode(v: unknown): number {
  if (v === undefined || v === null) return 0;
  if (typeof v === 'number') return v;
  const n = (AI_MODES as Record<string, number>)[String(v)];
  if (n === undefined) throw new Error(`不认识的 AI 模式 ${JSON.stringify(v)}（可写：${Object.keys(AI_MODES).join('、')}，或数字）`);
  return n;
}

/** 数字 → 名字（没有名字的返回数字本身） */
export const aiName = (n: number): AiRef => NAME_OF.get(n) ?? n;
