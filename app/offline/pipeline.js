'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID:uid}=require('node:crypto');
const Scope=require('./project-scope'),Book=require('./role-director'),E=require('./episode-plan');
const {sha,check}=require('./motion-plan');
const cap=require('./motion-transport').capability;
const production=require('./pipeline-cut');
const Perform=require('./performance'),QA=require('./performance-qa');

function create(api,H){
  const live=new Set(),tickets=new Map(),progress=new Map();
  const Screen=require('./screening');
  const scope=()=>Scope.current()||{};
  const owner=(p,ep)=>sha([Scope.boot,scope().w,scope().active?.epoch,p.id,ep]);
  const text=p=>Book.source(p,null).text;
  const media=(ctx,v)=>v?ctx.baseUrl+new URL(v).pathname:'';
  const occupied=p=>p.generating||live.has(p.id)||lab.busy(p)||master.active(p)||H.busy(p)||[p.studio?.plan,p.studio?.book].some(x=>['running','cancelling'].includes(x?.state));
  const lab=require('./scene-lab').create(api,{...H,media,models,occupied});
  const master=require('./master-take').create(api,{...H,media,models,occupied});
  const cutDesk=require('./local-conform').create(api,{progress,live,save:(ctx,p)=>save(ctx,p)});
  function models(ctx,cfg,p,b){
    const options=api.getDramaModelOptions(cfg),prefs=api.getDramaPrefs(ctx.db,cfg);
    const which=(type,key,id='key')=>{
      const saved=current(p,scope().ep)?.keys?.[key]??p.pipeline?.[key];
      const n=b[key]??(options[type].some(v=>v[id]===saved)?saved:prefs[key]);
      check(options[type].some(v=>v[id]===n),'请重选'+type+'模型');
      return n;
    };
    const keys={textModelId:which('text','textModelId','id'),imageModelKey:which('image','imageModelKey'),videoModelKey:which('video','videoModelKey')};
    const profiles={text:api.resolveTextProfile(cfg,keys.textModelId),image:api.resolveImageProfile(cfg,keys.imageModelKey),video:api.resolveVideoProfile(cfg,keys.videoModelKey)};
    return {options,keys,profiles,video:cap(profiles.video)};
  }
  function offer(p,ep,kind,args,hash){
    const who=owner(p,ep);
    for(const [key,t] of tickets)if(t.until<Date.now()||t.who===who&&t.kind===kind)tickets.delete(key);
    const token=uid();
    tickets.set(token,{who,kind,args,hash,until:Date.now()+600000});
    return token;
  }
  function claim(p,ep,b,kind){
    const t=tickets.get(b.token);
    check(t&&t.who===owner(p,ep)&&t.kind===kind&&t.until>Date.now()&&b.confirm===true,'请重新预览并单独确认，旧操作已过期');
    tickets.delete(b.token);
    return t;
  }
  function novel(ctx,cfg,b){
    const original=b.fromCurrent?scope().p:null;
    check(!b.fromCurrent||original&&!scope().foreign&&original.id===b.projectId,'请先继续来源项目');
    const src=original?Book.source(original,null):null;
    check(!src||src.usable,'原项目没有可用正文，请导入原著');
    const raw=original?src.text:b.text;
    const title=original?original.title+' · 制作版':E.safe(b.title,90);
    check(title&&typeof raw==='string'&&raw.trim().length>=60&&raw.length<=2000000&&!raw.includes('\0'),'请提供书名和 60–2000000 字符的 UTF-8 正文');
    check(b.confirm===true,'请确认独立导入');
    const digest=sha(raw);
    const all=ctx.db.data.dramas;
    const same=Object.values(all).find(v=>v.pipeline?.source===digest&&v.title===title&&v.pipeline?.origin===(original?.id||''));
    if(same)return {projectId:same.id,existing:true,episode:1};
    const p=api.createDramaProject(cfg,{title,genre:'小说改编',synopsis:'待选章',setting:'依原文',style:'待定'},raw);
    p.docs.script=[];p.docs.story=[];p.sourceKind='original';
    p.modelPrefs={...api.getDramaPrefs(ctx.db,cfg)};
    p.pipeline={source:digest,origin:original?.id||'',rev:0,episodes:{},attempts:[],frames:[],cuts:[]};
    all[p.id]=p;ctx.db.save(true);
    return {projectId:p.id,episode:1,chapters:E.chapters(raw).length};
  }
  const current=(p,ep)=>p.pipeline?.episodes?.[ep];
  const shots=(p,ep)=>p.shots.filter(s=>Number(s.episode||1)===ep);
  const save=(ctx,p)=>{p.pipeline.rev++;p.updatedAt=Date.now();ctx.db.save(true)};
  function show(ctx,p,ep,cfg){
    const src=text(p),lib=p.pipeline,episode=current(p,ep),m=models(ctx,cfg,p,{});
    const result={title:p.title,projectId:p.id,episode:ep,editable:!!lib,chapters:E.chapters(src),length:src.length,
      options:{...m.options,text:m.options.text.map(r=>({...r,label:r.label.replace(/ · 编排免费$/,'')}))},keys:m.keys,
      usable:Book.source(p,null).usable,rev:lib?.rev,busy:occupied(p),cap:m.video};
    if(!lib)return result;
    const jobs=p.motionStudio?.jobs||[];
    const draft=lib.draft;
    if(draft?.ep===ep)result.draft={...draft,plan:E.preview(src,draft.args)};
    result.attempts=lib.attempts.filter(a=>a.ep===ep).slice(-5).map(a=>({kind:a.kind,state:a.state==='started'&&!live.has(p.id)?'hold':a.state,model:a.model,at:a.at}));
    result.episodes=Object.values(lib.episodes).map(x=>({ep:x.ep,label:x.chapter.label,total:x.total,count:x.count}));
    if(draft&&draft.ep!==ep)result.otherDraft=draft.ep;
    if(episode){
      const available=H.motion.inventory(p,ep);
      const sequence=require('./sequence').board(shots(p,ep));
      result.locked=episode;
      result.tasks=shots(p,ep).map(s=>{
        const frames=available.filter(x=>x.shotId===s.id&&Perform.fits(episode,s.beat,x.plan));
        const video=jobs.filter(j=>j.episode===ep&&j.plan.refs[0].shotId===s.id);
        const takes=video.map(j=>{
          const state=H.motion.state(ctx,j);
          const blocked=production.review(j,s);
          return {id:j.id,state:state.state,selected:state.selected,url:state.url,quality:state.quality,lip:state.lip,note:state.note,blocked,
            canCorrect:!!(j.integrity?.analysis?.sync?.eligible&&j.plan.speech?.lines[0]?.take&&!j.correction),correction:j.correction,gate:QA.inspect(j,s),integrity:j.integrity,coverage:j.plan.speech?.cast?.length||j.plan.people?.length,
            cue:j.plan.speech?.lines?.map(l=>({start:l.on,end:l.off,measured:!!l.take}))||[]};
        });
        const speaker=Perform.speaker(episode,s.beat);
        const voices=(p.speechStudio?.takes||[]).filter(t=>t.kind==='voice'&&speaker&&t.actor===speaker.slug&&t.text===s.beat.line)
          .map(t=>({id:t.id,label:t.voice+' v'+t.version+' · '+t.duration+'ms'}));
        return {id:s.id,...s.beat,sequence:sequence[s.index-1],voices,frames:frames.map(f=>({id:f.id,url:media(ctx,f.value.url),kind:f.kind,coverage:f.plan?.coverage||'ensemble',links:f.plan?.bindings?.length||0})),
          takes,job:takes.find(j=>j.selected)||takes.at(-1)};
      });
      result.qa=QA.summary(result.tasks);
      result.rehearsals=lab.state(ctx,p,ep);
      result.masters=master.state(ctx,p,ep);
      result.screening=progress.get(p.id)||null;
      result.audit=cutDesk.fetchAudit(p,ep);
      result.edits=(lib.edits||[]).filter(x=>x.ep===ep).map(x=>({...x,url:media(ctx,x.url)}));
      result.screenings=(lib.screenings||[]).filter(x=>x.ep===ep).map(x=>({...x,url:media(ctx,x.url)}));
      result.cuts=lib.cuts.filter(x=>x.ep===ep).map(x=>({...x,url:media(ctx,x.url)}));
    }
    return result;
  }
  function design(ctx,cfg,p,b){
    const m=models(ctx,cfg,p,b);
    const args={...m.keys,index:b.index,range:b.range,total:b.total,hook:b.hook,allowed:m.video.ok?m.video.durations:undefined};
    const plan=E.preview(text(p),args);
    args.sourceId=plan.hook.id;
    const digest=sha([p.pipeline.rev,plan.digest,m.keys,m.profiles.text]);
    return {m,args,plan,digest};
  }
  async function attempt(ctx,p,ep,kind,digest,model,b,call){
    const lib=p.pipeline;
    const old=lib.attempts.findLast(a=>a.digest===digest&&a.kind===kind&&a.ep===ep);
    check(!old||old.state==='done'&&b.newTake===true||b.reconciled===true&&old.state!=='done','已有同一任务，请先核对记录，未自动重试');
    const entry={ep,kind,digest,model,at:Date.now(),state:'started'};
    lib.attempts.push(entry);live.add(p.id);
    try{
      save(ctx,p);
      const res=await call();
      entry.state='done';return res;
    }catch(e){
      entry.state='hold';
      const code=/HTTP (\d{3})/.exec(String(e.message))?.[1];
      throw Error('本次'+kind+'未完成'+(code?' · HTTP '+code:'')+'。请核对服务记录或模型输出格式；未自动重试。');
    }finally{live.delete(p.id);save(ctx,p)}
  }
  function materialize(ctx,p,ep,draft,doc,plan){
    const lib=p.pipeline;
    const index=Object.keys(lib.episodes).length?Number(p.episodeCount)+1:1;
    check(!shots(p,index).length&&!lib.episodes[index]&&!(p.docs.script||[]).some(x=>x.episode===index),'目标集已有内容，未覆盖');
    const byName=new Map(p.characters.map(c=>[c.name,c]));
    const created=[];
    for(const c of doc.cast){
      if(!byName.has(c.name)){
        const v={slug:'actor-'+uid(),name:c.name,bio:c.voice,appearance:c.look};
        created.push(v);byName.set(c.name,v);
      }
    }
    const roster=doc.cast.map(c=>({...c,slug:byName.get(c.name).slug}));
    const rows=doc.shots.map((x,i)=>{
      const cast=x.cast.map(n=>byName.get(n).slug);
      const beat={...x,castIds:cast};
      const id='shot-'+uid();
      return {id,episode:index,index:i+1,sceneId:x.scene,title:x.phase+' · '+x.scene,characterSlugs:cast,castIds:cast,confirmed:true,
        durationSec:x.seconds,script:[x.start,x.action,x.speaker?x.speaker+'：'+x.line:'',x.end].filter(Boolean).join('。'),
        imagePrompt:[doc.style,x.scene,x.start].join('。'),videoPrompt:[x.action,x.end].join('。'),beat};
    });
    const sceneNames=[...new Set(rows.map(x=>x.sceneId))];
    const version={ep:index,id:uid(),chapter:plan.chapter,hook:plan.hook,total:plan.total,count:rows.length,
      style:doc.style,goal:doc.goal,question:doc.question,payoff:doc.payoff,roster,source:plan.digest,keys:draft.keys};
    p.characters.push(...created);
    p.scenes.push(...sceneNames.map(name=>({id:name,name,episode:index,description:name})));
    for(const c of created)p.assets.character.push({id:uid(),section:'character',groupKey:c.slug,title:c.name,url:'',thumbUrl:'',status:'pending',episode:index,meta:{name:c.name,prompt:c.appearance}});
    p.docs.script.push({id:uid(),title:plan.chapter.label,episode:index,status:'ready',content:rows.map(r=>'第'+r.index+'镜 · '+r.durationSec+'秒 · '+r.sceneId+'\n'+r.script).join('\n\n')});
    p.docs.story.push({id:uid(),title:plan.chapter.label,episode:index,status:'ready',content:[doc.goal,doc.question,doc.payoff].join('\n')});
    p.shots.push(...rows);p.episodeCount=index;
    if(index===1){p.synopsis=doc.goal;p.settings.style=doc.style}
    p.modelPrefs={...p.modelPrefs,...draft.keys};lib.episodes[index]=version;delete lib.draft;
    for(const k of ['textModelId','videoModelKey','imageModelKey'])lib[k]=draft.keys[k];
    const key=Scope.key(p.id,index);
    ctx.db.data.dramaSessions[key]={projectId:p.id,episode:index,recovered:true,stage:'shots',sourceText:p.sourceText,plan:{title:p.title,characters:p.characters,scenes:p.scenes.filter(s=>s.episode===index),shots:rows,episodeScript:p.docs.script.at(-1).content}};
    api.syncDramaSections(p);save(ctx,p);
    return {episode:index,count:rows.length,id:version.id,projectId:p.id};
  }
  function frame(ctx,cfg,p,ep,b){
    const v=current(p,ep),s=shots(p,ep).find(r=>r.id===b.shotId);
    check(v&&s?.beat,'请先锁定本集分镜');
    const m=models(ctx,cfg,p,{...v.keys,imageModelKey:b.imageModelKey||v.keys.imageModelKey});
    const model={...m.profiles.image,size:'1152x2048'};
    check(api.profileReady(model),'请配置图片模型');
    check(!Object.keys(model.extraBody||{}).some(k=>['model','prompt','image','n','size'].includes(k)),'请移除冲突的图片参数');
    return Perform.prepare(ctx,api,H,p,ep,v,s,b,model);
  }
  function motionDraft(ctx,p,ep,b){
    const v=current(p,ep),s=shots(p,ep).find(r=>r.id===b.shotId);
    check(v&&s?.beat,'镜头不属于当前集');
    const frames=H.motion.inventory(p,ep).filter(t=>t.shotId===s.id&&Perform.fits(v,s.beat,t.plan));
    const chosen=b.first?frames.find(t=>t.id===b.first):frames.at(-1);
    check(chosen,'请先核对本镜首帧及出镜顺序');
    return Perform.draft(p,ep,v,s,b,chosen);
  }
  async function endpoint(ctx,cfg,b){
    const {p,ep}=scope(),act=b.action;
    if(act==='pipelineImport')return novel(ctx,cfg,b);
    check(p&&p.id===b.projectId&&ep===b.episode,'请先选择具体项目和集数');
    if(act==='pipelineList')return show(ctx,p,ep,cfg);
    check(p.pipeline&&!scope().foreign,'请先在对话中继续本制作版');
    const lib=p.pipeline;
    check(lib.source===sha(text(p)),'原文已变化，请建立独立制作版');
    if(['pipelineAnalyze','pipelineConform','pipelineAudition'].includes(act)){
      check(!occupied(p),'请等待本项目当前任务结束');
      return cutDesk.endpoint(ctx,p,current(p,ep),ep,b);
    }
    if(act?.startsWith('pipelineMaster'))return master.endpoint(ctx,cfg,p,current(p,ep),ep,b,owner(p,ep));
    if(act==='pipelineLabState')return lab.state(ctx,p,ep);
    if(['pipelineLabPreview','pipelineLabStart','pipelineLabAssemble','pipelineLabInspect','pipelineLabCut','pipelineLabReview','pipelineLabRedoPreview','pipelineLabRedo'].includes(act)){
      check(!occupied(p),'请等待本项目当前任务结束');
      return lab.endpoint(ctx,cfg,p,current(p,ep),ep,b,owner(p,ep));
    }
    if(act==='pipelineProgress')return progress.get(p.id)||{};
    if(act==='pipelineSample'){
      const {plan,m,args,digest}=design(ctx,cfg,p,b);
      const token=offer(p,ep,'编排',args,digest);
      const previous=lib.attempts.findLast(x=>x.ep===ep&&x.kind==='编排'&&x.digest===sha([plan.digest,m.profiles.text]));
      return {plan,token,cap:m.video,keys:m.keys,needsCheck:previous&&previous.state!=='done',ready:api.profileReady(m.profiles.text)};
    }
    if(act==='pipelineFramePreview'){
      const a=frame(ctx,cfg,p,ep,b);
      return {token:offer(p,ep,'首帧',{shotId:b.shotId,imageModelKey:b.imageModelKey,referenceId:b.referenceId,coverage:b.coverage,useLibrary:b.useLibrary===true,reblock:b.reblock===true},a.digest),
        needsCheck:lib.attempts.findLast(x=>x.digest===a.digest&&x.kind==='首帧'&&x.ep===ep)?.state==='hold',
        prompt:a.prompt,model:a.model.model,ref:media(ctx,a.source?.url),shotId:b.shotId,
        coverage:a.plan.coverage,refs:a.sources.map(x=>media(ctx,x.url)),visible:a.plan.actors.length};
    }
    if(act==='pipelineMotionPreview'){
      const draft=motionDraft(ctx,p,ep,b);
      const out=H.motion.endpoint(ctx,cfg,p,{...b,action:'motionPreview',draft});
      check(out.plan.refs[0].shotId===b.shotId,'请核对关键帧对应的镜头');
      return out;
    }
    check(!occupied(p),'有任务正在执行，请等待，不要重复提交');
    if(act==='pipelineWrite'){
      const t=claim(p,ep,b,'编排');
      const {plan,m,digest,args}=design(ctx,cfg,p,t.args);
      check(digest===t.hash,'正文、任务或模型配置已变化');
      check(!lib.draft||b.replace===true&&lib.draft.ep===ep,'请先核对已有草稿，未覆盖');
      check(api.profileReady(m.profiles.text),'文本模型未配置');
      const profile=m.profiles.text;
      return attempt(ctx,p,ep,'编排',sha([plan.digest,profile]),profile.model,b,async()=>{
        const answer=await api.completeTextModel(ctx,profile,E.messages(plan),{signal:AbortSignal.timeout(180000)});
        const raw=api.parseJsonLoose(answer);
        check(raw&&Array.isArray(raw.shots)&&raw.shots.length<=65,'输出格式无效');
        const {doc,errors}=E.validate(raw,plan,args.allowed);
        lib.draft={ep,args,keys:m.keys,id:uid(),doc,errors};
        return {id:lib.draft.id,count:doc.shots.length,errors};
      });
    }
    if(act==='pipelineCheck'||act==='pipelineLock'){
      const draft=lib.draft;
      check(draft&&draft.id===b.id&&draft.ep===ep&&lib.rev===b.rev,'请刷新并核对当前草稿');
      const plan=E.preview(text(p),draft.args);
      const {doc,errors}=E.validate(b.doc||draft.doc,plan,draft.args.allowed);
      if(act==='pipelineCheck'){
        draft.doc=doc;draft.errors=errors;save(ctx,p);return {doc,errors,rev:lib.rev};
      }
      check(b.confirm===true&&!errors.length,errors[0]||'请先核对分镜');
      return materialize(ctx,p,ep,draft,doc,plan);
    }
    if(act==='pipelineFrame'){
      const t=claim(p,ep,b,'首帧'),a=frame(ctx,cfg,p,ep,t.args);
      check(a.digest===t.hash,'首帧素材或配置已变化');
      return attempt(ctx,p,ep,'首帧',a.digest,a.model.model,b,async()=>{
        const out=await api.generateImage(ctx,{image:a.model},a.prompt,a.reference,AbortSignal.timeout(150000));
        check(out?.buffer&&H.fingerprint(out.buffer),'图片无效');
        const outputHash=sha(out.buffer);
        check(!lib.frames.some(f=>f.outputHash===outputHash),'重复图片');
        const saved=api.saveMedia(ctx,out.buffer,out.mime,'episode-frame');
        const f={id:uid(),ep,shotId:t.args.shotId,plan:a.plan,model:a.model.model,refId:a.source?.id,outputHash,url:saved.url,mime:saved.mime};
        lib.frames.push(f);
        return {id:f.id,url:media(ctx,f.url),outputHash};
      });
    }
    if(act==='pipelineScreen'){
      check(b.confirm===true&&b.rev===lib.rev,'请刷新并确认试映镜表');
      const make=()=>Screen.plan(p,current(p,ep),shots(p,ep),H.motion.inventory(p,ep),b);
      const queue=make();
      check(!queue.notices.length||b.screenOnly===true,'含未审镜头，仅供试映，须单独确认');
      const same=lib.screenings?.find(r=>r.digest===queue.digest);
      if(same){Screen.media(ctx,api,same.url,same.outputHash);return {url:media(ctx,same.url),seconds:same.seconds,reused:true}}
      live.add(p.id);
      const tick=(finished,total)=>progress.set(p.id,{finished,total,ep});
      tick(0,queue.entries.length);
      try{
        const result=await Screen.render(ctx,api,queue,tick,()=>make().digest);
        (lib.screenings??=[]).push({...result,ep});
        try{save(ctx,p)}catch(e){lib.screenings.pop();throw e}
        return {url:media(ctx,result.url),seconds:result.seconds,notices:result.notices.length};
      }catch(e){if(e?.code)throw Error('本机试映编码失败，请检查 FFmpeg、空间及文件完整性');throw e}
      finally{live.delete(p.id);progress.delete(p.id)}
    }
    if(act==='pipelineCut'){
      check(b.confirm===true&&lib.rev===b.rev,'请核对最新版本');
      live.add(p.id);
      try{
        const v=current(p,ep);
        const result=await production.render(ctx,api,p,v,shots(p,ep));
        lib.cuts.push(result);save(ctx,p);
        return {url:media(ctx,result.url),seconds:result.seconds};
      }finally{live.delete(p.id)}
    }
    throw Error('未知小说制作操作');
  }
  function chat(p,t){
    if(p?.pipeline&&t.length<130&&/尾帧|收势|收手|口型同步|口型提前|口型滞后|对白校正|身份漂移|突然换人|暗切|擅自切镜|母镜|同源三镜|药盒交接|连续拍摄/.test(t)){
      const ep=scope().ep||1,r=p.pipeline.masters?.filter(x=>x.episode===ep).at(-1);
      const a=r?.analysis,y=a?.sync;
      const status=a?'尾部自然低运动 '+a.end.quietMs+' ms；'+(y?.offset==null?'时差证据不足':('嘴部相对声音 '+y.offset+' ms'))+'。':'先复检未剪全景。';
      return p.title+' · 第 '+ep+' 集。'+status+(r?'母镜：'+(r.reason||r.status)+'。'+(r.scan?'原片额外切点 '+r.scan.scan.extra.length+' 处。':''):'请先锁定同场两个人物和一件道具。')+
        '可在「05 连戏与校准 → 同源三镜」查看首尾锚点、检查原片和本地分景。04 试拍与成片中仅高置信且匹配干声可制作校正候选，不移动混音。未提交付费任务。';
    }
    if(p?.pipeline&&t.length<130&&/交接|多切|切点|重复松手|只返工|连戏验收/.test(t)){
      const ep=scope().ep,r=p.pipeline.rehearsals?.filter(q=>q.ep===ep).at(-1),a=r?.audit;
      const status=!r?'请先选同场两人和道具。':!a?'请先在三镜试拍里扫描原片。':
        '计划 3 镜，检测到 '+a.scan.edges.length+' 个明显切点。'+(a.scan.extra.length?'多出的帧：'+a.scan.extra.join('、')+'。':'')+
        '建议检查：'+(a.redo.join('、')||'两个接点')+'。';
      return p.title+' · 第 '+ep+' 集。'+status+'到「连戏与校准 → 三镜试拍」先本地剪接并核对；没有提交付费返工。';
    }
    if(p?.pipeline&&t.length<150&&/运镜|镜头乱|分镜乱|连戏|跳轴|镜头衔接|口型同步|三镜|试剪/.test(t)){
      const ep=scope().ep,v=current(p,ep);
      if(!v)return '先选择章节、编排并核对镜表，再用「连戏与校准」试拍一个连续场次。未调用模型。';
      const rules=require('./sequence').board(shots(p,ep)),a=cutDesk.fetchAudit(p,ep);
      const focus=rules.filter(r=>r.warnings.length).map(r=>r.number);
      return p.title+' · 第 '+ep+' 集，'+rules.length+' 镜。'+(focus.length?'先看镜 '+focus.join('、')+' 的场记提示。':'')+
        (a?'检测到 '+a.rows.filter(r=>r.reset).length+' 处疑似重复起势；'+a.rows.filter(r=>r.sync?.eligible).length+' 处有稳定的移轨建议。':'')+
        '到「小说流水线 → 连戏与校准」检查相邻镜头、试剪或预览三镜预算。本次未更改选用或发起付费。';
    }
    if(p?.pipeline&&t.length<120&&/口型|嘴形|嘴型|重拍|复听|审片|试映|镜头体检/.test(t)){
      const ep=scope().ep,v=current(p,ep);
      if(v){
        const table=shots(p,ep),rows=table.map(s=>{
          const jobs=(p.motionStudio?.jobs||[]).filter(j=>j.episode===ep&&j.plan.refs[0].shotId===s.id);
          const j=jobs.find(x=>x.selected)||jobs.at(-1);
          return {...s.beat,job:j&&{...j,gate:QA.inspect(j,s)}};
        });
        const q=QA.summary(rows),num=Number(/第\s*(\d+)\s*镜/.exec(t)?.[1]);
        const one=rows.find(r=>r.number===num);
        const line=one?'第 '+num+' 镜：'+(one.job?.gate.advice||'待试拍')+'。':'';
        return p.title+' · 第 '+ep+' 集。'+line+'共 '+q.total+' 镜，'+q.spoken+' 镜对白，检测提醒 '+q.alerts+' 镜。优先重拍：'+(q.retake.join('、')||'无')+'。打开「小说流水线 → 试拍与成片」逐镜复听或只出试映版。本次未提交生成。';
      }
    }
    if(p?.pipeline&&/^(确认|确认进入下一步|继续|下一步|全部生成|批量生成|开始生成)[。！! ]*$/.test(t))
      return '本项目使用小说流水线。请在分镜审稿中锁定，再到试拍与成片选具体镜头；没有提交整批任务。';
    if(t.length>140||!/流水线|开场钩子|前[五5]秒|[三五35]\s*分钟.{0,12}(?:改编|编排|短剧)|(?:改编|编排).{0,10}[三五35]\s*分钟/.test(t))return;
    if(!p)return '打开上方「小说流水线」导入原著。先按章预览 5 秒钩子和 3/5 分钟节奏，未发起生成。';
    const v=current(p,scope().ep),ch=E.chapters(text(p));
    if(p.pipeline&&/钩子|前[五5]秒|[三五35]\s*分钟/.test(t)){
      const target=/第[一二三四五六七八九十百零〇0-9]+章/.exec(t)?.[0];
      const index=target&&target.slice(1,-1),alias=index&&(['一','二','三','四','五','六','七','八','九','十'].indexOf(index)+1||Number(index));
      const match=ch.filter(c=>c.label.includes(target)||alias&&[alias,'一二三四五六七八九十'[alias-1]].some(n=>n&&c.label.includes('第'+n+'章')));
      if(target&&match.length>1)return '找到多个同号章节，请在「小说流水线」核对位置后再选章。';
      const chapter=target?match[0]:ch.find(c=>!c.front);
      if(!chapter)return '没有精确匹配该章，请在「小说流水线」按章名和位置选择。';
      try{
        const plan=E.preview(text(p),{index:chapter.index,total:/[五5]\s*分钟/.test(t)?300:180});
        return '《'+p.title+'》· '+chapter.label+'  /  '+plan.total+' 秒 · 建议 '+plan.map.length+' 镜。\n'+
          plan.hooks.map(h=>h.label+'：'+h.text).join('\n')+'\n在「小说流水线」选定开场后再编排，未调用模型。';
      }catch(e){return '请在「小说流水线」核对章节。'+e.message}
    }
    const progress=v?'第 '+v.ep+' 集已编排 '+v.count+' 镜 / '+v.total+' 秒。':p.pipeline?.draft?'有待核对的分镜草稿。':'';
    return '《'+p.title+'》· '+ch.filter(x=>!x.front).length+' 个正文单元。'+progress+'请打开短剧上方「小说流水线」'+(p.pipeline?'选章，预览 5 秒钩子和 3/5 分钟节奏。':'建立独立制作版。')+'本次没有发起生成。';
  }
  return {endpoint,chat,busy:p=>live.has(p?.id)||lab.busy(p)||master.active(p)};
}
module.exports={create};
