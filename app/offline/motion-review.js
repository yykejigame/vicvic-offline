'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const round=n=>Math.round(100*n)/100;
function review(q,seconds,people=0) {
  if(!q?.samples?.length||!q.width||!q.height)throw Error('未解码');
  const flags=[],manual=['两人面貌、服饰、手势和视线','道具接触与消失、起身时的重心和脚步','前后画面与场景轴线'];
  const still=[],jumps=[],bars=[];
  let last=0,start=null,low=0,total=0;
  function flush(){
    if(start!==null&&last-start>=1)still.push([round(start),round(last)]);
    start=null;
  }
  for(const [time,raw,diff,area] of q.samples) {
    const dt=Math.min(.32,Math.max(0,time-last));
    const jump=diff>33&&area>52;
    const calm=diff<6.5&&area<6;
    if(calm){start??=last;low+=dt}else flush();
    if(jump)jumps.push(round(time));
    const sec=Math.max(0,Math.floor(time-.001));
    const bar=bars[sec]??={peak:0,cut:false};
    bar.peak=round(Math.max(bar.peak,area));bar.cut||=jump;
    total+=dt;last=time;
  }
  flush();
  const lowPct=round(100*low/Math.max(total,.01));
  if(lowPct>=65)flags.push('大部分时间局部变化小，有静帧推拉风险');
  if(still.length)flags.push('低变化区间 '+still.map(t=>t.join('–')+' 秒').join('、'));
  if(jumps.length)flags.push('检查突变或切点：'+jumps.join('、')+' 秒');
  if(Math.abs(q.seconds-seconds)>.32)flags.push('实际时长偏离计划');
  if(total<q.seconds*.82)flags.push('采样覆盖不足');
  if(q.startError>25)flags.push('首帧与选图差异较大');
  if(q.endError>25)flags.push('尾帧与选图差异较大');
  const faces=q.detections.filter(t=>Number.isInteger(t.faces));
  if(people&&faces.some(t=>t.faces!==people))flags.push('可见人脸数与计划有差异，请区分遮挡、特写和多余人物');
  if(!faces.length)manual.push('本机视觉计数不可用');
  return {seconds:q.seconds,fps:q.fps,width:q.width,height:q.height,hasAudio:q.audio,
    status:flags.length?'check':'review',samples:q.samples.length,lowPct,bars,still,jumps,flags,manual,
    startError:q.startError,endError:q.endError,detections:q.detections};
}
async function inspect(file,first,last,plan){
  const missing={status:'unavailable',flags:['本机未完成解码分析，请检查播放'],manual:['人工核对动作、身份与道具']};
  if(process.platform!=='darwin'||!process.resourcesPath)return missing;
  const bin=path.resolve(process.resourcesPath,'..','Helpers','VicVicMotionProbe');
  if(!fs.existsSync(bin))return missing;
  return new Promise(resolve=>{
    execFile(bin,[file,first,...last?[last]:[]],{timeout:90000,maxBuffer:300000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}},(err,stdout)=>{
      if(err)return resolve(missing);
      try{resolve(review(JSON.parse(stdout),plan.seconds,plan.people.length))}catch{resolve(missing)}
    });
  });
}
module.exports={inspect,review};
