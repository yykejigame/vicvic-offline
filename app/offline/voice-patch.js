'use strict';
// Only subtract a phase-matched, project-owned voice stem. Unmatched mono
// mixes are not stems. Background samples keep their original time index.
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {check,sha}=require('./motion-plan'),Score=require('./dialogue-score');
const {ffmpeg}=require('./dialogue-review'),Media=require('./screening');
const Sync=require('./av-sync'),Settle=require('./settle');
const opts={timeout:90000,maxBuffer:20*1024*1024,encoding:'buffer'};
function patch(pcm,stem,channels,start,shift){
  const frames=pcm.length/4/channels,out=Buffer.from(pcm),fits=[];
  check([1,2].includes(channels)&&Number.isInteger(frames)&&Number.isInteger(start)&&Number.isInteger(shift)&&shift&&
    start+Math.min(0,shift)>=0&&start+stem.length+Math.max(0,shift)<=frames,'干声移动将截断音轨');
  for(let c=0;c<channels;c++){
    let xy=0,xx=0,yy=0;
    const pos=i=>4*((i+start)*channels+c);
    for(let i=0;i<stem.length;i++){
      const x=stem[i],y=pcm.readFloatLE(pos(i));
      xx+=x*x;yy+=y*y;xy+=x*y;
    }
    const fit=xy/Math.sqrt(xx*yy),gain=xy/xx;
    check(fit>=.98&&gain>.05&&gain<4,'干声与原声波形不符，保留混音，不移动环境声');
    fits.push(Math.round(fit*10000)/10000);
    for(let i=Math.min(0,shift);i<stem.length+Math.max(0,shift);i++){
      const y=pcm.readFloatLE(pos(i))+gain*((stem[i-shift]||0)-(stem[i]||0));
      check(Math.abs(y)<.999,'音轨可能削波');
      out.writeFloatLE(y,pos(i));
    }
  }
  return {out,fits};
}
async function info(file){
  const bin=path.join(path.dirname(ffmpeg()),'ffprobe');
  const streams=JSON.parse((await exec(bin,['-v','error','-show_entries',
    'stream=codec_type,channels,sample_rate,nb_frames,duration,start_time,avg_frame_rate','-of','json',file],opts)).stdout).streams;
  const a=streams.find(x=>x.codec_type==='audio'),v=streams.find(x=>x.codec_type==='video');
  check(streams.length===2&&a&&v&&[1,2].includes(a.channels)&&[24000,44100,48000].includes(+a.sample_rate)&&
    Math.abs(+a.start_time)<.001&&Math.abs(+v.start_time)<.001&&Math.abs(a.duration-v.duration)<.06,'仅支持起点对齐的单音轨视频');
  const hash=(await exec(ffmpeg(),['-nostdin','-v','error','-i',file,'-map','0:v:0','-c:v','copy','-f','hash','-hash','sha256','-'],opts)).stdout.toString().trim();
  return {a,v,hash};
}
const read=async(file,args=[])=>(await exec(ffmpeg(),['-nostdin','-v','error','-i',file,'-map','0:a:0',...args,'-f','f32le','-'],opts)).stdout;
function validate(before,after,shift){
  check(before.eligible&&before.confidence==='high'&&before.offset===shift&&after.confidence==='high'&&
    after.state==='aligned'&&Number.isFinite(after.offset)&&Math.abs(after.offset)<=40&&
    Math.abs(after.offset)<Math.abs(shift)&&after.coverage>=before.coverage-.05,'独立复测未证实同步改善，保留原片');
}
async function render(file,wav,score,before,measure=Sync.measurements){
  const line=score.lines[0],shift=before.recommendedMs;
  check(before.eligible&&before.confidence==='high'&&shift===before.offset&&Math.abs(shift)>=60&&Math.abs(shift)<=200&&
    score.lines.length===1&&line.take&&line.hash===sha(fs.readFileSync(wav)),'仅支持高置信单句和原始干声');
  const voice=Score.inspect(fs.readFileSync(wav));
  check(line.start+voice.duration===line.end&&line.on===line.start+voice.on&&line.off===line.start+voice.off&&
    line.start+shift>=100&&line.end+shift<=score.seconds*1000-400,'干声时段不符或留白不足');
  const first=await info(file),rate=+first.a.sample_rate,channels=first.a.channels;
  const pcm=await read(file),dry=await read(wav,['-ar',String(rate)]);
  const stem=new Float32Array(dry.buffer,dry.byteOffset,dry.length/4);
  const {out,fits}=patch(pcm,stem,channels,Math.round(line.start*rate/1000),Math.round(shift*rate/1000));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-stem-'));
  try{
    const mix=path.join(tmp,'mix.f32'),dest=path.join(tmp,'candidate.mp4');
    fs.writeFileSync(mix,out,{mode:0o600});
    await exec(ffmpeg(),['-nostdin','-v','error','-i',file,'-f','f32le','-ar',String(rate),'-ac',String(channels),'-i',mix,
      '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','256k','-t',first.a.duration,dest],opts);
    const second=await info(dest);
    check(first.hash===second.hash&&first.v.nb_frames===second.v.nb_frames&&first.v.avg_frame_rate===second.v.avg_frame_rate&&
      first.a.channels===second.a.channels&&first.a.sample_rate===second.a.sample_rate&&
      Math.abs(first.v.duration-second.v.duration)<.001&&Math.abs(first.a.duration-second.a.duration)<.003,'候选音画规格发生变化');
    const decoded=await read(dest);
    let power=0,error=0;
    check(Math.abs(out.length-decoded.length)<=1024*channels*4,'候选采样长度错误');
    for(let i=0;i<Math.min(out.length,decoded.length);i+=4){
      const x=out.readFloatLE(i);power+=x*x;error+=(x-decoded.readFloatLE(i))**2;
    }
    const snr=Math.round(10*Math.log10(power/(error+1e-12)));
    check(snr>=20,'重编码误差过大');
    const cue={...line};
    for(const k of ['start','end','on','off'])cue[k]+=shift;
    const speech={...score,lines:[cue]};delete speech.stamp;speech.stamp=sha(speech);
    const {probe,data}=await measure(dest,0,score.seconds);
    const after=Sync.analyze(probe,speech,data);
    validate(before,after,shift);
    check(!Settle.decision(after,score.seconds).length,'复测存在声音风险');
    return {bytes:fs.readFileSync(dest),speech,report:{shift,before,after,fits,snr,videoIdentical:true,frames:+second.v.nb_frames}};
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
async function correct(ctx,api,p,ep,file,plan,before){
  const line=plan.speech.lines[0];
  const t=p.speechStudio?.takes?.find(x=>x.kind==='voice'&&x.episode===ep&&x.actor===line.slug&&x.text===line.text&&x.id===line.take&&x.hash===line.hash);
  check(t,'请提供本集同演员、同句的原始干声');
  const wav=Media.media(ctx,api,t.url,t.hash);
  return render(file,wav,plan.speech,before);
}
module.exports={patch,validate,render,correct};
