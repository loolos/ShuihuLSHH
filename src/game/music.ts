// 背景音乐【新】：原版用光盘 CD 音轨（music.ini，本副本没有），重制版用负责人用 Suno 生成的配乐。
// 曲子放在仓库 gamedata/bgm/，由 index.json 说明：
//   { "tracks": { "town": "town.mp3", ... }, "stages": { "n04": "tense", ... } }
// 曲目（负责人 2026-11-12 提供 13 首，用途见 docs/game-design.md §11）：
//   town 城镇酒店/整备，shop 其他店铺，battle / battle2 常规战斗（前半 / 后半程），tense 首领战，army 官军围剿，
//   night 夜里、埋伏、计谋，story 剧情，sad 悲情，eerie 暗流，liangshan 上梁山 / 通关，victory 过关结算，defeat 失败；
//   之后又加 inn 酒店、rock 民乐摇滚（普通战斗轮放）、boss 首领战第二首、comic 诙谐剧情。
//   2026-11-14 第三批：title 标题画面，ending 片尾（通关先放一遍再接 liangshan），naval 水战，march 行军（普通战斗轮放），
//   escape 突围 / 断后，fire 火攻，rescue 救人，reeds 水乡剧情，brothers 结义剧情；外传专用 tiger / nightduel / jiangzhou；
//   插播短曲 ambush 伏兵登场、join 新人入伙、chapter 新一章 / 外传开场（sting()，不循环）；signal 发号（2026-11-25，三打乐和吹铁叫子，剧本 bgm 指令插播）；
//   通用短曲（2026-11-25，48–55，10–20 秒，先入库、之后按需接）：clear 凯旋号、fallen 兵败、treasure 得宝、reunion 相认、
//   grief 噩耗、twist 惊变、scheme 计成、warlord 大将登场。
//   关卡中途换曲：剧本指令 ["bgm", 歌单, {sting}]（指令 134，负责人 2026-11-25：只给关键剧情用）。
// 关卡没在 stages 里指定时：Act 剧情关 → story，其余 → battle、battle2 轮放。战斗关的 stages 值多是 2–3 首的歌单，
// 一首放完交叉淡化接下一首（负责人 2026-11-12 要求）。缺哪首就用 FALLBACK 里的替身。
// 播放（负责人 2026-11-12 要求）：
// - 循环接缝：Suno 的曲子结尾多有渐弱，不能直接 loop。两个播放器轮流放：快到结尾时另一个从头淡入，前一个淡出。
//   渐弱多长每首不一样（0–8 秒，很多首是满音量收住的），由 tools/bgm-tails.ts 量好写在 index.json 的 tails 里；
//   离结尾还剩这么多秒才接，交叉淡化不超过这段（负责人 2026-12-08 反映三打祝家庄两首一起放：以前一律提前 5 秒接、
//   淡 2.5 秒，结尾不渐弱的曲子就和下一首满音量叠着响好几秒）。
// - 换曲时旧曲 1 秒淡出、新曲淡入，不硬切。
// - 过关 / 失败音效播放期间把音乐压低（duck），播完再恢复。
// - 同一时间只响一首音乐（负责人 2026-11-26 反映有时两首一起放）：插播短曲期间背景音乐完全静音（以前只压到 20%，
//   而且按预估时长恢复，短曲还在缓冲时背景曲就回到原音量了），等短曲真的放完 / 出错再淡回来；
//   不在主放的播放器每一拍都强制淡出；关卡开场的曲子是异步查出来的，查到之前剧本已经换了曲就不再覆盖。
// - 音量跟顶栏「♪」档位（关 / 小 / 中 / 大）走，切档立即生效；「关」档同时静音音乐（负责人 2026-11-13 要求）。
//   「音乐开 / 关」按钮仍然单独控制要不要放音乐。
// - iPhone / iPad 的 Safari 不许网页改 <audio> 的 volume（写了也还是 1），所以那里把两个播放器接进 Web Audio，
//   用增益节点调音量；其他浏览器照旧直接设 volume（负责人 2026-11-14 反映音乐不跟档位变）。
import { REPO_GAMEDATA } from '../platform/gamefiles.ts';
import { musicVolume } from './volume.ts';

const STORE = 'shuihu.music';
/** index.json 没写 tails 时：离结尾还剩多少秒开始接下一遍 */
const LOOP_TAIL = 5;
/** 接缝至少提前这么多秒（定时器 50 毫秒一拍，页面忙时会晚一点） */
const MIN_SEAM = 0.3;
/** 循环接缝的交叉淡化时长上限（秒） */
const LOOP_XFADE = 2.5;
/** 换曲的淡出 / 淡入时长（秒） */
const SWITCH_FADE = 1;
/** 压低时的音量比例 */
const DUCK_LEVEL = 0.2;
const TICK = 50;
/** 某首还没有时的替身；victory / defeat 没有就接着放战斗曲 */
const FALLBACK: Record<string, string> = {
  shop: 'town',
  inn: 'town',
  rock: 'battle',
  boss: 'tense',
  comic: 'story',
  battle2: 'battle',
  army: 'battle',
  night: 'battle',
  sad: 'story',
  eerie: 'story',
  liangshan: 'town',
  title: 'liangshan',
  ending: 'liangshan',
  naval: 'battle',
  march: 'battle',
  tiger: 'tense',
  nightduel: 'night',
  jiangzhou: 'battle',
  rescue: 'boss',
  fire: 'tense',
  reeds: 'story',
  brothers: 'story',
  escape: 'army',
};
/** 插播短曲：放一遍不循环，期间把背景音乐压低；没有这首就不放（负责人 2026-11-14 提供） */
const STINGS = new Set([
  'ambush', 'join', 'chapter', 'signal',
  // 2026-11-25 通用短曲 48–55：先入库，剧本 bgm 指令的 sting 可直接用
  'clear', 'fallen', 'treasure', 'reunion', 'grief', 'twist', 'scheme', 'warlord',
]);
/** 两次插播至少隔多少毫秒（一回合里一次冒出好几个伏兵时只放一次） */
const STING_GAP = 4000;
/** 短曲最长按多少秒算（ended 事件丢了也不会让背景音乐一直静音） */
const STING_MAX = 40;
const KEEP = new Set(['victory', 'defeat']);

interface BgmIndex {
  tracks: Record<string, string>;
  /** 关卡 → 一首，或几首轮流放的歌单 */
  stages?: Record<string, string | string[]>;
  /** 文件 → 结尾渐弱的秒数（tools/bgm-tails.ts 量的） */
  tails?: Record<string, number>;
}
/** play() 的参数：一首、一个歌单（轮流放）或 null（停） */
export type Playlist = string | string[] | null;

/** 一个播放器：音量在 level 和 target 之间按 rate（每秒）线性变化，淡到 0 后暂停 */
/** 这个浏览器能不能直接改 <audio> 的音量（iOS 上 volume 只读，读回来总是 1） */
function volumeWritable(): boolean {
  try {
    const a = new Audio();
    a.volume = 0.5;
    return Math.abs(a.volume - 0.5) < 0.01;
  } catch {
    return false;
  }
}

/**
 * 音频会话类型（Safari 16.4+ 的 navigator.audioSession，别的浏览器没有就不管）【新】。
 * 背景音乐不出声时设成 'ambient'：音效和别的 App 的音乐混着放，不会把耳机里的音乐停掉（负责人 2026-11-29）；
 * 要放背景音乐时恢复 'auto'（跟以前一样，由系统决定）。
 */
export function syncAudioSession(musicAudible: boolean) {
  try {
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (s) s.type = musicAudible ? 'auto' : 'ambient';
  } catch {
    /* 不支持就算了 */
  }
}

class Deck {
  el = new Audio();
  level = 0;
  target = 0;
  rate = 1;
  /** 正在放的歌单（曲目名用逗号连起来） */
  key: string | null = null;
  /** 正在放的文件 */
  file = '';
  /** 接进 Web Audio 后的增益节点：有它就用它调音量，el.volume 保持 1 */
  gain: GainNode | null = null;
  constructor(viaWebAudio: boolean) {
    this.el.preload = 'auto';
    // 要接进 Web Audio，跨域的曲子必须按 CORS 取（raw.githubusercontent.com 允许），否则只会输出静音
    if (viaWebAudio) this.el.crossOrigin = 'anonymous';
  }
  setVolume(v: number) {
    if (this.gain) this.gain.gain.value = v;
    else this.el.volume = v;
  }
  fadeTo(target: number, secs: number) {
    this.target = target;
    this.rate = Math.abs(target - this.level) / Math.max(secs, 0.01);
  }
  step(dt: number) {
    if (this.level < this.target) this.level = Math.min(this.target, this.level + this.rate * dt);
    else if (this.level > this.target) this.level = Math.max(this.target, this.level - this.rate * dt);
    if (this.level === 0 && this.target === 0 && !this.el.paused) this.el.pause();
  }
}

class MusicPlayer {
  /** 用 Web Audio 增益节点调音量（volume 改不了的浏览器，见文件头） */
  // 开发模式下 ?musicwebaudio 强制走这条路，方便在桌面浏览器里测试
  readonly viaWebAudio = !volumeWritable() || (import.meta.env.DEV && new URLSearchParams(location.search).has('musicwebaudio'));
  private decks = [new Deck(this.viaWebAudio), new Deck(this.viaWebAudio)];
  private ctx: AudioContext | null = null;
  /** 插播短曲的播放器 */
  private stingEl = new Audio();
  private stingGain: GainNode | null = null;
  private stingAt = -1e9;
  /** 正在插播短曲（背景音乐静音）；到这个时间还没收到结束事件也当作放完 */
  private stingUntil = 0;
  /** play() 调用次数：异步查曲目的调用据此判断期间有没有别处换过曲 */
  private seq = 0;
  /** 当前（或即将）主放的播放器 */
  private active = 0;
  private index: Promise<BgmIndex | null> | null = null;
  private tails: Record<string, number> = {};
  private current: Playlist = null;
  private currentKey: string | null = null;
  /** 正在轮放的文件和当前是第几首 */
  private files: string[] = [];
  private pos = 0;
  private duck = 1;
  private duckUntil = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  /** 浏览器不让自动播放，在等第一次用户操作 */
  private blocked = false;
  /** 最近一次用户操作补放成功的时间：同一次点击落在音乐按钮上时不再当作「关」 */
  resumedAt = -1e9;
  on: boolean;
  /** 音量档位 0–3（由音效系统 sound.setLevel 同步过来） */
  level = 2;
  onChange: () => void = () => {};
  /** 仓库里有没有配乐（index.json 读到之前为 null） */
  available: boolean | null = null;

  constructor() {
    if (this.viaWebAudio) this.stingEl.crossOrigin = 'anonymous';
    let v = true;
    try {
      v = localStorage.getItem(STORE) !== '0';
    } catch {
      /* 隐私模式：默认开 */
    }
    this.on = v;
    syncAudioSession(this.audible);
    for (const d of this.decks) {
      // 后台标签页里定时器会被放慢，接不上下一遍时至少在结束时马上接
      d.el.addEventListener('ended', () => {
        if (this.decks[this.active] === d) this.loopNow(MIN_SEAM);
      });
    }
  }

  private base() {
    return import.meta.env.DEV ? '/gamedata/bgm/' : REPO_GAMEDATA + 'bgm/';
  }
  loadIndex(): Promise<BgmIndex | null> {
    this.index ??= fetch(this.base() + 'index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && typeof j === 'object' && j.tracks ? (j as BgmIndex) : null))
      .catch(() => null)
      .then((j) => {
        this.available = !!j && Object.keys(j.tracks).length > 0;
        this.tails = j?.tails ?? {};
        this.onChange();
        return j;
      });
    return this.index;
  }

  /** 这一关该放哪首（战斗关一般是 2–3 首轮流放的歌单，负责人 2026-11-12 要求） */
  async stageTrack(mapName: string): Promise<string | string[]> {
    const idx = await this.loadIndex();
    const named = idx?.stages?.[mapName] ?? idx?.stages?.[mapName.toLowerCase()];
    if (named) return named;
    if (/^act/i.test(mapName)) return ['story', 'brothers'];
    return ['battle', 'rock', 'battle2'];
  }
  /** 歌单 → 实际文件（缺的用替身，重复的去掉） */
  private resolve(list: string[], idx: BgmIndex | null): string[] {
    const out: string[] = [];
    for (const t of list) {
      const f = idx?.tracks[t] ?? (FALLBACK[t] ? idx?.tracks[FALLBACK[t]] : undefined);
      if (f && !out.includes(f)) out.push(f);
    }
    return out;
  }
  private url(file: string) {
    return new URL(this.base() + file, location.href).href;
  }

  private start(d: Deck, from = 0) {
    try {
      d.el.currentTime = from;
    } catch {
      /* 元数据还没到：从头放 */
    }
    d.el.play().then(
      () => {
        if (this.blocked) {
          this.blocked = false;
          this.onChange();
        }
      },
      (e: unknown) => {
        // 还没有用户操作，浏览器不让播：等第一次点击时再试。
        // 换曲 / 淡出时 pause() 或换 src 打断的播放会以 AbortError 失败，那不是被拦
        if ((e as { name?: string } | null)?.name === 'AbortError') return;
        this.blocked = true;
        this.onChange();
      },
    );
    this.ensureTimer();
  }
  private ensureTimer() {
    if (this.timer) return;
    this.last = performance.now();
    this.timer = setInterval(() => this.tick(), TICK);
  }
  private tick() {
    const now = performance.now();
    const dt = Math.min(1, (now - this.last) / 1000);
    this.last = now;
    // 压低：到时间后 0.6 秒回到原音量；插播短曲期间完全静音
    if (this.stingUntil && (now >= this.stingUntil || this.stingEl.paused || this.stingEl.ended)) this.stingUntil = 0;
    const want = this.stingUntil ? 0 : now < this.duckUntil ? DUCK_LEVEL : 1;
    if (this.duck > want) this.duck = Math.max(want, this.duck - dt / 0.25);
    else if (this.duck < want) this.duck = Math.min(want, this.duck + dt / 0.6);
    const a = this.decks[this.active];
    // 只有主放的播放器可以有声：另一个不论因为什么还开着，都淡出
    const other = this.decks[1 - this.active];
    if (other.target > 0) other.fadeTo(0, SWITCH_FADE);
    // 循环接缝：快到结尾（渐弱开始）时另一个播放器从头接上
    const seam = this.seam(a.file);
    if (a.target > 0 && !a.el.paused && a.el.duration > seam * 3 && a.el.currentTime >= a.el.duration - seam) this.loopNow(Math.min(LOOP_XFADE, seam));
    for (const d of this.decks) {
      d.step(dt);
      d.setVolume(musicVolume(this.level, this.duck, d.level));
    }
    if (this.decks.every((d) => d.el.paused) && this.duck === 1 && !this.stingUntil) {
      clearInterval(this.timer!);
      this.timer = null;
    }
  }
  /** 离结尾还剩多少秒开始接下一首：这首结尾渐弱的长度 */
  private seam(file: string) {
    const t = this.tails[file];
    return typeof t === 'number' && t >= 0 ? Math.max(MIN_SEAM, t) : LOOP_TAIL;
  }
  /** 接歌单里的下一首（只有一首就从头再来），和尾部交叉淡化 */
  private loopNow(xfade: number) {
    const old = this.decks[this.active];
    const next = this.decks[1 - this.active];
    if (!old.key || !this.files.length) return;
    this.pos = (this.pos + 1) % this.files.length;
    const url = this.url(this.files[this.pos]);
    if (next.el.src !== url) next.el.src = url;
    next.file = this.files[this.pos];
    next.key = old.key;
    next.level = 0;
    next.fadeTo(1, xfade);
    old.fadeTo(0, xfade);
    this.active = 1 - this.active;
    this.start(next);
  }

  /** 循环播放某首或轮放一个歌单（同一个正在放就不重来）；null = 停 */
  async play(want: Playlist): Promise<void> {
    this.seq++;
    const list = want == null ? null : Array.isArray(want) ? want : [want];
    const key = list?.join(',') ?? null;
    this.current = want;
    this.currentKey = key;
    const idx = await this.loadIndex();
    if (this.currentKey !== key) return; // 等索引期间又换了曲
    const files = list ? this.resolve(list, idx) : [];
    // 胜利 / 失败曲还没有：接着放战斗曲
    if (list && !files.length && list.every((t) => KEEP.has(t))) return;
    const a = this.decks[this.active];
    if (!files.length || !this.audible) {
      for (const d of this.decks) d.fadeTo(0, SWITCH_FADE);
      this.ensureTimer();
      return;
    }
    if (a.key === key && a.target > 0 && (!a.el.paused || this.blocked)) return;
    if (a.key === key && a.el.src) {
      // 同一个刚淡出或正在淡出（比如关了又开）：接着原来的位置放
      a.fadeTo(1, SWITCH_FADE);
      if (a.el.paused) this.start(a, a.el.currentTime);
      return;
    }
    // 换曲：旧的淡出，另一个播放器放新歌单的第一首淡入
    this.files = files;
    this.pos = 0;
    const url = this.url(files[0]);
    a.fadeTo(0, SWITCH_FADE);
    this.active = 1 - this.active;
    const d = this.decks[this.active];
    d.key = key;
    d.file = files[0];
    if (d.el.src !== url) d.el.src = url;
    d.level = 0;
    d.fadeTo(1, a.level > 0 ? SWITCH_FADE : 0.5);
    this.start(d);
  }
  /** 放某一关的默认曲子（要先异步查 index.json）：查到之前别处已经换过曲（比如剧本开场就换），就不再覆盖 */
  async playStage(mapName: string): Promise<void> {
    const seq = this.seq;
    const t = await this.stageTrack(mapName);
    if (this.seq === seq) await this.play(t);
  }
  /** 开着且不在「关」档 */
  get audible() {
    return this.on && this.level > 0;
  }
  /** 换音量档：正在放的曲子马上变音量；切到「关」淡出暂停，从「关」切回来接着放 */
  setLevel(level: number) {
    const was = this.audible;
    this.level = level;
    if (this.audible && !was) void this.play(this.current);
    else if (!this.audible && was) for (const d of this.decks) d.fadeTo(0, 0.3), this.ensureTimer();
    else if (this.timer) this.tick();
    if (was !== this.audible) {
      syncAudioSession(this.audible);
      this.onChange();
    }
  }
  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem(STORE, this.on ? '1' : '0');
    } catch {
      /* 忽略 */
    }
    syncAudioSession(this.audible);
    if (this.audible) void this.play(this.current);
    else for (const d of this.decks) d.fadeTo(0, 0.3), this.ensureTimer();
    this.onChange();
  }
  /** 音效系统建好 AudioContext 后交过来（第一次用户操作时）：需要的话把播放器接进去 */
  attach(ctx: AudioContext) {
    if (!this.viaWebAudio || this.ctx) return;
    this.ctx = ctx;
    for (const d of this.decks) {
      try {
        const src = ctx.createMediaElementSource(d.el);
        const g = ctx.createGain();
        src.connect(g).connect(ctx.destination);
        d.gain = g;
        d.el.volume = 1;
        d.setVolume(musicVolume(this.level, this.duck, d.level));
      } catch {
        /* 接不上就保持原样（音量跟不了档位，但还能放） */
      }
    }
    try {
      const g = ctx.createGain();
      ctx.createMediaElementSource(this.stingEl).connect(g).connect(ctx.destination);
      this.stingGain = g;
    } catch {
      /* 同上 */
    }
  }
  /** 插播一首短曲（伏兵、入伙、开章）：放一遍，期间背景音乐压低；没开音乐、在等第一次点击或刚插播过就不放 */
  async sting(name: string): Promise<void> {
    if (!STINGS.has(name) || !this.audible || this.blocked) return;
    const now = performance.now();
    if (now - this.stingAt < STING_GAP) return;
    this.stingAt = now;
    const file = (await this.loadIndex())?.tracks[name];
    if (!file) return;
    const el = this.stingEl;
    const v = musicVolume(this.level, 1, 1);
    if (this.stingGain) {
      this.stingGain.gain.value = v;
      el.volume = 1;
    } else el.volume = v;
    // 背景音乐先静音，短曲真的放完（paused / ended，出错也会停）才淡回来，见 tick()
    const until = now + STING_MAX * 1000;
    this.stingUntil = until;
    this.ensureTimer();
    el.src = this.url(file);
    el.play().catch(() => {
      // 放不出来：别让背景音乐一直静音（被下一首短曲顶掉的不算）
      if (this.stingUntil === until) this.stingUntil = 0;
    });
  }
  /** 第一次用户操作时补放（浏览器的自动播放限制） */
  resume() {
    if (!this.audible || !this.blocked) return;
    const a = this.decks[this.active];
    if (!a.key || !a.el.src) return;
    this.resumedAt = performance.now();
    this.blocked = false;
    this.start(a, a.el.currentTime);
  }
  /** 压低音乐 secs 秒（过关 / 失败音效） */
  duckFor(secs: number) {
    this.duckUntil = Math.max(this.duckUntil, performance.now() + secs * 1000);
    this.ensureTimer();
  }
}

export const music = new MusicPlayer();
// 开发模式下给 Playwright 测试脚本用
if (import.meta.env.DEV) (window as unknown as { __music: MusicPlayer }).__music = music;

export function installMusic(button: HTMLButtonElement) {
  const label = () => {
    const none = music.available === false;
    button.textContent = music.on && !none ? '音乐开' : '音乐关';
    button.disabled = none;
    const muted = music.on && music.level === 0 ? '，音量在「♪关」档，暂时静音' : '';
    button.title = none ? '还没有配乐' : `背景音乐：${music.on ? '开' : '关'}${muted}（点击切换；音量跟「♪」档位走）`;
    button.setAttribute('aria-label', button.title);
  };
  music.onChange = label;
  label();
  void music.loadIndex();
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    // 浏览器拦着自动播放时，按钮显示「开」但没声音：这一下点击已经让音乐响起来了，不要再把它关掉
    if (performance.now() - music.resumedAt < 1500) return;
    music.toggle();
  });
  const resume = () => music.resume();
  window.addEventListener('pointerdown', resume, true);
  window.addEventListener('keydown', resume, true);
}
