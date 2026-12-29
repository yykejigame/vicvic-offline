'use strict';
const path=require('node:path'),fs=require('node:fs');
const run=require('node:util').promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),Cuts=require('./cut-inspector');
const Settle=require('./settle');
const version='take-integrity-19.0';
const tool=()=>process.resourcesPath&&path.resolve(process.resourcesPath,'..','Helpers','VicVicCastProbe');
const round=n=>Math.round(n*1000)/1000;
function fallback(reason){return {version,status:'unknown',stop:true,reasons:[reason],events:[],samples:0,coverage:0}}
function score(input,expected,opts={}){
  const {reference,samples}=input;
  if(!Array.isArray(reference)||!Array.isArray(samples)||!samples.length)return fallback('未取得可比画面');
  const order=opts.order??Array.from({length:expected},(_,i)=>i);
  if(![1,2,3].includes(expected)||reference.length!==(opts.referenceCount??expected)||order.length!==expected||
     new Set(order).size!==expected||order.some(i=>!Number.isInteger(i)||!reference[i]))return fallback('锚点人物数量或位置不可用');
  if(opts.still&&opts.speaker!=null&&(samples[0].visible?.length!==expected||!samples[0].visible[opts.speaker]))
    return fallback('首图说话人口部不可稳定识别，请换参考时点');
  if(!opts.still&&samples.length<3)return fallback('采样不足');
  const events=[],runs=new Map(),reasons=new Set();
  const min=opts.still?1:2;
  function mark(k,slot,ms,active,reason,hard=true){
    const id=k+':'+slot;
    if(!active){runs.delete(id);return}
    let r=runs.get(id);
    if(!r||ms-r.to>490){r={k,slot,from:ms,to:ms,count:0,reason,hard};runs.set(id,r)}
    if(ms===r.to&&r.count)return;
    r.count++;r.to=ms;
    if(r.count===min){events.push(r);reasons.add(reason)}
  }
  let comparable=0,positioned=0,weak=0,peak=0;
  const lanes=order.map(()=>[]),ranges=order.map(()=>[]);
  for(const s of samples){
    const good=s.boxes?.length===expected;
    mark('count',-1,s.ms,!good,'出镜人数持续偏离或遮挡');
    if(!good){for(const id of runs.keys())if(!id.startsWith('count:'))runs.delete(id);continue}
    positioned++;
    let reliable=true;
    order.forEach((slot,i)=>{
      const [x,y,w,h]=s.boxes[i],d=s.distances?.[i]?.[slot];
      const ref=reference[slot],name=['单人','左','中','右'][expected===1?0:i===0?1:i===expected-1?3:2];
      if(!d||!Number.isFinite(d[1])||!Number.isFinite(d[0])||d[0]<0||!Number.isFinite(x+y+w+h)||h<.035){reliable=false;return}
      const [head,coat]=d;
      peak=Math.max(head,peak);
      lanes[i].push(head);ranges[i].push([x,y,w,h]);
      const rival=s.distances[i].some((m,j)=>j!==slot&&m[0]>=0&&m[0]+.14<head);
      const wardrobe=coat>.34;
      const jumped=head>.90||rival&&head>.76||head>.74&&wardrobe;
      mark('look',slot,s.ms,jumped,name+'位角色外观与参考持续不符');
      mark('wardrobe',slot,s.ms,wardrobe,name+'位衣装颜色变化明显');
      if(opts.locked){
        const dx=Math.abs(x-ref[0]),dy=Math.abs(y-ref[1]),ratio=h/Math.max(.001,ref[3]);
        mark('position',slot,s.ms,dx>(opts.still ? .075 : .145)||dy>(opts.still ? .085 : .15),name+'位离开锁定区域');
        mark('scale',slot,s.ms,ratio>(opts.still?1.34:1.65)||ratio<(opts.still ? .73 : .6),name+'位景别发生明显变化');
      }
      if(head>.8||coat<0)weak++;
    });
    if(reliable)comparable++;
  }
  const coverage=round(comparable/samples.length);
  const blocked=events.some(e=>e.hard);
  if(coverage<.80)reasons.add('可比画面不足八成，须补参考或重拍');
  if(weak>comparable*expected*.35)reasons.add('外观差异偏大，需人工复看');
  const status=blocked?'reject':coverage<.80?'unknown':reasons.size?'review':'screened';
  return {version,status,stop:blocked||coverage<.80,reasons:[...reasons],events:events.map(({k,slot,from,to,count,reason})=>({k,slot,from,to,count,reason})),
    samples:samples.length,positioned,coverage,peak:round(peak),
    actors:lanes.map((d,i)=>({slot:order[i],median:round(Cuts.median(d)),max:round(Math.max(0,...d)),
      limits:ranges[i].length?[Math.min(...ranges[i].map(a=>a[0]-a[2]/2)),Math.min(...ranges[i].map(a=>a[1]-a[3]/2)),
        Math.max(...ranges[i].map(a=>a[0]+a[2]/2)),Math.max(...ranges[i].map(a=>a[1]+a[3]/2))].map(round):null,
      center:[0,1,2,3].map(n=>round(Cuts.median(ranges[i].map(v=>v[n]))))}))};
}
async function observe(anchor,file,kind='clip',binary=tool()){
  check(binary&&fs.existsSync(binary),'未安装本机角色连续性探针');
  const {stdout}=await run(binary,[kind,anchor,file],{timeout:150000,maxBuffer:2000000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME||''}});
  return JSON.parse(stdout);
}
async function compare(anchor,file,expected,options={}){
  try{return score(await observe(anchor,file,options.still?'still':'clip',options.binary),expected,options)}
  catch{return fallback('本机校验未完成，不能判断角色稳定性')}
}
async function inspect(file,ref,people,options={}){
  const scan=await Cuts.scan(file,[]);
  const look=people?await compare(ref,file,people,options):null;
  const issues=[...new Set([...(scan.edges.length?['原镜含未计划的镜内切点']:[]),...(scan.flashes.length?['可能有闪帧，请复核']:[]),...(look?.reasons||[])])];
  return {version,look,scan,issues,stop:!!scan.edges.length||!!look?.stop,token:sha([version,scan,look])};
}
// Inspect a mixed sequence by *planned* visibility, not a global face count.
// Detailed inserts may show no actor, but a receiver close-up must still match
// its slot in the establishing plate. Never derive a new anchor from a suspect cut.
async function sequence(anchor,file,counts,opts={}){
  const raw=await observe(anchor,file,'clip',opts.binary);
  const starts=counts.map(x=>x.startMs);
  const meta=await Cuts.metadata(file);
  const scan=await Cuts.scan(file,starts.slice(1).map(ms=>Math.round(ms*meta.fps/1000)));
  const spans=counts.map((row,i)=>{
    const samples=raw.samples.filter(r=>r.ms>=row.startMs&&r.ms<(starts[i+1]??Infinity));
    if(!row.slots.length)return {status:'insert',samples:samples.length};
    return score({reference:raw.reference,samples},row.slots.length,{referenceCount:opts.referenceCount||2,order:row.slots});
  });
  return {version,spans,scan,stop:!!scan.extra.length||!!scan.missing.length||spans.some(t=>t.stop)};
}
// A hard scene cut and a late forced anchor are different problems.
// Track brief motion spikes at both ends even below the full-frame cut threshold.
function boundarySpikes(ds,fps){
  const first=Math.max(4,Math.round(fps*.20)),last=ds.length-first;
  const hits=[];
  for(let i=1;i<ds.length;i++){
    if(i>first&&i<last)continue;
    const local=(i<=first?ds.slice(first+1,first+1+fps):ds.slice(Math.max(1,last-fps),last)).map(x=>x.mad);
    const d=ds[i];
    if(d.mad>=5&&d.mad>=Math.max(1,Cuts.median(local))*4&&d.area>=.055)
      hits.push({frame:i,ms:Math.round(i*1000/fps),area:round(d.area),mad:round(d.mad)});
  }
  return hits;
}
async function endpoints(file){
  const meta=await Cuts.metadata(file);
  return boundarySpikes(await Cuts.deltas(file,meta),meta.fps);
}
const binding=j=>sha([version,j.episode,j.plan.projectId,j.plan.refs,j.plan.people,j.plan.speech,j.plan.seconds,j.outputHash]);
function accepts(j){
  const g=j.integrity;
  return Boolean(g&&g.version===version&&g.source===binding(j)&&g.token===sha([version,g.scan,g.look,g.analysis])&&
    g.analysis?.version===Settle.version&&!g.analysis.issues.length&&!g.scan.flashes?.length&&
    !g.stop&&g.scan?.frames>0&&g.scan.edges.length===0&&(!j.plan.people?.length||g.look&&!g.look.stop&&g.look.status==='screened'));
}
async function verify(file,anchor,j){
  const g=await inspect(file,anchor,j.plan.people?.length||0);
  const analysis=await Settle.inspect(file,j.plan);
  return {...g,analysis,source:binding(j),issues:[...g.issues,...analysis.issues],
    token:sha([version,g.scan,g.look,analysis])};
}
module.exports={compare,score,observe,inspect,sequence,version,binding,accepts,verify,boundarySpikes,endpoints};
