(function(){
 'use strict';
 if(window.VicPipeline)return;
 const style=`
:host{color-scheme:light dark;--ink:#201e28;--soft:#736e80;--panel:white;--paper:#f8f7fb;--line:#e7e4ef;--brand:#7439dc;--accent:#efe8fd;--warn:#a24319;--ok:#007459}
*{box-sizing:border-box}dialog{padding:0;border:none;width:min(1110px,96vw);height:90vh;max-height:96vh;color:var(--ink);background:var(--paper);border-radius:18px;box-shadow:0 24px 90px #1a103330;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}dialog::backdrop{background:#16132b63}
header,footer,nav,.row{display:flex;align-items:center;flex-wrap:wrap;gap:9px}header{background:var(--panel);padding:16px 23px;justify-content:space-between}header b{font-size:17px}header span{display:block;color:var(--soft);max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
main{display:flex;flex-direction:column;height:100%}section{overflow:auto;flex:1;padding:19px 23px 36px}nav,footer{padding:10px 20px;background:var(--panel);border-bottom:1px solid var(--line)}footer{border-top:1px solid var(--line);border-bottom:0;color:var(--soft);font-size:13px}button,input,select,textarea{font:inherit;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:inherit;padding:7px 12px;max-width:100%;min-width:0}button{cursor:pointer;font-weight:550}button:disabled{opacity:.53;cursor:default}button:hover:not(:disabled),button.on{background:var(--accent);color:var(--brand);border-color:var(--brand)}button.primary{color:white;background:var(--brand);border-color:var(--brand)}nav button{border-color:transparent;padding:6px 11px}label{color:var(--soft);font-size:13px;display:grid;gap:4px}label input,label select,label textarea{font-size:14px;color:var(--ink);width:100%}textarea{resize:vertical}
article,details{border:1px solid var(--line);border-radius:13px;background:var(--panel);padding:15px 16px;margin-bottom:12px;overflow-wrap:anywhere}summary{cursor:pointer}p{margin:6px 0 12px;white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:19px;margin:0 0 10px}.soft,small{color:var(--soft)}.kicker{font-weight:650;color:var(--brand);font-size:12px;letter-spacing:.7px}.warn{color:var(--warn)}.ok{color:var(--ok)}
.cols,.two,.production{display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:13px}.two{grid-template-columns:repeat(2,minmax(0,1fr))}.cols>*{min-width:0}.production{grid-template-columns:230px minmax(0,1fr)}.production aside{display:grid;gap:6px;align-content:start;max-height:56vh;overflow:auto}.production aside button{text-align:left}.pick{display:flex;flex-direction:column;gap:7px;align-items:start;text-align:left;padding:14px;white-space:normal}.pick span{font-size:13px}.pick small{font-weight:400}.rail{display:flex;gap:2px;margin:10px 0}.rail span{min-width:0;background:var(--accent);border-radius:3px;height:15px}.rail span:nth-child(3n){background:#b498f7}.rail span:first-child{background:var(--brand)}
.mini{max-width:125px;max-height:160px;border-radius:8px;object-fit:contain}video{display:block;margin:12px 0;max-height:40vh;max-width:100%;border-radius:10px;background:#17151f}.msg{padding:9px 23px;color:var(--warn);background:var(--panel);white-space:pre-wrap}.msg:empty{display:none}.shot{display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--line)}.shot small{font-variant-numeric:tabular-nums;min-width:90px}
.proofHead{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}.stat{font-size:13px;font-weight:600;padding:5px 10px;background:var(--accent);color:var(--brand);border-radius:8px}.stat.urgent{color:var(--warn);background:color-mix(in srgb,var(--warn) 10%,var(--panel))}.production{margin-top:12px;align-items:start}.production aside{position:sticky;top:0}.production aside button{display:grid;grid-template-columns:1fr auto;gap:3px}.production aside small{grid-column:1 / -1}.comparison{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px}.comparison video{max-height:35vh;margin:10px auto}.comparison article{min-width:0}.checkrow{display:flex;align-items:center;gap:8px;margin:12px 0}.checkrow input{width:16px;flex:0 0 16px}.export{margin-top:15px}.export details{margin:10px 0}.export a{color:var(--brand)}.export button,.comparison button{margin:4px 0}
@media(max-width:760px){.production aside{position:static}.comparison{grid-template-columns:1fr}header,section,nav,footer{padding:10px 13px}.cols,.two,.production{grid-template-columns:minmax(0,1fr)}.production aside{display:flex;overflow:auto}.production aside button{min-width:130px}nav{gap:3px}nav button{padding:5px}article{padding:11px}header b{font-size:15px}}
.handoffRail,.edgeButtons{display:flex;flex-wrap:wrap;gap:7px;align-items:center;margin:12px 0}.handoffRail span{font-size:13px;background:var(--paper);border:1px solid var(--line);border-radius:7px;padding:6px 9px}.handoffRail .touch{background:var(--accent);color:var(--brand);font-weight:600}.seamPair{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));text-align:center;margin:16px 0}.seamPair video{margin:2px auto;width:100%;height:31vh;object-fit:contain}.edgeButtons .issue:not(.on){color:var(--warn)}.seamPair small{font-variant-numeric:tabular-nums}article[data-lab-id]{scroll-margin-top:12px}
@media(prefers-color-scheme:dark){:host{--ink:#f4f1ff;--panel:#27242e;--line:#443f51;--soft:#b9b1ce;--paper:#191820;--brand:#a57aff;--accent:#3d2b59;--warn:#ffb278;--ok:#51dbb1}}
`;
 const el=(tag,text,cls)=>{
   const n=document.createElement(tag);
   if(text!=null)n.textContent=text;
   if(cls)n.className=cls;
   return n;
 };
 function group(cls,...nodes){const n=el('div','',cls);n.append(...nodes);return n}
 function card(...nodes){const n=el('article');n.append(...nodes);return n}
 const row=(...nodes)=>group('row',...nodes),sub=s=>el('p',s,'soft'),small=s=>el('small',s);
 const stamp=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
 function image(url){const n=el('img','','mini');n.src=url;n.alt='试拍首帧';return n}
 function player(url){const n=el('video');n.controls=true;n.preload='metadata';n.src=url;return n}
 function open(projectId,episode=1,shotNumber=1){
   if(document.getElementById('vic-pipeline'))return;
   const host=el('div');host.id='vic-pipeline';document.body.append(host);
   const box=host.attachShadow({mode:'open'}),dialog=el('dialog'),main=el('main'),nav=el('nav'),body=el('section'),msg=el('div','','msg'),footer=el('footer'),header=el('header');
   let data,working=false,choice={},sample,editing=false,pos=Math.max(0,Number(shotNumber)-1||0),first='',busyText='',poll;
   const scope={...window.VicScope,projectId,episode};
   async function api(action,inputs={}){
     const result=await fetch(window.__vicvicApiBase+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...scope,action,...inputs})});
     const j=await result.json();
     if(j.type!=='success')throw Error(j.msg||'请重新核对项目和版本');
     return j.obj;
   }
   async function run(fn){
     if(working||!dialog.open)return;
     working=true;msg.textContent='';body.inert=nav.inert=true;footer.textContent='正在核对…';
     try{await fn()}catch(e){msg.textContent=e.message||'操作中断，请刷新核对任务，勿重复付费。'}
     finally{working=false;body.inert=nav.inert=false;footer.textContent=busyText||'本地预览不计费。生成按单次确认，不会自动重试。'}
   }
   function button(text,fn,cls='',disabled=false){
     const n=el('button',text,cls);n.disabled=disabled;n.onclick=()=>run(fn);return n;
   }
   function select(label,options,current,change){
     const n=el('select'),wrap=el('label',label);
     options.forEach(x=>n.add(new Option(x.label,x.key??x.id)));
     n.value=String(current);n.onchange=()=>change(n.value);wrap.append(n);return wrap;
   }
   function field(label,value,change,lines=0){
     const wrap=el('label',label),input=el(lines?'textarea':'input');
     if(lines)input.rows=lines;input.value=String(value??'');
     input.oninput=()=>change(input.value);wrap.append(input);return wrap;
   }
   const unsaved=()=>!editing||confirm('放弃尚未保存的修改？');
   function resume(id,ep){sessionStorage.vicResumeBook=id;return window.VicContinue(id,ep)}
   const fresh=async()=>{data=await api('pipelineList')};
   async function reload(page){
     if(projectId)await fresh();
     if(!dialog.open)return;
     if(pos>=data?.tasks?.length)pos=0;
     choice={...data?.keys,index:data?.chapters?.find(c=>!c.front)?.index,total:180,hook:0};
     sample=null;show(page||(data?.draft?'edit':data?.locked?'produce':data?.editable?'plan':'source'));
   }
   function show(page){
     if(!dialog.open)return;
     clearTimeout(poll);editing=false;busyText='';
     header.replaceChildren(group('',el('b','小说流水线'),el('span',data?data.title+'  /  第 '+episode+' 集':'独立导入 · 不覆盖已有短剧')),row(button('刷新',async()=>{if(unsaved())await reload()}),button('关闭',()=>{if(unsaved())dialog.close()})));
     nav.replaceChildren();
     for(const [id,label,disabled] of [['source','01  原著',false],['plan','02  选章与钩子',!data?.editable],['edit','03  分镜审稿',!data?.draft],['produce','04  试拍与成片',!data?.locked],['continuity','05  连戏与校准',!data?.locked]]){
       nav.append(button(label,()=>{if(page!==id&&unsaved())show(id)},id===page?'on':'',disabled));
     }
     body.replaceChildren();body.scrollTop=0;
     ({source,plan,edit,produce,continuity})[page]();
   }
   function source(){
     if(data&&!data.editable)body.append(card(el('h2',data.title),sub('保留旧项目和所有素材。只用原文建立新制作版，不复制其他短剧或覆盖旧分镜。'),
       button('从本项目原文建立制作版',async()=>{const r=await api('pipelineImport',{fromCurrent:true,confirm:true});await resume(r.projectId,1)},'primary',!data.usable)));
     if(data?.editable)body.append(card(el('h2',data.title),sub(data.length+' 字符 · '+data.chapters.length+' 个单元'),row(button('继续选章',()=>show('plan'),'primary'),...data.episodes.map(x=>button('第 '+x.ep+' 集 · '+x.label,()=>resume(projectId,x.ep))))));
     const values={title:'',text:''},file=el('input');
     file.type='file';file.accept='.txt,.md,text/plain,text/markdown';
     const title=field('书名','',v=>{values.title=v;editing=true}),txt=field('粘贴正文或选择 UTF-8 文件','',v=>{values.text=v;editing=true},7);
     file.onchange=()=>run(async()=>{
       const f=file.files[0];if(!f)return;
       if(f.size>8000000)throw Error('文件过大，请按卷导入');
       values.text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
       values.title=f.name.replace(/\.(txt|md)$/i,'');title.lastChild.value=values.title;txt.lastChild.value=values.text;editing=true;
     });
     body.append(card(el('h2','导入另一本小说'),sub('按章节标题拆分，保留卷首。无标题的文稿可手动指定范围。同名同文会回到已有制作版。'),file,title,txt,el('br'),
       button('独立导入并继续',async()=>{const r=await api('pipelineImport',{...values,confirm:true});editing=false;await resume(r.projectId,1)},'primary')));
   }
   const model=(type,key,change)=>select(({text:'编排模型',image:'图片模型',video:'视频模型'})[type],data.options[type],choice[key],x=>{choice[key]=x;change()});
   async function preview(){
     sample=await api('pipelineSample',choice);show('plan');
   }
   function plan(){
     if(data.otherDraft){
       body.append(card(sub('第 '+data.otherDraft+' 集工作区有未锁定草稿，先处理该草稿再新编。'),button('回到草稿',()=>resume(projectId,data.otherDraft))));
       return;
     }
     const reset=()=>{sample=null;choice.hook=0;show('plan')};
     const fields=group('two',select('原著章节',data.chapters.map(c=>({key:c.index,label:c.label+' · '+c.chars+' 字符'})),choice.index,v=>{choice.index=Number(v);delete choice.range;reset()}),
       select('单集时长',[{key:180,label:'3 分钟 · 紧凑版'},{key:300,label:'5 分钟 · 展开版'}],choice.total,v=>{choice.total=Number(v);reset()}));
     const chapter=data.chapters.find(c=>c.index===choice.index);
     const manual=el('details');manual.open=!!choice.range;
     manual.append(el('summary','手动指定原文范围'),group('two',...['起始位置（含）','结束位置（不含）'].map((label,i)=>field(label,choice.range?.[i]??(i?chapter?.end:chapter?.start),v=>{
       (choice.range??=[chapter.start,chapter.end])[i]=Number(v);sample=null;box.querySelector('.sample')?.remove();
     }))));
     body.append(card(fields,manual,group('cols',model('text','textModelId',reset),model('image','imageModelKey',reset),model('video','videoModelKey',reset)),button('本地拆章 · 预览节奏',preview,'primary')));
     if(!sample)return;
     const {plan:p,cap}=sample,area=group('sample'),rail=group('rail');
     const list=el('details');list.append(el('summary','逐镜时间码与建议依据 · '+p.map.length+' 镜'));
     for(const m of p.map){
       const n=el('span');n.style.flex=String(m.seconds);n.title=m.phase;rail.append(n);
       list.append(group('shot',small(stamp(m.start)+' – '+stamp(m.end)),el('b',m.phase),el('span',p.rows[m.source-1].text)));
     }
     const hooks=p.hooks.map((h,i)=>{
       const b=button('',async()=>{choice.hook=i;await preview()},'pick'+(i===choice.hook?' on':''));
       b.append(el('b',(i===0?'推荐 · ':'')+h.label),el('span',h.text),small(h.why+' · 依据 #'+h.id));return b;
     });
     area.append(el('div','00:00 — 00:05    /    先让观众产生一个问题','kicker'),el('h2','选择开场切口'),group('cols',...hooks),
       card(el('b',p.chapter.label+' · '+stamp(p.total)),rail,list,sub('调用量：编排 1 次；若逐镜各做一次，图片 '+p.calls.images+' 次、视频 '+p.calls.videos+' 次。实际价格以服务商为准。'),
         el('p',[p.issue,!cap.ok?cap.reason:!cap.sound||!cap.resolutions.includes('720P')?'视频模型尚未确认支持原生对白和 720P':'',!sample.ready?'请先配置文本模型':''].filter(Boolean).join('；'),'warn'),
         button('生成可编辑分镜 · 仅文本 1 次',async()=>{
           if(!confirm('仅向所选文本模型发送本章编号素材，可能消耗额度。'+(data.draft?'将替换未锁定草稿。':'')+'不提交图片和视频。'))return;
           if(sample.needsCheck&&!confirm('前一次编排结果不明确。仅在已向供应商核对，且接受再次计费后确认。'))return;
           msg.textContent='正在编排分镜，请勿重复提交…';
           await api('pipelineWrite',{token:sample.token,confirm:true,replace:!!data.draft,newTake:true,reconciled:!!sample.needsCheck});
           msg.textContent='';await reload('edit');
         },'primary',!sample.ready)));
     body.append(area);
   }
   function edit(){
     const d=data.draft,doc=d.doc;
     const set=(x,k,v)=>{x[k]=v;editing=true};
     const labels={goal:'这一集谁想做什么，谁在阻拦？',question:'第 5 秒观众会问什么？',payoff:'本集兑现与结尾悬念',style:'题材、布光与色调'};
     const summary=el('details');summary.append(el('summary','演员、声音与创作目标 · '+doc.cast.length+' 人'),
       group('two',...Object.entries(labels).map(([k,label])=>field(label,doc[k],v=>set(doc,k,v)))));
     for(const c of doc.cast)summary.append(group('cols',...['name','look','voice'].map((k,i)=>field(['演员','固定造型','音色'][i],c[k],v=>set(c,k,v)))));
     const note=el('p',d.errors.length?d.errors.slice(0,6).join('\n'):'结构通过 · 台词按字数估时，请人工核对原著、场次和人物动机。',d.errors.length?'warn':'ok');
     body.append(el('h2',d.plan.chapter.label+'  /  '+stamp(d.plan.total)+' · '+doc.shots.length+' 镜'),el('p',doc.question),summary,note,
       row(button('保存草稿并体检',async()=>{
         const x=await api('pipelineCheck',{id:d.id,rev:data.rev,doc});
         editing=false;await reload('edit');msg.textContent=x.errors.length?'已保存，请处理提示。':'已保存，镜表结构通过。';
       }),button('核对通过 · 建立制作镜表',async()=>{
         if(editing)throw Error('请先保存并检查新修改');
         if(!confirm('建立新一集的剧本、演员和镜头任务，原有各集不改动。不调用图片和视频。'))return;
         const r=await api('pipelineLock',{id:d.id,rev:data.rev,confirm:true});
         pos=0;if(r.episode===episode)await reload('produce');else await resume(projectId,r.episode);
       },'primary',!!d.errors.length)),el('br'));
     doc.shots.forEach((s,i)=>{
       const n=el('details');n.open=!i||d.errors.some(e=>e.startsWith('第 '+(i+1)+' 镜：'));
       n.append(el('summary',stamp(s.at)+'  /  '+s.seconds+'s   ·   '+s.phase+'   '+s.scene+'   '+(s.line?'「'+s.line+'」':s.action)),
         sub('原文 #'+s.source+'  '+(d.plan.rows[s.source-1]?.text||'依据无效')),
         group('cols',field('依据编号',s.source,v=>set(s,'source',Number(v))),field('场次',s.scene,v=>set(s,'scene',v)),field('出镜人 · 从左到右，用、分隔',s.cast.join('、'),v=>set(s,'cast',v.split(/[,，、]/).map(x=>x.trim()).filter(Boolean)))),
         group('cols',...['start','action','end'].map((k,j)=>field((!i?['0–1 秒','1–3 秒','3–5 秒']:['起势','主要动作','落点'])[j],s[k],v=>set(s,k,v),3))),
         group('two',field('说话人 · 留空则无对白',s.speaker,v=>set(s,'speaker',v)),field('台词 · 预计 '+s.lineMs+'ms',s.line,v=>set(s,'line',v))));
       body.append(n);
     });
   }
   let masterForm={},labForm={},labScreen='',timeline=null,editRows=[],onlyFlags=false,subpage='story',cutPos=0;
   const stateHint=()=>data.rehearsals?.some(r=>r.status==='running');
   function continuity(){
     const {tasks,locked}=data;
     busyText='试剪不改原片，检测与移轨不计模型费用。';
     const sum=tasks.filter(t=>t.sequence.warnings.length).length;
     body.append(group('proofHead',group('',el('div','场记  /  第 '+episode+' 集','kicker'),el('h2',locked.chapter.label)),
       row(el('span',new Set(tasks.map(t=>t.sequence.sceneNo)).size+' 景','stat'),el('span',tasks.length+' 镜','stat'),el('span',sum+' 处剧本提示','stat urgent'))));
     const selectTab=id=>{subpage=id;show('continuity')};
     body.append(row(...[['story','场次与轴线'],['master','同源三镜'],['lab','三镜试拍'],['timeline','口型与剪辑']].map(([key,label])=>button(label,()=>selectTab(key),subpage===key?'on':''))));
     if(subpage==='story'){
       body.append(sub('先看本场人物和动作能否接上。建议机位是拍摄计划，不代表模型实际输出。'));
       let prev=-1;
       for(const [i,t] of tasks.entries()){
         const c=t.sequence;
         if(prev!==c.sceneNo)body.append(el('h3','场 '+c.sceneNo+' · '+t.scene));
         prev=c.sceneNo;
         const actions=row(small(t.cast.join(' / ')+' · '+({observe:'固定建立镜',detail:'固定动作近景',dialogue:'固定对白机位'})[c.camera]),
           button('查看单镜',()=>{pos=i;filter='all';coverage='';first=take=lead='';show('produce')}));
         if(t.cast.length===2)actions.append(button('锁定母镜',()=>{masterForm={id:t.id};selectTab('master')}),button('用这场试拍',()=>{labForm={id:t.id};selectTab('lab')}));
         body.append(card(el('b',String(t.number).padStart(2,'0')+'   '+stamp(t.at)+'　'+c.kind),actions,
           el('p',c.continuity),small(c.axis),el('p',c.warnings.join('；'),'warn')));
       }
     }else if(subpage==='master')masterPage(tasks);
     else if(subpage==='lab')labPage(tasks);
     else timelinePage(tasks);
   }
   const contractNames=['递方持有','推近未交','双方接触','接方持稳','递方撤离','接方回应'];
   const hands=['左手','右手'].map(label=>({key:label,label}));
   function phaseRail(state){
     const rail=group('handoffRail');
     contractNames.forEach((n,i)=>rail.append(el('span',n,i===2||i===3?'touch':'')));
     return group('',rail,small(state?.axis||'第一镜只推近；第二镜只完成一次交接；第三镜只拍接方回应。'));
   }
   function stillPair(src,scan,first,second,labels){
     const pair=group('seamPair');
     for(const [i,f] of [first,second].entries()){
       const m=el('video');
       m.muted=true;m.playsInline=true;m.preload='metadata';
       m.onloadedmetadata=()=>{m.currentTime=Math.min(m.duration-.005,scan.offset+(f+.3)/scan.fps)};
       m.src=src;
       const when=(scan.offset+f/scan.fps).toFixed(3);
       pair.append(group('',m,small(labels[i]+' · 帧 '+f+' · '+when+'s')));
     }
     return pair;
   }
   function jumpTile(id){
     show('continuity');
     requestAnimationFrame(()=>Array.from(box.querySelectorAll('[data-lab-id]')).find(n=>n.dataset.labId===id)?.scrollIntoView({block:'start'}));
   }
   function reviewCandidate(r,e){
     const cardBox=el('details');cardBox.open=!e.review;
     cardBox.append(el('summary','连戏候选 · '+e.seconds.toFixed(2)+' 秒 · '+(e.review?'已人工核对':e.perfectCount?'切点符合，待核对动作':'切点异常，需调整')));
     cardBox.append(player(e.url),sub('计划两处接点，实测 '+e.scan.edges.length+' 处明显切点 · 声音预叠 '+e.prelap+' 帧 · 原片及正式选用均保留。'));
     if(e.review||!e.perfectCount)return cardBox;
     const proof={contacts:[-1,-1,-1,-1]};
     const states=[{label:'待核对',key:-1},...contractNames.slice(0,5).map((label,key)=>({label,key}))];
     e.scan.marks.forEach((f,i)=>{
       cardBox.append(stillPair(e.url,e.scan,f-1,f,['镜 '+(i+1)+' 尾','镜 '+(i+2)+' 首']),
         group('two',...['切前状态','切后状态'].map((title,j)=>select(title,states,-1,v=>{proof.contacts[i*2+j]=Number(v)}))));
     });
     for(const [k,label] of [['identity','人物、服装均一致'],['hand','两人没有换手，握法连续，只松手一次'],['axis','传递方向与机位侧一致'],['prop','同一物件，位置接续'],['speech','已复听整句及口型']]){
       const n=el('label','','checkrow'),c=el('input');c.type='checkbox';c.onchange=()=>proof[k]=c.checked;n.append(c,el('span',label));cardBox.append(n);
     }
     cardBox.append(button('记录本候选验收',async()=>{
       await api('pipelineLabReview',{...proof,id:r.id,rev:data.rev,digest:e.digest,stamp:r.audit.stamp,confirm:true});
       await fresh();jumpTile(r.id);
     },'',data.busy));
     return cardBox;
   }
   function repairs(r){
     const d=el('details'),quote=group('');
     d.append(el('summary','单镜返工 · 先看调用量，不自动提交'));
     const firstIssue=r.audit.scan.edges.find(x=>!x.planned)?.shot||r.audit.redo[0]||2;
     const args={id:r.id,mode:'video',shot:firstIssue,prop:r.lock?.prop||''};
     const fix=()=>['第一镜递方推近但不松手，接方双手暂不触物。','第二镜只看参与交接的两只手，接稳后只松开一次，不切镜。','第三镜固定胸上景别，不改变焦距，道具留在画外。'][args.shot-1];
     args.note=fix();
     const repairField=field('问题与修正要求',args.note,v=>{args.note=v;quote.replaceChildren()},2);
     const clear=()=>quote.replaceChildren();
     d.append(group('two',select('仅替换',r.rows.map(x=>({key:x.number,label:'镜 '+x.number+' · '+x.kind})),args.shot,v=>{args.shot=Number(v);args.note=fix();repairField.lastChild.value=args.note;clear()}),
       select('素材策略',[{key:'video',label:'复用首帧，只重拍视频'},{key:'both',label:'重做这一镜的首帧和视频'}],args.mode,v=>{args.mode=v;clear()})));
     if(!r.lock)d.append(field('旧试拍 · 请确认关键道具','',v=>{args.prop=v;clear()}));
     d.append(repairField,button('预览本镜返工预算',async()=>{
       const t=await api('pipelineLabRedoPreview',{...args,imageModelKey:choice.imageModelKey,videoModelKey:choice.videoModelKey});
       const cost='仅镜 '+t.shot+'：文本 0、首帧 '+t.cap.images+'、视频 1 段 · '+t.cap.seconds+'s 720P';
       quote.replaceChildren(card(el('b',cost),sub(t.axis),row(image(t.reference),small('沿用原角色、台词和参考，另外两镜复用并保留旧版。')),
         sub([t.cap.images?t.models.image:'',t.models.video].filter(Boolean).join(' / ')),button('确认付费返工这一镜',async()=>{
           if(!confirm(cost+'。向所选模型提交本镜参考、修正要求和本镜指令；不自动重试。'))return;
           const next=await api('pipelineLabRedo',{token:t.token,confirm:true,acceptBudget:true});await fresh();jumpTile(next.id);
         },'primary')));
     },'',data.busy),quote);
     return d;
   }
   function desk(r,tile){
     const audit=r.audit;
     if(!audit){
       tile.append(button('逐帧检查四类接点风险 · 本地',async()=>{
         await api('pipelineLabInspect',{id:r.id,confirm:true});await fresh();jumpTile(r.id);
       },'primary',data.busy));
       return;
     }
     const a=audit.scan;
     if(!audit.continuity?.analysis)tile.append(button('本机复检原片人物和切点',async()=>{
       await api('pipelineLabInspect',{id:r.id,confirm:true});await fresh();jumpTile(r.id);
     },'',data.busy));
     if(audit.continuity?.analysis)tile.append(sub(settleText(audit.continuity.analysis)));
     if(audit.continuity?.stop)tile.append(el('p','原始素材存在切点、角色变化或证据不足。试剪仅供对照，建议从双人建立镜改用同源三镜。','warn'));
     for(const part of audit.continuity?.spans||[])for(const e of part.events||[])
       tile.append(el('p',(e.from/1000).toFixed(2)+'–'+(e.to/1000).toFixed(2)+' 秒 · '+e.reason,'warn'));
     tile.append(el('h3','连戏检查 · 计划 3 镜 / '+a.edges.length+' 处明显切点'),small('帧号从 0 起。切点是疑点；手部距离不能证明道具归属。'));
     const tray=group('edgeButtons'),pair=group('');
     function choose(e){
       pair.replaceChildren(stillPair(r.reel,a,e.frame-1,e.frame,['切前','切后']));
       for(const n of tray.children)n.classList.toggle('on',n.dataset.edge===String(e.frame));
     }
     for(const e of a.edges){
       const b=button((e.planned?'计划':'镜内')+' · '+e.pts.toFixed(3)+'s',()=>choose(e),e.planned?'':'issue');
       b.dataset.edge=String(e.frame);tray.append(b);
     }
     if(a.edges.length)choose(a.edges.find(e=>!e.planned)||a.edges[0]);
     tile.append(tray,pair);
     for(const note of audit.notes)tile.append(el('p',(note.shot?'镜 '+note.shot+' · ':'')+note.reason,'warn'));
     const recommend=audit.proposal;
     tile.append(sub(recommend.why));
     if(recommend.safe){
       const points=structuredClone(recommend.edits);
       const fields=group('cols');
       const preview=group(''),clock=small('');
       const update=()=>{
         preview.replaceChildren();
         const length=points.reduce((total,p)=>total+p.out-p.in,0);
         clock.textContent='候选时长 '+(length/30).toFixed(2)+' 秒。剪点为底片帧号，含入点、不含出点。';
       };
       points.forEach((v,i)=>{
         fields.append(group('',el('b','镜 '+(i+1)),...['in','out'].map((key,k)=>field(k?'出点':'入点',v[key],value=>{
           v[key]=value.trim()?Number(value):NaN;update();
         }))));
       });
       update();
       const lens=select('回应镜 · 固定景别',[{key:1,label:'原构图'},{key:1.12,label:'收紧 12%'},{key:1.26,label:'收紧 26%，优先面部'},{key:1.35,label:'收紧 35%'}],1,v=>{points[2].zoom=Number(v);update()});
       tile.append(clock,fields,lens,small('下方接点对照为原始构图，固定裁切在导出时生效；必要时提前铺入对白原声。'),row(button('对照两个新接点',()=>{
         if(points.some(o=>!Number.isInteger(o.in)||!Number.isInteger(o.out)||o.in<0||o.out>a.frames||o.out<=o.in))throw Error('检查入出点');
         preview.replaceChildren(...[0,1].map(i=>stillPair(r.reel,a,points[i].out-1,points[i+1].in,['前镜尾','后镜首'])));
       }),button('本地试剪并复检',async()=>{
         await api('pipelineLabCut',{id:r.id,rev:data.rev,stamp:audit.stamp,ranges:points,confirm:true});
         await fresh();jumpTile(r.id);
       },'primary',data.busy)),preview);
     }
     for(const e of [...r.edits].reverse())tile.append(reviewCandidate(r,e));
     tile.append(repairs(r));
   }
   function integrityText(check){
     if(!check)return '待复检 · 先在本机核查，不需要重新生成。';
     const a=check.look,c=check.scan;
     return [a?'外观采样 '+a.samples+' 点 · 可比 '+Math.round(a.coverage*100)+'%':'未核对外观',
       c?'镜内切点 '+c.edges.length+' 处':'切点待查',...(check.issues||[])].join(' · ');
   }
   function settleText(a){
     if(!a)return '待复检未剪片';
     const y=a.sync;
     const confidence={low:'低',medium:'中',high:'高'};
     const label={'wrong-speaker':'疑似错人','no-track':'无音轨',silent:'疑似无声',unknown:'证据不足',aligned:'近同步',early:'嘴部提前',late:'嘴部滞后'};
     return '片尾低运动 '+a.end.quietMs+' ms'+(y?' · '+label[y.state]+' · 置信度'+confidence[y.confidence]+
       (y.offset==null?'':' · 嘴部相对声音 '+y.offset+' ms')+' · 可见 '+Math.round(100*(y.coverage||0))+'%':'');
   }
   const patchText=y=>'仅调整干声 '+y.shift+' ms · 时差 '+y.before.offset+' → '+y.after.offset+' ms · '+y.frames+' 帧，视频流不变 · 待复听';
   function masterPage(tasks){
     const options=tasks.filter(t=>t.cast.length===2);
     if(!options.length){body.append(sub('请先在分镜审稿锁定双人同场镜头。'));return}
     busyText='只新增候选。先确认首帧参考，再单独确认一条母镜。检查、取景和复看不调用模型。';
     const f=masterForm,t=options.find(x=>x.id===f.id)||options[0];
     f.id=t.id;
     const sources=[
       ...(data.rehearsals||[]).filter(x=>x.number===t.number&&x.reel&&x.status==='ready').reverse().map((x,i)=>({key:x.id,label:'本场双人试拍 · 倒序 '+(i+1),clip:x.reel})),
       ...t.frames.filter(x=>x.coverage!=='speaker'&&x.kind==='pipeline').map((x,i)=>({key:'frame:'+x.id,label:'本镜双人首帧 '+(i+1),still:x.url})),
       ...data.screenings.map((s,i)=>({key:s.digest,label:'第 '+(i+1)+' 版试映画面',clip:s.url,base:t.at})),
       {key:'plan',label:'从已锁定的演员设定开始'}];
     const source=sources.find(s=>s.key===f.source)||sources[0];
     f.source=source.key;
     const preview=group(''),quote=group(''),clear=()=>quote.replaceChildren();
     if(source.clip){
       const clip=player(source.clip);
       const seek=()=>{if(clip.readyState&&Number.isFinite(+f.atMs))clip.currentTime=(source.base||0)+f.atMs/1000};
       f.atMs??=350;clip.onloadedmetadata=seek;
       preview.append(row(clip,field('参考时点 · 相对本镜开头（毫秒）',f.atMs,v=>{f.atMs=v;clear();seek()})));
     }else if(source.still)preview.append(image(source.still));
     const reloadMaster=async id=>{
       await fresh();show('continuity');
       [...box.querySelectorAll('[data-master]')].find(x=>x.dataset.master===id)?.scrollIntoView({block:'nearest'});
     };
     const change=()=>show('continuity');
     const sender=f.sender||0;
     body.append(card(el('h2','一条母镜，三个取景'),sub('仅传首帧，不强拉尾图。模型只拍一个连续双人镜头。交接特写和接方回应由同一条原片取景，保持帧序和原声。先检查未经剪辑的母镜。'),
       group('two',select('演员与场次',options.map(x=>({key:x.id,label:'镜 '+x.number+' · '+x.cast.join(' / ')+' · '+x.scene})),t.id,v=>{masterForm={id:v};change()}),
         select('身份与机位参考',sources,f.source,v=>{f.source=v;f.atMs=350;change()})),preview,
       group('two',select('交接方向',t.cast.map((x,i)=>({key:i,label:x+' → '+t.cast[1-i]})),sender,v=>{f.sender=+v;delete f.sendHand;delete f.takeHand;change()}),
         select('连续拍摄时长',[8,10,12].map(key=>({key,label:key+' 秒 · 720P'})),f.seconds||10,v=>{f.seconds=+v;clear()})),
       group('two',select('递方 · 本人用手',hands,f.sendHand||(sender?'左手':'右手'),v=>{f.sendHand=v;clear()}),
         select('接方 · 本人用手',hands,f.takeHand||(sender?'右手':'左手'),v=>{f.takeHand=v;clear()})),
       field('交接物品',f.prop,v=>{f.prop=v;clear()}),field('交接动作与接方回应动机',f.goal,v=>{f.goal=v;clear()},2),
       group('cols',...['text','image','video'].map((k,i)=>model(k,['textModelId','imageModelKey','videoModelKey'][i],clear))),
       button('预览首帧参考用量',async()=>{
         clear();
         const a=await api('pipelineMasterPreview',{shotId:t.id,source:f.source,atMs:Number(f.atMs||0),sender,seconds:f.seconds||10,
           sendHand:f.sendHand,takeHand:f.takeHand,prop:f.prop,goal:f.goal,textModelId:choice.textModelId,imageModelKey:choice.imageModelKey,videoModelKey:choice.videoModelKey});
         quote.append(card(el('b','第一步 · 文本 1 次、图片最多 '+a.images+' 张、视频 0 段'),sub(a.source+' · '+a.axis),small(a.models.join(' / ')),
           sub('发送本场 '+a.units+' 段原文依据、造型和所选参考。首帧不合格即暂停，不自动重试。'),
           button('确认付费制作参考',async()=>{
             if(!confirm('只提交文本及最多 '+a.images+' 张图片，继续吗？'))return;
             const x=await api('pipelineMasterKeys',{token:a.token,confirm:true,acceptBudget:true});await reloadMaster(x.id);
           },'primary')));
       },'primary',data.busy),quote));
     let active=false;
     const phase={writing:'编排中',drawing:'制作参考中',anchors:'请核对参考和时序',submitting:'提交中',waiting:'生成中',downloading:'取回母镜中',checking:'本机检查中',hold:'已暂停',blocked:'已拦截 · 仅供核查',candidate:'候选待复看'};
     for(const r of [...data.masters||[]].reverse()){
       const id=r.id,tile=card(el('b','镜 '+r.anchor+' · '+r.source+' · '+(phase[r.status]||r.status)),sub(r.axis||'正在准备首尾约束'));
       tile.dataset.master=id;
       if(r.start){
         const pair=group('two',group('',small('起点'),image(r.start)));
         if(r.end)pair.append(group('',small('落点'),image(r.end)));tile.append(pair);
       }
       if(r.clock){
         const a=r.clock;
         tile.append(sub('松手 '+a.release+' → 减速 '+a.brake+' → 腕落桌沿 '+a.settle+' ms'),
           sub((a.measured?'干声计时':'按字数估时')+' · 发音 '+a.on+'–'+a.off+' ms · 话毕留白 '+a.quiet+' ms'));
       }
       if(r.line)tile.append(el('p',r.speaker+'：'+r.line));
       const notices=[...new Set([r.reason,...(r.checks?.reasons||[])].filter(Boolean))];
       if(notices.length)tile.append(el('p',notices.join('；'),'warn'));
       if(r.status==='anchors'){
         const target=group('');
         tile.append(button('预览母镜用量',async()=>{
           const x=await api('pipelineMasterVideoPreview',{id});
           target.replaceChildren(card(el('b','第二步 · '+x.model+' · 1 段 '+x.seconds+' 秒 720P'),sub(x.mode==='first'?'只发首图和原生对白指令，不发送干声或尾图。':'历史双锚：发送两张参考和原生对白指令。'),
             button('已核对两人、用手及机位，确认付费拍摄',async()=>{
               if(!confirm('仅提交这一条母镜，可能消耗额度。确认？'))return;
               await api('pipelineMasterGenerate',{id,token:x.token,confirm:true,reviewed:true,acceptBudget:true});await reloadMaster(id);
             },'primary')));
         },'',data.busy),target);
       }else if(r.status==='hold'&&r.canQuery&&!r.master)tile.append(button('仅查询原任务',async()=>{
         await api('pipelineMasterQuery',{id,confirm:true});await reloadMaster(id);
       },'',data.busy));
       else if(!['hold','blocked','candidate'].includes(r.status))active=true;
       if(r.master){
         const lip=r.lip?.lines?.[0],off=r.analysis?r.analysis.sync?.offset:lip?.offset;
         tile.append(el('h3','未剪母镜'),player(r.master),sub(integrityText(r.scan)),small('低变化 '+(r.quality?.lowPct??'—')+'% · 口型估计 '+
           (Number.isFinite(off)?(off<0?'提前 ':'滞后 ')+Math.abs(off)+' ms':'待核对')+' · 外观筛查不能代替人工复看'),
           button('本机复检母镜',async()=>{await api('pipelineMasterInspect',{id,confirm:true});await reloadMaster(id)},'',data.busy));
         tile.append(sub(settleText(r.analysis)));
         if(r.canFix)tile.append(button('本机校正匹配干声',async()=>{
           if(!confirm('只移动与原声匹配的对白干声，保留原片，生成后独立复测？'))return;
           await api('pipelineMasterCorrect',{id,confirm:true});await reloadMaster(id);
         },'',data.busy));
         if(r.fix)tile.append(player(r.fix.url),sub(patchText(r.fix.report)));
         for(const e of r.scan?.look?.events||[])tile.append(el('p',(e.from/1000).toFixed(2)+'–'+(e.to/1000).toFixed(2)+' 秒 · '+e.reason,'warn'));
         if(r.canCompare){
           const fields={},configure=(title,key)=>field(title,'',v=>{if(v.trim())fields[key]=Number(v);else delete fields[key]});
           const adjust=el('details');adjust.append(el('summary','手动取景 · 留空按对白时间推荐'),
             group('two',configure('切入交接 · 帧号','first'),configure('切入回应 · 帧号','second')),
             group('cols',configure('中心 X（0.27–0.73）','x'),configure('中心 Y（0.37–0.75）','y'),configure('特写倍率（1.55–2.6）','zoom')));
           tile.append(adjust,button(r.status==='blocked'?'仅导出带风险提示的对照':'本机生成三景对照',async()=>{
             if(!confirm('已复看未剪母镜？只做本地取景，保留原声、全部帧和检查结论，不替换成片。'))return;
             await api('pipelineMasterConform',{id,...fields,confirm:true,reviewed:true,diagnosticOnly:true});await reloadMaster(id);
           },'',data.busy));
         }
       }
       for(const c of [...r.candidates].reverse())tile.append(el('h3','取景对照 · 非正式片'),player(c.url),sub(settleText(c.review)),
         sub(c.frames+' 帧 · 切点 '+c.ranges.slice(1).map(x=>x.from).join(' / ')+' · '+(c.audioIdentical?'原声不变':'请复听')),
         el('p',(c.findings||[]).join('；'),'warn'));
       body.append(tile);
     }
     if(active)poll=setTimeout(()=>run(async()=>{await fresh();show('continuity')}),4000);
   }
   function labPage(tasks){
     const options=tasks.filter(t=>t.cast.length===2);
     if(!options.length){body.append(sub('首版三镜试拍需要同场两人和一件能交接的道具。请先在分镜审稿核对出场人。'));return}
     const t=options.find(x=>x.id===labForm.id)||options[0];
     labForm.id=t.id;
     const sources=[{key:'plan',label:'从已锁定演员设定试拍（不需整集视频）'},
       ...t.frames.filter(f=>f.coverage!=='speaker'&&f.kind==='pipeline').map((f,i)=>({key:'frame:'+f.id,label:'本镜双人首帧 '+(i+1)})),
       ...data.screenings.map((s,i)=>({key:s.digest,label:'第 '+(i+1)+' 版试映画面'}))];
     if(!sources.some(y=>y.key===labForm.src))labForm.src=sources[1]?.key||'plan';
     const quote=group(''),clear=()=>quote.replaceChildren();
     const area=card(el('h2','一件事，三个连续镜头'),sub('建立镜不松手，交接镜只转移一次，回应镜只见脸部。禁止镜内切换景别，生成后逐帧检查。'),phaseRail(),
       group('two',select('建立镜',options.map(y=>({key:y.id,label:'第 '+y.number+' 镜 · '+y.scene})),t.id,v=>{labForm={id:v};show('continuity')}),
       select('传递方向',t.cast.map((v,i)=>({key:i,label:v+' → '+t.cast[1-i]})),labForm.sender||0,v=>{labForm.sender=Number(v);delete labForm.sendHand;delete labForm.takeHand;show('continuity')})),
       group('two',select('递方 · 本人用手',hands,labForm.sendHand||(labForm.sender?'左手':'右手'),v=>{labForm.sendHand=v;clear()}),
         select('接方 · 本人用手',hands,labForm.takeHand||(labForm.sender?'右手':'左手'),v=>{labForm.takeHand=v;clear()})),
       group('two',select('参考来源',sources,labForm.src,v=>{labForm.src=v;show('continuity')}),
       field('参考时点 · 相对本镜起点 ms',labForm.at??350,v=>{labForm.at=v;clear()})),
       field('关键道具 · 只写一件',labForm.prop||'',v=>{labForm.prop=v;clear()}),
       field('描述一个动作、结果及回应动机',labForm.goal||'',v=>{labForm.goal=v;clear()},2),
       group('cols',...['text','image','video'].map((k,i)=>model(k,['textModelId','imageModelKey','videoModelKey'][i],clear))),
       button('预览三镜调用量',async()=>{
         const a=await api('pipelineLabPreview',{shotId:t.id,source:labForm.src,sender:labForm.sender||0,sendHand:labForm.sendHand,takeHand:labForm.takeHand,atMs:Number(labForm.at??350),goal:labForm.goal,prop:labForm.prop,
           textModelId:choice.textModelId,imageModelKey:choice.imageModelKey,videoModelKey:choice.videoModelKey});
         const display=row();
         const scr=data.screenings.find(z=>z.digest===labForm.src);
         if(scr){const m=player(scr.url);m.onloadedmetadata=()=>{m.currentTime=a.at};display.append(m)}
         const src=t.frames.find(f=>'frame:'+f.id===labForm.src);
         if(src)display.append(image(src.url));
         quote.replaceChildren(card(el('b','一次试拍 · 最多 1 次文本、3 张首帧、3 段 720P 视频，合计 15 秒'),display,
           phaseRail(a.lock),sub(Object.values(a.models).join(' / ')),
           sub('将发送本场的 '+a.fragmentCount+' 段原文依据、人物造型、场景指令和所选参考。只新增候选，不改原片，不自动重试。'),
           button('确认付费试拍',async()=>{
             if(!confirm('确认本次预算？本场会逐镜调用服务，首个失败即停，不会自动重试。'))return;
             await api('pipelineLabStart',{token:a.token,confirm:true,acceptBudget:true});await fresh();show('continuity');
           },'primary')));
       },'primary',data.busy),quote);
     body.append(area);
     for(const trial of [...(data.rehearsals||[])].reverse()){
       const tile=card(el('b','镜 '+trial.number+' · '+trial.phase+' · 提交 '+trial.calls+'/'+(trial.retake?1+trial.retake.budget.images:7)),
         sub(trial.problem||trial.text||'等待编排结果'));
       tile.dataset.labId=trial.id;
       if(trial.lock)tile.append(phaseRail(trial.lock));
       if(trial.retake)tile.append(small('只返工镜 '+trial.retake.shot+' · 保留母版，两个接点均需复核'));
       const list=group('cols');
       for(const r of trial.rows||[]){
         const v=group('',el('b',r.kind+' · '+r.seconds+'s'),sub(r.start+' → '+r.end));
         if(r.video)v.append(player(r.video),small('低变化 '+r.low+'% · 突变 '+r.jumps+' · 对白提醒 '+r.risks));
         else if(r.frame)v.append(image(r.frame));
         if(r.guard?.length)v.append(el('p',r.guard.join('；'),'warn'));
         list.append(v);
       }
       tile.append(list);
       if(trial.reel){tile.append(player(trial.reel));desk(trial,tile)}
       else if(trial.status==='ready')tile.append(button('本地连剪三镜',async()=>{await api('pipelineLabAssemble',{id:trial.id,confirm:true});await api('pipelineLabInspect',{id:trial.id,confirm:true});await fresh();jumpTile(trial.id)}));
       else if(trial.status==='interrupted')tile.append(el('p','任务中断，请核对服务商回执，未自动补交。','warn'));
       body.append(tile);
     }
     if(stateHint())poll=setTimeout(()=>run(async()=>{await fresh();show('continuity')}),4000);
   }
   function titleClock(n){return stamp(n/30)+' · '+String(n%30).padStart(2,'0')+' 帧'}
   function saveSubs(srt){
     const link=el('a'),url=URL.createObjectURL(new Blob(['\uFEFF'+srt],{type:'text/plain;charset=utf-8'}));
     link.href=url;link.download='episode-'+episode+'-plan.srt';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
   }
   async function localWork(what,inputs){
     const timer=setInterval(async()=>{try{const j=await api('pipelineProgress');if(j.total)footer.textContent='本机处理 '+j.finished+' / '+j.total}catch{}},1200);
     try{return await api(what,inputs)}finally{clearInterval(timer)}
   }
   function timelinePage(tasks){
     const versions=data.screenings;
     if(!versions.length){body.append(sub('在「试拍与成片」先做一版本地试映。这里按实际成片时钟测声画、查跳切，不发往远端。'));return}
     if(!versions.some(s=>s.digest===labScreen))labScreen=versions.at(-1).digest;
     const src=versions.find(s=>s.digest===labScreen);
     if(!timeline&&data.audit?.source===src.digest){timeline=data.audit;editRows=structuredClone(timeline.proposal)}
     const source=src.digest;
     const jump=i=>{cutPos=i;show('continuity')};
     const options=row(select('选底片',versions.map((v,i)=>({key:v.digest,label:'试映 '+(i+1)+' · '+v.seconds+' 秒'})),source,v=>{
       timeline=null;labScreen=v;cutPos=0;onlyFlags=false;show('continuity')}),
       button('扫描声画和镜头 · 免费',async()=>{
         if(timeline&&!confirm('重新扫描会替换当前未导出的剪点。继续？'))return;
         timeline=await localWork('pipelineAnalyze',{source});editRows=structuredClone(timeline.proposal);
         cutPos=0;onlyFlags=false;show('continuity');
       },'primary',data.busy));
     body.append(options);
     if(!timeline){body.append(sub('从整版成片逐镜测量嘴部可见度、声能与嘴形时差、镜内突变和重复起势。时差不稳定时不会自动移轨。'));return}
     const rows=timeline.rows,r=rows[cutPos],c=editRows[cutPos],s=tasks[cutPos];
     const issue=t=>t.warnings.length||t.sync?.reasons.length;
     const item=player(src.url),stage=group('stage'),side=el('aside');
     function clock(i){return r.at+i/30}
     item.onloadedmetadata=()=>{item.currentTime=clock(c.in??0)};
     const updateDuration=()=>{const frames=editRows.reduce((t,y)=>t+(y.skip?0:y.out-y.in),0);
       busyText='试剪 '+titleClock(frames)+'  /  底片 '+stamp(src.seconds)+' · 30fps · 不改选用';footer.textContent=busyText};
     updateDuration();
     body.append(row(small(rows.filter(y=>y.reset).length+' 处疑似重复起势 · '+rows.filter(y=>y.changes.length).length+' 镜有突变 · '+rows.filter(y=>y.sync?.eligible).length+' 处可核对独立干声'),
       button(onlyFlags?'显示所有镜头':'只看有提示',()=>{onlyFlags=!onlyFlags;jump(cutPos)}),
       button('重置为完整底片',()=>{editRows=rows.map(t=>({number:t.number,in:0,out:t.seconds*30,shiftMs:0}));jump(0)}),
       button('恢复建议剪点',()=>{editRows=structuredClone(timeline.proposal);jump(0)})));
     for(const [i,y] of rows.entries()){
       if(onlyFlags&&!issue(y))continue;
       const b=button('',()=>jump(i),cutPos===i?'on':'');b.append(el('b',String(i+1).padStart(2,'0')+' · '+stamp(y.at)),
         small(editRows[i].skip?'略去':y.kind),small(y.reset?'疑似重复起势':y.changes.length?'检查镜内突变':y.spoken?(y.sync?.eligible?'可试校准':'需复听'):'无对白'));
       side.append(b);
     }
     const info=r.sync;
     const controls=row(button('从剪点播放',async()=>{item.currentTime=clock(c.in??0);item.ontimeupdate=()=>{if(item.currentTime>=clock(c.out??r.seconds*30))item.pause()};await item.play()}),
       button('看前后接点',async()=>{item.ontimeupdate=null;item.currentTime=Math.max(0,r.at-1.5);await item.play()}));
     const note=card(el('div','镜 '+r.number+' · '+r.kind+' · '+s.scene,'kicker'),item,controls,el('p',r.warnings.join('；'),'warn'));
     if(info){
       note.append(el('p',s.speaker+'　'+s.line),sub('可见 '+Math.round(info.coverage*100)+'%　·　'+(info.offset==null?'无可靠时差':'嘴部相对声音 '+info.offset+' ms')+'　·　建议移轨 '+info.recommendedMs+' ms'),
         el('p',info.reasons.join('；'),'warn'),small('声能只用于保护可能的发音，不是转写。正数延后声音，负数提前；混合音轨不移位。请到 04 用同句独立干声校准。'));
     }
     const fieldN=(label,obj,k,def)=>field(label,obj[k]??def,v=>{obj[k]=v.trim()?Number(v):def;updateDuration()});
     const rule=(name,obj,k,rerender=false)=>{
       const label=el('label','','checkrow'),tick=el('input');tick.type='checkbox';tick.checked=!!obj[k];
       tick.onchange=()=>{obj[k]=tick.checked;updateDuration();if(rerender)jump(cutPos)};
       label.append(tick,el('span',name));return label;
     };
     const ranges=card(el('b','剪点 · 单镜总计 '+(r.seconds*30)+' 帧'),
       group('cols',fieldN('入点帧（含）',c,'in',0),fieldN('出点帧（不含）',c,'out',r.seconds*30),fieldN('放大 1–2 倍',c,'zoom',1)),
       group('two',fieldN('中心 X（0–1）',c,'cx',.5),fieldN('中心 Y（0–1）',c,'cy',.5)));
     if(!info)ranges.append(rule('略去本镜，允许作为同场反应画面',c,'skip',true));
     if(info){
       ranges.append(rule('已复听计划外声能与入出点',c,'reviewExtra'));
       const usable=rows.filter((z,i)=>!z.spoken&&z.sceneNo===r.sceneNo&&editRows[i].skip);
       if(usable.length){
         ranges.append(select('尾段切至同场反应，保留本镜声音',[{key:'0',label:'不切出'},...usable.map(z=>({key:z.number,label:'第 '+z.number+' 镜'}))],
           c.cover?.number||0,v=>{if(+v)c.cover={number:+v,from:0,at:Math.max(c.in+15,c.out-45)};else delete c.cover;jump(cutPos)}));
         if(c.cover)ranges.append(group('two',fieldN('本镜切出帧',c.cover,'at',c.out-45),fieldN('反应镜起点帧',c.cover,'from',0)));
       }
     }
     stage.append(note,ranges,button('按本版剪点导出 · 不改原片',async()=>{
       if(!confirm('将另存试剪候选，保留原片，不更新正式选用。确定？'))return;
       await localWork('pipelineConform',{source,key:timeline.key,cuts:editRows,screenOnly:true,confirm:true});
       await fresh();jump(cutPos);
     },'primary',data.busy));
     body.append(group('production',side,stage));
     const active=side.querySelector('.on');if(active)requestAnimationFrame(()=>{side.scrollTop=active.offsetTop-side.offsetTop-30;side.scrollLeft=active.offsetLeft-side.offsetLeft-12});
     const edits=(data.edits||[]).filter(o=>o.source===source).reverse();
     for(const [i,t] of edits.entries()){
       const d=el('details');d.open=!i;
       const a=el('a','打开候选');a.href=t.url;a.download='screen-edit.mp4';a.target='_blank';a.rel='noopener';
       d.append(el('summary',t.audition?'试听 · 第 '+t.audition.number+' 镜 · '+t.audition.shiftMs+' ms':'试剪 · '+t.seconds.toFixed(2)+' 秒 · '+t.frames+' 帧'),
         player(t.url),row(a,button('另存计划字幕',()=>saveSubs(t.srt),'',!t.srt.trim())));
       if(t.cuts)d.append(button('沿用这版剪点',()=>{editRows=structuredClone(t.cuts);jump(0)}));
       if(t.residuals.length)d.append(sub(t.residuals.map(u=>'镜 '+u.number+' · 复测 '+(u.offset==null?'没有可靠时差':u.offset+' ms')).join('；')));
       body.append(d);
     }
   }
   const picks=new Map();
   let filter='all',coverage='',useLibrary=false,take='',lead='',atmosphere='none',light=true,sound=true;
   function produce(){
     const {tasks,locked,qa}=data;
     const ready=qa.selected,images=tasks.filter(x=>x.frames.length).length;
     const x=tasks[pos]||tasks[0],shotId=x.id,side=el('aside'),stage=group('stage');
     const refresh=async()=>{await fresh();show('produce')};
     const labels={retake:'重拍',listen:'复听',check:'待审',visual:'看动作',blocked:'需修复'};
     const pick=s=>s.takes.find(t=>t.id===picks.get(s.id))||s.takes.find(t=>t.id===s.job?.id)||s.takes.at(-1);
     const usable=t=>t?.state==='ready'&&t?.gate?.playable;
     const pending=s=>s.takes.some(t=>['submitting','waiting','downloading','checking'].includes(t.state));
     const label=s=>pending(s)?'生成中':s.job?.selected&&s.job.gate.approved?'已审':s.job?labels[s.job.gate.level]:s.frames.length?'已有图':'待拍';
     const inFilter=(s,k)=>k==='all'||(k==='retake'?label(s)==='重拍':k==='listen'?label(s)==='复听':k==='open'?label(s)!=='已审':false);
     const reset=i=>{pos=i;first='';coverage='';take=lead='';useLibrary=false;show('produce')};
     busyText='首帧 '+images+'/'+tasks.length+'  ·  已审视频 '+ready+'/'+tasks.length+'  ·  试映不改变选用';
     const head=group('proofHead',group('',el('div','镜头验收   /   '+stamp(locked.total),'kicker'),el('h2',locked.chapter.label)),
       row(el('span',qa.spoken+' 镜对白','stat'),el('span',qa.alerts+' 镜提醒','stat'),el('span',qa.retake.length+' 镜优先返工','stat urgent')));
     const quick=row();
     for(const [k,title] of [['all','全部'],['retake','优先重拍'],['listen','待复听'],['open','未审完']]){
       const rows=tasks.filter(t=>inFilter(t,k));
       quick.append(button(title+' '+rows.length,()=>{filter=k;reset(tasks.indexOf(rows[0]))},filter===k?'on':'',!rows.length));
     }
     quick.append(button('查连戏',()=>{subpage='story';show('continuity')}));
     quick.append(button('试映与导出',()=>{finish.scrollIntoView({block:'center'})}));
     body.append(head,quick);
     if(qa.prior.length)body.append(small('有 '+qa.prior.length+' 镜为旧版选用，已保留。新标准下须重拍或逐镜复核；不会自动替换。'));
     body.append(group('production',side,stage));
     if(!tasks.some(t=>inFilter(t,filter)))filter='all';
     tasks.forEach((s,i)=>{
       if(!inFilter(s,filter))return;
       const jump=button('',()=>reset(i),i===pos?'on':'');
       jump.dataset.shot=String(i+1);
       jump.append(el('b',String(i+1).padStart(2,'0')+'　'+stamp(s.at)),el('span',label(s),s.job?.gate.level==='retake'?'warn':'soft'),small(s.phase+' · '+(s.speaker||'无对白')));
       side.append(jump);
     });
     const highlight=side.querySelector('.on');
     if(highlight)requestAnimationFrame(()=>{side.scrollTop=highlight.offsetTop-side.offsetTop-60;side.scrollLeft=highlight.offsetLeft-side.offsetLeft-30});
     const caption=el('div','镜 '+x.number+'  /  '+x.seconds+' 秒    ·    同场 '+x.cast.join('、'),'kicker');
     const preview=group(''),clip=group('');
     const previewMotion=async()=>{
       const y=await api('pipelineMotionPreview',{shotId,first,videoModelKey:choice.videoModelKey,takeId:take||undefined,leadMs:lead===''?undefined:Number(lead)}),p=y.plan;
       preview.replaceChildren(card(el('b',p.model+' · '+p.seconds+'s · '+p.resolution+' · '+(p.speech?'原生对白':'无对白')),
         el('p',p.beats.map(t=>t.start+'–'+t.end+'s    '+t.action).join('\n')),
         sub(p.speech?.lines?.map(l=>l.name+'：'+(l.on/1000)+'–'+(l.off/1000)+' 秒 · '+(l.take?'干声实测':'字数估时')+'\n'+l.text).join('\n')||'不发送音色样本'),el('p',p.warnings.join('；'),'warn'),
         button('提交本镜视频 · 1 次',async()=>{
           if(!confirm('发送选定首帧及动作和台词，可能消耗额度。原生对白不保证锁定音色。保留全部旧版本，不重试。'))return;
           await api('motionGenerate',{token:y.token,confirm:true,accept:true,confirmAudio:true,newTake:!!x.job});
           await refresh();
         },'primary',data.busy)));
       preview.scrollIntoView({block:'nearest'});
     };
     const previewFrame=async()=>{
       const reblock=x.sequence?.flip===true;
       if(reblock&&!confirm('本场左右顺序发生变化。请确认已在全景中交代换位，否则返回调整分镜。'))return;
       const y=await api('pipelineFramePreview',{shotId,imageModelKey:choice.imageModelKey,coverage,useLibrary,reblock});
       preview.replaceChildren(card(el('b',y.model+' · '+(y.coverage==='speaker'?'说话人近景':'场面调度')+' · 出镜 '+y.visible+' 人'),
         y.refs.length?row(...y.refs.map(image),small('将发送以上参考；核对面貌、衣装和方位。')):sub('没有匹配的同人参考，首次试拍只使用造型文字。可先在角色库完成定妆。'),
         el('p',y.prompt),button('生成本镜首帧 · 1 次',async()=>{
           if(!confirm('只提交本镜及预览中的参考图，可能消耗额度。继续？'))return;
           if(y.needsCheck&&!confirm('上次首帧结果不明确。已向服务商核对并同意重新计费吗？'))return;
           msg.textContent='正在生成首帧…';
           const f=await api('pipelineFrame',{token:y.token,confirm:true,newTake:!!x.frames.length,reconciled:!!y.needsCheck});
           first='pipeline:'+f.id;msg.textContent='';await refresh();
         },'primary',data.busy)));
       preview.scrollIntoView({block:'nearest'});
     };
     const clear=()=>preview.replaceChildren();
     const options=group('two',model('image','imageModelKey',clear),model('video','videoModelKey',clear));
     coverage=coverage||(x.line?'speaker':'ensemble');
     const settings=group('two',select('新首帧景别',[
       ...(x.line?[{key:'speaker',label:'正反打 · 只拍 '+x.speaker}]:[]),{key:'ensemble',label:'场面调度 · 同场人物'}],coverage,v=>{coverage=v;clear()}),
       select('参考来源',[{key:'episode',label:'本集同组首帧优先'},{key:'studio',label:'角色库 · 半身 + 全身'}],useLibrary?'studio':'episode',v=>{useLibrary=v==='studio';clear()}));
     if(x.line){
       settings.append(select('台词计时（不上传干声）',[{key:'',label:'按字数估时 · '+x.lineMs+' ms'},...x.voices.map(t=>({key:t.id,label:t.label}))],take,v=>{take=v;clear()}),
         field('开口时间 ms · 空白为自动',lead,v=>{lead=v;clear()}));
     }
     const frames=row();
     if(!x.frames.some(f=>f.id===first))first=x.frames.at(-1)?.id||'';
     for(const f of x.frames){
       const b=button('',()=>{first=f.id;show('produce')},first===f.id?'on':'');
       b.append(image(f.url),el('br'),small((f.coverage==='speaker'?'说话人近景':'同场')+' · '+f.links+' 参考'));
       frames.append(b);
     }
     const editBox=el('details');editBox.open=!x.takes.length;
     editBox.append(el('summary','单镜试拍 / 返工　·　只生成候选'),options,settings,frames,
       sub('景别用于生成新首帧，提交视频只使用上方选定的图。'),row(button('预览首帧指令',previewFrame),button('预览动态与对白',previewMotion,'primary',!first),button('导演调度',()=>{dialog.close();window.VicRoles.open(projectId,episode,null,'direction')})),preview);
     stage.append(card(caption,el('h2',x.scene),x.line?el('p',x.speaker+'：“'+x.line+'”'):small('无对白'),small(x.action+' → '+x.end)),editBox,clip);
     const comparisons=group('comparison');
     const downloads=(url,name)=>{
       const n=el('a','打开视频 ↗');n.href=url;n.target='_blank';n.rel='noopener';n.download=name;return n;
     };
     for(const [i,t] of [...x.takes].reverse().entries()){
       const gate=t.gate,ok=t.selected&&gate.approved;
       const j=card(el('b','版本 '+(x.takes.length-i)+' · '+(ok?'已审选用':t.state==='ready'?labels[gate.level]:'视频状态：'+t.state)));
       if(t.url){
         const video=player(t.url);video.muted=false;
         const cue=t.cue?.[0];
         const jump=button('从台词前播放',async()=>{
           for(const other of box.querySelectorAll('video'))if(other!==video)other.pause();
           video.currentTime=Math.max(0,cue.start/1000-.4);await video.play();
         });
         j.append(video);if(cue)j.append(row(jump,small((cue.start/1000)+'–'+(cue.end/1000)+' s')));
       }
       if(t.state!=='ready')j.append(sub(t.note||'等待服务返回'));
       if(t.quality){
         const q=t.quality;
         j.append(sub((q.seconds||'未测')+' 秒 · 低变化 '+(q.lowPct??'未测')+'% · '+(q.hasAudio?'有音轨':'无音轨')),
           small((t.lip?.lines||[]).map(l=>'口部可见 '+Math.round(100*l.coverage)+'% · '+(l.offset==null?'时差待核实':(l.offset>0?'滞后 ':l.offset<0?'提前 ':'约 ')+Math.abs(l.offset)+' ms'+(l.edge?'（搜索边界）':''))).join('；')));
         if(gate.reasons.length)j.append(el('p',gate.reasons.join('；'),'warn'));
         if(q.flags?.length){const d=el('details');d.append(el('summary','动态检查 '+q.flags.length+' 项'),sub(q.flags.join('；')));j.append(d)}
       }
       if(t.state==='ready')j.append(sub(integrityText(t.integrity)),button('本机复检角色与切点',async()=>{
         await api('motionIntegrity',{confirm:true,jobId:t.id});await refresh();
       },'',data.busy));
       if(t.integrity?.analysis)j.append(sub(settleText(t.integrity.analysis)));
       if(t.correction)j.append(sub(patchText(t.correction)));
       if(t.canCorrect)j.append(button('仅校正对白干声',async()=>{
         if(!confirm('本机校正并复测？声轨不匹配时停止，原版和选用不变。'))return;
         await api('motionCorrect',{jobId:t.id,token:t.integrity.token,confirm:true});await refresh();
       },'',data.busy));
       if(usable(t))j.append(button(pick(x)===t?'✓ 试映使用此版':'仅加入试映',()=>{picks.set(shotId,t.id);show('produce')},pick(x)===t?'on':''));
       if(t.state==='ready'&&gate.level==='retake')j.append(button('准备说话人重拍',async()=>{
         coverage='speaker';editBox.open=true;await previewFrame();
       }));
       if(t.state==='ready'&&!ok&&gate.playable&&gate.level!=='retake'){
         const note=x.line?'已逐句复听，核对说话人、口型和音轨':'已核对动作、道具、角色及连戏';
         const accept=button('核对后选用',async()=>{
           if(!confirm(note+'？'+(gate.level==='listen'?'本镜有未决提醒，请只在人工复看后确认。':'')))return;
           await api('motionSelect',{confirm:true,jobId:t.id,reviewed:true,speechReviewed:true,listened:true,reviewToken:gate.token,acceptWarnings:gate.level==='listen'});
           picks.delete(shotId);await refresh();
         },'',true);
         const review=el('label','', 'checkrow'),tick=el('input');tick.type='checkbox';
         tick.onchange=()=>{accept.disabled=!tick.checked};review.append(tick,el('span',note));
         j.append(review,accept);
       }
       comparisons.append(j);
     }
     clip.append(comparisons);
     if(x.takes.length)clip.append(button('真实动态 · 质检与原任务查询',()=>{dialog.close();window.VicRoles.open(projectId,episode,null,'motion')}));
     if(data.busy&&tasks.some(pending))poll=setTimeout(()=>run(refresh),3100);
     const chosen=tasks.map(pick),optionsForCut=group('cols',
       select('曝光',[{key:'auto',label:'柔和提亮暗镜'},{key:'keep',label:'保留原亮度'}],light?'auto':'keep',v=>light=v==='auto'),
       select('响度',[{key:'auto',label:'逐镜平衡'},{key:'keep',label:'保持增益'}],sound?'auto':'keep',v=>sound=v==='auto'),
       select('连续底声',[{key:'none',label:'不添加'},{key:'room',label:'室内底声'},{key:'rain',label:'轻雨氛围'}],atmosphere,v=>atmosphere=v));
     const variant=tasks.filter(t=>pick(t)?.id!==t.job?.id).map(t=>t.number);
     const proof=async()=>{
       if(!confirm('按试映版本在本机生成 30fps 预览，保留所有警示和旧版选用，不会自动发布。继续？'))return;
       const progress=setInterval(async()=>{
         try{const j=await api('pipelineProgress');if(j.total)footer.textContent='本地编码 '+j.finished+' / '+j.total+' 镜'}catch{}
       },1500);
       try{
         await api('pipelineScreen',{confirm:true,rev:data.rev,screenOnly:true,ids:chosen.map(t=>t.id),light,sound,atmosphere});
         await refresh();box.querySelector('.export').scrollIntoView({block:'nearest'});
       }finally{clearInterval(progress)}
     };
     const finish=card(el('h2','试映与导出'),sub('本机生成，与正式选用分开。已指定替代镜头：'+(variant.join('、')||'无')+'。未复核镜头仅供试映。'),optionsForCut,
       row(button('生成试映版 · 本地',proof,'primary',chosen.some(t=>!usable(t))||data.busy),button('生成候选成片',async()=>{await api('pipelineCut',{confirm:true,rev:data.rev});await refresh()},'',ready!==tasks.length||data.busy)),
       small('正式流程：'+ready+'/'+tasks.length+' 镜已审。高风险须重拍，其他对白需逐句复听。'));
     finish.className='export';
     for(const screen of [...data.screenings].reverse()){
       const d=el('details');d.open=screen===data.screenings.at(-1);
       d.append(el('summary','试映 · '+screen.seconds+' 秒 · '+screen.notices.length+' 镜待核对'),player(screen.url),row(downloads(screen.url,'screening.mp4'),button('保存计划字幕 SRT',()=>{
         const link=el('a'),url=URL.createObjectURL(new Blob(['\uFEFF'+screen.srt],{type:'text/plain;charset=utf-8'}));
         link.href=url;link.download='episode-'+episode+'.srt';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
       },'',!screen.srt.trim())));
       finish.append(d);
     }
     for(const c of data.cuts){const d=el('details');d.append(el('summary','历史合片 · '+c.seconds.toFixed(1)+' 秒'),player(c.url));finish.append(d)}
     stage.append(finish);
   }
   box.append(el('style',style),dialog);dialog.append(main);main.append(header,nav,msg,body,footer);
   dialog.oncancel=e=>{if(working||!unsaved())e.preventDefault()};
   dialog.onclose=()=>{clearTimeout(poll);host.remove()};
   header.append(el('b','小说流水线'),button('关闭',()=>dialog.close()));
   dialog.showModal();run(()=>reload());
 }
 window.VicPipeline={open};
})();
