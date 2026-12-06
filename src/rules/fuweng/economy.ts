// 水浒大富翁（§15.42）：经济——开局银子、梁山泊分金、物价、救济落后的。

/** 开局银子；经过或停在梁山泊领的银子 */
export const START_CASH = 1500;
export const PASS_GO = 150;
/** 物价 = (总身家 ÷ 开局总身家) 的几次方（负责人 2026-12-06：原先平方根，略调低） */
export const PRICE_POW = 0.4;
/** 物价：每 PRICE_YEARS 轮（两年）按场上总身家重算一次：系数 = √(没出局各家身家合计 ÷ 开局合计)，取一位小数，最低 1（负责人 2026-12-06；原来是两年固定涨 PRICE_STEP） */
export const PRICE_YEARS = 24, PRICE_STEP = 0.1;
/** 仗义疏财（负责人 2026-12-06：第二年起，身家第一的领梁山泊银子少、最后一名多）：从这一轮起，第一名 ×LEAD、最后一名 ×LAST */
export const AID_ROUND = 13, AID_LEAD = 0.8, AID_LAST = 1.5;
/** 劫富济贫（传闻）：取身家第一那家现银的一成，平分给身家最低的两家 */
export const ROBIN_SHARE = 0.1;
/** 停在自己的州县上一次最多连盖几级 */
export const BUILD_PER_STOP = 1;
