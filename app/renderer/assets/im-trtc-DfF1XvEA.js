// Local offline IM adapter for VicVic (replaces TRTC/Tencent Chat network client).
// Implements the same imClient interface that the patched app expects.

const API_BASE = () => (typeof window !== 'undefined' && window.__vicvicApiBase) || 'http://127.0.0.1:38217';

let currentStatus = 'disconnected';
let localUserId = 'local-user-0001';
const statusListeners = [];
const messageListeners = [];
const conversationListeners = [];

function setStatus(s, notify = true) {
  currentStatus = s;
  if (notify) {
    for (const cb of statusListeners.slice()) {
      try { cb(s); } catch (e) {}
    }
  }
}

function emitMessage(msg) {
  for (const cb of messageListeners.slice()) {
    try { cb(msg); } catch (e) {}
  }
}

function emitConversationUpdate() {
  for (const cb of conversationListeners.slice()) {
    try { cb(); } catch (e) {}
  }
}

async function apiPost(path, body) {
  const res = await fetch(API_BASE() + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.type !== 'success') {
    throw new Error((json && json.msg) || 'HTTP ' + res.status);
  }
  return json.obj;
}

async function sendToLocal(args) {
  const obj = await apiPost('/im/send', {
    targetId: args.targetId,
    convType: args.convType,
    text: args.text || '',
    mentionedUserIds: args.mentionedUserIds,
    mentionAll: args.mentionAll,
    translation: args.translation,
    quote: args.quote,
  });
  const out = { messageUId: obj.messageUId, sentTime: obj.sentTime };
  const replies = Array.isArray(obj.replies) ? obj.replies : [];
  if (replies.length) {
    // Deliver AI/bot replies after the sender promise settles.
    setTimeout(() => {
      for (const r of replies) emitMessage(r);
      emitConversationUpdate();
    }, 60);
  } else {
    setTimeout(() => emitConversationUpdate(), 60);
  }
  return out;
}

async function init(config) {
  if (config && config.userId) localUserId = String(config.userId);
  setStatus('disconnected', false);
}

async function connect(_token) {
  setStatus('connected', true);
}

async function disconnect() {
  setStatus('disconnected', true);
}

function getStatus() {
  return currentStatus;
}

function onStatus(cb) {
  statusListeners.push(cb);
  return () => {
    const i = statusListeners.indexOf(cb);
    if (i >= 0) statusListeners.splice(i, 1);
  };
}

function onMessage(cb) {
  messageListeners.push(cb);
  return () => {
    const i = messageListeners.indexOf(cb);
    if (i >= 0) messageListeners.splice(i, 1);
  };
}

function onConversationUpdate(cb) {
  conversationListeners.push(cb);
  return () => {
    const i = conversationListeners.indexOf(cb);
    if (i >= 0) conversationListeners.splice(i, 1);
  };
}

async function sendText(args) {
  return await sendToLocal(args);
}

async function sendImage(args) {
  return await sendToLocal({
    targetId: args.targetId,
    convType: args.convType,
    text: args.text || '',
    mentionedUserIds: args.mentionedUserIds,
    mentionAll: args.mentionAll,
  });
}

async function sendReference(args) {
  return await sendToLocal({
    targetId: args.targetId,
    convType: args.convType,
    text: args.text || '',
    mentionedUserIds: args.mentionedUserIds,
    mentionAll: args.mentionAll,
    quote: args.quote,
  });
}

async function recall(args) {
  try {
    await apiPost('/im/message/recall', { msgUid: args.messageUId });
  } catch (e) {}
  emitConversationUpdate();
}

const imClient = {
  init,
  connect,
  disconnect,
  getStatus,
  onStatus,
  onMessage,
  onConversationUpdate,
  sendText,
  sendImage,
  sendReference,
  recall,
};

export { imClient };
