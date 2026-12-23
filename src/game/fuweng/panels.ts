// 水浒大富翁界面（§15.42）：画面各块：格子棋盘、中间的操作区、格子说明、各家面板、记录。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { ARREST_P, BOARD, missionOf, dynMissionsAt, DYN_MIN, DYN_MAX, SHANG_PAY_BASE, SHANG_PAY_STEP, FALL_JAIL_MUL, JAILBREAK_P, RUIN_PRICE, RUIN_EVENT_P, JIN_SPY, SONG_SPY, BAR_MAX, BAR_START, barText, frontText, pts, WAR_TAX_PCT, ZHAOFU_COST, SONGJIANG_OUT, FAVOR_OUT, JIN_KEEP, LULIN_KEEP, SONG_AID, inStale, factionsOf, inJk, repName, zoneOf, ZONE_NAMES, OWN_RENT_SHARE, OWN_SALT_MIN, OWN_SALT_OFF, POT_NEED, POT_ROLL, POT_WANTED, BREAK_NEED, BRIBE_COST, DONATE_PLACES, EVENTS, INN_TRICK_P, LULIN_FOE_ROB, PASS_GO, RAID_COST, RAID_FEE, RAID_LEVEL, RAID_REP, REP_TOP, SEAL_COST, SEAL_REP, SEIZE_DEF, WUSONG_SEIZE, TIGER_LOSS, TIGER_NEED, TIGER_REWARD, ZHUGUI_GOV, ZHUGUI_MAX, ZHUGUI_PCT, SHANG_INN_BONUS, SHANG_PORTS, TAKEOVER_REP, WATER_TILES, inWater, BUILD_COST, CARDS, EXPAND_COST, EXPAND_NAMES, type Faction, FACTION_NAMES, FRAME_COST, FRAME_HIT, GROUP_COLORS, heroOf, LEVEL_NAMES, levelName, MAX_LEVEL, MISSIONS, missionOpen, missionTurns, SALT_BUY_AT, SALT_BUY_NOTE, SALT_PROFIT, SALT_SELL_AT, SALT_SELL_NOTE } from '../../rules/fuweng/index.ts';
import { YZ_MUTINY } from '../../rules/fuweng/yangzhi.ts';
import { music } from '../music.ts';

import { inFront, type RouteView, warTag } from './board.ts';
import { boardSide, tileCell } from './board-layout.ts';

import { DICE, el, FACTION_SHORT, loadJson, type Prefs, PREFS_KEY, roundText, saveJson, SEAT_COLORS } from './common.ts';

import { TIPS } from './tips.ts';

import type { FuwengUI } from './ui.ts';


export const panelMethods = {
  render(this: FuwengUI, dice?: number[]) {
    const g = this.g;
    if (!g || !this.side || !this.boardBox) return;
    this.tune();
    this.root.style.setProperty('--n', String(boardSide() + 1));
    this.boardBox.classList.toggle('grid', this.view === 'grid');
    // 日志：正按着拖的时候不换（负责人 2026-12-10：日志有时拖不动）；往上翻看着旧的时候重画也停在原处，在最底下才跟着新的走
    const old = this.side.querySelector<HTMLElement>('.fw-logwrap'), oldLog = old?.querySelector<HTMLElement>('.fw-log');
    const atEnd = !oldLog || oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 8, top = oldLog?.scrollTop ?? 0;
    const logBox = this.logHeld && old ? old : this.logPanel();
    if (this.view === 'grid') {
      // 原来的格子棋盘：外圈一圈格子（小棋盘 8 × 8，大棋盘 11 × 11），操作区在当中
      this.boardBox.replaceChildren(this.gridBoard(dice));
      this.side.replaceChildren(this.playersPanel(), logBox);
    } else {
      if (this.board.canvas.parentElement !== this.boardBox) this.boardBox.replaceChildren(this.board.canvas);
      this.side.replaceChildren(this.center(dice), this.playersPanel(), logBox);
    }
    const log = logBox.querySelector<HTMLElement>('.fw-log');
    if (log && logBox !== old) log.scrollTop = atEnd ? log.scrollHeight : top;
  },

  /** 格子棋盘（负责人 2026-12-04：保留原来的格子界面，能和地图切换） */
  gridBoard(this: FuwengUI, dice?: number[]) {
    const g = this.g!, s = g.s, focus = this.focusSeat();
    const board = el('div', `fw-board${s.players.length > 4 ? ' many' : ''}`);
    const routes = this.routes();
    BOARD.forEach((t, i) => {
      const [r, c] = tileCell(i);
      const e = boardSide();
      const corner = (r === 0 || r === e) && (c === 0 || c === e);
      const cell = el('button', `fw-tile fw-k-${t.kind}${corner ? ' fw-corner' : ''}`);
      cell.type = 'button';
      cell.style.gridArea = `${r + 1} / ${c + 1}`;
      const o = s.owner[i];
      if (o !== null) {
        cell.style.setProperty('--own', SEAT_COLORS[o]);
        cell.classList.add('owned');
      }
      if (t.group !== undefined) cell.style.setProperty('--grp', GROUP_COLORS[t.group]);
      // 玩家是阮氏三雄：标出水边（负责人 2026-12-09）
      if (s.players.some((p) => p.human && p.hero === 'ruan') && inWater(i)) cell.classList.add('fw-water');
      // 靖康以后：宋、金区的格子角上标一个字（§15.43）
      const zone = t.price ? zoneOf(s, i) : undefined;
      if (zone === 'song' || zone === 'jin') cell.append(el('span', `fw-zone ${zone}`, zone === 'song' ? '宋' : '金'));
      const wt = t.price ? warTag(s, i) : '';
      if (wt) cell.append(el('span', 'fw-lv fw-war', wt));
      if (inFront(s, i)) cell.classList.add('fw-front');
      cell.append(el('span', 'fw-name', t.name));
      // 押运路线：目的地挂牌（路线本身是棋盘上面一层的虚线，见下面 routeSvg）
      for (const r of routes) {
        if (r.dest === i || r.via === i) {
          const tag = el('span', 'fw-route-tag', r.dest === i ? r.label.replace('·', ' ') : '先过此地');
          tag.style.background = r.color;
          cell.append(tag);
        }
      }
      if ((s.sealed?.[i] ?? 0) >= s.round) cell.append(el('span', 'fw-lv', '封'));
      if (s.level[i]) cell.append(el('span', 'fw-lv', levelName(i, s.level[i], g.isAlt(i))));
      else if (t.price && o === null) cell.append(el('span', 'fw-price', `${t.price}`));
      else if (t.kind === 'pot' && s.pot) cell.append(el('span', 'fw-price', `${s.pot}`));
      const toks = el('span', 'fw-tokens');
      s.players.forEach((p, k) => {
        if (p.out || this.shownPos[k] !== i) return;
        const tok = el('span', `fw-token${k === focus ? ' cur' : ''}${p.human ? ' me' : ''}`);
        tok.style.borderColor = SEAT_COLORS[k];
        tok.style.setProperty('--seat', SEAT_COLORS[k]);
        // 真人玩家的好汉（负责人 2026-12-12：高亮再明显些）：白边加本家颜色外圈，底下挂「你」
        if (p.human) tok.append(el('span', 'fw-token-me', this.meLabel(k)));
        tok.append(this.faceImg(heroOf(p.hero), 'fw-token-face'));
        const stars = g.stars(k);
        if (stars) tok.append(el('span', `fw-token-star${g.jinStars(k) ? ' jin' : ''}`, '★'.repeat(stars)));
        const jt = g.jailTag(k);
        if (jt) tok.append(el('span', `fw-token-jail${jt[0] === '金' ? ' jin' : ''}`, jt));
        if (p.convoy) tok.append(el('span', 'fw-token-flag', missionOf(g.s, p.convoy.m).name[0]));
        toks.append(tok);
      });
      cell.append(toks);
      cell.onclick = () => this.select(this.info === i ? null : i);
      if (this.info === i) cell.classList.add('sel');
      if (this.landing() === i) cell.classList.add('target');
      board.append(cell);
    });
    board.append(this.center(dice));
    if (routes.length) board.append(routeSvg(routes));
    return board;
  },

  center(this: FuwengUI, dice?: number[]) {
    const g = this.g!, s = g.s, p = g.cur;
    const box = el('div', 'fw-center');
    const top = el('div', 'fw-top');
    const quit = el('button', this.quitArmed ? 'danger' : undefined, this.quitArmed ? '再点一下退出（这局会保存）' : `退出到${this.o.from}`);
    quit.type = 'button';
    quit.onclick = () => this.quit();
    const skip = el('button', this.skipAi ? 'on' : undefined, this.skipAi ? '电脑快进：开' : '电脑快进：关');
    skip.type = 'button';
    skip.title = '开了以后电脑的回合不放动画，一下走完';
    skip.onclick = () => {
      this.skipAi = !this.skipAi;
      saveJson(PREFS_KEY, { ...loadJson<Prefs>(PREFS_KEY), skipAi: this.skipAi });
      this.render();
    };
    const view = el('button', undefined, this.view === 'map' ? '棋盘：地图' : '棋盘：格子');
    view.type = 'button';
    view.title = '在等距地图和原来的格子棋盘之间切换';
    view.onclick = () => {
      this.view = this.view === 'map' ? 'grid' : 'map';
      saveJson(PREFS_KEY, { ...loadJson<Prefs>(PREFS_KEY), view: this.view });
      this.render();
      // 切换后正在问你的事（劫不劫纲、帮哪边……）可能跑到屏幕外（手机上地图模式在棋盘下面），滚过去
      this.root?.querySelector('.fw-ask')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const help = el('button', undefined, '玩法');
    help.type = 'button';
    help.onclick = () => void this.showTips(TIPS.map((t) => t.id), true);
    const tune = el('button', music.on ? 'on' : undefined, music.on ? '音乐：开' : '音乐：关');
    tune.type = 'button';
    tune.title = '背景音乐开关（和主游戏的「音乐」按钮是同一个）';
    tune.onclick = () => {
      music.toggle();
      this.render();
    };
    // 这几个不常用的按钮收进「更多」菜单，给界面省地方（负责人 2026-12-06；退出也收进去）
    const more = el('button', this.moreOpen ? 'on' : undefined, this.moreOpen ? '收起 ▴' : '更多 ▾');
    more.type = 'button';
    more.onclick = () => {
      this.moreOpen = !this.moreOpen;
      this.render();
    };
    top.append(el('span', 'fw-round', roundText(s)));
    // 靖康以后：战力条（§15.43），左宋右金
    if (inJk(s)) {
      const b = s.bar ?? BAR_START, bar = el('span', 'fw-bar');
      bar.title = `战力条：${barText(b)}`;
      const fill = el('i');
      fill.style.width = `${((b + BAR_MAX) / (2 * BAR_MAX)) * 100}%`;
      bar.append(el('b', 'song', '宋'), el('span', 'fw-bar-track'), el('b', 'jin', '金'));
      bar.children[1].append(fill);
      // 现在是哪个阶段（负责人 2026-12-14：看不出是沦陷战还是拉锯战）
      const phase = el('span', 'fw-phase', inStale(s) ? '拉锯战' : '沦陷战');
      phase.title = inStale(s) ? '拉锯战：宋金在边境互有攻守，谁战功多谁赢' : '沦陷战：金兵按沦陷表一路南下，战区迟早沦陷';
      top.append(phase, bar);
    }
    top.append(more);
    box.append(top);
    if (this.moreOpen) {
      const tools = el('div', 'fw-tools');
      tools.append(help, view, skip, tune, quit);
      box.append(tools);
    }
    // 年月、节令、盐引行价
    const cal = el('div', 'fw-cal');
    const fest = g.festival;
    cal.append(el('b', undefined, g.date));
    if (fest) cal.append(el('span', 'fw-fest', `${fest.name}：${fest.rule}`));
    cal.append(el('span', 'fw-salt', `盐引 ${g.saltPrice} 两${g.priceK > 1 ? ` · 物价 ${Math.round(g.priceK * 100)}%` : ''}`));
    box.append(cal);
    if (this.info !== null) {
      box.append(this.tileInfo(this.info));
      return box;
    }
    const d = dice ?? s.dice;
    if (s.phase === 'over') {
      const w = s.players[s.winner!];
      box.append(el('div', 'fw-turn', `${w.name}${this.youTag(s.winner!)}赢了！`));
      const rank = s.players.map((_, k) => k).sort((a, b) => Number(s.players[a].out) - Number(s.players[b].out) || g.worth(b) - g.worth(a));
      const ol = el('ol', 'fw-rank');
      for (const k of rank) ol.append(el('li', undefined, `${s.players[k].name} ${s.players[k].out ? '出局' : `身家 ${g.worth(k)} 两`}`));
      box.append(ol);
      const acts = el('div', 'fw-actions');
      acts.append(this.btn('再来一局', () => this.setup(), true), this.btn(`回${this.o.from}`, () => this.close()));
      box.append(acts);
      return box;
    }
    const turnLine = el('div', 'fw-turn', `轮到 ${p.name}${this.youTag(s.turn)}${p.jail ? ' · 在牢城营' : ''}`);
    box.append(turnLine);
    const ask = this.busy ? null : this.myPrompt();
    if (d.length) box.append(el('div', 'fw-dice', d.map((x) => DICE[x]).join(' ') + `  ${d.reduce((a, b) => a + b, 0)} 点`));
    const acts = el('div', 'fw-actions');
    box.append(acts);
    if (ask) {
      acts.classList.add('fw-choices');
      // 几个真人轮流：写明该谁选（负责人 2026-12-10）
      if (this.multi()) acts.append(el('span', 'fw-wait', `请玩家 ${this.playerNo(ask.who)} · ${s.players[ask.who].name}选：`));
      // 帮劫帮护、悬赏拿人在对决画面里选（负责人 2026-12-11）；关掉了这里可以再打开
      if (ask.kind === 'join' || ask.kind === 'bounty' || ask.kind === 'convoy') {
        const b = el('button', 'primary', ask.kind === 'join' ? '选边站' : ask.kind === 'bounty' ? '看看拿不拿' : '看看劫不劫');
        b.type = 'button';
        b.onclick = () => this.faceoff(ask);
        acts.append(b);
      } else ask.options.forEach((o, k) => acts.append(this.btn(o.label, () => g.choose(k), k === 0)));
    } else if (p.human && !this.busy) {
      if (s.phase === 'start') {
        if (p.jail) {
          // 负责人 2026-12-14（简化）：出狱的办法放在一起，能自己选的列成按钮，碰运气的写在一行里
          acts.classList.add('fw-choices');
          acts.append(el('span', 'fw-wait', `坐${g.jailSide(s.turn) === 'jin' ? '金' : ''}牢中，出狱的办法选一样：`));
          const luck: string[] = [];
          const jb = !g.open('power') ? 0 : (JAILBREAK_P[p.rep.lulin] ?? 0) * (g.fallWar() ? FALL_JAIL_MUL : 1);
          if (jb) luck.push(`山寨兄弟劫牢 ${Math.round(jb * 100)}%`);
          if (g.fallWar()) luck.push('沦陷战兵荒马乱，没掷出对子也可能趁乱跑出去');
          if (p.hero === 'huarong') luck.push('花荣掷对子掷两次');
          luck.push('每坐两回合通缉降一星');
          luck.push('别家来探监可能买通差拨，李逵可能劫法场救你');
          acts.append(el('span', 'fw-wait', `另外碰运气：${luck.join('；')}。`));
          if (p.pardons) acts.append(this.btn('拿出柴大官人的书信出狱', () => g.bail()));
          else acts.append(this.btn(`打点差拨出狱（${g.bailCost()} 两）`, () => g.bail(), false, p.cash < g.bailCost()));
          acts.append(this.btn(`掷骰（${g.jailStars(s.turn) > 1 ? `${g.jailStars(s.turn)} 点以上的` : ''}对子出狱）`, () => this.rollNow(2), true));
          if (g.canLulinOut()) acts.append(this.btn(`请梁山弟兄劫牢（绿林 -${SONGJIANG_OUT}，直接出狱）`, () => g.lulinOut()));
          if (g.canFavorOut()) acts.append(this.btn(`众好汉搭救（义气 -${FAVOR_OUT}，直接出狱）`, () => g.favorOut()));
          if (g.canRivalOut()) acts.append(this.btn(g.jailSide(s.turn) === 'jin' ? `请宋军劫营（宋廷 -${g.rivalCost(s.turn)}，直接出狱）` : `请金人劫牢（金国 -${g.rivalCost(s.turn)}，直接出狱）`, () => g.rivalOut()));
          if (g.canBreakOut() && p.hero !== 'likui') acts.append(this.btn(`砸开金牢（掷一颗骰子到 ${BREAK_NEED} 点，约 ${Math.round(g.breakOdds() * 100)}%，金国 -1、宋战功 +1）`, () => g.breakOut()));
          else if (g.canBreakOut()) acts.append(this.btn(`砍出去（掷一颗骰子到 ${BREAK_NEED} 点，约 ${Math.round(g.breakOdds() * 100)}%，${g.jailSide(s.turn) === 'jin' ? '金国' : '官府'} -1、绿林 +1）`, () => g.breakOut()));
        } else {
          const ch = g.diceChoices();
          if (this.fixOpen && g.canFixRoll()) {
            // 绿林 +4：自己定这一步走几点
            acts.classList.add('fw-choices');
            acts.append(el('span', 'fw-wait', '托绿林眼线探路（绿林 -1），这一步走几点：'));
            // 负责人 2026-12-06：每个点数写明走到哪一格
            for (let n = 2; n <= 12; n++) {
              const to = (p.pos + n) % BOARD.length, o = s.owner[to];
              const tag = o === null ? '' : o === s.turn ? '（自家）' : `（${s.players[o].name}的）`;
              acts.append(this.btn(`${n} 点 → ${BOARD[to].name}${tag}`, () => ((this.fixOpen = false), g.fixRoll(n))));
            }
            const back = el('button', undefined, '算了');
            back.type = 'button';
            back.onclick = () => ((this.fixOpen = false), this.render());
            acts.append(back);
          } else if (this.frameOpen && g.canFrame()) {
            // 官府 +4：陷害一家
            acts.classList.add('fw-choices');
            acts.append(el('span', 'fw-wait', `买通衙门陷害谁（官府 -${FRAME_COST}，对方官府 -${FRAME_HIT}）：`));
            s.players.forEach((q, k) => {
              if (k !== s.turn && !q.out) acts.append(this.btn(q.name, () => ((this.frameOpen = false), g.frame(k))));
            });
            const back = el('button', undefined, '算了');
            back.type = 'button';
            back.onclick = () => ((this.frameOpen = false), this.render());
            acts.append(back);
          } else {
            if (ch.length === 1) acts.append(this.btn('掷骰', () => this.rollNow(2), true));
            else for (const n of ch) acts.append(this.btn(n === 4 ? '四甲马：掷 4 颗' : `掷 ${n} 颗`, () => this.rollNow(n), n === 2));
            if (g.canFixRoll()) {
              const fx = el('button', undefined, '托眼线定点数（绿林 -1）');
              fx.type = 'button';
              fx.onclick = () => ((this.fixOpen = true), this.render());
              acts.append(fx);
            }
            if (g.canFrame()) {
              const fr = el('button', undefined, `陷害（官府 -${FRAME_COST}）`);
              fr.type = 'button';
              fr.onclick = () => ((this.frameOpen = true), this.render());
              acts.append(fr);
            }
          }
        }
      } else if (s.phase === 'rolled') {
        acts.append(this.btn(`走 ${s.dice.reduce((a, b) => a + b, 0)} 步到${BOARD[(p.pos + s.dice.reduce((a, b) => a + b, 0)) % BOARD.length].name}`, () => g.go(), true), this.btn(`重掷（还剩 ${p.rerolls} 次）`, () => g.reroll()));
      } else if (s.phase === 'buy') {
        const i = p.pos, t = BOARD[i];
        if (g.offer === 'buy') {
          acts.append(this.btn(`买下${t.name}（${g.priceFor(i)} 两）`, () => g.buy(true), true), this.btn('不买', () => g.buy(false)));
        } else {
          if (t.kind === 'inn' && s.level[i] === 1) {
            // 酒店第二级两路：大酒楼（过路银 ×4）或黑店（麻翻来客，官府 -1）
            acts.append(
              this.btn(`扩成大酒楼（${g.buildCost(i)} 两，过路银 ×4）`, () => g.buy(true), true),
              this.btn(`开黑店（${g.buildCost(i)} 两，来客歇一回合，每麻翻一人官府 -1）`, () => g.buy(true, true)),
              this.btn('不盖', () => g.buy(false)),
            );
          } else if (t.kind === 'camp' && s.level[i] === 1) {
            // 山寨第二级两路：剪径寨（再抢来客一笔，寨主官府 -1）或投名状（来客官府 -1，寨主绿林 +1）
            acts.append(
              this.btn(`开剪径寨（${g.buildCost(i)} 两，来客再被抢 5% 现银，每抢一次官府 -1）`, () => g.buy(true), true),
              this.btn(`立投名状（${g.buildCost(i)} 两，来客官府 -1，你绿林 +1）`, () => g.buy(true, true)),
              this.btn('不盖', () => g.buy(false)),
            );
          } else if (s.ruin?.[i]) acts.append(this.btn(`清理废墟（${g.buildCost(i)} 两，清完成空地才能盖楼、收过路银）`, () => g.buy(true), true), this.btn('先不清理', () => g.buy(false)));
          else acts.append(this.btn(`${t.kind === 'town' ? '盖' : '扩建'}${levelName(i, s.level[i] + 1)}（${g.buildCost(i)} 两）`, () => g.buy(true), true), this.btn('不盖', () => g.buy(false)));
        }
      }
    } else if (s.phase === 'choice' && s.prompt) {
      acts.append(el('span', 'fw-wait', `${s.players[s.prompt.who].name}正在盘算…`));
    } else if (!p.human) {
      acts.append(el('span', 'fw-wait', `${p.name}正在盘算…`));
    }
    // 下面只有一个消息框（负责人 2026-12-10：大消息栏并进来，重复的去掉）：
    // 要你选 → 这件事的来由；买地 / 盖楼 → 这块地的说明；吴用看落点 → 那一格；否则 → 刚碰上的卡、奇遇。
    // 真人自己回合行动的结果（交过路银、赌钱输赢、出狱……）放在这个框的第一行或接在卡后面
    const result = this.msg.result;
    let info: HTMLElement | null = null;
    if (ask) {
      info = el('div', 'fw-drawn fw-ask');
      info.append(el('b', undefined, ask.who === s.turn ? ask.title : `${ask.title}（问${this.multi() ? `玩家 ${this.playerNo(ask.who)}` : '你'}）`), el('div', undefined, ask.text));
    } else if (p.human && !this.busy && s.phase === 'buy') info = this.tileInfo(p.pos, true);
    else if (this.landing() !== null) {
      // 吴用看落点：带上那一格的说明（不要「收起」）
      info = this.tileInfo(this.landing()!, false, false);
    }
    // 结果和框里的标题、正文重复的部分去掉（负责人 2026-12-10：选择框上面又写了一遍「路见不平」）
    const dedupe = (r: string, titles: string[], text: string) => {
      for (const t of titles) {
        if (r === t) return '';
        if (r.startsWith(`${t}：`)) r = r.slice(t.length + 1);
      }
      return r && text.includes(r.replace(/[。！]$/, '')) ? '' : r;
    };
    if (info) {
      const rest = result && (ask ? dedupe(result, [ask.title], ask.text) : result);
      // 和框里正文一样的字（负责人 2026-12-10：不要另起一个样式的栏）
      if (rest) info.prepend(el('div', 'fw-result', rest));
      // 消息框放在「轮到谁」前面（负责人 2026-12-10）
      box.insertBefore(info, turnLine);
    } else if (this.lastCard || result) {
      const c = el('div', 'fw-drawn');
      const lc = this.lastCard;
      let rest = result;
      if (lc) {
        // 前面带上碰上这件事的好汉名字和本家颜色
        if (lc.who !== null) c.style.borderLeft = `6px solid ${SEAT_COLORS[lc.who]}`;
        const head = el('b', undefined, `${lc.deck} · ${lc.title}`);
        if (lc.who !== null) {
          const tag = el('span', 'fw-drawn-who', s.players[lc.who].name);
          tag.style.background = SEAT_COLORS[lc.who];
          head.prepend(tag);
        }
        c.append(head, el('div', undefined, lc.text));
        // 结果就是这张卡、这件奇遇的：只留标题后面那句，卡上已经写了的不再重复
        rest = dedupe(rest, [lc.title, `${lc.deck}：${lc.title}`], lc.text);
      }
      if (rest) c.append(el('div', 'fw-result', rest));
      box.insertBefore(c, turnLine);
    }
    return box;
  },

  /** 自己掷骰：视角回到自己身上，走动时跟着 */
  rollNow(this: FuwengUI, n: number): boolean {
    this.camLock = false;
    return this.g!.roll(n);
  },

  btn(this: FuwengUI, label: string, run: (() => boolean) | (() => void), primary = false, disabled = false) {
    const b = el('button', primary ? 'primary' : undefined, label);
    b.type = 'button';
    b.disabled = disabled;
    b.onclick = () => {
      if (this.g && this.g.s.phase !== 'over') this.act(() => run() !== false);
      else run();
    };
    return b;
  },

  /** 点格子看说明；compact = 买地 / 盖楼时附在按钮上面 */
  tileInfo(this: FuwengUI, i: number, compact = false, closable = true) {
    const g = this.g!, s = g.s, t = BOARD[i];
    // 点开的地块、吴用看落点：先显示简要（主人、建筑、过路银、别的效果一句话），点「展开」才列全（负责人 2026-12-10）
    if (!compact && !this.tileOpen) return this.tileBrief(i, closable);
    const box = el('div', 'fw-info');
    if (!compact) box.append(el('b', undefined, t.name));
    box.append(el('div', 'fw-note', t.note));
    const o = s.owner[i];
    if (t.price) {
      box.append(el('div', undefined, o === null ? `地价 ${t.price} 两，无主` : `主人：${s.players[o].name}${s.level[i] ? ` · ${levelName(i, s.level[i], g.isAlt(i))}` : ''}`));
      if (g.isSealed(i)) box.append(el('div', 'fw-rent', `贴着官府的封条，到第 ${s.sealed[i]} 回合为止不收过路银`));
      if (t.kind === 'camp' || t.kind === 'inn') box.append(el('div', 'fw-rent', `可以扩建一次（${EXPAND_NAMES[t.kind]}，${g.inf(EXPAND_COST)} 两），过路银翻倍；停在自己的地上才能扩建`));
      if (t.kind === 'town') {
        const owner = o ?? s.turn;
        const save = s.level[i];
        const lines: string[] = [];
        for (let lv = 0; lv <= MAX_LEVEL; lv++) {
          s.level[i] = lv;
          const so = s.owner[i];
          s.owner[i] = owner;
          lines.push(`${lv ? LEVEL_NAMES[lv] : '空地'} ${g.rent(i)}`);
          s.owner[i] = so;
        }
        s.level[i] = save;
        box.append(el('div', 'fw-rent', `过路银：${lines.join(' · ')}${g.ownsGroup(owner, t.group!) ? '' : '（同色的地凑齐了，空地过路银翻倍）'}`), el('div', 'fw-rent', `每级加盖 ${BUILD_COST[t.group!]} 两，停在自己的地上才能盖`));
      }
    }
    if (t.kind === 'card') box.append(el('div', 'fw-rent', `共 ${CARDS[t.deck!].length} 张，抽完重洗`));
    for (const m of MISSIONS) {
      if (m.from === t.name && missionOpen(m, g.s.round, g.s)) box.append(el('div', 'fw-rent', `接镖：${g.mName(m)}，送到${m.to}${m.via ? `（取道${m.via}）` : ''}，限 ${missionTurns(m)} 回合，赏银 ${g.missionPay(m)} 两${m.yin ? `、盐引 ${m.yin} 张` : ''}`));
    }
    // 满江红临时拼的纲（负责人 2026-12-23）
    for (const m of dynMissionsAt(g.s, i, () => 0)) {
      box.append(el('div', 'fw-rent', m.shang ? `接镖：${g.mName(m)}，送到往前 ${DYN_MIN}–${DYN_MAX} 格里的一处州县，路越远赏银越多（${g.missionPay({ reward: SHANG_PAY_BASE + SHANG_PAY_STEP * DYN_MIN })}–${g.missionPay({ reward: SHANG_PAY_BASE + SHANG_PAY_STEP * DYN_MAX })} 两）` : `接镖：${g.mName(m)}，送到${m.to}的战场，限 ${missionTurns(m)} 回合，赏银 ${g.missionPay(m)} 两`));
    }
    if (SALT_BUY_AT.includes(t.name) && g.open('salt')) box.append(el('div', 'fw-rent', `${SALT_BUY_NOTE[t.name]}：买盐引，每张 ${g.saltPrice} 两（地主自己买每张便宜 ${g.saltAt(OWN_SALT_OFF)} 两，最低 ${g.saltAt(OWN_SALT_MIN)} 两）`));
    if (SALT_SELL_AT.includes(t.name) && g.open('salt')) box.append(el('div', 'fw-rent', `${SALT_SELL_NOTE[t.name]}：盐引兑出每张 ${g.saltPrice + g.saltAt(SALT_PROFIT)} 两（商帮 +2 以上再多 ${g.saltAt(20)} 两；地主自己兑再多 ${g.saltAt(OWN_SALT_OFF)} 两）`));
    if (!compact) {
      const rules = this.tileRules(i);
      if (rules.length) {
        const ul = el('ul', 'fw-rules');
        for (const r of rules) ul.append(el('li', undefined, r));
        box.append(ul);
      }
    }
    if (!compact) box.append(this.tileActs(closable));
    // 满江红里不说「官府」，说宋廷（负责人 2026-12-12）
    if (g.s.jk && inJk(g.s)) {
      const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue?.includes('官府')) n.nodeValue = n.nodeValue.replace(/官府/g, '宋廷');
    }
    return box;
  },

  /** 地块说明下面的按钮：展开 / 简要，（点开的地块）关掉 */
  tileActs(this: FuwengUI, closable: boolean) {
    const acts = el('div', 'fw-actions');
    const fold = el('button', undefined, this.tileOpen ? '简要 ▴' : '展开 ▾');
    fold.type = 'button';
    fold.onclick = (e) => {
      e.stopPropagation();
      this.tileOpen = !this.tileOpen;
      this.render();
    };
    acts.append(fold);
    if (closable) {
      const close = el('button', undefined, '关掉');
      close.type = 'button';
      close.onclick = () => this.select(null);
      acts.append(close);
    }
    return acts;
  },

  /** 地块简要：名字、主人和建筑、你停下要交的过路银，别的效果一句话 */
  tileBrief(this: FuwengUI, i: number, closable: boolean) {
    const g = this.g!, s = g.s, t = BOARD[i], o = s.owner[i], me = this.meSeat();
    const box = el('div', 'fw-info fw-brief');
    box.append(el('b', undefined, t.name));
    const lines: string[] = [];
    if (t.price) {
      if (o === null) lines.push(`还没人买，地价 ${t.price} 两`);
      else {
        lines.push(`主人：${s.players[o].name}${o === me ? '（自家）' : ''} · ${s.level[i] ? levelName(i, s.level[i], g.isAlt(i)) : t.kind === 'town' ? '空地' : t.kind === 'camp' ? '山寨' : '酒店'}`);
        if (g.isSealed(i)) lines.push('贴着封条，不收过路银');
        else if (me >= 0 && o !== me) lines.push(`你停下交过路银 ${g.rentDue(me, i)} 两`);
        else lines.push(`过路银 ${g.rent(i)} 两`);
      }
    } else if (t.kind === 'tax' && me >= 0) lines.push(`你停下要交课税 ${s.players[me].rep.gov >= 2 ? 0 : g.taxOf(i, me)} 两`);
    else lines.push(t.note.split('。')[0] + '。');
    // 靖康以后：这块地归哪一区（§15.43）
    const z = t.price ? zoneOf(s, i) : undefined;
    const fb = z ? s.fronts?.[g.frontAt(i)] : undefined;
    if (z) lines.push(`属${ZONE_NAMES[z]}区${fb ? `，正在打仗（还能撑 ${g.warIn(i)} 个月），战功 宋 ${pts(fb.song)} : 金 ${pts(fb.jin)}；打仗时不能买、不能盖、不收过路银，别家停下金宋都不帮要交身家 2% 的军费（地主自己不用）；展开看每位好汉的战功` : s.ruin?.[i] ? `，废墟（不收过路银；地价打 ${RUIN_PRICE * 10} 折；地主停下要先花一次盖楼的钱清理成空地；别家停下有 ${Math.round(RUIN_EVENT_P * 100)}% 会碰上溃兵抢钱或花钱雇人开路，钱有一份归地主）` : ''}`);
    const extra: string[] = [];
    for (const m of MISSIONS) if (m.from === t.name && missionOpen(m, g.s.round, g.s)) extra.push(`可接${g.mName(m)}`);
    for (const m of dynMissionsAt(g.s, i, () => 0)) extra.push(`可接${g.mName(m)}`);
    if (SALT_BUY_AT.includes(t.name) && g.open('salt')) extra.push(`买盐引 ${g.saltPrice} 两一张`);
    if (SALT_SELL_AT.includes(t.name) && g.open('salt')) extra.push(`兑盐引 ${g.saltPrice + g.saltAt(SALT_PROFIT)} 两一张`);
    if (DONATE_PLACES[t.name] && g.open('power') && g.donateRep(t.name)) extra.push(`可结交${FACTION_NAMES[DONATE_PLACES[t.name].f]}`);
    if (s.players.some((p) => p.hero === 'ruan') && g.waterZone(i)) extra.push('阮氏三雄的水边');
    if (extra.length) lines.push(extra.join('；'));
    for (const l of lines) box.append(el('div', undefined, l));
    box.append(this.tileActs(closable));
    return box;
  },

  /**
   * 点地格时列出这一格的规矩（负责人 2026-12-06：单独点一格，把它平常的效果写全，比如某些声望下多出来的好处、结交）。
   * 只列已经开放的玩法；数字按现在的物价和看的人（你）的情况算。
   */
  tileRules(this: FuwengUI, i: number): string[] {
    const g = this.g!, s = g.s, t = BOARD[i], out: string[] = [];
    const meK = this.meSeat(), me = s.players[meK >= 0 ? meK : s.turn];
    const fest = g.open('fest'), power = g.open('power'), law = g.open('law');
    if (s.jk && t.price) {
      const now = zoneOf(s, i), f = s.fronts?.[g.frontAt(i)];
      if (now === 'song') out.push(`宋区：宋廷通缉的照旧会被拿；金国 +${JIN_SPY} 以上算金国细作，也会被拿。别家停在这里、盖了楼的话，可以花 1 点金国引金兵掳掠：拆一级楼拿一半的楼钱，这回不交过路银，有战役在打时还算金战功 +1。`);
        if (inStale(s)) out.push(`拉锯战里停在这里可以花宋廷声望：${t.kind === 'town' ? '自家的州县朝廷帮盖楼（1 点白盖一级）、封官（+3 起花 2 点，6 个月里别家在宋区交的过路银抽一成）、' : ''}请宋军北伐（+3 起花 3 点，打挨着宋区的别家的金区地）。`);
        const sOff = g.officialNow('song');
        if (sOff !== null) out.push(`现在的宋官是${s.players[sOff].name}，当到第 ${s.songOfficial!.until} 轮：别家在宋区交的过路银他抽一成。`);
      else if (now === 'jin') {
        out.push(`金区：金国 -1 以下被金兵拿，宋廷 +${SONG_SPY} 以上算宋朝细作；金国 +2 以上过路银九折；商帮作用减半。`);
        if (inStale(s)) out.push(`拉锯战里停在这里可以花金国声望：${t.kind === 'town' ? '封官（+3 起花 2 点，6 个月里别家在金区交的过路银抽一成）、' : ''}引金兵（+4 起花 3 点，打挨着金区的别家的宋区地）。`);
        const off = g.officialNow();
        if (off !== null) out.push(`现在的伪官是${s.players[off].name}，当到第 ${s.official!.until} 轮：别家在金区交的过路银他抽一成。`);
      }
      else if (now === 'free') out.push(`无主区：没人拿人；${t.kind === 'camp' ? '山寨照旧收过路银（绿林 +2 以上减半）' : '乱兵横行，别人停在这里被劫走过路银那么多，地主绿林每 +1 分一成、其余归乱兵；绿林每 +1 少劫 15%，最少劫两成半'}；商帮作用减半。停在这里宋廷或金国 +${ZHAOFU_COST} 以上可以花 ${ZHAOFU_COST} 点招抚，归宋区或金区；地是别家的还能强买。`);
      if (f) {
        out.push(`正在打仗：${frontText(f)}两边每月按兵力攒战功；哪个月金兵攒的比宋多，就是金兵占了上风、攻进城里放火，这里的楼烧塌一级。${inStale(s) ? '打完谁战功多谁赢' : '剩下的月数就是这处的血：金兵每月按战力条砍（金越强砍得越多），在这里比武赢了补血、带路砍血，砍完就沦陷'}。`);
        out.push(`打下来归${ZONE_NAMES[f.to]}时：${f.to === 'jin' ? `地主金国 +${JIN_KEEP} 以上保住所有权（献地保产）；宋廷 +${SONG_AID} 以上的地没了，宋这边战功领先（或打平）时朝廷抚恤地价一半；其他人的地成无主废墟` : f.to === 'free' ? `地主绿林 +${LULIN_KEEP} 以上保住；其他人的地成无主废墟` : `原地主宋廷 0 以上、金国不到 +${JIN_KEEP} 的保住；附逆的地充公`}。保不住的地沦陷时自动贱卖，拿回地价加剩下的楼钱的一半（附逆充公的不给）。赢的一方出力最多的得赏，还能半价买打出来的废墟。`);
        const rows = Object.entries(f.credit).map(([k, c]) => ({ p: s.players[+k], c })).filter((x) => x.p && (x.c[0] > 0.05 || x.c[1] > 0.05));
        const base = pts(f.song - rows.reduce((a, x) => a + x.c[0], 0)), baseJ = pts(f.jin - rows.reduce((a, x) => a + x.c[1], 0));
        out.push(`战功：宋 ${pts(f.song)} : 金 ${pts(f.jin)}。其中官军 ${base}、金兵 ${baseJ} 是兵力每月攒的，其余是好汉出的力：`);
        rows.sort((a, b) => b.c[0] + b.c[1] - a.c[0] - a.c[1]);
        for (const x of rows) out.push(`　${x.p.name}：宋 ${pts(x.c[0])} · 金 ${pts(x.c[1])}`);
        if (!rows.length) out.push('　还没有好汉出过力。');
        out.push('改帮另一边时，原来那边记在你名下的战功每加 1 点就扣 1 点。');
        out.push(`正在打仗的地不能买、不能盖楼，地主也收不上过路银；别家停在这里金宋都不帮，被强征身家的 ${WAR_TAX_PCT * 100}% 当军费（钱不归谁）；地主停在自家的地上可以不管。`);
        out.push('停在战区或前后两格以内可以比武帮宋、带路帮金；捐钱、献粮不用到战区，路过或停在军需所（大名府、东京、江州、蓟州、沧州，归哪边就是哪边的；一座都没有就用那一区最值钱的州县），宋这边的能捐钱，金这边的能献粮，战功平分给所有在打的战役。打仗的地块上商帮不管用。');
      }
    }
    switch (t.kind) {
      case 'start':
        out.push(`每次经过或停下领 ${PASS_GO} 两（宋江多领，每过一轮再多 5 两）${fest ? '；八月中秋多领 100 两' : ''}。`);
        out.push('第二年起身家第一的少领两成，身家最少的多领一半（仗义疏财）。');
        break;
      case 'town':
        out.push('盖到酒楼（3 级）、庄园（5 级）时商帮 +1。');
        out.push(`盖满以后地主停在自家这里，佃户交租：过路银的${OWN_RENT_SHARE === 0.25 ? '四分之一' : `${OWN_RENT_SHARE * 100}%`}${g.ownRent(i) ? `（现在 ${g.ownRent(i)} 两）` : ''}。`);
        if (SHANG_PORTS.includes(t.name)) out.push(`商埠：头一回买下商埠（${SHANG_PORTS.join('、')}里任一处）商帮 +1。`);
        if (law) out.push(`被通缉的人停在别家的州县上，每颗星有 ${Math.round(ARREST_P * 100)}% 机会被官差拿下（先交过路银再下狱），地主得报官赏银${fest ? '；元宵官差不拿人' : ''}。`);
        if (law) out.push('通缉 5 星以上的人停在别家的州县上，可以求地主窝藏：交过路银一倍半的窝主钱，官差这回不拿，地主绿林 +1。');
        if (power) {
          out.push(`别人的地：官府 +${SEAL_REP} 以上可花 ${SEAL_COST} 点查封，这回不交过路银；绿林 +${RAID_REP} 以上可花 ${RAID_COST} 点劫寨（${LEVEL_NAMES[RAID_LEVEL]}以上）；商帮 +${TAKEOVER_REP} 以上可强买。`);
          out.push(`商帮 +${REP_TOP} 以上买地、盖楼九折。`);
        }
        if (fest) out.push('三月清明买地九折；腊月年关负数的声望各 +1。');
        break;
      case 'camp':
        out.push('买下或停在自家山寨：绿林 +1；自家山寨扩成水寨（2 级）以后，每座在劫纲、劫寨时比武 +1。');
        out.push('山寨越多过路银越高（每多一座翻一倍）；鲁智深的山寨再翻倍。');
        out.push(`停在自家山寨能扩建：水寨（过路银翻倍），再往上二选一（过路银都和水寨一样）：剪径寨（来客交完过路银再被抢 5% 现银，每抢一次寨主官府 -1）或投名状（来客官府 -1，寨主绿林 +1）${s.level[i] >= 2 ? `。这里现在是${levelName(i, 2, g.isAlt(i))}` : ''}。`);
        out.push(`来的人绿林 +2 以上，过路银减半；绿林 -${REP_TOP} 以下停在别家山寨，喽啰先抢 ${g.inf(LULIN_FOE_ROB)} 两。`);
        if (fest) out.push('九月重阳过路银翻倍。');
        break;
      case 'inn':
        out.push('买下或停在自家酒店：商帮 +1。');
        out.push(`停在自家酒店能扩建：客房（过路银翻倍），再往上二选一：大酒楼（过路银 ×4）或黑店（过路银不变，来客被麻翻歇一回合，每麻翻一人店主官府 -1；武松不中招）${g.isBlack(i) ? '。这里现在是黑店' : ''}。`);
        out.push(`店主商帮 +2 以上停在自家酒店，客商住店另得 ${g.inf(SHANG_INN_BONUS)} 两；店主商帮 -2 以下过路银减半，-${REP_TOP} 以下不收。`);
        if (t.name === '十字坡酒店') out.push(`有主时：别家停下 ${Math.round(INN_TRICK_P * 100)}% 机会被孙二娘麻翻，歇一回合（武松不中招）。`);
        if (t.name === '浔阳楼') out.push(`有主时：别家停下 ${Math.round(INN_TRICK_P * 100)}% 机会酒后题诗被告，官府 -1。`);
        if (t.name === '朱贵酒店') out.push(`有主时：官府 +${ZHUGUI_GOV} 以上的来客 ${Math.round(INN_TRICK_P * 100)}% 机会被朱贵麻翻，劫走现银的 ${ZHUGUI_PCT * 100}%（最多 ${ZHUGUI_MAX} 两）给店主，店主绿林 +1。店主停在自家店里可以射号箭叫船，坐船去一处水边。`);
        if (t.name === '快活林') out.push(`有主时：来客可以和店主打一架夺店（店主本事之外护店 +${SEIZE_DEF}，平手算店主赢；武松来夺醉打蒋门神，再 +${WUSONG_SEIZE}）。赢了付地价${s.level[i] ? ' + 一半建筑花费' : ''}（${g.seizeCost(i)} 两）给店主，店归来客，这回不交过路银；输了赔汤药钱 ${g.inf(RAID_FEE) * 2} 两，过路银照交。`);
        if (t.name === '景阳冈') out.push(`冈上有大虫，停下三成机会碰上：上去打，掷一颗骰子 + 本事 + 醉意够 ${TIGER_NEED} 就打死，赏 ${g.inf(TIGER_REWARD)} 两、官府 +1，人不动、过路银照交；打不过丢 ${g.inf(TIGER_LOSS)} 两往回跑 2–6 步；逃命就往回跑 2–6 步。有主时打输、逃命都先丢下过路银。武松、李逵碰上必定打死。`);
        if (fest) out.push('正月元宵过路银翻倍。');
        break;
      case 'tax':
        out.push(`官府 +2 以上免税；官府 -${REP_TOP} 以下画影图形，加倍${fest ? '；十月秋税翻倍' : ''}。你停下要交 ${me.rep.gov >= 2 ? 0 : g.taxOf(i, s.players.indexOf(me))} 两。`);
        if (law) out.push('可以瞒报不交：掷 1、2 点被查出来，补交双倍、官府 -1。');
        break;
      case 'gojail':
        if (law) out.push('被通缉的停在这里可以花钱消灾：交自己身上的悬赏银子，消掉最多 2 颗通缉星，这回不抽罪名。');
        break;
      case 'pot':
        out.push(`罚银、课税的一半堆在这里，现在有 ${s.pot} 两，停下就劫走；超过 ${g.inf(POT_ROLL)} 两要掷骰 ${POT_NEED} 点以上才劫得成，成不成都官府 -${POT_WANTED}。`);
        break;
      case 'jail':
        if (power) out.push(`没坐牢时停在这里，可以花 ${g.inf(BRIBE_COST)} 两买通差拨，给牢里的一家官府 -1。`);
        if (g.fallWar()) out.push('沦陷战期间兵荒马乱，坐牢的逃出去的机会翻倍：没掷出对子也有一样大的机会趁乱跑掉，山寨兄弟劫牢的机会也翻倍。');
        if (s.players.some((p) => p.hero === 'likui')) out.push(`李逵走过或停下可以劫法场；李逵坐牢时可以掷到 ${BREAK_NEED} 点砍出去。`);
        break;
      default:
        break;
    }
    const d = DONATE_PLACES[t.name];
    if (d && power && g.donateRep(t.name)) out.push(`结交${FACTION_NAMES[d.f]}：停下可以花 ${g.donateCost(s.players.indexOf(me), t.name)} 两${d.label}，${FACTION_NAMES[d.f]} +1（关系越高越贵，这块地是自己的减半）${d.f === 'gov' ? '；被通缉的还能免下一次被官差拿' : d.f === 'lulin' ? '；有主的话钱给店主' : ''}。`);
    if (fest && WATER_TILES.has(t.name)) out.push('五月端午停在这里得 100 两。');
    if (s.players.some((p) => p.hero === 'ruan')) out.push(g.waterZone(i) ? '阮氏三雄的水边：比武 +2、劫纲再 +2，能买卖盐引、抬价、贩私盐（只能挑一样）。' : '阮氏三雄离了水，在这里带头比武 -1。');
    if ((t.kind === 'inn' || t.kind === 'town') && s.players.some((p) => p.hero === 'wusong')) out.push(`武松停在${t.kind === 'inn' ? '这里' : '盖到酒肆以上的这里'}能喝酒，比武加点。`);
    const evs = EVENTS.filter((e) => e.at.includes(t.name) && (!e.until || s.round <= e.until) && (!e.from || s.round >= e.from) && (!e.board || (s.board ?? 'small').startsWith(e.board)) && (!e.hero || s.players.some((p) => p.hero === e.hero)));
    if (evs.length) out.push(`可能碰上：${evs.map((e) => (e.hero ? `${e.title}（${heroOf(e.hero).name}）` : e.title)).join('、')}。`);
    return out;
  },

  playersPanel(this: FuwengUI) {
    const g = this.g!, s = g.s;
    const box = el('div', `fw-players${s.players.length > 4 ? ' many' : ''}`);
    // 身家排名（负责人 2026-12-06：名字右边显示总资产第几；一样多的并列，出局的不排）
    const worth = s.players.map((p, k) => (p.out ? -1 : g.worth(k)));
    const rank = (k: number) => 1 + worth.filter((w) => w > worth[k]).length;
    s.players.forEach((p, k) => {
      const h = heroOf(p.hero);
      const open = this.expanded.has(k);
      const row = el('div', `fw-player${k === s.turn && s.phase !== 'over' ? ' cur' : ''}${p.out ? ' out' : ''}${open ? ' open' : ''}`);
      row.style.borderLeftColor = SEAT_COLORS[k];
      row.title = open ? '点一下收起' : '点一下看详细状态';
      row.onclick = () => {
        if (open) this.expanded.delete(k);
        else this.expanded.add(k);
        this.render();
      };
      const img = this.faceImg(h);
      const txt = el('div', 'fw-ptext');
      const cv = p.convoy ? missionOf(g.s, p.convoy.m) : null;
      const tags = [
        p.human ? (this.multi() ? `玩家 ${this.playerNo(k)}` : '你') : '电脑',
        p.jail ? '坐牢' : '',
        p.out || g.saltGone() ? '' : `盐引 ${p.yin} 张`,
        p.pardons ? `书信 ×${p.pardons}` : '',
        p.rerolls ? `重掷 ×${p.rerolls}` : '',
        p.skip ? '昏睡' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const news = el('div', 'fw-news', this.msg.rows[k] || (p.out ? '' : '—'));
      news.title = this.msg.rows[k] ?? '';
      txt.append(el('div', undefined, `${h.name} `), el('div', 'fw-cash', p.out ? '出局' : `${this.shownCash[k]} 两`), news);
      // 押纲是大家都看得见的：收起来也显示，押什么、送到哪、还剩几回合（负责人 2026-12-10：从大消息栏挪到好汉栏）
      if (cv && !p.out) {
        const line = el('div', 'fw-convoy', `🚩 押${g.mName(cv)}→${cv.via && !p.convoy!.via ? `${cv.via}→` : ''}${cv.to} 剩 ${g.convoyLeft(k)} 回合${p.convoy!.guard ? ' · 镖师' : ''}${p.hero === 'yangzhi' ? ` · 怨气 ${p.convoy!.grumble ?? 0}/${YZ_MUTINY}` : ''}`);
        line.style.borderLeftColor = SEAT_COLORS[k];
        txt.append(line);
      }
      // 详细状态点开才显示
      if (open) {
        txt.append(
          el('div', 'fw-tags', `${tags}${p.out ? '' : ` · 身家 ${g.worth(k)}`}`),
          this.repLine(p.rep, g.stars(k), g.jinStars(k), g.jailTag(k)),
          el('div', 'fw-skill', `【${h.skill}】${h.text}`),
        );
      }
      // 精忠报国（负责人 2026-12-12）：名字旁边一个「忠」
      if (!p.out && g.loyal(k)) {
        const z = el('span', 'fw-loyal', '忠');
        z.title = '精忠报国：捐钱七折、抗金比武 +1';
        txt.firstChild!.appendChild(z);
      }
      // 宋江的义气（负责人 2026-12-15）
      if (!p.out && p.hero === 'songjiang') {
        const z = el('span', 'fw-favor', `义气 ${p.favor ?? 0}`);
        z.title = `义气 ${p.favor ?? 0} 点：回梁山泊换助拳、声望、白盖楼，坐牢时换出狱`;
        txt.firstChild!.appendChild(z);
      }
      if (!p.out) {
        const r = el('span', `fw-rank${rank(k) === 1 ? ' top' : ''}`, `第${rank(k)}`);
        r.title = `身家 ${worth[k]} 两，排第 ${rank(k)}`;
        txt.firstChild!.appendChild(r);
      }
      txt.firstChild!.appendChild(el('span', 'fw-nick', `${h.nick}${p.human ? (this.multi() ? ` · 玩家 ${this.playerNo(k)}` : ' · 你') : ''}`));
      // 手机上银两挪到第一排（名字、排名后面），省一行（负责人 2026-12-10）
      txt.firstChild!.appendChild(el('span', 'fw-cash-inline', p.out ? '出局' : `${this.shownCash[k]} 两`));
      txt.firstChild!.appendChild(el('span', 'fw-more', open ? '▴' : '▾'));
      row.append(img, txt);
      box.append(row);
    });
    return box;
  },

  /** 三方关系：官府为负显示成通缉星 */
  repLine(this: FuwengUI, r: Record<Faction, number>, stars: number, jin = false, jail?: string) {
    const line = el('div', 'fw-rep');
    const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);
    const s = this.g!.s;
    for (const f of factionsOf(s)) {
      // 靖康以后官府改叫宋廷（§15.43）
      const short = f === 'gov' && inJk(s) ? '宋' : FACTION_SHORT[f];
      const sp = el('span', r[f] > 0 ? 'good' : r[f] < 0 ? 'bad' : undefined, `${short}${fmt(r[f] ?? 0)}`);
      sp.title = repName(f, s);
      line.append(sp);
    }
    if (jail) line.append(el('span', jin ? 'wanted jin' : 'wanted', jail[0] === '金' ? '金兵关押' : '宋廷关押'));
    if (stars) line.append(el('span', jin ? 'wanted jin' : 'wanted', `${jin ? '金兵' : ''}通缉${'★'.repeat(stars)}`));
    return line;
  },

  logPanel(this: FuwengUI) {
    const s = this.g!.s;
    // 日志区能收起 / 展开，只是高度不同（负责人 2026-12-10）
    const wrap = el('div', `fw-logwrap${this.logOpen ? ' open' : ''}`);
    const fold = el('button', 'fw-logfold', this.logOpen ? '收起 ▴' : '展开 ▾');
    fold.type = 'button';
    fold.onclick = () => {
      this.logOpen = !this.logOpen;
      saveJson(PREFS_KEY, { ...loadJson<Prefs>(PREFS_KEY), logOpen: this.logOpen });
      this.logHeld = false;
      this.render();
    };
    const box = el('div', 'fw-log');
    wrap.append(fold, box);
    const hold = (on: boolean) => () => {
      this.logHeld = on;
    };
    box.addEventListener('pointerdown', hold(true));
    box.addEventListener('touchstart', hold(true), { passive: true });
    for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) box.addEventListener(ev, hold(false), { passive: true });
    // 负责人 2026-12-05：日志里的好汉名字用本家颜色、加框
    const names = s.players.map((p, i) => ({ name: p.name, i })).sort((a, b) => b.name.length - a.name.length);
    const re = names.length ? new RegExp(`(${names.map((n) => n.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`) : null;
    for (const l of this.msg.log.slice(-logShown(s.players.length))) {
      const line = el('div');
      for (const part of re ? l.text.split(re) : [l.text]) {
        const hit = names.find((n) => n.name === part);
        if (!hit) {
          if (part) line.append(part);
          continue;
        }
        const tag = el('span', 'fw-logname', part);
        tag.style.color = tag.style.borderColor = SEAT_COLORS[hit.i];
        line.append(tag);
      }
      if (l.who !== undefined && s.players[l.who]) line.style.borderLeftColor = SEAT_COLORS[l.who];
      if (l.big) line.classList.add('fw-logbig');
      box.append(line);
    }
    return wrap;
  },
};

/**
 * 格子棋盘上的押运路线（负责人 2026-12-06：格子棋盘也要像地图一样看得出路线）：
 * 盖在格子上面的一层 SVG，每格 100 个单位；线走在外圈格子靠里的一侧，不挡格子名字，几家的路线再往里错开。
 */
function routeSvg(routes: RouteView[]): SVGSVGElement {
  const e = boardSide(), n = e + 1, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fw-route-svg');
  svg.setAttribute('viewBox', `0 0 ${n * 100} ${n * 100}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  routes.forEach((r, k) => {
    const inset = 40 - 9 * k;
    const pts = r.path.map((i) => {
      const [row, col] = tileCell(i);
      let x = col * 100 + 50, y = row * 100 + 50;
      if (row === 0) y += inset;
      if (row === e) y -= inset;
      if (col === 0) x += inset;
      if (col === e) x -= inset;
      return `${x},${y}`;
    });
    for (const [cls, color] of [['under', 'rgba(20,17,13,0.6)'], ['dash', r.color]]) {
      const line = document.createElementNS(NS, 'polyline');
      line.setAttribute('points', pts.join(' '));
      line.setAttribute('class', cls);
      line.setAttribute('stroke', color);
      svg.append(line);
    }
    const [ex, ey] = pts[pts.length - 1].split(',');
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', ex);
    dot.setAttribute('cy', ey);
    dot.setAttribute('r', '7');
    dot.setAttribute('fill', r.color);
    svg.append(dot);
  });
  return svg;
}

/** 日志区显示几条：四人局 40 条；人多一轮的事多，八人局（五家以上）120 条（负责人 2026-12-06：八人局最老的内容留长一些）。手里多存一倍 */
export function logShown(n: number): number {
  return n > 4 ? 120 : 40;
}
