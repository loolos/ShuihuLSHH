// 水浒大富翁界面（§15.42）：弹窗：比武对决、翻牌、玩法提示。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { AID_ROUND, BOARD, MAX_LEVEL, inJk, JK_START, zoneOf, type Fight, type FightSide, heroOf, type HeroDef, type Prompt } from '../../rules/fuweng/index.ts';
import { sound } from '../sound.ts';
import { DICE, el, SEAT_COLORS } from './common.ts';
import { setTipsAllOff, setTipsOff, type TipId, tipOf, TIPS, tipsAllOff, tipsOff } from './tips.ts';
import type { FuwengUI } from './ui.ts';

/** 比武里没有好汉带头的一边用的头像（原版职业号） */
const NPC_FACE: Record<string, number> = { 宋军: 32, 金兵: 43 };

export const modalMethods = {
  /** 看看有没有该弹的说明（每局每条第一次碰上弹一次，勾了「不再显示」的不弹），一条一条等玩家关掉 */
  async tips(this: FuwengUI, epoch: number) {
    const g = this.g;
    if (!g || epoch !== this.epoch) return;
    const s = g.s, me = this.meSeat();
    if (me < 0) return;
    const p = s.players[me], ask = this.myPrompt();
    const due = this.tipsDue;
    // 只看自己碰上的事（负责人 2026-12-04：碰到这件事才弹，不要一开局全弹）；「怎么玩」只在「玩法」里看
    // 负责人 2026-12-12：提示要短、拆细，碰上哪样弹哪条
    if (g.cur === p && s.phase === 'buy' && g.offer === 'build') due.add(BOARD[p.pos].kind === 'town' ? 'build' : 'buildExpand');
    if (g.cur === p && BOARD[p.pos].kind === 'town' && s.owner[p.pos] === me && s.level[p.pos] >= MAX_LEVEL) due.add('buildTop');
    if (['十字坡酒店', '浔阳楼'].includes(BOARD[p.pos].name) && s.owner[p.pos] !== null && s.owner[p.pos] !== me) due.add('innTrick');
    if (p.jail) due.add('jail');
    if (p.jail && p.rep.lulin >= 3 && g.open('power')) due.add('jailRaid');
    if (ask?.kind === 'bribe') due.add('bribe');
    if (g.cur === p && BOARD[p.pos].kind === 'gojail') due.add('charge');
    if (ask?.kind === 'event' && ask.title === '贩私盐') due.add('smuggle');
    if (ask?.kind === 'event') due.add('choice');
    if (ask?.kind === 'steal') due.add('steal');
    // 时迁头一回停在买不了的空州县，也说明偷房（负责人 2026-12-21）
    if (p.hero === 'shiqian' && g.cur === p && s.owner[p.pos] === null && !g.mayOwn(g.s.turn, p.pos)) due.add('steal');
    if (ask?.kind === 'willow') due.add('willow');
    if (ask?.kind === 'zhen') due.add('zhen');
    if (ask?.kind === 'huobing') due.add('huobing');
    if (ask?.kind === 'revenge') due.add('revenge');
    if (ask?.kind === 'drink') due.add('drink');
    if (ask?.kind === 'axe') due.add('axe');
    if (ask?.kind === 'rescue') due.add('rescue');
    if (p.human && p.jail && (g.canBreakOut() || g.canLulinOut() || g.canFavorOut() || g.canRivalOut() || (p.hero === 'huarong' && g.jailSide(g.s.turn) === 'jin'))) due.add('breakout');
    if (ask?.ranged) due.add('arrow');
    if (p.hero === 'daizong' && g.cur === p && g.diceChoices().includes(4)) due.add('jiama');
    const rep = `${me}:${JSON.stringify(p.rep)}`;
    if (this.repShown !== null && this.repShown.startsWith(`${me}:`) && rep !== this.repShown) {
      due.add('rep');
      // 关系升（降）到哪一级才弹那一级的说明（负责人 2026-12-05：不一下全给）；开局就有的等关系头一回变动时再说
      if (inJk(s)) due.add('jkLocal');
      for (const t of TIPS) if (t.rep && (t.rep[1] > 0 ? p.rep[t.rep[0]] >= t.rep[1] : p.rep[t.rep[0]] <= t.rep[1])) due.add(t.id);
    }
    this.repShown = rep;
    if (g.wanted(me)) due.add('wanted');
    if (ask?.kind === 'mission' || p.convoy) due.add('mission');
    if (inJk(s)) {
      due.add('jk');
      // 开局只弹总说明；打过一个月再讲战役，免得一下弹好几条
      // 负责人 2026-12-12：提示要短、拆细，碰上哪样弹哪条
      if (s.fronts?.length && s.round > JK_START) due.add('jkWar');
      if (s.fronts?.length && s.round >= JK_START + 4) due.add('jkBar');
      if (s.round >= JK_START + 6) due.add('jkDecline');
      if (ask?.kind === 'war') {
        const keys = ask.options.map((o) => o.key);
        if (keys.includes('fight') || keys.includes('guide') || keys.includes('jfight')) due.add('jkFight');
        if (keys.includes('donate') || keys.includes('grain') || keys.includes('donate2') || keys.includes('grain2')) due.add('jkDonate');
        if (ask.options.some((o) => /告急/.test(o.label)) || g.urgent('song') || g.urgent('jin')) due.add('jkCatch');
        if (ask.options.some((o) => o.label.includes('强征军费'))) due.add('jkTax');
        if (p.hero === 'huarong' && keys.includes('fight')) due.add('jkHuarong');
        if (keys.includes('drill')) due.add('jkLinchong');
        if (p.hero === 'luzhishen' && keys.includes('donate')) due.add('jkLu');
        if (p.hero === 'songjiang' && (keys.includes('donate') || keys.includes('fight'))) due.add('jkSong');
      }
      if (ask?.kind === 'jiyu' || ask?.kind === 'favor') due.add('jiyu');
      if (p.hero === 'yangzhi' && (ask?.kind === 'mission' || ask?.kind === 'feast' || p.convoy)) due.add('yangzhi');
      if (ask?.kind === 'jin') {
        if (ask.options.some((o) => o.key === 'sink')) due.add('jkRuan');
        if (ask.options.some((o) => o.key.startsWith('z'))) due.add('jkZhaofu');
        if (ask.options.some((o) => o.key !== 'sink' && o.key !== 'jsink' && o.key !== 'no' && !o.key.startsWith('z'))) due.add('jkJin');
      }
      if (ask?.kind === 'raid' && ask.options.some((o) => o.key === 'loot' || o.key === 'sloot')) due.add('jkJin');
      if (p.warPts && p.warPts[0] + p.warPts[1] > 0) due.add('jkSwitch');
      if (g.loyal(me)) due.add('jkLoyal');
      if (s.fronts?.some((f) => f.tiles.some((i) => s.owner[i] === me))) due.add('jkKeep');
      if (s.ruin?.[p.pos]) due.add('jkRuin');
      if (p.jail && g.fallWar()) due.add('jkJail');
      if (g.lastStand('song') || g.lastStand('jin')) due.add('jkCatch');
      const z = zoneOf(s, p.pos);
      if ((z === 'song' && p.rep.jin >= 2) || (z === 'jin' && p.rep.gov >= 3)) due.add('jkSpy');
      if (g.stars(me) > 0) due.add('jkStars');
      if (z === 'jin') due.add('jkJinZone');
      if (z === 'free') due.add('jkFree');
      if (ask?.kind === 'mission') due.add('jkConvoy');
      if (p.yin) due.add('jkSalt');
    }
    if (ask?.kind === 'convoy' || ask?.kind === 'join') due.add('rob');
    if (ask?.kind === 'bounty') due.add('bounty');
    if (ask?.kind === 'buySalt' || ask?.kind === 'sellSalt' || p.yin) due.add('salt');
    if (ask?.kind === 'takeover') due.add('shang4');
    if (ask?.kind === 'raid') {
      if (ask.options.some((o) => o.key === 'raid')) due.add('raid');
      if (ask.options.some((o) => o.key === 'seal')) due.add('gov3');
      if (ask.options.some((o) => o.key === 'seize')) due.add('kuaihuolin');
    }
    if (ask?.kind === 'boat') due.add('inns');
    if (ask?.kind === 'event' && ask.title === '冈上有大虫') due.add('tiger');
    if (ask?.kind === 'troops') due.add('gov2');
    if (ask?.kind === 'donate') due.add('donate');
    if (ask?.kind === 'dodge') due.add('dodge');
    if (ask?.kind === 'hide') due.add('hide');
    if (ask?.kind === 'atone') due.add('atone');
    if (ask?.kind === 'rigSalt') due.add('water');
    if (s.round >= AID_ROUND && (g.leader() === me || g.laggard() === me)) due.add('catchup');
    const off = tipsOff();
    for (const t of TIPS) {
      if (!due.has(t.id) || this.tipsSeen.has(t.id)) continue;
      // 还没开放的机制先不讲，留到开放以后（负责人 2026-12-06）
      if (t.open && !g.open(t.open)) continue;
      due.delete(t.id);
      this.tipsSeen.add(t.id);
      if (off.has(t.id)) continue;
      // 押运、劫纲连着来时，先讲押运
      if (t.id === 'rob' && !this.tipsSeen.has('mission')) {
        this.tipsSeen.add('mission');
        if (!off.has('mission')) await this.showTips(['mission']);
      }
      if (epoch !== this.epoch) return;
      this.render();
      await this.showTips([t.id]);
      if (epoch !== this.epoch) return;
      if (tipsAllOff()) break;
    }
    // 没开放的留着，开放以后再弹；别的清掉
    for (const id of [...due]) if (!TIPS.some((t) => t.id === id && t.open && !g.open(t.open))) due.delete(id);
  },

  /** 对决动画：两边带头的好汉对面站，点一下掷骰，骰子转一会儿停下、亮出点数和胜负，再点一下收起 */
  duel(this: FuwengUI, title: string, atk: FightSide, def: FightSide, atkWin: boolean): Promise<void> {
    this.modalClose?.();
    const P = this.g!.s.players;
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal fw-duelwrap');
      const box = el('div', 'fw-duel');
      box.append(el('div', 'fw-duel-title', title));
      const row = el('div', 'fw-duel-row');
      const dice: HTMLElement[] = [];
      const sides: HTMLElement[] = [];
      for (const side of [atk, def]) {
        const col = el('div', 'fw-duel-side');
        col.append(el('div', 'fw-duel-label', side.label));
        const lead = side.ids[0];
        const face = el('div', 'fw-duel-face');
        if (lead !== undefined) {
          face.append(this.faceImg(heroOf(P[lead].hero)));
          face.style.borderColor = SEAT_COLORS[lead];
        } else if (side.npc && NPC_FACE[side.npc] !== undefined) {
          // 负责人 2026-12-14：抗金、助金比武里的宋军、金兵用士兵头像，两边不一样（原版职业 32 士兵、43 骑兵）
          face.append(this.faceImg({ name: side.npc, face: NPC_FACE[side.npc] } as HeroDef));
        } else face.append(el('span', 'fw-duel-npc', side.npc === '金兵' ? '金兵' : '七星'));
        col.append(face, el('div', 'fw-duel-name', lead !== undefined ? `${P[lead].name}${this.youTag(lead)}` : side.npc ?? ''));
        if (side.ids.length > 1) col.append(el('div', 'fw-duel-help', `帮手：${side.ids.slice(1).map((k) => P[k].name).join('、')}`));
        const power = el('div', 'fw-duel-power');
        for (const t of side.parts.length ? side.parts : ['没有加成']) power.append(el('div', undefined, t));
        col.append(power);
        const d = el('div', 'fw-duel-die', side.dice ? '🎲🎲' : '🎲');
        if (side.dice) col.append(el('div', 'fw-duel-help', '百发百中：掷两颗取大的'));
        dice.push(d);
        col.append(d);
        sides.push(col);
        row.append(col);
        if (side === atk) row.append(el('div', 'fw-duel-vs', '对'));
      }
      box.append(row);
      const result = el('div', 'fw-duel-result', '点一下掷骰比武');
      box.append(result);
      wrap.append(box);
      let stage = 0, timer = 0;
      const step = () => {
        if (stage === 0) {
          stage = 1;
          box.classList.add('fight');
          sound.play('click');
          result.textContent = '……';
          // 骰子乱转 0.9 秒再停
          timer = window.setInterval(() => {
            const spin = () => DICE[1 + Math.floor(Math.random() * 6)];
            [atk, def].forEach((side, k) => (dice[k].textContent = side.dice ? `${spin()} ${spin()}` : spin()));
          }, 70);
          window.setTimeout(() => {
            clearInterval(timer);
            [atk, def].forEach((side, k) => {
              const sum = `${side.power ? ` + ${side.power} = ${side.roll + side.power}` : ''}`;
              if (!side.dice) {
                dice[k].textContent = `${DICE[side.roll]} ${side.roll}${sum}`;
                return;
              }
              // 花荣百发百中：两颗都摆出来，取的那颗亮、另一颗划掉（负责人 2026-12-06）
              const keep = side.dice.indexOf(side.roll);
              dice[k].replaceChildren(
                ...side.dice.map((v, j) => el('span', j === keep ? 'fw-die-keep' : 'fw-die-drop', DICE[v])),
                el('span', 'fw-die-note', `掷 ${side.dice.join('、')}，取 ${side.roll}${sum}`),
              );
            });
            sides[atkWin ? 0 : 1].classList.add('win');
            sides[atkWin ? 1 : 0].classList.add('lose');
            const winner = atkWin ? atk : def;
            const meWon = (atkWin ? atk : def).ids.some((k) => P[k].human);
            result.textContent = `${winner.label}的一方赢了${atk.roll + atk.power === def.roll + def.power ? '（平手算守的一方赢）' : ''}！点一下收起`;
            sound.play(meWon ? 'win' : 'hit');
            stage = 2;
          }, 900);
          return;
        }
        if (stage === 1) return;
        clearInterval(timer);
        wrap.remove();
        if (this.modalClose === step) this.modalClose = null;
        done();
      };
      wrap.onclick = step;
      this.modalClose = step;
      this.root.append(wrap);
      if (this.autoDuel) {
        this.autoDuel = false;
        step();
      }
    });
  },

  /** 比武前的选择（负责人 2026-12-11）：帮劫 / 帮护、悬赏拿人、劫纲都用对决画面，两边好汉和加成摆出来；
   *  帮劫帮护的按钮放在各自那边下面，其余按钮（不管、拿人 / 劫纲、放弃）放在最下面。关掉后底下信息框里还能再打开 */
  faceoff(this: FuwengUI, ask: Prompt): void {
    const g = this.g!, s = g.s, P = s.players;
    const f: Fight | null = ask.kind === 'join' ? s.fight ?? null : (ask.kind === 'bounty' || ask.kind === 'convoy') && ask.other !== undefined
      ? { kind: ask.kind, def: ask.other, atk: ask.who, defs: [], atks: [], resume: 0, at: 0, ranged: ask.ranged } : null;
    if (!f) return;
    this.modalClose?.();
    const { aParts, dParts } = g.fightPower(f);
    const wrap = el('div', 'fw-modal fw-duelwrap fw-faceoff');
    const box = el('div', 'fw-duel');
    box.append(el('div', 'fw-duel-title', ask.title));
    // 几个真人轮流：写明现在该谁选（负责人 2026-12-11：先是要劫纲 / 拿人的人，再是其余真人选帮哪边）
    if (this.multi()) {
      const who = el('div', 'fw-faceoff-who', `现在请玩家 ${this.playerNo(ask.who)} · ${P[ask.who].name}选${ask.kind === 'join' ? '帮哪边' : ask.kind === 'bounty' ? '拿不拿' : '劫不劫'}`);
      who.style.borderColor = SEAT_COLORS[ask.who];
      box.append(who);
    }
    // 拿人、劫纲：只留头一句（谁、值多少），规则在提示里；再写胜算
    const head = ask.text.split('。').find((t) => t && !t.startsWith('花荣')) ?? '';
    const text = ask.kind === 'join' ? ask.text : `${ask.ranged ? '花荣隔空放箭射得着。' : ''}${head}。胜算约 ${Math.round(g.fightOdds(f) * 100)}%。`;
    box.append(el('div', 'fw-faceoff-text', text));
    const close = () => {
      wrap.remove();
      if (this.modalClose === close) this.modalClose = null;
    };
    const pick = (k: number) => {
      close();
      // 负责人 2026-12-11：选了拿人、劫纲或站边，接下来的对决直接掷骰，不用再点一下
      if (ask.options[k].key !== 'no') this.autoDuel = true; // 后面别人选「不管」也不清掉
      this.act(() => g.choose(k));
    };
    const row = el('div', 'fw-duel-row');
    const sideKey = { atk: 'atk', def: 'def' } as const;
    ([['atk', f.atk, ask.kind === 'bounty' ? '拿人' : '劫纲', aParts], ['def', f.def, ask.kind === 'bounty' ? '被通缉' : '押运', dParts]] as const).forEach(([side, k, label, parts]) => {
      const col = el('div', 'fw-duel-side');
      col.append(el('div', 'fw-duel-label', label));
      const face = el('div', 'fw-duel-face');
      face.append(this.faceImg(heroOf(P[k].hero)));
      face.style.borderColor = SEAT_COLORS[k];
      col.append(face, el('div', 'fw-duel-name', `${P[k].name}${this.youTag(k)}`));
      const power = el('div', 'fw-duel-power');
      for (const t of parts.length ? parts : ['没有加成']) power.append(el('div', undefined, t));
      col.append(power);
      const i = ask.options.findIndex((o) => o.key === sideKey[side]);
      if (ask.kind === 'join' && i >= 0) {
        const b = el('button', 'primary', ask.options[i].label);
        b.type = 'button';
        b.onclick = () => pick(i);
        col.append(b);
      }
      row.append(col);
      if (side === 'atk') row.append(el('div', 'fw-duel-vs', '对'));
    });
    box.append(row);
    const acts = el('div', 'fw-actions fw-faceoff-acts');
    ask.options.forEach((o, i) => {
      if (ask.kind === 'join' && (o.key === 'atk' || o.key === 'def')) return;
      const b = el('button', ask.kind !== 'join' && i === 0 ? 'primary' : undefined, o.label);
      b.type = 'button';
      b.onclick = () => pick(i);
      acts.append(b);
    });
    box.append(acts);
    wrap.append(box);
    this.modalClose = close;
    this.root.append(wrap);
  },

  /** 抽卡动画：合着的卡在当中，点一下（或按回车）翻开，再点一下收起 */
  cardReveal(this: FuwengUI, kind: 'jinnang' | 'chuanwen', deck: string, title: string, text: string): Promise<void> {
    this.modalClose?.();
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal fw-cardwrap');
      const card = el('div', `fw-flip fw-flip-${kind}`);
      const inner = el('div', 'fw-flip-inner');
      const back = el('div', 'fw-flip-back');
      back.append(el('div', 'fw-flip-seal', kind === 'jinnang' ? '锦' : '传'), el('div', 'fw-flip-name', deck), el('div', 'fw-flip-hint', '点一下打开'));
      const front = el('div', 'fw-flip-front');
      front.append(el('div', 'fw-flip-deck', deck), el('b', undefined, title), el('p', undefined, text), el('div', 'fw-flip-hint', '点一下收起'));
      inner.append(back, front);
      card.append(inner);
      wrap.append(card);
      let opened = false;
      const step = () => {
        if (!opened) {
          opened = true;
          card.classList.add('open');
          sound.play('status');
          return;
        }
        wrap.remove();
        if (this.modalClose === step) this.modalClose = null;
        done();
      };
      wrap.onclick = step;
      this.modalClose = step;
      sound.play('click');
      this.root.append(wrap);
    });
  },

  /** 几个真人轮流：换人操作时弹「轮到玩家 N · 某某」，点一下接手（负责人 2026-12-10） */
  handoff(this: FuwengUI, who: number): Promise<void> {
    this.modalClose?.();
    const s = this.g!.s, p = s.players[who];
    const ask = s.phase === 'choice' && s.prompt && s.prompt.who === who && who !== s.turn;
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal fw-handoff');
      const box = el('div', 'fw-modal-box');
      box.style.borderColor = SEAT_COLORS[who];
      const face = this.faceImg(heroOf(p.hero));
      box.append(
        face,
        el('h3', undefined, `轮到玩家 ${this.playerNo(who)} · ${p.name}`),
        el('p', undefined, ask ? `${s.players[s.turn].name}那边的事要你来选。` : '该你走了。'),
        el('p', 'fw-hint', '点一下开始'),
      );
      wrap.append(box);
      const close = () => {
        wrap.remove();
        if (this.modalClose === close) this.modalClose = null;
        done();
      };
      wrap.onclick = close;
      this.modalClose = close;
      sound.play('turn');
      this.root.append(wrap);
    });
  },

  /** 弹窗：一条说明（带「不再显示」），或「玩法」里的全部说明 */
  showTips(this: FuwengUI, ids: TipId[], all = false): Promise<void> {
    this.modalClose?.();
    return new Promise((done) => {
      const wrap = el('div', 'fw-modal');
      const box = el('div', 'fw-modal-box');
      wrap.append(box);
      const off = tipsOff();
      const checks: [TipId, HTMLInputElement][] = [];
      if (all) box.append(el('h3', undefined, '玩法'));
      for (const id of ids) {
        const t = tipOf(id);
        const sec = el('section');
        sec.append(el(all ? 'h4' : 'h3', undefined, t.title));
        const ul = el('ul');
        for (const l of t.lines) ul.append(el('li', undefined, l));
        sec.append(ul);
        if (!all) {
          const lab = el('label', 'fw-modal-check');
          const cb = el('input');
          cb.type = 'checkbox';
          cb.checked = off.has(id);
          checks.push([id, cb]);
          lab.append(cb, document.createTextNode(' 不再显示这条提示'));
          sec.append(lab);
        }
        box.append(sec);
      }
      // 负责人 2026-12-14：弹出的提示里也能一下关掉所有教程提示（跟开局设置里「全部关掉」是同一个开关）
      let allCb: HTMLInputElement | null = null;
      if (!all) {
        const lab = el('label', 'fw-modal-check');
        allCb = el('input');
        allCb.type = 'checkbox';
        lab.append(allCb, document.createTextNode(' 关掉所有教程提示（「更多 → 玩法」里照样能看）'));
        box.append(lab);
      }
      const acts = el('div', 'fw-modal-acts');
      if (all) {
        const n = off.size;
        const reset = el('button', undefined, n ? `重新显示已关掉的 ${n} 条提示` : '提示都开着');
        reset.type = 'button';
        reset.disabled = !n;
        reset.onclick = () => {
          setTipsAllOff(false);
          setTipsOff(new Set());
          reset.textContent = '已重新打开所有提示';
          reset.disabled = true;
        };
        acts.append(reset);
      }
      const ok = el('button', 'primary', all ? '关上' : '知道了');
      ok.type = 'button';
      acts.append(ok);
      box.append(acts);
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (!checks.length) {
          /* 「玩法」不改设置 */
        } else {
          const cur = tipsOff();
          for (const [id, cb] of checks) cb.checked ? cur.add(id) : cur.delete(id);
          setTipsOff(cur);
        }
        if (allCb?.checked) setTipsAllOff(true);
        wrap.remove();
        if (this.modalClose === close) this.modalClose = null;
        done();
      };
      ok.onclick = close;
      // 负责人 2026-12-06：有时点「知道了」没反应，改成点弹窗哪里都能关（「不再显示」那一行除外；「玩法」里点框外关）
      wrap.onclick = (e) => {
        const tgt = e.target as Element;
        if (tgt.closest('.fw-modal-check')) return;
        if (!all || tgt === wrap) close();
      };
      this.modalClose = close;
      this.root.append(wrap);
      ok.focus({ preventScroll: true });
    });
  },
};
