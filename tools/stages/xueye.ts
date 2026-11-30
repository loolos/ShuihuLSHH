// 雪夜出沧州（原版 N-add11「雪夜脱重围」大改，负责人 2026-11-30 选方案 B；设计见 docs/game-design.md §9.2.1）。
// 原著第 10 回末、第 11 回：林冲杀了陆谦，雪夜草屋夺酒、醉倒，被庄客捉进柴进东庄；沧州出三千贯赏钱、画影图形捉拿，
// 柴进叫林冲扮做庄客混在打猎的队里，自己带着出关，把关军官认得柴大官人，放了过去。
//
// 写法：按扩展包关卡（tools/stage-kit）写，再用扩展包的编译器编成原版关卡 JSON（gamedata/stages/N-add11.json，
// 扩展包才有的伪装、分阶段目标等放在 extra 里）。原版关卡的先后（N09 → 城镇 7 → 这一关 → Act10-1）不变。
// 运行：node --experimental-transform-types tools/stages/xueye.ts（先重做地图 tools/stages/xueye-map.ts）
import fs from 'node:fs';
import path from 'node:path';
import { StageKit, narrate, say, type Facing } from '../stage-kit/kit.ts';
import { compileStage } from '../../src/packs/build.ts';
import { formatStageJson, type StageJson } from '../../src/formats/stage-json.ts';
import { loadPackFromDisk } from '../sim-pack.ts';
import { DATA, NodeFiles } from '../sim-lib.ts';
import { GATE, WALL_Y, writeXueyeMap } from './xueye-map.ts';
import type { PackOpJson } from '../../src/packs/types.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const STAGE = path.join(ROOT, 'gamedata/stages/N-add11.json');

// 职业号（原版）
const C = { hero: 0, shijin: 3, zhuwu: 5, linchong: 11, chenda: 13, yangchun: 15, luzhishen: 16, zhuangke: 19, chaijin: 26, bing: 32, gong: 34, guanli: 36, dutou: 38, qibing: 43 };
const TROOP = 16, LEAD = 19;
/** 看得穿伪装的人都认得柴进和他的庄客 */
const TRUST = [C.chaijin, C.zhuangke, 20];
const S = 0 as Facing, N_ = 0 as Facing; // 0 = 朝 −y（朝沧州方向）
const SOUTH = 2 as Facing, EAST = 3 as Facing, WEST = 1 as Facing;
void S;

export function buildXueye(): StageKit {
  writeXueyeMap();
  const k = new StageKit({
    id: 'N-add11',
    title: '雪夜出沧州',
    map: { base: 'N-add11' },
    disguise: { flag: 'revealed', cover: { unit: 'chaijin', range: 2 } },
    traps: [{ cells: GATE, tile: 580 }],
    goals: [
      { lose: '武龙或林冲倒下；超过 30 回合' },
      { unless: ['pass', 'revealed'], win: '跟着柴进混到关前，让柴进走到「把关军官」跟前搭话' },
      { if: 'pass', unless: 'revealed', win: '趁把关军官放行，所有好汉回合结束时都走进「关外」' },
      { if: 'revealed', unless: 'gateopen', win: '关门已横上拒马：打倒「守关都头」拽开拒马，所有好汉回合结束时都走进「关外」' },
      { if: ['revealed', 'gateopen'], win: '所有好汉回合结束时都走进「关外」' },
      {
        unless: 'revealed',
        hint: '众好汉扮做柴进的庄客（「伪装」），关上的官兵认不出，出手打人就被识破。拿着画像的巡哨、把关军官和关门两边的守卒盯着正前方几格（地图上画出），被他们看见就会识破；离柴进两步以内的人混在猎队里（他刚走过的地方也算），他们不会细查。柴进每回合顺着大路往关口走几步，到了关前就去和把关军官搭话。',
      },
      { unless: 'revealed', if: 'riders', hint: '沧州的马军拿着画像从后面追来了，同样只看正前方，快走！' },
      { if: 'revealed', hint: '柴进已经退回去了，关上、路边的官兵和后面的追骑都会杀过来' },
    ],
    units: [],
    script: [],
  });

  // ── 我方：扮成庄客的七个人，簇拥着柴进，在路的北头（沧州一侧）
  const party: [string, number, number, number][] = [
    ['hero', C.hero, 15, 4], ['linchong', C.linchong, 16, 5], ['luzhishen', C.luzhishen, 14, 5], ['shijin', C.shijin, 15, 6],
    ['zhuwu', C.zhuwu, 14, 4], ['chenda', C.chenda, 16, 4], ['yangchun', C.yangchun, 14, 6],
  ];
  k.ally('chaijin', C.chaijin, 15, 5, { exact: true, face: SOUTH, level: 1, ai: 'still', name: '柴进' });
  for (const [id, cls, x, y] of party) k.player(id, cls, x, y, { exact: true, face: SOUTH, level: 1, disguise: true });

  // ── 拿着画像的巡哨：横着路来回走，看路两边
  const patrol = (id: string, y: number, from: number, to: number) =>
    k.enemy(id, C.bing, from, y, { exact: true, face: from < to ? EAST : WEST, level: TROOP, ai: 'patrol', patrol: [[to, y], [from, y]], seer: 3, trusts: TRUST, name: '巡哨', tags: ['foe'] });
  patrol('xs1', 10, 11, 21);
  patrol('xs2', 15, 21, 10);
  patrol('xs3', 19, 10, 21);

  // ── 路边两个歇脚的营：火盆边烤火，开打前不动
  k.formation({ prefix: 'xy', side: 'enemy', at: [6, 13], face: [15, 13], level: TROOP, ai: 'still', name: '官兵', tags: ['foe'], front: { cls: C.bing, n: 4 }, back: { cls: C.gong, n: 2, name: '弓手' } });
  k.enemy('xyt', C.dutou, 4, 13, { face: EAST, level: LEAD, ai: 'still', name: '都头', tags: ['foe'] });
  k.formation({ prefix: 'dy', side: 'enemy', at: [26, 17], face: [16, 17], level: TROOP, ai: 'still', name: '官兵', tags: ['foe'], front: { cls: C.bing, n: 4 }, back: { cls: C.gong, n: 2, name: '弓手' } });
  k.enemy('dyt', C.dutou, 28, 17, { face: WEST, level: LEAD, ai: 'still', name: '都头', tags: ['foe'] });

  // ── 关前：把关军官站在关口前盯着来路，两个守卒在关口两边盯着门洞；守关都头带人在路两边列队
  k.enemy('junguan', C.guanli, 16, WALL_Y - 2, { exact: true, face: N_, level: LEAD, ai: 'still', seer: 4, trusts: TRUST, name: '把关军官', enemyRank: 'leader', tags: ['foe'] });
  k.enemy('mw1', C.bing, 14, WALL_Y - 1, { exact: true, face: EAST, level: TROOP, ai: 'still', seer: 2, trusts: TRUST, name: '守卒', tags: ['foe'] });
  k.enemy('mw2', C.bing, 18, WALL_Y - 1, { exact: true, face: WEST, level: TROOP, ai: 'still', seer: 2, trusts: TRUST, name: '守卒', tags: ['foe'] });
  k.enemy('shouguan', 42, 13, WALL_Y - 4, { exact: true, face: EAST, level: LEAD, ai: 'still', name: '守关都头', tags: ['foe'] });
  for (const [id, cls, x, y, f] of [
    ['gw1', C.bing, 12, 20, EAST], ['gw2', C.bing, 12, 19, EAST], ['gw3', C.gong, 11, 20, EAST],
    ['ge1', C.bing, 20, 20, WEST], ['ge2', C.bing, 20, 19, WEST], ['ge3', C.gong, 21, 20, WEST], ['ge4', C.bing, 19, 21, WEST],
  ] as [string, number, number, number, Facing][])
    k.enemy(id, cls, x, y, { exact: true, face: f, level: TROOP, ai: 'still', name: cls === C.gong ? '弓手' : '官兵', tags: ['foe'] });

  // ── 沧州追来的马军（拿着画像）：第 7 回合从北头赶来，顺着路往关口巡；被识破时马上杀到
  for (const [i, x, y] of [[1, 14, 1], [2, 16, 1], [3, 18, 1], [4, 13, 0], [5, 15, 0], [6, 17, 0]] as const)
    k.enemy(`qi${i}`, C.qibing, x, y, { exact: true, face: SOUTH, level: LEAD, hidden: true, ai: 'patrol', patrol: [[x, WALL_Y - 5], [x, 2]], seer: 3, trusts: TRUST, name: i === 2 ? '缉捕马军' : '马军', tags: ['foe', 'qi'] });

  // ───────── 剧本 ─────────
  const tr = (s: string) => s;
  k.block('start', [
    ['tint', 'snownight'],
    ['title', '沧州道 · 关隘（雪夜）'],
    narrate(tr('却说那夜林冲杀了陆谦、富安，众人冒着大雪投东而走。走不到三五里，见疏林深处几间草屋，几个老庄家围着火炉烘火，炉边煨着一瓮酒。')),
    narrate(tr('林冲身上衣服都湿透了，讨碗酒吃，庄家只是不肯。林冲焦躁起来，拿火柴头去老庄家脸上只一挑，众庄家都走了。林冲吃了半瓮酒，提着枪出门，一步高一步低，踉踉跄跄，倒在山涧边雪地里扒不起来。')),
    narrate(tr('众庄家叫起二十余人，拖枪拽棒赶来，把林冲捉了，解到庄上。武龙等人循着脚印寻去，却见庄主出来，正是小旋风柴进——原来这里是柴大官人的东庄。')),
    narrate(tr('第二日，沧州大尹出了三千贯赏钱，画影图形，四处捉拿犯人林冲；各处关隘、道口都添了人把守，过往的人一一盘问。')),
    say('chaijin', tr('教头的宝眷，柴进自会差人照看，诸位放心。只是如今关上把得紧，诸位要往延安府去，须先出得沧州。')),
    say('chaijin', tr('柴进有个计较：明日我带一伙庄客出关打猎，诸位都扮做庄客，杂在里面。把关的军官都认得我，料他不来细查。')),
    say('linchong', tr('大官人这般看顾，林冲粉身难报！')),
    say('luzhishen', tr('洒家这模样，也扮得庄客？')),
    say('chaijin', tr('师父头上戴个毡笠，把脸遮了，只低着头走便是。')),
    narrate(tr('次日，三二十骑人马，带了弓箭旗枪，驾了鹰雕，牵着猎狗，一行人马打猎出来，望关上来。')),
    focus('junguan'),
    say('junguan', tr('上头有令：画影图形，捉拿林冲。但有过往的人，一一盘问了才许出关！')),
    focus('hero'),
    say('hero', tr('（低声）大家紧跟着柴大官人，别离开他两步以外。那几个拿画像的，眼睛盯着前头，莫从他们眼前过。')),
    ['turnLimit', 30],
  ]);

  // 第 7 回合：追骑赶到（还没被识破时，顺着路往关口巡）
  k.block({ turn: 8 }, [focus('qi2'), ['appear', '@qi'], narrate(tr('背后马蹄声响，沧州的马军拿着画像追上来了！')), say('qi2', tr('前面那伙打猎的，且站住！')), ['flag', 'riders']], { unless: 'revealed' });
  // 已经被识破：马军照样第 7 回合赶到，直接杀过来
  k.block({ turn: 8 }, [focus('qi2'), ['appear', '@qi'], ['setAi', '@qi', 0], narrate(tr('背后马蹄声响，沧州的马军也追到了！')), ['flag', 'riders']], { if: 'revealed' });

  // 柴进骑着马顺着大路往关口走：每回合开始挪一段（被识破后就不走了）
  const road: [number, number][] = [[15, 8], [15, 11], [16, 14], [16, 17], [16, 20]];
  road.forEach(([x, y], i) => k.block({ turn: i + 2 }, [['move', 'chaijin', x, y, { nearest: true }], ['face', 'chaijin', SOUTH]], { unless: 'revealed' }));
  k.block({ turn: [road.length + 2, 30] }, [['move', 'chaijin', 16, WALL_Y - 4, { nearest: true }], ['face', 'chaijin', SOUTH]], { unless: ['revealed', 'pass'], repeat: true });
  // 放行以后穿过关口往关外走，一回合一段（区块倒着写：同一回合只走一段）
  const past: [number, number][] = [[16, WALL_Y - 1], [16, WALL_Y + 2], [16, WALL_Y + 6]];
  for (let i = past.length - 1; i >= 0; i--)
    k.block({ turn: [2, 30] }, [['move', 'chaijin', past[i][0], past[i][1], { nearest: true }], ['face', 'chaijin', SOUTH], ['flag', `c${i + 1}`]], { if: i ? ['pass', `c${i}`] : 'pass', unless: ['revealed', `c${i + 1}`], repeat: true });

  // 柴进走到把关军官跟前：搭话，放行（原著第 11 回）
  k.block({ near: 'junguan', by: 'chaijin', ours: true, range: 2 }, [
    focus('junguan'),
    say('junguan', tr('大官人又去快活？')),
    say('chaijin', tr('二位官人缘何在此？')),
    say('junguan', tr('沧州大尹行移文书，画影图形，捉拿犯人林冲，特差某等在此守把。但有过往客商，一一盘问，才放出关。')),
    say('chaijin', tr('我这一伙人内，中间夹带着林冲，你缘何不认得？')),
    say('junguan', tr('大官人是识法度的，不到得肯夹带了出去。请尊便上马。')),
    say('chaijin', tr('只恁地相托得过！拿得野味回来相送。')),
    // 让开关口：军官和两个守卒退到路边，脸朝外
    ['move', 'junguan', 11, WALL_Y - 1, { nearest: true }], ['face', 'junguan', WEST],
    ['move', 'mw1', 12, WALL_Y - 1, { nearest: true }], ['face', 'mw1', WEST],
    ['move', 'mw2', 20, WALL_Y - 1, { nearest: true }], ['face', 'mw2', EAST],
    narrate(tr('把关军官喝退左右，让开关口。')),
    ['flag', 'pass'],
  ], { unless: 'revealed' });

  // 被识破：关门横上拒马，柴进只得退回，四下官兵杀来
  k.block({ flag: 'revealed' }, [
    narrate(tr('「那汉子好面熟……画像上的林冲！」关上一片声喊起来。')),
    ['unmask', 'all'],
    say('linchong', tr('事已泄了，众兄弟，只好杀出关去！')),
    say('chaijin', tr('（佯作吃惊）原来这几个庄客是假的？……柴进实不知情，先回庄去了！')),
    ['leave', 'chaijin'],
    focus('shouguan'),
    say('shouguan', tr('快把关门横上拒马，休放走了一个！')),
    ['trap', [], { min: 0 }],
    ['setAi', '@foe', 0],
    ['flag', 'alarm'],
  ]);
  k.block({ dead: 'shouguan' }, [narrate(tr('守关都头倒了，众人拽开拒马，关口大开！')), ['unseal', GATE], ['flag', 'gateopen']]);

  // 过关
  const out = [11, WALL_Y + 3, 21, WALL_Y + 8] as [number, number, number, number];
  k.block({ enter: 'all', area: out, label: '关外', atTurnEnd: true }, [
    focus('hero'),
    narrate(tr('众人出得关来，回头看时，关上灯火渐远。')),
    say('chaijin', tr('诸位一路保重。教头宝眷，柴进自当照看，休要挂念。')),
    say('linchong', tr('大官人大恩，林冲没齿难忘！')),
    say('hero', tr('走吧，去延安府……必须早点通知王进师父。')),
    narrate(tr('柴进带了庄客，自去打猎，到晚方回，依旧过关，送些野味与军官。众好汉冒着风雪，望延安府去了。')),
    ['victory', tr('混出了沧州关')],
  ], { unless: 'revealed' });
  k.block({ enter: 'all', area: out, label: '关外', atTurnEnd: true }, [
    focus('hero'),
    narrate(tr('众人杀出关口，趁着风雪，把追兵甩在身后。')),
    say('linchong', tr('连累柴大官人担了干系……')),
    say('zhuwu', tr('柴大官人家有誓书铁券，官府奈何他不得。我们走得越远，他越是无事。')),
    say('hero', tr('走吧，去延安府……必须早点通知王进师父。')),
    ['victory', tr('杀出了沧州关')],
  ], { if: 'revealed' });

  k.block({ dead: 'hero' }, [['defeat', tr('%N死亡，群龙无首，四下逃散，最终仍为官兵捕获，押解回东京，无一得以善终........')]]);
  k.block({ dead: 'linchong' }, [['defeat', tr('林冲死在沧州关下，众人无心恋战，四散奔逃……')]]);
  return k;
}

const focus = (who: string): PackOpJson => ['focus', who];

/** 编成原版关卡 JSON（剧本头、过关奖励沿用原版；文字编号交给 npm run i18n -- ids 分配） */
export function compileXueye(k: StageKit): StageJson {
  const problems = k.check();
  if (problems.length) throw new Error(problems.map((p) => `[${p.kind}] ${p.text}`).join('\n'));
  const rt = loadPackFromDisk('mainline');
  const old = JSON.parse(fs.readFileSync(STAGE, 'utf8')) as StageJson;
  const input = compileStage(rt, k.stage, new NodeFiles(DATA));
  const units = (input.units as unknown as ({ raw?: unknown; index: number } & Record<string, unknown>)[]).map(({ raw: _raw, ...u }: { raw?: unknown; index: number } & Record<string, unknown>) => ({ ...u, level: u.side === 'player' ? 1 : u.level, items: u.side === 'player' ? [0, 0, 0, 0, 0, 0, 0] : u.items })) as StageJson['units'];
  // 文字编号（译文用）：同一句沿用原来的号，新句子接着最大号往下编（原版的 1–8 号不再分给别的句子）
  const TEXT_OPS = new Set([13, 29, 30, 31, 32, 33, 111]);
  const known = new Map<string, number[]>();
  let next = 9;
  for (const b of old.blocks) for (const o of b.ops) if (o.id !== undefined && o.text !== undefined) (known.set(o.text, [...(known.get(o.text) ?? []), o.id]), (next = Math.max(next, o.id + 1)));
  const used = new Map<string, number>();
  /** 同一句第 k 次出现用原来第 k 个号（同一关里编号不能重复） */
  const idOf = (text: string) => {
    const k = used.get(text) ?? 0;
    used.set(text, k + 1);
    return known.get(text)?.[k] ?? next++;
  };
  const blocks = input.blocks.map(({ index: _i, ...b }) => ({
    ...b,
    ops: b.ops.map(({ tid: _t, id: _id, ...o }) => (TEXT_OPS.has(o.op) && o.text ? { ...o, id: idOf(o.text) } : o)),
  })) as StageJson['blocks'];
  return {
    edited: 2,
    map: 'N-add11',
    header: { ...old.header, blockCount: blocks.length },
    units,
    blocks,
    names: input.names,
    rules: { poolLeftoverExp: true },
    extra: {
      disguise: input.disguise,
      goals: input.goals,
      watchTrust: input.watchTrust,
      patrols: input.patrols,
    },
  };
}

if (import.meta.main ?? process.argv[1]?.endsWith('xueye.ts')) {
  const j = compileXueye(buildXueye());
  fs.writeFileSync(STAGE, formatStageJson(j));
  console.log(`${STAGE}：${j.units.length} 人，${j.blocks.length} 个区块`);
}
