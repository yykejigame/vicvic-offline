'use strict';
const {execFile}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const {promisify}=require('node:util'),exec=promisify(execFile);
const {energy}=require('./dialogue-score'),{check}=require('./motion-plan');
const ffmpeg=()=>['/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg','/usr/bin/ffmpeg'].find(f=>fs.existsSync(f));
const binary=()=>process.resourcesPath&&path.resolve(process.resourcesPath,'..','Helpers','VicVicDialogueProbe');
const available=()=>!!(ffmpeg()&&binary()&&fs.existsSync(binary()));
const fpsMs=(a,t)=>a[Math.min(a.length-1,Math.max(0,Math.round(t/10)))];
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const quantile=(v,q)=>[...v].sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(q*v.length))]||0;
const round=x=>Math.round(1000*x)/1000;
// Coarse spectral colour warning only. Background sounds can affect it.
function colour(samples,start,end){
  if(!samples)return null;
  let lo=0,hi=0;
  for(let i=Math.max(1,Math.floor(start*24));i<Math.min(samples.length,end*24);i++){
    lo+=samples[i]**2;hi+=(samples[i]-samples[i-1])**2;
  }
  return lo>.01?Math.round(10*Math.log10(Math.max(1e-8,hi/lo))):null;
}
function corr(a,b){
  if(a.length<6)return 0;
  const x=mean(a),y=mean(b);let n=0,d=0,f=0;
  for(let i=0;i<a.length;i++){const u=a[i]-x,v=b[i]-y;n+=u*v;d+=u*u;f+=v*v}
  return n/Math.sqrt(d*f||1);
}
// Stage sides are declared by the director. Never match ambiguous or occluded faces by identity.
function ordered(row,cast){
  const mouths=row?.mouths||[];
  if(mouths.length!==cast.length||mouths.some((m,i)=>i>0&&m[0]-mouths[i-1][0]<.105))return [];
  return mouths.map((m,i)=>({slug:cast[i].slug,x:m[0],y:m[1],width:m[2],rotation:m[3],gap:m[4]}));
}
function analyze(probe,score,data){
  const a=data?.length?energy(data):null,flags=[];
  if(!probe.audio||!a||a.peak<.002)flags.push('未检测到有效音轨');
  if(Math.abs(score.seconds-probe.duration)>.2)flags.push('计划与视频时长不符');
  const rows=probe.samples.map(s=>({ms:s.ms,poses:ordered(s,score.cast)}));
  const colours=new Map();
  const lines=score.lines.map(l=>{
    const all=rows.filter(s=>s.ms>=l.on&&s.ms<l.off);
    const tracked=all.filter(s=>s.poses.length>0);
    const mouth=tracked.map(s=>s.poses.find(p=>p.slug===l.slug)?.gap||0);
    const coverage=round(tracked.length/Math.max(1,all.length));
    const span=round(quantile(mouth,.90)-quantile(mouth,.10));
    const risks=[];
    const tone=colour(data,l.on,l.off);
    if(tone!=null){
      const prev=colours.get(l.slug);
      if(prev!=null&&Math.abs(prev-tone)>7)risks.push('同角色音色频谱变化较大，请复听音色和底噪');
      if(prev==null)colours.set(l.slug,tone);
    }
    const amp=t=>Math.sqrt(Math.max(0,mean((a?.e||[]).slice(Math.max(0,Math.round(t/10)-3),Math.max(0,Math.round(t/10)+4)))));
    const snd=tracked.map(s=>amp(s.ms)),voice=mean(all.map(s=>amp(s.ms)));
    const other=score.cast.filter(actor=>actor.slug!==l.slug).map(actor=>{
      const gaps=tracked.map(s=>s.poses.find(p=>p.slug===actor.slug)?.gap||0);
      return {name:actor.name,span:quantile(gaps,.9)-quantile(gaps,.1),sync:corr(snd,gaps)};
    });
    const zero=corr(snd,mouth);
    let best={offset:0,corr:zero};
    if(tracked.length>=8&&span>=.022){
      for(let dt=-300;dt<=300;dt+=20){
        const r=corr(tracked.map(s=>amp(s.ms-dt)),mouth);
        if(r>best.corr+.005)best={corr:r,offset:dt};
      }
    }
    if(coverage<.65||tracked.length<4)risks.push('口部遮挡、人数或方位不稳定');
    if(!a||!probe.audio||voice<.035)risks.push('对白窗口疑似静音');
    if(coverage>=.65&&tracked.length>=4&&span<.025)risks.push('说话时嘴部变化小');
    const wrong=other.find(o=>o.span>.046&&o.span>span*1.7&&o.sync>.25);
    if(wrong)risks.push('核对是否由'+wrong.name+'误开口');
    if(coverage>=.65&&span>=.025&&best.corr>=.4&&Math.abs(best.offset)>=140)risks.push('疑似嘴部'+(best.offset>0?'滞后':'提前')+Math.abs(best.offset)+' ms');
    if(span>=.025&&coverage>=.65&&best.corr<.25)risks.push('语音与唇部节奏相关性弱');
    // Preserve the original estimate and warnings. A boundary optimum is not a precise correction.
    const edge=Math.abs(best.offset)===300;
    const uncertain=edge||best.corr<.4||coverage<.65||span<.025||tracked.length<8;
    return {speaker:l.name,side:l.side,start:l.on,end:l.off,coverage,span,risks,
      tracked:tracked.length,correlation:round(best.corr),zeroCorrelation:round(zero),edge,uncertain,
      offset:coverage>=.65&&span>=.025&&tracked.length>=8&&best.corr>=.4?best.offset:null};
  });
  const idle=rows.filter(s=>!score.lines.some(l=>s.ms>=l.on-80&&s.ms<=l.off+100));
  if(idle.length>=5&&idle.filter(s=>s.poses.some(p=>p.gap>.14)).length>idle.length*.45)
    flags.push('非对白时段有持续开口，检查倾听者');
  return {hasAudio:probe.audio,flags,lines,source:'本机声能与唇部开合估计，不做声纹识别或逐字判定',requiresReview:true};
}
async function measure(file,tool=binary()){
  check(tool&&fs.existsSync(tool),'缺少本地唇部检测组件');
  const {stdout}=await exec(tool,[file],{maxBuffer:2*1024*1024,timeout:150000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}});
  const result=JSON.parse(stdout);
  check(result.samples?.length>0,'未读取到视频帧');
  return result;
}
async function audio(file){
  const {stdout}=await exec(ffmpeg(),['-nostdin','-v','error','-threads','1','-i',file,'-vn','-map','0:a:0','-t','32','-af','highpass=f=95,lowpass=f=7000','-ar','24000','-ac','1','-f','s16le','pipe:1'],{encoding:'buffer',maxBuffer:2*1024*1024,timeout:30000});
  return Float32Array.from({length:Math.floor(stdout.length/2)},(_,i)=>stdout.readInt16LE(i*2)/32768);
}
async function inspect(file,score,tool){
  if(!score)return null;
  try{
    const probe=await measure(file,tool);
    const sound=probe.audio?await audio(file).catch(()=>null):null;
    return analyze(probe,score,sound);
  }catch{return {flags:['本机音画检查不可用，请手工核对'],requiresReview:true,lines:[],hasAudio:null}}
}
module.exports={inspect,analyze,measure,ordered,ffmpeg,available};
