'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID:uid}=require('node:crypto');
const Scope=require('./project-scope'),Book=require('./role-director'),E=require('./episode-plan');
const {sha,check}=require('./motion-plan');
const cap=require('./motion-transport').capability;
const production=require('./pipeline-cut');

function create(api,H){
  const live=new Set(),tickets=new Map();
  const scope=()=>Scope.current()||{};
  const owner=(p,ep)=>sha([Scope.boot,scope().w,scope().active?.epoch,p.id,ep]);
  const text=p=>Book.source(p,null).text;
  const media=(ctx,v)=>v?ctx.baseUrl+new URL(v).pathname:'';
  const occupied=p=>p.generating||live.has(p.id)||H.busy(p)||[p.studio?.plan,p.studio?.book].some(x=>['running','cancelling'].includes(x?.state));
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
      result.locked=episode;
      result.tasks=shots(p,ep).map(s=>{
        const frames=available.filter(x=>x.shotId===s.id&&x.plan?.actors?.map(a=>a.slug).join('|')===s.beat.castIds.join('|'));
        const video=jobs.filter(j=>j.episode===ep&&j.plan.refs[0].shotId===s.id);
        const takes=video.map(j=>{
          const state=H.motion.state(ctx,j);
          const blocked=production.review(j,s);
          return {id:j.id,state:state.state,selected:state.selected,url:state.url,quality:state.quality,lip:state.lip,note:state.note,blocked};
        });
        return {id:s.id,...s.beat,frames:frames.map(f=>({id:f.id,url:media(ctx,f.value.url),kind:f.kind})),
          takes,job:takes.find(j=>j.selected)||takes.at(-1)};
      });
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
    const x=s.beat;
    const actors=x.castIds.map((slug,i)=>{
      const c=v.roster.find(a=>a.slug===slug);
      const side=(x.cast.length===1?'中':x.cast.length===2?'左右':'左中右')[i];
      return {...c,start:{side,pose:x.start},end:{side,pose:x.start},action:x.action};
    });
    const candidates=p.pipeline.frames.filter(f=>f.ep===ep&&f.shotId!==s.id&&f.plan.actors.length===actors.length&&f.plan.actors.every((a,i)=>a.slug===actors[i].slug));
    const source=b.referenceId?candidates.find(r=>r.id===b.referenceId):candidates.at(-1);
    check(!b.referenceId||source,'请核对同组演员参考图');
    let reference=null;
    if(source){
      const file=api.mediaFileFromUrl(ctx,source.url);
      check(file&&H.referenceMode(model)==='inline','请换支持本机参考图的模型');
      const buffer=fs.readFileSync(file);
      check(sha(buffer)===source.outputHash,'参考图已变化');
      reference={buffer,mime:source.mime,strict:true};
    }
    const plan={episode:ep,projectId:p.id,shotId:s.id,actors,source:sha([v.id,x]),sceneKey:x.scene};
    const prompt=['9:16 竖屏真人短剧，单一摄影画面，不是拼贴、分镜板或海报。',s.imagePrompt,
      ...actors.map(a=>a.start.side+'侧'+a.name+'：'+a.look),
      source?'参考只保持相同演员和衣装；按新场景重新构图。':'这是本组演员的试拍首帧，保持面部清晰。',
      x.line?x.speaker+'即将说话，嘴部无遮挡。':'',
      '只拍动作开始前，真实空间和道具，不画文字、字幕、水印或额外人物。'].join(' ');
    return {model,plan,reference,prompt,source,digest:sha([model,plan,prompt,source?.outputHash])};
  }
  function motionDraft(p,ep,b){
    const v=current(p,ep),s=shots(p,ep).find(r=>r.id===b.shotId);
    check(v&&s?.beat,'镜头不属于当前集');
    const x=s.beat,n=x.seconds;
    const voice=v.roster.find(c=>c.name===x.speaker);
    const a=x.number===1?1:Math.round(n*.2),z=x.number===1?3:Math.round(n*.75);
    // The first image already encodes the pose. Do not restage that pose for the first second.
    const startMs=Math.min(800,n*1000-x.lineMs-100);
    const speech=voice?{mode:'native',auto:false,lines:[{actor:voice.slug,text:x.line,voice:voice.voice,
      startMs,durationMs:x.lineMs,emotion:'自然、贴合剧情'}]}:{mode:'silent',lines:[]};
    const speaker=voice?voice.name+'保持正面或四分之三侧脸，先吸气开唇，首音与开口同时；说话时动作不停。':'';
    const move=[
      '从首图姿势立即启动这一动作：'+x.action+'。肩背带动上身转移重心，手臂沿明确轨迹移向动作目标。'+speaker,
      '连续完成刚才的动作，不要重复起手。躯干和前臂发生清楚位移，手指与已有道具接触关系随之改变，衣料产生惯性。',
      '顺势达到结果：'+x.end+'。身体随惯性回稳，视线跟随结果，手势逐渐收住，直到最后一帧仍在表演。'
    ];
    const first=b.first||'pipeline:'+p.pipeline.frames.findLast(f=>f.ep===ep&&f.shotId===s.id)?.id;
    return {first,modelKey:b.videoModelKey||v.keys.videoModelKey,mode:'first',seconds:n,resolution:'720P',camera:'track',acting:'natural',speech,
      ambient:v.style+'。保持空间、光线与人物衣装，保留自然环境变化。不加音乐或字幕。',
      bridge:'从这一镜的首帧连续演到落点，不跳轴，不自行切镜。场景：'+x.scene,
      beats:[{start:0,end:a,action:move[0]},{start:a,end:z,action:move[1]},{start:z,end:n,action:move[2]}]};
  }
  async function endpoint(ctx,cfg,b){
    const {p,ep}=scope(),act=b.action;
    if(act==='pipelineImport')return novel(ctx,cfg,b);
    check(p&&p.id===b.projectId&&ep===b.episode,'请先选择具体项目和集数');
    if(act==='pipelineList')return show(ctx,p,ep,cfg);
    check(p.pipeline&&!scope().foreign,'请先在对话中继续本制作版');
    const lib=p.pipeline;
    check(lib.source===sha(text(p)),'原文已变化，请建立独立制作版');
    if(act==='pipelineSample'){
      const {plan,m,args,digest}=design(ctx,cfg,p,b);
      const token=offer(p,ep,'编排',args,digest);
      const previous=lib.attempts.findLast(x=>x.ep===ep&&x.kind==='编排'&&x.digest===sha([plan.digest,m.profiles.text]));
      return {plan,token,cap:m.video,keys:m.keys,needsCheck:previous&&previous.state!=='done',ready:api.profileReady(m.profiles.text)};
    }
    if(act==='pipelineFramePreview'){
      const a=frame(ctx,cfg,p,ep,b);
      return {token:offer(p,ep,'首帧',{shotId:b.shotId,imageModelKey:b.imageModelKey,referenceId:b.referenceId},a.digest),
        needsCheck:lib.attempts.findLast(x=>x.digest===a.digest&&x.kind==='首帧'&&x.ep===ep)?.state==='hold',
        prompt:a.prompt,model:a.model.model,ref:media(ctx,a.source?.url),shotId:b.shotId};
    }
    if(act==='pipelineMotionPreview'){
      const draft=motionDraft(p,ep,b);
      const source=H.motion.inventory(p,ep).find(x=>x.id===draft.first&&x.shotId===b.shotId);
      const actors=shots(p,ep).find(s=>s.id===b.shotId)?.beat.castIds;
      check(source?.plan?.actors?.map(x=>x.slug).join('|')===actors.join('|'),'请先核对本镜首帧及出镜顺序');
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
  return {endpoint,chat,busy:p=>live.has(p?.id)};
}
module.exports={create};
