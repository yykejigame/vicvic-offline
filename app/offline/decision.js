'use strict';
// Local proposal only. A decision does not perform I/O or authorize a job.
const D=require('./role-director');
const digits=x=>Number(x)||'零一二三四五六七八九十'.indexOf(x);
function decide(p,s,t,focus=[],ep=1){
  const cast=D.active(p),plan=p.studio?.plan;
  const common={projectId:p.id,episode:ep,stage:s.stage,planId:plan?.id};
  const result=(reason,operation,extra={})=>({...common,reason,operation,...extra});
  if(/^(接着刚才|继续刚才|接着上次|继续上次|回到刚才)(的|那个|计划|任务|的计划|的任务)?[。！!]*$/.test(t))
    return result('RESUME_PENDING','resume');
  if(/(?:镜头|分镜|第.+镜)/.test(t)&&/构图/.test(t)&&/调整|改|换/.test(t)){
    const matches=[...t.matchAll(/(?:第|镜头|分镜)\s*([一二三四五六七八九十\d]+)\s*(?:个)?(?:镜头|镜|分镜)?/g)];
    const index=digits(matches[0]?.[1]);
    const targets=(p.shots||[]).filter(x=>Number(x.episode||1)===ep);
    const shot=targets[index-1];
    const change=t.match(/(?:构图(?:调整|换|改)?(?:成|为|用|[：:])|(?:调整|换|改)(?:成|为))([^，,。；;\n]{1,140})/)?.[1]?.trim();
    if(/别改|不改|不要改|不调整|不要调整/.test(t))return result('NEGATED','hold');
    if(!shot?.id||matches.length!==1||!change||/其他|其余|全部|重做|生成|删除|[、和至-]/.test(change)||/\d+\s*[,、和至-]\s*\d+/.test(t))
      return result('NEED_SHOT','askShot');
    return result('ONE_SHOT','shot',{target:shot.id,index,change});
  }
  if(/(?:不要|不用|别|先不|暂不)(?:再|重新)?(?:生成|重绘|画|做|执行|出图)/.test(t)&&
      !/只(?:给|补|改|画)|而是|改为/.test(t)){
    if(/预览/.test(t)&&!/不要预览|不用预览/.test(t))return result('PREVIEW_ONLY','preview',{text:t.replace(/(?:不要|不用|别|先不|暂不)(?:再|重新)?(?:生成|重绘|画|做|执行|出图)/g,'')});
    if(/看|查/.test(t))return result('READ_ONLY','view');
    if(/^(先别生成|不要生成|先不生成)$/.test(t))return result('NEGATED','hold');
  }
  const combined=/先.*看.*(?:再|然后|之后)/.test(t);
  if(combined&&/全员|全部角色|所有角色|每人|每个角色|每位角色/.test(t)&&/角度|服装|三视图/.test(t))
    return result('SHOW_BEFORE_PREVIEW','combined',{text:t});
  if(/不是.+(?:而是|是)/.test(t)&&/角色|角度|服装|定妆|重画|重绘/.test(t)){
    const revised=t.replace(/不是.+?(?:而是|是)/,'');
    const ids=cast.filter(c=>revised.includes(c.name)).map(c=>c.slug);
    if(ids.length===1)return result('CORRECTED_TARGET',/重画|重绘|改|换|生成/.test(revised)?'preview':'view',{text:revised,ids});
    return result('NEED_PERSON','ask');
  }
  if(/^(?:只改|只换|只给)/.test(t)&&/保留其他|其余不变/.test(t)){
    const ids=cast.filter(c=>t.includes(c.name)).map(c=>c.slug);
    if(!ids.length&&focus.length===1)ids.push(focus[0]);
    return ids.length===1?result('ONE_ROLE','preview',{ids,text:t}):result('NEED_PERSON','ask');
  }
  return result('ROUTE_EXISTING','route');
}
function report(p,s,kind,reason,ep){
  const q=kind==='character'?p.studio?.plan:null;
  const jobs=q?.jobs||[];
  const count=f=>jobs.filter(f).length;
  return {projectId:p.id,episode:ep,stage:s.stage,reason,operation:kind,
    planId:q?.id,state:q?.state,modelKey:q?.modelKey||p.modelPrefs?.imageModelKey,
    total:jobs.length,reuse:count(j=>j.status==='reuse'),missing:count(j=>j.missing),
    failed:count(j=>j.status==='failed'),waiting:count(j=>j.status==='waiting'),
    targets:[...new Set(jobs.map(j=>j.slug))],anchors:[...new Set(jobs.map(j=>j.anchorId).filter(Boolean))],
    stale:(p.shots||[]).filter(x=>x.roleStale||p.reviewShots?.[x.id]).map(x=>x.id),
    blockers:[...new Set((q?.issues||[]).map(x=>/参考图|参考素材/.test(x)?'REFERENCE':/模型/.test(x)?'MODEL':'REVIEW'))],
    confirmation:q?.state==='preview'};
}
module.exports={decide,report};
