// Battle 的一部分：蹴鞠外传（§15.25）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle, BattleEvent, CujuState, KickPreview } from './battle.ts';
import { type Cell } from './board.ts';
import { type SkillDef } from './data.ts';
import { isSupportSkill } from './skills.ts';
import { basicReaches, inField as fieldHas, kickCritChance, kickDistance, kickHitChance, kickPower, MISS_FACTOR, resolveBall, rollKick, throwIn, traceLine, type BallPlayer, type CujuRules, type Team } from './cuju.ts';
import { cujuPhase } from './cuju-ai.ts';
import { attackRange, attackSkill, facingTowards, type Side, type Unit } from './unit.ts';

export const cujuMethods = {
  setupCuju(this: Battle, rules: CujuRules) {
    const starts: CujuState['starts'] = {};
    const roles: CujuState['roles'] = {};
    for (const team of ['player', 'enemy'] as const) {
      const g = rules.goals[team];
      const gy = (g.y1 + g.y2) / 2;
      const mine = this.units.filter((u) => u.side === team && u.present && !this.spectators.has(u.uid));
      mine.sort((a, b) => Math.abs(a.x - g.x) + Math.abs(a.y - gy) - (Math.abs(b.x - g.x) + Math.abs(b.y - gy)));
      mine.forEach((u, i) => {
        starts[u.uid] = { x: u.x, y: u.y, facing: u.facing };
        roles[u.uid] = i === 0 ? 'keeper' : i <= 2 ? 'back' : 'forward';
      });
    }
    this.cuju = { rules, ball: { x: rules.kickoff[0], y: rules.kickoff[1] }, score: { player: 0, enemy: 0 }, locked: false, over: false, starts, roles };
  },

  /** 格子在不在球场里（不是蹴鞠关时 = 在地图上） */
  inField(this: Battle, c: Cell): boolean {
    return this.cuju ? fieldHas(this.cuju.rules, c) : this.board.inBounds(c.x, c.y);
  },

  /** 场上踢球的人（踢球的人可以假设站在 at） */
  ballPlayers(this: Battle, kicker?: Unit, at?: Cell): BallPlayer[] {
    return this.active()
      .filter((u) => !this.spectators.has(u.uid) && (u.side === 'player' || u.side === 'enemy'))
      .map((u) => ({ uid: u.uid, side: u.side, x: u === kicker && at ? at.x : u.x, y: u === kicker && at ? at.y : u.y, defending: u.defending }));
  },

  /** 这个人现在还能不能踢球（能行动、没出过手、球没被拦下锁住、本方回合没因出界 / 进球结束） */
  canKick(this: Battle, u: Unit): boolean {
    const c = this.cuju;
    return !!c && this.canAct(u) && !u.acted && !c.locked && !c.over;
  },

  /** 普通攻击能不能踢到球（at = 假设的站位） */
  kickable(this: Battle, u: Unit, at: Cell = u): boolean {
    return this.canKick(u) && basicReaches(at, this.cuju!.ball, attackRange(u, this.data));
  },

  /** 技能能踢到球的施放点：作用范围盖到球的格子 */
  kickCells(this: Battle, u: Unit, skill: SkillDef, at: Cell = u): Cell[] {
    if (!this.canKick(u) || isSupportSkill(skill)) return [];
    const b = this.cuju!.ball;
    if (skill === attackSkill(u, this.data)) return this.kickable(u, at) ? [{ ...b }] : [];
    return this.skillCells(u, skill, at).filter((c) => this.skillArea(u, skill, c, at).some((a) => a.x === b.x && a.y === b.y));
  },

  /** 踢球预览（at = 假设的站位） */
  kickPreview(this: Battle, u: Unit, skill: SkillDef = attackSkill(u, this.data), at: Cell = u): KickPreview {
    const ball = this.cuju!.ball;
    const bonus = this.kickBonus(u);
    const [n, c] = kickPower(u, skill, at, ball, bonus);
    const distance = kickDistance(n);
    const line = resolveBall(this.cuju!.rules, ball, traceLine(ball, ball.x - at.x, ball.y - at.y, 0, distance), u.side, this.ballPlayers(u, at));
    return { hit: kickHitChance(u, skill, bonus), crit: kickCritChance(u, skill), distance, critDistance: kickDistance(c), missDistance: kickDistance(n * MISS_FACTOR), line };
  },

  /** 这一队踢球的加成（CujuRules.bonus） */
  kickBonus(this: Battle, u: Unit) {
    return u.side === 'player' || u.side === 'enemy' ? this.cuju?.rules.bonus?.[u.side] : undefined;
  },

  /** 普通攻击踢球 */
  kick(this: Battle, u: Unit): BattleEvent[] {
    this.out = [];
    if (!this.kickable(u)) return [];
    this.cast(u, attackSkill(u, this.data), { ...this.cuju!.ball }, false);
    this.endAction(u);
    return this.flush();
  },

  /** 一方的回合交给 AI 踢（试打工具让我方也这样打） */
  autoPhase(this: Battle, side: Team): BattleEvent[] {
    this.out = [];
    if (this.cuju && this.phase === side && this.status === 'playing') this.runCujuAi(side);
    return this.flush();
  },

  runCujuAi(this: Battle, side: Team) {
    // AI 调的是公开指令（它们会清空事件流），这里把每一步的事件接到当前事件流后面
    const nest = (fn: () => BattleEvent[]) => {
      const saved = this.out;
      const ev = fn();
      this.out = saved;
      this.out.push(...ev);
    };
    cujuPhase(this, side, {
      move: (u, c) => nest(() => this.move(u, c.x, c.y)),
      kick: (u) => nest(() => this.kick(u)),
      skill: (u, s, c) => nest(() => this.useSkill(u, s, c)),
      defend: (u) => nest(() => this.defend(u)),
      rest: (u) => nest(() => this.rest(u)),
    });
    for (const u of this.units) if (u.side === side) u.ended = true;
  },

  kickCast(this: Battle, u: Unit, skill: SkillDef, cell: Cell) {
    const c = this.cuju!;
    const ball = { ...c.ball };
    u.facing = facingTowards(u, ball, u.facing);
    u.mp -= skill.mpCost;
    (this.used[u.uid] ??= []).push(skill.skillId);
    const basic = skill === attackSkill(u, this.data);
    this.emit({ type: 'attack', uid: u.uid, skill, cell, area: basic ? [ball] : this.skillArea(u, skill, cell), facing: u.facing, hits: [], counter: false });
    if (skill.mpCost) this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0 });
    if (!basic) this.emit({ type: 'message', text: `${u.name}使出${this.tr(skill.name)}！` });
    const r = rollKick(u, skill, u, ball, this.rng, this.kickBonus(u));
    const res = resolveBall(c.rules, ball, traceLine(ball, ball.x - u.x, ball.y - u.y, r.deviation, r.distance), u.side, this.ballPlayers());
    const how = r.crit ? '大力抽射！' : r.hits === 0 ? '踢偏了，' : r.hits < r.parts ? '踢得有点偏，' : '';
    this.emit({ type: 'message', text: `${how}球飞出 ${r.distance} 格。` });
    const name = (uid: number) => this.unit(uid)?.name ?? '';
    switch (res.kind) {
      case 'stop':
        c.ball = res.at;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'stop' });
        break;
      case 'intercept':
        c.ball = res.at;
        c.locked = true;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'intercept', by: res.by, text: '拦截！' });
        this.emit({ type: 'message', text: `球被${name(res.by)}拦下了！本回合球踢不动了，只能走位。` });
        break;
      case 'out': {
        this.emit({ type: 'ball', path: res.path, x: res.path.at(-1)!.x, y: res.path.at(-1)!.y, result: 'out', text: '出界！' });
        const t = throwIn(c.rules, res.at, u.side, this.ballPlayers());
        if (t) c.ball = t.at;
        this.emit({ type: 'ball', path: [], x: c.ball.x, y: c.ball.y, result: 'place' });
        this.emit({ type: 'message', text: `出界！${t ? `球交给${name(t.to)}，` : ''}本回合结束。` });
        this.endCujuPhase(u.side);
        break;
      }
      case 'goal': {
        c.score[res.scorer]++;
        const own = res.scorer !== u.side;
        this.emit({ type: 'ball', path: res.path, x: res.at.x, y: res.at.y, result: 'goal', text: own ? '乌龙球！' : '进球！', score: { ...c.score } });
        this.emit({ type: 'message', text: `${own ? `${u.name}踢进了自家球门！` : `${u.name}进球！`}比分 ${c.score.player} : ${c.score.enemy}。` });
        if (c.score[res.scorer] >= c.rules.goalsToWin || this.turn > c.rules.turns) {
          this.cujuResult();
          return;
        }
        this.cujuKickoff();
        this.endCujuPhase(u.side);
        break;
      }
    }
  },

  /** 出界、进球：这一方本回合立刻结束 */
  endCujuPhase(this: Battle, side: Side) {
    this.cuju!.over = true;
    for (const u of this.units)
      if (u.side === side) {
        u.ended = true;
        u.movementRemaining = 0;
        u.turnStart = null;
      }
  },

  /** 进球后：双方回到开球站位，球放回开球点 */
  cujuKickoff(this: Battle) {
    const c = this.cuju!;
    for (const u of this.active()) {
      const s = c.starts[u.uid];
      if (!s) continue;
      if (u.defending) {
        u.defending = false;
        this.emit({ type: 'defend', uid: u.uid, on: false });
      }
      u.x = s.x;
      u.y = s.y;
      u.facing = s.facing;
      this.emit({ type: 'move', uid: u.uid, path: [{ x: s.x, y: s.y }], facing: s.facing });
    }
    c.ball = { x: c.rules.kickoff[0], y: c.rules.kickoff[1] };
    this.emit({ type: 'ball', path: [], x: c.ball.x, y: c.ball.y, result: 'place' });
  },

  /** 按比分判胜负 */
  cujuResult(this: Battle) {
    const { player, enemy } = this.cuju!.score;
    if (player > enemy) this.finish('won', `比分 ${player} : ${enemy}，我方获胜！`);
    else if (enemy > player) this.finish('lost', `比分 ${player} : ${enemy}，输给了对手。`);
    else this.finish('lost', `比分 ${player} : ${enemy}，加时也没分出胜负，本场算输。`);
  },

  /** 回合开始时看时间：常规回合打完领先的赢；平局进加时（先进球的赢）；加时打完还平算输。分出胜负时返回 true */
  cujuClock(this: Battle, t: number): boolean {
    const c = this.cuju!;
    const tied = c.score.player === c.score.enemy;
    if (t > c.rules.turns && !tied) return this.cujuResult(), true;
    if (t > c.rules.turns + c.rules.extraTurns) return this.cujuResult(), true;
    if (t === c.rules.turns + 1) this.emit({ type: 'message', text: `常规 ${c.rules.turns} 回合打完，比分相同，进入加时：先进球者胜！` });
    return false;
  },
};
