'use strict';
const fs=require('node:fs');
const D=require('./role-director');
const Decision=require('./decision');
const {active,id,unique,hash}=D;
const question='要查看哪位角色，或为谁预览什么造型？';
const number=x=>Number(x)||'零一二三四五六七八九十'.indexOf(x);
const subjects={character:'角色图',image:'分镜关键帧',scene:'场景',clip:'视频',cut:'成片',cover:'封面'};
const subject=t=>/封面/.test(t)?'cover':/成片/.test(t)?'cut':/视频/.test(t)?'clip':/分镜|关键帧/.test(t)?'image':/场景/.test(t)?'scene':'character';
const media=(api,ctx,url)=>{
  try{
    const file=api.mediaFileFromUrl(ctx,url);
    if(file && fs.existsSync(file) && /^\/media\/[\w.-]+$/.test(new URL(url).pathname))
      return ctx.baseUrl+new URL(url).pathname;
  }catch{}
  return '';
};
// A decision is a proposal, never an executable action. Only quoted parameters survive.
async function infer(api,ctx,profile,t,cast,focus){
  if(!api.profileReady(profile)||t.length>260||/https?:|file:|\/Users\/|\n/.test(t))return;
  const names=cast.map(c=>c.name);
  const messages=[{role:'system',content:'仅返回 JSON，字段 intent(view,preview,viewThenPreview,progress,clarify), confidence(0..1), targets(角色名数组), outfits, angles, expressions(均为原话中明确肯定的字符串数组)。按顺序理解指代、否定和纠正，不确定用 clarify。不得执行、确认或猜测。'},
    {role:'user',content:JSON.stringify({request:t,names,focus:cast.filter(c=>focus.includes(c.slug)).map(c=>c.name)})}];
  const controller=new AbortController();
  let timer;
  try{
    const raw=await Promise.race([api.completeTextModel(ctx,profile,messages,{signal:controller.signal}),
      new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve('')},5500)})]);
    const v=JSON.parse(raw);
    if(!v||Object.keys(v).sort().join()!=='angles,confidence,expressions,intent,outfits,targets'||
      !['view','preview','viewThenPreview','progress'].includes(v.intent)||typeof v.confidence!=='number'||!(v.confidence>=.9&&v.confidence<=1))return;
    for(const k of ['targets','angles','expressions','outfits']){
      if(!Array.isArray(v[k])||v[k].length>30||v[k].some(x=>typeof x!=='string'||!x.trim()||x.length>40||
        (k==='targets'?names.filter(n=>n===x).length!==1:!t.includes(x))))return;
    }
    if(v.targets.some(x=>!t.includes(x)&&!focus.includes(cast.find(c=>c.name===x).slug)&&!/全员|所有|全部/.test(t)))return;
    if(/preview/i.test(v.intent)&&(!/做|画|改|换|生成|补|穿|加|重绘/.test(t)||/不要|别|不用|不做|取消|[?？]/.test(t)))return;
    if(v.intent==='viewThenPreview'&&!/先.*看/.test(t))return;
    return v;
  }catch{return;}finally{clearTimeout(timer)}
}
module.exports=function createDialog(api,h){
  return async function route(ctx,cfg,sess,t,envelope){
    const p=ctx.db.data.dramas[sess?.projectId];
    const reply=text=>api.buildDramaReply({text});
    const cmd=t.match(/^(.{1,80}) · ([a-f0-9-]{36})$/);
    if(!p||!sess?.plan){
      if(cmd||/^(查看角色图|查看视频|查看成片|查看封面|查看角色计划|继续刚才那个|只换外套|先别生成|就第.+个|只补失败的|好了吗)$/.test(t))return reply('请先选择短剧项目。');
      return null;
    }
    if(t.length>300||/^《|^第[零一二三四五六七八九十0-9]+章/.test(t))return null;
    const cast=active(p),q=p.studio?.plan;
    const prior=require('./project-scope').dialog(sess);
    const m=prior?.projectId===p.id?prior:{projectId:p.id,visible:[],focus:[],actions:[]};
    const owner=require('./project-scope').current();
    const stamp=(read=false)=>hash([owner?.w,owner?.active?.epoch,p.id,p.modelPrefs,read?null:p.studio?.rev,p.studio?.plan?.id,read?null:p.studio?.plan?.state,cast.map(c=>c.slug)]);
    const ep=owner?.ep||1;
    const decision=Decision.decide(p,sess,t,m.focus,ep);
    const version=stamp();
    const shotStamp=shot=>hash([p.id,ep,shot,p.settings,p.modelPrefs,p.studio?.rev,p.studio?.bindings?.[shot.id],
      (p.assets.image||[]).filter(x=>x.groupKey===shot.id).map(x=>[x.id,x.url,x.status])]);
    const pending=()=>sess.composition?.[owner?.w||'default'];
    const saveShot=value=>{(sess.composition??={})[owner?.w||'default']=value};
    function shotProposal(proposal){
      const shot=p.shots.find(x=>x.id===proposal.target);
      if(!shot||p.generating||proposal.digest&&shotStamp(shot)!==proposal.digest)return reply('镜头已变化或正在制作，请重新核对。');
      const draft={...proposal,digest:shotStamp(shot),id:id()};
      saveShot(draft);
      button('确认仅改第 '+proposal.index+' 镜构图','composition',draft.id);
      const src=media(api,ctx,p.assets.image?.find(x=>x.groupKey===shot.id)?.url);
      return rich(src?[{src,name:shot.title,caption:'原关键帧'}]:[],
        '《'+p.title+'》第 '+ep+' 集 · 仅第 '+proposal.index+' 镜构图：'+proposal.change+'。只改一条构图说明，保留原图、视频及其他镜头。下游待复核，不调用生成模型。','image');
    }
    const remember=()=>{require('./project-scope').dialog(sess,m);ctx.db.save(true)};
    const buttons=[];
    function button(label,action,arg){
      const token=id();
      m.actions.push({boot:require('./project-scope').boot,token,label,action,arg,version:stamp(['inspect','view'].includes(action)),expires:Date.now()+1800000});
      buttons.push({label,token});
    }
    function rich(items,note,kind='character',details=''){
      const dramaCard=api.buildDramaCardMeta(p,kind,owner?.ep||1);
      const info=Decision.report(p,sess,kind,decision.reason,ep);
      if(kind==='character'&&info.reason==='ROUTE_EXISTING'){
        info.reason=items.length?'SHOW_ASSETS':info.blockers.length?'PLAN_BLOCKED':info.state==='preview'?'PLAN_PREVIEW':'TASK_STATUS';
      }
      if(kind==='image'&&pending()){info.target=pending().target;info.confirmation=true;info.total=1;}
      info.next=buttons.map(x=>x.label);
      dramaCard.results={items,note,kind,details,buttons,decision:info};
      const draft=p.studio?.plan;
      if(buttons.some(b=>m.actions.some(a=>a.token===b.token&&a.action==='edit'))){
        dramaCard.results.editor={ids:draft.spec.ids,outfits:draft.spec.outfits,angles:draft.spec.angles,
          cast:cast.map(({name,slug})=>({name,slug}))};
      }
      m.actions=m.actions.slice(-80);remember();
      return api.buildDramaReply({text:'',dramaCard});
    }
    function show(kind,ids=[],filter=''){
      const rows=[];
      const add=(url,name,slug,caption='')=>{
        const src=media(api,ctx,url);
        if(src)rows.push({src,name,slug,caption});
      };
      if(kind==='character'){
        const ver=filter.match(/第?([一二三四五六七八九十\d]+)版/);
        const slots=Object.values(p.studio?.slots||{});
        const looks=unique(slots.flatMap(s=>Object.values(s.look||{}))).filter(x=>filter.includes(x));
        for(const c of cast.filter(c=>!ids.length||ids.includes(c.slug))){
          const own=slots.filter(s=>s.slug===c.slug);
          const a=p.assets?.character?.find(a=>a.groupKey===c.slug);
          if(!own.length&&!ver&&!looks.length&&a?.status!=='failed')add(a?.url,c.name,c.slug,'基础照');
          for(const slot of own){
            if(looks.some(x=>!Object.values(slot.look||{}).includes(x)))continue;
            if(/基础照/.test(filter)&&slot.look||/造型/.test(filter)&&!slot.look)continue;
            for(const v of slot.versions){
              if(require('./board').outdated(c,slot,v)||!h.available(ctx,v)||v.slug&&v.slug!==c.slug||v.projectId&&v.projectId!==p.id||slot.look&&v.anchorId!==h.anchor(p,c)?.id)continue;
              if(v.status!=='success'||(ver?v.number!==number(ver[1]):!filter.includes('所有版本')&&v.id!==slot.selected))continue;
              add(v.url,c.name,c.slug,(slot.look?h.label(slot.look):'基础照')+' · v'+v.number);
            }
          }
        }
        if(!ids.length){m.visible=unique(rows.map(x=>x.slug));m.focus=[]}
        else m.focus=ids;
        m.last='view';
      }else if(kind==='cover'){if(p.coverGenerated||p.coverStatus==='ready')add(p.coverUrl,'封面');}
      else for(const a of p.assets[kind]||[])if(Number(a.episode||1)===(owner?.ep||1)&&a.status!=='failed')add(a.url,a.title||subjects[kind]);
      if(!rows.length){
        if(kind==='character'&&decision.operation==='combined')return inspect();
        if(kind==='character')remember();
        if(kind==='scene'&&sess.plan.scenes?.length)return null;
        return api.buildDramaReply({text:'还没有可查看的'+subjects[kind]+'。可在对应步骤核对素材。',choice:{question:'查看其他内容',options:['查看角色计划','查看故事大纲']}});
      }
      const current=p.studio?.plan;
      const waiting=require('./casting').valid(current)&&kind==='character'&&current?.state==='preview'?current.jobs.filter(j=>j.look&&j.status==='waiting').length:0;
      if(kind==='character'&&current)button('查看角色计划','inspect');
      const label=waiting?'另有 '+waiting+' 项新增造型未执行。模型 '+current.modelName+'，共 '+current.jobs.length+' 项。':'';
      return rich(rows,label,kind,waiting?[...current.issues,...current.jobs.map(j=>j.name+' · '+h.label(j.look))].join('\n'):'');
    }
    function inspect(){
      const plan=p.studio?.plan;
      if(plan&&!require('./casting').valid(plan))return reply('旧预览只读，执行授权已作废。角色库 → 按本集重算预览。');
      if(plan&&plan.episode!==ep)return reply('当前计划属于其他集，请在角色库按本集重算。');
      if(!plan)return reply('没有角色计划。可在角色库选择人物与造型。');
      const stats=h.summary(p),a=stats.plan;
      const names=unique(plan.jobs.map(j=>j.name));
      const n=a.state==='failed'?a.failed:a.waiting;
      const states={preview:'预览，尚未执行',running:'执行中',failed:'部分失败',paused:'已暂停',cancelled:'已取消',complete:'已完成',interrupted:'执行中断',noop:'无需生成',expired:'计划已过期',cancelling:'正在取消'};
      let note=(plan.modelChanged?'项目模型已变化，旧确认失效。':'')+(states[a.state]||'角色计划')+' · '+names.join('、')+' · '+plan.modelName+' · 共 '+a.total+' 项，缺 '+a.missing+'，复用 '+a.reuse+'，成功 '+a.success+'，失败 '+a.failed+'，待执行 '+n+'。'+(n?'执行可能消耗额度。':'');
      let details=[plan.spec.deferred?.length?'先核对新基础照，再预览缺角。':'',...plan.issues,stats.book&&!stats.book.complete?'原著尚未覆盖全文':'',...plan.jobs.map(j=>j.name+' · '+h.label(j.look)+(j.depends?'（先补基础照）':'')+(j.status==='failed'?' · 失败':''))].filter(Boolean).join('\n');
      if(a.state==='complete'){
        const ready=new Set(plan.jobs.map(j=>j.version));
        const rows=[];
        for(const slot of Object.values(p.studio.slots))for(const v of slot.versions){
          const src=ready.has(v.id)&&h.available(ctx,v)&&media(api,ctx,v.url);
          if(src)rows.push({src,slug:slot.slug,version:v.id,look:slot.look,name:cast.find(c=>c.slug===slot.slug)?.name,caption:h.label(slot.look)});
        }
        if(rows.length)return rich(rows,note,'character',details);
      }
      if(a.state==='preview'){
        if(plan.modelChanged||plan.boot!==require('./project-scope').boot||plan.owner&&plan.owner!==owner?.w||
           plan.epoch!==owner?.active?.epoch){
          button('按所选模型重新计算并预览','model',api.getDramaPrefs(ctx.db,cfg).imageModelKey);
        }else if(!plan.issues.length&&n&&plan.batches===1)button('确认执行 '+n+' 项','confirm');
        if(plan.spec.wardrobe||plan.issues.some(x=>/参考图|参考素材|图片模型/.test(x))){
          for(const opt of api.getDramaModelOptions(cfg).image){
            const model=api.resolveImageProfile(cfg,opt.key);
            if(api.profileReady(model)&&h.referenceMode(model)&&h.configHash(model)!==plan.model&&
               (!plan.spec.wardrobe||h.canAnchor(ctx,p,plan,model)))
              button((plan.spec.wardrobe?'改用 ':'使用 ')+String(model.model).slice(0,45)+(plan.spec.wardrobe?' 预览':' 预览原计划'),'model',opt.key);
          }
        }
      }
      if(a.state==='running')button('暂停角色任务','pause');
      if(['running','paused','interrupted'].includes(a.state))button('查看最新结果','inspect');
      if(['paused','interrupted'].includes(a.state)&&a.waiting)button('确认恢复 '+a.waiting+' 项','resume');
      if(['failed','interrupted'].includes(a.state)&&a.failed)button('确认重试 '+a.failed+' 项失败任务','retry');
      if(['preview','paused','running','interrupted'].includes(a.state))button('取消角色计划','cancel');
      button('查看角色图','view');
      m.planId=plan.id;m.scope=plan.spec.ids;m.blocked=plan.issues.length>0;
      if(plan.spec.wardrobe&&a.state==='preview'){
        const x=plan.spec;
        note='造型建议 · '+a.people+' 人 × '+x.outfits.length+' 套 × '+x.angles.length+' 角度，预计 '+plan.total+' 项。本批 '+a.total+' 项，待生成 '+n+'，复用 '+a.reuse+'。本次预览未出图，确认后可能消耗额度。\n'+plan.modelName+' · '+(x.mode==='fill'?'精确补缺':'重绘并保留原版')+' · 保留脸型';
        if(plan.issues.length)note+='\n'+unique(plan.issues).join('；');
        details=plan.jobs.map(j=>j.name+' · '+h.label(j.look)).join('\n');
        button('用现有角色重新预览','edit');
        button('先补全全书人物','expand');
      }
      if(plan.batches>1)note+=' 共 '+plan.total+' 项，请在角色库拆分小批、二次核对。';
      note+=' 本批预计调用 '+plan.calls+' 次，成本未知。';
      return rich([],note,'character',details);
    }
    try{
      const queryName=t.match(/^查看(.{1,60})角色图$/)?.[1];
      if(queryName){
        const found=cast.filter(c=>[c.name,...c.aliases||[]].includes(queryName));
        if(found.length===1)return show('character',[found[0].slug]);
        if(found.length>1)return reply('同名角色，请在角色库按身份核对。');
      }
      if(/^查看本集角色设定卡[。！]?$/.test(t)){
        if(!p.studio)return reply('请先打开本剧角色档案。');
        const rows=require('./casting').roster(p,ep).rows.filter(r=>r.selected);
        const items=rows.map(r=>{const c=cast.find(x=>x.slug===r.slug),v=h.anchor(p,c);
          return {name:c.name,slug:c.slug,src:h.available(ctx,v)?media(api,ctx,v.url):'',caption:h.label(c.preferred?{...c.preferred,angle:'正面'}:null)+' · '+(v?'参考 v'+v.number:'待补')};
        });
        m.focus=rows.length===1?[rows[0].slug]:[];
        return rich(items.filter(x=>x.src),'本集角色设定卡 '+rows.length+' 人。'+items.map(x=>x.name+' '+x.caption).join('；')+'。从角色库查看三视图与缺项。');
      }
      if(/换外套.*正侧背/.test(t)&&!/不要|取消|暂不|不换/.test(t)){
        const names=cast.filter(c=>[c.name,...c.aliases||[]].some(n=>n&&t.includes(n))).map(c=>c.slug);
        const ids=names.length?names:m.focus;
        if(ids.length!==1)return reply('请先查看并选定一位角色。');
        const preferred=cast.find(c=>c.slug===ids[0])?.preferred;
        h.preview(ctx,cfg,p,{ids,pose:preferred?.pose,emotion:preferred?.expression,angles:['全身','左侧全身','背面全身'],outfits:['外套'],combine:'cross',mode:'fill'});
        return inspect();
      }
      if(/^把选中的造型用于(这一镜|第[0-9]+镜)/.test(t)){
        const shots=p.shots.filter(x=>Number(x.episode||1)===ep);
        const n=Number(t.match(/第([0-9]+)镜/)?.[1]||(shots.length===1?1:0));
        const shot=shots[n-1],slug=m.focus.length===1?m.focus[0]:null;
        const slot=p.studio?.slots?.[p.studio?.chosen?.[slug]];
        if(!shot||!slot?.look)return reply('请先在人物与版本中选用独立造型图，查看该角色，再指定第几镜。');
        button('确认应用至第 '+n+' 镜','useLook',{slug,shotId:shot.id,key:slot.key,version:slot.selected,digest:shotStamp(shot)});
        return rich([],cast.find(c=>c.slug===slug).name+' · '+h.label(slot.look)+' → 第 '+n+' 镜。只改引用，不重跑。');
      }
      if(cmd){
        const a=m.actions.find(a=>a.token===cmd[2]&&a.label===cmd[1]);
        if(!a||a.boot!==require('./project-scope').boot||a.version!==stamp(['inspect','view'].includes(a.action))||a.expires<Date.now())return reply('操作已过期，请重新查看计划。');
        m.actions=m.actions.filter(x=>x!==a);
        if(a.action==='useLook'){
          const shot=p.shots.find(x=>x.id===a.arg.shotId&&Number(x.episode||1)===ep);
          if(!shot||shotStamp(shot)!==a.arg.digest)return reply('镜头已变化，请重新选择。');
          h.edit(ctx,p,{action:'compose',rev:p.studio.rev,...a.arg});
          remember();return reply('指定造型已绑定，原画面保留待核对。');
        }
        if(a.action==='composition'){
          const draft=pending(),shot=p.shots.find(x=>x.id===draft?.target);
          if(!shot||draft.id!==a.arg||p.generating||draft.digest!==shotStamp(shot))return reply('镜头版本已变化，请重新核对。');
          const previous=shot.imagePrompt;
          (p.compositionHistory??=[]).push({shotId:shot.id,episode:ep,previous,at:Date.now()});
          shot.imagePrompt=(previous||'')+'。构图调整：'+draft.change;
          const bound=sess.plan.shots?.find(x=>x.id===shot.id);
          if(bound)bound.imagePrompt=shot.imagePrompt;
          (p.reviewShots??={})[shot.id]={episode:ep,reason:'COMPOSITION_CHANGED',downstream:['image','clip','cut']};
          saveShot(null);remember();
          return rich([],'第 '+draft.index+' 镜构图已更新。旧关键帧、视频与成片保留待复核，未自动重跑。','image');
        }
        if(a.action==='view')return show('character');
        if(a.action==='inspect')return inspect();
        if(a.action==='expand')return rich([],p.sourceText?'原文已导入。请在角色库确认全书人物提取，再回来预览服装。':'请先在角色库导入原文，再确认提取。');
        if(a.action==='edit'){
          const {ids,outfits,angles}=envelope?.edit||q.spec;
          if(![ids,outfits,angles].every(xs=>Array.isArray(xs)&&xs.length&&xs.every(x=>typeof x==='string'&&x.trim()&&x.length<=80)&&unique(xs).length===xs.length)||
            ids.some(x=>!cast.some(c=>c.slug===x))||outfits.length>12||angles.length>9)return reply('请核对所选人物、服装和角度。');
          h.preview(ctx,cfg,p,{...q.spec,ids,outfits,angles},false,q.modelKey);
          return inspect();
        }
        if(a.action==='model'){
          if(!q||q.state!=='preview')return reply('计划已变化。');
          const ids=q.spec.ids;
          if(!ids.length||ids.some(slug=>!cast.some(c=>c.slug===slug)))return reply('角色名单已变化，请核对原目标。');
          const selected=api.getDramaModelOptions(cfg).image.find(x=>x.key===a.arg);
          if(!selected)return reply('所选模型已不可用。');
          h.preview(ctx,cfg,p,{...q.spec,all:false,ids,issues:q.issues.filter(x=>!/参考图|参考素材|图片模型/.test(x))},false,a.arg);
        }else{
          h.execute(ctx,cfg,p,{projectId:p.id,planId:q.id,action:a.action});
        }
        m.last=a.action;return inspect();
      }
      if(/ · [a-f0-9-]{20,}$/.test(t))return reply('操作无效。');
      if(/^每套/.test(t)&&q?.modelChanged)return reply('图片模型已变化，请重新预览再修改角度。');
      const ongoing=q?.spec.wardrobe&&q.state==='preview'&&q.owner===owner?.w&&q.epoch===owner?.active?.epoch&&q.boot===owner?.boot&&q.episode===ep;
      if(q&&/^(好|好的|继续|好吧|确认|可以)[！。!]*$/.test(t))return inspect();
      if(/^继续(?:梳理)?(?:这个项目|这部剧|之前的项目)[。！]*$/.test(t))return reply('当前项目已保留。想查看已有素材、调整角色造型，还是修改分镜？');
      if(!ongoing&&/^每套.*(?:面|角度)/.test(t))return reply('请先在本窗口重新预览人物和服装。');
      const look=Decision.wardrobe(t,cast,ongoing?q.spec:null,m.focus);
      if(look){
        if(look.ask)return reply(look.ask);
        if(p.generating||h.summary(p)?.busy)return reply('仍有任务进行中，已保留当前计划。请完成或取消后再预览。');
        h.preview(ctx,cfg,p,look,false,ongoing?q.modelKey:null);
        return inspect();
      }
      if(decision.operation==='shot')return shotProposal(decision);
      if(decision.operation==='askShot')return reply('请指定单个镜头和构图，例如“只改第 2 镜构图为近景”。');
      if(decision.operation==='resume'){
        if(pending()&&q?.state==='preview'&&!/镜头|角色/.test(t))return reply('请指定“继续镜头构图”或“查看角色计划”。');
        if(pending())return shotProposal(pending());
        if(q)return inspect();
        return reply('当前没有待确认的局部修改，请核对本集步骤。');
      }
      if(t==='继续镜头构图')return pending()?shotProposal(pending()):reply('本窗口没有镜头修改待办。');
      if(decision.operation==='hold')return reply('未发起新任务。');
      if(decision.operation==='ask')return reply(question);
      if(decision.operation==='view')return show(subject(t),decision.ids||[],t);
      if(['preview','combined'].includes(decision.operation)){
        const spec=D.parse(decision.text,cast);
        if(decision.ids){spec.all=false;spec.ids=decision.ids;spec.issues=spec.issues.filter(x=>!x.includes('指定单人'))}
        if(!spec.ids.length||spec.issues.length)return reply(question);
        h.preview(ctx,cfg,p,spec);
        if(decision.operation==='combined')return show('character',spec.ids);
        return inspect();
      }
      if(/^(只补缺失的|只补缺|只补缺图)$/.test(t)){
        const ids=cast.map(c=>c.slug);
        if(!ids.length)return reply('基础照都已存在。要检查哪种造型？');
        h.preview(ctx,cfg,p,{all:true,ids,smart:true,base:true,mode:'fill'});return inspect();
      }
      if(q&&/^(确认|确定|可以|是的|好吧|行|好的呀|开始吧)[！。!]*$/.test(t))return inspect();
      if(q&&/^(只补失败的|只重试失败的|重试角色失败项)$/.test(t)&&!q.jobs.some(j=>j.status==='failed'))return reply('当前计划没有失败项。');
      if(/^(先别生成|先不生成|不要生成|先别做|不用生成|先停一下|不要重绘角色|好|好的|好了吗|进度|查进度)[！。?？]*$/.test(t)){
        if(q&&/好了吗|进度/.test(t))return inspect();
        return reply('未发起新任务。');
      }
      if(/^(查看角色计划|继续刚才那个|只补失败的|只重试失败的|重试角色失败项|继续角色任务|查看进度|角色好了吗|角色进度)[。?？]*$/.test(t)){
        if(!q&&t==='角色好了吗')return null;
        return inspect();
      }
      if(/^(取消|取消角色计划|算了|不用了)$/.test(t)){
        m.focus=[];m.visible=[];m.actions=[];delete m.planId;delete m.scope;delete m.blocked;remember();
        if(!q)return reply('已取消。');
        return null;
      }
      if(/能不能|能否|支持|可以.*吗/.test(t)&&/角色|参考图|生视频|造型/.test(t)){
        const prefs=api.getDramaPrefs({data:{...ctx.db.data}},cfg);
        const img=api.resolveImageProfile(cfg,prefs.imageModelKey);
        const video=api.resolveVideoProfile(cfg,prefs.videoModelKey);
        const template=video.bodyTemplate||video.submitBody;
        const ref=video.supportsImageToVideo===false?false:template? /\{image(?:Url|Base64|DataUrl)\}/.test(JSON.stringify(template)): /openai|sora/.test(video.provider||'');
        return reply(img.model+'：'+(h.referenceMode(img)?'可接收参考图':'未确认参考图支持')+'。'+video.model+'：'+(api.profileReady(video)?((template&&/\{prompt\}/.test(JSON.stringify(template))?'有文本提示输入，':'')+(ref?'有图生视频输入，需核对首帧格式':'未确认图生视频支持')):'未配置')+'。未发起任务。');
      }
      const ordinal=t.match(/^(?:就|选|看|只要)?第([一二三四五六七八九十\d]+)个[。！]?$/);
      if(ordinal){
        const slug=m.visible[number(ordinal[1])-1];
        return cast.some(c=>c.slug===slug)?show('character',[slug]):reply('请先查看角色图，再选序号。');
      }
      if(/^另外[两二2]个呢[？?]?$/.test(t)){
        const ids=unique(m.visible.filter(x=>!m.focus.includes(x)));
        return ids.length===2?show('character',ids):reply('你指的是哪两位角色？');
      }
      if(/^(只换外套|改成外套|只换成外套)$/.test(t)){
        if(m.focus.length!==1)return reply('要给哪位角色换外套？');
        h.preview(ctx,cfg,p,{ids:m.focus,outfits:['外套'],mode:'redraw',note:'只换外套，保留其余细节'});
        return inspect();
      }
      const names=cast.filter(c=>t.includes(c.name)).map(c=>c.slug);
      if(/^查看/.test(t)&&/造型|版本|基础照/.test(t)&&!names.length&&!/全部|所有/.test(t)&&m.focus.length)
        return show('character',m.focus,t);
      if(q&&/^(?:查看|查询)?(?:角色|角色图|造型)?(?:生成)?(?:进度|状态|好了吗|做完了吗)[？?]?$/.test(t))return inspect();
      if(/^(?:角色图|角色照片|人物图|角色定妆照|看看角色|看角色图|让我看看角色图|把角色图给我看看)[吧呢。！!]*$/.test(t))return show('character');
      if(/^(?:看视频|播放视频|视频呢|视频给我看看)[吧呢。！!？?]*$/.test(t))return show('clip');
      if(/^查看(视频进度|成片状态|封面状态)$/.test(t)){
        const kind=subject(t),assets=p.assets[kind]||[];
        const ok=kind==='cover'?Number(p.coverGenerated===true):assets.filter(a=>a.status!=='failed'&&media(api,ctx,a.url)).length;
        const failed=assets.filter(a=>a.status==='failed').map(a=>a.title);
        if(kind==='cover'&&p.coverStatus==='failed')failed.push('封面');
        return api.buildDramaReply({text:subjects[kind]+'已完成 '+ok+' 项'+(failed.length?'，失败：'+failed.join('、'):'。'),
          choice:{question:'查看结果',options:['查看'+subjects[kind],'查看角色图']}});
      }
      const mode=D.action(t,p);
      const combined=/先.*看.*(?:再|然后|之后)/.test(t);
      if(!combined&&/^(?:查看|看看|只看|仅看|给我看|打开|播放|显示|浏览|看一下)/.test(t)&&
        (/角色|人物|造型|定妆|分镜|关键帧|视频|成片|封面|场景|基础照|版本/.test(t)||names.length)&&!/进度|状态|计划|提取|批次/.test(t))
        return show(subject(t),names,t);
      if(/^(?:确认角色计划|暂停角色任务|取消角色任务|取消角色计划|重试失败角色图)/.test(t))return null;
      if(mode==='scan'||mode==='control'||mode==='cancel')return null;
      if(/^(?:先不|别|不要|不用|不想|暂不)/.test(t)&&!/改为|而是|只给|只补/.test(t))return reply('未发起新任务。');
      if(/^(?:确认执行|确认重试|确认恢复|使用 .*预览原计划)/.test(t))return reply('请在最新计划中点击对应操作。');
      if(!combined&&mode==='plan'&&!/不是|改口|说错|而是|然后|接着|他们|她们|刚才|那几个|上一个|那张/.test(t))return null;
      if(!combined&&!/刚才|那几个|上一个|那张|他们|她们|不是|改口|说错|而是|然后|接着/.test(t))return null;
      const v=await infer(api,ctx,h.textProfile(ctx,cfg),t,cast,m.focus);
      if(!v||stamp()!==version||!Object.values(ctx.db.data.dramaSessions).includes(sess)||sess.projectId!==p.id)return reply(question);
      const ids=cast.filter(c=>v.targets.includes(c.name)).map(c=>c.slug);
      if(v.intent==='progress')return inspect();
      if(v.intent==='view')return show('character',ids);
      if(!ids.length||combined&&v.intent!=='viewThenPreview')return reply(question);
      const spec=D.parse(t,cast,v);
      if(/不是|而是|说错|改口/.test(t)){
        const revised=t.split(/而是|改成|改为|说错了|改口/).at(-1);
        if(revised===t||!v.targets.every(x=>revised.includes(x)))return reply(question);
        Object.assign(spec,D.parse(revised,cast,v));
      }
      spec.ids=ids;spec.all=false;spec.reset=false;
      if(!names.length&&ids.every(x=>m.focus.includes(x)))spec.issues=spec.issues.filter(x=>!x.includes('指定单人'));
      if(spec.issues.length)return reply(question);
      h.preview(ctx,cfg,p,spec);
      if(v.intent==='viewThenPreview')return show('character',ids);
      return inspect();
    }catch{return reply('计划或素材已变化，请重新查看角色计划。')}
  };
};
