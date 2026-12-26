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
  const q=kind==='character'&&require('./casting').valid(p.studio?.plan)&&p.studio.plan.episode===ep?p.studio?.plan:null;
  const jobs=q?.jobs||[];
  const count=f=>jobs.filter(f).length;
  return {projectId:p.id,episode:ep,stage:s.stage,reason,operation:kind,
    planId:q?.id,state:q?.state,modelKey:q?.modelKey||p.modelPrefs?.imageModelKey,
    total:jobs.length,reuse:count(j=>j.status==='reuse'),missing:count(j=>j.missing),
    failed:count(j=>j.status==='failed'),waiting:count(j=>j.status==='waiting'),
    targets:[...new Set(jobs.map(j=>j.slug))],anchors:[...new Set(jobs.map(j=>j.anchorId).filter(Boolean))],
    stale:(p.shots||[]).filter(x=>x.roleStale||p.reviewShots?.[x.id]).map(x=>x.id),
    blockers:[...new Set((q?.issues||[]).map(x=>/参考图|参考素材/.test(x)?'REFERENCE':/模型/.test(x)?'MODEL':'REVIEW'))],
    confirmation:q?.state==='preview'&&q.batches===1&&!q.issues.length&&!q.modelChanged};
}
module.exports={decide,report};

// A continuation prefix describes context, not permission to run a prior job.
module.exports.wardrobe=function(t,cast,prior,focus){
  if(/^(?:只看|查看|仅查看|只想看|看看角色图)/.test(t)&&!/再|然后/.test(t))return;
  if(/(?:梳理|继续|接着).*(?:角色|人物)/.test(t)&&/重做|重新生成|重绘/.test(t)&&!/服|套|造型|衣|角度|全书|原著/.test(t))
    return {ask:'要重绘基础照，还是给现有角色设计多套服装？请指定人物和范围。'};
  const follow=prior&&/^(?:再加|增加|改为|改成|每套|各套|正面|侧面|背面|多角度|只补缺|强制重绘|用现有角色)/.test(t);
  if(!follow&&(!/衣服|服装|造型|换装|套|服饰|西装|礼服/.test(t)||
     !/重新|重画|重绘|换|做|生成|改|补缺|几套|多套|多服装/.test(t)))return;
  if(/^(?:查看|只看|仅看|先看.*再|看看角色图)|按原著|配对|一对一|分别搭配|分别生成|不是.+而是|表情/.test(t))return;
  if(/(?:不要|别|不用|不想|先不)(?:再|重新)?(?:换|改|生成|重绘|做)/.test(t)&&!/只改|只换|只补|预览|先看/.test(t))return {ask:'未更改计划。'};
  if(/先.*(?:全书|原著).*(提取|补全)|先补全全书/.test(t))return {ask:'请在角色库核对原文，确认提取全书人物后再预览造型。'};
  if(/(?:先别|不要|别|不必|不用)(?:做|改|换|重绘|画|生成)?(?:多套|多服装|多角度)/.test(t)&&!/只改|只换|改为/.test(t))return {ask:'请确认要保留的造型和角度，暂不更改计划。'};
  const spec=D.parse(t.replace(/侧面/g,'左侧'),cast);
  const group=/多(?:个|名|位)?(?:角色|人物)|各(?:个|位)?角色|大家|现有角色/.test(t);
  if(!follow&&!group&&!spec.ids.length&&!/只改服装|只换衣服/.test(t)){
    if(/梳理|继续|接着/.test(t))return {ask:'要用现有角色还是先补全全书人物？请指定换装范围。'};
    return;
  }
  if(spec.reset||spec.issues.some(x=>!x.includes('请指定')&&!x.includes('未识别')))return {ask:'请先核对人物与服装配对。'};
  const ids=spec.ids.length?spec.ids:follow?prior.ids:group?cast.map(c=>c.slug):focus;
  if(!ids.length||new Set(ids).size!==ids.length)return {ask:'请选择要换装的人物。'};
  if(ids.length>1&&/分别|各自/.test(t)&&spec.outfits.length>1)
    return {ask:'请在角色库使用配对模式逐行指定人物与服装，不会自动交叉组合。'};
  const count=t.match(/(\d+|[一二两三四五六七八九十])套/);
  const n=count?(count[1]==='两'?2:digits(count[1])):0;
  if(count&&!(n>0&&n<=12))return {ask:'请指定 1 至 12 套服装，更多造型请分批预览。'};
  const defaults=['日常装','职业装','礼服','运动装','休闲装','正装','旅行装','晚装','制服','风衣','古装','便装'];
  let outfits=follow&&!spec.outfits.length?[...prior.outfits]:spec.outfits.slice();
  if(n)outfits=[...new Set([...outfits,...defaults])].slice(0,n);
  if(!outfits.length)outfits=defaults.slice(0,/只换一|单套/.test(t)?1:2);
  const angles=spec.angles.length?spec.angles:follow?prior.angles:require('./casting').directions.slice();
  return {series:spec.series,all:!!(spec.all||group&&!follow),ids,outfits,angles,combine:'cross',wardrobe:true,
    mode:/只补|补缺|精确补/.test(t)?'fill':follow&&!/强制|重绘/.test(t)?prior.mode:'redraw',
    note:'仅改服装与指定角度，保留脸型、人物身份和其他细节'};
};
