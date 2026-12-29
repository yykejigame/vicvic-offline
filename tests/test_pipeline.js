'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline'));
const B=require(dir+'/offline-backend'),E=require(dir+'/episode-plan'),cut=require(dir+'/pipeline-cut'),{sha}=require(dir+'/motion-plan'),png=require('./fixture');
const raw='卷首介绍\r\n第一章 逆风\r\n'+Array.from({length:80},(_,i)=>'第'+i+'次，许澄拉住缆绳。林遥问：“为什么不走？”风突然停了，灯却还亮着。').join('\r\n')+'\r\n第二章 下雨\r\n'+'来客走进巷子。谁在屋里？灯忽然熄灭。'.repeat(23);
const b='Chapter 1: Orbit\n'+'陆舟打开了蓝色舱门。控制台突然亮起！谁在回应？'.repeat(26)+'\nchapter 2: Ashes\n行星依旧安静。';
const p=E.preview(raw);
assert(p.chapter.index===1&&p.chapter.chars>2000);
assert(p.hooks.every(h=>raw.slice(h.start,h.end)===h.text));
assert(!p.rows.some(r=>/卷首介绍|来客/.test(r.text)));
const q=E.preview(b,{total:300});
assert(q.hooks.every(h=>!raw.includes(h.text)));
assert.equal(E.chapters('无标题').length,1);
assert.equal(E.chapters('序言\n'+Array.from({length:120},(_,k)=>'第'+(k+1)+'章\n'+'小船出发。'.repeat(600)).join('\n')).length,121);
assert.throws(()=>E.preview('只有一个情节。'));
assert.throws(()=>E.preview(b,{range:[-1,12]}));
assert.throws(()=>E.schedule(180,23,[4,8]));
assert.throws(()=>E.schedule(300,38,[5,8]));
for(const x of [p,q]){
 assert.equal(x.map[0].seconds,5);
 assert.equal(x.map.at(-1).end,x.total);
 assert(x.map.every((m,i)=>!i||m.start===x.map[i-1].end));
 assert.equal(new Set(x.hooks.map(h=>h.id)).size,3);
}
console.log('PASS chapters: preface + 120, CRLF, manual bounds, 3 hooks; schedules 23/180 and 38/300');
function script(plan){
 return {goal:'阻力',question:'何去何从',payoff:'灯亮',style:'自然光',cast:[{name:'许澄',look:'青年，蓝衬衫',voice:'沉稳'}],
 shots:plan.map(m=>({source:m.source,cast:['许澄'],scene:'渡口',start:'离岸'+m.number+'米',action:'向前迈一步',end:'前进到'+(m.number+1)+'米',speaker:m.number%2?'许澄':'',line:m.number%2?'回来！':''}))};
}
let doc=script(p.map);
assert.equal(E.validate(doc,p).errors.length,0);
doc.shots[0].line='慢'.repeat(35);doc.shots[1].speaker='别的小说';doc.shots[2].source=99999;
assert.equal(E.validate(doc,p).errors.length,3);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vic-pipeline-')),host='http://127.0.0.1:1';
const profile={model:'wan3.0-video',provider:'generic',baseUrl:host,motionAdapter:'wan3',supportsBase64:true,supportsDialogue:true,
 submitPath:'/v1/videos/generations',pollPath:'/v1/videos/generations/{id}',submitBody:{input:{media:[{type:'first_frame'}]}}};
const cfg=path.join(tmp,'offline-config.json');
fs.writeFileSync(cfg,JSON.stringify({drama:{mode:'confirm'},text:{baseUrl:host,model:'synthetic'},image:{baseUrl:host,model:'synthetic',editMode:'json'},video:profile}));
const start=()=>B.startOfflineBackend({userDataDir:tmp,port:0});
const native=global.fetch;
let server,text=0,img=0,vid=0,projectId,episode=1,plan=p;
global.fetch=async(url,o={})=>{
 const u=new URL(url);
 assert.equal(u.origin,host);
 if(u.pathname.endsWith('/chat/completions')){
   text++;
   assert(!o.body.includes('卷首介绍')&&!o.body.includes('行星依旧'));
   const content=JSON.stringify(script(plan.map));
   return new Response('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
 }
 if(u.pathname.includes('/images/')){
   img++;
   return Response.json({data:[{b64_json:png(img).toString('base64')}]});
 }
 vid++;throw Error('unexpected video POST');
};
async function call(action,params={},code=200,endpoint='/drama/roles'){
 const r=await native(server.ctx.baseUrl+endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,windowId:'test1',projectId,episode,...params})});
 const ans=await r.json();assert.equal(r.status,code,ans.msg);return ans.obj;
}
(async()=>{
 server=await start();
 const other=(await call('pipelineImport',{title:'轨道',text:b,confirm:true})).projectId;
 const before=sha(server.ctx.db.data.dramas[other]);
 const imported=await call('pipelineImport',{title:'合成渡口',text:raw,confirm:true});
 projectId=imported.projectId;
 assert.notEqual(other,projectId);
 assert.equal((await call('pipelineImport',{title:'合成渡口',text:raw,confirm:true})).projectId,projectId);
 await call('switch',{},200,'/drama/session/switch');
 const one=await call('pipelineSample');
 assert.equal(one.plan.digest,p.digest);
 await call('pipelineWrite',{token:one.token,confirm:false},409);
 await call('pipelineWrite',{projectId:other,token:one.token,confirm:true},409);
 assert.equal(text+img+vid,0);
 const write=await call('pipelineWrite',{token:one.token,confirm:true});
 assert.deepEqual(write.errors,[]);
 await call('pipelineWrite',{token:one.token,confirm:true},409);
 assert.equal(text,1);
 let view=await call('pipelineList');
 const old={id:view.draft.id,rev:view.rev,confirm:true};
 const broken=structuredClone(view.draft.doc);broken.shots[0].speaker='游客';
 const updated=await call('pipelineCheck',{...old,doc:broken});
 assert(updated.errors.length);
 await call('pipelineLock',old,409);
 await call('pipelineLock',{...old,rev:updated.rev},409);
 const restored=await call('pipelineCheck',{...old,rev:updated.rev,doc:view.draft.doc});
 await call('pipelineLock',{...old,rev:restored.rev});
 await call('pipelineLock',{...old,rev:restored.rev},409);
 view=await call('pipelineList');
 assert.equal(view.tasks.length,23);
 const id=view.tasks[0].id;
 const pending=await call('pipelineFramePreview',{shotId:id});
 assert.equal(img,0);
 const pic=await call('pipelineFrame',{token:pending.token,confirm:true});
 await call('pipelineFrame',{token:pending.token,confirm:true},409);
 assert.equal(img,1);
 const motion=await call('pipelineMotionPreview',{shotId:id});
 assert.equal(motion.plan.refs[0].hash,pic.outputHash);
 const beats=motion.plan.beats,spoken=motion.plan.speech.lines[0];
 assert.equal(beats.length,4);
 assert.equal(beats[1].start,Math.floor(spoken.on/100)/10);
 assert.equal(beats[1].end,Math.ceil(spoken.off/100)/10);
 assert.deepEqual(beats.map(x=>x.end),[beats[1].start,beats[2].start,4.4,5]);
 assert.equal(motion.plan.speech.lines[0].name,'许澄');
 assert.equal(motion.plan.speech.mode,'native');
 assert(!motion.plan.prompt.includes('拖把'));
 await call('pipelineMotionPreview',{shotId:view.tasks[1].id,first:'pipeline:'+pic.id},409);
 await call('pipelineCut',{confirm:true,rev:(await call('pipelineList')).rev},409);
 await server.close();server=await start();
 assert.equal((await call('pipelineList')).tasks[0].frames.length,1);
 const more=await call('pipelineSample',{index:2,total:300});
 plan=more.plan;
 const second=await call('pipelineWrite',{token:more.token,confirm:true});
 const result=await call('pipelineLock',{id:second.id,rev:(await call('pipelineList')).rev,confirm:true});
 assert.equal(result.episode,2);
 episode=2;
 await call('switch',{},200,'/drama/session/switch');
 const info=await call('pipelineList');
 assert.equal(info.tasks.length,38);
 assert(!info.tasks[0].frames.length);
 await call('pipelineFramePreview',{shotId:id},409);
 assert.equal(sha(server.ctx.db.data.dramas[other]),before);
 assert.equal(vid,0);
 console.log('PASS HTTP: import, dedup, scoped draft save, stale, 2 episodes, native speech beats + deceleration, restart, missing cut blocked; external=0');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(server)await server.close();fs.rmSync(tmp,{recursive:true,force:true})});
