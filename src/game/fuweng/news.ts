// 水浒大富翁（§15.42）：好汉栏里别人牵连到这一家的消息，改写成短句（负责人 2026-12-10）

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
