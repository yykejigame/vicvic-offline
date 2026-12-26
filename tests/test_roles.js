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
    plan.episodeScript=p.characters.map(c=>c.name+'：合成对白').join('\n');p.docs.script=[{episode:1,status:'ready',content:p.characters.map(c=>c.name+'：合成对白').join('\n')}];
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
    const see=()=>state.slots.filter(t=>t.look);
    const cmd='请为全部角色生成日常装、职业装，每套各拍正面、左侧、右侧三个角度，保留身份，不含基础照';
    for(const msg of ['查看角色图','只看人物，不要生成或重绘','角色好了吗','不要重绘角色','取消']) await chat(msg);
    assert.equal(img.length,0);
    assert.equal(requests,0);
    await chat(cmd);await call();
    assert.equal(state.summary.plan.total,18);assert.equal(state.summary.plan.reuse,0);
    assert.equal(state.plan.spec.reset,false);
    await chat('确认');await chat('查看角色计划');assert.equal(img.length,0);
    const stale=state.plan.id;
    await chat('取消角色计划');await call();assert.equal(state.summary.plan.cancelled,18);
    await preview(spec);await call('confirm',{planId:stale},409);
    await call('confirm',{projectId:'wrong'},409);
    const token=state.plan.id;
    await Promise.all([call('confirm'),call('confirm')]);
    let result=await wait();
    assert.equal(token,result.id);assert.equal(result.success,18);
    assert.equal(img.length,18);assert.equal(peak,2);
    for(const x of img){
      const who=baseNames.find(n=>x.prompt.includes(n));assert(who);
      assert.equal(x.image,'data:image/png;base64,'+fake(who).toString('base64'));
      assert(!/127\.0\.0\.1|localhost|file:\/\/|\/Users/.test(JSON.stringify(x)));
    }
    assert.equal(see().length,18);
    console.log('PASS HTTP cover: queries/negation/preview=0; all=18, anchors=18/18, concurrency=2, duplicate confirmation=0');
    result=await preview(spec);assert.equal(result.reuse,18);
    await call('confirm');assert.equal((await wait()).state,'noop');assert.equal(img.length,18);
    const selected=see()[0];
    await call('select',{slug:selected.slug,key:selected.key,version:selected.selected});
    await call('bind',{shotId:state.shots[0].id,ids:[selected.slug]});
    await chat('重绘关键帧：测试镜头');
    const frame=p().assets.image[0];assert(frame?.url);
    assert.equal(frame.meta.roleRefs[0].version,selected.selected);
    assert.equal(img.length,19);assert(img.at(-1).image.startsWith('data:image/'));
    await preview(redraw);assert.equal(state.summary.plan.redraw,18);
    await chat('确认角色计划：'+state.plan.id);result=await wait();assert.equal(result.success,18);
    assert.equal(img.length,37);assert(see().every(t=>t.versions.length===2));
    assert(state.shots[0].stale);assert.equal(frame.url,p().assets.image[0].url);
    await call('select',{slug:selected.slug,key:selected.key,version:selected.selected});
    assert.equal(see()[0].selected,selected.selected);assert(!state.shots[0].stale);
    const one={ids:[selected.slug],mode:'fill',combine:'pairs',pairs:[{...selected.look},{outfit:'晚礼服',angle:'背面'}]};
    const part=await preview(one);assert.equal(part.reuse,1);assert.equal(part.create,1);
    await call('confirm');await wait();assert.equal(img.length,38);
    await preview(spec);cfg.image.size='512x512';configure();await call('confirm',{},409);
    assert.equal((await preview(spec)).reuse,0);
    delete cfg.image.size;cfg.image.supportsReference=false;configure();
    result=await preview(redraw);assert(result.pending>0);await call('confirm',{},409);assert.equal(img.length,38);
    delete cfg.image.supportsReference;configure();
    console.log('PASS precise fill=18 reused + partial=1/2; forced=18 new versions; restore and stale frame; stale model and unsupported blocked');
    await chat('只给云甲、云乙重绘角色正面，保留身份，不要重设形象');await call();
    assert.equal(state.summary.plan.people,2);assert.equal(state.plan.spec.reset,false);
    assert.equal(state.summary.plan.total,2);
    await chat('重绘角色多套服装多角度');await call();assert(state.summary.plan.pending>0);
    await chat('全员多套服装多角度，分别生成');await call();assert(state.summary.plan.total<30);
    await preview(redraw);badNext=true;
    await call('confirm');result=await wait();assert.equal(result.failed,1);assert.equal(result.success,17);
    const failed=state.plan.jobs.find(j=>j.status==='failed');
    await call('retry',{key:failed.key});result=await wait();assert.equal(result.success,18);
    await preview(redraw);delay=80;await call('confirm');await call('pause');await sleep(155);
    await call();assert.equal(state.summary.plan.state,'paused');const n=img.length;
    await sleep(100);assert.equal(img.length,n);
    await call('resume');await sleep(20);await call('cancel');result=await wait();
    assert(result.cancelled>0);assert.equal(result.success+result.cancelled,18);
    await preview(redraw);
    // Durable crash boundary: a running request is uncertain; waiting requests must not restart on launch.
    const q=p().studio.plan;q.state='running';q.jobs[0].status='running';q.jobs[1].status='success';
    backend.ctx.db.save();const before=img.length;
    await backend.close();await start();await sleep(30);assert.equal(img.length,before);
    await call();assert.equal(state.summary.plan.state,'interrupted');assert.equal(state.summary.plan.failed,1);
    delay=1;await call('resume');result=await wait();assert.equal(result.failed,1);
    assert.equal(img.length-before,16);await call('retry');assert.equal((await wait()).success,18);
    console.log('PASS pair planning; retry one; pause/resume/cancel; restart with persisted in-flight state: zero startup jobs, 16 resumed, 1 explicit retry');
    pid=seed(false); await call();
    badWho='云乙';result=await preview(spec);assert.equal(result.total,3);
    const startAt=img.length;await call('confirm');result=await wait();
    assert.equal(result.success,2);assert.equal(result.failed,1);
    for(const x of img.slice(startAt).filter(b=>b.image)) assert(!x.prompt.includes('云乙'));
    badWho='';await call('retry');assert.equal((await wait()).success,3);
    await preview(spec);await call('confirm',{},409);
    for(const t of state.slots)await call('approve',{key:t.key,version:t.selected,slug:t.slug});
    await preview(spec);await call('confirm');assert.equal((await wait()).success,18);
    const oldSlot=state.slots.find(t=>!t.look);
    await preview({ids:[oldSlot.slug],mode:'redraw',base:true});await call('confirm');await wait();
    assert(img.at(-1).image);assert.equal(state.slots.find(t=>t.key===oldSlot.key).versions[1].anchorId,oldSlot.selected);
    await preview({ids:[oldSlot.slug],mode:'redraw',base:true,reset:true});await call('confirm');await wait();
    assert(!img.at(-1).image);
    console.log('PASS missing anchors: 3+18; isolated base failure=1, retry and approval gate; preserve vs explicit reset');
    pid=seed();await call();await call('scan');assert.equal(state.summary.book.state,'missing');
    await call('import',{text:'摘要：仅合成故事简介',complete:false});await call('scan');assert.equal(state.summary.book.complete,false);
    await call('import',{text:'第一章\n'+'字'.repeat(3000),complete:false});await call('scan');assert.equal((await wait('book')).state,'partial');
    const text='第一章\n首章标记 云甲 小甲 同名星 '+Array.from({length:10},(_,i)=>'舟'+i).join(' ')+'\n'+'春'.repeat(145000)+'故障标记\n第二章\n次章标记 小甲 同名星\n'+'夏'.repeat(156000)+'\n第三章\n末章标记 末章客 待核人\n全文完';
    const c=state.characters[0];await call('edit',{slug:c.slug,name:c.name,aliases:['小甲'],identity:'领航员',appearance:'人工设定'});
    await call('import',{text,complete:true});await call('scan');let b=await wait('book');
    assert(b.total>50);assert.equal(b.failed,1);assert(!b.complete);assert(b.covered<text.length);
    const old=segments;scanFail=false;await call('retryBook');b=await wait('book');
    assert.equal(segments,old+1);assert.equal(b.covered,text.length);assert(b.complete);assert.equal(b.chapters,3);
    const cast=state.characters;
    assert(cast.length>12);assert.equal(cast.filter(x=>x.name==='同名星').length,2);
    assert.equal(cast.filter(x=>x.name==='小甲').length,0);
    const primary=cast.find(x=>x.slug===c.slug);assert(primary.aliases?.includes('小甲'));assert.equal(primary.appearance,'人工设定');
    assert(cast.find(x=>x.name==='末章客')?.outfits.includes('夜班制服'));assert(cast.find(x=>x.name==='待核人').review);
    const firstId=primary.slug;
    await call('scan');await wait('book');
    assert.equal(state.characters.length,cast.length);assert.equal(state.characters[0].slug,firstId);
    await call('split',{slug:firstId,evidenceKey:primary.evidence.at(-1).key});
    assert.equal(state.characters.length,cast.length+1);
    await call('merge',{slug:state.characters.at(-1).slug,target:firstId});assert.equal(state.characters.length,cast.length);
    const status=(await post('/agent/drama/status',{projectId:pid})).assetSummary.roleStudio;
    assert.equal(status.book.covered,text.length);assert.equal(status.people,cast.length);
    console.log('PASS book chars='+text.length+' chapters='+b.chapters+' chunks='+b.total+' retry=1 people='+cast.length+' tail/alias/homonyms/review/manual/split/merge; missing and partial handled');
    const scenes=D.parse('请为全员按原著剧情服装重绘，每套各画三视图',[{slug:'x',name:'云甲',outfits:['巡航服','工作服']},{slug:'y',name:'云乙',outfits:['礼服']}]);
    assert.equal(D.combos(scenes,'x').length,6);assert.equal(D.combos(scenes,'y').length,3);
    const countBefore=img.length;
    await post('/agent/chat',{agentId:106,message:text});
    assert.equal(backend.ctx.db.data.dramaSessions[106].stage,'cover');
    // A separate draft must be explicitly requested; keep the previous session.
    await post('/agent/chat',{agentId:106,message:'新建故事：'+text});
    const data=backend.ctx.db.data;
    const newSession=data.dramaSessions[data.lastProjectScope.draft];
    assert.equal(data.dramaSessions[106].stage,'cover');
    assert.equal(newSession.stage,'story');assert.equal(newSession.sourceText.length,text.length);
    await post('/agent/chat',{agentId:106,message:'请重新提取全书人物名单'});
    pid=newSession.projectId;
    b=await wait('book');
    assert.equal(b.covered,text.length);assert(b.complete);assert(state.characters.some(c=>c.name==='末章客'));
    assert.equal(img.length,countBefore);
    const solo=state.characters.find(c=>c.name==='末章客');
    await preview({ids:[solo.slug],angles:['背面'],base:false,mode:'fill'});
    await call('confirm');await wait();
    assert.equal(img.length,countBefore+1);
    const basis=state.slots.find(t=>t.slug===solo.slug);
    await call('approve',{key:basis.key,version:basis.selected,slug:solo.slug});
    await preview({ids:[solo.slug],angles:['背面']});await call('confirm');await wait();
    assert.equal(img.length,countBefore+2);
    cfg.image.bodyTemplate={prompt:'{prompt}',image:'{imageDataUrl}',local:'{imageUrl}'};configure();
    await preview({ids:[solo.slug],angles:['背面'],mode:'redraw'});
    await call('confirm');const check=await wait();
    assert.equal(check.success,1);assert(img.at(-1).image.startsWith('data:image/'));assert(!img.at(-1).local);
    cfg.image.bodyTemplate={prompt:'{prompt}'};configure();assert((await preview({ids:[solo.slug],angles:['背面'],mode:'redraw'})).pending>0);
    delete cfg.image.bodyTemplate;configure();
    console.log('PASS chat persistence: full novel → story → full extraction, no image leak; scene outfits 6+3; template references validated');
    assert.equal(external,0);
    pid=seed();await post('/drama/session/switch',{projectId:pid});await call();
    const who=state.characters[0].slug;
    const initial=img.length;
    await call('design',{slug:who,outfit:'外套',pose:'回头',expression:'惊讶',upper:'浅灰外套',hair:'短发',colors:['#ee0033']});
    await chat('查看本集角色设定卡');
    await chat('保留人物长相，换外套并补正侧背，先预览');assert.equal(img.length,initial);
    await chat('查看角色图');await chat('就第一个');
    const proposal=await chat('保留人物长相，换外套并补正侧背，先预览');await call();assert(state.plan,proposal.content);
    assert.deepEqual(state.plan.jobs.map(j=>j.look.angle),['全身','左侧全身','背面全身']);
    assert.equal(img.length,initial);
    await preview({smart:true,ids:[who],outfits:['外套'],angles:['全身','左侧全身','背面全身'],pose:'回头',emotion:'惊讶'});
    await call('confirm');await wait();
    const side=state.slots.find(t=>t.slug===who&&t.look?.angle==='左侧全身');
    assert(side?.selected);assert.equal(img.length,initial+3);
    const face=state.slots.find(t=>t.slug===who&&!t.look);
    assert.equal(side.versions[0].anchorId,face.selected);
    await call('select',{slug:who,key:side.key,version:side.selected});
    await chat('查看角色图');await chat('就第一个');
    const reply=await chat('把选中的造型用于第1镜');
    const action=reply.meta?.dramaCard?.results?.buttons?.find(x=>x.label.includes('确认应用'));
    assert(action);
    const apply=action.label+' · '+action.token;
    await chat(apply);await call();assert.equal(state.shots[0].refs[0].version,side.selected);
    const rev=state.rev;await chat(apply);await call();assert.equal(state.rev,rev);
    await chat('重绘关键帧：测试镜头');
    assert.equal(img.length,initial+4);
    assert(img.at(-1).prompt.includes('回头')&&img.at(-1).prompt.includes('浅灰外套'));
    assert.equal(img.at(-1).image,'data:image/png;base64,'+fake('synthetic-'+(initial+2)).toString('base64'));
    await backend.close();await start();await call();
    assert.equal(state.shots[0].refs[0].version,side.selected);
    assert.equal(state.characters[0].preferred.pose,'回头');
    assert.equal(img.length,initial+4);
    console.log('PASS board chat → preview → selected independent side bytes → shot + restart; no duplicate application');
    if(process.env.PW && process.env.VV_UI) {
      const {chromium}=require(process.env.PW);
      const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
      try{
        const page=await browser.newPage();
        page.setDefaultTimeout(4500);
        const err=[];page.on('pageerror',e=>err.push(e.name));
        await page.route('**/*',route=>route.request().url().startsWith(port+'/')?route.continue():route.abort());
        pid=seed();await post('/drama/session/switch',{projectId:pid});await call();
        await page.goto(port+'/drama/roles/health');
        await page.setContent('<html><head></head><body><div><footer data-testid="chat-composer"><div><textarea data-testid="chat-input"></textarea></div></footer></div></body></html>');
        await page.evaluate(u=>{window.__vicvicApiBase=u;location.hash='/chat/agent-drama';},port);
        for(const name of ['role-studio-ui.js','offline-drama-ui.js']) await page.addScriptTag({path:path.join(process.env.VV_UI,name)});
        const click=act=>page.locator('[data-act="'+act+'"]').first().click();
        await page.locator('#vv-role-library').click();await page.locator('[data-act=tab][data-key=plan]').click();await click('dress');await click('sides');
        await page.locator('#combine').selectOption('cross');await click('preview');
        await page.locator('#batch [data-act="confirm"]').waitFor();assert.equal(await page.locator('#tasks .job').count(),18);
        const calls=img.length;await click('confirm');await page.waitForFunction(()=>document.querySelector('#vv-role-host').shadowRoot.querySelector('#summary').textContent.includes('成功 18'));
        assert.equal(img.length-calls,18);await click('person');assert.equal(await page.locator('.versions button').count(),7);
        await page.locator('[data-act=tab][data-key=shots]').click();await page.locator('[data-act=bind]').waitFor();
        await page.locator('[data-act=tab][data-key=book]').click();await page.locator('#file').waitFor();
        await click('close');assert.equal(await page.locator('[data-step-key]').count(),9);
        assert.deepEqual(err,[]);
        console.log('PASS isolated Chromium UI: bar=9; preview=18; confirm=18; 7 versions per person; binding and import controls');
      }finally{await browser.close();}
    }
  }finally{
    global.fetch=native;
    if(backend) await backend.close();
    if(ai) await new Promise(r=>ai.close(r));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error('FAIL',e.name,e.code||'',e.stack.match(/test_roles\.js:\d+:\d+/)?.[0]||'',e.name==='TimeoutError'?'timeout':e.message.slice(0,100));process.exitCode=1;});
