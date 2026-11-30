// Battle 的一部分：剧本：触发条件、区块执行、指令（PAS 操作码 + 扩展包指令）、胜负条件显示、登场 / 退场 / 重生。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import { AREA_HINT, BOUND_TURNS, TURN_HINT_STAGES, type BattleGoal, type Battle } from './battle.ts';
import { markLine } from '../i18n/index.ts';
import type { DidAction, PasBlock, PasCond, PasOp } from '../formats/pas.ts';
import { key, pathTo, type Cell } from './board.ts';
import { killGold } from './gold.ts';
import { killerShare, killExp, teamShare } from './exp.ts';
import { buffShort, type BuffStat, freeBagSlot, SLOT_COUNT } from './data.ts';
import { dist, facingTowards, refreshStats, resists, type Unit } from './unit.ts';

const GOAL_LABEL = { win: '胜利条件：', lose: '失败条件：', hint: '提示：' } as const;

export const scriptMethods = {
  /** 走到某人身边的触发；返回 false 表示已经分出胜负 */
  checkNear(this: Battle, turnEnd = false): boolean {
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
  },

  /** map.seal 封死的格子和现在开没开（画面据此显示 / 隐藏门板） */
  sealState(this: Battle): { x: number; y: number; tile?: number; open: boolean }[] {
    return [...this.sealed, ...this.trapSeals].map((c) => ({ ...c, open: this.unsealed.has(c.y * this.board.width + c.x) }));
  },

  runTurnTriggers(this: Battle, param: number) {
    this.turnEndCheck = true;
    try {
      this.turnTriggers(param);
    } finally {
      this.turnEndCheck = false;
    }
  },

  turnTriggers(this: Battle, param: number) {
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
  },

  /**
   * 敌军回合开始时的回合区块【新】（破高廉，负责人 2026-11-28：高廉在敌军回合一开始作法，招出来的神兵猛兽当回合就动）：
   * {turn: n, enemyPhase: true} 在第 n 回合的敌军回合开始、敌人行动之前执行
   */
  enemyPhaseTriggers(this: Battle) {
    // 这时候登场的人（平常敌军回合登场要等下回合）当回合就跟着行动
    const away = this.units.filter((u) => u.side === 'enemy' && !u.present);
    for (const b of this.blocks) {
      if (b.trigger.kind !== 'turn' || !b.trigger.enemyPhase || this.fired.has(b.index) || this.status !== 'playing') continue;
      if (b.trigger.turn + 1 === this.turn && (!b.trigger.flagged || this.flagsOk(b))) this.runBlock(b);
    }
    if (this.status === 'playing') this.runCondBlocks();
    for (const u of away) if (u.present && u.alive && u.side === 'enemy') u.ended = u.stunTurns > 0;
  },

  /** 还没执行的回合增援区块（回合触发、点名放人、不判胜负），按（可能提前了的）回合先后排 */
  pendingWaves(this: Battle): PasBlock[] {
    const at = (b: PasBlock) => this.turnAt[b.index] ?? (b.trigger.kind === 'turn' ? b.trigger.turn : 0);
    return this.blocks
      .filter((b) => b.trigger.kind === 'turn' && b.trigger.turn > 0 && !this.fired.has(b.index))
      .filter((b) => b.ops.some((o) => o.op === 12) && !b.ops.some((o) => o.op === 29 || o.op === 30))
      .sort((a, b) => at(a) - at(b) || a.index - b.index);
  },

  /**
   * stage-tune 的 rushOnDeath【新】（负责人 2026-11-15，N14 王倫）：那人倒下时下一波增援马上登场，
   * 再下一波在下一回合开始时登场，依此类推；本来就更早的不推后。
   */
  rushWaves(this: Battle) {
    const [first, ...rest] = this.pendingWaves();
    if (!first) return;
    rest.forEach((b, i) => {
      const at = this.turnAt[b.index] ?? (b.trigger.kind === 'turn' ? b.trigger.turn : 0);
      this.turnAt[b.index] = Math.min(at, this.turn + i);
    });
    this.runBlock(first);
  },

  /** 记下刚做的操作，等 checkDid 判 did 触发（只记剧本里用得到的人，免得队列白长） */
  noteDid(this: Battle, u: Unit, action: DidAction, item?: number) {
    if (this.blocks.some((b) => b.trigger.kind === 'did' && !this.fired.has(b.index))) this.didQueue.push({ uid: u.uid, action, ...(item !== undefined ? { item } : {}) });
  },

  /**
   * did 触发（教学关，§15.26）：按做的先后，每个操作执行配得上的、还没执行过、标志满足的区块。
   * 只判刚做的操作：判完就清空，所以先做了某个操作、后来才设上标志的不算。
   */
  checkDid(this: Battle) {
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
  },

  /** 组合条件等其它区块：状态满足就执行（EXE 0x412000 逐块调用 0x411410 求值） */
  /** near / hp 区块的 if / unless 标志（没写时条件是默认的 {type 0}，不判） */
  /** 比武点到为止【新】：这人有还没执行、标志也满足的 spare 体力区块，挨打至少留 1 点体力（区块随后照常触发认输） */
  spared(this: Battle, t: Unit): boolean {
    return this.blocks.some((b) => {
      const g = b.trigger;
      return g.kind === 'hp' && !!g.spare && !this.fired.has(b.index) && (g.uid !== undefined ? g.uid === t.uid : g.char === t.classId) && this.flagsOk(b);
    });
  },

  flagsOk(this: Battle, b: PasBlock): boolean {
    const c = b.cond;
    if (!('op' in c) && c.type !== 100 && c.type !== 101) return true;
    let sel: Unit | undefined;
    return this.evalCond(c, (u) => (sel = u), () => sel);
  },

  runCondBlocks(this: Battle) {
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
  },

  /** 分阶段胜负条件（goals）按当前剧本标志算出要显示的几行 */
  goalLines(this: Battle): string[] {
    const g = this.goals!;
    const on = (x: BattleGoal) => x.if.every((f) => this.flags.has(f)) && x.unless.every((f) => !this.flags.has(f));
    const lines: string[] = [];
    for (const k of ['win', 'lose', 'hint'] as const) {
      // 胜负条件取最后一个有效的；提示是几条互不相干的，有效的全列出来
      const hits = k === 'hint' ? g.filter((x) => x[k] && on(x)) : [...g].reverse().filter((x) => x[k] && on(x)).slice(0, 1);
      for (const t of hits.flatMap((x) => x[k]!)) lines.push(GOAL_LABEL[k] + t.replace(/%[NX]/g, this.data.heroName).replace(/%M/g, this.data.heroNickname ?? ''));
    }
    return lines;
  },

  /**
   * 分阶段胜负条件【新】（lolo 2026-11-25）：剧本跑完一段、标志变了以后重算，和正在显示的不一样就换上并弹出来。
   * 剧本还在跑（嵌套的区块）时先不算，等这一段剧情演完再弹，免得插在对白中间。
   */
  syncGoals(this: Battle) {
    if (!this.goals || this.scriptDepth > 0 || this.status !== 'playing') return;
    const lines = this.goalLines();
    if (lines.join('\n') === this.objectives.join('\n')) return;
    // 只是收起了用不着的提示（已经惊动、绳索已割断）就悄悄换掉，不弹窗
    const quiet = lines.every((l) => this.objectives.includes(l));
    this.objectives = lines;
    if (!quiet) this.emit({ type: 'objective', lines });
  },

  /**
   * 条件求值（EXE 0x411220）。0 回合；1 死亡（0x400 = 我方全灭、0xFF = 敌方全灭）；2 某人已现身；3 指令 27 的标志；
   * 4 选定某人（之后 5–10 比较他的坐标：5 x =、6 y =、7 x ≥、8 y ≥、9 x ≤、10 y ≤）；11 某人活着（0xFF = 我方无人阵亡）。
   * 角色号 ≥ 1000 时为 角色号 − 1000，且不论是否隐藏；< 1000 时隐藏的人算不在。
   * "隐藏"只指退场标志 0x20000（EXE 0x411020 只看这一位）：埋伏中的单位（0x40000，AI 模式 6/9）虽然不在地图上，
   * 也算在。N12 的朱仝开场就被剧本改成埋伏，以前被当成"已死"，一开场就过关；N02 的"所有嘍囉死亡"也会漏算埋伏的嘍囉。
   */
  evalCond(this: Battle, c: PasCond, select: (u: Unit | undefined) => void, selected: () => Unit | undefined): boolean {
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
  },

  /**
   * 胜利条件后面的提示【新】：原版文字没说清楚怎么达成、实际只看回合数的关卡，补一句第几回合。
   * N13「引诱何涛深入蓼儿洼」：区块 2 只有条件「回合 = 10」（没有坐标判断），第 11 回合开始时伏兵登场、胜利条件换成打败所有敌人。
   */
  objectiveHint(this: Battle, b: PasBlock): string {
    if (!(TURN_HINT_STAGES as readonly string[]).includes(this.name.toUpperCase())) return '';
    const next = this.blocks.find(
      (x) => x.index > b.index && x.trigger.kind === 'turn' && x.trigger.turn > 0 && x.ops.some((o) => o.op === 32),
    );
    if (!next || next.trigger.kind !== 'turn') return '';
    return this.tr(`（堅持到第 ${next.trigger.turn + 1} 回合，伏兵出現）`);
  },

  /**
   * 执行一个 PAS 区块（指令 12–21 由 EXE 0x411690 分派）：12 选人（隐藏的随之登场）、13 说话、14/15 坐标、16 AI 模式、
   * 17 动作（见下）、29 过关旁白（区块结束后判胜）、30 失败结局、31–33 条件、35 回合限制。28 = 区块结束（0x411cf9）。
   */
  runBlock(this: Battle, b: PasBlock) {
    if (this.fired.has(b.index)) return;
    this.scriptDepth++;
    try {
      this.runBlockOps(b);
    } finally {
      this.scriptDepth--;
    }
    this.refreshChains();
    this.syncGoals();
  },

  runBlockOps(this: Battle, b: PasBlock) {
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
        // 110 换天色（text = night / dusk / snow / snownight，空 = 恢复白天）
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
  },

  /** 指令 27：打开选人（提示取同一区块里指令 27 之前最后一句旁白，没有就用重制版的文字） */
  openPick(this: Battle, b: PasBlock, at: number, textOf: (i: number) => string, args?: PasOp['args']) {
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
    // 选几个人【新】（梁山泊前夺路：主角一定上，另选 count 人）：在场的主角不用选、不退场；
    // any【新】（只身断追兵，负责人 2026-11-30）：主角也在名单里，和别人一样可选可不选
    const count = args?.count ?? 1;
    const leader = args?.count && !args.keep && !args.any ? mine.filter((u) => u.present && u.classId === 0) : [];
    if (leader.length) candidates = candidates.filter((u) => !leader.includes(u));
    const best = [...candidates].sort((a, c) => c.level - a.level || a.uid - c.uid).slice(0, count);
    this.pendingPick = {
      prompt: prompt || (/^train/i.test(this.name) ? '請選擇與王進過招的人' : '請選擇出戰的人'),
      candidates: candidates.map((u) => u.uid),
      required: args?.keep || args?.any ? [] : [...mine.filter((u) => !u.present && u.classId === 0), ...leader].map((u) => u.uid),
      count,
      recommended: best.map((u) => u.uid),
      ...(args?.keep ? { watch: true } : {}),
    };
    this.emit({ type: 'pick', pick: this.pendingPick });
  },

  appear(this: Battle, u: Unit) {
    const c = this.nearestReachableFree(u) ?? this.board.nearestFree(u.x, u.y, this.occupied(u)) ?? u;
    u.x = c.x;
    u.y = c.y;
    u.present = true;
    const ambush = this.ambushers.has(u.uid) || (u.side === 'enemy' && this.turn > 1);
    this.ambushers.delete(u.uid);
    u.ended = u.side === this.phase;
    this.emit({ type: 'appear', uid: u.uid, x: u.x, y: u.y, ambush });
  },

  hide(this: Battle, u: Unit, ambush: boolean) {
    u.present = false;
    u.defending = false;
    if (ambush) this.ambushers.add(u.uid);
    this.emit({ type: 'leave', uid: u.uid });
  },

  /** 登场格：从 u 的位置走得到、没人占、路最短的格子（盘陀路石秀到宋江身边，别出在墙那边）；起点不可走就交给 nearestFree */
  nearestReachableFree(this: Battle, u: Unit): Cell | null {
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
  },

  respawn(this: Battle, u: Unit, near?: Unit, cell?: Cell) {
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
  },

  offField(this: Battle, id: number) {
    const u = this.unit(id);
    return !!u && (!u.alive || (!u.present && !this.ambushers.has(u.uid)));
  },

  /**
   * 133 刷兵 / 补位【新】：sets = 几组人（ACT 序号），gates = 每组属于第几座门（门开了这组就不刷）。
   * 默认：挑第一组全都不在场的，整组刷出（每座门的一波出击）。one：只刷一个人，从第 (回合数 % 组数) 组起轮着找、
   * 不在场且开场位置没人占的那个（弓手补位，每回合最多一个）。
   */
  /** 返回刷出来的第一个人（没刷出来是 undefined），喊话用 */
  respawnSets(this: Battle, sets: number[][], gates: number[] = [], one = false, near?: Unit, cell?: Cell): Unit | undefined {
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
  },
};
