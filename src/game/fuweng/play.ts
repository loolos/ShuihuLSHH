// 水浒大富翁界面（§15.42）：播放：一步步放规则吐出来的事件（掷骰、走路、比武、抽卡……），电脑回合自动走。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { type Beat, BOARD, Fuweng } from '../../rules/fuweng/index.ts';
import { sound } from '../sound.ts';
import { facingBetween } from './board.ts';
import { PACE, SAVE_KEY, saveJson, sleep } from './common.ts';
import { BIG_MONEY } from './common.ts';
import { logShown } from './panels.ts';
import type { FuwengUI } from './ui.ts';
export const playMethods = {
  /** 电脑连着走；轮到真人就停下等按钮 */
  async loop(this: FuwengUI) {
    const g = this.g!, epoch = this.epoch;
    if (this.busy) return;
    this.busy = true;
    try {
      await this.tips(epoch);
      for (;;) {
        if (epoch !== this.epoch || g.s.phase === 'over') break;
        // 等谁：做选择时是被问的那家（可能不是当前回合的人）
        const who = g.s.phase === 'choice' && g.s.prompt ? g.s.prompt.who : g.s.turn;
        const p = g.s.players[who];
        if (p.human) {
          this.lastMe = who;
          // 真人：掷完骰子没有可选的（不是吴用）就直接走；这一步做完了就自动下一步
          if (g.s.phase === 'rolled' && p.rerolls <= 0) g.go();
          else if (g.s.phase === 'done') g.next();
          else {
            // 几个真人轮流：换了一位要操作，先弹「轮到某某」，好把屏幕交给他（负责人 2026-12-10）
            if (this.multi() && who !== this.handTo) {
              this.handTo = who;
              this.render();
              await this.handoff(who);
            }
            break;
          }
          await this.play(g.take(), epoch);
          await this.tips(epoch);
          continue;
        }
        await sleep(this.pace(who).think * (g.s.phase === 'start' ? 2 : 1));
        if (epoch !== this.epoch) break;
        g.aiStep();
        await this.play(g.take(), epoch);
        await this.tips(epoch);
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy = false;
        this.persist();
        this.render();
        if (g.s.phase === 'over') {
          sound.play(g.s.players[g.s.winner!]?.human ? 'win' : 'lose');
        } else if ((g.cur.human && g.s.phase === 'start') || this.myPrompt()) sound.play('turn');
        const ask = this.myPrompt();
        if (ask && (ask.kind === 'join' || ask.kind === 'bounty' || ask.kind === 'convoy')) this.faceoff(ask);
      }
    }
  },

  /** 几个真人轮流（负责人 2026-12-10） */
  multi(this: FuwengUI): boolean {
    return (this.g?.s.players.filter((p) => p.human).length ?? 0) > 1;
  },

  /** 现在算「自己」的真人：正在操作的那位；轮到电脑时是最近操作过的那位 */
  meSeat(this: FuwengUI): number {
    const s = this.g?.s;
    if (!s) return -1;
    const k = s.phase === 'choice' && s.prompt ? s.prompt.who : s.turn;
    if (s.players[k]?.human) return k;
    if (s.players[this.lastMe]?.human) return this.lastMe;
    return s.players.findIndex((p) => p.human);
  },

  /** 名字后面的标记：一个真人是「（你）」，几个真人是「（玩家 2）」，电脑没有 */
  youTag(this: FuwengUI, k: number): string {
    const P = this.g?.s.players;
    if (!P?.[k]?.human) return '';
    return this.multi() ? `（玩家 ${this.playerNo(k)}）` : '（你）';
  },

  /** 第几位真人（从 1 数，按开局设置的顺序） */
  /** 棋子上挂的字：一个真人是「你」，几个真人是「P1」「P2」 */
  meLabel(this: FuwengUI, k: number): string {
    return this.multi() ? `P${this.playerNo(k)}` : '你';
  },

  playerNo(this: FuwengUI, k: number): number {
    const P = this.g!.s.players;
    return P[k].player ?? P.slice(0, k + 1).filter((p) => p.human).length;
  },

  /** 正在等真人做的选择 */
  myPrompt(this: FuwengUI) {
    const s = this.g?.s;
    return s && s.phase === 'choice' && s.prompt && s.players[s.prompt.who].human ? s.prompt : null;
  },

  persist(this: FuwengUI) {
    const g = this.g;
    if (!g) return;
    saveJson(SAVE_KEY, g.s.phase === 'over' ? null : g.s);
  },

  pace(this: FuwengUI, who: number) {
    const p = this.g!.s.players[who];
    return p.human ? PACE.human : this.skipAi ? PACE.skip : PACE.ai;
  },

  /** 播放一串事件：骰子、走棋、抽卡、记录 */
  async play(this: FuwengUI, beats: Beat[], epoch: number) {
    // 画面出了错也接着往下走，不能把整局卡死（负责人 2026-12-12：卡住了没有掷骰按钮）
    try {
      await this.playBeats(beats, epoch);
    } catch (e) {
      console.error(e);
      const g = this.g;
      this.walk = null;
      if (g && epoch === this.epoch) {
        this.shownPos = g.s.players.map((p) => p.pos);
        this.shownCash = g.s.players.map((p) => p.cash);
        this.render();
      }
    }
  },

  async playBeats(this: FuwengUI, beats: Beat[], epoch: number) {
    const g = this.g!;
    for (const b of beats) {
      if (epoch !== this.epoch) return;
      // 消息分拣（大消息栏、好汉栏、日志区）都在 news.ts
      if (!(await this.msg.take(b, { players: g.s.players, turn: g.s.turn, bigAt: g.inf(BIG_MONEY) }))) return;
      if (epoch !== this.epoch) return;
      const pace = this.pace(b.t === 'log' || b.t === 'cash' ? g.s.turn : b.who);
      switch (b.t) {
        case 'dice':
          if (g.s.players[b.who].human) this.lastCard = null; // 自己新掷一次，上一张结果收起
          this.focusTurn(b.who);
          if (pace.dice) sound.play('click');
          this.render(b.dice);
          await sleep(pace.dice);
          break;
        case 'move': {
          // 一步一步走；直接押去牢城营这种（只有一格且不相邻）就瞬移
          const d = (b.path[0] - this.shownPos[b.who] + BOARD.length) % BOARD.length;
          const far = b.path.length === 1 && d !== 1 && d !== BOARD.length - 1;
          for (const i of b.path) {
            const from = this.shownPos[b.who];
            if (!far && pace.step) {
              this.facing[b.who] = facingBetween(from, i);
              this.walk = { who: b.who, from, to: i, t0: performance.now(), ms: pace.step };
              this.follow(b.who, i);
              await sleep(pace.step);
            }
            this.walk = null;
            this.shownPos[b.who] = i;
            if (this.view === 'grid' && pace.step) this.render();
          }
          if (far) await sleep(pace.step * 2);
          break;
        }
        case 'card':
        {
          const deck = b.deck === 'jinnang' ? '锦囊' : '江湖传闻';
          // 电脑抽的卡只记在日志里（负责人 2026-12-04）
          if (!g.s.players[b.who].human) {
            if (pace.log) this.render();
            await sleep(pace.log);
            break;
          }
          this.lastCard = { deck, title: b.card.title, text: b.card.text, who: b.who };
          this.tipsDue.add('cards');
          // 自己抽卡：先亮出一张合着的锦囊 / 传闻，点一下翻开（负责人 2026-12-04）
          await this.cardReveal(b.deck, deck, b.card.title, b.card.text);
          if (epoch !== this.epoch) return;
          this.render();
          break;
        }
        case 'event':
        {
            // 只在跟自己有关时弹：自己碰上的，或说的是自己
            const mine = g.s.players[b.who]?.human || g.s.players.some((q) => q.human && b.text.includes(q.name));
            const fest = b.title.includes(' · ');
            if (mine && b.title === '官差拿人') this.tipsDue.add('arrest');
            if (mine && /被劫$|保住了$|^七星聚义$/.test(b.title)) this.tipsDue.add('robResult');
            if (mine && b.title === '黑旋风性起') this.tipsDue.add('raze');
            if (mine && b.title === '正月岁修') this.tipsDue.add('repair');
            if (mine && b.title === '劫牢') this.tipsDue.add('jailRaid');
            if (mine && /麻翻|朱贵/.test(b.title)) this.tipsDue.add('inns');
            if (mine && b.title.startsWith('拿人')) this.tipsDue.add('bounty');
            if (mine && /^劫了|守住了$/.test(b.title)) this.tipsDue.add('raid');
            // 靖康以后（§15.43）：提示拆成几段，碰上相关的事才弹（负责人 2026-12-11）
            const jkHist = /(二帝北狩|宗泽留守东京|李纲罢相|宗泽病逝|维扬之变|苗刘兵变|搜山检海|黄天荡|收复建康|富平之败|和尚原大捷|仙人关大捷|收复襄阳六郡|宋金对峙)$/.test(b.title);
            const jkWar = /(金兵来攻|兵荒马乱|宋军北伐)$/.test(b.title);
            const jkEnd = /(金兵南下|收复失地|守住了|北伐受挫)$/.test(b.title) && !!g.s.jk;
            const jkNews = jkHist || jkWar || jkEnd || b.title === '金人括钱';
            if (jkNews) this.tipsDue.add('jk');
            if (jkHist && !b.title.endsWith('二帝北狩') && !b.title.endsWith('宋金对峙')) this.tipsDue.add('jkHist');
            if (b.title.endsWith('宋金对峙')) this.tipsDue.add('jkStale');
            if (jkEnd && !g.s.stale) this.tipsDue.add('jkFall');
            if (jkEnd && mine) this.tipsDue.add('jkReward');
            if (b.title === '金人括钱') this.tipsDue.add('jkKuo');
            if (mine && b.title === '过关钱') this.tipsDue.add('jkToll');
            if (mine && (b.title === '逃难盘缠' || b.title === '乱兵劫掠')) this.tipsDue.add('jkRefugee');
            if (mine && b.title === '兵火') this.tipsDue.add('jkFire');
            if (mine && /^(废墟里的溃兵|瓦砾挡路)$/.test(b.title)) this.tipsDue.add('jkRuin');
            if (fest && !jkNews && !b.title.endsWith('新玩法')) this.tipsDue.add('festival'); // 到了节令的月份
            // 电脑碰上、又没牵扯到自己的事只记在日志里（负责人 2026-12-04）
            if (!mine && !fest) {
              if (pace.log) this.render();
              await sleep(pace.log);
              break;
            }
            this.lastCard = { deck: fest ? '节令' : '江湖奇遇', title: b.title, text: b.text, who: fest ? null : b.who };
          }
          if (pace.card) sound.play('status');
          this.render();
          await sleep(pace.card);
          break;
        case 'fight':
          // 卷进去的是自己才放对决动画（负责人 2026-12-04）；电脑之间的直接过
          if ([...b.atk.ids, ...b.def.ids].some((k) => g.s.players[k].human)) {
            await this.duel(b.title, b.atk, b.def, b.atkWin);
            if (epoch !== this.epoch) return;
          }
          break;
        case 'cash':
          this.shownCash[b.who] += b.delta;
          if (b.delta < 0 && g.s.players[b.who].human) sound.play('hit');
          break;
        case 'log':
          if (b.who !== undefined && g.s.players[b.who]?.human && b.text.includes('缺银子')) this.tipsDue.add('debt');
          if (pace.log) this.render();
          await sleep(pace.log);
          break;
      }
    }
    // 动画放完，显示和规则对齐
    this.walk = null;
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    // 电脑走完轮到自己：镜头回到自己身上
    if (g.s.phase !== 'over' && g.s.players[g.s.turn].human) this.focusTurn(g.s.turn);
    this.msg.trimLog(2 * logShown(g.s.players.length));
    // 负责人 2026-12-09：自己那一栏刚换的消息，停够 1 秒再往下走（轮到电脑或下一回合）
    const next = g.s.phase === 'choice' && g.s.prompt ? g.s.prompt.who : g.s.turn;
    if (g.s.phase !== 'over' && (g.s.phase === 'done' || !g.s.players[next].human) && epoch === this.epoch) {
      this.render();
      await this.msg.hold();
    }
  },

  act(this: FuwengUI, f: (g: Fuweng) => boolean) {
    const g = this.g;
    if (!g || this.busy) return;
    sound.play('click');
    if (!f(g)) return;
    this.busy = true;
    const epoch = this.epoch;
    void this.play(g.take(), epoch).then(async () => {
      await this.tips(epoch);
      if (epoch !== this.epoch) return;
      this.busy = false;
      this.render();
      void this.loop();
    });
  },
};
