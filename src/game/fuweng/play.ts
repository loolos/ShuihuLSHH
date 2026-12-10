// 水浒大富翁界面（§15.42）：播放：一步步放规则吐出来的事件（掷骰、走路、比武、抽卡……），电脑回合自动走。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { type Beat, BOARD, Fuweng } from '../../rules/fuweng/index.ts';
import { sound } from '../sound.ts';
import { facingBetween } from './board.ts';
import { PACE, SAVE_KEY, saveJson, sleep } from './common.ts';
import { BIG_MONEY, bigMoney } from './common.ts';
import { logShown } from './panels.ts';
import { shortNews } from './news.ts';
import type { FuwengUI } from './ui.ts';
/** 别人牵连到某家的消息最多排几条（AI 走得快时只留最近的） */
const NEWS_BACKLOG = 4;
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
          // 真人：掷完骰子没有可选的（不是吴用）就直接走；这一步做完了就自动下一步
          if (g.s.phase === 'rolled' && p.rerolls <= 0) g.go();
          else if (g.s.phase === 'done') g.next();
          else break;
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
      }
    }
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
    const g = this.g!;
    for (const b of beats) {
      if (epoch !== this.epoch) return;
      const me0 = g.s.players.findIndex((q) => q.human);
      // 记下各家的遭遇：轮到谁第一次掷骰时清掉他上一回合的
      if (b.t === 'dice' && b.who !== this.newsOwner) {
        // 轮到自己了：别人那里牵连到自己的消息先放完；电脑轮到了就不再放它排着的旧消息
        if (g.s.players[b.who]?.human) {
          await this.holdNews();
          if (epoch !== this.epoch) return;
        } else this.dropNews(b.who);
        this.newsOwner = b.who;
        this.news[b.who] = '';
        if (b.who === me0) this.result = '';
        this.newsBig.delete(b.who);
      }
      const turn = g.s.turn, me = g.s.players.findIndex((q) => q.human);
      // 这一条是行动的人自己的：抽卡、奇遇比流水记录要紧，这一回合碰上过就留着，不让后面的「关系 +1」「领 150 两」盖掉
      let said: string | null = null, full: string | null = null;
      // 比武的结果（劫纲、劫寨、拿人、寻仇……）记在赢家名下；输的是行动的人也算他自己的（负责人 2026-12-10：失手赔汤药钱也要显示）
      const fought = b.t === 'event' && /掷 \d/.test(b.text) && b.text.includes(g.s.players[turn].name);
      if ((b.t === 'card' || b.t === 'event') && (b.who === turn || fought)) {
        said = b.t === 'card' ? `${b.deck === 'jinnang' ? '锦囊' : '江湖传闻'}：${b.card.title}` : b.title;
        // 大消息栏：比武的把比分后面的结果也带上
        if (fought) full = `${b.title}：${b.text.slice(b.text.indexOf('。') + 1)}`;
        this.newsBig.set(turn, said);
      } else if (b.t === 'log' && !b.text.startsWith('【') && (b.who === turn || (turn === me && b.text.includes(g.s.players[me].name)))) {
        // 自己回合里做的一切带来的结果都算（负责人 2026-12-10：买盐引、拿人、劫纲、借债、交过路银、请客加声望……）
        const big = this.newsBig.get(turn);
        if (big === undefined) said = b.text;
        // 自己碰上的奇遇、抽的卡，后面的结果（赌输赢、得失多少）接在标题后面，也停 1 秒（负责人 2026-12-09：西门庆开赌看不到结果）
        else if (turn === me) said = `${big}：${b.text.replace(`${g.s.players[turn].name}：`, '')}`;
      }
      // 牵连到别家的（交给他过路银、偷了他、劫了他的纲、他的关系变了……）：记到他那一栏，按家排队每条停 1 秒，不挡行动（负责人 2026-12-10）
      if ((b.t === 'log' && !b.text.startsWith('【')) || b.t === 'event') {
        const text = b.t === 'log' ? b.text : `${b.title}：${b.text}`;
        g.s.players.forEach((q, k) => {
          if (k === turn || q.out) return;
          if (b.who === k || text.includes(q.name)) this.queueNews(k, b.t === 'log' ? shortNews(b.text, q.name) : b.title);
        });
      }
      if (said !== null) {
        // 自己回合的结果（交了多少过路银、押纲、比武结果……）：大消息栏放全文，至少停 1 秒再换（负责人 2026-12-09、12-10）
        if (turn === me && this.result !== (full ?? said)) {
          await this.holdNews();
          if (epoch !== this.epoch) return;
          this.newsAt = performance.now();
          this.result = full ?? said;
        }
        // 好汉栏放简短版
        const big = this.newsBig.get(turn), short = b.t === 'log' ? shortNews(b.text, g.s.players[turn].name) : said;
        this.news[turn] = b.t === 'log' && big !== undefined && turn === me ? `${big}：${short}` : short;
        this.newsAtSeat[turn] = performance.now();
      }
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
          this.logLines.push({ text: `【${deck}·${b.card.title}】${b.card.text}`, who: b.who });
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
            const me = g.s.players.find((q) => q.human);
            const mine = g.s.players[b.who]?.human || (!!me && b.text.includes(me.name));
            const fest = b.title.includes(' · ');
            if (mine && b.title === '官差拿人') this.tipsDue.add('arrest');
            if (mine && /被劫$|保住了$|^七星聚义$/.test(b.title)) this.tipsDue.add('rob');
            if (mine && b.title.startsWith('拿人')) this.tipsDue.add('bounty');
            if (mine && /^劫了|守住了$/.test(b.title)) this.tipsDue.add('raid');
            if (fest && !b.title.endsWith('新玩法')) this.tipsDue.add('festival'); // 到了节令的月份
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
          this.logLines.push({ text: b.text, who: b.who, big: bigMoney(b.text, g.inf(BIG_MONEY)) });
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
    const keep = 2 * logShown(g.s.players.length);
    if (this.logLines.length > keep) this.logLines.splice(0, this.logLines.length - keep);
    // 负责人 2026-12-09：自己那一栏刚换的消息，停够 1 秒再往下走（轮到电脑或下一回合）
    const next = g.s.phase === 'choice' && g.s.prompt ? g.s.prompt.who : g.s.turn;
    if (g.s.phase !== 'over' && (g.s.phase === 'done' || !g.s.players[next].human) && epoch === this.epoch) {
      this.render();
      await this.holdNews();
    }
  },

  /** 自己那一栏的消息换上去还不到 1 秒，或者还有排着队的，就等到都放完 */
  async holdNews(this: FuwengUI) {
    const epoch = this.epoch, me = this.g?.s.players.findIndex((q) => q.human) ?? -1;
    for (;;) {
      if (epoch !== this.epoch) return;
      const left = PACE.human.result - (performance.now() - this.newsAt);
      if (left <= 0 && !this.newsQ.get(me)?.length) return;
      this.render();
      await sleep(Math.max(left, 50));
    }
  },

  /** 某家那一栏排一条消息：上一条停够 1 秒就换上，不够就排队（不挡行动）；排太多只留最近的几条 */
  queueNews(this: FuwengUI, who: number, text: string) {
    const q = this.newsQ.get(who) ?? [];
    if ((q.length ? q[q.length - 1] : this.news[who]) === text) return;
    q.push(text);
    if (q.length > NEWS_BACKLOG) q.splice(0, q.length - NEWS_BACKLOG);
    this.newsQ.set(who, q);
    this.pumpNews(who);
  },

  /** 电脑轮到了：它排着的旧消息不放了 */
  dropNews(this: FuwengUI, who: number) {
    clearTimeout(this.newsTimer.get(who));
    this.newsTimer.delete(who);
    this.newsQ.delete(who);
  },

  pumpNews(this: FuwengUI, who: number) {
    if (this.newsTimer.has(who) || !this.newsQ.get(who)?.length) return;
    const me = this.g!.s.players.findIndex((q) => q.human);
    const at = who === me ? Math.max(this.newsAt, this.newsAtSeat[who] ?? 0) : (this.newsAtSeat[who] ?? 0);
    const left = PACE.human.result - (performance.now() - at);
    const epoch = this.epoch;
    this.newsTimer.set(who, window.setTimeout(() => {
      this.newsTimer.delete(who);
      if (epoch !== this.epoch || !this.g) return;
      const text = this.newsQ.get(who)?.shift();
      if (text === undefined) return;
      this.news[who] = text;
      this.newsAtSeat[who] = performance.now();
      if (who === me) this.newsAt = this.newsAtSeat[who];
      this.render();
      this.pumpNews(who);
    }, Math.max(0, left)));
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
