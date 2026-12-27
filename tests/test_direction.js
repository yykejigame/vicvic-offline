'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict'),png=require('./fixture');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'../app/offline')),B=require(dir+'/offline-backend'),C=require(dir+'/casting');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-')),configPath=path.join(tmp,'cfg.json');
const cfg={drama:{mode:'confirm'},image:{baseUrl:'http://127.0.0.1:1/v1',provider:'gemini',model:'stub',editMode:'json'}};
fs.writeFileSync(configPath,JSON.stringify(cfg));
let fail=false;let server,calls=[];
const real=fetch;
global.fetch=async(u,o)=>{
 if(new URL(u).origin===server.ctx.baseUrl)return real(u,o);
 assert.equal(new URL(u).origin,'http://127.0.0.1:1');
 calls.push(JSON.parse(o.body));
 if(fail)return new Response("",{status:500});return Response.json({data:[{b64_json:png(10+calls.length).toString('base64')}]});
};
(async()=>{
 server=await B.startOfflineBackend({port:0,userDataDir:tmp,configPath});
 const {ctx}=server,{db,mediaDir,baseUrl}=ctx;
 const plan=B.normalizeDramaPlan({title:'合成',characters:['甲君','乙君','丙君','丁君'].map(name=>({name}))},'',1);
 const p=B.createDramaProject(cfg,plan,'');p.episodeCount=2;
 db.data.dramas[p.id]=p;db.data.dramaSessions[106]={projectId:p.id,plan,stage:'script'};
 p.assets.character.forEach((a,i)=>{fs.writeFileSync(path.join(mediaDir,i+'.png'),png(i));a.url=baseUrl+'/media/'+i+'.png';a.status='ready'});
 const key=require(dir+'/role-studio').key;
 const roles=p.characters.slice(0,3);
 p.shots=[{id:'a',imagePrompt:'两人交谈'},{id:'b',imagePrompt:'人物侧视'}];
 async function request(action,args={},status=200){
   const r=await fetch(baseUrl+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,projectId:p.id,episode:1,shotId:'a',...args})});
   const b=await r.json();assert.equal(r.status,status,b.msg);return b.obj;
 }
 await request('open');
 let n=8;
 for(const c of roles){
   const t=p.studio.slots[key(c.slug)];
   for(const angle of ['正面','全身']){
     const look={angle,outfit:'蓝衫',expression:'平静',pose:'站立'},k=key(c.slug,look),v='v'+(++n);
     fs.writeFileSync(path.join(mediaDir,v+'.png'),png(n));
     p.studio.slots[k]={key:k,slug:c.slug,look,selected:v,versions:[{id:v,anchorId:t.selected,status:'success',url:baseUrl+'/media/'+v+'.png',mime:'image/png'}]};
   }
   for(const sh of p.shots)(sh.roleRefs??=[]).push({slug:c.slug,key:t.key,version:t.selected});
 }
 const draft={actors:roles.map(c=>({slug:c.slug})),sceneKey:'A',layout:'窗左桌右',axis:'同侧'};
 if(process.env.VV_FIXTURE){
   for(const sh of p.shots)sh.roleRefs.pop();
   db.data.lastProjectScope={id:p.id,ep:1};db.save();
   fs.cpSync(mediaDir,path.join(process.env.VV_FIXTURE,'offline-media'),{recursive:true});
   fs.writeFileSync(path.join(process.env.VV_FIXTURE,'offline-db.json'),JSON.stringify(db.data));
   console.log('fixture ready');return;
 }
 const preview=(d=draft,shotId='a',code=200)=>request('directionPreview',{draft:d,shotId},code);
 const generate=(token,shotId='a',code=200)=>request('directionGenerate',{token,shotId,confirm:true,accept:true},code);
 const one=await preview({...draft,actors:draft.actors.slice(0,1)});assert.equal(one.plan.parts.length,2);
 await preview({...draft,actors:[...draft.actors,draft.actors[0]]},'a',409);
 await preview({...draft,actors:[{...draft.actors[0],faceKey:'bad'}]},'a',409);
 const trio=await preview();assert.equal(trio.plan.parts.length,6);assert.equal(calls.length,0);
 await generate(one.token,'a',409);
 await request('directionGenerate',{windowId:'other',token:trio.token,confirm:true},409);
 const candidate=await generate(trio.token);await generate(trio.token,'a',409);
 const parts=calls[0].contents[0].parts;
 assert.equal(parts.length,7);assert(!/127\.0|\/Users\//.test(parts[0].text));
 assert.deepEqual(parts.slice(1).map(x=>require('crypto').createHash('sha256').update(Buffer.from(x.inline_data.data,'base64')).digest('hex')),trio.plan.parts.map(x=>x.hash));
 assert.equal(p.assets.image.filter(x=>x.url===candidate.url).length,0);
 const pair={...draft,actors:draft.actors.slice(0,2),masterId:candidate.id,axis:'越轴'};
 const second=await preview(pair,'b');assert.equal(second.plan.parts.length,5);assert(second.plan.warnings.includes('越轴'));
 assert.equal((await preview({...pair,jump:true},'b')).plan.warnings[0],'明确跳切 · 越轴');
 assert.equal((await preview({...pair,sceneKey:'B'},'b')).plan.warnings.length,0);
 fail=true;await generate((await preview(pair,'b')).token,'b',409);
 assert((await request('directionList')).shots[1].failed);
 fail=false;await generate((await preview(pair,'b')).token,'b');assert.equal(calls.length,3);
 await request('directionAdopt',{candidate:candidate.id});assert.equal(p.assets.image.find(x=>x.groupKey==='a').url,candidate.url);
 const next=await preview({...draft,layout:'桌左'});
 await request('directionSave',{token:next.token,confirm:true});
 assert((await request('directionList')).shots[1].review);
 console.log('PASS one/two/three, exact bytes, capacity, stale refs, cross-window, duplicate, scene, jump, retry, candidate/adopt, review');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(server)await server.close();fs.rmSync(tmp,{recursive:true,force:true})});
