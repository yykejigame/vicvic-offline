(() => {
  'use strict';
  if (window.VicRoles) return;
  const base=()=>window.__vicvicApiBase||'http://127.0.0.1:38217';
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const split=s=>s.split(/[,，、;\n；]+/).map(x=>x.trim()).filter(Boolean);
  const text=x=>esc(x).replace(/\n/g,'<br>');
  const option=(v,label,on)=>'<option value="'+esc(v)+'" '+(on?'selected':'')+'>'+esc(label)+'</option>';
  const btn=(action,label,value='',css='',disabled=false)=>'<button type="button" class="'+css+'" data-act="'+action+'" data-key="'+esc(value)+'" '+(disabled?'disabled':'')+'>'+esc(label)+'</button>';
  const check=(id,label,on)=>'<label><input type="checkbox" id="'+id+'" '+(on?'checked':'')+'> '+esc(label)+'</label>';
  const field=(id,label,v='')=>'<label>'+esc(label)+'<input id="'+id+'" value="'+esc(v)+'"></label>';
  const image=u=>u && u.startsWith(base()+'/media/')?'<img loading="lazy" src="'+esc(u)+'" alt="角色缩略图">':'<span class="empty">◇</span>';
  const look=x=>x?[x.outfit,x.angle,x.expression,x.pose||'站立'].join(' · '):'基础定妆照';
  const states={archived:'只读 · 已作废',running:'执行中',paused:'已暂停',waiting:'等待',cancelled:'已取消',cancelling:'等待在途任务',failed:'失败',success:'成功',
    noop:'无新增',preview:'待确认',complete:'已完成',expired:'已过期',missing:'缺原文',partial:'仅部分原文',interrupted:'已中断',reuse:'精确复用'};
  const tabs={cast:'分集选角',repair:'旧项目智能修复',plan:'造型预算',qa:'一致性质检',person:'人物与版本',book:'全书提取',shots:'分镜引用',direction:'导演调度',motion:'真实动态'};
  let host,box,dialog,data,tab,focus,filter,query,page,tick,refreshBar,busy,epoch=0,polling=false,dirty=false;
  const $=s=>box.querySelector(s);
  const val=id=>$('#'+id)?.value||'';
  const selected=id=>Array.from($('#'+id).selectedOptions,x=>x.value);
  const person=()=>data.characters.find(c=>c.slug===focus);
  const slots=c=>data.slots.filter(x=>x.slug===c.slug);
  const current=t=>t?.versions.find(v=>v.id===t.selected);
  function mount(bar,state,refresh) {
    refreshBar=refresh;
    const summary=state?.assetSummary?.roleStudio;
    const plan=summary?.plan,b=summary?.book;
    const el=document.createElement('button');
    el.type='button';el.id='vv-role-library';
    el.style.cssText='border:1px solid #8b5cf659;border-radius:7px;padding:3px 9px;color:#7c3aed;font:600 12px system-ui;background:#8b5cf610;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    el.textContent='角色库 · 造型与版本'+(b?'　原著 '+b.completed+'/'+b.total+' 段'+(b.complete?'':'（未全）'):'')+
      (plan?'　'+states[plan.state]+' '+(plan.success+plan.reuse)+'/'+plan.total+' · 失败 '+plan.failed+' · 取消 '+plan.cancelled:'')+
      (summary?.stale?'　'+summary.stale+' 镜待核对':'');
    el.onclick=e=>{e.stopPropagation();open(state?.projectId,state?.episode);};
    bar.querySelector('.vv-step-top')?.appendChild(el);
    const dir=el.cloneNode(false);dir.id='vv-direction';dir.textContent='导演调度';
    dir.onclick=()=>open(state?.projectId,state?.episode,null,'direction');el.after(dir);
    const mv=el.cloneNode(false);mv.id='vv-motion';mv.textContent='真实动态';
    mv.onclick=()=>open(state?.projectId,state?.episode,null,'motion');dir.after(mv);
  }
  const styles=[
    '.speechBody{background:var(--soft)}.speechBody audio{width:100%;max-width:360px;height:34px;margin:4px 0}.speechBody .row{gap:6px}.speechBody summary{margin:6px 0}.speechBody .lineBox{background:var(--bg)}.lineBox{border:1px solid var(--line);border-radius:10px;padding:12px;margin:10px 0;overflow-wrap:anywhere}.sayCue{border-top:1px solid var(--line);padding:7px 0}.sayCue p{margin:2px 0}.lineBox .row strong{margin-right:auto}.speechBody h3{color:var(--accent)}.speechBody textarea{resize:vertical}',
    '#motion{overflow-wrap:anywhere}#motion select,#motion input,#motion textarea{max-width:100%;min-width:0}#motion .grid,.moPair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}#motion .moImage{display:flex;align-items:center;gap:10px;background:var(--soft);padding:10px;border-radius:10px}#motion .moImage img{width:67px;height:104px;object-fit:contain}.moBeat{display:grid;grid-template-columns:50px 68px minmax(0,1fr);align-items:center;gap:9px}.moBeat textarea{resize:vertical}#motion video{display:block;width:100%;max-height:390px;object-fit:contain;background:#17151b;border-radius:8px}.take{display:block;height:auto}.take .moPair{margin:10px 0}.movement{display:flex;flex-wrap:wrap;align-items:end;gap:3px;margin:8px 0}.movement button{font-size:11px;min-width:28px;padding:3px}.movement i{display:block;width:14px;margin:0 auto 4px;border-radius:3px}.motionQA{margin-bottom:10px}.motionQA details{margin:8px 0}#motion h3{margin-top:10px}@media(max-width:760px){main:has(#motion){grid-template-columns:minmax(0,1fr)}main:has(#motion) aside{display:none}#motion .grid,#motion .moPair{grid-template-columns:minmax(0,1fr)}.moBeat{grid-template-columns:auto 85px;gap:2px}.moBeat textarea{grid-column:1/-1}}',
    '.art{background:var(--soft)}.art .row{gap:6px}.art #artMode{margin-left:auto;color:var(--accent);font-size:12px}.artPresets,.artTools{margin:10px 0}.artPresets button{flex:1 1 100px}.artPresets button.active{background:var(--accent);color:white}.art details,.art small,.art label:has(input[type=checkbox]){margin:6px 0}.art details summary{font-weight:600;padding:4px 0}.artCandidate{display:grid;grid-template-columns:minmax(105px,30%) minmax(0,1fr);gap:12px}.artCandidate img{width:100%;height:auto;max-height:360px;object-fit:contain}.artQA{padding:8px 0}.artQA small{margin:5px 0}#direction{overflow-wrap:anywhere}#direction .grid{grid-template-columns:repeat(2,minmax(0,1fr))}#direction input,#direction select{min-width:0}#direction button{white-space:normal;max-width:100%}@media(max-width:760px){main:has(#direction){grid-template-columns:minmax(0,1fr)}main:has(#direction) aside{display:none}#direction .grid,.artCandidate{grid-template-columns:minmax(0,1fr)}.artPresets button{flex:1 1 40%}}',
    ':host{color-scheme:light dark}*{box-sizing:border-box}dialog{--fg:#252230;--sub:#686074;--line:#e8e4ed;--bg:#fff;--soft:#f8f6fc;--accent:#7136d5;background:var(--bg);color:var(--fg);border:1px solid var(--line);width:min(1110px,96vw);height:min(830px,94vh);max-width:none;max-height:none;border-radius:18px;padding:0;box-shadow:0 16px 70px #27154336;font:13px/1.55 -apple-system,system-ui,sans-serif}',
    'dialog::backdrop{background:#221b394d}@media(prefers-color-scheme:dark){dialog{--fg:#eee9f6;--sub:#b8b0c9;--line:#40394d;--bg:#201d28;--soft:#292532;--accent:#bd9bff}}',
    'article{height:100%;display:flex;flex-direction:column}header,nav,.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{padding:14px 18px;border-bottom:1px solid var(--line)}header strong{flex:1;font-size:16px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}button,input,textarea,select{font:inherit;color:inherit;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:6px 10px;max-width:100%}button{cursor:pointer}button:not(:disabled):hover,button.active{border-color:var(--accent);color:var(--accent);background:var(--soft)}button:disabled{opacity:.46;cursor:default}button.primary{background:#763ade;color:#fff}button.primary:hover{background:#6730c7!important;color:white!important}button.warn,.warn{color:#cd6c20}p{margin:7px 0}h3{font-size:15px;margin:14px 0 8px}small,.muted{color:var(--sub);font-size:12px}small{display:block}main{flex:1;min-height:0;display:grid;grid-template-columns:240px 1fr}aside,section{min-width:0;overflow:auto;padding:14px 18px}aside{padding:13px;border-right:1px solid var(--line);background:var(--soft)}section{padding-top:0}nav{position:sticky;top:0;background:var(--bg);padding:12px 0;z-index:1;border-bottom:1px solid var(--line)}#summary{padding:10px 18px;color:var(--sub);background:var(--soft);max-height:118px;overflow:auto}#msg{color:#cc6324;margin:0 16px}#msg:not(:empty){padding:6px}input:not([type=checkbox]),textarea,select{display:block;width:100%;margin:4px 0 8px}input[type=checkbox]{accent-color:var(--accent)}select[multiple]{min-height:95px}textarea{resize:vertical}label{display:block;min-width:0}label:has([type=checkbox]){cursor:pointer}.grid{display:grid;grid-template-columns:1fr 1fr;gap:5px 12px}.role{display:flex;align-items:center;width:100%;gap:8px;margin:5px 0;text-align:left;overflow-wrap:anywhere}img,.empty{flex:none;width:42px;height:48px;object-fit:cover;border-radius:7px;background:var(--soft)}.empty{display:grid;place-items:center;color:var(--sub)}.card{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:10px 0;overflow-wrap:anywhere}.versions{display:flex;gap:8px;overflow:auto}.versions button{width:155px;flex:none;white-space:normal}.versions img{width:100%;height:148px;object-fit:contain}.job{padding:6px;border-top:1px solid var(--line);overflow-wrap:anywhere}.job small{display:inline}summary{cursor:pointer}#tasks{max-height:280px;overflow:auto}progress{width:100%;accent-color:#763ade}a{color:var(--accent)}@media(max-width:760px){main{grid-template-columns:170px 1fr}.grid{grid-template-columns:1fr}aside,section{padding:9px}nav{position:static}}'
  ].join('');
  function people() {
    const rows=new Map(data.casting.rows.map(r=>[r.slug,r]));
    const found=data.characters.filter(c=>{
      const r=rows.get(c.slug);
      const chosen=current(slots(c).find(x=>x.key===data.chosen[c.slug]));
      return [c.name,c.identity,...c.aliases||[],...c.outfits||[],...r.edges.map(e=>e.label)].join(' ').includes(query) &&
        (!filter || (filter==='on'?r.selected:filter==='risk'?r.priority:filter.startsWith('k:')?r.kind===filter.slice(2):filter==='review'?c.review:filter==='missing'?!chosen:chosen?.stale));
    });
    const count=Math.max(1,Math.ceil(found.length/10));
    page=Math.max(1,Math.min(page,count));
    $('#list').innerHTML='<div class="row">'+btn('prev','‹','','',page<=1)+page+' / '+count+btn('next','›','','',page>=count)+'<small>'+found.length+' 人</small></div>'+
      found.slice((page-1)*10,page*10).map(c=>{
        const all=slots(c),v=current(all.find(x=>x.key===data.chosen[c.slug]));
        return '<button type="button" class="role '+(c.slug===focus?'active':'')+'" data-act="person" data-key="'+esc(c.slug)+'">'+image(v?.url)+'<span>'+
          esc(rows.get(c.slug).grade+' · '+c.name)+'<small>'+esc(rows.get(c.slug).kind)+' · '+esc(c.identity||c.aliases?.join('、')||'')+' '+(c.review?'待核对':v?.stale?'引用过期':all.length+' 组')+'</small></span></button>';
      }).join('')+'<input id="addname" placeholder="新人物姓名">'+btn('add','＋ 添加人物');
  }
  function casting(){
    const a=data.casting,selected=a.rows.filter(r=>r.selected);
    const needed=selected.filter(r=>!data.slots.some(t=>!t.look&&t.slug===r.slug&&current(t)?.url)).length;
    return '<h3>第 '+a.ep+' 集 · '+selected.length+' 位演员 · 待补基础照 '+needed+'</h3>'+
      '<p>全书候选 '+a.rows.length+' · 正式人物 '+a.formal+' · 待核对 '+a.rows.filter(r=>r.risk).length+' · 优先冲突 '+a.rows.filter(r=>r.priority).length+'</p>'+
      (data.plan?.legacy?'<p class="warn">旧预览 '+data.plan.total+' 项只读，已作废执行授权。</p>':'')+
      (selected.length?'':'<p>没有已确认的本集名单。请从左侧候选核对身份后手工加入，或在分镜引用中绑定。</p>')+
      '<div class="row">'+btn('smart','按本集重算预览','','primary')+btn('series','预览全体角色缺角')+btn('main','只做 S / A')+btn('approvePage','加入左侧本页已核对人物')+'</div>'+
      '<p>所有正式角色均按六向半身＋正侧背全身核对，每套服装独立。分级不缩减角度。</p>'+
      a.rows.filter(r=>r.selected||r.priority).slice(0,20).map(r=>'<div class="card">'+btn('person',r.grade+' · '+r.name,r.slug)+' '+esc(r.why)+' · '+esc(r.basis)+(r.risk?' · 待核对':'')+'<br>'+esc(r.outfits.join('、'))+'</div>').join('')+
      '<small>摘要最多 20 位。左侧按本集演员或优先冲突翻页，支持关系搜索。</small>';
  }
  function qa(){
    const a=data.casting;
    return '<h3>结构检查 · 视觉待人工比对</h3><p>仅核对归属、引用与版本，未做相似度检测。服装和道具缺少场次记录时需人工检查。</p>'+
      btn('tab','检查过期分镜与绑定','shots')+a.continuity.map(x=>'<p>'+esc(x)+'</p>').join('')+
      a.rows.filter(r=>r.selected||data.plan?.spec?.ids.includes(r.slug)).slice(0,30).map(r=>{
        const ts=slots(r),good=ts.filter(t=>current(t)?.url&&!current(t).stale);
        return '<div class="card">'+btn('person',r.name+' · 查看版本',r.slug)+' 待核对：'+esc(['基础',...data.directions].filter(a=>!good.some(t=>t.look?t.look.angle.includes(a):a==='基础')).join('、')||'无缺角')+
          ts.map(t=>{const v=current(t);return v?'<p>'+esc(look(t.look))+' v'+v.number+' '+(v.stale||!v.url?'引用异常':v.approved?'人工通过':'待视觉比对')+'</p>':''}).join('')+'</div>';
      }).join('');
  }
  function editor() {
    const plan=data.plan, x=plan?.spec||{all:false,ids:data.casting.ids,base:true,smart:true},c=person();
    return '<h3>范围与目标</h3><div class="row">'+check('all','本集全部已选演员',x.all)+check('smartMode','六向＋全身三视图（手填角度可限定）',x.smart)+btn('only','只选当前人物')+check('base','包含基础照',x.base)+
      check('reset','重设身份（更换锚点）',x.reset)+'</div>'+
      '<label>多选角色（⌘ 点选，勾选本集全部时忽略）<select id="who" multiple>'+data.characters.map(c=>option(c.slug,c.name+' · '+(c.identity||c.slug.slice(-5)),x.ids?.includes(c.slug))).join('')+'</select></label>'+
      '<div class="grid"><label>方式<select id="mode">'+option('fill','只补缺图 · 精确匹配才复用',x.mode!=='redraw')+option('redraw','强制重绘 · 每项新版本',x.mode==='redraw')+'</select></label>'+
      '<label>组合<select id="combine">'+option('separate','分别生成 · 不交叉',x.combine==='separate')+option('cross','每套 × 每角度 × 每表情',x.combine==='cross')+option('pairs','只生成逐行配对',x.combine==='pairs')+'</select></label>'+
      field('outfits','服装 · 顿号分隔',(x.outfits||[]).join('、'))+field('angles','角度 · 顿号分隔',(x.angles||[]).join('、'))+
      field('expressions','表情 · 顿号分隔',(x.expressions||[]).join('、'))+field('note','补充画面要求',x.note)+'</div>'+
      '<div class="row">'+btn('dress','日常＋职业')+btn('novel','加入此人原文服装','','',!c?.outfits?.length)+btn('sides','正面＋左右侧')+btn('five','加 45 度及背面')+btn('emote','常用表情')+'</div>'+
      '<label>逐行配对：服装 | 角度 | 表情 | 可选人物 ID（选择逐行配对后生效）<textarea rows="2" id="pairs">'+esc((x.pairs||[]).map(y=>[y.outfit,y.angle,y.expression,y.slug].join(' | ')).join('\n'))+'</textarea></label>'+
      '<p class="muted">无基础照时自动列入前置任务。未勾选重设时，已有锚点仅作为参考；确认后会调用所选图片模型。</p>'+
      field('limit','每批上限 1–24',x.limit??24)+field('budget','每批模型调用预算（次）',x.budget??24)+
      btn('preview','重新计算并预览','','primary')+'<div id="batch"></div>';
  }
  function batch() {
    const p=data.plan,a=data.summary.plan;
    if(!p || !a) return '<p>预览不会发起图片请求。</p>';
    if(p.legacy)return '<p>旧计划只读，执行授权已作废</p>'+btn('smart','按本集重算预览');
    const running=a.state==='running',stop=['running','paused','preview','interrupted'].includes(a.state);
    const canRetry=['failed','interrupted','cancelled'].includes(a.state);
    const actions=[
      a.state==='preview'&&btn('confirm',a.waiting?'确认整批 · '+a.waiting+' 项待执行，可能消耗额度':'确认核对 · 不生成','','primary',dirty||!!a.pending||!!data.plan.modelChanged),
      running&&btn('pause','暂停'),['paused','interrupted'].includes(a.state)&&btn('resume','继续'),
      canRetry && a.failed &&btn('retry','重试全部失败项'),stop&&btn('cancel','取消未执行项','','warn')
    ].filter(Boolean).join('');
    const groups=new Map();
    for(const j of p.jobs) {if(!groups.has(j.slug)) groups.set(j.slug,[]);groups.get(j.slug).push(j);}
    return (p.spec.deferred?.length?'<p>本批先建基础照，另有 '+p.spec.deferred.reduce((n,x)=>n+x.count,0)+' 项待人工通过后再预览，不在本批预算内。</p>':'')+'<div class="card"><b>'+esc(states[a.state])+' · '+esc(p.modelName)+' · '+esc(p.id.slice(0,8))+'</b>'+
      '<p>范围 '+a.people+' 人 · 共 '+p.total+' 项 · 本批 '+p.batch+' / '+p.batches+' · 基础 '+p.jobs.filter(j=>!j.look).length+' · 造型 '+p.jobs.filter(j=>j.look).length+' · 新建 '+a.create+' · 复用 '+a.reuse+' · 重绘 '+a.redraw+' · 预计调用 '+p.calls+' / '+p.spec.budget+' 次 · 单价及成本未知</p>'+
      (p.batches>1?field('batchNo','拆分后指定批次',p.batch)+btn('slice','拆分并重新预览指定批'):'')+
      '<p class="warn">'+text(p.issues.join('\n'))+'</p>'+
      (p.issues.some(x=>/参考图|图片模型|参考素材/.test(x))?data.alternatives.map(o=>btn('compat','本次改用 '+o.label+' 预览',o.key)).join(''):'')+'<div class="row">'+actions+'</div>'+
      '<progress value="'+(a.success+a.reuse)+'" max="'+(a.total||1)+'"></progress><div id="tasks">'+
      [...groups.values()].map(js=>'<details open><summary>'+esc(js[0].name)+' · '+js.length+' 项</summary>'+
      js.map(j=>'<div class="job">'+esc(look(j.look))+'　<small>'+esc((j.missing?'缺失 · ':'')+({redraw:'强制重绘',create:'新建',reuse:'复用'})[j.action]+' · '+states[j.status]+(j.error?' · '+j.error:''))+'</small> '+
        (canRetry && j.status==='failed'?btn('retry','单项重试',j.key):'')+'</div>').join('')+'</details>').join('')+'</div></div>';
  }
  function detail() {
    const c=person();
    if(!c) return '<p>暂无人物，可导入全书或手动添加。</p>';
    const versions=slots(c).map(t=>'<div class="card"><b>'+esc(look(t.look))+(data.chosen[c.slug]===t.key?' · 分镜选用':'')+'</b><div class="versions">'+
      t.versions.slice().reverse().map(v=>'<button type="button" data-act="select" data-slot="'+esc(t.key)+'" data-key="'+esc(v.id)+'" class="'+(v.id===t.selected?'active':'')+'">'+image(v.url)+
        '<br>v'+v.number+(v.legacy?' · 旧版':'')+(v.id===t.selected?' · 选用':' · 恢复并选用')+
        '<small>'+esc(v.model||'')+' '+(v.anchorId?'参考 '+esc(v.anchorId.slice(0,8)):'')+(v.stale?' · 锚点已过期':'')+'</small></button>').join('')+'</div></div>').join('');
    const r=data.casting.rows.find(x=>x.slug===c.slug);
    return gallery(data,focus,chosenSuit,chosenPose,chosenEmotion)+'<h3>'+esc(c.name)+' '+(c.review?' · 待核对':'')+'</h3><small>ID '+esc(c.slug)+'</small><div class="row">'+btn('custom','为此人编辑计划')+
      '<select id="grade">'+['','S','A','B','C','D'].map(g=>option(g,g||'自动 / 未知',g===r.grade)).join('')+'</select>'+
      btn('include','本集加入并锁级')+btn('exclude','本集排除')+btn('unlock','恢复本集自动判断')+btn('undoIdentity','撤销最近身份修改')+
      '<p>'+esc(r.kind+' · 全书 '+r.bookGrade+' · '+r.why+' · '+r.basis)+(r.conflict?' · 同名冲突，请确认身份':'')+'</p>'+
      '<details><summary>关系与来源 '+r.edges.length+'</summary>'+r.edges.map(e=>'<p>'+esc(e.label+' · 章节 '+(e.chapter+1)+' @'+e.start+' '+e.quote)+(e.to?btn('person','查看关联人物',e.to):' · 关系对象待核')+'</p>').join('')+'</details>'+
      slots(c).filter(t=>current(t)).map(t=>btn('approve',(current(t).approved?'已人工通过 ':'人工通过 ')+look(t.look),t.key)).join('')+'</div>'+
      '<div class="grid">'+field('name','姓名',c.name)+field('identity','身份区分',c.identity)+field('aliases','别名',(c.aliases||[]).join('、'))+
      field('wardrobe','剧情服装',(c.outfits||[]).join('、'))+field('bio','小传',c.bio)+field('appearance','固定外观',c.appearance)+'</div>'+
      btn('edit','保存并确认身份','','primary')+'<details class="card"><summary>出场依据与拆并 · '+(c.evidence?.length||0)+'</summary>'+
      (c.evidence||[]).map(ev=>'<p>第 '+(ev.chapter+1)+' 个章节 · 偏移 '+ev.start+' · '+esc((ev.event||'未分类')+' · '+ev.quote)+' '+(ev.confidence==null?'':'置信 '+esc(ev.confidence))+' '+btn('split','拆为独立人物',ev.key)+'</p>').join('')+
      '<select id="mergeTo">'+option('','选择合并到…')+data.characters.filter(x=>x!==c).map(x=>option(x.slug,x.name+' · '+(x.identity||x.slug))).join('')+'</select>'+
      btn('merge','合并并保留独立历史')+c.merged.map(x=>btn('restorePerson','还原 '+x.name,x.slug)).join('')+'</details>'+
      '<p class="muted">更换版本仅更新选用关系。引用旧版本的分镜会标记过期，已有画面不会重跑。</p>'+(versions||'<p>暂无定妆照。</p>');
  }
  function book() {
    const b=data.summary.book;
    return '<h3>原著 · 已保存 '+data.source.chars+' 字</h3><p class="warn">'+esc(data.source.reason)+'</p>'+
      '<div class="card"><label>补导入 UTF-8 原文（仅保存到本机项目）<input type="file" id="file" accept=".txt,.md,text/plain"></label>'+
      check('full','确认导入文件为完整原著，非简介或节选',false)+btn('import','保存原文')+'</div>'+
      '<p>仅点提取后按章节调用所选文本模型。分段失败可重试，已有造型和手工修改保留。</p>'+
      btn('scan','从原著重新提取名单','','primary')+' <div id="scanInfo">'+(b?scanInfo():'')+'</div>';
  }
  function scanInfo(){
    const b=data.summary.book, d=data.book;
    if(!b) return '';
    return '<h3>'+states[b.state]+' · '+b.chapters+' 章 · '+b.completed+'/'+b.total+' 段 · 未分析 '+b.unanalysed+'</h3><p>'+esc(b.reason)+'</p><div class="row">'+
      (b.state==='running'?btn('pauseBook','暂停'):'')+(['paused','interrupted'].includes(b.state)?btn('resumeBook','继续'):'')+
      (b.failed && b.state!=='running'?btn('retryBook','重试失败段'):'')+(['running','paused','interrupted'].includes(b.state)?btn('cancelBook','取消后续段'):'')+'</div>'+
      d.chunks.map(x=>'<div class="job">'+esc(d.chapters[x.chapter]?.title||'章节未标注')+' · '+x.start+'–'+x.end+' · '+states[x.state]+' · 尝试 '+x.attempts+'</div>').join('');
  }
  async function motionPanel(){
    const root=$('#motion');
    const {projectId,episode}=data;
    const send=(action,params={})=>request({action,projectId,episode,...params});
    let lib=await send('motionList');
    if(!root.isConnected)return;
    const find=s=>root.querySelector(s);
    const rows=lib.sources;
    const select=(k,label,items,v)=>'<label>'+esc(label)+'<select data-m="'+k+'">'+items.map(([id,t])=>option(id,t,id===v)).join('')+'</select></label>';
    const area=(k,label,v)=>'<label>'+esc(label)+'<textarea data-m="'+k+'" maxlength="250" rows="2">'+esc(v)+'</textarea></label>';
    const sourceLabel=x=>'镜 '+x.number+' · '+(x.kind==='candidate'?'候选':'正式')+(x.style?' · '+x.style:'')+' / '+x.id.slice(-5);
    const draft={modelKey:lib.preferred,first:rows[0]?.id||'',last:'',camera:'follow',acting:'natural',seconds:8,
      resolution:'720P',mode:'pair',ambient:'保持原有光线、服装、道具和空间方位，衣褶和天气随时间自然变化。',
      bridge:'手部接触和重心转移必须可见，桌面道具保持在同一位置。'};
    function cap(){return lib.models.find(x=>x.key===draft.modelKey)||{}}
    function later(){return rows.filter(x=>x.number>(rows.find(y=>y.id===draft.first)?.number||0))}
    function resetConfig(){
      const m=cap(),dur=m.durations||[],res=m.resolutions||[];
      if(!later().some(x=>x.id===draft.last))draft.last=later()[0]?.id||'';
      draft.mode=m.pairs&&draft.last?'pair':'first';
      if(!dur.includes(draft.seconds))draft.seconds=dur[0];
      if(!res.includes(draft.resolution))draft.resolution=res[0];
    }
    let bank=await send('motionSpeech').catch(()=>({takes:[],voices:[],local:false,rev:0}));
    if(!root.isConnected)return;
    const cast=()=>rows.find(x=>x.id===draft.first)?.cast||[];
    const modes={silent:'无声动作 · 不生成对白',native:'原生有声 · 模型按台词表演',reference:'参考音色 · 需授权链接',local:'本机干声 · 微调现有视频嘴部'};
    const audioState=()=>draft.speech||{mode:'silent',lines:[],layers:[]};
    const binding=(key,items,v)=>'<select data-say="'+key+'">'+items.map(([id,label])=>option(id,label,id===v)).join('')+'</select>';
    const short=(key,v,attrs='')=>'<input data-say="'+key+'" value="'+esc(v??'')+'" '+attrs+'>';
    const lineById=id=>bank.takes.find(t=>t.id===id);
    const player=v=>v?.url?.startsWith(base()+'/media/')?'<audio controls preload="none" src="'+esc(v.url)+'"></audio>':'';
    function sourceClips(){
      return lib.jobs.filter(j=>j.state==='ready'&&j.plan.speech?.mode!=='local'&&!j.stale);
    }
    function rowFor(actor,startMs){
      const previous=[...bank.takes].reverse().find(x=>x.actor===actor.slug);
      return {actor:actor.slug,startMs,text:'',emotion:'自然',take:'',voice:previous?.voice||actor.name+' · 原声',rate:210,system:previous?.system||bank.voices[0]};
    }
    function lineEditor(l,i){
      const k='lines.'+i+'.',takes=bank.takes.filter(x=>x.actor===l.actor&&x.kind==='voice').reverse(),v=lineById(l.take);
      return '<div class="lineBox"><div class="row"><strong>第 '+(i+1)+' 句</strong>'+
        btn('sayRemove','移除',i)+'</div><div class="grid">'+
        '<label>说话人'+binding(k+'actor',cast().map(c=>[c.slug,c.side+' · '+c.name]),l.actor)+'</label>'+
        '<label>开始（毫秒）'+short(k+'startMs',l.startMs,'type="number" min="0" step="10"')+'</label></div>'+
        '<label>台词<textarea maxlength="100" rows="2" data-say="'+k+'text">'+esc(l.text)+'</textarea></label>'+
        '<div class="grid"><label>表演情绪'+short(k+'emotion',l.emotion,'maxlength="25"')+'</label>'+
        '<label>音色名称'+short(k+'voice',l.voice,'maxlength="56"')+'</label></div>'+
        '<label>选择录音版本'+binding(k+'take',[['','未绑定 · 仅原生有声可用'],...takes.map(t=>[t.id,t.voice+' v'+t.version+' · '+t.duration+' ms · '+t.text])],l.take)+'</label>'+
        (v?'<div class="row">'+player(v)+'<small>实测 '+v.duration+' ms · 有声段 '+v.on+'–'+v.off+' ms</small></div>':'<small>未录音时，根据字数估算时长。</small>')+
        '<div class="row">'+btn('sayFile','导入该句干声',i)+'</div>'+
        (bank.voices.length?'<details><summary>本机系统试音</summary><div class="grid"><label>系统音色'+binding(k+'system',bank.voices.map(v=>[v,v]),l.system)+'</label><label>每分钟字数'+short(k+'rate',l.rate,'type="number" min="110" max="300"')+'</label></div>'+btn('sayRead','合成本句并保存版本',i)+'</details>':'')+'</div>';
    }
    function speechControls(){
      const d=audioState(),clips=sourceClips(),local=d.mode==='local';
      const head='<div class="card speechBody"><h3>对白导演</h3>'+binding('mode',Object.entries(modes),d.mode)+
        (d.mode==='reference'&&!cap().voices?'<p class="warn">当前模型没有已绑定的限时音频地址，参考模式不提交。</p>':'');
      if(d.mode==='silent')return head+'<small>当前保留无声模式。要让角色开口，请先选择有声方式。</small></div>';
      const previous=lib.jobs.find(j=>j.plan.speech?.lines?.length&&j.plan.refs[0].id===draft.first);
      const tip=local?'使用本机干声振幅和嘴部关键点做轻量形变，不上云。只用于固定站位预演，不是音素级重建；替换原声，不覆盖原视频。':
        d.mode==='reference'?'单图和每位角色第一段已授权的参考音频。需要在视频配置里绑定限时 HTTPS 地址，本应用不公开上传音频。':
        '模型按台词原生生成声音。选定的本机干声只用于计算时长，不上传，不保证复刻音色。';
      const layerKinds={room:'环境',effect:'拟音',music:'配乐'};
      const localOptions=local?'<label>原视频'+binding('sourceJob',clips.map(j=>[j.id,'镜 '+j.plan.refs.map(r=>r.number).join('→')+' · '+new Date(j.created).toLocaleString()]),draft.sourceJob)+'</label>'+
          (!bank.local?'<p class="warn">需要本机检测组件和 FFmpeg。</p>':''):'';
      return head+'<p>'+tip+'</p>'+localOptions+
        (!cast().length?'<p class="warn">请先选定已绑定角色的导演候选。</p>':'')+
        '<div class="row">'+(previous?btn('sayReuse','载入上次台词'):'')+btn('sayAdd','添加台词','','active',!cast().length||d.lines.length>=12)+'</div>'+
        '<label><input type="checkbox" data-say="auto" '+(d.auto?'checked':'')+'> 按实测时长顺排，句间留 140 毫秒</label>'+
        '<div id="sayLines">'+d.lines.map(lineEditor).join('')+'</div>'+
        (local?'<h3>独立分轨</h3><div class="row">'+Object.entries(layerKinds).map(([k,v])=>btn('sayLayer','导入'+v,k)).join('')+'</div>'+
        (bank.takes.some(t=>t.kind!=='voice')?'<div class="row"><select id="layerList">'+bank.takes.filter(t=>t.kind!=='voice').map(t=>option(t.id,layerKinds[t.kind]+' · '+t.voice)).join('')+'</select>'+btn('sayUse','加入分轨')+'</div>':'')+
        d.layers.map((x,i)=>'<div class="lineBox">'+esc(lineById(x.id)?.voice||'')+player(lineById(x.id))+
          '<div class="grid"><label>开始 ms'+short('layers.'+i+'.startMs',x.startMs,'type="number"')+'</label><label>增益 dB'+short('layers.'+i+'.db',x.db,'type="number" min="-60" max="18"')+'</label></div>'+btn('sayDrop','移除音轨',i)+'</div>').join(''):'')+
        '<div class="row">'+btn('sayListen','试听干声')+(local?btn('sayMix','听混音'):'')+'</div><div id="audition"></div></div>';
    }
    function subtitleFile(s){
      const tc=n=>new Date(n).toISOString().slice(11,23).replace('.',',');
      const data=s.lines.map((x,k)=>(k+1)+'\n'+tc(x.on)+' --> '+tc(x.off)+'\n'+x.text.replace(/[<>]/g,'')+'\n').join('\n');
      const link=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
      link.href=url;link.download='dialogue-timing.srt';link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
    }
    function scoreInfo(s){
      if(!s)return '';
      return '<div class="lineBox"><b>'+esc(modes[s.mode])+'</b>'+s.lines.map(l=>'<div class="sayCue"><b>'+esc(l.name)+'</b><small>'+l.on+'–'+l.off+' ms · '+esc(l.emotion)+(l.take?' · 干声 v'+l.version:' · 估时')+'</small><p>'+esc(l.text)+'</p></div>').join('')+'</div>';
    }
    function lipReview(j){
      const r=j.lip;if(!r)return '';
      return '<div class="lineBox"><b>口型复核 · '+(r.hasAudio===true?'检测到音轨':r.hasAudio===false?'无音轨':'待检查')+'</b>'+
       (j.drive?'<small>本机预演 · 追踪 '+j.drive.tracked+'/'+j.drive.count+' 帧 · 驱动 '+j.drive.moved+' 帧</small>':'')+
       r.flags.map(x=>'<p class="warn">'+esc(x)+'</p>').join('')+r.lines.map((x,i)=>'<p><button type="button" data-jump="'+Math.max(0,x.start/1000-.12)+'">'+esc(x.speaker)+' · '+x.start/1000+'s</button> '+
        esc(j.plan.speech.lines[i].text)+'<small>嘴部可见 '+Math.round(x.coverage*100)+'% · '+(x.offset==null?'时差待目检':'估计 '+x.offset+' ms')+'</small><span class="warn">'+esc(x.risks.join('；')||'仍需人工看口型')+'</span></p>').join('')+
        '<small>按站位与唇部开合估计，音色频谱变化仅提示复核。字音、低头、换位和遮挡请目检。</small>'+btn('moSrt','导出计划字幕',j.id)+'</div>';
    }
    async function readAudio(){
      const el=document.createElement('input');el.type='file';el.accept='audio/wav,audio/mpeg,audio/mp4,audio/aac';
      const file=await new Promise(resolve=>{el.onchange=()=>resolve(el.files?.[0]);el.oncancel=()=>resolve(null);el.click()});
      if(!file)return;
      if(file.size>18000000)throw Error('音频文件需小于 18 MB');
      const audio=await new OfflineAudioContext(1,1,24000).decodeAudioData(await file.arrayBuffer());
      if(audio.duration>30)throw Error('单条音轨不超过 30 秒');
      const buf=new ArrayBuffer(44+audio.length*2),dv=new DataView(buf);
      const str=(p,t)=>Array.from(t).forEach((c,i)=>dv.setUint8(p+i,c.charCodeAt(0)));
      const u16=(p,n)=>dv.setUint16(p,n,true),u32=(p,n)=>dv.setUint32(p,n,true);
      str(0,'RIFF');u32(4,buf.byteLength-8);str(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,1);
      u32(24,24000);u32(28,48000);u16(32,2);u16(34,16);str(36,'data');u32(40,buf.byteLength-44);
      const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
      for(let i=0;i<audio.length;i++)dv.setInt16(44+2*i,Math.max(-32768,Math.min(32767,Math.round(32767*channels.reduce((n,a)=>n+a[i],0)/channels.length))),true);
      const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(new Blob([buf]))});
      return encoded;
    }
    function bindSource(){
      const j=sourceClips().find(j=>j.id===draft.sourceJob);
      if(!j)return;
      draft.first=j.plan.refs[0].id;draft.last=j.plan.refs[1]?.id||'';draft.seconds=j.plan.seconds;
      draft.mode=j.plan.mode;draft.beats=structuredClone(j.plan.beats);
    }
    function speakInput(el){
      const key=el.dataset.say;reset();
      const d=audioState();
      if(key==='mode'){
        draft.speech={...d,mode:el.value};
        if(el.value==='silent')delete draft.speech;
        else{
          if(el.value==='local'){draft.sourceJob=sourceClips()[0]?.id||'';bindSource()}
          else {draft.speech.layers=[];if(el.value==='reference')draft.mode='first'}
          if(!d.lines.length&&cast()[0])d.lines.push(rowFor(cast()[0],300));
        }
        render();return;
      }
      if(key==='sourceJob'){draft.sourceJob=el.value;bindSource();d.lines=[];render();return}
      if(key==='auto'){d.auto=el.checked;render();return}
      const [group,idx,k]=key.split('.'),o=d[group][+idx];
      o[k]=['startMs','rate','db'].includes(k)?Number(el.value):el.value;
      if(k==='actor'){d.lines[idx]=rowFor(cast().find(a=>a.slug===el.value),o.startMs);render()}
      if(k==='take'){
        const v=lineById(o.take);
        if(v)Object.assign(o,{text:v.text,emotion:v.emotion,voice:v.voice});
        render();
      }
      if(k==='system'){o.voice=el.value;o.take='';render()}
      if(['text','voice','rate'].includes(k)&&o.take){
        o.take='';const box=el.closest('.lineBox');
        box.querySelector('audio')?.remove();box.querySelector('select[data-say$=".take"]').value='';
      }
      const audio=find('#audition');if(audio)audio.textContent='';
    }
    async function speechClick(act,key){
      const d=draft.speech,i=+key,l=d.lines[i],stamp=serial;
      if(act==='sayAdd'){
        const prev=d.lines.at(-1);
        const t=prev?prev.startMs+(lineById(prev.take)?.duration||1600)+160:300;
        d.lines.push(rowFor(cast()[d.lines.length%cast().length],t));
      }else if(act==='sayReuse'){
        const prev=lib.jobs.find(j=>j.plan.speech?.lines?.length&&j.plan.refs[0].id===draft.first);
        d.lines=prev.plan.speech.lines.map(x=>({...rowFor(cast().find(a=>a.slug===x.slug),x.start),text:x.text,voice:x.voice,take:x.take,emotion:x.emotion}));
      }else if(act==='sayRemove')d.lines.splice(i,1);
      else if(act==='sayDrop')d.layers.splice(i,1);
      else if(act==='sayUse')d.layers.push({id:find('#layerList').value,startMs:0,db:-8});
      else if(['sayListen','sayMix'].includes(act)){
        const result=await send('motionListen',{first:draft.first,draft:{...draft,solo:act==='sayListen'}});
        if(stamp===serial&&root.isConnected)find('#audition').innerHTML='<audio controls autoplay src="'+esc(result.wav)+'"></audio>'+scoreInfo({mode:d.mode,lines:result.lines});
        return;
      }else{
        const voice=act!=='sayLayer';
        if(voice&&(!l.text.trim()||!l.voice.trim()))throw Error('先填写台词和音色名称');
        const audio=act==='sayRead'?undefined:await readAudio();
        if(!audio&&act!=='sayRead')return;
        if(stamp!==serial||!root.isConnected)return;
        const result=await send('motionTake',{actor:voice?l.actor:'',first:draft.first,rev:bank.rev,confirm:true,
          kind:voice?'voice':key,text:voice?l.text:'',emotion:voice?l.emotion:'',name:voice?l.voice:({room:'环境',effect:'拟音',music:'配乐'})[key]+' '+(bank.rev+1),
          audio,system:act==='sayRead'?l.system:undefined,rate:act==='sayRead'?l.rate:undefined});
        bank=result;
        if(stamp!==serial||!root.isConnected)return;
        if(voice)l.take=result.take;else d.layers.push({id:result.take,startMs:0,db:-8});
      }
      render();
    }
    let token='',serial=0,working=false,timer;
    const reset=()=>{serial++;token='';const n=find('#motionPreview');if(n)n.textContent='参数已修改，请重新预览。'};
    function quality(q){
      if(!q)return '';
      const details=Number.isFinite(q.seconds)?'<p>'+q.width+' × '+q.height+' · '+q.seconds+' 秒 · '+q.fps+' fps · '+q.samples+' 个采样间隔</p>'+
        '<b>低变化时间 '+q.lowPct+'%</b> · 补偿轻微推拉后估计'+
        '<div class="movement">'+q.bars.map((b,i)=>b?'<button type="button" data-jump="'+i+'" title="定位到 '+i+' 秒，局部变化峰值 '+b.peak+'%"><i style="height:'+Math.max(3,Math.min(40,b.peak))+'px;background:'+(b.cut?'#ba6325':'var(--accent)')+'"></i>'+i+'s</button>':'').join('')+'</div>'+
        '<small>点柱形定位。高柱代表画面变化，不代表人物表演正确。橙色提示突变。</small>'+
        '<details><summary>起止误差与逐秒检测</summary><p>首帧差异 '+(q.startError??'—')+' · 尾帧差异 '+(q.endError??'—')+'（平均灰度差，非身份分）</p>'+
        q.detections.map(d=>'<span>'+d.ms/1000+'s · 脸 '+(d.faces??'—')+' / 手 '+(d.hands??'—')+'　</span>').join('')+'</details>':'';
      return '<div class="motionQA"><b>动态检查 · 仍需目检</b>'+details+q.flags.map(f=>'<p class="warn">'+esc(f)+'</p>').join('')+
        '<small>'+esc(q.manual.join('；'))+'</small></div>';
    }
    function displayJobs(){
      const n=find('#motionJobs');if(!n)return;
      n.innerHTML=lib.jobs.map(j=>{
        const p=j.plan;
        return '<article class="card take"><b>'+esc(j.label)+' · '+p.refs.map(r=>'镜 '+r.number).join(' → ')+' · '+esc(p.model)+' · '+p.seconds+' 秒</b>'+
          '<small>'+esc(new Date(j.created).toLocaleString())+' · '+esc(j.note||'')+'</small>'+
          (j.canResume?btn('moRefresh','只查询原任务 · 不重发',j.id):'')+
          (j.state==='ready'&&j.url?.startsWith(base()+'/media/')?'<div class="moPair"><video controls preload="metadata" playsinline src="'+esc(j.url)+'"></video><div>'+
            lipReview(j)+quality(j.quality)+(lib.pipeline?btn('moPipeline','在小说流水线复听与选用',String(p.refs[0].number)):(j.selected?'<b>已标记选用</b>':j.stale?'<b>历史候选</b>':btn('moSelect','标记选用 · 不覆盖成片',j.id)))+'</div></div>':'')+
          '<details><summary>动作时间线</summary>'+p.beats.map(x=>'<p>'+x.start+'–'+x.end+'s　'+esc(x.action)+'</p>').join('')+'</details></article>';
      }).join('')||'<small>暂无视频候选</small>';
      clearTimeout(timer);
      if(lib.jobs.some(j=>['submitting','waiting','downloading','checking'].includes(j.state)))timer=setTimeout(refresh,3500);
    }
    async function refresh(){
      if(!root.isConnected)return;
      try{
        const now=await send('motionList');if(!root.isConnected)return;
        const delta=JSON.stringify(now.jobs)!==JSON.stringify(lib.jobs);
        lib.jobs=now.jobs;lib.busy=now.busy;
        if(delta)displayJobs();else if(now.jobs.some(j=>['submitting','waiting','downloading','checking'].includes(j.state)))timer=setTimeout(refresh,3500);
      }catch(e){if(root.isConnected)error(e)}
    }
    function showFrames(){
      const a=rows.find(x=>x.id===draft.first),b=later().find(x=>x.id===draft.last);
      const pic=(src,label)=>'<div class="moImage">'+(src?image(src.url):'')+'<div><b>'+label+'</b><small>'+esc(src?sourceLabel(src):'使用文字调度')+'</small></div></div>';
      return '<div class="moPair">'+pic(a,'首帧')+pic(b,draft.mode==='pair'?'尾帧':'仅参照结束动作，不传图')+'</div>';
    }
    function render(){
      serial++;token='';
      const m=cap();
      root.innerHTML='<h3>'+esc(data.title)+' · 第 '+episode+' 集 · 真实动态</h3>'+
        '<small>只生成一段独立视频候选，不启动整批、不推进制作步骤。关闭面板后仍可在这里查看进度。</small>'+
        (rows.length?'<div class="card"><div class="grid">'+select('modelKey','视频模型 · 仅本次',lib.models.map(x=>[x.key,x.label]),draft.modelKey)+
        select('mode','帧控制',[['first','首帧驱动'],...m.pairs&&draft.last?[['pair','锁定首尾帧']]:[]],draft.mode)+'</div>'+
        (m.ok?'':'<p class="warn">'+esc(m.reason||'请检查模型配置')+'</p>')+
        '<div class="grid">'+select('first','起始镜头',rows.map(x=>[x.id,sourceLabel(x)]),draft.first)+select('last','结束镜头',[['','不指定'],...later().map(x=>[x.id,sourceLabel(x)])],draft.last)+'</div>'+
        showFrames()+speechControls()+(draft.speech?.mode==='local'?'<small>仅使用所选原视频及本机干声，不改变原镜头调度。</small>':'<p>将向所选服务发送 '+(draft.mode==='pair'?'首尾两张图片':'第一张图片')+'。特写动作写入时间线，不混传第三张图。</p>')+
        '<div class="grid">'+select('seconds','时长',(m.durations||[]).map(x=>[x,x+' 秒']),draft.seconds)+
        select('resolution','分辨率（自适应画幅）',(m.resolutions||[]).map(x=>[x,x]),draft.resolution)+
        select('camera','摄影机',[['follow','跟随动作'],['observe','固定机位'],['track','同侧横移']],draft.camera)+
        select('acting','人物表演',[['natural','自然细节'],['light','温暖轻松'],['tense','克制紧张']],draft.acting)+'</div>'+
        area('bridge','过渡特写 · 视线、用手、重心和道具',draft.bridge)+area('ambient','场景 · 光线与背景动态',draft.ambient)+
        '<div id="moBeats"></div><div class="row">'+btn('moPreview','预览时间线 · 不生成','','primary',!m.ok)+btn('moReset','重排动作段')+'</div><div id="motionPreview"></div></div>':
        '<p>本集没有可用的正式关键帧或已核对的分镜候选。请先在导演调度生成候选。</p>')+
        '<div class="row"><h3>动态候选</h3>'+btn('moList','刷新状态')+'</div><div id="motionJobs"></div>';
      displayJobs();timeline();
      if(draft.speech?.mode==='local'){
        for(const n of root.querySelectorAll('[data-m],[data-end],[data-beat],[data-act="moReset"]'))n.disabled=true;
        const prev=find('[data-act="moPreview"]');if(prev)prev.disabled=!bank.local||!draft.sourceJob;
      }
    }
    function timeline(){
      const n=find('#moBeats');if(!n)return;
      n.innerHTML=(draft.beats||[]).map((v,i)=>'<div class="moBeat"><b>'+v.start+'s → </b><input aria-label="第 '+(i+1)+' 段结束秒数" data-end="'+i+'" type="number" value="'+v.end+'" min="0.1" max="'+draft.seconds+'" step=".1" '+(i===draft.beats.length-1?'readonly':'')+'><textarea aria-label="第 '+(i+1)+' 段动作" data-beat="'+i+'" maxlength="400" rows="2">'+esc(v.action)+'</textarea></div>').join('');
    }
    root.oninput=e=>{
      e.stopPropagation();
      if(e.target.dataset.say!==undefined)return speakInput(e.target);
      const {m,end,beat}=e.target.dataset;
      if(m){
        draft[m]=m==='seconds'?+e.target.value:e.target.value;
        reset();
        if(['modelKey','first','last','seconds','mode'].includes(m)){
          if(m==='last'&&!draft.last)draft.mode='first';
          else if(m!=='mode'&&m!=='seconds')resetConfig();
          delete draft.beats;render();
        }
      }else if(beat!==undefined){draft.beats[+beat].action=e.target.value;reset()}
      else if(end!==undefined){const i=+end;draft.beats[i].end=+e.target.value;if(draft.beats[i+1])draft.beats[i+1].start=+e.target.value;reset()}
    };
    root.onchange=e=>{if(e.target.dataset.end!==undefined)timeline()};
    root.onclick=async e=>{
      e.stopPropagation();
      const seek=e.target.closest('[data-jump]');
      if(seek){const player=seek.closest('.take').querySelector('video');if(player)player.currentTime=Number(seek.dataset.jump);return}
      const b=e.target.closest('[data-act]');if(!b||working)return;
      const {act,key}=b.dataset;
      if(act==='moSrt')return subtitleFile(lib.jobs.find(j=>j.id===key).plan.speech);
      if(act==='moReset'){delete draft.beats;render();return}
      if(act==='moList'){await refresh();return}
      working=true;const start=serial;
      try{
        $('#msg').textContent='';
        if(act.startsWith('say')){await speechClick(act,key);return}
        if(act==='moPreview'){
          const preview=await send('motionPreview',{draft});
          if(start!==serial||!root.isConnected)return;
          token=preview.token;
          const p=preview.plan;draft.beats=p.beats;
          if(p.speech?.mode!=='local')timeline();
          find('#motionPreview').innerHTML=scoreInfo(p.speech)+'<p><b>预览未执行 · '+p.seconds+' 秒 · '+esc(p.resolution)+' · '+p.submittedImages+' 张图</b></p>'+
            p.warnings.map(x=>'<p class="warn">'+esc(x)+'</p>').join('')+
            '<details><summary>查看实际动作指令</summary><p>'+text(p.prompt)+'</p></details>'+
            (p.warnings.length?check('moAccept','已核对以上差异',false):'')+
            btn('moGenerate',p.speech?.mode==='local'?'仅本机驱动 · 新建预演':'确认生成 1 段 · 可能消耗额度','','primary',lib.busy);
          return;
        }
        if(act==='moGenerate'){
          if(find('#moAccept')&&!find('#moAccept').checked)throw Error('请先勾选已核对以上差异');
          const notice=draft.speech?.mode==='local'?'使用本机干声驱动嘴部，替换原声，另存候选，不调用服务。':
            '仅提交 1 次 '+draft.seconds+' 秒视频，发送所选图片、动作与'+(draft.speech?.mode==='reference'?'台词及受限音频链接':draft.speech?'台词（不含干声文件）':'无声指令')+'，可能消耗额度。';
          if(!token||!confirm(notice+'确认生成？'))return;
          const t=token;token='';b.disabled=true;
          await send('motionGenerate',{token:t,confirm:true,confirmAudio:!!draft.speech,accept:!!find('#moAccept')?.checked});
        }else if(act==='moRefresh'){
          await send('motionRefresh',{jobId:key,confirm:true});
        }else if(act==='moPipeline'){
          const num=Number(key);dialog.close();window.VicPipeline.open(projectId,episode,num);return;
        }else if(act==='moSelect'){
          if(!confirm('已核对口型、声音、人物与动作，只标记选用，不覆盖原图或影片？'))return;
          await send('motionSelect',{jobId:key,confirm:true,reviewed:true,speechReviewed:true});
        }
        await refresh();
        if(root.isConnected)find('#motionJobs')?.scrollIntoView({block:'nearest'});
      }catch(e){if(root.isConnected)error(e)}
      finally{working=false}
    };
    resetConfig();render();
  }
  async function directionPanel(){
    const node=$('#direction');
    const projectId=data.projectId,episode=data.episode;
    const send=(action,body={})=>request({action,projectId,episode,...body});
    let lib=await send('directionList');
    if(!node.isConnected)return;
    let i=Math.max(0,lib.shots.findIndex(s=>s.draft?.focus)),draft,token,working=false,revision=0;
    const find=s=>node.querySelector(s);
    const labels={side:'左右',position:'位置',face:'朝向',gaze:'目光',emotion:'表情',pose:'姿态',hand:'用手',prop:'道具',cuff:'袖口'};
    const input=(path,label,v)=>'<label>'+label+'<input data-path="'+path+'" value="'+esc(v)+'"></label>';
    const choose=(path,name,list,v)=>'<label>'+name+'<select data-path="'+path+'">'+list.map(([k,l])=>option(k,l,k===v)).join('')+'</select></label>';
    const flag=(k,label)=>'<label><input type="checkbox" data-path="'+k+'" '+(draft[k]?'checked':'')+'>'+label+'</label>';
    function artControls(){
      const libArt=lib.art,a=draft.art,p=a.profile;
      const pick=(name,title,items,x)=>choose('art.'+name,title,Object.entries(items),x);
      const names=Object.fromEntries(Object.entries(libArt.choices).map(([k,v])=>[k,v.label]));
      const options=Object.values(libArt.choices).map(({profile:v,label})=>btn('artPick',label,v.preset,p.preset===v.preset?'active':'')).join('');
      const number=(key,label,min,max,step)=>'<label>'+label+'<input type="number" data-path="art.profile.'+key+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(p[key])+'"></label>';
      return '<div class="card art" data-testid="art-panel">'+
        '<div class="row"><strong>美术指导</strong><small>全剧 v'+libArt.rev+' · '+esc(names[libArt.profile.preset])+'</small>'+
        '<span id="artMode">'+(a.scope==='shot'?'仅本镜':'跟随全剧')+'</span></div>'+
        '<div class="row artPresets">'+options+'</div>'+
        (p.preset==='original'?'<p class="muted">沿用原画风。选择美术方案后可调整布光、设定招牌并开启画面检查。</p>':
        '<div class="grid">'+pick('mood','本镜情绪',libArt.moods,a.mood)+pick('time','本镜时段',libArt.times,a.time)+
        number('exposure','曝光意图 · EV（−1.5 至 +2）',-1.5,2,0.1)+number('temperature','白平衡 · K（3000 至 7000）',3000,7000,100)+
        pick('profile.saturation','饱和度',libArt.saturation,p.saturation)+input('art.profile.palette','主色与材质',p.palette)+'</div>'+
        '<details '+(p.shop||p.decor?'open':'')+'><summary>场景与招牌规范</summary>'+
        '<label>建筑、家具与光源<textarea data-path="art.profile.decor" maxlength="180" rows="2">'+esc(p.decor)+'</textarea></label>'+
        '<div class="grid">'+pick('profile.signMode','招牌规则',libArt.signs,p.signMode)+
        input('art.profile.shop','本镜店名 · 用于核对',p.shop)+'</div>'+
        flag('art.profile.banNeon','禁用霓虹灯箱及彩色倒影')+'</details>'+
        flag('art.stageOnly','仅用调度重构画面，跳过旧视觉提示（保留原稿）')+
        '<small>曝光和色温为生成引导，非相机实测值。新图在本机检查，未自动重试。</small>')+
        '<div class="row artTools">'+btn('artInherit','跟随全剧')+btn('artProject','存为全剧默认')+
        (libArt.previous?btn('artRestore','恢复上一版默认'):'')+'</div>'+
        '<small>全剧默认适用于后续分镜。店名、时段、情绪和纯调度开关只留在本镜。</small></div>';
    }
    function artPreview(a){
      if(!a?.active)return '';
      return '<div class="card art"><b>'+esc(a.label+' · '+a.moodLabel)+'</b><p>'+esc(a.brief)+'</p>'+
        '<small>预期平均亮度 '+esc(a.range.join('–'))+' / 255。请核对人物和布景。</small>'+
        a.notes.map(n=>'<small class="warn">'+esc(n)+'</small>').join('')+'</div>';
    }
    function artCheck(q){
      if(!q)return '<small>历史图未做自动检查，请人工核对。</small>';
      const measured=Number.isFinite(q.mean);
      return '<div class="artQA"><b>本机画面检查 · '+(q.flags.length?'需复核':'待目检')+'</b>'+
        (measured?'<p>平均亮度 '+q.mean+' / 255 · 暗部 '+q.shadowPct+'% · 高光溢出 '+q.clippedPct+'%</p>'+
        '<small>检测到的脸 '+(q.faces??'—')+' · 手 '+(q.hands??'—')+' · 背景文字行 '+(q.ocr?.lines??'—')+' · 同名 '+(q.ocr?.matches??'—')+'</small>':'')+
        q.flags.map(t=>'<p class="warn">'+esc(t)+'</p>').join('')+
        '<small>'+esc(q.manual.join('；'))+'。识别数量仅作提示。</small></div>';
    }
    function candidate(c){
      return '<div class="card artCandidate">'+
        '<div>'+image(c.url)+'</div><div><strong>'+esc(c.artLabel||'原画风')+' · '+(c.used?'已采用':c.stale?'历史候选':'本镜候选')+'</strong>'+
        artCheck(c.quality)+btn('artInspect','用当前方案本机检查',c.id)+
        (c.used||c.stale?'':btn('dirAdopt','采用该候选替换正式镜',c.id))+'</div></div>';
    }
    function load(){
      const s=lib.shots[i];if(!s){node.textContent='请先创建分镜';return}
      draft=structuredClone(s.saved||{number:i+1,sceneKey:s.sceneKey,actors:s.people.map(x=>({slug:x.slug})),portrait:true});
      Object.assign(draft,s.draft);
      draft.art={scope:'project',time:'source',mood:'auto',stageOnly:false,...draft.art};
      if(draft.art.scope!=='shot'||!draft.art.profile)draft.art.profile=structuredClone(lib.art.profile);
      for(const a of draft.actors){a.start??={};a.end??={}}
      render();
    }
    function render(){
      token=null;revision++;
      const s=lib.shots[i];
      node.innerHTML='<h3>'+esc(data.title)+' · 第 '+episode+' 集 · 导演调度</h3><div class="row">'+lib.shots.map((x,j)=>btn('dirShot','镜 '+(j+1)+(x.failed?' · 失败':x.review?' · 待复核':x.saved?' · 已确认':' · 建议'),j,j===i?'active':'')).join('')+'</div>'+
        '<div class="card">'+choose('modelKey','仅本计划使用',lib.models.map(m=>[m.key,m.label]),draft.modelKey)+flag('portrait','竖屏 1152 × 2048')+flag('board','多人合并参考板（单图通道必选）')+'</div>'+
        artControls()+
        '<h3>场景资产 · 版本固定，局部覆盖仅本镜</h3>'+choose('sceneVersion','场景主版',[['','认领 / 保存新版本'],...lib.scenes.map(x=>[x.id,x.sceneKey+' v'+x.version+' · '+x.layout])],draft.sceneVersion)+
        input('sceneKey','场次标识（无编号须认领）',draft.sceneKey)+input('layout','时段、门窗柜台、灯桌、常驻与移动道具、光向、站位与视线轴',draft.layout)+
        choose('masterId','环境参考',[['','仅文字 · 待选母图'],...lib.masters.map((x,j)=>[x.id,'场景 / 候选 '+(j+1)+' · '+x.id.slice(-6)])],draft.masterId)+lib.masters.map((x,j)=>esc(j+1)+image(x.url)).join('')+
        input('override','局部覆盖',draft.override)+'<div class="grid">'+[['number','镜号'],['frame','景别'],['camera','机位'],['axis','视线轴']].map(([k,l])=>input(k,l,draft[k])).join('')+'</div>'+
        '<h3>画面从左到右 · 空白继承同场上镜尾态</h3>'+draft.actors.map((a,j)=>{
          const prefix='actors.'+j+'.',c=data.characters.find(x=>x.slug===a.slug);
          const choices=full=>[['','按机位推荐'],...data.slots.filter(t=>t.slug===a.slug&&t.look&&t.look.angle.endsWith('全身')===full).map(t=>[t.key,look(t.look)+' · '+(t.selected?.slice(0,8)||'缺失')])];
          return '<div class="card"><b>'+esc((j+1)+' · '+(c?.name||'身份缺失')+' · '+(s.saved?'已确认':s.people.find(x=>x.slug===a.slug)?.status||'手选'))+'</b>'+btn('dirRemove','移除',j)+(j?btn('dirLeft','左移',j):'')+
            choose(prefix+'faceKey','半身',choices(false),a.faceKey)+choose(prefix+'bodyKey','全身',choices(true),a.bodyKey)+input(prefix+'action','动作经过',a.action)+
            '<details><summary>起态 → 尾态</summary><div class="grid">'+Object.entries(labels).map(([k,l])=>input(prefix+'start.'+k,'起 · '+l,a.start[k])+input(prefix+'end.'+k,'尾 · '+l,a.end[k])).join('')+'</div></details></div>';
        }).join('')+'<select id="dirPerson">'+data.characters.filter(c=>!draft.actors.some(a=>a.slug===c.slug)).map(c=>option(c.slug,c.name+' · '+c.slug.slice(-5))).join('')+'</select>'+btn('dirAdd','添加出演者')+
        input('transition','补过渡建议（不改镜数或对白）',draft.transition)+flag('cut','明确转场')+flag('jump','刻意时间跳切')+flag('locked','锁定本镜与参考')+
        btn('dirPreview','只预览不生成','','primary')+'<div id="dirResult" aria-live="polite"></div>'+
        (s.candidates.length?'<h3>分镜候选 · '+s.candidates.length+'</h3>':'')+
        [...s.candidates].reverse().map(candidate).join('');
    }
    node.oninput=e=>{
      const path=e.target.dataset.path;if(!path)return;
      const keys=path.split('.'),last=keys.pop(),obj=keys.reduce((o,k)=>o[k],draft);
      obj[last]=e.target.type==='checkbox'?e.target.checked:e.target.value;
      if(path.startsWith('art.profile.')){draft.art.scope='shot';find('#artMode').textContent='仅本镜'}
      if(last==='faceKey'||last==='bodyKey')delete obj.versions;
      token=null;revision++;find('#dirResult').textContent='已编辑，请重新预览';
      if(path==='sceneVersion'){
        const scene=lib.scenes.find(x=>x.id===draft.sceneVersion);
        if(scene)Object.assign(draft,{sceneKey:scene.sceneKey,layout:scene.layout,masterId:scene.masterId});
        render();
      }
      if(['layout','sceneKey'].includes(path)){draft.sceneVersion='';find('[data-path=sceneVersion]').value=''}
    };
    node.onclick=async e=>{
      const button=e.target.closest('[data-act]');if(!button)return;
      e.stopPropagation();if(working)return;
      const {act,key}=button.dataset,s=lib.shots[i],shotId=s.id;
      if(act==='dirShot'){i=+key;return load()}
      if(act==='artPick'){
        const a=draft.art,old=a.profile;
        a.scope='shot';
        a.profile={...lib.art.choices[key].profile,shop:old.shop,decor:old.decor};
        if(key==='original')a.stageOnly=false;
        return render();
      }
      if(act==='artInherit'){
        draft.art.scope='project';draft.art.profile=structuredClone(lib.art.profile);
        if(draft.art.profile.preset==='original')draft.art.stageOnly=false;
        return render();
      }
      if(act==='dirAdd'){if(val('dirPerson'))draft.actors.push({slug:val('dirPerson'),start:{},end:{}});return render()}
      if(act==='dirRemove'){draft.actors.splice(+key,1);return render()}
      if(act==='dirLeft'){draft.actors.splice(+key-1,0,...draft.actors.splice(+key,1));return render()}
      const serial=revision;
      try{
        working=true;$('#msg').textContent='';
        if(act==='artInspect'){
          button.disabled=true;button.textContent='本机检查中…';
          try{
            const report=await send('directionInspect',{shotId,candidate:key,art:draft.art});
            if(node.isConnected&&revision===serial){
              button.parentElement.querySelector('.artQA,small')?.remove();
              button.insertAdjacentHTML('beforebegin',artCheck(report));
            }
          }finally{button.disabled=false;button.textContent='用当前方案本机检查'}
          return;
        }
        if(act==='artProject'||act==='artRestore'){
          const restore=act==='artRestore';
          if(!confirm((restore?'恢复上一版全剧美术？':'保存为本剧后续分镜的默认美术？')+' 保留已有图片，不发起生成。'))return;
          const profile={...draft.art.profile,shop:''},keepLocal=!!draft.art.profile.shop&&!restore;
          const next=await send('directionArtSave',{artRev:lib.art.rev,profile,confirm:true,restore});
          if(!node.isConnected)return;
          lib.art=next;
          if(serial!==revision){$('#msg').textContent='全剧已保存；本镜编辑尚未保存，请重新预览';return}
          if(!keepLocal){
            draft.art.scope='project';draft.art.profile=structuredClone(next.profile);
            if(next.profile.preset==='original')draft.art.stageOnly=false;
          }
          const latest=await send('directionList');
          if(!node.isConnected)return;
          lib=latest;render();$('#msg').textContent='全剧默认已更新 · v'+next.rev+'，未重新生成';return;
        }
        if(act==='dirPreview'){
          const {plan:p,token:t,board}=await send('directionPreview',{shotId,draft});
          if(!node.isConnected||serial!==revision)return;
          token=t;
          find('#dirResult').innerHTML='<h3>预览 · 未生成 · '+esc(p.strategy)+' · '+esc(p.model)+'</h3>'+
            artPreview(p.art)+
            (board?'<img style="width:100%;height:340px;object-fit:contain" src="'+board+'">':'')+
            p.actors.map(a=>'<div class="card">'+a.versions.map(v=>image(data.slots.find(t=>t.selected===v)?.versions.find(x=>x.id===v)?.url)).join('')+
              esc(a.name+' · '+a.outfit+' · 定妆 '+a.anchor+' · '+a.angles.join('/')+' · '+a.versions.join('/')+' · '+Object.values(a.start).join(' / ')+' → '+Object.values(a.end).join(' / '))+'</div>').join('')+
            '<details><summary>版本与发送字节清单</summary>'+esc(JSON.stringify(p))+'</details>'+
            '<p class="warn">'+esc(p.warnings.join('；')||'未发现结构跳变 · 视觉仍待比对')+'</p>'+
            (p.warnings.length?check('dirAccept','确认差异，或返回补过渡',false):'')+(s.saved?.locked?check('dirUnlock','解锁原计划',false):'')+
            btn('dirSave','确认引用，仅保存')+btn('dirGenerate',s.failed?'仅重试本失败镜 · 1 张':'确认生成本镜候选 · 1 张','','primary');
          return;
        }
        if(act==='dirAdopt'){
          if(!confirm('已检查亮度、招牌、服饰和动作，替换正式分镜并保留历史？'))return;
          await send('directionAdopt',{shotId,candidate:key,reviewed:true});
        }else{
          if(!token)return;
          if(act==='dirGenerate'&&!confirm('只提交一张候选，可能产生费用，不自动重试。'))return;
          await send(act==='dirSave'?'directionSave':'directionGenerate',{shotId,token,confirm:true,accept:!!find('#dirAccept')?.checked,unlock:!!find('#dirUnlock')?.checked});
        }
        lib=await send('directionList');if(node.isConnected)load();
      }catch(e){if(node.isConnected)error(e)}
      finally{working=false}
    };
    load();
  }
  function shots() {
    return '<p>分镜使用人物当前选中的造型版本。仅保存引用，不会重制关键帧。多人物请打开导演调度，选择独立多图或合并参考板。</p>'+
      (data.shots.map((sh,i)=>'<div class="card"><b>'+esc(sh.title)+'</b>'+(sh.stale?'<span class="warn"> · 已过期</span>':'')+
      '<p>'+sh.refs.map(r=>esc(r.name)+' · '+esc(look(r.look))+' · '+esc(r.missing?'缺匹配机位或服装':r.version?.slice(0,8)||'缺失')).join('<br>')+'</p>'+
      '<select multiple id="cast'+i+'">'+data.characters.map(c=>option(c.slug,c.name+' · '+(c.identity||c.slug.slice(-5)),sh.refs.some(r=>r.slug===c.slug))).join('')+'</select>'+
      btn('bind','绑定选中人物',String(i))+'</div>').join('')||'<p>暂无分镜。</p>');
  }
  function draw(partial=false) {
    if(window.VicContinue&&!$('#continue')){
      const next=document.createElement('button');
      next.id='continue';next.textContent='在对话中继续';
      next.onclick=()=>{if(!busy&&(!dirty||confirm('放弃未保存的修改并继续？')))window.VicContinue(data.projectId,data.episode||1)};
      $('#title').after(next);
    }
    $('#title').textContent='角色资产 · '+data.title;
    $('#summary').innerHTML=text((data.plan?.modelChanged?'项目模型已变化，请重新计算并预览。':'')+data.description);
    if(!person()) focus=data.characters[0]?.slug;
    people();
    if(partial){
      if($('#batch')) {const y=$('#tasks')?.scrollTop||0;$('#batch').innerHTML=batch();if($('#tasks')) $('#tasks').scrollTop=y;}
      if($('#scanInfo')) $('#scanInfo').innerHTML=scanInfo();
      if(dirty || ['plan','book'].includes(tab)) return;
    }
    $('nav').innerHTML=Object.entries(tabs).map(([k,v])=>btn('tab',v,k,k===tab?'active':'')).join('');
    $('#body').innerHTML=({cast:casting,repair,qa,plan:editor,book,person:detail,shots,direction:()=>'<div id="direction"></div>',motion:()=>'<div id="motion"></div>'})[tab]();
    if(tab==='direction')directionPanel().catch(error);
    if(tab==='motion')motionPanel().catch(error);
    if($('#batch')) $('#batch').innerHTML=batch();
  }
  async function request(body) {
    const resp=await fetch(base()+'/drama/roles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...window.VicScope,...body})});
    const j=await resp.json();
    if(j.type!=='success') throw Error(j.msg||'请求失败');
    return j.obj;
  }
  function error(e){ if(dialog?.open) $('#msg').textContent=e.message||'本机服务不可用'; }
  async function call(action,extra={}) {
    if(busy) return;
    const token=++epoch;
    busy=true;$('#msg').textContent='';
    try{
      const state=await request({action,episode:data?.episode,projectId:data?.projectId,rev:data?.rev,planId:data?.plan?.id,bookId:data?.summary?.book?.id,slug:focus,...extra});
      if(token!==epoch) return;
      data=state;dirty=false;draw();
      if(action==='preview') $('#batch').scrollIntoView({block:'nearest'});
      refreshBar?.();
    }catch(e){if(token===epoch) error(e);}
    finally {if(token===epoch) busy=false;}
  }
  function collect(){
    const pairs=val('pairs').split('\n').filter(x=>x.trim()).map(row=>{
      const [outfit,angle,expression,slug]=row.split('|').map(x=>x.trim());
      return {outfit,angle,expression,slug};
    });
    return {pose:data.plan?.spec?.pose,emotion:data.plan?.spec?.emotion,smart:$('#smartMode').checked,limit:Number(val('limit')),budget:Number(val('budget')),all:$('#all').checked,ids:$('#all').checked?[]:selected('who'),mode:val('mode'),base:$('#base').checked,reset:$('#reset').checked,
      angles:split(val('angles')),outfits:split(val('outfits')),expressions:split(val('expressions')),combine:val('combine'),note:val('note'),pairs};
  }
  function mark(){
    dirty=true;
    if(tab==='plan' && $('[data-act=confirm]')) { $('[data-act=confirm]').disabled=true;$('#msg').textContent='参数已改变，请重新预览。'; }
  }
  async function click(e){
    const el=e.target.closest('button[data-act]');
    if(!el||busy) return;
    const {act,key,slot}=el.dataset;
    if(act==='zoom')return $('.sheet').classList.toggle('enlarged');
    if(act==='versions')return $('#grade').scrollIntoView({block:'center'});
    if(act==='repair'||act==='undoRepair'){
      const ids=[...box.querySelectorAll('[name=fix]:checked')].map(x=>x.value);
      if(confirm(act==='repair'?'确认应用 '+ids.length+' 条已核对差异？':'确认撤销最近一次修复？'))return call(act,{token:data.repair.token,ids});
      return;
    }
    if(['trio','angle','fill','series'].includes(act)){
      chosenPose=val('pose');chosenEmotion=val('emotion');return planFor(act,focus,key,val('suit'));
    }
    if(act==='close') return dialog.close();
    if(act==='refresh') return call('open');
    if(act==='prev'||act==='next'){page+=act==='next'?1:-1;return people();}
    if(['tab','person','custom'].includes(act)){
      tab=act==='tab'?key:act==='custom'?'plan':'person';
      if(act==='person'){focus=key;chosenSuit=chosenPose=chosenEmotion=''}
      dirty=false;$('#msg').textContent='';draw();$('section').scrollTop=0;
      if(act!=='custom') return;
    }
    if(act==='only'||act==='custom'){
      $('#all').checked=false;$('#smartMode').checked=false;
      for(const opt of $('#who').options) opt.selected=opt.value===focus;
      return mark();
    }
    if(['dress','novel','sides','five','emote'].includes(act)){
      const [target,v]=({dress:['outfits','日常装、职业装'],novel:['outfits',person()?.outfits?.join('、')],sides:['angles','正面、左侧、右侧'],five:['angles',data.directions.join('、')],emote:['expressions','平静、微笑、愤怒、悲伤、惊讶']})[act];
      if(act==='novel'){ $('#all').checked=false; for(const opt of $('#who').options) opt.selected=opt.value===focus; }
      $('#smartMode').checked=false;$('#'+target).value=v;$('#base').checked=false;return mark();
    }
    if(act==='include'||act==='exclude')return call('cast',{ids:[focus],grade:val('grade'),include:act==='include'});
    if(act==='approve'&&!confirm('已人工比对该版本的身份与服饰，并标记为通过？'))return;
    if(act==='approve')return call(act,{key,version:current(data.slots.find(t=>t.key===key)).id});
    if(act==='approvePage'){
      const visible=[...box.querySelectorAll('#list .role')].map(x=>x.dataset.key);
      const rows=data.casting.rows.filter(r=>visible.includes(r.slug)&&!r.risk&&r.kind==='人物'&&!r.locked);
      if(rows.length&&confirm('确认加入本集：'+rows.map(r=>r.name).join('、')))return call('cast',{ids:rows.map(r=>r.slug),include:true});
      return;
    }
    if(act==='smart'||act==='main'){
      tab='plan';
      return call('preview',{spec:{smart:true,base:true,ids:data.casting.rows.filter(r=>r.selected&&(act==='smart'||'SA'.includes(r.grade))).map(r=>r.slug)}});
    }
    if(act==='compat')return call('preview',{modelKey:key,spec:{...data.plan.spec,batch:data.plan.batch}});
    if(act==='slice')return call('preview',{modelKey:data.plan.modelKey,spec:{...data.plan.spec,batch:Number(val('batchNo')),budget:Number(val('budget')),limit:Number(val('limit'))}});
    if(['confirm','resume','retry'].includes(act)&&data.plan.batches>1){
      if(confirm('仅执行第 '+data.plan.batch+' 批，预计调用 '+data.plan.calls+' 次，确认？'))return call(act,{key,checked:data.plan.id});
      return;
    }
    if(act==='preview')return call(act,{modelKey:data.plan?.modelKey,spec:collect()});
    if(act==='import'){
      const file=$('#file').files[0];if(!file) throw Error('请先选择原文文件');
      const complete=$('#full').checked,token=epoch;
      const content=await file.text();
      if(token===epoch) return call(act,{text:content,complete});
      return;
    }
    if(act==='edit') return call(act,{name:val('name'),identity:val('identity'),aliases:split(val('aliases')),bio:val('bio'),appearance:val('appearance'),outfits:split(val('wardrobe'))});
    if(act==='add'){
      const name=val('addname').trim();if(!name) throw Error('请先填写新人物姓名');return call('add',{name});
    }
    if(act==='select') return call(act,{key:slot,version:key});
    if(act==='split') return call(act,{evidenceKey:key});
    if(act==='merge'||act==='restorePerson') return call(act,{target:act==='merge'?val('mergeTo'):key});
    if(act==='bind') return call(act,{shotId:data.shots[Number(key)].id,ids:selected('cast'+key)});
    return call(act,{key});
  }
  async function poll(){
    if(!dialog?.open||busy||polling||!data?.summary?.busy) return;
    const token=epoch;
    polling=true;
    try{
      const next=await request({action:'open',projectId:data.projectId,episode:data.episode});
      if(epoch===token && dialog.open) {data=next;draw(true);}
    }catch(e){if(epoch===token) error(e);}
    finally {polling=false;}
  }
  const identityFields={age:'年龄段',body:'身高 / 体型',face:'脸型',hair:'发型',traits:'关键特征',relations:'关系'};
  const clothes={upper:'上衣',lower:'下装',shoes:'鞋',accessories:'配饰',fabric:'面料 / 局部细节'};
  const full=['全身','左侧全身','背面全身'];
  const caption=a=>a==='全身'?'正面全身':a.endsWith('全身')?a:a+' · 半身';
  const pick=(k,title,values,value)=>'<label>'+title+'<select id="'+k+'">'+[...new Set(values)].map(x=>option(x,x,x===value)).join('')+'</select></label>';
  function bundle(d,c,outfit,pose,emotion){
    const ts=d.slots.filter(t=>t.slug===c.slug);
    const r=d.casting.rows.find(x=>x.slug===c.slug);
    const outfits=[...new Set([c.preferred?.outfit,...r.outfits,...c.outfits||[],...ts.map(t=>t.look?.outfit),'默认服装'].filter(Boolean))];
    outfit=outfits.includes(outfit)?outfit:outfits[0];
    pose=pose||c.preferred?.pose||'站立';emotion=emotion||c.preferred?.expression||'平静';
    const suit=c.suits?.find(x=>x.name===outfit)||{};
    const base=current(ts.find(t=>!t.look)),seen=new Set([base?.digest||base?.url]),views=new Map();
    for(const t of ts){
      const l=t.look,v=current(t);
      if(!l||l.outfit!==outfit||l.expression!==emotion||(l.pose||'站立')!==pose||!v?.url||v.stale||!base?.url||base.stale||v.anchorId!==base.id)continue;
      const k=v.digest||v.url;
      if(!d.directions.includes(l.angle)||seen.has(k))continue;
      seen.add(k);views.set(l.angle,{v,t});
    }
    const colors=Array.from({length:5},(_,i)=>/^#[0-9a-f]{6}$/i.test(suit.colors?.[i])?suit.colors[i]:'');
    return {r,ts,c,base,outfit,outfits,pose,emotion,suit,views,colors};
  }
  function gallery(d,id,outfit,pose,emotion,main=false){
    const c=d.characters.find(x=>x.slug===id);if(!c)return '';
    const b=bundle(d,c,outfit,pose,emotion),v=b.base;
    const tile=a=>{
      const x=b.views.get(a)?.v;
      return '<div class="card" data-angle="'+esc(a)+'">'+(x?image(x.url):'<div class="empty">缺 '+esc(caption(a))+'</div>')+
        '<b>'+esc(caption(a))+'</b><small>'+(x?'v'+x.number+' · '+(x.approved?'人工通过':'已绑定参考 · 待视觉比对'):'未生成 / 待复核')+'</small>'+
        btn('angle',x?'单角重绘':'仅补此角',a)+'</div>';
    };
    const summary=(fields,values)=>Object.entries(fields).map(([k,n])=>'<div><small>'+n+'</small>'+esc(values?.[k]||'待录')+'</div>').join('');
    const colors=b.colors.map(x=>'<span style="border-top:16px solid '+(x||'#aaa3')+'">'+esc(x||'待补')+'</span>').join('');
    const inputs=(fields,values)=>Object.entries(fields).map(([k,n])=>field('b-'+k,n,values?.[k])).join('');
    const combos=c.combos||[];
    const shots=d.shots||[];
    return '<h3>角色设定卡　'+esc(c.name)+' · '+b.views.size+'/'+d.directions.length+'　'+esc(b.r.selected?'本集出演':b.r.formal?'正式档案':'待核对')+'</h3>'+
      '<div class="row">'+(v?.url&&!v.stale?image(v.url):'')+'<div><b>'+esc(c.identity||'身份待录')+'</b><small>基础照 · 方向未知　'+esc(v?.url&&!v.stale?'v'+v.number+' / '+v.id.slice(0,8):'未建立')+'　'+esc(b.r.why)+'</small></div>'+btn('versions','身份与版本',id)+'</div>'+
      (d.voices||[]).filter(x=>x.slug===c.slug&&x.url.startsWith(base()+'/media/')).slice(-3).reverse().map(x=>
        '<div class="row"><span>音色试听 · '+esc(x.label)+' v'+x.version+'</span><audio controls preload="none" style="max-width:100%;height:32px" src="'+esc(x.url)+'"></audio></div>').join('')+
      '<div class="traits">'+summary(identityFields,c.profile)+'</div>'+
      '<div class="selectors">'+pick('suit','服装',b.outfits,b.outfit)+pick('pose','动作',[...d.poses,...combos.map(x=>x.pose)],b.pose)+pick('emotion','表情',[...d.expressions,...combos.map(x=>x.expression)],b.emotion)+'</div>'+
      (main?'<div class="row">'+combos.map((x,i)=>btn('combo',x.outfit+' / '+x.expression+' / '+x.pose,i)).join('')+'</div>':'')+
      '<div class="sheet"><div class="row"><b>全身三视图 · '+esc(b.outfit)+'</b><small>'+esc(b.pose+' / '+b.emotion)+'</small>'+btn('zoom','放大并排核对')+(main?btn('export','导出设定板 PNG'):'')+'</div>'+
      '<div class="plate"><div class="atlas trio">'+full.map(tile).join('')+'</div><div class="details">'+summary(clothes,b.suit)+'<small>五色色板 · 手工录入</small><div class="palette">'+colors+'</div></div></div></div>'+
      '<div class="row">'+btn('fill','补齐此人缺失角度',id,'primary')+btn('trio','仅补正侧背全身')+'<small>缺 '+(d.directions.length-b.views.size)+' 项 · '+esc(d.referenceMode)+' · 视觉待人工核对</small></div>'+
      (main?'<details class="card" id="editboard"><summary>维护身份 · 新增服装 · 保存组合</summary><div class="grid">'+inputs(identityFields,c.profile)+field('b-outfit','服装名称（新名称另存）',b.outfit)+inputs(clothes,b.suit)+b.colors.map((x,i)=>field('color'+i,'色 '+(i+1)+' · #RRGGBB',x)).join('')+'</div><small>保存当前表情和动作。修改特征或服装后旧造型需核对，不自动生成。</small>'+btn('design','保存设定和组合')+'</details>':'')+
      '<div class="atlas faces">'+d.directions.filter(a=>!full.includes(a)).map(tile).join('')+'</div>'+
      (main&&shots.length?'<div class="card"><b>分镜组合 · 仅绑定独立造型，不发送设定板</b><select id="shot">'+shots.map((s,i)=>option(i,'第 '+(i+1)+' 镜 · '+(s.sceneId||'场次待录')+' '+(s.angle||'')+' '+(s.framing||''),false)).join('')+'</select><select id="single">'+[...b.views].map(([a,x])=>option(a,caption(a)+' v'+x.v.number,false)).join('')+'</select>'+btn('compose','绑定此镜','','',!b.views.size)+btn('scene','绑定同场次','','',!b.views.size)+'<div id="binding"></div></div>':'')+
      '<small>'+esc(b.r.basis)+'。基础照与造型分开计算；新锚点请先人工通过。</small><p id="notice" role="status"></p>';
  }
  async function exportBoard(b){
    const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=1150;
    const ctx=canvas.getContext('2d');
    const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
    const line=(x,y,value,size=25,width=480,color='#242434')=>{
      ctx.fillStyle=color;ctx.font=size+'px system-ui';ctx.fillText(value,x,y,width);
    };
    rect(0,0,1800,1150,'#f7f6fa');
    line(60,85,b.c.name+'  /  '+b.outfit,46,1000);
    line(60,142,b.pose+' · '+b.emotion+'   |   基础参考 '+(b.base?.url?'v'+b.base.number:'待录'),27,1100);
    let draft=false;
    for(const [i,a] of full.entries()){
      const v=b.views.get(a)?.v,x=60+i*395;
      rect(x,190,375,675,'white');
      try{
        if(!v?.url?.startsWith(base()+'/media/'))throw Error();
        const r=await fetch(v.url,{redirect:'error'});if(!r.ok)throw Error();
        const bitmap=await createImageBitmap(await r.blob());
        const scale=Math.min(375/bitmap.width,675/bitmap.height);
        ctx.drawImage(bitmap,x+(375-bitmap.width*scale)/2,190+(675-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);bitmap.close();
        line(x,909,caption(a)+' · v'+v.number+' · '+(v.approved?'人工通过':'待核对'),23,375);
      }catch{draft=true;line(x+30,525,'缺 '+caption(a));line(x,909,caption(a))}
    }
    Object.entries(clothes).forEach(([k,n],i)=>{line(1280,230+i*105,n,22,460,'#706881');line(1280,272+i*105,b.suit[k]||'待录',30,450)});
    b.colors.forEach((color,i)=>{rect(1280+i*92,765,86,76,color||'#e2dfeb');line(1280+i*92,881,color||'待补',17,86)});
    Object.entries(identityFields).forEach(([k,n],i)=>line(60+i%3*565,1005+Math.floor(i/3)*64,n+'：'+(b.c.profile?.[k]||'待录'),23,540));
    line(1290,90,draft?'草稿 · 三视图缺图':'三视图 · 选用版本',34,450,'#7040ad');
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw Error('导出失败');
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='角色设定板-'+(draft?'草稿':'选用版本')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  const atlasStyle='.sheet{background:#8a77c00d;border:1px solid #947bc336;border-radius:14px;padding:12px;margin:6px 0 12px}.plate{display:grid;grid-template-columns:minmax(0,3fr) minmax(185px,1fr);gap:10px}.details{padding:8px;overflow-wrap:anywhere}.details small{margin-top:5px}.palette{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px;font-size:10px}.traits,.selectors{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:10px 0;overflow-wrap:anywhere}.atlas.trio{grid-template-columns:repeat(3,minmax(0,1fr))}.atlas.trio img,.atlas.trio .empty{height:218px}.sheet.enlarged .plate{display:block}.sheet.enlarged .trio img{height:48vh}.sheet.enlarged .details{display:none}.sheet.enlarged+.row~.faces img{height:42vh}.atlas img{cursor:zoom-in}.atlas img:active{position:fixed;inset:3vh 5vw;width:90vw!important;height:94vh!important;z-index:12;background:#10111ef5}.card{min-width:0}@media(max-width:1060px){.plate{display:block}.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.palette{grid-column:1/-1}}@media(max-width:600px){.atlas.trio img,.atlas.trio .empty{height:132px}.atlas.trio .card{padding:3px}.atlas.trio button{padding:3px;font-size:11px}.sheet{padding:5px}.traits{grid-template-columns:1fr 1fr}}.atlas{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(122px,100%),1fr));gap:7px}.atlas .card{margin:6px 0;padding:7px}.atlas img,.atlas .empty{width:100%;height:140px;object-fit:contain;margin-bottom:5px}.atlas.large{grid-template-columns:repeat(2,minmax(0,1fr))}.atlas.large img{height:clamp(180px,38vh,480px)}.atlas button{padding:4px}';
  function repair(){
    const a=data.repair,items=[...a.links,...a.merges],index=new Map(data.characters.map(c=>[c.slug,c]));
    const name=id=>esc(index.get(id)?.name+' · '+id.slice(-6)+' '+(index.get(id)?.identity||''));
    return '<h3>旧项目智能修复 · 预览差异</h3><p>旧镜头建议 '+a.links.length+' 条，候选合并 '+a.merges.length+' 条。仅勾选已核实项。镜头确认只作用本集，合并影响全剧，旧档保留。不重新扫描或生成。</p>'+
      items.map(x=>'<label class="card"><input type="checkbox" name="fix" value="'+esc(x.id)+'">'+name(x.slug)+(x.target?' → '+name(x.target):' → 镜头 '+esc(x.shot)+' · v '+esc(x.version.slice(-6)))+'<small>'+esc(x.reason)+'</small></label>').join('')+
      btn('repair','明确应用所选差异','','primary',!items.length)+btn('undoRepair','撤销上次修复','','',!data.undoable);
  }
  function native(node,pid,episode){
    if(!node||node.dataset.pid===pid+':'+episode)return;
    node.dataset.pid=pid+':'+episode;
    const root=node.shadowRoot||node.attachShadow({mode:'open'});
    let d,focusId,query='',page=0,suit='',pose='',emotion='',filter='优先档案',seq=0;
    const $=q=>root.querySelector(q);
    const activeBundle=()=>bundle(d,d.characters.find(c=>c.slug===focusId),suit,pose,emotion);
    function describeShot(){
      if(!$('#shot'))return;
      const shot=d.shots[+$('#shot').value],r=shot.refs.find(x=>x.slug===focusId),b=activeBundle();
      const match=[...b.views.keys()].find(a=>(!shot.angle||a===shot.angle||caption(a).startsWith(shot.angle))&&(!shot.framing||caption(a).includes(shot.framing)));
      if(match)$('#single').value=match;
      $('#binding').textContent=(r?[r.source,r.name,look(r.look),r.look?.pose||'站立',r.version?.slice(0,8),r.stale?'过期，请重新核对':''].join(' · '):'本镜尚未绑定')+(match?' · 推荐 '+caption(match):' · 暂无匹配图，请先补图或手工指定');
    }
    function draw(){
      const index=new Map(d.characters.map(c=>[c.slug,c])),images=new Map();
      for(const t of d.slots){
        if(!images.has(t.slug))images.set(t.slug,new Map());
        for(const v of t.versions)if(v.url&&!v.stale)images.get(t.slug).set(v.digest||v.url,v.url);
      }
      const ranks=new Set(d.repair.links.map(x=>x.slug));
      const rank=r=>8*Number(r.selected)+4*Number(!!images.get(r.slug)?.size)+2*Number(ranks.has(r.slug))+Number(r.formal);
      const all=d.casting.rows.slice().sort((a,b)=>rank(b)-rank(a));
      const rows=all.filter(r=>{
        const c=index.get(r.slug);
        if(![r.name,r.slug,c.identity,...c.aliases||[],...c.outfits||[],...r.outfits].join(' ').includes(query))return false;
        if(filter==='优先档案')return query||r.formal||rank(r)>0;
        if(filter==='本集')return r.selected;
        if(filter==='全部正式')return r.formal;
        if(filter==='待核对')return !r.formal;
        if(filter==='缺角')return (r.formal||rank(r)>0)&&bundle(d,c).views.size<d.directions.length;
        return true;
      });
      if(!rows.some(r=>r.slug===focusId)){focusId=rows[0]?.slug;suit=pose=emotion=''}
      if(!rows.length&&filter==='优先档案'&&!query){filter='全书候选';return draw()}
      const pages=Math.max(1,Math.ceil(rows.length/10));page=Math.min(page,pages-1);
      const total=new Set([...images.values()].flatMap(m=>[...m.keys()])).size;
      root.innerHTML='<style>'+styles+atlasStyle+'article{--line:#9686aa47;--sub:inherit;--accent:#9468df;--soft:#9080aa13;font:13px/1.55 system-ui;overflow:auto;padding:12px;display:block}main{grid-template-columns:minmax(180px,25%) 1fr}aside,section{overflow:visible}button,input,select{color:inherit;background:transparent}button.primary{background:#7136d5}.role img{flex:none}@media(max-width:690px){main{display:flex;flex-direction:column}section{order:-1}aside{border:0}}</style>'+
        '<article><b>第 '+episode+' 集 · 出演 '+d.casting.ids.length+'　全书候选 '+(all.length+d.characters.reduce((n,c)=>n+c.merged.length,0))+'　当前档案 '+all.length+'　正式 '+d.casting.formal+'　可用图 '+total+'</b>'+
        '<p class="row">'+btn('episode','按本集预览')+btn('series','预览全体角色缺角')+btn('repairPage','旧项目智能修复 · '+d.repair.links.length+' 条镜头建议')+btn('reload','刷新')+'</p>'+
        '<small>预览不调用模型。全剧仅含正式档案，每批最多 24 次，费用以所选模型为准。</small>'+
        '<main><aside>'+pick("scope","档案范围",["优先档案","本集","全部正式","待核对","缺角","全书候选"],filter)+'<input id="find" type="search" placeholder="姓名、别名、服装或编号" value="'+esc(query)+'">'+btn('prev','‹','','',page===0)+' '+(page+1)+' / '+pages+' '+btn('next','›','','',page+1>=pages)+
        rows.slice(page*10,page*10+10).map(r=>{
          const set=images.get(r.slug);
          return '<button class="role '+(r.slug===focusId?'active':'')+'" data-testid="drama-character-card" data-act="choose" data-key="'+esc(r.slug)+'">'+(set?.size?image(set.values().next().value):'')+
            '<span>'+esc(r.name)+'<small>'+esc(r.slug.slice(-6))+' · '+(set?.size?set.size+' 张':'未生成')+' · '+(r.selected?'已入选':ranks.has(r.slug)?'镜头待核对':r.formal?'正式':'待核对')+'</small></span></button>';
        }).join('')+'</aside><section>'+(gallery(d,focusId,suit,pose,emotion,true)||'暂无匹配档案，请切换至全书候选核对身份。')+'</section></main></article>';describeShot();
    }
    async function reload(){
      const token=++seq;
      try{
        const next=await request({action:'atlas',projectId:pid,episode});
        if(token!==seq||!node.isConnected||node.dataset.pid!==pid+':'+episode)return;
        d=next;draw();
      }catch(e){root.textContent=e.message}
    }
    root.addEventListener("input",e=>{if(e.target.id==='find'){query=e.target.value;page=0;draw();$('#find').focus()}});
    root.addEventListener('change',e=>{
      const k=e.target.id;
      if(k==='scope'){filter=e.target.value;page=0;draw()}
      if(k==='shot')describeShot();
      if(['pose','emotion','suit'].includes(k)){suit=$('#suit').value;pose=$('#pose').value;emotion=$('#emotion').value;draw()}
    });
    root.addEventListener("click",async e=>{
      const b=e.target.closest('[data-act]');if(!b)return;
      const {act,key}=b.dataset;
      if(act==='reload')return reload();
      if(act==='zoom')return $('.sheet').classList.toggle('enlarged');
      if(act==='choose'){focusId=key;suit=pose=emotion='';draw();$('section').scrollIntoView({block:'start'});return}
      if(['prev','next'].includes(act)){page+=act==='prev'?-1:1;return draw()}
      try{
        if(act==='combo'){const x=activeBundle().c.combos[Number(key)];suit=x.outfit;pose=x.pose;emotion=x.expression;return draw()}
        if(act==='export')return await exportBoard(activeBundle());
        if(['design','compose','scene'].includes(act)){
          const x=activeBundle(),args={action:act==='design'?act:'compose',episode,projectId:pid,slug:focusId,rev:d.rev};
          if(act==='design'){
            for(const k of [...Object.keys(identityFields),...Object.keys(clothes),'outfit'])args[k]=$('#b-'+k).value.trim();
            Object.assign(args,{colors:x.colors.map((_,i)=>$('#color'+i).value.trim()),pose:x.pose,expression:x.emotion});
          }else{
            const shot=d.shots[+$('#shot').value],entry=x.views.get($('#single').value);
            if(!entry)throw Error('缺独立参考图，请先补图');
            if(!confirm('绑定该造型至'+(act==='scene'?'本集同一场次':'本镜')+'？已有画面保留，不自动重跑。'))return;
            Object.assign(args,{scene:act==='scene',shotId:shot.id,key:entry.t.key,version:entry.v.id});
          }
          b.disabled=true;await request(args);if(act==='design')suit=args.outfit;
          await reload();if($('#notice'))$('#notice').textContent='已保存 · 未生成图片';return;
        }
        open(pid,episode,focusId,act,key,$('#suit')?.value,$('#pose')?.value,$('#emotion')?.value);
      }catch(e){b.disabled=false;if($('#notice'))$('#notice').textContent=e.message}
    });
    node.addEventListener('atlas-update',()=>{if(node.dataset.pid===pid+':'+episode)reload()});
    reload();
  }

  let chosenSuit='',chosenPose='',chosenEmotion='';
  function planFor(act,id,angle,suit){
    tab='plan';
    const single=['trio','angle','fill'].includes(act);
    return call('preview',{spec:{smart:act!=='angle',series:act==='series',all:act==='episode',ids:single?[id]:[],outfits:single&&suit?[suit]:[],pose:single?chosenPose:'',emotion:single?chosenEmotion:'',angles:act==='angle'?[angle]:act==='trio'?full:[],mode:act==='angle'?'redraw':'fill'}});
  }
  function open(projectId,episode,who,action,key,suit,pose,emotion){
    if(dialog?.open) return;
    host=document.createElement('div');document.body.appendChild(host);
    box=host.attachShadow({mode:'open'});
    box.innerHTML='<style>'+styles+atlasStyle+'nav,.row{flex-wrap:wrap}section,#body,.card{min-width:0;overflow-wrap:anywhere}#summary{max-height:72px;overflow:auto}select,input{max-width:100%}</style><dialog><article><header><strong id="title">角色资产</strong>'+btn('refresh','刷新')+btn('close','关闭')+'</header>'+
      '<div id="summary"></div><div id="msg" role="alert"></div><main><aside><input type="search" placeholder="搜索姓名、别名、身份" id="query"><select id="filter">'+
      option('','全书候选')+option('on','本集演员')+option('risk','优先冲突')+['人物','临时','群体','动物','道具','地点','其他'].map(k=>option('k:'+k,k)).join('')+option('review','待核对')+option('missing','未定妆')+option('stale','过期引用')+'</select><div id="list"></div></aside>'+
      '<section><nav></nav><div id="body"></div></section></main></article></dialog>';
    host.id='vv-role-host';
    dialog=$('dialog');data=null;busy=false;tab='cast';query=filter=focus='';page=1;dirty=false;
    dialog.addEventListener('close',()=>{++epoch;clearInterval(tick);host.remove();document.querySelectorAll('[data-vic-atlas]').forEach(n=>n.dispatchEvent(new Event('atlas-update')));data=null;refreshBar?.();});
    box.addEventListener('click',e=>click(e).catch(error));
    box.addEventListener('input',e=>{
      if(!data) return;
      if(e.target.id==='query'||e.target.id==='filter') {query=val('query');filter=val('filter');page=1;people();}
      else mark();
    });
    chosenSuit=suit||'';chosenPose=pose||'';chosenEmotion=emotion||'';focus=who||'';tab=action==='motion'?'motion':action==='direction'?'direction':action==='repairPage'?'repair':who?'person':'cast';
    box.addEventListener('change',e=>{if(['suit','pose','emotion'].includes(e.target.id)){chosenSuit=val('suit');chosenPose=val('pose');chosenEmotion=val('emotion');draw()}});
    dialog.showModal();call('open',{projectId,episode:episode||window.VicScope?.episode}).then(()=>{
      if(data?.projectId===projectId&&dialog.open&&['series','episode','angle','fill','trio'].includes(action))planFor(action,who,key,suit);
    });tick=setInterval(poll,1000);
  }
  window.VicRoles={mount,open,native};
})();
