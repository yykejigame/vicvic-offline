'use strict';
const D=require('./role-director');
const bindingKey=shot=>Number(shot.episode||1)===1?shot.id:JSON.stringify([Number(shot.episode),shot.id]);
const grades=['S','A','B','C','D'];
function kind(c){
  const n=c.name||'';
  if(/群|众人|众位|路人们|队员们|观众席/.test(n))return '群体';
  if(/^(小狗|猫|狗|狼|白马|鹦鹉|动物)$/.test(n))return '动物';
  if(/^(道具|钥匙|手枪|信件|手机|宝剑)$/.test(n))return '道具';
  if(/^(旁白|药方|画外音)$/.test(n))return '其他';
  if(/^(医院|学校|车站|广场|地点)$/.test(n))return '地点';
  if(/^(?:某位?|一位|一个|无名)?(?:医生|护士|男子|女子|老人|路人|司机|警察|保安|店员|服务员|男孩|女孩|老师)\d*$/.test(n)||/^某|^[\u4e00-\u9fa5]某$/.test(n))return '临时';
  return ['动物','群体','临时','道具','地点','其他','人物'].includes(c.kind)?c.kind:'人物';
}
const directions=['正面','左45°','右45°','左侧','右侧','背面','全身','左侧全身','背面全身'];
const targets=(outfits,angles)=>D.combos({outfits,angles:angles.length?angles:directions,combine:'cross'},'');
const names=c=>D.unique([c.name,...D.list(c.aliases)]);
function scriptEvents(p,ep){
  const events=new Map();
  const put=(name,event)=>{if(!events.has(name))events.set(name,[]);events.get(name).push(event)};
  for(const doc of p.docs?.script||[]){
    if(Number(doc.episode||1)!==ep||doc.status!=='ready')continue;
    for(let line of String(doc.content||'').split(/\r?\n/)){
      line=line.trim().replace(/^[#*△▲•\s]+/,'').replace(/\*\*/g,'');
      if(/^(旁白|画外音|场景|地点|药方|镜头|字幕|音效|时间|解说)|画外|画外音|\b(?:OS|VO)\b/i.test(line))continue;
      const m=line.match(/^([^：:（(【]{1,35}?)\s*(?:[（(【][^）)】]*[）)】])?\s*[：:]\s*(.+)$/);
      if(m){
        if(/^(人物|出场人物|出场|角色)$/.test(m[1]))m[2].split(/[、,，\s]+/).filter(Boolean).forEach(x=>put(x,'出场'));
        else put(m[1].trim(),'对白');
      }else{
        const act=line.match(/^([^，。；：:\s]{1,24}?)\s*(?:走进|走出|跑进|推门|出现|登场|站起|转身|抬手|冲进|跪下|拿起|坐下|上前|点头|摇头|进入)/);
        if(act)put(act[1],'动作');
      }
    }
  }
  return events;
}
function analyze(p,ep,valid){
  const s=p.studio,cs=D.active(p),index=new Map(cs.map(c=>[c.slug,c])),links=[],merges=[];
  const refs=new Map(),groups=new Map();
  const shots=(p.shots||[]).filter(h=>Number(h.episode||1)===ep);
  for(const t of Object.values(s.slots||{})){
    const v=valid(t);
    if(v&&index.has(t.slug)&&(!v.projectId||v.projectId===p.id)&&(!v.slug||v.slug===t.slug))refs.set(t.key,{t,v});
  }
  for(const h of shots){
    if(s.bindings?.[bindingKey(h)]||h.confirmed)continue;
    const seen=new Set();
    // Some older builds expanded references only in memory. Inspect chosen versions only;
    // textual matches remain suggestions and never enter selection() without review.
    const stored=h.archivedRoleRefs||h.roleRefs;
    const candidates=stored?.length?stored:[...refs.values()].filter(({t})=>
      s.chosen?.[t.slug]===t.key&&names(index.get(t.slug)).some(n=>n.length>1&&[h.title,h.script,h.imagePrompt].some(x=>typeof x==='string'&&x.includes(n)))
    ).map(({t,v})=>({slug:t.slug,key:t.key,version:v.id,weak:true}));
    for(const r of candidates){
      const x=refs.get(r.key);
      if(!x||r.stale||x.t.slug!==r.slug||x.v.id!==r.version||seen.has(r.slug)||s.casting?.[ep]?.[r.slug]?.include===false)continue;
      seen.add(r.slug);
      links.push({id:D.hash([ep,h.id,r.slug,r.version]),shot:h.id,slug:r.slug,version:r.version,reason:r.weak?'旧版名称匹配且有选用图，不是正式绑定':'旧镜头引用匹配当前选用版本，出演须核实'});
    }
  }
  // A shared label alone is not an identity. Never propose automatic reassignment of an image or lock.
  const protectedIds=new Set([...Object.values(s.slots||{}).map(t=>t.slug),...Object.values(s.bindings||{}).flat(),
    ...Object.values(s.casting||{}).flatMap(x=>Object.keys(x)),...(p.shots||[]).flatMap(h=>h.confirmed?h.castIds||[]:[])]);
  for(const c of cs){
    if(kind(c)!=='人物'||!c.identity&&!c.characterId)continue;
    const k=JSON.stringify(c.characterId?['id',c.characterId]:['identity',c.identity]);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(c);
  }
  for(const g of groups.values()){
    const strong=g.filter(c=>c.manual||protectedIds.has(c.slug));
    if(strong.length>1)continue;
    const root=strong[0]||g[0];
    for(const c of g){
      if(c===root||c.manual||protectedIds.has(c.slug)||c.identity&&root.identity&&c.identity!==root.identity)continue;
      if(!c.characterId&&!names(root).some(n=>names(c).includes(n)))continue;
      if((p.shots||[]).some(h=>{const ids=h.castIds||[];return ids.includes(root.slug)&&ids.includes(c.slug)}))continue;
      merges.push({id:D.hash([root.slug,c.slug]),slug:c.slug,target:root.slug,reason:c.characterId?'稳定身份编号一致':'姓名或别称与身份描述一致，核对是否同人'});
    }
  }
  const token=D.hash([p.id,ep,s.rev,s.casting,s.bindings,p.characters,p.shots,p.docs?.script,links,merges,[...refs].map(([k,x])=>[k,x.v.id])]);
  return {links,merges,token};
}
function apply(p,ep,a,ids){
  const s=p.studio,cs=new Map(D.active(p).map(c=>[c.slug,c]));
  const chosen=[...a.links,...a.merges].filter(x=>ids.includes(x.id));
  if(!ids.length||chosen.length!==ids.length)throw Error('请重新核对建议');
  for(const l of chosen){
    const c=cs.get(l.slug);
    if(l.target){
      const t=cs.get(l.target);
      c.mergedInto=t.slug;
      t.aliases=D.unique([...names(t),...names(c)]).filter(n=>n!==t.name);
      t.evidence=[...new Map([...(t.evidence||[]),...(c.evidence||[])].map(e=>[e.key||D.hash(e),e])).values()];
      t.outfits=D.unique([...D.list(t.outfits),...D.list(c.outfits)]);
    }else{
      const h=p.shots.find(x=>x.id===l.shot&&Number(x.episode||1)===ep);
      (s.bindings[bindingKey(h)]??=[]).push(c.slug);
      ((s.verified??={})[ep]??={})[c.slug]=true;
    }
  }
}

function roster(p,ep){
  const s=p.studio, cast=D.active(p), records=s.casting?.[ep]||{};
  const shots=(p.shots||[]).filter(x=>Number(x.episode||1)===ep);
  const speakers=scriptEvents(p,ep);
  const count=new Map();
  for(const c of cast)for(const n of D.unique([c.name,...D.list(c.aliases)]))count.set(n,(count.get(n)||0)+1);
  const owner=new Map();
  for(const c of cast)for(const n of D.unique([c.name,...D.list(c.aliases)]))if(count.get(n)===1)owner.set(n,c.slug);
  const approved=new Set([...Object.values(s.verified||{}).flatMap(group=>Object.keys(group).filter(k=>group[k])),
    ...Object.values(s.casting||{}).flatMap(group=>Object.keys(group).filter(k=>group[k]?.include))]);
  const rows=cast.map(c=>{
    const k=kind(c),lock=records[c.slug],ev=[...new Map((c.evidence||[]).map(e=>[e.key||D.hash(e),{...e,event:e.event||e.observed?.event||e.type,critical:e.critical??e.observed?.critical,relation:e.relation||e.observed?.relation}])).values()];
    const names=D.unique([c.name,...D.list(c.aliases)]);
    const conflict=names.some(n=>count.get(n)>1)&&!c.manual&&!s.verified?.[ep]?.[c.slug];
    const on=ev.filter(e=>['出场','对白','动作'].includes(e.event));
    const lines=on.filter(e=>e.event==='对白').length;
    const edges=ev.filter(e=>e.relation).map(e=>{
      const to=D.unique([...owner].filter(([name,id])=>id!==c.slug&&e.relation.includes(name)).map(([,id])=>id));
      return {from:c.slug,to:to.length===1?to[0]:null,label:e.relation,chapter:e.chapter,start:e.start,quote:e.quote};
    });
    const score=(on.some(e=>e.critical)?7:0)+Math.min(3,on.length)+Math.min(3,lines*2)+Math.min(2,edges.length)+Number(on.some(e=>e.event==='动作'));
    const bookGrade=k==='群体'?'D':!on.length&&!edges.length?'未知':score>=8?'S':score>=5?'A':score>=2?'B':'C';

    const reasons=[],outfits=[];
    for(const sh of shots){
      const bound=s.bindings?.[bindingKey(sh)];
      if(!(bound?bound.includes(c.slug):sh.confirmed===true&&sh.castIds?.includes(c.slug)))continue;
      reasons.push('镜头 '+sh.id);
      const outfit=require('./board').bound(p,sh,c.slug)?.look?.outfit||sh.outfitByActor?.[c.slug];
      if(typeof outfit==='string'&&outfit.trim())outfits.push(outfit.trim());
    }
    const events=names.flatMap(n=>count.get(n)===1?speakers.get(n)||[]:[]);
    const bound=reasons.length;
    for(const type of D.unique(events))reasons.push('本集剧本'+type);
    const weight=bound*2+events.reduce((sum,t)=>sum+(t==='对白'?3:1),0);
    const episodeGrade=weight>=9?'S':weight>=5?'A':weight>=2?'B':weight?'C':'未知';
    const grade=grades.includes(lock?.grade)?lock.grade:episodeGrade==='未知'?bookGrade:episodeGrade;
    const risk=!!((c.review&&!s.verified?.[ep]?.[c.slug])||conflict);
    const selected=!risk&&(lock?lock.include:grade!=='D'&&k==='人物'&&reasons.length>0);
    if(lock)reasons.unshift(lock.include?'手工入选':'手工排除');
    return {slug:c.slug,name:c.name,kind:k,episodeGrade,grade,bookGrade,risk,conflict,selected,locked:!!lock,edges,outfits:D.unique(outfits),
      priority:risk&&(reasons.length>0||names.some(n=>speakers.has(n))),why:reasons.join('、')||'无本集上镜依据',
      basis:'本集镜头 '+bound+' · 剧本事件 '+events.length+' · 全书 '+bookGrade+' · 出场 '+on.length+' · 对白 '+lines+' · 关系 '+edges.length+(on.some(e=>e.critical)?' · 关键事件':'')};
  }).sort((a,b)=>Number(b.selected)-Number(a.selected)||Number(b.priority)-Number(a.priority)||(grades.indexOf(a.grade)+6)%6-(grades.indexOf(b.grade)+6)%6);
  const byId=new Map(cast.map(c=>[c.slug,c]));
  for(const r of rows)r.formal=!!(r.kind==='人物'&&!r.risk&&(r.selected||approved.has(r.slug)||byId.get(r.slug)?.manual||r.bookGrade!=='未知'||s.verified?.[ep]?.[r.slug]));
  const ids=rows.filter(r=>r.selected).map(r=>r.slug);
  const continuity=[];
  for(let i=1;i<shots.length;i++){
    const a=shots[i-1],b=shots[i];
    if(!a.sceneId||a.sceneId!==b.sceneId||a.time!==b.time)continue;
    for(const f of ['props','outfitByActor'])if(a[f]&&b[f]&&D.hash(a[f])!==D.hash(b[f]))continuity.push(a.id+' → '+b.id+' '+(f==='props'?'道具':'服装')+'变化，请核对');
  }
  return {rows,ids,continuity,formal:rows.filter(r=>r.formal).length,ep};
}
const valid=q=>q?.gate===2&&q.jobs.length<=24;
module.exports={directions,targets,analyze,apply,bindingKey,roster,kind,grades,valid};
