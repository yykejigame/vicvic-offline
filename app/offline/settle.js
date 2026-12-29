'use strict';
const {check}=require('./motion-plan'),Cuts=require('./cut-inspector'),Sync=require('./av-sync');
const version='settle-19';
const ms=n=>Math.round(n/10)*10;

// Solve backwards from wrap. The prop changes owner once, then the giver's
// wrist brakes at their own table edge before the mouth must be visible.
function schedule(lock,line,seconds,take){
  const duration=take?.duration??Math.max(1150,Array.from(line.replace(/[，。！？…、\s]/g,'')).length*245);
  const total=seconds*1000,quiet=Math.max(850,ms(total*.105));
  const start=Math.min(ms(total*.59),total-quiet-duration);
  const on=start+(take?.on??0),off=start+(take?.off??duration);
  const settle=start-420,brake=settle-650,release=brake-430,grip=release-320;
  check([duration,start,on,off].every(Number.isInteger)&&start>=3300&&on>=start&&off>on&&off<=start+duration&&total-off>=quiet,
    '对白与收手、话毕留白冲突，请延长母镜或缩短台词');
  const marks=[0,ms(grip*.55),grip-420,grip,release,settle];
  return {start,duration,on,off,brake,settle,release,quiet:total-off,visible:[on-300,off+250],
    measured:!!take,stages:lock.stages.map((s,i)=>({at:marks[i],holder:s.holder,phase:s.phase}))};
}
function instruction(d,t){
  const s=d.cast[d.sender].name,r=d.cast[d.receiver].name;
  return [t.stages[2].at+'ms 两手接触，'+t.stages[3].at+'ms '+r+'握稳唯一的'+d.prop+'，'+t.release+'ms '+s+'才松手。',
    s+'沿原路低位收手，'+t.brake+'ms 起逐渐减速，'+t.settle+'ms 腕落自己一侧桌沿，手指放松，手不抬向脸。另一手不参与。',
    r+'持续独持物件在锁骨以下，位置和重量稳定。'+t.visible.join('–')+'ms 嘴部朝镜头无遮挡，只有发音时开口。',
    '话毕留 '+t.quiet+'ms 呼吸、眨眼、微调重心，不重复动作、不定格、不追赶尾图。'].join('\n');
}
const round=n=>Math.round(n*100)/100;
function tail(ds,fps){
  const n=ds.length,at=sec=>Math.max(1,n-Math.round(sec*fps)),issues=[],events=[];
  const window=ds.slice(at(.55));
  const lanes=[0,1].map(side=>{
    const value=d=>d.lanes[side];
    const ref=Math.max(1,Cuts.median(ds.slice(at(1.55),at(.55)).map(value)));
    const last=window.map(value);
    for(const [i,v] of last.entries()){
      if(v>=14&&v>4*ref)events.push({side,frame:at(.55)+i,change:v,ratio:round(v/ref)});
    }
    const stop=Cuts.median(ds.slice(at(.22)).map(value));
    if(stop>Math.max(10,ref*1.8))issues.push((side?'右':'左')+'侧片尾仍在加速');
    return {side,before:round(ref),last:round(stop),peak:Math.max(...last)};
  });
  let quiet=0;
  for(let i=n-1;i>0&&i>=at(1.5);i--){
    if(ds[i].mad>4||Math.max(...ds[i].lanes)>11)break;
    quiet++;
  }
  if(events.length)issues.push('片尾局部跳变：帧 '+[...new Set(events.map(t=>t.frame))].join('、'));
  if(quiet<fps*.3)issues.push('收势不足 300 ms');
  if(window.every(d=>d.mad<.08))issues.push('片尾疑似重复静帧');
  return {lanes,events,quietMs:Math.round(quiet*1000/fps),issues};
}
function decision(sync,seconds){
  const issues=[];
  if(!sync)return issues;
  if(sync.confidence!=='high'||sync.state!=='aligned')issues.push(
    ({silent:'对白窗口无声','no-track':'无音轨','wrong-speaker':'疑似错人',early:'嘴部提前',late:'嘴部滞后'})[sync.state]||'口型同步证据不足');
  if(seconds*1000-sync.activeEnd<400)issues.push('话毕留白不足');
  return issues.concat(sync.reasons);
}
function handEvidence(rows,frames,fps){
  // Anonymous fingertip distances cannot establish actual object ownership.
  const pair=rows.filter(x=>x.hands>=2&&Number.isFinite(x.gap));
  const near=pair.filter(x=>x.gap<6);
  const last=rows.filter(x=>frames-x.frame<=fps*.5);
  const raised=last.filter(x=>x.nearFace>0).map(x=>x.frame);
  const separated=last.filter(x=>x.gap>=8);
  const issues=[];
  if(!near.length||separated.length<2)issues.push('手部接触或分离证据不足，须核对道具归属');
  if(raised.length>=2)issues.push('尾段指尖接近面部，请复查收手落点');
  return {pairs:pair.length,contactSamples:near.length,separatedSamples:separated.length,raised,issues};
}
async function inspect(file,plan,from=0){
  const meta=await Cuts.metadata(file),ds=await Cuts.deltas(file,meta,true);
  const end=tail(ds,meta.fps),spikes=require('./cast-guard').boundarySpikes(ds,meta.fps);
  const issues=end.issues.slice();
  if(spikes.length)issues.push('首尾突变：帧 '+spikes.map(x=>x.frame).join('、'));
  if(Math.abs(meta.duration-plan.seconds)>.06||Math.abs(ds.length-meta.fps*plan.seconds)>.5)issues.push('画面长度或帧数不完整');
  let hands=null;
  if(plan.handoff){
    hands=handEvidence(await Cuts.hands(file,null,true),ds.length,meta.fps);
    issues.push(...hands.issues);
  }
  let sync=null;
  if(plan.speech){
    if(!meta.audio)sync={state:'no-track',confidence:'low',reasons:[]};
    else{
      const {probe,data}=await Sync.measurements(file,0,Math.min(plan.seconds,meta.duration));
      // On a derived close-up, measure only the visible single-speaker range.
      if(from)probe.samples=probe.samples.filter(x=>x.ms>=from);
      sync=Sync.analyze(probe,plan.speech,data);
    }
    issues.push(...decision(sync,plan.seconds));
  }
  return {version,end,hands,spikes,sync,issues};
}
module.exports={version,handEvidence,schedule,instruction,tail,inspect,decision};
