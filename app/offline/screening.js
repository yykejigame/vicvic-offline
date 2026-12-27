'use strict';
// Local proof only. Never writes selected flags or authorizes a release.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const run=require('node:util').promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),QA=require('./performance-qa'),P=require('./performance');
const {ffmpeg}=require('./dialogue-review');
function time(t){
  return [Math.floor(t/3600000),Math.floor(t/60000)%60,Math.floor(t/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+','+String(t%1000).padStart(3,'0');
}
function media(ctx,api,url,digest){
  const file=api.mediaFileFromUrl(ctx,url);
  check(file&&digest&&path.dirname(file)===ctx.mediaDir&&fs.existsSync(file)&&fs.lstatSync(file).isFile(),'媒体不在本机或已缺失');
  check(sha(fs.readFileSync(file))===digest,'引用的媒体已变更');
  return file;
}
function plan(p,v,shots,inventory,b){
  const ep=v?.ep;
  check(v&&Number.isInteger(ep)&&v.count===shots.length&&shots[0]?.durationSec===5&&
    shots.reduce((a,s)=>a+s.durationSec,0)===v.total&&[180,300].includes(v.total),'镜表尚未闭合');
  check(Array.isArray(b.ids)&&b.ids.length===shots.length&&new Set(b.ids).size===shots.length,'逐镜选择不同候选，缺镜不拼接');
  const used=new Set(),subs=[];
  let cursor=0;
  const entries=shots.map((s,i)=>{
    const j=p.motionStudio?.jobs?.find(job=>job.id===b.ids[i]&&job.episode===ep);
    const head='第 '+(i+1)+' 镜：';
    check(s.index===i+1&&s.episode===ep&&s.beat.at===cursor&&j&&j.plan.episode===ep&&j.plan.projectId===p.id&&j.plan.refs[0].shotId===s.id,head+'集数、顺序或候选不匹配');
    const gate=QA.inspect(j,s);
    check(gate.playable,head+gate.advice);
    check(!used.has(j.outputHash),head+'视频内容重复');
    used.add(j.outputHash);
    const links=j.plan.refs.map((r,index)=>{
      const source=inventory.find(t=>t.id===r.id&&r.shotId===t.shotId);
      check(source&&(!source.value.outputHash||r.hash===source.value.outputHash),head+'首帧版本失效');
      if(!index)check(P.fits(v,s.beat,source.plan),head+'演员表或说话人已变化');
      return {url:source.value.url,hash:r.hash};
    });
    const l=j.plan.speech?.lines?.[0];
    if(l){
      check(l.on>=0&&l.off>l.on&&l.off<=s.durationSec*1000,head+'字幕越界');
      subs.push([String(subs.length+1),time(cursor*1000+l.on)+' --> '+time(cursor*1000+l.off),
        l.text.replace(/-->/g,'→').replace(/[\r\n\t<>]/g,' ').trim()].join('\n'));
    }
    cursor+=s.durationSec;
    return {shot:s,job:j,gate,links};
  });
  const settings={light:b.light!==false,atmosphere:b.atmosphere||'none',sound:b.sound!==false};
  check(['none','room','rain'].includes(settings.atmosphere),'请选择环境音');
  const digest=sha([p.id,v.id,entries.map(t=>[t.job.id,t.job.outputHash,t.gate.token]),settings]);
  return {entries,settings,digest,srt:subs.join('\n\n')+'\n',
    notices:entries.filter(t=>!t.gate.approved).map(t=>({number:t.shot.index,level:t.gate.level})),seconds:v.total};
}
async function measure(exe,src,enable,opts){
  if(!enable)return {gamma:1};
  const {stdout}=await run(exe,['-v','error','-nostdin','-threads','1','-i',src,'-an','-vf','fps=2,scale=72:128:flags=area,format=gray','-f','rawvideo','pipe:1'],{...opts,encoding:'buffer'});
  check(stdout.length>0,'亮度采样失败');
  const hist=new Array(256).fill(0);
  for(const a of stdout)hist[a]++;
  const luma=g=>hist.reduce((s,x,i)=>s+x*255*Math.pow(i/255,g),0)/stdout.length;
  const mean=Math.round(luma(1));
  let gamma=1;
  const target=Math.min(103,mean+26);
  while(gamma>.72&&luma(gamma)<target-1)gamma-=.01;
  return {mean,gamma:+gamma.toFixed(2)};
}
async function render(ctx,api,prepared,onProgress,revalidate){
  const exe=ffmpeg();check(exe,'本机缺少 FFmpeg');
  const probe=path.join(path.dirname(exe),'ffprobe');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-screen-'));
  const opt={cwd:tmp,timeout:180000,maxBuffer:4*1024*1024};
  const {entries,settings,seconds}=prepared;
  const info=async name=>JSON.parse((await run(probe,['-v','error','-show_entries','stream=codec_type,width,height,nb_frames,duration:format=duration','-of','json',name],opt)).stdout);
  const list=[],scenes=[];
  try{
    for(const [i,t] of entries.entries()){
      const n=String(t.job.plan.seconds);
      const src=media(ctx,api,t.job.url,t.job.outputHash);
      for(const link of t.links)media(ctx,api,link.url,link.hash);
      const data=await info(src),v=data.streams.find(x=>x.codec_type==='video');
      const audio=data.streams.some(x=>x.codec_type==='audio');
      check(v&&v.height>v.width&&Math.abs(Number(v.duration)-Number(n))<=.15&&(!t.shot.beat.line||audio),'第 '+(i+1)+' 镜音画格式不符');
      const m=await measure(exe,src,settings.light,opt);
      const lut=m.gamma===1?'':",lutyuv=y='clip(16+219*pow(clip((val-16)/219,0,1),"+m.gamma+"),16,235)'";
      let gain=0;
      if(settings.sound&&audio){
        const {stderr}=await run(exe,['-v','info','-nostdin','-i',src,'-vn','-af','volumedetect','-f','null','-'],opt);
        const avg=parseFloat(/mean_volume:\s*(-?[\d.]+)/.exec(stderr)?.[1]);
        const peak=parseFloat(/max_volume:\s*(-?[\d.]+)/.exec(stderr)?.[1]);
        if(Number.isFinite(avg)&&Number.isFinite(peak)&&avg>-55)gain=Math.min(5,-1.6-peak,Math.max(-9,-22-avg));
      }
      const name='take-'+i+'.mp4';
      await run(exe,['-nostdin','-v','error','-threads','2','-i',src,...audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'],
        '-map','0:v:0','-map',audio?'0:a:0':'1:a:0','-t',n,'-vf','scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30'+lut,
        '-af','volume='+gain.toFixed(1)+'dB,afade=in:st=0:d=0.012,afade=out:st='+(Number(n)-.014)+':d=0.014,apad',
        '-c:v','libx264','-threads','2','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-b:a','192k',name],opt);
      list.push('file '+name+'\nduration '+n);
      scenes.push({n:i+1,jobId:t.job.id,...m,gain:+gain.toFixed(1)});
      onProgress(i+1,entries.length);
    }
    fs.writeFileSync(path.join(tmp,'list'),list.join('\n')+'\n');
    const room=settings.atmosphere==='room',noise=settings.atmosphere!=='none';
    const bed=room?'anoisesrc=r=48000:c=pink:a=0.026:seed=391,highpass=f=110,lowpass=f=1800':
      'anoisesrc=r=48000:c=pink:a=0.054:seed=392,highpass=f=180,lowpass=f=7100,tremolo=f=0.23:d=0.18';
    const mix=noise?['-f','lavfi','-i',bed,'-filter_complex','[0:a:0][1:a:0]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.94:level=false:latency=true[a]','-map','[a]','-c:a','aac','-ac','2','-b:a','192k']:['-map','0:a:0','-c:a','copy'];
    await run(exe,['-nostdin','-v','error','-f','concat','-safe','1','-i','list',...mix,'-map','0:v:0','-c:v','copy','-t',String(seconds),'-movflags','+faststart','screen.mp4'],opt);
    const final=await info('screen.mp4'),v=final.streams.find(x=>x.codec_type==='video'),a=final.streams.find(x=>x.codec_type==='audio');
    check(v?.width===720&&v.height===1280&&Number(v.nb_frames)===seconds*30&&a&&Math.abs(a.duration-seconds)<.14&&Math.abs(final.format.duration-seconds)<.14,'试映版音画或时长未达标');
    check(revalidate()===prepared.digest,'渲染时版本发生变化，未登记试映版');
    const bytes=fs.readFileSync(path.join(tmp,'screen.mp4'));
    const file=api.saveMedia(ctx,bytes,'video/mp4','episode-screen');
    return {url:file.url,digest:prepared.digest,outputHash:sha(bytes),seconds,notices:prepared.notices,scenes,settings,srt:prepared.srt,created:Date.now()};
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
module.exports={plan,render,media};
