const {chromium}=require(process.env.PW);
(async()=>{
 const browser=await chromium.connectOverCDP('http://127.0.0.1:'+process.argv[2]);
 const page=browser.contexts()[0].pages().find(p=>p.url().includes('index.electron.html'));
 if(!page)throw Error('no app page');
 const own='http://127.0.0.1:'+process.argv[3];
 const name=url=>{const u=new URL(url);if(u.hostname==='localhost'&&u.port===process.argv[3])return u.pathname;return u.origin===own?u.pathname.replace(/[0-9]{5,}/g,'N'):u.protocol==='file:'?'file':u.hostname==='127.0.0.1'?'other-loopback':'external'};
 await page.route('**/*',r=>['external','other-loopback'].includes(name(r.request().url()))?r.abort():r.continue());
 const results=new Set();
 page.on('requestfailed',r=>results.add(name(r.url())+' '+r.failure().errorText));
 page.on('response',r=>{if(!r.url().startsWith('file:')||r.status()>=400)results.add(name(r.url())+' '+r.status())});
 const check=()=>page.evaluate(base=>({correctBase:window.__vicvicApiBase===base,failedLabels:(document.body.innerText.match(/加载失败|Failed to load|載入失敗/gi)||[]).length,avatar:[...document.images].filter(i=>i.src.endsWith('/avatar.svg')).map(i=>i.naturalWidth),broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length}),own);
 console.log('initial',await check());
 await page.reload();await page.waitForTimeout(3700);
 console.log('reload',await check(), 'dnsFailures',Array.from(results).filter(x=>x.includes('ERR_NAME')).length);
 const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
 const B=require(path.resolve(process.argv[4]||path.join(__dirname,'../app/offline'),'offline-backend'));
 const png=require('./fixture'),payload=[];
 const tmp=fs.mkdtempSync(path.join(process.env.TMPDIR,'scope-ui-'));
 let server;
 try{
  const home=await check();
  assert(home.correctBase&&home.failedLabels===0&&home.broken===0);
  const configPath=path.join(tmp,'cfg.json'),cfg={drama:{mode:'confirm'},image:{baseUrl:'http://127.0.0.1:1/v1',model:'stub',editMode:'json'}};
  fs.writeFileSync(configPath,JSON.stringify(cfg));
  let calls=0;const local=global.fetch;
  global.fetch=(u,o)=>{
    if(new URL(u).origin==='http://127.0.0.1:1'){
      payload.push(JSON.parse(o.body));calls++;
      return Response.json({data:[{b64_json:png(calls+10).toString('base64')}]});
    }
    if(new URL(u).origin!==server?.ctx.baseUrl)throw Error('blocked');return local(u,o)};
  server=await B.startOfflineBackend({configPath,port:0,userDataDir:tmp});
  const {db,baseUrl,mediaDir}=server.ctx;
  const seed=title=>{
    const plan=B.normalizeDramaPlan({title,characters:[{name:'合成甲'},{name:'合成乙'}]},'',1);
    const p=B.createDramaProject(cfg,plan,'');
    db.data.dramas[p.id]=p;
    db.data.dramaSessions[106]={projectId:p.id,plan,stage:'script'};
    return p;
  };
  const second=seed('合成剧乙'),first=seed('合成剧甲');
  first.assets.character.forEach((x,i)=>{
    const file=i+'.png';
    fs.writeFileSync(path.join(mediaDir,file),png(i));
    x.status='ready';x.url=baseUrl+'/media/'+file;
  });
  first.shots=[{id:'synthetic-shot',episode:1,sceneId:'studio',angle:'正面',framing:'全身'}];
  first.docs.script=[{episode:1,status:'ready',content:'合成甲：开工'}];
  const res=await local(baseUrl+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'open',projectId:first.id})});
  assert.equal(res.status,200);
  first.studio.plan={state:'preview',id:'legacy',projectId:first.id,spec:{all:true},issues:[],jobs:Array.from({length:4833},()=>({status:'waiting'}))};
  for(let i=2;i<1209;i++) first.characters.push({name:'候选'+i,slug:'candidate-'+i,review:i>=147});
  await page.route(own+'/**',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(!/^\/(?:agent\/(?:chat|history|drama)|drama\/|media\/)/.test(u.pathname))return route.continue();
    const resp=await route.fetch({url:baseUrl+u.pathname+u.search,headers:{...req.headers(),origin:'null'}});
    if(u.pathname==='/drama/roles')return route.fulfill({response:resp,json:JSON.parse((await resp.text()).replaceAll(baseUrl,own))});return route.fulfill({response:resp});
  });
  page.setDefaultTimeout(8000);
  page.on("pageerror",e=>console.log("ui",e.message.slice(0,90)));
  const visit=async()=>{await page.evaluate(id=>location.hash='/drama/'+id+'/characters',first.id);await page.waitForTimeout(1100)};
  await visit();
  await page.screenshot({path:process.env.BASELINE?'native-old.png':'native-new.png'});
  await page.locator('[data-testid=drama-character-card]').first().waitFor();
  if(process.env.BASELINE){console.log('PASS baseline cards',await page.locator('[data-testid=drama-character-card]').count());await server.close();process.exit(0)}
  const atlas=page.locator('[data-vic-atlas]');
  assert.equal(await atlas.locator('.atlas .card').count(),9);
  assert.equal(await atlas.locator('.atlas img').count(),0);
  const exportSheet=async (name)=>{
    await page.evaluate(()=>{
      window.exported=null;
      if(window.exportHook)return;
      window.exportHook=true;
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=async function(){
        if(!this.download||!this.href.startsWith('blob:'))return click.call(this);
        const blob=await (await fetch(this.href)).blob();
        const bmp=await createImageBitmap(blob);
        window.exported={name:this.download,size:blob.size,width:bmp.width,height:bmp.height};
      }
    });
    await atlas.locator('[data-act=export]').click();
    await page.waitForFunction(()=>!!window.exported,null,{timeout:6000});
    const x=await page.evaluate(()=>window.exported);
    console.log('PNG',x);
    assert(x.name.includes(name)&&x.width===1800&&x.height===1150&&x.size>2000);
  };
  await exportSheet('草稿');
  await atlas.locator('#pose').selectOption('行走');
  await atlas.locator('#emotion').selectOption('微笑');
  await atlas.locator('#editboard summary').click();
  await atlas.locator('#b-outfit').fill('蓝外套');
  await atlas.locator('#b-upper').fill('蓝色短外套');
  await atlas.locator('#b-hair').fill('短发');
  for(let i=0;i<5;i++)await atlas.locator('#color'+i).fill('#3344'+(10+i));
  await atlas.locator('[data-act=design]').click();
  await atlas.getByText(/已保存 · 未生成/).waitFor();
  assert.equal(calls,0);
  await atlas.locator('[data-act=fill]').click();
  await page.waitForTimeout(700);console.log("state",first.studio.plan?.calls,await page.locator("#vv-role-host #msg").allTextContents());
  await page.locator('#batch [data-act=confirm]').waitFor();
  assert.equal(first.studio.plan.calls,9);assert.equal(calls,0);
  await page.locator('[data-act=confirm]').click();
  await page.waitForTimeout(2000);
  assert.equal(first.studio.plan.state,'complete');
  assert.equal(calls,9);assert.equal(new Set(payload.map(x=>x.prompt)).size,9);
  for(const b of payload)assert.equal(b.image,'data:image/png;base64,'+png(0).toString('base64'));
  await page.locator('[data-act=close]').click();
  await atlas.getByText(/9\/9/).first().waitFor();
  await page.waitForTimeout(400);
  assert.equal(await atlas.locator('.atlas img').count(),9);
  assert.equal(await atlas.locator('.atlas img').evaluateAll(nodes=>new Set(nodes.map(x=>x.src)).size),9);
  assert(payload.every(b=>['蓝色短外套','短发','行走','微笑','#334410'].every(k=>b.prompt.includes(k))));
  await atlas.locator('.sheet').scrollIntoViewIfNeeded();
  await page.screenshot({path:'native-filled.png'});
  await exportSheet('选用版本');
  await atlas.locator('#suit').selectOption('默认服装');
  assert.equal(await atlas.locator('.atlas img').count(),0);
  await atlas.locator('[data-act=combo]').click();
  assert.equal(await atlas.locator('.trio img').count(),3);
  page.once('dialog',e=>e.accept());
  await atlas.locator('[data-act=compose]').click();
  await atlas.getByText(/人工指定/).first().waitFor();
  await page.setViewportSize({width:365,height:820});
  await atlas.locator('.sheet').scrollIntoViewIfNeeded();
  await page.screenshot({path:'native-narrow.png'});
  const metrics=await atlas.locator('.sheet').evaluate(n=>[n.clientWidth,n.scrollWidth]);
  console.log('mobile',metrics);assert(metrics[0]>0&&metrics[1]<=metrics[0]+1);
  await page.setViewportSize({width:1280,height:920});
  await atlas.locator('img').first().evaluate(n=>n.decode());
  await page.reload();await atlas.getByText(/9\/9/).first().waitFor();
  assert.equal(await atlas.locator('.atlas img').count(),9);
  await atlas.locator('[data-act=zoom]').click();
  await atlas.locator('.sheet.enlarged').waitFor();
  await atlas.locator('[data-act=choose]').nth(1).click();
  assert.equal(await atlas.locator('.atlas img').count(),0);
  await atlas.locator('[data-act=choose]').first().click();
  assert.equal(await atlas.locator('.atlas img').count(),9);
  console.log('PASS native 9/9, distinct URLs and prompts, exact reference bytes, 1209 rows paged');
  await page.evaluate(id=>location.hash='/drama/'+id,second.id);
  await page.locator('[data-testid=scope-continue]').first().click();
  await page.locator('textarea[data-testid="chat-input"]').first().waitFor();
  console.log('PASS continue');
  await server.close();process.exit(0);
 }finally{
   if(server)await server.close();
   fs.rmSync(tmp,{recursive:true,force:true});
 }
 process.exit(0);
})().catch(e=>{console.error(e.name,e.message.slice(0,260),e.stack.split('\n').find(x=>x.includes('.js:')));process.exit(1)});
