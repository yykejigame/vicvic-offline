'use strict';
// An edition owns the scene cast. A take owns the visible subset and the one speaking cue.
const {check,sha}=require('./motion-plan');
const Board=require('./board'),Sequence=require('./sequence');
const D=require('./role-director');
const {compose}=require('./direction');
const fs=require('node:fs'),path=require('node:path');
const actorIds=list=>(list||[]).map(x=>x.slug);
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const ids=x=>x.castIds||[];
const castFor=(v,x)=>ids(x).map(slug=>v.roster.find(c=>c.slug===slug));
const speaker=(v,x)=>castFor(v,x).find(c=>c?.name===x.speaker);
function fits(v,x,plan){
  if(!plan?.actors||!v||!x)return false;
  const people=actorIds(plan.actors);
  if(plan.coverage==='speaker'){
    const who=speaker(v,x);
    return !!(x.line&&who&&equal(people,[who.slug])&&plan.speakerId===who.slug&&
      plan.actors[0].name===who.name&&equal(plan.sceneCast||[],ids(x))&&plan.cue===sha([v.id,x]));
  }
  return equal(people,ids(x));
}
function read(ctx,api,v){
  const file=api.mediaFileFromUrl(ctx,v?.url);
  check(file&&path.dirname(file)===ctx.mediaDir&&fs.existsSync(file),'参考图不在本机，请重新选择');
  const stat=fs.lstatSync(file);
  check(stat.isFile()&&stat.size<20*1024*1024&&stat.size>0,'无效的本机参考图');
  const buffer=fs.readFileSync(file),digest=sha(buffer);
  check(!v.outputHash||digest===v.outputHash,'参考图内容已变化，请重选');
  const mime=buffer[0]===255&&buffer[1]===216?'image/jpeg':buffer.subarray(1,4).toString()==='PNG'?'image/png':buffer.toString('ascii',8,12)==='WEBP'?'image/webp':'';
  check(mime,'请使用 JPEG、PNG 或 WebP 参考图');
  return {mime,buffer,hash:digest,strict:true};
}
// Only exact character names and unique, explicitly recorded aliases qualify.
// No fuzzy matches against prose or a global, unrelated project.
function findActor(project,name){
  const norm=s=>String(s||'').normalize('NFKC').trim();
  const hits=(project.characters||[]).filter(c=>!c.mergedInto&&c.slug&&
    [c.name,...(Array.isArray(c.aliases)?c.aliases:[])].some(x=>norm(x)===norm(name)));
  const pinned=hits.filter(c=>Object.values(project.studio?.slots||{}).some(t=>t.slug===c.slug&&!t.look&&t.selected));
  check(pinned.length<=1,'同名或别名关联到多个身份，请先在角色库核对');
  return pinned[0];
}
function library(ctx,api,H,p,ep,people){
  const parent=p.pipeline.origin&&ctx.db.data.dramas[p.pipeline.origin];
  const sameBook=parent&&sha(D.source(parent,null).text)===p.pipeline.source;
  const bindings=[],groups=[],sources=[],seen=new Set();
  for(const actor of people){
    let project=p,c=findActor(p,actor.name);
    if(!c&&sameBook){project=parent;c=findActor(project,actor.name)}
    const s=project.studio;
    check(c&&(!c.review||s.verified?.[project===p?ep:1]?.[c.slug]),'角色库身份缺失或未核对。请先绑定角色，或明确改用本集参考。');
    check(!seen.has(c.slug),'多位演员指向同一身份，请先核对别名');
    seen.add(c.slug);
    const current=t=>t?.versions?.find(v=>v.id===t.selected);
    const valid=v=>v&&(!v.slug||v.slug===c.slug)&&(!v.projectId||v.projectId===project.id)&&!v.stale&&H.available(ctx,v);
    const base=current(s.slots[H.key(c.slug)]);
    check(valid(base),'身份锚点缺失或过期');
    const pool=Object.values(s.slots).filter(t=>t.slug===c.slug&&t.look&&t.key===H.key(c.slug,t.look));
    const outfit=c.preferred?.outfit||s.slots[s.chosen?.[c.slug]]?.look?.outfit;
    check(outfit||new Set(pool.map(t=>t.look.outfit)).size<=1,'请在角色库指定一套服饰');
    const take=fr=>{
      const pick=pool.filter(t=>(!outfit||t.look.outfit===outfit)&&Board.frame(t.look)===fr)
        .filter(t=>['正面','左45°','右45°'].includes(Board.direction(t.look)))
        .sort((a,b)=>Number(Board.direction(b.look)==='正面')-Number(Board.direction(a.look)==='正面'))
        .find(t=>{const v=current(t);return valid(v)&&v.anchorId===base.id&&!Board.outdated(c,t,v)});
      check(pick,'缺少同一造型的正向'+fr+'参考，请补齐后再拍');
      const v=current(pick),r=read(ctx,api,v);
      bindings.push({projectId:project.id,actor:actor.slug,anchor:base.id,key:pick.key,version:v.id,hash:r.hash});
      sources.push({url:v.url,id:v.id});
      return r;
    };
    groups.push([take('半身'),take('全身')]);
  }
  check(new Set(bindings.map(v=>v.hash)).size===bindings.length,'角色参考图片重复');
  const image=H.compose?H.compose(groups):compose(groups);
  return {reference:image,bindings,sources};
}
function prepare(ctx,api,H,p,ep,v,s,b,model){
  const x=s.beat,who=speaker(v,x);
  check(!x.line||who,'出声人不在本镜的演员表内');
  const coverage=b.coverage||(who?'speaker':'ensemble');
  check(coverage==='ensemble'||coverage==='speaker'&&who,'无对白镜请选场面调度');
  const single=coverage==='speaker',visible=single?[who]:castFor(v,x);
  check(visible.length>=1&&visible.length<=3&&visible.every(Boolean),'演员绑定已变化');
  const eyeline=single&&x.castIds.length>1?(x.castIds.indexOf(who.slug)===0?'右':'左'):'镜头一侧';
  const actors=visible.map((actor,i)=>{
    const side=(visible.length===1?'中':visible.length===2?'左右':'左中右')[i];
    const pose=single?'胸上近景，正面略偏，视线朝画外'+eyeline+'，唇部清晰':x.start;
    return {...actor,start:{side,pose},end:{side,pose},action:x.action};
  });
  const group=actorIds(actors);
  const candidates=p.pipeline.frames.filter(f=>f.ep===ep&&f.shotId!==s.id&&f.outputHash&&
    f.plan?.projectId===p.id&&f.plan.episode===ep&&f.plan.shotId===f.shotId&&
    p.shots.some(t=>t.id===f.shotId&&t.episode===ep)&&equal(actorIds(f.plan.actors),group));
  const stable=candidates.find(f=>f.plan.sceneKey===x.scene)||candidates[0];
  let source,reference,bindings=[],sources=[];
  if(b.useLibrary===true){
    check(!b.referenceId,'角色库与单张镜头参考只能选择一种');
    ({reference,bindings,sources}=library(ctx,api,H,p,ep,visible));
    source=sources[0];
  }else{
    source=b.referenceId?candidates.find(f=>f.id===b.referenceId):stable;
    check(!b.referenceId||source,'请使用本集同身份、同画面人数的参考');
    if(source){
      reference=read(ctx,api,source);
      bindings=[{episode:ep,version:source.id,hash:reference.hash,actors:group}];
      sources=[source];
    }
  }
  if(reference)check(H.referenceMode(model)==='inline'&&reference.buffer.length<=12*1024*1024,'请选择可接收本地参考图的模型并控制图片大小');
  const setup=Sequence.forShot(p,ep,s);
  check(!setup?.flip||b.reblock===true,'前后镜人物换边，请先确认通过全景交代换位');
  const plan={projectId:p.id,episode:ep,shotId:s.id,actors,sceneCast:ids(x),coverage,speakerId:who?.slug||null,
    setup:setup?.key,
    cue:sha([v.id,x]),source:sha([v.id,x,coverage,bindings]),sceneKey:x.scene,bindings};
  const prompt=['竖屏9:16，真人短剧单一镜头，不画参考板、分栏、倒影人物、字幕、文字、水印或多余人物。',v.style,x.scene,
    setup?.continuity,setup?.flip?'先用固定全景交代人物换位。':single?'维持视线轴，不拍画外人。':setup?.axis,
    single?'只拍'+who.name+'一人，其他角色全在画外。对话正反打，眼平胸上近景，头顶有余量，面部占画面高度约四成，双唇放松微闭、下巴完整入画。头正面偏转不超过15度，眼神朝画外'+eyeline+'，不直视镜头。双手与道具在锁骨以下，脸前无遮挡。':x.start,
    ...actors.map(a=>a.start.side+'侧'+a.name+'：'+a.look),
    b.useLibrary?'从左至右每列对应一位演员，上排脸、下排衣装体态。严格按各自身份拍真人现场。':
      source?'只沿用参考人物的面貌、发型、年龄和衣装。按本镜指定的新景别与环境重新构图，不复制原背景。':'按上述造型首次定妆。',
    '人物肤色自然，面部前侧柔光，眼睛和嘴角有清楚细节。保留场景光向、道具位置和视线轴。',single?'停在第一句开口之前。':'只拍起始姿势。'].join(' ');
  return {model,reference,source,sources,plan,prompt,digest:sha([model,plan,prompt,reference&&sha(reference.buffer)])};
}
function timing(s,b,ms){
  const total=s.durationSec*1000;
  check(Number.isInteger(ms)&&ms>=200&&ms+1000<=total,'对白超过时长，请缩短台词或重新拆镜');
  const spare=total-ms;
  const lead=Number(b.leadMs??Math.max(100,Math.min(s.index===1?500:1500,Math.round(spare*.32/100)*100)));
  check(Number.isInteger(lead)&&lead>=100&&lead+ms<=total-900,'开口时间越界，须留出收势和话毕呼吸时间');
  return {start:lead,end:lead+ms,pre:Math.floor(lead/100)/10,post:Math.ceil((lead+ms)/100)/10};
}
function draft(p,ep,v,s,b,frame){
  const x=s.beat,n=s.durationSec,voice=speaker(v,x),solo=frame.plan.coverage==='speaker';
  const sequence=Sequence.forShot(p,ep,s);
  check(!frame.plan.setup||frame.plan.setup===sequence?.key,'场面调度已改动，请重新核对首帧');
  check(fits(v,x,frame.plan),'镜头与角色绑定已变化');
  const take=b.takeId&&(p.speechStudio?.takes||[]).find(t=>t.id===b.takeId&&t.kind==='voice'&&t.actor===voice?.slug&&t.text===x.line);
  check(!b.takeId||take,'计时干声不属于说话人或台词已修改');
  const timingPlan=voice?timing(s,b,take?.duration??x.lineMs):null;
  const speech=voice?{mode:'native',auto:false,lines:[{actor:voice.slug,text:x.line,take:take?.id||'',voice:take?.voice||voice.voice,
    startMs:timingPlan.start,durationMs:take?.duration??x.lineMs,emotion:'自然克制，停连清晰'}]}:{mode:'silent',lines:[]};
  const opening=x.number===1&&n===5;
  const first=timingPlan?.pre??Math.round(n*.25);
  const last=timingPlan?.post??Math.round(n*.72);
  const speak=voice?voice.name+'说话时正面微偏，发音与嘴唇同时启动，吐字时下颌自然运动，句末收唇再动作，绝不提前，也不补话。手和道具始终在锁骨以下。':'';
  const cast=solo?'画面始终只有首图一人，倾听者在画外，不入画，不发声。':'演员不交换方位，倾听者闭口，以表情回应。';
  const move=voice?[
    '从首帧眼神变化和呼吸起势，嘴部清楚，肩背微移，不提前开口。'+(opening?speak:''),
    speak+cast+'镜位和面部朝向稳定，避免转身、低头、急推或横移。',
    '接续表演：'+x.action+'，动作落点：'+x.end+'。'+cast+'不要保留静帧。'
  ]:['从首帧立即启动：'+x.action,'推进动作的中间过程，保持重心变化和真实接触，不重复起手。','自然收势：'+x.end+'，保持画内余势。'];
  return {first:frame.id,modelKey:b.videoModelKey||v.keys.videoModelKey,mode:'first',seconds:n,resolution:'720P',
    camera:sequence?.camera||(voice?'dialogue':'observe'),acting:'natural',speech,
    ambient:(v.style+'。自然现场环境声，无配乐、字幕、额外人声。').slice(0,246),
    bridge:(cast+'场次：'+x.scene+'。'+(sequence?.continuity||'')+'保持光向、衣装、人物身份和持物手，镜内不切镜不自行重构图。').slice(0,244),
    beats:[{start:0,end:first,action:move[0]},{start:first,end:last,action:move[1]},{start:last,end:n-.6,action:move[2]+'。末段按原轨迹减速，手落腰侧，持物人不变。'},
      {start:n-.6,end:n,action:'维持落点，手指放松，闭口呼吸、自然眨眼，不抬手、不重新起势、不定格。'}]};
}
module.exports={fits,findActor,prepare,draft,timing,speaker};
