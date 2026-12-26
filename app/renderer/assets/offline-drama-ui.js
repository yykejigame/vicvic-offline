(function () {
  'use strict';

  const FALLBACK_STEPS = [
    { key: 'story', label: '故事', hint: '确认故事大纲、题材、简介与主线冲突。' },
    { key: 'script', label: '剧本', hint: '写出本集的对白、动作和情节转折。' },
    { key: 'style', label: '画风', hint: '确认整体画风、色彩与画面质感。' },
    { key: 'characters', label: '角色', hint: '确认主要角色的姓名、小传、外貌与服装。' },
    { key: 'scenes', label: '场景', hint: '确认主要场景设定、氛围与关键视觉。' },
    { key: 'shots', label: '分镜', hint: '确认镜头拆分、景别、运镜、提示词与时长。' },
    { key: 'video', label: '视频', hint: '生成角色定妆照、关键帧与视频镜头。' },
    { key: 'cut', label: '成片', hint: '检查并生成成片剪辑。' },
    { key: 'cover', label: '封面', hint: '生成短剧封面并完成项目。' },
  ];

  const STEP_VIEW_COMMANDS = {
    story: '查看故事大纲',
    script: '查看分集剧本',
    style: '查看画风设定',
    characters: '查看角色图',
    scenes: '查看场景设定',
    shots: '查看分镜和关键帧',
    video: '查看视频',
    cut: '查看成片',
    cover: '查看封面',
  };

  const STEP_PROGRESS_LABELS = {
    story: '故事',
    script: '剧本',
    style: '画风',
    characters: '角色',
    scenes: '场景',
    shots: '关键帧',
    video: '视频',
    cut: '成片',
    cover: '封面',
  };

  const MEDIA_PROGRESS_ORDER = ['characters', 'scenes', 'shots', 'video', 'cut', 'cover'];
  const ALL_STEP_ORDER = ['story', 'script', 'style', 'characters', 'scenes', 'shots', 'video', 'cut', 'cover'];

  const POLL_MS_GENERATING = 2000;
  const POLL_MS_IDLE = 5000;
  const POLL_MS_HIDDEN = 30000;
  const DOM_CHECK_MS = 500;
  const CLICK_DEBOUNCE_MS = 700;

  // ---------------- pure logic helpers ----------------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const STEP_KEY_ALIASES = {
    keyframes: 'shots',
    keyframe: 'shots',
    image: 'shots',
    character: 'characters',
    clip: 'video',
  };

  function normKey(k) {
    const raw = typeof k === 'string' ? k.trim().toLowerCase() : '';
    return STEP_KEY_ALIASES[raw] || raw;
  }

  function toCount(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function getStepCommand(stepKey) {
    const k = normKey(stepKey);
    return STEP_VIEW_COMMANDS[k] || '';
  }

  function normalizeAssetEntry(assetSummary, stepKey) {
    const k = normKey(stepKey);
    if (!k || !assetSummary || typeof assetSummary !== 'object' || Array.isArray(assetSummary)) {
      return { ready: 0, total: 0, failed: 0, hasData: false };
    }
    const raw = assetSummary[k];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ready: 0, total: 0, failed: 0, hasData: false };
    }
    return {
      ready: toCount(raw.ready),
      total: toCount(raw.total),
      failed: toCount(raw.failed),
      hasData: true,
    };
  }

  function getStepErrors(recentErrors, stepKey) {
    const k = normKey(stepKey);
    if (!k || !Array.isArray(recentErrors)) return [];
    const out = [];
    for (let i = 0; i < recentErrors.length; i++) {
      const item = recentErrors[i];
      if (!item || typeof item !== 'object') continue;
      if (normKey(item.stage) !== k) continue;
      out.push({
        stage: k,
        assetId: item.assetId != null ? String(item.assetId).trim() : '',
        message: item.message != null ? String(item.message).replace(/\s+/g, ' ').trim() : '',
        at: item.at != null ? String(item.at).trim() : '',
      });
    }
    return out;
  }

  function formatErrorSummary(errors, maxItems) {
    if (!Array.isArray(errors) || !errors.length) return '';
    const limit = Number.isFinite(Number(maxItems)) && Number(maxItems) > 0 ? Math.floor(Number(maxItems)) : 3;
    const parts = [];
    for (let i = 0; i < errors.length && parts.length < limit; i++) {
      const e = errors[i];
      if (!e || typeof e !== 'object') continue;
      const assetId = e.assetId != null ? String(e.assetId).trim() : '';
      let msg = e.message != null ? String(e.message).replace(/\s+/g, ' ').trim() : '';
      if (msg.length > 72) msg = msg.slice(0, 71) + '…';
      if (assetId && msg) parts.push(assetId + ': ' + msg);
      else if (msg) parts.push(msg);
      else if (assetId) parts.push(assetId + ': 生成失败');
    }
    if (!parts.length) return '';
    let summary = parts.join('；');
    if (errors.length > limit) {
      summary += '…（共 ' + errors.length + ' 项错误）';
    }
    return summary;
  }

  function buildStepBadge(stepKey, state) {
    const k = normKey(stepKey);
    if (!k) return null;
    const s = state && typeof state === 'object' ? state : {};
    const batch = k==='characters' && s.assetSummary?.roleStudio?.plan;
    if (batch) return {
      text: (batch.success+batch.reuse)+'/'+batch.total+(batch.state==='preview'?' 预览':batch.failed?' 失败':batch.cancelled?' 取消':''),
      kind: batch.failed?'error':batch.state==='running'?'generating':batch.success+batch.reuse===batch.total && batch.total?'ready':'pending',
      pulsing:batch.state==='running',
      title:'成功 '+batch.success+' · 复用 '+batch.reuse+' · 等待 '+batch.waiting+' · 进行中 '+batch.running+' · 失败 '+batch.failed+' · 取消 '+batch.cancelled,
    };
    const entry = normalizeAssetEntry(s.assetSummary, k);
    const stepErrors = getStepErrors(s.recentErrors, k);
    const isGenerating = !!(s.generating && normKey(s.generatingStep) === k);
    const errorSummary = formatErrorSummary(stepErrors);

    if (entry.failed > 0) {
      const text = entry.total > 0
        ? (entry.ready + '/' + entry.total + ' 失败')
        : (entry.failed + ' 失败');
      return {
        kind: 'error',
        text: text,
        pulsing: isGenerating,
        title: errorSummary ? ('失败原因：' + errorSummary) : ('该步失败 ' + entry.failed + ' 项'),
      };
    }

    if (isGenerating) {
      const text = entry.total > 0 ? (entry.ready + '/' + entry.total) : '生成中';
      return {
        kind: 'generating',
        text: text,
        pulsing: true,
        title: entry.total > 0 ? ('正在生成：' + entry.ready + '/' + entry.total) : '正在生成中…',
      };
    }

    if (entry.total > 0 && entry.ready >= entry.total) {
      return {
        kind: 'ready',
        text: '✓ ' + entry.ready + '/' + entry.total,
        pulsing: false,
        title: '已就绪 ' + entry.ready + '/' + entry.total,
      };
    }

    if (entry.total > 0 && entry.ready > 0 && entry.ready < entry.total) {
      return {
        kind: 'partial',
        text: entry.ready + '/' + entry.total,
        pulsing: false,
        title: '部分完成 ' + entry.ready + '/' + entry.total,
      };
    }

    if (stepErrors.length > 0) {
      return {
        kind: 'error',
        text: stepErrors.length + ' 失败',
        pulsing: false,
        title: errorSummary ? ('失败原因：' + errorSummary) : ('该步有 ' + stepErrors.length + ' 项异常'),
      };
    }

    return null;
  }

  function isStepClickable(stepKey, index1Based, active, state) {
    const k = normKey(stepKey);
    if (!k || !getStepCommand(k)) return false;
    const s = state && typeof state === 'object' ? state : null;
    if (!s) return false;

    const isDone = s.stage === 'done';
    const hasSession = !!(s.stage || toCount(s.step) > 0);
    const entry = normalizeAssetEntry(s.assetSummary, k);
    const stepErrors = getStepErrors(s.recentErrors, k);
    const isGenerating = !!(s.generating && normKey(s.generatingStep) === k);

    if (isDone) return true;
    if (hasSession && index1Based <= active) return true;
    if (entry.ready > 0) return true;
    if (entry.failed > 0 || stepErrors.length > 0) return true;
    if (isGenerating) return true;
    return false;
  }

  function buildStepTitle(step, clickable, badge, stepErrors) {
    const errText = formatErrorSummary(stepErrors);
    const hasError = !!(errText || (badge && badge.kind === 'error'));
    if (hasError) {
      const detail = errText || (badge && badge.title) || '存在生成失败项';
      return clickable ? (detail + '｜点击在对话中查看该步结果') : detail;
    }
    if (clickable) {
      return '点击在对话中查看该步结果';
    }
    if (step && step.hint) {
      return (step.label ? step.label + '：' : '') + step.hint;
    }
    return '';
  }

  function buildHintInfo(state, steps, active) {
    const safeSteps = (Array.isArray(steps) && steps.length === 9) ? steps : FALLBACK_STEPS;
    const safeActive = Math.max(1, Math.min(9, Number(active) || 1));
    const activeStep = safeSteps[safeActive - 1] || FALLBACK_STEPS[safeActive - 1];
    const activeKey = normKey(activeStep && activeStep.key);
    const activeLabel = (activeStep && activeStep.label) || '';
    const s = state && typeof state === 'object' ? state : null;
    const isDone = !!(s && s.stage === 'done');
    const generating = !!(s && s.generating);
    const generatingStep = normKey(s && s.generatingStep);
    const assetSummary = s && s.assetSummary && typeof s.assetSummary === 'object' ? s.assetSummary : null;
    const recentErrors = s && Array.isArray(s.recentErrors) ? s.recentErrors : [];

    function labelForKey(k) {
      const found = safeSteps.find(function (item) { return normKey(item && item.key) === k; });
      return (found && found.label) || STEP_PROGRESS_LABELS[k] || k;
    }

    const batch = assetSummary?.roleStudio?.plan;
    if (batch && (batch.state === 'preview' || batch.failed || batch.waiting || batch.running || batch.cancelled)) {
      return {text:batch.state==='preview'?'造型预览 · '+batch.total+' 项，尚未执行':'角色计划 · 已完成 '+(batch.success+batch.reuse)+' / '+batch.total+(batch.failed?' · '+batch.failed+' 项失败':''),kind:batch.failed?'error':batch.running?'generating':'normal'};
    }
    if (generating) {
      const progressParts = [];
      if (assetSummary) {
        const keysToScan = MEDIA_PROGRESS_ORDER.slice();
        if (generatingStep && keysToScan.indexOf(generatingStep) === -1 && ALL_STEP_ORDER.indexOf(generatingStep) !== -1) {
          keysToScan.unshift(generatingStep);
        }
        for (let i = 0; i < keysToScan.length; i++) {
          const k = keysToScan[i];
          const entry = normalizeAssetEntry(assetSummary, k);
          if (entry.total <= 0) continue;
          const isRelevant = entry.ready > 0 || entry.failed > 0 || k === generatingStep || (!generatingStep && k === activeKey);
          if (!isRelevant) continue;
          const lbl = STEP_PROGRESS_LABELS[k] || labelForKey(k);
          progressParts.push(lbl + ' ' + entry.ready + '/' + entry.total);
        }
      }

      const targetKey = generatingStep || activeKey;
      const targetEntry = normalizeAssetEntry(assetSummary, targetKey);
      const targetErrors = getStepErrors(recentErrors, targetKey);
      const targetErrTitle = formatErrorSummary(targetErrors);

      if (progressParts.length > 0) {
        let text = '生成中（' + progressParts.join(' · ') + '）';
        if (targetEntry.failed > 0) {
          text += ' · 失败 ' + targetEntry.failed + ' 项';
        }
        return { text: text, kind: 'generating', title: targetErrTitle };
      }

      if (generatingStep && STEP_PROGRESS_LABELS[generatingStep]) {
        return {
          text: '正在生成「' + STEP_PROGRESS_LABELS[generatingStep] + '」… 稍等片刻或点击步骤查看进度。',
          kind: 'generating',
          title: targetErrTitle,
        };
      }

      return {
        text: '视频生成中… 稍等片刻回复「继续」查看进度。',
        kind: 'generating',
        title: targetErrTitle,
      };
    }

    // Check failure alert on current step first
    const activeEntry = normalizeAssetEntry(assetSummary, activeKey);
    const activeErrors = getStepErrors(recentErrors, activeKey);
    const activeFailed = activeEntry.failed > 0 ? activeEntry.failed : activeErrors.length;
    if (activeFailed > 0) {
      return {
        text: activeLabel + '生成失败 ' + activeFailed + ' 项，点击「' + activeLabel + '」查看详情与重试选项',
        kind: 'error',
        title: formatErrorSummary(activeErrors),
      };
    }

    // If not done and another step has recentErrors / failed count, surface concise warning
    if (!isDone && recentErrors.length > 0) {
      for (let i = ALL_STEP_ORDER.length - 1; i >= 0; i--) {
        const k = ALL_STEP_ORDER[i];
        const entry = normalizeAssetEntry(assetSummary, k);
        const errs = getStepErrors(recentErrors, k);
        const cnt = entry.failed > 0 ? entry.failed : errs.length;
        if (cnt > 0) {
          const lbl = labelForKey(k);
          return {
            text: lbl + '生成失败 ' + cnt + ' 项，点击「' + lbl + '」查看详情与重试选项',
            kind: 'error',
            title: formatErrorSummary(errs),
          };
        }
      }
    }

    if (isDone) {
      return {
        text: '全部 9 步已完成，项目已生成，可点击任意步骤查看结果或到「资源库 → 短剧」查看。',
        kind: 'done',
        title: '',
      };
    }

    if (!s || !s.stage) {
      return {
        text: '发送小说/梗概，从第 1 步「故事」开始逐步确认。',
        kind: 'normal',
        title: '',
      };
    }

    return {
      text: (activeStep && activeStep.hint) || '',
      kind: 'normal',
      title: '',
    };
  }

  function buildStateFingerprint(s) {
    if (!s || typeof s !== 'object') return '';
    return JSON.stringify({
      pid: s.projectId,title:s.title,episode:s.episode,
      p: s.prefs,
      o: s.options,
      s: s.stage,
      n: s.step,
      t: s.total,
      g: !!s.generating,
      gs: s.generatingStep || '',
      st: s.steps,
      m: s.mode,
      as: s.assetSummary || null,
      re: s.recentErrors || null,
    });
  }

  function getPollIntervalMs(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (o.hidden) return POLL_MS_HIDDEN;
    return o.generating ? POLL_MS_GENERATING : POLL_MS_IDLE;
  }

  const helpers = {
    FALLBACK_STEPS: FALLBACK_STEPS,
    STEP_VIEW_COMMANDS: STEP_VIEW_COMMANDS,
    STEP_PROGRESS_LABELS: STEP_PROGRESS_LABELS,
    POLL_MS_GENERATING: POLL_MS_GENERATING,
    POLL_MS_IDLE: POLL_MS_IDLE,
    POLL_MS_HIDDEN: POLL_MS_HIDDEN,
    esc: esc,
    getStepCommand: getStepCommand,
    normalizeAssetEntry: normalizeAssetEntry,
    getStepErrors: getStepErrors,
    formatErrorSummary: formatErrorSummary,
    buildStepBadge: buildStepBadge,
    isStepClickable: isStepClickable,
    buildStepTitle: buildStepTitle,
    buildHintInfo: buildHintInfo,
    buildStateFingerprint: buildStateFingerprint,
    getPollIntervalMs: getPollIntervalMs,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = helpers;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  if (window.__vvDramaUiInstalled) return;
  window.__vvDramaUiInstalled = true;
  window.__vvDramaUiHelpers = helpers;

  const API = function () {
    return (window.__vicvicApiBase || 'http://127.0.0.1:38217');
  };

  let uiState = null;
  let lastStateJson = '';
  let lastFetchAt = 0;
  let inFlight = false;
  let wasDramaActive = false;
  let lastSendClickAt = 0, lastCommand = '';
  let menuEl = null;
  let menuRole = null;

  // ---------------- styles ----------------
  const style = document.createElement('style');
  style.id = 'vv-drama-ui-style';
  style.textContent = `
    @keyframes vv-drama-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(0.72); }
    }
    @keyframes vv-drama-ring {
      0%, 100% { box-shadow: 0 0 0 2px #7c3aed, 0 0 0 4px rgba(124,58,237,0.16); }
      50% { box-shadow: 0 0 0 2px #7c3aed, 0 0 0 7px rgba(124,58,237,0.06); }
    }
    #vv-drama-steps {
      flex-shrink: 0;
      padding: 12px 20px 10px;
      border-bottom: 1px solid rgba(124,58,237,0.12);
      background: rgba(255,255,255,0.82);
      backdrop-filter: blur(14px);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif;
      color: #1f2937;
    }
    #vv-drama-steps .vv-step-top {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 12px; margin-bottom: 10px; color: #4b5563;
    }
    #vv-drama-steps .vv-step-top .vv-ep { font-weight: 600; color: #111827; }
    #vv-drama-steps .vv-step-top .vv-cur {
      display: inline-flex; align-items: center; gap: 6px;
      color: #7c3aed; font-weight: 700;
    }
    #vv-drama-steps .vv-step-track {
      display: flex; align-items: flex-start; justify-content: space-between;
      position: relative; max-width: 760px; margin: 0 auto;
    }
    #vv-drama-steps .vv-step-track::before {
      content: ""; position: absolute; left: 16px; right: 16px; top: 13px;
      height: 2px; background: #e5e7eb; z-index: 0;
    }
    #vv-drama-steps .vv-step {
      position: relative; z-index: 1; display: flex; flex-direction: column;
      align-items: center; gap: 4px; flex: 1; min-width: 0;
      padding: 0 2px 4px; margin: 0; border: none; background: transparent;
      font: inherit; color: inherit; border-radius: 8px;
      transition: background-color 0.14s ease, transform 0.12s ease;
    }
    #vv-drama-steps .vv-step.clickable {
      cursor: pointer;
    }
    #vv-drama-steps .vv-step.clickable:hover {
      background: rgba(124,58,237,0.07);
    }
    #vv-drama-steps .vv-step.clickable:hover .vv-dot {
      transform: scale(1.08);
    }
    #vv-drama-steps .vv-step.clickable:hover .vv-label {
      color: #7c3aed;
    }
    #vv-drama-steps .vv-step.clickable:active {
      transform: scale(0.96);
    }
    #vv-drama-steps .vv-step.clickable:focus-visible {
      outline: 2px solid rgba(124,58,237,0.45);
      outline-offset: 2px;
    }
    #vv-drama-steps .vv-step.just-clicked .vv-dot {
      transform: scale(1.12);
    }
    #vv-drama-steps .vv-dot {
      width: 26px; height: 26px; border-radius: 999px; display: flex;
      align-items: center; justify-content: center; font-size: 12px;
      font-weight: 700; background: #f3f4f6; color: #9ca3af;
      border: 2px solid #fff; box-shadow: 0 0 0 1px #e5e7eb;
      transition: transform 0.14s ease, box-shadow 0.14s ease, background-color 0.14s ease;
    }
    #vv-drama-steps .vv-step.done .vv-dot { background: #7c3aed; color: #fff; box-shadow: 0 0 0 1px #7c3aed; }
    #vv-drama-steps .vv-step.active .vv-dot {
      background: #fff; color: #7c3aed; box-shadow: 0 0 0 2px #7c3aed, 0 0 0 5px rgba(124,58,237,0.12);
    }
    #vv-drama-steps .vv-step.is-generating .vv-dot {
      animation: vv-drama-ring 1.5s ease-in-out infinite;
    }
    #vv-drama-steps .vv-step.has-error .vv-dot {
      background: #fef2f2; color: #dc2626;
      box-shadow: 0 0 0 2px #ef4444, 0 0 0 4px rgba(239,68,68,0.14);
    }
    #vv-drama-steps .vv-label { font-size: 12px; color: #6b7280; white-space: nowrap; }
    #vv-drama-steps .vv-step.active .vv-label { color: #7c3aed; font-weight: 700; }
    #vv-drama-steps .vv-step.done .vv-label { color: #4c1d95; }
    #vv-drama-steps .vv-step.has-error .vv-label { color: #dc2626; font-weight: 600; }
    #vv-drama-steps .vv-badge {
      display: inline-flex; align-items: center; justify-content: center; gap: 3px;
      font-size: 10px; line-height: 1.25; font-weight: 600;
      padding: 1px 6px; border-radius: 999px; white-space: nowrap;
      max-width: 100%; overflow: hidden; text-overflow: ellipsis;
      border: 1px solid transparent;
    }
    #vv-drama-steps .vv-badge.ready {
      background: rgba(16,185,129,0.12); color: #059669; border-color: rgba(16,185,129,0.26);
    }
    #vv-drama-steps .vv-badge.error {
      background: rgba(239,68,68,0.12); color: #dc2626; border-color: rgba(239,68,68,0.34);
    }
    #vv-drama-steps .vv-badge.generating {
      background: rgba(124,58,237,0.12); color: #6d28d9; border-color: rgba(124,58,237,0.28);
    }
    #vv-drama-steps .vv-badge.partial {
      background: rgba(245,158,11,0.12); color: #b45309; border-color: rgba(245,158,11,0.28);
    }
    #vv-drama-steps .vv-pulse-dot {
      display: inline-block; width: 6px; height: 6px; border-radius: 999px;
      background: currentColor; flex-shrink: 0;
      animation: vv-drama-pulse 1.25s ease-in-out infinite;
    }
    #vv-drama-steps .vv-step-hint {
      margin: 8px auto 0; max-width: 760px; text-align: center;
      font-size: 12px; color: #6b7280; min-height: 18px;
      display: flex; align-items: center; justify-content: center; gap: 6px;
      line-height: 1.45;
    }
    #vv-drama-steps .vv-step-hint.is-generating {
      color: #6d28d9; font-weight: 500;
    }
    #vv-drama-steps .vv-step-hint.is-error {
      color: #dc2626; font-weight: 600;
      background: rgba(239,68,68,0.08);
      border: 1px solid rgba(239,68,68,0.22);
      border-radius: 8px; padding: 4px 10px;
    }
    #vv-drama-models {
      display: none; flex-wrap: wrap; justify-content: flex-end; align-items: center;
      gap: 8px 16px; padding: 0 2px 8px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    }
    #vv-drama-models .vv-model-btn {
      display: inline-flex; align-items: center; gap: 4px; border: none;
      background: transparent; color: #6b7280; font-size: 12px; cursor: pointer;
      padding: 3px 4px; border-radius: 6px; max-width: 280px;
    }
    #vv-drama-models .vv-model-btn:hover { color: #7c3aed; background: rgba(124,58,237,0.07); }
    #vv-drama-models .vv-model-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #vv-drama-menu {
      position: fixed; z-index: 9999; min-width: 220px; max-width: 320px;
      background: #fff; color: #1f2937; border: 1px solid #e5e7eb;
      border-radius: 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.16);
      padding: 6px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      max-height: 320px; overflow-y: auto;
    }
    #vv-drama-menu .vv-menu-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      width: 100%; border: none; background: transparent; color: #374151;
      font-size: 13px; padding: 8px 10px; border-radius: 8px; cursor: pointer;
      text-align: left;
    }
    #vv-drama-menu .vv-menu-item:hover { background: #f5f3ff; color: #7c3aed; }
    #vv-drama-menu .vv-menu-item.selected { color: #7c3aed; font-weight: 600; background: #f5f3ff; }
    #vv-drama-menu .vv-menu-title { font-size: 11px; color: #9ca3af; padding: 4px 10px 6px; }
    @media (prefers-color-scheme: dark) {
      #vv-drama-steps { background: rgba(20,17,31,0.86); color: #e5e7eb; border-bottom-color: rgba(167,139,250,0.2); }
      #vv-drama-steps .vv-step-top { color: #a5a1b5; }
      #vv-drama-steps .vv-step-top .vv-ep { color: #f3f4f6; }
      #vv-drama-steps .vv-step-top .vv-cur { color: #c4b5fd; }
      #vv-drama-steps .vv-step-track::before { background: #342c50; }
      #vv-drama-steps .vv-step.clickable:hover { background: rgba(167,139,250,0.13); }
      #vv-drama-steps .vv-step.clickable:hover .vv-label { color: #c4b5fd; }
      #vv-drama-steps .vv-dot { background: #2a2340; color: #8b84a3; border-color: #1d1930; box-shadow: 0 0 0 1px #342c50; }
      #vv-drama-steps .vv-step.active .vv-dot { background: #1d1930; color: #a78bfa; }
      #vv-drama-steps .vv-step.done .vv-dot { background: #7c3aed; color: #fff; }
      #vv-drama-steps .vv-step.done .vv-label { color: #c4b5fd; }
      #vv-drama-steps .vv-step.has-error .vv-dot {
        background: #3b151a; color: #fca5a5;
        box-shadow: 0 0 0 2px #f87171, 0 0 0 4px rgba(248,113,113,0.18);
      }
      #vv-drama-steps .vv-step.has-error .vv-label { color: #fca5a5; }
      #vv-drama-steps .vv-badge.ready {
        background: rgba(16,185,129,0.18); color: #34d399; border-color: rgba(52,211,153,0.32);
      }
      #vv-drama-steps .vv-badge.error {
        background: rgba(239,68,68,0.22); color: #fca5a5; border-color: rgba(248,113,113,0.38);
      }
      #vv-drama-steps .vv-badge.generating {
        background: rgba(139,92,246,0.22); color: #c4b5fd; border-color: rgba(167,139,250,0.35);
      }
      #vv-drama-steps .vv-badge.partial {
        background: rgba(245,158,11,0.2); color: #fcd34d; border-color: rgba(251,191,36,0.34);
      }
      #vv-drama-steps .vv-step-hint { color: #a5a1b5; }
      #vv-drama-steps .vv-step-hint.is-generating { color: #c4b5fd; }
      #vv-drama-steps .vv-step-hint.is-error {
        color: #fca5a5; background: rgba(239,68,68,0.16); border-color: rgba(248,113,113,0.34);
      }
      #vv-drama-models .vv-model-btn { color: #a5a1b5; }
      #vv-drama-menu { background: #1d1930; color: #f3f4f6; border-color: #342c50; }
      #vv-drama-menu .vv-menu-item { color: #d1d5db; }
      #vv-drama-menu .vv-menu-item:hover, #vv-drama-menu .vv-menu-item.selected { background: #2a2245; color: #c4b5fd; }
    }
  `;
  document.head.appendChild(style);

  // ---------------- elements ----------------
  const bar = document.createElement('div');
  bar.id = 'vv-drama-steps';
  bar.style.display = 'none';

  const modelRow = document.createElement('div');
  modelRow.id = 'vv-drama-models';

  function closeMenu() {
    if (menuEl) menuEl.remove();
    menuEl = null;
    menuRole = null;
  }

  function isDramaActive() {
    const hash = location.hash || '';
    return /\/chat\/agent-drama(?:$|[?#/])/.test(hash);
  }

  function findContext() {
    const ta = document.querySelector('footer[data-testid="chat-composer"] textarea[data-testid="chat-input"]')
      || document.querySelector('textarea[data-testid="chat-input"]')
      || document.querySelector('footer textarea')
      || document.querySelector('textarea');
    if (!ta) return null;
    const footer = ta.closest('footer');
    if (!footer) return null;
    const col = footer.parentElement;
    if (!col) return null;
    return { ta: ta, footer: footer, col: col, taWrap: ta.parentElement };
  }

  // ---------------- chat command dispatch ----------------
  function findChatInput() {
    const selectors = [
      'footer[data-testid="chat-composer"] textarea[data-testid="chat-input"]',
      'textarea[data-testid="chat-input"]',
      'footer textarea',
      'textarea',
      'footer input[type="text"]',
      'footer input:not([type])',
    ];
    for (let i = 0; i < selectors.length; i++) {
      const el = document.querySelector(selectors[i]);
      if (el && !el.disabled) return el;
    }
    return null;
  }

  function findSendButton(inputEl) {
    if (!inputEl) return { sendBtn: null, isStreaming: false };
    const composer = inputEl.closest('footer') || inputEl.parentElement || document;
    const stopBtn = composer.querySelector('button[data-testid="chat-stop-button"]');
    if (stopBtn) return { sendBtn: null, isStreaming: true };

    const explicit = composer.querySelector('button[data-testid="chat-send-button"]');
    if (explicit) return { sendBtn: explicit, isStreaming: false };

    const fallbacks = [
      'button[type="submit"]',
      'button[aria-label*="发送"]',
      'button[title*="发送"]',
      'button[aria-label*="send" i]',
      'button[title*="send" i]',
    ];
    for (let i = 0; i < fallbacks.length; i++) {
      const btn = composer.querySelector(fallbacks[i]);
      if (btn && !btn.closest('#vv-drama-models') && !btn.closest('#vv-drama-steps')) {
        return { sendBtn: btn, isStreaming: false };
      }
    }

    if (inputEl.parentElement) {
      const sibBtns = inputEl.parentElement.querySelectorAll('button');
      for (let i = sibBtns.length - 1; i >= 0; i--) {
        const btn = sibBtns[i];
        if (btn.getAttribute('data-testid') === 'chat-stop-button') {
          return { sendBtn: null, isStreaming: true };
        }
        if (!btn.closest('#vv-drama-models')) {
          return { sendBtn: btn, isStreaming: false };
        }
      }
    }

    return { sendBtn: null, isStreaming: false };
  }

  function setNativeInputValue(el, value) {
    const isTextarea = el.tagName === 'TEXTAREA';
    const proto = isTextarea
      ? (window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype)
      : (window.HTMLInputElement && window.HTMLInputElement.prototype);
    const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && typeof desc.set === 'function') {
      desc.set.call(el, value);
    } else {
      el.value = value;
    }
    // Reset React's internal value tracker so controlled onChange always fires
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      el._valueTracker.setValue(value === '' ? ' ' : '');
    }
    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    } catch (e) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function dispatchEnterSubmit(el) {
    try {
      const ev = new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(ev);
    } catch (e) {}
  }

  function sendChatCommand(commandText,actionToken) {
    const cmd = String(commandText || '').trim();
    if (!cmd) return false;

    const now = Date.now();
    if (now - lastSendClickAt < CLICK_DEBOUNCE_MS && (actionToken||cmd) === lastCommand) return false;
    lastCommand = actionToken||cmd;
    lastSendClickAt = now;

    const inputEl = findChatInput();
    if (!inputEl) return false;

    try {
      inputEl.focus();
      setNativeInputValue(inputEl, cmd);
      if (typeof inputEl.setSelectionRange === 'function') {
        inputEl.setSelectionRange(cmd.length, cmd.length);
      }
    } catch (e) {
      return false;
    }

    // Wait for React to flush controlled value state before clicking send
    const attemptSubmit = function (attempt) {
      const info = findSendButton(inputEl);
      if (info.isStreaming) {
        // AI is streaming; keep text filled and focused without interrupting stream
        return;
      }
      if (info.sendBtn) {
        if (!info.sendBtn.disabled) {
          info.sendBtn.click();
          setTimeout(function () {
            if (!document.hidden && isDramaActive()) refresh(true).catch(function () {});
          }, 1200);
          return;
        }
        if (attempt < 3) {
          setTimeout(function () { attemptSubmit(attempt + 1); }, 50);
        }
        return;
      }
      // Fallback when no send button exists in DOM: try Enter keydown while keeping focus
      dispatchEnterSubmit(inputEl);
      inputEl.focus();
    };

    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        setTimeout(function () { attemptSubmit(0); }, 25);
      });
    } else {
      setTimeout(function () { attemptSubmit(0); }, 40);
    }

    return true;
  }

  let pendingAction;
  window.VicDialogEnvelope = function(text) {
    const action = pendingAction;
    pendingAction = null;
    if (action && action.text === text && Date.now() < action.until) return action.value;
    return {v:1,type:'input'};
  };
  window.VicDialogSend = function(cmd, value) {
    const input=findChatInput();
    if (!input || input.value.trim() || findSendButton(input).isStreaming) return false;
    if (!sendChatCommand(cmd,value?.token)) return false;
    pendingAction = {text:cmd,until:Date.now()+1000,value};
    return true;
  };
  // Delegated click handler on the 9-step bar
  bar.addEventListener('click', function (ev) {
    const target = ev.target;
    const stepEl = target && typeof target.closest === 'function'
      ? target.closest('.vv-step.clickable[data-step-key]')
      : null;
    if (!stepEl) return;
    ev.stopPropagation();
    const stepKey = stepEl.getAttribute('data-step-key');
    const cmd = getStepCommand(stepKey);
    if (!cmd) return;
    const sent = window.VicDialogSend(cmd,{v:1,type:'view',step:stepKey,projectId:uiState?.projectId});
    if (sent) {
      stepEl.classList.add('just-clicked');
      setTimeout(function () {
        stepEl.classList.remove('just-clicked');
      }, 280);
    }
  });

  // ---------------- rendering ----------------
  function renderSteps() {
    const steps = (uiState && Array.isArray(uiState.steps) && uiState.steps.length === 9) ? uiState.steps : FALLBACK_STEPS;
    const total = 9;
    const activeRaw = uiState ? Number(uiState.step) || 1 : 1;
    const active = Math.max(1, Math.min(total, activeRaw));
    const isDone = !!(uiState && uiState.stage === 'done');
    const generating = !!(uiState && uiState.generating);
    const generatingStep = normKey(uiState && uiState.generatingStep);
    const hintInfo = buildHintInfo(uiState, steps, active);

    const curText = uiState?.stage==="review"?"进度待核对":generating
      ? '<span class="vv-pulse-dot"></span><span>生成中 · 第 ' + active + ' / ' + total + ' 步</span>'
      : '第 ' + active + ' / ' + total + ' 步';

    const hintCls = 'vv-step-hint'
      + (hintInfo.kind === 'error' ? ' is-error' : hintInfo.kind === 'generating' ? ' is-generating' : '');
    const hintTitleAttr = hintInfo.title ? ' title="' + esc(hintInfo.title) + '"' : '';
    const hintPrefix = hintInfo.kind === 'generating'
      ? '<span class="vv-pulse-dot"></span>'
      : hintInfo.kind === 'error'
        ? '<span aria-hidden="true">⚠</span>'
        : '';

    const html =
      '<div class="vv-step-top"><span class="vv-ep">'+esc(uiState?.title||'短剧')+' · '+esc(steps.find(x=>x.key===uiState?.stage)?.label||'待核对')+' · 第 '+Number(uiState?.episode||1)+' 集</span><span class="vv-cur">' + curText + '</span></div>' +
      '<div class="vv-step-track">' +
      steps.map(function (s, i) {
        const n = i + 1;
        const stepKey = normKey(s && s.key);
        const badge = buildStepBadge(stepKey, uiState);
        const stepErrors = getStepErrors(uiState && uiState.recentErrors, stepKey);
        const clickable = isStepClickable(stepKey, n, active, uiState);
        const isStepGen = !!(generating && generatingStep === stepKey);
        const hasError = !!(badge && badge.kind === 'error');

        const clsList = ['vv-step'];
        if (isDone || n < active) clsList.push('done');
        else if (n === active) clsList.push('active');
        if (clickable) clsList.push('clickable');
        if (hasError) clsList.push('has-error');
        if (isStepGen) clsList.push('is-generating');

        const dot = hasError ? '!' : (isDone || n < active) ? '✓' : String(n);
        const title = buildStepTitle(s, clickable, badge, stepErrors);
        const titleAttr = title ? ' title="' + esc(title) + '"' : '';

        const badgeHtml = badge
          ? '<div class="vv-badge ' + esc(badge.kind) + '"' + (badge.title ? ' title="' + esc(badge.title) + '"' : '') + '>' +
              (badge.pulsing ? '<span class="vv-pulse-dot"></span>' : '') +
              '<span>' + esc(badge.text) + '</span>' +
            '</div>'
          : '';

        const tag = clickable ? 'button' : 'div';
        const typeAttr = clickable ? ' type="button"' : '';
        return '<' + tag + typeAttr + ' class="' + clsList.join(' ') + '" data-step-key="' + esc(stepKey) + '"' + titleAttr + '>' +
          '<div class="vv-dot">' + dot + '</div>' +
          '<div class="vv-label">' + esc(s.label) + '</div>' +
          badgeHtml +
          '</' + tag + '>';
      }).join('') +
      '</div>' +
      '<div class="' + hintCls + '"' + hintTitleAttr + '>' + hintPrefix + '<span>' + esc(hintInfo.text) + '</span></div>';

    bar.innerHTML = html;
    window.VicShelf?.(bar,uiState);
    if (window.VicRoles) window.VicRoles.mount(bar, uiState, () => refresh(true));
  }

  function optionLabel(role) {
    const opts = (uiState && uiState.options) || {};
    const prefs = (uiState && uiState.prefs) || {};
    const list = opts[role] || [];
    if (role === 'text') {
      const cur = list.find(function (x) { return String(x.id) === String(prefs.textModelId); }) || list[0];
      return cur ? cur.label : '未配置';
    }
    const key = role === 'image' ? prefs.imageModelKey : prefs.videoModelKey;
    const cur = list.find(function (x) { return String(x.key) === String(key); }) || list[0];
    return cur ? cur.label : '未配置';
  }

  function renderModelRow() {
    const labels = {
      text: '编排模型：' + optionLabel('text'),
      image: '图片模型：' + optionLabel('image'),
      video: '视频模型：' + optionLabel('video'),
    };
    const icons = { text: '🧠', image: '🖼', video: '🎬' };
    modelRow.innerHTML = ['text', 'image', 'video'].map(function (role) {
      return '<button type="button" class="vv-model-btn" data-role="' + role + '" title="' + esc(labels[role]) + '">' +
        '<span>' + icons[role] + ' ' + esc(labels[role]) + '</span><span style="font-size:10px">▾</span></button>';
    }).join('');
    Array.prototype.forEach.call(modelRow.querySelectorAll('.vv-model-btn'), function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openMenu(btn, btn.getAttribute('data-role'));
      });
    });
  }

  function openMenu(anchor, role) {
    if (menuEl && menuRole === role) { closeMenu(); return; }
    closeMenu();
    menuRole = role;
    const opts = ((uiState && uiState.options) || {})[role] || [];
    const prefs = (uiState && uiState.prefs) || {};
    const selected = role === 'text' ? String(prefs.textModelId) : String(role === 'image' ? prefs.imageModelKey : prefs.videoModelKey);
    const titles = { text: '选择对话/编排 AI 模型', image: '选择图片模型', video: '选择视频模型' };
    menuEl = document.createElement('div');
    menuEl.id = 'vv-drama-menu';
    menuEl.innerHTML = '<div class="vv-menu-title">' + esc(titles[role]) + '</div>' +
      opts.map(function (opt) {
        const val = role === 'text' ? String(opt.id) : String(opt.key);
        const isSel = val === selected;
        return '<button type="button" class="vv-menu-item' + (isSel ? ' selected' : '') + '" data-val="' + esc(val) + '">' +
          '<span>' + esc(opt.label) + '</span><span>' + (isSel ? '✓' : '') + '</span></button>';
      }).join('');
    document.body.appendChild(menuEl);
    const r = anchor.getBoundingClientRect();
    const mw = menuEl.offsetWidth || 240;
    const mh = menuEl.offsetHeight || 180;
    let left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.left));
    let top = r.top - mh - 8;
    if (top < 40) top = Math.min(window.innerHeight - mh - 8, r.bottom + 8);
    menuEl.style.left = left + 'px';
    menuEl.style.top = Math.max(8, top) + 'px';

    Array.prototype.forEach.call(menuEl.querySelectorAll('.vv-menu-item'), function (item) {
      item.addEventListener('click', function (ev) {
        ev.stopPropagation();
        selectModel(role, item.getAttribute('data-val'));
      });
    });
  }

  async function selectModel(role, val) {
    closeMenu();
    const prefs = Object.assign({}, (uiState && uiState.prefs) || {});
    if (role === 'text') prefs.textModelId = val;
    if (role === 'image') prefs.imageModelKey = val;
    if (role === 'video') prefs.videoModelKey = val;
    try {
      const res = await fetch(API() + '/drama/prefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({...prefs,...window.VicScope,projectId:uiState?.projectId,episode:uiState?.episode}),
      });
      const j = await res.json();
      if (j && j.type === 'success' && j.obj) {
        uiState = Object.assign({}, uiState || {}, j.obj);
        lastStateJson = buildStateFingerprint(uiState);
        renderModelRow();
      }
    } catch (e) {}
  }

  document.addEventListener('click', function () { closeMenu(); });
  window.addEventListener('resize', function () { closeMenu(); });

  // ---------------- adaptive polling & mount ----------------
  async function refresh(forceFetch) {
    if (!isDramaActive()) {
      wasDramaActive = false;
      if (bar.parentElement) bar.remove();
      if (modelRow.parentElement) modelRow.remove();
      closeMenu();
      return;
    }
    const ctx = findContext();
    if (!ctx) return;
    if (bar.parentElement !== ctx.col || ctx.col.firstElementChild !== bar) {
      if (bar.parentElement) bar.remove();
      ctx.col.insertBefore(bar, ctx.col.firstChild);
    }
    bar.style.display = 'block';
    if (!bar.firstChild) renderSteps();

    if (modelRow.parentElement !== ctx.footer || modelRow.nextElementSibling !== ctx.taWrap) {
      if (modelRow.parentElement) modelRow.remove();
      ctx.footer.insertBefore(modelRow, ctx.taWrap);
    }
    modelRow.style.display = 'flex';
    if (!modelRow.firstChild) renderModelRow();

    const enteredJustNow = !wasDramaActive;
    wasDramaActive = true;

    const now = Date.now();
    const pollInterval = getPollIntervalMs({
      generating: !!(uiState && uiState.generating),
      hidden: !!document.hidden,
    });

    if (inFlight) return;
    if (!forceFetch && !enteredJustNow && lastFetchAt > 0 && (now - lastFetchAt < pollInterval)) {
      return;
    }

    inFlight = true;
    lastFetchAt = now;
    try {
      const rev=window.VicScopeRevision?.();
      const res = await fetch(API() + '/drama/session/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(window.VicScope||{}),
      });
      const j = await res.json();
      if (j && j.type === 'success' && j.obj) {
        if(rev!==window.VicScopeRevision?.())return;
        const next = j.obj;
        window.VicScopeUpdate?.(next);
        const json = buildStateFingerprint(next);
        if (json !== lastStateJson) {
          lastStateJson = json;
          uiState = next;
          renderSteps();
          renderModelRow();
        }
      }
    } catch (e) {} finally {
      inFlight = false;
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && isDramaActive()) {
      refresh(true).catch(function () {});
    }
  });
  window.addEventListener('hashchange', function () {
    refresh(true).catch(function () {});
  });

  setInterval(function () {
    refresh(false).catch(function () {});
  }, DOM_CHECK_MS);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { refresh(true).catch(function () {}); });
  } else {
    refresh(true).catch(function () {});
  }
})();
