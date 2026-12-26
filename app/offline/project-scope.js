'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const {randomUUID}=require('node:crypto');
const local=new AsyncLocalStorage();
const current=()=>local.getStore();
const boot=randomUUID(),locks=new Set();
function dialog(session,value){
  const w=current()?.w||'w:default';
  if(!session)return;
  if(w==='w:default'){
    if(value)session.dialog=value;
    return session.dialog;
  }
  if(value)(session.dialogs??={})[w]=value;
  return session.dialogs?.[w];
}
const key=(id,ep)=>'project:'+id+':'+ep;
const norm=s=>String(s||'').normalize('NFKC').replace(/[\s:《》]/g,'').toLowerCase();
function named(projects,text){
  if(text.length>280||/\n|^第.+章/.test(text))return {};
  if(/ · [a-f0-9-]{36}$/.test(text))return {};
  const selection=text.match(/^继续制作 (drama_[a-z0-9]+)$/i);
  if(selection)return projects[selection[1]]?{project:projects[selection[1]],change:true,command:''}:{error:'项目已失效'};
  const all=Object.values(projects).filter(p=>norm(p.title));
  const hits=new Set(),negative=new Set();
  let unknown=false;
  const compact=text.normalize('NFKC').replace(/[\s:]/g,'');
  const names=all.sort((a,b)=>norm(b.title).length-norm(a.title).length);
  function match(title,neg){
    const n=norm(title);
    const exact=names.filter(p=>norm(p.title)===n);
    const list=exact.length?exact:names.filter(p=>norm(p.title).includes(n));
    if(!list.length&&!neg)unknown=true;
    for(const p of list)(neg?negative:hits).add(p);
    if(!exact.length&&!neg)unknown=true;
  }
  let rest=compact.replace(/(不是|不要|别选)?《([^》]+)》/g,(_,no,title)=>{match(title,no);return '#'});
  const clean=rest;
  for(const p of names){
    const title=String(p.title).normalize('NFKC').replace(/[\s:]/g,'');
    if(!title||!rest.includes(title))continue;
    const re=new RegExp('(不是|不要|别选)?'+title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g');
    rest=rest.replace(re,(_,no)=>{match(title,no);return '#'});
  }
  if(!hits.size&&!unknown&&!negative.size){
    const m=clean.match(/^(?:请)?(?:切换到|切到|继续制作|我说的是|查看|为|给)(.+?)(?:的?(?:角色图|角色|人物|视频|分镜|封面|成片|剧本|重新生成).*)?$/);
    if(m&&!/^(?:当前|本剧|这个|这部|全部|全员|所有|每|我|角色|人物|定妆|图片|故事|分集|剧本|画风|场景|视频|成片|关键帧|分镜|封面|进度|最新|生成|计划|第)/.test(m[1])&&
       (/^(?:切|继续制作|我说的是)/.test(clean)||names.some(p=>norm(p.title).includes(norm(m[1])))||/^查看.+的(?:角色|视频|分镜)/.test(clean)))match(m[1]);
  }
  for(const p of negative)hits.delete(p);
  if(unknown||hits.size>1||negative.size&&!hits.size)return {error:hits.size?'请选择项目':'未找到明确项目，请核对片名或确认新建',choices:[...hits]};
  if(!hits.size){
    if(/^(为|给).+?(这部剧|这部短剧|项目|短剧)(?:的|重新|生成|查看)/.test(clean))return {error:'未找到明确项目，请核对片名或确认新建'};
    return {};
  }
  const project=[...hits][0];
  const change=/切到|切换到|继续制作|^继续#/.test(rest)&&!/不要切|别切|不切/.test(rest);
  const command=rest.replace(/(?:不是|而是|我说的是|切换到|切到|继续制作|继续|为|给)?#的?/g,'').replace(/^[，,。]+|[，,。]+$/g,'').replace(/^[，,。]*查看[，,。]+/,'查看');
  if(!command&&!change)return {error:'请选择项目',choices:[project]};
  return {project,change,command};
}
function recover(p,ep,valid){
  const script=p.docs?.script?.find(d=>Number(d.episode||1)===ep&&d.status==='ready')?.content||'';
  const ready=k=>(p.assets?.[k]||[]).filter(a=>Number(a.episode||1)===ep&&a.status==='ready'&&valid(a.url)).length;
  const shots=(p.shots||[]).filter(x=>Number(x.episode||1)===ep);
  const full=k=>shots.length&&shots.every(sh=>(p.assets?.[k]||[]).some(a=>
    Number(a.episode||1)===ep&&a.groupKey===sh.id&&a.status==='ready'&&valid(a.url)));
  const stage=full('clip')&&ready('cut')?'cover':full('clip')?'cut':full('image')?'video':ready('image')?'shots':
    script&&p.settings?.style&&p.characters?.length?'characters':'review';
  return {projectId:p.id,episode:ep,stage,recovered:true,sourceText:p.sourceText||'',
    plan:structuredClone({title:p.title,genre:p.genre,synopsis:p.synopsis,episodeScript:script,...p.settings,characters:p.characters||[],scenes:p.scenes||[],shots})};
}
function bind(ctx,req,body={},mode='',valid=()=>false){
  const d=ctx.db.data,ss=d.dramaSessions;
  const wid=String(body.windowId||req.headers['x-vic-window']||'default');
  if(!/^[\w-]{1,80}$/.test(wid))return {error:'窗口已过期'};
  const w='w:'+wid;
  const active=d.projectWindows?.[w]||d.lastProjectScope||{id:ss[106]?.projectId,ep:1};
  if(['state','history','chat'].includes(mode)&&wid!=='default'&&!d.projectWindows?.[w]&&active.id)
    (d.projectWindows??={})[w]={...active};
  const text=String(body.message||'').trim();
  if(body.expectedEpoch&&mode!=='history'&&mode!=='state'&&mode!=='status'&&body.expectedEpoch!==active.epoch)
    return {error:'窗口已切换，请刷新后继续'};
  const fresh=mode==='chat'&&/^新建故事[：:]\s*\S/.test(text);
  if(fresh){
    const draft='draft:'+randomUUID();
    const s={w,ep:1,k:draft,sk:draft,command:text.replace(/^新建故事[：:]\s*/,''),fresh:true,active};
    local.enterWith(s);
    return s;
  }
  const target=mode==='chat'&&(!body.dialog||body.dialog.type==='input')?named(d.dramas,text):{};
  if(target.error)return target;
  if(body.pid&&body.projectId&&body.pid!==body.projectId)return {error:'项目编号冲突'};
  const explicit=body.projectId||body.pid;
  const id=explicit||target.project?.id||active.id;
  const ep=Number(body.episode??(id===active.id?active.ep:1));
  const p=d.dramas[id];
  const stale={error:'项目或集数已变化，请重新选择项目'};
  if((id&&(!p||p.id!==id))||target.project&&target.project.id!==id||!Number.isSafeInteger(ep)||ep<1||ep>Number(p?.episodeCount||1))return stale;
  const change=mode==='switch'||target.change;
  if(mode==='switch'&&(!explicit||!p))return stale;
  const foreign=id!==active.id||ep!==active.ep;
  if(mode==='chat'&&(body.dialog?.projectId&&body.dialog.projectId!==id||body.dialog?.type==='action'&&foreign||
     body.expectedProjectId&&body.expectedProjectId!==active.id||foreign&&!target.project&&!change&&!/^(查看|看看)/.test(text)))return stale;
  const legacy=ep===1&&ss[106]?.projectId===id;
  const k=id?key(id,ep):active.draft||'106';
  const sk=legacy&&id?'106':k;
  const sess=ss[sk]||(p?recover(p,ep,valid):null);
  if(sess&&sess.projectId!==id&&id)return stale;
  if(mode==='roles'&&body.action!=='open'&&body.expectedProjectId&&body.expectedProjectId!==active.id)return stale;
  if(mode==='roles'&&foreign&&body.windowId&&['confirm','retry','resume','scan','retryBook','resumeBook'].includes(body.action))return {error:'请先在对话中继续该项目，再确认执行'};
  if(mode==='chat'&&foreign&&!change&&/确认|执行|提取|扫描|重试|取消|暂停/.test(target.command||text))return stale;
  const s={id,ep,p,k,sk,sess,w,boot,foreign,change,command:target.command,active};
  if(mode==='chat'&&id&&text!=='暂不选择'){
    if(locks.has(k))return {error:'项目正在处理上次请求，请稍后重试'};
    locks.add(k);
    s.unlock=()=>{if(s.released)return;s.released=true;locks.delete(k)};
  }
  if(mode==='chat'&&d.pendingTargets?.[w]&&!target.project&&!change&&
      /^(第|就第|继续|下一步|确认执行|重试角色|只换|再画|重新生成|他们|她们)/.test(text)){
    s.unlock?.();
    return {error:'请先通过“在对话中继续”选择刚才查看的项目。'};
  }
  if(mode==='chat'&&target.project&&foreign&&!change)(d.pendingTargets??={})[w]=id;
  if(change||mode==='chat'&&target.project&&!foreign)delete d.pendingTargets?.[w];
  if(mode==='chat'||change){
    if(sess&&!ss[sk])ss[sk]=sess;
    if(change)activate(d,s);
  }
  local.enterWith(s);
  return s;
}
function activate(d,s){
  const pointer={id:s.id,ep:s.ep,draft:s.draft,epoch:randomUUID()};
  (d.projectWindows??={})[s.w]=pointer;
  d.lastProjectScope=pointer;
}
function history(d,s){
  if(!s.id)return d.agentHistory[s.k]||[];
  return d.agentHistory[s.k]||(d.agentHistory[106]||[]).filter(m=>{
    const c=m.meta?.dramaCard;
    return c?.projectId===s.id&&Number(c.focus?.episode||c.episode||1)===s.ep;
  });
}
module.exports={bind,current,dialog,activate,history,key,boot};
