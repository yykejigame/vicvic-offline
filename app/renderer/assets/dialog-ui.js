(function(){
  'use strict';
  const windowId=sessionStorage.vicWindow ||= crypto.randomUUID();
  let pending=false, revision=0;
  window.VicScope={windowId};
  window.VicContinue=async(projectId,episode=1)=>{
    if(pending||!projectId)return;
    const draft=document.querySelector('textarea[data-testid="chat-input"]');
    if(draft?.value.trim()&&!confirm('切换项目会关闭未发送的输入，仍要继续？'))return;
    pending=true;revision++;
    try{
      const r=await fetch(window.__vicvicApiBase+'/drama/session/switch',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({windowId,projectId,episode})});
      const data=await r.json();
      if(data.obj?.projectId!==projectId)throw Error();
      location.hash='/chat/agent-drama';
      location.reload();
    }catch{pending=false;alert('项目已变化，请刷新后重试。')}
  };
  window.VicScopeRevision=()=>revision;
  window.VicScopeUpdate=state=>{
    const old=window.VicScope.expectedProjectId;
    if(old&&old!==state.projectId&&!pending){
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
    if(d.details){
      const details=el('details'),info=el('p',d.details);
      info.style.whiteSpace='pre-line';details.append(el('summary','范围与依赖'),info);root.append(details);
    }
    for(const a of d.buttons||[]){
      const b=button(a.label,()=>{
        if(window.VicDialogSend?.(a.label,{v:1,type:'action',projectId:card.projectId,token:a.token}))b.disabled=true;
      });
      root.append(b);
    }
    root.append(button('在对话中继续《'+card.title+'》',()=>window.VicContinue(card.projectId,card.focus?.episode||1)));
    if(d.kind==='character')root.append(button('编辑与重绘…',()=>window.VicRoles?.open(card.projectId)));
  };
})();
