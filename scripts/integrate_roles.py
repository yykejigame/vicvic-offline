"""VicVic 2.3.5 integration for the local nine-step edition. Fail closed on drift.
Run on an independent staging app only. No real projects or model traffic.
"""
from pathlib import Path
import sys

def swap(s,old,new,count=1):
    if s.count(old)!=count:
        raise ValueError(f'wrong nine-step baseline ({s.count(old)}): {old[:75]}')
    return s.replace(old,new)

def backend(s):
    if "const roleStudio = require('./role-studio')" in s:
        return s
    s=swap(s,'const DEFAULT_CONFIG = {',"""const roleStudio = require('./role-studio').create({
  getDramaModelOptions, resolveVideoProfile, resolveImageProfile, resolveTextProfile, profileReady, completeTextModel, parseJsonLoose,
  getDramaPrefs, generateImage, saveMedia, isRemotePublicUrl, mediaFileFromUrl, syncDramaSections,
  createDramaProject, ensureDramaProjectForSession, buildDramaReply, buildDramaCardMeta, buildCharactersRichReply
});

const DEFAULT_CONFIG = {""")
    s=swap(s,'  return merged;\n}\n\nfunction createDefaultConfig',"""  // Unspecified edit transport on local compatible gateways: use inline JSON;
  // never send a second image request as an implicit fallback.
  if (raw?.image && !raw.image.editMode && !raw.image.editPath && isLoopbackUrl(raw.image.baseUrl))
    merged.image.editMode = 'json';
  return merged;
}

function createDefaultConfig""")
    s=swap(s,'  const save = () => {\n    try {\n      ensureDir(path.dirname(dbPath));','  const save = (strict = false) => {\n    try {\n      ensureDir(path.dirname(dbPath));')
    s=swap(s,"      console.log('offline backend: save db failed', e);","      if (strict) throw Error('本机保存失败，已中断');\n      console.log('offline backend: save db failed', e);")
    start=s.index('async function downloadBuffer(')
    end=s.index('function interpolateString(',start)
    code=s[start:end]
    code=code.replace('downloadBuffer(url, headers)', 'downloadBuffer(url, headers, signal)').replace('fetch(url, { headers:', 'fetch(url, { signal, headers:').replace('fetch(url);','fetch(url, {signal});')
    code=code.replace('extractImageResult(ctx, json, headers)', 'extractImageResult(ctx, json, headers, signal)').replace('downloadBuffer(pick.url, headers)', 'downloadBuffer(pick.url, headers, signal)')
    code=code.replace('generateImage(ctx, cfg, prompt, reference)', 'generateImage(ctx, cfg, prompt, reference, signal)')
    code=code.replace('extractImageResult(ctx, j, hdrs)','extractImageResult(ctx, j, hdrs, signal)').replace('extractImageResult(ctx, j, headers)','extractImageResult(ctx, j, headers, signal)')
    code=code.replace('await fetch(url, { method', 'await fetch(url, { signal, method').replace('await fetch(url, {\n','await fetch(url, {\n      signal,\n')
    code=swap(code,"imageUrl: reference ? (reference.remoteUrl || reference.url || '') : '',","imageUrl: [reference?.remoteUrl, reference?.url].find(isRemotePublicUrl) || '',")
    code=swap(code,"parts.push({ inline_data: { mime_type: reference.mime || 'image/png', data: reference.buffer.toString('base64') } });",
              "for (const ref of [reference, ...(reference.others || [])]) parts.push({ inline_data: { mime_type: ref.mime || 'image/png', data: ref.buffer.toString('base64') } });")
    code=swap(code,"if (!buf.length) throw new Error('图片模型返回空响应');","if (!buf.length || (signal && /json|text/.test(ct))) throw new Error('图片模型返回空响应');")
    code=swap(code,"String(profile.editMode || '').toLowerCase() === 'json'","String(profile.editMode || (!profile.editPath && isLoopbackUrl(profile.baseUrl) ? 'json' : '')).toLowerCase() === 'json'")
    s=s[:start]+code+s[end:]
    s=swap(s,'characters 2-3 个','characters 为开篇有依据的人物，不限人数，全书另行提取')
    for n in (3,6):
        s=swap(s,f'Math.min({n}, Math.max(1, charsIn.length))','Math.max(1, charsIn.length)')
    s=swap(s,'parsed.characters.slice(0, 6).map','parsed.characters.map')
    s=swap(s,'synopsis: String(plan.synopsis || message),','synopsis: String(plan.synopsis || message.slice(0, 300)),')
    s=swap(s,'    title: plan.title,\n    genre: plan.genre,','    sourceText: String(prompt || \'\'),\n    title: plan.title,\n    genre: plan.genre,')
    s=swap(s,"  const charGroups = (project.characters || []).map((c) => {","  const charGroups = (project.characters || []).filter(c=>!c.mergedInto).map((c) => {")
    s=swap(s,'  existing.characters = nextCharacters;',"""  if (!existing.studio) existing.characters = nextCharacters;
  if (!existing.sourceText && sess.sourceText) existing.sourceText = sess.sourceText;""")
    s=swap(s,'  existing.assets.character = nextCharAssets;',"""  if (!existing.studio) existing.assets.character = nextCharAssets;
  else {
    roleStudio.projectRoster(existing,sess);
    roleStudio.checkShots(existing);
  }""")
    s=swap(s,"  const allChars = Array.isArray(project.characters) && project.characters.length\n    ? project.characters","  const allChars = Array.isArray(project.characters) && project.characters.length\n    ? project.characters.filter(c => !c.mergedInto)")
    s=swap(s,"return cn === targetName || cn.includes(targetName) || targetName.includes(cn);","return cn === targetName;")
    s=swap(s,'if (isTargeted && !targets.length)', 'if (isTargeted && targets.length !== 1)')
    s=swap(s,"let asset = project.assets.character.find((a) => a && (a.groupKey === c.slug || a.title === c.name));","let asset = project.assets.character.find((a) => a && a.groupKey === c.slug);")
    s=swap(s,"        const out = await generateImage(ctx, cfgImage, prompt, null);\n        const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-char');",
           """        const ref = roleStudio.legacyReference(ctx,project,c,cfgImage);
        const out = await generateImage(ctx, cfgImage, prompt, ref, AbortSignal.timeout(120000));
        const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-char');
        roleStudio.capture(ctx, project, c, saved, out, ref, cfgImage);
        asset = project.assets.character.find(a=>a.groupKey===c.slug);""")
    start=s.index('async function generateDramaCharacters(')
    end=s.index('async function generateSingleDramaKeyframe(')
    s=s[:start]+s[start:end].replace("asset.status = 'failed';","if (!asset.url) asset.status = 'failed';")+s[end:]
    s=swap(s,'    const out = await generateImage(ctx, { ...cfg, image: imageProfile }, prompt, null);',
           '    const out = await roleStudio.keyframe(ctx, { ...cfg, image: imageProfile }, project, shot, prompt);')
    s=swap(s,"          const out = await generateImage(ctx, cfgImage, prompt, null);\n          const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-key');",
           """          const out = await roleStudio.keyframe(ctx, cfgImage, project, shot, prompt);
          const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-key');""")
    for marker in ["const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-key');"]:
        offset=0
        for _ in range(2):
            i=s.index(marker,offset)
            j=s.index('meta: { prompt: shot.imagePrompt }',i)
            s=s[:j]+s[j:].replace('meta: { prompt: shot.imagePrompt }','meta: { prompt: shot.imagePrompt, roleRefs: out.roleRefs || [], art:out.art, quality:out.quality }',1)
            offset=j
    s=s.replace('    return { ok: true, asset: imgAsset, shot };','    roleStudio.checkShots(project);\n    return { ok: true, asset: imgAsset, shot };')
    s=swap(s,"    if (!o.onlyFailedVideo && !o.onlyVideo) {\n      project.generatingStep = 'characters';",
           "    if (!o.onlyFailedVideo && !o.onlyVideo && !project.studio?.book && !project.studio?.plan) {\n      project.generatingStep = 'characters';")
    s=swap(s,"          shotRefs.set(shot.id, {\n            ref: { buffer: out.buffer,", "          roleStudio.checkShots(project);\n          shotRefs.set(shot.id, {\n            ref: { buffer: out.buffer,")
    s=swap(s,"    characters: { ready: charReady, total: charTotal, failed: charFailed },",
        "    characters: { ready: charReady, total: charTotal, failed: charFailed },\n    roleStudio: roleStudio.summary(project),")
    s=swap(s,"    const cfg = loadConfigFile(configPath);\n\n    // static/local binary endpoints","""    if (p === '/drama/roles/health') return ok(res, {build:roleStudio.BUILD, pid:process.pid});
    const cfg = loadConfigFile(configPath);
    if (p === '/drama/roles') {
      if (req.method !== 'POST' || (req.headers.origin && req.headers.origin !== 'null' &&
          req.headers.origin !== 'file://' && req.headers.origin !== ctx.baseUrl) ||
          !String(req.headers['content-type']).startsWith('application/json')) return fail(res,'本机客户端请求无效',403);
      try {return ok(res,roleStudio.endpoint(ctx,cfg,await readJsonBody(req)));}
      catch(e) {return fail(res,e.message,409);}
    }

    // static/local binary endpoints""")
    s=swap(s,"        const generating = !!(project && project.generating);\n        const generatingStep = generating && project.generatingStep ? String(project.generatingStep) : '';",
           """        const roleBusy = roleStudio.summary(project)?.busy;
        const generating = !!(project?.generating || roleBusy);
        const generatingStep = roleBusy ? 'characters' : generating && project.generatingStep ? String(project.generatingStep) : '';""",2)
    s=swap(s,"            if (!confirmMode) {","""            const roleReply = await roleStudio.chat(ctx,cfg,db.data.dramaSessions[agentId],message.trim(),body.dialog);
            if (roleReply) {
              assistantMsg = roleReply;
            } else if (!confirmMode) {""")
    s=swap(s,"              const project = createDramaProject(cfg, plan, message);","""              const project = createDramaProject(cfg, plan, message);
              db.data.dramaSessions[agentId] = {stage:'video',autoProject:true,plan,sourceText:message,projectId:project.id,updatedAt:Date.now()};""")
    s=swap(s,"                if (route.intent === 'reset') {","""                if ((route.intent === 'generate_characters' || route.intent === 'retry_asset' && route.assetType === 'character') &&
                    !(sess.stage==='characters' && (mtrim==='生成角色定妆照' || /^重绘角色：/.test(mtrim)))) {
                  assistantMsg = buildCharactersRichReply(sess,project,'请在角色库选择范围并预览，未发起生成。',cfg);
                } else if (route.intent === 'reset') {""")
    s=swap(s,"                  let prefix = '角色定妆照生成完成：新生成 ' + genRes.generated.length + ' 张';",
           "                  let prefix = genRes.generated.length ? '角色定妆照：新增 ' + genRes.generated.length + ' 张' : '本次没有新增基础照';")
    s=swap(s,"                  } else if (sess.stage === 'shots') {\n                    // Reuse existing project",
           """                  } else if (sess.stage === 'shots' && roleStudio.summary(project)?.busy) {
                    assistantMsg = buildCharactersRichReply(sess,project,'角色任务仍在执行，请先检查进度。',cfg);
                  } else if (sess.stage === 'shots') {
                    // Reuse existing project""")
    for asset in ('failedAsset','failedImg'):
        st=s.index('async function generateSingleDramaKeyframe')
        end=s.index('function imConvId',st)
        line='project.assets.image = '
        rows=s[st:end].splitlines(True)
        for n,row in enumerate(rows):
            if line in row and '.concat(['+asset+']);' in row:
                rows[n]=row.replace(line,'if (!project.assets.image.some(x=>x.groupKey===shot.id && x.url)) '+line)
        s=s[:st]+''.join(rows)+s[end:]
    return s

def ui(s):
    if 'window.VicRoles' in s: return s
    s=swap(s,'      p: s.prefs,','      pid: s.projectId,\n      p: s.prefs,')
    s=s.replace("    const entry = normalizeAssetEntry(s.assetSummary, k);","""    const batch = k==='characters' && s.assetSummary?.roleStudio?.plan;
    if (batch) return {
      text: (batch.success+batch.reuse)+'/'+batch.total+(batch.state==='preview'?' 预览':batch.failed?' 失败':batch.cancelled?' 取消':''),
      kind: batch.failed?'error':batch.state==='running'?'generating':batch.success+batch.reuse===batch.total && batch.total?'ready':'pending',
      pulsing:batch.state==='running',
      title:'成功 '+batch.success+' · 复用 '+batch.reuse+' · 等待 '+batch.waiting+' · 进行中 '+batch.running+' · 失败 '+batch.failed+' · 取消 '+batch.cancelled,
    };
    const entry = normalizeAssetEntry(s.assetSummary, k);""",1)
    s=swap(s,"    if (generating) {\n      const progressParts = [];","""    const batch = assetSummary?.roleStudio?.plan;
    if (batch && (batch.state === 'preview' || batch.failed || batch.waiting || batch.running || batch.cancelled)) {
      return {text:'角色计划 '+batch.total+' 项 · 成功 '+batch.success+' · 复用 '+batch.reuse+' · 等待 '+batch.waiting+' · 进行中 '+batch.running+' · 失败 '+batch.failed+' · 取消 '+batch.cancelled,kind:batch.failed?'error':batch.running?'generating':'normal'};
    }
    if (generating) {
      const progressParts = [];""")
    s=swap(s,'    bar.innerHTML = html;',"""    bar.innerHTML = html;
    if (window.VicRoles) window.VicRoles.mount(bar, uiState, () => refresh(true));""")
    return s

def workspace(app):
    assets=app/'renderer'/'assets'
    html=app/'renderer'/'index.electron.html'
    anchor='    <script src="./assets/offline-drama-ui.js"></script>'
    tag='    <script src="./assets/role-studio-ui.js"></script>'
    s=html.read_text()
    if tag not in s: html.write_text(swap(s,anchor,tag+'\n'+anchor))
    pipe='    <script src="./assets/pipeline-ui.js"></script>'
    if pipe not in html.read_text(): html.write_text(swap(html.read_text(),tag,pipe+'\n'+tag))
    results='    <script src="./assets/dialog-ui.js"></script>'
    if results not in html.read_text(): html.write_text(swap(html.read_text(),tag,results+'\n'+tag))
    for name,marker,old,new in [
        ('attribution-DRj9XdQa.js','window.VicDialogEnvelope','{agentId:e,message:t,reference:n,','{agentId:e,message:t,...(String(e)==="106"&&window.VicDialogEnvelope?{dialog:window.VicDialogEnvelope(t)}:{}),reference:n,'),
        ('attribution-DRj9XdQa.js','results:t.results','return{projectId:t.projectId,title:t.title,coverUrl:typeof t.coverUrl','return{results:t.results,projectId:t.projectId,title:t.title,coverUrl:typeof t.coverUrl'),
        ('InputArea-BuA69N1B.js','window.VicResults','function Hc({card:e}){','function Hc({card:e}){if(e.results&&window.VicResults)return (0,q.jsx)("div",{ref:n=>window.VicResults(n,e),"data-testid":"dialog-results"});return (0,q.jsx)(VicLegacyCard,{card:e})}function VicLegacyCard({card:e}){')
    ]:
        file=assets/name
        if marker not in file.read_text(): file.write_text(swap(file.read_text(),old,new))
    detail=assets/'DramaProjectView-C759JH_J.js'
    s=detail.read_text()
    anchor='r>0&&(0,F.jsx)(' + chr(96) + 'span' + chr(96) + ',{children:n(' + chr(96) + 'workspace.drama.characters'
    if 'window.VicRoles.open' not in s:
        button='(0,F.jsx)("button",{type:"button",className:"rounded-lg border px-2 py-1 text-xs hover:bg-secondary","data-testid":"role-library",onClick:()=>window.VicRoles.open(e.id),children:"角色库 · 造型与版本"}),'
        detail.write_text(swap(s,anchor,button+anchor))

    if 'data-testid":"direction-library' not in detail.read_text():
        marker='(0,F.jsx)("button",{type:"button",className:"rounded-lg border px-2 py-1 text-xs hover:bg-secondary","data-testid":"role-library"'
        button='(0,F.jsx)("button",{type:"button","data-testid":"direction-library",onClick:()=>window.VicRoles.open(e.id,window.VicScope?.projectId===e.id?window.VicScope.episode:1,null,"direction"),children:"分镜 · 导演调度"}),'
        detail.write_text(swap(detail.read_text(),marker,button+marker))
    if 'direction-shots' not in detail.read_text():
        marker='(0,F.jsx)(Q,{projectId:e.id,groups:t,initialEpisode:n})'
        button='(0,F.jsx)("button",{type:"button","data-testid":"direction-shots",onClick:()=>window.VicRoles.open(e.id,Number(n)||1,null,"direction"),children:"多人参考 · 场景与场记"})'
        detail.write_text(swap(detail.read_text(),marker,'(0,F.jsxs)("div",{className:"flex flex-1 min-h-0 flex-col",children:['+button+','+marker+']})'))
    if 'window.VicRoles.native' not in detail.read_text():
        detail.write_text(swap(detail.read_text(),'if(t===`character`)return(0,F.jsx)(xe,{projectId:e.id});',
          'if(t===`character`)return window.VicRoles?.native?(0,F.jsx)("div",{"data-vic-atlas":"",className:"flex-1 min-h-0 overflow-auto",ref:o=>window.VicRoles.native(o,e.id,Number(n)||1)},e.id+":"+n):(0,F.jsx)(xe,{projectId:e.id});'))
    # Preserve the native project view and legacy cards; add explicit continuation only.
    for name,marker,old,new in [
      (detail.name,'window.VicContinue','(0,F.jsx)("button",{type:"button",className:"rounded-lg border px-2 py-1 text-xs hover:bg-secondary","data-testid":"role-library"', '(0,F.jsx)("button",{type:"button","data-testid":"scope-continue",onClick:()=>window.VicContinue(e.id),children:"继续制作"}),(0,F.jsx)("button",{type:"button",className:"rounded-lg border px-2 py-1 text-xs hover:bg-secondary","data-testid":"role-library"'),
      ('InputArea-BuA69N1B.js','window.VicContinue','return (0,q.jsx)(VicLegacyCard,{card:e})','return (0,q.jsxs)("div",{children:[(0,q.jsx)(VicLegacyCard,{card:e}),(0,q.jsx)("button",{type:"button",onClick:()=>window.VicContinue(e.projectId,e.focus?.episode||1),children:"在对话中继续"})]})'),
      ('attribution-DRj9XdQa.js','...window.VicScope','{dialog:window.VicDialogEnvelope(t)}','{...window.VicScope,dialog:window.VicDialogEnvelope(t)}'),
      ('attribution-DRj9XdQa.js','window.VicScope||{}),before','{agentId:e,before:t,limit:30}','{agentId:e,...(window.VicScope||{}),before:t,limit:30}'),
      ('attribution-DRj9XdQa.js','JSON.stringify(window.VicScope','/agent/drama/status`,{method:`POST`,body:`{}`','/agent/drama/status`,{method:`POST`,body:JSON.stringify(window.VicScope||{})')
    ]:
        file=assets/name
        if marker not in file.read_text(): file.write_text(swap(file.read_text(),old,new))

if __name__=='__main__':
    path=Path(sys.argv[1])
    b=path/'offline'/'offline-backend.js' if (path/'offline').is_dir() else path/'offline-backend.js'
    u=path/'renderer'/'assets'/'offline-drama-ui.js' if (path/'renderer').is_dir() else path/'offline-drama-ui.js'
    b1=backend(b.read_text()); u1=ui(u.read_text())
    b.write_text(b1);u.write_text(u1)
    if (path/'renderer').is_dir(): workspace(path)
