// 水浒大富翁界面（§15.42）：消息系统（负责人 2026-12-09、12-10）。三处显示都从这里来：
// - 大消息栏（「轮到谁」下面）：真人自己回合里做的一切带来的结果，放全文，每条至少停 1 秒；
// - 好汉栏：每位好汉自己行动和被别人牵连的结果，放短句；被牵连的按家排队、每条停 1 秒，不挡电脑行动；
// - 日志区：抽卡和流水记录全文。
// 规则吐出来的每一步（Beat）交给 Messages.take 分拣；界面只管读 result / rows / log 画出来。
import type { Beat } from '../../rules/fuweng/index.ts';
import { bigMoney, PACE, sleep } from './common.ts';

/** 被动消息最长几个字（负责人 2026-12-10：收起来的好汉栏也放得下） */
export const NEWS_SHORT = 18;

/** 别人牵连到 name 这一家的消息，改写成短句：「武松交来过路银 120 两」「绿林 +1」「被时迁偷了 50 两」 */
export function shortNews(text: string, name: string): string {
  const t = text.replace(/[。！]$/, '');
  let m: RegExpMatchArray | null;
  if ((m = t.match(new RegExp(`^(.+?)在${name}的.+?交过路银 (\\d+) 两`)))) return `${m[1]}交来过路银 ${m[2]} 两`;
  if ((m = t.match(new RegExp(`^${name}和(.+?)的关系 ([+-]\\d+)（现在 [^）]+）(，通缉(★+))?`)))) return `${m[1]} ${m[2]}${m[4] ? `，通缉${m[4]}` : ''}`;
  if ((m = t.match(new RegExp(`^(.+?)付给${name} (\\d+) 两`)))) return `${m[1]}付来 ${m[2]} 两`;
  if ((m = t.match(new RegExp(`^${name}付给(.+?) (\\d+) 两`)))) return `付给${m[1]} ${m[2]} 两`;
  if ((m = t.match(new RegExp(`^(.+?)记下了${name}的仇`)))) return `被${m[1]}记了仇`;
  if ((m = t.match(new RegExp(`从${name}那里偷来 (\\d+) 两`)))) return `被偷了 ${m[1]} 两`;
  if ((m = t.match(new RegExp(`^(.+?)飞檐走壁，没交${name} (\\d+) 两过路银`)))) return `${m[1]}溜了，没交 ${m[2]} 两`;
  if ((m = t.match(new RegExp(`^${name}记下了(.+?)的仇`)))) return `记下了${m[1]}的仇`;
  if ((m = t.match(/每张分得 \d+ 两，共 (\d+) 两/))) return `盐引分红 ${m[1]} 两`;
  if ((m = t.match(/交方田税 (\d+) 两/))) return `交方田税 ${m[1]} 两`;
  if ((m = t.match(/失陷官物，和误期一样罚银 (\d+) 两/))) return `纲被劫，罚 ${m[1]} 两`;
  if ((m = t.match(new RegExp(`^${name}还在牢城营里，(.+?)没人张罗`)))) return `坐牢，${m[1]}过路银减半`;
  if ((m = t.match(new RegExp(`^(.+?)请商帮作保，花 (\\d+) 两把${name}的(.+?)盘了下来`)))) return `${m[3]}被${m[1]}强买（${m[2]} 两）`;
  if ((m = t.match(/劫富济贫：从(.+?)手里取走 (\d+) 两，(.+)$/))) {
    if (m[1] === name) return `被劫富济贫 ${m[2]} 两`;
    const got = m[3].match(new RegExp(`${name}得 (\\d+) 两`));
    if (got) return `劫富济贫分得 ${got[1]} 两`;
  }
  if ((m = t.match(new RegExp(`^(.+?)连喝 \\d+ 碗，付酒钱 (\\d+) 两给${name}`)))) return `${m[1]}付来酒钱 ${m[2]} 两`;
  if ((m = t.match(new RegExp(`^${name}的(.+?)要(.+?)纳投名状`)))) return `${m[2]}在${m[1]}纳投名状`;
  if ((m = t.match(new RegExp(`^${name}的十字坡酒店里，孙二娘在酒里下了蒙汗药，(.+?)歇一回合`)))) return `${m[1]}在十字坡被麻翻`;
  if ((m = t.match(new RegExp(`^(.+?)在${name}的浔阳楼上喝多了`)))) return `${m[1]}在浔阳楼题歪诗`;
  // 其余：去掉自己的名字、括号里的说明，太长截短
  let s = t.replace(new RegExp(`^${name}[：:]?`), '').replace(/（[^）]*）/g, '');
  if (s.length > NEWS_SHORT) s = `${s.slice(0, NEWS_SHORT - 1)}…`;
  return s;
}

/** 别人牵连到某家的消息最多排几条（电脑走得快时只留最近的） */
export const NEWS_BACKLOG = 4;

export interface LogLine {
  text: string;
  /** 谁的事：日志左边框用他的颜色 */
  who?: number;
  /** 大笔银子：日志里加亮 */
  big?: boolean;
}

/** take 要知道的局面：各家（名字、真人、出局）、轮到谁、多少两算大笔 */
export interface NewsScene {
  players: readonly { name: string; human: boolean; out?: boolean }[];
  turn: number;
  bigAt: number;
}

const cardDeck = (deck: string) => (deck === 'jinnang' ? '锦囊' : '江湖传闻');

/** 消息系统：大消息栏、好汉栏、日志区的内容和各自的停留时间 */
export class Messages {
  /** 大消息栏：真人自己回合主动行动的结果（交过路银、劫纲、拿人、盖楼、二选一、赌钱……） */
  result = '';
  /** 好汉栏：各家这一回合（或上一回合）最后碰上的事，短句 */
  rows: string[] = [];
  /** 日志区 */
  log: LogLine[] = [];

  /** 大消息栏现在归哪位真人（几个真人轮流时是最近一个掷骰的真人；没有真人 = -1） */
  private me = -1;
  /** 上一个掷骰的：换人时清掉新掷骰那家上一回合的消息 */
  private owner = -1;
  /** 这一回合碰上的奇遇、抽的卡：后面流水记录的结果接在标题后面，不让「关系 +1」盖掉标题 */
  private title = new Map<number, string>();
  /** 被牵连的消息按家排队 */
  private queue = new Map<number, string[]>();
  private timer = new Map<number, ReturnType<typeof setTimeout>>();
  /** 各家那一栏、大消息栏上次换的时刻 */
  private rowAt: number[] = [];
  private resultAt = 0;
  /** 上一步是谁的回合：换了人就把上一回合留下的卡、奇遇标题清掉 */
  private lastTurn = -1;
  /** 换局、关掉时加一：排着的计时、正在等的 hold 都作废 */
  private gen = 0;

  /** changed：内容变了要重画；ms：每条至少停多久 */
  constructor(
    private readonly changed: () => void,
    readonly ms = PACE.human.result,
  ) {}

  /** 新开（或读档接着）一局 */
  reset(players: NewsScene['players'], firstLine: string) {
    this.stop();
    this.me = players.findIndex((p) => p.human);
    this.result = '';
    this.rows = players.map(() => '');
    this.rowAt = players.map(() => 0);
    this.resultAt = 0;
    this.owner = -1;
    this.lastTurn = -1;
    this.title.clear();
    this.log = [{ text: firstLine }];
  }

  /** 关掉：排着的不再放 */
  stop() {
    this.gen++;
    for (const t of this.timer.values()) clearTimeout(t);
    this.timer.clear();
    this.queue.clear();
  }

  /** 日志只留最近 keep 条 */
  trimLog(keep: number) {
    if (this.log.length > keep) this.log.splice(0, this.log.length - keep);
  }

  /**
   * 规则吐出来的一步：分到大消息栏、好汉栏、日志区。
   * 大消息栏的上一条还没停够 1 秒就先等着；返回 false = 等的时候这局关了。
   */
  async take(b: Beat, sc: NewsScene): Promise<boolean> {
    const { players, turn } = sc;
    // 轮到谁第一次掷骰：清掉他上一回合的
    if (b.t === 'dice' && b.who !== this.owner) {
      // 轮到真人了：先把上一位真人的大消息栏放够，再把别人那里牵连到这位的消息放完；电脑轮到了就不再放它排着的旧消息
      if (players[b.who].human) {
        if (!(await this.hold())) return false;
        this.me = b.who;
        if (!(await this.hold())) return false;
      } else this.drop(b.who);
      this.owner = b.who;
      this.rows[b.who] = '';
      if (players[b.who].human) this.result = '';
      this.title.delete(b.who);
    }
    // 换了回合：上一回合碰上的卡、奇遇标题不再往后面的结果前面接（负责人 2026-12-10：出狱那句前面挂着上回合的「官差拿人」）
    if (turn !== this.lastTurn) {
      this.title.clear();
      this.lastTurn = turn;
    }
    const name = players[turn].name, mine = players[turn].human;
    // 这一条是行动的人自己的：said = 好汉栏，full = 大消息栏（没有就同 said）
    let said: string | null = null, full: string | null = null;
    // 比武的结果（劫纲、劫寨、拿人、寻仇……）记在赢家名下；输的是行动的人也算他自己的（负责人 2026-12-10：失手赔汤药钱也要显示）
    const fought = b.t === 'event' && /掷 \d/.test(b.text) && b.text.includes(name);
    // 节令、新玩法是大家的事，不算行动的人自己的（下面消息框里照样有那张节令卡）
    const fest = b.t === 'event' && /^\S+年 \S+月 · /.test(b.title);
    if ((b.t === 'card' || b.t === 'event') && (b.who === turn || fought) && !fest) {
      said = b.t === 'card' ? `${cardDeck(b.deck)}：${b.card.title}` : b.title;
      // 比武的把比分后面的结果也带上
      if (fought) full = `${b.title}：${b.text.slice(b.text.indexOf('。') + 1)}`;
      this.title.set(turn, said);
    } else if (b.t === 'log' && !b.text.startsWith('【') && (b.who === turn || (mine && b.text.includes(name)))) {
      // 自己回合里做的一切带来的结果都算（负责人 2026-12-10：买盐引、拿人、劫纲、借债、交过路银、请客加声望……）
      const big = this.title.get(turn);
      if (big === undefined) said = b.text;
      // 自己碰上的奇遇、抽的卡，后面的结果（赌输赢、得失多少）接在标题后面（负责人 2026-12-09：西门庆开赌看不到结果）
      else if (mine) said = `${big}：${b.text.replace(`${name}：`, '')}`;
    }
    // 牵连到别家的（交给他过路银、偷了他、劫了他的纲、他的关系变了……）：记到他那一栏排队
    if ((b.t === 'log' && !b.text.startsWith('【')) || b.t === 'event') {
      const text = b.t === 'log' ? b.text : `${b.title}：${b.text}`;
      players.forEach((q, k) => {
        if (k === turn || q.out) return;
        if (b.who === k || text.includes(q.name)) this.push(k, b.t === 'log' ? shortNews(b.text, q.name) : b.title);
      });
    }
    if (said !== null) {
      if (mine && this.result !== (full ?? said)) {
        if (!(await this.hold())) return false;
        this.resultAt = performance.now();
        this.result = full ?? said;
      }
      const big = this.title.get(turn), short = b.t === 'log' ? shortNews(b.text, name) : said;
      this.rows[turn] = b.t === 'log' && big !== undefined && mine ? `${big}：${short}` : short;
      this.rowAt[turn] = performance.now();
    }
    if (b.t === 'card') this.log.push({ text: `【${cardDeck(b.deck)}·${b.card.title}】${b.card.text}`, who: b.who });
    else if (b.t === 'log') this.log.push({ text: b.text, who: b.who, big: bigMoney(b.text, sc.bigAt) });
    return true;
  }

  /** 自己那一栏（大消息栏）刚换的消息停够 1 秒、排着的也放完再往下走；返回 false = 这局关了 */
  async hold(): Promise<boolean> {
    const gen = this.gen;
    for (;;) {
      if (gen !== this.gen) return false;
      const left = this.ms - (performance.now() - this.resultAt);
      if (left <= 0 && !this.queue.get(this.me)?.length) return true;
      this.changed();
      await sleep(Math.max(left, 50));
    }
  }

  /** 某家那一栏排一条：上一条停够就换上，不够就排队（不挡行动）；排太多只留最近的几条 */
  private push(who: number, text: string) {
    const q = this.queue.get(who) ?? [];
    if ((q.length ? q[q.length - 1] : this.rows[who]) === text) return;
    q.push(text);
    if (q.length > NEWS_BACKLOG) q.splice(0, q.length - NEWS_BACKLOG);
    this.queue.set(who, q);
    this.pump(who);
  }

  /** 电脑轮到了：它排着的旧消息不放了 */
  private drop(who: number) {
    clearTimeout(this.timer.get(who));
    this.timer.delete(who);
    this.queue.delete(who);
  }

  private pump(who: number) {
    if (this.timer.has(who) || !this.queue.get(who)?.length) return;
    const at = who === this.me ? Math.max(this.resultAt, this.rowAt[who] ?? 0) : (this.rowAt[who] ?? 0);
    const left = this.ms - (performance.now() - at);
    const gen = this.gen;
    this.timer.set(who, setTimeout(() => {
      this.timer.delete(who);
      if (gen !== this.gen) return;
      const text = this.queue.get(who)?.shift();
      if (text === undefined) return;
      this.rows[who] = text;
      this.rowAt[who] = performance.now();
      if (who === this.me) this.resultAt = this.rowAt[who];
      this.changed();
      this.pump(who);
    }, Math.max(0, left)));
  }
}
