'use strict';
const {execFile,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID:id}=require('node:crypto');
const Score=require('./dialogue-score'),Review=require('./dialogue-review'),Render=require('./dialogue-render');
const {check,sha}=require('./motion-plan');
let system;
function voices(){
  if(!system){
    try{system=execFileSync('/usr/bin/say',['-v','?'],{timeout:4000,encoding:'utf8'}).split('\n')
      .map(line=>line.match(/^(.+?)\s+zh_(?:CN|TW|HK)\s+/)?.[1]?.trim()).filter(Boolean)}
    catch{system=[]}
  }
  return system;
}
async function synth(name,rate,text){
  check(voices().includes(name)&&Number.isInteger(rate)&&rate>=110&&rate<=300,'请核对本机语音和语速');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vicvic-line-')),file=path.join(dir,'line.wav');
  try{
    await new Promise((resolve,reject)=>{
      const p=execFile('/usr/bin/say',['-v',name,'-r',String(rate),'-o',file,'--file-format=WAVE','--data-format=LEI16@24000','-f','-'],
        {timeout:30000},err=>err?reject(Error('系统语音生成失败，可导入单句 WAV')):resolve());
      p.stdin.on('error',()=>{});p.stdin.end(text);
    });
    return fs.readFileSync(file);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
function create(api){
  const bank=(p,ep)=>(p.speechStudio?.takes||[]).filter(t=>t.episode===ep||t.kind==='voice');
  const file=(ctx,url)=>{
    const f=api.mediaFileFromUrl(ctx,url);
    check(f&&path.dirname(f)===ctx.mediaDir&&fs.existsSync(f)&&fs.lstatSync(f).isFile(),'音画资产缺失');
    return f;
  };
  const read=(ctx,t)=>fs.readFileSync(file(ctx,t.url));
  const version=p=>p.speechStudio?.rev||0;
  const saving=new Set();
  function info(ctx,p,ep){
    return {rev:version(p),local:Review.available(),voices:voices(),takes:bank(p,ep).map(t=>({...t,url:ctx.baseUrl+new URL(t.url).pathname}))};
  }
  async function add(ctx,p,ep,b,cast){
    check(!saving.has(p)&&b.confirm===true&&b.rev===version(p),'音色库有变更，请刷新');
    saving.add(p);
    try{
      const voice=b.kind==='voice',who=voice&&cast.find(a=>a.slug===b.actor);
      check(who||['room','effect','music'].includes(b.kind),'演员或分轨不匹配');
      const name=Score.text(b.name,56),text=voice?Score.text(b.text,100):'';
      const style=voice?Score.text(b.emotion||'自然',25):'';
      check(!b.system||voice,'请选择说话角色');
      const bytes=b.system?await synth(b.system,Number(b.rate),text):Buffer.from(String(b.audio||''),'base64');
      const details=Score.inspect(bytes);
      check(details.duration<=(voice?15000:30000),'干声请控制在 15 秒内，环境分轨在 30 秒内');
      const actor=who?.slug||'',library=bank(p,ep);
      const prior=library.filter(t=>t.kind===b.kind&&t.actor===actor);
      if(voice)check(!library.some(t=>t.actor!==actor&&t.kind==='voice'&&t.hash===details.hash),'同一干声不能绑定到另一角色');
      const same=prior.find(t=>t.hash===details.hash&&t.text===text&&t.voice===name&&t.emotion===style);
      if(same)return {take:same.id,...info(ctx,p,ep)};
      check(b.rev===version(p)&&ctx.db.data.dramas[p.id]===p,'项目已更新，请重试');
      const saved=api.saveMedia(ctx,bytes,'audio/wav','voice');
      const t={id:id(),episode:ep,kind:b.kind,actor,voice:name,version:prior.length+1,text,emotion:style,
        system:b.system||'',rate:b.system?Number(b.rate):null,...details,url:saved.url};
      const db=p.speechStudio??={rev:0,takes:[],scores:{}};
      db.takes.push(t);db.rev++;
      try{ctx.db.save(true)}catch(e){db.takes.pop();db.rev--;throw e}
      return {take:t.id,...info(ctx,p,ep)};
    }finally{saving.delete(p)}
  }
  function resolve(ctx,p,ep,d,start,seconds){
    return Score.resolve(d.speech,Score.voices(start.plan),seconds,bank(p,ep),t=>read(ctx,t));
  }
  function tracks(ctx,p,ep,score){return Score.render(score,bank(p,ep),t=>read(ctx,t))}
  function preview(ctx,p,ep,d,start){
    const seconds=Number(d.seconds);
    check(Number.isInteger(seconds)&&seconds>=2&&seconds<=15,'试音长度为 2–15 秒');
    const score=resolve(ctx,p,ep,d,start,seconds);
    check(score,'请先编排对白');
    const result=tracks(ctx,p,ep,score);
    return {lines:score.lines,hash:sha(result.dry),wav:'data:audio/wav;base64,'+(d.solo?result.dry:result.mix).toString('base64')};
  }
  function localPlan(ctx,p,ep,job,d){
    check(Review.available(),'本机预演需要 macOS 口部检测组件和 FFmpeg');
    check(job?.state==='ready'&&!job.stale&&job.episode===ep,'请选择本集可用的原视频');
    check(job.plan.speech?.mode!=='local','请从未做本机变形的底片生成');
    const source=file(ctx,job.url);
    check(sha(fs.readFileSync(source))===job.outputHash,'底片已变化');
    const shots=job.plan.refs.map(r=>r.shotId);
    const start={plan:p.direction?.records?.[JSON.stringify([ep,shots[0]])]};
    const speech=resolve(ctx,p,ep,d,start,job.plan.seconds);
    check(speech?.mode==='local','请指定本机干声预演');
    const plan={...job.plan,model:'本机口型预演',modelKey:'local',submittedImages:0,
      prompt:'本机按干声开合嘴部，不调用视频服务；未做逐音素口型重建。',speech,sourceJob:job.id,sourceSha:job.outputHash,
      warnings:['此模式将原声替换为选用的干声与分轨。固定站位、按脸部左右顺序驱动；遮挡和换位请分镜处理。']};
    return {plan,source,digest:sha([plan,version(p),p.studio?.rev]),fingerprint:'local'};
  }
  async function perform(ctx,p,ep,prepared){
    const {plan,source}=prepared;
    const t=tracks(ctx,p,ep,plan.speech);
    return Render.render(source,plan.speech,t);
  }
  return {add,info,preview,localPlan,perform,resolve,version,saving:p=>saving.has(p)};
}
module.exports={create,voices};
