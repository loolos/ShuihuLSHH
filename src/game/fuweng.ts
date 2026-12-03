// 水浒大富翁的界面【新：负责人 2026-12-03】：纯 DOM，盖在标题画面或城镇酒店上面。规则在 src/rules/fuweng.ts，设计见 docs/design/15.42.md。
import {
  BOARD,
  BUILD_COST,
  CARDS,
  Fuweng,
  GROUP_COLORS,
  HEROES,
  LEVEL_NAMES,
  heroOf,
  type Beat,
  type GameState,
  type HeroDef,
  type HeroId,
} from '../rules/fuweng.ts';
import { music } from './music.ts';
import { sound } from './sound.ts';

const SAVE_KEY = 'shuihu.fuweng';
const PREFS_KEY = 'shuihu.fuweng.prefs';
/** 四家的颜色：地产的底色、棋子的边框 */
const SEAT_COLORS = ['#e0b04a', '#d0503e', '#4f9fd0', '#7cc06a'];
const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 第 i 格在 8 × 8 外圈上的行列：梁山泊在右下角，沿底边往左、左边往上、顶边往右、右边往下 */
export function tileCell(i: number): [row: number, col: number] {
  if (i < 7) return [7, 7 - i];
  if (i < 14) return [7 - (i - 7), 0];
  if (i < 21) return [0, i - 14];
  return [i - 21, 7];
}

function loadJson<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function saveJson(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 存不下就算了 */
  }
}

interface Prefs {
  hero: HeroId;
  rivals: number;
  rounds: number;
}

export interface FuwengShowOptions {
  /** 从哪里进来的（显示在退出按钮上） */
  from: string;
  onExit: () => void;
}

export class FuwengUI {
  private root: HTMLElement;
  private g: Fuweng | null = null;
  private o!: FuwengShowOptions;
  /** 动画中棋子显示的位置和银子（规则那边已经结算完了） */
  private shownPos: number[] = [];
  private shownCash: number[] = [];
  private busy = false;
  private quitArmed = false;
  /** 关掉界面（退出）时让正在跑的电脑回合停下 */
  private epoch = 0;
  private info: number | null = null;
  private lastCard: { deck: string; title: string; text: string } | null = null;
  private logLines: { text: string; who?: number }[] = [];

  constructor(private face: (h: HeroDef) => string | null) {
    this.root = document.getElementById('fuweng')!;
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.root.hidden) return;
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          if (this.info !== null) {
            this.info = null;
            this.render();
          } else this.quit();
        } else if ((e.key === ' ' || e.key === 'Enter') && !(document.activeElement instanceof HTMLButtonElement)) {
          const b = this.root.querySelector<HTMLButtonElement>('.fw-actions button.primary:not(:disabled)');
          if (b) {
            e.preventDefault();
            b.click();
          }
        }
      },
      true,
    );
  }

  get open() {
    return !this.root.hidden;
  }

  show(o: FuwengShowOptions) {
    this.o = o;
    this.root.hidden = false;
    document.body.classList.add('in-fuweng');
    void music.play(['market', 'comic', 'inn']);
    this.setup();
  }

  private close() {
    this.epoch++;
    this.busy = false;
    this.g = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    document.body.classList.remove('in-fuweng');
    this.o.onExit();
  }

  private quit() {
    if (!this.g || this.g.s.phase === 'over') return this.close();
    if (!this.quitArmed) {
      this.quitArmed = true;
      this.render();
      return;
    }
    this.close();
  }

  private faceImg(h: HeroDef, cls = 'fw-face') {
    const url = this.face(h);
    const img = el('img', cls);
    img.alt = h.name;
    if (url) img.src = url;
    return img;
  }

  // ------------------------------------------------------------ 开局

  private setup() {
    const prefs: Prefs = { hero: 'songjiang', rivals: 3, rounds: 30, ...loadJson<Prefs>(PREFS_KEY) };
    const saved = loadJson<GameState>(SAVE_KEY);
    const page = el('div', 'fw-setup');
    const head = el('div', 'fw-setup-head');
    const back = el('button', undefined, `‹ ${this.o.from}`);
    back.type = 'button';
    back.onclick = () => this.close();
    head.append(back, el('h2', undefined, '水浒大富翁'));
    page.append(head, el('p', 'fw-hint', '掷骰子绕着江湖走一圈：买下州县、山寨、酒店收过路银，走到自己的州县上加盖茶坊、酒楼、庄园。别人倾家荡产就出局；打满轮数时身家（现银 + 地产 + 建筑）最多的赢。'));

    if (saved && saved.phase !== 'over') {
      const cont = el('button', 'primary fw-continue');
      cont.type = 'button';
      const me = saved.players.find((p) => p.human);
      cont.append(el('span', undefined, '继续上一局'), el('small', undefined, `${me?.name ?? ''} · 第 ${saved.round} 轮${saved.rounds ? ` / ${saved.rounds}` : ''}`));
      cont.onclick = () => this.start(Fuweng.load(saved));
      page.append(cont);
    }

    page.append(el('h3', undefined, '选一位好汉'));
    const grid = el('div', 'fw-heroes');
    const pick = (id: HeroId) => {
      prefs.hero = id;
      for (const b of grid.querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', b.dataset.hero === id);
    };
    for (const h of HEROES) {
      const b = el('button', 'fw-hero');
      b.type = 'button';
      b.dataset.hero = h.id;
      const txt = el('div');
      txt.append(el('b', undefined, h.name), el('span', 'fw-nick', h.nick), el('div', 'fw-skill', `【${h.skill}】${h.text}`));
      b.append(this.faceImg(h), txt);
      b.onclick = () => pick(h.id);
      grid.append(b);
    }
    page.append(grid);

    const row = (label: string, opts: [string, number][], get: () => number, set: (v: number) => void) => {
      const r = el('div', 'fw-opt');
      r.append(el('span', undefined, label));
      for (const [t, v] of opts) {
        const b = el('button', get() === v ? 'on' : undefined, t);
        b.type = 'button';
        b.onclick = () => {
          set(v);
          for (const x of r.querySelectorAll('button')) x.classList.toggle('on', x === b);
        };
        r.append(b);
      }
      return r;
    };
    page.append(
      row('对手', [['1 家', 1], ['2 家', 2], ['3 家', 3]], () => prefs.rivals, (v) => (prefs.rivals = v)),
      row('轮数', [['20 轮', 20], ['30 轮', 30], ['不限（打到只剩一家）', 0]], () => prefs.rounds, (v) => (prefs.rounds = v)),
    );
    const go = el('button', 'primary fw-go', saved && saved.phase !== 'over' ? '开新局（覆盖上一局）' : '开局');
    go.type = 'button';
    go.onclick = () => {
      saveJson(PREFS_KEY, prefs);
      const others = HEROES.filter((h) => h.id !== prefs.hero).sort(() => Math.random() - 0.5).slice(0, prefs.rivals);
      const seats = [{ hero: prefs.hero, human: true }, ...others.map((h) => ({ hero: h.id, human: false }))];
      this.start(new Fuweng({ seats, rounds: prefs.rounds }));
    };
    page.append(go);
    this.root.replaceChildren(page);
    pick(prefs.hero);
    go.focus({ preventScroll: true });
  }

  private start(g: Fuweng) {
    this.g = g;
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    this.info = null;
    this.lastCard = null;
    this.logLines = [{ text: g.s.round === 1 && g.s.turn === 0 && g.s.phase === 'start' ? '各路好汉齐聚梁山泊，开局！' : '接着上一局。' }];
    this.quitArmed = false;
    this.render();
    void this.loop();
  }

  // ------------------------------------------------------------ 流程

  /** 电脑连着走；轮到真人就停下等按钮 */
  private async loop() {
    const g = this.g!, epoch = this.epoch;
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        if (epoch !== this.epoch || g.s.phase === 'over') break;
        const p = g.cur;
        if (p.human) {
          // 真人：掷完骰子没有可选的（不是吴用）就直接走；这一步做完了就自动下一步
          if (g.s.phase === 'rolled' && p.rerolls <= 0) g.go();
          else if (g.s.phase === 'done') g.next();
          else break;
          await this.play(g.take(), epoch);
          continue;
        }
        await sleep(g.s.phase === 'start' ? 450 : 250);
        if (epoch !== this.epoch) break;
        g.aiStep();
        await this.play(g.take(), epoch);
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy = false;
        this.persist();
        this.render();
        if (g.s.phase === 'over') {
          sound.play(g.s.players[g.s.winner!]?.human ? 'win' : 'lose');
        } else if (g.cur.human && g.s.phase === 'start') sound.play('turn');
      }
    }
  }

  private persist() {
    const g = this.g;
    if (!g) return;
    saveJson(SAVE_KEY, g.s.phase === 'over' ? null : g.s);
  }

  /** 播放一串事件：骰子、走棋、抽卡、记录 */
  private async play(beats: Beat[], epoch: number) {
    for (const b of beats) {
      if (epoch !== this.epoch) return;
      switch (b.t) {
        case 'dice':
          sound.play('click');
          this.render(b.dice);
          await sleep(350);
          break;
        case 'move':
          for (const i of b.path) {
            this.shownPos[b.who] = i;
            this.render();
            await sleep(b.path.length > 1 ? 110 : 250);
          }
          break;
        case 'card':
          this.lastCard = { deck: b.deck === 'jinnang' ? '锦囊' : '江湖传闻', title: b.card.title, text: b.card.text };
          this.logLines.push({ text: `【${this.lastCard.deck}·${b.card.title}】${b.card.text}`, who: b.who });
          sound.play('status');
          this.render();
          await sleep(1100);
          break;
        case 'cash':
          this.shownCash[b.who] += b.delta;
          if (b.delta < 0 && this.g!.s.players[b.who].human) sound.play('hit');
          break;
        case 'log':
          this.logLines.push({ text: b.text, who: b.who });
          this.render();
          await sleep(220);
          break;
      }
    }
    // 动画放完，显示和规则对齐
    const g = this.g!;
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    if (this.logLines.length > 80) this.logLines.splice(0, this.logLines.length - 80);
  }

  private act(f: (g: Fuweng) => boolean) {
    const g = this.g;
    if (!g || this.busy) return;
    sound.play('click');
    if (!f(g)) return;
    this.busy = true;
    const epoch = this.epoch;
    void this.play(g.take(), epoch).then(() => {
      if (epoch !== this.epoch) return;
      this.busy = false;
      this.render();
      void this.loop();
    });
  }

  // ------------------------------------------------------------ 画面

  private render(dice?: number[]) {
    const g = this.g;
    if (!g) return;
    const s = g.s;
    const wrap = el('div', 'fw-game');
    const board = el('div', 'fw-board');
    BOARD.forEach((t, i) => {
      const [r, c] = tileCell(i);
      const cell = el('button', `fw-tile fw-${t.kind}${r === 0 || r === 7 ? (c === 0 || c === 7 ? ' fw-corner' : '') : ''}`);
      cell.type = 'button';
      cell.style.gridArea = `${r + 1} / ${c + 1}`;
      const o = s.owner[i];
      if (o !== null) cell.style.setProperty('--own', SEAT_COLORS[o]);
      if (o !== null) cell.classList.add('owned');
      if (t.group !== undefined) cell.style.setProperty('--grp', GROUP_COLORS[t.group]);
      cell.append(el('span', 'fw-name', t.name));
      if (s.level[i]) cell.append(el('span', 'fw-lv', LEVEL_NAMES[s.level[i]]));
      else if (t.price && o === null) cell.append(el('span', 'fw-price', `${t.price}`));
      else if (t.kind === 'pot' && s.pot) cell.append(el('span', 'fw-price', `${s.pot}`));
      const toks = el('span', 'fw-tokens');
      s.players.forEach((p, k) => {
        if (p.out || this.shownPos[k] !== i) return;
        const img = this.faceImg(heroOf(p.hero), 'fw-token');
        img.style.borderColor = SEAT_COLORS[k];
        if (k === s.turn) img.classList.add('cur');
        toks.append(img);
      });
      cell.append(toks);
      cell.onclick = () => {
        this.info = this.info === i ? null : i;
        this.render();
      };
      if (this.info === i) cell.classList.add('sel');
      board.append(cell);
    });
    board.append(this.center(dice));
    const side = el('div', 'fw-side');
    side.append(this.playersPanel(), this.logPanel());
    wrap.append(board, side);
    this.root.replaceChildren(wrap);
    const log = this.root.querySelector('.fw-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  private center(dice?: number[]) {
    const g = this.g!, s = g.s, p = g.cur;
    const box = el('div', 'fw-center');
    const top = el('div', 'fw-top');
    const quit = el('button', this.quitArmed ? 'danger' : undefined, this.quitArmed ? '再点一下退出（这局会保存）' : `‹ ${this.o.from}`);
    quit.type = 'button';
    quit.onclick = () => this.quit();
    top.append(quit, el('span', 'fw-round', s.rounds ? `第 ${Math.min(s.round, s.rounds)} / ${s.rounds} 轮` : `第 ${s.round} 轮`));
    box.append(top, el('div', 'fw-title', '水浒大富翁'));

    if (this.info !== null) {
      box.append(this.tileInfo(this.info));
      return box;
    }
    const d = dice ?? s.dice;
    if (s.phase === 'over') {
      const w = s.players[s.winner!];
      box.append(el('div', 'fw-turn', `${w.name}${w.human ? '（你）' : ''}赢了！`));
      const rank = s.players.map((_, k) => k).sort((a, b) => Number(s.players[a].out) - Number(s.players[b].out) || g.worth(b) - g.worth(a));
      const ol = el('ol', 'fw-rank');
      for (const k of rank) ol.append(el('li', undefined, `${s.players[k].name} ${s.players[k].out ? '出局' : `身家 ${g.worth(k)} 两`}`));
      box.append(ol);
      const acts = el('div', 'fw-actions');
      acts.append(this.btn('再来一局', () => this.setup(), true), this.btn(`回${this.o.from}`, () => this.close()));
      box.append(acts);
      return box;
    }
    box.append(el('div', 'fw-turn', `轮到 ${p.name}${p.human ? '（你）' : ''}${p.jail ? ' · 在牢城营' : ''}`));
    if (d.length) box.append(el('div', 'fw-dice', d.map((x) => DICE[x]).join(' ') + `  ${d.reduce((a, b) => a + b, 0)} 点`));
    const acts = el('div', 'fw-actions');
    box.append(acts);
    if (p.human && !this.busy) {
      if (s.phase === 'start') {
        if (p.jail) {
          if (p.pardons) acts.append(this.btn('拿出柴大官人的书信出狱', () => g.bail()));
          else acts.append(this.btn('打点差拨出狱（50 两）', () => g.bail(), false, p.cash < 50));
          acts.append(this.btn(p.jail >= 3 ? '交 50 两出狱、掷骰' : '掷骰（对子出狱）', () => g.roll(2), true));
        } else {
          const ch = g.diceChoices();
          if (ch.length === 1) acts.append(this.btn('掷骰', () => g.roll(2), true));
          else for (const n of ch) acts.append(this.btn(`掷 ${n} 颗`, () => g.roll(n), n === 2));
        }
      } else if (s.phase === 'rolled') {
        acts.append(this.btn(`走 ${s.dice.reduce((a, b) => a + b, 0)} 步`, () => g.go(), true), this.btn(`重掷（还剩 ${p.rerolls} 次）`, () => g.reroll()));
      } else if (s.phase === 'buy') {
        const i = p.pos, t = BOARD[i];
        if (g.offer === 'buy') {
          acts.append(this.btn(`买下${t.name}（${g.priceFor(i)} 两）`, () => g.buy(true), true), this.btn('不买', () => g.buy(false)));
        } else {
          acts.append(this.btn(`盖${LEVEL_NAMES[s.level[i] + 1]}（${BUILD_COST[t.group!]} 两）`, () => g.buy(true), true), this.btn('不盖', () => g.buy(false)));
        }
      }
    } else if (!p.human) {
      acts.append(el('span', 'fw-wait', `${p.name}正在盘算…`));
    }
    // 买地 / 盖楼时附上这块地的说明，否则显示刚抽到的卡
    if (p.human && !this.busy && s.phase === 'buy') box.append(this.tileInfo(p.pos, true));
    else if (this.lastCard) {
      const c = el('div', 'fw-drawn');
      c.append(el('b', undefined, `${this.lastCard.deck} · ${this.lastCard.title}`), el('div', undefined, this.lastCard.text));
      box.append(c);
    }
    return box;
  }

  private btn(label: string, run: (() => boolean) | (() => void), primary = false, disabled = false) {
    const b = el('button', primary ? 'primary' : undefined, label);
    b.type = 'button';
    b.disabled = disabled;
    b.onclick = () => {
      if (this.g && this.g.s.phase !== 'over') this.act(() => run() !== false);
      else run();
    };
    return b;
  }

  /** 点格子看说明；compact = 买地 / 盖楼时附在按钮上面 */
  private tileInfo(i: number, compact = false) {
    const g = this.g!, s = g.s, t = BOARD[i];
    const box = el('div', 'fw-info');
    if (!compact) box.append(el('b', undefined, t.name));
    box.append(el('div', 'fw-note', t.note));
    const o = s.owner[i];
    if (t.price) {
      box.append(el('div', undefined, o === null ? `地价 ${t.price} 两，无主` : `主人：${s.players[o].name}${s.level[i] ? ` · ${LEVEL_NAMES[s.level[i]]}` : ''}`));
      if (t.kind === 'town') {
        const owner = o ?? s.turn;
        const save = s.level[i];
        const lines: string[] = [];
        for (let lv = 0; lv <= 3; lv++) {
          s.level[i] = lv;
          const so = s.owner[i];
          s.owner[i] = owner;
          lines.push(`${lv ? LEVEL_NAMES[lv] : '空地'} ${g.rent(i)}`);
          s.owner[i] = so;
        }
        s.level[i] = save;
        box.append(el('div', 'fw-rent', `过路银：${lines.join(' · ')}${g.ownsGroup(owner, t.group!) ? '' : '（同色两处凑齐翻倍）'}`), el('div', 'fw-rent', `每级加盖 ${BUILD_COST[t.group!]} 两，停在自己的地上才能盖`));
      }
    }
    if (t.kind === 'card') box.append(el('div', 'fw-rent', `共 ${CARDS[t.deck!].length} 张，抽完重洗`));
    if (!compact) {
      const close = el('button', undefined, '收起');
      close.type = 'button';
      close.onclick = () => {
        this.info = null;
        this.render();
      };
      const acts = el('div', 'fw-actions');
      acts.append(close);
      box.append(acts);
    }
    return box;
  }

  private playersPanel() {
    const g = this.g!, s = g.s;
    const box = el('div', 'fw-players');
    s.players.forEach((p, k) => {
      const h = heroOf(p.hero);
      const row = el('div', `fw-player${k === s.turn && s.phase !== 'over' ? ' cur' : ''}${p.out ? ' out' : ''}`);
      row.style.borderLeftColor = SEAT_COLORS[k];
      const img = this.faceImg(h);
      const txt = el('div', 'fw-ptext');
      const tags = [p.human ? '你' : '电脑', p.jail ? '坐牢' : '', p.pardons ? `书信 ×${p.pardons}` : '', p.rerolls ? `重掷 ×${p.rerolls}` : '', p.skip ? '昏睡' : '']
        .filter(Boolean)
        .join(' · ');
      txt.append(
        el('div', undefined, `${h.name} `),
        el('div', 'fw-cash', p.out ? '出局' : `${this.shownCash[k]} 两`),
        el('div', 'fw-tags', `${tags}${p.out ? '' : ` · 身家 ${g.worth(k)}`}`),
        el('div', 'fw-skill', `【${h.skill}】${h.text}`),
      );
      txt.firstChild!.appendChild(el('span', 'fw-nick', h.nick));
      row.append(img, txt);
      box.append(row);
    });
    return box;
  }

  private logPanel() {
    const s = this.g!.s;
    const box = el('div', 'fw-log');
    for (const l of this.logLines.slice(-40)) {
      const line = el('div', undefined, l.text);
      if (l.who !== undefined && s.players[l.who]) line.style.borderLeftColor = SEAT_COLORS[l.who];
      box.append(line);
    }
    return box;
  }
}
