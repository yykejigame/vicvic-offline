'use strict';
// Throwaway project with two alternative edits. The data in this file is fabricated for UI tests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const core=path.resolve(process.env.OFFLINE||'work/build_app/offline');
const E=require(core+'/episode-plan'),{sha}=require(core+'/motion-plan');
function fixture(){
  const folder=fs.realpathSync(process.env.FIX);
  assert(folder.startsWith(fs.realpathSync(process.env.TMPDIR)+'/proof-'));
  const image=path.join(folder,'offline-media');fs.mkdirSync(image);
  const ff=require(core+'/dialogue-review').ffmpeg();
  execFileSync(ff,['-nostdin','-loglevel','error','-f','lavfi','-i','testsrc2=duration=5:size=270x480:rate=24','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','5','-threads','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',image+'/motion-fixture.mp4']);
  execFileSync(ff,['-nostdin','-loglevel','error','-i',image+'/motion-fixture.mp4','-frames:v','1',image+'/hero.png']);
  const group=[{name:'甲',slug:'a',look:'浅色衬衣',voice:'清晰'},{name:'乙',slug:'b',look:'深色外衣',voice:'轻快'}];
  const edition={ep:1,count:23,total:180,id:'test',roster:group,chapter:{label:'第一章 · 试验'},style:'日光',goal:'合成短剧'};
  const text='第一章 试验\n'+'电梯抵达楼层。她打开门。门外有谁？'.repeat(40);
  const p={id:'test',title:'样章 · 复听测试',characters:group,assets:{character:[],image:[],clip:[],cut:[]},settings:{},episodeCount:1,sourceText:text,sourceKind:'original',docs:{story:[],script:[]},
    pipeline:{source:sha(text),origin:'',rev:1,attempts:[],episodes:{1:edition},frames:[],cuts:[]},motionStudio:{jobs:[]}};
  let at=0;
  p.shots=E.schedule(180,23).map((seconds,i)=>{
    const x={number:i+1,at,phase:i?'转折':'开场',scene:'电梯厅',cast:['甲','乙'],castIds:['a','b'],speaker:'甲',line:'等等！',lineMs:600,seconds,action:'按键',start:'站在门口',end:'回头'};
    at+=seconds;
    return {id:'s'+i,index:i+1,episode:1,durationSec:seconds,beat:x};
  });
  const media='http://127.0.0.1:1/media/';
  const f={id:'img',shotId:'s0',ep:1,outputHash:sha(fs.readFileSync(image+'/hero.png')),url:media+'hero.png',plan:{projectId:p.id,episode:1,shotId:'s0',actors:group}};
  p.pipeline.frames.push(f);
  for(const [i,delay] of [300,null].entries()){
    p.motionStudio.jobs.push({id:'v'+i,selected:!i,episode:1,state:'ready',url:media+'motion-fixture.mp4',outputHash:sha(fs.readFileSync(image+'/motion-fixture.mp4')),
      quality:{lowPct:11,seconds:5,samples:10,hasAudio:true,flags:[]},
      plan:{projectId:p.id,episode:1,seconds:5,refs:[{id:'pipeline:img',hash:f.outputHash,shotId:'s0'}],speech:{cast:group,lines:[{name:'甲',slug:'a',text:'等等！',on:500,off:1100}]}},
      lip:{hasAudio:true,flags:[],lines:[{speaker:'甲',coverage:.9,offset:delay,risks:['复听试验']}]}});
  }
  const plan=require(core+'/scene-lab').direct({cast:group,sender:0,receiver:1,prop:'信封'}, {motivation:'来信',reaction:'一愣',line:'谁送来的信？'});
  const original={id:'prior',ep:1,status:'ready',number:1,phase:'试映',calls:[],plan,
    frames:[f,f,f],videos:[...Array(3)].map(()=>({...p.motionStudio.jobs[0],lowPct:10,jumps:0,alerts:0})),
    reel:{url:media+'motion-fixture.mp4',outputHash:p.motionStudio.jobs[0].outputHash}};
  const planClock=require(core+'/seam-planner').profile(original);
  original.audit={stamp:require(core+'/seam-planner').stamp(p,original),plan:planClock,scan:{frames:450,fps:30,offset:0,edges:[{frame:34,pts:1.133,planned:null},{frame:63,pts:2.1,planned:63}]},
    measured:140,notes:[{shot:1,reason:'合成测试切点'}],redo:[1],proposal:{safe:true,why:'仅用于界面测试',edits:[{in:0,out:34},{in:150,out:210},{in:270,out:450}]}};
  p.pipeline.rehearsals=[original];
  fs.writeFileSync(folder+'/offline-config.json',JSON.stringify({drama:{mode:'confirm'},image:{model:'fixture',baseUrl:'http://127.0.0.1:1',editMode:'json'}}));
  fs.writeFileSync(folder+'/offline-db.json',JSON.stringify({dramas:{test:p},lastProjectScope:{id:p.id,ep:1}}));
}
async function ui(){
  const {chromium}=require(process.env.PW);
  assert(fs.realpathSync(process.env.DATA).startsWith(fs.realpathSync(process.env.TMPDIR)+'/app.')&&process.argv[3]!=='38217');
  const browser=await chromium.connectOverCDP('http://127.0.0.1:'+process.argv[2]);
  try{
    const page=browser.contexts()[0].pages().find(x=>x.url().includes('index.electron.html'));
    const errors=[];page.on('pageerror',e=>errors.push(e.name));
    page.setDefaultTimeout(8000);
    page.on('dialog',async d=>d.accept());
    await page.evaluate(()=>window.VicPipeline.open('test',1));
    const panel=page.locator('#vic-pipeline');
    await panel.getByText('优先重拍 1',{exact:true}).click();
    assert.equal(await panel.locator('aside button').count(),1);
    await panel.getByText('准备说话人重拍',{exact:true}).click();
    await panel.getByText(/说话人近景 · 出镜 1 人/).first().waitFor().catch(async e=>{console.error('test notice',await panel.locator('.msg').innerText());throw e});
    await panel.getByText('仅加入试映',{exact:true}).click();
    const choose=panel.getByText('核对后选用',{exact:true});
    assert(await choose.isDisabled());
    assert(await panel.getByText('生成候选成片',{exact:true}).isDisabled());
    await page.setViewportSize({width:390,height:850});
    assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await page.setViewportSize({width:1260,height:860});
    await panel.locator('.comparison').screenshot({path:'review-compare.png'});
    await panel.locator('.checkrow input').check();await choose.click();
    await panel.getByText(/已审视频 1\/23/).waitFor();
    await panel.getByRole('button',{name:/05.*连戏与校准/}).click();
    const shots=panel.getByRole('button',{name:'用这场试拍',exact:true});
    assert.equal(await shots.count(),23);
    await panel.getByRole('button',{name:'锁定母镜',exact:true}).first().click();
    await panel.getByRole('button',{name:'同源三镜',exact:true}).waitFor();
    await panel.getByText('一条母镜，三个取景',{exact:true}).waitFor();
    await panel.getByLabel('交接物品').fill('信封');
    await panel.getByLabel('交接动作与接方回应动机').fill('递出信封并询问来意');
    await panel.getByRole('button',{name:'预览首尾参考用量'}).waitFor();
    assert.equal(await panel.getByText(/确认付费/).count(),0);
    await panel.locator('dialog').screenshot({path:'master-desktop.png'});
    await page.setViewportSize({width:390,height:844});
    assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await panel.locator('dialog').screenshot({path:'master-mobile.png'});
    console.log('PASS single-source tab + reference selector + 390px + no implicit paid approval');
    await page.setViewportSize({width:1260,height:860});
    await panel.getByRole('button',{name:'场次与轴线',exact:true}).click();
    await shots.first().click();
    await panel.getByText('一件事，三个连续镜头',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'预览三镜调用量'}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'确认付费试拍'}).count(),0);
    await panel.locator('dialog').screenshot({path:'scene-desktop.png'});
    await page.setViewportSize({width:390,height:844});
    assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await panel.locator('dialog').screenshot({path:'scene-mobile.png'});
    const panelLab=panel.locator('[data-lab-id=prior]');
    await panelLab.getByText('合成测试切点',{exact:false}).waitFor();
    await panelLab.getByText('对照两个新接点',{exact:true}).click();
    assert.equal(await panelLab.locator('.seamPair').count(),3);
    assert.equal(await panelLab.locator('.seamPair video').count(),6);
    assert(await panel.locator('section').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await panelLab.getByText('单镜返工',{exact:false}).first().click();
    await panelLab.getByText('预览本镜返工预算',{exact:true}).waitFor();
    await panelLab.getByText('镜内 · 1.133s',{exact:true}).scrollIntoViewIfNeeded();
    await panel.locator('dialog').screenshot({path:'handoff-mobile.png'});
    console.log('PASS handoff states, cut markers, 2 pairs, retake preview, no implicit charge');
    await panel.getByRole('button',{name:'口型与剪辑',exact:true}).click();
    await panel.getByText(/先做一版本地试映/).waitFor();
    assert.equal(errors.length,0);
    console.log('PASS Electron: original + candidate, isolated review, warning consent, approved count, retake preview, width 390, no paid calls');
  }finally{await browser.close()}
}
if(process.argv[2]==='setup')fixture();
else ui().catch(e=>{console.error(e.message.slice(0,480));process.exitCode=1});
