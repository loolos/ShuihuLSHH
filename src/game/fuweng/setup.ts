// 水浒大富翁界面（§15.42）：开局页：挑好汉、对手、棋盘、轮数；开打 / 接着打。
// 这些方法装到 FuwengUI.prototype 上（ui.ts 末尾），this 就是界面；拆文件只是为了好找。
import { dateOf, FESTIVALS, Fuweng, type GameState, HERO_POWER, heroOf, HEROES, type HeroId, MAX_SEATS, MISSIONS } from '../../rules/fuweng/index.ts';
import { el, loadJson, type Prefs, PREFS_KEY, roundText, SAVE_KEY, saveJson } from './common.ts';
import { setTipsAllOff, tipsAllOff } from './tips.ts';
import type { FuwengUI } from './ui.ts';

export const setupMethods = {
  setup(this: FuwengUI) {
    cancelAnimationFrame(this.raf);
    this.side = this.boardBox = null;
    this.g = null;
    const prefs: Prefs = { hero: 'songjiang', rivals: 3, rounds: 30, ...loadJson<Prefs>(PREFS_KEY) };
    const saved = loadJson<GameState>(SAVE_KEY);
    const page = el('div', 'fw-setup');
    const head = el('div', 'fw-setup-head');
    const back = el('button', undefined, `‹ ${this.o.from}`);
    back.type = 'button';
    back.onclick = () => this.close();
    head.append(back, el('h2', undefined, '水浒大富翁'));
    page.append(head, el('p', 'fw-hint', '掷骰子绕着江湖走一圈：买下州县、山寨、酒店收过路银，走到自己的州县上加盖茶坊、酒楼、庄园。别人倾家荡产就出局；打满轮数时身家（现银 + 地产 + 建筑）最多的赢。路上会碰到原著里的事，有的要你选择：劫不劫生辰纲、入不入伙……和官府、绿林、商帮的关系会变，得罪官府就被通缉，被官差撞见要下狱。'),
      el('p', 'fw-hint', `从宣和元年正月起，一轮一个月，逢${FESTIVALS.map((f) => f.name).join('、')}各有讲究。在${MISSIONS.map((m) => m.from).join('、')}能接押运（${MISSIONS.map((m) => m.name).join('、')}），路上别家可以劫纲，其他人选边帮劫或帮护送；碰上被通缉的人可以拿人领赏；京城买盐引，到盐场兑出赚差价。`));

    if (saved && saved.phase !== 'over') {
      const cont = el('button', 'primary fw-continue');
      cont.type = 'button';
      const me = saved.players.filter((p) => p.human).map((p) => p.name).join('、');
      cont.append(el('span', undefined, '继续上一局'), el('small', undefined, `${me} · ${roundText(saved)} · ${dateOf(saved.round)}`));
      cont.onclick = () => this.start(Fuweng.load(saved));
      page.append(cont);
    }

    // 几个真人轮流（负责人 2026-12-10）：每位真人挑一位好汉，点上面的「玩家 N」换着挑
    const mine: HeroId[] = (prefs.heroes?.length ? prefs.heroes : [prefs.hero]).filter((id, i, a) => HEROES.some((h) => h.id === id) && a.indexOf(id) === i);
    if (!mine.length) mine.push('songjiang');
    let slot = 0;
    const title = el('h3');
    const slots = el('div', 'fw-opt fw-slots');
    const grid = el('div', 'fw-heroes');
    // 选中的好汉在下面列出详细本事（负责人 2026-12-06：卡片上只写一句简要说明）
    const detail = el('div', 'fw-hero-detail');
    const save = () => {
      prefs.hero = mine[0];
      prefs.heroes = [...mine];
    };
    const show = () => {
      const multi = mine.length > 1;
      title.textContent = multi ? `给玩家 ${slot + 1} 选一位好汉` : '选一位好汉';
      slots.hidden = !multi;
      slots.replaceChildren(el('span', undefined, '玩家'));
      mine.forEach((id, i) => {
        const b = el('button', i === slot ? 'on' : undefined, `${i + 1} · ${heroOf(id).name}`);
        b.type = 'button';
        b.onclick = () => ((slot = i), show());
        slots.append(b);
      });
      for (const b of grid.querySelectorAll<HTMLElement>('button')) {
        const k = mine.indexOf(b.dataset.hero as HeroId);
        b.classList.toggle('on', k === slot);
        b.classList.toggle('taken', multi && k >= 0 && k !== slot);
        b.dataset.player = multi && k >= 0 ? `玩家 ${k + 1}` : '';
      }
      const h = heroOf(mine[slot]), pw = HERO_POWER[mine[slot]];
      detail.replaceChildren(el('b', undefined, `${h.name}【${h.skill}】`), document.createTextNode(`${pw ? `比武本事 +${pw}。` : ''}${h.detail}`));
    };
    const pick = (id: HeroId) => {
      // 挑了别的玩家的好汉就两人对换
      const k = mine.indexOf(id);
      if (k >= 0) mine[k] = mine[slot];
      mine[slot] = id;
      save();
      show();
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
    page.append(title, slots, grid, detail);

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
    // 大棋盘 40 格，最多八家（负责人 2026-12-06）；对手超过三家就得用大棋盘
    const boardRow = row('棋盘', [['小（28 格，最多 4 家）', 0], ['大（40 格，最多 8 家）', 1]], () => (prefs.board === 'big' ? 1 : 0), (v) => {
      prefs.board = v ? 'big' : 'small';
      if (!v && mine.length + prefs.rivals > MAX_SEATS.small) prefs.rivals = Math.max(0, MAX_SEATS.small - mine.length);
      sync();
    });
    // 真人几位（负责人 2026-12-10：多个人类玩家轮流用一台电脑），电脑几家；一共 2–8 家
    const humanRow = row('真人', [1, 2, 3, 4].map((n) => [`${n} 位`, n] as [string, number]), () => mine.length, (v) => {
      while (mine.length < v) mine.push(HEROES.find((h) => !mine.includes(h.id))!.id);
      mine.length = v;
      slot = Math.min(slot, v - 1);
      save();
      sync();
      show();
    });
    const rivalRow = row('电脑', [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [`${n} 家`, n] as [string, number]), () => prefs.rivals, (v) => {
      prefs.rivals = v;
      sync();
    });
    // 靖康以后只有大棋盘（负责人 2026-12-11，§15.43）：-1 = 打到绍兴四年（192 轮），-2 = 直接从靖康以后开局（96 轮）
    const roundRow = row('轮数', [['20 轮', 20], ['30 轮', 30], ['打到靖康之变（96 轮）', 0], ['打到绍兴四年·满江红（192 轮）', -1], ['满江红开局（靖康以后 96 轮）', -2]], () => prefs.rounds, (v) => (prefs.rounds = v));
    const sync = () => {
      const max = MAX_SEATS.big;
      if (prefs.board !== 'big' && prefs.rounds < 0) prefs.rounds = 0;
      roundRow.querySelectorAll('button').forEach((b, i) => {
        b.hidden = i >= 3 && prefs.board !== 'big';
        b.classList.toggle('on', [20, 30, 0, -1, -2][i] === prefs.rounds);
      });
      prefs.rivals = Math.min(Math.max(prefs.rivals, 2 - mine.length), max - mine.length);
      if (mine.length + prefs.rivals > MAX_SEATS.small) prefs.board = 'big';
      const on = (r: HTMLElement, v: number) => r.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === v));
      on(boardRow, prefs.board === 'big' ? 1 : 0);
      on(humanRow, mine.length - 1);
      on(rivalRow, prefs.rivals);
      rivalRow.querySelectorAll('button').forEach((b, i) => (b.disabled = i < 2 - mine.length || i > max - mine.length));
    };
    sync();
    show();
    page.append(
      boardRow,
      humanRow,
      rivalRow,
      roundRow,
      // 负责人 2026-12-10：开局可选自己先走，或者随机排座位（自己可能排在后面）
      row('先手', [['玩家先走', 0], ['随机座位', 1]], () => (prefs.order === 'random' ? 1 : 0), (v) => (prefs.order = v ? 'random' : 'me')),
      // 负责人 2026-12-13：开局可以把教程提示一次全关掉（「更多 → 玩法」里照样能看）
      row('教程提示', [['碰上就弹', 0], ['全部关掉', 1]], () => (tipsAllOff() ? 1 : 0), (v) => setTipsAllOff(!!v)),
    );
    const go = el('button', 'primary fw-go', saved && saved.phase !== 'over' ? '开新局（覆盖上一局）' : '开局');
    go.type = 'button';
    go.onclick = () => {
      saveJson(PREFS_KEY, prefs);
      const others = HEROES.filter((h) => !mine.includes(h.id)).sort(() => Math.random() - 0.5).slice(0, prefs.rivals);
      const seats: { hero: HeroId; human: boolean; player?: number }[] = [
        ...mine.map((hero, i) => ({ hero, human: true, ...(mine.length > 1 ? { player: i + 1 } : {}) })),
        ...others.map((h) => ({ hero: h.id, human: false })),
      ];
      if (prefs.order === 'random') {
        for (let i = seats.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [seats[i], seats[j]] = [seats[j], seats[i]];
        }
      }
      const big = prefs.board === 'big';
      const jk = big && prefs.rounds === -1 ? 'full' : big && prefs.rounds === -2 ? 'late' : undefined;
      this.start(new Fuweng({ seats, rounds: Math.max(0, prefs.rounds), board: prefs.board ?? 'small', ...(jk ? { jk } : {}) }));
    };
    page.append(go);
    this.root.replaceChildren(page);
    go.focus({ preventScroll: true });
  },

  async start(this: FuwengUI, g: Fuweng) {
    const epoch = ++this.epoch;
    const msg = el('p', 'fw-loading', '正在准备棋盘…');
    this.root.replaceChildren(msg);
    try {
      await this.board.load((m) => (msg.textContent = m));
    } catch (e) {
      msg.textContent = `棋盘素材下载失败：${(e as Error).message}。请检查网络后重试。`;
      return;
    }
    if (epoch !== this.epoch) return;
    this.g = g;
    this.skipAi = !!loadJson<Prefs>(PREFS_KEY)?.skipAi;
    this.logOpen = !!loadJson<Prefs>(PREFS_KEY)?.logOpen;
    this.view = loadJson<Prefs>(PREFS_KEY)?.view === 'grid' ? 'grid' : 'map';
    this.tipsSeen = new Set();
    this.tipsDue = new Set();
    this.repShown = null;
    this.lastMe = this.handTo = -1;
    this.expanded = new Set();
    this.shownPos = g.s.players.map((p) => p.pos);
    this.shownCash = g.s.players.map((p) => p.cash);
    this.facing = g.s.players.map(() => 1);
    this.walk = null;
    this.info = null;
    this.board.selected = null;
    this.lastCard = null;
    this.msg.reset(g.s.players, g.s.round === 1 && g.s.turn === 0 && g.s.phase === 'start' ? '各路好汉齐聚梁山泊，开局！' : '接着上一局。');
    this.quitArmed = false;
    // 左边（手机上面）棋盘画布，右边（手机下面）操作、各家、记录
    const wrap = el('div', 'fw-game');
    const boardWrap = el('div', 'fw-boardwrap');
    this.boardBox = el('div', 'fw-boardbox');
    this.boardBox.append(this.board.canvas);
    this.board.canvas.onclick = (e) => {
      if (this.dragged) {
        this.dragged = false;
        return;
      }
      const r = this.board.canvas.getBoundingClientRect();
      const i = this.board.tileAt(e.clientX - r.left, e.clientY - r.top, r.width);
      this.select(i === this.info ? null : i);
    };
    this.bindCamera();
    const cam = el('div', 'fw-cam');
    const camBtn = (label: string, title: string, fn: () => void) => {
      const b = el('button', undefined, label);
      b.type = 'button';
      b.title = title;
      b.onclick = fn;
      cam.append(b);
    };
    camBtn('＋', '放大', () => this.setZoom(this.zoom * 1.25));
    camBtn('－', '缩小', () => this.setZoom(this.zoom / 1.25));
    camBtn('◎', '回到自己身上', () => {
      this.camLock = false;
      this.focusSelf(true);
    });
    boardWrap.append(this.boardBox, cam);
    this.side = el('div', 'fw-side');
    wrap.append(boardWrap, this.side);
    this.root.replaceChildren(wrap);
    this.zoom = 1;
    this.camLock = false;
    this.render();
    // 开局先把视角对准自己
    requestAnimationFrame(() => requestAnimationFrame(() => this.focusSelf(false)));
    const frame = (now: number) => {
      if (!this.g || !this.boardBox) return;
      if (this.view === 'map') this.drawBoard(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    void this.loop();
  },
};
