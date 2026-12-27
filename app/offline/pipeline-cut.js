'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {promisify}=require('node:util'),run=promisify(require('node:child_process').execFile);
const {sha,check}=require('./motion-plan'),{ffmpeg}=require('./dialogue-review');
const QA=require('./performance-qa');
function review(j,s){
  const q=j?.quality;
  if(!j||j.state!=='ready'||j.stale)return '请审看有效的真实动态候选';
  if(j.plan.seconds!==s.durationSec||!q?.seconds||Math.abs(q.seconds-s.durationSec)>.15||!(q.samples>0))return '时长偏差或未完成动态检测';
  if(!(q.lowPct<65))return '低变化占比过高，需调整动作后重拍';
  if(s.beat.line){
    const lines=j.plan.speech?.lines;
    if(!q.hasAudio||j.lip?.hasAudio===false||lines?.length!==1||lines[0].text!==s.beat.line||lines[0].name!==s.beat.speaker)return '请核对音轨、台词和说话人';
  }
  return '';
}
function selected(p,edition,shots){
  check(edition&&shots.length===edition.count&&shots[0]?.durationSec===5&&shots.reduce((n,x)=>n+x.durationSec,0)===edition.total,'本集镜表不完整');
  const hashes=new Set();
  return shots.map(s=>{
    const prefix='第 '+s.index+' 镜：';
    const rows=(p.motionStudio?.jobs||[]).filter(j=>j.episode===edition.ep&&j.selected&&j.plan?.refs[0]?.shotId===s.id);
    const j=rows[0];
    check(rows.length===1&&j.state==='ready'&&!j.stale&&j.plan.projectId===p.id&&j.plan.episode===edition.ep,prefix+'请审看并选用真实动态候选');
    const stop=review(j,s);check(!stop,prefix+stop);
    const gate=QA.inspect(j,s);check(gate.approved,prefix+gate.advice);
    check(!hashes.has(j.outputHash),prefix+'与其他镜头重复');
    hashes.add(j.outputHash);

    return j;
  });
}
async function render(ctx,api,p,v,shots){
  const list=selected(p,v,shots),exe=ffmpeg();
  check(exe,'请先安装 FFmpeg');
  const probe=path.join(path.dirname(exe),'ffprobe');
  const digest=sha(list.map(j=>[j.id,j.outputHash]));
  check(!p.pipeline.cuts.some(c=>c.digest===digest),'已有这一版候选成片');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'vic-cut-'));
  const opts={cwd:folder,timeout:150000,maxBuffer:1e6};
  try{
    const names=[];
    for(const [i,j] of list.entries()){
      const f=api.mediaFileFromUrl(ctx,j.url);
      check(f&&path.dirname(f)===ctx.mediaDir&&fs.lstatSync(f).isFile()&&sha(fs.readFileSync(f))===j.outputHash,'本地视频已变化，请复核');
      const name='s'+i+'.mp4',n=String(j.plan.seconds);
      const info=JSON.parse((await run(probe,['-v','error','-show_entries','stream=codec_type,width,height,duration','-of','json',f],opts)).stdout);
      const video=info.streams.find(s=>s.codec_type==='video');
      check(video?.height>video?.width&&Math.abs(Number(video.duration)-j.plan.seconds)<=.15,'单镜不是预期竖屏或时长异常');
      const audio=info.streams.some(x=>x.codec_type==='audio');
      check(!shots[i].beat.line||audio,'对白镜缺音轨');
      // Standardise streams individually, never turn a missing shot into a still.
      await run(exe,['-nostdin','-v','error','-i',f,...audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'],
        '-map','0:v:0','-map',audio?'0:a:0':'1:a:0','-t',n,'-vf','scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24',
        '-af','apad','-c:v','libx264','-preset','veryfast','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',name],opts);
      names.push('file '+name+'\nduration '+n);
    }
    fs.writeFileSync(path.join(folder,'edit.txt'),names.join('\n')+'\n');
    await run(exe,['-nostdin','-v','error','-f','concat','-safe','1','-i','edit.txt','-c','copy','-movflags','+faststart','cut.mp4'],opts);
    const seconds=Number((await run(probe,['-v','error','-show_entries','format=duration','-of','csv=p=0','cut.mp4'],opts)).stdout);
    check(Math.abs(seconds-v.total)<.25,'合片时长未达标');
    check(sha(selected(p,v,shots).map(j=>[j.id,j.outputHash]))===digest,'合片期间选用项已变化');
    const out=api.saveMedia(ctx,fs.readFileSync(path.join(folder,'cut.mp4')),'video/mp4','episode-cut');
    return {digest,ep:v.ep,seconds,url:out.url,created:Date.now()};
  }finally{fs.rmSync(folder,{recursive:true,force:true})}
}
module.exports={render,selected,review};
