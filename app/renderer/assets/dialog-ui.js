(function(){
  'use strict';
  const windowId=sessionStorage.vicWindow ||= crypto.randomUUID();
  let pending=false, revision=0;
  window.VicScope={windowId};
  window.VicContinue=async(projectId,episode)=>{
    if(pending||!projectId)return;
    const draft=document.querySelector('textarea[data-testid="chat-input"]');
    if(draft?.value.trim()&&!confirm('切换项目会关闭未发送的输入，仍要继续？'))return;
    pending=true;revision++;
    try{
      const r=await fetch(window.__vicvicApiBase+'/drama/session/switch',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...window.VicScope,projectId,episode})});
      const data=await r.json();
      if(data.obj?.projectId!==projectId)throw Error();
      location.hash='/chat/agent-drama';
      location.reload();
    }catch{pending=false;alert('项目已变化，请刷新后重试。')}
  };
  window.VicScopeRevision=()=>revision;
  window.VicScopeUpdate=state=>{
    const old=window.VicScope.expectedProjectId;
    if(Object.hasOwn(window.VicScope,'expectedProjectId')&&(old!==state.projectId||window.VicScope.expectedEpoch!==state.epoch)&&!pending){
      pending=true;revision++;
      location.reload();
      return;
    }
    window.VicScope={windowId,expectedProjectId:state.projectId,expectedEpoch:state.epoch};
  };
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n};
  const button=(label,fn)=>{
    const b=el('button',label);b.type='button';b.onclick=fn;
    b.style.cssText='border:1px solid #8885;border-radius:9px;padding:5px 9px;margin:3px;font-size:13px;cursor:pointer';
    return b;
  };
  const style=el('style');
  style.textContent=`
  .vv-shelf,.vv-edit{font-size:13px;color:#543397;background:#f6f3ff;border-radius:12px;padding:7px;overflow-wrap:anywhere}
  .vv-shelf button,.vv-edit button{background:white;color:#653ac0;border-color:#dacdf7!important}
  .vv-shelf button:hover,.vv-edit button:hover{background:#ede5ff}
  .vv-shelf input,.vv-edit input:not([type=checkbox]){padding:6px;background:white;color:#322646;border:1px solid #dcd1f7;border-radius:8px;max-width:100%}
  dialog.vv-shelf{margin:auto;width:min(520px,94vw);max-height:75vh;padding:14px;border:0}
  dialog.vv-shelf::backdrop{background:#1b112866}
  .vv-project{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #ded4f4}
  .vv-project>div{min-width:0;flex:1}.vv-project strong,.vv-ep{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
  .vv-project small{display:block;color:#73628e}.vv-project img{width:36px;height:46px;object-fit:cover;border-radius:6px}
  .vv-edit label{display:inline-block;padding:5px}.vv-edit p{white-space:pre-line;margin-bottom:6px}
  `;
  document.head.append(style);
  const norm=x=>x.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();
  function newStory(){
    const input=document.querySelector('textarea[data-testid="chat-input"]');
    if(!input||input.value.trim())return alert('请先保留或发送输入框中的草稿。');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'新建故事：');
    input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
  }
  function row(p){
    const item=el('div'),text=el('div'),title=el('strong',p.title),blank=el('span','◇');
    item.className='vv-project';title.title=p.title;
    item.append(blank);
    const src=p.coverThumbUrl||p.coverUrl;
    if(src?.startsWith(window.__vicvicApiBase+'/media/')){
      const img=el('img');img.alt='';img.onload=()=>blank.replaceWith(img);img.src=src;
    }
    text.append(title,el('small',(p.episodeCount?p.episodeCount+' 集':'集数待核对')+' · '+p.progress+' → '+p.next),
      el('small',(p.last?'上次 · ':'')+'第 '+p.episode+' 集 · '+p.id.slice(-7)));
    item.append(text,button('继续制作',()=>window.VicContinue(p.id,p.episode)));
    return item;
  }
  async function load(node,render){
    const rev=revision,token=Symbol();node.requestToken=token;
    node.replaceChildren(el('span','正在读取项目…'));
    try{
      const res=await fetch(window.__vicvicApiBase+'/drama/list',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}});
      const items=(await res.json()).obj?.items;
      if(!res.ok||!Array.isArray(items))throw Error();
      if(rev===revision&&node.requestToken===token)render(items);
    }catch{if(node.requestToken!==token||rev!==revision)return;node.replaceChildren(button('读取失败 · 重试',()=>load(node,render)))}
  }
  function catalog(ids){
    const modal=el('dialog'),search=el('input'),list=el('div');
    modal.className='vv-shelf';search.placeholder='搜索剧名';search.type='search';
    list.style.cssText='max-height:49vh;overflow:auto;margin-top:10px';
    modal.append(el('strong','全部历史项目'),button('新建短剧',()=>{modal.close();newStory()}),
      button('关闭',()=>modal.close()),el('br'),search,button('清除',()=>{search.value='';search.oninput?.();search.focus()}),list);
    modal.onclose=()=>modal.remove();document.body.append(modal);modal.showModal();search.focus();
    load(list,items=>{
      search.oninput=()=>{
        const hits=items.filter(p=>(!Array.isArray(ids)||ids.includes(p.id))&&norm(p.title).includes(norm(search.value)));
        list.replaceChildren(...(hits.length?hits.map(row):[el('p',items.length?'没有匹配的短剧':'暂无项目，可新建短剧')]));
      };
      search.oninput();
    });
  }
  let expanded;
  function nextStep(box,state){
    if(!state?.projectId)return;
    const step=state.assetSummary?.roleStudio?.plan?.state==='preview'?'角色计划':({characters:'角色图',script:'分集剧本',video:'视频',shots:'分镜和关键帧',cover:'封面',cut:'成片'})[state.stage];
    if(step)box.append(button('下一步 · 查看'+step,()=>window.VicDialogSend?.('查看'+step,{v:1,type:'input'})));
  }
  window.VicShelf=(bar,state)=>{
    const box=el('div'),recent=el('div');
    box.className='vv-shelf';box.style.padding='2px 5px';
    function refresh(){
      recent.hidden=!expanded;
      if(expanded)load(recent,items=>{
        const last=items.find(p=>p.last);
        recent.style.cssText='max-height:17vh;overflow:auto';
        recent.replaceChildren(...(items.length?items.slice(0,3).map(row):[el('span','暂无历史项目')]));
        if(last)recent.prepend(button('继续上次创作',()=>window.VicContinue(last.id,last.episode)));
      });
    }
    if(state&&expanded===undefined)expanded=!state.projectId;
    if(window.VicPipeline){
      box.append(button('小说流水线',()=>window.VicPipeline.open(state?.projectId,state?.episode||1)));
      if(state?.projectId&&sessionStorage.vicResumeBook===state.projectId){
        delete sessionStorage.vicResumeBook;
        window.VicPipeline.open(state.projectId,state.episode||1);
      }
    }
    box.append(button('最近制作',()=>{expanded=!expanded;refresh()}),
      button(state?.projectId?'切换 · 全部历史项目':'全部历史项目',()=>catalog()),button('新建短剧',newStory),recent);
    nextStep(box,state);bar.prepend(box);refresh();
  };
  function editor(root,x){
    root.classList.add('vv-edit');
    root.addEventListener('input',()=>{
      for(const b of root.querySelectorAll('button')){
        if(/^(确认执行|改用|按所选模型)/.test(b.textContent)){b.disabled=true;b.style.opacity='.45'}
      }
      const save=[...root.querySelectorAll('button')].find(b=>b.textContent.startsWith('用现有角色'));
      if(save)save.style.borderColor='#7038cf';
    });
    const people=el('div'),checks=[];
    people.style.cssText='max-height:100px;overflow:auto';
    for(const c of x.cast){
      const label=el('label'),input=el('input');
      input.type='checkbox';input.checked=x.ids.includes(c.slug);input.value=c.slug;
      checks.push(input);label.append(input,' '+c.name);people.append(label);
    }
    root.append(people);
    function field(label,values){
      const input=el('input'),wrap=el('label',label);
      input.value=values.join('、');wrap.append(input);root.append(wrap);
      return ()=>input.value.split(/[、，,]/).map(v=>v.trim()).filter(Boolean);
    }
    const outfits=field('服装（每套用顿号分隔）',x.outfits),angles=field('每套角度',x.angles);
    root.append(el('br'));
    return ()=>({ids:checks.filter(x=>x.checked).map(x=>x.value),outfits:outfits(),angles:angles()});
  }
  function zoom(src,name){
    const modal=el('dialog'),img=el('img');
    img.src=src;img.alt=name;img.style.cssText='max-height:82vh;max-width:90vw;object-fit:contain';
    modal.style.cssText='margin:auto;border:none;background:#111;color:white;border-radius:12px;padding:10px';
    modal.append(img,button('关闭',()=>modal.close()));modal.onclose=()=>modal.remove();
    modal.onclick=e=>{if(e.target===modal)modal.close()};
    document.body.append(modal);modal.showModal();
  }
  window.VicResults=(root,card)=>{
    const d=card.results;
    if(!root||root.dataset.ready||!Array.isArray(d?.items))return;
    root.dataset.ready='1';
    const grid=el('div'),video=['clip','cut'].includes(d.kind);
    root.style.cssText='max-width:100%;width:min(520px,70vw);overflow-wrap:anywhere';
    grid.style.cssText='display:grid;gap:7px;grid-template-columns:repeat(auto-fit,minmax(min(100%,'+(video?220:105)+'px),1fr))';
    for(const item of d.items){
      let u;
      try{u=new URL(item.src)}catch{continue}
      if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(u.origin)||!/^\/media\/[\w.-]+$/.test(u.pathname))continue;
      const src=window.__vicvicApiBase+u.pathname;
      const f=el('figure'),media=el(video?'video':'img');
      media.src=src;media.style.cssText='display:block;width:100%;max-height:260px;object-fit:contain;border-radius:10px;background:#8881';
      if(video){media.controls=true;media.preload='metadata';f.append(media)}
      else{
        media.alt=item.name;media.loading='lazy';
        const b=button('',()=>zoom(src,item.name));
        b.title='查看大图';b.style.cssText='cursor:zoom-in;width:100%;margin:0;padding:0';b.append(media);f.append(b);
      }
      f.style.cssText='margin:0;min-width:0';
      f.append(el('figcaption',item.name));
      if(item.caption)f.append(el('small',item.caption));
      grid.append(f);
    }
    if(grid.childElementCount)root.append(grid);
    if(d.note)root.append(el('p',d.note));
    if(d.catalog){root.append(button('查看历史短剧',()=>catalog(d.catalog)));return}
    const edit=d.editor&&editor(root,d.editor);
    if(d.details){
      const details=el('details'),info=el('p',d.details);
      info.style.whiteSpace='pre-line';details.append(el('summary','范围与依赖'),info);root.append(details);
    }
    for(const a of d.buttons||[]){
      const b=button(a.label,()=>{
        if(window.VicDialogSend?.(a.label,{v:1,type:'action',projectId:card.projectId,token:a.token,edit:edit&&a.label.startsWith('用现有角色')?edit():undefined}))b.disabled=true;
      });
      root.append(b);
    }
    if(!edit||card.projectId!==window.VicScope.expectedProjectId)root.append(button('在对话中继续《'+card.title+'》',()=>window.VicContinue(card.projectId,card.focus?.episode||1)));
    if(d.kind==='character')root.append(button('编辑与重绘…',()=>window.VicRoles?.open(card.projectId,card.focus?.episode||1,d.items?.[0]?.slug)));
  };
})();
