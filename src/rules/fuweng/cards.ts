// 水浒大富翁（§15.42）：锦囊、江湖传闻两副牌（效果在 fx.ts 的 applyFx）。
import type { Deck } from './board.ts';
import type { Fx } from './events.ts';

export interface Card {
  title: string;
  text: string;
  fx: Fx;
  /** 另外的效果（如商帮关系） */
  also?: Fx[];
}

export const CARDS: Record<Deck, Card[]> = {
  jinnang: [
    { title: '雪夜上梁山', text: '林冲风雪夜投梁山。前往梁山泊，领过路银。', fx: { t: 'to', tile: 0 } },
    { title: '神行千里', text: '戴宗作起神行法，一日八百里。前往江州。', fx: { t: 'goto', name: '江州' } },
    { title: '浔阳楼题反诗', text: '醉后题了反诗，被黄文炳告发。押入牢城营。', fx: { t: 'jail' } },
    { title: '柴大官人的书信', text: '柴进修书给牢城管营，留着可免一次牢狱。', fx: { t: 'pardon' } },
    { title: '风雪山神庙', text: '草料场起火，连夜往回奔。后退 3 步。', fx: { t: 'back', n: 3 } },
    { title: '清风寨赏灯', text: '元宵节到清风寨看灯。前往清风寨。', fx: { t: 'goto', name: '清风寨' } },
    { title: '高太尉陷害', text: '误入白虎节堂。罚银 150 两（堆到黄泥冈）。', fx: { t: 'pay', n: 150 } },
    { title: '大闹五台山', text: '醉打山门，要赔修缮钱。每一级建筑付 25 两。', fx: { t: 'repair', n: 25 } },
    { title: '浪里白条', text: '张顺在浔阳江上等你。前往浔阳楼。', fx: { t: 'goto', name: '浔阳楼' } },
    { title: '七星聚义', text: '晁盖、吴用聚齐好汉。每位好汉送你 50 两。', fx: { t: 'collectEach', n: 50 } },
    { title: '梁山招兵', text: '投奔山寨入伙。前往前方最近的山寨。', fx: { t: 'nearestCamp' } },
    { title: '东京献艺', text: '御街卖艺得了赏钱。前往东京。', fx: { t: 'goto', name: '东京' } },
    { title: '汴河纲船', text: '搭上汴河的纲船贩货进京，沿路客商都认得你了。前往东京，商帮 +1。', fx: { t: 'goto', name: '东京' }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { title: '抢了行市', text: '压价抢了同行的大主顾，行会里都说你不讲规矩。商帮 -1。', fx: { t: 'rep', f: 'shang', n: -1 } },
    { title: '入中粮草', text: '替朝廷往边地运了一批粮草，官府拿盐引抵价。得盐引 2 张。', fx: { t: 'yin', n: 2 } },
  ],
  chuanwen: [
    { title: '景阳冈打虎', text: '阳谷县悬赏捕虎，你也分得赏银 150 两。', fx: { t: 'gain', n: 150 } },
    { title: '杨志卖刀', text: '祖传宝刀卖了个好价钱。得 120 两。', fx: { t: 'gain', n: 120 } },
    { title: '十字坡黑店', text: '吃了孙二娘的蒙汗药，歇一回合。', fx: { t: 'skip' } },
    { title: '时迁盗甲', text: '鼓上蚤顺手牵羊，从最富的好汉那里偷来 100 两。', fx: { t: 'steal', n: 100 } },
    { title: '及时雨', text: '仗义疏财，送每位好汉 50 两。', fx: { t: 'payEach', n: 50 } },
    { title: '倒拔垂杨柳', text: '泼皮们服了，凑钱孝敬 80 两。', fx: { t: 'gain', n: 80 } },
    { title: '阎婆惜讨招文袋', text: '被讹了一笔。付 100 两（堆到黄泥冈）。', fx: { t: 'pay', n: 100 } },
    { title: '梁山分金', text: '山寨大秤分金银。得 200 两。', fx: { t: 'gain', n: 200 } },
    { title: '柴进庄上做客', text: '大官人厚礼相送。得 100 两。', fx: { t: 'gain', n: 100 } },
    { title: '吃了官司', text: '打点衙门花了讼银 50 两（堆到黄泥冈）。', fx: { t: 'pay', n: 50 } },
    { title: '江湖救急', text: '路上救了一位好汉，他送你一张柴大官人的书信。', fx: { t: 'pardon' } },
    { title: '卖枣贩子', text: '跟着枣贩子把一车枣子卖完了，同行都认了你。得 60 两，商帮 +1。', fx: { t: 'gain', n: 60 }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { title: '赊欠货款', text: '赊了客商的货迟迟没还，被告到了行会。商帮 -1。', fx: { t: 'rep', f: 'shang', n: -1 } },
    { title: '蔡京改钞法', text: '蔡太师又改了盐钞法，旧盐引只认一半。各家的盐引作废一半。', fx: { t: 'saltCut' } },
    { title: '劫富济贫', text: '梁山好汉替天行道，从身家最多的那家取走一成现银，平分给身家最少的两家。', fx: { t: 'robin' } },
    { title: '方田均税', text: '蔡太师推行方田均税法，派人丈量各家田产。每家按地产（地价加建筑）交五分税，其中四分之一运往黄泥冈。', fx: { t: 'landTax' } },
    { title: '西夏用兵', text: '西边打仗，边地缺粮，盐引行价涨 40 两。', fx: { t: 'saltPrice', n: 40 } },
  ],
};
