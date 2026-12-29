'use strict';
// A virtual camera changes ONLY the static crop between three adjacent ranges.
// There is no interpolation, speed change, frame deletion or new model request.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),{ffmpeg}=require('./dialogue-review');
const Cuts=require('./cut-inspector'),Media=require('./screening'),Guard=require('./cast-guard');
const version='crop-v2';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const even=x=>Math.floor(x/2)*2;
function spec(r,input={}){
  const {fps,frames,width,height}=r.scan.scan;
  check((r.status==='candidate'||r.status==='blocked'&&input.diagnosticOnly===true)&&!r.scan.stop&&r.scan.look?.status==='screened'&&!r.scan.scan.edges.length&&r.scan.look?.status!=='unknown'&&r.scan.version===Guard.version,'原始母镜未通过检查');
  check(width===720&&height===1280&&[24,25,30].includes(fps)&&frames===r.seconds*fps,'底片必须是完整恒帧率 720P 视频');
  const speech=r.plan.speech.lines[0],receiver=r.setup.receiver;
  const on=Math.floor(speech.on*fps/1000);
  const first=input.first??Math.round(frames*.225),second=input.second??on-Math.ceil(fps*.45);
  check(Number.isSafeInteger(first)&&Number.isSafeInteger(second)&&first>=fps&&second-first>=fps&&second<=on-Math.ceil(fps*.20)
    &&first<=frames*.40&&second>=frames*.36&&second<frames,'取景点要留足交接时间，且须在发音前切到反应镜');
  const face=r.scan.look.actors[receiver]?.center;
  check(face&&face[2]>0&&face[3]>0,'接收者位置不足以确定取景');
  const cx=input.x??.5,cy=input.y??.56,zoom=input.zoom??2.25;
  check([cx,cy,zoom].every(Number.isFinite)&&cx>=.27&&cx<=.73&&cy>=.37&&cy<=.75&&zoom>=1.55&&zoom<=2.6,'请核对动作中心和特写范围');
  function rect(x,y,z){
    const w=even(width/z),h=even(height/z);
    return {x:even(clamp(x*width-w/2,0,width-w)),y:even(clamp(y*height-h/2,0,height-h)),w,h};
  }
  const last=rect(face[0]+(receiver ? .025 : -.025),face[1]+.085,Math.min(2, .50/face[3]));
  const bounds=r.scan.look.actors[receiver].limits||[face[0]-face[2]/2,face[1]-face[3]/2,face[0]+face[2]/2,face[1]+face[3]/2];
  check(bounds[0]*width>=last.x&&bounds[1]*height>=last.y&&bounds[2]*width<=last.x+last.w&&bounds[3]*height<=last.y+last.h,
    '说话人运动超出固定取景，保留母镜等待核对');
  const ranges=[{from:0,to:first,role:'建立',crop:rect(.5,.5,1)},
    {from:first,to:second,role:'交接',crop:rect(cx,cy,zoom)},{from:second,to:frames,role:'回应',crop:last}];
  return {version,fps,frames,ranges,digest:sha([version,r.master.outputHash,ranges,r.scan.token])};
}
async function audio(file){
  const {stdout}=await exec(ffmpeg(),['-v','error','-nostdin','-i',file,'-map','0:a:0','-c:a','copy','-f','hash','-hash','sha256','-'],{timeout:60000});
  const data=await exec(path.join(path.dirname(ffmpeg()),'ffprobe'),['-v','error','-select_streams','a:0','-show_entries','stream=start_time,duration,nb_frames','-of','json',file],{timeout:20000});
  const info=JSON.parse(data.stdout).streams[0];
  return {digest:stdout.trim(),start:+info.start_time,duration:+info.duration,packets:+info.nb_frames};
}
async function render(api,ctx,r,b){
  const plan=spec(r,b),orig=Media.media(ctx,api,r.master.url,r.master.outputHash);
  const existing=r.candidates?.find(c=>c.digest===plan.digest);
  if(existing){Media.media(ctx,api,existing.url,existing.outputHash);return existing}
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-angle-'));
  try{
    const out=path.join(tmp,'angles.mp4'),input=await audio(orig),offset=Math.round(r.scan.scan.offset*90000);
    check(Math.abs(offset)<9000,'母镜视频起点偏移过大');
    const filters=['[0:v]split=3[a][b][c]'];
    plan.ranges.forEach(({from,to,crop},i)=>{
      const {x,y,w,h}=crop;
      filters.push('['+'abc'[i]+']trim=start_frame='+from+':end_frame='+to+',setpts=PTS-STARTPTS,crop='+[w,h,x,y].join(':')+
        ',scale=720:1280:flags=lanczos,setsar=1[v'+i+']');
    });
    filters.push('[v0][v1][v2]concat=n=3:v=1:a=0,settb=1/90000,setpts=N*'+(90000/plan.fps)+'+'+offset+'[out]');
    await exec(ffmpeg(),['-v','error','-nostdin','-threads','2','-copyts','-i',orig,'-filter_complex_threads','1','-filter_complex',filters.join(';'),
      '-map','[out]','-map','0:a:0','-c:a','copy','-c:v','libx264','-pix_fmt','yuv420p','-threads','2',
      '-crf','16','-preset','veryfast','-enc_time_base','1:90000','-video_track_timescale','90000','-fps_mode','passthrough','-movflags','+faststart',out],{timeout:160000});
    const marks=plan.ranges.slice(1).map(t=>t.from);
    const scan=await Cuts.scan(out,marks),sound=await audio(out);
    const avDelta=(sound.start-scan.offset)-(input.start-r.scan.scan.offset);
    check(scan.frames===plan.frames&&scan.fps===plan.fps&&scan.audio&&input.digest===sound.digest&&input.packets===sound.packets&&
      Math.abs(input.duration-sound.duration)<.002&&Math.abs(avDelta)<=.002,'帧数、原声音频或音画起点变化，未输出');
    check(!scan.missing.length&&scan.edges.length===2&&!scan.extra.length&&!scan.flashes.length,'取景未能产生恰好两个清晰切点，调整取景中心后本机重试');
    const first=Media.media(ctx,api,r.start.url,r.start.outputHash);
    const actor=r.setup.receiver;
    const sequence=await Guard.sequence(first,out,[
      {startMs:0,slots:[0,1]},{startMs:marks[0]*1000/plan.fps,slots:[]},
      {startMs:marks[1]*1000/plan.fps,slots:[actor]}]);
    const review=await require('./settle').inspect(out,{seconds:r.seconds,
      speech:{...r.plan.speech,cast:[r.plan.speech.cast[actor]]}},marks[1]*1000/plan.fps);
    review.appearance=sequence.spans.map(t=>t.status);
    if(sequence.stop||review.appearance.some(s=>!['screened','insert'].includes(s)))review.issues.push('取景后身份或切点待复核');
    // Diagnostic reframes never clear a finding on the full-width original.
    review.issues=[...new Set([...(r.findings||[]),...review.issues])];
    Media.media(ctx,api,r.master.url,r.master.outputHash);
    const bytes=fs.readFileSync(out);
    return {...plan,sourceHash:r.master.outputHash,outputHash:sha(bytes),url:api.saveMedia(ctx,bytes,'video/mp4','episode-edit').url,
      scan,review,diagnosticOnly:true,audioIdentical:true,deltaMs:Math.round(avDelta*1000),created:Date.now()};
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={spec,render,audio};
