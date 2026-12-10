// 水浒大富翁（§15.42）：好汉——名字、头像、本事说明，以及各人本事用到的数。
// 本事的规则在 skills.ts（武松、时迁、李逵……）和用到它的玩法文件里（搜 p.hero ===）。

export type HeroId = 'songjiang' | 'wuyong' | 'linchong' | 'luzhishen' | 'chaijin' | 'wusong' | 'daizong' | 'shiqian' | 'huarong' | 'likui' | 'ruan';

export interface HeroDef {
  id: HeroId;
  name: string;
  nick: string;
  /** 本事的名字 */
  skill: string;
  /** 简要说明（负责人 2026-12-06）：一句话，各家状态、选人时显示 */
  text: string;
  /** 详细说明：「玩法」里「好汉本事」一节显示（比武本事由 HERO_POWER 自动加在前面） */
  detail: string;
  /** 头像：原版职业号，或扩展包 mainline 的头像文件 */
  face: number | string;
}

export const HEROES: HeroDef[] = [
  {
    id: 'songjiang', name: '宋江', nick: '及时雨', skill: '仗义疏财', face: 6,
    text: '过梁山泊多领银子，越往后越多；开局三方关系各 +1，回山绿林 +1（到 +2 为止）；最后一名（八人局最后两名）在他地上过路银减半。',
    detail: '经过或停在梁山泊领 180 两（别人 150 两），名声越传越远，每过一轮再多 5 两；人缘好，开局官府、绿林、商帮各 +1；每回经过或停在梁山泊，众头领越发敬服，绿林 +1（加到 +2 为止）；及时雨济困：最后一名（五人以上是最后两名）停在宋江的地上，过路银只收一半，宋江绿林 +1（加到 +3 为止）。',
  },
  {
    id: 'wuyong', name: '吴用', nick: '智多星', skill: '运筹帷幄', face: 10,
    text: '掷完骰子可以重掷。',
    detail: '掷完、走之前可以重掷（会先标出落点）；开局 2 次，每经过梁山泊补 1 次，最多存 3 次。',
  },
  {
    id: 'linchong', name: '林冲', nick: '豹子头', skill: '禁军教头', face: 11,
    text: '过路银多收四分之一；坐牢一回合就出（交底价打点钱）。',
    detail: '别人停在他的地上，过路银多收四分之一；发配牢城营后下回合直接出狱，只交打点出狱的底价（80 两，跟着物价涨，不按通缉星数加倍），自动交；钱不够就和别人一样打点或掷对子。开局绿林 +1。',
  },
  {
    id: 'luzhishen', name: '鲁智深', nick: '花和尚', skill: '占山为王', face: 16,
    text: '自己山寨的过路银翻倍；给人当帮手比武再 +1。',
    detail: '自己山寨的过路银翻倍；路见不平、拔刀相助，给别家劫纲、护纲当帮手时比武再 +1。',
  },
  {
    id: 'chaijin', name: '柴进', nick: '小旋风', skill: '大官人', face: 26,
    text: '本钱多，买地盖楼九折，通缉最多 2 星；头一回破产有好汉救；过梁山泊时周济各家。',
    detail: '开局多带 300 两，买地、盖楼、扩建九折；停在自己的州县上一次能连盖两级（别人一次一级；山寨、酒店也是一次一级）；家有丹书铁券，通缉最多 2 星；第二年起身家落到后一半时，后期那几条花钱的事（养客、打点、资助山寨）不找上门；头一回眼看要破产时，好汉们替他付了那笔钱（只救一回）；仗义疏财：第二年起经过梁山泊时，身家第一就给其他每家送 50 两（五人以上每家 25 两，跟着物价涨），绿林 +1、商帮 +1；四人局第二名、五人以上第二到第四名，只给身家最后一名送一份，声望不变。',
  },
  {
    id: 'wusong', name: '武松', nick: '行者', skill: '打虎英雄', face: 'faces/wusong.png',
    text: '有仇必报；喝酒壮胆，比武加点。',
    detail: '有仇必报：谁收了他过路银、偷他劫他拿他害他，最多记金额最大的两笔仇，三回合内武松走过仇家可以寻仇比武，赢了讨回一倍半，输了赔 60 两。三碗不过冈：停在酒店或酒肆以上的州县能喝酒，每碗 10 两，每碗下一场比武 +1，打完就醒，喝两碗以上可能醉倒歇一回合。',
  },
  {
    id: 'daizong', name: '戴宗', nick: '神行太保', skill: '神行法', face: 'faces/daizong.png',
    text: '可选掷 1 到 3 颗骰子；四甲马能掷 4 颗。',
    detail: '每次可选掷 1、2 或 3 颗骰子（只有掷 2 颗算对子）。四甲马：可以一次掷 4 颗，用掉后经过梁山泊再补一次，最多存 1 次（开局有 1 次）。开局绿林 +1。',
  },
  {
    id: 'shiqian', name: '时迁', nick: '鼓上蚤', skill: '飞檐走壁', face: 'faces/shiqian.png',
    text: '常能赖掉过路银，还会偷钱。',
    detail: '交过路银时有四成机会溜走不交；停下时同一格或前一格有别家好汉，可以偷其中一家：掷一颗骰子，每点偷走对方现银的 2%；偷同一格的官府 -1，偷前一格的不扣官府。开局绿林 +1。',
  },
  {
    id: 'huarong', name: '花荣', nick: '小李广', skill: '神箭', face: 'faces/huarong.png',
    text: '隔空劫纲拿人；比武掷两颗取大。',
    detail: '百步穿杨：劫纲、拿人只看停下的地方往前 8 格，隔空放箭比武 +2；路上走过的、同一格的都不算。百发百中：比武时掷两颗骰子取大的。',
  },
  {
    id: 'likui', name: '李逵', nick: '黑旋风', skill: '双斧开路', face: 'faces/likui.png',
    text: '同格抡斧抢钱；劫法场、越狱；只劫纲；偶尔拆楼。',
    detail: '双斧开路：停下的格子上有别家好汉，可以抡斧子打一架，赢了抢对方 5% 现银，输了赔 60 两，打不打得赢都官府 -1；掷出对子斧劲上来，下一场比武 +1。劫法场：走过或停在牢城营时可以把牢里的人都劫出来（掷骰，到 6 点劫成，每多一家多要 1 点），被救的每家给 100 两谢银，绿林 +1；劫不成自己下狱。越狱：坐牢时可以掷骰到 6 点砍出去，官府 -1、绿林 +1。只劫纲：不接押运，也不帮护送。天杀星：停在盖了楼的州县，五分之一机会砍掉一级（自己的也砍），砍了别人的赔一半盖楼钱。开局绿林 +1。',
  },
  {
    id: 'ruan', name: '阮氏三雄', nick: '石碣村渔家', skill: '水上好汉', face: 7,
    text: '水边比武 +2、劫纲再 +2，离了水 -1；水边能买卖盐引、抬价、贩私盐，最多攥 10 张盐引。',
    detail: '石碣村打渔出身，阮小二、阮小五、阮小七兄弟三个。水上好汉：水边的格子（梁山泊、石碣村、浔阳楼、江州、无为军、沧州、揭阳镇、登州、朱贵酒店）和它们前后各 1 格上（选了阮氏三雄，地图上这些格子挂着蓝色「水」字）比武 +2，在这些地方劫纲再 +2；离了水，自己带头的比武 -1。渔船贩盐：盐引开放以后，停在水边可以挑一样做（只能一样）：买最多 3 张盐引、全部兑出（每张多 30 两）、扣船抬价 60、贩一船私盐（得 80 两，行价跌 30）；后两样犯禁，官府 -1。手里最多能攥 10 张盐引（别人 6 张）。',
  },
];

export const heroOf = (id: HeroId) => HEROES.find((h) => h.id === id)!;

// ---------------------------------------------------------------- 本事用到的数

/** 比武的本事（加在一颗骰子上） */
export const HERO_POWER: Record<string, number> = {
  wusong: 1, luzhishen: 2, linchong: 2, wuyong: 0, shiqian: 0, daizong: 1, songjiang: 0, chaijin: 0, huarong: 0, likui: 2, ruan: 0,
};
/** 电脑帮劫 / 帮护送的脾气（负责人 2026-12-10：别都选一边）：正数更爱帮着劫纲，负数更爱帮着护送，按两算 */
export const JOIN_LEAN: Record<string, number> = {
  likui: 80, shiqian: 60, ruan: 60, wuyong: 40, wusong: 20, songjiang: 0, linchong: -20, chaijin: -40, huarong: -60, daizong: -60, luzhishen: -80,
};
/** 帮劫 / 帮护送时电脑的随机起伏（两） */
export const JOIN_NOISE = 160;
/** 阮氏三雄：水边的格子（负责人 2026-12-09）；它们前后 RUAN_NEAR 格以内也算「水边」 */
export const RUAN_WATER = ['梁山泊', '石碣村', '浔阳楼', '江州', '无为军', '沧州', '揭阳镇', '登州', '朱贵酒店'];
/** 水边的格子前后几格也算水边（负责人 2026-12-09：大小棋盘一样） */
export const RUAN_NEAR = 1;
/** 阮氏三雄在水边比武 +几、劫纲再 +几、兑盐引每张多几两 */
export const RUAN_WATER_POWER = 2, RUAN_ROB_POWER = 2, RUAN_SALT_BONUS = 30;
/** 阮氏三雄在水边操纵盐价：抬 / 压多少，扣官府多少（负责人 2026-12-09） */
export const RUAN_RIG = 60, RUAN_RIG_GOV = 1;
/** 水边一次最多买几张（负责人 2026-12-09；兑是全部兑出） */
export const RUAN_LOT = 3;
/** 阮氏三雄手里最多攥几张盐引（别人 YIN_MAX 6 张；负责人 2026-12-09） */
export const RUAN_YIN_MAX = 10;
/** 贩一船私盐赚的（随物价涨），行价跌多少 */
export const RUAN_SMUGGLE = 80, RUAN_SMUGGLE_DROP = 30;
/** 阮氏三雄在旱地（不在水边）带头比武 -几（负责人 2026-12-09，看平衡定） */
export const RUAN_LAND_POWER = -1;
/** 吴用重掷：开局几次、经过梁山泊补几次、最多存几次（负责人 2026-12-06：整局 2 次太少）：原先开局 1 次、每两回梁山泊补 1 次、最多 1 次；本事改成 0 后（同日）开局 2 次、每回梁山泊补 1 次、最多 3 次 */
export const WUYONG_REROLLS = 2, WUYONG_REFILL_LAPS = 1, WUYONG_MAX = 3;
/** 柴进买地、盖楼、扩建的折扣（负责人 2026-12-05：八折 → 六五折；2026-12-06 连盖两级成了柴进专属，回调到九折） */
export const CHAIJIN_RATE = 0.9;
/** 柴进家大业大，停一次能连盖两级（负责人 2026-12-06：连盖两级改成柴进专属，别人一次一级；2026-12-08 只限州县，山寨、酒店一次一级） */
export const CHAIJIN_BUILD_PER_STOP = 2;
export const CHAIJIN_GOV_MIN = -2;
/** 宋江在梁山泊多领：70 + 每轮 5 两（负责人 2026-12-06 要宋江再强一点，原 100 + 每轮 2；及时雨名声越传越远，长局更值钱） */
export const SONGJIANG_BONUS = 30, SONGJIANG_PER_ROUND = 5;
/** 宋江每回经过梁山泊绿林 +1，加到几为止（负责人 2026-12-09 要试；不封顶四人局胜率 41–44%，封在 2 约 27–30%） */
export const SONGJIANG_LULIN_CAP = 2;
/** 济困免租加的绿林到 +3 为止（负责人 2026-12-10） */
export const SONGJIANG_AID_LULIN_CAP = 3;
/** 鲁智深当别家劫纲、护纲的帮手时比武再 +几（负责人 2026-12-09：路见不平拔刀相助） */
export const LU_HELP_POWER = 1;
/**
 * 好汉开局的官府、绿林、商帮关系（负责人 2026-12-07：拿来微调胜率，每项不超过 ±1）。
 * 负责人同日：要符合人物身份。宋江各 +1：及时雨，押司出身、江湖上人缘好、仗义疏财；林冲、时迁、李逵绿林 +1（江湖上有名号）；
 * 戴宗绿林 +1（和吴用是旧交，暗里通着梁山）。没列的都是 0（柴进、吴用偏强改用专属事件压，不动开局关系）。
 */
export const HERO_REP: Partial<Record<HeroId, Partial<Record<'gov' | 'lulin' | 'shang', number>>>> = {
  songjiang: { gov: 1, lulin: 1, shang: 1 },
  shiqian: { lulin: 1 },
  daizong: { lulin: 1 },
  likui: { lulin: 1 },
  linchong: { lulin: 1 },
};
export function startRep(h: HeroId): { gov: number; lulin: number; shang: number } {
  return { gov: 0, lulin: 0, shang: 0, ...HERO_REP[h] };
}
/** 时迁交过路银时溜走的机会（负责人 2026-12-06：本事改成 0 后增强技能，1/4 → 0.4） */
export const SHIQIAN_DODGE = 0.4;
/** 时迁停在有别家好汉的格子上可以偷钱：掷一颗骰子，每点偷对方现银的 STEAL_PCT（负责人 2026-12-06：按对方银两的比例） */
export const STEAL_PCT = 0.02;
/** 偷前一格的（不扣官府）每点只偷 STEAL_FRONT_PCT（负责人 2026-12-10：前一格也能偷，按平衡压低） */
export const STEAL_FRONT_PCT = 0.01;
/** 武松有仇必报：记仇管几轮、寻仇赢了讨回几倍、输了赔多少（负责人 2026-12-06） */
export const GRUDGE_ROUNDS = 3, REVENGE_MUL = 1.5, REVENGE_FAIL = 60;
/** 负责人 2026-12-10：武松最多同时记几笔仇（留金额最大的） */
export const GRUDGE_MAX = 2;
/** 武松三碗不过冈：最多几碗、醉意管几回合、每碗酒钱 */
export const DRUNK_MAX = 3, DRINK_COST = 10;
/** 花荣百步穿杨：停下的地方往前几格内都射得着、隔空放箭比武加几 */
export const ARROW_RANGE = 8, ARROW_POWER = 2; // 负责人 2026-12-06：只能射落脚点往前的人（路上走过的不算）；5 格时 30 轮 20.7%、96 轮 18.2% 太弱，按负责人说的加射程，8 格 25.7% / 23.6%；2026-12-07 落脚那格也不算后 24.7% / 22.9% / 八人 13.6%，仍 8 格
/** 李逵双斧开路：赢了抢对方现银的几成、输了赔多少汤药钱（负责人 2026-12-06） */
export const AXE_PCT = 0.05, AXE_FAIL = 60;
/** 李逵劫法场：走过或停在牢城营时劫出坐牢的人，被救的给的谢银（随物价）（负责人 2026-12-06） */
export const RESCUE_FEE = 100;
/** 劫法场掷骰（负责人 2026-12-06）：一颗骰子 + 本事 + 斧劲 + 绿林 +2 以上兄弟接应 +1，到 RESCUE_NEED 才劫得成；不成李逵自己下狱、官府 -1 */
export const RESCUE_NEED = 6;
/** 牢里每多关一家，劫法场要的点数多几（负责人 2026-12-06：必须都劫出来，人多要的点数多一点） */
export const RESCUE_NEED_EACH = 1;
/**
 * 李逵越狱：坐牢时不掷对子，改掷一颗骰子加本事、斧劲、绿林接应，到这个点数就砍出牢城营（负责人 2026-12-06）。
 * 越狱成了加绿林以后 6 点时 96 轮李逵胜率 42%，一度调到 8 点；负责人 2026-12-06 要保留 6 点，改成双斧开路只在停在同一格时才能抢。
 */
export const BREAK_NEED = 6;
/** 李逵性起拆房（负责人 2026-12-06：不分敌我）：停在盖了楼的州县上，有这个机会砍掉一级（自己的也砍） */
export const RAZE_P = 0.2;
/** 砍了别人的楼赔多少：那一级盖楼钱的几成（负责人 2026-12-06：砍别人的楼才赔，但不多；自己的不赔） */
export const RAZE_PAY = 0.5;

/** 戴宗四甲马：最多存几次（负责人 2026-12-10） */
export const JIAMA_MAX = 1;

/** 柴进身家第一时经过梁山泊给其他每家送几两（四人局 / 五人以上；跟着物价涨；负责人 2026-12-10） */
export const CHAIJIN_GIFT = 50, CHAIJIN_GIFT_BIG = 25;
