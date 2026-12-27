'use strict';
// From an owned throwaway offline instance only. No user project or remote service.
const {chromium}=require(process.env.PW),assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const u=fs.realpathSync(process.env.DATA),cfg=u+'/offline-config.json';
assert(u.startsWith(fs.realpathSync(process.env.TMPDIR)+'/app.')&&process.argv[3]!=='38217');
const dir=path.resolve(process.env.OFFLINE||'work/build_app/offline');
const E=require(dir+'/episode-plan');
const text='序言\n第1章 倒数\n'+Array.from({length:45},(_,i)=>'许澄推开第'+(i+1)+'道门。她忽然停住了。谁在敲门？').join('\n')+'\n第2章 山道\n'+'山下冲出一个人。拦住他！白昼来了。'.repeat(16);
let browser,calls=0;
const stub=http.createServer((req,res)=>{
 assert(req.method==='POST'&&req.url.endsWith('/chat/completions'));
 calls++;
 req.resume();req.on('end',()=>{
   const plan=E.preview(text,{total:300}),content=JSON.stringify({goal:'抵达盲区',question:'最后一扇门后是谁？',payoff:'敲门人现身',style:'日光',cast:[{name:'许澄',look:'短发',voice:'清亮'}],
     shots:plan.map.map(m=>({source:m.source,cast:['许澄'],scene:'走廊',start:'第'+m.number+'扇门前',action:'探身拉开门',end:'到门后',speaker:'许澄',line:'谁呀？'}))});
   res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n');
 });
});
stub.listen(0,'127.0.0.1',async()=>{
 try{
   const baseUrl='http://127.0.0.1:'+stub.address().port;
   fs.writeFileSync(cfg,JSON.stringify({text:{model:'local',baseUrl},drama:{mode:'confirm'}}));
   browser=await chromium.connectOverCDP('http://127.0.0.1:'+process.argv[2]);
   const page=browser.contexts()[0].pages().find(x=>x.url().includes('index.electron.html'));
   page.setDefaultTimeout(7500);page.on('dialog',async x=>x.accept());
   page.on('pageerror',e=>console.log('Renderer error',e.message.slice(0,90)));
   await page.evaluate(()=>{location.hash='/chat/agent-drama'});
   const hit=s=>page.getByRole('button',{name:s,exact:true}).first().click();
   await hit('小说流水线');const panel=page.locator('#vic-pipeline');
   await panel.locator('input:not([type=file])').first().fill('合成走廊');
   await panel.locator('textarea').fill(text);
   await hit('独立导入并继续');
   await panel.locator('select').nth(1).selectOption('300');
   await hit('本地拆章 · 预览节奏');
   await panel.getByText(/逐镜时间码与建议依据 · 38 镜/).waitFor();
   assert.equal(await panel.locator('.pick').count(),3);
   assert.equal(calls,0);
   await page.setViewportSize({width:390,height:844});
   assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
   await panel.locator('dialog').screenshot({path:'pipeline-narrow.png'});
   await page.setViewportSize({width:1240,height:840});
   await panel.locator('dialog').screenshot({path:'pipeline-plan.png'});
   await hit('生成可编辑分镜 · 仅文本 1 次');
   await hit('保存草稿并体检');
   await panel.getByText('已保存，镜表结构通过。').waitFor();
   await hit('核对通过 · 建立制作镜表');
   await panel.getByText(/已审视频 0\/38/).waitFor();
   assert.equal(await panel.locator('aside button').count(),38);
   assert(await panel.getByRole('button',{name:'生成候选成片'}).isDisabled());
   assert(await panel.getByRole('button',{name:'预览动态与对白'}).isDisabled());
   assert(await panel.getByRole('button',{name:'生成试映版 · 本地'}).isDisabled());
   assert.match(await panel.locator('section').innerText(),/38 镜对白/);
   assert.equal(await panel.locator('select').nth(2).inputValue(),'speaker');
   assert.equal(await panel.locator('aside button').nth(2).getAttribute('data-shot'),'3');
   await panel.locator('aside button').nth(2).click();
   await panel.getByText(/镜 3  \/|镜 3 \/ /).first().waitFor();
   await page.setViewportSize({width:390,height:844});
   assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
   await panel.locator('dialog').screenshot({path:'proof-mobile.png'});
   await page.setViewportSize({width:1240,height:840});
   await panel.locator('dialog').screenshot({path:'pipeline-tasks.png'});
   await panel.getByRole('button',{name:'关闭',exact:true}).click();await hit('小说流水线');
   await panel.getByText(/已审视频 0\/38/).waitFor();
   assert.equal(calls,1);
   console.log('PASS Electron chat -> import -> reload -> 5m/38 -> write/edit/lock/reopen -> missing video blocked; width=390,1240; textStub=1 external=0');
 }catch(e){console.error(e.message.slice(0,430));process.exitCode=1}
 finally{await browser?.close();stub.close()}
});
