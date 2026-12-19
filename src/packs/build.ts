import entryLevels from '../data/entry-levels.json' with { type: 'json' };
import { aiMode } from '../rules/ai-modes.ts';
import { enemyRank } from '../rules/enemy-level.ts';
// 扩展包载入（docs/game-design.md §15.2）：把包的职业、技能、道具接到原版数据后面，把关卡 JSON 编译成 StageInput。
// 纯 TypeScript，浏览器与 Node（测试）共用；读 JSON 和图片由调用方负责（浏览器见 src/game/packs.ts）。
import type { ActUnit } from '../formats/act.ts';
import type { DidAction, PasBlock, PasCond, PasOp, PasTrigger } from '../formats/pas.ts';
import type { StageInput } from '../rules/battle.ts';
import { Board } from '../rules/board.ts';
import type { ClassDef, GameData, SkillDef } from '../rules/data.ts';
import { loadStageMap, stageMapName, terrain, type FileSource } from '../rules/load.ts';
import { SLOT_COUNT, heroSkillNoHitMod, isHeroClass } from '../rules/data.ts';
import { levelKit } from '../rules/equipment.ts';
import { withTierFalloff } from '../rules/tier-falloff.ts';
import type { Member } from '../rules/campaign.ts';
import type { RecolorGroup } from './recolor.ts';
import { royaleInput, royaleStage } from './royale.ts';
import type { PackBlockJson, PackClassJson, PackJson, PackOpJson, PackSkillJson, PackStageJson, PackTrigger, PackUnitJson } from './types.ts';

/** 精灵图条的说明文件（tools/render-sprites.py 输出的 sprites.json） */
export interface SpriteSheetJson {
  frame: [number, number];
  anchor: [number, number];
  actions: Record<string, { front: SpriteStrip; back: SpriteStrip }>;
}
export interface SpriteStrip {
  file: string;
  frames: number;
  ms: number;
  /** 一次出手内连续播放这套动作的次数，默认 1 */
  cycles?: number;
}

/** 一个扩展包职业在画面上的样子 */
export interface PackClassLook {
  /** 图条目录（相对包目录）；借原版动画的职业为空串 */
  sheet: string;
  /** 借原版哪个职业的动画（Man.lib）；有它时 sheet / actions / idle 不用 */
  from?: number;
  /** 借原版动画时的换色（src/packs/recolor.ts） */
  recolor?: RecolorGroup[];
  /** 混搭：本职业动作号（0 走路、1 受击、2 防御，3 起出手）→ 改借哪个职业的哪个动作 */
  parts?: Map<number, LookPart>;
  /** 待机姿势用走路第 1 帧 */
  idleWalk?: boolean;
  /** 染鞋的目标色阶（parts 里 shoes 为真的动作用） */
  shoes?: { dst: [number, number]; k?: number };
  /** 动作号 → sprites.json 里的动作名：0 走路、1 受击、2 防御，3 起是各技能组的出手动作（同 Man.lib） */
  actions: string[];
  idle: string;
  head?: number;
  /** 原版 Head.lib 的序号，或包里头像图的路径（相对包目录）；null = 没有头像 */
  face: number | string | null;
}

export interface LookPart {
  from: number;
  action: number;
  recolor?: RecolorGroup[];
  shoes: boolean;
}

/** BorrowSprite.parts 的键 → 本职业动作号 */
function partAction(key: string, pack: string, cls: string): number {
  if (key === 'walk') return 0;
  if (key === 'hurt') return 1;
  if (key === 'defend') return 2;
  if (/^\d+$/.test(key)) return 3 + Number(key);
  return fail(`${pack}: 职业 ${cls} 的 parts 键 ${key} 不认识（walk / hurt / defend / 数字）`);
}

export interface PackRuntime {
  id: string;
  name: string;
  credits: string[];
  /** 并入了本包职业、技能、道具后的数据 */
  data: GameData;
  classIds: Map<string, number>;
  skillIds: Map<string, number>;
  itemIds: Map<string, number>;
  /** 包里在城镇有卖的道具（运行时道具号）：和原版装备一样按等级表换，不当剧情道具保留 */
  shopItems: Set<number>;
  /** 运行时职业号 → 画面信息 */
  looks: Map<number, PackClassLook>;
  stages: PackStageJson[];
  sheets: Record<string, SpriteSheetJson>;
}

/** 原版出手动画的帧间隔（src/game/sprites.ts ACTION_FRAME_MS）。技能命中帧按它换算 */
const ORIGINAL_FRAME_MS = 45;
/** 扩展包技能号从这里起（原版技能号到 230 左右，重制版新增技能从 1000 起） */
const PACK_SKILL_BASE = 2000;

/**
 * 把包并进原版数据。职业接在原版职业表后面（运行时编号 = 原版职业数 + 序号），道具接在道具表后面，
 * 技能号从 2000 起。字符串 id → 运行时编号记在 classIds / skillIds / itemIds，存档和剧本只认字符串 id。
 */
export function buildPack(base: GameData, pack: PackJson, stages: PackStageJson[], sheets: Record<string, SpriteSheetJson>): PackRuntime {
  const classIds = new Map<string, number>();
  const skillIds = new Map<string, number>();
  const itemIds = new Map<string, number>();
  const items = [...base.items];
  const shopItems = new Set<number>();
  for (const it of pack.items ?? []) {
    const from = base.items[it.from - 1];
    if (!from) throw new Error(`${pack.id}: 道具 ${it.id} 借的原版道具 ${it.from} 不存在`);
    const id = items.length + 1;
    const sale = it.shop ? { category: it.category ?? 2, seqA: [...it.shop, ...Array(13).fill(0)].slice(0, 13) } : {};
    const price = it.buyPrice !== undefined ? { buyPrice: it.buyPrice, sellPrice: Math.floor(it.buyPrice / 2) } : {};
    const extra = Object.fromEntries((['crit', 'maxHp', 'maxMp', 'regenHp', 'regenMp', 'healHp', 'healMp', 'moveBonus', 'range', 'poison', 'stun', 'area', 'shopTier', 'story'] as const).filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
    items.push({
      ...from, ...sale, ...price, ...extra, id, name: it.name, type: it.type ?? from.type, description: it.description ?? from.description,
      attack: it.attack ?? from.attack, defense: it.defense ?? from.defense, agility: it.agility ?? from.agility, hit: it.hit ?? from.hit,
    });
    itemIds.set(it.id, id);
    if (it.shop) shopItems.add(id);
  }
  const itemRef = (v: number | string) => (typeof v === 'number' ? v : (itemIds.get(v) ?? fail(`${pack.id}: 没有道具 ${v}`)));
  const templates = new Map<number, SkillDef>();
  for (const c of base.classes) for (const s of c?.skills ?? []) if (!templates.has(s.skillId)) templates.set(s.skillId, s);
  const classes = [...base.classes];
  const charNames = [...base.charNames];
  const looks = new Map<number, PackClassLook>();
  let nextSkill = PACK_SKILL_BASE;
  for (const c of pack.classes) {
    const id = classes.length;
    classIds.set(c.id, id);
    const face = !c.face ? null : 'file' in c.face ? c.face.file : c.face.fromHead;
    if ('fromClass' in c.sprite) {
      // 借原版职业的动画：出手动作 = 原版第几个出手动作，命中帧沿用 from 技能
      const sp = c.sprite;
      const from = sp.fromClass;
      if (!base.classes[from]) fail(`${pack.id}: 职业 ${c.id} 借的原版职业 ${from} 不存在`);
      const parts = new Map<number, LookPart>();
      for (const [key, p] of Object.entries(sp.parts ?? {})) {
        if (!base.classes[p.fromClass]) fail(`${pack.id}: 职业 ${c.id} 的 ${key} 借的原版职业 ${p.fromClass} 不存在`);
        const recolor = typeof p.recolor === 'string' ? (sp.recolors?.[p.recolor] ?? fail(`${pack.id}: 职业 ${c.id} 没有换色方案 ${p.recolor}`)) : p.recolor;
        if (p.shoes && !sp.shoes) fail(`${pack.id}: 职业 ${c.id} 的 ${key} 要染鞋，但没写 sprite.shoes`);
        parts.set(partAction(key, pack.id, c.id), { from: p.fromClass, action: p.action, recolor, shoes: !!p.shoes });
      }
      // 同一技能号（如 221 普通攻擊）在各职业里命中帧不同：先找被借职业自己的那一份（混搭的动作找那个动作的出处）
      const ownOf = (cls: number) => {
        const own = new Map(templates);
        for (const t of base.classes[cls].skills) own.set(t.skillId, t);
        return own;
      };
      const skills = c.skills.map((s) => {
        const sid = nextSkill++;
        skillIds.set(s.id, sid);
        const donor = typeof s.anim === 'number' ? (parts.get(3 + s.anim)?.from ?? from) : from;
        return packSkill(s, sid, null, ownOf(donor), null, pack.id);
      });
      classes.push(packClass(c, id, skills, itemRef));
      charNames[id] = c.name;
      looks.set(id, {
        sheet: '',
        actions: [],
        idle: '',
        from,
        recolor: sp.recolor,
        head: sp.head,
        face,
        ...(parts.size ? { parts } : {}),
        ...(sp.idle === 'walk' ? { idleWalk: true } : {}),
        ...(sp.shoes ? { shoes: sp.shoes } : {}),
      });
      continue;
    }
    const sp = c.sprite;
    const sheet = sheets[sp.sheet] ?? fail(`${pack.id}: 职业 ${c.id} 的图条 ${sp.sheet} 没有 sprites.json`);
    const anims: string[] = [];
    const skills = c.skills.map((s) => {
      const sid = nextSkill++;
      skillIds.set(s.id, sid);
      const anim = String(s.anim);
      if (!anims.includes(anim)) anims.push(anim);
      return packSkill(s, sid, anims.indexOf(anim), templates, sheet, pack.id);
    });
    for (const a of [sp.idle, sp.walk, sp.hurt, sp.defend, ...anims])
      if (!sheet.actions[a]) fail(`${pack.id}: 职业 ${c.id} 用到的动作 ${a} 不在 ${sp.sheet}/sprites.json 里`);
    classes.push(packClass(c, id, skills, itemRef));
    charNames[id] = c.name;
    looks.set(id, {
      sheet: sp.sheet,
      actions: [sp.walk, sp.hurt, sp.defend, ...anims],
      idle: sp.idle,
      head: sp.head,
      face,
    });
  }
  return {
    id: pack.id,
    name: pack.name,
    credits: pack.credits ?? [],
    data: { ...base, classes: withTierFalloff(classes, (c) => isHeroClass(c.id) || !!pack.classes.find((p) => classIds.get(p.id) === c.id)?.hero), items, charNames },
    classIds,
    skillIds,
    itemIds,
    shopItems,
    looks,
    stages: shareActionRun(stages),
    sheets,
  };
}

function fail(msg: string): never {
  throw new Error(msg);
}

/**
 * 分阶段胜负条件（stage.goals）：标志名 → 编号；标志必须在剧本里用到（设上或判断过）、或是潜行 / 伪装 / 酒席的标志，免得写错名字永远不显示。
 * 写了 goals 就不能再在剧本里用 ["objective", …]，两套条件会互相覆盖。
 */
function compileGoals(stage: PackStageJson, used: Map<string, number>, flagRef: (v: unknown) => number): StageInput['goals'] {
  if (!stage.goals?.length) return undefined;
  if (stage.script.some((b) => b.do.some((op) => op[0] === 'objective'))) fail(`${stage.id}: 写了 goals 的关卡剧本里不能再用 objective`);
  const known = new Set([...used.keys(), stage.stealth?.flag, stage.disguise?.flag, stage.banquet?.flag].filter((f): f is string => !!f));
  const list = (v: string | string[] | undefined) => (v === undefined ? [] : typeof v === 'string' ? [v] : v);
  const flags = (v: string | string[] | undefined) =>
    list(v).map((f) => (known.has(f) ? flagRef(f) : fail(`${stage.id}: goals 里的标志 ${f} 剧本里没有用到`)));
  const lines = (v: string | string[] | undefined) => (v === undefined ? undefined : list(v).filter((t) => t));
  return stage.goals.map((g) => ({
    if: flags(g.if),
    unless: flags(g.unless),
    ...(g.win !== undefined ? { win: lines(g.win) } : {}),
    ...(g.lose !== undefined ? { lose: lines(g.lose) } : {}),
    ...(g.hint !== undefined ? { hint: lines(g.hint) } : {}),
  }));
}

function packClass(c: PackClassJson, id: number, skills: SkillDef[], itemRef: (v: number | string) => number): ClassDef {
  const g = (base: number) => ({ base, growth: 100 });
  // 套模板的职业属性由 growth.ts 按模板算，这里的 base 只是占位
  const b = c.base ?? (c.tier ? { hp: 0, mp: 0, attack: 0, defense: 0, hit: 0, agility: 0, crit: 0 } : fail(`职业 ${c.id} 没写 base`));
  const items = (c.items ?? []).map(itemRef);
  while (items.length < 7) items.push(0);
  return {
    id,
    name: c.name,
    hp: g(b.hp),
    mp: g(b.mp),
    attack: g(b.attack),
    defense: g(b.defense),
    hit: g(b.hit),
    agility: g(b.agility),
    crit: g(b.crit),
    move: c.move,
    weaponType: c.weaponType ?? 0,
    goldCap: 0,
    defaultItems: items,
    skills: c.hero ? skills.map(heroPackSkill) : skills,
    ...(c.chain ? { chain: true } : {}),
    ...(c.tier ? { tier: c.tier, ...(c.tweak ? { tweak: c.tweak } : {}) } : {}),
  };
}

/**
 * 好汉的技能（负责人 2026-11-22 / 2026-11-28）：负命中折算成威力（heroSkillNoHitMod）；负必杀归 0；
 * 借敌兵远射技（如薛永 病大虫掌借教頭 劈空掌）时不继承敌兵的固定伤害系数和 AI 标记，远程打折按技能自己写的 rangedDamage
 */
function heroPackSkill(s: SkillDef): SkillDef {
  const { damageScale: _scale, volley: _volley, ...rest } = heroSkillNoHitMod(s);
  return { ...rest, critMod: Math.max(0, rest.critMod) };
}

/** 命中位置（动画的 0–1）→ 原版帧号：按 45 ms 一帧换算，BattleScene 按这个时间点结算受击 */
function hitFrame(at: number, strip: SpriteStrip) {
  return Math.max(1, Math.round((at * strip.frames * strip.ms * (strip.cycles ?? 1)) / ORIGINAL_FRAME_MS) + 1);
}

function packSkill(s: PackSkillJson, skillId: number, group: number | null, templates: Map<number, SkillDef>, sheet: SpriteSheetJson | null, pack: string): SkillDef {
  const t = templates.get(s.from) ?? fail(`${pack}: 技能 ${s.id} 借的原版技能 ${s.from} 不存在`);
  let hits = t.hits;
  if (sheet) {
    const strip = sheet.actions[String(s.anim)]?.front ?? fail(`${pack}: 技能 ${s.id} 的动作 ${s.anim} 不存在`);
    // 原版分方向的命中段（迴旋技 0–3 四个方向）保留方向结构，每个方向都按 hitAt 分段
    const dirs = [...new Set(t.hits.map((h) => h.dir))];
    const at = s.hitAt ?? [0.5];
    hits = t.hits.length
      ? dirs.flatMap((dir) => at.map((f, i) => ({ frame: hitFrame(f, strip), percent: s.hitPercent?.[i] ?? (i < at.length - 1 ? Math.floor(100 / at.length) : 100 - Math.floor(100 / at.length) * (at.length - 1)), dir })))
      : [];
  } else group = typeof s.anim === 'number' ? s.anim : t.group; // 借原版动画：原版第几个出手动作
  return {
    ...t,
    // 杂兵「遠程攻擊」的射程封顶（TROOP_REACH_CAP）只给原版杂兵；包里借 222 的技能按自己写的射程（孙立 弯弓压阵 2–6 曾被压成 2–3）
    reachCap: undefined,
    skillId,
    soundId: t.soundId ?? t.skillId,
    name: s.name,
    group: group ?? 0,
    hidden: false,
    targetShape: s.targetShape,
    chargeTarget: s.chargeTarget,
    rangedDamage: s.rangedDamage,
    castCycles: s.castCycles,
    areaOrigin: s.areaOrigin,
    areaPattern: s.areaPattern,
    ringFalloff: s.ringFalloff,
    castSpeed: s.castSpeed,
    hitFx: s.hitFx,
    arrowFx: s.arrowFx,
    pierce: s.pierce,
    power: s.power ?? t.power,
    mpCost: s.mpCost ?? t.mpCost,
    learnLevel: s.learnLevel ?? 1,
    rangeMin: s.rangeMin ?? t.rangeMin,
    rangeMax: s.rangeMax ?? t.rangeMax,
    area: s.area ?? t.area,
    stun: s.stun ?? t.stun,
    ...(s.drug ? { drug: s.drug } : {}),
    ...(s.drugText ? { drugText: s.drugText } : {}),
    ...(s.calm ? { calm: true } : {}),
    ...(s.cannon ? { cannon: true } : {}),
    ...(s.volley ? { volley: true } : {}),
    ...(s.damageScale !== undefined ? { damageScale: s.damageScale } : {}),
    ...(s.covert ? { covert: true } : {}),
    ...(s.stunFor ? { stunFor: s.stunFor } : {}),
    ...(s.vsStunned ? { vsStunned: s.vsStunned } : {}),
    ...(s.hookChain ? { hookChain: s.hookChain } : {}),
    // 借来的原版技能如果挂了好汉自身增益（HERO_SELF_BUFFS），包里的技能不跟着继承，只认自己写的
    selfBuffs: s.selfBuffs?.length ? s.selfBuffs.map((b) => ({ ...b })) : undefined,
    buffAlly: s.buffAlly || undefined,
    restoreHp: s.restoreHp || undefined,
    restoreMp: s.restoreMp || undefined,
    healRegen: s.healRegen ? { ...s.healRegen } : undefined,
    healBuffs: s.healBuffs?.length ? s.healBuffs.map((b) => ({ ...b })) : undefined,
    cure: s.cure || undefined,
    poison: s.poison ?? t.poison,
    hitMod: s.hitMod ?? t.hitMod,
    critMod: s.critMod ?? t.critMod,
    type: s.type ?? t.type,
    effect: s.effect ?? t.effect,
    effect2: s.effect2 ?? t.effect2,
    effect3: s.effect3 ?? t.effect3,
    hits: s.hits ?? hits,
  };
}

/** 关卡在剧本里的名字（Battle.name、网址 ?stage=） */
export const packStageName = (pack: string, stage: string) => `pack:${pack}/${stage}`;

/** 关卡里会出现的全部职业（开场的单位，加上剧本 transform 换成的职业），预载动画用 */
/** 选关里标「战役」还是「剧情」：有主动出手的敌人，或者要打倒敌人才过关（杯酒救铁牛开场敌人都坐着吃酒）就是战役 */
export function stageKind(stage: PackStageJson): '战役' | '剧情' {
  return stage.units.some((u) => u.side === 'enemy' && aiMode(u.ai) !== 8) || stage.script.some((b) => b.on === 'enemiesDefeated' || b.on === 'allEnemiesDefeated' || b.on === 'awakeEnemiesDefeated') ? '战役' : '剧情';
}

export function stageClasses(rt: PackRuntime, stage: PackStageJson): number[] {
  const ref = (v: unknown) => (typeof v === 'number' ? v : rt.classIds.get(String(v)));
  const list = stage.units.map((u) => ref(u.class));
  for (const b of stage.script) for (const [name, , cls] of b.do) if (name === 'transform') list.push(ref(cls));
  return [...new Set(list.filter((c): c is number => c !== undefined))];
}

/** 关卡另外要画的地上物：map.seal 第三项和剧本 trap 的路障图块（进关前一并下载）【新】 */
export function stageSealTiles(stage: PackStageJson): number[] {
  const list = (stage.map.seal ?? []).flatMap((c) => (c.length > 2 ? [c[2]!] : []));
  for (const t of stage.traps ?? []) if (t.tile !== undefined) list.push(t.tile);
  for (const b of stage.script) for (const step of b.do) if (step[0] === 'trap') { const t = (step[2] as { tile?: number } | undefined)?.tile; if (typeof t === 'number') list.push(t); }
  return [...new Set(list)];
}

/** 把关卡 JSON 编译成 StageInput：单位 → ACT 记录，剧本 → PasBlock（新指令 100 起，见 battle.ts） */
/** 关卡的棋盘（地图 + 通行，含 map.open / map.seal） */
export function stageBoard(files: FileSource, stage: PackStageJson): Board {
  const { map } = loadStageMap(files, stageMapName(stage.map)) ?? fail(`找不到地图 ${stageMapName(stage.map)}`);
  const att = terrain(files);
  const board = Board.fromMap(map, att.ground, att.upper);
  for (const [x, y] of stage.map.open ?? []) {
    if (!board.onGround(x, y)) fail(`${stage.id}: map.open (${x},${y}) 不在地面上`);
    board.blocked[y * board.width + x] = 0;
  }
  for (const [x, y] of (stage.map.seal ?? []).map(([x, y]) => [x, y])) {
    if (!board.inBounds(x, y)) fail(`${stage.id}: map.seal (${x},${y}) 出界`);
    board.blocked[y * board.width + x] = 1;
  }
  return board;
}

export function compileStage(rt: PackRuntime, stage: PackStageJson, files: FileSource, opts: { seed?: number; text?: (s: string) => string; party?: Map<number, Member>; joinLevel?: number; preset?: boolean; /** 好汉聚义：玩家选的好汉（职业号），不填随机 */ royalePick?: number; /** 好汉聚义：参赛人数 */ royalePlayers?: number } = {}): StageInput {
  // 好汉聚义：还没摆好参赛的人就先摆（网页版在载入前已经摆好，免得预载的职业和开打的不一样）
  if (stage.royale && !stage.units.some((u) => u.team !== undefined)) stage = royaleStage(rt, stage, files, { pick: opts.royalePick, players: opts.royalePlayers, seed: opts.seed, text: opts.text });
  const board = stageBoard(files, stage);
  // 选关预设只用于新建试玩，不覆盖正常主线存档；表里的包职业使用稳定key。
  const preset: Record<string,number> = opts.preset ? (entryLevels.levels as Record<string,Record<string,number>>)[`${rt.id}/${stage.id}`] ?? {} : {};
  if (opts.preset) {
    const party = new Map(opts.party);
    for(const unit of stage.units.filter(u=>u.side==='player')) {
      const id=typeof unit.class==='number'?unit.class:rt.classIds.get(unit.class)!;
      const level=preset[String(unit.class)];
      if(level===undefined)continue;
      const old=party.get(id);
      const slots=[...rt.data.classes[id].defaultItems];levelKit(rt.data,rt.data.classes[id],level,slots);party.set(id,{...old,classId:id,level,exp:0,slots,forge:[]});
    }
    opts={...opts,party};
  }
  const units = stage.units.map((u, i) => actUnit(rt, u, i));
  // AI 目标 / 目标点（模式 1、5、10 追人跟人，模式 4 先走到某格）【新】
  stage.units.forEach((u, i) => {
    if (u.target !== undefined) {
      const t = stage.units.findIndex((x) => x.id === u.target);
      if (t < 0) fail(`${stage.id}: 单位 ${u.id} 的 target ${u.target} 不存在`);
      if (units.filter((x) => x.type === units[t].type).length > 1) fail(`${stage.id}: ${u.id} 的 target ${u.target} 职业不唯一`);
      units[i].extra[0] = units[t].type;
    }
    if (u.point) { units[i].extra[1] = u.point[0]; units[i].extra[2] = u.point[1]; }
    if (u.patrol?.length && !u.point) { units[i].extra[1] = u.patrol[0][0]; units[i].extra[2] = u.patrol[0][1]; }
  });
  if(opts.preset)units.forEach((u,i)=>{if(u.side==='player'&&preset[String(stage.units[i].class)]!==undefined)u.level=preset[String(stage.units[i].class)];});
  if (stage.dynamicLevels) {
    const levels = units.filter(u => u.side === 'player').map(u => opts.party?.get(u.type)?.level).filter((n): n is number => n !== undefined);
    const level = levels.length ? Math.round(levels.reduce((a,b) => a+b,0)/levels.length) : opts.joinLevel || Math.round(units.filter(u=>u.side==='player').reduce((a,u)=>a+u.level,0)/Math.max(1, units.filter(u=>u.side==='player').length));
    units.forEach((u,i) => {
      if (u.side === 'player') u.level = opts.party?.get(u.type)?.level ?? level;
      else if (u.level > 1) u.level = Math.max(1, level + (stage.units[i].levelOffset ?? (u.side === 'enemy' ? -1 : 0)));
    });
  } else if (opts.party) {
    // A story's authored level must not silently promote an existing member or erase experience.
    for (const u of units) if (u.side === 'player' && opts.party.has(u.type)) u.level = opts.party.get(u.type)!.level;
  }
  // 新入队只按本场已有战斗好汉的均级确定一次，不能再被全局joinLevel二次抬高。
  const existing = units.filter(u=>u.side==='player' && !stage.units[u.index].spectator && !stage.units[u.index].prisonCart && rt.data.classes[u.type].skills.length && opts.party?.has(u.type)).map(u=>opts.party!.get(u.type)!.level);
  const localJoin = existing.length ? Math.round(existing.reduce((a,b)=>a+b,0)/existing.length) : opts.joinLevel;
  if (opts.party?.size && localJoin) for (const u of units) if(u.side==='player'&&!opts.party.has(u.type)) u.level=localJoin;
  // 先确定动态等级，再生成默认配装；已有队员装备仍由 party 继承。
  kitPlayers(rt, stage, units, files);
  const byId = new Map(stage.units.map((u, i) => [u.id, { json: u, act: units[i] }]));
  if (byId.size !== stage.units.length) fail(`${stage.id}: 单位 id 重复：${stage.units.filter((u, i) => stage.units.findIndex((v) => v.id === u.id) !== i).map((u) => u.id).join('、')}`);
  const unitRef = (id: unknown) => byId.get(String(id)) ?? fail(`${stage.id}: 没有单位 ${String(id)}`);
  /** 触发条件按角色号找人，所以同一职业只能有一个人当触发对象 */
  const charOf = (id: string) => {
    const u = unitRef(id).act;
    if (units.filter((x) => x.type === u.type).length > 1) fail(`${stage.id}: 单位 ${id} 的职业不唯一，不能用作触发条件`);
    return u.type;
  };
  const skillRef = (id: unknown) => rt.skillIds.get(String(id)) ?? fail(`${stage.id}: 没有技能 ${String(id)}`);
  const classRef = (v: unknown) => (typeof v === 'number' ? v : (rt.classIds.get(String(v)) ?? fail(`${stage.id}: 没有职业 ${String(v)}`)));
  const flagIds = new Map<string, number>();
  const flagRef = (v: unknown) => flagIds.get(String(v)) ?? flagIds.set(String(v), flagIds.size + 1).get(String(v))!;
  const blocks = expandScript(stage).map((b, i) => compileBlock(b, i, { flagRef, charOf, classRef, unitRef, skillRef, hasUnit: (id) => byId.has(id), traps: stage.traps, tidBase: `${rt.id}/${stage.id}`, itemRef: (v) => (typeof v === 'number' ? v : (rt.itemIds.get(String(v)) ?? fail(`${stage.id}: 没有道具 ${String(v)}`))) }));
  const idx = (id: unknown) => unitRef(id).act.index;
  const cell = ([x, y]: [number, number]) => ({ x, y });
  const sg = stage.siege;
  const siege: StageInput['siege'] = sg && {
    gates: sg.gates.map((g) => ({ door: idx(g.door), cells: g.cells.map(cell), guards: g.guards.map(idx), inner: g.inner.map(cell), name: g.name, ...(g.flag ? { flag: flagRef(g.flag) } : {}) })),
    hp: sg.hp, wallY: sg.wallY, carts: sg.carts.map(cell), cartGuards: sg.cartGuards.map((l) => l.map(idx)),
    ...(sg.snare ? { snare: { skills: sg.snare.skills.map(skillRef), pct: sg.snare.pct, spare: sg.snare.spare.map(classRef) } } : {}),
  };
  const fy = stage.ferries;
  const ferryIdx = (name: string) => { const k = fy?.zones.findIndex((z) => z.name === name) ?? -1; return k >= 0 ? k : fail(`${stage.id}: 没有渡口 ${name}`); };
  const ferries: StageInput['ferries'] = fy && {
    zones: fy.zones.map((z) => ({ name: z.name, x1: z.rect[0], y1: z.rect[1], x2: z.rect[2], y2: z.rect[3] })),
    radius: fy.radius ?? 6, hold: fy.hold ?? 3, spawn: fy.spawn ?? [1, 2],
    pools: { ours: fy.pools.ours.map((l) => l.map(idx)), enemy: fy.pools.enemy.map((l) => l.map(idx)) },
    waves: fy.waves.map((w) => ({ at: w.at, name: w.name, units: w.units.map(idx), flag: flagRef(w.flag) })),
    bind: Object.fromEntries(stage.units.flatMap((u, i) => (u.ferry ? [[i, ferryIdx(u.ferry)]] : []))),
    heldFlags: (fy.held ?? []).map((h) => ({ n: h.n, flag: flagRef(h.flag) })),
    ...(fy.revive ? { revive: fy.revive } : {}),
    ...(fy.allHeld?.length ? { allHeld: fy.allHeld.map(idx) } : {}),
    ...(fy.dispatch ? { dispatch: { by: idx(fy.dispatch.by), n: fy.dispatch.n, ...(fy.dispatch.then ? { then: fy.dispatch.then } : {}) } } : {}),
  };
  const cart: StageInput['cart'] = stage.cart && {
    uid: idx(stage.cart.unit),
    route: expandRoute(stage.cart.route, stage.id),
    forward: stage.cart.forward ?? 3,
    back: stage.cart.back ?? 1,
    flag: flagRef(stage.cart.flag),
    ...(stage.cart.label ? { label: stage.cart.label } : {}),
  };
  if (cart && (units[cart.uid].x !== cart.route[0].x || units[cart.uid].y !== cart.route[0].y)) fail(`${stage.id}: 囚车 ${stage.cart!.unit} 不在路线起点`);
  if (cart) for (const c of cart.route) if (!board.passable(c.x, c.y)) fail(`${stage.id}: 囚车路线 (${c.x},${c.y}) 走不通`);
  const ez = stage.escape;
  const escape: StageInput['escape'] = ez && {
    x1: Math.min(ez.area[0], ez.area[2]), y1: Math.min(ez.area[1], ez.area[3]), x2: Math.max(ez.area[0], ez.area[2]), y2: Math.max(ez.area[1], ez.area[3]),
    ...(ez.label ? { label: ez.label } : {}),
    points: Object.fromEntries(stage.units.flatMap((u, i) => {
      if (u.side !== 'enemy') return [];
      if (u.escapePoints !== undefined) return [[i, u.escapePoints]];
      const hit = Object.entries(ez.points ?? {}).find(([k]) => classRef(/^\d+$/.test(k) ? Number(k) : k) === units[i].type);
      return hit ? [[i, hit[1]]] : [];
    })),
    base: ez.base ?? 1, limit: ez.limit, lose: ez.lose,
    ...(ez.hold?.length ? { hold: ez.hold.map(cell) } : {}),
  };
  const goals = compileGoals(stage, flagIds, flagRef);
  const aiPrefer: Record<number, number[]> = {};
  for (const [uid, list] of Object.entries(stage.aiPrefer ?? {})) aiPrefer[charOf(uid)] = list.map(skillRef);
  const names: Record<number, string> = {};
  stage.units.forEach((u, i) => u.name && (names[i] = u.name));
  const clearGold = stage.pov ? 0 : stage.rewards?.gold;
  return { name: packStageName(rt.id, stage.id), board, units, blocks, data: rt.data, seed: opts.seed, text: opts.text, aiPrefer, names, hpMultipliers: Object.fromEntries(stage.units.flatMap((u, i) => u.hpMultiplier === undefined ? [] : [[i, u.hpMultiplier]])), ...(stage.units.some((u) => u.drop) ? { actionDrops: Object.fromEntries(stage.units.flatMap((u, i) => u.drop ? [[i, u.drop]] : [])) } : {}), ...(stage.units.some((u) => u.bossMoves?.length) ? { actionBoss: Object.fromEntries(stage.units.flatMap((u, i) => u.bossMoves?.length ? [[i, u.bossMoves]] : [])) } : {}), spectators: stage.units.flatMap((u, i) => u.spectator ? [i] : []), prisonCarts: stage.units.flatMap((u, i) => u.prisonCart ? [i] : []), clearGold, watchers: Object.fromEntries(stage.units.flatMap((u, i) => u.watch === undefined ? [] : [[i, u.watch]])), watchTrust: Object.fromEntries(stage.units.flatMap((u, i) => u.trusts?.length ? [[i, u.trusts.map(classRef)]] : [])), watchQuestion: stage.units.flatMap((u, i) => u.question ? [i] : []), patrols: Object.fromEntries(stage.units.flatMap((u, i) => u.patrol?.length ? [[i, u.patrol.map(([x, y]) => ({ x, y }))]] : [])), ...(stage.stealth ? { stealth: { lose: stage.stealth.lose, ...(stage.stealth.flag ? { flag: flagRef(stage.stealth.flag) } : {}), ...(stage.stealth.walls ? { walls: true } : {}), ...(stage.stealth.hide?.length ? { hide: stage.stealth.hide } : {}) } } : {}), suspects: Object.fromEntries(stage.units.flatMap((u, i) => u.suspect || u.wake ? [[i, { r: u.suspect ?? 0, ...(u.suspectSay?.length ? { say: u.suspectSay } : {}), ...(u.calmSay?.length ? { calm: u.calmSay } : {}), ...(u.wake ? { wake: u.wake } : {}) }]] : [])), enemyRanks: stage.cuju || stage.royale ? {} : Object.fromEntries(units.filter(u=>u.side==='enemy' && aiMode(stage.units[u.index].ai)!==8 && !stage.units[u.index].spectator).map(u=>[u.index,stage.units[u.index].enemyRank ?? enemyRank(u.type)])), party: opts.party, ...(stage.map.seal?.length ? { sealed: stage.map.seal.map(([x, y, tile]) => ({ x, y, ...(tile !== undefined ? { tile } : {}) })) } : {}), ...(stage.cuju ? { cuju: stage.cuju } : {}), ...(stage.royale ? { royale: royaleInput(rt, stage) } : {}), ...(stage.units.some((u) => u.disguise || u.seer) ? { disguise: { units: stage.units.flatMap((u, i) => u.disguise ? [i] : []), seers: Object.fromEntries(stage.units.flatMap((u, i) => u.seer ? [[i, u.seer]] : [])), moves: Object.fromEntries(stage.units.flatMap((u, i) => u.disguiseMove ? [[i, u.disguiseMove]] : [])), ...(stage.disguise?.flag ? { flag: flagRef(stage.disguise.flag) } : {}), ...(stage.disguise?.cover ? { cover: { uid: idx(stage.disguise.cover.unit), range: stage.disguise.cover.range } } : {}) } } : {}), ...(stage.banquet ? { banquet: { flag: flagRef(stage.banquet.flag), sight: stage.banquet.sight ?? 2 } } : {}), toasts: Object.fromEntries(stage.units.flatMap((u, i) => u.toasts?.length ? [[i, u.toasts]] : [])), extraSkills: Object.fromEntries(stage.units.flatMap((u, i) => u.skills?.length ? [[i, u.skills.map(skillRef)]] : [])), drinks: Object.fromEntries(stage.units.flatMap((u, i) => u.drink ? [[i, { refuse: u.drink.refuse ?? 0, turns: u.drink.turns, by: u.drink.by?.map(classRef), ...(u.drink.light ? { light: true } : {}) }]] : [])), ...(goals ? { goals } : {}), ...(siege ? { siege } : {}), ...(stage.towers ? { towers: { cells: stage.towers.cells.map(cell), bonus: stage.towers.bonus } } : {}), ...(cart ? { cart } : {}), ...(ferries ? { ferries } : {}), ...(escape ? { escape } : {}), ...(stage.units.some((u) => u.wade) ? { waders: stage.units.flatMap((u, i) => u.wade ? [i] : []) } : {}), ...(stage.cannons?.length ? { cannons: stage.cannons.map((c) => ({ ...cell(c.at), ...(c.gunner !== undefined ? { gunner: idx(c.gunner) } : {}) })) } : {}) };
}

/** 外传默认配装按每个人自己的等级；包自带装备和 gearAt:none 剧情例外保留。 */
function kitPlayers(rt: PackRuntime, stage: PackStageJson, units: ActUnit[], files: FileSource): void {
  if (stage.gearAt === 'none') return;
  const custom = new Set([...rt.itemIds.values()].filter((id) => !rt.shopItems.has(id)));
  for (const u of units) {
    // 好汉聚义：对手好汉也按等级表配装（药在开打时清掉）
    const team = stage.units[u.index].team;
    if (u.side !== 'player' && !(stage.royale && team !== undefined && team >= 0)) continue;
    const cls = rt.data.classes[u.type];
    if (!cls) continue;
    const slots = cls.defaultItems.slice();
    while (slots.length < SLOT_COUNT) slots.push(0);
    u.items.forEach((id, k) => id && (slots[k] = id));
    levelKit(rt.data, cls, u.level, slots, (id) => custom.has(id));
    u.items = slots;
  }
}

function actUnit(rt: PackRuntime, u: PackUnitJson, index: number): ActUnit {
  const type = typeof u.class === 'number' ? u.class : (rt.classIds.get(u.class) ?? fail(`没有职业 ${u.class}`));
  const items = (u.items ?? []).map((v) => (typeof v === 'number' ? v : (rt.itemIds.get(v) ?? fail(`没有道具 ${v}`))));
  while (items.length < 7) items.push(0);
  const ai = aiMode(u.ai);
  return {
    index,
    type,
    group: index + 1, // 剧本用 1000 + 编组号点名（同职业的几个人也分得开）
    side: u.side,
    facing: u.facing ?? 2,
    x: u.x,
    y: u.y,
    level: u.level,
    flags: (ai << 8) | (u.hidden || u.offstage ? 1 : 0),
    // AI 12 守屋：屋子范围借 ACT 的目标 / 目标点字段存（目标 = x2 << 8 | y2，目标点 = x1, y1）
    extra: u.guardArea ? [(u.guardArea[2] << 8) | u.guardArea[3], u.guardArea[0], u.guardArea[1]] : [0, 0, 0],
    items,
    raw: [],
  };
}

interface Refs {
  flagRef: (name: unknown) => number;
  charOf: (id: string) => number;
  classRef: (v: unknown) => number;
  unitRef: (id: unknown) => { json: PackUnitJson; act: ActUnit };
  skillRef: (id: unknown) => number;
  itemRef: (v: unknown) => number;
  /** 关卡里有没有这个 id 的单位 */
  hasUnit?: (id: string) => boolean;
  /** 关卡的路障候选路口（stage.traps，指令 129 用） */
  traps?: PackStageJson['traps'];
  /** 多语言编号前缀「包/关卡」（§10.3）：剧本步骤末尾的 "#n" 编成「包/关卡#n」 */
  tidBase?: string;
}

/** 步骤（或剧情选项）末尾的多语言编号 "#n"（§10.3）：拿掉并返回编号 */
export const LINE_ID = /^#\d+$/;
/**
 * 剧本简写【新】（可维护性改进第 1 条，负责人 2026-11-29；§15.2「剧本简写」），编译前展开成普通区块，引擎不用改：
 * - on.turn 写 [从, 到]：区间里每回合抄一份区块。没写 repeat 的只执行一次：每份都加一个内部标志，执行时设上，其余几份就不再执行。
 * - 指令第一项写 "@标签"：对 units[].tags 含这个标签的每个人各写一条（按 units 里的先后）。
 */
export function expandScript(stage: PackStageJson): PackBlockJson[] {
  const tagged = new Map<string, string[]>();
  for (const u of stage.units) for (const t of u.tags ?? []) tagged.set(t, [...(tagged.get(t) ?? []), u.id]);
  const expandOps = (ops: PackOpJson[]) =>
    ops.flatMap((step) => {
      const who = step[1];
      if (typeof who !== 'string' || !who.startsWith('@')) return [step];
      const ids = tagged.get(who.slice(1)) ?? fail(`${stage.id}: 没有带标签 ${who.slice(1)} 的单位`);
      return ids.map((id) => [step[0], id, ...step.slice(2)] as PackOpJson);
    });
  const out: PackBlockJson[] = [];
  stage.script.forEach((b, i) => {
    const on = b.on;
    const range = typeof on === 'object' && 'turn' in on && Array.isArray(on.turn) ? on.turn : undefined;
    if (b.repeat && !range) fail(`${stage.id}: 第 ${i} 个区块：repeat 只能配 on.turn 的 [从, 到]`);
    const ops = expandOps(b.do);
    if (!range) return void out.push(ops === b.do ? b : { ...b, do: ops });
    const [from, to] = range;
    if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from)) fail(`${stage.id}: 第 ${i} 个区块：on.turn 的 [从, 到] 写错了`);
    const once = `$once${i}`;
    for (let t = from; t <= to; t++) {
      const copy: PackBlockJson = { ...b, on: { ...(on as object), turn: t } as PackTrigger, do: ops };
      delete copy.repeat;
      if (!b.repeat) {
        copy.unless = [...(b.unless === undefined ? [] : typeof b.unless === 'string' ? [b.unless] : b.unless), once];
        copy.do = [['flag', once], ...ops];
      }
      out.push(copy);
    }
  });
  return out;
}

function takeLineId(step: unknown[]): string | undefined {
  const last = step[step.length - 1];
  if (step.length > 1 && typeof last === 'string' && LINE_ID.test(last)) return (step.pop() as string).slice(1);
  return undefined;
}

const NARRATOR = 0xffffffff;
const DID_ACTIONS: DidAction[] = ['move', 'attack', 'skill', 'flank', 'defend', 'guard', 'counter', 'rest', 'item', 'give', 'drunk', 'refuse', 'wake', 'stunned'];

/** if / unless 写成数组时：每个标志都要设上 / 都没设（AND）【新】 */
function flagConds(b: PackBlockJson, r: Refs): PasCond[] {
  const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  return [...list(b.if).map((f) => ({ type: 100, arg: r.flagRef(f) })), ...list(b.unless).map((f) => ({ type: 101, arg: r.flagRef(f) }))];
}
const andAll = (cs: PasCond[]): PasCond => cs.reduce((a, c) => ({ op: 'and', a, b: c }));

function compileBlock(b: PackBlockJson, index: number, r: Refs): PasBlock {
  const on = b.on;
  let trigger: PasTrigger;
  let cond: PasBlock['cond'] = { type: 0, arg: 0 };
  if (on === 'start') trigger = { kind: 'turn', turn: 0 };
  else if (on === 'picked') trigger = { kind: 'cond' }, cond = { type: 3, arg: 0 };
  else if (on === 'enemiesDefeated' || on === 'allEnemiesDefeated' || on === 'awakeEnemiesDefeated') {
    trigger = { kind: 'cond' };
    cond = on === 'allEnemiesDefeated' ? { type: 102, arg: 0 } : { type: 1, arg: on === 'awakeEnemiesDefeated' ? 0xfe : 0xff }; // 102 含隐藏增援；原版 1/0xFF 只数在场敌人
    // if / unless：再要求剧本标志设上（条件 100）/ 没设（条件 101）【新】
    cond = andAll([cond, ...flagConds(b, r)]);
  }
  else if ('killed' in on || 'fallen' in on) {
    // killed【新】：这种职业的敌人倒下了至少 count 个；fallen【新】：我方倒下了至少这么多人（呼延灼挂帅），可配 if / unless
    trigger = { kind: 'cond' };
    cond = andAll(['killed' in on ? { type: 104, arg: r.classRef(on.killed), n: on.count ?? 1 } : { type: 105, arg: 0, n: on.fallen }, ...flagConds(b, r)]);
  }
  else if ('flag' in on) {
    // 剧本标志设上时（剧情选项的分支）【新】
    trigger = { kind: 'cond' };
    cond = andAll([{ type: 100, arg: r.flagRef(on.flag) }, ...flagConds(b, r)]);
  }
  else if ((b.if !== undefined || b.unless !== undefined) && !('killed' in on) && !('fallen' in on) && !('near' in on) && !('hp' in on) && !('turn' in on) && !('did' in on) && !('enter' in on)) fail(`第 ${index} 个区块：if / unless 只能配 enemiesDefeated / allEnemiesDefeated / near / hp / turn / flag / did / enter`);
  else if ('turn' in on) trigger = { kind: 'turn', turn: (typeof on.turn === 'number' ? on.turn : fail(`第 ${index} 个区块：回合区间没展开`)) - 1, ...(b.if !== undefined || b.unless !== undefined ? { flagged: true } : {}), ...(on.enemyPhase ? { enemyPhase: true } : {}) };
  // dead 写单位 id；没有这个单位时当职业名（劫牢带枷的解珍：换了职业也要判负）【新】
  else if ('dead' in on) trigger = { kind: 'death', char: r.hasUnit?.(on.dead) === false ? r.classRef(on.dead) : r.charOf(on.dead) };
  else if ('enter' in on) {
    const [x1, y1, x2, y2] = on.area;
    // enter: "player"：我方任何一个在场的人走进去都算（智取无为军的探查点、放火点）【新】
    // enter: "ours"：我方、友军任何一个进去都算（神兵困公明：好汉杀到高廉跟前）【新】
    // enter: "all"：在场的我方全都进去才算【新】（呼延灼挂帅：全员退进水寨）
    const anyone = on.enter === 'player' || on.enter === 'ours' || on.enter === 'all';
    const who = anyone ? [0] : Array.isArray(on.enter) ? on.enter.map(r.charOf) : [r.charOf(on.enter)];
    trigger = { kind: 'area', char: who[0], x1, y1, x2, y2, ...(anyone ? { side: on.enter === 'ours' ? 'ours' as const : on.enter === 'all' ? 'all' as const : 'player' as const } : {}), ...(who.length > 1 ? { chars: who } : {}), ...(b.if !== undefined || b.unless !== undefined ? { flagged: true } : {}), ...(on.label ? { label: on.label } : {}), ...(on.atTurnEnd ? { atTurnEnd: true } : {}), ...(on.pass ? { pass: true } : {}) };
  } else if ('near' in on) {
    const target = r.unitRef(on.near).act;
    trigger = { kind: 'near', char: target.type, uid: target.index, ...(on.by ? { by: r.charOf(on.by) } : {}), ...(on.playerPhase ? { playerPhase: true } : {}), ...(on.atTurnEnd ? { atTurnEnd: true } : {}), ...(on.range ? { range: on.range } : {}), ...(on.ours ? { ours: true } : {}) };
  } else if ('hp' in on) {
    const target = r.unitRef(on.hp).act;
    trigger = { kind: 'hp', char: target.type, uid: target.index, below: on.below, ...(on.spare ? { spare: true } : {}) };
  } else if ('did' in on) {
    if (!DID_ACTIONS.includes(on.action)) fail(`第 ${index} 个区块：did 的操作只能是 ${DID_ACTIONS.join(' / ')}`);
    const who = r.unitRef(on.did).act;
    trigger = { kind: 'did', char: who.type, uid: who.index, action: on.action, ...(on.item !== undefined ? { item: r.itemRef(on.item) } : {}) };
  }
  else trigger = { kind: 'used', char: r.charOf(on.used), skills: on.skills?.map(r.skillRef), count: on.count };
  if (trigger.kind === 'near' || trigger.kind === 'hp' || trigger.kind === 'did' || (trigger.kind === 'area' && trigger.flagged) || (trigger.kind === 'turn' && trigger.flagged)) {
    // near / hp 的 if / unless【新】：触发时还要求标志设上 / 没设（攻破清风寨：秦明第一次劝不动，黄信伤重后再劝才降）
    const conds = flagConds(b, r);
    if (conds.length) cond = andAll(conds);
  }
  const ops: PasOp[] = [];
  const op = (code: number, value = 0, extra: Partial<PasOp> = {}) => ops.push({ op: code, flag: code < 24 ? 0 : null, value, ...extra });
  const select = (id: unknown) => op(12, 1000 + r.unitRef(id).act.group);
  for (const raw of b.do) {
    const step = [...raw];
    const lid = takeLineId(step);
    const before = ops.length;
    const [name, ...a] = step;
    switch (name) {
      case 'narrate':
        op(12, NARRATOR);
        op(13, 0, { text: String(a[0]) });
        break;
      case 'say':
        if (r.unitRef(a[0]).json.offstage) op(12, 1000 + r.unitRef(a[0]).act.group, { quiet: true });
        else select(a[0]);
        op(13, 0, { text: String(a[1]) });
        break;
      case 'appear': {
        // ['appear', 谁, {near: 另一个人}]：登场在那个人身边最近的空格（挠钩手从林子里窜出来钩人）【新】
        const near = (a[1] as { near?: unknown } | undefined)?.near;
        // ['appear', 谁, {ring: [4, 7]}]：在离我方 / 友军 4–7 步的空格里随机冒出来（飞天神兵突然杀出）【新】
        const ring = (a[1] as { ring?: [number, number] } | undefined)?.ring;
        // ['appear', 谁, {at: [x, y]}]：在这一格登场（退场过的人换个地方再进来，夜斧松鹤轩李逵夜里从侧门进观）【新】
        const at = (a[1] as { at?: [number, number] } | undefined)?.at;
        // ['appear', 谁, {near: 另一个人, ring: [2, 4]}]：在离那个人 2–4 步的空格里随机冒出来（高廉身边的护法神兵散开站）【新】
        // ['appear', 谁, {cartAhead: [k, dx, dy]}]：在囚车前方第 k 格（沿 cart.route）再偏 (dx, dy) 的格子登场（法场：看宋江在哪，在他前面拦路）【新】
        const cartAhead = (a[1] as { cartAhead?: [number, number, number] } | undefined)?.cartAhead;
        if (cartAhead) op(12, 1000 + r.unitRef(a[0]).act.group, { args: { cartAhead: [Number(cartAhead[0]), Number(cartAhead[1] ?? 0), Number(cartAhead[2] ?? 0)] } });
        else if (ring) op(12, 1000 + r.unitRef(a[0]).act.group, { args: { ring, ...(near !== undefined ? { toward: r.unitRef(near).act.group } : {}) } });
        else if (at) op(12, 1000 + r.unitRef(a[0]).act.group, { args: { x: Number(at[0]), y: Number(at[1]) } });
        else if (near === undefined) select(a[0]);
        else op(12, 1000 + r.unitRef(a[0]).act.group, { args: { toward: r.unitRef(near).act.group } });
        break;
      }
      case 'show':
        // ['show', 谁, 站在谁身边（可省）] 剧情临时出镜：已倒下或退场的人回到地图上说话，只放画面，不复活、不改胜负（战后对话用）
        ops.push({ op: 12, flag: 1, value: 1000 + r.unitRef(a[0]).act.group, quiet: true, actor: { action: 'show', ...(a[1] !== undefined ? { near: r.charOf(String(a[1])) } : {}) } });
        break;
      case 'hide':
        // ['hide', 谁] 收起 show 叫出来的人（只放画面）
        ops.push({ op: 12, flag: 1, value: 1000 + r.unitRef(a[0]).act.group, quiet: true, actor: { action: 'hide' } });
        break;
      case 'leave':
        // 退场（原版指令 17 动作位 2）：之后再 appear / say 点名时重新登场
        // ['leave', 谁, {awake: true}]：只在他醒着时退场（麻翻、昏迷的留在原地）【新】
        // 只点名不登场（quiet）：还没出场的人退场什么也不做，不会先冒出来再消失（神兵困公明：回风返火吹散召出来的神兵）
        op(12, 1000 + r.unitRef(a[0]).act.group, { quiet: true });
        op(17, 2, (a[1] as { awake?: boolean } | undefined)?.awake ? { args: { awake: true } } : {});
        break;
      case 'move':
        // ['move', 谁, x, y, {nearest: true, steps: n}]：那一格被占了或走不到，就走到离它最近的空格（一丈青单挑：开场有人站在空场上）【新】
        select(a[0]);
        op(14, Number(a[1]));
        op(15, Number(a[2]));
        {
          // {steps: n}【新】（破高廉：高廉先往城下退两步再作法）：朝那一格走，最多走 n 步
          const mo = (a[3] ?? {}) as { nearest?: boolean; steps?: number; through?: boolean };
          // {through: true}【新】：剧情走位，被围住也穿人过去
          const margs = { ...(mo.nearest ? { nearFree: true } : {}), ...(mo.steps ? { steps: Number(mo.steps) } : {}), ...(mo.through ? { through: true } : {}) };
          op(17, 1, Object.keys(margs).length ? { args: margs } : {});
        }
        break;
      case 'objective':
        op(31, 0, { text: String(a[0]) });
        break;
      case 'turnLimit':
        op(35, Number(a[0]));
        break;
      // 选人【新】（只身断追兵）：["pick", { count, any }]；在场的主角一定留下、另选 count 人（any：主角也可选可不选，一共 count 人）；提示语是前一句旁白
      case 'pick': {
        const o = (a[0] ?? {}) as { count?: number; any?: boolean };
        op(27, 1, o.count ? { args: { count: o.count, ...(o.any ? { any: true } : {}) } } : {});
        break;
      }
      case 'victory':
        op(29, 0, { text: String(a[0] ?? '') });
        break;
      case 'transform':
        select(a[0]);
        op(102, r.classRef(a[1]), a[2] === undefined ? {} : { text: String(a[2]) });
        break;
      case 'defeat':
        op(30, 0, { text: String(a[0] ?? '') });
        break;
      case 'sound':
        op(21, 0, { text: String(a[0]) });
        break;
      case 'flag':
        // ['flag', 名字] 设上；['flag', 名字, false] 清掉【新】
        op(103, r.flagRef(a[0]), a[1] === false ? { args: { clear: true } } : {});
        break;
      case 'borrowEquip':
      case 'setEquip':
        select(a[0]);
        // borrowEquip 的格号写 "bag"：放进随身物品栏第一个空格（满了就借用最后一格），战后照样还原【新】（神兵困公明的天书）
        ops.push({ op: name === 'borrowEquip' ? 107 : 100, flag: a[1] === 'bag' && name === 'borrowEquip' ? -1 : Number(a[1]), value: a[2] === 0 ? 0 : r.itemRef(a[2]) });
        break;
      case 'bind':
        select(a[0]);
        op(105);
        break;
      case 'cleanse':
        select(a[0]);
        op(106);
        break;
      case 'approach':
        // ['approach', 谁, 走到谁身边] 自动挑一格相邻的空格走过去（目标位置事先不知道时用）【新】
        select(a[0]);
        ops.push({ op: 116, flag: null, value: 0, args: { toward: r.unitRef(a[1]).act.group } });
        break;
      case 'capture':
        // 擒获：从敌军中移除、绑住并退场；不是归顺，也不复活或额外结算经验。
        select(a[0]);
        op(115, 1, { text: 'ally' });
        op(105);
        op(17, 2);
        break;
      case 'defect': {
        // ['defect', 谁, 'player' | 'ally' | 'enemy'] 换阵营（黄信归降）【新】
        const side = String(a[1] ?? 'ally');
        if (!['player', 'ally', 'enemy'].includes(side)) fail(`第 ${index} 个区块：defect 的阵营只能是 player / ally / enemy`);
        select(a[0]);
        op(115, 0, { text: side });
        break;
      }
      case 'buff': {
        select(a[0]);
        const o = (a[2] ?? {}) as { pct?: number; add?: number; turns?: number };
        ops.push({ op: 101, flag: null, value: 0, args: { stat: String(a[1]), pct: o.pct, add: o.add, turns: o.turns } });
        break;
      }
      // 剧情演出【新】（battle.ts 指令 108–113）
      case 'face': {
        // ['face', 谁, 朝向 0–3 或 另一个人的 id]
        select(a[0]);
        if (typeof a[1] === 'string') ops.push({ op: 108, flag: null, value: 0, args: { toward: r.unitRef(a[1]).act.group } });
        else ops.push({ op: 108, flag: null, value: Number(a[1]) & 3 });
        break;
      }
      case 'shoot': {
        // 剧情射箭，不结算伤害；目标可以是装饰物所在格或人物。
        select(a[0]);
        const target = typeof a[1] === 'string';
        if (!target && (!Number.isInteger(a[1]) || !Number.isInteger(a[2]) || Number(a[1]) < 0 || Number(a[2]) < 0)) fail(`第 ${index} 个区块：shoot 目标坐标必须是非负整数`);
        // 最后一项可以是选项 { cannon: true }：放火炮（轰天雷开场三炮）
        const opts = a[target ? 3 : 4] as { cannon?: boolean } | undefined;
        ops.push({ op: 117, flag: null, value: 0, text: String(a[target ? 2 : 3] ?? ''), args: { ...(target ? { toward: r.unitRef(a[1]).act.group } : { x: Number(a[1]), y: Number(a[2]) }), ...(opts?.cannon ? { cannon: true } : {}) } });
        break;
      }
      case 'act': {
        // ['act', 谁, 'attack' | 'hurt' | 'defend', 朝向谁（可省）]
        const action = String(a[1] ?? 'attack');
        if (!['attack', 'hurt', 'defend'].includes(action)) fail(`第 ${index} 个区块：act 的动作只能是 attack / hurt / defend`);
        select(a[0]);
        ops.push({ op: 109, flag: null, value: 0, args: { action, ...(a[2] !== undefined ? { toward: r.unitRef(a[2]).act.group } : {}) } });
        break;
      }
      case 'tint':
        // ['tint', 'night' | 'dusk' | 'snow' | 'snownight' | ''] 换天色，'' 恢复
        if (a[0] && !['night', 'dusk', 'snow', 'snownight'].includes(String(a[0]))) fail(`第 ${index} 个区块：tint 只能是 night / dusk / snow / snownight 或空`);
        op(110, 0, { text: String(a[0] ?? '') });
        break;
      case 'title':
        op(111, 0, { text: String(a[0]) });
        break;
      case 'focus': {
        // ['focus', x, y] 或 ['focus', 谁]
        if (typeof a[0] === 'string') {
          ops.push({ op: 112, flag: null, value: 0, args: { toward: r.unitRef(a[0]).act.group } });
        } else ops.push({ op: 112, flag: null, value: 0, args: { x: Number(a[0]), y: Number(a[1]) } });
        break;
      }
      case 'wait':
        op(113, Math.max(0, Math.min(5000, Number(a[0]) || 0)));
        break;
      case 'portrait':
        // ['portrait', 职业, 头像文件（包内路径，空 = 恢复职业自己的头像）] 本关之后的对白、面板换这张头像（如武松改扮行者）
        op(114, r.classRef(a[0]), { text: typeof a[1] === 'number' ? `@class:${a[1]}` : String(a[1] ?? '') });
        break;
      case 'choice': {
        // ['choice', 提示, [选项, 标志], ...] 剧情选项【新】：必须是区块最后一条，选完设标志，接着跑 { flag } 区块
        const options = a.slice(1).map((o) => {
          const oid = Array.isArray(o) ? takeLineId([...o]) : undefined;
          const opt = Array.isArray(o) && oid !== undefined ? o.slice(0, -1) : o;
          if (!Array.isArray(opt) || opt.length !== 2) fail(`第 ${index} 个区块：choice 的选项要写成 [文字, 标志]`);
          return { label: String(opt[0]), flag: r.flagRef(opt[1]), ...(oid !== undefined && r.tidBase ? { tid: `${r.tidBase}#${oid}` } : {}) };
        });
        if (options.length < 2 || options.length > 4) fail(`第 ${index} 个区块：choice 要有 2–4 个选项`);
        ops.push({ op: 120, flag: null, value: 0, text: String(a[0] ?? ''), args: { options } });
        break;
      }
      case 'standDown': {
        // ["standDown", 单位, {leave, reward, quiet, goldPct}]（参数可省，同原版关卡 121 的 args）【新】
        const o = (a[1] ?? {}) as { leave?: boolean; reward?: boolean; quiet?: boolean; goldPct?: number };
        if (typeof o !== 'object' || Array.isArray(o)) fail(`第 ${index} 个区块：standDown 的第二项要写成 {leave, reward, quiet, goldPct}`);
        const args = Object.fromEntries(Object.entries({ reward: o.reward, goldPct: o.goldPct, leave: o.leave, quiet: o.quiet }).filter(([, v]) => v));
        // 一起收手不飘字的：点名也别让已经离场的人回来
        op(12, 1000 + r.unitRef(a[0]).act.group, o.quiet ? { quiet: true } : {});
        op(121, 0, Object.keys(args).length ? { args } : {});
        break;
      }
      case 'fire': {
        // ['fire', [[x, y], ...], {panic, turns, spare, focus}] 放火（指令 124，同怒破何观察）：这些格子冒火，离火最近的 panic 个敌人逃窜 turns 回合【新】
        const cells = Array.isArray(a[0]) ? (a[0] as unknown[]).map((c) => (Array.isArray(c) && c.length === 2 ? { x: Number(c[0]), y: Number(c[1]) } : fail(`第 ${index} 个区块：fire 的格子要写成 [x, y]`))) : fail(`第 ${index} 个区块：fire 要写格子列表`);
        const o = (a[1] ?? {}) as { panic?: number; turns?: number; spare?: unknown[]; focus?: boolean };
        ops.push({ op: 124, flag: null, value: 0, args: { cells, ...(o.panic ? { panic: o.panic } : {}), ...(o.turns ? { turns: o.turns } : {}), ...(o.spare ? { spare: o.spare.map(r.classRef) } : {}), ...(o.focus ? { focus: true } : {}) } });
        break;
      }
      case 'gust': {
        // ['gust', {style: dust|wind, radius, turns, panic, spare, x, y, focus}] 黑尘迷眼 / 怪风（指令 126）：中心（区域触发的区域中心，或 x, y）
        // radius 格内的敌人逃窜 turns 回合（同放火），画面冒黑尘或卷起怪风【新】（还道村受天书）
        // 妖风【新】（飞天神兵，高廉作法）：caster = 施法的人，风落在离他最近的我方 / 友军身上，radius 格内的我方、友军昏迷 stun 回合、
        // 体力减最大值的 hurt%（至少留 1 点）；写 pick（百分比）就不看远近，随机挑场上我方 / 友军这么多人，poison = 中毒回合（妖法困宋江的黑气）；再写 back 就是风吹回施法的人那边、吹散他身边的敌人（回风返火）；不写 caster 就是原来的吹散敌人
        const o = (a[0] ?? {}) as { style?: string; radius?: number; turns?: number; panic?: number; spare?: unknown[]; x?: number; y?: number; focus?: boolean; caster?: string; stun?: number; hurt?: number; back?: boolean; pick?: number; poison?: number; push?: number; banish?: number; wither?: number; drain?: [number, number]; of?: unknown[] };
        if (typeof o !== 'object' || Array.isArray(o)) fail(`第 ${index} 个区块：gust 要写成 ["gust", {style, radius, turns}]`);
        if (o.style && o.style !== 'dust' && o.style !== 'wind' && o.style !== 'none') fail(`第 ${index} 个区块：gust 的 style 只能是 dust / wind / none（none = 不画风尘，只让人乱逃）`);
        const args = Object.fromEntries(Object.entries({ style: o.style, radius: o.radius, turns: o.turns, panic: o.panic, spare: o.spare?.map(r.classRef), x: o.x, y: o.y, focus: o.focus || undefined, caster: o.caster !== undefined ? r.unitRef(o.caster).act.group : undefined, stun: o.stun, hurt: o.hurt, back: o.back || undefined, pick: o.pick, poison: o.poison, push: o.push, banish: o.banish, wither: o.wither, drain: o.drain, classes: o.of?.map(r.classRef) }).filter(([, v]) => v !== undefined));
        ops.push({ op: 126, flag: null, value: 0, args });
        break;
      }
      case 'charge': {
        // ['charge', [单位…], {dir, dist, hurt, damage, panic, of}] 集体冲锋（指令 135）【新】（呼延灼挂帅的连环马）：这几个人朝 dir（朝向号）笔直冲 dist 格，
        // 撞到的我方 / 友军挨一下必中的普通攻击（×hurt；写 damage 就固定扣这么多点）并被挤到两边；panic = 友军里 of 这几种职业的人逃窜几回合
        const ids = Array.isArray(a[0]) ? (a[0] as unknown[]) : fail(`第 ${index} 个区块：charge 要写单位列表`);
        const o = (a[1] ?? {}) as { dir?: number; dist?: number; hurt?: number; damage?: number; panic?: number; of?: unknown[] };
        const args = Object.fromEntries(Object.entries({ units: ids.map((id) => r.unitRef(id).act.index), dir: o.dir, dist: o.dist, hurt: o.hurt, damage: o.damage, panic: o.panic, classes: o.of?.map(r.classRef) }).filter(([, v]) => v !== undefined));
        ops.push({ op: 135, flag: null, value: 0, args });
        break;
      }
      case 'rout': {
        // ['rout', {stun, panic, turns, spare}] 发号乱敌（指令 132）：在场的敌方小兵随机 stun% 昏迷、另外 panic% 逃窜 turns 回合【新】（三打祝家庄）
        const o = (a[0] ?? {}) as { stun?: number; panic?: number; turns?: number; spare?: unknown[] };
        if (typeof o !== 'object' || Array.isArray(o)) fail(`第 ${index} 个区块：rout 要写成 ["rout", {stun, panic, turns}]`);
        const args = Object.fromEntries(Object.entries({ stun: o.stun, panic: o.panic, turns: o.turns, spare: o.spare?.map(r.classRef) }).filter(([, v]) => v !== undefined));
        ops.push({ op: 132, flag: null, value: 0, args });
        break;
      }
      case 'respawn': {
        // ['respawn', [[单位…], …], {gates: [门号…], one}] 刷兵 / 补位（指令 133）【新】（三打祝家庄）：默认刷出第一组全都不在场的人；
        // gates 写每组属于第几座门（门开了不刷，-1 = 不看门）；one = 只刷一个人（从第 回合数 % 组数 组起轮着找空岗）
        const sets = a[0] as unknown[][];
        // say：刷出人来时，刷出的第一个人喊一句（按回合数轮着挑）
        // near：在这个人身边刷出来（祝氏三杰在祝朝奉身边复活）
        // cartAhead: [k, dx, dy]：在囚车前方第 k 格（负数 = 后方）再偏 (dx, dy) 刷出来（法场：车后 6 格每回合补 2 个官兵）
        const o = (a[1] ?? {}) as { gates?: number[]; one?: boolean; say?: string[]; near?: string; cartAhead?: [number, number, number] };
        if (!Array.isArray(sets) || !sets.every(Array.isArray)) fail(`第 ${index} 个区块：respawn 要写成 ["respawn", [[单位, …], …], {gates, one}]`);
        ops.push({ op: 133, flag: null, value: 0, args: { sets: sets.map((l) => l.map((id) => r.unitRef(id).act.index)), ...(o.gates ? { gates: o.gates } : {}), ...(o.one ? { one: true } : {}), ...(o.say?.length ? { say: o.say } : {}), ...(o.near !== undefined ? { near: r.unitRef(o.near).act.index } : {}), ...(o.cartAhead ? { cartAhead: [Number(o.cartAhead[0]), Number(o.cartAhead[1] ?? 0), Number(o.cartAhead[2] ?? 0)] } : {}) } });
        break;
      }
      case 'unseal': {
        // ['unseal', [[x, y], …]] 打开 map.seal 封死的格子（侯健骗开黄文炳家大门）（指令 127）【新】
        // ['unseal', [[x, y], …], {reach: [x, y]}]：另外再拽开几处 trap 设下的路障，直到原来能走的每一格路都通得到 (x, y)（盘陀路石秀带路）
        const cells = (a[0] as [number, number][] | undefined) ?? [];
        if (!Array.isArray(cells) || !cells.length) fail(`第 ${index} 个区块：unseal 要写成 ["unseal", [[x, y], …]]`);
        const reach = (a[1] as { reach?: [number, number] } | undefined)?.reach;
        ops.push({ op: 127, flag: null, value: 0, args: { cells: cells.map(([x, y]) => ({ x, y })), ...(reach ? { reach: { x: reach[0], y: reach[1] } } : {}) } });
        break;
      }
      case 'trap': {
        // ['trap', [伏兵…], {count, min, exclude, tile}] 就近摆路障、放伏兵（指令 129，盘陀路）【新】：
        // 在 stage.traps 的候选路口里挑离我方最近（至少 min 步，默认 2）的 count 处（默认 1）堵上路障（画 tile 号地上物），
        // 列出的人里还没登场的从路障靠我方的一侧杀出来；exclude 写路口的 tag，跳过这些路口（石秀带路以后不再堵正路）；
        // reach: [x, y] 设障以后每个好汉都还得走得到这一格，会把人关死的路口不挑（石秀到后，村口）
        const who = (a[0] as unknown[] | undefined) ?? [];
        const o = (a[1] ?? {}) as { count?: number; min?: number; exclude?: string[]; tile?: number; reach?: [number, number]; scatter?: boolean };
        if (!r.traps?.length) fail(`第 ${index} 个区块：trap 要先在关卡里写 traps（候选路口）`);
        if (!Array.isArray(who)) fail(`第 ${index} 个区块：trap 要写成 ["trap", [伏兵…], {选项}]`);
        const sites = r.traps!.map((t) => ({ cells: t.cells.map(([x, y]) => ({ x, y })), ...(t.tag ? { tag: t.tag } : {}), ...(t.tile !== undefined ? { tile: t.tile } : {}) }));
        const args = Object.fromEntries(Object.entries({ sites, groups: who.map((w) => r.unitRef(w).act.group), count: o.count, min: o.min, exclude: o.exclude, tile: o.tile, reach: o.reach ? { x: o.reach[0], y: o.reach[1] } : undefined, scatter: o.scatter || undefined }).filter(([, v]) => v !== undefined));
        ops.push({ op: 129, flag: null, value: 0, args });
        break;
      }
      case 'stealthEnd':
        // ['stealthEnd'] 潜行结束：哨兵不再警戒，已经发现的也不再判负（智取无为军骗开大门以后）【新】
        op(125);
        break;
      case 'spectate':
        // ['spectate', 谁, true | false] 改成观战（不能行动、不能被打）/ 回来参战（指令 123）【新】（三打祝家庄：宋江一队发号前列阵不动）
        select(a[0]);
        op(123, a[1] === false ? 0 : 1);
        break;
      case 'wound': {
        // ['wound', 谁, 百分比] 剧情受伤（指令 128，李应中祝彪的回马箭）：生命降到最大值的这个百分比（已经更低就不动，至少留 1 点），不结算经验【新】
        const pct = Number(a[1]);
        if (!(pct > 0 && pct < 100)) fail(`第 ${index} 个区块：wound 的百分比要在 1–99 之间`);
        select(a[0]);
        op(128, pct);
        break;
      }
      case 'alert': {
        // ['alert', 哨兵, 看见谁] 剧情起疑（指令 137）【新】（时迁盗甲：解皮匣时娘子问「梁上甚么响」）：同哨兵看见人起疑，要用学鼠叫消掉
        if (typeof a[1] !== 'string') fail(`第 ${index} 个区块：alert 要写看见谁`);
        select(a[0]);
        ops.push({ op: 137, flag: null, value: 0, args: { toward: r.unitRef(a[1]).act.group } });
        break;
      }
      case 'recover': {
        // ['recover', 谁, 百分比] 剧情回血（指令 136）：生命回到最大值的这个百分比（已经更高就不动），不结算经验【新】
        // （负责人 2026-11-28：呼延灼挂帅单挑败回本阵的将领回到五成再参战）
        const pct = Number(a[1]);
        if (!(pct > 0 && pct <= 100)) fail(`第 ${index} 个区块：recover 的百分比要在 1–100 之间`);
        select(a[0]);
        op(136, pct);
        break;
      }
      case 'unmask': {
        // ['unmask', 谁 | "all", {quiet}] 现出原形：去掉伪装（指令 130）【新】（劫牢放出解珍解宝、三打发号）
        const quiet = (a[1] as { quiet?: boolean } | undefined)?.quiet;
        if (a[0] === 'all') op(130, 1, quiet ? { args: { quiet: true } } : {});
        else {
          select(a[0]);
          op(130, 0, quiet ? { args: { quiet: true } } : {});
        }
        break;
      }
      case 'disguise': {
        // ['disguise', 谁, {quiet}] 扮上伪装（指令 131）【新】
        select(a[0]);
        op(131, 0, (a[1] as { quiet?: boolean } | undefined)?.quiet ? { args: { quiet: true } } : {});
        break;
      }
      case 'bgm': {
        // ['bgm', 歌单 | null, {sting}] 换背景曲（指令 134）【新】：歌单是一首或几首曲名（gamedata/bgm/index.json 的 tracks），
        // null = 不换只插播；sting = 先插播一段短曲（如三打发号 signal）。负责人 2026-11-25：只在关键剧情用，别多用
        const list = a[0] === null || a[0] === undefined ? [] : Array.isArray(a[0]) ? a[0].map(String) : [String(a[0])];
        const sting = (a[1] as { sting?: string } | undefined)?.sting;
        if (!list.length && !sting) fail(`第 ${index} 个区块：bgm 要写歌单或 {sting}`);
        op(134, 0, { args: { tracks: list, ...(sting ? { sting: String(sting) } : {}) } });
        break;
      }
      case 'setAi':
        // ['setAi', 谁, 模式] 改 AI 模式（揭阳岭放哨的火家看见人才跑回店里）【新】；模式写名字或数字（ai-modes.ts）
        select(a[0]);
        op(122, aiMode(a[1]));
        break;
      default:
        fail(`第 ${index} 个区块：不认识的指令 ${name}`);
    }
    // 多语言编号挂在这一步生成的文字指令上
    if (lid !== undefined && r.tidBase) {
      const t = ops.slice(before).find((o) => o.text !== undefined && o.op !== 21 && o.op !== 110 && o.op !== 114);
      if (t) t.tid = `${r.tidBase}#${lid}`;
    }
  }
  const ci = ops.findIndex((o) => o.op === 120);
  if (ci >= 0 && ci !== ops.length - 1) fail(`第 ${index} 个区块：choice 必须是区块最后一条指令`);
  return { index, head: [], trigger, cond, ops };
}

/** 抢囚车路线：拐点之间（同一行或同一列）补满格子【新】 */
export function expandRoute(points: [number, number][], stage = ''): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  points.forEach(([x, y], i) => {
    if (i === 0) return void out.push({ x, y });
    const p = out[out.length - 1];
    if (p.x !== x && p.y !== y) throw new Error(`${stage}: 囚车路线 (${p.x},${p.y}) → (${x},${y}) 不在同一行或同一列`);
    while (p.x !== x || p.y !== y) {
      const last = out[out.length - 1];
      out.push({ x: last.x + Math.sign(x - last.x), y: last.y + Math.sign(y - last.y) });
      if (out[out.length - 1].x === x && out[out.length - 1].y === y) break;
    }
  });
  return out;
}

/**
 * 江湖快打·多关闯荡（§15.44）：一趟里后面的关沿用第一关的好汉设定（招式、节奏、技能键数……），
 * 只有地图上的东西（机关、开场说明、可选好汉、等级、敌人血量倍数）按各关自己写的（负责人 2026-12-19：后面的关招式又回去了，要统一）
 */
function shareActionRun(stages: PackStageJson[]): PackStageJson[] {
  const own = new Set(['run', 'heroes', 'intro', 'props', 'level', 'gruntHp', 'leaderHp']);
  const out = stages.slice();
  for (const first of stages) {
    if (!first.action?.run?.length) continue;
    const shared = Object.fromEntries(Object.entries(first.action).filter(([k]) => !own.has(k)));
    for (const id of first.action.run) {
      const i = out.findIndex((s) => s.id === id);
      if (i >= 0 && out[i].action) out[i] = { ...out[i], action: { ...shared, ...out[i].action } };
    }
  }
  return out;
}
