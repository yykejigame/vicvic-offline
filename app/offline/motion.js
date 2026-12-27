'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const Scope=require('./project-scope');
const Transport=require('./motion-transport'),Quality=require('./motion-review');
const {sha,check,compose,camera,mood}=require('./motion-plan');
const processing=new Set(['submitting','waiting','downloading','checking']);
const title={submitting:'正在提交',waiting:'模型生成中',downloading:'下载视频',checking:'本机逐段检查',ready:'视频候选',hold:'等待核实',failed:'生成失败'};
const key=s=>JSON.stringify([Number(s.episode||1),s.id]);
function create(api,helpers={}){
  const tickets=new Map(),live=new Set();
  const scope=()=>Scope.current()||{};
  const who=(p,ep)=>sha([Scope.boot,scope().w,scope().active?.epoch,p.id,ep]);
  const jobs=(p,ep)=>(p?.motionStudio?.jobs||[]).filter(x=>!ep||x.episode===ep);
  const busy=(p,ep)=>jobs(p,ep).some(j=>live.has(j.id));
  const receipts=ctx=>ctx.db.data.motionReceipts||{};
  const toUI=(ctx,url)=>url?ctx.baseUrl+new URL(url).pathname:'';
  const state=(ctx,j)=>{
    const interrupted=processing.has(j.state)&&!live.has(j.id);
    const status=interrupted?'hold':j.state;
    const remote=receipts(ctx)[j.id];
    return {id:j.id,state:status,label:title[status],created:j.created,plan:j.plan,progressAt:j.updated,
      note:interrupted?'任务中断。仅查询已受理的原任务，不会重新提交。':j.note,
      canResume:status==='hold'&&!!remote,quality:j.quality,url:toUI(ctx,j.url),outputHash:j.outputHash,
      selected:!!j.selected,stale:!!j.stale};
  };
  function inventory(p,ep){
    const list=[],lib=p.direction||{};
    const shots=(p.shots||[]).filter(s=>Number(s.episode||1)===ep);
    for(const [index,s] of shots.entries()){
      const r=lib.records?.[key(s)];
      const show=(v,kind,plan)=>{
        const id=kind+':'+v.id;
        if(!v.url||!v.id||list.some(x=>x.id===id))return;
        if(plan&&(plan.episode!==ep||plan.projectId!==p.id||plan.shotId!==s.id))return;
        list.push({id,number:index+1,kind,shotId:s.id,value:v,plan,style:plan?.art?.label||''});
      };
      for(const c of [...(lib.candidates||[])].reverse()){
        if(c.key!==key(s)||c.status!=='success'||!r||r.review||c.record!==r.id||!c.plan||!c.outputHash)continue;
        if(helpers.matchesStyle&&!helpers.matchesStyle(p,s,r,c))continue;
        if(c.plan.actors?.some(a=>a.versions.some((v,i)=>{
          const slot=p.studio?.slots?.[[a.faceKey,a.bodyKey][i]];
          return slot?.selected!==v||!slot.versions?.some(x=>x.id===v&&x.status==='success'&&!x.stale);
        })))continue;
        show(c,'candidate',c.plan);
      }
      for(const a of p.assets?.image||[]){
        if(Number(a.episode||1)===ep&&a.groupKey===s.id&&a.status==='ready'&&!a.meta?.stale&&!s.roleStale)show(a,'frame',a.meta?.direction);
      }
    }
    return list;
  }
  function read(ctx,item){
    const file=api.mediaFileFromUrl(ctx,item.value.url);
    check(file&&path.dirname(file)===ctx.mediaDir&&fs.existsSync(file),'本机关键帧缺失');
    const stat=fs.lstatSync(file);
    check(stat.isFile()&&stat.size>0&&stat.size<=20*1024*1024,'关键帧文件无效或超过 20 MB');
    const buffer=fs.readFileSync(file),hash=sha(buffer);
    check(!item.value.outputHash||hash===item.value.outputHash,'参考文件已变化，请重新核对');
    const mime=buffer[0]===255&&buffer[1]===216?'image/jpeg':buffer.subarray(1,4).toString()==='PNG'?'image/png':
      buffer.toString('ascii',8,12)==='WEBP'?'image/webp':'';
    check(mime,'请选择 JPEG、PNG 或 WebP 图片');
    if(process.versions.electron){
      const img=require('electron').nativeImage.createFromBuffer(buffer);
      const {width,height}=img.getSize();
      check(!img.isEmpty()&&Math.min(width,height)>=240&&Math.max(width,height)<=8000&&Math.max(width,height)/Math.min(width,height)<=8,'关键帧分辨率或宽高比不适用');
    }
    return {buffer,mime,hash,file};
  }
  function profiles(cfg){
    return api.getDramaModelOptions(cfg).video.map(m=>{
      const p=api.resolveVideoProfile(cfg,m.key);
      return {key:m.key,label:m.label,...Transport.capability(p)};
    });
  }
  function profile(cfg,k){
    const cap=profiles(cfg).find(p=>p.key===k);
    check(cap?.ok,cap?.reason||'请重新选择视频配置');
    const setting=api.resolveVideoProfile(cfg,k);
    return {cap,setting,fingerprint:sha(setting)};
  }
  function prepare(ctx,cfg,p,ep,d){
    const {cap,setting,fingerprint}=profile(cfg,d.modelKey);
    const list=inventory(p,ep),start=list.find(x=>x.id===d.first),end=d.last&&list.find(x=>x.id===d.last);
    check(start&&(!d.last||end),'关键帧不存在或不属于本集');
    check(!end||start.number<end.number,'请按镜头先后选择起止帧');
    const pair=d.mode==='pair';
    check(pair||d.mode==='first','请选择首帧或首尾帧模式');
    check(!pair||cap.pairs&&end,'本配置仅支持首帧或缺少尾图，禁止静默降级');
    const choice=[start,...end?[end]:[]],assets=choice.map(x=>read(ctx,x));
    check(assets.length===1||assets[0].hash!==assets[1].hash,'首尾帧内容相同');
    const refs=choice.map((x,i)=>({id:x.id,shotId:x.shotId,number:x.number,hash:assets[i].hash,
      role:i?(pair?'last_frame':'guide_only'):'first_frame'}));
    const plan={projectId:p.id,episode:ep,modelKey:cap.key,model:cap.model,mode:d.mode,refs,
      ...compose(start,end,d,cap),submittedImages:pair?2:1,outputs:1};
    if(end&&end.number!==start.number+1)plan.warnings.push('跨越中间分镜，请核对动作连续性');
    const digest=sha([plan,fingerprint,p.studio?.rev,p.artDirection?.rev,choice.map(x=>x.plan?.source)]);
    return {plan,assets:assets.slice(0,plan.submittedImages),digest,setting,fingerprint};
  }
  function block(p){
    return busy(p)||p.generating||helpers.directing?.(p)||
      [p.studio?.plan,p.studio?.book].some(q=>q&&['running','cancelling','paused'].includes(q.state));
  }
  async function perform(ctx,p,job,prepared,existing){
    const {plan,setting,assets}=prepared;
    const persist=()=>{job.updated=Date.now();ctx.db.save(true)};
    const stage=s=>{job.state=s;persist()};
    live.add(job.id);
    try{
      const buffer=await Transport.run({profile:setting,plan,refs:assets,existing,
        isPublic:api.isRemotePublicUrl,onStage:stage,
        onReceipt:id=>{(ctx.db.data.motionReceipts??={})[job.id]=id;stage('waiting')}});
      const media=api.saveMedia(ctx,buffer,'video/mp4','motion');
      job.url=media.url;job.outputHash=sha(buffer);
      stage('checking');
      job.quality=await Quality.inspect(api.mediaFileFromUrl(ctx,media.url),assets[0].file,assets[1]?.file,plan);
      const current=inventory(p,job.episode);
      job.stale=plan.refs.some(ref=>{
        const item=current.find(t=>t.id===ref.id);
        try{return !item||read(ctx,item).hash!==ref.hash}catch{return true}
      });
      job.note=job.stale?'参考已更新，保留为历史候选。':'候选已保存，未改动正式分镜。';
      stage('ready');
    }catch(e){
      job.state=e.kind==='failed'?'failed':'hold';
      job.note=e.userMessage||(receipts(ctx)[job.id]?'未取得结果。只可查询原任务。':'提交结果不明，请先核对服务端记录，勿重复提交。');
      try{persist()}catch{job.note='本地保存失败。请核对原任务，勿重复提交。'}
    }finally{live.delete(job.id)}
  }
  function endpoint(ctx,cfg,p,b){
    const ep=scope().ep||1;
    check(p.id===b.projectId&&Number(b.episode)===ep,'项目或集数已变化');
    const owner=who(p,ep),history=jobs(p,ep);
    if(b.action==='motionList'){
      const sources=inventory(p,ep).map(x=>({id:x.id,number:x.number,kind:x.kind,style:x.style,url:toUI(ctx,x.value.url)}));
      return {sources,models:profiles(cfg),preferred:api.getDramaPrefs(ctx.db,cfg).videoModelKey,camera,mood,busy:busy(p),jobs:history.slice(-20).reverse().map(j=>state(ctx,j))};
    }
    if(b.action==='motionStatus'){
      const j=history.find(x=>x.id===b.jobId);
      check(j,'本集未找到该任务');return state(ctx,j);
    }
    check(!scope().foreign,'请先切换到目标项目和集数');
    if(b.action==='motionPreview'){
      const d=b.draft||{},out=prepare(ctx,cfg,p,ep,d),token=randomUUID();
      for(const [k,t] of tickets)if(t.owner===owner||t.until<Date.now())tickets.delete(k);
      tickets.set(token,{owner,until:Date.now()+600000,draft:d,digest:out.digest});
      return {token,plan:out.plan};
    }
    check(b.confirm===true,'需要单独确认');
    check(!block(p),'项目有任务正在处理');
    if(b.action==='motionRefresh'){
      const j=history.find(x=>x.id===b.jobId);
      const id=j&&receipts(ctx)[j.id];
      check(j&&id&&state(ctx,j).canResume,'没有可查询的原任务');
      const current=profile(cfg,j.plan.modelKey);
      check(current.fingerprint===j.fingerprint,'服务配置已变，请恢复原配置后查询');
      const sources=inventory(p,ep);
      const assets=j.plan.refs.slice(0,j.plan.submittedImages).map(ref=>{
        const item=sources.find(x=>x.id===ref.id);
        if(!item)return {};
        try{const a=read(ctx,item);return a.hash===ref.hash?a:{}}catch{return {}}
      });
      j.note='仅恢复查询，未重新提交';j.state='waiting';ctx.db.save(true);
      void perform(ctx,p,j,{setting:current.setting,plan:j.plan,assets},id);
      return state(ctx,j);
    }
    if(b.action==='motionSelect'){
      const j=history.find(x=>x.id===b.jobId);
      check(j?.state==='ready'&&!j.stale&&b.reviewed===true,'请逐段核对可播放的候选');
      const file=api.mediaFileFromUrl(ctx,j.url);
      check(file&&fs.existsSync(file)&&sha(fs.readFileSync(file))===j.outputHash,'视频已变化');
      const current=inventory(p,ep);
      for(const ref of j.plan.refs){
        const item=current.find(x=>x.id===ref.id);
        check(item&&read(ctx,item).hash===ref.hash,'引用已过期，请重新核对');
      }
      for(const x of history)if(x.plan.refs[0].shotId===j.plan.refs[0].shotId)x.selected=x===j;
      ctx.db.save(true);return state(ctx,j);
    }
    check(b.action==='motionGenerate','未知动态操作');
    const t=tickets.get(b.token);
    check(t&&t.owner===owner&&t.until>Date.now(),'预览已失效，请重新核对');
    tickets.delete(b.token);
    const out=prepare(ctx,cfg,p,ep,t.draft);
    check(out.digest===t.digest,'素材或配置已变化，未提交');
    check(!out.plan.warnings.length||b.accept===true,'请核对连续性提示');
    check(!history.some(j=>state(ctx,j).state==='hold'),'存在待核实任务，禁止重复提交');
    check(!history.some(j=>j.digest===t.digest&&j.state==='ready')||b.newTake===true,'相同方案已有视频，请优先查看');
    const job={id:randomUUID(),state:'submitting',created:Date.now(),episode:ep,plan:out.plan,
      fingerprint:out.fingerprint,digest:out.digest,note:'仅提交一次，不自动重试'};
    (p.motionStudio??={jobs:[]}).jobs.push(job);
    // The attempt is durable BEFORE the only network submission.
    try{ctx.db.save(true)}catch(e){p.motionStudio.jobs.pop();throw e}
    void perform(ctx,p,job,out);
    return state(ctx,job);
  }
  function chat(ctx,cfg,p,t){
    if(!p||t.length>190||!/真实动态|连续动作|动态视频|动态质检|动态图生视频|动作时间线|视频候选|首尾帧|幻灯片感/.test(t))return;
    const ep=scope().ep||1,latest=jobs(p,ep).at(-1);
    const prefix=p.title+' · 第 '+ep+' 集 · ';
    if(latest&&/查看|质检|进度|成功|好了|怎样|怎么样|状态|候选/.test(t)){
      const st=state(ctx,latest);
      return prefix+st.label+'。'+(st.quality?.flags?.join('；')||st.note)+' 打开「真实动态」查看视频和分段检查。';
    }
    const total=inventory(p,ep).length;
    return prefix+'可用画面 '+total+' 张。打开「真实动态」，选首尾帧和动作时间线，预览后单独确认 1 次。此消息未提交生成。';
  }
  return {endpoint,chat,busy};
}
module.exports={create};
