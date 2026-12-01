// 只身断追兵（原版 N-add15 大改，负责人 2026-11-30；设计见 docs/design/15.41.md）。
// 东溪村突围以后，何涛带济州官兵一路追来；晁盖一行带着老小走林间小路去投石碣村，留下三个好汉断后（全队任选，负责人 2026-11-30）。
// 林间小路长 40、宽 6（tools/stages/zhuibing-map.ts）；官兵每回合从济州那头刷一队，要从小路另一头（石碣村小路）跑过去。
// 追击型（士兵、马军，AI dash）只顾赶路、顺路才打；进攻型（刀兵、弓手、都头，AI 默认）找好汉打。放走按兵种扣点，扣满 10 点判负；撑过 12 回合胜。
//
// 写法同雪夜出沧州（tools/stages/xueye.ts）：按扩展包关卡写，编成原版关卡 JSON（gamedata/stages/N-add15.json，拦截追兵、分阶段目标放在 extra 里）。
// 运行：node --experimental-transform-types tools/stages/zhuibing.ts（先重做地图 tools/stages/zhuibing-map.ts）
import fs from 'node:fs';
import path from 'node:path';
import { StageKit, narrate, say, type Facing } from '../stage-kit/kit.ts';
import { compileStage } from '../../src/packs/build.ts';
import { formatStageJson, type StageJson } from '../../src/formats/stage-json.ts';
import { loadPackFromDisk } from '../sim-pack.ts';
import { DATA, NodeFiles } from '../sim-lib.ts';
import { ENTRY, EXIT, writeZhuibingMap } from './zhuibing-map.ts';
import type { PackOpJson, PackUnitJson } from '../../src/packs/types.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const STAGE = path.join(ROOT, 'gamedata/stages/N-add15.json');

/** 敌兵职业（原版）：32 士兵（追击）、33 刀兵（进攻）、34 弓手（进攻）、38 都头（进攻）、43 马军（追击） */
const BING = 32, DAO = 33, GONG = 34, DUTOU = 38, MA = 43;
/** 平常的队伍 / 大队（加强的回合）的等级；都头再高 2 级 */
const LV = 25, LV_HEAVY = 27;
/** 放走扣几点 */
export const POINTS: Record<number, number> = { [BING]: 1, [DAO]: 1, [GONG]: 1, [MA]: 2, [DUTOU]: 3 };
export const LIMIT = 10;
export const TURNS = 12;
const WEST = 1 as Facing, EAST = 3 as Facing;

/**
 * 第几回合刷的兵：[职业, 人数]（追击型 / 进攻型由职业定）。撑过 12 回合就赢，后面刷的兵走不到头（负责人 2026-11-30），
 * 所以只刷前 7 回合：士兵（移动 4）走完全程约 9 回合，只在前 3 回合刷；马军（移动 7）约 5 回合，刷到第 7 回合；
 * 刀兵、弓手、都头要走到当中的路口厮杀（约 4–5 回合）。
 * 每回合人数不一样，第 3、6 回合是何涛的大队（负责人 2026-11-30：个别重要的回合刷得多、敌人也强）：人多、等级高 2 级、都头带队。
 */
export const WAVES: { units: [number, number][]; heavy?: boolean; chief?: number; say?: string }[] = [
  /* 1 */ { units: [[MA, 2]] },
  /* 2 */ { units: [[BING, 2], [DAO, 3], [GONG, 2]] },
  /* 3 */ { units: [[DUTOU, 1], [BING, 4], [MA, 3], [DAO, 3], [GONG, 3]], heavy: true, chief: 1, say: '何观察有令：拿住晁盖的，重重有赏！休放走了一个！' },
  /* 4 */ { units: [[MA, 2], [GONG, 2]] },
  /* 5 */ { units: [[DAO, 3], [GONG, 2], [MA, 2]] },
  /* 6 */ { units: [[DUTOU, 2], [MA, 5], [DAO, 3], [GONG, 3]], heavy: true, chief: 1, say: '前头几个鸟人挡路，砍翻了他们，追上去！' },
  /* 7 */ { units: [[MA, 3]] },
];
const DASH = new Set([BING, MA]);
/**
 * 大队里另加的大头目（负责人 2026-12-01：试打太容易，在最强的两波里各加 1 个）：都头的职业和形象，套大头目模板（关卡 chiefs），
 * 放走扣都头的 3 点。这关本来就可以偏容易，好让玩家试不同的好汉组合，所以只加这两个。
 */
const CHIEF_NAME = '缉捕使臣';
const chiefIds: string[] = [];
const NAME: Record<number, string> = { [BING]: '官兵', [DAO]: '官兵', [GONG]: '弓手', [DUTOU]: '都头', [MA]: '马军' };

export function buildZhuibing(): StageKit {
  writeZhuibingMap();
  const k = new StageKit({
    id: 'N-add15',
    title: '只身断追兵',
    map: { base: 'N-add15' },
    escape: { area: EXIT, label: '石碣村小路', points: Object.fromEntries(Object.entries(POINTS)), limit: LIMIT, lose: '追兵冲过了林间小路，赶上了晁盖一行……断后失败。', hold: [[20, 5], [20, 6], [20, 7], [19, 6]] },
    goals: [
      { win: `守住林间小路，撑过 ${TURNS} 回合（晁盖他们就走远了）；或者把追兵（包括后面赶来的）全部打倒`, lose: `放走的追兵扣满 ${LIMIT} 点；留下的 4 人全部倒下` },
      { hint: `追兵每回合从济州那头（地图右下）杀来，要从「石碣村小路」跑过去：士兵、弓手、刀兵扣 1 点，马军扣 2 点，都头扣 3 点。士兵、马军只顾赶路，顺路才打人；刀兵、弓手、都头会找好汉厮杀。路上三处树丛把路收窄，好汉站成一排就能用身子把路堵住。` },
    ],
    units: [],
    script: [],
  } as never);

  // ── 我方：全队在小路当中（选完 4 人，没选上的先走；武龙也可以不留）
  const party: [string, number, number, number][] = [
    ['hero', 0, 16, 5],
    ['p2', 2, 15, 4], ['p3', 3, 15, 6], ['p4', 4, 15, 7], ['p5', 5, 14, 4], ['p7', 7, 14, 5], ['p8', 8, 14, 6], ['p9', 9, 14, 7],
    ['p10', 10, 13, 4], ['p11', 11, 16, 6], ['p12', 12, 13, 6], ['p13', 13, 13, 7], ['p14', 14, 17, 4], ['p15', 15, 17, 6], ['p16', 16, 16, 7], ['p17', 17, 17, 5],
  ];
  for (const [id, cls, x, y] of party) k.player(id, cls, x, y, { exact: true, face: EAST, level: 1 });

  // ── 开场就追到的一队（负责人 2026-11-30：一上来就要有几个兵丁和一个都头）：在济州那头，前排士兵、刀兵，都头压后
  const OPEN: [string, number, number, number][] = [
    ['kai_dt', DUTOU, 34, 5], ['kai_1', BING, 32, 4], ['kai_2', BING, 32, 5], ['kai_3', BING, 32, 6], ['kai_4', DAO, 33, 4], ['kai_5', DAO, 33, 7],
  ];
  for (const [id, cls, x, y] of OPEN)
    k.enemy(id, cls, x, y, { exact: true, face: WEST, level: LV + (cls === DUTOU ? 2 : 0), ai: DASH.has(cls) ? 'dash' : 'default', name: id === 'kai_dt' ? '追捕都头' : NAME[cls] });

  // ── 追兵：每回合敌军回合开始时从济州那头登场（隐藏的人可以叠在同几格上，登场时挪到最近的空格）
  const [ex1, ey1, , ey2] = ENTRY;
  WAVES.forEach(({ units: wave, heavy, say: line }, w) => {
    const turn = w + 1;
    const ids: string[] = [];
    // 前排（x = ex1）步兵，后排（ex1 + 1）弓手，两头（ey1、ey2）马军
    const slots = { front: [5, 6, 4, 7, 3, 8], back: [5, 6, 4, 7], flank: [3, 8, 4, 7] };
    const used = { front: 0, back: 0, flank: 0 };
    const list: [number, number, boolean?][] = [...(heavy && WAVES[w].chief ? [[DUTOU, WAVES[w].chief!, true] as [number, number, boolean]] : []), ...wave];
    for (const [cls, n, chief] of list)
      for (let i = 0; i < n; i++) {
        const row = cls === GONG ? 'back' : cls === MA ? 'flank' : 'front';
        const y = slots[row][used[row]++ % slots[row].length];
        const x = row === 'back' ? ex1 + 1 : row === 'flank' ? ex1 + 2 : ex1;
        const id = `w${turn}_${ids.length + 1}`;
        k.stage.units.push({
          id, class: cls, side: 'enemy', x, y: Math.min(ey2, Math.max(ey1, y)), facing: WEST, hidden: true,
          level: (heavy ? LV_HEAVY : LV) + (cls === DUTOU ? 2 : 0), ai: DASH.has(cls) ? 'dash' : 'default', name: chief ? CHIEF_NAME : NAME[cls], tags: [`w${turn}`],
        } as PackUnitJson);
        ids.push(id);
        if (chief) chiefIds.push(id);
      }
    const ops: PackOpJson[] = [];
    if (heavy) ops.push(['focus', ids[0]], narrate(turn === 3 ? '尘头大起，何观察的大队人马赶到了！' : '又一大队官兵杀到，都头亲自压阵！'));
    ops.push(['appear', `@w${turn}`]);
    if (line) ops.push(say(ids[0], line));
    // 最后一波登场后（负责人 2026-11-30）：交代追兵到齐了，打退场上的就能脱身
    if (turn === WAVES.length) ops.push(
      say(ids[0], '何观察的人马都在这里了！冲过去，别让晁盖跑了！'),
      narrate('后面再没有尘头了，这是最后一拨追兵。把场上的官兵都打退，就能脱身。'),
      ['flag', 'allIn'],
    );
    k.block({ turn, enemyPhase: true }, ops);
  });

  // ───────── 剧本 ─────────
  k.block('start', [
    ['title', '石碣村外 · 林间小路'],
    narrate('却说众好汉护着晁盖，放火烧了庄院，杀出东溪村，取路投石碣村阮家三兄弟去。何观察带着济州的官兵，一路紧追不舍。'),
    narrate('一行人带着老小、挑着担子，走不快。行到一条林间小路，路窄林密，后面的喊声越来越近。'),
    narrate('林子那头喊声大起，济州的官兵追上来了！'),
    ['focus', 'kai_dt'],
    say('kai_dt', '不要跑！统统给我站住！'),
    ['focus', 'hero'],
    say('hero', '可恶！真是穷追不舍……我看这样吧，留下四个人阻挡追兵，其余的人护着晁天王先走……'),
    narrate('请选择留下的人'),
    ['pick', { count: 4, any: true }],
  ]);
  k.block('picked' as never, [
    narrate('众人约定三个时辰后在石碣村前面碰头，护着晁盖和老小先走了。小路只有这么宽，两边是密林，官兵要追过去，非得从这里过不可。'),
    ['turnLimit', TURNS],
  ]);
  k.block({ turn: TURNS + 1 }, [
    narrate('天色渐晚，官兵折了许多人马，追不上了，只得收兵回去。'),
    narrate('断后的好汉估摸晁天王一行已经走远，也抽身望石碣村去了。'),
    ['victory', '经过一场恶战，终于逃脱了官兵的追捕。'],
  ]);
  // 追兵全部登场后，场上的敌人都打倒（放走的已经不在场）就当场过关，不必等到第 13 回合（负责人 2026-11-30）
  k.block('enemiesDefeated', [
    narrate('追来的官兵死的死、逃的逃，林间小路上再没有一个追兵。'),
    narrate('断后的好汉不敢久留，抽身望石碣村去了。'),
    ['victory', '杀退了全部追兵，终于逃脱了官兵的追捕。'],
  ], { if: 'allIn' });
  // 留下的 4 人全部倒下：通用的全军覆没判负（选人关没选上的人不算）
  return k;
}

const focus = (who: string): PackOpJson => ['focus', who];

/** 编成原版关卡 JSON（剧本头、过关奖励沿用原版；文字编号同一句沿用原来的号） */
export function compileZhuibing(k: StageKit): StageJson {
  const problems = k.check().filter((p) => p.kind !== 'overlap' || !/^w\d+_/.test(p.text));
  if (problems.length) throw new Error(problems.map((p) => `[${p.kind}] ${p.text}`).join('\n'));
  const rt = loadPackFromDisk('mainline');
  const old = JSON.parse(fs.readFileSync(STAGE, 'utf8')) as StageJson;
  const input = compileStage(rt, k.stage, new NodeFiles(DATA));
  const units = (input.units as unknown as ({ raw?: unknown; index: number } & Record<string, unknown>)[]).map(({ raw: _raw, ...u }: { raw?: unknown; index: number } & Record<string, unknown>) => ({ ...u, level: u.side === 'player' ? 1 : u.level, items: u.side === 'player' ? [0, 0, 0, 0, 0, 0, 0] : u.items })) as StageJson['units'];
  const TEXT_OPS = new Set([13, 29, 30, 31, 32, 33, 111]);
  const known = new Map<string, number[]>();
  let next = 1;
  for (const b of old.blocks) for (const o of b.ops) if (o.id !== undefined && o.text !== undefined) (known.set(o.text, [...(known.get(o.text) ?? []), o.id]), (next = Math.max(next, o.id + 1)));
  const used = new Map<string, number>();
  const idOf = (text: string) => {
    const n = used.get(text) ?? 0;
    used.set(text, n + 1);
    return known.get(text)?.[n] ?? next++;
  };
  const blocks = input.blocks.map(({ index: _i, ...b }) => ({
    ...b,
    ops: b.ops.map(({ tid: _t, id: _id, ...o }) => (TEXT_OPS.has(o.op) && o.text ? { ...o, id: idOf(o.text) } : o)),
  })) as StageJson['blocks'];
  return {
    edited: 2,
    map: 'N-add15',
    header: { ...old.header, blockCount: blocks.length },
    units,
    blocks,
    names: input.names,
    chiefs: chiefIds.map((id) => k.stage.units.findIndex((u) => u.id === id)),
    rules: { poolLeftoverExp: true },
    extra: { goals: input.goals, escape: input.escape },
  };
}

if (import.meta.main ?? process.argv[1]?.endsWith('zhuibing.ts')) {
  const j = compileZhuibing(buildZhuibing());
  fs.writeFileSync(STAGE, formatStageJson(j));
  console.log(`${STAGE}：${j.units.length} 人，${j.blocks.length} 个区块`);
}
