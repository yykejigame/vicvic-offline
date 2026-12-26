(function () {
  'use strict';
  if (window.__vvDramaUiInstalled) return;
  window.__vvDramaUiInstalled = true;

  const API = function () {
    return (window.__vicvicApiBase || 'http://127.0.0.1:38217');
  };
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

  let uiState = null;
  let lastStateJson = '';
  let lastFetchAt = 0;
  let menuEl = null;
  let menuRole = null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---------------- styles ----------------
  const style = document.createElement('style');
  style.id = 'vv-drama-ui-style';
  style.textContent = `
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
    #vv-drama-steps .vv-step-top .vv-cur { color: #7c3aed; font-weight: 700; }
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
      align-items: center; gap: 5px; flex: 1; min-width: 0;
    }
    #vv-drama-steps .vv-dot {
      width: 26px; height: 26px; border-radius: 999px; display: flex;
      align-items: center; justify-content: center; font-size: 12px;
      font-weight: 700; background: #f3f4f6; color: #9ca3af;
      border: 2px solid #fff; box-shadow: 0 0 0 1px #e5e7eb;
    }
    #vv-drama-steps .vv-step.done .vv-dot { background: #7c3aed; color: #fff; box-shadow: 0 0 0 1px #7c3aed; }
    #vv-drama-steps .vv-step.active .vv-dot {
      background: #fff; color: #7c3aed; box-shadow: 0 0 0 2px #7c3aed, 0 0 0 5px rgba(124,58,237,0.12);
    }
    #vv-drama-steps .vv-label { font-size: 12px; color: #6b7280; white-space: nowrap; }
    #vv-drama-steps .vv-step.active .vv-label { color: #7c3aed; font-weight: 700; }
    #vv-drama-steps .vv-step.done .vv-label { color: #4c1d95; }
    #vv-drama-steps .vv-step-hint {
      margin-top: 8px; text-align: center; font-size: 12px; color: #6b7280;
      min-height: 18px;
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
      #vv-drama-steps .vv-step-track::before { background: #342c50; }
      #vv-drama-steps .vv-dot { background: #2a2340; color: #8b84a3; border-color: #1d1930; box-shadow: 0 0 0 1px #342c50; }
      #vv-drama-steps .vv-step.active .vv-dot { background: #1d1930; color: #a78bfa; }
      #vv-drama-steps .vv-step.done .vv-dot { background: #7c3aed; color: #fff; }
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
    const ta = document.querySelector('textarea');
    if (!ta) return null;
    const footer = ta.closest('footer');
    if (!footer) return null;
    const col = footer.parentElement;
    if (!col) return null;
    return { ta: ta, footer: footer, col: col, taWrap: ta.parentElement };
  }

  function renderSteps() {
    const steps = (uiState && Array.isArray(uiState.steps) && uiState.steps.length === 9) ? uiState.steps : FALLBACK_STEPS;
    const total = 9;
    const activeRaw = uiState ? Number(uiState.step) || 1 : 1;
    const active = Math.max(1, Math.min(total, activeRaw));
    const isDone = uiState && uiState.stage === 'done';
    const generating = !!(uiState && uiState.generating);
    const hintStep = steps[active - 1] || FALLBACK_STEPS[active - 1];
    let hint = hintStep ? hintStep.hint : '';
    if (isDone) hint = '全部 9 步已完成，项目已生成，可点击卡片或到「资源库 → 短剧」查看。';
    else if (!uiState || !uiState.stage) hint = '发送小说/梗概，从第 1 步「故事」开始逐步确认。';
    else if (generating) hint = '视频生成中… 稍等片刻回复「继续」查看进度。';
    const html =
      '<div class="vv-step-top"><span class="vv-ep">第 1 集</span><span class="vv-cur">第 ' + active + ' / ' + total + ' 步</span></div>' +
      '<div class="vv-step-track">' +
      steps.map(function (s, i) {
        const n = i + 1;
        const cls = isDone || n < active ? 'done' : n === active ? 'active' : '';
        const dot = isDone || n < active ? '✓' : String(n);
        return '<div class="vv-step ' + cls + '" data-step-key="' + esc(s.key) + '">' +
          '<div class="vv-dot">' + dot + '</div>' +
          '<div class="vv-label">' + esc(s.label) + '</div>' +
          '</div>';
      }).join('') +
      '</div>' +
      '<div class="vv-step-hint">' + esc(hint) + '</div>';
    bar.innerHTML = html;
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
        body: JSON.stringify(prefs),
      });
      const j = await res.json();
      if (j && j.type === 'success' && j.obj) {
        uiState = Object.assign({}, uiState || {}, j.obj);
        lastStateJson = JSON.stringify({
          p: uiState.prefs, o: uiState.options, s: uiState.stage, n: uiState.step,
          t: uiState.total, g: uiState.generating, st: uiState.steps, m: uiState.mode,
        });
        renderModelRow();
      }
    } catch (e) {}
  }

  document.addEventListener('click', function () { closeMenu(); });
  window.addEventListener('resize', function () { closeMenu(); });

  async function refresh() {
    if (!isDramaActive()) {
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
    if (modelRow.parentElement !== ctx.footer || modelRow.nextElementSibling !== ctx.taWrap) {
      if (modelRow.parentElement) modelRow.remove();
      ctx.footer.insertBefore(modelRow, ctx.taWrap);
    }
    modelRow.style.display = 'flex';

    const now = Date.now();
    if (now - lastFetchAt > 200) {
      lastFetchAt = now;
      try {
        const res = await fetch(API() + '/drama/session/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const j = await res.json();
        if (j && j.type === 'success' && j.obj) {
          const next = j.obj;
          const json = JSON.stringify({
            p: next.prefs, o: next.options, s: next.stage, n: next.step,
            t: next.total, g: next.generating, st: next.steps, m: next.mode,
          });
          if (json !== lastStateJson) {
            lastStateJson = json;
            uiState = next;
            renderSteps();
            renderModelRow();
          }
        }
      } catch (e) {}
    }
  }

  setInterval(function () { refresh().catch(function () {}); }, 400);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { refresh().catch(function () {}); });
  } else {
    refresh().catch(function () {});
  }
})();
