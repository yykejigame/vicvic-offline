const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const B=require(path.resolve(process.argv[2],'offline-backend'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dialog-'));
let backend,calls=0,images=0;
const local=fetch;
global.fetch=async(u,o)=>{
 if(new URL(u).origin==='http://127.0.0.1:1'){
   const payload=JSON.parse(o.body);
   assert.equal(payload.model,'reference-stub');assert(payload.image.startsWith('data:image/'));
   const imageNo=++images;
   await new Promise(r=>setTimeout(r,20));
   return Response.json({data:[{b64_json:require('./fixture')(imageNo+10).toString('base64')}]});
 }
 if(!backend||new URL(u).origin!==backend.ctx.baseUrl){calls++;throw Error('no network')}return local(u,o)};
(async()=>{
 const configPath=path.join(tmp,'config.json');
 const cfg={drama:{mode:'confirm'},image:{baseUrl:'http://127.0.0.1:1/v1',model:'stub',editMode:'json',models:[
   {model:'stub',key:'basic',supportsReference:false},{model:'reference-stub',key:'ref',supportsReference:true}]}};
 fs.writeFileSync(configPath,JSON.stringify(cfg));
 backend=await B.startOfflineBackend({configPath,userDataDir:tmp,port:0});
 const {db,baseUrl,mediaDir}=backend.ctx;
 const plan=B.normalizeDramaPlan({title:'合成项目',characters:['云甲','云乙','云丙'].map(name=>({name}))},'标题',1);
 const p=B.createDramaProject(cfg,plan,'');
    p.docs.script=[{episode:1,status:'ready',content:p.characters.map(c=>c.name+'：合成对白').join('\n')}];
 db.data.dramas[p.id]=p;
 p.sourceText='合成原著';
 p.assets.image=[0,1].map(i=>({status:'ready',groupKey:p.shots[i]?.id,url:baseUrl+'/media/'+i+'.png'}));
 const similar=B.createDramaProject(cfg,{...plan,title:'合成项目：续篇'},'');
 db.data.dramas[similar.id]=similar;
 const sess=db.data.dramaSessions[106]={stage:'video',plan,projectId:p.id};
 p.assets.character.forEach((a,i)=>{fs.writeFileSync(path.join(mediaDir,i+'.png'),require('./fixture')(i));a.url=baseUrl+'/media/'+i+'.png';a.status='ready'});
 const post=async(url,b)=>{const r=await fetch(baseUrl+url,{method:'POST',body:JSON.stringify(b),headers:{'Content-Type':'application/json'}});assert.equal(r.status,200);return (await r.json()).obj};
 const state=await post('/drama/roles',{projectId:p.id,action:'open'});
 await post('/drama/roles',{action:'preview',rev:state.rev,projectId:p.id,spec:{all:true,outfits:['西装']}});
 const other=B.normalizeDramaPlan({title:'测试乙',characters:[{name:'测试员'},{name:'临时工'}]},'',1);
 const b=B.createDramaProject(cfg,other,'保留');db.data.dramas[b.id]=b;
 db.data.dramaSessions[106]={stage:'script',plan:other,projectId:b.id};
 const before=JSON.stringify(b);
 const shots=JSON.stringify(p.shots);
 const count=Object.keys(db.data.dramas).length;
 const stateFor=windowId=>post('/drama/session/state',{windowId});
 const go=(projectId,windowId='default')=>post('/drama/session/switch',{projectId,windowId});
 const jobs=()=>p.studio.plan.jobs;
 const oldPlan=p.studio.plan.id;
 const chat=async(message,data={})=>(await post('/agent/chat',{agentId:106,message,...data})).message;
 await go(p.id);
 const s=db.data.dramaSessions['project:'+p.id+':1'];
 s.stage='video';p.reviewShots=Object.fromEntries(p.shots.slice(0,2).map(x=>[x.id,true]));
 const input='继续梳理这个项目，角色重新生成，多个角色、多套衣服';
 const result=m=>m.meta?.dramaCard?.results;
 const first=await chat(input,{dialog:{v:1,type:'input'}});
 console.log(JSON.stringify({input,stage:s.stage,jobs:jobs().length,old:p.studio.plan.id===oldPlan,card:!!result(first),alerts:(first.content.match(/不支持参考图/g)||[]).length,book:p.studio.book?.state,images,calls}));
 if(process.argv[3]==='old'){assert.equal(jobs().length,3);return}
 assert.equal(p.studio.plan.total,54);
 assert.equal((result(first).note.match(/不支持参考图/g)||[]).length,1);
 for(const text of ['接着梳理之前这部剧，角色重新生成，多个角色、多套衣服','继续这个项目，重新给多角色做多服装','前面那部剧继续，各角色换几套造型，先看看']){
   const prev=p.studio.plan.id;
   const msg=await chat(text);const card=result(msg);console.log(text,card?.decision?.total,msg.content.slice(0,70));
   assert.notEqual(prev,p.studio.plan.id);assert.equal(p.studio.plan.total,54);assert.equal(card.decision.total,24);assert.equal(card.editor.ids.length,3);
 }
 const act=(m,label)=>{const a=result(m).buttons.find(x=>x.label.startsWith(label));assert(a,label);return a.label+' · '+a.token};
 await chat('每套正面');assert.equal(jobs().length,6);
 const model=act(await chat('查看角色计划'),'改用');
 const six=await chat(model);assert.equal(p.studio.plan.modelKey,'ref');
 const expired=act(six,'确认执行');
 const eighteen=await chat('每套正面、侧面、背面');
 assert.equal(result(eighteen).decision.total,18);
 const confirm=act(eighteen,'确认执行');
 await chat(expired);await chat('好');await chat('继续');
 assert.equal(images,0);assert.equal(s.stage,'video');
 await Promise.all([chat(confirm),chat(confirm)]);
 for(let i=0;i<150&&p.studio.plan.state==='running';i++)await new Promise(r=>setTimeout(r,40));
 assert.equal(images,18);assert.equal(p.studio.plan.state,'complete');
 await go(b.id);await go(p.id);
 assert.equal(JSON.stringify(b),before);assert.equal(calls,0);
 for(let i=0;i<11;i++){const x=B.createDramaProject(cfg,{...plan,title:'合成剧'+i},'');db.data.dramas[x.id]=x}
 const items=(await post('/drama/list',{})).items;assert(items.length>8);assert.equal(items[0].id,p.id);
 assert(result(await chat('列出全部历史短剧')).catalog);
 assert.match((await chat('打开合成剧')).content,/请选择/);
 await chat('打开《测试乙》第1集');assert.equal((await stateFor()).projectId,b.id);
 await chat('继续上次创作');assert.equal((await stateFor()).projectId,b.id);
 const total=Object.keys(db.data.dramas).length;await chat('新建短剧');assert.equal(Object.keys(db.data.dramas).length,total);
 console.log('PASS catalog='+items.length+' keyboard/legacy=54 model=ref angles=18 beforeConfirm=0 afterDuplicate=18 B=unchanged external=0');
 await chat('打开《合成项目》第1集，重新给多角色做多服装');
 assert.equal((await stateFor()).projectId,p.id);assert.equal(p.studio.plan.total,54);
 const partial=result(await chat('只给云甲和云乙换三套服装，保留脸型'));
 assert.equal(p.studio.plan.total,54);assert.equal(partial.decision.total,24);assert.equal(partial.editor.ids.length,2);
 const hold=p.studio.plan.id;
 await chat('不要重新生成多角色多套衣服');assert.equal(hold,p.studio.plan.id);
 await chat('取消');assert.equal(p.studio.plan.state,'cancelled');
 const stale=(await stateFor()).epoch;
 await go(b.id);
 await chat('继续这个项目，重新给多角色做多服装',{expectedEpoch:stale});
 assert.equal(JSON.stringify(b),before);assert.equal(images,18);
 console.log('PASS explicit episode + change, 2 × 3, negation, cancel, stale epoch');
})().finally(async()=>{if(backend)await backend.close();fs.rmSync(tmp,{recursive:true,force:true})});
