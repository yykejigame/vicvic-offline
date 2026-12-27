'use strict';
// Integration test of the exporter, deliberately without remote models or any existing media.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const {selected,render}=require(dir+'/pipeline-cut'),{schedule}=require(dir+'/episode-plan'),{sha}=require(dir+'/motion-plan');
const ffmpeg=require(dir+'/dialogue-review').ffmpeg();
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'vic-synthetic-edit-'));
const total=+(process.argv[3]||180),v={ep:1,total,count:total===180?23:38};
const files=schedule(v.total,v.count),shots=[],jobs=[];
const project={id:'series',pipeline:{cuts:[]},motionStudio:{jobs}};
const api={mediaFileFromUrl(ctx,name){return path.join(folder,name)},saveMedia(ctx,data){
  const name=path.join(folder,'output.mp4');fs.writeFileSync(name,data);return {url:name};
}};
(async()=>{
  files.forEach((seconds,i)=>{
    shots.push({id:'s'+i,index:i+1,durationSec:seconds,beat:{line:''}});
    jobs.push({episode:1,state:'ready',selected:true,id:'j'+i,outputHash:String(i),url:i+'.mp4',
      plan:{episode:1,projectId:project.id,seconds,refs:[{shotId:'s'+i}]},quality:{seconds,samples:seconds*4,lowPct:10}});
  });
  jobs[2].quality.lowPct=90;assert.throws(()=>selected(project,v,shots));jobs[2].quality.lowPct=10;
  jobs[0].episode=2;assert.throws(()=>selected(project,v,shots));jobs[0].episode=1;
  shots[1].beat.line='一句';assert.throws(()=>selected(project,v,shots));shots[1].beat.line='';
  for(const [i,seconds] of files.entries()){
    const name=path.join(folder,jobs[i].url);
    execFileSync(ffmpeg,['-v','error','-nostdin','-f','lavfi','-i','testsrc2=duration='+seconds+':size=180x320:rate=12','-vf','hue=h='+i*7,'-c:v','libx264','-preset','ultrafast','-threads','1',name]);
    jobs[i].outputHash=sha(fs.readFileSync(name));
  }
  const out=await render({mediaDir:folder},api,project,v,shots);
  const probe=JSON.parse(execFileSync(path.join(path.dirname(ffmpeg),'ffprobe'),['-v','error','-show_entries','stream=codec_type,width,height,duration,nb_frames','-of','json',out.url]));
  const picture=probe.streams.find(s=>s.codec_type==='video');
  assert.equal(picture.width,720);assert.equal(picture.height,1280);assert(probe.streams.find(s=>s.codec_type==='audio'));
  assert(Math.abs(picture.duration-total)<.25);
  project.pipeline.cuts.push(out);
  await assert.rejects(render({mediaDir:folder},api,project,v,shots));
  console.log('PASS export',files.length,'synthetic moving test patterns; 720x1280',out.seconds+'s',picture.nb_frames+' frames; mismatched episode/frozen/speech missing/duplicate blocked; external=0');
})().catch(e=>{console.error(e.message.slice(-390));process.exitCode=1}).finally(()=>fs.rmSync(folder,{recursive:true,force:true}));
