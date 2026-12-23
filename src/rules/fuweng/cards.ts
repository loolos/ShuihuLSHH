// 水浒大富翁（§15.42）：锦囊、江湖传闻两副牌（效果在 fx.ts 的 applyFx）。
import type { Deck } from './board.ts';
import { JK_END_OLD, type Fx } from './events.ts';

/** 江湖奇遇：在打的战役里给落后那边记过战功的好汉每人得多少赏银（按物价） */
export const AID_PAY = 60;

export interface Card {
  title: string;
  text: string;
  fx: Fx;
  /** 另外的效果（如商帮关系） */
  also?: Fx[];
  /** 挪到地方、照常结算以后的小插曲（负责人 2026-12-08：挪人的牌要有点别的效果） */
  then?: Fx[];
  /** 从第几轮起才会抽到（之前放回牌底） */
  from?: number;
  /** 到第几轮为止（靖康以前才有的事，满江红里不再抽到） */
  until?: number;
  /** 满江红江湖奇遇：只在这一边落后很多时抽到（behindSide；负责人 2026-12-14） */
  behind?: 'song' | 'jin';
}

export const CARDS: Record<Deck, Card[]> = {
  jinnang: [
    // 负责人 2026-12-23：锦囊多加好事，尽量不直接给钱，取宋朝风土人情和原著
    { title: '燕青教相扑', text: '浪子燕青天下相扑第一，教了你几手绝活。下一次比武 +2。', fx: { t: 'fist', n: 2 } },
    { title: '元宵满城灯火', text: '东京张灯五夜，金吾不禁，街上人挤人。下一回被官差认出，往人堆里一钻就躲过去了。', fx: { t: 'shield' } },
    { title: '李云监造', text: '青眼虎李云监造房屋，带着工匠来帮忙。自家最贵、还能加盖的州县白盖一级。', fx: { t: 'freeBuild' } },
    { title: '天子大赦', text: '新天子登基改元，大赦天下。被通缉的通缉减一星（官府 +1）；没案子在身的得一道赦书，免一次牢狱。', fx: { t: 'amnesty' } },
    { title: '汴梁夜市', text: '东京的夜市通宵不散，你在州桥夜市摆了几回摊，各路客商都认得你了。商帮 +1。', fx: { t: 'rep', f: 'shang', n: 1 } },
    { title: '瓦子说书', text: '桑家瓦子的说书人把你的事编成了评话，江湖上都传开了。绿林 +1。', fx: { t: 'rep', f: 'lulin', n: 1 } },
    { until: JK_END_OLD, title: '李师师牵线', text: '樊楼的李师师替你在官家面前美言了几句。官府 +1。', fx: { t: 'rep', f: 'gov', n: 1 } },
    { title: '雪夜上梁山', text: '林冲风雪夜投梁山。前往梁山泊，领过路银。王伦要投名状：掷 4 点以上纳了投名状，绿林 +1。', fx: { t: 'to', tile: 0 }, then: [{ t: 'roll', title: '投名状', outcomes: [{ min: 4, max: 6, text: '下山三日，纳了投名状，王伦只得留下入伙。绿林 +1。', fx: [{ t: 'rep', f: 'lulin', n: 1 }] }] }] },
    { title: '神行千里', text: '戴宗作起神行法，一日八百里。前往江州，到了再走一回。', fx: { t: 'goto', name: '江州' }, then: [{ t: 'again', why: '甲马还没解下，神行法接着走' }] },
    { title: '柴大官人的书信', text: '柴进修书给牢城管营，留着可免一次牢狱。', fx: { t: 'pardon' } },
    { title: '风雪山神庙', text: '草料场起火，连夜往回奔。后退 3 步。', fx: { t: 'back', n: 3 } },
    { title: '清风寨赏灯', text: '元宵节到清风寨看灯。前往清风寨。掷 1、2 点被刘高的老婆认出来，官府 -1；掷 6 点花荣请酒，绿林 +1。', fx: { t: 'goto', name: '清风寨' }, then: [{ t: 'roll', title: '清风寨看灯', outcomes: [{ min: 1, max: 2, notHero: 'huarong', text: '刘高的老婆在灯下认出了你，一声喊叫，刘知寨的军汉把你拿去吃了一顿打。官府 -1。', fx: [{ t: 'rep', f: 'gov', n: -1 }] }, { min: 6, max: 6, text: '花知寨请到寨里吃酒叙旧。绿林 +1。', fx: [{ t: 'rep', f: 'lulin', n: 1 }] }] }] },
    { title: '大闹五台山', text: '醉打山门，要赔修缮钱。每一级建筑付 25 两。', fx: { t: 'repair', n: 25 } },
    { title: '浪里白条', text: '张顺在浔阳江上等你。前往浔阳楼，和他比比水性：掷 1、2 点被按进江里，歇一回合；掷 5、6 点不打不相识，绿林 +1。', fx: { t: 'goto', name: '浔阳楼' }, then: [{ t: 'roll', title: '江上比水性', outcomes: [{ min: 0, max: 0, hero: 'likui', text: '李逵抢了渔船的鱼，被张顺引下江去按在水里灌了一肚子水；宋江、戴宗赶来劝住，两人倒成了兄弟。歇一回合，绿林 +1。', fx: [{ t: 'skip' }, { t: 'rep', f: 'lulin', n: 1 }] }, { min: 1, max: 2, text: '张顺把你引下江去，按在水里灌了一肚子江水。歇一回合。', fx: [{ t: 'skip' }] }, { min: 5, max: 6, text: '水里斗了个平手，不打不相识，张顺请你到琵琶亭吃鱼。绿林 +1。', fx: [{ t: 'rep', f: 'lulin', n: 1 }] }] }] },
    { title: '七星聚义', text: '晁盖、吴用聚齐好汉。每位好汉送你 50 两（身家排在后四分之一的不用送）。', fx: { t: 'collectEach', n: 50 } },
    { title: '梁山招兵', text: '投奔山寨入伙。前往前方最近的山寨，不是自家的就拜山头，绿林 +1。', fx: { t: 'nearestCamp' } },
    { until: JK_END_OLD, title: '东京献艺', text: '御街卖艺得了 30 两赏钱。前往东京。掷 6 点像高俅那样被端王看中，官府 +1。', fx: { t: 'goto', name: '东京' }, then: [{ t: 'gain', n: 30 }, { t: 'roll', title: '御街献艺', outcomes: [{ min: 6, max: 6, text: '一脚气毬踢得好，被端王府的人看中，荐到了衙门里。官府 +1。', fx: [{ t: 'rep', f: 'gov', n: 1 }] }] }] },
    { title: '汴河纲船', text: '搭上汴河的纲船贩货进京，沿路客商都认得你了。前往东京，商帮 +1。', fx: { t: 'goto', name: '东京' }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { until: JK_END_OLD, title: '盐商抵账', text: '交引铺的盐商欠你一笔银子，手头周转不开，拿盐引抵了账。得盐引 2 张。', fx: { t: 'yin', n: 2 } },
  ],
  chuanwen: [
    // 满江红江湖奇遇（负责人 2026-12-14：宋金哪边战力条或地盘落后很多，就出几件帮它的史事）
    { behind: 'song', title: '八字军', text: '王彦在太行山聚义，部下面刺「赤心报国，誓杀金贼」八个字，河北州县纷纷响应。宋战功 +2，在打的战役里帮过宋的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'song', n: 2, pay: AID_PAY } },
    { behind: 'song', title: '五马山寨', text: '马扩、赵邦杰在五马山奉信王起兵，河北义军四起，断了金兵的粮道。宋战功 +2，在打的战役里帮过宋的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'song', n: 2, pay: AID_PAY } },
    { behind: 'song', title: '梁红玉击鼓', text: '韩世忠的夫人梁红玉在金山亲自擂鼓督战，宋军士气大振。宋战功 +2，在打的战役里帮过宋的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'song', n: 2, pay: AID_PAY } },
    { behind: 'song', title: '岳飞收复建康', text: '岳飞在牛头山夜袭兀术大营，收复建康。宋战功 +2，在打的战役里帮过宋的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'song', n: 2, pay: AID_PAY } },
    { behind: 'jin', title: '刘豫降金', text: '济南知府刘豫杀了勇将关胜，开城降金。金战功 +2，在打的战役里帮过金的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'jin', n: 2, pay: AID_PAY } },
    { behind: 'jin', title: '杜充降金', text: '东京留守杜充弃城南逃，后来又在建康投了金，长江防线大开。金战功 +2，在打的战役里帮过金的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'jin', n: 2, pay: AID_PAY } },
    { behind: 'jin', title: '河北签军', text: '金人在河北签发汉人当兵，号称「签军」，兵源一下子多了。金战功 +2，在打的战役里帮过金的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'jin', n: 2, pay: AID_PAY } },
    { behind: 'jin', title: '马家渡渡江', text: '兀术从马家渡渡过长江，守江的宋军一哄而散。金战功 +2，在打的战役里帮过金的好汉每人得赏 60 两。', fx: { t: 'aid', side: 'jin', n: 2, pay: AID_PAY } },
    { title: '景阳冈打虎', text: '阳谷县悬赏捕虎，你也分得赏银 120 两。', fx: { t: 'gain', n: 120 } },
    { title: '杨志卖刀', text: '祖传宝刀卖了个好价钱。得 95 两。', fx: { t: 'gain', n: 95 } },
    { title: '十字坡黑店', text: '吃了孙二娘的蒙汗药，歇一回合。', fx: { t: 'skip' } },
    { title: '时迁盗甲', text: '鼓上蚤顺手牵羊，从最富的好汉那里偷来 100 两。', fx: { t: 'steal', n: 100 } },
    { title: '及时雨', text: '仗义疏财，送每位好汉 50 两（身家排在前四分之一的不收）。', fx: { t: 'payEach', n: 50 } },
    // 负责人 2026-12-23：朝廷强派押运，必须接，只能选加不加镖师；通缉犯也派
    { from: 4, title: '官府差拨', text: '官府的差人拿着公文找上门来，硬派你押一趟官差纲到前面的州县，不接也得接。', fx: { t: 'conscript' } },
    { title: '倒拔垂杨柳', text: '泼皮们服了，凑钱孝敬 65 两。', fx: { t: 'gain', n: 65 } },
    { title: '阎婆惜讨招文袋', text: '被讹了一笔。付 100 两（堆到黄泥冈）。', fx: { t: 'pay', n: 100 } },
    { title: '梁山分金', text: '山寨大秤分金银。得 160 两。', fx: { t: 'gain', n: 160 } },
    { title: '柴进庄上做客', text: '大官人厚礼相送。得 80 两。', fx: { t: 'gain', n: 80 } },
    { title: '吃了官司', text: '打点衙门花了讼银 50 两（堆到黄泥冈）。', fx: { t: 'pay', n: 50 } },
    { title: '江湖救急', text: '路上救了一位好汉，他送你一张柴大官人的书信。', fx: { t: 'pardon' } },
    { title: '卖枣贩子', text: '跟着枣贩子把一车枣子卖完了，同行都认了你。得 50 两，商帮 +1。', fx: { t: 'gain', n: 50 }, also: [{ t: 'rep', f: 'shang', n: 1 }] },
    { title: '赊欠货款', text: '赊了客商的货迟迟没还，被告到了行会。商帮 -1。', fx: { t: 'rep', f: 'shang', n: -1 } },
    { until: JK_END_OLD, title: '蔡京改钞法', text: '蔡太师又改了盐钞法，旧盐引只认一半。各家的盐引作废一半。', fx: { t: 'saltCut' } },
    { title: '劫富济贫', text: '梁山好汉替天行道，从身家最多的那家取走一成现银，平分给身家最少的两家。', fx: { t: 'robin' } },
    { until: JK_END_OLD, title: '方田均税', text: '蔡太师推行方田均税法，派人丈量各家田产。每家按地产（地价加建筑）交五分税，其中四分之一运往黄泥冈。', fx: { t: 'landTax' } },
    // 兵灾摊派（负责人 2026-12-11：让钱流出去，越到靖康越重）
    { until: JK_END_OLD, title: '方腊起事', text: '方腊在睦州造反，朝廷调兵南征，向各家摊派军饷：每家交身家的一成。', fx: { t: 'levy', pct: 0.1 }, from: 37 },
    { until: JK_END_OLD, title: '征辽括钱', text: '童贯联金伐辽，户部括天下钱粮：每家交身家的一成。', fx: { t: 'levy', pct: 0.1 }, from: 49 },
    { until: JK_END_OLD, title: '金兵南下', text: '金兵铁骑南下，京城告急，各路勤王都要钱粮：每家交身家的一成半。', fx: { t: 'levy', pct: 0.15 }, from: 61 }, // 满江红里改成每年九月固定发生（JIN_RAID_MONTH，负责人 2026-12-23）
    { until: JK_END_OLD, title: '西夏用兵', text: '西边打仗，边地缺粮，盐引行价涨 40 两。', fx: { t: 'saltPrice', n: 40 } },
  ],
};
