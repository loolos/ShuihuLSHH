import { describe, expect, it, vi } from 'vitest';
import { moveValue, planAi } from '../src/rules/ai.ts';
import { Battle } from '../src/rules/battle.ts';
import { Board } from '../src/rules/board.ts';
import type { ActUnit } from '../src/formats/act.ts';
import type { ClassDef, GameData, SkillDef } from '../src/rules/data.ts';
import { Rng } from '../src/rules/rng.ts';

const skill = (id: number, o: Partial<SkillDef> = {}): SkillDef => ({
  skillId:id,name:`S${id}`,type:7,group:0,hidden:false,effect:0,effect2:0,effect3:0,power:0,mpCost:0,learnLevel:1,
  hitMod:0,critMod:0,stun:0,poison:0,area:1,rangeMin:1,rangeMax:1,hits:[{frame:1,percent:100,dir:0}],raw:'',...o,
});
const basic = skill(1), area = skill(2,{type:3,area:2,rangeMax:4,mpCost:20});
const g=(base:number)=>({base,growth:100});
const cls=(id:number,sk:SkillDef[],move:number):ClassDef=>({id,name:`C${id}`,hp:g(1000),mp:g(100),attack:g(50),defense:g(10),hit:g(100),agility:g(0),crit:g(0),move,weaponType:0,goldCap:0,defaultItems:[],skills:sk});
function setup(sk:SkillDef[], foes:number[][], o:{move?:number;at?:number[];mode?:number;seed?:number;extra?:ActUnit[]}={}) {
  const at=o.at??[5,5];
  const act=(index:number,type:number,side:ActUnit['side'],x:number,y:number,flags=0):ActUnit=>({index,type,side,x,y,level:1,flags,group:index+1,facing:2,extra:[0,0,0],items:[],raw:[]});
  const data:GameData={classes:[cls(0,sk,o.move??0),cls(1,[basic],0)],items:[],charNames:['攻方','守方'],heroName:'守方'};
  const b=new Battle({name:'AI-test',board:new Board(12,12),data,seed:o.seed??1,blocks:[],units:[act(0,0,'enemy',at[0],at[1],(o.mode??0)<<8),...foes.map(([x,y],i)=>act(i+1,1,'player',x,y)),...o.extra??[]]});
  b.begin();return {b,u:b.units[0]};
}
const end=(p:ReturnType<typeof planAi>,u:{x:number;y:number})=>p.path?.at(-1)??u;

describe('AI 比总预期伤害选单体或范围',()=>{
  it('范围总预期伤害（人数 × 招式预期伤害）多就打范围，尽量多打人，不被残血或首个目标拉走',()=>{
    const heavy=skill(3,{power:90,rangeMax:4});
    const {b,u}=setup([basic,area,heavy],[[5,2],[7,5],[8,5],[7,6]]);b.units[1].hp=1;
    expect(moveValue(u,area)*3).toBeGreaterThan(moveValue(u,heavy));
    const p=planAi(b,u),targets=b.affected(u,p.skill!,p.cell!,end(p,u));
    expect(p.skill).toBe(area);expect(targets.map(t=>t.uid)).toEqual([2,3,4]);
  });
  it('单体招预期伤害超过范围总预期伤害就打单体',()=>{
    const heavy=skill(3,{power:500,rangeMax:4});
    const {b,u}=setup([basic,area,heavy],[[5,2],[7,5],[8,5],[7,6]]);
    expect(planAi(b,u).skill).toBe(heavy);
  });
  it('招式预期伤害只看出手的人：对方防御、体力不影响',()=>{
    const {b,u}=setup([basic],[[5,4]]);const t=b.units[1];const v=moveValue(u,basic);
    t.stats.defense=999;t.hp=1;expect(moveValue(u,basic)).toBe(v);expect(v).toBe(u.stats.attack*(1+0));
  });
  it('回旋技会走到能包围最多人的落点，而非优先少走路打一个',()=>{
    const spin=skill(3,{type:2,area:1,rangeMin:1,rangeMax:1,mpCost:10});
    const {b,u}=setup([basic,spin],[[2,4],[4,4],[4,6]],{at:[2,5],move:2});
    const p=planAi(b,u);expect(p.skill).toBe(spin);expect(end(p,u)).toEqual({x:4,y:5});
    expect(b.affected(u,p.skill!,p.cell!,end(p,u)).map(t=>t.uid)).toEqual([2,3]);
  });
  it('真实敌方回合会执行新落点与回旋技，命中计划中的两人',()=>{
    const spin=skill(3,{type:2,area:1,rangeMin:1,rangeMax:1,mpCost:10});
    const {b,u}=setup([basic,spin],[[2,4],[4,4],[4,6]],{at:[2,5],move:2});
    for(const t of b.units)if(t.side==='player')t.ended=true;
    const ev=b.endPlayerPhase();
    const attack=ev.find(e=>e.type==='attack'&&e.uid===u.uid);
    expect(attack?.type==='attack'&&attack.hits.map(h=>h.uid)).toEqual([2,3]);
    expect(attack?.type==='attack'&&attack.skill).toBe(spin);
    expect({x:u.x,y:u.y}).toEqual({x:4,y:5});expect(u.mp).toBe(u.stats.maxMp-10);
  });
  it('同样命中人数时选择期望伤害最高，不先扣除耗气惩罚',()=>{
    const strong={...area,skillId:3,power:1,mpCost:90};
    const {b,u}=setup([basic,area,strong],[[7,5],[8,5]]);
    expect(planAi(b,u).skill).toBe(strong);
  });
  it('同分范围方案会随机选；重放相同种子可复现',()=>{
    const plans=new Set<string>();
    for(let seed=1;seed<=30;seed++){
      const {b,u}=setup([basic,area],[[2,5],[8,5]],{seed});
      const p=planAi(b,u);plans.add(`${p.cell!.x},${p.cell!.y}`);
      const copy=setup([basic,area],[[2,5],[8,5]],{seed});
      expect(planAi(copy.b,copy.u)).toEqual({...p,target:copy.b.units.find(t=>t.uid===p.target!.uid)});
    }
    expect(plans.size).toBeGreaterThan(1);
  });
  it('仅单体可用时均匀随机目标：不会一直追第一个，也不按候选站位加权',()=>{
    const ranged=skill(4,{rangeMax:4,targetShape:'diamond'});
    const {b,u}=setup([ranged],[[5,4],[8,5]],{move:2});
    const counts=[0,0];
    for(let seed=1;seed<=800;seed++){b.rng.reseed(seed);counts[planAi(b,u).target!.uid-1]++;}
    expect(counts[0]).toBeGreaterThan(330);expect(counts[0]).toBeLessThan(470);expect(counts.reduce((a,n)=>a+n,0)).toBe(800);
  });
  it('单体随机选人后，对同一目标使用气力足够的最高伤招式',()=>{
    const strong=skill(3,{power:80,mpCost:80});
    const {b,u}=setup([basic,strong],[[5,4],[6,5]]);
    expect(planAi(b,u).skill).toBe(strong);
  });
  it('气力不足、未学会技能不候选；不可见、已死与同阵营人物不计人数',()=>{
    const locked={...area,skillId:3,learnLevel:9};
    const {b,u}=setup([basic,area,locked],[[5,4],[7,5],[8,5]]);u.mp=19;
    expect(planAi(b,u).skill).toBe(basic);
    u.mp=100;b.units[2].present=false;b.units[3].alive=false;
    expect(b.affected(u,area,{x:7,y:5})).toEqual([]);
    b.units[2].present=true;b.units[2].side='enemy';expect(b.affected(u,area,{x:7,y:5})).toEqual([]);
  });
  it('脚本追击仍必须覆盖指定目标；原地待命与警戒外不出手',()=>{
    const {b,u}=setup([basic,area],[[5,2],[7,5],[8,5],[7,6]],{mode:1});u.ai.target=1;
    const p=planAi(b,u);expect(b.affected(u,p.skill!,p.cell!,end(p,u)).some(t=>t.uid===1)).toBe(true);
    u.ai.mode=8;const chance=vi.spyOn(b.rng,'chance');chance.mockClear();expect(planAi(b,u)).toEqual({});expect(chance).not.toHaveBeenCalled();
    const far=setup([basic],[[11,11]],{mode:2,at:[1,1]});const other=vi.spyOn(far.b.rng,'chance');expect(planAi(far.b,far.u)).toEqual({});expect(other).not.toHaveBeenCalled();
  });
  it('低血用药、回复技优先仍生效；跟随模式不转成攻击',()=>{
    const heal=skill(5,{type:9,area:1,rangeMin:0,rangeMax:0,power:2});
    const {b,u}=setup([basic,area,heal],[[5,4]]);u.hp=50;const chance=vi.spyOn(b.rng,'chance');
    expect(planAi(b,u).skill).toBe(heal);expect(chance).not.toHaveBeenCalled();
    u.ai.mode=5;u.ai.target=1;const p=planAi(b,u);expect(p.skill).toBeUndefined();expect(p.rest).toBe(true);
  });
  it('兼容最新主线：避开被绑人物及会波及被绑人的范围',()=>{
    const {b,u}=setup([skill(1,{rangeMax:4}),area],[[5,3],[7,5],[8,5]],{move:1});
    b.units[2].stunTurns=99999;
    const p=planAi(b,u);expect(p.skill).toBeTruthy();
    expect(b.affected(u,p.skill!,p.cell!,end(p,u)).some(t=>b.isBound(t))).toBe(false);
    b.units[1].stunTurns=99999;b.units[3].stunTurns=99999;
    expect(planAi(b,u).skill).toBeUndefined();
  });
  it('兼容最新主线：驻守模式保留零移动预算',()=>{
    const {b,u}=setup([basic],[[5,2]],{move:5,mode:11});
    expect(planAi(b,u)).toEqual({});
    b.units[1].y=4;const p=planAi(b,u);
    expect(p.target?.uid).toBe(1);expect(end(p,u)).toMatchObject({x:5,y:5});
  });
  it('兼容最新主线：仅在无其他攻击时用远射技单打一人',()=>{
    const volley={...area,volley:true,power:500};
    const {b,u}=setup([basic,volley],[[5,4]],{move:0});
    expect(planAi(b,u).skill).toBe(basic);
    b.units[1].y=2;expect(planAi(b,u).skill).toBe(volley);
  });

});
