'use strict';
// A three-take rehearsal is not automatically a three-shot edit. The timeline is
// 30 fps, ranges are [in,out). Measured hand spacing is a hint, not possession.
const {check,sha}=require('./motion-plan');
const Cut=require('./cut-inspector'),Conform=require('./local-conform');
const fps=30,round=n=>Math.round(n*100)/100;
const revision='seams-17.3';
function profile(r){
  check(r.plan?.rows?.length===3&&r.videos?.length===3&&r.frames?.length===3,'需要完整的三镜素材');
  let n=0;
  const ranges=r.plan.rows.map((row,i)=>{
    const len=row.seconds*fps;
    check(Number.isInteger(len)&&len>=fps*2&&len<=fps*10,'不支持的镜头长度');
    const start=n;n+=len;
    check(!row.speech||i===2,'仅回应镜可有对白');
    return [start,n];
  });
  const cue=r.plan.rows[2].speech?.lines?.[0];
  check(cue&&cue.startMs>=0&&cue.durationMs>0&&cue.startMs+cue.durationMs<=r.plan.rows[2].seconds*1000,'缺少可核对的台词时码');
  const origin=ranges[2][0];
  return {ranges,marks:[ranges[1][0],origin],n,
    on:origin+Math.floor(cue.startMs*fps/1000),off:origin+Math.ceil((cue.startMs+cue.durationMs)*fps/1000)};
}
function stamp(p,r){
  return sha([revision,p.id,r.ep,r.id,r.plan,r.reel.outputHash,r.videos.map(v=>v.outputHash),r.frames.map(x=>x.outputHash)]);
}
function fragments(range,cuts){
  const [a,z]=range,k=[a,...cuts.filter(n=>n>a&&n<z),z];
  return k.slice(1).map((end,i)=>[k[i],end]).filter(([lo,hi])=>hi-lo>=15);
}
const here=(rows,a,b)=>rows.filter(v=>v.frame>=a&&v.frame<b);
const known=t=>Number.isFinite(t.gap)&&t.hands>=2;
function gapPoint(list){
  const a=list.filter(known);
  if(a.length<3)return null;
  const smooth=a.map((v,i)=>({frame:v.frame,gap:Cut.median(a.slice(Math.max(0,i-1),i+2).map(x=>x.gap))}));
  return smooth.sort((u,v)=>u.gap-v.gap||u.frame-v.frame)[0];
}
// An audio prelap is allowed only over the preceding silent insert, with
// measured speech starting *after* the picture cut. Do not lower the gating
// threshold to accommodate a model cut through actual speech.
function voiceRange(p,levels){
  const peak=Math.max(...levels);
  if(!Number.isFinite(peak)||peak< -42)return null;
  const gate=Math.max(-35,peak-24);
  const voiced=levels.map(db=>db>=gate);
  const runs=[];
  for(let n=0;n<levels.length;n++)if(voiced[n]&&(voiced[n-1]||voiced[n+1]))runs.push(n);
  if(runs.length<5)return null;
  return {first:p.ranges[2][0]+runs[0],end:p.ranges[2][0]+runs.at(-1)+1};
}
function safeTalk(p,a,b){
  if(b<p.off||p.active&&b<p.active.end+1&&b<p.n)return false;
  if(a<=p.on)return !p.active||a<=p.active.first||a===p.ranges[2][0];
  return !!p.active&&a<=p.on+5&&a+2<=p.active.first;
}
function propose(p,scan,rows){
  const [wide,insert,reply]=p.ranges.map(r=>fragments(r,scan.extra));
  const fail=why=>({safe:false,why,edits:[]});
  if(!wide.length||!insert.length||!reply.length)return fail('镜内碎切过密，没有足够长的连续动作');
  const w=wide.find(s=>s[0]===0);
  if(!w||w[1]<fps*1.5)return fail('建立镜过早切断，需重拍');
  // Some generated masters start in a joint grip, separate and repeat the action.
  // Look for sustained separation after a close cluster in the first half-second.
  // These are pixel-distance hints, never a claim to recognize the prop.
  const opening=here(rows,0,Math.ceil(.5*fps)).filter(known);
  const firstHalf=here(rows,Math.ceil(.5*fps),Math.floor(w[1]*.48));
  const away=firstHalf.find((r,i)=>firstHalf.slice(i,i+3).length===3&&
    firstHalf.slice(i,i+3).every(t=>known(t)&&t.gap>=9&&t.frame-r.frame<=8));
  const early=!!(opening.length>=3&&Cut.median(opening.map(t=>t.gap))<4.8&&away);
  const begin=early?away.frame+2:0;
  const near=gapPoint(here(rows,w[0]+Math.floor((w[1]-w[0])*.7),w[1]));
  const last=here(rows,w[1]-7,w[1]).filter(known).at(-1);
  const premature=near&&last&&last.gap>near.gap*1.35&&last.gap-near.gap>1;
  const end=premature?Math.max(30,near.frame-1):w[1];
  const candidates=insert.map(([a,b])=>{
    const points=here(rows,a,b),min=gapPoint(points);
    const after=min&&points.filter(x=>known(x)&&x.frame>min.frame);
    const release=!!(after?.length>=2&&after.some(x=>x.gap>min.gap+3));
    // If another hand enters before the grasp, the nearest fingertip can
    // switch discontinuously. Prefer the last smooth approach, not the jump.
    const before=points.filter(row=>known(row)&&min&&row.frame<min.frame);
    const sudden=before.filter((row,i)=>i&&before[i-1].gap-row.gap>8&&row.frame-before[i-1].frame<=6).at(-1);
    const settle=sudden?Math.min(sudden.frame+12,min.frame-2):a;
    const begin=min&&release?Math.max(a,Math.min(b-24,Math.max(settle,min.frame-16))):a;
    return {a:Math.max(a,begin),b,release,unstable:!!sudden,rank:(release?1000:0)+b-a};
  }).sort((a,b)=>b.rank-a.rank);
  const mid=candidates[0];
  const talk=reply.find(([a,b])=>safeTalk(p,a,b));
  if(!talk)return fail('额外切点穿过对白，不能靠截去台词消除，请只重拍回应镜');
  const edits=[{in:begin,out:end},{in:mid.a,out:mid.b},{in:talk[0],out:talk[1]}];
  if(edits.some(e=>e.out-e.in<15))return fail('动作窗口过短，需重新选点');
  return {safe:true,edits,why:(early?'先略去疑似提前合手的开头。':'')+'建立镜保留至'+(premature?'双手靠近、撤手之前':'首次计划接点')+'；手部镜只保留一段连续动作；回应镜保留完整计划台词。',
    near:near?.frame??null,early,unstable:mid.unstable,premature:!!premature,release:mid.release};
}
function measure(p,scan,rows){
  const proposal=propose(p,scan,rows);
  const notes=[],redo=new Set();
  const warn=(i,reason,urgent=false)=>{notes.push({shot:i,reason});if(urgent)redo.add(i)};
  const hints=p.ranges.map(([a,b],i)=>{
    const region=here(rows,a,b);
    const faces=region.map(v=>v.faces).filter(Number.isInteger),target=[2,0,1][i];
    const fraction=faces.length?round(faces.filter(x=>x===target).length/faces.length):null;
    if(fraction==null)warn(i+1,'无法验证人物数量');
    else if(fraction<.7)warn(i+1,'出镜人数偏离设定，核对换人、遮挡或构图漂移',true);
    const inShot=scan.extra.filter(t=>t>a&&t<b);
    if(inShot.length)warn(i+1,'疑似出现 '+inShot.length+' 个未计划切点',true);
    const summary=group=>({hands:group.hands??null,faces:group.faces??null,gap:group.gap??null});
    return {number:i+1,target,fraction,first:region.length?summary(region[0]):null,last:region.length?summary(region.at(-1)):null};
  });
  if(proposal.early)warn(1,'开头双手已靠近又分开，可能重复交接；请先看建议入点',true);
  if(proposal.premature)warn(1,'递方可能在建立镜中已松手，核对是否在下一镜重新接触',true);
  if(proposal.unstable)warn(2,'抓稳前手部间距骤变，请核对另一只手是否抢入画面',true);
  if(!proposal.release)warn(2,'未测到足够稳定的指间距变化，请检查物件归属');
  for(const frame of scan.extra){
    const a=here(rows,frame-10,frame).filter(known).at(-1),b=here(rows,frame+1,frame+10).find(known);
    if(a&&b&&b.gap<a.gap*.75&&a.gap-b.gap>3)warn(scan.marks.filter(n=>n<frame).length+1,'突变后双手重新靠近，可能重演交接');
  }
  for(const [i,t] of p.marks.entries()){
    const a=here(rows,t-11,t).at(-1),b=here(rows,t+1,t+10)[0];
    if(a&&b&&a.hands===1&&b.hands>=2&&b.gap<10)warn(i+2,'单手到双手，核对是否突然换握');
  }
  if(scan.missing.length)warn(0,'计划切点未清楚检出，需逐帧确认');
  if(scan.flashes.length)warn(0,'有闪帧风险');
  if(!proposal.safe)warn(3,proposal.why,true);
  return {proposal,hints,notes,redo:[...redo].sort((a,b)=>a-b)};
}
function edit(p,audit,edits){
  check(Array.isArray(edits)&&edits.length===3,'必须逐镜提交三个连续区间');
  const events=[];let cursor=0;
  for(const [i,r] of edits.entries()){
    const [a,b]=p.ranges[i];
    check(Number.isSafeInteger(r.in)&&Number.isSafeInteger(r.out)&&r.in>=a&&r.out<=b&&r.out-r.in>=15,'剪点超出本镜或持续不足半秒');
    check(!audit.scan.extra.some(n=>n>r.in&&n<r.out),'选段仍包含镜内切点，请调整剪点或只重拍本镜');
    if(i===2)check(safeTalk(p,r.in,r.out),'不能剪掉对白或明显声能');
    const zoom=r.zoom??1;
    check(typeof zoom==='number'&&zoom>=1&&zoom<=1.35&&(zoom===1||i===2),'只有回应镜允许 1–1.35 倍固定取景');
    events.push({at:cursor,frames:r.out-r.in,from:r.in,number:i+1,in:r.in-a,shiftMs:0,
      parts:[{from:r.in,to:r.out,zoom,cx:.5,cy:zoom===1 ? .5 : .3,number:i+1}]});
    cursor+=r.out-r.in;
  }
  const t=events[2],pre=Math.max(0,Math.min(9-(p.on-t.from),t.from-p.ranges[2][0],events[1].frames-1));
  check(t.from-pre<=p.on&&(!p.active||t.from-pre<=p.active.first),'声音预叠不足，不能剪掉开口');
  return {frames:cursor,events,seconds:cursor/fps,exact:true,audioOrigin:audit.scan.offset,
    prelap:pre,digest:sha([revision,audit.stamp,events,pre])};
}
function review(row,proof){
  check(proof&&proof.digest===row.digest,'候选已变化');
  check(row.perfectCount&&row.scan.extra.length===0,'成片镜头计数不符合计划');
  const [a,b,c,d]=proof.contacts||[];
  check([a,b,c,d].every(Number.isInteger)&&a>=0&&a<=2&&b>=1&&b<=2&&c===4&&d===4&&a<=b&&b-a<=1,'接点状态不连续：可能已松手又重新接触');
  check(['hand','prop','axis','identity','speech'].every(k=>proof[k]===true),'请逐项核对用手、物件、方向、人物和对白');
  return {digest:row.digest,contacts:[a,b,c,d],version:revision,at:Date.now()};
}
async function inspect(file,r,p,binary){
  const plan=profile(r),scan=await Cut.scan(file,plan.marks);
  check(scan.fps===30&&scan.frames===plan.n&&scan.audio&&scan.width===720&&scan.height===1280,'请先生成完整的 30fps 竖屏三镜试映');
  const start=plan.ranges[2][0],anchor=start/fps+scan.offset;
  const voice=await require('node:util').promisify(require('node:child_process').execFile)(
    require('./dialogue-review').ffmpeg(),['-v','error','-nostdin','-i',file,'-ss',String(anchor),'-vn','-map','0:a:0',
    '-t',String((plan.n-start)/fps),'-af','highpass=f=170,lowpass=f=4500','-ac','1','-ar','24000','-f','s16le','pipe:1'],
    {encoding:'buffer',timeout:45000,maxBuffer:1400000});
  const levels=[];
  for(let j=0;j+1600<=voice.stdout.length;j+=1600){
    let e=0;
    for(let k=0;k<1600;k+=2)e+=(voice.stdout.readInt16LE(j+k)/32768)**2;
    levels.push(10*Math.log10(1e-10+e/800));
  }
  plan.active=voiceRange(plan,levels);
  const hands=await Cut.hands(file,binary);
  const summary=measure(plan,scan,hands);
  return {stamp:stamp(p,r),plan,scan,...summary,measured:hands.length,at:Date.now()};
}
async function exportEdit(file,r,plan,audit,edits){
  const data=edit(plan,audit,edits);
  const out=await Conform.render(file,{src:{seconds:plan.n/fps},jobs:[]},data,()=>{});
  return {bytes:out.bytes,events:data.events,prelap:data.prelap,frames:data.frames,seconds:data.seconds,digest:data.digest};
}
module.exports={voiceRange,safeTalk,profile,stamp,fragments,propose,measure,edit,review,inspect,exportEdit,revision};
