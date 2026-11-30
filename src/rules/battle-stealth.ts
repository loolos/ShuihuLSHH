// Battle 的一部分：潜行与伪装：哨兵视野、盘问、识破、警报（stealth / disguise）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle } from './battle.ts';
import { type Cell } from './board.ts';
import { watcherSees } from './combat.ts';
import { hitExp } from './exp.ts';
import { type SkillDef } from './data.ts';
import { dist, facingTowards, refreshStats, type Unit } from './unit.ts';

/** 哨兵盘问时说的话（石秀探庄） */
const QUESTIONS = ['站住！卖柴的，你往哪里去？', '兀那汉子，哪里来的？把担子放下看看！', '卖柴的，这条路不许乱走！', '你是哪个村的？怎地面生？']

export const stealthMethods = {
  /** 这条路上第一格被会盘问、这回合还会拦人的哨兵看见的位置（0 = 没有） */
  questionStop(this: Battle, u: Unit, path: { x: number; y: number }[]): number {
    if (u.side !== 'player' || !this.watchQuestion.size || this.stealthOver) return 0;
    for (let i = 1; i < path.length; i++)
      for (const [uid, r] of this.watchers) {
        const w = this.units[uid];
        if (!this.watchQuestion.has(uid) || !w?.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0 || uid in this.spotters) continue;
        if (!this.watchTrust.get(uid)?.includes(u.classId) || !this.mayQuestion(uid, u.uid)) continue;
        if (this.sees(w, path[i], r)) return i;
      }
    return 0;
  },

  /** 伪装的人这条路上第一格走进看得穿伪装的人（劫牢的包节级、巡逻兵丁）视线的位置（0 = 没有）【新】 */
  seerStop(this: Battle, u: Unit, path: { x: number; y: number }[]): number {
    if (!u.disguised || !this.seers.size) return 0;
    for (let i = 1; i < path.length; i++)
      for (const [uid, r] of this.seers) {
        const w = this.unit(uid);
        if (!w || !w.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0 || this.watchTrust.get(uid)?.includes(u.classId)) continue;
        if (this.sees(w, path[i], r) && !this.coveredAt(path[i])) return i;
      }
    return 0;
  },

  /**
   * 这一格在掩护范围里【新】（StageInput.disguise.cover，雪夜出沧州：混在柴进的猎队里）：离他 range 步以内；
   * 他这回合走过一段（剧本按回合往前挪），这回合开始时那一格周围也算，免得人跟不上他就被识破
   */
  coveredAt(this: Battle, c: { x: number; y: number }): boolean {
    const cv = this.disguiseCover;
    const e = cv && this.unit(cv.uid);
    if (!cv || !e || !e.alive || !e.present) return false;
    const near = (p: { x: number; y: number }) => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) <= cv.range;
    return near(e) || (!!this.coverFrom && near(this.coverFrom));
  },

  mayQuestion(this: Battle, watcher: number, who: number) {
    const last = this.questioned.get(`${watcher}:${who}`);
    return last === undefined || this.turn - last > 2;
  },

  /**
   * 哨兵看不看得见这一格【新】：正前方、半径以内（watcherSees）；时迁盗甲（stealth.walls）另外要求视线不被墙、家具挡住，
   * 藏身格（stealth.hide，博风板边）谁都看不见
   */
  sees(this: Battle, w: { x: number; y: number; facing: number }, c: { x: number; y: number }, r: number): boolean {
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
  },

  /** 起了疑的哨兵要去查看的格子【新】（AI 用） */
  alertOf(this: Battle, u: Unit): Cell | undefined {
    return this.stealthOver ? undefined : this.alerts[u.uid];
  },

  /** AI 13 巡逻的路线【新】 */
  patrolOf(this: Battle, u: Unit): readonly { x: number; y: number }[] | undefined {
    return this.patrols.get(u.uid);
  },

  /** 还在警戒的哨兵（活着、在场、没被发现过的敌人）和他们的警戒半径，画面上画警戒范围用【新】 */
  watchZones(this: Battle): { uid: number; x: number; y: number; facing: number; r: number; spotted: boolean; /** 起疑半径（比 r 大才有）、已经起疑 */ r2?: number; alert?: boolean }[] {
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
  },

  /** 去掉伪装【新】：text = 飘的字（空串不飘）；被识破（不是剧本去掉）时设上关卡的 disguise.flag 并判条件区块 */
  unmask(this: Battle, u: Unit, text: string, reveal = true) {
    if (!u.disguised) return;
    u.disguised = false;
    if (u.disguiseMove) refreshStats(u, this.data);
    this.lockUndo();
    if (text) this.emit({ type: 'status', uid: u.uid, text });
    if (reveal && this.disguiseFlag !== undefined && !this.flags.has(this.disguiseFlag)) {
      this.flags.add(this.disguiseFlag);
      this.runCondBlocks();
    }
  },

  /** 看得穿伪装的人（劫牢的包节级）正前方警戒半径里有伪装的人（他认得的不算）就识破【新】 */
  checkSeers(this: Battle) {
    for (const [uid, r] of this.seers) {
      const w = this.unit(uid);
      if (!w || !w.alive || !w.present || w.side !== 'enemy' || w.stunTurns > 0) continue;
      for (const t of this.active()) {
        if (!t.disguised || this.watchTrust.get(uid)?.includes(t.classId) || !this.sees(w, t, r) || this.coveredAt(t)) continue;
        this.emit({ type: 'say', uid, speaker: w.name, text: '且慢！你是什么人？' });
        this.unmask(t, '识破');
        if (this.status !== 'playing') return;
      }
    }
  },

  /** 剧本把伪装的人现出原形（op 130）或扮上（op 131）【新】；all = 全部伪装的人 */
  scriptDisguise(this: Battle, on: boolean, u?: Unit, quiet = false) {
    if (!on) {
      for (const t of u ? [u] : this.units.filter((x) => x.disguised)) this.unmask(t, quiet ? '' : '现出原形', false);
      return;
    }
    if (u && !u.disguised) {
      u.disguised = true;
      if (u.disguiseMove) refreshStats(u, this.data);
      if (!quiet) this.emit({ type: 'status', uid: u.uid, text: '伪装' });
    }
  },

  /**
   * 潜行关【新】：哨兵（活着、在场、没被打昏的敌人）正前方警戒半径内（watcherSees）有我方或友军的人，或者他挨了打，就被发现。发现的人喊起来、转为出战（AI 0），
   * 要在下个我方回合结束前打倒他（见 endPlayerPhase）。
   */
  checkSpotted(this: Battle) {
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
  },

  /** 哨兵起疑【新】：转身朝那一格看，飘「起疑」说一句；已经在疑那一格就不再说 */
  raiseAlert(this: Battle, w: Unit, t: Cell) {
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
  },

  /** 学鼠叫【新】（时迁盗甲）：不伤人、不惊动；作用到的起了疑的哨兵疑心消掉，说一句「原来是老鼠」 */
  calmCast(this: Battle, u: Unit, skill: SkillDef, targets: Unit[], area: Cell[], cell: Cell) {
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
  },

  /** 酒席上动手【新】：被打的人身边 sight 格内有醒着的敌人（自己醒着也算），就惊动了（设上 banquet.flag） */
  checkAlarm(this: Battle, targets: Unit[]) {
    const b = this.banquet!;
    const awake = this.active().filter((w) => w.side === 'enemy' && w.stunTurns === 0 && !this.spectators.has(w.uid));
    if (targets.some((t) => t.side === 'enemy' && awake.some((w) => dist(w, t) <= b.sight))) this.flags.add(b.flag);
  },
};
