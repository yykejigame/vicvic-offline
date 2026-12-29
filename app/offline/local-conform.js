'use strict';
// All edit decisions refer to source frames in one immutable screening, never other projects.
// Audio is conformed in a single 48 kHz pass (1,600 stereo samples per video frame).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),{ffmpeg}=require('./dialogue-review');
const Media=require('./screening'),Sequence=require('./sequence'),Sync=require('./av-sync');
const FPS=30,SPF=1600,BPF=SPF*4;
const frame=x=>Math.round(x*FPS),ms=n=>Math.round(n*1000/FPS);
const tool=()=>{const bin=ffmpeg();check(bin,'本机缺少 FFmpeg');return bin};
const options={timeout:240000,maxBuffer:4*1024*1024};
async function probe(file){
 const {stdout}=await exec(path.join(path.dirname(tool()),'ffprobe'),['-v','error','-show_entries','stream=codec_type,height,width,nb_frames,duration,avg_frame_rate','-of','json',file],options);
 const streams=JSON.parse(stdout).streams;
 return {video:streams.find(s=>s.codec_type==='video'),audio:streams.find(s=>s.codec_type==='audio')};
}
function bind(p,v,ep,digest){
 const src=p.pipeline.screenings?.find(x=>x.ep===ep&&x.digest===digest);
 const shots=p.shots.filter(s=>s.episode===ep);
 check(src&&v&&src.scenes.length===shots.length&&v.total===src.seconds&&v.count===shots.length,'请先选择本集完整的试映底片');
 let at=0;
 const jobs=shots.map((s,i)=>{
   const t=src.scenes[i],job=p.motionStudio.jobs.find(j=>j.id===t.jobId&&j.episode===ep);
   check(s.index===t.n&&s.beat.at===at&&job&&job.plan.refs[0].shotId===s.id&&job.plan.projectId===p.id&&job.plan.seconds===s.durationSec,'镜表版本或来源已变更');
   at+=s.durationSec;
   return job;
 });
 check(at===v.total,'底片时码不连续');
 const key=sha(['timeline-16.0',p.id,v.id,ep,src.digest,src.outputHash,shots.map(s=>[s.id,s.beat]),jobs.map(j=>[j.id,j.plan.speech,j.outputHash])]);
 return {key,src,shots,jobs};
}
async function scan(file,bound,progress,bin){
 const {src,shots,jobs,key}=bound;
 const {video,audio}=await probe(file);
 check(video?.avg_frame_rate==='30/1'&&+video.nb_frames===src.seconds*FPS&&video.width===720&&video.height===1280&&audio,'请选择 30fps 竖屏双轨试映片');
 const board=Sequence.board(shots);
 const rows=shots.map((s,i)=>({
   number:i+1,at:s.beat.at,seconds:s.durationSec,sceneNo:board[i].sceneNo,kind:board[i].kind,
   camera:jobs[i].plan.camera,warnings:board[i].warnings.slice(),spoken:!!s.beat.line,
   timing:jobs[i].plan.speech?.lines?.map(l=>[l.on,l.off])||[]
 }));
 const {stdout}=await exec(tool(),['-v','error','-threads','2','-nostdin','-i',file,'-an','-vf','fps=5,scale=54:96:flags=area,format=gray','-f','rawvideo','pipe:1'],
   {...options,maxBuffer:12*1024*1024,encoding:'buffer'});
 const features=Sequence.inspect(stdout,rows);
 // The quarter-second motion metric and the 5 Hz drift metric can both miss a
 // cut during a spoken word. Check the delivered frame order as well.
 const precise=await require('./cut-inspector').scan(file,rows.slice(1).map(r=>frame(r.at)));
 for(const [i,r] of rows.entries()){
   progress(i+1,rows.length);
   Object.assign(r,features[i]);
   r.internal=precise.extra.filter(n=>n>frame(r.at)&&n<frame(r.at+r.seconds)).map(n=>n-frame(r.at));
   if(r.internal.length)r.warnings.push('逐帧检测：计划外切点在本镜第 '+r.internal.join('、')+' 帧，先核对再用');
   r.cutAcrossSpeech=r.internal.some(f=>r.timing.some(([a,b])=>a<=ms(f)&&ms(f)<b));
   if(r.cutAcrossSpeech)r.warnings.push('突变穿过台词，不建议自动截短，优先只返工这镜');
   if(r.reset)r.warnings.push('首帧接近第 '+r.reset+' 镜的起势，请检查重复站位');
   if(r.changes.length)r.warnings.push('镜内突变：'+r.changes.map(t=>t/1000+'s').join('、'));
   if(i&&r.camera==='track'&&rows[i-1].camera==='track')r.warnings.push('连续移动机位，建议在动作落点切回固定景别');
   if(r.spoken){
     check(jobs[i].plan.speech?.lines?.length,'对白镜缺少计时信息');
     const {probe:motion,data}=await Sync.measurements(file,r.at,r.seconds,bin);
     r.sync=Sync.analyze(motion,jobs[i].plan.speech,data);
     if(r.sync.unplanned)r.warnings.push('计划外检测到明显声能，试听后再剪');
   }
 }
 return {key,source:src.digest,hash:src.outputHash,ep:src.ep,rows,precise,at:Date.now()};
}
function protect(r){
 const windows=[...r.timing,...(r.sync?.activity||[])];
 const duration=frame(r.seconds);
 if(!windows.length)return {a:0,b:duration};
 return {a:Math.max(0,Math.floor((Math.min(...windows.map(t=>t[0]))-110)*.03)),
   b:Math.min(duration,Math.ceil((Math.max(...windows.map(t=>t[1]))+140)*.03))};
}
function proposal(rows){
 return rows.map(r=>{
   const n=frame(r.seconds),limits=protect(r);
   const start=r.spoken?Math.min(Math.floor(n*.37),Math.max(0,limits.a-10)):r.reset?Math.floor(n*.22):0;
   const end=r.spoken?Math.min(n,Math.max(limits.b+10,start+60)):Math.min(n,start+(r.kind==='建立空间'?90:73));
   return {number:r.number,in:start,out:end,shiftMs:r.sync?.recommendedMs||0,zoom:1,cx:.5,cy:.5};
 });
}
function piece(n,from,to,opt){
 const zoom=Number(opt.zoom??1),cx=Number(opt.cx??.5),cy=Number(opt.cy??.5);
 check(zoom>=1&&zoom<=2&&cx>=0&&cx<=1&&cy>=0&&cy<=1,'取景中心或放大倍数错误');
 return {number:n,from,to,zoom,cx,cy};
}
function validate(audit,cuts){
 const rows=audit.rows;
 check(Array.isArray(cuts)&&cuts.length===rows.length,'镜头数量不符');
 const events=[],intervals=[],warnings=[];
 let cursor=0;
 for(const [i,r] of rows.entries()){
   const c=cuts[i],n=frame(r.seconds);
   check(c?.number===r.number,'不能调换对白顺序或重复用镜');
   if(c.skip){check(c.skip===true&&!r.spoken,'只能略去无对白镜头');continue}
   const a=c.in,b=c.out,g=c.shiftMs??0;
   check(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b<=n&&b-a>=15,'镜头区间不合法或短于半秒');
   check(Number.isInteger(g)&&Math.abs(g)<=300&&(g===0||r.spoken),'移轨仅支持单镜 ±300 ms');
   const central=protect({...r,sync:null});
   if(r.spoken)check(a<=central.a&&b>=central.b,'不得截断第 '+r.number+' 镜的对白计划区间');
   const safe=protect(r);
   if(r.spoken&&(a>safe.a||b<safe.b)){
     check(c.reviewExtra===true,'第 '+r.number+' 镜的剪点涉及计划外声能，请复听');
     warnings.push(r.number);
   }
   if(g){
     check(c.manual===true||r.sync.eligible&&g===r.sync.recommendedMs,'没有可靠时差，请勿盲目移轨');
     check(r.timing.length===1&&r.sync.activity?.length,'缺少可校准的单句声轨');
     const [left,right]=r.timing[0];
     check(left+g>=ms(a)+40&&right+g<=ms(b)-40,'移轨可能截断计划对白');
     check(g>0?ms(b)-g>=r.sync.activeEnd+40:ms(a)-g<=r.sync.activeStart-40,'移轨会截断有效声音');
   }
   const start=frame(r.at);
   const parts=[piece(r.number,start+a,start+b,c)];
   if(c.cover){
     const v=c.cover,origin=rows[v.number-1],len=b-v.at;
     check(origin&&origin.sceneNo===r.sceneNo&&!origin.spoken&&cuts[v.number-1]?.skip===true,'切出画面只能来自同场未使用的无对白镜头');
     check(Number.isInteger(v.at)&&Number.isInteger(v.from)&&v.from>=0&&len>=15&&v.at>=a+15&&v.from+len<=frame(origin.seconds),'反应镜区间无效');
     parts[0].to=start+v.at;
     const f=frame(origin.at)+v.from;
     parts.push(piece(v.number,f,f+len,v));
   }
   for(const k of parts){
     check(!intervals.some(w=>w.from<k.to&&w.to>k.from),'镜头素材重叠，不能重复补时');
     intervals.push(k);
   }
   events.push({number:r.number,at:cursor,frames:b-a,from:start+a,in:a,shiftMs:g,parts,manual:g!==0&&c.manual===true});
   cursor+=b-a;
 }
 check(cursor>=FPS,'至少保留一秒');return {events,frames:cursor,warnings,seconds:cursor/FPS,digest:sha([audit.key,events,warnings])};
}
function soundtrack(pcm,edit){
 const out=Buffer.alloc(edit.frames*BPF);
 for(const s of edit.events){
   const len=s.frames*SPF,k=s.shiftMs*48;
   const before=edit.exact&&s.number===3?(edit.prelap||0)*SPF:0;
   const origin=Math.round((edit.audioOrigin||0)*48000);
   const required=len-Math.abs(k)+before,src=s.from*SPF+Math.max(0,-k)+origin-before,dst=s.at*SPF+Math.max(0,k)-before;
   const count=Math.min(required,pcm.length/4-src);
   check(src>=0&&dst>=0&&count>768&&(count===required||edit.exact&&required-count<=SPF),'声轨长度不够');
   pcm.copy(out,dst*4,src*4,(src+count)*4);
   // The absolute timeline stays sample-accurate; use very short cosine fades only at cuts.
   const fade=384;
   for(let i=0;i<fade;i++){
     const gain=.5-.5*Math.cos(i*Math.PI/fade);
     for(const t of [dst+i,dst+count-i-1])for(const ch of [0,2]){
       const j=t*4+ch;out.writeInt16LE(Math.round(gain*out.readInt16LE(j)),j);
     }
   }
 }
 return out;
}
function stamp(t){return [Math.floor(t/3600000),Math.floor(t/60000)%60,Math.floor(t/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+','+String(t%1000).padStart(3,'0')}
function subtitles(edit,jobs){
 const lines=[];
 for(const s of edit.events)for(const cue of jobs[s.number-1].plan.speech?.lines||[]){
   const t=ms(s.at-s.in)+s.shiftMs;
   lines.push([String(lines.length+1),stamp(t+cue.on)+' --> '+stamp(t+cue.off),cue.text.replace(/[\r\n<>]/g,' ')].join('\n'));
 }
 return lines.join('\n\n')+'\n';
}
async function render(file,bound,edit,progress,bin){
 const exe=tool(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-conform-'));
 const opt={...options,cwd:tmp};
 try{
   const pieces=edit.events.flatMap(e=>e.parts);
   const list=[];
   for(const [i,r] of pieces.entries()){
     progress(i+1,pieces.length);
     const w=2*Math.floor(360/r.zoom),h=2*Math.floor(640/r.zoom);
     const x=2*Math.floor(Math.min(720-w,Math.max(0,720*r.cx-w/2))/2);
     const y=2*Math.floor(Math.min(1280-h,Math.max(0,1280*r.cy-h/2))/2);
     const filter=(edit.exact?'trim=start_frame='+r.from+':end_frame='+r.to+',':'')+'setpts=PTS-STARTPTS,crop='+[w,h,x,y].join(':')+',scale=720:1280:flags=lanczos,setsar=1';
     const name='clip'+i+'.mp4';
     await exec(exe,['-v','error','-nostdin','-threads','2',...(edit.exact?[]:['-ss',String(r.from/FPS)]),'-i',file,'-map','0:v:0','-an',
       '-vf',filter,'-frames:v',String(r.to-r.from),'-fps_mode','passthrough','-c:v','libx264','-preset','veryfast','-crf','16',
       '-threads','2','-pix_fmt','yuv420p','-video_track_timescale','90000',name],opt);
     const {video}=await probe(path.join(tmp,name));
     check(Number(video.nb_frames)===r.to-r.from,'画面时基异常，未补帧');
     list.push('file '+name+'\nduration '+((r.to-r.from)/FPS).toFixed(8));
   }
   const samples=bound.src.seconds*48000;
   const {stdout}=await exec(exe,['-v','error','-nostdin','-i',file,'-map','0:a:0','-vn','-af','aresample=48000:first_pts=0','-ar','48000','-ac','2','-t',String(bound.src.seconds+(edit.audioOrigin||0)),'-f','s16le','pipe:1'],
     {...opt,encoding:'buffer',maxBuffer:(samples+48000)*4});
   fs.writeFileSync(path.join(tmp,'audio.pcm'),soundtrack(stdout,edit));
   fs.writeFileSync(path.join(tmp,'reel.txt'),list.join('\n')+'\n');
   await exec(exe,['-nostdin','-v','error','-f','concat','-safe','1','-i','reel.txt','-f','s16le','-ar','48000','-ac','2','-i','audio.pcm',
     '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k','-t',String(edit.seconds),'-movflags','+faststart','result.mp4'],opt);
   const out=path.join(tmp,'result.mp4'),{video,audio}=await probe(out);
   check(+video.nb_frames===edit.frames&&Math.abs(video.duration-edit.seconds)<.04&&Math.abs(audio.duration-edit.seconds)<.055,'成片音画长度不符');
   const residuals=[];
   for(const r of edit.events.filter(e=>e.shiftMs)){
     const score=bound.jobs[r.number-1].plan.speech;
     const after={...score,lines:score.lines.map(l=>({...l,on:l.on+r.shiftMs-ms(r.in),off:l.off+r.shiftMs-ms(r.in)}))};
     const {probe:q,data}=await Sync.measurements(out,r.at/FPS,r.frames/FPS,bin);
     const measurement=Sync.analyze(q,after,data);
     residuals.push({number:r.number,offset:measurement.offset,coverage:measurement.coverage,manual:r.manual});
     if(!r.manual)check(measurement.offset!=null&&Math.abs(measurement.offset)<Math.abs(r.shiftMs),'复测没有足够证据确认时差缩小，请保留原声');
   }
   return {bytes:fs.readFileSync(out),residuals,srt:edit.exact?'':subtitles(edit,bound.jobs)};
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
function create(api,H){
 const audits=new Map();
 const fetchAudit=(p,ep)=>audits.get(p.id+':'+ep);
 async function endpoint(ctx,p,v,ep,b){
   const bound=bind(p,v,ep,b.source),id=p.id+':'+ep;
   const source=()=>Media.media(ctx,api,bound.src.url,bound.src.outputHash);
   const file=source();
   const tick=(finished,total)=>H.progress.set(p.id,{finished,total,ep});
   H.live.add(p.id);
   try{
     if(b.action==='pipelineAnalyze'){
       const audit=await scan(file,bound,tick);
       check(bind(p,v,ep,b.source).key===audit.key,'分析期间镜表已变更');
       audit.proposal=proposal(audit.rows);
       audits.set(id,audit);return audit;
     }
     const audit=fetchAudit(p,ep);
     check(['pipelineConform','pipelineAudition'].includes(b.action)&&b.confirm===true&&b.screenOnly===true&&audit&&audit.key===bound.key&&audit.key===b.key,'请先检查当前底片，本机试剪不改变正式选用');
     let edit;
     if(b.action==='pipelineAudition'){
       const row=audit.rows.find(x=>x.number===b.number&&x.spoken);
       check(row&&b.shiftMs!==0,'请选择对白镜及非零时差');
       edit=validate({...audit,rows:[row]},[{number:row.number,in:0,out:frame(row.seconds),shiftMs:b.shiftMs,manual:true}]);
       edit.digest=sha(['audition',edit.digest]);
     }else edit=validate(audit,b.cuts);
     const existing=(p.pipeline.edits||[]).find(c=>c.ep===ep&&c.digest===edit.digest);
     if(existing){Media.media(ctx,api,existing.url,existing.outputHash);return {digest:edit.digest,reused:true}}
     const out=await render(file,bound,edit,tick);
     check(bind(p,v,ep,b.source).key===audit.key&&source()===file,'渲染期间底片或镜表发生变化');
     const saved=api.saveMedia(ctx,out.bytes,'video/mp4','episode-edit');
     const data={ep,source:b.source,cuts:b.cuts,audition:b.action==='pipelineAudition'?{number:b.number,shiftMs:b.shiftMs}:null,digest:edit.digest,created:Date.now(),seconds:edit.seconds,frames:edit.frames,
       warnings:edit.warnings,url:saved.url,outputHash:sha(out.bytes),residuals:out.residuals,srt:out.srt};
     (p.pipeline.edits??=[]).push(data);
     try{H.save(ctx,p)}catch(e){p.pipeline.edits.pop();throw e}
     return {digest:edit.digest,reused:false};
   }catch(e){if(e.code)throw Error('本机复测或剪辑中断，请检查解码、FFmpeg、磁盘及版本');throw e}
   finally{H.progress.delete(p.id);H.live.delete(p.id)}
 }
 return {endpoint,fetchAudit};
}
module.exports={create,bind,scan,validate,proposal,protect,soundtrack,render,subtitles};
