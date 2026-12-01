// 扩展包关卡试打：我方也交给 AI，跑若干种子，打印胜率、回合数、关键剧情有没有触发。
// 用法：node --experimental-transform-types tools/sim-pack.ts [包名] [关卡] [种子数] [-j 进程数]
//      关卡写 --all：试打包里每一关要打的（剧情过场不算），每关只打印一行胜率（-v 也打印每局）。
//      种子分给几个进程同时跑（默认 = CPU 核数，-j 1 不分），打印的内容和顺序与一个进程跑完全一样（SIM_CHILD 由父进程设置）。
//      包名写 original 时试打原版关卡（关卡写地图名，如 N10），我方按选关跳关的等级和装备。
// 我方默认用聪明的试打 AI（tools/sim-player-ai.ts：保护不能死的人、集火补刀、落脚点安全；SIM_AI=old 切回旧逻辑，TRACE_SMART=1 打印）。
// 关卡指定的开局指令见 tools/sim-orders.ts（TRACE_ORDERS=1 打印）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Battle, type BattleEvent } from '../src/rules/battle.ts';
import type { Unit } from '../src/rules/unit.ts';
import { bestAttack, holdFerry, mpItemSlot, planAi, takeFerry } from '../src/rules/ai.ts';
import { zoneDist } from '../src/rules/ferry.ts';
import { attackSkill, facingTowards } from '../src/rules/unit.ts';
import { watcherSees } from '../src/rules/combat.ts';
import { buildT2S, exeTables, loadGameData, loadStage } from '../src/rules/load.ts';
import { jumpTo } from '../src/rules/preset.ts';
import { joinLevel, newCampaign, partyOf } from '../src/rules/campaign.ts';
import type { StageInput } from '../src/rules/battle.ts';
import { useDiskCustomMaps } from '../src/packs/custom-maps-node.ts';
import { buildPack, compileStage, stageKind, type SpriteSheetJson } from '../src/packs/build.ts';
import { itemOf } from '../src/rules/data.ts';
import { DATA, NodeFiles } from './sim-lib.ts';
import { readPackDir } from '../src/packs/source-node.ts';
import { applyOrders, FIGHT_FIRST, hasOrder, setPackClassIds } from './sim-orders.ts';
import { actOrder, noteTurn, SMART, smartPlan, vipUids } from './sim-player-ai.ts';

useDiskCustomMaps(); // 自拼地图 packs/maps/*.json（§15.15）

export function loadPackFromDisk(id: string, base = loadGameData(new NodeFiles(DATA))) {
  const dir = path.resolve(import.meta.dirname, '../packs', id);
  const read = (p: string) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
  const { pack, stages } = readPackDir(id);
  const sheets: Record<string, SpriteSheetJson> = {};
  for (const c of pack.classes) if ('sheet' in c.sprite) sheets[c.sprite.sheet] = read(`${c.sprite.sheet}/sprites.json`);
  return buildPack(base, pack, stages, sheets);
}

const dist = (a: { x: number; y: number }, c: { x: number; y: number }) => Math.abs(a.x - c.x) + Math.abs(a.y - c.y);
/** 走到离 (x, y) 最近的能到的格子；走不动就原地防御 */
function walkTo(b: Battle, u: Battle['units'][number], x: number, y: number, ev: unknown[]) {
  // 按地形距离（绕开墙）挑最近的一格，不用直线距离，免得隔着墙卡住
  const field = b.board.distanceField([{ x, y }]);
  const d = (c: { x: number; y: number }) => field[c.y * b.board.width + c.x];
  const c = b.moveRange(u).green.reduce((a, g) => (d(g) < d(a) ? g : a), { x: u.x, y: u.y });
  if (c.x !== u.x || c.y !== u.y) ev.push(...b.move(u, c.x, c.y));
  if (b.canAct(u)) ev.push(...b.defend(u));
}

const isMain = import.meta.main ?? process.argv[1]?.endsWith('sim-pack.ts');
/** 命令行：去掉 -j / --jobs / -v 之后的位置参数（被测试 import 时不解析） */
const cli = !isMain ? { rest: [] as string[], jobs: 1, verbose: false } : (() => {
  const rest: string[] = [];
  let jobs = os.availableParallelism?.() ?? os.cpus().length;
  let verbose = false;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-j' || a === '--jobs') jobs = Number(argv[++i]);
    else if (a.startsWith('--jobs=')) jobs = Number(a.slice(7));
    else if (/^-j\d+$/.test(a)) jobs = Number(a.slice(2));
    else if (a === '-v') verbose = true;
    else rest.push(a);
  }
  if (!(jobs >= 1)) throw new Error('-j 要写正整数');
  return { rest, jobs: Math.floor(jobs), verbose };
})();
const parallel = isMain && !process.env.SIM_CHILD && (cli.jobs > 1 || cli.rest[1] === '--all');
if (parallel) void runParallel();

/** 跑一个子进程（同一个脚本、SIM_CHILD=1），返回它的输出 */
function child(args: string[], seed0: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1], ...args], {
      env: { ...process.env, SIM_CHILD: '1', SEED0: String(seed0), NODE_NO_WARNINGS: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`子进程 ${args.join(' ')} 退出码 ${code}`))));
  });
}

/**
 * 并行试打：把（关卡 × 一段种子）分给 jobs 个子进程，按原来的顺序拼回输出。
 * 每个子进程就是一次普通的串行试打（种子从 SEED0 + 1 起），所以结果和 -j 1 一样。
 */
async function runParallel() {
  const [id = 'mainline', stageId = 'jingyanggang', nArg = '20'] = cli.rest;
  const n = Number(nArg);
  const seed0 = Number(process.env.SEED0 ?? 0);
  const all = stageId === '--all';
  if (all && id === 'original') throw new Error('--all 只支持扩展包');
  const stages = all ? readPackDir(id).stages.filter((s) => stageKind(s) === '战役').map((s) => s.id) : [stageId];
  // 每段至少 3 局（子进程要先读一遍游戏数据，切太碎不划算）；--all 时一关一段就够分了
  const per = all ? n : Math.max(3, Math.ceil(n / cli.jobs));
  const tasks = stages.flatMap((st) => Array.from({ length: Math.ceil(n / per) }, (_, k) => ({ st, from: k * per, len: Math.min(per, n - k * per) })));
  const outs: string[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < tasks.length; i = next++) outs[i] = await child([id, tasks[i].st, String(tasks[i].len)], seed0 + tasks[i].from);
  };
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(cli.jobs, tasks.length) }, worker));
  for (const st of stages) {
    let wins = 0;
    for (let i = 0; i < tasks.length; i++) {
      if (tasks[i].st !== st) continue;
      const lines = outs[i].split('\n').filter((l) => l !== '');
      const last = lines.at(-1) ?? '';
      const m = /^胜 (\d+)\/\d+$/.exec(last);
      if (!m) throw new Error(`${st}：子进程输出没有胜率行\n${outs[i]}`);
      wins += Number(m[1]);
      if (!all || cli.verbose) for (const l of lines.slice(0, -1)) console.log(all ? `  ${l}` : l);
    }
    console.log(all ? `${st}  胜 ${wins}/${n}` : `胜 ${wins}/${n}`);
  }
  if (all) console.log(`${stages.length} 关，${((Date.now() - t0) / 1000).toFixed(0)} 秒（${cli.jobs} 个进程）`);
}

if (isMain && !parallel) {
  const [id = 'mainline', stageId = 'jingyanggang', n = '20'] = cli.rest;
  const files = new NodeFiles(DATA);
  const tr = buildT2S(files);
  const data = loadGameData(files, tr);
  let make: (seed: number) => StageInput;
  let stage: { id: string };
  const stageKey = id === 'original' ? stageId.toUpperCase() : `${id}/${stageId}`;
  if (id === 'original') {
    const stages = exeTables(files).stages;
    const st = stages.find((s) => s.mapName.toUpperCase() === stageKey);
    if (!st) throw new Error(`找不到原版关卡 ${stageId}`);
    const c = jumpTo(files, data, stages, st.index, newCampaign(0));
    stage = { id: st.mapName };
    make = (seed) => loadStage(files, data, st.mapName, { seed, text: tr, party: partyOf(c), joinLevel: joinLevel(c) });
  } else {
    const rt = loadPackFromDisk(id, data);
    setPackClassIds(rt.classIds);
    const ps = rt.stages.find((s) => !stageId || s.id === stageId)!;
    stage = ps;
    make = (seed) => compileStage(rt, ps, files, { seed, text: tr, preset: id === 'mainline' });
  }
  let wins = 0;
  for (let seed = 1 + Number(process.env.SEED0 ?? 0); seed <= Number(n) + Number(process.env.SEED0 ?? 0); seed++) {
    const input = make(seed);
    const b = new Battle(input);
    const goalBlock = input.blocks.find((x) => x.trigger.kind === 'area' && !(x.trigger.side && x.trigger.flagged) && x.ops.some((o) => o.op === 29));
    const gt = goalBlock?.trigger.kind === 'area' ? goalBlock.trigger : null;
    let goal = gt ? { who: gt.chars ?? [gt.char], x: (gt.x1 + gt.x2) >> 1, y: (gt.y1 + gt.y2) >> 1, x1: Math.min(gt.x1, gt.x2), x2: Math.max(gt.x1, gt.x2), y1: Math.min(gt.y1, gt.y2), y2: Math.max(gt.y1, gt.y2) } : null;
    const gtGoal = goal;
    const inGoal = (c: { x: number; y: number }) => !!goal && c.x >= goal.x1 && c.x <= goal.x2 && c.y >= goal.y1 && c.y <= goal.y2;
    /** 区域里离这人最近、没人站的格子（区域中心被人占了也能进去） */
    const goalCell = (u: Battle['units'][number]) => {
      let best = { x: goal!.x, y: goal!.y }, bd = Infinity;
      for (let y = goal!.y1; y <= Math.min(goal!.y2, b.board.height - 1); y++) for (let x = goal!.x1; x <= Math.min(goal!.x2, b.board.width - 1); x++) {
        if (!b.board.passable(x, y) || b.active().some((o) => o !== u && o.x === x && o.y === y)) continue;
        const d = dist(u, { x, y });
        if (d < bd) { bd = d; best = { x, y }; }
      }
      return best;
    };
    let sjHome: { x: number; y: number } | undefined;
    const walkHome = (u: Battle['units'][number], home: { x: number; y: number }) => {
      const reach = b.reachOf(u, u.stats.move);
      const field = b.board.distanceField([home]);
      let best = { x: u.x, y: u.y, cost: 0 };
      for (const n of reach.values()) if (field[n.y * b.board.width + n.x] < field[best.y * b.board.width + best.x] && !b.unitAt(n.x, n.y)) best = n;
      return best.x === u.x && best.y === u.y ? {} : { path: b.pathOf(reach, best) };
    };
    /** 照 AI 的打算走一步、出手；什么都做不了就防御 */
    const runPlan = (u: Battle['units'][number], plan: ReturnType<typeof planAi>) => {
      const last = plan.path?.at(-1);
      if (last && plan.path!.length > 1) ev.push(...b.move(u, last.x, last.y));
      if (plan.skill && plan.cell && plan.skill !== attackSkill(u, b.data)) ev.push(...b.useSkill(u, plan.skill, plan.cell));
      else if (plan.target && b.attackTargets(u).includes(plan.target)) ev.push(...b.attack(u, plan.target));
      else if (plan.rest && b.canAct(u)) ev.push(...b.rest(u));
      if (b.canAct(u)) ev.push(...b.defend(u));
    };
    /** 场上没有别的自己人（我方、友军）能替他清路 */
    const alone = (u: Battle['units'][number]) => !b.active().some((x) => x !== u && (x.side === 'player' || x.side === 'ally') && !b.spectators.has(x.uid));
    /** 剧本里「他死了就设标志 / 过关」、又不判负的敌人（失陷高唐州的殷天锡）：还在场上就是首要目标 */
    /** 要进区域的是跟着这个人走的友军（护母奔延安的王母跟着王進）：她身边 8 格内没敌人时这人带路，有敌人就先打【新】 */
    const leads = (u: Battle['units'][number], who: number[]) =>
      SMART && b.active().some((x) => x.side === 'ally' && x.ai.mode === 5 && who.includes(x.classId) && b.unitByChar(x.ai.target) === u && !b.foesOf(x).some((f) => dist(f, x) <= 8));
    const killBlocks = input.blocks.filter((x) => x.trigger.kind === 'death' && x.ops.some((o) => o.op === 29 || o.op === 103) && !x.ops.some((o) => o.op === 30));
    const killTarget = () => {
      for (const k of killBlocks) {
        if (b.hasFired(k.index) || k.trigger.kind !== 'death') continue;
        const t = k.trigger;
        const who = b.active().find((x) => x.side === 'enemy' && x.classId === t.char && !b.spectators.has(x.uid));
        if (who) return who;
      }
      return undefined;
    };
    const ev = [...b.begin()];
    while (b.pendingChoice) ev.push(...b.answer(0));
    // 选人（只身断追兵、梁山泊前夺路、叫阵晁家庄）：选默认推荐的人（等级最高的）
    while (b.pendingPick) ev.push(...b.choose(b.pendingPick.recommended));
    let guard = 0;
    while (b.status === 'playing' && guard++ < 60) {
      // 没有直接过关的区域时，用画面上标出的目标区域（区域只设标志、另有区块再过关，如旱地忽律放号箭）
      // 分几步的潜行关（时迁盗甲：先上梁、等五更、再拿皮匣）：过关区域还没轮到，就去画面上标出的当前目标；都没标就原地躲着
      const phased = !!gt?.flagged && b.watchZones().length > 0 && !(b as unknown as { flagsOk(x: unknown): boolean }).flagsOk(goalBlock);
      if (gt) goal = gtGoal;
      if (!gt || phased) {
        const z = b.objectiveZones().find((k) => k.kind === 'goal');
        goal = z ? { who: z.chars, x: (z.x1 + z.x2) >> 1, y: (z.y1 + z.y2) >> 1, x1: z.x1, x2: z.x2, y1: z.y1, y2: z.y2 } : null;
      }
      // 谁都能进的区域（智取无为军的探查点、放火点）：每个这样的区域派离它最近、还没分派的一个人去【新】
      const anyZones = !gt ? b.objectiveZones().filter((k) => k.kind === 'goal' && !k.chars.length) : [];
      const assigned = new Map<number, (typeof anyZones)[number]>();
      for (const z of anyZones) {
        const c = { x: (z.x1 + z.x2) >> 1, y: (z.y1 + z.y2) >> 1 };
        const field = b.board.distanceField([c]);
        const free = b.active().filter((x) => x.side === 'player' && !assigned.has(x.uid) && b.canAct(x));
        // 全员都要进去的区域（呼延灼挂帅的水寨）：每个人都派去
        if (z.all) for (const x of free) assigned.set(x.uid, z);
        const who = free.sort((p, q) => field[p.y * b.board.width + p.x] - field[q.y * b.board.width + q.x])[0];
        if (who && !z.all) assigned.set(who.uid, z);
      }
      const ferryOrders = new Map<number, (u: Battle['units'][number]) => ReturnType<typeof planAi> | null>();
      if (b.ferry && b.ferries) {
        const fz = b.ferries.zones, st = b.ferry;
        const heroes = b.active().filter((x) => x.side === 'player' && !b.spectators.has(x.uid));
        const free = new Set(heroes.map((x) => x.uid));
        const sj = heroes.find((x) => x.name.includes('宋江'));
        if (sj) {
          // 宋江和身边一人守在开场的位置附近（宋江倒下就输，真人也不会让他冲出去）
          const home = (sjHome ??= { x: sj.x, y: sj.y });
          const stay = (u: Battle['units'][number]) => bestAttack(b, u, undefined, u.stats.move, (c) => dist(c, home) <= 3) ?? (dist(u, home) > 3 ? walkHome(u, home) : {});
          free.delete(sj.uid);
          ferryOrders.set(sj.uid, stay);
          const buddy = heroes.filter((x) => free.has(x.uid)).sort((p, q) => dist(p, sj) - dist(q, sj))[0];
          if (buddy) { free.delete(buddy.uid); ferryOrders.set(buddy.uid, stay); }
        }
        fz.forEach((z, i) => {
          if (st.owner[i] !== 'ours') return;
          const c = { x: (z.x1 + z.x2) >> 1, y: (z.y1 + z.y2) >> 1 };
          for (const h of heroes.filter((x) => free.has(x.uid)).sort((p, q) => dist(p, c) - dist(q, c)).slice(0, 2)) {
            free.delete(h.uid);
            ferryOrders.set(h.uid, (u) => holdFerry(b, u, z));
          }
        });
        for (const uid of free) ferryOrders.set(uid, (u) => {
          const open = fz.map((z, i) => ({ z, i })).filter(({ i }) => st.owner[i] !== 'ours').sort((p, q) => zoneDist(p.z, u) - zoneDist(q.z, u))[0];
          return open ? takeFerry(b, u, open.z) : null;
        });
      }
      // 聪明的我方 AI（tools/sim-player-ai.ts）：认出倒下就判负的人，他们最后动
      const vip = SMART ? vipUids(b, input) : new Set<number>();
      if (SMART) noteTurn(b);
      for (const u of actOrder(b.active().filter((x) => x.side === 'player'), vip)) {
        if (b.status !== 'playing') break;
        if (!b.canAct(u)) continue;
        const zone = assigned.get(u.uid);
        // 不潜行时，附近 6 格有敌人就先打，清出路来再去
        if (zone && !b.watchZones().length && b.foesOf(u).some((f) => dist(f, u) <= 6)) goal = null;
        else if (zone) goal = { who: [u.classId], x: (zone.x1 + zone.x2) >> 1, y: (zone.y1 + zone.y2) >> 1, x1: zone.x1, x2: zone.x2, y1: zone.y1, y2: zone.y2 };
        else if (anyZones.length) {
          const z = b.objectiveZones().find((k) => k.kind === 'goal' && k.chars.includes(u.classId));
          goal = z ? { who: z.chars, x: (z.x1 + z.x2) >> 1, y: (z.y1 + z.y2) >> 1, x1: z.x1, x2: z.x2, y1: z.y1, y2: z.y2 } : null;
        }
        // 关卡给这人这回合下了指令（劫牢：伪装着先去开牢门）就先照指令走
        if (hasOrder(b, stageKey, u.classId, b.turn) && applyOrders(b, u, stageKey, ev, (x, y) => walkTo(b, u, x, y, ev))) continue;
        // 勾连枪法（钩镰枪破连环马）：够得着一串没昏迷的连环马（3 匹以上）就先钩【新】
        if (tryHook(b, u, ev)) continue;
        // 潜行关：有人被发现就全力去打倒发现的人；否则要逃的人绕开哨兵现在和下回合看得见的格子往区域走
        if (b.watchZones().length) {
          // 期限最近的发现者先打，用打他最狠的招
          const spotter = b.units.filter((w) => w.uid in b.spotters && w.alive && w.present).sort((p, q) => b.spotters[p.uid] - b.spotters[q.uid])[0];
          // 起了疑心的哨兵够得着就学鼠叫（时迁盗甲），先在原地叫，叫不到再走过去叫
          const tryCalm = () => {
            const calm = b.canAct(u) && b.skillsOf(u).find((k) => k.skill.calm && k.usable && k.hasTarget);
            const cell = calm && b.skillTargets(u, calm.skill)[0];
            if (calm && cell) ev.push(...b.useSkill(u, calm.skill, cell));
            return !!cell;
          };
          if (!spotter && tryCalm()) { if (b.canAct(u)) ev.push(...b.defend(u)); continue; }
          if (spotter) {
            const plan = bestAttack(b, u, spotter);
            const last = plan?.path?.at(-1);
            if (plan && last && plan.path!.length > 1) ev.push(...b.move(u, last.x, last.y));
            if (plan?.skill && plan.cell && plan.skill !== attackSkill(u, b.data)) ev.push(...b.useSkill(u, plan.skill, plan.cell));
            else if (plan?.target && b.attackTargets(u).includes(plan.target)) ev.push(...b.attack(u, plan.target));
            else {
              walkTo(b, u, spotter.x, spotter.y, ev);
              if (b.canAct(u) && b.attackTargets(u).includes(spotter)) ev.push(...b.attack(u, spotter));
            }
            if (b.canAct(u)) ev.push(...b.defend(u));
            continue;
          }
          if (goal && goal.who.includes(u.classId)) {
            // 每个哨兵现在和下回合可能站的位置、朝向（巡逻的沿直线往目标点走，走到了会掉头），半径多留 2 格给跟着走的公人
            // 有跟着走的友军（公人）时半径多留 2 格，没有就多留 1 格
            const pad = b.active().some((x) => x.side === 'ally') ? 2 : 1;
            // 认得这人是自己人的哨兵（石秀探庄巡庄庄客认卖柴的）不算眼睛；会盘问的另算「软眼睛」：能绕就绕，绕不过去再硬走
            const trusted = (w: { uid: number }) => !!input.watchTrust?.[w.uid]?.includes(u.classId);
            const soft = b.watchZones().filter((w) => trusted(w) && input.watchQuestion?.includes(w.uid)).map((w) => ({ x: w.x, y: w.y, facing: w.facing, r: w.r }));
            const eyes = b.watchZones().filter((w) => !trusted(w)).flatMap((w) => {
              const g = b.units[w.uid], route = b.patrolOf(g);
              const out = [{ x: w.x, y: w.y, facing: w.facing, r: w.r + pad }];
              if (!route) return out;
              const pt = g.ai.point, f = facingTowards(g, pt, g.facing);
              let x = g.x, y = g.y;
              for (let k = 0; k <= g.stats.move && (x !== pt.x || y !== pt.y); k++) {
                if (x !== pt.x) x += Math.sign(pt.x - x); else y += Math.sign(pt.y - y);
                out.push({ x, y, facing: f, r: w.r + pad });
              }
              if (x === pt.x && y === pt.y) out.push({ x, y, facing: (f + 2) % 4, r: w.r + pad });
              return out;
            });
            // 回合结束才过关的区域这回合走得进就直接进去（出班门：回合结束就过关，被看见也来不及了）
            const g0 = goal;
            const into = gt?.atTurnEnd && !phased && b.moveRange(u).green.find((c) => c.x >= g0.x1 && c.x <= g0.x2 && c.y >= g0.y1 && c.y <= g0.y2 && !b.active().some((o) => o !== u && o.x === c.x && o.y === c.y));
            if (into) { ev.push(...b.move(u, into.x, into.y)); tryCalm(); if (b.canAct(u)) ev.push(...b.defend(u)); continue; }
            const field = b.board.distanceField([{ x: goal.x, y: goal.y }]);
            const d = (c: { x: number; y: number }) => field[c.y * b.board.width + c.x];
            const safe = b.moveRange(u).green.filter((c) => !eyes.some((e) => b.sees(e, c, e.r) || dist(e, c) <= 1));
            const calm = safe.filter((c) => !soft.some((e) => watcherSees(e, c, e.r)));
            const best = (cs: { x: number; y: number }[]) => cs.reduce((a, g) => (d(g) < d(a) ? g : a), { x: u.x, y: u.y });
            const c0 = best(calm);
            const c = d(c0) < d(u) ? c0 : best(safe);
            if (c.x !== u.x || c.y !== u.y) ev.push(...b.move(u, c.x, c.y));
            tryCalm();
            if (b.canAct(u)) ev.push(...b.defend(u));
            continue;
          }
          // 潜行中没事做的人原地躲着，不去惊动睡着的敌人
          if (anyZones.length || phased) {
            ev.push(...b.defend(u));
            continue;
          }
        }
        // 关卡要求某几个人走到区域（劫法场逃到出口）：这几个人一律往区域走
        // 像真人一样护送：附近 5 格内有敌人就原地防御，等别人清出路来再走
        // 过关区域还没启用（剧本标志没设）而关卡给这人下了指令（一丈青：扈三娘没捉住前宋江别先跑回营寨）：先照指令走
        const gtIdle = !!gt?.flagged && !(b as unknown as { flagsOk(x: unknown): boolean }).flagsOk(goalBlock);
        if (goal && (goal.who.includes(u.classId) || leads(u, goal.who)) && !(gtIdle && (hasOrder(b, stageKey, u.classId, b.turn) || FIGHT_FIRST.has(stageKey)))) {
          // 这回合走得进区域就直接进去（还道村宋江钻神帐）【新】
          const inReach = b.moveRange(u).green.find((c) => inGoal(c) && !b.active().some((o) => o !== u && o.x === c.x && o.y === c.y));
          if (inReach && !inGoal(u)) { ev.push(...b.move(u, inReach.x, inReach.y)); if (b.canAct(u)) ev.push(...b.defend(u)); continue; }
          // 像真人一样绕开敌人：这回合走得到的格子里，离区域近、又不贴着敌人（4 格内）的优先【新】
          // 从区域往外广搜，敌人 5 格内的格子当成走不通（都绕不开时退回普通距离）
          const W = b.board.width, H = b.board.height, foes = b.foesOf(u);
          const safeField = new Float64Array(W * H).fill(Infinity);
          const q: number[] = [];
          for (let y = goal.y1; y <= Math.min(goal.y2, H - 1); y++) for (let x = goal.x1; x <= Math.min(goal.x2, W - 1); x++) { safeField[y * W + x] = 0; q.push(y * W + x); }
          for (let i = 0; i < q.length; i++) {
            const x = q[i] % W, y = (q[i] / W) | 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const X = x + dx, Y = y + dy, k = Y * W + X;
              if (X < 0 || Y < 0 || X >= W || Y >= H || safeField[k] !== Infinity || !b.board.passable(X, Y)) continue;
              if (foes.some((f) => dist(f, { x: X, y: Y }) <= 5)) continue;
              safeField[k] = safeField[q[i]] + 1; q.push(k);
            }
          }
          const field = b.board.distanceField([{ x: goal.x, y: goal.y }]);
          const score = (c: { x: number; y: number }) => (safeField[c.y * W + c.x] !== Infinity ? safeField[c.y * W + c.x] : 1000 + field[c.y * W + c.x]);
          const c = b.moveRange(u).green.filter((g) => !b.active().some((o) => o !== u && o.x === g.x && o.y === g.y)).reduce((a, g) => (score(g) < score(a) ? g : a), { x: u.x, y: u.y });
          // 附近 5 格有敌人、又有人替他清路：原地防御等一等；聪明 AI 下绕得开（走得到离敌人 5 格以外、通往区域的格子）就绕着走（旱地忽律朱贵去水亭放号箭）【新】
          const detour = SMART && safeField[c.y * W + c.x] !== Infinity && (c.x !== u.x || c.y !== u.y);
          // 只剩自己一个（失陷高唐州李逵从后门逃）：没人替他清路，等也没用，就一直往区域赶，落脚处够得着人才顺手打（负责人 2026-12-01：像夺渡口那样赶路）
          if (b.foesOf(u).some((f) => dist(f, u) <= 5) && !alone(u) && !detour) ev.push(...b.defend(u));
          else if (inGoal(u)) ev.push(...b.defend(u));
          else {
            if (c.x !== u.x || c.y !== u.y) ev.push(...b.move(u, c.x, c.y));
            if (alone(u) && b.canAct(u)) runPlan(u, bestAttack(b, u, undefined, 0) ?? {});
            if (b.canAct(u)) ev.push(...b.defend(u));
          }
          continue;
        }
        // 能劝人收手的人（梁山截路的宋江）走到最近一个还没劝住的人身边；走到某人身边就过关的（赌坊劝架拦李逵），谁都往那人身边走
        const plea = input.blocks
          // 聪明 AI：剧本条件还没满足（山径收草寇要等头领伤重才能劝降）就先不去【新】
          .filter((x) => x.trigger.kind === 'near' && !b.hasFired(x.index) && (!SMART || (b as unknown as { flagsOk(x: unknown): boolean }).flagsOk(x)) && ((x.trigger.by === u.classId && x.ops.some((o) => o.op === 121 || o.op === 103)) || (x.trigger.by === undefined && x.ops.some((o) => o.op === 29 || o.op === 103))))
          .map((x) => x.trigger)
          // 指定了谁去的、被揪住的自己人也算（长街遇石秀：石秀走到杨雄身边替他挣脱）【新】
          .map((t) => (t.kind === 'near' ? b.units.find((f) => f.uid === t.uid && f.alive && f.present && (f.side === 'enemy' || f.side === 'ally' || (SMART && t.by === u.classId && b.isBound(f)))) : undefined))
          .filter((t) => t !== undefined)
          .sort((p, q) => dist(p, u) - dist(q, u))[0];
        if (plea) {
          walkTo(b, u, plea.x, plea.y, ev);
          continue;
        }
        // 有被绑的自己人：最近的一个人先过去松绑
        const bound = b.active().find((x) => x.side === 'player' && x.stunTurns >= 1000 && x.uid !== b.cart?.uid);
        if (bound && b.active().filter((x) => x.side === 'player' && x.stunTurns < 1000).sort((p, q) => dist(p, bound) - dist(q, bound))[0] === u) {
          walkTo(b, u, bound.x, bound.y, ev);
          if (b.canAct(u)) ev.push(...b.defend(u));
          continue;
        }
        // 开局站得太靠前的人先后撤；关卡指定的开局指令（tools/sim-orders.ts）
        if (applyOrders(b, u, stageKey, ev, (x, y) => walkTo(b, u, x, y, ev))) continue;
        // 我方也按敌方 AI 走：打得到就打（含技能），血少于一半先吃药，否则朝老虎走
        const heal = u.hp < u.stats.maxHp * (vip.has(u.uid) ? 0.6 : 0.45) ? b.usableSlots(u)[0] : undefined;
        if (heal !== undefined) ev.push(...b.useItem(u, heal, u));
        // 气不到三成：包里有只回气的药（包子之类）就吃（负责人 2026-11-27）
        // SIM_STORY_ITEM=1：剧情道具（破高廉的天书）身边 8 步内有 6 个以上敌人就用（默认不用，算悲观的胜率）
        if (process.env.SIM_STORY_ITEM) {
          const k = u.slots.findIndex((id) => id && itemOf(b.data, id)?.story);
          if (k >= 0 && b.foesOf(u).filter((t) => Math.abs(t.x - u.x) + Math.abs(t.y - u.y) <= 8).length >= 6) ev.push(...b.useItem(u, k, u));
        }
        const mpSlot = mpItemSlot(b, u);
        if (mpSlot >= 0 && b.usableSlots(u).includes(mpSlot)) ev.push(...b.useItem(u, mpSlot, u));
        if (!b.foesOf(u).length && !b.escape?.hold) {
          // 还没遇到敌人：往冈上（地图上方）走
          const c = b.moveRange(u).green.reduce((a, x) => (x.x + x.y < a.x + a.y ? x : a), { x: u.x, y: u.y });
          ev.push(...b.move(u, c.x, c.y));
          if (b.canAct(u)) ev.push(...b.wait(u));
          continue;
        }
        // 打倒某个敌人就过关或进下一段（失陷高唐州的殷天锡）：这回合打得到他就先打他（负责人 2026-12-01：核心打他）。
        // 打不到的照常打；试过打不到也往他那边赶，冲散了阵形，活捉跳涧虎、盘陀路等关胜率掉一半，所以不赶
        const key = killTarget();
        if (key) {
          const hit = bestAttack(b, u, key);
          if (hit) { runPlan(u, hit); continue; }
        }
        // 夺渡口（白龙庙）：宋江和身边一人照常打；每个我方渡口留离它最近的两人守；其余的人去夺离自己最近、不在我方手里的渡口
        const plan = (b.ferry && ferryOrders.get(u.uid)?.(u)) || (SMART ? smartPlan(b, u, vip) : planAi(b, u));
        if (SMART && plan.healSlot !== undefined && b.usableSlots(u).includes(plan.healSlot)) ev.push(...b.useItem(u, plan.healSlot, u));
        const last = plan.path?.at(-1);
        if (last && plan.path!.length > 1) ev.push(...b.move(u, last.x, last.y));
        if (plan.skill && plan.cell && plan.skill !== attackSkill(u, b.data)) ev.push(...b.useSkill(u, plan.skill, plan.cell));
        else if (plan.target && b.attackTargets(u).includes(plan.target)) ev.push(...b.attack(u, plan.target));
        else if (plan.rest && b.canAct(u)) ev.push(...b.rest(u)); // 赶路后休息（强行军走完本回合就结束了）
        else if (b.canAct(u)) ev.push(...b.defend(u));
      }
      if (process.env.TRACE_POS) console.log(`  回合 ${b.turn}:`, b.units.filter((u) => u.side === 'player' && u.present).map((u) => `${u.name}(${u.x},${u.y})`).join(' '), '发现', JSON.stringify(b.spotters));
      if (process.env.TRACE_TURN) { const n = (side: string) => b.active().filter((u) => u.side === side && !b.spectators.has(u.uid)).length; console.log(`  回合 ${b.turn}: 我方 ${n('player')} 友军 ${n('ally')} 敌 ${n('enemy')}`); }
      if (b.status === 'playing') ev.push(...b.endPlayerPhase());
      while (b.pendingPick) ev.push(...b.choose(b.pendingPick.recommended));
    }
    // TRACE_MSG=正则：打印匹配的战报（三打祝家庄看开门、救人、拖人）
    if (process.env.TRACE_MSG) { const re = new RegExp(process.env.TRACE_MSG); let t = 0; for (const e of ev) { if (e.type === 'phase') t = e.turn; if ((e.type === 'message' || e.type === 'narrate') && re.test(e.text)) console.log('  ', t, e.text); } }
    if (process.env.TRACE_STATUS) for (const e of ev) if ((e as { type: string }).type === 'status') console.log('  ', b.turn, JSON.stringify(e));
    if (process.env.TRACE) for (const e of ev) if (e.type === 'attack') console.log('  ', b.units.find((u) => u.uid === e.uid)!.classId, e.skill.name, e.hits.map((h) => `${h.uid}:${JSON.stringify(h.result)}`).join(' '));
    const said = ev.filter((e) => e.type === 'narrate' || e.type === 'say').map((e) => ('text' in e ? e.text : '').slice(0, 8));
    if (b.status === 'won') wins++;
    const hp = (u: (typeof b.units)[number]) => `${b.data.charNames[u.classId] ?? u.classId} ${u.hp}/${u.stats.maxHp} 级${u.level}`;
    // 我方和敌方首领（体力上限最高的敌人）的剩余体力
    const me = b.units.filter((u) => u.side === 'player' && u.present).map(hp).join('、');
    const boss = b.units.filter((u) => u.side === 'enemy').sort((a, c) => c.stats.maxHp - a.stats.maxHp)[0];
    const left = b.units.filter((u) => u.side === 'enemy' && u.present && u.hp > 0).length;
    const flags =
      stage.id === 'jingyanggang' ? `  折棒 ${said.some((s) => s.startsWith('武松双手')) ? '是' : '否'}  泄气 ${said.some((s) => s.startsWith('原来那大虫')) ? '是' : '否'}` : '';
    if (process.env.TRACE_TURN) console.log('  剩下的敌人：', b.active().filter((u) => u.side === 'enemy').map((u) => `${u.name}(${u.x},${u.y}) ai${u.ai.mode} ${u.hp}/${u.stats.maxHp}${b.spectators.has(u.uid) ? ' 观战' : ''}`).join(' '));
    console.log(`种子 ${seed}: ${b.status} 第 ${b.turn} 回合  ${me}  ${boss ? hp(boss) : ''}  敌人剩 ${left}${flags}`);
  }
  console.log(`胜 ${wins}/${n}`);
}

/** 勾连枪法【新】：这回合走得到的格子里，挑一处能钩到最长一串（没昏迷的、3 匹以上）连环马的地方出手 */
function tryHook(b: Battle, u: Unit, ev: BattleEvent[]): boolean {
  const k = b.skillsOf(u).find((m) => m.skill.hookChain && m.usable);
  if (!k) return false;
  const stands = [{ x: u.x, y: u.y }, ...b.moveRange(u).green.filter((g) => !b.active().some((o) => o !== u && o.x === g.x && o.y === g.y))];
  let best: { at: { x: number; y: number }; cell: { x: number; y: number }; n: number } | null = null;
  for (const at of stands)
    for (const cell of b.skillCells(u, k.skill, at)) {
      const t = b.affected(u, k.skill, cell, at).find((h) => h.side !== u.side && b.data.classes[h.classId]?.chain);
      if (!t) continue;
      const group = b.chainGroup(t), n = group.filter((v) => v.stunTurns === 0).length;
      // 像真人一样别钻进敌堆：钩完以后 3 格内还能动的别的敌人不超过 1 个
      const loose = b.foesOf(u).filter((f) => !group.includes(f) && f.stunTurns === 0 && Math.abs(f.x - at.x) + Math.abs(f.y - at.y) <= 3).length;
      if (n >= 3 && loose <= 1 && (!best || n > best.n)) best = { at, cell, n };
    }
  if (!best) return false;
  if (best.at.x !== u.x || best.at.y !== u.y) ev.push(...b.move(u, best.at.x, best.at.y));
  if (b.canAct(u)) ev.push(...b.useSkill(u, k.skill, best.cell));
  if (b.canAct(u)) ev.push(...b.defend(u));
  return true;
}
