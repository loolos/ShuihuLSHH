// Battle 的一部分：经验：命中、击倒、团队池结算（§5）。
// 这些方法装到 Battle.prototype 上（src/rules/battle.ts 末尾），this 就是那场战斗；拆文件只是为了好找，规则不变。
import type { Battle, ExpSource } from './battle.ts';
import { alertRadius } from './ai.ts';
import { expToNext, killExp, splitTeamExp } from './exp.ts';
import { skillsLearnedAt } from './skills.ts';
import { refreshStats, type Unit } from './unit.ts';

export const expMethods = {
  tallyExp(this: Battle, src: ExpSource, n: number) {
    if (!n) return;
    const e = (this.expBySource[src] ??= { n: 0, total: 0 });
    e.n++;
    e.total += n;
  },

  /** src 为 null 表示调用方已经自己统计过 */
  gainExp(this: Battle, u: Unit, n: number, src: ExpSource | null) {
    // 吃鸡不涨经验：升级会回满体力，对 AI 不公平
    if (u.side !== 'player' || !n || this.royale) return;
    if (src) this.tallyExp(src, n);
    u.exp += n;
    while (u.exp >= expToNext(u.level)) {
      u.exp -= expToNext(u.level);
      u.level++;
      refreshStats(u, this.data);
      u.hp = u.stats.maxHp;
      u.mp = u.stats.maxMp;
      this.emit({ type: 'sound', name: 'm04' }); // 升级音（EXE 0x406990）
      this.emit({ type: 'hp', uid: u.uid, hp: u.hp, mp: u.mp, delta: 0, text: '升級了！' });
      this.emit({ type: 'message', text: `${u.name}升級了！（Lv${u.level}）` });
      for (const s of skillsLearnedAt(u, this.data, u.level)) {
        const text = `${u.name}領悟了${this.tr(s.name)}！`;
        this.emit({ type: 'message', text });
        this.emit({ type: 'subtitle', text });
      }
    }
  },

  /**
   * 埋伏中的单位轮到行动（EXE AI 跳转表 0x407bac）：
   * 模式 6 用与模式 2 相同的检查（0x407dd0 + 0x407fa0：警戒半径内有敌人），成立就现身（0x408450，模式改为 0）并照常行动；
   * 警戒半径见 ai.ts alertRadius。模式 9 是等玩家号令，由我方阶段开始时的 ask 事件处理。
   */
  /** 战后结算全队经验：本关出过场的我方人物（含战败的）按注水式分配，先补落后的人。胜利时自动调用 */
  settleTeamExp(this: Battle) {
    const pool = this.teamExp;
    this.teamExp = 0;
    const team = this.units.filter((u) => u.side === 'player' && (u.present || !u.alive));
    if (!pool || !team.length) return;
    this.emit({ type: 'message', text: `全隊分得經驗 ${pool}。` });
    splitTeamExp(team, pool).forEach((n, i) => {
      if (!n) return;
      this.emit({ type: 'message', text: `${team[i].name}得到經驗 ${n}。` });
      this.gainExp(team[i], n, null);
    });
  },

  /**
   * poolLeftoverExp【新】（负责人 2026-11-20）：不用打光敌人就能过关的关，过关时还没打倒的敌人（在场、埋伏中、收手或归顺了但没人拿到经验的；
   * 还没登场的增援不算）按击败经验整份放进全队经验，随后一起分掉
   */
  poolLeftover(this: Battle) {
    const ref = this.units.find((u) => u.side === 'player');
    if (!ref) return;
    let sum = 0;
    for (const u of this.units) {
      if (!this.foesAtStart.has(u.uid) || !u.alive || this.credited.has(u.uid) || !(u.present || this.ambushers.has(u.uid))) continue;
      sum += killExp(ref, u, this.rng);
    }
    if (!sum) return;
    this.teamExp += sum;
    this.tallyExp('team', sum);
    this.emit({ type: 'message', text: `其餘敵人的經驗 ${sum} 併入全隊經驗。` });
  },
};
