'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const Scope=require('./project-scope');
const Transport=require('./motion-transport'),Quality=require('./motion-review');
const {sha,check,compose,camera,mood}=require('./motion-plan');
const processing=new Set(['submitting','waiting','downloading','checking']);
const title={submitting:'正在提交',waiting:'模型生成中',downloading:'下载视频',checking:'本机逐段检查',ready:'视频候选',hold:'等待核实',failed:'生成失败'};
const key=s=>JSON.stringify([Number(s.episode||1),s.id]);
const Guard=require('./cast-guard');
const Score=require('./dialogue-score'),Lip=require('./dialogue-review');
function create(api,helpers={}){
  const speechStudio=require('./dialogue-studio').create(api);
  const tickets=new Map(),live=new Set();
  const scope=()=>Scope.current()||{};
  const who=(p,ep)=>sha([Scope.boot,scope().w,scope().active?.epoch,p.id,ep]);
  const jobs=(p,ep)=>(p?.motionStudio?.jobs||[]).filter(x=>!ep||x.episode===ep);
  const busy=(p,ep)=>jobs(p,ep).some(j=>live.has(j.id))||speechStudio.saving(p);
  const receipts=ctx=>ctx.db.data.motionReceipts||{};
  const toUI=(ctx,url)=>url?ctx.baseUrl+new URL(url).pathname:'';
  const state=(ctx,j)=>{
    const interrupted=processing.has(j.state)&&!live.has(j.id);
    const local=j.plan.speech?.mode==='local';
    const status=interrupted?(local?'failed':'hold'):j.state;
    const remote=receipts(ctx)[j.id];
    return {id:j.id,state:status,label:local&&status==='submitting'?'本机口型预演中':title[status],created:j.created,plan:j.plan,progressAt:j.updated,
      note:interrupted?(local?'本机处理被中断，原片保留。':'任务中断。仅查询已受理的原任务，不会重新提交。'):j.note,
      canResume:status==='hold'&&!!remote,quality:j.quality,url:toUI(ctx,j.url),outputHash:j.outputHash,
      correction:j.correction,selected:!!j.selected,stale:!!j.stale,drive:j.drive,lip:j.lip,integrity:j.integrity};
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
      for(const f of (p.pipeline?.frames||[])){
        if(f.ep===ep&&f.shotId===s.id&&f.outputHash)show(f,'pipeline',f.plan);
      }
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
    const list=inventory(p,ep),start=list.find(x=>x.id===d.first),end=d.last&&list.find(x=>x.id===d.last);
    if(d.speech?.mode==='local'){
      const src=jobs(p,ep).find(j=>j.id===d.sourceJob);
      check(src?.plan.refs[0].id===d.first,'底片与演员分镜不匹配');
      const local=speechStudio.localPlan(ctx,p,ep,src,d);
      const assets=local.plan.refs.map(r=>{
        const x=list.find(t=>t.id===r.id);
        check(x,'原镜头已过期');
        const ref=read(ctx,x);check(ref.hash===r.hash,'原帧已变化');
        return ref;
      });
      return {...local,assets};
    }
    const {cap,setting,fingerprint}=profile(cfg,d.modelKey);
    check(start&&(!d.last||end),'关键帧不存在或不属于本集');
    check(!end||start.number<end.number,'请按镜头先后选择起止帧');
    const pair=d.mode==='pair';
    check(d.speech?.mode!=='reference'||!pair,'参考音频不能与首尾帧混用，请选择单图参考');
    check(pair||d.mode==='first','请选择首帧或首尾帧模式');
    check(!pair||cap.pairs&&end,'本配置仅支持首帧或缺少尾图，禁止静默降级');
    const choice=[start,...end?[end]:[]],assets=choice.map(x=>read(ctx,x));
    check(assets.length===1||assets[0].hash!==assets[1].hash,'首尾帧内容相同');
    const refs=choice.map((x,i)=>({id:x.id,shotId:x.shotId,number:x.number,hash:assets[i].hash,
      role:i?(pair?'last_frame':'guide_only'):'first_frame'}));
    const speech=speechStudio.resolve(ctx,p,ep,d,start,Number(d.seconds??8));
    check(!speech?.layers.length,'云端生成仅接收对白与画面，请在本机分轨混音');
    if(speech?.mode==='reference')refs[0].role='reference_image';
    const audioCount=Transport.speechMedia(setting,speech).length;
    const plan={projectId:p.id,episode:ep,modelKey:cap.key,model:cap.model,mode:d.mode,refs,speech,audioCount,
      ...compose(start,end,d,cap,speech),submittedImages:pair?2:1,outputs:1};
    if(speech?.mode==='native')plan.warnings.push('原生对白由模型生成声音。选用的干声仅供计时，不发送、不保证原音色。');
    if(speech?.mode==='reference')plan.warnings.push('音频参考使用已配置的受限链接与单张参考图，不锁定首尾帧。');
    if(end&&end.number!==start.number+1)plan.warnings.push('跨越中间分镜，请核对动作连续性');
    const digest=sha([plan,fingerprint,p.studio?.rev,p.artDirection?.rev,speech?speechStudio.version(p):null,choice.map(x=>x.plan?.source)]);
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
      if(job.requiresGuard&&!existing&&plan.people?.length&&(plan.mode==='pair'||plan.speech)){
        const opening=assets[0].file,closing=plan.mode==='pair'?assets[1].file:opening;
        const count=plan.people.length;
        const speaker=plan.speech?.cast.findIndex(a=>a.slug===plan.speech.lines[0]?.slug);
        job.pins=await Guard.compare(opening,closing,count,{still:true,speaker});
        if(opening!==closing&&speaker!=null&&!job.pins.stop)
          job.pins=await Guard.compare(opening,opening,count,{still:true,speaker});
        if(job.pins.stop){
          job.note='首帧人数或首尾外观不匹配，未提交视频。'+job.pins.reasons.join('；');
          stage('failed');return;
        }
      }
      const rendered=plan.speech?.mode==='local'?await speechStudio.perform(ctx,p,job.episode,prepared):null;
      if(rendered)job.drive=rendered.stats;
      const buffer=rendered?rendered.buffer:await Transport.run({profile:setting,plan,refs:assets,existing,
        isPublic:api.isRemotePublicUrl,onStage:stage,
        onReceipt:id=>{(ctx.db.data.motionReceipts??={})[job.id]=id;stage('waiting')}});
      const media=api.saveMedia(ctx,buffer,'video/mp4','motion');
      job.url=media.url;job.outputHash=sha(buffer);
      stage('checking');
      job.quality=await Quality.inspect(api.mediaFileFromUrl(ctx,media.url),assets[0].file,assets[1]?.file,plan);
      if(plan.speech)job.lip=await Lip.inspect(api.mediaFileFromUrl(ctx,media.url),plan.speech);
      if(job.requiresGuard){
        try{job.integrity=await Guard.verify(api.mediaFileFromUrl(ctx,media.url),assets[0].file,job)}
        catch{job.integrity={stop:true,issues:['角色与切点检查未完成，请本机复检']}}
      }
      const current=inventory(p,job.episode);
      job.stale=plan.refs.some(ref=>{
        const item=current.find(t=>t.id===ref.id);
        try{return !item||read(ctx,item).hash!==ref.hash}catch{return true}
      });
      job.note=job.stale?'参考已更新，保留为历史候选。':'候选已保存，未改动正式分镜。';
      stage('ready');
    }catch(e){
      const local=plan.speech?.mode==='local';
      job.state=local||e.kind==='failed'?'failed':'hold';
      job.note=local?'本机预演未完成，请检查时长、口部可见性与 FFmpeg。未调用云端。':e.userMessage||(receipts(ctx)[job.id]?'未取得结果。只可查询原任务。':'提交结果不明，请先核对服务端记录，勿重复提交。');
      try{persist()}catch{job.note='本地保存失败。请核对原任务，勿重复提交。'}
    }finally{live.delete(job.id)}
  }
  function endpoint(ctx,cfg,p,b){
    const ep=scope().ep||1;
    check(p.id===b.projectId&&Number(b.episode)===ep,'项目或集数已变化');
    const owner=who(p,ep),history=jobs(p,ep);
    if(b.action==='motionList'){
      const sources=inventory(p,ep).map(x=>({id:x.id,number:x.number,kind:x.kind,style:x.style,url:toUI(ctx,x.value.url),cast:Score.voices(x.plan)}));
      return {sources,pipeline:!!p.pipeline?.episodes?.[ep],models:profiles(cfg),preferred:api.getDramaPrefs(ctx.db,cfg).videoModelKey,camera,mood,busy:busy(p),jobs:history.slice(-20).reverse().map(j=>state(ctx,j))};
    }
    if(b.action==='motionStatus'){
      const j=history.find(x=>x.id===b.jobId);
      check(j,'本集未找到该任务');return state(ctx,j);
    }
    check(!scope().foreign,'请先切换到目标项目和集数');
    if(b.action==='motionSpeech')return speechStudio.info(ctx,p,ep);
    if(b.action==='motionTake'||b.action==='motionListen'){
      const start=inventory(p,ep).find(x=>x.id===b.first);
      check(start,'请选择有效的角色分镜');
      if(b.action==='motionListen')return speechStudio.preview(ctx,p,ep,b.draft,start);
      check(!block(p),'请等待任务完成');
      return speechStudio.add(ctx,p,ep,b,Score.voices(start.plan));
    }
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
    if(b.action==='motionCorrect'){
      const j=history.find(x=>x.id===b.jobId),line=j?.plan.speech?.lines?.[0];
      check(j?.state==='ready'&&!j.stale&&!j.correction&&line?.take&&p.pipeline?.episodes?.[ep]&&
        j.integrity?.analysis?.sync?.eligible&&j.integrity.source===Guard.binding(j)&&b.token===j.integrity.token,
        '请先复检本集原片并绑定同句干声');
      const ref=inventory(p,ep).find(x=>x.id===j.plan.refs[0].id&&x.shotId===j.plan.refs[0].shotId);
      check(ref&&read(ctx,ref).hash===j.plan.refs[0].hash,'首帧已更新');
      const first=read(ctx,ref).file;
      const original=()=>require('./screening').media(ctx,api,j.url,j.outputHash);
      const file=original(),tag=Guard.binding(j);
      check(!history.some(x=>x.correction?.source===tag),'本版本已有修正候选');
      live.add(j.id);
      return (async()=>{
        const raw=await Guard.verify(file,first,j);
        check(!raw.stop&&!raw.issues.filter(x=>!raw.analysis.issues.includes(x)).length&&
          !raw.analysis.end.issues.length&&!raw.analysis.spikes.length&&raw.analysis.sync?.eligible&&
          raw.analysis.sync.offset===j.integrity.analysis.sync.offset&&j.quality?.lowPct<65,'原片存在动作风险或复测不一致');
        const fix=await require('./voice-patch').correct(ctx,api,p,ep,file,j.plan,raw.analysis.sync);
        const saved=api.saveMedia(ctx,fix.bytes,'video/mp4','motion');
        const copy={id:randomUUID(),episode:ep,plan:{...j.plan,speech:fix.speech},state:'ready',selected:false,
          url:saved.url,outputHash:sha(fix.bytes),created:Date.now(),requiresGuard:true,
          correction:{source:tag,...fix.report},note:'本机仅移动匹配的对白干声；未选用'};
        const output=require('./screening').media(ctx,api,copy.url,copy.outputHash);
        copy.quality=await Quality.inspect(output,first,null,copy.plan);
        copy.lip=await Lip.inspect(output,fix.speech);
        copy.integrity=await Guard.verify(output,first,copy);
        const shot=p.shots.find(x=>x.id===ref.shotId&&x.episode===ep);
        check(shot&&Guard.accepts(copy)&&require('./performance-qa').inspect(copy,shot).level==='check'&&
          original()===file&&tag===Guard.binding(j)&&read(ctx,ref).hash===copy.plan.refs[0].hash,'修正候选复检未通过');
        p.motionStudio.jobs.push(copy);
        try{ctx.db.save(true)}catch(e){p.motionStudio.jobs.pop();throw e}
        return state(ctx,copy);
      })().finally(()=>live.delete(j.id));
    }
    if(b.action==='motionIntegrity'){
      const j=history.find(x=>x.id===b.jobId);
      check(j?.state==='ready'&&!j.stale&&p.pipeline?.episodes?.[ep],'请先选择本集有效视频');
      const src=inventory(p,ep).find(x=>x.id===j.plan.refs[0].id&&x.shotId===j.plan.refs[0].shotId);
      check(src,'请核对原首帧');
      const ref=read(ctx,src),file=api.mediaFileFromUrl(ctx,j.url);
      check(ref.hash===j.plan.refs[0].hash&&file&&fs.existsSync(file)&&sha(fs.readFileSync(file))===j.outputHash,'素材已变化');
      const tag=Guard.binding(j);live.add(j.id);
      return Guard.verify(file,ref.file,j).then(result=>{
        check(Guard.binding(j)===tag&&result.source===tag&&read(ctx,src).hash===ref.hash&&sha(fs.readFileSync(file))===j.outputHash,'复检时素材已改变');
        const prev=j.integrity;j.integrity=result;
        try{ctx.db.save(true)}catch(e){j.integrity=prev;throw e}
        return state(ctx,j);
      }).finally(()=>live.delete(j.id));
    }
    if(b.action==='motionSelect'){
      const j=history.find(x=>x.id===b.jobId);
      check(j?.state==='ready'&&!j.stale&&b.reviewed===true,'请逐段核对可播放的候选');
      if(p.pipeline?.episodes?.[ep]||j.requiresGuard||j.integrity)check(Guard.accepts(j),'角色或镜内切点复核未通过，不能选用');
      if(j.plan.speech)check(b.speechReviewed===true&&j.quality?.hasAudio!==false&&j.lip?.hasAudio!==false,'请核对说话人、嘴形、音色和音轨后再选用');
      const script=p.pipeline?.episodes?.[ep]&&p.shots.find(s=>s.episode===ep&&s.id===j.plan.refs[0].shotId);
      if(script?.beat){
        const stop=require('./pipeline-cut').review(j,script);
        check(!stop,stop);
      }
      const receipt=script?.beat&&require('./performance-qa').confirm(j,script,b);
      const file=api.mediaFileFromUrl(ctx,j.url);
      check(file&&fs.existsSync(file)&&sha(fs.readFileSync(file))===j.outputHash,'视频已变化');
      const current=inventory(p,ep);
      for(const ref of j.plan.refs){
        const item=current.find(x=>x.id===ref.id);
        check(item&&read(ctx,item).hash===ref.hash,'引用已过期，请重新核对');
      }
      const same=history.filter(x=>x.plan.refs[0].shotId===j.plan.refs[0].shotId);
      const old=same.map(x=>x.selected),previous=j.performanceReview;
      if(receipt)j.performanceReview=receipt;
      for(const x of same)x.selected=x===j;
      try{ctx.db.save(true)}catch(e){same.forEach((x,i)=>x.selected=old[i]);j.performanceReview=previous;throw e}
      return state(ctx,j);
    }
    check(b.action==='motionGenerate','未知动态操作');
    const t=tickets.get(b.token);
    check(t&&t.owner===owner&&t.until>Date.now(),'预览已失效，请重新核对');
    tickets.delete(b.token);
    const out=prepare(ctx,cfg,p,ep,t.draft);
    check(out.digest===t.digest,'素材或配置已变化，未提交');
    check(!out.plan.warnings.length||b.accept===true,'请核对连续性提示');
    const local=out.plan.speech?.mode==='local';
    if(out.plan.speech)check(b.confirmAudio===true,'请核对对白模式和传输素材');
    if(!local)check(!history.some(j=>state(ctx,j).state==='hold'&&j.plan.speech?.mode!=='local'),'存在待核实任务，禁止重复提交');
    check(!history.some(j=>j.digest===t.digest&&j.state==='ready')||b.newTake===true,'相同方案已有视频，请优先查看');
    const job={id:randomUUID(),requiresGuard:!!p.pipeline?.episodes?.[ep],state:'submitting',created:Date.now(),episode:ep,plan:out.plan,
      fingerprint:out.fingerprint,digest:out.digest,note:local?'仅在本机处理，不发送干声。':'仅提交一次，不自动重试'};
    (p.motionStudio??={jobs:[]}).jobs.push(job);
    // The attempt is durable BEFORE the only network submission.
    try{ctx.db.save(true)}catch(e){p.motionStudio.jobs.pop();throw e}
    void perform(ctx,p,job,out);
    return state(ctx,job);
  }
  function chat(ctx,cfg,p,t){
    if(p&&t.length<=180&&/口型|嘴[型形]|对白导演|角色音色|语音驱动|干声|说话人/.test(t)){
      const id=scope().ep||1,j=jobs(p,id).filter(x=>x.plan.speech).at(-1);
      const info=j?.lip?.lines?.map(x=>x.speaker+' '+(x.start/1000)+'s：'+(x.risks.join('，')||'待目检')).join('；');
      return p.title+' · 第 '+id+' 集。'+(info||'请在真实动态 → 对白导演，按演员选择台词和干声，试听、检查时序后再确认。')+' 未发起新任务。';
    }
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
  return {endpoint,chat,busy,inventory,state};
}
module.exports={create};
