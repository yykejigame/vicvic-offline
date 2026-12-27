'use strict';
const fs=require('node:fs');
const D=require('./role-director');
const {id,hash,str,list,unique,active}=D;
const Scope=require('./project-scope');
const C=require('./casting');
const Art=require('./art-direction'),QA=require('./art-review');
const BUILD='performance-15.0-050450';
const ep=()=>Scope.current()?.ep||1;
const old=q=>q&&!C.valid(q);
const archive=q=>({id:q.id,state:'archived',total:q.jobs.length,issues:['旧计划只读，授权已作废'],jobs:[],legacy:true,success:0,reuse:0,failed:0,cancelled:0});
const assert=(b,msg)=>{if(!b) throw new Error(msg);};
const openState=s=>['running','paused','interrupted','cancelling'].includes(s);
const done=s=>['success','reuse'].includes(s);
const key=(slug,look)=>'slot-'+hash([slug,look||'anchor']).slice(0,32);
const slot=(p,k)=>p.studio.slots[k];
const current=s=>s?.versions.find(v=>v.id===s.selected);
const anchor=(p,c)=>{
  const t=c&&slot(p,key(c.slug)),v=current(t);
  return t?.slug===c?.slug&&!t?.look&&(!v?.slug||v.slug===c.slug)&&(!v?.projectId||v.projectId===p.id)?v:undefined;
};
const bySlug=(p,s)=>active(p).find(c=>c.slug===s);
const Board=require('./board');
const {frame:framing,label}=Board;
const limits=new WeakMap(), live=new WeakSet();
function stats(plan) {
  if(!plan) return null;
  if(old(plan))return {...archive(plan),people:plan.people,waiting:0};
  const r={id:plan.id,state:plan.state,total:plan.jobs.length,success:0,reuse:0,waiting:0,running:0,failed:0,cancelled:0,
    create:0,redraw:0,missing:0,pending:plan.issues.length,people:plan.people};
  for(const j of plan.jobs){
    r[j.status]++;
    if(j.action==='create') r.create++;
    if(j.action==='redraw') r.redraw++;
    if(j.missing) r.missing++;
  }
  return r;
}
function coverage(p) {
  const b=p?.studio?.book;
  if(!b) return null;
  const good=b.chunks.filter(x=>x.state==='success');
  return {id:b.id,state:b.state,total:b.chunks.length,chapters:b.chapters.length,completed:good.length,
    unanalysed:b.chunks.filter(x=>!['success','failed'].includes(x.state)).length,failed:b.chunks.filter(x=>x.state==='failed').length,chars:b.length,covered:good.reduce((n,x)=>n+x.end-x.start,0),
    reason:b.reason,complete:b.complete && b.state==='complete' && good.length===b.chunks.length};
}
function summary(p) {
  const s=p?.studio;
  if(!s) return null;
  const plan=stats(s.plan),book=coverage(p);
  if(plan?.state==='running' && !live.has(s.plan)) plan.state='interrupted';
  if(book?.state==='running' && !live.has(s.book)) book.state='interrupted';
  return {plan,book,stale:(p.shots||[]).filter(sh=>sh.roleStale||p.reviewShots?.[sh.id]).length,
    people:active(p).length,review:active(p).filter(c=>c.review).length,
    busy:[plan,book].some(x=>x && ['running','cancelling'].includes(x.state))};
}
function describe(p) {
  const s=summary(p);
  if(!s) return '';
  const {plan:a,book:b}=s;
  return [
    '角色库 '+s.people+' 人 · 待核对 '+s.review+(s.stale?' · '+s.stale+' 个分镜引用已过期，未自动重跑':''),
    b && '原著 '+b.completed+'/'+b.total+' 段 · '+b.covered+'/'+b.chars+' 字 · 失败 '+b.failed+' 段 · '+(b.complete?'已覆盖全文':b.reason || '尚未覆盖全文'),
    a?.legacy?'旧计划 '+a.total+' 项只读，授权已作废，请按本集重算预览':a && '角色计划 '+a.people+' 人 / '+a.total+' 项 · 新建 '+a.create+' · 强制重绘 '+a.redraw+' · 缺失 '+a.missing+
      ' · 待核对 '+a.pending+' · 待确认 '+(a.state==='preview'?a.waiting:0)+'\n成功 '+a.success+' · 精确复用 '+a.reuse+' · 等待 '+a.waiting+' · 进行中 '+a.running+' · 失败 '+a.failed+' · 取消 '+a.cancelled+
      (a.state==='preview'?'（预览，未执行）':!a.success?'（本批尚无新图）':''),
    ...(s.plan?.state==='preview'?p.studio.plan.issues:[])
  ].filter(Boolean).join('\n');
}
function projectRoster(p,sess) {
  const roster=active(p);
  if(sess && sess.projectId===p.id && sess.plan) sess.plan.characters=roster.map(({slug,name,bio,appearance})=>({slug,name,bio,appearance}));
  const olds=p.assets.character||[];
  p.assets.character=roster.map(c=>{
    const a=olds.find(x=>x.groupKey===c.slug&&!c.originalSlug)||{id:p.id+'-char-'+c.slug,section:'character',episode:1,width:1024,height:1024,status:'pending'};
    const v=anchor(p,c);
    return {...a,title:c.name,groupKey:c.slug,
      ...(v?{status:'ready',url:v.url,thumbUrl:v.url,mimeType:v.mime,remoteUrl:v.remoteUrl||'',errorMsg:''}:{}),
      meta:{...a.meta,name:c.name,bio:c.bio,prompt:c.appearance,view:'方向未知',version:v?.id}};
  });
}
function initialize(p,sess) {
  if(p.studio) return;
  p.assets ||= {};
  p.assets.character ||= [];
  p.characters ||= [];
  const s=p.studio={schema:3,slots:{},chosen:{},bindings:{},rev:0};
  const used=new Set(),collisions=new Set();
  for(const c of p.characters)if(c.slug){if(used.has(c.slug))collisions.add(c.slug);used.add(c.slug)}
  used.clear();
  for(const c of p.characters){
    if(collisions.has(c.slug)){c.review=true;c.originalSlug=c.slug}
    if(!c.slug||used.has(c.slug)) c.slug='cast-'+hash([p.id,c.name,used.size]).slice(0,24);
    used.add(c.slug);
  }
  s.originalAssets=structuredClone(p.assets.character);
  for(const a of p.assets.character){
    let c=collisions.has(a.groupKey)?null:bySlug(p,a.groupKey);
    if(!c) {
      const hits=p.characters.filter(c=>c.name===a.title&&!collisions.has(c.originalSlug));
      if(hits.length===1) c=hits[0];
      else {
        c={slug:a.groupKey&&!used.has(a.groupKey)?a.groupKey:'cast-'+hash([p.id,a.id,p.characters.length]).slice(0,24),originalSlug:a.groupKey,name:a.title||a.meta?.name||'未命名',bio:a.meta?.bio,appearance:a.meta?.prompt,review:true};
        used.add(c.slug);p.characters.push(c);
      }
      a.groupKey=c.slug;
    }

    if(!a.url||a.status==='failed') continue;
    const k=key(c.slug);
    const t=s.slots[k] ||= {key:k,slug:c.slug,look:null,versions:[]};
    const v={id:id(),projectId:p.id,slug:c.slug,number:t.versions.length+1,status:'success',legacy:true,url:a.url,remoteUrl:a.remoteUrl,mime:a.mimeType||'image/png',createdAt:p.updatedAt||0};
    t.versions.push(v);
    if(!t.selected||a.status==='ready') t.selected=v.id;
    s.chosen[c.slug]=k;
  }
  projectRoster(p,sess);
}
function selection(p,shot) {
  const bind=p.studio.bindings[C.bindingKey(shot)];
  const members=unique(bind || (shot.confirmed&&Array.isArray(shot.castIds)?shot.castIds:[]));
  return members.map(slug=>{
    const c=bySlug(p,slug),pin=Board.bound(p,shot,slug);
    const outfit=pin?.look.outfit||shot.outfitByActor?.[slug],angle=shot.angleByActor?.[slug]||shot.angle,frame=shot.framing;
    const pose=pin?.look.pose||shot.poseByActor?.[slug]||shot.pose,expression=pin?.look.expression||shot.expressionByActor?.[slug];
    const match=outfit||angle||frame||pose||expression?Object.values(p.studio.slots).find(t=>t.slug===slug&&t.look&&(!outfit||t.look.outfit===outfit)&&(!angle||t.look.angle===angle||Board.direction(t.look)===angle)&&(!pose||(t.look.pose||'站立')===pose)&&(!expression||expression===t.look.expression)&&(!frame||framing(t.look)===frame)&&current(t)?.anchorId===anchor(p,c||{slug})?.id):null;
    const k=pin?.key||match?.key||p.studio.chosen[slug]||key(slug),t=slot(p,k),v=current(t);
    const missing=!!(!pin&&(outfit||angle||frame||pose||expression)&&!match);
    return {slug,characterId:slug,key:k,missing,source:pin?pin.scene?'场次指定':'人工指定':match?'机位推荐':'当前选用',pinned:pin?.version,name:c?.name,version:v?.id||null,look:t?.look||null,
      stale:missing||!c||!v||Board.outdated(c,t,v)||!!(pin&&(pin.version!==v.id||pin.anchorId!==v.anchorId))||t.slug!==slug||v.projectId&&v.projectId!==p.id||v.slug&&v.slug!==slug||!!(t?.look && v.anchorId!==anchor(p,c)?.id)};
  });
}
function checkShots(p) {
  if(!p.studio) return;
  for(const shot of p.shots||[]) {
    const refs=selection(p,shot);
    const img=(p.assets.image||[]).find(a=>a.groupKey===shot.id && Number(a.episode||1)===Number(shot.episode||1) && a.url);
    const old=img?.meta?.roleRefs;
    if(!shot.archivedRoleRefs&&shot.roleRefs?.length&&!p.studio.bindings[C.bindingKey(shot)]&&!shot.confirmed)shot.archivedRoleRefs=shot.roleRefs;
    shot.roleRefs=refs;
    shot.roleStale=refs.some(r=>r.stale) || !!(img && (refs.length || old?.length) && hash(old||[])!==hash(refs));
    if(img) img.roleStale=shot.roleStale;
  }
}
function referenceMode(profile) {
  if(profile.supportsReference===false || profile.supportsReferenceImage===false || profile.editMode==='none' ||
      /^(dall-e-3|imagen-3\.0-generate)/i.test(profile.model||'')) return '';
  if(profile.bodyTemplate) {
    const tpl=JSON.stringify(profile.bodyTemplate);if(!tpl.includes('{prompt}'))return '';
    if(/^(GET|HEAD)$/i.test(profile.submitMethod)) return '';
    return /\{image(?:Base64|DataUrl)\}/.test(tpl)?'inline':/\{imageUrl\}/.test(tpl)?'public':'';
  }
  if(/^(gemini|google)$/i.test(profile.provider)) return 'inline';
  if(/^(openai|openai-compatible|compatible|seedream)$/i.test(profile.provider||'openai') &&
      /^(json|multipart)$/i.test(profile.editMode||'multipart')) return 'inline';
  return '';
}
function configHash(profile) {
  const {provider,model,baseUrl,editPath,generationPath,size,extraBody,bodyTemplate,editMode}=profile;
  return hash({key:profile.key,version:profile.version,provider,model,baseUrl,editPath,generationPath,size,extraBody,bodyTemplate,editMode,ref:referenceMode(profile)});
}
function signature(p,c,look,model,parent,note) {
  return hash(['board9',Board.digest(c,look),look&&framing(look),p.id,c.slug,c.name,c.identity,c.appearance,c.bio,p.settings?.style,look,model,look?parent:null,note]);
}
function snapshot(p,profile){
  return hash([p.id,p.studio.rev,p.studio.compositions,p.studio.casting,p.shots,p.docs?.script,p.studio.bindings,configHash(profile),p.settings?.style,active(p).map(c=>[c.slug,c.name,c.identity,c.appearance,c.bio,c.profile,c.suits,c.preferred,c.review]),
    Object.values(p.studio.slots).map(t=>[t.key,t.selected])]);
}
// Bound image work across projects, not only within a single batch.
async function permit(ctx,fn) {
  if(!limits.has(ctx)) limits.set(ctx,{free:2,queue:[]});
  const q=limits.get(ctx);
  if(q.free) q.free--; else await new Promise(resolve=>q.queue.push(resolve));
  try {return await fn();} finally {if(q.queue.length) q.queue.shift()(); else q.free++;}
}
function create(api) {
  const profile=(ctx,cfg)=>api.resolveImageProfile(cfg,api.getDramaPrefs(ctx.db,cfg).imageModelKey);
  const textProfile=(ctx,cfg)=>api.resolveTextProfile(cfg,api.getDramaPrefs(ctx.db,cfg).textModelId);
  const session=(ctx,p)=>{const s=Scope.current()?.sess??ctx.db.data.dramaSessions?.[Scope.key(p.id,1)]??ctx.db.data.dramaSessions?.['106'];return s?.projectId===p.id?s:null;};
  function save(ctx,p,refresh=false) {
    if(refresh) {
      projectRoster(p,session(ctx,p));
      checkShots(p);
      api.syncDramaSections(p);
      p.studio.rev++;
    }
    p.updatedAt=Date.now();
    ctx.db.save(true);
  }
  function access(ctx,p){
    initialize(p,session(ctx,p));
    // Crash recognition only on explicit opening of this project. Nothing runs at startup.
    for(const q of [p.studio.plan,p.studio.book]){
      if(!q || q===p.studio.plan&&old(q) || live.has(q) || !openState(q.state)) continue;
      if(q===p.studio.plan&&(q.boot!==Scope.boot||q.modelChanged)){
        q.state='expired';save(ctx,p);continue;
      }
      let dirty=false;
      for(const j of q.jobs||q.chunks){
        if(j.status==='running'){j.status='failed';j.error='执行中断，结果未知，请核对后手动重试';dirty=true;}
        if(j.state==='running'){j.state='failed';dirty=true;}
      }
      if(q.state==='running'||q.state==='cancelling'||dirty){
        q.state=q.state==='cancelling'?'cancelled':'interrupted';
        save(ctx,p);
      }
    }
    return p.studio;
  }
  function fingerprint(b){
    if(!b?.length)return '';
    if(process.versions.electron){
      const im=require('electron').nativeImage.createFromBuffer(b);
      if(im.isEmpty())return '';
      return require('crypto').createHash('sha256').update(im.toBitmap()).digest('hex');
    }
    if(!(b.length>30&&(b.toString('hex',0,8)==='89504e470d0a1a0a'&&b.includes(Buffer.from('IEND'))||b[0]===255&&b[1]===216&&b.includes(Buffer.from([255,217]))||b.toString('ascii',8,12)==='WEBP'||b.toString('ascii',0,3)==='GIF')))return '';
    return require('crypto').createHash('sha256').update(b).digest('hex');
  }
  const cache=new Map();
  function fileDigest(ctx,v) {
    try{
      const f=api.mediaFileFromUrl(ctx,v?.url);
      if(!f)return '';
      const st=fs.statSync(f),tag=[st.ino,st.size,st.mtimeMs,st.ctimeMs].join(':');
      if(cache.get(f)?.tag!==tag){
        if(cache.size>=2048)cache.delete(cache.keys().next().value);
        cache.set(f,{tag,value:fingerprint(fs.readFileSync(f))});
      }
      return cache.get(f).value;
    }catch{return ''}
  }
  function available(ctx,v) {
    if(v?.status!=='success' || !v.url) return false;
    const digest=fileDigest(ctx,v);
    return !!digest&&(!v.digest||v.digest===digest);
  }
  function reference(ctx,profile,v) {
    const mode=referenceMode(profile);
    assert(mode,'所选模型不支持参考图，请更换模型后重算');
    const remoteUrl=[v?.remoteUrl,v?.url].find(api.isRemotePublicUrl);
    if(mode==='public'){
      assert(remoteUrl,'模型要求公网参考图，当前仅有本机文件');
      return {strict:true,remoteUrl};
    }
    const f=api.mediaFileFromUrl(ctx,v?.url);
    assert(f && fs.existsSync(f),'缺少本地身份锚点，请先补图');
    assert(available(ctx,v),'参考文件已变化，请核对');
    const buffer=fs.readFileSync(f);
    assert(buffer.length,'身份锚点为空');
    return {strict:true,buffer,mime:v.mime||'image/png',remoteUrl:remoteUrl||''};
  }
  function checkIdle(p){
    assert(!p.generating && ![old(p.studio.plan)?null:p.studio.plan,p.studio.book].some(q=>q && (openState(q.state)||live.has(q))),'仍有任务，请先完成或取消');
  }
  function preview(ctx,cfg,p,input,internal=false,modelKey=null) {
    const s=access(ctx,p);
    if(!internal)checkIdle(p);
    assert(!Scope.current()?.p||Scope.current().p===p,'项目已变化，请重新选择');
    const cast=C.roster(p,ep());
    const limit=Number(input.limit??24),budget=Number(input.budget??limit);
    assert(Number.isSafeInteger(limit)&&limit>=1&&limit<=24&&Number.isSafeInteger(budget)&&budget>=0&&budget<=24,'每批上限和调用预算须为整数，最多 24');
    const smart=input.smart===true||input.all===true&&input.smart!==false&&!input.reset&&!list(input.angles).length&&!list(input.outfits).length&&!list(input.expressions).length&&!input.pairs?.length;
    const spec={pose:str(input.pose,40),emotion:str(input.emotion,40),smart,limit,budget,wardrobe:input.wardrobe===true,all:input.all===true,ids:list(input.ids),mode:input.mode==='redraw'?'redraw':'fill',
      reset:input.reset===true,base:input.base===true||smart&&input.mode!=='redraw',angles:list(input.angles),outfits:list(input.outfits),expressions:list(input.expressions),
      combine:['pairs','cross'].includes(input.combine)?input.combine:'separate',note:str(input.note,900),
      pairs:Array.isArray(input.pairs)?input.pairs.map(x=>({slug:str(x?.slug),outfit:str(x?.outfit),angle:str(x?.angle),expression:str(x?.expression)})):[]};
    const issues=list(input.issues);
    if(spec.smart&&spec.expressions.length)issues.push('请取消智能模式后明确表情与角度组合');
    if(input.series===true){
      spec.all=false;
      spec.ids=cast.rows.filter(r=>r.formal&&(!spec.ids.length||spec.ids.includes(r.slug))).map(r=>r.slug);
    }
    if(spec.all)spec.ids=cast.ids.filter(x=>!spec.ids.length||spec.ids.includes(x));
    if(input.all===true&&spec.pairs.length)spec.pairs=spec.pairs.filter(x=>!x.slug||spec.ids.includes(x.slug));
    spec.all=false;
    const index=new Map(active(p).map(c=>[c.slug,c]));
    const targets=cast.rows.filter(r=>spec.ids.includes(r.slug));
    const people=targets.map(r=>index.get(r.slug));
    if(!people.length)issues.push('本集范围未确认，请手工加入演员或绑定分镜');
    if(targets.some(r=>r.risk||!r.selected&&(r.kind!=='人物'||r.locked)))issues.push('请先核对身份、排除项或手动纳入特殊角色');
    if(people.length!==spec.ids.length) issues.push('请核对目标角色');
    if(spec.pairs.some(x=>x.slug && !people.some(c=>c.slug===x.slug))) issues.push('配对含未选角色');
    if(Scope.current()?.p===p&&!p.modelPrefs)p.modelPrefs=api.getDramaPrefs(ctx.db,cfg);
    const requested=modelKey||p.modelPrefs?.imageModelKey;
    if(requested&&!api.getDramaModelOptions(cfg).image.some(x=>x.key===requested))issues.push('项目图片模型已不可用，请重新选择');
    const image=modelKey?api.resolveImageProfile(cfg,modelKey):profile(ctx,cfg), model=configHash(image),jobs=[];
    const canRef=referenceMode(image);
    let total=0;
    const batch=Number(input.batch??1);
    assert(Number.isSafeInteger(batch)&&batch>=1,'批次无效');
    const first=(batch-1)*limit;
    const common=!spec.smart&&spec.combine!=='pairs'?D.combos(spec,''):null;
    for(const row of targets){
      const c=index.get(row.slug);

      let looks=spec.smart?C.targets(spec.outfits.length?spec.outfits:row.outfits.length?row.outfits:c.preferred?[c.preferred.outfit]:[],spec.angles):common||D.combos(spec,c.slug);
      const pose=spec.pose||(spec.smart&&c.preferred?.pose);
      const emotion=spec.emotion||(spec.smart&&c.preferred?.expression);
      if(pose||emotion)looks=looks.map(l=>({...l,expression:emotion||l.expression,...(pose&&pose!=='站立'?{pose}:{})}));
      if(!looks.length && !spec.base && !spec.reset) {issues.push('请指定目标组合或基础照');continue;}
      const prev=anchor(p,c);
      const valid=available(ctx,prev);
      if(valid&&prev?.requiresReview&&!prev.approved&&looks.length)issues.push(c.name+' 请先人工核对基础照并重算');
      if(looks.length&&(!valid||spec.reset||spec.base&&spec.mode==='redraw')&&!spec.wardrobe){
        (spec.deferred??=[]).push({slug:c.slug,count:looks.length});
        looks=[];
      }
      let newBase=false;
      function add(look,baseNeeded) {
        const position=total++;
        if(position<first||position>=first+limit)return false;
        const k=key(c.slug,look), old=current(slot(p,k)), present=available(ctx,old)&&slot(p,k).slug===c.slug&&(!old.projectId||old.projectId===p.id)&&(!old.slug||old.slug===c.slug);
        const sig=signature(p,c,look,model,prev?.id,spec.note);
        const force=spec.mode==='redraw' || !look && spec.reset;
        const reuse=!force && !baseNeeded && present && (!look || old.signature===sig&&old.anchorId===prev?.id&&old.slug===c.slug&&old.projectId===p.id);
        const needsRef=!!look || (valid && !spec.reset);
        if(!reuse && needsRef && !canRef) issues.push('模型不支持参考图，请更换模型');
        if(!reuse && needsRef && !baseNeeded && canRef==='public' && ![prev?.remoteUrl,prev?.url].some(api.isRemotePublicUrl)) issues.push(c.name+' 缺少公网参考图');
        if(!reuse && needsRef && valid && !baseNeeded && canRef==='inline' && !api.mediaFileFromUrl(ctx,prev.url)) issues.push(c.name+' 缺少本地参考素材');
        const job={key:k,characterId:c.slug,outfitId:look&&hash([p.id,c.slug,look.outfit]),framing:look&&framing(look),referenceDigest:needsRef&&valid?fileDigest(ctx,prev):null,slug:c.slug,name:c.name,look,signature:sig,missing:!present,
          action:reuse?'reuse':force?'redraw':'create',status:reuse?'reuse':'waiting',
          version:reuse?old.id:null,anchorId:needsRef&&!baseNeeded?prev?.id:null,
          depends:look && baseNeeded?key(c.slug):null,attempts:0};
        jobs.push(job);
        return !reuse;
      }
      const includeBase=!spec.wardrobe&&(spec.base||spec.reset||!valid);
      const end=total+Number(includeBase)+looks.length;
      if(end<=first||total>=first+limit){total=end;continue;}
      if(!valid&&(spec.wardrobe||total<first))issues.push(c.name+' 缺少身份参考图，请先补基础照');
      if(includeBase)newBase=add(null,false);
      for(const look of looks)add(look,newBase);

    }
    if(jobs.some(j=>!done(j.status))&&!api.profileReady(image)) issues.push('请配置图片模型');
    assert(new Set(jobs.map(j=>j.key)).size===jobs.length,'组合重复');
    const calls=jobs.filter(j=>!done(j.status)).length;
    if(total>limit&&!spec.base&&!spec.wardrobe&&people.some(c=>!available(ctx,anchor(p,c))))issues.push('请先单独补齐基础照，再拆分造型以固定批次范围');
    if(total>limit&&input.batch==null)issues.push('请拆分小批并二次核对');
    if(calls>budget)issues.push('本批超出调用预算');
    if(!jobs.length)issues.push('本批无目标');
    if(s.plan)(s.savedPreviews??=[]).push(s.plan);
    const plan=s.plan={gate:2,batch,total,batches:Math.ceil(total/limit),calls,cost:null,owner:Scope.current()?.w,epoch:Scope.current()?.active?.epoch,episode:Scope.current()?.ep||1,boot:Scope.boot,id:id(),projectId:p.id,state:'preview',snapshot:snapshot(p,image),createdAt:Date.now(),
      modelKey,model,modelName:image.model,spec,people:people.length,issues:unique(issues),jobs};
    save(ctx,p);
    return plan;
  }
  async function render(ctx,image,p,plan,j) {
    const c=bySlug(p,j.slug);
    assert(c,'人物已变更，请重新预览');
    const parent=j.depends ? plan.jobs.find(x=>x.key===j.depends) : null;
    if(parent){
      assert(done(parent.status),'身份锚点失败，请先重试基础照');
      j.anchorId=parent.version;
    }
    const v=anchor(p,c);
    if(j.anchorId) assert(v?.id===j.anchorId&&j.referenceDigest===fileDigest(ctx,v),'锚点已变更，请重新预览');
    if(j.look) assert(j.anchorId&&(!v.requiresReview||v.approved),'缺少已核对角色参考');
    const ref=j.anchorId ? reference(ctx,image,v) : null;
    const sig=signature(p,c,j.look,plan.model,j.anchorId,plan.spec.note);
    if(!parent) assert(sig===j.signature,'输入已变更，请重新预览');
    j.signature=sig;
    const prompt=['只画一人，竖屏短剧角色设定，干净背景，高清。',c.name,c.identity,c.bio,c.appearance,
      p.settings?.style,Board.describe(c,j.look),plan.spec.note,ref?'固定参考人物的五官、年龄、发型、脸型、体型和关键特征。同套服装保持材质颜色配饰一致，按指定方向转动人物，侧面为90度，背面不可回头，全身须从头到脚。':'独立身份基础定妆照。',
      '本张唯一目标：'+label(j.look)].filter(Boolean).join('；');
    assert(!/(?:file:\/\/|\/Users\/|\/private\/|https?:\/\/(?:127\.|localhost|0\.0\.0\.0))/.test(prompt),'提示中含本机地址，请移除');
    const signal=AbortSignal.timeout(120000);
    const out=await api.generateImage(ctx,{image},prompt,ref,signal);
    assert(out?.buffer?.length && /^image\//.test(out.mime||''),'图片模型未返回有效图片');
    assert(p.studio.plan===plan && bySlug(p,j.slug)===c,'计划已变更');
    assert(!j.anchorId||anchor(p,c)?.id===j.anchorId,'人物版本发生变化，请复核');
    assert(j.key===key(c.slug,j.look)&&plan.projectId===p.id,'产物归属不一致');
    const digest=fingerprint(out.buffer);
    assert(digest,'图片损坏，请重新绘制');
    assert(!Object.values(p.studio.slots).some(t=>t.versions.some(x=>x.digest===digest))&&(!ref?.buffer||digest!==fingerprint(ref.buffer)),'模型重复返回已有图片，请复核模型');
    const saved=api.saveMedia(ctx,out.buffer,out.mime,'drama-role');
    const t=p.studio.slots[j.key] ||= {key:j.key,slug:c.slug,look:j.look,versions:[]};
    assert(t.slug===j.slug&&key(t.slug,t.look)===j.key&&plan.projectId===p.id,'产物归属不一致，请人工核对');
    const next={digest,design:Board.digest(c,j.look),requiresReview:!j.look,characterId:j.slug,outfitId:j.look&&hash([p.id,j.slug,j.look.outfit]),framing:j.look&&framing(j.look),projectId:p.id,slug:j.slug,episode:plan.episode,id:id(),number:t.versions.length+1,status:'success',signature:sig,url:saved.url,mime:saved.mime,
      remoteUrl:api.isRemotePublicUrl(out.remoteUrl)?out.remoteUrl:'',createdAt:Date.now(),
      anchorId:j.anchorId,model:plan.modelName,planId:plan.id,note:plan.spec.note};
    t.versions.push(next);
    t.selected=next.id;
    if(!j.look) {
      if(!p.studio.chosen[c.slug]||plan.spec.reset) p.studio.chosen[c.slug]=j.key;
      if(!p.coverUrl) p.coverUrl=p.coverThumbUrl=next.url;
    }
    j.version=next.id;
    j.status='success';
    save(ctx,p,true);
  }
  function run(ctx,cfg,p,plan,only) {
    if(live.has(plan)) return;
    live.add(plan);
    const image=plan.modelKey?api.resolveImageProfile(cfg,plan.modelKey):profile(ctx,cfg);
    plan.state='running';
    save(ctx,p);
    const worker=async()=>{
      while(plan.state==='running'){
        const j=plan.jobs.find(x=>x.status==='waiting' && (!only||only.has(x.key)) && (!x.depends ||
          !['waiting','running'].includes(plan.jobs.find(b=>b.key===x.depends)?.status)));
        if(!j) return;
        j.status='running';j.error='';j.attempts++;save(ctx,p);
        await permit(ctx,async()=>{
          if(plan.state!=='running'){j.status=plan.state==='cancelling'?'cancelled':'waiting';save(ctx,p);return;}
          try {await render(ctx,image,p,plan,j);}
          catch(e){
            j.status='failed';
            j.error=e.name==='TimeoutError'||e.name==='AbortError'?'请求超时，请核对后重试':
              /^[\u4e00-\u9fff]/.test(e.message) && !/HTTP|返回图片:/.test(e.message)?e.message.slice(0,70):'生成失败，请检查模型及参考图配置';
            save(ctx,p);
          }
        });
      }
    };
    const task=Promise.all([worker(),worker()]).then(()=>{
      if(plan.state==='cancelling') plan.state='cancelled';
      else if(plan.state==='running') plan.state=plan.jobs.some(j=>j.status==='failed')?'failed':
        plan.jobs.some(j=>!done(j.status))?'interrupted':plan.jobs.some(j=>j.status==='success')?'complete':'noop';
    }).catch(()=>{plan.state='interrupted';}).finally(()=>{
      live.delete(plan);plan.snapshot=snapshot(p,image);save(ctx,p);
    });
    task.catch(()=>{});
    return task;
  }
  function execute(ctx,cfg,p,b) {
    const plan=access(ctx,p).plan;
    assert(plan && b.planId===plan.id && b.projectId===plan.projectId,'计划已失效，请重新预览');
    assert(C.valid(plan),'旧计划只读，请按本集重算预览');
    assert((!plan.owner||plan.owner===Scope.current()?.w)&&plan.epoch===Scope.current()?.active?.epoch&&(plan.episode||1)===(Scope.current()?.ep||1)&&!plan.modelChanged&&plan.boot===Scope.boot,'模型或运行环境已变化，请重新预览');
    if(b.action==='confirm' && plan.state!=='preview') return;
    if(['confirm','retry','resume'].includes(b.action)){
      assert(plan.jobs.length<=plan.spec.limit&&plan.calls<=plan.spec.budget,'预算已超出');
      if(plan.batches>1)assert(b.checked===plan.id,'请在角色库二次核对本批');
      if(b.action==='retry')assert(plan.jobs.filter(j=>j.status==='failed'&&(!b.key||j.key===b.key)).length<=plan.spec.budget,'重试超出预算');
    }
    if(Date.now()-plan.createdAt>24*3600000){
      plan.state='expired';save(ctx,p);throw Error('预览已过期，请重新核对');
    }
    if(b.action==='pause'||b.action==='cancel'){
      const cancel=b.action==='cancel';
      if(!openState(plan.state) && !(cancel && plan.state==='preview')) return;
      if(plan.state==='cancelling') return;
      plan.state=cancel?(live.has(plan)?'cancelling':'cancelled'):'paused';
      if(cancel) for(const j of plan.jobs) if(j.status==='waiting') j.status='cancelled';
      save(ctx,p);
      return;
    }
    assert(!p.generating && !live.has(plan),'请等待在途任务结束');
    assert(!plan.issues.length,'请先解决待确认项并重新预览');
    assert(plan.jobs.every(j=>j.key===key(j.slug,j.look)&&plan.spec.ids.includes(j.slug)),'任务归属已变化');
    const selected=plan.modelKey||p.modelPrefs?.imageModelKey;
    assert(!selected||api.getDramaModelOptions(cfg).image.some(o=>o.key===selected),'图片模型已移除，请重新选择');
    assert(plan.jobs.every(j=>done(j.status)||!j.anchorId||available(ctx,anchor(p,bySlug(p,j.slug)))&&anchor(p,bySlug(p,j.slug)).id===j.anchorId),'参考图变化，请重新预览');
    if(plan.snapshot!==snapshot(p,plan.modelKey?api.resolveImageProfile(cfg,plan.modelKey):profile(ctx,cfg)) || plan.jobs.some(j=>j.status==='reuse' && !available(ctx,current(slot(p,j.key))))){
      plan.state='expired';save(ctx,p);throw Error('输入、模型或引用版本已变化，请重新预览');
    }
    if(b.action==='resume') assert(['paused','interrupted'].includes(plan.state),'该批次未暂停');
    else if(b.action==='retry'){
      assert(['failed','interrupted','cancelled'].includes(plan.state),'当前没有可重试的失败任务');
      const only=new Set(plan.jobs.filter(j=>j.status==='failed' && (!b.key || j.key===b.key)).map(j=>j.key));
      assert(only.size,'未找到失败项');
      for(const j of plan.jobs) if(only.has(j.key)) j.status='waiting';
      return run(ctx,cfg,p,plan,only);
    } else assert(b.action==='confirm' && plan.state==='preview','请先预览');
    return run(ctx,cfg,p,plan);
  }
  async function ask(ctx,cfg,messages,timeout=90000) {
    const profile=textProfile(ctx,cfg);
    assert(api.profileReady(profile),'请配置文本模型');
    const answer=await api.completeTextModel(ctx,profile,messages,{signal:AbortSignal.timeout(timeout)});
    return api.parseJsonLoose(answer);
  }
  function scan(ctx,cfg,p,b) {
    const s=access(ctx,p);
    const {text,reason,complete,usable}=D.source(p,session(ctx,p));
    const bookId=hash(text);
    let book=s.book,retry;
    if(['pauseBook','cancelBook'].includes(b.action)) {
      assert(book && book.id===b.bookId,'提取批次已过期');
      if(!openState(book.state)) return;
      book.state=b.action==='pauseBook'?'paused':'cancelled';
      if(book.state==='cancelled') for(const part of book.chunks) if(part.state==='waiting') part.state='cancelled';
      save(ctx,p);return;
    }
    if(b.action==='scan'){
      checkIdle(p);
      if(book)(s.previousBooks??=[]).push(book);
      const parts=usable?D.splitBook(text,Math.min(10000,Math.max(1000,Number(cfg.drama?.roleChunkChars)||6000))):{chapters:[],chunks:[]};
      book=s.book={id:id(),digest:bookId,reason,complete,length:text.length,...parts,state:'missing'};
      if(!usable) {save(ctx,p);return;}
    }else{
      assert(book && book.id===b.bookId && book.digest===bookId && !live.has(book),'原著已变化或仍有在途请求');
      assert(!p.generating && (old(s.plan)||!openState(s.plan?.state)),'请先结束图片任务');
      if(b.action==='retryBook') {
        assert(book.chunks.some(x=>x.state==='failed'),'没有失败段');
        retry=new Set(book.chunks.filter(x=>x.state==='failed'));for(const part of book.chunks) if(part.state==='failed') part.state='waiting';
      }else assert(['paused','interrupted'].includes(book.state),'未暂停');
    }
    if(!api.profileReady(textProfile(ctx,cfg))) {
      book.state='failed'; book.reason='请配置文本模型后重试';for(const c of book.chunks) if(c.state==='waiting') c.state='failed';
      save(ctx,p);return;
    }
    live.add(book);book.state='running';book.reason=reason;
    save(ctx,p);
    const task=(async()=>{
      for(const part of book.chunks) {
        if(book.state!=='running') break;
        if(part.state!=='waiting'||retry&&!retry.has(part)) continue;
        for(let a=0;a<2;a++) {
          if(book.state!=='running') break;
          part.state='running';part.attempts++;save(ctx,p);
          let items;
          try {
            items=D.candidates(await ask(ctx,cfg,D.question(book,part,text)),part,text);
          }catch{
            part.state=book.state==='cancelled'?'cancelled':'failed';save(ctx,p);continue;
          }
          D.align(p,items,bookId);
          part.state='success';part.people=items.length;save(ctx,p,true);break;
        }
      }
      if(book.state==='running') {
        book.state=book.chunks.some(x=>x.state==='failed')?'failed':
          book.chunks.some(x=>x.state!=='success')?'cancelled':complete?'complete':'partial';
        if(book.state==='failed') book.reason='存在未提取段，请重试失败段';
        if(!retry && book.after && book.state==='complete') {
          live.delete(book);
          const next=book.after;delete book.after;
          await planText(ctx,cfg,p,next);
        }
      }
    })().catch(()=>{book.state='interrupted';book.reason='中断，请核对进度或继续';}).finally(()=>{live.delete(book);save(ctx,p);});
    task.catch(()=>{});
    return task;
  }
  function edit(ctx,p,b) {
    const s=access(ctx,p);
    checkIdle(p);
    assert(b.rev===s.rev,'人物版本已更新，请刷新后编辑');
    const c=bySlug(p,b.slug);
    if(b.action==='repair'||b.action==='undoRepair'){
      const a=analysis(ctx,p);
      assert(a.token===b.token,'修复依据已变化，请重算');
      if(b.action==='repair'){
        const before=structuredClone({characters:p.characters,bindings:s.bindings,verified:s.verified,shots:p.shots,assets:p.assets.character});
        C.apply(p,ep(),a,list(b.ids));
        (s.repairs??=[]).push({before,episode:ep(),request:hash([b.token,b.ids,ep()]),rev:s.rev+1});
      }else{
        const prev=s.repairs?.at(-1);
        assert(prev&&prev.rev===s.rev&&prev.episode===ep()&&prev.after===a.token,'后续修改冲突，禁止覆盖');
        const x=prev.before;
        p.characters=x.characters;s.bindings=x.bindings;s.verified=x.verified;p.shots=x.shots;p.assets.character=x.assets;
        s.repairs.pop();
      }
      if(s.plan?.state==='preview'&&!old(s.plan))s.plan.state='expired';
      if(b.action==='undoRepair'){
        projectRoster(p,session(ctx,p));api.syncDramaSections(p);s.rev++;save(ctx,p);
      }else save(ctx,p,true);
      if(b.action==='repair'){s.repairs.at(-1).after=analysis(ctx,p).token;ctx.db.save(true)}
      return;
    }
    if(b.action==='design'){
      assert(c,'请选择人物');
      Board.save(c,b);
    }else if(b.action==='compose'){
      assert(!C.roster(p,ep()).rows.find(r=>r.slug===b.slug)?.risk,'身份待核对');
      Board.bind(p,ep(),b,v=>available(ctx,v),anchor);
    }else if(b.action==='unlock'){
      assert(c,'请选择人物');
      if(s.casting?.[ep()])delete s.casting[ep()][c.slug];
    }else if(b.action==='cast'){
      const ids=list(b.ids);
      assert(ids.length&&ids.every(x=>bySlug(p,x))&&(!b.grade||C.grades.includes(b.grade)),'演员选择无效');
      const locks=((s.casting??={})[ep()]??={});
      for(const slug of ids)locks[slug]={include:b.include===true,grade:b.grade||locks[slug]?.grade};
    }else if(b.action==='approve'){
      const t=slot(p,b.key),v=current(t);
      assert(c&&t?.slug===c.slug&&v&&v.id===b.version&&!Board.outdated(c,t,v)&&available(ctx,v)&&(!t.look||v.anchorId===anchor(p,c)?.id),'请刷新核对版本');
      v.approved=true;v.approvedAt=Date.now();
    }else if(b.action==='undoIdentity'){
      const prev=s.identityHistory?.at(-1);
      assert(prev&&prev.rev===s.rev,'仅可撤销最近一次身份变更');
      const restore=new Map(prev.characters.map(x=>[x.slug,x]));
      p.characters=p.characters.filter(x=>!prev.added.includes(x.slug)).map(x=>restore.get(x.slug)||x);
      s.identityHistory.pop();
    }else if(b.action==='import'){
      assert(typeof b.text==='string' && b.text.trim() && b.text.length<=8000000,'请导入有效文本（最多 800 万字符）');
      if(p.roleSource) (s.sourceHistory ||= []).push(p.roleSource);
      if(!p.sourceText && session(ctx,p)?.sourceText) p.sourceText=session(ctx,p).sourceText;
      p.roleSource={text:b.text,kind:b.kind==='summary'?'summary':'original',complete:b.complete===true};
      const ss=session(ctx,p);
      if(ss) ss.sourceText=b.text;
      s.book=null;
    }else if(b.action==='bind'){
      const sh=p.shots.find(x=>x.id===b.shotId&&Number(x.episode||1)===ep());assert(sh,'分镜不存在');
      const ids=list(b.ids);
      assert(ids.every(x=>bySlug(p,x)),'角色已变更');
      s.bindings[C.bindingKey(sh)]=ids;
    }else if(b.action==='add'){
      const name=str(b.name,60);assert(name,'请输入姓名');
      p.characters.push({slug:'cast-'+id(),name,bio:str(b.bio,400),appearance:str(b.appearance,400),manual:true});
    }else{
      assert(c,'请选择人物');
      const before=['merge','split','restorePerson','edit'].includes(b.action)
        ?structuredClone(p.characters.filter(x=>x===c||x.slug===b.target)):null;
      const length=p.characters.length;
      if(b.action==='edit') {
        assert(str(b.name,60),'请填写姓名');
        Object.assign(c,{name:str(b.name,60),bio:str(b.bio,400),appearance:str(b.appearance,400),identity:str(b.identity),
          aliases:list(b.aliases),outfits:list(b.outfits),manual:true,review:false});
      }else if(b.action==='merge') {
        const target=bySlug(p,b.target);assert(target && target!==c,'请选另一人物');
        target.evidence=[...(target.evidence||[]),...(c.evidence||[])];
        target.aliases=unique([...list(target.aliases),c.name,...list(c.aliases)]).filter(x=>x!==target.name);
        target.outfits=unique([...list(target.outfits),...list(c.outfits)]);
        // Archive, don't reassign one person's images to another identity.
        c.mergedInto=target.slug;target.review=false;target.manual=true;
      }else if(b.action==='split'){
        const ev=c.evidence?.find(e=>e.key===b.evidenceKey);
        assert(ev?.observed,'请选择一条出场依据');
        p.characters.push({...ev.observed,slug:'cast-'+id(),evidence:[ev],manual:true,review:true});
        c.evidence=c.evidence.filter(e=>e!==ev);
      }else if(b.action==='restorePerson'){
        const old=p.characters.find(x=>x.slug===b.target && x.mergedInto===c.slug);
        assert(old,'合并记录已过期');delete old.mergedInto;
        c.evidence=c.evidence.filter(x=>!old.evidence?.some(y=>x.key===y.key));
      }else if(b.action==='select'){
        const t=slot(p,b.key);
        const v=t?.versions?.find(x=>x.id===b.version);
        assert(t?.slug===c.slug&&!Board.outdated(c,t,v)&&(!v?.slug||v.slug===c.slug)&&(!v?.projectId||v.projectId===p.id)&&available(ctx,v)&&(!t.look||v.anchorId===anchor(p,c)?.id),'该版本不可用或锚点过期');
        t.selected=v.id;
        s.chosen[c.slug]=t.key;
      }else throw Error('未知操作');
      if(before)(s.identityHistory??=[]).push({rev:s.rev+1,action:b.action,slug:c.slug,characters:before,added:p.characters.slice(length).map(x=>x.slug)});
    }
    save(ctx,p,true);
  }
  function analysis(ctx,p){
    return C.analyze(p,ep(),t=>{
      const v=current(t),c=bySlug(p,t.slug);
      return c&&t.key===key(t.slug,t.look)&&!Board.outdated(c,t,v)&&available(ctx,v)&&(!t.look||v.anchorId===anchor(p,{slug:t.slug})?.id)?v:null;
    });
  }
  function view(ctx,p,cfg) {
    const s=access(ctx,p),ss=session(ctx,p),src=D.source(p,ss);
    const url=u=>api.mediaFileFromUrl(ctx,u)?ctx.baseUrl+new URL(u).pathname:api.isRemotePublicUrl(u)?u:'';
    const slots=Object.values(s.slots).map(t=>({...t,versions:t.versions.map(v=>({
      approved:v.approved,id:v.id,number:v.number,status:v.status,anchorId:v.anchorId,model:v.model,legacy:v.legacy,digest:fileDigest(ctx,v),framing:v.framing,outfitId:v.outfitId,url:available(ctx,v)?url(v.url):'',createdAt:v.createdAt,
      stale:!!(v.slug&&v.slug!==t.slug||v.projectId&&v.projectId!==p.id||t.look && v.anchorId!==anchor(p,bySlug(p,t.slug)||{slug:t.slug})?.id)
    }))}));
    const castIndex=new Map(active(p).map(c=>[c.slug,c]));
    for(const t of slots)for(const v of t.versions){
      const c=castIndex.get(t.slug),record=slot(p,t.key).versions.find(x=>x.id===v.id);
      if(!c||t.key!==key(t.slug,t.look)||Board.outdated(c,t,record)||t.look&&!available(ctx,anchor(p,c)))v.stale=true;
    }
    const casting=C.roster(p,ep());
    const alternatives=api.getDramaModelOptions(cfg).image.filter(o=>{
      const profile=api.resolveImageProfile(cfg,o.key);
      return api.profileReady(profile)&&referenceMode(profile)&&configHash(profile)!==s.plan?.model;
    }).map(o=>({key:o.key,label:o.label}));
    const merged=new Map();
    for(const c of p.characters)if(c.mergedInto){if(!merged.has(c.mergedInto))merged.set(c.mergedInto,[]);merged.get(c.mergedInto).push({name:c.name,slug:c.slug});}
    return {expressions:Board.expressions,poses:Board.poses,referenceMode:referenceMode(profile(ctx,cfg))?(/^(gemini|google)$/i.test(profile(ctx,cfg).provider)&&!profile(ctx,cfg).bodyTemplate?'支持多人物参考':'仅单图参考'):'当前模型不支持参考图',repair:analysis(ctx,p),undoable:s.repairs?.at(-1)?.rev===s.rev&&s.repairs.at(-1).episode===ep(),directions:C.directions,casting,alternatives,projectId:p.id,title:p.title,episode:Scope.current()?.ep||1,rev:s.rev,stage:ss?.stage,summary:summary(p),description:describe(p),
      source:{chars:src.text.length,reason:src.reason},chosen:s.chosen,plan:old(s.plan)?archive(s.plan):s.plan?.episode===ep()?{...s.plan,modelChanged:!!s.plan.modelChanged||s.plan.boot!==Scope.boot||
        s.plan.epoch!==Scope.current()?.active?.epoch||s.plan.owner!==Scope.current()?.w}:null,
      book:s.book?{chapters:s.book.chapters,chunks:s.book.chunks}:null,
      characters:active(p).map(c=>({...c,evidence:(c.evidence||[]).map(({quote,key,chapter,start,segment,event,confidence})=>({quote,key,chapter,start,segment,event,confidence})),
        merged:merged.get(c.slug)||[]})),
      slots,shots:(p.shots||[]).filter(sh=>Number(sh.episode||1)===ep()).map(sh=>({id:sh.id,title:sh.title,sceneId:sh.sceneId,angle:sh.angle,framing:sh.framing,refs:selection(p,sh),stale:!!(sh.roleStale||p.reviewShots?.[sh.id])}))};
  }
  function endpoint(ctx,cfg,b){
    if(b.action?.startsWith('pipeline'))return pipeline.endpoint(ctx,cfg,b);
    const ss=Scope.current()?.sess??ctx.db.data.dramaSessions?.['106'];
    let p=b.projectId?ctx.db.data.dramas[b.projectId]:null;
    if(!b.projectId && b.action==='open' && ss?.plan) p=ss.projectId?ctx.db.data.dramas[ss.projectId]:api.ensureDramaProjectForSession(ctx.db,cfg,ss);
    assert(p?.id && (p.id===b.projectId || !b.projectId && b.action==='open'),'请先创建或选择短剧项目');
    if(b.action?.startsWith('motion'))return motion.endpoint(ctx,cfg,p,b);
    if(motion.busy(p)&&!['atlas','open','directionList','directionPreview'].includes(b.action))throw Error('真实动态任务进行中，请等待候选返回');
    if(b.action?.startsWith('direction'))return director.endpoint(ctx,cfg,p,b);
    if(b.action==='atlas'){
      const copy={...p,characters:structuredClone(p.characters),assets:{...p.assets,character:structuredClone(p.assets?.character||[])},studio:p.studio&&{...p.studio,plan:null,book:null}};
      initialize(copy,null);
      const state=view(ctx,copy,cfg);
      state.summary=summary(p);state.plan=null;state.uninitialized=!p.studio;
      state.voices=(p.speechStudio?.takes||[]).filter(v=>v.kind==='voice').map(v=>({slug:v.actor,label:v.voice,version:v.version,url:ctx.baseUrl+new URL(v.url).pathname}));
      state.characters=state.characters.map(({name,slug,identity,aliases,outfits,merged,profile,suits,preferred,combos})=>({name,slug,identity,aliases,outfits,merged,profile,suits,preferred,combos}));
      for(const r of state.casting.rows)delete r.edges;
      state.shots=state.shots.map(({title,...shot})=>shot);
      return state;
    }
    if(b.action==='repair'&&p.studio?.repairs?.at(-1)?.request===hash([b.token,b.ids,ep()])&&p.studio.repairs.at(-1).rev===p.studio.rev)return view(ctx,p,cfg);
    const initialized=!!p.studio;
    const s=access(ctx,p);
    if(!initialized&&b.action!=='design')save(ctx,p,true);
    if(b.action==='preview'){
      assert(s.rev===b.rev,'数据已变化，请刷新后预览');
      const model=b.modelKey;
      assert(!model||api.getDramaModelOptions(cfg).image.some(o=>o.key===model),'图片模型已不可用');
      preview(ctx,cfg,p,b.spec||{},false,model||null);
    }else if(['confirm','pause','cancel','resume','retry'].includes(b.action)) execute(ctx,cfg,p,b);
    else if(['scan','retryBook','resumeBook','pauseBook','cancelBook'].includes(b.action)) scan(ctx,cfg,p,b);
    else if(b.action!=='open') edit(ctx,p,b);
    return view(ctx,p,cfg);
  }
  async function planText(ctx,cfg,p,t){
    const roster=active(p);
    const pool=/全员|全部|全体|所有|每(?:个|位)?(?:人|角色)|全书|每名|人人|全角色/.test(t)&&/原文|书中|原著|剧情/.test(t)
      ?new Set(C.roster(p,ep()).ids):null;
    const spec=D.parse(t,pool?roster.filter(c=>pool.has(c.slug)):roster);
    if(t==='重试失败角色图')throw Error('请在造型预算中选择当前批次的失败项重试');
    return preview(ctx,cfg,p,spec);
  }
  function card(sess,p) {
    const plan=old(p.studio.plan)?null:p.studio.plan;
    const confirm=plan?.state==='preview'&&plan.batches===1 && !plan.issues.length;
    const rows=[];
    if(plan){
      for(const c of active(p)){
        const jobs=plan.jobs.filter(j=>j.slug===c.slug);
        if(!jobs.length) continue;
        rows.push(c.name+'：'+jobs.length+' 项，复用 '+jobs.filter(j=>j.status==='reuse').length+'；'+jobs.slice(0,6).map(j=>label(j.look)).join('、')+(jobs.length>6?'…':''));
      }
    }
    const text=['【角色资产】',describe(p),...rows,
      plan?.spec.reset?'明确重设身份：将生成新锚点':'保留已有身份 · 可在「角色库」编辑范围、组合、版本和分镜引用'].filter(Boolean).join('\n');
    const options=['查看角色图','查看角色计划'];
    if(confirm) options.unshift('确认角色计划：'+plan.id);
    if(plan?.state==='running') options.push('暂停角色任务');
    if(plan?.state==='paused'||plan?.state==='interrupted') options.push('继续角色任务');
    if(plan?.state==='failed') options.push('重试角色失败项');
    if(confirm || openState(plan?.state)) options.push('取消角色计划');
    return api.buildDramaReply({text,choice:{question:'本次操作不改变短剧步骤',options},dramaCard:api.buildDramaCardMeta(p,'character',1)});
  }
  function canAnchor(ctx,p,plan,model){
    const mode=referenceMode(model);
    return plan.spec.ids.every(slug=>{
      const c=bySlug(p,slug),v=c&&anchor(p,c);
      if(!v||!available(ctx,v))return false;
      return mode==='public'?[v.remoteUrl,v.url].some(api.isRemotePublicUrl):mode==='inline'&&!!api.mediaFileFromUrl(ctx,v.url);
    });
  }
  const dialog=require('./dialog')(api,{edit,selection,available,anchor,canAnchor,preview,execute,summary,referenceMode,configHash,textProfile,label});
  async function chat(ctx,cfg,sess,t,envelope){
    const invalid=()=>api.buildDramaReply({text:'操作已失效，请重新查看当前项目。'});
    if(envelope){
      if(envelope.v!==1 || !['input','view','action'].includes(envelope.type))return invalid();
      if(envelope.type!=='input'&&(!sess?.projectId||sess.projectId!==envelope.projectId))return invalid();
      if(envelope.type==='action'){
        if(!/^[0-9a-f-]{36}$/.test(envelope.token)||!Scope.dialog(sess)?.actions?.some(a=>a.token===envelope.token&&a.label===t))return invalid();
        t+=' · '+envelope.token;
      }
      if(envelope.type==='view'){
        const commands={story:'查看故事大纲',script:'查看分集剧本',style:'查看画风设定',characters:'查看角色图',scenes:'查看场景设定',shots:'查看分镜和关键帧',video:'查看视频',cut:'查看成片',cover:'查看封面'};
        if(!Object.hasOwn(commands,envelope.step)||t!==commands[envelope.step])return invalid();
      }
    }
    const project=ctx.db.data.dramas[sess?.projectId];
    const production=pipeline.chat(project,t);
    if(production)return api.buildDramaReply({text:production});
    const motionReply=motion.chat(ctx,cfg,project,t);
    if(motionReply)return api.buildDramaReply({text:motionReply});
    if(motion.busy(project)&&/确认|重绘|重做|重新|生成|重试|开始|执行/.test(t))return api.buildDramaReply({text:'真实动态生成中，请在「真实动态」查看进度，未发起新的生成。'});
    const directed=director.chat(ctx,cfg,project,t);
    if(directed)return api.buildDramaReply({text:directed});
    if(project?.studio&&/^(预览)?旧项目智能修复$/.test(t)){
      const a=analysis(ctx,project);
      return api.buildDramaReply({text:'只读差异：版本匹配 '+a.links.length+' 条，候选合并 '+a.merges.length+' 条。角色库 → 旧项目智能修复，逐项核对后应用。'});
    }
    if(project&&t.length<140&&/本集.*演员|整理人物关系|只重试失败段|按剧情配衣服|只补第.*集主角的侧面|选角预算|一致性质检/.test(t)){
      const reply=text=>api.buildDramaReply({text});
      try{
        const s=access(ctx,project),cast=C.roster(project,ep());
        const rows=cast.rows.filter(r=>r.selected);
        const summary='第 '+ep()+' 集 · '+(rows.slice(0,20).map(r=>r.name+' '+r.grade+'（'+r.why+'）').join('、')||'尚无已确认演员')+'。角色库 → 分集选角 / 造型预算 / 一致性质检';
        if(/预算/.test(t))return reply(summary+(C.valid(s.plan)&&s.plan.episode===ep()?'。本批预计调用 '+s.plan.calls+' 次，成本未知。':'。请先按本集重算预览。'));
        if(/质检/.test(t))return reply(summary+'。过期分镜 '+(project.shots||[]).filter(sh=>Number(sh.episode||1)===ep()&&sh.roleStale).length+'；待视觉比对。'+cast.continuity.join('；'));
        if(/别|不要|不生|哪些|关系|不要重试|暂不|不重试/.test(t))return reply(summary+(/关系/.test(t)?'。'+cast.rows.flatMap(r=>r.edges.map(e=>r.name+'：'+e.label)).slice(0,10).join('；'):''));
        if(t==='只重试失败段'){scan(ctx,cfg,project,{action:'retryBook',bookId:s.book?.id});return reply('仅重试失败段，已成功段保留。');}
        const side=t.match(/只补第(\d+)集主角的侧面/);
        if(side&&+side[1]!==ep())return reply('请先切换至指定集。');
        const ids=rows.filter(r=>!side||r.grade==='S').map(r=>r.slug);
        if(!ids.length||!side&&!/按剧情配衣服/.test(t))return reply(summary+'。请先核对本集 S/A 分级。');
        preview(ctx,cfg,project,{ids,smart:!side,base:!side,wardrobe:!!side,angles:side?['左侧']:[]});
        return card(sess,project);
      }catch(e){return reply(e.message);}
    }
    const decision=await dialog(ctx,cfg,sess,t,envelope);
    if(decision)return decision;
    const p0=ctx.db.data.dramas[sess?.projectId];
    let mode=D.action(t,p0||sess?.plan);
    if(!mode && (p0?.studio?.plan?.state==='preview'||p0?.studio?.book?.state==='running'||sess?.autoProject) && /^(确定|确认|好|好的|可以|是的)[！。!]*$/.test(t)) mode='view';
    if(envelope && !mode && sess?.plan && /^(重绘角色：|生成角色定妆照)/.test(t))mode='plan';
    if(!mode) return null;
    if(!sess?.plan && (t.length>180 || /^《|^第[\d一二三四五六七八九十]+章/.test(t))) return null;
    if(!sess?.plan) return api.buildDramaReply({text:'请先导入原文或创建短剧，再打开角色库。'});
    const p=p0||api.ensureDramaProjectForSession(ctx.db,cfg,sess);
    const isLegacy=sess.stage==='characters' && !p.studio?.plan && !p.studio?.book &&
      (t==='生成角色定妆照'||(/^(?:重绘角色：)/.test(t) && active(p).filter(c=>t==='重绘角色：'+c.name).length===1));
    if(isLegacy && !envelope) mode='plan';
    if(envelope && mode==='plan' && !D.parse(t,active(p)).ids.length && t!=='重试失败角色图')
      return api.buildDramaReply({text:'要为哪位角色预览，还是选择全员？'});
    if(envelope && (mode==='confirm'||/^(继续角色|重试角色|重试失败角色图)/.test(t)&&p.studio?.plan))return dialog(ctx,cfg,sess,'查看角色计划');
    const s=access(ctx,p);
    try{
      if(mode==='view' && !/计划|批次|提取|重绘|重画/.test(t)){
        return api.buildCharactersRichReply(sess,p,describe(p),cfg);
      }
      if(mode==='scan'){
        scan(ctx,cfg,p,{action:'scan'});
        if(/生成|重绘|重画|补图/.test(t) && s.book.state==='running') s.book.after=t;
      }else if(mode==='plan') {
        await planText(ctx,cfg,p,t);
        return dialog(ctx,cfg,sess,'查看角色计划');
      }else if(mode==='confirm'){
        execute(ctx,cfg,p,{action:'confirm',planId:t.split(/[：:]/)[1],projectId:p.id});
      }else if(mode==='control'||mode==='cancel'){
        const action=({'取消':'cancel','暂停':'pause','继续':'resume','重试':'retry'})[t.slice(0,2)]||'cancel';
        if(/人物提取/.test(t) || mode==='cancel' && openState(s.book?.state)) scan(ctx,cfg,p,{action:action+'Book',bookId:s.book?.id});
        else if(s.plan) execute(ctx,cfg,p,{action,projectId:p.id,planId:s.plan.id});
      }
      return card(sess,p);
    }catch(e){
      return api.buildDramaReply({text:'角色操作未执行：'+e.message+'\n'+describe(p),dramaCard:api.buildDramaCardMeta(p,'character',1)});
    }
  }
  const director=require('./direction').create(api,{key,analysis,available,anchor,reference,referenceMode,configHash,profile,selection,bySlug,checkShots});
  const motion=require('./motion').create(api,{directing:p=>director.busy(p)||pipeline.busy(p),matchesStyle:director.matchesStyle});
  const pipeline=require('./pipeline').create(api,{motion,fingerprint,referenceMode,available,key,busy:p=>motion.busy(p)||director.busy(p)});
  async function keyframe(ctx,cfg,p,shot,prompt,prepared) {
    if(prepared)return director.send(ctx,cfg,p,shot,prepared);
    assert(!director.managed(p,shot),'本镜使用导演调度，请在导演面板确认单镜候选，原镜保留');
    const art=Art.resolve(p,shot);
    if(art.active){
      const visual=Art.direct(art,prompt);
      prompt=art.brief+'。'+visual.source+'。'+art.rules.join('。');
      art.notes=visual.notes;
    }
    const finish=async(result,count)=>{
      if(art.active){
        result.art=art;
        result.quality=await QA.review(result.buffer,art,count);
      }
      return result;
    };
    if(!p.studio) return finish(await api.generateImage(ctx,cfg,prompt,null),0);
    const refs=selection(p,shot);
    if(!refs.length){
      assert(p.studio.bindings[C.bindingKey(shot)]||!(shot.archivedRoleRefs?.length||shot.roleRefs?.length),'旧人物引用待核对，请先确认分镜人物');
      return finish(await api.generateImage(ctx,cfg,prompt,null),0);
    }
    assert(!refs.some(r=>r.stale),'角色或引用已过期，请在角色库重新选择');
    assert(refs.every(r=>available(ctx,current(slot(p,r.key)))&&available(ctx,anchor(p,{slug:r.slug}))), '引用文件失效，请补图并核对');
    const values=refs.map(r=>reference(ctx,cfg.image,current(slot(p,r.key))));
    if(values.length>1) assert(/^(gemini|google)$/i.test(cfg.image.provider) && !cfg.image.bodyTemplate,'当前模型不支持多人物参考，请调整分镜绑定或更换模型');
    const spec=refs.map(r=>r.name+'：'+label(r.look)+'；'+Board.describe(bySlug(p,r.slug),r.look)).join('；');
    assert(!/(?:file:\/\/|\/Users\/|\/private\/|https?:\/\/(?:127\.|localhost))/.test(prompt+spec),'画面提示含本机路径');
    const result=await api.generateImage(ctx,cfg,prompt+'。按顺序参考：'+spec,{...values[0],others:values.slice(1)},AbortSignal.timeout(120000));
    result.roleRefs=refs;
    return finish(result,refs.length);
  }
  function capture(ctx,p,c,saved,out,ref,cfg) {
    const s=access(ctx,p);
    const k=key(c.slug),t=s.slots[k] ||= {key:k,slug:c.slug,look:null,versions:[]};
    if(current(t)?.url===saved.url) t.versions.pop();
    const v={id:id(),number:t.versions.length+1,status:'success',url:saved.url,mime:saved.mime,remoteUrl:out.remoteUrl,
      createdAt:Date.now(),model:cfg.image.model,anchorId:ref?.id,signature:signature(p,c,null,configHash(cfg.image),null,'')};
    t.versions.push(v);t.selected=v.id;s.chosen[c.slug]=k;s.rev++;checkShots(p);
  }
  function legacyReference(ctx,p,c,cfg){
    access(ctx,p);
    const old=anchor(p,c);
    return old?{id:old.id,...reference(ctx,cfg.image,old)}:null;
  }
  function published(ctx,p){
    const records=new Map(active(p).map(c=>[c.slug,c]));
    const voices=new Map((p.speechStudio?.takes||[]).filter(t=>t.kind==='voice').map(t=>[t.actor,ctx.baseUrl+new URL(t.url).pathname]));
    const result=[],seen=new Set();
    for(const t of Object.values(p.studio.slots)){
      const c=records.get(t.slug);
      if(!c||t.key!==key(t.slug,t.look))continue;
      for(const v of t.versions){
        if(Board.outdated(c,t,v)||!available(ctx,v)||v.projectId&&v.projectId!==p.id||v.slug&&v.slug!==t.slug||t.look&&v.anchorId!==anchor(p,c)?.id)continue;
        const digest=fileDigest(ctx,v);
        if(seen.has(digest))continue;
        seen.add(digest);
        const url=ctx.baseUrl+new URL(v.url).pathname;
        result.push({id:v.id,section:'character',title:c.name,groupKey:c.slug,url,thumbUrl:url,status:'ready',
          meta:{name:c.name,characterId:c.slug,voiceUrl:voices.get(c.slug),version:v.id,selected:v.id===t.selected,anchorId:v.anchorId,outfitId:v.outfitId,framing:v.framing,look:t.look}});
      }
    }
    return result;
  }
  const requiresDirection=(p,s)=>p.studio&&(director.managed(p,s)||selection(p,s).length>1||!p.studio.bindings[C.bindingKey(s)]&&!!(s.roleRefs?.length||s.archivedRoleRefs?.length));
  return {published,chat,endpoint,requiresDirection,summary,describe,checkShots,projectRoster,keyframe,capture,legacyReference,BUILD,motionBusy:(p,ep)=>motion.busy(p,ep)||pipeline.busy(p)};
}
module.exports={create,summary,coverage,referenceMode,key};
