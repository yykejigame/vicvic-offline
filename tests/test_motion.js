'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const Backend=require(dir+'/offline-backend'),Transport=require(dir+'/motion-transport'),QA=require(dir+'/motion-review');
const {compose,sha}=require(dir+'/motion-plan'),png=require('./fixture');
const profile={model:'wan3.0-video',provider:'generic',baseUrl:'http://127.0.0.1:1',motionAdapter:'wan3',
  supportsBase64:true,supportsLastFrame:true,submitPath:'/v1/videos/generations',pollPath:'/v1/videos/generations/{id}',
  submitBody:{model:'{model}',input:{prompt:'{prompt}',media:[{type:'first_frame',url:'{imageUrl}'}]},parameters:{}},pollIntervalMs:2000};
const cap=Transport.capability(profile);
assert(cap.ok&&cap.pairs);
assert(!Transport.capability({...profile,supportsBase64:false}).ok);
assert(!Transport.capability({...profile,supportsLastFrame:false}).pairs);
assert(!Transport.capability({...profile,model:'unknown'}).ok);
assert(!Transport.capability({...profile,extraBody:{n:2}}).ok);
const a={name:'甲',slug:'a',anchor:'x',outfit:'蓝',end:{side:'左',prop:'碗'}};
const plan=compose({plan:{actors:[a]}},{plan:{actors:[{...a,end:{side:'左',prop:'笔'}}]}},{seconds:8,camera:'follow'},cap);
assert(plan.prompt.includes('触桌')&&plan.prompt.includes('捏起黑笔')&&plan.beats.at(-1).end===8);
assert.throws(()=>compose({},{},{seconds:8,beats:[{start:0,end:2,action:'坐下'},{start:3,end:8,action:'站起'}]},cap));
assert.throws(()=>compose({},null,{ambient:'file:///private/photo.jpg'},cap));
assert.throws(()=>compose({},null,{seconds:-1},cap));
const synthetic=rows=>QA.review({width:720,height:1280,seconds:4,fps:30,samples:rows,detections:[]},4);
assert.equal(synthetic(Array.from({length:16},(_,i)=>[(i+1)/4,8,1,2])).lowPct,100);
assert.equal(synthetic(Array.from({length:16},(_,i)=>[(i+1)/4,15,9,21])).lowPct,0);
assert.deepEqual(synthetic([[1,7,2,1],[2,70,50,80]]).jumps,[2]);
console.log('PASS timing / cap limits / prop continuity / static push vs motion / cut detection');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-motion-')),cfg=path.join(tmp,'test.json');
fs.writeFileSync(cfg,JSON.stringify({drama:{mode:'confirm'},video:profile}));
const real=global.fetch;
let server,posts=0,polls=0,downloads=0,offline=false,body,mode='async';
const clip=Buffer.alloc(16384,33);clip.write('ftyp',4);
global.fetch=async(url,options={})=>{
  const u=new URL(url);
  if(u.origin===server.ctx.baseUrl)return real(url,options);
  assert.equal(u.origin,profile.baseUrl);
  if(u.pathname==='/result'){
    downloads++;return new Response(clip,{headers:{'content-type':'video/mp4'}});
  }
  if(options.method==='POST'){
    posts++;body=JSON.parse(options.body);
    if(mode==='uncertain')throw Error('synthetic dropped receipt');
    if(mode==='failed')return new Response('',{status:429});
    return Response.json({status:'submitted',id:'test-task'},{status:202});
  }
  assert.equal(options.method,'GET');assert.equal(u.pathname,'/v1/videos/generations/test-task');polls++;
  if(offline)throw Error('connection interrupted');
  return Response.json({status:'succeeded',id:'test-task',output:{video_url:profile.baseUrl+'/result'}});
};
async function call(action,data={},expected=200){
 const r=await fetch(server.ctx.baseUrl+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,projectId:'s',episode:1,...data})});
 const answer=await r.json();assert.equal(r.status,expected,answer.msg);return answer.obj;
}
async function idle(j){
 for(let i=0;i<70;i++){
   const item=await call('motionStatus',{jobId:j.id});
   if(['ready','hold','failed'].includes(item.state))return item;
   await new Promise(done=>setTimeout(done,100));
 }
 throw Error('local test deadline');
}
const start=()=>Backend.startOfflineBackend({configPath:cfg,userDataDir:tmp,port:0});
(async()=>{
  server=await start();
  const {ctx}=server,{db,mediaDir}=ctx;
  const s=db.data.dramas.s={id:'s',title:'测试',episodeCount:2,shots:[],assets:{image:[],clip:[]}};
  db.data.dramaSessions[106]={projectId:'s',stage:'shots',plan:{}};
  db.data.lastProjectScope={id:'s',ep:1};
  for(let i=1;i<=3;i++){
    const episode=i===3?2:1;
    s.shots.push({id:'s'+i,episode});
    fs.writeFileSync(path.join(mediaDir,i+'.png'),png(i));
    s.assets.image.push({id:'i'+i,episode,status:'ready',url:ctx.baseUrl+'/media/'+i+'.png',groupKey:'s'+i});
  }
  const before=sha(s.assets);
  const {sources}=await call('motionList');assert.equal(sources.length,2);
  const d={modelKey:'default',seconds:8,resolution:'720P',first:sources[0].id,last:sources[1].id,mode:'pair'};
  const preview=(draft=d,status=200)=>call('motionPreview',{draft},status);
  const commit=(token,code=200,extra={})=>call('motionGenerate',{token,accept:true,confirm:true,...extra},code);
  await preview({...d,last:'frame:i3'},409);
  await preview({...d,last:d.first},409);
  await preview({...d,seconds:90},409);
  const old=await preview(),next=await preview();assert.equal(posts,0);
  await commit(old.token,409);
  await commit(next.token,409,{windowId:'different'});
  await commit(next.token,409,{confirm:false});
  fs.writeFileSync(path.join(mediaDir,'2.png'),png(4));await commit(next.token,409);
  fs.writeFileSync(path.join(mediaDir,'2.png'),png(2));
  const {token}=await preview();
  offline=true;
  const job=await commit(token);
  await commit(token,409);
  assert.equal(posts,1);assert.equal(body.parameters.duration,8);assert.equal(body.parameters.audio,false);
  assert.deepEqual(body.input.media.map(m=>m.type),['first_frame','last_frame']);
  for(let i=0;i<2;i++)assert.equal(body.input.media[i].url,'data:image/png;base64,'+png(i+1).toString('base64'));
  assert(!JSON.stringify(body).includes('127.0.0.1'));
  assert(!JSON.stringify(job).includes('base64')&&!JSON.stringify(job).includes('test-task'));
  const held=await idle(job);assert(held.canResume);assert.equal(posts,1);
  assert.equal(polls,1);assert.equal(downloads,0);
  await server.close();server=await start();offline=false;
  assert.equal((await call('motionList')).jobs[0].state,'hold');assert.equal(posts,1);
  await call('motionRefresh',{jobId:job.id,confirm:true});
  const ready=await idle(job);
  assert.equal(ready.state,'ready');assert.equal(posts,1);assert.equal(polls,2);assert.equal(downloads,1);
  const range=await fetch(ready.url,{headers:{Range:'bytes=0-63'}});
  assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,64);
  assert.equal((await fetch(ready.url,{headers:{Range:'bytes=20000-'}})).status,416);
  await call('motionSelect',{jobId:job.id,confirm:true},409);
  await call('motionSelect',{jobId:job.id,confirm:true,reviewed:true});
  await commit((await preview()).token,409);assert.equal(posts,1);
  mode='failed';const single=await preview({...d,mode:'first'});
  assert.equal(single.plan.submittedImages,1);
  const f=await idle(await commit(single.token));
  assert.equal(f.state,'failed');assert.equal(posts,2);assert.equal(body.input.media.length,1);
  mode='uncertain';
  const unknown=await idle(await commit((await preview({...d,seconds:6})).token));
  assert(!unknown.canResume&&unknown.state==='hold');
  await commit((await preview({...d,seconds:10})).token,409);assert.equal(posts,3);
  assert.equal(sha(server.ctx.db.data.dramas.s.assets),before);
  assert.equal((await call('motionList',{episode:2})).jobs.length,0);
  console.log('PASS synthetic HTTP: pair bytes / first-only / no text fallback / stale and duplicate / GET-only recovery after restart / uncertain POST blocked / range / episode isolation');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(server)await server.close();fs.rmSync(tmp,{recursive:true,force:true})});
