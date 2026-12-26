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
  const look=x=>x?[x.outfit,x.angle,x.expression].join(' · '):'基础定妆照';
  const states={archived:'只读 · 已作废',running:'执行中',paused:'已暂停',waiting:'等待',cancelled:'已取消',cancelling:'等待在途任务',failed:'失败',success:'成功',
    noop:'无新增',preview:'待确认',complete:'已完成',expired:'已过期',missing:'缺原文',partial:'仅部分原文',interrupted:'已中断',reuse:'精确复用'};
  const tabs={cast:'分集选角',plan:'造型预算',qa:'一致性质检',person:'人物与版本',book:'全书提取',shots:'分镜引用'};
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
    el.onclick=e=>{e.stopPropagation();open(state?.projectId);};
    bar.querySelector('.vv-step-top')?.appendChild(el);
  }
  const styles=[
    ':host{color-scheme:light dark}*{box-sizing:border-box}dialog{--fg:#252230;--sub:#686074;--line:#e8e4ed;--bg:#fff;--soft:#f8f6fc;--accent:#7136d5;background:var(--bg);color:var(--fg);border:1px solid var(--line);width:min(1110px,96vw);height:min(830px,94vh);max-width:none;max-height:none;border-radius:18px;padding:0;box-shadow:0 16px 70px #27154336;font:13px/1.55 -apple-system,system-ui,sans-serif}',
    'dialog::backdrop{background:#221b394d}@media(prefers-color-scheme:dark){dialog{--fg:#eee9f6;--sub:#b8b0c9;--line:#40394d;--bg:#201d28;--soft:#292532;--accent:#bd9bff}}',
    'article{height:100%;display:flex;flex-direction:column}header,nav,.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{padding:14px 18px;border-bottom:1px solid var(--line)}header strong{flex:1;font-size:16px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}button,input,textarea,select{font:inherit;color:inherit;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:6px 10px;max-width:100%}button{cursor:pointer}button:not(:disabled):hover,button.active{border-color:var(--accent);color:var(--accent);background:var(--soft)}button:disabled{opacity:.46;cursor:default}button.primary{background:#763ade;color:#fff}button.primary:hover{background:#6730c7!important;color:white!important}button.warn,.warn{color:#cd6c20}p{margin:7px 0}h3{font-size:15px;margin:14px 0 8px}small,.muted{color:var(--sub);font-size:12px}small{display:block}main{flex:1;min-height:0;display:grid;grid-template-columns:240px 1fr}aside,section{min-width:0;overflow:auto;padding:14px 18px}aside{padding:13px;border-right:1px solid var(--line);background:var(--soft)}section{padding-top:0}nav{position:sticky;top:0;background:var(--bg);padding:12px 0;z-index:1;border-bottom:1px solid var(--line)}#summary{padding:10px 18px;color:var(--sub);background:var(--soft);max-height:118px;overflow:auto}#msg{color:#cc6324;margin:0 16px}#msg:not(:empty){padding:6px}input:not([type=checkbox]),textarea,select{display:block;width:100%;margin:4px 0 8px}input[type=checkbox]{accent-color:var(--accent)}select[multiple]{min-height:95px}textarea{resize:vertical}label{display:block;min-width:0}label:has([type=checkbox]){cursor:pointer}.grid{display:grid;grid-template-columns:1fr 1fr;gap:5px 12px}.role{display:flex;align-items:center;width:100%;gap:8px;margin:5px 0;text-align:left;overflow-wrap:anywhere}img,.empty{flex:none;width:42px;height:48px;object-fit:cover;border-radius:7px;background:var(--soft)}.empty{display:grid;place-items:center;color:var(--sub)}.card{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:10px 0;overflow-wrap:anywhere}.versions{display:flex;gap:8px;overflow:auto}.versions button{width:155px;flex:none;white-space:normal}.versions img{width:100%;height:148px;object-fit:contain}.job{padding:6px;border-top:1px solid var(--line);overflow-wrap:anywhere}.job small{display:inline}summary{cursor:pointer}#tasks{max-height:280px;overflow:auto}progress{width:100%;accent-color:#763ade}a{color:var(--accent)}@media(max-width:760px){main{grid-template-columns:170px 1fr}.grid{grid-template-columns:1fr}aside,section{padding:9px}nav{position:static}}'
  ].join('');
  function people() {
    const rows=new Map(data.casting.rows.map(r=>[r.slug,r]));
    const found=data.characters.filter(c=>{
      const r=rows.get(c.slug);
      const chosen=current(slots(c).find(x=>x.key===data.chosen[c.slug]));
      return [c.name,c.identity,...c.aliases||[],...r.edges.map(e=>e.label)].join(' ').includes(query) &&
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
      '<div class="row">'+btn('smart','按本集重算预览','','primary')+btn('main','只做 S / A')+btn('approvePage','加入左侧本页已核对人物')+'</div>'+
      '<p>按剧情服装去重：S 正面、左侧、全身；A 剧情正面；B/C 基础照；D 复用群演。分级不代表本集出场。</p>'+
      a.rows.filter(r=>r.selected||r.priority).slice(0,20).map(r=>'<div class="card">'+btn('person',r.grade+' · '+r.name,r.slug)+' '+esc(r.why)+' · '+esc(r.basis)+(r.risk?' · 待核对':'')+'<br>'+esc(r.outfits.join('、'))+'</div>').join('')+
      '<small>摘要最多 20 位。左侧按本集演员或优先冲突翻页，支持关系搜索。</small>';
  }
  function qa(){
    const a=data.casting;
    return '<h3>结构检查 · 视觉待人工比对</h3><p>仅核对归属、引用与版本，未做相似度检测。服装和道具缺少场次记录时需人工检查。</p>'+
      btn('tab','检查过期分镜与绑定','shots')+a.continuity.map(x=>'<p>'+esc(x)+'</p>').join('')+
      a.rows.filter(r=>r.selected||data.plan?.spec?.ids.includes(r.slug)).slice(0,30).map(r=>{
        const ts=slots(r),good=ts.filter(t=>current(t)?.url&&!current(t).stale);
        return '<div class="card">'+btn('person',r.name+' · 查看版本',r.slug)+' 待核对：'+esc(['基础','正面','侧','全身'].filter(a=>!good.some(t=>t.look?t.look.angle.includes(a):a==='基础')).join('、')||'无缺角')+
          ts.map(t=>{const v=current(t);return v?'<p>'+esc(look(t.look))+' v'+v.number+' '+(v.stale||!v.url?'引用异常':v.approved?'人工通过':'待视觉比对')+'</p>':''}).join('')+'</div>';
      }).join('');
  }
  function editor() {
    const plan=data.plan, x=plan?.spec||{all:false,ids:data.casting.ids,base:true},c=person();
    return '<h3>范围与目标</h3><div class="row">'+check('all','本集全部已选演员',x.all)+check('smartMode','按分级与剧情规划（忽略手填组合）',x.smart)+btn('only','只选当前人物')+check('base','包含基础照',x.base)+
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
    return '<div class="card"><b>'+esc(states[a.state])+' · '+esc(p.modelName)+' · '+esc(p.id.slice(0,8))+'</b>'+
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
    return '<h3>'+esc(c.name)+' '+(c.review?' · 待核对':'')+'</h3><small>ID '+esc(c.slug)+'</small><div class="row">'+btn('custom','为此人编辑计划')+
      '<select id="grade">'+['S','A','B','C','D'].map(g=>option(g,g,g===r.grade)).join('')+'</select>'+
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
  function shots() {
    return '<p>分镜使用人物当前选中的造型版本。仅保存引用，不会重制关键帧。多人物须选支持多参考图的模型。</p>'+
      (data.shots.map((sh,i)=>'<div class="card"><b>'+esc(sh.title)+'</b>'+(sh.stale?'<span class="warn"> · 已过期</span>':'')+
      '<p>'+sh.refs.map(r=>esc(r.name)+' · '+esc(look(r.look))+' · '+esc(r.version?.slice(0,8)||'缺失')).join('<br>')+'</p>'+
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
    $('#body').innerHTML=({cast:casting,qa,plan:editor,book,person:detail,shots})[tab]();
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
    return {smart:$('#smartMode').checked,limit:Number(val('limit')),budget:Number(val('budget')),all:$('#all').checked,ids:$('#all').checked?[]:selected('who'),mode:val('mode'),base:$('#base').checked,reset:$('#reset').checked,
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
    if(act==='close') return dialog.close();
    if(act==='refresh') return call('open');
    if(act==='prev'||act==='next'){page+=act==='next'?1:-1;return people();}
    if(['tab','person','custom'].includes(act)){
      tab=act==='tab'?key:act==='custom'?'plan':'person';
      if(act==='person') focus=key;
      dirty=false;$('#msg').textContent='';draw();$('section').scrollTop=0;
      if(act!=='custom') return;
    }
    if(act==='only'||act==='custom'){
      $('#all').checked=false;$('#smartMode').checked=false;
      for(const opt of $('#who').options) opt.selected=opt.value===focus;
      return mark();
    }
    if(['dress','novel','sides','five','emote'].includes(act)){
      const [target,v]=({dress:['outfits','日常装、职业装'],novel:['outfits',person()?.outfits?.join('、')],sides:['angles','正面、左侧、右侧'],five:['angles','正面、左侧、右侧、45度、背面'],emote:['expressions','平静、微笑、愤怒、悲伤、惊讶']})[act];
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
  function open(projectId){
    if(dialog?.open) return;
    host=document.createElement('div');document.body.appendChild(host);
    box=host.attachShadow({mode:'open'});
    box.innerHTML='<style>'+styles+'nav,.row{flex-wrap:wrap}section,#body,.card{min-width:0;overflow-wrap:anywhere}#summary{max-height:72px;overflow:auto}select,input{max-width:100%}</style><dialog><article><header><strong id="title">角色资产</strong>'+btn('refresh','刷新')+btn('close','关闭')+'</header>'+
      '<div id="summary"></div><div id="msg" role="alert"></div><main><aside><input type="search" placeholder="搜索姓名、别名、身份" id="query"><select id="filter">'+
      option('','全书候选')+option('on','本集演员')+option('risk','优先冲突')+['人物','临时','群体','动物','道具','地点','其他'].map(k=>option('k:'+k,k)).join('')+option('review','待核对')+option('missing','未定妆')+option('stale','过期引用')+'</select><div id="list"></div></aside>'+
      '<section><nav></nav><div id="body"></div></section></main></article></dialog>';
    host.id='vv-role-host';
    dialog=$('dialog');data=null;busy=false;tab='cast';query=filter=focus='';page=1;dirty=false;
    dialog.addEventListener('close',()=>{++epoch;clearInterval(tick);host.remove();data=null;refreshBar?.();});
    box.addEventListener('click',e=>click(e).catch(error));
    box.addEventListener('input',e=>{
      if(!data) return;
      if(e.target.id==='query'||e.target.id==='filter') {query=val('query');filter=val('filter');page=1;people();}
      else mark();
    });
    dialog.showModal();call('open',{projectId});tick=setInterval(poll,1000);
  }
  window.VicRoles={mount,open};
})();
