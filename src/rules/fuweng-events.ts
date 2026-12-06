// 水浒大富翁的地点事件【新：负责人 2026-12-03】：停在某个地方时有机会碰上原著里的事。
// 三种：好汉专属的奇遇（只有选了那位好汉才会碰上）、要你做选择的事（影响和官府、绿林、商帮的关系）、谁都可能碰上的随机事。
// 规则在 src/rules/fuweng.ts 的 arrive()，设计见 docs/design/15.42.md。
import type { HeroId } from './fuweng.ts';

/** 三方势力：官府（负数 = 通缉星级）、绿林（各山头）、商帮（负责人 2026-12-05 换掉了柴家庄：买地、盐引、年租） */
export type Faction = 'gov' | 'lulin' | 'shang';
export const FACTION_NAMES: Record<Faction, string> = { gov: '官府', lulin: '绿林', shang: '商帮' };
/** 关系上下限（负责人 2026-12-05：±3 改成 ±5）；到 ±REP_TOP 有额外效果 */
export const REP_MIN = -5, REP_MAX = 5, REP_TOP = 4;

export type Fx =
  | { t: 'gain'; n: number }
  | { t: 'pay'; n: number }
  /** 付给这块地的主人（没主就堆到黄泥冈） */
  | { t: 'payOwner'; n: number }
  | { t: 'to'; tile: number }
  | { t: 'goto'; name: string }
  | { t: 'back'; n: number }
  | { t: 'jail' }
  | { t: 'pardon' }
  | { t: 'payEach'; n: number }
  | { t: 'collectEach'; n: number }
  | { t: 'repair'; n: number }
  | { t: 'skip' }
  | { t: 'steal'; n: number }
  | { t: 'nearestCamp' }
  | { t: 'rep'; f: Faction; n: number }
  /** 劫走黄泥冈的生辰纲 */
  | { t: 'pot' }
  /** 这块地（name，默认脚下这块）没主就白占了，有主就改得 n 两 */
  | { t: 'claim'; n: number; name?: string }
  /** 盐引行价涨跌 n 两 */
  | { t: 'saltPrice'; n: number }
  /** 朝廷改盐法：各家的盐引作废一半 */
  | { t: 'saltCut' }
  /** 得 n 张盐引（不超过上限） */
  | { t: 'yin'; n: number }
  /** 赌一把：押 n 两本钱，掷一颗骰子，掷 d 点拿回 (d - 1) × step 两（1 点输光） */
  | { t: 'gamble'; n: number; step: number }
  /** 劫富济贫：身家第一那家的现银取一成，平分给身家最低的两家 */
  | { t: 'robin' }
  /** 贩私盐：盐引行价跌，其他人可以举报 */
  | { t: 'smuggle' };

export interface EventOption {
  label: string;
  fx: Fx[];
}

export interface PlaceEvent {
  /** 地名（可以几处） */
  at: string[];
  /** 只有这位好汉会碰上 */
  hero?: HeroId;
  /** 别的好汉才会碰上（柴进不会去「投奔柴进」） */
  notHero?: HeroId;
  /** 停下时碰上的机会 */
  p: number;
  /**
   * 条件：unowned = 这块地没主；others = 这块地不是自己的；pot = 黄泥冈有生辰纲；wanted = 被官府通缉；
   * notFriend = 和绿林关系不到 +1；govLow = 和官府关系不到 +2
   */
  when?: ('unowned' | 'others' | 'pot' | 'wanted' | 'notFriend' | 'govLow')[];
  /** 从第几轮起才会碰上 / 到第几轮为止（负责人 2026-12-06：用好汉的特殊事件调长短局的强弱） */
  from?: number;
  until?: number;
  title: string;
  text: string;
  /** 随机事：直接生效 */
  fx?: Fx[];
  /** 选择事：几个选项 */
  options?: EventOption[];
}

const rep = (f: Faction, n: number): Fx => ({ t: 'rep', f, n });
const CAMPS = ['少华山', '二龙山', '桃花山'];

export const EVENTS: PlaceEvent[] = [
  // ------------------------------------------------ 好汉专属的奇遇
  { at: ['景阳冈'], hero: 'wusong', p: 0.7, title: '景阳冈打虎', text: '三碗不过冈，武松赤手空拳打死吊睛白额大虫，阳谷县赏银 300 两，知县抬举他做了都头。', fx: [{ t: 'gain', n: 300 }, rep('gov', 1)] },
  { at: ['孟州'], hero: 'wusong', p: 0.6, title: '醉打蒋门神', text: '武松一路喝过去，醉打蒋门神，替施恩夺回快活林。快活林没主就归你，有主就得谢银 150 两。', fx: [{ t: 'claim', n: 150, name: '快活林' }, rep('lulin', 1)] },
  {
    at: ['阳谷县'], hero: 'wusong', p: 0.6, title: '斗杀西门庆', text: '兄长武大郎死得不明不白，西门庆就在狮子楼上吃酒。',
    options: [
      { label: '狮子楼上斗杀西门庆（官府 -2，绿林 +1，抄得 150 两）', fx: [rep('gov', -2), rep('lulin', 1), { t: 'gain', n: 150 }] },
      { label: '写状子告官（官府 +1）', fx: [rep('gov', 1)] },
    ],
  },
  // 负责人 2026-12-06：林冲短局偏弱（30 轮 22%），加头三年的奇遇（排在风雪山神庙、白虎节堂前头）
  { at: ['沧州'], hero: 'linchong', p: 0.3, until: 36, title: '棍打洪教头', text: '林冲在柴进庄上一棒扫翻了洪教头，柴大官人大喜，送他二十五两一锭大银，众庄客也凑了盘缠，得 150 两。', fx: [{ t: 'gain', n: 150 }] },
  { at: ['东京'], hero: 'linchong', p: 0.3, until: 36, title: '八十万禁军教头', text: '林冲在东京教场操练禁军，殿帅府按月发下俸禄和赏钱，得 120 两。', fx: [{ t: 'gain', n: 120 }] },
  { at: ['石碣村', '东溪村'], hero: 'linchong', p: 0.3, until: 36, title: '火并王伦', text: '晁盖一伙来投梁山，王伦嫉贤妒能，林冲在水亭上一刀杀了他，众头领推他坐了交椅，分得 150 两。绿林 +1。', fx: [{ t: 'gain', n: 150 }, rep('lulin', 1)] },
  { at: ['沧州'], hero: 'linchong', p: 0.6, title: '风雪山神庙', text: '草料场火起，林冲在山神庙杀了陆谦，连夜投奔梁山。官府 -1，前往梁山泊。', fx: [rep('gov', -1), { t: 'goto', name: '梁山泊' }] },
  { at: ['东京'], hero: 'linchong', p: 0.5, title: '误入白虎节堂', text: '高太尉设计赚林冲带刀进了白虎节堂，拿下刺配。官府 -1，押入牢城营。', fx: [rep('gov', -1), { t: 'jail' }] },
  { at: ['浔阳楼'], hero: 'songjiang', p: 0.5, title: '浔阳楼题反诗', text: '宋江酒后在粉壁上题了反诗，被黄文炳告发。官府 -1，押入牢城营。', fx: [rep('gov', -1), { t: 'jail' }] },
  { at: ['江州'], hero: 'songjiang', p: 0.6, title: '梁山好汉劫法场', text: '众好汉大闹江州劫了法场，众人感念及时雨的义气。绿林 +2，得 100 两。', fx: [rep('lulin', 2), { t: 'gain', n: 100 }] },
  // 宋江长局偏弱（负责人 2026-12-06 要用特殊事件调）：第四年起及时雨的名声传遍江湖
  { at: ['清风寨', '青州', '江州', '无为军'], hero: 'songjiang', p: 0.5, from: 37, title: '四方好汉来投', text: '及时雨的名声传遍江湖，各路好汉带着银两人马来投奔，得 200 两。绿林 +1。', fx: [{ t: 'gain', n: 200 }, rep('lulin', 1)] },
  { at: ['清风寨'], hero: 'songjiang', p: 0.5, title: '元宵看灯被擒', text: '宋江看灯被刘高认出拿下，花荣带人抢了回来。歇一回合，绿林 +1。', fx: [{ t: 'skip' }, rep('lulin', 1)] },
  { at: ['黄泥冈'], hero: 'wuyong', p: 0.7, when: ['pot'], title: '智取生辰纲', text: '吴用扮作贩枣客人，酒里下了蒙汗药，生辰纲手到擒来，另得 100 两。', fx: [{ t: 'pot' }, { t: 'gain', n: 100 }, rep('gov', -1), rep('lulin', 1)] },
  // 负责人 2026-12-06：吴用本事改成 0 后长局偏弱，第四年起加几件运筹的奇遇
  { at: ['大名府'], hero: 'wuyong', p: 0.5, from: 37, title: '智赚玉麒麟', text: '吴用扮作算命先生，在卢俊义家粉壁上题了藏头诗，赚得玉麒麟上山，卢员外送他 250 两。', fx: [{ t: 'gain', n: 250 }] },
  { at: ['东京', '高唐州'], hero: 'wuyong', p: 0.5, from: 37, title: '定计破敌', text: '朝廷大军压境，吴用定下计策，梁山以少胜多，众头领分他 200 两。绿林 +1。', fx: [{ t: 'gain', n: 200 }, rep('lulin', 1)] },
  { at: ['石碣村'], hero: 'wuyong', p: 0.6, title: '说三阮撞筹', text: '吴用到石碣村说动阮氏三雄入伙。绿林 +1，得 100 两。', fx: [rep('lulin', 1), { t: 'gain', n: 100 }] },
  { at: ['二龙山'], hero: 'luzhishen', p: 0.7, title: '智取宝珠寺', text: '鲁智深和杨志、曹正赚开宝珠寺，占了二龙山。二龙山没主就归你，有主就得 120 两。绿林 +1。', fx: [{ t: 'claim', n: 120 }, rep('lulin', 1)] },
  // 负责人 2026-12-06：鲁智深太强，加几件原著里他闯祸的事
  { at: ['十字坡酒店', '浔阳楼', '快活林'], hero: 'luzhishen', p: 0.4, when: ['others'], title: '醉打山门', text: '鲁智深吃得烂醉，学当年醉打五台山山门，把店里的桌椅门窗打得稀烂，赔 100 两（有主赔给店主）。', fx: [{ t: 'payOwner', n: 100 }] },
  { at: ['桃花山'], hero: 'luzhishen', p: 0.5, when: ['others'], title: '卷了酒器下山', text: '鲁智深嫌李忠、周通小气，卷了山寨的金银酒器滚下山去。得 60 两，李忠、周通记恨，绿林 -1。', fx: [{ t: 'gain', n: 60 }, rep('lulin', -1)] },
  { at: ['东京'], hero: 'luzhishen', p: 0.35, title: '高太尉记恨', text: '鲁智深在野猪林救了林冲，坏了高太尉的事。高俅记恨在心，行文捉拿。官府 -1。', fx: [rep('gov', -1)] },
  { at: ['东京'], hero: 'luzhishen', p: 0.6, title: '倒拔垂杨柳', text: '大相国寺菜园的泼皮看鲁智深倒拔垂杨柳，个个拜服，凑钱孝敬 120 两。', fx: [{ t: 'gain', n: 120 }] },
  { at: ['沧州'], hero: 'chaijin', p: 0.7, until: 36, title: '回到自家庄院', text: '柴大官人回到庄上，庄客奉上租银 200 两，沧州的商户都来走动。商帮 +1。', fx: [{ t: 'gain', n: 200 }, rep('shang', 1)] },
  // 柴进长局太强（负责人 2026-12-06 要用特殊事件调）：第四年起庄上开销大、丹书铁券也不灵了
  { at: ['沧州'], hero: 'chaijin', p: 0.7, from: 37, title: '庄上养客', text: '柴大官人仗义疏财，庄上收留的江湖好汉越来越多，一年的酒饭盘缠花了 250 两。', fx: [{ t: 'pay', n: 250 }] },
  { at: ['东京', '高唐州'], hero: 'chaijin', p: 0.5, from: 37, title: '丹书铁券不灵', text: '高太尉一党当道，殷天锡之流根本不认柴家的丹书铁券，柴进上下打点花了 150 两。官府 -1。', fx: [{ t: 'pay', n: 150 }, rep('gov', -1)] },
  { at: ['少华山', '二龙山', '桃花山'], hero: 'chaijin', p: 0.4, from: 37, title: '资助山寨', text: '山寨的好汉都受过柴大官人的恩惠，如今缺粮，派人来求。柴进出了 120 两，绿林 +1。', fx: [{ t: 'pay', n: 120 }, rep('lulin', 1)] },
  { at: ['高唐州'], hero: 'chaijin', p: 0.5, title: '陷落枯井', text: '柴进替叔叔争庄子，被高廉打入死牢、推下枯井。官府 -1，押入牢城营。', fx: [rep('gov', -1), { t: 'jail' }] },
  // 负责人 2026-12-06：戴宗长短局都偏弱（22–24%），加几件神行跑腿的奇遇
  { at: ['大名府'], hero: 'daizong', p: 0.4, title: '飞报军情', text: '戴宗作起神行法，一日一夜往返大名府探听军情，山寨赏他 120 两。绿林 +1。', fx: [{ t: 'gain', n: 120 }, rep('lulin', 1)] },
  { at: ['高唐州'], hero: 'daizong', p: 0.4, title: '蓟州请公孙胜', text: '高唐州高廉会妖法，戴宗神行到蓟州请来公孙胜破阵，众头领谢他 150 两。', fx: [{ t: 'gain', n: 150 }] },
  { at: ['青州', '清风寨'], hero: 'daizong', p: 0.5, from: 37, title: '总探声息头领', text: '梁山大寨坐定，戴宗做了总探声息头领，四方消息都经他手，各路头领常有孝敬，得 200 两。', fx: [{ t: 'gain', n: 200 }] },
  { at: ['东京', '沧州'], hero: 'daizong', p: 0.3, title: '神行替人送信', text: '客商托戴宗捎一封急信，他拴上甲马一日到地，得了脚钱 100 两。', fx: [{ t: 'gain', n: 100 }] },
  { at: ['江州'], hero: 'daizong', p: 0.6, title: '神行送书', text: '戴宗拴上甲马作起神行法，一日八百里，直到梁山泊。', fx: [{ t: 'goto', name: '梁山泊' }] },
  { at: ['浔阳楼'], hero: 'daizong', p: 0.6, title: '结识黑旋风', text: '戴宗在浔阳楼请李逵吃酒，铁牛从此认他做哥哥。绿林 +1，得 50 两。', fx: [rep('lulin', 1), { t: 'gain', n: 50 }] },
  { at: ['东京'], hero: 'shiqian', p: 0.6, title: '盗取雁翎甲', text: '时迁夜入徐宁家，从梁上盗走雁翎锁子甲，顺手牵走最富那家的 200 两。官府 -1。', fx: [{ t: 'steal', n: 200 }, rep('gov', -1)] },
  // 时迁短局偏弱（负责人 2026-12-06 要用特殊事件调）
  { at: ['清风寨', '青州'], hero: 'shiqian', p: 0.4, title: '飞檐探路', text: '时迁飞檐走壁，替山寨探明了城里的路径和库房，众好汉分他 120 两。绿林 +1。', fx: [{ t: 'gain', n: 120 }, rep('lulin', 1)] },
  // 负责人 2026-12-06：加了偷钱后短局偏强、长局偏弱（偷钱扣官府越攒越多），去掉偷吃报晓鸡；偷钱改成按比例后都监府又改回随时（四成，得 200）
  { at: ['孟州', '快活林'], hero: 'shiqian', p: 0.4, title: '夜入都监府', text: '时迁夜里溜进张都监府，从梁上摸走一匣金银，得 200 两。', fx: [{ t: 'gain', n: 200 }] },
  { at: ['大名府'], hero: 'shiqian', p: 0.6, title: '翠云楼放火', text: '元宵夜时迁在翠云楼上放火为号，城里大乱，趁乱得了 150 两。官府 -1。', fx: [{ t: 'gain', n: 150 }, rep('gov', -1)] },

  // ------------------------------------------------ 选择事（影响三方关系）
  {
    at: ['黄泥冈'], p: 1, when: ['pot'], title: '生辰纲', text: '梁中书给蔡太师贺寿的生辰纲正从黄泥冈过，押送的军汉热得走不动了。',
    options: [
      { label: '劫了生辰纲（官府 -1，绿林 +1）', fx: [{ t: 'pot' }, rep('gov', -1), rep('lulin', 1)] },
      { label: '不劫，赶自己的路', fx: [] },
    ],
  },
  {
    at: CAMPS, p: 0.5, when: ['others'], title: '山寨好汉拦路', text: '一伙喽啰跳出来拦住去路：「此山是我开，此树是我栽……」',
    options: [
      { label: '入伙结义（付 50 两，绿林 +1，官府 -1）', fx: [{ t: 'pay', n: 50 }, rep('lulin', 1), rep('gov', -1)] },
      { label: '交买路钱（付 40 两给山寨主人）', fx: [{ t: 'payOwner', n: 40 }] },
      { label: '跑去报官（官府 +1，绿林 -2，商帮 +1：客商盼着路上太平）', fx: [rep('gov', 1), rep('lulin', -2), rep('shang', 1)] },
    ],
  },
  {
    at: ['东京'], p: 0.5, title: '太尉府', text: '高太尉府上的干办出来说话：太尉过寿，各路都有孝敬。',
    options: [
      { label: '备一份厚礼（付 120 两，官府 +2）', fx: [{ t: 'pay', n: 120 }, rep('gov', 2)] },
      { label: '装作没听见', fx: [] },
    ],
  },
  {
    at: ['沧州'], notHero: 'chaijin', p: 0.5, title: '柴大官人庄上', text: '小旋风柴进最爱结交好汉，门下养着许多流配来的犯人。',
    options: [
      { label: '投奔做客（得 80 两）', fx: [{ t: 'gain', n: 80 }] },
      { label: '替柴进给梁山送信（得 50 两，绿林 +1，官府 -1）', fx: [{ t: 'gain', n: 50 }, rep('lulin', 1), rep('gov', -1)] },
    ],
  },
  {
    at: ['官府课税'], p: 1, when: ['govLow'], title: '衙门打点', text: '押司在衙门口候着：多使几两银子，公文上好说话。',
    options: [
      { label: '多使 100 两打点（官府 +1）', fx: [{ t: 'pay', n: 100 }, rep('gov', 1)] },
      { label: '照章交税就走', fx: [] },
    ],
  },
  {
    at: ['快活林'], p: 0.45, title: '路见不平', text: '蒋门神仗着张团练的势，强占了施恩的酒肉店。',
    options: [
      { label: '出手相助（官府 -1，绿林 +1，商帮 +1，施恩谢 100 两）', fx: [rep('gov', -1), rep('lulin', 1), rep('shang', 1), { t: 'gain', n: 100 }] },
      { label: '少管闲事', fx: [] },
    ],
  },
  {
    at: ['无为军'], p: 0.45, title: '黄文炳的宅子', text: '害人的黄文炳家就在城边，家财万贯。',
    options: [
      { label: '夜里抄了他的家（得 200 两，官府 -2，绿林 +1）', fx: [{ t: 'gain', n: 200 }, rep('gov', -2), rep('lulin', 1)] },
      { label: '不去惹事', fx: [] },
    ],
  },
  {
    at: ['江州', '石碣村'], p: 0.35, title: '贩私盐', text: '混江龙李俊和童威、童猛在江上贩私盐，问你搭不搭一船。宋朝盐归官卖，贩私盐是重罪；私盐一多，官盐的盐引就不值钱了。',
    options: [
      { label: '搭一船一起卖（付 100 两，得 300 两，官府 -1，绿林 +1，商帮 -1；私盐冲了行市，盐引行价跌 20）', fx: [{ t: 'pay', n: 100 }, { t: 'gain', n: 300 }, rep('gov', -1), rep('lulin', 1), rep('shang', -1), { t: 'smuggle' }] },
      { label: '告官举报（领赏 80 两，官府 +1，商帮 +1，绿林 -2；私盐船被查，盐引行价涨 20）', fx: [{ t: 'gain', n: 80 }, rep('gov', 1), rep('shang', 1), rep('lulin', -2), { t: 'saltPrice', n: 20 }] },
      { label: '不沾这个', fx: [] },
    ],
  },
  // 商帮（负责人 2026-12-05：换掉柴家庄）
  {
    at: ['东京'], p: 0.35, title: '樊楼会馆', text: '东京樊楼底下是各路客商的会馆，行老请你入会，往后买卖好商量。',
    options: [
      { label: '交会钱入会（付 150 两，商帮 +1）', fx: [{ t: 'pay', n: 150 }, rep('shang', 1)] },
      { label: '不入', fx: [] },
    ],
  },
  {
    at: ['大名府'], p: 0.35, title: '卢员外的商队', text: '玉麒麟卢俊义的商队要往泰安州去，路过梁山泊地界，管家李固托你照应。',
    options: [
      { label: '护送一程（得 60 两，商帮 +1）', fx: [{ t: 'gain', n: 60 }, rep('shang', 1)] },
      { label: '半路劫了（得 220 两，商帮 -2，绿林 +1，官府 -1）', fx: [{ t: 'gain', n: 220 }, rep('shang', -2), rep('lulin', 1), rep('gov', -1)] },
      { label: '不管', fx: [] },
    ],
  },
  {
    at: ['青州'], p: 0.4, title: '慕容知府加派', text: '慕容知府仗着妹子是官家的贵妃，又给青州的铺户加派了一笔「助军钱」，客商们正在府前叫苦。',
    options: [
      { label: '替客商出头（官府 -1，商帮 +1）', fx: [rep('gov', -1), rep('shang', 1)] },
      { label: '帮着府里催捐（得 120 两，官府 +1，商帮 -1）', fx: [{ t: 'gain', n: 120 }, rep('gov', 1), rep('shang', -1)] },
      { label: '不管', fx: [] },
    ],
  },
  {
    // 负责人 2026-12-06：原来的「西门庆放债」（付 100 得 200、商帮 -1）改成掷骰赌钱，不扣商帮
    at: ['阳谷县'], p: 0.4, title: '西门庆开赌', text: '阳谷县开生药铺的西门庆，在狮子楼后头摆了赌局，拉你押一注：本钱 100 两，掷一颗骰子，1 点输光，2 点拿回 100 两，每多一点多拿 100 两（6 点拿回 500 两）。',
    options: [
      { label: '押一注（本钱 100 两，掷骰拿回 0–500 两）', fx: [{ t: 'gamble', n: 100, step: 100 }] },
      { label: '不赌', fx: [] },
    ],
  },
  {
    at: ['清风寨'], p: 0.45, title: '刘知寨拿人', text: '刘知寨的夫人诬陷好人，囚车正要押往青州。',
    options: [
      { label: '半路劫了囚车（官府 -1，绿林 +1）', fx: [rep('gov', -1), rep('lulin', 1)] },
      { label: '替官府作证（官府 +1，绿林 -1）', fx: [rep('gov', 1), rep('lulin', -1)] },
    ],
  },

  // ------------------------------------------------ 谁都可能碰上的随机事
  { at: ['石碣村'], p: 0.3, title: '阮家请吃鱼', text: '阮小七捞了几尾金色鲤鱼请你吃酒，临走送你 50 两。', fx: [{ t: 'gain', n: 50 }] },
  { at: ['东溪村'], p: 0.3, title: '晁保正资助', text: '托塔天王晁盖仗义疏财，送你 80 两盘缠。', fx: [{ t: 'gain', n: 80 }] },
  { at: ['景阳冈'], notHero: 'wusong', p: 0.3, title: '冈上有大虫', text: '天色已晚，林子里跳出一只吊睛白额大虫！吓得往回跑 3 步。', fx: [{ t: 'back', n: 3 }] },
  { at: ['少华山', '桃花山'], p: 0.3, when: ['others', 'notFriend'], title: '喽啰剪径', text: '山上喽啰不认得你，剪径抢去 60 两。', fx: [{ t: 'pay', n: 60 }] },
  { at: ['青州'], p: 0.5, when: ['wanted'], title: '霹雳火巡城', text: '青州兵马总管秦明正在城中巡查，认出了你的海捕文书。使了 100 两才脱身。', fx: [{ t: 'pay', n: 100 }] },
  { at: ['高唐州'], p: 0.3, title: '高廉妖法', text: '知府高廉作起妖法，飞沙走石，迷了路。歇一回合。', fx: [{ t: 'skip' }] },
  { at: ['东京'], p: 0.25, title: '高衙内的爪牙', text: '高衙内手下的帮闲讹了你一笔，付 100 两。', fx: [{ t: 'pay', n: 100 }] },
  { at: ['江州'], p: 0.3, title: '浔阳江上', text: '船火儿张横问你吃「板刀面」还是「馄饨」，只好掏出 80 两。', fx: [{ t: 'pay', n: 80 }] },
  { at: ['大名府'], p: 0.3, title: '卢员外施粥', text: '卢俊义开仓施粥，你也领了 80 两。', fx: [{ t: 'gain', n: 80 }] },
  { at: ['牢城营'], p: 0.35, title: '差拨要常例钱', text: '来探监也得给差拨常例钱，付 30 两。', fx: [{ t: 'pay', n: 30 }] },
  { at: ['江州'], p: 0.25, title: '江州茶市', text: '江州是茶船汇聚的码头，你替几家茶商牵线做成了买卖，得 60 两牙钱。商帮 +1。', fx: [{ t: 'gain', n: 60 }, rep('shang', 1)] },
  { at: ['梁山泊'], p: 0.3, title: '聚义分金', text: '梁山泊大秤分金，众头领也分你一份。得 50 两，绿林 +1。', fx: [{ t: 'gain', n: 50 }, rep('lulin', 1)] },
  { at: ['孟州'], notHero: 'wusong', p: 0.2, title: '张都监设宴', text: '张都监请你吃酒，半夜却诬你做贼，追赃 100 两。', fx: [{ t: 'pay', n: 100 }] },
];
