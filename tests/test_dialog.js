'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),http=require('node:http'),fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const B=require(path.resolve(process.argv[2],'offline-backend'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dialog-ui-'));
let backend,browser,port,baseUrl,external=0,calls=0,fail=true,model='invalid',textCalls=0;
const native=fetch;
global.fetch=(url,opts)=>{
  if(![baseUrl,port].includes(new URL(url).origin)){external++;throw Error('network')}
  return native(url,opts);
};
const ai=http.createServer(async(req,res)=>{
  const parts=[];for await(const chunk of req)parts.push(chunk);
  const b=JSON.parse(Buffer.concat(parts));
  if(req.url.includes('/chat/')){
    textCalls++;
    if(model==='timeout')return;
    const content=model==='invalid'?'{"intent":"confirm"}':JSON.stringify({intent:'viewThenPreview',targets:['云乙'],angles:[],expressions:[],outfits:['西装'],confidence:.99});
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content}}]}));return;
  }
  assert.equal(b.model,'ref-stub');assert(b.image.startsWith('data:image/'));
  calls++;
  if(fail){fail=false;res.writeHead(502);res.end();return}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{b64_json:require('./fixture')(calls+20).toString('base64')}]}));
});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
async function run(){
  await new Promise(r=>ai.listen(0,'127.0.0.1',r));baseUrl='http://127.0.0.1:'+ai.address().port;
  const configPath=path.join(tmp,'cfg.json');
  const cfg={drama:{mode:'confirm'},image:{baseUrl:baseUrl+'/v1',model:'stub',editMode:'json',models:[
    {model:'stub',key:'basic',supportsReference:false},{model:'ref-stub',key:'ref',supportsReference:true}]},text:{baseUrl:baseUrl+'/v1',model:'stub'}};
  fs.writeFileSync(configPath,JSON.stringify(cfg));
  const start=async()=>{backend=await B.startOfflineBackend({configPath,port:0,userDataDir:tmp});port=backend.ctx.baseUrl};
  await start();
  const data=()=>backend.ctx.db.data;
  function seed(n=3,ready=true){
    const names=Array.from({length:n},(_,i)=>['云甲','云乙','云丙'][i]||'云'+i);
    const plan=B.normalizeDramaPlan({title:'合成项目',characters:names.map(name=>({name}))},'标题',1);
    const p=B.createDramaProject(cfg,plan,'');
    p.docs.script=[{episode:1,status:'ready',content:p.characters.map(c=>c.name+'：合成对白').join('\n')}];
    data().dramas[p.id]=p;data().dramaSessions[106]={stage:'cover',plan,projectId:p.id};
    if(ready)p.assets.character.forEach((a,i)=>{fs.writeFileSync(path.join(backend.ctx.mediaDir,i+'.png'),png);a.url=port+'/media/'+i+'.png';a.status='ready'});
    backend.ctx.db.save();return p;
  }
  const post=async(url,b)=>{const r=await fetch(port+url,{method:'POST',body:JSON.stringify(b),headers:{'Content-Type':'application/json'}});assert.equal(r.status,200);return (await r.json()).obj};
  const chat=async message=>{const m=(await post('/agent/chat',{agentId:106,message})).message;assert.equal(data().dramaSessions[106].stage,'cover');return m.meta?.dramaCard?.results||m.content};
  const act=(card,prefix)=>{const a=card.buttons.find(b=>b.label.startsWith(prefix));assert(a,prefix);return a.label+' · '+a.token};
  let p=seed();
  const open=()=>post('/drama/roles',{projectId:p.id,action:'open'});
  const preview=async()=>post('/drama/roles',{projectId:p.id,action:'preview',rev:(await open()).rev,spec:{all:true,outfits:['西装']}});
  const wait=async()=>{for(let i=0;i<150;i++){const a=(await open()).summary;if(!a.busy)return a.plan;await new Promise(r=>setTimeout(r,20))}throw Error('queue timeout')};
  await preview();
  const state=JSON.stringify(p);
  const gallery=await chat('查看角色图');
  assert.equal(gallery.items.length,3);assert.match(gallery.note,/3 项/);assert.equal(JSON.stringify(p),state);
  assert.equal((await chat('就第二个')).items[0].name,'云乙');
  await backend.close();await start();p=data().dramas[p.id];
  assert.equal((await chat('另外两个呢')).items.length,2);
  await chat('就第二个');await chat('只换外套');assert.equal(p.studio.plan.jobs[0].name,'云乙');assert.equal(p.studio.plan.jobs[0].look.outfit,'外套');
  await preview();const id=p.studio.plan.id;
  for(const t of ['先别生成','好了吗','好','继续刚才那个'])await chat(t);
  assert.equal(id,p.studio.plan.id);assert.equal(calls+textCalls,0);
  const prefs=JSON.stringify(data().dramaPrefs);
  const token=act(await chat('查看角色计划'),'使用 ref-stub');
  const next=await chat(token);assert.equal(calls,0);assert.equal(prefs,JSON.stringify(data().dramaPrefs));
  assert.match(await chat(token),/过期/);
  const confirm=act(next,'确认执行');
  await Promise.all([chat(confirm),chat(confirm)]);
  assert.equal((await wait()).failed,1);assert.equal(calls,3);
  await chat(act(await chat('只补失败的'),'确认重试'));assert.equal((await wait()).success,3);assert.equal(calls,4);
  assert.equal(prefs,JSON.stringify(data().dramaPrefs));assert.equal((await chat('查看云乙西装')).items.length,1);
  console.log('PASS 3+3 focus/restart, negative/progress, alternate preview=0, double confirm=3, failed retry=1, preferences unchanged');
  p=seed(11);assert.match(await chat(confirm),/过期/);assert.equal((await chat('查看角色图')).items.length,11);
  assert.equal((await chat('就第十个')).items[0].name,'云9');
  p=seed(3,false);assert.match(await chat('查看角色图'),/还没有/);
  p=seed();await preview();
  const expired=act(await chat('查看角色计划'),'使用 ref-stub');
  data().dramaSessions[106].dialog.actions.find(a=>expired.endsWith(a.token)).expires=Date.now()-1;
  assert.match(await chat(expired),/过期/);
  const invalid=await post('/agent/chat',{agentId:106,message:'生成角色图',dialog:{v:1,type:'view',step:'characters',projectId:p.id}});
  assert.match(invalid.message.content,/失效/);
  const approval=act(await chat(act(await chat('查看角色计划'),'使用 ref-stub')),'确认执行');
  p.studio.plan.createdAt=Date.now()-25*3600000;
  await chat(approval);assert.equal(p.studio.plan.state,'expired');assert.equal(calls,4);
  await preview();
  const original=p.studio.plan.id;
  console.log('PASS expired token, view mismatch, expired approval rejected');
  for(model of ['timeout','invalid','valid']){
    const r=await chat('先看云乙角色图再给云乙换西装');
    if(model==='valid')assert.equal(r.items.length,1);
    else {assert.match(r,/哪位/);assert.equal(p.studio.plan.id,original)}
  }
  assert.equal(textCalls,3);assert.notEqual(p.studio.plan.id,original);assert.equal(calls,4);
  console.log('PASS cross project, 11 results, empty, timeout/invalid no mutation, ordered proposal');
  if(process.env.PW){
    const file=path.join(backend.ctx.mediaDir,'test.mp4');
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=128x96:d=2','-c:v','libx264','-movflags','faststart',file]);
    p.assets.clip=[{title:'合成',url:port+'/media/test.mp4',status:'ready'}];
    browser=await require(process.env.PW).chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
    const page=await browser.newPage({viewport:{width:365,height:780}});page.setDefaultTimeout(6000);
    await page.route('**/*',r=>r.request().url().startsWith(port+'/')?r.continue():r.abort());
    await page.goto(port+'/drama/roles/health');
    await page.setContent('<body><main></main><div><footer data-testid="chat-composer"><div><textarea data-testid="chat-input"></textarea><button data-testid="chat-send-button">发送</button></div></footer></div></body>');
    await page.evaluate(u=>{
      window.__vicvicApiBase=u;location.hash='/chat/agent-drama';
      document.querySelector('button').onclick=async()=>{
        const input=document.querySelector('textarea'),message=input.value;input.value='';
        const res=await fetch('/agent/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({agentId:106,message,dialog:window.VicDialogEnvelope(message)})});
        const main=document.querySelector('main');main.replaceChildren();delete main.dataset.ready;
        window.VicResults(main,(await res.json()).obj.message.meta.dramaCard);
      };
    },port);
    for(const name of ['dialog-ui','offline-drama-ui'])await page.addScriptTag({path:path.resolve(process.argv[3],name+'.js')});
    const step=k=>page.locator('[data-step-key="'+k+'"]').click();
    await step('characters');await page.waitForFunction(()=>document.querySelectorAll('main img').length===3&&[...document.querySelectorAll('main img')].every(i=>i.naturalWidth));
    assert(await page.evaluate(()=>document.querySelector('main').firstElementChild.querySelector('img')!==null));
    await page.locator('main img').first().click();await page.locator('dialog[open] img').waitFor();await page.keyboard.press('Escape');
    await page.getByText('查看角色计划',{exact:true}).click();await page.getByText(/使用 ref-stub/).click();
    await page.getByText(/确认执行/).waitFor();assert.equal(calls,4);
    await step('video');await page.locator('video').waitFor();await page.locator('video').evaluate(v=>v.play());await page.waitForFunction(()=>document.querySelector('video').currentTime>0);
    console.log('PASS Chromium 365px: step > images loaded first > preview > inspect > model preview, video plays');
  }
  assert.equal(external,0);console.log('external=0');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();await backend?.close();ai.closeAllConnections();ai.close();fs.rmSync(tmp,{recursive:true,force:true})});
