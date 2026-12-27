'use strict';
const {createHash,randomUUID:id}=require('crypto');
const Scope=require('./project-scope'), Board=require('./board'), C=require('./casting');
const Art=require('./art-direction'),QA=require('./art-review');
const sha=b=>createHash('sha256').update(Buffer.isBuffer(b)?b:JSON.stringify(b)).digest('hex');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const fields=['side','position','face','gaze','emotion','pose','hand','prop','cuff'];
const titles=['左右颠倒','位置跳变','朝向','视线','神态','坐站跳变','换手','道具变化','袖口'];
const clean=s=>String(s??'').trim().slice(0,400);
const local=/file:|\/Users\/|\/private\/|\/media\/|https?:\/\/(?:127\.|localhost)/i;
const selected=t=>t?.versions.find(v=>v.id===t.selected);
const key=s=>JSON.stringify([Number(s.episode||1),s.id]);
function continuity(prev,actors,axis,jump){
  const warnings=[];
  if(!prev)return warnings;
  if(prev.axis!==axis)warnings.push('越轴');
  for(const a of actors){
    const last=prev.actors.find(x=>x.slug===a.slug);
    if(!last)continue;
    if(last.outfit!==a.outfit)warnings.push(a.name+' 换装');
    fields.forEach((k,i)=>{
      if(last.end[k]!==a.start[k])warnings.push(a.name+' '+titles[i]+'：'+last.end[k]+' → '+a.start[k]);
    });
    if(/拾|拿起|捡起/.test(a.action)&&last.end.prop&&last.end.prop!=='无'&&last.end.prop===a.end.prop)warnings.push(a.name+' 重复拾物');
  }
  return warnings.map(w=>jump?'明确跳切 · '+w:w);
}
// Electron nativeImage uses premultiplied BGRA on macOS. Fit, never crop.
function compose(groups,scene,native=require('electron').nativeImage){
  const col=640,width=col*groups.length,height=1600+(scene?640:0);
  const canvas=Buffer.alloc(width*height*4,255);
  function fit(ref,x,y,w,h){
    const im=native.createFromBuffer(ref.buffer);
    check(!im.isEmpty(),'图片解码失败，请替换');
    const size=im.getSize(),scale=Math.min(w/size.width,h/size.height);
    const resized=im.resize({width:Math.max(1,Math.round(size.width*scale)),quality:'best'});
    const {width:rw,height:rh}=resized.getSize(),pixels=resized.toBitmap();
    const left=x+Math.floor((w-rw)/2),top=y+Math.floor((h-rh)/2);
    check(left>=0&&top>=0&&left+rw<=width&&top+rh<=height,'图片比例异常');
    for(let i=0;i<rh;i++)pixels.copy(canvas,((top+i)*width+left)*4,i*rw*4,(i+1)*rw*4);
  }
  groups.forEach(([face,body],i)=>{fit(face,i*col,0,col,640);fit(body,i*col,640,col,960)});
  if(scene)fit(scene,0,1600,width,640);
  return {strict:true,mime:'image/jpeg',buffer:native.createFromBitmap(canvas,{width,height}).toJPEG(93)};
}
function create(api,helpers){
  const {analysis,available,anchor,reference,referenceMode,configHash,profile,selection,bySlug}=helpers;
  const tickets=new Map(),running=new Set(),drafts=new Map();
  const owner=()=>[Scope.current()?.w,Scope.current()?.active?.epoch,Scope.boot];
  const episode=()=>Scope.current()?.ep||1;
  const shots=p=>(p.shots||[]).filter(s=>Number(s.episode||1)===episode());
  const session=p=>sha([owner(),p.id,episode()]);
  const models=cfg=>[{key:'',label:'项目模型'},{key:'@base',label:'当前图片配置 · '+cfg.image.model},...api.getDramaModelOptions(cfg).image];
  const state=p=>p.direction||{records:{},scenes:[],candidates:[],failures:[]};
  const sceneRefs=p=>[...(p.assets.scene||[]).filter(a=>a.status==='ready'&&a.url).map(a=>({...a,status:'success'})),...state(p).candidates];
  function suggest(ctx,p,s){
    const saved=state(p).records[key(s)];
    if(saved)return saved.actors.map(a=>({slug:a.slug,status:saved.review||a.versions.some((v,i)=>selected(p.studio.slots[[a.faceKey,a.bodyKey][i]])?.id!==v)?'过期':'已确认'}));
    const known=selection(p,s);
    if(known.length)return known.map(r=>({slug:r.slug,status:r.stale?'过期':'已确认'}));
    if(p.studio.bindings[C.bindingKey(s)]||s.confirmed)return [];
    return analysis(ctx,p).links.filter(l=>l.shot===s.id&&!l.reason.includes('名称')).map(l=>({slug:l.slug,status:'建议'}));
  }
  function build(ctx,cfg,p,s,d){
    const group=shots(p),index=group.indexOf(s),lib=state(p),previous=lib.records[key(group[index-1]||{})];
    check(index>=0&&group.filter(x=>x.id===s.id).length===1,'镜头不存在或编号重复');
    const modelKey=d.modelKey||'';
    check(models(cfg).some(m=>m.key===modelKey),'重新选择模型');
    const model={...(modelKey==='@base'?cfg.image:modelKey?api.resolveImageProfile(cfg,modelKey):profile(ctx,cfg))};
    if(d.portrait)model.size='1152x2048';
    check(api.profileReady(model)&&referenceMode(model)==='inline','模型不支持本地参考，请仅为本计划选择兼容模型');
    check(!Object.keys(model.extraBody||{}).some(k=>['image','n','prompt','model','size'].includes(k)),'额外参数覆盖请求');
    const multi=/^(gemini|google)$/i.test(model.provider)&&!model.bodyTemplate;
    check(multi||d.board===true,'单图模型请明确勾选多人合并参考板');
    const cast=d.actors||[];
    check(cast.length>0&&cast.length<=3&&new Set(cast.map(a=>a.slug)).size===cast.length,'请明确选定 1–3 位不同角色，超额请手动拆分');
    const scene=lib.scenes.find(x=>x.id===d.sceneVersion);
    check(!d.sceneVersion||scene,'场景版本已失效');
    const sceneKey=scene?.sceneKey||clean(d.sceneKey||s.sceneId);
    const layout=clean(scene?.layout||d.layout),override=clean(d.override);
    const masterId=d.masterId??scene?.masterId??'';
    const master=masterId&&sceneRefs(p).find(x=>x.id===masterId);
    if(master?.outputHash)check(sha(require('fs').readFileSync(api.mediaFileFromUrl(ctx,master.url)))===master.outputHash,'母图已变化');
    check(!masterId||master&&available(ctx,master),'母图已失效，请重新选择');
    const prior=sceneKey&&previous?.sceneKey===sceneKey&&!d.cut?previous:null;
    const axis=clean(d.axis||prior?.axis||'保持视线轴同侧');
    const parts=[],groups=[],refs=[];
    function read(v){
      const ref=reference(ctx,model,v);
      check(ref.buffer.length<24*1024*1024,'单份素材过大，请缩小后重试');
      parts.push({version:v.id,hash:sha(ref.buffer),bytes:ref.buffer.length});
      return ref;
    }
    const actors=cast.map((a,i)=>{
      const c=bySlug(p,a.slug),base=c&&anchor(p,c);
      check(c&&(!c.review||p.studio.verified?.[episode()]?.[a.slug])&&available(ctx,base)&&(!base.slug||base.slug===a.slug)&&(!base.projectId||base.projectId===p.id),'身份或定妆缺失，请先核对选角');
      const pin=Board.bound(p,s,a.slug),before=prior?.actors.find(x=>x.slug===a.slug);
      const pool=Object.values(p.studio.slots).filter(t=>t.slug===a.slug&&t.look);
      const explicit=pool.find(t=>t.key===a.faceKey||t.key===a.bodyKey);
      const outfit=explicit?.look.outfit||pin?.look.outfit||s.outfitByActor?.[a.slug]||before?.outfit||p.studio.slots[p.studio.chosen[a.slug]]?.look?.outfit;
      const options=pool.filter(t=>!outfit||t.look.outfit===outfit);
      check(outfit||new Set(options.map(t=>t.look.outfit)).size===1,'请指定服装');
      const side=cast.length===1?'中':i===0?'左':i===cast.length-1?'右':'中';
      const defaults={side,position:side+'侧',face:side==='左'?'向右':'向左',gaze:'对方或手中道具',pose:'站立',prop:'无',hand:'无',emotion:'自然',cuff:'沿用参考'};
      const start={},end={};
      for(const f of fields){
        start[f]=clean(a.start?.[f]||(!d.jump&&before?.end[f])||defaults[f]);
        end[f]=clean(a.end?.[f]||start[f]);
      }
      function pick(frame,k){
        const valid=options.filter(t=>Board.frame(t.look)===frame&&t.key===helpers.key(a.slug,t.look));
        const angle=a.angle||s.angleByActor?.[a.slug]||s.angle||(start.face.includes('右')?'右45°':'左45°');
        const score=t=>8*Number(t.key===pin?.key)+4*Number(Board.direction(t.look)===angle)+2*Number(t.look.expression===start.emotion)+Number(t.look.pose===start.pose);
        const t=k?valid.find(t=>t.key===k):valid.sort((x,y)=>score(y)-score(x))[0],v=selected(t);
        check(v&&v.anchorId===base.id&&(!v.slug||v.slug===a.slug)&&(!v.projectId||v.projectId===p.id)&&!Board.outdated(c,t,v)&&available(ctx,v)&&(!pin||k||pin.key!==t.key||pin.version===v.id),c.name+' '+frame+'缺失或过期，请替换');
        return t;
      }
      const face=pick('半身',a.faceKey),body=pick('全身',a.bodyKey);
      check(!a.versions||a.versions[0]===face.selected&&a.versions[1]===body.selected,'锁定版本已过期，重新选用参考后预览');
      const pair=[face,body].map(t=>read(selected(t)));
      groups.push(pair);
      refs.push({slug:c.slug,characterId:c.slug,key:face.key,version:face.selected,look:face.look,name:c.name});
      return {slug:c.slug,name:c.name,anchor:base.id,outfit:face.look.outfit,faceKey:face.key,bodyKey:body.key,versions:[face.selected,body.selected],angles:[face.look.angle,body.look.angle],description:Board.describe({...c,profile:{...c.profile,relations:null}},face.look),start,end,action:clean(a.action)};
    });
    check(new Set(actors.map(a=>a.anchor)).size===actors.length&&new Set(parts.map(x=>x.hash)).size===parts.length,'参考重复，请逐人核对独立身份');
    check(actors.every((a,i)=>!i||'左中右'.indexOf(actors[i-1].start.side)<'左中右'.indexOf(a.start.side)),'请按画面从左到右排列出演者');
    const environment=master?read(master):null;
    const inputs=multi?[...groups.flat(),...(environment?[environment]:[])]:[(helpers.compose||compose)(groups,environment)];
    const bytes=inputs.map(r=>({hash:sha(r.buffer),size:r.buffer.length}));
    check(bytes.reduce((n,r)=>n+r.size,0)<=12*1024*1024,'参考超过 12 MiB，请缩小素材');
    const warnings=continuity(prior,actors,axis,d.jump);
    if(prior&&prior.layout!==layout)warnings.push('同场布局已变化');
    if(prior?.review)warnings.push('上镜待复核');
    if(!sceneKey)warnings.push('场次未认领');
    if(d.jump&&!warnings.length)warnings.push('明确时间跳切');
    const plan={projectId:p.id,episode:episode(),shotId:s.id,source:sha([s.id,s.imagePrompt,s.sceneId]),number:clean(d.number||index+1),sceneKey,sceneVersion:scene?.id,layout,override,masterId,axis,actors,warnings,parts,bytes,model:model.model,size:model.size,strategy:multi?'独立多图':'多人合并参考板',camera:clean(d.camera||'侧向平视'),frame:clean(d.frame||s.framing||'中景'),transition:clean(d.transition),jump:!!d.jump,cut:!!d.cut,locked:!!d.locked};
    const art=plan.art=Art.resolve(p,s,d.art);
    if(art.stageOnly)check(layout&&actors.every(a=>a.action),'使用纯调度时，请填写场景布局及每位演员的动作');
    const visual=Art.direct(art,s.imagePrompt,[plan.frame,plan.camera,axis,layout,override,plan.transition],masterId);
    art.notes=visual.notes;
    if(art.active&&prior?.art?.active&&prior.art.profile.preset!==art.profile.preset)warnings.push('同场美术方案发生变化');
    if(art.active&&master?.plan?.actors?.length)warnings.push('带人物的环境参考可能重复旧动作');
    const describe=o=>fields.map(k=>o[k]).join('、');
    const prompt=[art.brief,visual.source,'导演约束优先，单一连续画面，不画参考板、格子、文字标签、不重复人物、不串脸串装。',
      ...visual.parts.slice(0,5),masterId?(multi?'末图':'底部区域')+(art.active?'仅参考固定布景，不继承照明、文字或人物':'只参考环境布局和光线，不增加人物'):'',
      ...actors.map((a,i)=>(multi?'图'+(2*i+1)+'与'+(2*i+2):'从左第'+(i+1)+'列上半身下全身')+'仅属于'+a.name+'，'+a.description+'；起态：'+describe(a.start)+'；动作：'+a.action+'；尾态：'+describe(a.end)),
      d.jump?'明确时间跳切':'',visual.parts[5],/直视镜头|看向镜头/.test(visual.source)||actors.some(a=>[a.start.gaze,a.end.gaze].includes('镜头'))?'':'人物专注交流或道具，不看镜头，不摆拍',
      art.active?'参考照片仅锁定角色身份和穿着，场景照明按本镜美术方案执行。'+art.rules.join('。'):''].filter(Boolean).join('。');
    check(!local.test(prompt),'提示含本机路径，请移除');
    return {plan,model,prompt,refs,reference:{...inputs[0],others:inputs.slice(1)},digest:sha([plan,prompt,configHash(model),p.studio.rev,s.roleRefs,p.studio.bindings[C.bindingKey(s)],prior?.id])};
  }
  function list(ctx,cfg,p){
    const lib=state(p),draft=drafts.get(session(p));
    return {art:Art.catalog(p),models:models(cfg),scenes:lib.scenes,masters:sceneRefs(p).map(x=>({id:x.id,url:ctx.baseUrl+new URL(x.url).pathname})),shots:shots(p).map((s,i)=>{
      const r=lib.records[key(s)],failed=lib.failures.includes(key(s));
      return {id:s.id,sceneKey:s.sceneId,people:suggest(ctx,p,s),saved:r?.draft,review:r?.review,failed,
        draft:draft?.index===i?draft.patch:null,candidates:lib.candidates.filter(x=>x.key===key(s)).map(c=>({
          id:c.id,url:ctx.baseUrl+new URL(c.url).pathname,used:c.used,quality:c.quality,
          artLabel:c.plan?.art?.label,stale:c.record!==r?.id||!!r?.review||!matchesStyle(p,s,r,c)
        }))};
    })};
  }
  function matchesStyle(p,s,record,c){
    const fresh=Art.resolve(p,s,record?.draft?.art);
    return c.plan?.art ? fresh.stamp===c.plan.art.stamp : !fresh.active;
  }
  function chat(ctx,cfg,p,t){
    if(!p?.studio||t.length>160)return;
    const n=t.match(/第\s*(\d+|[一二两三四五六七八九十])\s*(?:个)?(?:分)?镜/);
    const num=n?(Number(n[1])||'零一二三四五六七八九十'.indexOf(n[1].replace('两','二'))):1;
    const i=num-1,shot=shots(p)[i],rec=shot&&state(p).records[key(shot)];
    let change;
    try{change=Art.chatDraft(p,shot,t,rec?.draft)}catch(e){return '请核对美术指导：'+e.message}
    if(change){
      if(!shot)return '当前集没有这一个镜头，请核对集数和镜号。';
      const context=p.title+' · 第 '+episode()+' 集 · 镜 '+num;
      const last=state(p).candidates.filter(c=>c.key===key(shot)).at(-1)?.quality;
      if(change.readOnly){
        const style=Art.resolve(p,shot,rec?.draft?.art);
        return context+' · '+(style.label||'沿用原画风')+'。'+(last?'最近候选：'+[...last.flags,...last.manual].join('；'):'暂未检测。')+' 打开导演调度查看美术指导。未生成。';
      }
      drafts.set(session(p),{index:i,patch:{art:change.art,focus:true}});
      return context+' · 已预填「'+change.label+'」'+(change.art.profile.banNeon?'、禁用霓虹':'')+'。仅本镜草稿，未出图。导演调度 → 美术指导核对；可另存为全剧默认。';
    }
    if(!/多人参考|只预览不生成|只重试失败镜头|只改机位|两人不要看镜头/.test(t))return;
    const retry=t.includes('只重试失败镜头'),second=/第二镜|第2镜/.test(t);
    const rows=list(ctx,cfg,p).shots;
    const index=retry?rows.findIndex(x=>x.failed):second?1:0;
    if(!rows[index])return '没有相符的镜头，未发起生成。';
    drafts.set(session(p),{index,patch:{...(second?{camera:'同轴侧向过肩，不看镜头'}:{}),focus:true}});
    return p.title+' · 第 '+episode()+' 集 · 仅预览，未生成。'+rows.map((r,i)=>i!==index&&(second||retry)?'':'第'+(i+1)+'镜 '+r.people.map(x=>bySlug(p,x.slug)?.name+'（'+x.status+'）').join('、')).filter(Boolean).join('；')+'。'+(second?'保留场景和衣装，同轴过肩，不看镜头。':'')+'打开导演调度 → 核对参考与动作 → 单镜确认。';
  }
  async function send(ctx,cfg,p,s,prepared){
    const result=await api.generateImage(ctx,{...cfg,image:prepared.model},prepared.prompt,prepared.reference,AbortSignal.timeout(150000));
    result.roleRefs=prepared.refs;result.direction=prepared.plan;
    return result;
  }
  async function endpoint(ctx,cfg,p,b){
    check(p.studio,'请先打开角色库');
    if(b.action==='directionList')return list(ctx,cfg,p);
    if(b.action==='directionArtSave'){
      check(!Scope.current()?.foreign&&p.id===b.projectId&&Number(b.episode)===episode(),'请先在对话中继续本项目');
      check(!running.has(p.id)&&!p.generating&&!p.studio.plan?.running,'请先等待本项目任务结束');
      if(Art.save(p,b)){drafts.delete(session(p));ctx.db.save(true)}
      return Art.catalog(p);
    }
    const s=shots(p).find(x=>x.id===b.shotId);
    check(s&&b.projectId===p.id&&Number(b.episode)===episode(),'请重新选择项目和镜头');
    const lib=state(p),k=key(s),old=lib.records[k],who=session(p);
    check(!running.has(p.id)&&!p.generating,'项目有任务在途');
    if(b.action==='directionInspect'){
      const c=lib.candidates.find(x=>x.id===b.candidate&&x.key===k);
      check(c&&available(ctx,c)&&!Scope.current()?.foreign,'请核对项目与候选图');
      const bytes=require('fs').readFileSync(api.mediaFileFromUrl(ctx,c.url));
      check(sha(bytes)===c.outputHash,'候选文件已变化，请核对');
      const art=Art.resolve(p,s,b.art||old?.draft?.art);
      check(art.active,'请先在上方选择美术方案');
      running.add(p.id);
      try{return await QA.review(bytes,art,c.plan.actors.length,undefined,c.plan.actors)}
      finally{running.delete(p.id)}
    }
    if(b.action==='directionPreview'){
      const out=build(ctx,cfg,p,s,b.draft);
      const token=id();
      for(const [n,t] of tickets)if(t.who===who||Date.now()>t.until)tickets.delete(n);
      tickets.set(token,{who,k,until:Date.now()+600000,draft:b.draft,digest:out.digest,old:old?.id});
      return {token,plan:out.plan,board:out.plan.strategy==='多人合并参考板'?'data:image/jpeg;base64,'+out.reference.buffer.toString('base64'):null};
    }
    check(!Scope.current()?.foreign,'请先在对话中继续本项目');
    if(b.action==='directionAdopt'){
      const c=lib.candidates.find(x=>x.id===b.candidate&&x.key===k);
      check(c&&available(ctx,c)&&old?.id===c.record&&!old.review,'候选已过期，请重新预览');
      check(matchesStyle(p,s,old,c),'美术版本已变化，请重新预览');
      if(c.plan.art?.active)check(b.reviewed===true,'请先核对亮度、招牌、人物与动作，再采用候选');
      const images=p.assets.image||=[],match=a=>a.groupKey===s.id&&Number(a.episode||1)===episode();
      check(sha(require('fs').readFileSync(api.mediaFileFromUrl(ctx,c.url)))===c.outputHash,'候选文件已变化');
      const fresh=build(ctx,cfg,p,s,old.draft);
      check(sha(fresh.plan.parts)===sha(c.plan.parts)&&fresh.plan.source===c.plan.source&&sha(fresh.plan.actors)===sha(c.plan.actors),'参考已变化，请重新预览');
      if(c.used)return {used:true};
      (lib.history??=[]).push(...images.filter(match));
      for(const x of lib.candidates)if(x.key===k)x.used=x===c;
      p.assets.image=images.filter(a=>!match(a)).concat({id:p.id+'-img-'+s.id,groupKey:s.id,section:'image',title:s.title,episode:episode(),status:'ready',url:c.url,thumbUrl:c.url,meta:{direction:c.plan,roleRefs:c.roleRefs,quality:c.quality}});
      api.syncDramaSections(p);ctx.db.save(true);return {used:true};
    }
    check(![p.studio.plan,p.studio.book].some(q=>q&&['running','paused','cancelling'].includes(q.state)),'请先结束在途角色任务');
    const ticket=tickets.get(b.token);
    check(ticket&&ticket.who===who&&ticket.k===k&&ticket.old===old?.id&&ticket.until>Date.now(),'预览已过期，请刷新');
    tickets.delete(b.token);
    const d=ticket.draft,out=build(ctx,cfg,p,s,d),plan=out.plan;
    check(ticket.digest===out.digest,'素材已变化，请重新预览');
    check(plan.sceneKey&&plan.layout,'请先认领场景并填入布局');
    check(!old?.locked||b.unlock,'镜头已锁定，请明确解锁');
    check(!plan.warnings.length||b.accept,'请确认场记差异或补过渡');
    check(b.confirm===true&&['directionSave','directionGenerate'].includes(b.action),'请明确确认本镜参考');
    p.direction=lib;
    if(!plan.sceneVersion){
      const scene={id:id(),sceneKey:plan.sceneKey,layout:plan.layout,masterId:plan.masterId,version:1+lib.scenes.filter(x=>x.sceneKey===plan.sceneKey).length};
      lib.scenes.push(scene);plan.sceneVersion=scene.id;
    }
    const record={...plan,id:id(),draft:{...d,sceneVersion:plan.sceneVersion,actors:plan.actors.map((a,i)=>({...d.actors[i],faceKey:a.faceKey,bodyKey:a.bodyKey,versions:a.versions}))}};
    lib.records[k]=record;
    if(old)(lib.revisions??=[]).push(old);
    const all=shots(p);
    for(const next of all.slice(all.indexOf(s)+1)){
      const r=lib.records[key(next)];
      if(!r||r.cut||r.sceneKey!==plan.sceneKey)break;
      if(!old||sha([old.layout,old.masterId,old.axis,old.actors])!==sha([plan.layout,plan.masterId,plan.axis,plan.actors]))r.review=true;
    }
    drafts.delete(who);ctx.db.save(true);
    if(b.action==='directionSave')return {saved:true};
    running.add(p.id);
    try{
      const result=await api.runDramaGeneration(ctx,cfg,p.id,{directed:out});
      const media=api.saveMedia(ctx,result.buffer,result.mime,'direction');
      const prev=all[all.indexOf(s)-1];
      const ref=prev&&!plan.cut&&lib.candidates.filter(c=>c.key===key(prev)&&c.plan.sceneKey===plan.sceneKey&&c.used).at(-1);
      const quality=await QA.review(result.buffer,plan.art,plan.actors.length,ref?.quality?.mean,plan.actors);
      const candidate={id:id(),key:k,record:record.id,status:'success',url:media.url,mime:media.mime,plan,quality,roleRefs:result.roleRefs,outputHash:sha(result.buffer)};
      lib.candidates.push(candidate);
      lib.failures=lib.failures.filter(x=>x!==k);
      ctx.db.save();return candidate;
    }catch{
      if(!lib.failures.includes(k))lib.failures.push(k);
      ctx.db.save();throw Error('本镜生成失败，未自动重试；请检查模型与额度');
    }finally{running.delete(p.id)}
  }
  return {endpoint,send,chat,matchesStyle,busy:p=>running.has(p.id),managed:(p,s)=>!!state(p).records[key(s)]};
}
module.exports={create,continuity,compose};
