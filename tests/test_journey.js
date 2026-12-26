const {chromium}=require(process.env.PW);
(async()=>{
 const browser=await chromium.connectOverCDP('http://127.0.0.1:'+process.argv[2]);
 const page=browser.contexts()[0].pages().find(p=>p.url().includes('index.electron.html'));
 if(!page)throw Error('no app page');
 const own='http://127.0.0.1:'+process.argv[3];
 const name=url=>{const u=new URL(url);return u.origin===own?u.pathname.replace(/[0-9]{5,}/g,'N'):u.protocol==='file:'?'file':u.hostname==='127.0.0.1'?'other-loopback':'external'};
 await page.route('**/*',r=>['external','other-loopback'].includes(name(r.request().url()))?r.abort():r.continue());
 const results=new Set();
 page.on('requestfailed',r=>results.add(name(r.url())+' '+r.failure().errorText));
 page.on('response',r=>{if(!r.url().startsWith('file:')||r.status()>=400)results.add(name(r.url())+' '+r.status())});
 const check=()=>page.evaluate(base=>({correctBase:window.__vicvicApiBase===base,failedLabels:(document.body.innerText.match(/加载失败|Failed to load|載入失敗/gi)||[]).length,avatar:[...document.images].filter(i=>i.src.endsWith('/avatar.svg')).map(i=>i.naturalWidth),broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length}),own);
 console.log('initial',await check());
 await page.reload();await page.waitForTimeout(3700);
 console.log('reload',await check(), 'dnsFailures',Array.from(results).filter(x=>x.includes('ERR_NAME')).length);
 const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
 const B=require(path.resolve(process.argv[4] || './work/build_app/offline','offline-backend'));
 const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR,'scope-ui-'));
 let server;
 try{
  const home=await check();
  assert(home.correctBase&&home.failedLabels===0&&home.broken===0);
  const configPath=path.join(tmp,'cfg.json'),cfg={drama:{mode:'confirm'},image:{baseUrl:'http://127.0.0.1:1/v1',model:'stub',editMode:'json',models:[
   {model:'stub',key:'basic',supportsReference:false},{model:'reference-stub',key:'ref',supportsReference:true}]}};
  fs.writeFileSync(configPath,JSON.stringify(cfg));
  const local=global.fetch;
  let images=0;
  global.fetch=async(u,o)=>{
    if(new URL(u).origin==='http://127.0.0.1:1'){
      assert(JSON.parse(o.body).image.startsWith('data:image/'));images++;
      return Response.json({data:[{b64_json:require('./fixture')(images+10).toString('base64')}]});
    }
if(new URL(u).origin!==server?.ctx.baseUrl)throw Error('blocked');return local(u,o)};
  server=await B.startOfflineBackend({configPath,port:0,userDataDir:tmp});
  const {db,baseUrl,mediaDir}=server.ctx;
  const seed=title=>{
    const plan=B.normalizeDramaPlan({title,characters:[{name:'合成甲'},{name:'合成乙'},{name:'合成丙'}]},'',1);
    const p=B.createDramaProject(cfg,plan,'');
    p.docs.script=[{episode:1,status:'ready',content:p.characters.map(c=>c.name+'：开工').join('\n')}];
    db.data.dramas[p.id]=p;
    db.data.dramaSessions[106]={projectId:p.id,plan,stage:'video'};
    return p;
  };
  const first=seed('合成剧甲'),second=seed('合成剧乙');
  second.assets.character.forEach((x,i)=>{
    const file=i+'.png';
    fs.writeFileSync(path.join(mediaDir,file),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'));
    x.status='ready';x.url=baseUrl+'/media/'+file;
  });
  await page.route(own+'/**',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(!/^\/(?:agent\/(?:chat|history|drama)|drama\/|media\/)/.test(u.pathname))return route.continue();
    const resp=await route.fetch({url:baseUrl+u.pathname+u.search,headers:{...req.headers(),origin:'null'}});
    return route.fulfill({response:resp});
  });
  page.setDefaultTimeout(4500);
  const post=async b=>(await (await fetch(baseUrl+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...b,projectId:second.id})})).json()).obj;
  const state=await post({action:'open'});
  await post({action:'preview',rev:state.rev,spec:{all:true,outfits:['西装']}});

  second.sourceText='合成原著';
  const saved=db.data.dramaSessions[106];
  for(let i=0;i<11;i++)seed('测试项目'+i);
  db.data.dramaSessions[106]={projectId:first.id,stage:'script',plan:B.normalizeDramaPlan(first,'',1)};
  db.data.dramaSessions['project:'+second.id+':1']=saved;
  const before=JSON.stringify(first);
  await page.evaluate(()=>location.hash='/chat/agent-drama');
  const input=page.locator('textarea[data-testid="chat-input"]').first();
  const open=page.locator('#vv-drama-steps').getByText(/全部历史项目/);
  await open.waitFor();
  await page.locator("#vv-drama-steps").getByText("新建短剧",{exact:true}).click();
  assert.equal(await input.inputValue(),"新建故事：");await input.fill("");
  assert.equal(Object.keys(db.data.dramas).length,13);
  const list=page.locator('dialog.vv-shelf');
  await page.route(own+'/drama/list',r=>r.abort(),{times:1});
  await open.click();await list.getByText(/重试/).click();
  await list.locator('.vv-project').first().waitFor();
  assert.equal(await list.locator('.vv-project').count(),13);
  await list.locator('input').fill('无匹配');await list.getByText('没有匹配的短剧').waitFor();
  await list.getByText('清除').click();
  await list.locator('input').fill(second.title);
  await list.screenshot({path:'catalog.png'});
  await list.getByText('继续制作').click();
  await page.locator('.vv-ep').filter({hasText:second.title}).first().waitFor();
  page.on("response",async r=>{if(r.url().endsWith("/agent/chat")){const x=(await r.json()).obj?.message?.meta?.dramaCard?.results;console.log("card",x?.decision?.total,"editor",!!x?.editor,"action",r.request().postDataJSON().dialog?.type)}});
  const send=async text=>{await input.fill(text);await input.press('Enter')};
  await send('继续梳理这个项目，角色重新生成，多个角色、多套衣服，每套正面');
  const card=page.locator('.vv-edit').last();
  await card.getByText(/预计 6 项/).waitFor();
  assert.equal(((await card.innerText()).match(/不支持参考图/g)||[]).length,1);
  await card.screenshot({path:'wardrobe.png'});
  await card.locator("input[type=checkbox]").last().uncheck();
  await card.getByText("用现有角色重新预览").click();
  await card.getByText(/预计 4 项/).waitFor();
  await card.locator("input[type=checkbox]").last().check();
  await card.getByText("用现有角色重新预览").click();
  await card.getByText(/预计 6 项/).waitFor();
  await card.getByText(/改用 reference-stub/).click();
  await card.getByText(/确认执行 6/).waitFor();
  await send('每套正面、侧面、背面');
  await card.getByText(/确认执行 18/).waitFor();
  assert.equal(images,0);await card.screenshot({path:'eighteen.png'});
  await card.getByText(/确认执行 18/).click();
  for(let i=0;i<100&&images<18;i++)await page.waitForTimeout(50);
  assert.equal(images,18);
  for(const target of [first,second]){
    await open.click();await list.locator('input').fill(target.title);
    await list.getByText('继续制作').click();
    await page.locator('.vv-ep').filter({hasText:target.title}).first().waitFor();
  }
  assert.equal(JSON.stringify(first),before);
  console.log('PASS Electron catalog 13 retry/empty/clear → keyboard 6 alert=1 → model → angles 18 → confirm images=18 → switch and return, B unchanged');
 }finally{
   if(server)await server.close();
   fs.rmSync(tmp,{recursive:true,force:true});
 }
 process.exit(0);
})().catch(e=>{console.error(e.name,e.stack.slice(0,550));process.exit(1)});
