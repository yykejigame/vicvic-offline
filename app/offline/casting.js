'use strict';
const D=require('./role-director');
const bindingKey=shot=>Number(shot.episode||1)===1?shot.id:JSON.stringify([Number(shot.episode),shot.id]);
const grades=['S','A','B','C','D'];
function kind(c){
  const n=c.name||'';
  if(/群|众人|众位|路人们|队员们|观众席/.test(n))return '群体';
  if(/^(小狗|猫|狗|狼|白马|鹦鹉|动物)$/.test(n))return '动物';
  if(/^(道具|钥匙|手枪|信件|手机|宝剑)$/.test(n))return '道具';
  if(/^(医院|学校|车站|广场|地点)$/.test(n))return '地点';
  if(/^(?:某位?|一位|一个|无名)?(?:医生|护士|男子|女子|老人|路人|司机|警察|保安|店员|服务员|男孩|女孩|老师)\d*$/.test(n)||/^某|^[\u4e00-\u9fa5]某$/.test(n))return '临时';
  return ['动物','群体','临时','道具','地点','其他','人物'].includes(c.kind)?c.kind:'人物';
}
function roster(p,ep){
  const s=p.studio, cast=D.active(p), records=s.casting?.[ep]||{};
  const shots=(p.shots||[]).filter(x=>Number(x.episode||1)===ep);
  const scripts=(p.docs?.script||[]).filter(d=>Number(d.episode||1)===ep&&d.status==='ready');
  const speakers=new Set(scripts.flatMap(d=>String(d.content||'').split(/\n/).map(l=>l.trim().match(/^([^：:]{1,60})[：:]/)?.[1]).filter(Boolean)));
  const count=new Map();
  for(const c of cast)for(const n of D.unique([c.name,...D.list(c.aliases)]))count.set(n,(count.get(n)||0)+1);
  const owner=new Map();
  for(const c of cast)for(const n of D.unique([c.name,...D.list(c.aliases)]))if(count.get(n)===1)owner.set(n,c.slug);
  const rows=cast.map(c=>{
    const k=kind(c),lock=records[c.slug],ev=c.evidence||[];
    const names=D.unique([c.name,...D.list(c.aliases)]);
    const conflict=names.some(n=>count.get(n)>1)&&!c.manual;
    const on=ev.filter(e=>['出场','对白','动作'].includes(e.event));
    const lines=on.filter(e=>e.event==='对白').length;
    const edges=ev.filter(e=>e.relation).map(e=>{
      const to=D.unique([...owner].filter(([name,id])=>id!==c.slug&&e.relation.includes(name)).map(([,id])=>id));
      return {from:c.slug,to:to.length===1?to[0]:null,label:e.relation,chapter:e.chapter,start:e.start,quote:e.quote};
    });
    const score=(on.some(e=>e.critical)?7:0)+Math.min(3,on.length)+Math.min(3,lines*2)+Math.min(2,edges.length)+Number(on.some(e=>e.event==='动作'));
    const bookGrade=k==='群体'?'D':score>=8?'S':score>=5?'A':score>=2?'B':'C';
    const grade=grades.includes(lock?.grade)?lock.grade:bookGrade;
    const reasons=[],outfits=[];
    for(const sh of shots){
      const bound=s.bindings?.[bindingKey(sh)];
      if(!(bound?bound.includes(c.slug):sh.confirmed===true&&sh.castIds?.includes(c.slug)))continue;
      reasons.push('镜头 '+sh.id);
      const outfit=sh.outfitByActor?.[c.slug];
      if(typeof outfit==='string'&&outfit.trim())outfits.push(outfit.trim());
    }
    if(!conflict&&names.some(n=>speakers.has(n)&&count.get(n)===1))reasons.push('本集剧本对白');
    const risk=!!(c.review||conflict);
    const selected=!risk&&grade!=='D'&&(lock?lock.include:k==='人物'&&reasons.length>0);
    if(lock)reasons.unshift(lock.include?'手工入选':'手工排除');
    return {slug:c.slug,name:c.name,kind:k,grade,bookGrade,risk,conflict,selected,locked:!!lock,edges,outfits:D.unique(outfits),
      priority:risk&&(reasons.length>0||conflict),why:reasons.join('、')||'无本集上镜依据',
      basis:'出场 '+on.length+' · 对白 '+lines+' · 关系 '+edges.length+(on.some(e=>e.critical)?' · 关键事件':'')};
  }).sort((a,b)=>Number(b.selected)-Number(a.selected)||Number(b.priority)-Number(a.priority)||grades.indexOf(a.grade)-grades.indexOf(b.grade));
  const ids=rows.filter(r=>r.selected).map(r=>r.slug);
  const continuity=[];
  for(let i=1;i<shots.length;i++){
    const a=shots[i-1],b=shots[i];
    if(!a.sceneId||a.sceneId!==b.sceneId||a.time!==b.time)continue;
    for(const f of ['props','outfitByActor'])if(a[f]&&b[f]&&D.hash(a[f])!==D.hash(b[f]))continuity.push(a.id+' → '+b.id+' '+(f==='props'?'道具':'服装')+'变化，请核对');
  }
  return {rows,ids,continuity,formal:rows.filter(r=>r.kind==='人物'&&!r.risk).length,ep};
}
const valid=q=>q?.gate===2&&q.jobs.length<=24;
module.exports={bindingKey,roster,kind,grades,valid};
