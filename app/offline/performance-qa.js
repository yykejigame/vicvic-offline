'use strict';
const {sha,check}=require('./motion-plan');
const Integrity=require('./cast-guard');
const POLICY='dialogue-review-v19';
function inspect(j,s){
  const q=j?.quality,lip=j?.lip,line=lip?.lines?.[0],cue=s.beat,answers=j?.plan?.speech?.lines;
  const errors=[],warnings=[],actions=[];
  const spoken=!!cue.line;
  if(!j||j.state!=='ready'||j.stale||!j.outputHash)errors.push('请选用有效的真实动态候选');
  else if(j.plan.seconds!==s.durationSec||!q?.seconds||Math.abs(q.seconds-s.durationSec)>.15||!(q.samples>0))
    errors.push('时长偏差或未完成动态检测');
  if(q&&(!Number.isFinite(q.lowPct)||q.lowPct>=65))errors.push('低变化占比过高或缺失，需调整动作后重拍');
  if(spoken){
    const index=cue.cast?.indexOf(cue.speaker),slug=cue.castIds?.[index];
    if(!q?.hasAudio||lip?.hasAudio===false||answers?.length!==1||answers[0].text!==cue.line||
       answers[0].name!==cue.speaker||slug&&answers[0].slug!==slug)errors.push('音轨、台词或说话人不符');
    if(lip?.hasAudio!==true||!line)warnings.push('未取得有效口型测量');
    if(line?.speaker&&line.speaker!==cue.speaker)errors.push('检测对象不匹配');
    if(!Number.isFinite(line?.offset))warnings.push('没有可靠时差，须看口部并复听');
    if(line?.coverage<.65||line?.span<.025)warnings.push('可见度或张合幅度不足，建议单人正反打');
    if(line?.edge)warnings.push('时差触及搜索边界，数值仅作风险提示');
    if(line?.uncertain)warnings.push('时差证据不充分，请逐句复听');
    if(lip?.hasAudio!==true||!Number.isFinite(line?.offset)||line?.uncertain||line?.edge||
       !(line?.coverage>=.65)||!(line?.span>=.025))actions.push('音轨或口型证据不足，先复检或重拍');
    warnings.push(...(lip?.flags||[]),...(line?.risks||[]));
    if(Number.isFinite(line?.offset)&&Math.abs(line.offset)>=140)actions.push('疑似声画偏移达到 140 ms');
    if(warnings.some(x=>/误开口/.test(x)))actions.push('可能由其他演员误开口');
    if(warnings.some(x=>/未检测到有效音轨|对白窗口疑似静音/.test(x)))actions.push('核实对白是否缺失');
  }else if(answers?.length)errors.push('计划无对白，候选含对白');
  if(j?.integrity||j?.requiresGuard||j?.plan.people?.length||j?.plan.speech?.cast?.length||j?.plan.refs?.[0]?.hash&&j?.plan.mode){
    if(!Integrity.accepts(j))actions.push(...(j.integrity?.issues?.length?j.integrity.issues:['尚未完成角色及单镜连续性复检']));
    else warnings.push(...(j.integrity.issues||[]));
  }
  const level=errors.length?'blocked':actions.length?'retake':warnings.length?'listen':spoken?'check':'visual';
  const token=sha([POLICY,s.id,s.episode,s.durationSec,cue,j?.id,j?.outputHash,j?.plan,q,lip,j?.integrity?.token]);
  const receipt=j?.performanceReview;
  const signed=!!(receipt&&receipt.token===token&&receipt.policy===POLICY&&receipt.listened===true&&receipt.visual===true);
  const reasons=[...new Set([...errors,...actions,...warnings])];
  const manual=level==='listen'||level==='check';
  return {level,token,reasons,signed,spoken,manual,
    approved:!errors.length&&!actions.length&&(!spoken||signed),
    playable:!errors.length,
    advice:errors[0]||actions[0]||(warnings.length?'逐句复听或换说话人近景':spoken?'核对说话人、口型、音色':'核对动作和连戏')};
}
function confirm(j,s,body){
  const gate=inspect(j,s);
  check(gate.playable&&gate.level!=='retake',gate.advice);
  check(body.reviewed===true,'请逐镜核对画面');
  if(gate.spoken){
    check(body.speechReviewed===true&&body.listened===true&&body.reviewToken===gate.token,'请按当前版本逐句复听，核对嘴形与说话人');
    check(gate.level!=='listen'||body.acceptWarnings===true,'本镜有复听提示，请明确核对，或重拍本镜');
  }
  return {policy:POLICY,token:gate.token,visual:true,listened:gate.spoken,acceptedWarnings:gate.level==='listen',at:Date.now()};
}
function summary(tasks){
  const tally={total:tasks.length,selected:0,spoken:0,alerts:0,available:0,missing:[],retake:[],listen:[],check:[],blocked:[],prior:[]};
  for(const x of tasks){
    const j=x.job;
    if(x.line)tally.spoken++;
    if(!j){tally.missing.push(x.number);continue}
    const g=j.gate;
    if(j.selected&&g.approved)tally.selected++;
    if(g.playable)tally.available++;
    if(g.spoken&&(j.lip?.flags?.length||j.lip?.lines?.some(l=>l.risks?.length)))tally.alerts++;
    if(j.selected&&!g.approved)tally.prior.push(x.number);
    if(!j.selected||!g.approved)(tally[g.level]||tally.check).push(x.number);
  }
  return tally;
}
module.exports={inspect,confirm,summary,POLICY};
