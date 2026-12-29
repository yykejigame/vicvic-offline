'use strict';
// One offline HTTP repair transaction, with a generated test pattern and an in-process
// transport stub. No untrusted URL is contacted and no credentials are loaded.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const exec=require('node:child_process').execFileSync;
const root=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const api=require(root+'/offline-backend'),Lab=require(root+'/scene-lab'),P=require(root+'/seam-planner'),{sha}=require(root+'/motion-plan');
const png=require('./fixture'),ff=require(root+'/dialogue-review').ffmpeg();
if(process.env.SIGNED_RESOURCES)process.resourcesPath=path.resolve(process.env.SIGNED_RESOURCES);
else require(root+'/motion-review').inspect=async()=>({samples:16,seconds:4,height:640,width:360,lowPct:0,jumps:[]});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'single-take-')),host='http://127.0.0.1:1';
const profile={model:'wan3.0-video',provider:'generic',baseUrl:host,motionAdapter:'wan3',supportsBase64:true,submitPath:'/v1/videos/generations',pollPath:'/v1/videos/generations/{id}',
 submitBody:{model:'{model}',input:{prompt:'{prompt}',media:[{type:'first_frame',url:'{imageUrl}'}]},parameters:{}},pollIntervalMs:2000};
const original=global.fetch;
let srv,posts=0,hold=false;
const frame={
 cast:[{slug:'a',name:'甲',voice:'自然'},{slug:'b',name:'乙',voice:'轻快'}],sender:0,receiver:1,prop:'钥匙',goal:'交接',scene:'厅',style:'日光',episode:1,edition:'edition'
};
const v={ep:1,id:'edition',roster:frame.cast},text='正文';
const p={id:'prod',episodeCount:1,shots:[{episode:1,index:1,id:'shot',beat:{castIds:['a','b'],scene:'厅'}}],sourceText:text,pipeline:{source:sha(text),episodes:{1:v},rev:0,rehearsals:[]}};
async function post(action,extra={},code=200){
 const response=await original(srv.ctx.baseUrl+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:p.id,episode:1,windowId:'proof17',id:'base',action,...extra})});
 const data=await response.json();assert.equal(response.status,code,data.msg);return data.obj;
}
async function finish(id){
 for(let i=0;i<250;i++){
   const q=(await post('pipelineLabState')).find(t=>t.id===id);
   if(q?.status!=='running')return q;
   await new Promise(r=>setTimeout(r,100));
 }
 throw Error('timeout');
}
(async()=>{
 fs.writeFileSync(path.join(tmp,'offline-config.json'),JSON.stringify({video:profile,image:{baseUrl:host,model:'stub',editMode:'json'}}));
 srv=await api.startOfflineBackend({userDataDir:tmp,port:0});
 const ctx=srv.ctx,db=ctx.db.data;
 db.dramas[p.id]=p;db.lastProjectScope={id:p.id,ep:1};
 function asset(name,bytes){
    fs.writeFileSync(path.join(ctx.mediaDir,name),bytes);
    return {url:ctx.baseUrl+'/media/'+name,outputHash:sha(bytes),mime:'image/png'};
 }
 const parent={id:'base',number:1,ep:1,status:'ready',source:'local',calls:[],setup:frame,frames:[1,2,3].map(n=>asset('s'+n+'.png',png(n))),
   videos:[1,2,3].map(n=>asset('m'+n+'.mp4',Buffer.from('synthetic-'+n))),reel:asset('screen.mp4',Buffer.from('screen')),
   plan:Lab.direct(frame,{line:'是谁的钥匙？',motivation:'询问',reaction:'疑惑'})};
 p.pipeline.rehearsals.push(parent);parent.audit={stamp:P.stamp(p,parent),redo:[2]};
 const before=sha(parent);
 const clip=path.join(tmp,'local.mp4');
 exec(ff,['-nostdin','-loglevel','error','-f','lavfi','-i','testsrc2=duration=4:size=360x640:rate=30','-c:v','libx264','-threads','1','-pix_fmt','yuv420p',clip]);
 global.fetch=async(url,opts={})=>{
   const target=new URL(url);assert.equal(target.origin,host);
   if(opts.method==='POST'){
     posts++;const req=JSON.parse(opts.body);
     assert.equal(req.parameters.duration,4);assert.equal(req.input.media.length,1);
     if(hold)throw Error('mock unavailable');
     return Response.json({status:'succeeded',id:'mock',url:host+'/clip'});
   }
   assert.equal(target.pathname,'/clip');return new Response(fs.readFileSync(clip),{headers:{'Content-Type':'video/mp4'}});
 };
 const cfg={shot:2,mode:'video',note:'交出一次，避免第二次抓取'};
 const start=t=>({token:t.token,confirm:true,acceptBudget:true});
 await post('pipelineLabRedoPreview',{...cfg,shot:4},409);
 await post('pipelineLabRedoPreview',{...cfg,episode:2},409);
 const t=await post('pipelineLabRedoPreview',cfg);
 assert.deepEqual([t.cap.text,t.cap.images,t.cap.videos,t.cap.seconds],[0,0,1,4]);
 assert.equal(posts,0);
 await post('pipelineLabStart',start(t),409);
 await post('pipelineLabRedo',{...start(t),confirm:false},409);
 await post('pipelineLabRedo',{...start(t),windowId:'different'},409);
 assert.equal(posts,0);
 const child=await post('pipelineLabRedo',start(t));const done=await finish(child.id);
 assert.equal(done.status,'ready',done.problem);
 await post('pipelineLabRedo',start(t),409);
 const record=p.pipeline.rehearsals.at(-1);
 assert.equal(posts,1);assert.equal(record.calls.length,1);
 assert.equal(sha(parent),before);assert.deepEqual(record.frames,parent.frames);
 assert.deepEqual(record.videos[0],parent.videos[0]);assert.deepEqual(record.videos[2],parent.videos[2]);assert.notEqual(record.videos[1].outputHash,parent.videos[1].outputHash);
 const twice=await post('pipelineLabRedoPreview',cfg);await post('pipelineLabRedo',start(twice),409);
 const stale=await post('pipelineLabRedoPreview',{...cfg,note:'静止机位'});p.pipeline.rev++;
 await post('pipelineLabRedo',start(stale),409);assert.equal(posts,1);
 hold=true;
 const retry=await post('pipelineLabRedoPreview',{...cfg,note:'仅合成异常测试'});
 const uncertain=await post('pipelineLabRedo',start(retry));
 assert.equal((await finish(uncertain.id)).status,'hold');
 assert.equal(posts,2);assert.equal(sha(parent),before);
 console.log('PASS one-take HTTP: isolated 0 text/0 image/1 video, retained neighbours, bad windows/duplicates/expired tickets blocked, hold no retry; external=0');
})().catch(e=>{console.error(e.stack?.slice(0,500));process.exitCode=1}).finally(async()=>{global.fetch=original;if(srv)await srv.close();fs.rmSync(tmp,{recursive:true,force:true})});
