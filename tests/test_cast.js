'use strict';
const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=process.argv[2]?path.resolve(process.argv[2]):fs.existsSync(path.join(__dirname,'offline-backend.js'))?__dirname:path.resolve(__dirname,'../app/offline');
const B=require(path.join(dir,'offline-backend.js')), D=require(path.join(dir,'role-director.js'));
const sleep=n=>new Promise(resolve=>setTimeout(resolve,n));
const tiny=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const fake=x=>Buffer.concat([tiny,Buffer.from(x)]);
const baseNames=['云甲','云乙','云丙'];
async function run() {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roles-test-'));
  const configPath=path.join(tmp,'conf.json');
  let ai,backend,port,img=[],peak=0,inflight=0,scanFail=true,badNext=false,badWho='',delay=12,segments=0,requests=0,external=0;
  const native=global.fetch;
  global.fetch=(url,opts)=>{
    if(new URL(url).hostname!=='127.0.0.1') {external++;throw Error('external request');}
    return native(url,opts);
  };
  try{
    ai=http.createServer(async(req,res)=>{
      const parts=[];for await(const b of req) parts.push(b);
      const body=JSON.parse(Buffer.concat(parts));
      requests++;
      const json=x=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(x));};
      if(req.url==='/v1/chat/completions'){
        let out={};
        if(body.messages[0].content.startsWith('ROLE_SEGMENT')){
          segments++;
          const txt=body.messages.at(-1).content;
          if(scanFail && txt.split('本段：').at(-1).includes('故障标记')){res.writeHead(503);res.end();return;}
          const rows=[];
          const add=(name,identity,aliases=[],confidence=.97)=>rows.push({name,evidence:name,identity,bio:identity,appearance:'合成设定',outfits:['夜班制服'],aliases,confidence});
          if(txt.includes('首章标记')){add('云甲','领航员',['小甲']);for(let i=0;i<10;i++) add('舟'+i,'乘客'+i);add('同名星','医生');}
          if(txt.includes('次章标记')){add('小甲','领航员');add('同名星','乐手');}
          if(txt.includes('末章标记')) {add('末章客','守塔者');add('待核人','旅人',[],.4);}
          out={characters:rows};
        }else if(body.messages[0].content.startsWith('ROLE_INTENT')){
          out={targets:['虚构目标'],angles:['正面','编造角度'],outfits:['编造服装'],reset:true};
        }
        json({choices:[{message:{content:JSON.stringify(out)}}]});return;
      }
      if(req.url==='/v1/images/generations'){
        inflight++;peak=Math.max(peak,inflight);
        img.push(body);const n=img.length;
        const fail=badNext || badWho && body.prompt.includes(badWho);
        badNext=false;
        await sleep(delay);inflight--;
        if(fail){res.writeHead(502);res.end();return;}
        json({data:[{b64_json:fake('synthetic-'+n).toString('base64')}]});return;
      }
      res.writeHead(404);res.end();
    });
    await new Promise(r=>ai.listen(0,'127.0.0.1',r));
    const baseUrl='http://127.0.0.1:'+ai.address().port+'/v1';
    const cfg={drama:{mode:'confirm'},text:{baseUrl,model:'synthetic-text'},image:{baseUrl,model:'synthetic-image',editMode:'json'}};
    const configure=()=>fs.writeFileSync(configPath,JSON.stringify(cfg));configure();
    const start=async()=>{backend=await B.startOfflineBackend({port:0,configPath,userDataDir:tmp});port=backend.ctx.baseUrl;assert.notEqual(backend.port,38217);};
    await start();
    const post=async(where,body,expected=200)=>{
      const r=await fetch(port+where,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const j=await r.json();assert.equal(r.status,expected,'endpoint '+where+' '+(j.msg||''));return j.obj;
    };
    const seed=(ready=true,sourceText='')=>{
      const plan=B.normalizeDramaPlan({title:'合成项目',synopsis:'合成摘要',characters:baseNames.map(name=>({name})),shots:[{title:'测试镜头',script:'云甲进门',imagePrompt:'测试画面'}]},'标题',1);
      const p=B.createDramaProject(cfg,plan,sourceText);
      if(ready) p.assets.character.forEach((a,i)=>{
        const name='anchor-'+i+'.png';
        fs.writeFileSync(path.join(backend.ctx.mediaDir,name),fake(baseNames[i]));
        a.url=port+'/media/'+name;a.status='ready';
      });
      const db=backend.ctx.db;
      db.data.dramas[p.id]=p; db.data.dramaSessions[106]={projectId:p.id,stage:'cover',plan,sourceText};db.save();
      return p.id;
    };
    let pid=seed(),state;
    const p=()=>backend.ctx.db.data.dramas[pid];
    const chat=async(message)=>{const x=await post('/agent/chat',{agentId:106,message});assert.equal(backend.ctx.db.data.dramaSessions[106].stage,'cover');return x.message;};
    const call=async(action='open',extra={},code=200)=>{
      const x=await post('/drama/roles',{action,projectId:pid,planId:state?.plan?.id,rev:state?.rev,bookId:state?.summary?.book?.id,...extra},code);
      if(code===200) state=x; return x;
    };
    const wait=async(kind='plan')=>{
      for(let n=0;n<650;n++){await call();if(!state.summary.busy)return state.summary[kind];await sleep(12);}
      throw Error('timeout at '+kind);
    };
    const preview=async(spec)=>{await call('preview',{spec});return state.summary.plan;};
    const spec={all:true,base:false,mode:'fill',angles:['正面','左侧','右侧','右侧'],outfits:['日常装','职业装'],combine:'cross'};
    const redraw={...spec,mode:'redraw'};
    const x=p();
    for(let i=3;i<1209;i++) x.characters.push({slug:'fixture-'+i,name:'测试客'+i,review:i>=147});
    await call();
    const text='场'.repeat(363000);
    x.roleSource={text,kind:'original',complete:true};
    x.studio.book={id:'book',digest:D.hash(text),complete:true,state:'failed',length:text.length,...D.splitBook(text,3000)};
    x.studio.book.chunks.forEach((part,i)=>part.state=i<116?'success':'failed');
    x.shots=[{id:'synthetic',episode:1,confirmed:true,castIds:x.characters.slice(0,2).map(c=>c.slug),outfitByActor:{[x.characters[0].slug]:'作业服'}}];
    const startTime=Date.now();
    const big={all:true,angles:['正面','左侧','右侧']};
    await preview(big);
    console.log('candidates',state.characters.length,'review',state.summary.review,'bases',state.slots.length,'segments',state.summary.book.total,'failed',state.summary.book.failed,'jobs',state.summary.plan.total,'external',external,'ms',Date.now()-startTime);
    if(!state.casting){assert.equal(state.summary.plan.total,4833);return;}
    assert.equal(state.summary.book.completed,116);
    assert.deepEqual(D.parse('只给云甲、云乙每人两套衣服',x.characters).ids,x.characters.slice(0,2).map(c=>c.slug));
    const doneBefore=JSON.stringify(x.studio.book.chunks.slice(0,116));
    await chat('只重试失败段');await wait('book');
    assert.equal(segments,5);assert.equal(state.summary.book.completed,121);
    assert.equal(JSON.stringify(x.studio.book.chunks.slice(0,116)),doneBefore);
    console.log('retry segments=5 untouched=116 complete=121');
    const ids=x.characters.slice(0,3).map(c=>c.slug);
    assert.equal(state.plan.jobs.length,6);
    const legacy={id:'historical',projectId:pid,state:'preview',issues:[],spec:{all:true},jobs:Array.from({length:4833},()=>({status:'waiting'}))};
    x.studio.plan=legacy;
    await call();assert.equal(state.plan.jobs.length,0);
    for(const a of ['confirm','resume','retry','cancel'])await call(a,{},409);
    for(const m of ['确认','继续','确认角色计划：historical','重试角色失败项','先整理人物关系，别生图','本集要哪些演员'])await chat(m);
    assert.equal(img.length,0);assert.equal(legacy.state,'preview');
    await assert.rejects(()=>B.generateDramaCharacters(backend.ctx,cfg,x,{}),/按本集重算/);
    const previous=x.shots;x.shots=[];
    x.docs.script=[];await preview(big);assert.equal(state.plan.jobs.length,0);
    x.shots=previous;
    console.log('legacy direct rejected; no evidence queue=0');
    await call('cast',{ids:[ids[0]],grade:'S',include:true});
    await preview({all:true,base:true,smart:true});
    assert.equal(state.plan.jobs.length,5);assert.equal(state.plan.calls,3);
    assert(x.studio.savedPreviews.some(q=>q.jobs.length===4833));
    console.log('legacy blocked; selected=2 smart=2 bases reused + 1 outfit × 3 angles =5 queue=3 calls before confirmation=0');
    const specific={...spec,all:false,ids};
    await preview({...specific,budget:1});await call('confirm',{},409);
    await preview({...specific,limit:5});await call('confirm',{},409);
    await preview({...specific,limit:5,batch:2});assert.equal(state.plan.jobs.length,5);await call('confirm',{},409);
    await preview(specific);assert.equal(state.plan.jobs.length,18);assert.equal(state.plan.cost,null);
    await call('confirm',{windowId:'wrong'},409);
    x.episodeCount=2;await call('confirm',{episode:2},409);
    await call('open',{episode:2});assert.equal(state.casting.ids.length,0);await call();
    assert.equal(img.length,0);
    badNext=true;
    await Promise.all([call('confirm'),call('confirm')]);await wait();
    assert.equal(img.length,18);assert.equal(state.summary.plan.failed,1);
    await call('retry');await wait();assert.equal(img.length,19);assert.equal(state.summary.plan.success,18);
    await preview(specific);assert.equal(state.plan.calls,0);
    cfg.image.bodyTemplate={prompt:'{prompt}'};configure();
    await preview({...specific,mode:'redraw'});assert(state.plan.issues.some(s=>s.includes('参考图')));
    await call('confirm',{},409);delete cfg.image.bodyTemplate;configure();
    await preview({...specific,mode:'redraw'});x.shots[0].time='later';await call('confirm',{},409);
    console.log('18 confirmed once; retry=1 reuse=18; budget, split, model, window, episode and stale checks PASS');
    const sample={characters:[]},C=require(path.join(dir,'casting'));
    const mention=(name,identity,start,aliases=[],event='出场')=>({name,identity,aliases,confidence:.98,outfits:[],evidence:{quote:name,start,event,critical:event==='动作',relation:event==='动作'?'师徒':''}});
    const items=[mention('星岚','领航员',1,['小岚'],'动作'),mention('小岚','领航员',2),mention('星岚','乐师',3),mention('某医生','门诊',4),mention('某医生','门诊',5),mention('众人','',6),mention('小狗','',7),mention('钥匙','',8),mention('远客','',9,[],'提及')];
    for(let i=0;i<2;i++)D.align(sample,items,'digest');
    assert.equal(sample.characters.length,8);assert.equal(sample.characters[0].evidence.length,2);
    sample.studio={};const rows=C.roster(sample,1).rows;
    assert(rows.some(r=>r.grade==='S'&&r.conflict&&r.edges.length));assert(!rows.some(r=>r.selected));
    assert.equal(rows.filter(r=>r.kind==='临时').length,2);
    const c=x.characters[0];c.evidence=sample.characters[0].evidence;
    await call('split',{slug:c.slug,evidenceKey:c.evidence[0].key});assert.equal(x.characters.length,1210);
    await call('undoIdentity');assert.equal(x.characters.length,1209);
    assert.equal(external,0);
    console.log('PASS identity, evidence, overlap, split undo, external=0');
    const activePlan=x.studio.plan;
    activePlan.boot='obsolete';activePlan.state='paused';
    await call('resume',{},409);assert.equal(activePlan.state,'expired');
    const beforeCalls=img.length;
    await preview({...specific,mode:'redraw',limit:4,batch:1});
    await call('confirm',{checked:state.plan.id});await wait();
    assert.equal(img.length-beforeCalls,4);
    await preview({ids:ids.slice(0,2),combine:'pairs',pairs:[{slug:ids[0],outfit:'甲服',angle:'左侧'},{slug:ids[1],outfit:'乙服',angle:'正面'}]});
    assert.equal(state.plan.jobs.length,2);assert.equal(state.plan.jobs[0].look.outfit,'甲服');
    await chat('只补第1集主角的侧面');await call();
    assert.equal(state.plan.jobs.length,1);assert.equal(state.plan.jobs[0].look.angle,'左侧');
    assert.equal(img.length-beforeCalls,4);
    console.log('expired boot blocked; confirmed split=4 only');
    if(process.env.VV_UI){
      const {chromium}=require(process.env.PW);
      const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
      try{
        const page=await browser.newPage({viewport:{width:365,height:820}});
        page.setDefaultTimeout(5000);
        await page.route('**/*',route=>route.request().url().startsWith(port+'/')?route.continue():route.abort());
        await page.goto(port+'/drama/roles/health');
        await page.setContent('<html><body></body></html>');
        await page.evaluate(u=>window.__vicvicApiBase=u,port);
        await page.addScriptTag({path:path.join(process.env.VV_UI,'role-studio-ui.js')});
        await page.evaluate(id=>window.VicRoles.open(id),pid);
        await page.locator('[data-act=smart]').waitFor();
        assert.equal(await page.locator('#list .role').count(),10);
        assert(await page.locator('dialog').evaluate(n=>n.scrollWidth<=n.clientWidth));
        await page.screenshot({path:'chrome-narrow.png'});
        await page.locator('#query').fill('云乙');
        await page.locator('#list .role').click();
        await page.locator('#grade').selectOption('A');
        await page.locator('[data-act=include]').click();
        await page.waitForTimeout(350);
        await page.locator('[data-act=tab][data-key=cast]').click();
        await page.locator('[data-act=smart]').click();
        await page.locator('#batch [data-act=confirm]').click();
        await page.waitForTimeout(1700);
        assert.equal(x.studio.plan.state,'complete');
        await page.locator('[data-act=tab][data-key=qa]').click();
        assert((await page.locator('#body').innerText()).includes('待视觉比对'));
        console.log('PASS Chromium 365px: 10 visible, filter grade preview confirm QA');
      }finally{await browser.close();}
    }
  }finally{
    global.fetch=native;
    if(backend) await backend.close();
    if(ai) await new Promise(r=>ai.close(r));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error('FAIL',e.name,e.code||'',e.stack.match(/test_cast\.js:\d+:\d+/)?.[0]||'',e.name==='TimeoutError'?'timeout':e.message.slice(0,100));process.exitCode=1;});
