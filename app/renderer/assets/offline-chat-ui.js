// Global chat UI enhancements for VicVic Offline:
// 1. Larger hit areas for the drag-resize column handles and scrollbars.
// 2. A right-side message anchor rail: one clickable dot per message, click to jump.
(function () {
  'use strict';
  if (window.__vvChatUiInstalled) return;
  window.__vvChatUiInstalled = true;

  const style = document.createElement('style');
  style.id = 'vv-chat-ui-style';
  style.textContent = `
    /* ---- resize handles: 4px visual bar, 20px hit area ---- */
    [class*="cursor-col-resize"] {
      position: relative;
      z-index: 40;
      background-color: rgba(124, 58, 237, 0.16) !important;
      transition: background-color 0.15s ease;
    }
    [class*="cursor-col-resize"]:hover {
      background-color: rgba(124, 58, 237, 0.5) !important;
    }
    [class*="cursor-col-resize"]::before {
      content: "";
      position: absolute;
      top: 0;
      bottom: 0;
      left: -9px;
      right: -9px;
      cursor: col-resize;
    }

    /* ---- scrollbars: 8px grab area, slim visible thumb ---- */
    .custom-scrollbar::-webkit-scrollbar {
      width: 10px;
      height: 10px;
    }
    .custom-scrollbar::-webkit-scrollbar-thumb {
      min-height: 40px;
      border-radius: 999px;
      border: 2px solid transparent;
      background-clip: content-box;
      background-color: rgba(100, 116, 139, 0.32);
    }
    .custom-scrollbar:hover::-webkit-scrollbar-thumb {
      background-color: rgba(124, 58, 237, 0.42);
      background-clip: content-box;
    }
    .custom-scrollbar::-webkit-scrollbar-thumb:hover {
      background-color: rgba(124, 58, 237, 0.62);
      background-clip: content-box;
    }

    /* ---- scroll-to-latest anchor button ---- */
    button[title="回到最新消息"] {
      width: 44px !important;
      height: 44px !important;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.16);
    }

    /* ---- right-side per-message anchor rail ---- */
    #vv-msg-anchors {
      position: absolute;
      right: 9px;
      top: 8px;
      bottom: 8px;
      width: 12px;
      z-index: 30;
      pointer-events: none;
    }
    #vv-msg-anchors .vv-anchor-track {
      position: relative;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    #vv-msg-anchors .vv-anchor-dot {
      position: absolute;
      left: 50%;
      z-index: 1;
      width: 4px;
      height: 4px;
      margin-left: -2px;
      margin-top: -2px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.5);
      cursor: pointer;
      pointer-events: auto;
      transition: transform 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease;
    }
    #vv-msg-anchors .vv-anchor-dot::before {
      content: "";
      position: absolute;
      inset: -3px;
      border-radius: 999px;
    }
    #vv-msg-anchors .vv-anchor-dot.user {
      z-index: 3;
      width: 7px;
      height: 7px;
      margin-left: -3.5px;
      margin-top: -3.5px;
      background: rgba(124, 58, 237, 0.88);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.9);
    }
    #vv-msg-anchors .vv-anchor-dot.user::before {
      inset: -4px;
    }
    #vv-msg-anchors .vv-anchor-dot:hover,
    #vv-msg-anchors .vv-anchor-dot.active {
      transform: scale(1.45);
      background: #7c3aed;
      box-shadow: 0 0 0 2px rgba(167, 139, 250, 0.35);
    }
    #vv-msg-anchor-tip {
      position: fixed;
      z-index: 10000;
      display: none;
      width: 236px;
      padding: 8px 10px;
      border-radius: 10px;
      background: rgba(17, 24, 39, 0.94);
      color: #f9fafb;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
      font-size: 12px;
      line-height: 1.45;
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.28);
      pointer-events: none;
    }
    #vv-msg-anchor-tip .t {
      color: #c4b5fd;
      font-size: 11px;
      font-weight: 600;
      margin-bottom: 3px;
    }
    #vv-msg-anchor-tip .s {
      color: #e5e7eb;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
  `;
  document.head.appendChild(style);

  let rail = null;
  let tip = null;
  let lastKey = '';
  let lastScroller = null;
  let boundScroller = null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isUserMessage(el) {
    return String(el.className || '').includes('flex-row-reverse');
  }

  function messageText(el) {
    try {
      const content = el.children && el.children[1] ? el.children[1] : el;
      let lines = String(content.innerText || content.textContent || '')
        .split('\n')
        .map(function (s) { return s.trim(); })
        .filter(Boolean);
      // Drop the "sender name" + "time" header lines that the app renders above each bubble.
      if (lines.length > 2 && (/^\d{1,2}:\d{2}$/.test(lines[1]) || lines[1] === '刚刚')) {
        lines = lines.slice(2);
      }
      return lines.join(' ').replace(/\s+/g, ' ').trim();
    } catch (e) {
      return '';
    }
  }

  function messageTime(el) {
    const spans = el.querySelectorAll('span');
    for (const s of spans) {
      const t = (s.textContent || '').trim();
      if (/^\d{1,2}:\d{2}$/.test(t) || t === '刚刚') return t;
    }
    return '';
  }

  function findScroller() {
    const list = document.querySelectorAll('.custom-scrollbar');
    for (const el of list) {
      const kid = el.firstElementChild;
      if (kid && /space-y-6/.test(String(kid.className || ''))) return el;
    }
    return null;
  }

  function ensureRail(parent) {
    if (rail && rail.parentElement === parent) return rail;
    if (rail && rail.parentElement) rail.remove();
    rail = document.createElement('div');
    rail.id = 'vv-msg-anchors';
    rail.innerHTML = '<div class="vv-anchor-track"></div>';
    parent.appendChild(rail);
    return rail;
  }

  function showTip(dot, el) {
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'vv-msg-anchor-tip';
      document.body.appendChild(tip);
    }
    const isUser = isUserMessage(el);
    const when = messageTime(el);
    let text = messageText(el);
    // Strip a leading "我 18:31" style header and empty lines as much as possible.
    text = text.replace(/^(Local User|我)\s*/, '').replace(/^\d{1,2}:\d{2}\s*/, '').trim();
    if (!text) text = isUser ? '（我的消息）' : '（AI 回复）';
    tip.innerHTML =
      '<div class="t">' + (isUser ? '我发送的消息' : 'AI 回复') + (when ? ' · ' + esc(when) : '') + '</div>' +
      '<div class="s">' + esc(text.slice(0, 180)) + '</div>';
    tip.style.display = 'block';
    const r = dot.getBoundingClientRect();
    const tw = tip.offsetWidth || 236;
    const th = tip.offsetHeight || 70;
    const left = Math.max(8, r.left - tw - 12);
    const top = Math.max(8, Math.min(window.innerHeight - th - 8, r.top - 10));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function hideTip() {
    if (tip) tip.style.display = 'none';
  }

  function jumpTo(sc, el, dot) {
    const scRect = sc.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const target = sc.scrollTop + (r.top - scRect.top) - 10;
    try {
      sc.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    } catch (e) {
      sc.scrollTop = Math.max(0, target);
    }
    if (dot) {
      dot.classList.add('active');
      setTimeout(function () {
        dot.classList.remove('active');
      }, 1400);
    }
  }

  function rebuild(sc, items) {
    const parent = sc.parentElement;
    if (!parent) return;
    ensureRail(parent);
    const track = rail.firstElementChild;
    track.innerHTML = '';
    items.forEach(function (el, i) {
      const dot = document.createElement('div');
      dot.className = 'vv-anchor-dot' + (isUserMessage(el) ? ' user' : '');
      dot.style.top = ((i + 0.5) / items.length) * 100 + '%';
      dot.setAttribute('data-idx', String(i));
      dot.addEventListener('click', function (ev) {
        ev.stopPropagation();
        jumpTo(sc, el, dot);
      });
      dot.addEventListener('mouseenter', function () { showTip(dot, el); });
      dot.addEventListener('mouseleave', hideTip);
      track.appendChild(dot);
    });
  }

  function updateActive(sc, items) {
    if (!rail) return;
    const dots = rail.querySelectorAll('.vv-anchor-dot');
    if (!dots.length) return;
    const scTop = sc.getBoundingClientRect().top;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      const d = Math.abs(r.top - scTop - 8);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    for (let i = 0; i < dots.length; i++) {
      if (i === best) dots[i].classList.add('active');
      else dots[i].classList.remove('active');
    }
  }

  function refresh() {
    const sc = findScroller();
    if (!sc) {
      if (rail) {
        rail.remove();
        rail = null;
      }
      hideTip();
      lastKey = '';
      lastScroller = null;
      return;
    }
    const parent = sc.parentElement;
    if (!parent) return;
    // Only attach on the chat message scroller (not the conversation list).
    const wrap = sc.firstElementChild;
    const items = wrap ? Array.prototype.filter.call(wrap.children, function (el) {
      const r = el.getBoundingClientRect();
      return r.height > 0;
    }) : [];
    if (!items.length) {
      if (rail) rail.style.display = 'none';
      return;
    }
    if (rail && rail.parentElement === parent) rail.style.display = 'block';

    // Rebuild on message-count or overall-height changes.
    const key = items.length + ':' + Math.round(sc.scrollHeight / 20);
    if (sc === lastScroller && key === lastKey && rail && rail.parentElement === parent) {
      updateActive(sc, items);
      return;
    }
    lastScroller = sc;
    lastKey = key;
    rebuild(sc, items);
    updateActive(sc, items);
  }

  setInterval(function () {
    try {
      refresh();
    } catch (e) {}
  }, 500);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      try { refresh(); } catch (e) {}
    });
  } else {
    try { refresh(); } catch (e) {}
  }
})();
