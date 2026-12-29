'use strict';
// All measurements are ephemeral. Offset is mouth time minus sound time:
// a positive result means delay audio, never move the video in the same direction.
const {check}=require('./motion-plan');
const Lip=require('./dialogue-review');
const run=require('node:util').promisify(require('node:child_process').execFile);
const path=require('node:path');
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const mean=a=>a.reduce((s,v)=>s+v,0)/Math.max(1,a.length);
const rnd=x=>Math.round(x*1000)/1000;
function quantile(series,p){
  const a=series.slice().sort((x,y)=>x-y);
  return a[Math.min(a.length-1,Math.floor(p*a.length))]??0;
}
function corr(a,b){
  if(a.length<8)return 0;
  const x=mean(a),y=mean(b);
  let cross=0,s=0,t=0;
  for(let i=0;i<a.length;i++){
    const f=a[i]-x,g=b[i]-y;
    cross+=f*g;s+=f*f;t+=g*g;
  }
  return s*t>1e-10?cross/Math.sqrt(s*t):0;
}
async function measurements(file,at,seconds,tool=null){
  check(Number.isFinite(at)&&at>=0&&Number.isFinite(seconds)&&seconds>=1&&seconds<=32,'镜头时段错误');
  const binary=tool||path.resolve(process.resourcesPath,'..','Helpers','VicVicDialogueProbe');
  const opts={timeout:160000,maxBuffer:4500000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}};
  const {stdout}=await run(binary,[file,String(at),String(seconds)],opts);
  const probe=JSON.parse(stdout);
  check(probe.samples?.length,'无法测量此镜头');
  if(!probe.audio)return {probe,data:null};
  const sound=await run(Lip.ffmpeg(),['-v','error','-nostdin','-threads','1','-ss',String(at),'-i',file,
    '-t',String(seconds),'-vn','-map','0:a:0','-af','aresample=24000:first_pts=0,highpass=f=180,lowpass=f=3900',
    '-ac','1','-ar','24000','-f','s16le','pipe:1'],{...opts,encoding:'buffer'});
  return {probe,data:Float32Array.from({length:Math.floor(sound.stdout.length/2)},(_,i)=>sound.stdout.readInt16LE(i*2)/32768)};
}
function envelope(data){
  const powers=[];
  for(let j=0;j+239<data.length;j+=240){
    let n=0;
    for(let i=j;i<j+240;i++)n+=data[i]*data[i];
    powers.push(n/240);
  }
  return powers.map((x,i)=>10*Math.log10(1e-10+mean(powers.slice(Math.max(0,i-3),i+4))));
}
function activity(db){
  const peak=quantile(db,.94);
  const noise=quantile(db,.14);
  const threshold=Math.max(-44,Math.min(peak-7,Math.max(peak-21,noise+9)));
  const groups=[];
  if(peak<-47)return {groups,peak,noise,threshold};
  for(let i=0;i<db.length;i++){
    if(db[i]<threshold)continue;
    const t=i*10,last=groups.at(-1);
    if(last&&t-last.end<170){last.end=t+10;last.count++}
    else groups.push({start:t,end:t+10,count:1});
  }
  return {groups:groups.filter(x=>x.count>=10),peak,noise,threshold};
}
function findTrack(probe,cast,slug){
  const i=cast.findIndex(c=>c.slug===slug);
  if(i<0)return [];
  // Do not silently reassign the listener's mouth when a face leaves the frame.
  const rows=probe.samples.map(r=>({ms:r.ms,faces:Lip.ordered(r,cast)}));
  return rows.filter(r=>r.faces[i]&&Number.isFinite(r.faces[i].gap))
    .map(r=>({t:r.ms,m:r.faces[i].gap,others:r.faces.filter((_,k)=>k!==i).map(a=>a.gap)}));
}
function sweep(rows,voice,limit=350){
  const y=rows.map(r=>r.m),vals=[];
  for(let lag=-limit;lag<=limit;lag+=10){
    const r=corr(y,rows.map(t=>voice(t.t-lag)));
    vals.push({r,lag});
  }
  const best=vals.reduce((a,b)=>b.r>a.r+1e-6||Math.abs(b.r-a.r)<1e-6&&Math.abs(b.lag)<Math.abs(a.lag)?b:a);
  return {...best,zero:vals.find(v=>v.lag===0).r,margin:best.r-Math.max(...vals.filter(v=>Math.abs(v.lag-best.lag)>90).map(v=>v.r))};
}
function analyze(probe,score,data){
  const unresolved=(reason,state='unknown')=>({state,confidence:'low',recommendedMs:0,offset:null,eligible:false,reasons:[reason],coverage:0,activity:[]});
  if(!probe?.audio||!data?.length)return unresolved('音轨未检出','no-track');
  if(!score?.lines?.length||score.lines.length!==1)return unresolved('多句或无对白，仅支持逐句复核');
  const l=score.lines[0],db=envelope(data),a=activity(db),dur=db.length*10;
  if(a.groups.length===0)return unresolved('人声频段没有稳定活动','silent');
  const nearby=a.groups.filter(g=>g.end>l.on-420&&g.start<l.off+500);
  const begin=Math.max(360,Math.min(l.on,...nearby.map(g=>g.start))-150);
  const finish=Math.min(dur-360,Math.max(l.off,...nearby.map(g=>g.end))+150);
  const rows=findTrack(probe,score.cast,l.slug).filter(r=>r.t>=begin&&r.t<finish);
  const expected=probe.samples.filter(r=>r.ms>=begin&&r.ms<finish).length;
  const coverage=rnd(rows.length/Math.max(expected,1));
  const voice=ms=>{
    const y=db[clamp(Math.round(ms/10),0,db.length-1)];
    return clamp((y-a.threshold+5)/Math.max(9,a.peak-a.threshold+5),0,1.1);
  };
  const gaps=rows.map(r=>r.m);
  const span=rnd(quantile(gaps,.92)-quantile(gaps,.08));
  const best=sweep(rows,voice);
  const mid=(begin+finish)/2;
  const halves=[rows.filter(x=>x.t<mid),rows.filter(x=>x.t>=mid)].map(samples=>sweep(samples,voice));
  const rival=rows[0]?.others.map((_,i)=>sweep(rows.map(r=>({...r,m:r.others[i]})),voice).r)||[];
  const rivalScore=Math.max(0,...rival);
  const wrong=coverage>=.78&&rows.length>=26&&rivalScore>.55&&rivalScore>best.r+.15;
  const reasons=[];
  if(wrong)reasons.push('疑似错人：倾听者与声能更吻合');
  const times=[begin,...rows.map(r=>r.t),finish];
  if(times.some((t,i)=>i&&t-times[i-1]>160))reasons.push('嘴部跟踪有长缺口');
  if(nearby.some(g=>g.end>l.off+300||g.start<l.on-300))reasons.push('实测声能超出计划窗口');
  if(!nearby.length)reasons.push('计划时段附近无明显声能');
  if(coverage<.78||rows.length<26||span<.024)reasons.push('遮挡、人数或开合幅度不足');
  if(rival.some(r=>r>.38&&r>best.r-.08))reasons.push('说话人与倾听者难以区分');
  if(Math.abs(best.lag)>=330)reasons.push('接近搜索边界');
  if(best.r<.53||best.margin<.045)reasons.push('相关峰不显著或有多个可能时差');
  if(halves.some(h=>h.r<.3||Math.abs(h.lag-best.lag)>80))reasons.push('前后半句的估计不稳定');
  if(a.peak-a.noise<9)reasons.push('人声频段动态不足');
  if(a.groups.length!==nearby.length)reasons.push('另有独立声能段，须核对分轨');
  const offset=reasons.length?null:best.lag;
  const safeHead=a.groups[0].start,safeTail=dur-a.groups.at(-1).end;
  const room=best.lag>0?safeTail:safeHead;
  if(offset!=null&&Math.abs(offset)>200)reasons.push('偏差过大，请核对说话人或重拍');
  if(offset!=null&&Math.abs(offset)>=60&&room<Math.abs(offset)+55)reasons.push('移轨可能截掉有效声音');
  const confidence=offset==null?'low':best.r>=.65&&best.margin>=.08&&coverage>=.88&&
    halves.every(h=>h.r>=.48&&Math.abs(h.lag-best.lag)<=50)&&rivalScore<best.r-.15?'high':'medium';
  const state=!nearby.length?'silent':wrong?'wrong-speaker':offset==null?'unknown':Math.abs(offset)<60?'aligned':offset<0?'early':'late';
  const eligible=confidence==='high'&&reasons.length===0&&Math.abs(offset)>=60&&best.r-best.zero>=.095;
  return {state,confidence,rivalScore:rnd(rivalScore),offset,eligible,recommendedMs:eligible?offset:0,coverage,span,reasons,tracked:rows.length,score:rnd(best.r),
    improvement:rnd(best.r-best.zero),margin:rnd(best.margin),support:halves.map(h=>[h.lag,rnd(h.r)]),
    activity:a.groups.map(x=>[x.start,x.end]),activeStart:safeHead,activeEnd:dur-safeTail,
    peakDb:Math.round(a.peak),unplanned:a.groups.some(g=>g.end<l.on-300||g.start>l.off+300)};
}
module.exports={analyze,measurements,envelope,activity,sweep};
