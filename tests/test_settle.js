'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const M=require(root+'/master-take'),S=require(root+'/settle'),A=require(root+'/av-sync'),V=require(root+'/voice-patch');
const Score=require(root+'/dialogue-score'),L=require(root+'/dialogue-review'),{sha}=require(root+'/motion-plan');
const cast=[{slug:'giver',name:'甲',side:'左'},{slug:'speaker',name:'乙',side:'右'}];
const setup={sender:0,receiver:1,cast,prop:'信封',goal:'递信'},text={line:'要交给谁呢？',reaction:'抬眼',motivation:'询问'};
const take={kind:'voice',actor:'speaker',text:text.line,on:150,off:3680,duration:3770,hash:'a',id:'v'};
const plan=M.compose(setup,text,8,take);
assert(plan.clock.measured&&plan.clock.quiet>=850&&plan.clock.brake<plan.clock.settle);
assert.equal(plan.speech.lines[0].off-plan.speech.lines[0].on,3530);
assert.deepEqual(plan.clock.stages.map(x=>x.holder),Array(3).fill('giver').concat(Array(3).fill('speaker')));
assert.throws(()=>M.compose(setup,text,8,{...take,duration:5500}));
assert.throws(()=>M.compose(setup,text,8,{...take,actor:'giver'}));
const payload=M.videoPlan({setup,plan,start:{outputHash:sha(Buffer.from('a'))},end:{outputHash:'b'}});
const profile={model:'wan3.0-video',baseUrl:'http://127.0.0.1:1',motionAdapter:'wan3',supportsDataUrl:true,supportsDialogue:true,
  submitPath:'/v1/videos/generations',pollPath:'/v1/videos/generations/{id}',submitBody:{input:{media:[{type:'first_frame'}]}}};
const wire=require(root+'/motion-transport').build(profile,payload,[{buffer:Buffer.from('a'),mime:'image/jpeg'}]);
assert.deepEqual(wire.input.media.map(x=>x.type),['first_frame']);
const ds=Array.from({length:240},(_,i)=>({mad:1,lanes:[Math.max(1,Math.min(15,(216-i)*.5)),1]}));
const calm=S.tail(ds,30);assert(!calm.issues.length);
ds.at(-2).lanes[0]=21;assert.equal(S.tail(ds,30).events[0].frame,238);
assert(S.tail(ds.map(x=>({...x,mad:0})),30).issues.length);
console.log('PASS first-only transport, receiver, measured speech, hold='+plan.clock.quiet+'ms; natural settle='+calm.quietMs+'ms; spike and freeze blocked');
const hands=[{frame:22,hands:2,gap:3},{frame:79,hands:2,gap:14},{frame:80,hands:2,gap:18}];
assert(!S.handEvidence(hands,84,24).issues.length);
assert(S.handEvidence(hands.map(x=>({...x,nearFace:1})),84,24).issues.length);
assert(S.handEvidence([],84,24).issues.length);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'test-settle-'));
const ms=[830,1070,1460,1840,2370,2630,3080,3420,3890,4210,4610,5050];
const amp=t=>Math.max(0,...ms.map((c,i)=>(1-Math.abs(c-t)/(65+40*(i%3)))*(.53+.1*(i%5))));
const dry=Float32Array.from({length:4800*24},(_,i)=>.35*amp(i/24+600)*Math.sin(i*2*Math.PI/60));
const wav=Score.wav(dry),src=path.join(tmp,'source.mp4'),voice=path.join(tmp,'voice.wav');
const meta=Score.inspect(wav),score={cast,seconds:6,lines:[{slug:'speaker',start:600,end:5400,on:600+meta.on,off:600+meta.off,take:'v',hash:meta.hash}]};
function probe(delta){
  return {audio:true,samples:Array.from({length:180},(_,i)=>{
    const t=Math.round(i*1000/30);
    return {ms:t,mouths:[[.24,.33,.08,0,.02],[.74,.33,.08,0,.02+.2*amp(t-delta)]]};
  })};
}
async function measure(file,delta){
  const {stdout}=await require('node:util').promisify(require('node:child_process').execFile)(L.ffmpeg(),['-v','error','-i',file,'-map','0:a:0','-ar','24000','-f','f32le','-'],{encoding:'buffer'});
  return {probe:probe(delta),data:new Float32Array(stdout.buffer,stdout.byteOffset,stdout.length/4)};
}
(async()=>{
  fs.writeFileSync(voice,wav);
  const room=Float32Array.from({length:6*24000},(_,i)=>.001*Math.sin(i*.031));
  const mixed=room.map((x,i)=>x+(dry[i-14400]||0)),pcm=Buffer.from(mixed.buffer);
  const output=V.patch(pcm,dry,1,14400,2880);
  for(let i=0;i<mixed.length;i++)assert(Math.abs(output.out.readFloatLE(i*4)-(dry[i-17280]||0)-room[i])<1e-6);
  assert.throws(()=>V.patch(pcm,dry.slice().reverse(),1,14400,2880));
  fs.writeFileSync(tmp+'/mix.wav',Score.wav(mixed));
  require('node:child_process').execFileSync(L.ffmpeg(),['-v','error','-f','lavfi','-i','testsrc2=size=180x320:duration=6:rate=30','-i',tmp+'/mix.wav','-c:v','libx264','-preset','ultrafast','-c:a','aac','-b:a','128k',src]);
  const hash=sha(fs.readFileSync(src));
  for(const delta of [120,-160]){
    const {probe:p,data}=await measure(src,delta);
    const before=A.analyze(p,score,data);assert(before.eligible,JSON.stringify(before));
    assert.equal(before.state,delta<0?'early':'late');
    const result=await V.render(src,voice,score,before,file=>measure(file,delta));
    const r=result.report;
    assert(r.videoIdentical&&r.frames===180&&sha(fs.readFileSync(src))===hash);
    assert.throws(()=>V.validate(before,before,before.offset));
    await assert.rejects(V.render(src,voice,score,{...before,confidence:'low'}));
    console.log('PASS synthetic mouths + encoded audio',JSON.stringify({delta,before:before.offset,confidence:before.confidence,score:before.score,after:r.after.offset,afterScore:r.after.score,afterConfidence:r.after.confidence,fit:r.fits,snr:r.snr,frames:r.frames,videoIdentical:r.videoIdentical}));
    assert.equal(A.analyze(p,score,new Float32Array(data.length)).state,'silent');
    assert.equal(A.analyze({...p,audio:false},score,data).state,'no-track');
    const other=structuredClone(p);other.samples.forEach(x=>{x.mouths[0][4]=x.mouths[1][4];x.mouths[1][4]=0});
    assert.equal(A.analyze(other,score,data).state,'wrong-speaker');
    p.samples.slice(50,65).forEach(x=>x.mouths.pop());
    assert.equal(A.analyze(p,score,data).state,'unknown');
  }
  // Exercise the real selection/correction transaction with synthetic sensor
  // data. Only the Vision observations are simulated, not encoding or remux.
  const Guard=require(root+'/cast-guard'),QA=require(root+'/performance-qa'),Q=require(root+'/motion-review');
  const url=name=>'http://localhost/media/'+name;
  const frame=require('./fixture')(2);fs.writeFileSync(tmp+'/key.png',frame);
  const ctx={mediaDir:tmp,baseUrl:'http://localhost',db:{data:{},save(){}}};
  const api={mediaFileFromUrl:(ctx,u)=>path.join(tmp,path.basename(u)),saveMedia:(ctx,b)=>{
    fs.writeFileSync(tmp+'/fix.mp4',b);return {url:url('fix.mp4')};
  }};
  const shot={episode:1,id:'k',durationSec:6,beat:{line:'测试',cast:['甲','乙'],castIds:['giver','speaker'],speaker:'乙'}};
  const g={id:'raw',state:'ready',episode:1,url:url('source.mp4'),outputHash:hash,quality:{lowPct:8,seconds:6,samples:24,hasAudio:true},
    plan:{seconds:6,projectId:'p',episode:1,people:cast,speech:structuredClone(score),refs:[{id:'pipeline:key',shotId:'k',hash:sha(frame)}]}};
  Object.assign(g.plan.speech.lines[0],{name:'乙',text:'测试'});
  const p={id:'p',shots:[shot],motionStudio:{jobs:[g]},pipeline:{episodes:{1:{}},frames:[{id:'key',ep:1,shotId:'k',url:url('key.png'),outputHash:sha(frame)}]},
    speechStudio:{takes:[{episode:1,id:'v',kind:'voice',actor:'speaker',url:url('voice.wav'),hash:meta.hash,text:'测试'}]}};
  A.measurements=file=>measure(file,120);
  Q.inspect=async()=>g.quality;
  L.inspect=async()=>({hasAudio:true,lines:[{speaker:'乙',offset:0,coverage:1,span:.17,risks:[]}],flags:[]});
  Guard.verify=async(file,ref,j)=>{
    const {probe:p,data}=await measure(file,120);
    const sync=A.analyze(p,j.plan.speech,data);
    const analysis={sync,version:S.version,end:{issues:[]},spikes:[],issues:S.decision(sync,6)};
    const scan={frames:180,edges:[],flashes:[]},look={status:'screened',stop:false};
    return {source:Guard.binding(j),analysis,issues:analysis.issues,scan,look,version:Guard.version,token:sha([Guard.version,scan,look,analysis])};
  };
  const motion=require(root+'/motion').create(api);
  const call=(action,extra={})=>motion.endpoint(ctx,{},p,{action,jobId:'raw',projectId:'p',episode:1,confirm:true,...extra});
  await call('motionIntegrity');
  const token=g.integrity.token;
  assert.throws(()=>call('motionCorrect',{token:'stale'}));
  assert.throws(()=>call('motionSelect',{reviewed:true,speechReviewed:true}));
  const original=sha(g),fixed=await call('motionCorrect',{token});
  assert.equal(sha(g),original);assert(!fixed.selected&&fixed.correction.after.offset===0);
  assert.throws(()=>call('motionCorrect',{token}));
  const saved=JSON.parse(JSON.stringify(p)).motionStudio.jobs[1],gate=QA.inspect(saved,shot);
  assert(!gate.approved&&gate.level==='check');
  call('motionSelect',{jobId:fixed.id,reviewed:true,listened:true,speechReviewed:true,reviewToken:gate.token});
  assert(QA.inspect(p.motionStudio.jobs[1],shot).approved);
  saved.plan.speech.lines[0].on+=20;
  assert(!Guard.accepts(saved));
  console.log('PASS synthetic sensors: motionIntegrity → motionCorrect → persisted candidate → explicit motionSelect; stale, repeated, altered and raw selections blocked');
  console.log('PASS background sample invariance before AAC, unmatched stem, no-track, silence, occlusion, wrong speaker, non-improving candidate blocked');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
