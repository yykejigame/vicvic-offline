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
@media(max-width:760px){header,section,nav,footer{padding:10px 13px}.cols,.two,.production{grid-template-columns:minmax(0,1fr)}.production aside{display:flex;overflow:auto}.production aside button{min-width:130px}nav{gap:3px}nav button{padding:5px}article{padding:11px}header b{font-size:15px}}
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
 function open(projectId,episode=1){
   if(document.getElementById('vic-pipeline'))return;
   const host=el('div');host.id='vic-pipeline';document.body.append(host);
   const box=host.attachShadow({mode:'open'}),dialog=el('dialog'),main=el('main'),nav=el('nav'),body=el('section'),msg=el('div','','msg'),footer=el('footer'),header=el('header');
   let data,working=false,choice={},sample,editing=false,pos=0,first='',busyText='',poll;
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
     choice={...data?.keys,index:data?.chapters?.find(c=>!c.front)?.index,total:180,hook:0};
     sample=null;show(page||(data?.draft?'edit':data?.locked?'produce':data?.editable?'plan':'source'));
   }
   function show(page){
     if(!dialog.open)return;
     clearTimeout(poll);editing=false;busyText='';
     header.replaceChildren(group('',el('b','小说流水线'),el('span',data?data.title+'  /  第 '+episode+' 集':'独立导入 · 不覆盖已有短剧')),row(button('刷新',async()=>{if(unsaved())await reload()}),button('关闭',()=>{if(unsaved())dialog.close()})));
     nav.replaceChildren();
     for(const [id,label,disabled] of [['source','01  原著',false],['plan','02  选章与钩子',!data?.editable],['edit','03  分镜审稿',!data?.draft],['produce','04  试拍与成片',!data?.locked]]){
       nav.append(button(label,()=>{if(page!==id&&unsaved())show(id)},id===page?'on':'',disabled));
     }
     body.replaceChildren();body.scrollTop=0;
     ({source,plan,edit,produce})[page]();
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
   function produce(){
     const {tasks,locked}=data;
     const ready=tasks.filter(x=>x.job?.selected).length,images=tasks.filter(x=>x.frames.length).length;
     const x=tasks[pos]||tasks[0],shotId=x.id,side=el('aside'),stage=group('stage');
     const refresh=async()=>{await fresh();show('produce')};
     busyText='首帧 '+images+'/'+tasks.length+'  ·  已审视频 '+ready+'/'+tasks.length+'  ·  每次只提交当前镜';
     body.append(el('h2',locked.chapter.label+'   ·   '+stamp(locked.total)),sub(locked.goal),group('production',side,stage));
     tasks.forEach((s,i)=>side.append(button(stamp(s.at)+' · '+s.phase+'  '+(s.job?.selected?'✓':s.job?.state==='ready'?'待审':s.frames.length?'有图':'待拍'),()=>{pos=i;first='';show('produce')},i===pos?'on':'')));
     const caption=el('div','镜 '+x.number+'   /   '+x.seconds+' 秒    ·    '+x.cast.join('、'),'kicker');
     const preview=group(''),clip=group('');
     const previewMotion=async()=>{
       const y=await api('pipelineMotionPreview',{shotId,first,videoModelKey:choice.videoModelKey}),p=y.plan;
       preview.replaceChildren(card(el('b',p.model+' · '+p.seconds+'s · '+p.resolution+' · '+(p.speech?'原生对白':'无对白')),
         el('p',p.beats.map(t=>t.start+'–'+t.end+'s    '+t.action).join('\n')),
         sub(p.speech?.lines?.map(l=>l.name+'：'+l.text).join('\n')||'不发送音色样本'),el('p',p.warnings.join('；'),'warn'),
         button('提交本镜视频 · 1 次',async()=>{
           if(!confirm('发送首帧及本镜表演指令，可能消耗额度。原生对白不保证锁定音色。继续？'))return;
           await api('motionGenerate',{token:y.token,confirm:true,accept:true,confirmAudio:true,newTake:!!x.job});
           await refresh();
         },'primary')));
     };
     const previewFrame=async()=>{
       const y=await api('pipelineFramePreview',{shotId,imageModelKey:choice.imageModelKey});
       preview.replaceChildren(card(el('b',y.model+' · 竖屏试拍'),
         y.ref?row(image(y.ref),small('将发送这张同组演员参考；请核对身份。')):sub('没有同组参考，依造型文字试拍。严格锁脸请先在角色库建立图集并用导演调度。'),
         el('p',y.prompt),button('生成本镜首帧 · 1 次',async()=>{
           if(!confirm('仅向图片模型提交本镜内容，可能消耗额度。继续？'))return;
           if(y.needsCheck&&!confirm('上次首帧结果不明确。已向服务商核对并同意重新计费吗？'))return;
           msg.textContent='正在生成首帧…';
           const f=await api('pipelineFrame',{token:y.token,confirm:true,newTake:!!x.frames.length,reconciled:!!y.needsCheck});
           first='pipeline:'+f.id;msg.textContent='';await refresh();
         },'primary')));
     };
     const switchModels=()=>preview.replaceChildren();
     const options=group('two',model('image','imageModelKey',switchModels),model('video','videoModelKey',switchModels));
     const frames=row();
     if(!x.frames.some(f=>f.id===first))first=x.frames.at(-1)?.id||'';
     for(const f of x.frames){
       const b=button('',()=>{first=f.id;show('produce')},first===f.id?'on':'');
       b.append(image(f.url),el('br'),small(f.kind==='pipeline'?'试拍首帧':'导演参考'));
       frames.append(b);
     }
     stage.append(card(caption,el('h2',x.scene),el('p',x.start+' → '+x.action+' → '+x.end),x.line?el('p',x.speaker+'：“'+x.line+'”'):small('无对白'),options,frames,
       row(button('预览首帧指令',previewFrame),button('预览动态与对白',previewMotion,'primary',!first),button('导演调度',()=>{dialog.close();window.VicRoles.open(projectId,episode,null,'direction')}))),preview,clip);
     for(const [i,job] of [...x.takes].reverse().entries()){
       const j=card(el('b','版本 '+(x.takes.length-i)+' · '+(job.selected?'已审选用':job.state==='ready'?job.blocked?'需调整':'待审看':'视频状态：'+job.state)),sub(job.note||''));
       if(job.url)j.append(player(job.url));
       if(job.blocked&&job.state==='ready')j.append(el('p',job.blocked,'warn'));
       if(job.quality){
         const q=job.quality;
         j.append(sub((q.seconds||'未测')+' 秒 · 低运动 '+(q.lowPct??'未测')+'% · 音轨 '+(q.hasAudio?'有':'待核对')),
           el('p',[...(q.flags||[]),...(job.lip?.flags||[]),...(job.lip?.lines||[]).flatMap(l=>l.risks||[])].join('；'),'warn'),
           small((job.lip?.lines||[]).map(l=>l.speaker+' · 嘴部时差估计 '+(l.offset==null?'待核实':l.offset+' ms')+'（需人工复核）').join('；')));
       }
       if(job.state==='ready'&&!job.selected&&!job.blocked)j.append(button('已审看动作、角色及音画 · 选用',async()=>{
         await api('motionSelect',{confirm:true,jobId:job.id,reviewed:true,speechReviewed:true});await refresh();
       }));
       j.append(button('真实动态 · 质检与原任务查询',()=>{dialog.close();window.VicRoles.open(projectId,episode,null,'motion')}));
       clip.append(j);
       if(['submitting','waiting','downloading','checking'].includes(job.state)&&data.busy)poll=setTimeout(()=>run(refresh),3000);
     }
     const final=card(el('b','本地合片 · '+ready+'/'+tasks.length+' 镜已审'),sub('仅拼接经过审看和时长、动态检查的真视频。缺镜不补静帧，仅生成候选。'),
       button('生成候选成片',async()=>{await api('pipelineCut',{confirm:true,rev:data.rev});await refresh()},'primary',ready!==tasks.length));
     for(const c of data.cuts)final.append(player(c.url));stage.append(final);
   }
   box.append(el('style',style),dialog);dialog.append(main);main.append(header,nav,msg,body,footer);
   dialog.oncancel=e=>{if(working||!unsaved())e.preventDefault()};
   dialog.onclose=()=>{clearTimeout(poll);host.remove()};
   header.append(el('b','小说流水线'),button('关闭',()=>dialog.close()));
   dialog.showModal();run(()=>reload());
 }
 window.VicPipeline={open};
})();
