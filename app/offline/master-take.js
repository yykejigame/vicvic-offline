'use strict';
// Independent single-source rehearsals. The model never sees edit instructions:
// it is asked for ONE fixed shot. Only a verified continuous source can be reframed.
const fs=require('node:fs'),path=require('node:path'),{randomUUID:uid}=require('node:crypto');
const run=require('node:util').promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),Transport=require('./motion-transport');
const Guard=require('./cast-guard'),Lab=require('./scene-lab'),Hands=require('./handoff');
const Lip=require('./dialogue-review'),Voice=require('./dialogue-score'),Motion=require('./motion-review');
const {safe}=require('./episode-plan'),Media=require('./screening');
const Settle=require('./settle');
const version='master-v19',allowed=[8,10,12];
const read=(ctx,api,a)=>Media.media(ctx,api,a.url,a.outputHash);
const videoStamp=(j,profile)=>sha([j.plan.clock?version:'master-v18',j.id,j.key,j.plan,j.start?.outputHash,j.end?.outputHash,j.checks,profile]);
function actorStamp(p,v,s){
  return sha([p.id,v.id,v.ep,s.id,s.beat,s.beat.castIds.map(slug=>{
    const a=p.characters.find(x=>x.slug===slug&&!x.mergedInto);
    check(a,'演员已变更，重新锁定');
    const k=p.studio?.chosen?.[slug];
    return [a.name,a.appearance,a.profile,a.suits,k,p.studio?.slots?.[k]?.selected,v.roster.find(x=>x.slug===slug)];
  })]);
}
async function still(file,sec){
  const {stdout}=await run(Lip.ffmpeg(),['-v','error','-nostdin','-threads','2','-ss',String(sec),'-i',file,'-map','0:v:0','-frames:v','1','-an','-vf','scale=720:1280','-q:v','2','-c:v','mjpeg','-f','image2pipe','pipe:1'],{encoding:'buffer',timeout:30000,maxBuffer:4*1024*1024});
  check(stdout.length>1024&&stdout[0]===255,'参考取帧失败');return {buffer:stdout,mime:'image/jpeg',strict:true};
}
function choose(p,ep,s,src,b){
  if(src==='plan')return null;
  const frame=String(src).startsWith('frame:');
  if(frame){
    const f=p.pipeline.frames.find(x=>x.id===src.slice(6)&&x.shotId===s.id&&x.ep===ep);
    check(f&&f.plan?.projectId===p.id&&f.plan.actors.length===2&&f.plan.actors.every((a,i)=>a.slug===s.beat.castIds[i]),'本镜双人参考与左右站位不一致');
    return {image:true,asset:f};
  }
  const t=p.pipeline.rehearsals?.find(r=>r.ep===ep&&r.number===s.index&&r.id===src&&r.reel&&r.status==='ready');
  if(t){
    check(!t.setup||t.setup.cast.every((a,i)=>a.slug===s.beat.castIds[i]),'试拍出镜顺序已改变');
    const ms=Number(b.atMs);
    check(Number.isInteger(ms)&&ms>=0&&ms+100<t.plan.rows[0].seconds*1000,'请从双人建立镜选择参考');
    return {image:false,asset:t.reel,at:ms/1000};
  }
  const reel=p.pipeline.screenings?.find(x=>x.digest===src&&x.ep===ep);
  const j=reel&&p.motionStudio?.jobs.find(j=>j.id===reel.scenes[s.index-1]?.jobId&&j.episode===ep);
  const ms=Number(b.atMs);
  check(j&&j.plan.projectId===p.id&&j.plan.refs[0]?.shotId===s.id&&j.plan.people?.length===2&&Number.isInteger(ms)&&ms>=0&&ms+100<s.durationSec*1000,'请选本场双人参考和有效时点');
  return {image:false,asset:reel,at:s.beat.at+ms/1000};
}
function compose(d,text,seconds,take){
  const line=safe(text?.line,30),reaction=safe(text?.reaction,55),motivation=safe(text?.motivation,100);
  check(line&&Array.from(line).length<=14&&reaction&&motivation,'对白不合规，本次停止，未进入后续付费步骤');
  const lock=Hands.contract(d);Hands.validate(lock);
  const clock=Settle.schedule(lock,line,seconds,take);
  const startMs=clock.start,durationMs=clock.duration;
  const cast=d.cast.map((c,i)=>({slug:c.slug,name:c.name,side:i?'右':'左'}));
  const receiver=d.cast[d.receiver];
  if(take)check(take.actor===receiver.slug&&take.text===line&&take.kind==='voice','干声角色或台词不符');
  const speech=Voice.resolve({mode:'native',auto:false,lines:[{actor:receiver.slug,text:line,startMs,durationMs,emotion:'自然克制',voice:receiver.voice}]},cast,seconds,[],()=>{});
  if(take){
    Object.assign(speech.lines[0],{on:clock.on,off:clock.off,take:take.id,hash:take.hash,version:take.version});
    delete speech.stamp;speech.stamp=sha(speech);
  }
  return {line,reaction,motivation,lock,speech,seconds,clock};
}
function keyPrompt(d,plan,last){
  const actors=d.cast.map((c,i)=>(i?'画面右侧':'画面左侧')+c.name+'：'+c.look).join('；');
  return ['9:16 竖屏真实摄影，单一现场，固定眼平机位。'+d.style,d.scene,actors,plan.lock.axis,
    last?'这是一张参考照片的动作落点。沿用原图全部构图和演员，只改变前臂姿势和视线。两张脸、发际线、年龄、发型、内外衣、袖口、身体位置与大小完全沿用参考。窗户、桌沿、光线和背景纹理位置都保持。':
      '固定腰上双人景，脸清楚、头顶留白，两人分别在画幅三分之一和三分之二处，桌面在画面下部，手完整可见。',
    last?'接收者已用约定的手独自拿稳唯一的'+d.prop+'，保持原物大小颜色，贴近桌面，抬眼看向递方。递方已经松开并收回手。':
      '唯一的'+d.prop+'在递方一侧，递方用约定的手拿着，接收者的手与物件分开。',
    '两人都在画面内，两人之外没有旁人，嘴部无遮挡。无文字、水印、招牌或拼贴。'].join(' ');
}
function videoPlan(r){
  const {seconds,speech,reaction,lock}=r.plan;
  const d=r.setup,s=d.cast[d.sender],t=d.cast[d.receiver],l=speech.lines[0];
  const lead=l.on/1000,close=l.off/1000;
  const clock=r.plan.clock;
  const prompt=['真人表演，整段'+seconds+'秒是一台固定三脚架拍下的同一条连续记录。镜头从始至终保持原来的双人构图。背景、相机、焦距、光线不动。每一帧只有参考中的这两个人，两张脸始终可见。人物外貌、年龄、发型、衣装逐帧保持一致。',
    lock.axis,'只发生一次交接：'+d.goal,
    s.name+'注视手上唯一的'+d.prop+'并伸向对方，'+t.name+'看向物件，双手分开。',
    clock?Settle.instruction(d,clock):'随后手指自然接触，接收者握稳，递方才放开并收回手。',
    lead+'秒前完成交接。接收者保持单手持物在胸口以下，'+reaction+'。'+close+'秒后保持对视和呼吸，自然收势。',
    '两人不离开画面，不出现别的人。禁止剪切、转场、拉近、变焦、反打、变脸、字幕、旁白和音乐。',Voice.prompt(speech)].join('\n');
  return {seconds,handoff:true,mode:clock?'first':'pair',resolution:'720P',people:d.cast.map(x=>({slug:x.slug,name:x.name})),speech,prompt,
    refs:(clock?[r.start]:[r.start,r.end]).map(a=>({hash:a.outputHash}))};
}
function create(api,H){
  const busy=new Set(),tickets=new Map();
  const active=p=>busy.has(p?.id);
  const list=(p,ep)=>(p.pipeline.masters||[]).filter(r=>r.episode===ep);
  const state=(ctx,p,ep)=>list(p,ep).map(r=>({
    id:r.id,anchor:r.setup.number,status:!active(p)&&['writing','drawing','submitting','waiting','checking','downloading'].includes(r.status)?'hold':r.status,
    reason:r.reason,seconds:r.seconds,submitCount:r.calls.length,source:r.setup.prop,checks:r.checks,
    axis:r.plan?.lock.axis,speaker:r.setup.cast[r.setup.receiver].name,line:r.plan?.line,
    start:r.start&&H.media(ctx,r.start.url),end:r.end&&H.media(ctx,r.end.url),master:r.master&&H.media(ctx,r.master.url),
    clock:r.plan?.clock,analysis:r.analysis,fix:r.fix&&{...r.fix,url:H.media(ctx,r.fix.url)},
    canFix:!!(!r.fix&&r.analysis?.sync?.eligible&&r.plan?.speech.lines[0]?.take&&comparable(r)&&!r.analysis.end.issues.length&&!r.analysis.hands?.issues.length&&!r.spikes.length&&r.quality.lowPct<65),scan:r.scan,quality:r.quality,lip:r.lip,findings:r.findings,spikes:r.spikes,
    canCompare:r.analysis?.version===Settle.version&&comparable(r),canQuery:!!ctx.db.data.masterReceipts?.[r.id],candidates:(r.candidates||[]).map(c=>({...c,url:H.media(ctx,c.url)}))
  }));
  function comparable(r){
    const q=r.quality;
    return !!(r.master&&r.scan&&!r.scan.stop&&r.scan.look?.status==='screened'&&!r.scan.scan.edges.length&&!r.scan.scan.flashes.length&&
      q?.samples>0&&q.hasAudio===true&&q.height===1280&&q.width===720&&Math.abs(q.seconds-r.seconds)<=.13&&
      r.lip?.hasAudio===true&&r.spikes&&Array.isArray(r.findings));
  }
  function save(ctx,p){p.pipeline.rev++;p.updatedAt=Date.now();ctx.db.save(true)}
  function post(ctx,p,r,kind,status){
    check(!r.calls.some(q=>q.kind===kind)&&r.calls.length<4,'防止重复请求');
    r.calls.push({kind,at:Date.now()});r.status=status;save(ctx,p);
  }
  function ticket(owner,type,key,rev,params){
    for(const [id,c] of tickets)if(c.until<=Date.now()||c.owner===owner&&c.type===type)tickets.delete(id);
    const token=uid();tickets.set(token,{owner,type,key,rev,params,until:Date.now()+600000});return token;
  }
  function consume(owner,type,b,p){
    const t=tickets.get(b.token);
    check(t&&t.until>Date.now()&&t.owner===owner&&t.type===type&&t.rev===p.pipeline.rev&&b.confirm===true&&b.acceptBudget===true,'请刷新并单独确认当前预算');
    tickets.delete(b.token);return t;
  }
  function verifyModels(m){
    check(m.video.ok&&m.video.sound&&m.video.resolutions.includes('720P'),'请选择支持首帧与原生对白的视频服务');
    check(api.profileReady(m.profiles.text)&&api.profileReady(m.profiles.image)&&H.referenceMode(m.profiles.image)==='inline','请配置文本、参考图和视频模型');
    check(!Object.keys(m.profiles.image.extraBody||{}).some(k=>['model','prompt','image','n','size'].includes(k)),'图片参数冲突');
  }
  async function setup(ctx,cfg,p,v,ep,b){
    const shots=p.shots.filter(s=>s.episode===ep),s=shots.find(x=>x.id===b.shotId);
    check(s?.beat.castIds.length===2&&v,'请先选定本集双人镜头');
    const source=choose(p,ep,s,b.source,b);
    const actorKey=actorStamp(p,v,s),m=H.models(ctx,cfg,p,b),seconds=Number(b.seconds||10);
    verifyModels(m);
    check(allowed.includes(seconds)&&m.video.durations.includes(seconds),'请选择支持的连续时长');
    let initial=null;
    if(source){
      const pathIn=read(ctx,api,source.asset);
      initial=source.image?{buffer:fs.readFileSync(pathIn),mime:source.asset.mime,strict:true}:await still(pathIn,source.at);
      check(initial.buffer.length<=12*1024*1024&&initial.buffer.length>1000,'参考图大小不合适');
    }
    const d=Lab.snapshot(p,v,shots,{direct:true,outputHash:source?.asset.outputHash||'plan'},b);
    const key=sha([version,d,actorKey,m.profiles,seconds,initial&&sha(initial.buffer)]);
    return {d,actorKey,seconds,m,key,initial};
  }
  async function draw(ctx,p,r,prepared){
    try{
      const {d,seconds,m,initial}=prepared;
      post(ctx,p,r,'text','writing');
      const answer=await api.completeTextModel(ctx,m.profiles.text,Lab.prompt(d),{signal:AbortSignal.timeout(150000)});
      const text=api.parseJsonLoose(answer);
      const take=(p.speechStudio?.takes||[]).findLast(t=>t.episode===r.episode&&t.kind==='voice'&&t.actor===d.cast[d.receiver].slug&&t.text===safe(text?.line,30));
      if(take)read(ctx,api,{url:take.url,outputHash:take.hash});
      r.plan=compose(d,text,seconds,take);
      const image={...m.profiles.image,size:'1152x2048'};
      const picture=async(kind,ref)=>{
        post(ctx,p,r,kind,'drawing');
        const f=await api.generateImage(ctx,{image},keyPrompt(d,r.plan,kind==='end'),ref,AbortSignal.timeout(160000));
        check(H.fingerprint(f.buffer)&&(!ref||sha(f.buffer)!==sha(ref.buffer)),'无效或重复图片');
        return f;
      };
      const a=initial||await picture('start',null);
      const store=(file)=>({...api.saveMedia(ctx,file.buffer,file.mime,'master-anchor'),outputHash:sha(file.buffer)});
      r.start=store(a);save(ctx,p);
      const startFile=read(ctx,api,r.start);
      const framing=await Guard.compare(startFile,startFile,2,{still:true,locked:true,speaker:d.receiver});
      if(framing.status!=='screened'){r.status='blocked';r.reason='首帧无法确认双人或说话人口部，停止生成';r.checks=framing;return}
      // Never feed a separately painted end pose to the video sampler.
      r.checks=framing;r.status='anchors';
    }catch(e){r.status='hold';r.reason='编排或生成锚点未完成，先核对上游记录。未重试。'}
    finally{busy.delete(p.id);save(ctx,p)}
  }
  function videoInput(ctx,cfg,p,v,r){
    const s=p.shots.find(t=>t.id===r.setup.shotId&&t.episode===v.ep);
    check(s&&actorStamp(p,v,s)===r.actorKey,'演员或镜表发生变化，需要重新核对');
    const m=H.models(ctx,cfg,p,r.modelKeys);
    check(sha(m.profiles)===r.profileKey,'配置已改变，原预览不再有效');
    const refs=(r.plan.clock?[r.start]:[r.start,r.end]).map(a=>({buffer:fs.readFileSync(read(ctx,api,a)),mime:a.mime}));
    const plan=videoPlan(r),video=m.profiles.video;
    Transport.build(video,plan,refs);
    return {refs,plan,video,key:videoStamp(r,video)};
  }
  async function film(ctx,p,r,input,existing){
    try{
      const {video,plan,refs}=input;
      if(!existing)post(ctx,p,r,'video','submitting');
      else{r.status='waiting';save(ctx,p)}
      const bytes=await Transport.run({profile:video,plan,refs,existing,isPublic:api.isRemotePublicUrl,
        onReceipt:id=>{(ctx.db.data.masterReceipts??={})[r.id]=id;r.status='waiting';save(ctx,p)},
        onStage:s=>{r.status=s;save(ctx,p)}});
      r.master={...api.saveMedia(ctx,bytes,'video/mp4','motion-master'),outputHash:sha(bytes),input:input.key};
      r.status='checking';save(ctx,p);
      const file=read(ctx,api,r.master),anchor=read(ctx,api,r.start);
      r.scan=await Guard.inspect(file,anchor,2,{locked:true});
      const q=r.quality=await Motion.inspect(file,anchor,r.end&&read(ctx,api,r.end),plan);
      r.lip=await Lip.inspect(file,plan.speech);
      await evaluate(r,file);
    }catch(e){
      r.status='hold';r.reason=r.master?'视频已保留，检查失败；不能自动通过。':'结果未明确，请核对原任务，未自动重试。';
    }finally{busy.delete(p.id);save(ctx,p)}
  }
  async function evaluate(r,file){
    const q=r.quality,line=r.lip?.lines?.[0];
    r.analysis=await Settle.inspect(file,videoPlan(r));
    r.spikes=r.analysis.spikes;
    const problems=[...r.scan.issues,...r.analysis.issues];
    if(r.scan.look?.status!=='screened')problems.push('角色未通过检查');
    if(!q?.samples||Math.abs(q.seconds-r.seconds)>.13||!q.hasAudio||q.width!==720||q.height!==1280)problems.push('音轨、时长或画幅不符合要求');
    if(!Number.isFinite(q?.lowPct)||q.lowPct>=65)problems.push('全画面低变化占比过高，请检查局部表演');
    if(r.spikes.length)problems.push('头尾局部突变：帧 '+r.spikes.map(t=>t.frame).join('、'));
    if(!line||line.uncertain||!Number.isFinite(line.offset)||!r.lip.hasAudio)problems.push('口型证据不足');
    if(Math.abs(line?.offset)>=140||line?.risks?.length||r.lip?.flags?.length)problems.push('口型或声音待复听');
    r.auditHash=sha([r.master.outputHash,r.plan,r.start.outputHash,r.analysis,r.scan]);
    r.findings=problems;
    r.reason=problems.join('；');r.status=r.scan.stop||!comparable(r)||problems.length?'blocked':'candidate';
  }
  async function endpoint(ctx,cfg,p,v,ep,b,owner){
    const kind=b.action;
    if(kind==='pipelineMasterState')return state(ctx,p,ep);
    check(v&&!H.occupied(p),'项目有进行中的操作');
    if(kind==='pipelineMasterPreview'){
      const z=await setup(ctx,cfg,p,v,ep,b);
      const token=ticket(owner,'anchors',z.key,p.pipeline.rev,b);
      return {token,text:1,images:z.initial?0:1,video:0,source:z.initial?'原片双人画面':'文字定妆',
        axis:Hands.contract(z.d).axis,units:z.d.fragments.length,models:Object.values(z.m.profiles).map(t=>t.model)};
    }
    if(kind==='pipelineMasterKeys'){
      const t=consume(owner,'anchors',b,p),z=await setup(ctx,cfg,p,v,ep,t.params);
      check(z.key===t.key&&p.pipeline.rev===t.rev&&!H.occupied(p)&&!list(p,ep).some(r=>r.key===z.key),'输入已改变或同一场次已提交');
      const r={id:uid(),key:z.key,episode:ep,seconds:z.seconds,setup:{...z.d,fragments:[]},actorKey:z.actorKey,
        modelKeys:z.m.keys,profileKey:sha(z.m.profiles),calls:[],created:Date.now()};
      (p.pipeline.masters??=[]).push(r);
      busy.add(p.id);void draw(ctx,p,r,z);
      return {id:r.id};
    }
    const r=list(p,ep).find(t=>t.id===b.id);check(r,'本集没有这一条母镜');
    if(kind==='pipelineMasterVideoPreview'){
      check(r.status==='anchors'&&r.checks&&!r.checks.stop,'请完成参考图与时序核对');
      const input=videoInput(ctx,cfg,p,v,r);
      return {token:ticket(owner,'video',input.key,p.pipeline.rev,r.id),seconds:r.seconds,video:1,model:input.video.model,mode:input.plan.mode,resolution:'720P',
        cue:r.plan.speech.lines.map(l=>({start:l.on,end:l.off,side:l.side}))};
    }
    if(kind==='pipelineMasterGenerate'){
      const t=consume(owner,'video',b,p);
      check(b.reviewed===true&&r.status==='anchors'&&t.params===r.id&&!r.checks.stop,'请先确认人物、道具与机位');
      const input=videoInput(ctx,cfg,p,v,r);check(input.key===t.key,'参考或配置已失效');
      busy.add(p.id);void film(ctx,p,r,input);return {id:r.id};
    }
    if(kind==='pipelineMasterQuery'){
      const ref=ctx.db.data.masterReceipts?.[r.id];
      check(b.confirm===true&&!r.master&&ref&&['hold','submitting','waiting','downloading'].includes(r.status),'没有可查询的回执');
      const input=videoInput(ctx,cfg,p,v,r);
      busy.add(p.id);void film(ctx,p,r,input,ref);return {id:r.id};
    }
    if(kind==='pipelineMasterInspect'){
      check(b.confirm===true&&r.master&&r.start&&(r.plan?.clock||r.end),'未生成母镜');
      busy.add(p.id);
      try{
        const file=read(ctx,api,r.master),first=read(ctx,api,r.start),last=r.end&&read(ctx,api,r.end);
        const plan=videoPlan(r);
        const scan=await Guard.inspect(file,first,2,{locked:true});
        const quality=await Motion.inspect(file,first,last,plan),lip=await Lip.inspect(file,plan.speech);
        const checked={...r,scan,quality,lip};await evaluate(checked,file);
        read(ctx,api,r.master);
        Object.assign(r,checked);save(ctx,p);
        return {status:r.status,issues:r.findings,canCompare:comparable(r)};
      }finally{busy.delete(p.id)}
    }
    if(kind==='pipelineMasterCorrect'){
      check(b.confirm===true&&!r.fix&&r.master&&videoInput(ctx,cfg,p,v,r).key===r.master.input&&r.analysis?.sync?.eligible&&r.plan?.speech.lines[0]?.take&&comparable(r),'请先复检原片和原始干声');
      busy.add(p.id);
      try{
        const file=read(ctx,api,r.master),first=read(ctx,api,r.start),plan=videoPlan(r);
        const scan=await Guard.inspect(file,first,2,{locked:true});
        const raw=await Settle.inspect(file,plan);
        check(!scan.stop&&!scan.issues.length&&scan.look.status==='screened'&&!raw.end.issues.length&&!raw.hands?.issues.length&&
          !raw.spikes.length&&r.quality.lowPct<65&&raw.sync?.eligible&&raw.sync.offset===r.analysis.sync.offset,'原片存在动作、角色或声画风险');
        const fix=await require('./voice-patch').correct(ctx,api,p,ep,file,plan,raw.sync);
        const media={...api.saveMedia(ctx,fix.bytes,'video/mp4','motion-master'),outputHash:sha(fix.bytes)};
        const out=read(ctx,api,media),next={...r,plan:{...r.plan,speech:fix.speech},master:media};
        next.scan=await Guard.inspect(out,first,2,{locked:true});
        next.quality=await Motion.inspect(out,first,null,plan);
        next.lip=await Lip.inspect(out,fix.speech);
        await evaluate(next,out);
        check(next.status==='candidate'&&read(ctx,api,r.master)===file,'修正后仍有异常，保留原片');
        r.fix={...media,sourceHash:r.master.outputHash,report:fix.report,analysis:next.analysis,diagnosticOnly:true};
        try{save(ctx,p)}catch(e){delete r.fix;throw e}
        return {id:r.id,report:fix.report};
      }finally{busy.delete(p.id)}
    }
    if(kind==='pipelineMasterConform'){
      check(r.analysis?.version===Settle.version&&comparable(r)&&['candidate','blocked'].includes(r.status)&&b.confirm===true&&b.reviewed===true,'身份、额外切镜或音轨检查未通过，保留母镜');
      check(r.status==='candidate'||b.diagnosticOnly===true,'存在动态或口型风险，只能生成带警示的对照样片');
      check(videoInput(ctx,cfg,p,v,r).key===r.master.input&&r.auditHash===sha([r.master.outputHash,r.plan,r.start.outputHash,r.analysis,r.scan]),'母镜与身份锁发生变化，请复检');
      busy.add(p.id);
      try{
        const pipeline=require('./master-compose');
        const result=await pipeline.render(api,ctx,r,b);
        result.diagnosticOnly=true;result.findings=[...new Set([...r.findings,...result.review.issues])];
        if(!r.candidates?.some(c=>c.digest===result.digest)){
          (r.candidates??=[]).push(result);save(ctx,p);
        }
        return {id:r.id,digest:result.digest,url:H.media(ctx,result.url)};
      }finally{busy.delete(p.id)}
    }
    throw Error('未知母镜操作');
  }
  return {state,active,endpoint};
}
module.exports={create,compose,videoPlan,keyPrompt,choose,actorStamp};
