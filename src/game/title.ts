// 标题画面【新】（负责人 2026-11-14）：开始游戏 / 读取存档 / 选关。
// 原版的标题图在 Title/ 目录，不在仓库里，这里用文字和原版半身头像排一个简单的封面。
// 纯 DOM，盖在 Phaser 画布上面；选好之后由 main.ts 进关。

export interface TitleStageItem {
  label: string;
  /** 交给 main.ts 跳关的值：关卡序号、town:<关卡序号>、ins:<包>/<关卡>（主线插关）或 pack:<包>/<关卡>（外传） */
  value: string;
  title?: string;
  /** 改过的原版关卡在关名前标星：1 = 改过，2 = 大改（关卡 JSON 的 edited） */
  stars?: number;
}

export interface TitleOptions {
  /** 存档摘要；没有存档时为 null，「读取存档」置灰 */
  save: { where: string; detail: string } | null;
  chapters: { label: string; items: TitleStageItem[] }[];
  /** 选关列表里高亮的一项：游戏里 = 正在玩的，标题画面 = 存档所在的 */
  current?: string;
  /** 封面上排的几张半身头像（data URL） */
  portraits: string[];
  version: string;
  /** 音效 / 音乐 / 检查更新按钮：标题画面借用顶栏按钮，保留原有事件与状态 */
  buttons: HTMLElement[];
  onNew: () => void;
  onLoad: () => void;
  /** 清空存档（主线存档和外传进度），之后回到标题画面 */
  onClear: () => void;
  onJump: (value: string) => void;
  /** 水浒大富翁（src/game/fuweng/） */
  onFuweng?: () => void;
  /** 江湖快打（docs/design/15.44.md） */
  onAction?: () => void;
  /** 从游戏顶栏直接打开选关页时：「返回」/ Esc 回到游戏，不经过标题主菜单 */
  onBack?: () => void;
}

import { loadLevelTarget, saveLevelTarget, targetLabel, LEVEL_MIN, LEVEL_MAX, LEVEL_START, type LevelTarget } from './level-shift.ts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class TitleScreen {
  private root = document.getElementById('title')!;
  private o!: TitleOptions;
  /** 借来的按钮原来的位置，离开标题画面时放回去 */
  private homes: { node: HTMLElement; parent: Node; next: Node | null }[] = [];

  constructor() {
    // 捕获阶段先拿到按键，免得游戏里打开选关页时 Esc / 方向键又传给战场
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      // 盖在游戏上面时，按键只给这一页（不让对白翻页、战场响应）；回车 / 空格照常按下聚焦的按钮
      e.stopPropagation();
      if (e.key === 'Escape' && this.root.dataset.view !== 'menu') {
        e.preventDefault();
        this.back();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        // 上下键在当前一列按钮间移动焦点
        const list = [...this.root.querySelectorAll<HTMLButtonElement>('.title-nav button:not(:disabled)')];
        if (!list.length) return;
        e.preventDefault();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const d = e.key === 'ArrowDown' ? 1 : -1;
        list[i < 0 ? 0 : (i + d + list.length) % list.length].focus();
      }
    }, true);
  }

  /** view = 'stages'：直接打开选关页（游戏顶栏的选关按钮用这个） */
  show(o: TitleOptions, view: 'menu' | 'stages' = 'menu') {
    if (!this.root.hidden) this.hide();
    this.o = o;
    this.homes = o.buttons.map((node) => ({ node, parent: node.parentNode!, next: node.nextSibling }));
    document.body.classList.add('at-title');
    this.root.hidden = false;
    if (view === 'stages') this.stages();
    else this.menu();
  }

  /** 选关页 / 确认页的「返回」 */
  private back() {
    if (this.o.onBack && this.root.dataset.view === 'stages') this.o.onBack();
    else this.menu();
  }

  hide() {
    this.root.hidden = true;
    document.body.classList.remove('at-title');
    // 相邻按钮按从后往前放回，确保 next 已回到原父节点。
    for (const h of [...this.homes].reverse()) h.parent.insertBefore(h.node, h.next);
    this.homes = [];
  }

  private frame(view: string, ...body: HTMLElement[]) {
    this.root.dataset.view = view;
    const head = el('header', 'title-head');
    const faces = el('div', 'title-faces');
    for (const src of this.o.portraits) {
      const img = el('img');
      img.src = src;
      img.alt = '';
      faces.append(img);
    }
    head.append(el('h1', 'title-logo', '水浒传'), el('p', 'title-sub', '梁山好汉'), faces);
    const foot = el('footer', 'title-foot');
    const ver = el('span', 'title-ver', `网页重制版 · ${this.o.version}`);
    const tools = el('span', 'title-tools');
    tools.append(...this.o.buttons);
    foot.append(ver, tools);
    const main = el('div', 'title-body');
    main.append(...body);
    this.root.replaceChildren(head, main, foot);
  }

  private button(label: string, run: () => void, sub?: string, primary = false) {
    const b = el('button', primary ? 'primary' : undefined);
    b.type = 'button';
    b.append(el('span', undefined, label));
    if (sub) b.append(el('small', undefined, sub));
    b.onclick = run;
    return b;
  }

  /** 主菜单 */
  menu() {
    const { save } = this.o;
    const nav = el('nav', 'title-nav');
    const start = this.button('开始游戏', () => (save ? this.confirmNew() : this.o.onNew()), '从序章「禁军教头」开始（开场可选跳过操作教学）', !save);
    const load = this.button('读取存档', () => this.o.onLoad(), save ? [save.where, save.detail.split('\n')[0]].filter(Boolean).join('\n') : '还没有存档', !!save);
    load.disabled = !save;
    const jump = this.button('选　　关', () => this.stages(), '直接进入任意一关（按那一关的难度配等级和装备）');
    const clear = this.button('清空存档', () => this.confirmClear(), save ? '删掉主线存档和外传进度，之后选关按新存档配装' : '还没有存档');
    clear.disabled = !save;
    const lt = loadLevelTarget();
    const levels = this.button('等级调整', () => this.levels(), `己方 ${targetLabel(lt.player)} · 敌方 ${targetLabel(lt.enemy)}`);
    nav.append(start, load, jump);
    if (this.o.onAction) nav.append(this.button('江湖快打', this.o.onAction, '动作模式：你走一格、出一招，全场一起动一拍'));
    if (this.o.onFuweng) nav.append(this.button('水浒大富翁', this.o.onFuweng, '小游戏：好汉们掷骰子买州县、收过路银'));
    nav.append(levels, clear);
    this.frame('menu', nav);
    (save ? load : start).focus();
  }

  /** 已有存档时开新游戏先确认 */
  private confirmNew() {
    const box = el('div', 'title-confirm');
    box.append(el('p', undefined, '开始新游戏会覆盖现有的存档：'), el('p', 'title-save', `${this.o.save!.where}\n${this.o.save!.detail}`));
    const nav = el('nav', 'title-nav');
    const ok = this.button('覆盖存档，开始新游戏', () => this.o.onNew(), undefined, true);
    nav.append(ok, this.button('返回', () => this.menu()));
    box.append(nav);
    this.frame('confirm', box);
    ok.focus();
  }

  /** 等级调整：直接定己方（含友军）、敌方（含援军）的平均等级；进关时按默认平均等级算出差几级，整方每人加减，最低 1 级；装备药品照旧 */
  private levels() {
    const box = el('div', 'title-confirm title-levels');
    box.append(el('p', undefined, '设定平均等级：进关时看默认的平均等级差几级，这一方每个人都加减这么多（最低 1 级）；装备、药品照旧。'));
    const cur = loadLevelTarget();
    const row = (label: string, key: keyof LevelTarget) => {
      const r = el('div', 'title-level-row');
      const v = el('span', 'title-level-value', targetLabel(cur[key]));
      const set = (n: number | null) => {
        cur[key] = n === null ? null : Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, n));
        v.textContent = targetLabel(cur[key]);
        saveLevelTarget(cur);
      };
      const step = (d: number) => set(cur[key] === null ? LEVEL_START : cur[key]! + d);
      const ctl = el('div', 'title-level-ctl');
      const btn = (text: string, d: number) => {
        const b = this.button(text, () => step(d));
        b.setAttribute('aria-label', `${label}${d > 0 ? '加' : '减'}${Math.abs(d)}级`);
        return b;
      };
      ctl.append(btn('−5', -5), btn('−1', -1), v, btn('+1', 1), btn('+5', 5), this.button('默认', () => set(null)));
      r.append(el('div', 'title-level-label', label), ctl);
      return r;
    };
    box.append(row('己方（含友军）', 'player'), row('敌方（含援军）', 'enemy'));
    const nav = el('nav', 'title-nav');
    const back = this.button('返回', () => this.menu(), undefined, true);
    nav.append(back);
    box.append(nav);
    this.frame('levels', box);
    back.focus();
  }

  /** 清空存档前先确认 */
  private confirmClear() {
    const box = el('div', 'title-confirm');
    box.append(el('p', undefined, '清空后不能恢复，要删掉的存档：'), el('p', 'title-save', `${this.o.save!.where}\n${this.o.save!.detail}`), el('p', undefined, '外传的通关记录也一起清掉。'));
    const nav = el('nav', 'title-nav');
    const back = this.button('返回', () => this.menu());
    nav.append(this.button('清空存档', () => this.o.onClear(), undefined, true), back);
    box.append(nav);
    this.frame('confirm', box);
    back.focus();
  }

  /** 选关：按章分组 */
  private stages() {
    const box = el('div', 'title-stages');
    const top = el('div', 'title-stages-top');
    const back = this.button(this.o.onBack ? '‹ 返回游戏' : '‹ 返回', () => this.back());
    top.append(back, el('span', 'hint', `人物等级按所选关卡的难度配好，装备按等级配${this.o.save ? '；存档里已有的人沿用存档的装备和银子（主菜单可清空存档）' : ''}；外传另算进度，不动主线存档。`));
    const list = el('div', 'title-stage-list');
    let here: HTMLButtonElement | null = null;
    for (const ch of this.o.chapters) {
      const sec = el('section');
      sec.append(el('h3', undefined, ch.label));
      const grid = el('div', 'title-stage-grid');
      for (const it of ch.items) {
        const b = el('button', /^town:/.test(it.value) ? 'town' : /^剧情/.test(it.label) ? 'story' : undefined, it.label);
        b.type = 'button';
        if (it.title) b.title = it.title;
        if (it.stars) {
          b.prepend(el('span', 'stars', '★'.repeat(it.stars)));
          b.title = `${b.title ? b.title + ' · ' : ''}${it.stars > 1 ? '原版关卡，大改过' : '原版关卡，改过'}`;
        }
        if (it.value === this.o.current) {
          b.classList.add('current');
          b.setAttribute('aria-current', 'true');
          here = b;
        }
        b.onclick = () => this.o.onJump(it.value);
        grid.append(b);
      }
      sec.append(grid);
      list.append(sec);
    }
    box.append(top, list);
    this.frame('stages', box);
    // 停在当前这一项上（游戏里正在玩的 / 存档所在的）
    if (here) {
      here.scrollIntoView({ block: 'center' });
      here.focus({ preventScroll: true });
    } else back.focus();
  }
}
