'use strict';

/**
 * VicVic offline backend.
 * - Serves a local implementation of the app's api.vicvic.im endpoints.
 * - Proxies text / image / video generation to user-configured third-party models.
 * - Persists conversations, history and uploads in userData.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const Scope=require('./project-scope');
const roleStudio = require('./role-studio').create({
  getDramaModelOptions, resolveVideoProfile, resolveImageProfile, resolveTextProfile, profileReady, completeTextModel, parseJsonLoose,
  getDramaPrefs, generateImage, saveMedia, isRemotePublicUrl, mediaFileFromUrl, syncDramaSections,
  ensureDramaProjectForSession, buildDramaReply, buildDramaCardMeta, buildCharactersRichReply
});

const DEFAULT_CONFIG = {
  text: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    maxTokens: null,
    headers: {},
    extraBody: {},
    thinkingExtraBody: {},
    models: null,
  },
  image: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-image-1',
    size: '1024x1024',
    headers: {},
    extraBody: {},
    generationPath: '/images/generations',
    editPath: '/images/edits',
    editMode: 'multipart',
  },
  video: {
    provider: 'generic',
    baseUrl: 'https://api.example.com',
    apiKey: '',
    model: 'video-model',
    headers: {},
    extraBody: {},
    submitPath: '/v1/videos/generations',
    pollPath: '/v1/videos/generations/{id}',
    submitMethod: 'POST',
    pollMethod: 'GET',
    apiKeyQueryParam: '',
    submitBody: {
      model: '{model}',
      prompt: '{prompt}',
      duration: '{duration}',
      ratio: '{ratio}',
      resolution: '{resolution}',
      image_url: '{imageDataUrl}',
    },
    idFields: ['id', 'task_id', 'taskId', 'data.id', 'data.task_id', 'data.taskId'],
    statusField: 'status',
    successValues: ['succeeded', 'success', 'completed', 'complete', 'done', 'finished'],
    failedValues: ['failed', 'error', 'canceled', 'cancelled', 'rejected'],
    urlFields: [
      'url',
      'video_url',
      'videoUrl',
      'output.url',
      'output.video_url',
      'data.output.url',
      'data.output.video_url',
      'output.video_url',
      'result.url',
      'result.video_url',
      'data.url',
      'data.video_url',
      'data.videoUrl',
      'data.0.url',
      'data.0.video_url',
      'data.output.url',
      'data.output.video_url',
      'content.video_url',
      'video.url',
      'outputs.0.url',
      'videos.0.url',
    ],
    resultUrlAppend: '',
    pollIntervalMs: 3000,
    maxWaitMs: 600000,
  },
  drama: {
    shots: 2,
    ratio: '9:16',
    resolution: '720p',
    mode: 'auto',
  },
  profile: {
    name: 'Local User',
    email: 'local@local.test',
    username: 'local',
  },
};

const DEFAULT_MODELS = [
  {
    id: 1,
    model_slug: 'gpt-5.6-sol',
    model_name: 'GPT-5.6 Sol',
    description: 'OpenAI flagship',
    avatar_url: '',
    vision: true,
    reasoning: true,
  },
  {
    id: 2,
    model_slug: 'claude-opus-4.8',
    model_name: 'Claude Opus 4.8',
    description: 'Anthropic flagship',
    avatar_url: '',
    vision: true,
    reasoning: true,
  },
  {
    id: 3,
    model_slug: 'gemini-3.1-pro',
    model_name: 'Gemini 3.1 Pro',
    description: 'Google flagship',
    avatar_url: '',
    vision: true,
    reasoning: true,
  },
];

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, override) {
  if (!isObject(base)) return override === undefined ? clone(base) : clone(override);
  const out = clone(base);
  if (!isObject(override)) return out;
  for (const k of Object.keys(override)) {
    const v = override[k];
    if (v === undefined) continue;
    if (isObject(v) && isObject(out[k])) out[k] = deepMerge(out[k], v);
    else out[k] = clone(v);
  }
  return out;
}

function deepMergeKeep(base, override) {
  // Like deepMerge but arrays/values from override replace, missing keys stay from base.
  if (!isObject(base)) return override === undefined ? clone(base) : clone(override);
  const out = clone(base);
  if (!isObject(override)) return out;
  for (const k of Object.keys(override)) {
    const v = override[k];
    if (v === undefined) continue;
    if (isObject(v) && isObject(out[k])) out[k] = deepMergeKeep(out[k], v);
    else out[k] = clone(v);
  }
  return out;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadConfigFile(configPath) {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    raw = {};
  }
  const merged = deepMergeKeep(DEFAULT_CONFIG, raw || {});
  // The generic video submit template is a complete user-defined body; do not
  // backfill default keys (image_url etc.) into a custom template.
  if (raw && raw.video && isObject(raw.video.submitBody)) {
    merged.video.submitBody = clone(raw.video.submitBody);
  }
  // Unspecified edit transport on local compatible gateways: use inline JSON;
  // never send a second image request as an implicit fallback.
  if (raw?.image && !raw.image.editMode && !raw.image.editPath && isLoopbackUrl(raw.image.baseUrl))
    merged.image.editMode = 'json';
  if (raw?.image?.bodyTemplate && !Object.keys(raw.image.bodyTemplate).length)
    merged.image.supportsReference=false;
  return merged;
}

function createDefaultConfig(configPath) {
  ensureDir(path.dirname(configPath));
  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(clone(DEFAULT_CONFIG), null, 2));
  }
}

function stripTrailingSlash(s) {
  return String(s || '').trim().replace(/\/+$/, '');
}

function normalizeOpenAIBase(base) {
  let b = stripTrailingSlash(base);
  if (!b) return b;
  try {
    const u = new URL(b);
    if (u.hostname === 'api.openai.com' && (u.pathname === '/' || u.pathname === '')) {
      b = b + '/v1';
    }
  } catch {}
  return b;
}

function normalizeAnthropicBase(base) {
  let b = stripTrailingSlash(base);
  if (!b) return b;
  if (/\/v1$/.test(b)) return b;
  return b + '/v1';
}

function normalizeGeminiBase(base) {
  let b = stripTrailingSlash(base);
  if (!b) b = 'https://generativelanguage.googleapis.com';
  if (/\/v1beta$/.test(b)) return b;
  return b + '/v1beta';
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase().split(';')[0].trim();
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-matroska': 'mkv',
  };
  return map[m] || 'bin';
}

function mimeFromExt(file) {
  const ext = path.extname(file).toLowerCase().replace('.', '');
  const map = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    avif: 'image/avif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
  };
  return map[ext] || 'application/octet-stream';
}

function getByPath(obj, p) {
  if (!p) return undefined;
  const parts = String(p)
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((x) => x !== '');
  let cur = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

function findFirstPath(obj, fields) {
  for (const f of fields || []) {
    const v = getByPath(obj, f);
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return null;
}

function randomId(prefix) {
  return `${prefix || 'id'}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      if (!buf.length) return resolve({});
      const text = buf.toString('utf8');
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function writeJson(res, status, payload) {
  const body = JSON.stringify(payload === undefined ? null : payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function ok(res, obj) {
  writeJson(res, 200, { type: 'success', obj: obj === undefined ? null : obj });
}

function fail(res, msg, status, obj) {
  writeJson(res, status || 200, {
    type: 'fail',
    msg: msg || 'error',
    ...(obj !== undefined ? { obj } : {}),
  });
}

function writeSse(res, obj) {
  if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

function abortError(message) {
  const e = new Error(message || 'aborted');
  e.name = 'AbortError';
  return e;
}

/* -------------------------------------------------------------------------- */
/*                              Third-party models                            */
/* -------------------------------------------------------------------------- */

function resolveTextProfile(cfg, modelId) {
  const base = cfg.text || {};
  let override = null;
  const models = Array.isArray(base.models) ? base.models : [];
  if (modelId !== undefined && modelId !== null) {
    override =
      models.find((m) => m && (String(m.id) === String(modelId) || m.slug === modelId || m.model_slug === modelId)) ||
      null;
  }
  if (!override) return { ...base };
  const merged = { ...base, ...override };
  merged.headers = { ...(base.headers || {}), ...(override.headers || {}) };
  merged.extraBody = { ...(base.extraBody || {}), ...(override.extraBody || {}) };
  merged.thinkingExtraBody = { ...(base.thinkingExtraBody || {}), ...(override.thinkingExtraBody || {}) };
  return merged;
}

/**
 * Convert app message content (string | [{type:'text',text}, {type:'image_url',imageUrl}])
 * to plain description + list of image urls.
 */
function extractContentParts(content) {
  if (typeof content === 'string') return { text: content, images: [] };
  if (Array.isArray(content)) {
    const texts = [];
    const images = [];
    for (const part of content) {
      if (!part) continue;
      if (typeof part === 'string') texts.push(part);
      else if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text);
      else if (part.type === 'image_url' || part.imageUrl || part.image_url) {
        const u =
          part.imageUrl ||
          (typeof part.image_url === 'string' ? part.image_url : part.image_url && part.image_url.url) ||
          part.url;
        if (u) images.push(u);
      }
    }
    return { text: texts.join('\n'), images };
  }
  if (content && typeof content === 'object') {
    if (typeof content.text === 'string') return { text: content.text, images: content.imageUrl ? [content.imageUrl] : [] };
  }
  return { text: content == null ? '' : String(content), images: [] };
}

function localUrlToBuffer(url) {
  // Convert our own local media/upload URL to { buffer, mime } if possible.
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
    return { pathname: u.pathname };
  } catch {
    return null;
  }
}

function formatOpenAIMessages(messages) {
  const out = [];
  for (const m of messages || []) {
    if (!m) continue;
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user';
    const content = m.content;
    if (typeof content === 'string') {
      out.push({ role, content });
    } else if (Array.isArray(content)) {
      const parts = [];
      for (const p of content) {
        if (!p) continue;
        if (typeof p === 'string') parts.push({ type: 'text', text: p });
        else if (p.type === 'text' || typeof p.text === 'string') parts.push({ type: 'text', text: p.text || '' });
        else if (p.type === 'image_url' || p.imageUrl || p.image_url) {
          const u =
            p.imageUrl ||
            (typeof p.image_url === 'string' ? p.image_url : p.image_url && p.image_url.url) ||
            p.url;
          if (u) parts.push({ type: 'image_url', image_url: { url: u } });
        }
      }
      out.push({ role, content: parts });
    } else if (content && typeof content === 'object') {
      const { text, images } = extractContentParts(content);
      const parts = [];
      if (text) parts.push({ type: 'text', text });
      for (const u of images) parts.push({ type: 'image_url', image_url: { url: u } });
      out.push({ role, content: parts.length === 1 && parts[0].type === 'text' ? text : parts });
    } else {
      out.push({ role, content: content == null ? '' : String(content) });
    }
  }
  return out;
}

async function fileToBase64AndMime(ctx, url) {
  const loc = localUrlToBuffer(url);
  if (loc) {
    const base = '/media/';
    if (loc.pathname.startsWith(base)) {
      const f = decodeURIComponent(loc.pathname.slice(base.length));
      const p = path.join(ctx.mediaDir, path.basename(f));
      if (fs.existsSync(p)) {
        return { b64: fs.readFileSync(p).toString('base64'), mime: mimeFromExt(p) };
      }
    }
    const ub = '/upload/';
    if (loc.pathname.startsWith(ub)) {
      const key = decodeURIComponent(loc.pathname.slice(ub.length));
      const info = ctx.db.data.uploads && ctx.db.data.uploads[key];
      const p = uploadPath(ctx, key);
      if (fs.existsSync(p)) {
        return { b64: fs.readFileSync(p).toString('base64'), mime: (info && info.mime) || mimeFromExt(p) };
      }
    }
  }
  // Remote url: fetch it
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = r.headers.get('content-type') || 'image/png';
    return { b64: buf.toString('base64'), mime: ct.split(';')[0].trim() };
  } catch {
    return null;
  }
}

async function streamOpenAICompatible(profile, messages, opts, onDelta, signal) {
  const base = normalizeOpenAIBase(profile.baseUrl);
  if (!base) throw new Error('文本模型 Base URL 未配置');
  const model = String(profile.model || '').trim();
  if (!model) throw new Error('文本模型名称未配置');
  const headers = {
    'Content-Type': 'application/json',
    ...(profile.headers || {}),
  };
  const key = String(profile.apiKey || '').trim();
  if (key) headers.Authorization = `Bearer ${key}`;

  let payload = {
    model,
    messages: formatOpenAIMessages(messages),
    stream: true,
  };
  if (profile.maxTokens) payload.max_tokens = Number(profile.maxTokens);
  if (isObject(profile.extraBody)) payload = { ...payload, ...profile.extraBody };
  if (opts && opts.thinking && isObject(profile.thinkingExtraBody)) payload = { ...payload, ...profile.thinkingExtraBody };

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`文本模型 HTTP ${res.status} ${t.slice(0, 500)}`);
  }

  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/event-stream') && !res.body) {
    const j = await res.json();
    const msg = j && j.choices && j.choices[0] && (j.choices[0].message || j.choices[0].delta);
    if (msg) {
      if (msg.reasoning_content || msg.reasoning) onDelta('reasoning', msg.reasoning_content || msg.reasoning);
      if (msg.content) onDelta('token', msg.content);
    }
    return;
  }

  let sawSse = false;
  if (ct.includes('text/event-stream')) {
    sawSse = true;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let doneFlag = false;
    while (!doneFlag) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.error) {
          const em = j.error.message || JSON.stringify(j.error);
          throw new Error(em);
        }
        const choice = j.choices && j.choices[0];
        if (!choice) continue;
        const d = choice.delta || choice.message || {};
        const reasoning = d.reasoning_content || d.reasoning;
        if (typeof reasoning === 'string' && reasoning) onDelta('reasoning', reasoning);
        if (typeof d.content === 'string' && d.content) onDelta('token', d.content);
      }
    }
    if (!sawSse) return;
    return;
  }

  // Some gateways ignore stream:true and return JSON.
  const j = await res.json();
  const msg = j && j.choices && j.choices[0] && (j.choices[0].message || j.choices[0].delta);
  if (msg) {
    if (msg.reasoning_content || msg.reasoning) onDelta('reasoning', msg.reasoning_content || msg.reasoning);
    if (msg.content) onDelta('token', msg.content);
  }
}

function anthropicContentParts(ctx, content) {
  const out = [];
  const pushText = (t) => {
    if (t) out.push({ type: 'text', text: t });
  };
  const pushImage = async (url) => {
    const info = await fileToBase64AndMime(ctx, url);
    if (info) {
      out.push({
        type: 'image',
        source: { type: 'base64', media_type: info.mime, data: info.b64 },
      });
    } else if (url) {
      out.push({ type: 'image', source: { type: 'url', url } });
    }
  };
  return (async () => {
    if (typeof content === 'string') {
      pushText(content);
      return out;
    }
    if (Array.isArray(content)) {
      for (const p of content) {
        if (!p) continue;
        if (typeof p === 'string') pushText(p);
        else if (p.type === 'text' || typeof p.text === 'string') pushText(p.text);
        else if (p.type === 'image_url' || p.imageUrl || p.image_url) {
          const u =
            p.imageUrl ||
            (typeof p.image_url === 'string' ? p.image_url : p.image_url && p.image_url.url) ||
            p.url;
          await pushImage(u);
        }
      }
      return out;
    }
    const { text, images } = extractContentParts(content);
    pushText(text);
    for (const u of images) await pushImage(u);
    return out;
  })();
}

async function streamAnthropic(ctx, profile, messages, opts, onDelta, signal) {
  const base = normalizeAnthropicBase(profile.baseUrl || 'https://api.anthropic.com');
  const model = String(profile.model || '').trim();
  if (!model) throw new Error('文本模型名称未配置');
  const headers = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    ...(profile.headers || {}),
  };
  const key = String(profile.apiKey || '').trim();
  if (key) headers['x-api-key'] = key;

  const systemTexts = [];
  const converted = [];
  for (const m of messages || []) {
    if (!m) continue;
    let role = m.role === 'assistant' ? 'assistant' : 'user';
    let content = m.content;
    if (m.role === 'system') {
      const { text } = extractContentParts(content);
      if (text) systemTexts.push(text);
      continue;
    }
    const parts = await anthropicContentParts(ctx, content);
    if (!parts.length) continue;
    let rendered = parts;
    if (parts.length === 1 && parts[0].type === 'text') rendered = parts[0].text;
    const last = converted[converted.length - 1];
    if (last && last.role === role) {
      // Anthropic requires alternating roles; merge consecutive same-role messages.
      if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }];
      if (typeof rendered === 'string') last.content.push({ type: 'text', text: rendered });
      else last.content.push(...rendered);
    } else {
      converted.push({ role, content: rendered });
    }
  }

  let payload = {
    model,
    max_tokens: Number(profile.maxTokens || 4096),
    messages: converted,
    stream: true,
  };
  if (systemTexts.length) payload.system = systemTexts.join('\n\n');
  if (isObject(profile.extraBody)) payload = { ...payload, ...profile.extraBody };
  if (opts && opts.thinking && isObject(profile.thinkingExtraBody)) payload = { ...payload, ...profile.thinkingExtraBody };

  const res = await fetch(`${base}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`文本模型 HTTP ${res.status} ${t.slice(0, 500)}`);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/event-stream')) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.type === 'error') {
          throw new Error((j.error && j.error.message) || JSON.stringify(j.error));
        }
        if (j.type === 'content_block_delta' && j.delta) {
          if (j.delta.type === 'text_delta' && j.delta.text) onDelta('token', j.delta.text);
          else if (j.delta.type === 'thinking_delta' && j.delta.thinking) onDelta('reasoning', j.delta.thinking);
        }
        if (j.type === 'content_block_start' && j.content_block && j.content_block.type === 'text' && j.content_block.text) {
          onDelta('token', j.content_block.text);
        }
        if (j.type === 'message_stop') return;
      }
    }
    return;
  }
  const j = await res.json();
  if (j && Array.isArray(j.content)) {
    for (const block of j.content) {
      if (block && block.type === 'thinking' && block.thinking) onDelta('reasoning', block.thinking);
      if (block && block.type === 'text' && block.text) onDelta('token', block.text);
    }
  }
}

async function streamGemini(ctx, profile, messages, opts, onDelta, signal) {
  const base = normalizeGeminiBase(profile.baseUrl || 'https://generativelanguage.googleapis.com');
  let model = String(profile.model || '').trim().replace(/^models\//, '');
  if (!model) throw new Error('文本模型名称未配置');
  const key = String(profile.apiKey || '').trim();
  const headers = { 'Content-Type': 'application/json', ...(profile.headers || {}) };
  if (key) headers['x-goog-api-key'] = key;

  const contents = [];
  const systemParts = [];
  for (const m of messages || []) {
    if (!m) continue;
    const { text, images } = extractContentParts(m.content);
    if (m.role === 'system') {
      if (text) systemParts.push({ text });
      continue;
    }
    const parts = [];
    if (text) parts.push({ text });
    for (const u of images) {
      const info = await fileToBase64AndMime(ctx, u);
      if (info) parts.push({ inline_data: { mime_type: info.mime, data: info.b64 } });
    }
    if (!parts.length) continue;
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  let payload = { contents };
  if (systemParts.length) payload.systemInstruction = { parts: systemParts };
  if (isObject(profile.extraBody)) payload = { ...payload, ...profile.extraBody };
  if (opts && opts.thinking && isObject(profile.thinkingExtraBody)) payload = { ...payload, ...profile.thinkingExtraBody };

  const url = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse${key ? `&key=${encodeURIComponent(key)}` : ''}`;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`文本模型 HTTP ${res.status} ${t.slice(0, 500)}`);
  }
  const ct = res.headers.get('content-type') || '';
  const handleChunk = (j) => {
    if (!j) return;
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const cand = j.candidates && j.candidates[0];
    const parts = cand && cand.content && cand.content.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) {
        if (!p) continue;
        if (typeof p.text === 'string' && p.text) {
          if (p.thought === true) onDelta('reasoning', p.text);
          else onDelta('token', p.text);
        }
      }
    }
  };
  if (ct.includes('text/event-stream')) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          handleChunk(JSON.parse(data));
        } catch (e) {
          if (e && e.message && !/Unexpected/.test(e.message)) throw e;
        }
      }
    }
    return;
  }
  const j = await res.json();
  if (Array.isArray(j)) j.forEach(handleChunk);
  else handleChunk(j);
}

async function runTextModel(ctx, profile, messages, opts, onDelta, signal) {
  const provider = String(profile.provider || 'openai').toLowerCase();
  if (provider === 'anthropic' || provider === 'claude') {
    return streamAnthropic(ctx, profile, messages, opts, onDelta, signal);
  }
  if (provider === 'gemini' || provider === 'google') {
    return streamGemini(ctx, profile, messages, opts, onDelta, signal);
  }
  return streamOpenAICompatible(profile, messages, opts, onDelta, signal);
}

/* --------------------------------- image ---------------------------------- */

async function downloadBuffer(url, headers, signal) {
  let res = await fetch(url, { signal, headers: headers || {} });
  if (!res.ok && headers && Object.keys(headers).length) {
    // Some CDNs (e.g. OSS signed URLs) reject an unexpected Authorization header; retry bare.
    res = await fetch(url, {signal});
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`下载失败 HTTP ${res.status} ${t.slice(0, 200)}`);
  }
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim();
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: ct || 'application/octet-stream' };
}

function extractImageResult(ctx, json, headers, signal) {
  // returns { buffer, mime } or promise thereof
  const candidates = [];
  const pushUrl = (u) => {
    if (typeof u === 'string' && u.trim()) candidates.push({ type: 'url', url: u.trim() });
  };
  const pushB64 = (b, mime) => {
    if (typeof b === 'string' && b.trim()) candidates.push({ type: 'b64', b64: b.trim(), mime });
  };
  if (json) {
    const arr = Array.isArray(json.data) ? json.data : Array.isArray(json.images) ? json.images : Array.isArray(json.output) ? json.output : null;
    if (arr) {
      for (const item of arr) {
        if (!item) continue;
        if (typeof item === 'string') {
          if (item.startsWith('http') || item.startsWith('data:')) pushUrl(item);
          else pushB64(item);
        } else {
          if (item.b64_json || item.b64 || item.base64) pushB64(item.b64_json || item.b64 || item.base64, item.mime_type || item.mimeType);
          if (item.url || item.image_url || item.imageUrl) pushUrl(item.url || item.image_url || item.imageUrl);
          if (item.inlineData || item.inline_data) {
            const d = item.inlineData || item.inline_data;
            pushB64(d.data, d.mimeType || d.mime_type);
          }
        }
      }
    }
    if (Array.isArray(json.candidates)) {
      for (const cand of json.candidates) {
        const parts = cand && cand.content && cand.content.parts;
        if (!Array.isArray(parts)) continue;
        for (const p of parts) {
          if (p && (p.inlineData || p.inline_data)) {
            const d = p.inlineData || p.inline_data;
            pushB64(d.data, d.mimeType || d.mime_type);
          }
          if (p && (p.fileData || p.file_data)) {
            const d = p.fileData || p.file_data;
            pushUrl(d.fileUri || d.file_uri);
          }
        }
      }
    }
    pushB64(json.b64_json || json.b64 || json.base64, json.mime_type || json.mimeType);
    pushUrl(json.imageUrl || json.image_url || json.url || (json.image && (json.image.url || json.image)));
  }
  if (!candidates.length) return null;
  const pick = candidates[0];
  if (pick.type === 'b64') {
    const buf = Buffer.from(pick.b64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    const m = pick.mime || 'image/png';
    return Promise.resolve({ buffer: buf, mime: m });
  }
  if (pick.url.startsWith('data:')) {
    const m = /^data:([^;]+);base64,(.*)$/s.exec(pick.url);
    if (m) return Promise.resolve({ buffer: Buffer.from(m[2], 'base64'), mime: m[1] });
  }
  return downloadBuffer(pick.url, headers, signal).then((dl) => ({ ...dl, remoteUrl: pick.url }));
}

async function generateImage(ctx, cfg, prompt, reference, signal) {
  const profile = cfg.image || {};
  const provider = String(profile.provider || 'openai').toLowerCase();
  let headers = { ...(profile.headers || {}) };
  const key = String(profile.apiKey || '').trim();
  if (key && !headers.Authorization && !headers.authorization) headers.Authorization = `Bearer ${key}`;

  // Custom JSON-template image endpoint that returns raw binary (e.g. internal image service).
  if (isObject(profile.bodyTemplate)) {
    const base = normalizeOpenAIBase(profile.baseUrl);
    if (!base) throw new Error('图片模型 Base URL 未配置');
    const pathPart = profile.generationPath || '/images/generations';
    const url = `${base}${pathPart}`;
    const hdrs = { 'Content-Type': 'application/json', ...(profile.headers || {}) };
    if (key) hdrs.Authorization = `Bearer ${key}`;
    const refDataUrl = reference && reference.buffer ? `data:${reference.mime || 'image/png'};base64,${reference.buffer.toString('base64')}` : '';
    const vars = {
      prompt: prompt || '',
      size: String(profile.size || '1024x1024'),
      model: String(profile.model || ''),
      imageUrl: [reference?.remoteUrl, reference?.url].find(isRemotePublicUrl) || '',
      imageDataUrl: refDataUrl,
      imageBase64: reference && reference.buffer ? reference.buffer.toString('base64') : '',
      imageMime: reference && reference.mime ? reference.mime : '',
    };
    let body = interpolateValue(profile.bodyTemplate, vars);
    if (!isObject(body)) body = {};
    if (!Object.keys(body).length) body = { prompt: vars.prompt, size: vars.size };
    const method = String(profile.submitMethod || 'POST').toUpperCase();
    const res = await fetch(url, { signal, method, headers: hdrs, body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body) });
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new Error(`图片模型 HTTP ${res.status} ${buf.toString('utf8').slice(0, 500)}`);
    if (ct.startsWith('image/')) return { buffer: buf, mime: ct };
    const txt = buf.toString('utf8').trim();
    if (txt.startsWith('{') || txt.startsWith('[')) {
      try {
        const j = JSON.parse(txt);
        const out = await extractImageResult(ctx, j, hdrs, signal);
        if (out) return out;
      } catch (e) {}
    }
    if (!buf.length || (signal && /json|text/.test(ct))) throw new Error('图片模型返回空响应');
    let mime = ct && ct !== 'application/octet-stream' ? ct : 'image/png';
    if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) mime = 'image/png';
    else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8) mime = 'image/jpeg';
    else if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') mime = 'image/webp';
    else if (buf.length >= 4 && buf.toString('ascii', 0, 3) === 'GIF') mime = 'image/gif';
    return { buffer: buf, mime };
  }

  if (provider === 'gemini' || provider === 'google') {
    const base = normalizeGeminiBase(profile.baseUrl || 'https://generativelanguage.googleapis.com');
    const model = String(profile.model || '').trim().replace(/^models\//, '');
    if (!model) throw new Error('图片模型名称未配置');
    const parts = [{ text: prompt || '' }];
    if (reference && reference.buffer) {
      for (const ref of [reference, ...(reference.others || [])]) parts.push({ inline_data: { mime_type: ref.mime || 'image/png', data: ref.buffer.toString('base64') } });
    }
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'], ...(isObject(profile.extraBody) ? profile.extraBody : {}) },
    };
    const h = { 'Content-Type': 'application/json', ...headers };
    if (key) h['x-goog-api-key'] = key;
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent${key ? `?key=${encodeURIComponent(key)}` : ''}`;
    const res = await fetch(url, { signal, method: 'POST', headers: h, body: JSON.stringify(body) });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`图片模型 HTTP ${res.status} ${t.slice(0, 500)}`);
    }
    const j = await res.json();
    const out = await extractImageResult(ctx, j, headers, signal);
    if (!out) throw new Error('图片模型未返回图片: ' + JSON.stringify(j).slice(0, 400));
    return out;
  }

  // OpenAI-compatible images API
  const base = normalizeOpenAIBase(profile.baseUrl);
  if (!base) throw new Error('图片模型 Base URL 未配置');
  const model = String(profile.model || '').trim();
  if (!model) throw new Error('图片模型名称未配置');
  const size = String(profile.size || '1024x1024');
  let url;
  let res;

  if (reference && reference.buffer && String(profile.editMode || (!profile.editPath && isLoopbackUrl(profile.baseUrl) ? 'json' : '')).toLowerCase() === 'json') {
    // Some providers (e.g. Seedream on 370.ai) accept reference images inside /images/generations JSON.
    const pathPart = profile.generationPath || '/images/generations';
    url = `${base}${pathPart}`;
    const dataUrl = `data:${reference.mime || 'image/png'};base64,${reference.buffer.toString('base64')}`;
    const body = { model, prompt: prompt || '', n: 1, size, ...(isObject(profile.extraBody) ? profile.extraBody : {}), image: dataUrl };
    res = await fetch(url, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } else if (reference && reference.buffer) {
    const pathPart = profile.editPath || '/images/edits';
    url = `${base}${pathPart}`;
    const fd = new FormData();
    fd.append('model', model);
    fd.append('prompt', prompt || '');
    fd.append('size', size);
    fd.append('n', '1');
    const ext = extFromMime(reference.mime || 'image/png');
    fd.append('image', new Blob([reference.buffer], { type: reference.mime || 'image/png' }), `image.${ext}`);
    if (isObject(profile.extraBody)) {
      for (const [k, v] of Object.entries(profile.extraBody)) {
        if (v === undefined || v === null) continue;
        if (typeof v === 'object') fd.append(k, JSON.stringify(v));
        else fd.append(k, String(v));
      }
    }
    const h = { ...headers };
    delete h['Content-Type'];
    delete h['content-type'];
    res = await fetch(url, { signal, method: 'POST', headers: h, body: fd });
  } else {
    const pathPart = profile.generationPath || '/images/generations';
    url = `${base}${pathPart}`;
    const body = { model, prompt: prompt || '', n: 1, size, ...(isObject(profile.extraBody) ? profile.extraBody : {}) };
    res = await fetch(url, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`图片模型 HTTP ${res.status} ${t.slice(0, 500)}`);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.startsWith('image/')) {
    return { buffer: Buffer.from(await res.arrayBuffer()), mime: ct.split(';')[0].trim() };
  }
  const j = await res.json();
  const out = await extractImageResult(ctx, j, headers, signal);
  if (!out) throw new Error('图片模型未返回图片: ' + JSON.stringify(j).slice(0, 400));
  return out;
}

/* --------------------------------- video ---------------------------------- */

function interpolateString(str, vars) {
  if (typeof str !== 'string') return str;
  // Replace {key} placeholders. If the whole string is one placeholder that maps to empty -> ''
  return str.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => {
    if (Object.prototype.hasOwnProperty.call(vars, k)) {
      const v = vars[k];
      return v === undefined || v === null ? '' : String(v);
    }
    return m;
  });
}

const TEMPLATE_MISSING = Symbol('template-missing');

function interpolateValue(val, vars, inArray = false) {
  if (typeof val === 'string') {
    const whole = /^\{([a-zA-Z0-9_]+)\}$/.exec(val);
    if (whole) {
      const k = whole[1];
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        if (vars[k] === undefined || vars[k] === null || vars[k] === '') return TEMPLATE_MISSING;
        return vars[k];
      }
      return val;
    }
    return interpolateString(val, vars);
  }
  if (Array.isArray(val)) {
    const arr = [];
    for (const v of val) {
      const nv = interpolateValue(v, vars, true);
      if (nv === TEMPLATE_MISSING) continue;
      if (Array.isArray(nv) && nv.length === 0) continue;
      if (isObject(nv) && Object.keys(nv).length === 0) continue;
      arr.push(nv);
    }
    return arr;
  }
  if (isObject(val)) {
    const out = {};
    let hadMissing = false;
    for (const [k, v] of Object.entries(val)) {
      const nv = interpolateValue(v, vars, false);
      if (nv === TEMPLATE_MISSING) {
        hadMissing = true;
        continue;
      }
      if (Array.isArray(nv) && nv.length === 0) continue;
      if (isObject(nv) && Object.keys(nv).length === 0) continue;
      out[k] = nv;
    }
    if (inArray && hadMissing) return TEMPLATE_MISSING;
    return out;
  }
  return val;
}

function mapVideoSize(resolution, ratio) {
  const r = String(resolution || '720p').toLowerCase();
  const ar = String(ratio || '16:9');
  if (ar === '9:16') return r === '1080p' ? '1080x1920' : '720x1280';
  if (ar === '1:1') return r === '1080p' ? '1080x1080' : '720x720';
  return r === '1080p' ? '1920x1080' : '1280x720';
}

function isLoopbackUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const u = new URL(url.trim());
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0';
  } catch {
    return false;
  }
}

function isLocalOrPrivateUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const u = new URL(url.trim());
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.internal')) {
      return true;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (a === 10 || a === 127 || a === 0) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 169 && b === 254) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
    }
    if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
    return false;
  } catch {
    return false;
  }
}

function isRemotePublicUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return !isLocalOrPrivateUrl(url);
  } catch {
    return false;
  }
}

function clampVideoDuration(durationSec, profile) {
  let d = Number(durationSec);
  if (!Number.isFinite(d) || d <= 0) d = 5;
  const maxRaw = profile && (profile.maxDurationSec ?? profile.maxDuration ?? (Number(profile.duration) > 0 ? profile.duration : undefined));
  const maxAllowed = Number.isFinite(Number(maxRaw)) && Number(maxRaw) > 0 ? Number(maxRaw) : 10;
  const minRaw = profile && profile.minDurationSec;
  const minAllowed = Number.isFinite(Number(minRaw)) && Number(minRaw) > 0 ? Math.min(Number(minRaw), maxAllowed) : Math.min(4, maxAllowed);
  if (d > maxAllowed) d = maxAllowed;
  if (d < minAllowed) d = minAllowed;
  if (profile && Array.isArray(profile.supportedDurations) && profile.supportedDurations.length) {
    const valid = profile.supportedDurations.map(Number).filter((x) => Number.isFinite(x) && x > 0 && x <= maxAllowed).sort((a, b) => a - b);
    if (valid.length) {
      let best = valid[0];
      let bestDiff = Math.abs(d - best);
      for (const v of valid) {
        const diff = Math.abs(d - v);
        if (diff < bestDiff) {
          best = v;
          bestDiff = diff;
        }
      }
      return best;
    }
  }
  return Math.round(d);
}

function sanitizeVideoReference(profile, reference, opts) {
  const o = opts || {};
  if (o.noReference || !reference) {
    return { reference: null, imageUrl: '', allowDataUrl: false, degraded: false, degradeReason: '' };
  }
  const baseUrl = String((profile && profile.baseUrl) || '').trim();
  const isRemoteTarget = isRemotePublicUrl(baseUrl);
  const remoteRefUrl = typeof reference.remoteUrl === 'string' ? reference.remoteUrl.trim() : '';
  const localRefUrl = typeof reference.url === 'string' ? reference.url.trim() : '';
  const hasPublicRemoteRef = isRemotePublicUrl(remoteRefUrl);
  const provider = String((profile && profile.provider) || 'generic').toLowerCase();
  const explicitBase64Support = Boolean(
    profile && (
      profile.supportsBase64 === true ||
      profile.supportsDataUrl === true ||
      provider === 'openai' ||
      provider === 'sora' ||
      provider === 'openai-video'
    )
  );

  if (!isRemoteTarget) {
    // Local / intranet video service can reach local URLs or receive base64.
    return {
      reference,
      imageUrl: remoteRefUrl || localRefUrl || '',
      allowDataUrl: true,
      degraded: false,
      degradeReason: '',
    };
  }

  // Remote public video API: NEVER send loopback / private URLs!
  if (hasPublicRemoteRef) {
    return {
      reference,
      imageUrl: remoteRefUrl,
      allowDataUrl: explicitBase64Support,
      degraded: false,
      degradeReason: '',
    };
  }

  const refIsLocal = isLoopbackUrl(localRefUrl) || isLocalOrPrivateUrl(localRefUrl) || (!localRefUrl && !remoteRefUrl);
  if (refIsLocal) {
    if (explicitBase64Support && reference.buffer) {
      return {
        reference,
        imageUrl: '',
        allowDataUrl: true,
        degraded: false,
        degradeReason: '',
      };
    }
    return {
      reference: null,
      imageUrl: '',
      allowDataUrl: false,
      degraded: true,
      degradeReason: '远端视频模型无法访问本地回环首帧图片地址且未配置 supportsBase64/supportsDataUrl，已省略首帧图退化为文生视频',
    };
  }

  // reference.url itself is a public URL
  return {
    reference,
    imageUrl: isRemotePublicUrl(localRefUrl) ? localRefUrl : '',
    allowDataUrl: explicitBase64Support,
    degraded: false,
    degradeReason: '',
  };
}

function buildVideoRequestPayload(profile, vars, reference, opts) {
  const p = profile || {};
  const v = vars || {};
  const base = stripTrailingSlash(p.baseUrl);
  const model = String(p.model || '').trim();
  const key = String(p.apiKey || '').trim();
  const clampedDuration = clampVideoDuration(v.duration, p);
  const sanitized = sanitizeVideoReference(p, reference, opts);
  const effRef = sanitized.reference;
  const allowDataUrl = sanitized.allowDataUrl;

  const tplVars = {
    ...v,
    duration: clampedDuration,
    model,
    apiKey: key,
    resolutionUpper: String(v.resolution || '720p').toUpperCase().replace(/P$/, 'P'),
    imageUrl: sanitized.imageUrl || '',
    imageBase64: effRef && effRef.buffer && allowDataUrl ? effRef.buffer.toString('base64') : '',
    imageMime: effRef && effRef.mime && allowDataUrl ? effRef.mime : '',
    imageDataUrl:
      effRef && effRef.buffer && allowDataUrl
        ? `data:${effRef.mime || 'image/png'};base64,${effRef.buffer.toString('base64')}`
        : '',
  };

  const provider = String(p.provider || 'generic').toLowerCase();
  const isDirect = isObject(p.bodyTemplate) || provider === 'direct' || provider === 'custom';
  const defaultPath = isDirect ? '/v1/generate' : '/v1/videos/generations';
  const submitPath = interpolateString(p.submitPath || defaultPath, tplVars);
  let submitUrl = base ? `${base}${submitPath.startsWith('/') ? submitPath : '/' + submitPath}` : submitPath;
  if (!isDirect && p.apiKeyQueryParam && key && !submitUrl.includes(`${p.apiKeyQueryParam}=`)) {
    submitUrl += `${submitUrl.includes('?') ? '&' : '?'}${encodeURIComponent(p.apiKeyQueryParam)}=${encodeURIComponent(key)}`;
  }

  const tpl = isDirect
    ? (isObject(p.bodyTemplate) ? p.bodyTemplate : { prompt: '{prompt}', duration: '{duration}', aspect_ratio: '{ratio}' })
    : (isObject(p.submitBody) ? p.submitBody : DEFAULT_CONFIG.video.submitBody);
  let body = interpolateValue(tpl, tplVars);
  if (!isObject(body)) body = isDirect ? { prompt: v.prompt || '' } : {};
  if (isObject(p.extraBody)) {
    for (const [k, val] of Object.entries(p.extraBody)) {
      if (val !== undefined) {
        if (!isDirect || body[k] === undefined) body[k] = val;
      }
    }
  }
  const method = String(p.submitMethod || 'POST').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(p.headers || {}) };
  if (key && !headers.Authorization && !headers.authorization) headers.Authorization = `Bearer ${key}`;
  return {
    submitUrl,
    method,
    headers,
    body,
    tplVars,
    clampedDuration,
    sanitized,
  };
}

async function generateVideoOpenAI(ctx, profile, vars, reference, pollLog, opts) {
  const base = normalizeOpenAIBase(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const model = String(profile.model || '').trim();
  if (!model) throw new Error('视频模型名称未配置');
  const key = String(profile.apiKey || '').trim();
  const headers = { ...(profile.headers || {}) };
  if (key) headers.Authorization = `Bearer ${key}`;

  const clampedDuration = clampVideoDuration(vars && vars.duration, profile);
  const sanitized = sanitizeVideoReference(profile, reference, opts);
  const effRef = sanitized.reference;

  const fd = new FormData();
  fd.append('model', model);
  fd.append('prompt', vars.prompt || '');
  fd.append('seconds', String(clampedDuration));
  fd.append('size', profile.size || mapVideoSize(vars.resolution, vars.ratio));
  if (effRef && effRef.buffer) {
    const ext = extFromMime(effRef.mime || 'image/png');
    fd.append('input_reference', new Blob([effRef.buffer], { type: effRef.mime || 'image/png' }), `reference.${ext}`);
  }
  if (isObject(profile.extraBody)) {
    for (const [k, v] of Object.entries(profile.extraBody)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'object') fd.append(k, JSON.stringify(v));
      else fd.append(k, String(v));
    }
  }
  const h = { ...headers };
  delete h['Content-Type'];
  delete h['content-type'];
  let res = await fetch(`${base}/videos`, { method: 'POST', headers: h, body: fd });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`视频模型 HTTP ${res.status} ${t.slice(0, 500)}`);
  }
  let j = await res.json();
  pollLog && pollLog('submit', j);
  const statusOf = (o) => String((o && (o.status || o.state)) || '').toLowerCase();
  let id = j && (j.id || j.video_id || j.task_id);
  let status = statusOf(j);
  // direct url?
  const direct = findFirstPath(j, (profile.urlFields || DEFAULT_CONFIG.video.urlFields));
  if (direct) return downloadBuffer(direct, headers);

  const start = Date.now();
  const maxWait = Number(profile.maxWaitMs || 600000);
  const interval = Number(profile.pollIntervalMs || 3000);
  while (id) {
    if (['completed', 'complete', 'succeeded', 'success', 'done'].includes(status)) {
      const contentUrl = `${base}/videos/${encodeURIComponent(id)}/content`;
      const dl = await downloadBuffer(contentUrl, headers);
      return dl;
    }
    if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) {
      throw new Error(`视频生成失败: ${(j && j.error && (j.error.message || JSON.stringify(j.error))) || JSON.stringify(j).slice(0, 400)}`);
    }
    if (Date.now() - start > maxWait) throw new Error('视频生成超时');
    await new Promise((r) => setTimeout(r, interval));
    res = await fetch(`${base}/videos/${encodeURIComponent(id)}`, { headers: { ...headers } });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`视频状态查询 HTTP ${res.status} ${t.slice(0, 300)}`);
    }
    j = await res.json();
    pollLog && pollLog('poll', j);
    status = statusOf(j);
    const u = findFirstPath(j, (profile.urlFields || DEFAULT_CONFIG.video.urlFields));
    if (u && !['in_progress', 'queued', 'pending', 'processing', 'running'].includes(status)) return downloadBuffer(u, headers);
  }
  throw new Error('视频模型未返回任务 ID: ' + JSON.stringify(j).slice(0, 400));
}

async function generateVideoGeneric(ctx, profile, vars, reference, pollLog, opts) {
  const base = stripTrailingSlash(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const key = String(profile.apiKey || '').trim();
  const reqInfo = buildVideoRequestPayload(profile, vars, reference, opts);
  const { submitUrl, method, headers, body, tplVars, sanitized } = reqInfo;
  if (sanitized.degraded) {
    console.log('video generic reference degraded:', sanitized.degradeReason);
    if (opts && typeof opts.onDegrade === 'function') opts.onDegrade(sanitized.degradeReason);
  }
  const fetchOpts = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') fetchOpts.body = JSON.stringify(body);
  const res = await fetch(submitUrl, fetchOpts);
  const text = await res.text().catch(() => '');
  if (!res.ok) throw new Error(`视频模型 HTTP ${res.status} ${text.slice(0, 600)}`);
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    const t = text.trim();
    if (/^https?:\/\//.test(t)) return downloadBuffer(t, headers);
    throw new Error('视频模型返回非 JSON: ' + t.slice(0, 300));
  }
  pollLog && pollLog('submit', j);
  const urlFields = profile.urlFields || DEFAULT_CONFIG.video.urlFields;
  const idFields = profile.idFields || DEFAULT_CONFIG.video.idFields;
  const directUrl = findFirstPath(j, urlFields);
  const pollPath = String(profile.pollPath || '').trim();
  if (directUrl && !pollPath) return downloadBuffer(directUrl, headers);

  let id = findFirstPath(j, idFields);
  if (!id && directUrl) return downloadBuffer(directUrl, headers);
  if (!id && !pollPath) throw new Error('视频模型未返回视频地址或任务 ID: ' + JSON.stringify(j).slice(0, 400));

  const start = Date.now();
  const maxWait = Number(profile.maxWaitMs || 600000);
  const interval = Number(profile.pollIntervalMs || 3000);
  let cur = j;
  while (true) {
    if (pollPath) {
      if (!id && !directUrl) throw new Error('视频任务缺少 ID，无法轮询: ' + JSON.stringify(cur).slice(0, 300));
      const pvars = { ...tplVars, id: id || '' };
      let p = interpolateString(pollPath, pvars);
      let pollUrl = `${base}${p.startsWith('/') ? p : '/' + p}`;
      if (profile.apiKeyQueryParam && key && !pollUrl.includes(`${profile.apiKeyQueryParam}=`)) {
        pollUrl += `${pollUrl.includes('?') ? '&' : '?'}${encodeURIComponent(profile.apiKeyQueryParam)}=${encodeURIComponent(key)}`;
      }
      const pMethod = String(profile.pollMethod || 'GET').toUpperCase();
      const r = await fetch(pollUrl, { method: pMethod, headers: { ...headers } });
      const t = await r.text().catch(() => '');
      if (!r.ok) throw new Error(`视频状态查询 HTTP ${r.status} ${t.slice(0, 300)}`);
      try {
        cur = JSON.parse(t);
      } catch {
        throw new Error('视频状态查询返回非 JSON: ' + t.slice(0, 200));
      }
      pollLog && pollLog('poll', cur);
      // task id might only appear after first poll
      if (!id) id = findFirstPath(cur, idFields);
    }
    const u = findFirstPath(cur, urlFields || DEFAULT_CONFIG.video.urlFields);
    const sf = profile.statusField;
    const st = sf ? String(getByPath(cur, sf) || '').toLowerCase() : '';
    const successVals = (profile.successValues || DEFAULT_CONFIG.video.successValues).map((x) => String(x).toLowerCase());
    const failedVals = (profile.failedValues || DEFAULT_CONFIG.video.failedValues).map((x) => String(x).toLowerCase());
    if (failedVals.includes(st)) {
      const em = (cur && (cur.error || cur.message || (cur.data && cur.data.error))) || JSON.stringify(cur).slice(0, 400);
      throw new Error('视频生成失败: ' + (typeof em === 'string' ? em : JSON.stringify(em)));
    }
    if (u && (!sf || successVals.includes(st) || !st)) {
      let finalUrl = u;
      if (profile.resultUrlAppend) finalUrl += interpolateString(profile.resultUrlAppend, { ...tplVars, id: id || '' });
      return downloadBuffer(finalUrl, headers);
    }
    if (!pollPath) {
      if (u) return downloadBuffer(u, headers);
      throw new Error('视频模型未返回视频地址: ' + JSON.stringify(cur).slice(0, 400));
    }
    if (Date.now() - start > maxWait) throw new Error('视频生成超时');
    await new Promise((r) => setTimeout(r, interval));
  }
}

async function generateVideoDirect(ctx, profile, vars, reference, pollLog, opts) {
  const base = stripTrailingSlash(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const reqInfo = buildVideoRequestPayload(profile, vars, reference, opts);
  const { submitUrl: url, method, headers, body, tplVars, sanitized } = reqInfo;
  if (sanitized.degraded) {
    console.log('video direct reference degraded:', sanitized.degradeReason);
    if (opts && typeof opts.onDegrade === 'function') opts.onDegrade(sanitized.degradeReason);
  }
  const res = await fetch(url, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body),
  });
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) throw new Error(`视频模型 HTTP ${res.status} ${buf.toString('utf8').slice(0, 500)}`);
  if (ct.startsWith('video/')) return { buffer: buf, mime: ct };
  const txt = buf.toString('utf8').trim();
  if (txt.startsWith('{') || txt.startsWith('[')) {
    try {
      const j = JSON.parse(txt);
      pollLog && pollLog('submit', j);
      const u = findFirstPath(j, profile.urlFields || DEFAULT_CONFIG.video.urlFields);
      if (u) {
        let finalUrl = u;
        if (profile.resultUrlAppend) finalUrl += interpolateString(profile.resultUrlAppend, tplVars);
        return await downloadBuffer(finalUrl, headers);
      }
      const b64 = findFirstPath(j, ['video_base64', 'b64_json', 'data.video_base64']);
      if (b64) return { buffer: Buffer.from(b64, 'base64'), mime: 'video/mp4' };
      throw new Error('视频模型返回 JSON 但无视频地址: ' + txt.slice(0, 300));
    } catch (e) {
      if (e && /无视频地址/.test(e.message)) throw e;
    }
  }
  if (!buf.length) throw new Error('视频模型返回空响应');
  let mime = ct && ct !== 'application/octet-stream' ? ct : 'video/mp4';
  if (!mime.startsWith('video/')) mime = 'video/mp4';
  return { buffer: buf, mime };
}

async function generateVideo(ctx, cfg, vars, reference, pollLog, opts) {
  const profile = cfg.video || {};
  const provider = String(profile.provider || 'generic').toLowerCase();
  const clampedVars = { ...(vars || {}), duration: clampVideoDuration(vars && vars.duration, profile) };
  if (isObject(profile.bodyTemplate) || provider === 'direct' || provider === 'custom') {
    return generateVideoDirect(ctx, profile, clampedVars, reference, pollLog, opts);
  }
  if (provider === 'openai' || provider === 'sora' || provider === 'openai-video') {
    return generateVideoOpenAI(ctx, profile, clampedVars, reference, pollLog, opts);
  }
  return generateVideoGeneric(ctx, profile, clampedVars, reference, pollLog, opts);
}

/* -------------------------------------------------------------------------- */
/*                                HTTP server                                 */
/* -------------------------------------------------------------------------- */

function uploadPath(ctx, key) {
  const safe = String(key).replace(/^\/+/, '').replace(/\.\./g, '_');
  return path.join(ctx.uploadsDir, safe);
}

function mediaUrl(ctx, filename) {
  return `${ctx.baseUrl}/media/${encodeURIComponent(filename)}`;
}

function mediaFileFromUrl(ctx, url) {
  const loc = localUrlToBuffer(url);
  if (!loc) return null;
  if (!loc.pathname.startsWith('/media/')) return null;
  return path.join(ctx.mediaDir, path.basename(decodeURIComponent(loc.pathname.slice(7))));
}

function saveMedia(ctx, buffer, mime, prefix) {
  ensureDir(ctx.mediaDir);
  const ext = extFromMime(mime);
  const name = `${prefix || 'media'}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(ctx.mediaDir, name), buffer);
  return { url: mediaUrl(ctx, name), mime: mime || mimeFromExt(name), filename: name };
}

function getModels(cfg) {
  const models = cfg && cfg.text && Array.isArray(cfg.text.models) ? cfg.text.models : null;
  if (models && models.length) {
    return models.map((m, i) => ({
      id: m.id !== undefined ? m.id : i + 1,
      model_slug: m.model_slug || m.slug || `model-${i + 1}`,
      model_name: m.model_name || m.name || m.model || `Model ${i + 1}`,
      description: m.description || m.model || '',
      avatar_url: m.avatar_url || '',
      vision: m.vision !== undefined ? !!m.vision : true,
      reasoning: m.reasoning !== undefined ? !!m.reasoning : true,
    }));
  }
  return DEFAULT_MODELS.map((m) => ({ ...m }));
}

function getAgents(cfg) {
  const imageModelName = (cfg.image && cfg.image.model) || 'Seedream 5 Flash';
  const videoModelName = (cfg.video && cfg.video.model) || 'HappyWan';
  const imageModels = [
    { key: 'seedream5_flash', name: imageModelName, fullName: imageModelName, credits: 1 },
  ];
  const videoOptions = {
    models: [
      {
        key: 'happywan',
        name: videoModelName,
        fullName: videoModelName,
        credits: 1,
        ratios: ['16:9', '9:16', '1:1'],
        quotes: [
          { resolution: '720p', durationSec: 5, credits: 1 },
          { resolution: '1080p', durationSec: 5, credits: 2 },
          { resolution: '720p', durationSec: 10, credits: 2 },
          { resolution: '1080p', durationSec: 10, credits: 3 },
        ],
      },
    ],
    defaults: { ratio: '16:9', resolution: '720p', durationSec: 5 },
    ratios: ['16:9', '9:16', '1:1'],
    videoModel: { key: 'happywan', name: videoModelName, fullName: videoModelName },
    version: 'local-v1',
  };
  return [
    {
      id: 101,
      slug: 'image',
      name: 'VicVic Image',
      description: '用自然语言和一张参考图生成、编辑图片。',
      avatar_url: '',
      imageModels,
      videoOptions,
    },
    {
      id: 102,
      slug: 'video',
      name: 'VicVic Video',
      description: '用自然语言生成短视频，可附一张参考图。',
      avatar_url: '',
      imageModels,
      videoOptions,
    },
    { id: 103, slug: 'ppt', name: 'VicVic PPT', description: '从一个主题生成整套幻灯片。', avatar_url: '' },
    { id: 104, slug: 'baiban', name: 'VicVic Baiban', description: '绘制流程图、架构图和思维导图。', avatar_url: '' },
    { id: 105, slug: 'hyperframes', name: 'VicVic HyperFrames', description: '制作可编辑的 HTML 动画。', avatar_url: '' },
    {
      id: 106,
      slug: 'drama',
      name: 'VicVic Drama',
      description: '把剧本拍成有对白的竖屏短剧。',
      avatar_url: '',
      imageModels,
      videoOptions,
    },
  ];
}

function createDb(dbPath) {
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(dbPath, 'utf8')) || {};
  } catch {
    data = {};
  }
  data.conversations = isObject(data.conversations) ? data.conversations : {};
  data.aiHistory = isObject(data.aiHistory) ? data.aiHistory : {};
  data.agentHistory = isObject(data.agentHistory) ? data.agentHistory : {};
  data.uploads = isObject(data.uploads) ? data.uploads : {};
  data.profile = isObject(data.profile) ? data.profile : {};
  data.deletedConversations = isObject(data.deletedConversations) ? data.deletedConversations : {};
  data.dramas = isObject(data.dramas) ? data.dramas : {};
  data.groups = isObject(data.groups) ? data.groups : {};
  data.bots = isObject(data.bots) ? data.bots : {};
  data.friends = isObject(data.friends) ? data.friends : {};
  data.humans = isObject(data.humans) ? data.humans : {};
  data.imMessages = isObject(data.imMessages) ? data.imMessages : {};
  data.dramaSessions = isObject(data.dramaSessions) ? data.dramaSessions : {};
  data.dramaPrefs = isObject(data.dramaPrefs) ? data.dramaPrefs : {};
  const save = (strict = false) => {
    try {
      ensureDir(path.dirname(dbPath));
      const tmp = dbPath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, dbPath);
    } catch (e) {
      if (strict) throw Error('本机保存失败，已中断');
      console.log('offline backend: save db failed', e);
    }
  };
  return { data, save };
}

function buildProfile(ctx, cfg) {
  const name = ctx.db.data.profile.name || (cfg.profile && cfg.profile.name) || 'Local User';
  const email = ctx.db.data.profile.email || (cfg.profile && cfg.profile.email) || 'local@local.test';
  const username = ctx.db.data.profile.username || (cfg.profile && cfg.profile.username) || 'local';
  const avatar = ctx.db.data.profile.avatar || `${ctx.baseUrl}/avatar.svg`;
  return {
    user_item_id: 'local-user-0001',
    user_info_id: 'local-user-0001',
    user_info_email: email,
    user_info_name: name,
    user_info_username: username,
    user_info_avatar: avatar,
    user_info_welcome_message: 'Hello from local',
  };
}

function upsertConversation(db, cfg, convType, targetId, opts = {}) {
  const key = `${convType}:${targetId}`;
  let rec = db.data.conversations[key];
  if (!rec) {
    rec = {
      convType,
      targetId: String(targetId),
      lastMessage: '',
      lastTime: Date.now(),
      pinned: false,
      muted: false,
      unread: 0,
      clearedAt: null,
      deletedAt: null,
    };
    db.data.conversations[key] = rec;
  }
  if (opts.touch) {
    if (opts.lastMessage !== undefined) rec.lastMessage = String(opts.lastMessage || '').slice(0, 200);
    rec.lastTime = opts.lastTime || Date.now();
  }
  if (opts.pinned !== undefined) rec.pinned = !!opts.pinned;
  if (opts.muted !== undefined) rec.muted = !!opts.muted;
  db.save();
  return rec;
}

function conversationRow(ctx, cfg, rec, models, agents) {
  if (rec.convType === 'ai') {
    const m = models.find((x) => String(x.id) === String(rec.targetId));
    return {
      conv_type: 'ai',
      target_id: String(rec.targetId),
      display_name: (m && m.model_name) || rec.targetId,
      display_avatar: (m && m.avatar_url) || '',
      model_slug: (m && m.model_slug) || '',
      model_desc: (m && m.description) || '',
      model_vision: !!(m && m.vision),
      model_reasoning: !!(m && m.reasoning),
      last_message: rec.lastMessage || '',
      last_time: rec.lastTime || 0,
      unread: rec.unread || 0,
      muted: !!rec.muted,
      pinned: !!rec.pinned,
      cleared_at: rec.clearedAt || null,
    };
  }
  if (rec.convType === 'agent') {
    const a = agents.find((x) => String(x.id) === String(rec.targetId));
    return {
      conv_type: 'agent',
      target_id: String(rec.targetId),
      agent_slug: (a && a.slug) || '',
      display_name: (a && a.name) || rec.targetId,
      display_avatar: (a && a.avatar_url) || '',
      last_message: rec.lastMessage || '',
      last_time: rec.lastTime || 0,
      unread: rec.unread || 0,
      muted: !!rec.muted,
      pinned: !!rec.pinned,
      cleared_at: rec.clearedAt || null,
    };
  }
  return null;
}

function normalizeHistoryMessage(msg) {
  const out = {
    id: String(msg.id || randomId('m')),
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
    created_at: msg.created_at || new Date().toISOString(),
  };
  if (msg.meta && isObject(msg.meta) && Object.keys(msg.meta).length) out.meta = msg.meta;
  return out;
}

function agentCatalog(cfg, kind) {
  const base = (cfg && cfg.text && cfg.text.model) || '';
  const label = (kind === 'motion' ? '动效' : kind === 'ppt' ? '幻灯片' : '白板') + (base ? ' · ' + base : '（本地）');
  return {
    options: [
      {
        key: 'local',
        name: label,
        fullName: label,
        fullCredits: 0,
        dueCredits: 0,
        charged: false,
        holdCredits: 0,
        quoteId: 'local-quote',
      },
    ],
    selectedKey: 'local',
    covered: true,
    busy: false,
    projectId: 'local-project-1',
    revision: 1,
  };
}

function dramaCatalog(cfg, model) {
  const imageName = (cfg.image && cfg.image.model) || 'Seedream 5 Flash';
  const videoName = (cfg.video && cfg.video.model) || 'HappyWan';
  return {
    options: [
      {
        key: 'local',
        name: videoName,
        fullName: videoName,
        holdCredits: 0,
        tariffVersion: 'local',
        charged: false,
      },
    ],
    selectedKey: 'local',
    imageOptions: {
      projectId: null,
      models: [{ key: 'seedream5_flash', name: imageName, fullName: imageName, credits: 1 }],
      selectedKey: 'seedream5_flash',
    },
    videoModels: [{ key: 'happywan', name: videoName, fullName: videoName, credits: 1 }],
    busy: false,
    model: model || undefined,
  };
}


function profileReady(profile) {
  if (!profile || !profile.baseUrl || !profile.model) return false;
  try {
    const u = new URL(String(profile.baseUrl));
    if (u.hostname === 'api.example.com') return false;
    if (u.hostname === 'api.openai.com' && !String(profile.apiKey || '').trim()) return false;
    return true;
  } catch {
    return !!String(profile.baseUrl).trim();
  }
}

function slugifyAscii(s, fallback) {
  const v = String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return v || fallback;
}

function parseJsonLoose(text) {
  if (!text) return null;
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(t);
  } catch {}
  // find first balanced {...}
  const start = t.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(t.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

async function completeTextModel(ctx, profile, messages, opts) {
  let text = '';
  const o = opts || {};
  await runTextModel(ctx, profile, messages, o, (type, c) => {
    if (type === 'token') text += c;
  }, o.signal);
  return text;
}

async function buildDramaPlan(ctx, cfg, message, profileId) {
  const profile = resolveTextProfile(cfg, profileId);
  const shotCount = Math.max(1, Math.min(6, Number(cfg.drama && cfg.drama.shots) || 2));
  let storyInput = String(message || '');
  if (storyInput.length > 60000) storyInput = storyInput.slice(0, 60000) + '\n\n（后续内容略，本方案只策划开篇第一章）';
  let plan = null;
  if (profileReady(profile)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 180000);
      try {
        const prompt =
          '你是短剧编剧兼导演。根据用户提供的梗概，策划一部竖屏短剧（9:16），只输出严格 JSON（不要 markdown 代码块，不要解释），格式如下：\n' +
          '{\n' +
          '  "title": "短剧标题",\n' +
          '  "genre": "题材类型",\n' +
          '  "synopsis": "故事简介（100字内）",\n' +
          '  "style": "整体美术风格与画面质感描述",\n' +
          '  "setting": "世界观/场景设定描述",\n' +
          '  "characters": [{"name":"角色名","bio":"角色小传","appearance":"外貌与服装描述"}],\n' +
          '  "scenes": [{"name":"场景名","description":"场景设定与氛围","imagePrompt":"场景关键帧提示词"}],\n' +
          '  "shots": [{"title":"镜头标题","script":"画面/对白/旁白脚本","imagePrompt":"用于生成关键帧的画面提示词（英文或中文均可，场景、人物、构图、光线、风格）","videoPrompt":"用于生成视频的动态描述（人物动作、镜头运动、节奏）","durationSec":5}]\n' +
          '}\n' +
          '要求：本方案只策划开篇第一章（第001章）的内容；如果用户提供的是整本小说或多章正文，不要跳选后续章节的高潮、人物或事件；characters 为开篇有依据的人物，不限人数，全书另行提取；scenes 1-3 个；shots 恰好 ' + shotCount + ' 个；每个 durationSec 为 5 或 10；所有字段使用简体中文（提示词可包含英文关键词）。\n' +
          '用户梗概：\n' + storyInput;
        const reply = await completeTextModel(ctx, profile, [{ role: 'user', content: prompt }], { signal: ctrl.signal });
        const parsed = parseJsonLoose(reply);
        if (parsed && typeof parsed === 'object') plan = parsed;
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      console.log('drama plan text model failed:', e && e.message ? e.message : e);
    }
  }
  if (!plan) plan = {};
  const baseTitle = String(plan.title || message.slice(0, 16) || '未命名短剧').trim();
  const charsIn = Array.isArray(plan.characters) ? plan.characters : [];
  const characters = [];
  for (let i = 0; i < Math.max(1, charsIn.length); i++) {
    const c = charsIn[i] || {};
    const name = String(c.name || (i === 0 ? '主角' : '配角' + (i + 1))).trim();
    characters.push({
      name,
      bio: String(c.bio || '本剧主要角色。'),
      appearance: String(c.appearance || c.name || '年轻东亚面孔，现代日常服装'),
    });
  }
  const shotsIn = Array.isArray(plan.shots) ? plan.shots : [];
  const shots = [];
  for (let i = 0; i < shotCount; i++) {
    const s = shotsIn[i] || {};
    const dur = Number(s.durationSec) === 10 ? 10 : 5;
    shots.push({
      title: String(s.title || `镜头 ${i + 1}`),
      script: String(s.script || `${message}（镜头 ${i + 1}）`),
      imagePrompt: String(s.imagePrompt || `${baseTitle}，${s.script || message}，竖屏电影感画面`),
      videoPrompt: String(s.videoPrompt || `${s.script || message}，自然动作，镜头缓慢推进`),
      durationSec: dur,
    });
  }
  const scenesIn = Array.isArray(plan.scenes) ? plan.scenes : [];
  const scenes = [];
  for (let i = 0; i < Math.min(4, Math.max(1, scenesIn.length)); i++) {
    const sc = scenesIn[i] || {};
    scenes.push({
      name: String(sc.name || ('场景 ' + (i + 1))),
      description: String(sc.description || plan.setting || message.slice(0, 80)),
      imagePrompt: String(sc.imagePrompt || `${baseTitle}，${sc.description || plan.setting || message.slice(0, 60)}，竖屏电影感场景`),
    });
  }
  if (!scenes.length) {
    scenes.push({
      name: '主场景',
      description: String(plan.setting || '现代都市，生活化场景'),
      imagePrompt: `${baseTitle}，${plan.setting || '现代都市'}，竖屏电影感场景`,
    });
  }
  return {
    title: baseTitle,
    genre: String(plan.genre || '剧情短片'),
    synopsis: String(plan.synopsis || message.slice(0, 300)),
    style: String(plan.style || '电影感竖屏短剧，真实光影，高质感画面'),
    setting: String(plan.setting || '现代都市，生活化场景'),
    characters,
    scenes,
    shots,
  };
}

function syncDramaSections(project) {
  const groupBy = (items) => {
    const map = new Map();
    for (const a of items || []) {
      const k = a.groupKey || 'default';
      if (!map.has(k)) map.set(k, { groupKey: k, episodes: [], count: 0 });
      const g = map.get(k);
      g.count++;
      if (a.episode && !g.episodes.includes(a.episode)) g.episodes.push(a.episode);
    }
    const arr = [...map.values()];
    for (const g of arr) g.episodes.sort((a, b) => a - b);
    return arr;
  };
  const assets = project.assets || {};
  const charGroups = (project.characters || []).filter(c=>!c.mergedInto).map((c) => {
    const list = (assets.character || []).filter((a) => a.groupKey === c.slug);
    return { groupKey: c.slug, episodes: [1], count: list.length || 1 };
  });
  const imageGroups = groupBy(assets.image);
  const clipGroups = groupBy(assets.clip);
  const cutGroups = groupBy(assets.cut);
  project.sections = [
    { section: 'story', count: (project.docs && project.docs.story ? project.docs.story.length : 0), groups: [{ groupKey: 'story', episodes: [1], count: 1 }] },
    { section: 'script', count: (project.docs && project.docs.script ? project.docs.script.length : 0), groups: [{ groupKey: 'script', episodes: [1], count: 1 }] },
    { section: 'character', count: charGroups.length, groups: charGroups },
    { section: 'image', count: (assets.image || []).length, groups: imageGroups },
    { section: 'clip', count: (assets.clip || []).length, groups: clipGroups },
    { section: 'cut', count: (assets.cut || []).length, groups: cutGroups },
  ];
  project.totalDurationMs = (assets.cut || []).reduce((n, a) => n + (Number(a.durationMs) || 0), 0);
}

function normalizeDramaStepKey(stage) {
  const s = String(stage || '').trim().toLowerCase();
  if (s === 'keyframes' || s === 'keyframe' || s === 'image') return 'shots';
  if (s === 'character') return 'characters';
  if (s === 'clip') return 'video';
  return s;
}

function recordDramaError(project, stage, assetId, message) {
  if (!project) return;
  if (!Array.isArray(project.recentErrors)) project.recentErrors = [];
  const msg = String(message || '未知错误').slice(0, 400);
  project.recentErrors.unshift({
    stage: normalizeDramaStepKey(stage),
    assetId: String(assetId || ''),
    message: msg,
    at: new Date().toISOString(),
  });
  if (project.recentErrors.length > 10) {
    project.recentErrors = project.recentErrors.slice(0, 10);
  }
}

function computeDramaAssetSummary(sess, project) {
  const plan = (sess && sess.plan) || null;
  const docs = (project && project.docs) || {};
  const assets = (project && project.assets) || {};
  const storyReady = Boolean(
    (Array.isArray(docs.story) && docs.story.some((d) => d && d.status !== 'failed')) ||
    (plan && (plan.title || plan.synopsis))
  );
  const scriptReady = Boolean(
    (Array.isArray(docs.script) && docs.script.some((d) => d && d.content && d.status !== 'failed')) ||
    (plan && (plan.episodeScript || plan.scriptText))
  );
  const styleReady = Boolean(
    (project && project.settings && project.settings.style) ||
    (plan && plan.style)
  );

  const charAssets = Array.isArray(assets.character) ? assets.character : [];
  const charTotal = charAssets.length || (plan && Array.isArray(plan.characters) ? plan.characters.length : 0);
  const charReady = charAssets.filter((a) => a && a.url && a.status !== 'failed').length;
  const charFailed = charAssets.filter((a) => a && a.status === 'failed').length;

  const scenesList = (plan && Array.isArray(plan.scenes) && plan.scenes.length)
    ? plan.scenes
    : (project && Array.isArray(project.scenes) ? project.scenes : []);
  const scenesTotal = scenesList.length;
  const scenesReady = scenesList.filter((s) => s && (s.name || s.description)).length;

  const shotDefs = (project && Array.isArray(project.shots) && project.shots.length)
    ? project.shots
    : (plan && Array.isArray(plan.shots) ? plan.shots : []);
  const imgAssets = Array.isArray(assets.image) ? assets.image : [];
  const shotsTotal = Math.max(shotDefs.length, imgAssets.length);
  const shotsReady = imgAssets.filter((a) => a && a.url && a.status !== 'failed').length;
  const shotsFailed = imgAssets.filter((a) => a && a.status === 'failed').length;

  const clipAssets = Array.isArray(assets.clip) ? assets.clip : [];
  const videoTotal = Math.max(shotDefs.length, clipAssets.length);
  const videoReady = clipAssets.filter((a) => a && a.url && a.status !== 'failed').length;
  const videoFailed = clipAssets.filter((a) => a && a.status === 'failed').length;

  const cutAssets = Array.isArray(assets.cut) ? assets.cut : [];
  const cutTotal = Math.max(shotDefs.length, cutAssets.length);
  const cutReady = cutAssets.filter((a) => a && a.url && a.status !== 'failed').length;
  const cutFailed = cutAssets.filter((a) => a && a.status === 'failed').length;

  const hasSessionOrProject = Boolean(plan || project);
  const coverReady = Boolean(
    project &&
    project.coverUrl &&
    project.coverStatus !== 'failed' &&
    (project.coverGenerated === true || (sess && sess.stage === 'done'))
  );
  const coverFailed = Boolean(project && project.coverStatus === 'failed');

  return {
    story: { ready: storyReady ? 1 : 0, total: hasSessionOrProject ? 1 : 0, failed: 0 },
    script: { ready: scriptReady ? 1 : 0, total: hasSessionOrProject ? 1 : 0, failed: 0 },
    style: { ready: styleReady ? 1 : 0, total: hasSessionOrProject ? 1 : 0, failed: 0 },
    characters: { ready: charReady, total: charTotal, failed: charFailed },
    roleStudio: roleStudio.summary(project),
    scenes: { ready: scenesReady, total: scenesTotal, failed: 0 },
    shots: { ready: shotsReady, total: shotsTotal, failed: shotsFailed },
    video: { ready: videoReady, total: videoTotal, failed: videoFailed },
    cut: { ready: cutReady, total: cutTotal, failed: cutFailed },
    cover: { ready: coverReady ? 1 : 0, total: hasSessionOrProject ? 1 : 0, failed: coverFailed ? 1 : 0 },
  };
}

function createDramaProject(cfg, plan, prompt) {
  const id = 'drama_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const now = Date.now();
  const characters = (plan.characters || []).map((c, i) => ({
    slug: 'char-' + (i + 1) + '-' + slugifyAscii(c.name, 'role'),
    name: c.name,
    bio: c.bio,
    appearance: c.appearance,
  }));
  const scenes = Array.isArray(plan.scenes) ? clone(plan.scenes) : [];
  const shots = (plan.shots || []).map((s, i) => ({
    id: 'shot-' + (i + 1),
    index: i + 1,
    title: s.title,
    script: s.script,
    imagePrompt: s.imagePrompt,
    videoPrompt: s.videoPrompt,
    durationSec: s.durationSec,
  }));
  const storyContent =
    '# ' + plan.title + '\n\n' +
    '**类型**：' + plan.genre + '\n\n' +
    '## 故事简介\n\n' + plan.synopsis + '\n\n' +
    '## 人物\n\n' + characters.map((c) => '- **' + c.name + '**：' + c.bio).join('\n') + '\n';
  const episodeScript = plan.episodeScript || plan.scriptText || '';
  const scriptContent = episodeScript
    ? '# 剧本 · ' + plan.title + '\n\n' + episodeScript
    : '# 剧本 · ' + plan.title + '\n\n' +
      '## 世界观 / 场景设定\n\n' + plan.setting + '\n\n' +
      shots.map((s) => '## 第 ' + s.index + ' 镜 · ' + s.title + '\n\n' + s.script + '\n\n（时长约 ' + s.durationSec + ' 秒）\n').join('\n');
  const project = {
    id,
    modelPrefs: Scope.current()?.defaults,
    sourceText: String(prompt || ''),
    title: plan.title,
    genre: plan.genre,
    synopsis: plan.synopsis,
    coverUrl: '',
    coverThumbUrl: '',
    coverGenerated: false,
    coverStatus: 'pending',
    episodeCount: 1,
    totalDurationMs: 0,
    createdAt: now,
    updatedAt: now,
    generating: false,
    generatingStep: '',
    recentErrors: [],
    settings: { style: plan.style, setting: plan.setting },
    characters,
    scenes,
    shots,
    docs: {
      story: [{ id: id + '-story', title: '故事大纲', content: storyContent, status: 'ready', episode: 1 }],
      script: [{ id: id + '-script', title: '剧本 · 第 1 集', content: scriptContent, status: 'ready', episode: 1 }],
    },
    assets: {
      character: characters.map((c) => ({
        id: id + '-char-' + c.slug,
        section: 'character',
        groupKey: c.slug,
        title: c.name,
        url: '',
        thumbUrl: '',
        width: 1024,
        height: 1024,
        status: 'pending',
        errorMsg: '',
        episode: 1,
        meta: { view: 'front', name: c.name, bio: c.bio, prompt: c.appearance },
      })),
      image: [],
      clip: [],
      cut: [],
    },
  };
  syncDramaSections(project);
  return project;
}

function ensureDramaProjectForSession(db, cfg, sess) {
  if (!sess) return null;
  if(sess.recovered&&db.data.dramas[sess.projectId])return db.data.dramas[sess.projectId];
  const plan = normalizeDramaPlan(sess.plan || {}, sess.sourceText, (sess.plan && sess.plan.shots && sess.plan.shots.length) || Number(cfg.drama && cfg.drama.shots) || 2);
  plan.episodeScript = (sess.plan && (sess.plan.episodeScript || sess.plan.scriptText)) || '';
  plan.scenes = (sess.plan && Array.isArray(sess.plan.scenes) && sess.plan.scenes.length) ? sess.plan.scenes : plan.scenes;

  const existing = sess.projectId && db.data.dramas ? db.data.dramas[sess.projectId] : null;
  if (!existing) {
    const project = createDramaProject(cfg, plan, sess.sourceText);
    db.data.dramas[project.id] = project;
    sess.projectId = project.id;
    sess.updatedAt = Date.now();
    db.save();
    return project;
  }

  // Sync updated plan details into existing project while preserving ready generated assets!
  const oldChars = Array.isArray(existing.assets && existing.assets.character) ? existing.assets.character : [];
  const nextCharacters = plan.characters.map((c, i) => ({
    slug: 'char-' + (i + 1) + '-' + slugifyAscii(c.name, 'role'),
    name: c.name,
    bio: c.bio,
    appearance: c.appearance,
  }));
  const nextCharAssets = nextCharacters.map((c) => {
    const prev = oldChars.find((a) => a && (a.groupKey === c.slug || a.title === c.name || (a.meta && a.meta.name === c.name)));
    if (prev) {
      return {
        ...prev,
        id: existing.id + '-char-' + c.slug,
        groupKey: c.slug,
        title: c.name,
        meta: { ...(prev.meta || {}), view: 'front', name: c.name, bio: c.bio, prompt: c.appearance },
      };
    }
    return {
      id: existing.id + '-char-' + c.slug,
      section: 'character',
      groupKey: c.slug,
      title: c.name,
      url: '',
      thumbUrl: '',
      width: 1024,
      height: 1024,
      status: 'pending',
      errorMsg: '',
      episode: 1,
      meta: { view: 'front', name: c.name, bio: c.bio, prompt: c.appearance },
    };
  });

  const nextShots = plan.shots.map((s, i) => ({
    id: 'shot-' + (i + 1),
    index: i + 1,
    title: s.title,
    script: s.script,
    imagePrompt: s.imagePrompt,
    videoPrompt: s.videoPrompt,
    durationSec: s.durationSec,
  }));

  existing.title = plan.title;
  existing.genre = plan.genre;
  existing.synopsis = plan.synopsis;
  existing.settings = { style: plan.style, setting: plan.setting };
  if (!existing.studio) existing.characters = nextCharacters;
  if (!existing.sourceText && sess.sourceText) existing.sourceText = sess.sourceText;
  existing.scenes = clone(plan.scenes || []);
  existing.shots = nextShots.map(sh=>({...existing.shots?.find(x=>x.id===sh.id),...sh}));
  if (!existing.assets) existing.assets = { character: [], image: [], clip: [], cut: [] };
  if (!existing.studio) existing.assets.character = nextCharAssets;
  else {
    roleStudio.projectRoster(existing,sess);
    roleStudio.checkShots(existing);
  }
  if (!Array.isArray(existing.assets.image)) existing.assets.image = [];
  if (!Array.isArray(existing.assets.clip)) existing.assets.clip = [];
  if (!Array.isArray(existing.assets.cut)) existing.assets.cut = [];
  if (!Array.isArray(existing.recentErrors)) existing.recentErrors = [];

  const storyContent =
    '# ' + plan.title + '\n\n' +
    '**类型**：' + plan.genre + '\n\n' +
    '## 故事简介\n\n' + plan.synopsis + '\n\n' +
    '## 人物\n\n' + nextCharacters.map((c) => '- **' + c.name + '**：' + c.bio).join('\n') + '\n';
  const episodeScript = plan.episodeScript || '';
  const scriptContent = episodeScript
    ? '# 剧本 · ' + plan.title + '\n\n' + episodeScript
    : '# 剧本 · ' + plan.title + '\n\n' +
      '## 世界观 / 场景设定\n\n' + plan.setting + '\n\n' +
      nextShots.map((s) => '## 第 ' + s.index + ' 镜 · ' + s.title + '\n\n' + s.script + '\n\n（时长约 ' + s.durationSec + ' 秒）\n').join('\n');
  if(existing.episodeCount>1){syncDramaSections(existing);db.save();return existing;}
  existing.docs = {
    story: [{ id: existing.id + '-story', title: '故事大纲', content: storyContent, status: 'ready', episode: 1 }],
    script: [{ id: existing.id + '-script', title: '剧本 · 第 1 集', content: scriptContent, status: 'ready', episode: 1 }],
  };
  existing.updatedAt = Date.now();
  syncDramaSections(existing);
  db.save();
  return existing;
}

async function generateDramaCharacters(ctxOrCfg, cfgOrProject, projectOrOpts, maybeOpts) {
  let ctx = ctxOrCfg;
  let cfg = cfgOrProject;
  let project = projectOrOpts;
  let opts = maybeOpts || {};
  if (!(ctxOrCfg && ctxOrCfg.db && ctxOrCfg.mediaDir)) {
    // Support 3-arg form: generateDramaCharacters(cfg, project, opts)
    cfg = ctxOrCfg;
    project = cfgOrProject;
    opts = projectOrOpts || {};
    ctx = opts.ctx || { db: { data: {}, save() {} }, mediaDir: '', baseUrl: '' };
  }
  if (!project) return { generated: [], skipped: [], failed: [], total: 0, readyCount: 0, notFound: true };
  const db = ctx.db;
  const o = opts || {};
  const manageGen = o.manageGenerating !== false;
  const save = () => {
    project.updatedAt = Date.now();
    syncDramaSections(project);
    db.save();
  };
  if (!project.assets) project.assets = { character: [], image: [], clip: [], cut: [] };
  if (!Array.isArray(project.assets.character)) project.assets.character = [];
  if (!Array.isArray(project.recentErrors)) project.recentErrors = [];

  const prefs = getDramaPrefs(db, cfg);
  const imageProfile = resolveImageProfile(cfg, o.imageModelKey || prefs.imageModelKey);
  const cfgImage = { ...cfg, image: imageProfile };
  const imageReady = profileReady(imageProfile);

  const allChars = Array.isArray(project.characters) && project.characters.length
    ? project.characters.filter(c => !c.mergedInto)
    : project.assets.character.map((a) => ({
        slug: a.groupKey,
        name: a.title || (a.meta && a.meta.name) || '角色',
        bio: (a.meta && a.meta.bio) || '',
        appearance: (a.meta && a.meta.prompt) || a.title || '',
      }));

  const targetName = String(o.targetName || o.name || '').trim();
  const targetGroupKey = String(o.groupKey || '').trim();
  const isTargeted = Boolean(targetName || targetGroupKey);
  const force = isTargeted ? o.force !== false : o.force === true;

  const targets = isTargeted
    ? allChars.filter((c) => {
        if (targetGroupKey && c.slug === targetGroupKey) return true;
        if (targetName) {
          const cn = String(c.name || '').trim();
          return cn === targetName;
        }
        return false;
      })
    : allChars;

  if (isTargeted && targets.length !== 1) {
    return {
      generated: [],
      skipped: [],
      failed: [],
      total: allChars.length,
      readyCount: project.assets.character.filter((a) => a && a.url && a.status !== 'failed').length,
      notFound: true,
    };
  }

  const generated = [];
  const skipped = [];
  const failed = [];

  if (manageGen) {
    project.generating = true;
    project.generatingStep = 'characters';
    save();
  }

  try {
    for (const c of targets) {
      let asset = project.assets.character.find((a) => a && a.groupKey === c.slug);
      if (!asset) {
        asset = {
          id: project.id + '-char-' + c.slug,
          section: 'character',
          groupKey: c.slug,
          title: c.name,
          url: '',
          thumbUrl: '',
          width: 1024,
          height: 1024,
          status: 'pending',
          errorMsg: '',
          episode: 1,
          meta: { view: 'front', name: c.name, bio: c.bio, prompt: c.appearance },
        };
        project.assets.character.push(asset);
      }

      if (!force && asset.url && asset.status === 'ready') {
        skipped.push({ slug: c.slug, name: c.name, url: asset.url });
        continue;
      }

      if (!imageReady) {
        const msg = '图片模型未配置或不可用';
        if (!asset.url) asset.status = 'failed';
        asset.errorMsg = msg;
        recordDramaError(project, 'characters', asset.id, msg);
        failed.push({ slug: c.slug, name: c.name, error: msg });
        save();
        continue;
      }

      try {
        const prompt =
          '角色定妆照，' + c.name + '，' + (c.appearance || c.name) + '。' +
          (project.settings && project.settings.style ? project.settings.style + '。' : '') +
          '竖屏短剧人物设定图，半身，干净背景，高清细腻';
        const ref = roleStudio.legacyReference(ctx,project,c,cfgImage);
        const out = await generateImage(ctx, cfgImage, prompt, ref, AbortSignal.timeout(120000));
        const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-char');
        roleStudio.capture(ctx, project, c, saved, out, ref, cfgImage);
        asset = project.assets.character.find(a=>a.groupKey===c.slug);
        asset.url = saved.url;
        asset.thumbUrl = saved.url;
        asset.mimeType = saved.mime;
        asset.remoteUrl = out.remoteUrl || '';
        asset.status = 'ready';
        asset.errorMsg = '';
        if (!project.coverUrl) {
          project.coverUrl = saved.url;
          project.coverThumbUrl = saved.url;
        }
        generated.push({ slug: c.slug, name: c.name, url: saved.url });
        save();
      } catch (e) {
        const errMsg = e && e.message ? e.message : String(e);
        console.log('drama character image failed:', errMsg);
        if (!asset.url) asset.status = 'failed';
        asset.errorMsg = errMsg;
        recordDramaError(project, 'characters', asset.id, errMsg);
        failed.push({ slug: c.slug, name: c.name, error: errMsg });
        save();
      }
    }
  } finally {
    if (manageGen) {
      project.generating = false;
      project.generatingStep = '';
      save();
    }
  }

  return {
    generated,
    skipped,
    failed,
    total: allChars.length,
    readyCount: project.assets.character.filter((a) => a && a.url && a.status !== 'failed').length,
    notFound: false,
  };
}

async function generateSingleDramaKeyframe(ctx, cfg, project, targetQuery) {
  if (!project || !Array.isArray(project.shots) || !project.shots.length) {
    return { ok: false, error: '当前项目暂无分镜定义' };
  }
  const db = ctx.db;
  const q = String(targetQuery || '').trim();
  const shot = project.shots.find((s) => s.id === q || s.title === q || (q && (s.title.includes(q) || q.includes(s.title))));
  if (!shot) return { ok: false, error: '未找到分镜：' + q };

  const prefs = getDramaPrefs(db, cfg);
  const imageProfile = resolveImageProfile(cfg, prefs.imageModelKey);
  if (!profileReady(imageProfile)) {
    const msg = '图片模型未配置或不可用';
    recordDramaError(project, 'shots', project.id + '-img-' + shot.id, msg);
    db.save();
    return { ok: false, error: msg };
  }

  project.generating = true;
  project.generatingStep = 'shots';
  db.save();
  try {
    const prompt = shot.imagePrompt + (project.settings && project.settings.style ? '。' + project.settings.style : '');
    const out = await roleStudio.keyframe(ctx, { ...cfg, image: imageProfile }, project, shot, prompt);
    const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-key');
    const imgAsset = {
      id: project.id + '-img-' + shot.id,
      section: 'image',
      groupKey: shot.id,
      title: shot.title,
      url: saved.url,
      thumbUrl: saved.url,
      width: 1024,
      height: 1024,
      status: 'ready',
      errorMsg: '',
      episode: 1,
      remoteUrl: out.remoteUrl || '',
      meta: { prompt: shot.imagePrompt, roleRefs: out.roleRefs || [] },
    };
    project.assets.image = (project.assets.image || []).filter((a) => a.id !== imgAsset.id).concat([imgAsset]);
    if (!project.coverUrl) {
      project.coverUrl = saved.url;
      project.coverThumbUrl = saved.url;
    }
    roleStudio.checkShots(project);
    return { ok: true, asset: imgAsset, shot };
  } catch (e) {
    const errMsg = e && e.message ? e.message : String(e);
    const failedAsset = {
      id: project.id + '-img-' + shot.id,
      section: 'image',
      groupKey: shot.id,
      title: shot.title,
      url: '',
      thumbUrl: '',
      width: 1024,
      height: 1024,
      status: 'failed',
      errorMsg: errMsg,
      episode: 1,
      meta: { prompt: shot.imagePrompt },
    };
    if (!project.assets.image.some(x=>x.groupKey===shot.id && x.url)) project.assets.image = (project.assets.image || []).filter((a) => a.id !== failedAsset.id).concat([failedAsset]);
    recordDramaError(project, 'shots', failedAsset.id, errMsg);
    return { ok: false, error: errMsg, shot };
  } finally {
    project.generating = false;
    project.generatingStep = '';
    project.updatedAt = Date.now();
    syncDramaSections(project);
    db.save();
  }
}

async function runDramaGeneration(ctx, cfg, projectId, opts = {}) {
  const db = ctx.db;
  const project = db.data.dramas && db.data.dramas[projectId];
  if (!project) return;
  const o = opts || {};
  const save = () => {
    project.updatedAt = Date.now();
    syncDramaSections(project);
    db.save();
  };
  if (!project.assets) project.assets = { character: [], image: [], clip: [], cut: [] };
  if (!Array.isArray(project.assets.character)) project.assets.character = [];
  if (!Array.isArray(project.assets.image)) project.assets.image = [];
  if (!Array.isArray(project.assets.clip)) project.assets.clip = [];
  if (!Array.isArray(project.assets.cut)) project.assets.cut = [];
  if (!Array.isArray(project.recentErrors)) project.recentErrors = [];

  const prefs = getDramaPrefs(db, cfg);
  const imageProfile = resolveImageProfile(cfg, o.imageModelKey || prefs.imageModelKey);
  const videoProfile = resolveVideoProfile(cfg, o.videoModelKey || prefs.videoModelKey);
  const cfgImage = { ...cfg, image: imageProfile };
  const cfgVideo = { ...cfg, video: videoProfile };
  const imageReady = profileReady(imageProfile);
  const videoReady = profileReady(videoProfile);

  project.generating = true;
  project.generatingStep = o.onlyFailedVideo || o.onlyVideo ? 'video' : 'characters';
  save();

  try {
    // 1) character portraits (reuse already-ready portraits from Step 4 unless forceCharacters)
    if (!o.onlyFailedVideo && !o.onlyVideo && !project.studio?.book && !project.studio?.plan) {
      project.generatingStep = 'characters';
      save();
      await generateDramaCharacters(ctx, cfg, project, {
        force: !!o.forceCharacters,
        imageModelKey: o.imageModelKey || prefs.imageModelKey,
        manageGenerating: false,
      });
    }

    // 2) keyframes + video clips
    const ratio = (cfg.drama && cfg.drama.ratio) || '9:16';
    const resolution = (cfg.drama && cfg.drama.resolution) || '720p';
    const shotRefs = new Map();

    // 2a) keyframes
    if (!o.onlyVideo) {
      project.generatingStep = 'shots';
      save();
    }
    for (const shot of project.shots || []) {
      const existingImg = (project.assets.image || []).find(
        (a) => a && a.groupKey === shot.id && a.url && a.status === 'ready'
      );
      if (existingImg && !o.forceKeyframes) {
        let buf = null;
        let mime = existingImg.mimeType || 'image/png';
        const localFile = mediaFileFromUrl(ctx, existingImg.url);
        if (localFile && fs.existsSync(localFile)) {
          try {
            buf = fs.readFileSync(localFile);
            mime = mimeFromExt(localFile);
          } catch {}
        }
        shotRefs.set(shot.id, {
          ref: { buffer: buf, mime, url: existingImg.url, remoteUrl: existingImg.remoteUrl || '' },
          posterUrl: existingImg.url,
        });
        continue;
      }
      if (o.onlyFailedVideo || o.onlyVideo) {
        shotRefs.set(shot.id, { ref: null, posterUrl: project.coverUrl || '' });
        continue;
      }
      if (imageReady) {
        try {
          const prompt = shot.imagePrompt + (project.settings && project.settings.style ? '。' + project.settings.style : '');
          const out = await roleStudio.keyframe(ctx, cfgImage, project, shot, prompt);
          const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-key');
          const imgAsset = {
            id: project.id + '-img-' + shot.id,
            section: 'image',
            groupKey: shot.id,
            title: shot.title,
            url: saved.url,
            thumbUrl: saved.url,
            width: 1024,
            height: 1024,
            status: 'ready',
            errorMsg: '',
            episode: 1,
            remoteUrl: out.remoteUrl || '',
            meta: { prompt: shot.imagePrompt, roleRefs: out.roleRefs || [] },
          };
          project.assets.image = project.assets.image.filter((a) => a.id !== imgAsset.id).concat([imgAsset]);
          roleStudio.checkShots(project);
          shotRefs.set(shot.id, {
            ref: { buffer: out.buffer, mime: out.mime, url: saved.url, remoteUrl: out.remoteUrl || '' },
            posterUrl: saved.url,
          });
          if (!project.coverUrl) {
            project.coverUrl = saved.url;
            project.coverThumbUrl = saved.url;
          }
          save();
        } catch (e) {
          const errMsg = e && e.message ? e.message : String(e);
          console.log('drama keyframe image failed:', errMsg);
          const failedImg = {
            id: project.id + '-img-' + shot.id,
            section: 'image',
            groupKey: shot.id,
            title: shot.title,
            url: '',
            thumbUrl: '',
            width: 1024,
            height: 1024,
            status: 'failed',
            errorMsg: errMsg,
            episode: 1,
            meta: { prompt: shot.imagePrompt },
          };
          if (!project.assets.image.some(x=>x.groupKey===shot.id && x.url)) project.assets.image = project.assets.image.filter((a) => a.id !== failedImg.id).concat([failedImg]);
          recordDramaError(project, 'shots', failedImg.id, errMsg);
          shotRefs.set(shot.id, { ref: null, posterUrl: project.coverUrl || '' });
          save();
        }
      } else {
        const msg = '图片模型未配置或不可用';
        recordDramaError(project, 'shots', project.id + '-img-' + shot.id, msg);
        shotRefs.set(shot.id, { ref: null, posterUrl: project.coverUrl || '' });
        save();
      }
    }

    // 2b) video clips
    project.generatingStep = 'video';
    save();
    for (const shot of project.shots || []) {
      const existingClip = (project.assets.clip || []).find(
        (a) => a && a.groupKey === shot.id && a.url && a.status === 'ready'
      );
      if (existingClip && !o.forceVideo) {
        continue;
      }
      const clipId = project.id + '-clip-' + shot.id;
      if (!videoReady) {
        const msg = '视频模型未配置或不可用';
        const failedClip = {
          id: clipId,
          section: 'clip',
          groupKey: shot.id,
          title: shot.title,
          url: '',
          posterUrl: (shotRefs.get(shot.id) && shotRefs.get(shot.id).posterUrl) || project.coverUrl || '',
          durationMs: 0,
          status: 'failed',
          errorMsg: msg,
          episode: 1,
          meta: { prompt: shot.videoPrompt },
        };
        project.assets.clip = project.assets.clip.filter((a) => a.id !== clipId).concat([failedClip]);
        recordDramaError(project, 'video', clipId, msg);
        save();
        continue;
      }
      const refEntry = shotRefs.get(shot.id) || { ref: null, posterUrl: project.coverUrl || '' };
      const effectiveRef = o.noReference ? null : refEntry.ref;
      const clampedSec = clampVideoDuration(shot.durationSec, videoProfile);
      try {
        if(effectiveRef){
          const check=buildVideoRequestPayload(videoProfile,{prompt:shot.videoPrompt,ratio,resolution,duration:clampedSec},effectiveRef,{});
          const openAI=!videoProfile.bodyTemplate && /^(openai|sora|openai-video)$/i.test(videoProfile.provider);
          const encoded=JSON.stringify(check.body);
          const carriesImage=['imageUrl','imageBase64','imageDataUrl'].some(k=>check.tplVars[k]&&encoded.includes(check.tplVars[k]));
          if(check.sanitized.degraded || (!openAI&&!carriesImage) || videoProfile.supportsImageToVideo===false)
            throw Error('当前视频模型无法接收该首帧，请选择兼容模型后重试');
        }
        const out = await generateVideo(
          ctx,
          cfgVideo,
          { prompt: shot.videoPrompt, ratio, resolution, duration: clampedSec },
          effectiveRef,
          null,
          {
            noReference: !!o.noReference,
            onDegrade: (reason) => {
              recordDramaError(project, 'video', clipId, reason);
              save();
            },
          }
        );
        const vMime = out.mime && String(out.mime).startsWith('video/') ? out.mime : 'video/mp4';
        const saved = saveMedia(ctx, out.buffer, vMime, 'drama-clip');
        const clipAsset = {
          id: clipId,
          section: 'clip',
          groupKey: shot.id,
          title: shot.title,
          url: saved.url,
          posterUrl: refEntry.posterUrl || project.coverUrl || '',
          durationMs: Math.round(clampedSec * 1000),
          status: 'ready',
          errorMsg: '',
          episode: 1,
          meta: { prompt: shot.videoPrompt },
        };
        project.assets.clip = project.assets.clip.filter((a) => a.id !== clipId).concat([clipAsset]);
        const cutAsset = {
          ...clipAsset,
          id: project.id + '-cut-' + shot.id,
          section: 'cut',
          title: '成片 · ' + shot.title,
        };
        project.assets.cut = project.assets.cut.filter((a) => a.id !== cutAsset.id).concat([cutAsset]);
        save();
      } catch (e) {
        const errMsg = e && e.message ? e.message : String(e);
        console.log('drama video shot failed:', errMsg);
        const failedClip = {
          id: clipId,
          section: 'clip',
          groupKey: shot.id,
          title: shot.title,
          url: '',
          posterUrl: refEntry.posterUrl || project.coverUrl || '',
          durationMs: 0,
          status: 'failed',
          errorMsg: errMsg,
          episode: 1,
          meta: { prompt: shot.videoPrompt },
        };
        project.assets.clip = project.assets.clip.filter((a) => a.id !== clipId).concat([failedClip]);
        recordDramaError(project, 'video', clipId, errMsg);
        save();
      }
    }
  } catch (e) {
    const errMsg = e && e.message ? e.message : String(e);
    console.log('drama generation error:', e && e.stack ? e.stack : e);
    recordDramaError(project, project.generatingStep || 'video', project.id, errMsg);
  } finally {
    project.generating = false;
    project.generatingStep = '';
    save();
  }
}


function imConvId(convType, targetId) {
  return (convType === 'group' ? 'group-' : 'human-') + String(targetId);
}

function pushImMessage(db, convId, msg) {
  if (!Array.isArray(db.data.imMessages[convId])) db.data.imMessages[convId] = [];
  db.data.imMessages[convId].push(msg);
  if (db.data.imMessages[convId].length > 1000) db.data.imMessages[convId] = db.data.imMessages[convId].slice(-1000);
}

function toRawImMessage(db, msg, localUserId) {
  const convId = msg.conversationId || '';
  const isGroup = convId.startsWith('group-');
  const peer = isGroup ? convId.slice(6) : convId.replace(/^human-/, '');
  const isMine = msg.senderId === 'me';
  return {
    msg_uid: msg.id,
    from_user_id: isMine ? localUserId : msg.senderId,
    to_id: isGroup ? peer : isMine ? peer : localUserId,
    conv_type: isGroup ? 3 : 1,
    sent_time: msg.timestamp,
    content: { content: msg.text || '' },
    object_name: 'TIMTextElem',
    recalled: false,
    generation_id: msg.generationId || undefined,
  };
}

async function generateLocalImReply(ctx, cfg, profileModelId, senderName, history, userText) {
  const profile = resolveTextProfile(cfg, profileModelId);
  const msgs = [];
  if (senderName) msgs.push({ role: 'system', content: '你是群聊/对话中的 AI 成员「' + senderName + '」。请用简洁自然的中文直接回复用户。' });
  for (const m of (history || []).slice(-8)) {
    if (!m || !m.text) continue;
    msgs.push({ role: m.senderId === 'me' ? 'user' : 'assistant', content: m.text });
  }
  msgs.push({ role: 'user', content: userText });
  let reply = '';
  await runTextModel(ctx, profile, msgs, {}, (type, c) => {
    if (type === 'token') reply += c;
  });
  return reply.trim();
}

function ensureHumanMeta(db, peerId, name, avatar) {
  if (!db.data.humans[peerId]) {
    db.data.humans[peerId] = {
      id: peerId,
      name: name || ('用户 ' + peerId),
      avatar: avatar || '',
      lastMessage: '',
      lastTime: 0,
    };
  } else {
    if (name) db.data.humans[peerId].name = name;
    if (avatar) db.data.humans[peerId].avatar = avatar;
  }
  return db.data.humans[peerId];
}


function normalizeDramaPlan(rawPlan, fallbackTitle, shotCount) {
  const p = isObject(rawPlan) ? rawPlan : {};
  const title = String(p.title || fallbackTitle || '未命名短剧').trim() || '未命名短剧';
  const nShots = Math.max(1, Math.min(12, Number(shotCount) || 2));
  const charsIn = Array.isArray(p.characters) ? p.characters : [];
  const characters = [];
  for (let i = 0; i < Math.max(1, charsIn.length); i++) {
    const c = charsIn[i] || {};
    const name = String(c.name || (i === 0 ? '主角' : '配角' + (i + 1))).trim();
    characters.push({
      name,
      bio: String(c.bio || '本剧主要角色。'),
      appearance: String(c.appearance || c.name || '年轻东亚面孔，现代日常服装'),
    });
  }
  const shotsIn = Array.isArray(p.shots) ? p.shots : [];
  const shots = [];
  for (let i = 0; i < nShots; i++) {
    const sh = shotsIn[i] || {};
    let dur = Number(sh.durationSec);
    if (!Number.isFinite(dur) || dur < 4) dur = 5;
    if (dur > 30) dur = 30;
    dur = Math.round(dur);
    shots.push({
      title: String(sh.title || `镜头 ${i + 1}`),
      script: String(sh.script || `${title}（镜头 ${i + 1}）`),
      imagePrompt: String(sh.imagePrompt || `${title}，${sh.script || ''}，竖屏电影感画面`),
      videoPrompt: String(sh.videoPrompt || `${sh.script || ''}，自然动作，镜头缓慢推进`),
      durationSec: dur,
    });
  }
  const scenesIn = Array.isArray(p.scenes) ? p.scenes : [];
  const scenes = [];
  for (let i = 0; i < Math.min(4, Math.max(1, scenesIn.length)); i++) {
    const sc = scenesIn[i] || {};
    scenes.push({
      name: String(sc.name || ('场景 ' + (i + 1))),
      description: String(sc.description || p.setting || ''),
      imagePrompt: String(sc.imagePrompt || `${title}，${sc.description || p.setting || ''}，竖屏电影感场景`),
    });
  }
  if (!scenes.length) {
    scenes.push({ name: '主场景', description: String(p.setting || '现代都市，生活化场景'), imagePrompt: `${title}，${p.setting || '现代都市'}，竖屏电影感场景` });
  }
  return {
    title,
    genre: String(p.genre || '剧情短片'),
    synopsis: String(p.synopsis || ''),
    style: String(p.style || '电影感竖屏短剧，真实光影，高质感画面'),
    setting: String(p.setting || '现代都市，生活化场景'),
    characters,
    scenes,
    shots,
  };
}

const DRAMA_NON_CONFIRM_RE = /[?？]|吗|么|呢|不要|不行|不对|不是|不好|别|不|没|查|看|重|改|换|几|哪|啥|什么|怎么|为何|为什么|好了|完了|生成了|进展|进度|状态|失败|错误|跳过|返回|回退|取消|暂停|停止/;
const DRAMA_STRICT_CONFIRMS = new Set([
  '确认',
  '确定',
  '确认进入下一步',
  '确认继续',
  '确认下一步',
  '确认通过',
  '继续',
  '继续下一步',
  '下一步',
  '进入下一步',
  '同意',
  '通过',
  'ok',
  'okay',
  'yes',
  'confirm',
  'continue',
  'next',
  'proceed',
  '开始生成',
  '确认生成',
  '开始制作',
  '确认并继续',
  '满意进入下一步',
  '满意继续',
  '可以进入下一步',
]);

function isDramaConfirmMessage(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  if (DRAMA_NON_CONFIRM_RE.test(raw)) return false;
  const norm = raw.replace(/[\s，。,.!！?？~～、:：;；"'“”‘’()（）\[\]【】]/g, '').toLowerCase();
  if (!norm) return false;
  if (DRAMA_STRICT_CONFIRMS.has(norm)) return true;
  if (/^(确认|满意|同意|继续)(并)?进入第[1-9]步/.test(norm)) return true;
  return false;
}

const VALID_DRAMA_SECTIONS = new Set(['story', 'script', 'character', 'image', 'clip', 'cut', 'setting']);
const VALID_DRAMA_INTENTS = new Set([
  'query_status',
  'view_assets',
  'confirm_advance',
  'revise_current',
  'retry_asset',
  'jump_step',
  'generate_characters',
  'skip_to_cover',
  'reset',
  'chitchat',
]);

function buildDramaCardMeta(project, section, episode = 1) {
  if (!project || !project.id || !project.title) return null;
  const sec = VALID_DRAMA_SECTIONS.has(section) ? section : 'story';
  const ep = Scope.current()?.ep || (Number.isInteger(episode) && episode > 0 ? episode : 1);
  return {
    projectId: String(project.id),
    title: String(project.title),
    coverUrl: typeof project.coverUrl === 'string' && project.coverUrl ? project.coverUrl : null,
    episodeCount: Number.isInteger(project.episodeCount) && project.episodeCount > 0 ? project.episodeCount : 1,
    focus: sec === 'setting' ? { section: 'setting' } : { section: sec, episode: ep },
  };
}

function normalizeDramaChoice(choice) {
  if (!choice || typeof choice !== 'object') return null;
  const rawOpts = Array.isArray(choice.options) ? choice.options : [];
  const seen = new Set();
  const options = [];
  for (let i = 0; i < rawOpts.length; i++) {
    const raw = rawOpts[i];
    if (!raw) continue;
    const item = typeof raw === 'string' ? { id: 'opt-' + (i + 1), label: raw } : raw;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const out = {
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : ('opt-' + (options.length + 1)),
      label,
    };
    if (typeof item.thumbUrl === 'string' && item.thumbUrl.trim()) out.thumbUrl = item.thumbUrl.trim();
    if (typeof item.videoUrl === 'string' && item.videoUrl.trim()) out.videoUrl = item.videoUrl.trim();
    options.push(out);
    if (options.length >= 8) break;
  }
  if (options.length < 2) return null;
  return {
    id: 'drama-ask',
    questionId: typeof choice.questionId === 'string' && choice.questionId ? choice.questionId : randomId('q'),
    question: typeof choice.question === 'string' && choice.question.trim() ? choice.question.trim() : '请选择下一步操作',
    multiple: false,
    allowCustom: choice.allowCustom !== false,
    options,
  };
}

function buildDramaReply({ text, choice, dramaCard, messages } = {}) {
  const meta = {};
  const normChoice = choice ? normalizeDramaChoice(choice) : null;
  if (normChoice) meta.choice = normChoice;
  if (dramaCard && typeof dramaCard === 'object' && dramaCard.projectId && dramaCard.title && dramaCard.focus) {
    meta.dramaCard = dramaCard;
  }
  const primary = {
    id: randomId('assistant'),
    role: 'assistant',
    content: String(text || ''),
    created_at: new Date().toISOString(),
    meta,
  };
  if (Array.isArray(messages) && messages.length > 0) {
    const extra = messages
      .filter((m) => m && typeof m === 'object')
      .map((m) => ({
        id: String(m.id || randomId('assistant')),
        role: 'assistant',
        content: String(m.content || m.text || ''),
        created_at: m.created_at || new Date().toISOString(),
        meta: isObject(m.meta) ? m.meta : {},
      }));
    if (extra.length) {
      Object.defineProperty(primary, '_messages', {
        value: [primary, ...extra],
        enumerable: false,
        configurable: true,
      });
    }
  }
  return primary;
}

function checkStageGate(sess, project, fromStage, toStage, opts = {}) {
  const summary = computeDramaAssetSummary(sess, project);
  const from = String(fromStage || (sess && sess.stage) || '');
  const to = String(toStage || '');

  if (from === 'video' && to === 'cut') {
    if (!project) {
      return { allowed: false, code: 'no_project', reason: '尚未创建短剧项目，无法进入第 8 步（成片）。', summary };
    }
    if (project.generating) {
      return {
        allowed: false,
        code: 'generating',
        reason: '仍在后台生成中（当前阶段：' + (project.generatingStep || 'video') + '），请稍候再进入第 8 步（成片）。',
        summary,
      };
    }
    if (summary.video.ready <= 0) {
      return {
        allowed: false,
        code: 'no_clips',
        reason: '视频镜头尚未成功生成（0/' + summary.video.total + '），禁止推进到第 8 步（成片）。',
        summary,
      };
    }
    return { allowed: true, code: 'ok', reason: '', summary };
  }

  if (from === 'cut' && to === 'cover') {
    if (opts && opts.bypassToCover === true) {
      return { allowed: true, code: 'ok', reason: '', summary };
    }
    if (!project) {
      return { allowed: false, code: 'no_project', reason: '尚未创建短剧项目，无法进入第 9 步（封面）。', summary };
    }
    if (project.generating) {
      return { allowed: false, code: 'generating', reason: '资产仍在生成中，请稍候。', summary };
    }
    if (summary.cut.ready <= 0 && summary.video.ready <= 0) {
      return {
        allowed: false,
        code: 'no_cuts',
        reason: '当前没有可用的视频成片（成片 0/' + summary.cut.total + '，视频镜头 0/' + summary.video.total + '），不能直接进入第 9 步（封面）。如需跳过视频，请明确点击「跳过视频仅生成封面」。',
        summary,
      };
    }
    return { allowed: true, code: 'ok', reason: '', summary };
  }

  return { allowed: true, code: 'ok', reason: '', summary };
}

function matchExplicitDramaCommand(text, sess, project) {
  const t = String(text || '').trim();
  if (!t) return null;

  if (/^(重新开始|重来|重置|reset|\/reset|从头开始)$/i.test(t)) {
    return { intent: 'reset' };
  }

  const stepConfirm={'确认剧本':'script','确认故事':'story','确认画风':'style','确认场景':'scenes'};
  if(Object.hasOwn(stepConfirm,t))return {intent:stepConfirm[t]===sess?.stage?'confirm_advance':'query_status',deterministic:true};
  // Exact top step-bar view commands (Contract 4: 100% deterministic view/query, NEVER advances stage)
  const stepBarMap = {
    '查看故事大纲': { intent: 'view_assets', targetStep: 'story', targetAsset: 'story' },
    '查看分集剧本': { intent: 'view_assets', targetStep: 'script', targetAsset: 'script' },
    '查看画风设定': { intent: 'view_assets', targetStep: 'style', targetAsset: 'style' },
    '查看角色图': { intent: 'view_assets', targetStep: 'characters', targetAsset: 'character' },
    '查看全部角色图': { intent: 'view_assets', targetStep: 'characters', targetAsset: 'character' },
    '查看角色设定': { intent: 'view_assets', targetStep: 'characters', targetAsset: 'character' },
    '查看场景设定': { intent: 'view_assets', targetStep: 'scenes', targetAsset: 'scenes' },
    '查看分镜和关键帧': { intent: 'view_assets', targetStep: 'shots', targetAsset: 'image' },
    '查看分镜图': { intent: 'view_assets', targetStep: 'shots', targetAsset: 'image' },
    '查看关键帧': { intent: 'view_assets', targetStep: 'shots', targetAsset: 'image' },
    '查看视频进度': { intent: 'query_status', targetStep: 'video', targetAsset: 'clip' },
    '刷新进度': { intent: 'query_status', targetStep: 'video', targetAsset: 'clip' },
    '查看成片状态': { intent: 'view_assets', targetStep: 'cut', targetAsset: 'cut' },
    '查看封面状态': { intent: 'view_assets', targetStep: 'cover', targetAsset: 'cover' },
  };
  if (stepBarMap[t]) return { ...stepBarMap[t], deterministic: true };

  // Character generation / redraw buttons
  if (/^(生成角色定妆照|生成角色图|生成全部角色图|开始生成角色图|重试失败角色图)$/.test(t)) {
    return { intent: 'generate_characters', targetStep: 'characters', targetAsset: 'all', force: false, deterministic: true };
  }
  if (/^(重新生成全部角色图|重绘全部角色|重绘全部角色图)$/.test(t)) {
    return { intent: 'generate_characters', targetStep: 'characters', targetAsset: 'all', force: true, deterministic: true };
  }
  const redrawCharMatch = /^(?:重绘角色|重新生成角色|重画角色)[:：\s]+(.+)$/.exec(t);
  if (redrawCharMatch) {
    return { intent: 'retry_asset', targetStep: 'characters', targetAsset: redrawCharMatch[1].trim(), assetType: 'character', deterministic: true };
  }
  const viewCharMatch = /^查看角色[:：\s]+(.+)$/.exec(t);
  if (viewCharMatch) {
    return { intent: 'view_assets', targetStep: 'characters', targetAsset: viewCharMatch[1].trim(), deterministic: true };
  }
  const redrawKeyMatch = /^(?:重绘关键帧|重新生成关键帧)[:：\s]+(.+)$/.exec(t);
  if (redrawKeyMatch) {
    return { intent: 'retry_asset', targetStep: 'shots', targetAsset: redrawKeyMatch[1].trim(), assetType: 'keyframe', deterministic: true };
  }
  const viewShotMatch = /^查看分镜[:：\s]+(.+)$/.exec(t);
  if (viewShotMatch) {
    return { intent: 'view_assets', targetStep: 'shots', targetAsset: viewShotMatch[1].trim(), deterministic: true };
  }
  const viewClipMatch = /^查看视频镜头[:：\s]+(.+)$/.exec(t);
  if (viewClipMatch) {
    return { intent: 'view_assets', targetStep: 'video', targetAsset: viewClipMatch[1].trim(), deterministic: true };
  }
  const viewCutMatch = /^查看成片[:：\s]+(.+)$/.exec(t);
  if (viewCutMatch) {
    return { intent: 'view_assets', targetStep: 'cut', targetAsset: viewCutMatch[1].trim(), deterministic: true };
  }
  if (/^跳过生图直接进入场景$/.test(t)) {
    return { intent: 'confirm_advance', targetStep: 'scenes', skipCharGen: true, deterministic: true };
  }
  if (/^(修改角色设定|修改当前内容|我想修改)$/.test(t)) {
    return {
      intent: 'chitchat',
      reply: '请直接输入你的修改意见（例如「把主角发型改成黑长直」「增加一个反派角色」「画面更偏冷色调」），我会按你的要求更新当前步骤，不会自动跳过阶段。',
      deterministic: true,
    };
  }

  // Video retry / recovery buttons
  if (/^(重试失败视频|重跑失败视频|重新生成失败视频|重新生成视频)$/.test(t)) {
    return { intent: 'retry_asset', targetStep: 'video', targetAsset: 'video_failed', assetType: 'video', mode: 'failed_only', deterministic: true };
  }
  if (/^(不带首帧重试视频|无首帧重试视频|纯文生视频重试)$/.test(t)) {
    return { intent: 'retry_asset', targetStep: 'video', targetAsset: 'video_no_ref', assetType: 'video', mode: 'no_reference', deterministic: true };
  }
  if (/^(切换内网视频模型重试|切换视频模型重试)$/.test(t)) {
    return { intent: 'retry_asset', targetStep: 'video', targetAsset: 'video_switch_model', assetType: 'video', mode: 'switch_model', deterministic: true };
  }
  if (/^(跳过视频仅生成封面|跳过视频直接生成封面)$/.test(t)) {
    return { intent: 'skip_to_cover', targetStep: 'cover', deterministic: true };
  }
  if (/^(确认生成封面|生成封面|重新生成封面)$/.test(t)) {
    return { intent: 'retry_asset', targetStep: 'cover', targetAsset: 'cover', assetType: 'cover', deterministic: true };
  }

  // Explicit jump step
  const jumpNum = /^(?:返回|回到|跳转到?|切到)第?\s*([1-9])\s*步/.exec(t);
  if (jumpNum) {
    const idx = Number(jumpNum[1]) - 1;
    if (DRAMA_STEPS[idx]) return { intent: 'jump_step', targetStep: DRAMA_STEPS[idx].key, deterministic: true };
  }
  const jumpName = /^(?:返回|回到|跳转到?|切到)(故事|剧本|画风|角色|场景|分镜|视频|成片|封面)/.exec(t);
  if (jumpName) {
    const found = DRAMA_STEPS.find((s) => s.label === jumpName[1]);
    if (found) return { intent: 'jump_step', targetStep: found.key, deterministic: true };
  }

  // Explicit rewrite script / shots
  if (/按原著.*(重写|修改|再写|写)|重写.*剧本|原著.*重写/.test(t)) {
    return { intent: 'revise_current', targetStep: 'script', revisionInstruction: t, rewriteFromSource: true, deterministic: true };
  }
  if (/按剧本.*(重排|重写|生成|拆).*分镜|重排分镜|重新生成分镜|按本集.*分镜/.test(t)) {
    return { intent: 'revise_current', targetStep: 'shots', revisionInstruction: t, resyncShots: true, deterministic: true };
  }

  // Strict confirmation phrase
  if (isDramaConfirmMessage(t)) {
    return { intent: 'confirm_advance', deterministic: true };
  }

  return null;
}

function deterministicClassifyDramaIntent(text, sess, project) {
  const t = String(text || '').trim();
  const stage = (sess && sess.stage) || 'story';
  const isQuestionOrQuery = /[?？]|吗|么|呢|进度|进展|状态|好了|完了|生成了|卡在|卡哪|出错|失败|报错|原因|怎么了|怎么样|啥情况|什么情况|当前|第几步|看看|查看|展示|显示|给我看|发一下/.test(t);

  // Specific asset view/status detection
  if (/(角色|人物|定妆|立绘|头像)/.test(t)) {
    if (/(重绘|重画|重新画|重新生成)/.test(t)) {
      const chars = (project && project.characters) || (sess && sess.plan && sess.plan.characters) || [];
      const matched = chars.find((c) => c && c.name && t.includes(c.name));
      if (matched) return { intent: 'retry_asset', targetStep: 'characters', targetAsset: matched.name, assetType: 'character' };
      return { intent: 'generate_characters', targetStep: 'characters', targetAsset: 'all', force: true };
    }
    if (/(生成|画一下|出图|来画)/.test(t) && !isQuestionOrQuery) {
      return { intent: 'generate_characters', targetStep: 'characters', targetAsset: 'all', force: false };
    }
    if (isQuestionOrQuery || /^(看|查)/.test(t)) {
      return { intent: 'view_assets', targetStep: 'characters', targetAsset: 'character' };
    }
  }
  if (/(分镜|关键帧|首帧|画面图)/.test(t) && isQuestionOrQuery) {
    return { intent: 'view_assets', targetStep: 'shots', targetAsset: 'image' };
  }
  if (/(视频|片段|镜头)/.test(t)) {
    if (/(重试|重跑|重新生成)/.test(t)) {
      const noRef = /不带首帧|无首帧|文生/.test(t);
      return { intent: 'retry_asset', targetStep: 'video', targetAsset: noRef ? 'video_no_ref' : 'video_failed', assetType: 'video', mode: noRef ? 'no_reference' : 'failed_only' };
    }
    if (isQuestionOrQuery) {
      return { intent: 'query_status', targetStep: 'video', targetAsset: 'clip' };
    }
  }
  if (/(成片|剪辑)/.test(t) && isQuestionOrQuery) {
    return { intent: 'view_assets', targetStep: 'cut', targetAsset: 'cut' };
  }
  if (/(封面|海报)/.test(t) && isQuestionOrQuery) {
    return { intent: 'view_assets', targetStep: 'cover', targetAsset: 'cover' };
  }
  if (/(大纲|故事)/.test(t) && isQuestionOrQuery) {
    return { intent: 'view_assets', targetStep: 'story', targetAsset: 'story' };
  }
  if (/剧本/.test(t) && isQuestionOrQuery) {
    return { intent: 'view_assets', targetStep: 'script', targetAsset: 'script' };
  }
  if (/(画风|风格)/.test(t) && isQuestionOrQuery && !/(改|换|调|变)/.test(t)) {
    return { intent: 'view_assets', targetStep: 'style', targetAsset: 'style' };
  }
  if (/场景/.test(t) && isQuestionOrQuery && !/(改|换|增|加|删)/.test(t)) {
    return { intent: 'view_assets', targetStep: 'scenes', targetAsset: 'scenes' };
  }

  if (isQuestionOrQuery) {
    return { intent: 'query_status', targetStep: stage };
  }

  // Editing / revising in text planning stages (1..6)
  if (['story', 'script', 'style', 'characters', 'scenes', 'shots'].includes(stage)) {
    return { intent: 'revise_current', targetStep: stage, revisionInstruction: t };
  }

  if (stage === 'cover' && !DRAMA_NON_CONFIRM_RE.test(t)) {
    return { intent: 'revise_current', targetStep: 'cover', revisionInstruction: t };
  }

  // Never default to confirm_advance!
  return { intent: 'query_status', targetStep: stage };
}

async function routeDramaIntent(cfg, sess, project, userText, opts = {}) {
  const t = String(userText || '').trim();
  const explicit = matchExplicitDramaCommand(t, sess, project);
  if (explicit) return explicit;

  const fallback = deterministicClassifyDramaIntent(t, sess, project);
  const o = opts || {};
  const ctx = o.ctx || {};
  const textModelId = (o.prefs && o.prefs.textModelId) || o.textModelId;
  const profile = resolveTextProfile(cfg || {}, textModelId);

  if (!profileReady(profile)) {
    return fallback;
  }

  const summary = computeDramaAssetSummary(sess, project);
  const stateDigest = {
    currentStage: (sess && sess.stage) || null,
    steps: DRAMA_STEPS.map((s, i) => ({ step: i + 1, key: s.key, label: s.label })),
    generating: Boolean(project && project.generating),
    generatingStep: (project && project.generatingStep) || '',
    assetSummary: summary,
    characters: ((project && project.characters) || (sess && sess.plan && sess.plan.characters) || []).map((c) => c.name).slice(0, 8),
    recentErrors: (project && Array.isArray(project.recentErrors) ? project.recentErrors : []).slice(0, 3),
  };

  const routerPrompt =
    '你是短剧制作助手的意图路由器。请根据【当前状态摘要】和【用户输入】判断用户真实意图，只输出严格 JSON（不要 markdown 代码块，不要多余解释）：\n' +
    '{"intent":"query_status|view_assets|confirm_advance|revise_current|retry_asset|jump_step|generate_characters|skip_to_cover|reset|chitchat","targetStep":"story|script|style|characters|scenes|shots|video|cut|cover","targetAsset":"","reply":"","revisionInstruction":""}\n' +
    '严格规则：\n' +
    '1. 任何疑问句、查询进度/状态、看图/看结果（如「角色好了吗」「现在卡哪了」「看看分镜图」）必须是 query_status 或 view_assets，绝对禁止返回 confirm_advance！\n' +
    '2. 只有在用户明确同意推进到下一步时才允许 confirm_advance。\n' +
    '3. 用户要求修改当前设定/画风/角色/剧本/分镜时返回 revise_current，并填 targetStep 与 revisionInstruction。\n' +
    '4. 用户要求重绘角色/重试视频时返回 retry_asset。\n' +
    '5. 仅在用户明确说跳过视频生成封面时才返回 skip_to_cover。\n\n' +
    '【当前状态摘要】\n' + JSON.stringify(stateDigest) + '\n\n' +
    '【用户输入】\n' + t;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let reply = '';
    try {
      reply = await completeTextModel(ctx, profile, [{ role: 'user', content: routerPrompt }], { signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
    const parsed = parseJsonLoose(reply);
    if (!parsed || typeof parsed !== 'object' || !VALID_DRAMA_INTENTS.has(parsed.intent)) {
      return fallback;
    }
    // Hard safety guard: never allow LLM to turn a question/query/negative sentence into confirm_advance
    if (parsed.intent === 'confirm_advance' && !isDramaConfirmMessage(t)) {
      return fallback;
    }
    if (parsed.intent === 'skip_to_cover' && !/(跳过|仅生成封面|直接生成封面)/.test(t)) {
      return fallback;
    }
    const stepKeys = new Set(DRAMA_STEPS.map((s) => s.key));
    const targetStep = stepKeys.has(parsed.targetStep) ? parsed.targetStep : (fallback.targetStep || (sess && sess.stage) || 'story');
    return {
      intent: parsed.intent,
      targetStep,
      targetAsset: typeof parsed.targetAsset === 'string' ? parsed.targetAsset.trim() : (fallback.targetAsset || ''),
      reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : '',
      revisionInstruction: typeof parsed.revisionInstruction === 'string' && parsed.revisionInstruction.trim() ? parsed.revisionInstruction.trim() : t,
      assetType: fallback.assetType,
      mode: fallback.mode,
      fromLlm: true,
    };
  } catch (e) {
    console.log('drama intent router fallback:', e && e.message ? e.message : e);
    return fallback;
  }
}

function findAlternateVideoModel(cfg, currentKey) {
  const models = cfg && cfg.video && Array.isArray(cfg.video.models) ? cfg.video.models : [];
  if (models.length < 2) return null;
  const others = models.filter((m) => m && String(m.key !== undefined ? m.key : m.model) !== String(currentKey));
  if (!others.length) return null;
  const intranet = others.find((m) => isLocalOrPrivateUrl(m.baseUrl || (cfg.video && cfg.video.baseUrl)));
  return intranet || others[0];
}

function formatRecentErrorsText(project, stageFilter) {
  const filterNorm = stageFilter ? normalizeDramaStepKey(stageFilter) : '';
  const errs = (project && Array.isArray(project.recentErrors) ? project.recentErrors : [])
    .filter((e) => !filterNorm || !e.stage || normalizeDramaStepKey(e.stage) === filterNorm)
    .slice(0, 3);
  if (!errs.length) return '';
  return '\n最近错误记录：\n' + errs.map((e) => '- [' + (e.stage || 'error') + '] ' + (e.assetId ? e.assetId + '：' : '') + e.message).join('\n');
}

function buildCharactersRichReply(sess, project, prefixText, cfg) {
  const plan = (sess && sess.plan) || {};
  const summary = computeDramaAssetSummary(sess, project);
  const charAssets = (project && project.assets && Array.isArray(project.assets.character)) ? project.assets.character : [];
  const planChars = Array.isArray(plan.characters) ? plan.characters : [];
  const list = charAssets.length
    ? charAssets.map((a) => ({
        slug: a.groupKey,
        name: a.title || (a.meta && a.meta.name) || '角色',
        bio: (a.meta && a.meta.bio) || '',
        appearance: (a.meta && a.meta.prompt) || '',
        url: a.url || '',
        status: a.url && a.status !== 'failed' ? 'ready' : (a.status === 'failed' ? 'failed' : 'pending'),
        errorMsg: a.errorMsg || '',
      }))
    : planChars.map((c, i) => ({
        slug: 'char-' + (i + 1),
        name: c.name,
        bio: c.bio || '',
        appearance: c.appearance || '',
        url: '',
        status: 'pending',
        errorMsg: '',
      }));

  const lines = list.map((c, i) => {
    const badge = c.status === 'ready' ? '✅ 定妆照已就绪' : c.status === 'failed' ? ('❌ 生图失败：' + (c.errorMsg || '未知原因')) : '⏳ 尚未生成定妆照';
    return (i + 1) + '. ' + c.name + '（' + badge + '）' + (c.bio ? '\n   小传：' + c.bio : '') + (c.appearance ? '\n   外貌：' + c.appearance : '');
  });

  const stageLabel = (DRAMA_STEPS.find((s) => s.key === (sess && sess.stage)) || {}).label || (sess && sess.stage) || '角色';
  let text = (prefixText ? prefixText + '\n\n' : '') +
    '【角色定妆照状态】（当前阶段：' + stageLabel + '）\n\n' +
    '角色定妆照：' + summary.characters.ready + '/' + summary.characters.total + ' 已完成' +
    (summary.characters.failed > 0 ? '，失败 ' + summary.characters.failed : '') + '。\n\n' +
    (lines.join('\n\n') || '（暂无角色信息）');

  if (list.length > 6) {
    text += '\n\n（共 ' + list.length + ' 个角色，下方展示前 5 个带图操作项，更多角色请点击右侧短剧卡片查看全部）';
  }
  const errNote = formatRecentErrorsText(project, 'characters');
  if (errNote && summary.characters.failed > 0) text += '\n' + errNote;

  const options = [];
  const maxCharOpts = list.length > 6 ? 5 : 6;
  const readyList = list.filter((c) => c.status === 'ready' && c.url);
  const nonReadyList = list.filter((c) => c.status !== 'ready' || !c.url);
  const shown = [...readyList, ...nonReadyList].slice(0, maxCharOpts);
  for (let i = 0; i < shown.length; i++) {
    const c = shown[i];
    const opt = {
      id: 'char-redraw-' + (i + 1),
      label: '重绘角色：' + c.name,
    };
    if (c.url) opt.thumbUrl = c.url;
    options.push(opt);
  }

  if (summary.characters.ready === 0) {
    options.push({ id: 'act-gen-chars', label: '生成角色定妆照' });
  } else if (summary.characters.ready < summary.characters.total) {
    options.push({ id: 'act-retry-chars', label: '重试失败角色图' });
  } else if (options.length < 7) {
    options.push({ id: 'act-regen-all-chars', label: '重新生成全部角色图' });
  }

  if (sess && sess.stage === 'characters') {
    options.push({ id: 'act-next-scenes', label: '满意，进入第 5 步（场景）' });
  } else if (summary.video.ready === 0 && sess && (sess.stage === 'video' || sess.stage === 'cut')) {
    options.push({ id: 'act-retry-video', label: '重试失败视频' });
  } else if (options.length < 8) {
    options.push({ id: 'act-view-shots', label: '查看分镜和关键帧' });
  }
  if (options.length < 2) {
    options.push({ id: 'act-view-video', label: '查看视频进度' });
  }

  return buildDramaReply({
    text,
    choice: {
      questionId: 'drama-characters-' + Date.now(),
      question: '点击角色可单独重绘，或选择下一步操作：',
      options: options.slice(0, 8),
      allowCustom: true,
    },
    dramaCard: project ? buildDramaCardMeta(project, 'character', 1) : null,
  });
}

function buildKeyframesRichReply(sess, project, prefixText, targetShotQuery) {
  const plan = (sess && sess.plan) || {};
  const summary = computeDramaAssetSummary(sess, project);
  const shots = (project && Array.isArray(project.shots) && project.shots.length) ? project.shots : (Array.isArray(plan.shots) ? plan.shots : []);
  const imgAssets = (project && project.assets && Array.isArray(project.assets.image)) ? project.assets.image : [];

  if (targetShotQuery) {
    const matched = shots.find((s) => s.title === targetShotQuery || s.id === targetShotQuery || s.title.includes(targetShotQuery));
    if (matched) {
      const img = imgAssets.find((a) => a && (a.groupKey === matched.id || a.title === matched.title));
      const detail =
        '【分镜详情 · ' + matched.title + '】（' + matched.durationSec + ' 秒）\n\n' +
        '脚本：' + matched.script + '\n' +
        '关键帧提示词：' + matched.imagePrompt + '\n' +
        '视频动态：' + matched.videoPrompt + '\n' +
        '关键帧状态：' + (img && img.url && img.status !== 'failed' ? '✅ 已生成' : img && img.status === 'failed' ? '❌ 失败：' + (img.errorMsg || '') : '⏳ 未生成');
      const opts = [
        { id: 'kf-redraw', label: '重绘关键帧：' + matched.title, ...(img && img.url ? { thumbUrl: img.url } : {}) },
        { id: 'kf-all', label: '查看分镜和关键帧' },
        { id: 'kf-video', label: '查看视频进度' },
      ];
      return buildDramaReply({
        text: detail,
        choice: { question: '可以对当前分镜执行以下操作：', options: opts, allowCustom: true },
        dramaCard: project ? buildDramaCardMeta(project, 'image', 1) : null,
      });
    }
  }

  const lines = shots.map((sh, i) => {
    const img = imgAssets.find((a) => a && (a.groupKey === sh.id || a.title === sh.title));
    const badge = img && img.url && img.status !== 'failed' ? '✅ 关键帧已就绪' : img && img.status === 'failed' ? '❌ 失败：' + (img.errorMsg || '未知错误') : '⏳ 未生成关键帧';
    return '镜头 ' + (i + 1) + ' · ' + sh.title + '（' + sh.durationSec + ' 秒，' + badge + '）\n   脚本：' + sh.script;
  });

  const text = (prefixText ? prefixText + '\n\n' : '') +
    '【分镜与关键帧状态】\n\n' +
    '分镜关键帧：' + summary.shots.ready + '/' + summary.shots.total + ' 已完成' +
    (summary.shots.failed > 0 ? '，失败 ' + summary.shots.failed : '') + '。\n\n' +
    (lines.join('\n\n') || '（暂无分镜）') +
    (summary.shots.failed > 0 ? formatRecentErrorsText(project, 'shots') : '');

  const options = [];
  for (let i = 0; i < Math.min(6, shots.length); i++) {
    const sh = shots[i];
    const img = imgAssets.find((a) => a && (a.groupKey === sh.id || a.title === sh.title));
    options.push({
      id: 'shot-opt-' + (i + 1),
      label: img && img.url ? ('重绘关键帧：' + sh.title) : ('查看分镜：' + sh.title),
      ...(img && img.url ? { thumbUrl: img.url } : {}),
    });
  }
  if (sess && sess.stage === 'shots') {
    options.push({ id: 'shots-confirm', label: '确认进入下一步' });
  } else {
    options.push({ id: 'shots-video', label: '查看视频进度' });
  }
  if (options.length < 8) options.push({ id: 'shots-chars', label: '查看角色图' });

  return buildDramaReply({
    text,
    choice: { question: '可点击关键帧重绘或查看其他步骤：', options: options.slice(0, 8), allowCustom: true },
    dramaCard: project ? buildDramaCardMeta(project, 'image', 1) : null,
  });
}

function buildVideoStatusRichReply(sess, project, cfg, prefs, prefixText, isGateBlocked) {
  const summary = computeDramaAssetSummary(sess, project);
  const generating = Boolean(project && project.generating);
  const genStep = generating && project.generatingStep ? project.generatingStep : '';
  const clips = (project && project.assets && Array.isArray(project.assets.clip)) ? project.assets.clip : [];
  const readyClips = clips.filter((c) => c && c.url && c.status !== 'failed');
  const failedClips = clips.filter((c) => c && c.status === 'failed');
  const readyImgs = ((project && project.assets && project.assets.image) || []).filter((a) => a && a.url && a.status !== 'failed');
  const readyChars = ((project && project.assets && project.assets.character) || []).filter((a) => a && a.url && a.status !== 'failed');

  const lines = [];
  if (prefixText) lines.push(prefixText, '');
  lines.push('【第 7 步 / 共 9 步 · 视频进度与成果汇总】');
  if (generating) {
    lines.push('当前状态：后台生成中（步骤：' + (genStep || '处理中') + '）');
  } else if (readyClips.length > 0 && failedClips.length === 0) {
    lines.push('当前状态：视频镜头已全部完成，可进入第 8 步（成片）。');
  } else if (readyClips.length > 0) {
    lines.push('当前状态：部分视频镜头已完成，可重试失败项或直接进入第 8 步（成片）。');
  } else {
    lines.push('当前状态：视频镜头尚未成功生成（0/' + summary.video.total + '）。');
  }

  lines.push(
    '',
    '前置成果汇总：',
    '- 角色定妆照：' + summary.characters.ready + '/' + summary.characters.total + ' 已完成' + (summary.characters.failed ? '（失败 ' + summary.characters.failed + '）' : ''),
    '- 分镜关键帧：' + summary.shots.ready + '/' + summary.shots.total + ' 已完成' + (summary.shots.failed ? '（失败 ' + summary.shots.failed + '）' : ''),
    '- 视频镜头：' + summary.video.ready + '/' + summary.video.total + ' 已完成' + (summary.video.failed ? '（失败 ' + summary.video.failed + '）' : ''),
    '- 成片剪辑：' + summary.cut.ready + '/' + summary.cut.total + ' 已就绪'
  );

  if (failedClips.length) {
    lines.push('', '失败镜头详情：');
    for (const fc of failedClips.slice(0, 4)) {
      lines.push('- ' + (fc.title || fc.groupKey) + '：' + (fc.errorMsg || '生成失败'));
    }
  }
  const errNote = formatRecentErrorsText(project, 'video');
  if (errNote && (!failedClips.length || isGateBlocked)) {
    lines.push(errNote);
  }

  const options = [];
  // Add video previews or keyframe/character previews
  if (readyClips.length > 0) {
    for (let i = 0; i < Math.min(3, readyClips.length); i++) {
      const c = readyClips[i];
      options.push({
        id: 'clip-preview-' + (i + 1),
        label: '查看视频镜头：' + (c.title || ('镜头 ' + (i + 1))),
        videoUrl: c.url,
        ...(c.posterUrl || (project && project.coverUrl) ? { thumbUrl: c.posterUrl || project.coverUrl } : {}),
      });
    }
  } else if (readyImgs.length > 0) {
    options.push({
      id: 'preview-keyframe',
      label: '查看分镜和关键帧',
      thumbUrl: readyImgs[0].url,
    });
  } else if (readyChars.length > 0) {
    options.push({
      id: 'preview-char',
      label: '查看角色图',
      thumbUrl: readyChars[0].url,
    });
  }

  if (generating) {
    options.push({ id: 'v-refresh', label: '查看视频进度' });
    options.push({ id: 'v-chars', label: '查看角色图' });
    options.push({ id: 'v-shots', label: '查看分镜和关键帧' });
  } else if (readyClips.length === 0) {
    options.push({ id: 'v-retry', label: '重试失败视频' });
    options.push({ id: 'v-retry-noref', label: '不带首帧重试视频' });
    if (findAlternateVideoModel(cfg, prefs && prefs.videoModelKey)) {
      options.push({ id: 'v-switch', label: '切换内网视频模型重试' });
    }
    options.push({ id: 'v-chars', label: '查看角色图' });
    options.push({ id: 'v-skip-cover', label: '跳过视频仅生成封面' });
  } else {
    if (failedClips.length > 0) options.push({ id: 'v-retry', label: '重试失败视频' });
    options.push({ id: 'v-next', label: '确认进入下一步' });
    options.push({ id: 'v-chars', label: '查看角色图' });
  }

  const cardSec = readyClips.length > 0 ? 'clip' : (readyImgs.length > 0 ? 'image' : 'character');
  return buildDramaReply({
    text: lines.join('\n'),
    choice: {
      question: isGateBlocked ? '视频尚未就绪，请选择修复或查看操作：' : '请选择下一步操作：',
      options: options.slice(0, 8),
      allowCustom: true,
    },
    dramaCard: project ? buildDramaCardMeta(project, cardSec, 1) : null,
  });
}

function buildDramaStepViewReply(sess, project, cfg, prefs, targetStep, targetAsset) {
  const plan = (sess && sess.plan) || {};
  const summary = computeDramaAssetSummary(sess, project);
  const curStage = (sess && sess.stage) || 'story';

  if (targetStep === 'characters' || targetAsset === 'character') {
    return buildCharactersRichReply(sess, project, '', cfg);
  }
  if (targetStep === 'shots' || targetAsset === 'image') {
    const query = targetAsset && targetAsset !== 'image' ? targetAsset : '';
    return buildKeyframesRichReply(sess, project, '', query);
  }
  if (targetStep === 'video' || targetAsset === 'clip') {
    if (targetAsset && targetAsset !== 'clip') {
      const clips = (project && project.assets && project.assets.clip) || [];
      const found = clips.find((c) => c && (c.title === targetAsset || c.groupKey === targetAsset || (c.title && c.title.includes(targetAsset))));
      if (found) {
        return buildDramaReply({
          text: '【视频镜头 · ' + found.title + '】\n状态：' + (found.url && found.status !== 'failed' ? '✅ 已生成（' + Math.round((found.durationMs || 5000) / 1000) + ' 秒）' : '❌ 失败：' + (found.errorMsg || '')) +
            (found.meta && found.meta.prompt ? '\n提示词：' + found.meta.prompt : ''),
          choice: {
            question: '请选择操作：',
            options: [
              ...(found.url ? [{ id: 'clip-play', label: '查看视频进度', videoUrl: found.url, ...(found.posterUrl ? { thumbUrl: found.posterUrl } : {}) }] : [{ id: 'clip-retry', label: '重试失败视频' }]),
              { id: 'clip-cut', label: '查看成片状态' },
              { id: 'clip-chars', label: '查看角色图' },
            ],
            allowCustom: true,
          },
          dramaCard: project ? buildDramaCardMeta(project, 'clip', 1) : null,
        });
      }
    }
    return buildVideoStatusRichReply(sess, project, cfg, prefs, '', false);
  }
  if (targetStep === 'cut' || targetAsset === 'cut') {
    const cuts = ((project && project.assets && project.assets.cut) || []).filter((c) => c && c.url && c.status !== 'failed');
    const totalMs = cuts.reduce((n, c) => n + (Number(c.durationMs) || 0), 0);
    const text =
      '【第 8 步 / 共 9 步 · 成片状态】\n\n' +
      '成片片段：' + summary.cut.ready + '/' + summary.cut.total + ' 已就绪' +
      (totalMs > 0 ? '，总时长约 ' + Math.round(totalMs / 1000) + ' 秒。' : '。') + '\n' +
      '前置成果：角色定妆照 ' + summary.characters.ready + '/' + summary.characters.total +
      '，分镜关键帧 ' + summary.shots.ready + '/' + summary.shots.total +
      '，视频镜头 ' + summary.video.ready + '/' + summary.video.total + '。' +
      (summary.cut.ready === 0 && summary.video.ready === 0 ? '\n\n⚠️ 当前尚无可用视频镜头，无法直接合成成片。' + formatRecentErrorsText(project, 'video') : '');
    const opts = [];
    for (let i = 0; i < Math.min(3, cuts.length); i++) {
      opts.push({
        id: 'cut-item-' + (i + 1),
        label: '查看成片：' + cuts[i].title,
        videoUrl: cuts[i].url,
        ...(cuts[i].posterUrl ? { thumbUrl: cuts[i].posterUrl } : {}),
      });
    }
    if (summary.cut.ready > 0 || summary.video.ready > 0) {
      opts.push({ id: 'cut-next', label: '确认进入下一步' });
      opts.push({ id: 'cut-cover', label: '查看封面状态' });
      opts.push({ id: 'cut-chars', label: '查看角色图' });
    } else {
      opts.push({ id: 'cut-retry', label: '重试失败视频' });
      opts.push({ id: 'cut-noref', label: '不带首帧重试视频' });
      opts.push({ id: 'cut-chars', label: '查看角色图' });
      opts.push({ id: 'cut-skip', label: '跳过视频仅生成封面' });
    }
    return buildDramaReply({
      text,
      choice: { question: '请选择操作：', options: opts.slice(0, 8), allowCustom: true },
      dramaCard: project ? buildDramaCardMeta(project, cuts.length > 0 ? 'cut' : 'character', 1) : null,
    });
  }
  if (targetStep === 'cover' || targetAsset === 'cover') {
    const hasCover = summary.cover.ready > 0;
    const text =
      '【第 9 步 / 共 9 步 · 封面状态】\n\n' +
      '剧名：《' + (project ? project.title : (plan.title || '未命名短剧')) + '》\n' +
      '封面状态：' + (hasCover ? '✅ 封面海报已生成' : (summary.cover.failed ? '❌ 封面生成失败' : '⏳ 尚未生成正式封面海报')) +
      (summary.cover.failed ? formatRecentErrorsText(project, 'cover') : '');
    const opts = hasCover
      ? [
          { id: 'cov-regen', label: '重新生成封面', ...(project && project.coverUrl ? { thumbUrl: project.coverUrl } : {}) },
          { id: 'cov-chars', label: '查看角色图' },
          { id: 'cov-video', label: '查看视频进度' },
        ]
      : [
          { id: 'cov-gen', label: '确认生成封面' },
          { id: 'cov-chars', label: '查看角色图' },
          { id: 'cov-video', label: '查看视频进度' },
        ];
    return buildDramaReply({
      text,
      choice: { question: '请选择操作：', options: opts, allowCustom: true },
      dramaCard: project ? buildDramaCardMeta(project, 'story', 1) : null,
    });
  }
  if (targetStep === 'script') {
    const scriptText = plan.episodeScript || plan.scriptText || '（尚未生成分集剧本）';
    const preview = scriptText.length > 3200 ? scriptText.slice(0, 3200) + '\n\n（剧本较长，已截断预览，可在短剧卡片中查看全文）' : scriptText;
    return buildDramaReply({
      text: '【第 2 步 / 共 9 步 · 分集剧本】\n\n' + preview,
      choice: {
        question: '查看完成，可选择下一步操作：',
        options: [
          ...(curStage === 'script' ? [{ id: 'sc-next', label: '确认进入下一步' }] : []),
          { id: 'sc-style', label: '查看画风设定' },
          { id: 'sc-chars', label: '查看角色图' },
          { id: 'sc-story', label: '查看故事大纲' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'script', 1) : null,
    });
  }
  if (targetStep === 'style') {
    return buildDramaReply({
      text: '【第 3 步 / 共 9 步 · 画风设定】\n\n画风与视觉质感：' + (plan.style || '（尚未设定）'),
      choice: {
        question: '请选择操作：',
        options: [
          ...(curStage === 'style' ? [{ id: 'st-next', label: '确认进入下一步' }] : []),
          { id: 'st-chars', label: '查看角色图' },
          { id: 'st-scenes', label: '查看场景设定' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'setting', 1) : null,
    });
  }
  if (targetStep === 'scenes') {
    const scenes = plan.scenes || [];
    const lines = scenes.map((s, i) => (i + 1) + '. ' + s.name + '\n   设定与氛围：' + s.description + '\n   画面提示词：' + s.imagePrompt);
    return buildDramaReply({
      text: '【第 5 步 / 共 9 步 · 场景设定】\n\n' + (lines.join('\n\n') || '（暂无场景）'),
      choice: {
        question: '请选择操作：',
        options: [
          ...(curStage === 'scenes' ? [{ id: 'sn-next', label: '确认进入下一步' }] : []),
          { id: 'sn-shots', label: '查看分镜和关键帧' },
          { id: 'sn-chars', label: '查看角色图' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'setting', 1) : null,
    });
  }

  // Default: story
  const scenesLines = plan.scenes && plan.scenes.length
    ? plan.scenes.map((s, i) => (i + 1) + '. ' + s.name + '：' + s.description).join('\n')
    : ('- ' + (plan.setting || ''));
  return buildDramaReply({
    text:
      '【第 1 步 / 共 9 步 · 故事大纲】\n\n' +
      '标题：' + (plan.title || '未命名短剧') + '\n' +
      '类型：' + (plan.genre || '剧情短片') + '\n' +
      '简介：' + (plan.synopsis || '') + '\n' +
      '场景设定：' + (plan.setting || '') +
      (scenesLines ? '\n\n主要场景：\n' + scenesLines : ''),
    choice: {
      question: '请选择操作：',
      options: [
        ...(curStage === 'story' ? [{ id: 'sr-next', label: '确认进入下一步' }] : []),
        { id: 'sr-script', label: '查看分集剧本' },
        { id: 'sr-chars', label: '查看角色图' },
      ],
      allowCustom: true,
    },
    dramaCard: project ? buildDramaCardMeta(project, 'story', 1) : null,
  });
}

function buildStepPromptReply(stage, sess, project, prefixText, cfg) {
  const plan = (sess && sess.plan) || {};
  const pre = prefixText ? prefixText : '';
  if (stage === 'story') {
    return buildDramaReply({
      text: pre + formatDramaStoryStep(plan),
      choice: {
        question: '请确认故事大纲，或直接输入修改意见：',
        options: [
          { id: 'step1-next', label: '确认进入下一步' },
          { id: 'step1-chars', label: '查看角色图' },
          { id: 'step1-reset', label: '重新开始' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'story', 1) : null,
    });
  }
  if (stage === 'script') {
    return buildDramaReply({
      text: pre + formatDramaScriptStep(plan),
      choice: {
        question: '请确认本集剧本，或直接输入修改意见：',
        options: [
          { id: 'step2-next', label: '确认进入下一步' },
          { id: 'step2-story', label: '查看故事大纲' },
          { id: 'step2-back', label: '返回第 1 步' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'script', 1) : null,
    });
  }
  if (stage === 'style') {
    return buildDramaReply({
      text: pre + formatDramaStyleStep(plan),
      choice: {
        question: '请确认画风设定，或直接输入修改意见：',
        options: [
          { id: 'step3-next', label: '确认进入下一步' },
          { id: 'step3-script', label: '查看分集剧本' },
          { id: 'step3-back', label: '返回第 2 步' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'setting', 1) : null,
    });
  }
  if (stage === 'characters') {
    const summary = computeDramaAssetSummary(sess, project);
    if (project && summary.characters.ready > 0) {
      return buildCharactersRichReply(sess, project, pre.trim(), cfg);
    }
    return buildDramaReply({
      text: pre + formatDramaCharactersStep(plan),
      choice: {
        question: '推荐先在本步生成角色定妆照确认形象，也可直接进入场景：',
        options: [
          { id: 'step4-gen', label: '生成角色定妆照' },
          { id: 'step4-edit', label: '修改角色设定' },
          { id: 'step4-skip', label: '跳过生图直接进入场景' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'character', 1) : null,
    });
  }
  if (stage === 'scenes') {
    return buildDramaReply({
      text: pre + formatDramaScenesStep(plan),
      choice: {
        question: '请确认场景设定，或直接输入修改意见：',
        options: [
          { id: 'step5-next', label: '确认进入下一步' },
          { id: 'step5-chars', label: '查看角色图' },
          { id: 'step5-back', label: '返回第 4 步' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'setting', 1) : null,
    });
  }
  if (stage === 'shots') {
    return buildDramaReply({
      text: pre + formatDramaShotsStep(plan),
      choice: {
        question: '请确认分镜脚本，确认后将进入第 7 步生成关键帧与视频：',
        options: [
          { id: 'step6-next', label: '确认进入下一步' },
          { id: 'step6-chars', label: '查看角色图' },
          { id: 'step6-back', label: '返回第 5 步' },
        ],
        allowCustom: true,
      },
      dramaCard: project ? buildDramaCardMeta(project, 'image', 1) : null,
    });
  }
  return buildDramaStepViewReply(sess, project, cfg, null, stage, '');
}

async function reviseDramaPlanPart(ctx, cfg, plan, feedback, stage, profileId) {
  const profile = resolveTextProfile(cfg, profileId);
  if (!profileReady(profile)) return { plan, changed: false };
  const stageNames = { story: '故事大纲、题材、简介、场景设定', style: '画风与视觉风格', characters: '角色设定', scenes: '场景设定', shots: '分镜剧本' };
  const stageName = stageNames[stage] || '短剧方案';
  const schemaByStage = {
    story: '{"title":"...","genre":"...","synopsis":"...","setting":"...","scenes":[{"name":"...","description":"...","imagePrompt":"..."}]}',
    style: '{"style":"..."}',
    characters: '{"characters":[{"name":"...","bio":"...","appearance":"..."}]}',
    scenes: '{"scenes":[{"name":"...","description":"...","imagePrompt":"..."}]}',
    shots: '{"shots":[{"title":"...","script":"...","imagePrompt":"...","videoPrompt":"...","durationSec":5}]}',
  };
  const schema = schemaByStage[stage] || schemaByStage.story;
  // Keep the prompt compact: never send episodeScript (it can be 7k+ chars and makes
  // the model echo/truncate a huge JSON blob when only one step is being revised).
  const compactPlan = { ...plan };
  delete compactPlan.episodeScript;
  delete compactPlan.scriptText;
  const prompt =
    '你是短剧编剧兼导演。请根据用户修改意见修改以下短剧方案的「' + stageName + '」部分。\n' +
    '只输出修改后的 JSON 对象（不要 markdown 代码块，不要解释，不要输出 schema 之外的字段），格式：\n' +
    schema + '\n\n' +
    '当前方案：\n' + JSON.stringify(compactPlan) + '\n\n' +
    '用户修改意见：\n' + feedback + '\n\n' +
    '要求：只修改与意见相关的部分，未提及的内容尽量保持原样；角色 1-6 个；场景 1-4 个；镜头 1-12 个；镜头时长 4-30 秒的整数。\n' +
    '如果修改的是分镜/角色/场景：必须把当前方案 characters 中已有的外貌、服装、裸露/姿势/特写等细节落实到分镜的 script、imagePrompt、videoPrompt 中，不要丢失用户强调的服装与镜头要求。';
  const callModel = async (promptText) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180000);
    try {
      return await completeTextModel(ctx, profile, [{ role: 'user', content: promptText }], { signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  const hasStagePatch = (parsed) => {
    if (!parsed || typeof parsed !== 'object') return false;
    if (stage === 'story') return ['title', 'genre', 'synopsis', 'setting'].some((k) => typeof parsed[k] === 'string' && parsed[k].trim()) || (Array.isArray(parsed.scenes) && parsed.scenes.length > 0);
    if (stage === 'style') return typeof parsed.style === 'string' && parsed.style.trim().length > 0;
    if (stage === 'characters') return Array.isArray(parsed.characters) && parsed.characters.length > 0;
    if (stage === 'scenes') return Array.isArray(parsed.scenes) && parsed.scenes.length > 0;
    if (stage === 'shots') return Array.isArray(parsed.shots) && parsed.shots.length > 0;
    return true;
  };
  try {
    let reply = await callModel(prompt);
    let parsed = parseJsonLoose(reply);
    if (!hasStagePatch(parsed)) {
      console.log('revise drama plan invalid first reply (len=' + String(reply || '').length + '):', String(reply || '').slice(0, 240));
      reply = await callModel(prompt + '\n\n注意：上一次输出不是完整合法 JSON（可能被截断）。请重新只输出一个完整合法的 JSON 对象，不要任何解释或 markdown。');
      parsed = parseJsonLoose(reply);
    }
    if (!hasStagePatch(parsed)) {
      console.log('revise drama plan invalid after retry (len=' + String(reply || '').length + '):', String(reply || '').slice(0, 240));
      return { plan, changed: false };
    }
    const next = { ...plan };
    let changed = false;
    if (stage === 'story') {
      for (const k of ['title', 'genre', 'synopsis', 'setting']) {
        if (typeof parsed[k] === 'string' && parsed[k].trim()) {
          next[k] = parsed[k].trim();
          changed = true;
        }
      }
      if (Array.isArray(parsed.scenes) && parsed.scenes.length) {
        next.scenes = parsed.scenes.slice(0, 4).map((sc, i) => ({
          name: String((sc && sc.name) || ('场景 ' + (i + 1))),
          description: String((sc && sc.description) || ''),
          imagePrompt: String((sc && sc.imagePrompt) || `${plan.title}，场景 ${i + 1}，竖屏电影感场景`),
        }));
        changed = true;
      }
    } else if (stage === 'style') {
      if (typeof parsed.style === 'string' && parsed.style.trim()) {
        next.style = parsed.style.trim();
        changed = true;
      }
    } else if (stage === 'characters') {
      if (Array.isArray(parsed.characters) && parsed.characters.length) {
        next.characters = parsed.characters.map((c, i) => ({
          name: String((c && c.name) || ('角色 ' + (i + 1))).trim(),
          bio: String((c && c.bio) || '本剧主要角色。'),
          appearance: String((c && c.appearance) || '年轻东亚面孔，现代日常服装'),
        }));
        changed = true;
      }
    } else if (stage === 'scenes') {
      if (Array.isArray(parsed.scenes) && parsed.scenes.length) {
        next.scenes = parsed.scenes.slice(0, 4).map((sc, i) => ({
          name: String((sc && sc.name) || ('场景 ' + (i + 1))),
          description: String((sc && sc.description) || ''),
          imagePrompt: String((sc && sc.imagePrompt) || `${plan.title}，场景 ${i + 1}，竖屏电影感场景`),
        }));
        changed = true;
      }
    } else if (stage === 'shots') {
      if (Array.isArray(parsed.shots) && parsed.shots.length) {
        next.shots = parsed.shots.slice(0, 12).map((sh, i) => {
          let dur = Number(sh && sh.durationSec);
          if (!Number.isFinite(dur) || dur < 4) dur = 5;
          if (dur > 30) dur = 30;
          return {
            title: String((sh && sh.title) || ('镜头 ' + (i + 1))),
            script: String((sh && sh.script) || ''),
            imagePrompt: String((sh && sh.imagePrompt) || (plan.shots && plan.shots[0] && plan.shots[0].imagePrompt) || plan.title),
            videoPrompt: String((sh && sh.videoPrompt) || (sh && sh.script) || ''),
            durationSec: Math.round(dur),
          };
        });
        changed = true;
      }
    }
    return { plan: next, changed };
  } catch (e) {
    console.log('revise drama plan failed:', e && e.message ? e.message : e);
    return { plan, changed: false };
  }
}

const DRAMA_STEPS = [
  { key: 'story', label: '故事', hint: '确认故事大纲、题材、简介与主线冲突。' },
  { key: 'script', label: '剧本', hint: '写出本集的对白、动作和情节转折。' },
  { key: 'style', label: '画风', hint: '确认整体画风、色彩与画面质感。' },
  { key: 'characters', label: '角色', hint: '确认真人角色的姓名、小传、外貌与服装设定。' },
  { key: 'scenes', label: '场景', hint: '确认主要场景设定、氛围与关键视觉。' },
  { key: 'shots', label: '分镜', hint: '确认镜头拆分、景别、运镜、提示词与时长。' },
  { key: 'video', label: '视频', hint: '生成角色定妆照、分镜关键帧与视频镜头。' },
  { key: 'cut', label: '成片', hint: '检查并生成成片剪辑。' },
  { key: 'cover', label: '封面', hint: '生成短剧封面并完成项目。' },
];

function resolveImageProfile(cfg, key) {
  const base = (cfg && cfg.image) || {};
  const models = Array.isArray(base.models) ? base.models : [];
  const found = key ? models.find((m) => m && (String(m.key) === String(key) || String(m.model) === String(key))) : null;
  if (!found) return { ...base };
  const merged = { ...base, ...found };
  merged.headers = { ...(base.headers || {}), ...(found.headers || {}) };
  merged.extraBody = { ...(base.extraBody || {}), ...(found.extraBody || {}) };
  delete merged.models;
  return merged;
}

function resolveVideoProfile(cfg, key) {
  const base = (cfg && cfg.video) || {};
  const models = Array.isArray(base.models) ? base.models : [];
  const found = key ? models.find((m) => m && (String(m.key) === String(key) || String(m.model) === String(key))) : null;
  if (!found) return { ...base };
  const merged = { ...base, ...found };
  merged.headers = { ...(base.headers || {}), ...(found.headers || {}) };
  merged.extraBody = { ...(base.extraBody || {}), ...(found.extraBody || {}) };
  if (found.submitBody !== undefined) merged.submitBody = found.submitBody;
  delete merged.models;
  return merged;
}

function getDramaModelOptions(cfg) {
  const textModels = cfg && cfg.text && Array.isArray(cfg.text.models) ? cfg.text.models : [];
  const text = textModels.length
    ? textModels.map((m, i) => ({
        id: String(m.id !== undefined ? m.id : (m.slug || m.model || i + 1)),
        label: (m.name || m.label || m.model || ('文本模型 ' + (i + 1))) + ' · 编排免费',
      }))
    : [{ id: 'default', label: (cfg && cfg.text && cfg.text.model ? cfg.text.model : 'VicVic AI') + ' · 编排免费' }];

  const imageModels = cfg && cfg.image && Array.isArray(cfg.image.models) ? cfg.image.models : [];
  const image = imageModels.length
    ? imageModels.map((m, i) => ({
        key: String(m.key !== undefined ? m.key : (m.model || i + 1)),
        label: m.label || m.name || m.model || ('图片模型 ' + (i + 1)),
      }))
    : [{ key: 'default', label: (cfg && cfg.image && cfg.image.model) || '默认图片模型' }];

  const videoModels = cfg && cfg.video && Array.isArray(cfg.video.models) ? cfg.video.models : [];
  const video = videoModels.length
    ? videoModels.map((m, i) => ({
        key: String(m.key !== undefined ? m.key : (m.model || i + 1)),
        label: m.label || m.name || m.model || ('视频模型 ' + (i + 1)),
      }))
    : [{ key: 'default', label: (cfg && cfg.video && cfg.video.model) || '默认视频模型' }];

  return { text, image, video };
}

function getDramaPrefs(db, cfg) {
  const opts = getDramaModelOptions(cfg);
  const project=Scope.current()?.p;
  const cur = {...(project?.modelPrefs || (db && db.data && isObject(db.data.dramaPrefs) ? db.data.dramaPrefs : {}))};
  const old=project?.studio?.plan;
  if(old&&!project.modelPrefs){
    const candidates=opts.image.filter(o=>resolveImageProfile(cfg,o.key).model===old.modelName);
    if(old.modelKey||candidates.length===1)cur.imageModelKey=old.modelKey||candidates[0].key;
  }
  const prefs = {
    textModelId: opts.text.some((x) => x.id === String(cur.textModelId)) ? String(cur.textModelId) : opts.text[0].id,
    imageModelKey: opts.image.some((x) => x.key === String(cur.imageModelKey)) ? String(cur.imageModelKey) : opts.image[0].key,
    videoModelKey: opts.video.some((x) => x.key === String(cur.videoModelKey)) ? String(cur.videoModelKey) : opts.video[0].key,
  };
  if (db && db.data && !project) db.data.dramaPrefs = prefs;
  return prefs;
}

function dramaStageIndex(stage, total) {
  if (stage === 'done') return total;
  const i = DRAMA_STEPS.findIndex((x) => x.key === stage);
  return i >= 0 ? i + 1 : 1;
}

function formatDramaStoryStep(plan) {
  const lines = plan.scenes && plan.scenes.length
    ? plan.scenes.map((s, i) => (i + 1) + '. ' + s.name + '：' + s.description).join('\n')
    : ('- ' + (plan.setting || ''));
  return (
    '【第 1 步 / 共 9 步 · 故事】\n\n' +
    '标题：' + plan.title + '\n' +
    '类型：' + plan.genre + '\n' +
    '简介：' + plan.synopsis + '\n' +
    '场景设定：' + (plan.setting || '') + '\n' +
    (lines ? '\n主要场景：\n' + lines + '\n' : '') +
    '\n请回复「确认」进入第 2 步（剧本）；也可以直接回复修改意见，例如「标题改成…」「简介再悬疑一点」。\n如需换一部新小说：发送「重新开始」，或直接粘贴新的小说正文（较长文本会自动识别为新故事重新开始）。'
  );
}

function formatDramaScriptStep(plan) {
  const text = plan.episodeScript || plan.scriptText || '（暂无剧本）';
  return (
    '【第 2 步 / 共 9 步 · 剧本】\n\n' +
    text + '\n\n' +
    '请回复「确认」进入第 3 步（画风）；也可以直接回复修改意见，例如「对白更口语化」「加强结尾反转」；回复「重新开始」可从头再来。'
  );
}

function formatDramaStyleStep(plan) {
  return (
    '【第 3 步 / 共 9 步 · 画风】\n\n' +
    '画风与视觉质感：' + (plan.style || '') + '\n\n' +
    '请回复「确认」进入第 4 步（角色）；也可以直接回复修改意见，例如「改成赛博朋克霓虹夜景」「更写实电影感」。'
  );
}

function formatDramaCharactersStep(plan) {
  const lines = plan.characters.map((c, i) =>
    (i + 1) + '. ' + c.name + '\n   小传：' + c.bio + '\n   外貌：' + c.appearance
  );
  return (
    '【第 4 步 / 共 9 步 · 角色】\n\n' +
    lines.join('\n\n') + '\n\n' +
    '推荐点击下方「生成角色定妆照」在本步先看角色图并按需重绘；也可以直接回复修改意见，或点击「跳过生图直接进入场景」。'
  );
}

function formatDramaScenesStep(plan) {
  const scenes = plan.scenes || [];
  const lines = scenes.map((s, i) =>
    (i + 1) + '. ' + s.name + '\n   设定与氛围：' + s.description + '\n   画面提示词：' + s.imagePrompt
  );
  return (
    '【第 5 步 / 共 9 步 · 场景】\n\n' +
    (lines.join('\n\n') || '（暂无场景）') + '\n\n' +
    '请回复「确认」进入第 6 步（分镜）；也可以直接回复修改意见，例如「增加一个雨夜街角场景」「第二个场景改成室内」。'
  );
}

function formatDramaShotsStep(plan) {
  const lines = plan.shots.map((sh, i) =>
    '镜头 ' + (i + 1) + ' · ' + sh.title + '（' + sh.durationSec + ' 秒）\n' +
    '   脚本：' + sh.script + '\n' +
    '   景别/运镜：' + (sh.shotSize || sh.camera || '按剧情自动安排') + '\n' +
    '   关键帧提示词：' + sh.imagePrompt + '\n' +
    '   视频动态：' + sh.videoPrompt
  );
  return (
    '【第 6 步 / 共 9 步 · 分镜】\n\n' +
    lines.join('\n\n') + '\n\n' +
    '请回复「确认」进入第 7 步（视频）：开始使用图片模型与视频模型生成角色定妆、关键帧和视频；也可以直接回复修改意见，例如「第二个镜头改成近景特写」「分镜增加到 4 个」。'
  );
}

async function generateEpisodeScript(ctx, cfg, plan, profileId, feedback, sourceText) {
  const profile = resolveTextProfile(cfg, profileId);
  const fallback = (plan.shots || []).map((s, i) => '第 ' + (i + 1) + ' 场：' + s.title + '\n' + s.script).join('\n\n') || plan.synopsis || '';
  if (!profileReady(profile)) {
    return fallback;
  }
  let source = String(sourceText || '').trim();
  if (source.length > 80000) source = source.slice(0, 80000) + '\n\n（原著后续内容略…）';
  const prompt =
    '你是短剧编剧，请根据下面的【原著正文】和方案写出本集可拍摄剧本。\n' +
    '严格要求：\n' +
    '1. 忠实原著：人物姓名、身份关系、剧情顺序、关键对白尽量直接使用原著原句，不得自行改名、改关系、改情节或提前剧透后续章节；\n' +
    '2. 只做剧本化格式改编：场景标题、画面动作、人物对白、旁白（如需要）、情节转折；\n' +
    '3. 本集从原著开篇第1章开始改编，不要跳到后面章节；\n' +
    '4. 用户在原著或修改意见中提出的人物外貌/服装等要求必须落实到动作/画面描述里；\n' +
    '5. 直接输出剧本正文（纯文本或 Markdown），不要输出 JSON，不要解释。\n\n' +
    (source ? '【原著正文】\n' + source + '\n\n' : '') +
    '【方案参考】\n标题：' + plan.title + '\n类型：' + plan.genre + '\n简介：' + plan.synopsis + '\n场景设定：' + (plan.setting || '') + '\n画风：' + (plan.style || '') + '\n' +
    '角色：\n' + (plan.characters || []).map((c) => '- ' + c.name + '：' + c.bio + '；外貌：' + c.appearance).join('\n') + '\n' +
    (source ? '' : ('分镜参考：\n' + (plan.shots || []).map((s, i) => (i + 1) + '. ' + s.title + '：' + s.script).join('\n') + '\n')) +
    (feedback ? '\n\n用户修改意见：' + feedback + '\n请结合原著正文与修改意见重写本集剧本，仍须忠实原著。' : '');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 300000);
    let text = '';
    try {
      text = await completeTextModel(ctx, profile, [{ role: 'user', content: prompt }], { signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
    const out = String(text || '').trim();
    return out || fallback;
  } catch (e) {
    console.log('generate episode script failed:', e && e.message ? e.message : e);
    return fallback;
  }
}

async function generateShotsFromScript(ctx, cfg, plan, profileId) {
  const profile = resolveTextProfile(cfg, profileId);
  const script = String(plan.episodeScript || plan.scriptText || '').trim();
  const existing = Array.isArray(plan.shots) ? plan.shots : [];
  const targetCount = Math.max(1, Math.min(6, existing.length || Number((cfg.drama && cfg.drama.shots) || 2)));
  if (!profileReady(profile) || !script) return existing;
  const schema = '{"shots":[{"title":"...","script":"...","imagePrompt":"...","videoPrompt":"...","durationSec":5}]}';
  const prompt =
    '你是短剧分镜师。请只根据下面的【本集剧本】拆分分镜。\n' +
    '严格要求：\n' +
    '1. 只能使用【本集剧本】中已经出现的人物、场景、对白和剧情，严禁引用后续章节的人物/事件/地点；本集剧本没有出现的内容一律不要写；\n' +
    '2. 恰好输出 ' + targetCount + ' 个镜头，按顺序完整覆盖本集剧本（从开篇到结尾）；\n' +
    '3. 每个镜头 durationSec 为 4-30 的整数；\n' +
    '4. 必须把【角色设定】中的外貌、服装、裸露/姿势/特写要求写进每个镜头的 script、imagePrompt、videoPrompt；\n' +
    '5. 只输出 JSON 对象（不要 markdown 代码块，不要解释，不要输出 schema 之外的字段）：\n' +
    schema + '\n\n' +
    '【本集剧本】\n' + script + '\n\n' +
    '【角色设定】\n' +
    (plan.characters || []).map((c) => '- ' + c.name + '：' + c.bio + '；外貌：' + c.appearance).join('\n') + '\n' +
    '【画风】' + (plan.style || '') + '\n' +
    '【场景】' + (plan.scenes || []).map((sc) => sc.name + '：' + sc.description).join('；');
  const callModel = async (promptText) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180000);
    try {
      return await completeTextModel(ctx, profile, [{ role: 'user', content: promptText }], { signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  const parseShots = (reply) => {
    const parsed = parseJsonLoose(reply);
    if (!parsed || !Array.isArray(parsed.shots) || !parsed.shots.length) return null;
    return parsed.shots.slice(0, 12).map((sh, i) => {
      let dur = Number(sh && sh.durationSec);
      if (!Number.isFinite(dur) || dur < 4) dur = 10;
      if (dur > 30) dur = 30;
      return {
        title: String((sh && sh.title) || ('镜头 ' + (i + 1))),
        script: String((sh && sh.script) || ''),
        imagePrompt: String((sh && sh.imagePrompt) || (existing[0] && existing[0].imagePrompt) || plan.title),
        videoPrompt: String((sh && sh.videoPrompt) || (sh && sh.script) || ''),
        durationSec: Math.round(dur),
      };
    });
  };
  try {
    let reply = await callModel(prompt);
    let shots = parseShots(reply);
    if (!shots) {
      console.log('generate shots invalid first reply (len=' + String(reply || '').length + '):', String(reply || '').slice(0, 240));
      reply = await callModel(prompt + '\n\n注意：上一次输出不是完整合法 JSON（可能被截断）。请重新只输出一个完整合法的 JSON 对象，不要任何解释或 markdown。');
      shots = parseShots(reply);
    }
    return shots || existing;
  } catch (e) {
    console.log('generate shots from script failed:', e && e.message ? e.message : e);
    return existing;
  }
}

function parseRequestedImageCount(text) {
  const s = String(text || '');
  const zhDigit = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  const zhToNum = (str) => {
    const t = String(str || '');
    if (!t) return 0;
    let total = 0;
    let section = 0;
    for (const ch of t) {
      if (ch === '十') {
        section = (section || 1) * 10;
        total += section;
        section = 0;
      } else if (zhDigit[ch] !== undefined) {
        section = zhDigit[ch];
      } else return 0;
    }
    return total + section;
  };
  const clamp = (n) => Math.max(1, Math.min(20, Number(n) || 1));
  // "生成10张" / "给我画 5 张" / "来10张" / "再出4张"
  let m = s.match(/(?:生成|给我|帮我|画|做|来|出|再|要)\s*(\d{1,2})\s*(?:张|幅|副|个)/);
  if (m) return clamp(parseInt(m[1], 10));
  // "10张不同角度/图片/照片/画面/人像..." (avoid matching "10张桌子" etc.)
  m = s.match(/(\d{1,2})\s*张(?:不同|图片|图|照片|画面|人像|女|模特|成品)/);
  if (m) return clamp(parseInt(m[1], 10));
  // Chinese numerals: "生成十张" / "来五张"
  m = s.match(/(?:生成|给我|帮我|画|做|来|出|再|要)\s*([一二两三四五六七八九十]{1,3})\s*(?:张|幅|副|个)/);
  if (m) return clamp(zhToNum(m[1]));
  m = s.match(/([一二两三四五六七八九十]{1,3})\s*张(?:不同|图片|图|照片|画面|人像|女|模特|成品)/);
  if (m) return clamp(zhToNum(m[1]));
  return 1;
}

function createServer(options) {
  const opts = options || {};
  const userDataDir = opts.userDataDir;
  ensureDir(userDataDir);
  const configPath = opts.configPath || path.join(userDataDir, 'offline-config.json');
  const dbPath = path.join(userDataDir, 'offline-db.json');
  const mediaDir = path.join(userDataDir, 'offline-media');
  const uploadsDir = path.join(userDataDir, 'offline-uploads');
  ensureDir(mediaDir);
  ensureDir(uploadsDir);
  if (!fs.existsSync(configPath)) createDefaultConfig(configPath);
  const db = createDb(dbPath);
  const activeRequests = new Map();
  const emojiDir = opts.emojiDir || path.join(__dirname, 'emoji');
  const logoFile = opts.logoFile || path.join(__dirname, 'logo-512.png');

  const ctx = {
    userDataDir,
    configPath,
    dbPath,
    mediaDir,
    uploadsDir,
    db,
    baseUrl: '',
    port: 0,
  };

  const server = http.createServer(async (req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(parsed.pathname);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (p === '/drama/roles/health') return ok(res, {build:roleStudio.BUILD, pid:process.pid});
    const cfg = loadConfigFile(configPath);
    const bind=(b,mode)=>Scope.bind(ctx,req,b,mode,url=>{
      const file=mediaFileFromUrl(ctx,url);
      return file&&fs.existsSync(file);
    });
    if (p === '/drama/roles') {
      if (req.method !== 'POST' || (req.headers.origin && req.headers.origin !== 'null' &&
          req.headers.origin !== 'file://' && req.headers.origin !== ctx.baseUrl) ||
          !String(req.headers['content-type']).startsWith('application/json')) return fail(res,'本机客户端请求无效',403);
      try {
        const body=await readJsonBody(req),scope=bind(body,'roles');
        if(scope.error)return fail(res,scope.error,409);
        return ok(res,roleStudio.endpoint(ctx,cfg,body));
      }
      catch(e) {return fail(res,e.message,409);}
    }

    // static/local binary endpoints
    if (p === '/avatar.svg') {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="48" fill="#7c3aed"/><text x="48" y="61" font-size="38" font-family="sans-serif" text-anchor="middle" fill="#fff">L</text></svg>';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
      res.end(svg);
      return;
    }
    if (p.startsWith('/emoji/')) {
      const file = path.join(emojiDir, path.basename(p));
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': data.length, 'Cache-Control': 'max-age=86400' });
        res.end(data);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
      return;
    }
    if (p === '/logo-512.png') {
      if (fs.existsSync(logoFile)) {
        const data = fs.readFileSync(logoFile);
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': data.length });
        res.end(data);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
      return;
    }
    if (p.startsWith('/array/')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('');
      return;
    }
    if (p.startsWith('/media/') || p.startsWith('/m/')) {
      const rel = p.startsWith('/media/') ? p.slice('/media/'.length) : p.slice('/m/'.length);
      const file = path.join(mediaDir, path.basename(rel));
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': mimeFromExt(file), 'Content-Length': data.length, 'Cache-Control': 'no-cache' });
        res.end(data);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
      return;
    }
    if (p.startsWith('/upload/')) {
      const key = p.slice('/upload/'.length);
      if (req.method === 'PUT' || req.method === 'POST') {
        try {
          const buf = await readRawBody(req);
          const out = uploadPath(ctx, key);
          ensureDir(path.dirname(out));
          fs.writeFileSync(out, buf);
          const ct = (req.headers['content-type'] || '').split(';')[0].trim();
          const prev = db.data.uploads[key] || {};
          db.data.uploads[key] = { ...prev, mime: ct || prev.mime || mimeFromExt(out) };
          db.save();
          writeJson(res, 200, { ok: true });
        } catch (e) {
          writeJson(res, 500, { ok: false, msg: e.message });
        }
        return;
      }
      const file = uploadPath(ctx, key);
      if (fs.existsSync(file)) {
        const data = fs.readFileSync(file);
        const info = db.data.uploads[key] || {};
        res.writeHead(200, { 'Content-Type': info.mime || mimeFromExt(file), 'Content-Length': data.length });
        res.end(data);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
      return;
    }

    try {
      /* ------------------------------ auth/profile ----------------------------- */
      if (p === '/user/info' || p === '/user/profile/get') {
        return ok(res, buildProfile(ctx, cfg));
      }
      if (p === '/user/profile/update') {
        const body = await readJsonBody(req);
        if (typeof body.nickname === 'string' && body.nickname.trim()) db.data.profile.name = body.nickname.trim();
        if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) db.data.profile.avatar = body.avatarUrl.trim();
        db.save();
        return ok(res, buildProfile(ctx, cfg));
      }
      if (p === '/user/welcome-message/update') return ok(res, true);
      if (p === '/user/delete') return ok(res, true);
      if (p === '/user/avatar/sign') {
        const body = await readJsonBody(req);
        const mime = body.contentType || 'image/png';
        const objectKey = `avatars/${crypto.randomUUID()}.${extFromMime(mime)}`;
        db.data.uploads[objectKey] = { mime };
        db.save();
        const u = `${ctx.baseUrl}/upload/${encodeURIComponent(objectKey)}`;
        return ok(res, { putUrl: u, publicUrl: u, uploadUrl: u, objectKey });
      }
      if (p === '/block/list') return ok(res, []);
      if (p === '/block/add' || p === '/block/remove') return ok(res, true);
      if (p === '/report/create' || p === '/report/ai-content') return ok(res, true);

      /* ------------------------------ conversations ---------------------------- */
      const models = getModels(cfg);
      const agents = getAgents(cfg);
      if (p === '/conversation/list') {
        const rows = [];
        for (const rec of Object.values(db.data.conversations)) {
          if (rec.deletedAt) continue;
          const row = conversationRow(ctx, cfg, rec, models, agents);
          if (row) rows.push(row);
        }
        for (const g of Object.values(db.data.groups || {})) {
          rows.push({
            conv_type: 'group',
            target_id: g.id,
            display_name: g.name || '群聊',
            display_avatar: g.avatar || '',
            last_message: g.lastMessage || '',
            last_time: g.lastTime || g.createdAt || Date.now(),
            unread: 0,
            muted: false,
            pinned: false,
            cleared_at: null,
          });
        }
        for (const h of Object.values(db.data.humans || {})) {
          if (!h || !h.id) continue;
          if (!h.lastTime && !h.lastMessage) continue;
          rows.push({
            conv_type: 'human',
            target_id: h.id,
            display_name: h.name || h.id,
            display_avatar: h.avatar || '',
            last_message: h.lastMessage || '',
            last_time: h.lastTime || Date.now(),
            unread: 0,
            muted: false,
            pinned: false,
            cleared_at: null,
          });
        }
        return ok(res, rows);
      }
      if (p === '/conversation/deleted') {
        const rows = [];
        for (const rec of Object.values(db.data.conversations)) {
          if (!rec.deletedAt) continue;
          const row = conversationRow(ctx, cfg, rec, models, agents);
          if (row) rows.push(row);
        }
        return ok(res, rows);
      }
      if (p === '/conversation/read') {
        const body = await readJsonBody(req);
        if (body && body.convType && body.targetId !== undefined) {
          upsertConversation(db, cfg, body.convType, body.targetId);
        }
        return ok(res, true);
      }
      if (p === '/conversation/init') {
        const body = await readJsonBody(req);
        if (body && body.targetId) upsertConversation(db, cfg, 'human', body.targetId);
        return ok(res, {});
      }
      if (p === '/conversation/delete') {
        const body = await readJsonBody(req);
        const key = `${body.convType}:${body.targetId}`;
        const rec = db.data.conversations[key];
        if (rec) {
          rec.deletedAt = Date.now();
          db.data.deletedConversations[key] = rec;
          db.save();
        }
        return ok(res, true);
      }
      if (p === '/conversation/restore') {
        const body = await readJsonBody(req);
        const key = `${body.convType}:${body.targetId}`;
        const rec = db.data.conversations[key];
        if (rec) {
          rec.deletedAt = null;
          db.save();
        }
        return ok(res, true);
      }
      if (p === '/conversation/pin') {
        const body = await readJsonBody(req);
        const key = `${body.convType}:${body.targetId}`;
        const rec = db.data.conversations[key];
        if (rec) {
          rec.pinned = body.pinned !== undefined ? !!body.pinned : !rec.pinned;
          db.save();
        }
        return ok(res, { pinned: rec ? rec.pinned : !!body.pinned });
      }
      if (p === '/conversation/mute') {
        const body = await readJsonBody(req);
        const key = `${body.convType}:${body.targetId}`;
        const rec = db.data.conversations[key];
        if (rec) {
          rec.muted = body.muted !== undefined ? !!body.muted : !rec.muted;
          db.save();
        }
        return ok(res, { muted: rec ? rec.muted : !!body.muted });
      }
      if (p === '/conversation/clear') {
        const body = await readJsonBody(req);
        const key = `${body.convType}:${body.targetId}`;
        const rec = db.data.conversations[key];
        if (rec) {
          rec.clearedAt = Date.now();
          rec.lastMessage = '';
          rec.lastTime = Date.now();
          db.save();
        }
        if (body.convType === 'ai') db.data.aiHistory[String(body.targetId)] = [];
        if (body.convType === 'agent') db.data.agentHistory[String(body.targetId)] = [];
        if (body.convType === 'ai' || body.convType === 'agent') db.save();
        return ok(res, true);
      }
      if (p === '/group/history/clear') return ok(res, true);

      /* ------------------------------ lists/models ----------------------------- */
      if (p === '/im/token') {
        return ok(res, {
          token: 'local-im-token',
          appKey: 'local-im-app',
          userId: 'local-user-0001',
          provider: 'trtc',
          nav: 0,
          stats: 0,
        });
      }
      if (p === '/model/item/list') return ok(res, models);
      if (p === '/agent/list') return ok(res, agents);
      if (p === '/group/template/list') return ok(res, []);
      if (p === '/friend/list') return ok(res, Object.values(db.data.friends || {}));
      if (p === '/friend/request/list') return ok(res, []);
      if (p === '/friend/search') {
        const body = await readJsonBody(req);
        const uid = String(body.username || '').trim();
        const isSelf = uid === 'local-user-0001';
        const friend = (db.data.friends || {})[uid];
        return ok(res, {
          user_item_id: uid,
          user_info_id: uid,
          user_info_name: friend ? friend.user_info_name : (isSelf ? 'Local User' : '用户 ' + uid),
          user_info_username: friend ? friend.user_info_username : (isSelf ? 'local' : 'user_' + uid),
          user_info_email: friend ? friend.user_info_email : uid + '@local.test',
          user_info_avatar: friend ? friend.user_info_avatar : `${ctx.baseUrl}/avatar.svg`,
          relation: isSelf ? 'self' : friend ? 'accepted' : 'none',
        });
      }
      if (p === '/friend/request') {
        const body = await readJsonBody(req);
        const uid = String(body.addresseeId || '').trim();
        if (uid && !db.data.friends[uid]) {
          db.data.friends[uid] = {
            user_item_id: uid,
            user_info_name: '好友 ' + uid,
            user_info_username: 'user_' + uid,
            user_info_email: uid + '@local.test',
            user_info_avatar: `${ctx.baseUrl}/avatar.svg`,
          };
          db.save();
        }
        return ok(res, { status: 'accepted' });
      }
      if (p === '/friend/request/handle') return ok(res, true);
      if (p === '/user/profiles') {
        const body = await readJsonBody(req);
        const ids = Array.isArray(body.ids) ? body.ids : [];
        const profile = buildProfile(ctx, cfg);
        return ok(res, ids.map((id) => ({ ...profile, user_item_id: id })));
      }
      if (p === '/bot/list') return ok(res, []);
      if (p === '/apps/list') return ok(res, []);
      if (p === '/model/variant/list' || p === '/model/variant/select') return ok(res, { variants: [], selectedKey: null });

      /* ------------------------------- membership ------------------------------ */
      if (p === '/membership/status') {
        return ok(res, { plan: 'pro', is_pro: true, status: 'active', subscription: null });
      }
      if (p === '/credits/summary') {
        return ok(res, { balance: 999999, available: true });
      }
      if (p === '/credits/orders' || p === '/credits/consumptions' || p === '/usage/records') {
        return ok(res, { items: [], nextCursor: null });
      }
      if (p === '/credits/consent' || p.includes('/credits/stripe') || p.includes('/credits/xunhupay') || p.includes('/membership/stripe')) {
        return ok(res, {});
      }

      /* ------------------------------ local IM -------------------------------- */
      if (p === '/im/send') {
        const body = await readJsonBody(req);
        const convType = body.convType === 'group' ? 'group' : 'private';
        const targetId = String(body.targetId || '');
        const convId = imConvId(convType === 'group' ? 'group' : 'human', targetId);
        const now = Date.now();
        const msgId = randomId('im');
        const myMsg = {
          id: msgId,
          conversationId: convId,
          senderId: 'me',
          timestamp: now,
          text: String(body.text || ''),
          ...(body.translation ? { translation: body.translation } : {}),
          ...(body.quote ? { quote: body.quote } : {}),
        };
        pushImMessage(db, convId, myMsg);
        let replies = [];
        try {
          const modelsList = getModels(cfg);
          if (convType === 'group') {
            const g = (db.data.groups || {})[targetId];
            if (g) {
              g.lastMessage = String(body.text || '').slice(0, 120);
              g.lastTime = now;
              const aiMetas = (g.aiModelIds || []).map((mid) => {
                const model = modelsList.find((m) => String(m.id) === String(mid));
                return model ? { model, rongUserId: 'ai_' + model.id } : null;
              }).filter(Boolean);
              let targets = [];
              const mentioned = Array.isArray(body.mentionedUserIds) ? body.mentionedUserIds : [];
              if (body.mentionAll) targets = aiMetas;
              else if (mentioned.length) targets = aiMetas.filter((x) => mentioned.includes(x.rongUserId) || mentioned.includes(x.rongUserId.replace(/^ai_/, '')));
              else if (g.autoReply) targets = aiMetas;
              const history = (db.data.imMessages[convId] || []).slice(-8);
              for (const t of targets.slice(0, 3)) {
                try {
                  const txt = await generateLocalImReply(ctx, cfg, t.model.id, t.model.model_name, history, String(body.text || ''));
                  if (txt) {
                    const replyTs = Date.now() + 1 + replies.length;
                    const reply = {
                      id: randomId('im'),
                      conversationId: convId,
                      senderId: t.rongUserId,
                      timestamp: replyTs,
                      text: txt,
                    };
                    pushImMessage(db, convId, reply);
                    replies.push(reply);
                    g.lastMessage = txt.slice(0, 120);
                    g.lastTime = replyTs;
                  }
                } catch (e) {
                  const errReply = {
                    id: randomId('im'),
                    conversationId: convId,
                    senderId: t.rongUserId,
                    timestamp: Date.now() + 1 + replies.length,
                    text: '⚠️ 回复失败：' + (e && e.message ? e.message : String(e)),
                  };
                  pushImMessage(db, convId, errReply);
                  replies.push(errReply);
                }
              }
              db.save();
            }
          } else {
            const human = ensureHumanMeta(db, targetId);
            human.lastMessage = String(body.text || '').slice(0, 120);
            human.lastTime = now;
            if (targetId.startsWith('bot_')) {
              const bot = (db.data.bots || {})[targetId] || Object.values(db.data.bots || {}).find((b) => b.rongUserId === targetId);
              const botName = bot ? bot.name : 'AI Bot';
              const history = (db.data.imMessages[convId] || []).slice(-8);
              try {
                const txt = await generateLocalImReply(ctx, cfg, undefined, botName, history, String(body.text || ''));
                if (txt) {
                  const reply = {
                    id: randomId('im'),
                    conversationId: convId,
                    senderId: targetId,
                    timestamp: Date.now() + 1,
                    text: txt,
                  };
                  pushImMessage(db, convId, reply);
                  replies.push(reply);
                  human.lastMessage = txt.slice(0, 120);
                  human.lastTime = reply.timestamp;
                }
              } catch (e) {
                const reply = {
                  id: randomId('im'),
                  conversationId: convId,
                  senderId: targetId,
                  timestamp: Date.now() + 1,
                  text: '⚠️ 回复失败：' + (e && e.message ? e.message : String(e)),
                };
                pushImMessage(db, convId, reply);
                replies.push(reply);
              }
            }
            db.save();
          }
        } catch (e) {
          console.log('im send reply error', e && e.message ? e.message : e);
        }
        return ok(res, { messageUId: msgId, sentTime: now, replies });
      }
      if (p === '/im/message/list') {
        const body = await readJsonBody(req);
        let convId = '';
        if (body.groupId) {
          convId = imConvId('group', body.groupId);
        } else if (body.peerId) {
          const peer = String(body.peerId);
          convId = imConvId('human', peer);
          const bot = (db.data.bots || {})[peer] || Object.values(db.data.bots || {}).find((b) => b.rongUserId === peer);
          const friend = (db.data.friends || {})[peer];
          ensureHumanMeta(db, peer, bot ? bot.name : friend ? friend.user_info_name : undefined, bot ? bot.avatarUrl : friend ? friend.user_info_avatar : undefined);
        }
        let list = (db.data.imMessages[convId] || []).slice();
        if (body.before) list = list.filter((m) => m.timestamp < Number(body.before));
        const limit = Math.max(1, Math.min(200, Number(body.limit) || 30));
        list = list.slice(-limit);
        return ok(res, { messages: list.map((m) => toRawImMessage(db, m, 'local-user-0001')), hasMore: false });
      }
      if (p === '/im/message/recall' || p === '/im/message/delete') {
        const body = await readJsonBody(req);
        for (const arr of Object.values(db.data.imMessages || {})) {
          const idx = arr.findIndex((m) => m.id === body.msgUid);
          if (idx >= 0) {
            if (p.endsWith('recall')) arr[idx] = { ...arr[idx], recalled: true, text: '' };
            else arr.splice(idx, 1);
            db.save();
            break;
          }
        }
        return ok(res, true);
      }

      /* -------------------------------- groups --------------------------------- */
      if (p === '/group/create') {
        const body = await readJsonBody(req);
        const gid = 'g' + crypto.randomBytes(5).toString('hex');
        const memberIds = Array.isArray(body.memberIds) ? body.memberIds.map(String) : [];
        const aiModelIds = Array.isArray(body.aiModelIds) ? body.aiModelIds : [];
        const group = {
          id: gid,
          name: String(body.groupName || '群聊').trim() || '群聊',
          ownerId: 'local-user-0001',
          members: Array.from(new Set(['local-user-0001', ...memberIds])),
          aiModelIds,
          createdAt: Date.now(),
          lastMessage: '',
          lastTime: Date.now(),
          autoReply: 1,
          aiRelay: 1,
          aiRelayDefaultOn: false,
          templateSlug: body.templateSlug || null,
          avatar: '',
        };
        db.data.groups[gid] = group;
        for (const mid of memberIds) {
          if (!db.data.friends[mid]) {
            db.data.friends[mid] = {
              user_item_id: mid,
              user_info_name: '好友 ' + mid,
              user_info_username: 'user_' + mid,
              user_info_email: mid + '@local.test',
              user_info_avatar: `${ctx.baseUrl}/avatar.svg`,
            };
          }
        }
        db.save();
        return ok(res, { groupId: gid, name: group.name });
      }
      if (p === '/group/members') {
        const body = await readJsonBody(req);
        const gid = String(body.groupId || '');
        const g = (db.data.groups || {})[gid];
        if (!g) return fail(res, 'group not found', 404);
        const prof = buildProfile(ctx, cfg);
        // humanProfiles is an array of { id, name, avatar } (client calls .map on it).
        const humanProfiles = [{ id: 'local-user-0001', name: prof.user_info_name, avatar: prof.user_info_avatar }];
        for (const uid of g.members || []) {
          if (uid === 'local-user-0001') continue;
          const f = (db.data.friends || {})[uid];
          if (f) humanProfiles.push({ id: uid, name: f.user_info_name, avatar: f.user_info_avatar || '' });
        }
        const aiMembers = (g.aiModelIds || []).map((mid) => {
          const m = models.find((x) => String(x.id) === String(mid)) || { id: mid, model_name: 'AI ' + mid, avatar_url: '' };
          return { rongUserId: 'ai_' + m.id, name: m.model_name, avatarUrl: m.avatar_url || '' };
        });
        return ok(res, {
          members: g.members || ['local-user-0001'],
          aiMembers,
          agentMembers: [],
          humanProfiles,
          ownerId: g.ownerId || 'local-user-0001',
          autoReply: g.autoReply ? 1 : 0,
          aiRelay: g.aiRelay ? 1 : 0,
          templateSlug: g.templateSlug || null,
          aiRelayDefaultOn: false,
        });
      }
      if (p === '/group/update') {
        const body = await readJsonBody(req);
        const g = (db.data.groups || {})[body.groupId];
        if (!g) return fail(res, 'group not found', 404);
        if (body.name !== undefined) g.name = String(body.name || g.name);
        if (body.avatarUrl !== undefined) g.avatar = String(body.avatarUrl || '');
        db.save();
        return ok(res, { groupId: g.id, name: g.name, avatarUrl: g.avatar || '' });
      }
      if (p === '/group/auto-reply') {
        const body = await readJsonBody(req);
        const g = (db.data.groups || {})[body.groupId];
        if (g) g.autoReply = body.enabled === undefined ? !g.autoReply : (body.enabled ? 1 : 0);
        db.save();
        return ok(res, { autoReply: g ? (g.autoReply ? 1 : 0) : 0 });
      }
      if (p === '/group/ai-relay') {
        const body = await readJsonBody(req);
        const g = (db.data.groups || {})[body.groupId];
        if (g) g.aiRelay = body.enabled === undefined ? !g.aiRelay : (body.enabled ? 1 : 0);
        db.save();
        return ok(res, { aiRelay: g ? (g.aiRelay ? 1 : 0) : 0 });
      }
      if (p === '/group/member/add' || p === '/group/member/remove') {
        const body = await readJsonBody(req);
        const g = (db.data.groups || {})[body.groupId];
        if (g) {
          if (p.endsWith('/add')) {
            const ids = Array.isArray(body.memberIds) ? body.memberIds : body.memberId ? [body.memberId] : [];
            g.members = Array.from(new Set([...(g.members || []), ...ids.map(String)]));
            if (Array.isArray(body.aiModelIds)) g.aiModelIds = Array.from(new Set([...(g.aiModelIds || []), ...body.aiModelIds]));
          } else {
            g.members = (g.members || []).filter((x) => x !== body.memberId);
            g.aiModelIds = (g.aiModelIds || []).filter((x) => String(x) !== String(body.memberId));
          }
          db.save();
        }
        return ok(res, true);
      }
      if (p === '/group/members/list') return ok(res, []);

      /* --------------------------------- bots ---------------------------------- */
      if (p === '/bot/quota') {
        return ok(res, { limited: false, payable: false, unlocked: true, limit: 99, used: Object.keys(db.data.bots || {}).length });
      }
      if (p === '/bot/create') {
        const count = Object.keys(db.data.bots || {}).length;
        const id = 'bot_' + crypto.randomBytes(8).toString('hex');
        const rongUserId = 'bot_' + crypto.randomBytes(16).toString('hex');
        const bot = {
          id,
          rongUserId,
          name: 'AI Bot ' + (count + 1),
          avatarUrl: '',
          createdAt: Date.now(),
          online: true,
          pairCode: 'LOCAL01',
        };
        db.data.bots[rongUserId] = bot;
        db.save();
        return ok(res, {
          id,
          botId: id,
          rongUserId,
          name: bot.name,
          avatarUrl: bot.avatarUrl,
          reused: false,
          pairCode: null,
          pairCodeExpiresAt: null,
        });
      }
      if (p === '/bot/list') return ok(res, Object.values(db.data.bots || {}));
      if (p === '/bot/runtime') return ok(res, { online: true, state: 'idle', agent: 'local', model: { label: 'Local LLM' } });
      if (p === '/bot/pair-code') {
        const body = await readJsonBody(req);
        const bot = Object.values(db.data.bots || {}).find((b) => b.id === body.botId) || Object.values(db.data.bots || {})[0];
        const code = (bot && bot.pairCode) || 'LOCAL01';
        return ok(res, { code, expiresAt: Date.now() + 3600000 });
      }
      if (p === '/bot/pair-code/status') return ok(res, { state: 'connected', agent: 'local' });
      if (p === '/bot/delete') {
        const body = await readJsonBody(req);
        for (const [k, v] of Object.entries(db.data.bots || {})) {
          if (v.id === body.botId || v.rongUserId === body.botId) {
            delete db.data.bots[k];
            db.save();
            break;
          }
        }
        return ok(res, true);
      }

      /* --------------------------- drama UI / prefs --------------------------- */
      if (p === '/drama/model-options') {
        return ok(res, getDramaModelOptions(cfg));
      }
      if(p==='/drama/session/switch'&&req.method==='POST'){
        const scope=bind(await readJsonBody(req),'switch');
        if(scope.error)return fail(res,scope.error,409);
        db.save(true);
        return ok(res,{projectId:scope.id,episode:scope.ep,stage:scope.sess.stage});
      }
      if (p === '/drama/prefs') {
        const opts = getDramaModelOptions(cfg);
        const body=req.method==='POST'?await readJsonBody(req):Object.fromEntries(parsed.searchParams);
        const scope=body.projectId?bind(body,'prefs'):{};
        if(scope.error||scope.foreign)return fail(res,'请先继续该项目',409);
        const cur = getDramaPrefs(db, cfg);
        const previous=cur.imageModelKey;
        if (req.method === 'POST') {
          if(body.imageModelKey&&!opts.image.some(x=>x.key===body.imageModelKey))return fail(res,'模型已不可用',409);
          if (body && body.textModelId && opts.text.some((x) => x.id === String(body.textModelId))) cur.textModelId = String(body.textModelId);
          if (body && body.imageModelKey && opts.image.some((x) => x.key === String(body.imageModelKey))) cur.imageModelKey = String(body.imageModelKey);
          if (body && body.videoModelKey && opts.video.some((x) => x.key === String(body.videoModelKey))) cur.videoModelKey = String(body.videoModelKey);
          if(scope.p){
            scope.p.modelPrefs=cur;
            const q=scope.p.studio?.plan;
            if(q?.state==='preview'&&(previous!==cur.imageModelKey||q.modelKey&&q.modelKey!==cur.imageModelKey||q.modelName!==resolveImageProfile(cfg,cur.imageModelKey).model)){
              q.modelChanged=true;
              if(Scope.dialog(scope.sess))Scope.dialog(scope.sess).actions=[];
            }
          }else db.data.dramaPrefs = cur;
          db.save();
        }
        return ok(res, { prefs: cur, options: opts });
      }
      if (p === '/drama/session/state') {
        const scope=bind(req.method==='POST'?await readJsonBody(req):Object.fromEntries(parsed.searchParams),'state');
        if(scope.error)return fail(res,scope.error,409);
        const sess=scope.sess;
        const prefs = getDramaPrefs(db, cfg);
        const stage = sess ? sess.stage : null;
        const total = DRAMA_STEPS.length;
        const step = dramaStageIndex(stage, total);
        const projectId = sess ? sess.projectId || null : null;
        const project = projectId && db.data.dramas ? db.data.dramas[projectId] : null;
        const roleBusy = roleStudio.summary(project)?.busy;
        const generating = !!(project?.generating || roleBusy);
        const generatingStep = roleBusy ? 'characters' : generating && project.generatingStep ? String(project.generatingStep) : '';
        const assetSummary = computeDramaAssetSummary(sess, project && project.episodeCount>1 ? {
          ...project,assets:Object.fromEntries(Object.entries(project.assets||{}).map(([k,v])=>[k,Array.isArray(v)&&k!=='character'?v.filter(a=>Number(a.episode||1)===scope.ep):v])),
          shots:project.shots?.filter(x=>Number(x.episode||1)===scope.ep),
          docs:{...project.docs,script:project.docs?.script?.filter(x=>Number(x.episode||1)===scope.ep)}
        }:project);
        const recentErrors = project && Array.isArray(project.recentErrors) ? project.recentErrors.slice(0, 10) : [];
        return ok(res, {
          mode: (cfg.drama && cfg.drama.mode) || 'auto',
          stage,
          step,
          total,
          steps: DRAMA_STEPS,
          generating,
          generatingStep,
          assetSummary,title:project?.title,episode:scope.ep,epoch:scope.active.epoch,
          recentErrors:recentErrors.filter(x=>Number(x.episode||1)===scope.ep),
          projectId,
          prefs,
          options: getDramaModelOptions(cfg),
        });
      }

      /* ------------------------------- workspace ------------------------------- */
      if (p === '/workspace/list') return ok(res, { items: [], nextCursor: null });
      if (p === '/workspace/open') return ok(res, null);
      if (p === '/workspace/delete' || p === '/workspace/rename' || p === '/workspace/save') return ok(res, { changed: false, title: null });
      if (p === '/workspace/render' || p === '/workspace/render/status') return ok(res, { status: 'ready', videoUrl: null });
      if (p === '/workspace/new' || p === '/workspace/new/status' || p === '/workspace/new/artifacts' || p === '/workspace/new/artifacts/status') return ok(res, {});
      if (p === '/drama/list') {
        const items = Scope.index(db.data).map(item=>{
          const step=DRAMA_STEPS.find(x=>x.key===item.stage);
          return {...item,progress:step?.label||'进度待核对',next:item.next||(step?'查看'+step.label:'核对项目')};
        });
        return ok(res, { items, nextCursor: null });
      }
      if (p === '/drama/get') {
        const body = await readJsonBody(req);
        const d = (db.data.dramas || {})[body.projectId];
        if (!d) return fail(res, 'drama not found', 404);
        const pub = {
          id: d.id,
          title: d.title,
          genre: d.genre,
          synopsis: d.synopsis,
          coverUrl: d.coverUrl || null,
          coverThumbUrl: d.coverThumbUrl || null,
          episodeCount: d.episodeCount || 1,
          totalDurationMs: d.totalDurationMs || 0,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
          settings: d.settings || {},
          sections: d.sections || [],
          generating: !!d.generating,
        };
        return ok(res, { project: pub });
      }
      if (p === '/drama/assets') {
        const body = await readJsonBody(req);
        const d = (db.data.dramas || {})[body.projectId];
        if (!d) return ok(res, { items: [], nextCursor: null });
        const section = body.section;
        let items = [];
        if (section === 'story' || section === 'script') {
          items = (d.docs && d.docs[section]) || [];
          items = items.map((x) => ({ id: x.id, title: x.title, status: x.status || 'ready', episode: x.episode || 1 }));
        } else {
          items = (d.assets && d.assets[section]) || [];
          if (body.groupKey) items = items.filter((a) => a.groupKey === body.groupKey);
          if (body.episode !== undefined && body.episode !== null) {
            items = items.filter((a) => !a.episode || Number(a.episode) === Number(body.episode));
          }
        }
        return ok(res, { items, nextCursor: null });
      }
      if (p === '/drama/doc') {
        const body = await readJsonBody(req);
        const d = (db.data.dramas || {})[body.projectId];
        if (!d) return fail(res, 'drama not found', 404);
        let asset = null;
        for (const sec of ['story', 'script']) {
          const found = ((d.docs && d.docs[sec]) || []).find((x) => x.id === body.assetId);
          if (found) {
            asset = found;
            break;
          }
        }
        if (!asset) return fail(res, 'doc not found', 404);
        return ok(res, { asset });
      }
      if (p === '/agent/drama/status') {
        const body = req.method === 'POST' ? await readJsonBody(req) : {};
        const scope=bind({...Object.fromEntries(parsed.searchParams),...body},'status');
        if(scope.error)return fail(res,scope.error,409);
        const sess=scope.sess;
        const pid = (body && body.projectId) || (sess && sess.projectId) || null;
        const project = pid && db.data.dramas ? db.data.dramas[pid] : null;
        const roleBusy = roleStudio.summary(project)?.busy;
        const generating = !!(project?.generating || roleBusy);
        const generatingStep = roleBusy ? 'characters' : generating && project.generatingStep ? String(project.generatingStep) : '';
        const assetSummary = computeDramaAssetSummary(sess, project && project.episodeCount>1 ? {
          ...project,assets:Object.fromEntries(Object.entries(project.assets||{}).map(([k,v])=>[k,Array.isArray(v)&&k!=='character'?v.filter(a=>Number(a.episode||1)===scope.ep):v])),
          shots:project.shots?.filter(x=>Number(x.episode||1)===scope.ep),
          docs:{...project.docs,script:project.docs?.script?.filter(x=>Number(x.episode||1)===scope.ep)}
        }:project);
        const recentErrors = project && Array.isArray(project.recentErrors) ? project.recentErrors.slice(0, 10) : [];
        return ok(res, {
          busy: generating,
          generating,
          stage: sess ? sess.stage : null,
          projectId: pid,
          generatingStep,
          assetSummary,title:project?.title,episode:scope.ep,epoch:scope.active.epoch,
          recentErrors:recentErrors.filter(x=>Number(x.episode||1)===scope.ep),
        });
      }
      if (p === '/agent/drama/models') {
        const body = await readJsonBody(req);
        return ok(res, dramaCatalog(cfg, body && body.model));
      }
      if (p === '/agent/drama/preference') return ok(res, {});
      const catMatch = /^\/agent\/(motion|ppt|baiban)\/(models|preference)$/.exec(p);
      if (catMatch) return ok(res, agentCatalog(cfg, catMatch[1]));
      if (p === '/app/update') return ok(res, null);

      /* --------------------------------- uploads ------------------------------- */
      if (p === '/agent/image/sign' || p === '/agent/video/sign') {
        const body = await readJsonBody(req);
        const mime = body.contentType || 'image/png';
        const objectKey = `uploads/${crypto.randomUUID()}.${extFromMime(mime)}`;
        db.data.uploads[objectKey] = { mime };
        db.save();
        return ok(res, { uploadUrl: `${ctx.baseUrl}/upload/${encodeURIComponent(objectKey)}`, objectKey });
      }
      if (p === '/im/image/sign') {
        const body = await readJsonBody(req);
        const mime = body.contentType || 'image/webp';
        const key = `im/${crypto.randomUUID()}.${extFromMime(mime)}`;
        db.data.uploads[key] = { mime };
        db.save();
        const u = `${ctx.baseUrl}/upload/${encodeURIComponent(key)}`;
        return ok(res, {
          originPutUrl: u,
          thumbPutUrl: u,
          thumbUrl: u,
          originUrl: u,
          uploadUrl: u,
          objectKey: key,
        });
      }
      if (p === '/group/avatar/sign') {
        const body = await readJsonBody(req);
        const mime = body.contentType || 'image/png';
        const objectKey = `group/${crypto.randomUUID()}.${extFromMime(mime)}`;
        db.data.uploads[objectKey] = { mime };
        db.save();
        return ok(res, { uploadUrl: `${ctx.baseUrl}/upload/${encodeURIComponent(objectKey)}`, objectKey });
      }

      /* -------------------------------- ai chat -------------------------------- */
      if (p === '/ai/history') {
        const body = await readJsonBody(req);
        const modelId = String(body.modelId);
        const msgs = (db.data.aiHistory[modelId] || []).map(normalizeHistoryMessage);
        return ok(res, { messages: msgs, hasMore: false });
      }
      if (p === '/ai/chat/stop') {
        const body = await readJsonBody(req);
        const ctrl = activeRequests.get(String(body.requestId || ''));
        if (ctrl) ctrl.abort();
        return ok(res, { stopped: true });
      }
      if (p === '/ai/translate') {
        const body = await readJsonBody(req);
        const texts = Array.isArray(body.texts) ? body.texts.map((x) => String(x ?? '')) : [];
        if (!texts.length) return ok(res, { translations: [] });
        try {
          const profile = resolveTextProfile(cfg, undefined);
          const tgt = String(body.target || 'en');
          const prompt =
            'You are a translation engine. Translate every string in the following JSON array into language "' +
            tgt +
            '". Keep the same number of items and order. Output ONLY a JSON array of strings, with no explanation, no markdown.\n' +
            JSON.stringify(texts);
          let reply = '';
          await runTextModel(ctx, profile, [{ role: 'user', content: prompt }], {}, (type, c) => {
            if (type === 'token') reply += c;
          });
          let arr = null;
          const m = /\[[\s\S]*\]/.exec(reply);
          if (m) {
            try {
              arr = JSON.parse(m[0]);
            } catch {}
          }
          if (Array.isArray(arr) && arr.length === texts.length) {
            return ok(res, { translations: arr.map((x) => String(x)) });
          }
        } catch (e) {}
        return ok(res, { translations: texts });
      }
      if (p === '/ai/chat') {
        const body = await readJsonBody(req);
        const modelId = body.modelId;
        const profile = resolveTextProfile(cfg, modelId);
        const key = String(body.requestId || randomId('req'));
        const ctrl = new AbortController();
        activeRequests.set(key, ctrl);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        const assistantId = randomId('assistant');
        let text = '';
        let reasoning = '';
        let sentMeta = false;
        const emit = (type, content) => {
          if (type === 'token') text += content;
          else if (type === 'reasoning') reasoning += content;
          writeSse(res, { type, content });
        };
        try {
          writeSse(res, { type: 'meta', messageId: assistantId, assistantMessageId: assistantId });
          await runTextModel(ctx, profile, body.messages || [], { thinking: !!body.thinking }, emit, ctrl.signal);
          writeSse(res, { type: 'meta', messageId: assistantId, assistantMessageId: assistantId });
          res.end();
          // persist
          const hist = db.data.aiHistory[String(modelId)] || [];
          const msgsIn = Array.isArray(body.messages) ? body.messages : [];
          let lastUser = null;
          for (let i = msgsIn.length - 1; i >= 0; i--) {
            if (msgsIn[i] && msgsIn[i].role === 'user') {
              lastUser = msgsIn[i];
              break;
            }
          }
          if (lastUser) {
            const { text: utext, images } = extractContentParts(lastUser.content);
            const userMsg = {
              id: randomId('user'),
              role: 'user',
              content: utext,
              created_at: new Date(Date.now() - 1).toISOString(),
              ...(images.length ? { meta: { imageUrl: images[0] } } : {}),
            };
            hist.push(normalizeHistoryMessage(userMsg));
          }
          const assistantMsg = {
            id: assistantId,
            role: 'assistant',
            content: text,
            created_at: new Date().toISOString(),
            ...(reasoning ? { meta: { reasoning } } : {}),
          };
          hist.push(normalizeHistoryMessage(assistantMsg));
          db.data.aiHistory[String(modelId)] = hist;
          upsertConversation(db, cfg, 'ai', modelId, { touch: true, lastMessage: text.slice(0, 80), lastTime: Date.now() });
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') {
            writeSse(res, { type: 'stopped' });
          } else {
            writeSse(res, { type: 'error', message: e && e.message ? e.message : String(e) });
          }
          try {
            res.end();
          } catch {}
          activeRequests.delete(key);
          return;
        } finally {
          activeRequests.delete(key);
        }
      }

      /* ------------------------------- agent chat ------------------------------ */
      if (p === '/agent/history') {
        const body = await readJsonBody(req);
        const agentId = String(body.agentId);
        const scope=agentId==='106'?bind(body,'history'):null;
        if(scope?.error)return fail(res,scope.error,409);
        const msgs = (scope?Scope.history(db.data,scope):db.data.agentHistory[agentId] || []).map(normalizeHistoryMessage);
        return ok(res, { messages: msgs, hasMore: false });
      }
      if (p === '/agent/chat') {
        const body = await readJsonBody(req);
        const agentId = body.agentId !== undefined ? String(body.agentId) : '';
        const agent = agents.find((a) => String(a.id) === agentId) || { id: agentId, slug: 'image', name: 'Agent' };
        const slug = agent.slug;
        const defaults=slug==='drama'?getDramaPrefs({data:{dramaPrefs:db.data.dramaPrefs}},cfg):null;
        const query=String(body.message||'').trim();
        const catalog=(text,choices)=>ok(res,{message:buildDramaReply({text,dramaCard:{
          projectId:'catalog',title:'历史短剧',focus:{episode:1},results:{items:[],catalog:choices?.map(x=>x.id)||true}
        }})});
        if(defaults&&(!body.dialog||body.dialog.type==='input')){
          if(/^(请)?(列出|查看|打开|显示|找回)?(全部|所有|最近)?(历史|最近|以前的)?(短剧|项目)(列表)?[。！!？?]*$/.test(query))return catalog('选择项目后才会切换。');
          if(/^(?:我要|请)?新建(?:一部|一个)?(?:短剧|故事|项目)[：:。!！]*$/.test(query))return ok(res,{message:buildDramaReply({text:'原项目已保留。请发送「新建故事：」加故事正文。'})});
        }
        if(defaults&&/^新建故事[：:]\s*(?:新建短剧|继续上次创作|继续制作|列出全部历史短剧|取消|暂不选择)$/.test(query))
          return ok(res,{message:buildDramaReply({text:'请提供新故事正文，当前项目已保留。'})});
        const scope=defaults?bind(body,'chat'):null;
        if(scope&&body.message==='暂不选择')return ok(res,{message:buildDramaReply({text:'保留原项目。'})});
        if(scope?.error){
          if(scope.choices?.length)return catalog(scope.error,scope.choices);
          return ok(res,{message:buildDramaReply({text:scope.error})});
        }
        if(scope){
          scope.defaults=defaults;
          if(scope.unlock)res.once('finish',scope.unlock);
        }
        const message = String(scope?.command??body.message??'');
        let reference = null;
        if (body.reference && body.reference.objectKey) {
          const file = uploadPath(ctx, body.reference.objectKey);
          if (fs.existsSync(file)) {
            const mime = body.reference.mimeType || (db.data.uploads[body.reference.objectKey] || {}).mime || mimeFromExt(file);
            reference = { buffer: fs.readFileSync(file), mime, url: `${ctx.baseUrl}/upload/${encodeURIComponent(body.reference.objectKey)}` };
          }
        }
        const hist = scope?Scope.history(db.data,scope):db.data.agentHistory[agentId] || [];
        const userMsg = {
          id: randomId('user'),
          role: 'user',
          content: body.message,
          created_at: new Date(Date.now() - 1).toISOString(),
          ...(reference
            ? { meta: { referenceImage: { url: reference.url, objectKey: body.reference.objectKey, mimeType: reference.mime } } }
            : {}),
        };
        hist.push(normalizeHistoryMessage(userMsg));

        let assistantMsg;
        try {
          if (slug === 'image') {
            const imgPrefs = getDramaPrefs(db, cfg);
            const requestedKey = body.imageQuote && body.imageQuote.key ? String(body.imageQuote.key) : '';
            const hasRequested = requestedKey && Array.isArray(cfg.image && cfg.image.models) && cfg.image.models.some((m) => m && String(m.key) === requestedKey);
            const imageProfile = hasRequested ? resolveImageProfile(cfg, requestedKey) : resolveImageProfile(cfg, imgPrefs.imageModelKey);
            const count = parseRequestedImageCount(message);
            const makeImageMessage = (saved, idx, when) => ({
              id: randomId('assistant'),
              role: 'assistant',
              content: JSON.stringify({
                url: saved.url,
                imageUrl: saved.url,
                thumbUrl: saved.url,
                aspectRatio: '1:1',
                modelSlug: imageProfile.model || requestedKey || 'image',
                mimeType: saved.mime,
              }),
              created_at: when || new Date().toISOString(),
              meta: { type: 'image' },
            });
            if (count <= 1) {
              const out = await generateImage(ctx, { ...cfg, image: imageProfile }, message, reference);
              const saved = saveMedia(ctx, out.buffer, out.mime, 'image');
              assistantMsg = makeImageMessage(saved, 0);
            } else {
              // Multi-image request (e.g. "生成10张不同角度..."): generate in parallel batches,
              // return one image message per image so the chat renders all of them.
              const results = new Array(count).fill(null);
              const errors = [];
              let nextIdx = 0;
              const worker = async () => {
                while (true) {
                  const idx = nextIdx++;
                  if (idx >= count) return;
                  const variantPrompt =
                    message +
                    '\n\n【多图生成 第 ' + (idx + 1) + ' / ' + count + ' 张】请生成与其它张不同的构图、姿势和拍摄角度；保持同一人物、同一张脸、同一套服装与外貌细节一致。';
                  try {
                    const out = await generateImage(ctx, { ...cfg, image: imageProfile }, variantPrompt, reference);
                    const saved = saveMedia(ctx, out.buffer, out.mime, 'image');
                    results[idx] = makeImageMessage(saved, idx, new Date(Date.now() + idx).toISOString());
                  } catch (e) {
                    errors.push('第 ' + (idx + 1) + ' 张：' + (e && e.message ? e.message : String(e)));
                  }
                }
              };
              const workers = Math.max(1, Math.min(3, count));
              await Promise.all(Array.from({ length: workers }, () => worker()));
              const msgs = results.filter(Boolean);
              if (!msgs.length) throw new Error('生成失败：' + (errors[0] || '未知错误'));
              if (errors.length) {
                msgs.push({
                  id: randomId('assistant'),
                  role: 'assistant',
                  content: '已生成 ' + msgs.length + '/' + count + ' 张，另有 ' + errors.length + ' 张失败：\n' + errors.slice(0, 5).join('\n'),
                  created_at: new Date().toISOString(),
                  meta: {},
                });
              }
              assistantMsg = { _messages: msgs };
            }
          } else if (slug === 'drama') {
            const confirmMode = cfg.drama && (String(cfg.drama.mode || '').toLowerCase() === 'confirm' || cfg.drama.confirmSteps === true);
            const sessionKey=scope.sk;
            const roleReply = scope.fresh?null
              : scope.p&&/^(重新开始|重来|重置|reset|\/reset|从头开始)$/i.test(message.trim())?buildDramaReply({text:'原项目已保留。请发送“新建故事：”和故事正文。'})
              : scope.change&&!message.trim() ? buildDramaReply({text:'已切到《'+scope.p.title+'》第 '+scope.ep+' 集 · '+(DRAMA_STEPS.find(x=>x.key===scope.sess.stage)?.label||'待核对')})
              : scope.p&&(message.length>=280||message.includes('\n')||message.length>=120&&/《|章|全文/.test(message)) ? buildDramaReply({text:'请发送“新建故事：”加正文，或在角色库补导入原文。'})
              : scope.foreign&&!/^(查看|看看|播放|看)|角色|定妆|多角度|服装|构图|先看/.test(message)?buildDramaReply({text:'请先继续制作《'+scope.p.title+'》。'})
              : await roleStudio.chat(ctx,cfg,scope.sess,message.trim(),body.dialog);
            if (roleReply) {
              assistantMsg = roleReply;
            } else if(scope.p&&/^(查看|看看|播放)/.test(message)&&/剧本|故事|大纲|画风|场景/.test(message)){
              const step=/剧本/.test(message)?'script':/画风/.test(message)?'style':/场景/.test(message)?'scenes':'story';
              assistantMsg=buildDramaStepViewReply(scope.sess,scope.p,cfg,getDramaPrefs(db,cfg),step,'');
            } else if(scope.ep>1&&['script','style','characters'].includes(scope.sess?.stage)&&
                matchExplicitDramaCommand(message,scope.sess,scope.p)?.intent==='confirm_advance'){
              scope.sess.stage={script:'style',style:'characters',characters:'scenes'}[scope.sess.stage];
              assistantMsg=buildStepPromptReply(scope.sess.stage,scope.sess,scope.p,'',cfg);
            } else if(scope.foreign||scope.sess?.stage==='review'||scope.ep>1){
              assistantMsg=buildDramaReply({text:'请先核对该项目本集进度，角色库仍可使用。'});
            } else if (!confirmMode&&!scope.p) {
              const prefsAuto = getDramaPrefs(db, cfg);
              const plan = await buildDramaPlan(ctx, cfg, message, prefsAuto.textModelId);
              const project = createDramaProject(cfg, plan, message);
              db.data.dramaSessions[sessionKey] = {stage:'video',autoProject:true,plan,sourceText:message,projectId:project.id,updatedAt:Date.now()};
              project.generating = true;
              project.generatingStep = 'characters';
              db.data.dramas[project.id] = project;
              db.save();
              // Kick off media generation in the background (does not block the chat reply).
              setTimeout(() => { runDramaGeneration(ctx, cfg, project.id).catch(() => {}); }, 50);
              assistantMsg = buildDramaReply({
                text:
                  '已创建短剧项目《' + project.title + '》，类型：' + project.genre +
                  '。故事大纲与剧本已生成，人物定妆、分镜画面与视频正在后台生成，可点击卡片或前往「资源库 → 短剧」查看。',
                dramaCard: buildDramaCardMeta(project, 'story', 1),
              });
            } else {

              const prefs = getDramaPrefs(db, cfg);
              const mtrim = String(message || '').trim();
              const resetOnly = /^(重新开始|重来|重置|reset|\/reset|从头开始)$/i.test(mtrim);
              let sess = db.data.dramaSessions[sessionKey];

              const setStage = (stage) => {
                sess.stage = stage;
                sess.updatedAt = Date.now();
                db.save();
              };

              const getProject = () => (sess && sess.projectId && db.data.dramas ? db.data.dramas[sess.projectId] || null : null);

              const applyRevision = async (stage, instruction) => {
                const r = await reviseDramaPlanPart(ctx, cfg, sess.plan, instruction || mtrim, stage, prefs.textModelId);
                if (r.changed) {
                  sess.plan = r.plan;
                  sess.updatedAt = Date.now();
                  if (sess.projectId && db.data.dramas && db.data.dramas[sess.projectId]) {
                    ensureDramaProjectForSession(db, cfg, sess);
                  }
                  db.save();
                }
                return r.changed
                  ? '已按你的意见修改。\n\n'
                  : '模型未返回有效修改或超时，已保留当前方案。如需换新小说，请发送「重新开始」或直接粘贴新的小说正文（会自动重新开始）。\n\n';
              };

              const runCoverGeneration = async (p, coverHint) => {
                if (!p) return { ok: false, error: '未找到短剧项目' };
                const imageProfile = resolveImageProfile(cfg, prefs.imageModelKey);
                const cfgImage = { ...cfg, image: imageProfile };
                let generated = false;
                let errMsg = '';
                p.generating = true;
                p.generatingStep = 'cover';
                db.save();
                try {
                  if (profileReady(imageProfile)) {
                    const prompt =
                      '竖屏短剧封面海报，剧名《' + p.title + '》，' + (p.synopsis || '') + '，' +
                      ((p.settings && p.settings.style) || '') + '，电影级构图，人物群像，高清细腻，9:16 竖屏' +
                      (coverHint ? '，额外要求：' + coverHint : '');
                    const out = await generateImage(ctx, cfgImage, prompt, null);
                    const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-cover');
                    p.coverUrl = saved.url;
                    p.coverThumbUrl = saved.url;
                    p.coverGenerated = true;
                    p.coverStatus = 'ready';
                    generated = true;
                  } else {
                    errMsg = '图片模型未配置或不可用';
                    p.coverStatus = 'failed';
                    recordDramaError(p, 'cover', p.id + '-cover', errMsg);
                  }
                } catch (e) {
                  errMsg = e && e.message ? e.message : String(e);
                  console.log('drama cover generation failed:', errMsg);
                  p.coverStatus = 'failed';
                  recordDramaError(p, 'cover', p.id + '-cover', errMsg);
                } finally {
                  if (!p.coverUrl) {
                    const fallback = ((p.assets && p.assets.image) || []).find((a) => a && a.url)?.url ||
                      ((p.assets && p.assets.character) || []).find((a) => a && a.url)?.url || '';
                    if (fallback) {
                      p.coverUrl = fallback;
                      p.coverThumbUrl = fallback;
                    }
                  }
                  p.generating = false;
                  p.generatingStep = '';
                  p.updatedAt = Date.now();
                  syncDramaSections(p);
                  db.save();
                }
                return { ok: generated, error: errMsg };
              };

              if (resetOnly) {
                if (sess) {
                  delete db.data.dramaSessions[sessionKey];
                  db.save();
                }
                assistantMsg = buildDramaReply({
                  text: '已重置，请发送小说/梗概，我们从第 1 步（故事）重新开始。',
                });
              } else if (!sess) {
                const preCmd = matchExplicitDramaCommand(mtrim, null, null);
                if (preCmd && (preCmd.intent === 'view_assets' || preCmd.intent === 'query_status')) {
                  assistantMsg = buildDramaReply({
                    text: '当前尚未创建短剧会话，请先发送小说正文或故事梗概，我们从第 1 步（故事）开始。',
                  });
                } else {
                  const plan = normalizeDramaPlan(await buildDramaPlan(ctx, cfg, mtrim, prefs.textModelId), mtrim, Number(cfg.drama && cfg.drama.shots) || 2);
                  sess = { stage: 'story', plan, sourceText: mtrim, updatedAt: Date.now() };
                  db.data.dramaSessions[sessionKey] = sess;
                  db.save();
                  assistantMsg = buildStepPromptReply('story', sess, null, '', cfg);
                }
              } else {
                let project = getProject();
                const route = await routeDramaIntent(cfg, sess, project, mtrim, { ctx, prefs });

                if ((route.intent === 'generate_characters' || route.intent === 'retry_asset' && route.assetType === 'character') &&
                    !(sess.stage==='characters' && (mtrim==='生成角色定妆照' || /^重绘角色：/.test(mtrim)))) {
                  assistantMsg = buildCharactersRichReply(sess,project,'请在角色库选择范围并预览，未发起生成。',cfg);
                } else if (route.intent === 'reset') {
                  assistantMsg=buildDramaReply({text:'已保留当前项目。请用“新建故事：”加正文开启另一部短剧。'});
                } else if (route.intent === 'view_assets') {
                  assistantMsg=buildDramaStepViewReply(sess,project,cfg,prefs,route.targetStep||sess.stage,route.targetAsset||'');
                } else if (route.intent === 'query_status') {
                  if (route.targetStep === 'characters' || route.targetAsset === 'character') {
                    assistantMsg = buildCharactersRichReply(sess, project, route.reply || '', cfg);
                  } else if (route.targetStep === 'shots' || route.targetAsset === 'image') {
                    assistantMsg = buildKeyframesRichReply(sess, project, route.reply || '', '');
                  } else if (route.targetStep === 'video' || route.targetAsset === 'clip' || sess.stage === 'video') {
                    assistantMsg = buildVideoStatusRichReply(sess, project, cfg, prefs, route.reply || '', false);
                  } else {
                    assistantMsg = buildDramaStepViewReply(sess, project, cfg, prefs, route.targetStep || sess.stage, route.targetAsset || '');
                  }
                } else if (route.intent === 'chitchat') {
                  // NEVER modifies sess.stage!
                  const stageLabel = (DRAMA_STEPS.find((s) => s.key === sess.stage) || {}).label || sess.stage;
                  assistantMsg = buildDramaReply({
                    text: route.reply || ('当前处于「' + stageLabel + '」阶段。你可以直接输入修改意见，或点击下方按钮查看资产/进入下一步。'),
                    choice: {
                      question: '请选择操作：',
                      options: [
                        { id: 'chat-chars', label: '查看角色图' },
                        { id: 'chat-video', label: '查看视频进度' },
                        { id: 'chat-next', label: '确认进入下一步' },
                      ],
                      allowCustom: true,
                    },
                    dramaCard: project ? buildDramaCardMeta(project, 'story', 1) : null,
                  });
                } else if (route.intent === 'jump_step') {
                  const targetStep = route.targetStep;
                  const targetIdx = DRAMA_STEPS.findIndex((s) => s.key === targetStep);
                  const curIdx = DRAMA_STEPS.findIndex((s) => s.key === sess.stage);
                  if (targetIdx < 0) {
                    assistantMsg = buildDramaStepViewReply(sess, project, cfg, prefs, sess.stage, '');
                  } else if (targetIdx > curIdx && (targetStep === 'cut' || targetStep === 'cover')) {
                    const gateFrom = targetStep === 'cut' ? 'video' : 'cut';
                    const gate = checkStageGate(sess, project, gateFrom, targetStep);
                    if (!gate.allowed) {
                      assistantMsg = buildVideoStatusRichReply(sess, project, cfg, prefs, '⛔ 门禁拦截：' + gate.reason, true);
                    } else {
                      setStage(targetStep);
                      assistantMsg = buildStepPromptReply(targetStep, sess, project, '已切换到第 ' + (targetIdx + 1) + ' 步。\n\n', cfg);
                    }
                  } else {
                    setStage(targetStep);
                    assistantMsg = buildStepPromptReply(targetStep, sess, project, '已切换到第 ' + (targetIdx + 1) + ' 步。\n\n', cfg);
                  }
                } else if (route.intent === 'generate_characters') {
                  // Step 4 early character portrait generation (or anytime requested) — NEVER alters sess.stage
                  project = ensureDramaProjectForSession(db, cfg, sess);
                  const genRes = await generateDramaCharacters(ctx, cfg, project, { force: !!route.force });
                  let prefix = genRes.generated.length ? '角色定妆照：新增 ' + genRes.generated.length + ' 张' : '本次没有新增基础照';
                  if (genRes.skipped.length) prefix += '，复用已有 ' + genRes.skipped.length + ' 张';
                  if (genRes.failed.length) prefix += '，失败 ' + genRes.failed.length + ' 张';
                  prefix += '。';
                  assistantMsg = buildCharactersRichReply(sess, project, prefix, cfg);
                } else if (route.intent === 'retry_asset') {
                  if (route.assetType === 'character') {
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    const targetName = route.targetAsset || '';
                    const genRes = await generateDramaCharacters(ctx, cfg, project, {
                      targetName,
                      force: true,
                    });
                    if (genRes.notFound) {
                      assistantMsg = buildCharactersRichReply(sess, project, '未找到角色「' + targetName + '」，请从下方选择要重绘的角色：', cfg);
                    } else if (genRes.generated.length > 0) {
                      assistantMsg = buildCharactersRichReply(sess, project, '已重新生成角色「' + genRes.generated.map((x) => x.name).join('、') + '」的定妆照。', cfg);
                    } else {
                      const err = genRes.failed[0] ? genRes.failed[0].error : '未知错误';
                      assistantMsg = buildCharactersRichReply(sess, project, '重绘角色「' + targetName + '」失败：' + err, cfg);
                    }
                  } else if (route.assetType === 'keyframe') {
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    const kfRes = await generateSingleDramaKeyframe(ctx, cfg, project, route.targetAsset || '');
                    const prefix = kfRes.ok
                      ? '已重新生成分镜「' + kfRes.shot.title + '」的关键帧。'
                      : '关键帧重绘失败：' + (kfRes.error || '未知错误');
                    assistantMsg = buildKeyframesRichReply(sess, project, prefix, '');
                  } else if (route.assetType === 'video') {
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    if (route.mode === 'switch_model') {
                      const alt = findAlternateVideoModel(cfg, prefs.videoModelKey);
                      if (!alt) {
                        assistantMsg = buildVideoStatusRichReply(
                          sess,
                          project,
                          cfg,
                          prefs,
                          '当前只配置了 1 个视频模型，没有可切换的备用/内网视频模型。你可以尝试「不带首帧重试视频」或「跳过视频仅生成封面」。',
                          false
                        );
                      } else {
                        const altKey = String(alt.key !== undefined ? alt.key : alt.model);
                        const altLabel = alt.label || alt.name || alt.model || altKey;
                        prefs.videoModelKey = altKey;
                        db.data.dramaPrefs = prefs;
                        project.generating = true;
                        project.generatingStep = 'video';
                        if (sess.stage === 'cut') sess.stage = 'video';
                        sess.updatedAt = Date.now();
                        db.save();
                        setTimeout(() => {
                          runDramaGeneration(ctx, cfg, project.id, { onlyFailedVideo: true, videoModelKey: altKey }).catch(() => {});
                        }, 50);
                        assistantMsg = buildDramaReply({
                          text: '已切换视频模型为「' + altLabel + '」，正在后台仅重试失败的视频镜头（自动复用已就绪的角色图与关键帧）…',
                          choice: {
                            question: '可在下方随时查看进度或浏览已有资产：',
                            options: [
                              { id: 'sw-prog', label: '查看视频进度' },
                              { id: 'sw-chars', label: '查看角色图' },
                              { id: 'sw-shots', label: '查看分镜和关键帧' },
                            ],
                            allowCustom: true,
                          },
                          dramaCard: buildDramaCardMeta(project, 'image', 1),
                        });
                      }
                    } else {
                      const noRef = route.mode === 'no_reference';
                      project.generating = true;
                      project.generatingStep = 'video';
                      if (sess.stage === 'cut') sess.stage = 'video';
                      sess.updatedAt = Date.now();
                      db.save();
                      setTimeout(() => {
                        runDramaGeneration(ctx, cfg, project.id, { onlyFailedVideo: true, noReference: noRef }).catch(() => {});
                      }, 50);
                      assistantMsg = buildDramaReply({
                        text: noRef
                          ? '已启动「不带首帧图」重试失败视频镜头（纯文生视频，自动复用已就绪的角色图和关键帧）…'
                          : '已启动失败视频镜头补跑（自动跳过已就绪的角色定妆照与关键帧）…',
                        choice: {
                          question: '可在下方随时查看进度或浏览已有资产：',
                          options: [
                            { id: 'rt-prog', label: '查看视频进度' },
                            { id: 'rt-chars', label: '查看角色图' },
                            { id: 'rt-shots', label: '查看分镜和关键帧' },
                          ],
                          allowCustom: true,
                        },
                        dramaCard: buildDramaCardMeta(project, 'image', 1),
                      });
                    }
                  } else if (route.assetType === 'cover') {
                    if (sess.stage !== 'cover' && sess.stage !== 'done') {
                      const gate = checkStageGate(sess, project, 'cut', 'cover');
                      if (!gate.allowed) {
                        assistantMsg = buildVideoStatusRichReply(sess, project, cfg, prefs, '⛔ 门禁拦截：' + gate.reason, true);
                      } else {
                        project = ensureDramaProjectForSession(db, cfg, sess);
                        const covRes = await runCoverGeneration(project, '');
                        setStage('done');
                        assistantMsg = buildDramaReply({
                          text: '【第 9 步 / 共 9 步 · 封面】\n\n' +
                            (covRes.ok ? '封面海报已生成，短剧项目《' + project.title + '》已完成！' : '封面生成遇到错误（' + covRes.error + '），已使用已有图作为默认封面。'),
                          choice: {
                            question: '项目已完成，可继续操作：',
                            options: [
                              { id: 'done-regen-cov', label: '重新生成封面', ...(project.coverUrl ? { thumbUrl: project.coverUrl } : {}) },
                              { id: 'done-chars', label: '查看角色图' },
                              { id: 'done-cut', label: '查看成片状态' },
                              { id: 'done-reset', label: '重新开始' },
                            ],
                            allowCustom: true,
                          },
                          dramaCard: buildDramaCardMeta(project, 'story', 1),
                        });
                      }
                    } else {
                      project = ensureDramaProjectForSession(db, cfg, sess);
                      const covRes = await runCoverGeneration(project, '');
                      setStage('done');
                      assistantMsg = buildDramaReply({
                        text: '【第 9 步 / 共 9 步 · 封面】\n\n' +
                          (covRes.ok ? '短剧项目《' + project.title + '》封面已生成并保存！可点击卡片或前往「资源库 → 短剧」查看。' : '封面生成失败（' + covRes.error + '），已回退使用已有资产图作为封面。'),
                        choice: {
                          question: '可继续查看或重新生成封面：',
                          options: [
                            { id: 'done-regen-cov', label: '重新生成封面', ...(project.coverUrl ? { thumbUrl: project.coverUrl } : {}) },
                            { id: 'done-chars', label: '查看角色图' },
                            { id: 'done-cut', label: '查看成片状态' },
                            { id: 'done-reset', label: '重新开始' },
                          ],
                          allowCustom: true,
                        },
                        dramaCard: buildDramaCardMeta(project, 'story', 1),
                      });
                    }
                  } else {
                    assistantMsg = buildDramaStepViewReply(sess, project, cfg, prefs, sess.stage, '');
                  }
                } else if (route.intent === 'skip_to_cover') {
                  // Controlled bypass explicitly chosen by user
                  project = ensureDramaProjectForSession(db, cfg, sess);
                  setStage('cover');
                  assistantMsg = buildDramaReply({
                    text:
                      '【第 9 步 / 共 9 步 · 封面】\n\n已按你的选择跳过视频镜头，进入封面生成阶段。将为短剧《' + project.title +
                      '》生成封面海报（保留已生成的角色定妆照与关键帧）。\n请点击「确认生成封面」或直接输入封面画面要求。',
                    choice: {
                      question: '请确认生成封面，或返回补跑视频：',
                      options: [
                        { id: 'skip-cov-go', label: '确认生成封面' },
                        { id: 'skip-cov-back', label: '返回第 7 步' },
                        { id: 'skip-cov-chars', label: '查看角色图' },
                      ],
                      allowCustom: true,
                    },
                    dramaCard: buildDramaCardMeta(project, 'character', 1),
                  });
                } else if (route.intent === 'confirm_advance') {
                  if (sess.stage === 'story') {
                    sess.plan = normalizeDramaPlan(sess.plan, sess.sourceText, (sess.plan.shots || []).length || Number(cfg.drama && cfg.drama.shots) || 2);
                    if (!sess.plan.episodeScript) {
                      sess.plan.episodeScript = await generateEpisodeScript(ctx, cfg, sess.plan, prefs.textModelId, null, sess.sourceText);
                      const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                      if (syncShots && syncShots.length) sess.plan.shots = syncShots;
                    }
                    setStage('script');
                    assistantMsg = buildStepPromptReply('script', sess, project, '', cfg);
                  } else if (sess.stage === 'script') {
                    setStage('style');
                    assistantMsg = buildStepPromptReply('style', sess, project, '', cfg);
                  } else if (sess.stage === 'style') {
                    setStage('characters');
                    assistantMsg = buildStepPromptReply('characters', sess, project, '', cfg);
                  } else if (sess.stage === 'characters') {
                    setStage('scenes');
                    assistantMsg = buildStepPromptReply('scenes', sess, project, '', cfg);
                  } else if (sess.stage === 'scenes') {
                    const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                    if (syncShots && syncShots.length) {
                      sess.plan.shots = syncShots;
                      sess.updatedAt = Date.now();
                      db.save();
                    }
                    setStage('shots');
                    assistantMsg = buildStepPromptReply('shots', sess, project, '', cfg);
                  } else if (sess.stage === 'shots' && roleStudio.summary(project)?.busy) {
                    assistantMsg = buildCharactersRichReply(sess,project,'角色任务仍在执行，请先检查进度。',cfg);
                  } else if (sess.stage === 'shots') {
                    // Reuse existing project (including Step 4 ready character portraits!)
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    const sumBefore = computeDramaAssetSummary(sess, project);
                    const allCharsReady = sumBefore.characters.total > 0 && sumBefore.characters.ready >= sumBefore.characters.total;
                    project.generating = true;
                    project.generatingStep = allCharsReady ? 'shots' : 'characters';
                    sess.stage = 'video';
                    sess.projectId = project.id;
                    sess.updatedAt = Date.now();
                    db.save();
                    setTimeout(() => { runDramaGeneration(ctx, cfg, project.id).catch(() => {}); }, 50);
                    const reuseHint = sumBefore.characters.ready > 0
                      ? '（将自动复用第 4 步已生成的 ' + sumBefore.characters.ready + '/' + sumBefore.characters.total + ' 张角色定妆照，不重复生图）'
                      : '';
                    assistantMsg = buildDramaReply({
                      text:
                        '【第 7 步 / 共 9 步 · 视频】\n\n已确认全部方案，正在后台生成关键帧与视频镜头' + reuseHint + '…\n' +
                        '可点击下方按钮随时查看进度或浏览角色图。',
                      choice: {
                        question: '后台生成中，可随时查看：',
                        options: [
                          { id: 's7-prog', label: '查看视频进度' },
                          { id: 's7-chars', label: '查看角色图' },
                          { id: 's7-shots', label: '查看分镜和关键帧' },
                        ],
                        allowCustom: true,
                      },
                      dramaCard: buildDramaCardMeta(project, 'character', 1),
                    });
                  } else if (sess.stage === 'video') {
                    const gate = checkStageGate(sess, project, 'video', 'cut');
                    if (!gate.allowed) {
                      // Stage gate blocked! Stay in 'video'!
                      assistantMsg = buildVideoStatusRichReply(
                        sess,
                        project,
                        cfg,
                        prefs,
                        gate.code === 'generating' ? gate.reason : ('⛔ 门禁拦截：' + gate.reason),
                        gate.code !== 'generating'
                      );
                    } else {
                      const readyClips = (project.assets.clip || []).filter((c) => c && c.url && c.status !== 'failed');
                      const readyCuts = (project.assets.cut || []).filter((c) => c && c.url && c.status !== 'failed');
                      if (readyCuts.length === 0 && readyClips.length > 0) {
                        project.assets.cut = readyClips.map((c) => ({ ...c, id: c.id.replace('-clip-', '-cut-'), section: 'cut', title: '成片 · ' + c.title }));
                        syncDramaSections(project);
                        project.updatedAt = Date.now();
                        db.save();
                      }
                      setStage('cut');
                      const totalMs = readyClips.reduce((n, c) => n + (Number(c.durationMs) || 0), 0);
                      const cutOpts = readyClips.slice(0, 3).map((c, idx) => ({
                        id: 's8-clip-' + (idx + 1),
                        label: '查看视频镜头：' + (c.title || ('镜头 ' + (idx + 1))),
                        videoUrl: c.url,
                        ...(c.posterUrl || project.coverUrl ? { thumbUrl: c.posterUrl || project.coverUrl } : {}),
                      }));
                      cutOpts.push({ id: 's8-next', label: '确认进入下一步' });
                      cutOpts.push({ id: 's8-chars', label: '查看角色图' });
                      assistantMsg = buildDramaReply({
                        text:
                          '【第 8 步 / 共 9 步 · 成片】\n\n视频镜头已生成：' + readyClips.length + ' 段，总时长约 ' +
                          Math.round(totalMs / 1000) + ' 秒，成片已就绪。\n请点击「确认进入下一步」进入第 9 步（封面）。',
                        choice: {
                          question: '请确认成片，进入第 9 步（封面）：',
                          options: cutOpts.slice(0, 8),
                          allowCustom: true,
                        },
                        dramaCard: buildDramaCardMeta(project, 'cut', 1),
                      });
                    }
                  } else if (sess.stage === 'cut') {
                    if (project) {
                      const readyClips = (project.assets.clip || []).filter((c) => c && c.url && c.status !== 'failed');
                      const readyCuts = (project.assets.cut || []).filter((c) => c && c.url && c.status !== 'failed');
                      if (readyCuts.length === 0 && readyClips.length > 0) {
                        project.assets.cut = readyClips.map((c) => ({ ...c, id: c.id.replace('-clip-', '-cut-'), section: 'cut', title: '成片 · ' + c.title }));
                        syncDramaSections(project);
                        project.updatedAt = Date.now();
                        db.save();
                      }
                    }
                    const gate = checkStageGate(sess, project, 'cut', 'cover');
                    if (!gate.allowed) {
                      // Stage gate blocked! Stay in 'cut'!
                      assistantMsg = buildVideoStatusRichReply(sess, project, cfg, prefs, '⛔ 门禁拦截：' + gate.reason, true);
                    } else {
                      setStage('cover');
                      assistantMsg = buildDramaReply({
                        text:
                          '【第 9 步 / 共 9 步 · 封面】\n\n将为短剧《' + (project ? project.title : sess.plan.title) +
                          '》生成封面海报（使用当前选择的图片模型）。\n请点击「确认生成封面」完成项目，或直接输入封面画面要求。',
                        choice: {
                          question: '请确认生成封面：',
                          options: [
                            { id: 's9-go', label: '确认生成封面' },
                            { id: 's9-cut', label: '查看成片状态' },
                            { id: 's9-chars', label: '查看角色图' },
                          ],
                          allowCustom: true,
                        },
                        dramaCard: project ? buildDramaCardMeta(project, 'cut', 1) : null,
                      });
                    }
                  } else if (sess.stage === 'cover') {
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    const covRes = await runCoverGeneration(project, '');
                    setStage('done');
                    assistantMsg = buildDramaReply({
                      text:
                        '【第 9 步 / 共 9 步 · 封面】\n\n' +
                        (covRes.ok
                          ? '短剧项目《' + project.title + '》已完成！角色定妆、关键帧、视频、成片与封面均已保存，可点击卡片或前往「资源库 → 短剧」查看。'
                          : '封面生成遇到问题（' + covRes.error + '），已使用已有图作为封面并完成项目《' + project.title + '》。'),
                      choice: {
                        question: '项目已完成，可查看或继续操作：',
                        options: [
                          { id: 'fin-cov', label: '重新生成封面', ...(project.coverUrl ? { thumbUrl: project.coverUrl } : {}) },
                          { id: 'fin-chars', label: '查看角色图' },
                          { id: 'fin-cut', label: '查看成片状态' },
                          { id: 'fin-reset', label: '重新开始' },
                        ],
                        allowCustom: true,
                      },
                      dramaCard: buildDramaCardMeta(project, 'story', 1),
                    });
                  } else if (sess.stage === 'done') {
                    assistantMsg = buildDramaReply({
                      text: '短剧项目已完成，可点击项目卡片或在「资源库 → 短剧」查看。发送新的小说/梗概或点击「重新开始」可制作下一部短剧。',
                      choice: {
                        question: '请选择操作：',
                        options: [
                          { id: 'd-chars', label: '查看角色图' },
                          { id: 'd-cut', label: '查看成片状态' },
                          { id: 'd-reset', label: '重新开始' },
                        ],
                        allowCustom: true,
                      },
                      dramaCard: project ? buildDramaCardMeta(project, 'story', 1) : null,
                    });
                  }
                } else if (route.intent === 'revise_current') {
                  const revTarget = route.targetStep || sess.stage;
                  const instr = route.revisionInstruction || mtrim;
                  if (route.rewriteFromSource || revTarget === 'script') {
                    const newScript = await generateEpisodeScript(ctx, cfg, sess.plan, prefs.textModelId, instr, sess.sourceText);
                    let prefix = '未获取到有效修改，已保留当前剧本。\n\n';
                    if (newScript && newScript !== (sess.plan.episodeScript || '')) {
                      sess.plan.episodeScript = newScript;
                      const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                      if (syncShots && syncShots.length) sess.plan.shots = syncShots;
                      if (sess.projectId && db.data.dramas && db.data.dramas[sess.projectId]) ensureDramaProjectForSession(db, cfg, sess);
                      sess.updatedAt = Date.now();
                      db.save();
                      prefix = route.rewriteFromSource ? '已按原著正文重写本集剧本。\n\n' : '已按你的意见修改剧本。\n\n';
                    }
                    assistantMsg = buildStepPromptReply('script', sess, getProject(), prefix, cfg);
                  } else if (route.resyncShots) {
                    const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                    const okSync = syncShots && syncShots.length;
                    if (okSync) {
                      sess.plan.shots = syncShots;
                      if (sess.projectId && db.data.dramas && db.data.dramas[sess.projectId]) ensureDramaProjectForSession(db, cfg, sess);
                      sess.updatedAt = Date.now();
                      db.save();
                    }
                    assistantMsg = buildStepPromptReply('shots', sess, getProject(), okSync ? '已按本集剧本重新生成分镜。\n\n' : '分镜重排失败，已保留当前分镜。\n\n', cfg);
                  } else if (revTarget === 'cover' && sess.stage === 'cover') {
                    project = ensureDramaProjectForSession(db, cfg, sess);
                    const covRes = await runCoverGeneration(project, instr);
                    setStage('done');
                    assistantMsg = buildDramaReply({
                      text: '【第 9 步 / 共 9 步 · 封面】\n\n' +
                        (covRes.ok ? '已按你的要求生成封面并完成短剧《' + project.title + '》！' : '封面生成失败（' + covRes.error + '），已使用已有图作为封面。'),
                      choice: {
                        question: '项目已完成：',
                        options: [
                          { id: 'rc-cov', label: '重新生成封面', ...(project.coverUrl ? { thumbUrl: project.coverUrl } : {}) },
                          { id: 'rc-chars', label: '查看角色图' },
                          { id: 'rc-reset', label: '重新开始' },
                        ],
                        allowCustom: true,
                      },
                      dramaCard: buildDramaCardMeta(project, 'story', 1),
                    });
                  } else if (['story', 'style', 'characters', 'scenes', 'shots'].includes(revTarget)) {
                    const prefix = await applyRevision(revTarget, instr);
                    assistantMsg = buildStepPromptReply(revTarget, sess, getProject(), prefix, cfg);
                  } else {
                    assistantMsg = buildDramaStepViewReply(sess, project, cfg, prefs, sess.stage, '');
                  }
                } else {
                  assistantMsg = buildDramaStepViewReply(sess, project, cfg, prefs, sess.stage, '');
                }
              }
            }
          } else if (slug === 'video') {
            const vs = body.videoSettings || {};
            const ratio = vs.ratio || (body.videoFields && body.videoFields.ratio) || '16:9';
            const resolution = vs.resolution || (body.videoFields && body.videoFields.resolution) || '720p';
            const duration = Number(vs.durationSec || (body.videoFields && body.videoFields.durationSec) || 5);
            const polls = [];
            const vidPrefs = getDramaPrefs(db, cfg);
            const videoProfile = resolveVideoProfile(cfg, vidPrefs.videoModelKey);
            const out = await generateVideo(
              ctx,
              { ...cfg, video: videoProfile },
              { prompt: message, ratio, resolution, duration },
              reference,
              (stage, obj) => {
                polls.push({ stage, obj });
                try {
                  const safe = JSON.stringify(obj);
                  if (safe.length < 1500) fs.appendFileSync(path.join(userDataDir, 'offline-video-log.txt'), `${new Date().toISOString()} ${stage} ${safe}\n`);
                } catch {}
              }
            );
            const vMime = out.mime && String(out.mime).startsWith('video/') ? out.mime : 'video/mp4';
            const saved = saveMedia(ctx, out.buffer, vMime, 'video');
            const content = JSON.stringify({
              url: saved.url,
              videoUrl: saved.url,
              thumbUrl: reference ? reference.url : undefined,
              videoId: randomId('video'),
              mimeType: saved.mime,
              videoDurationSec: duration,
              ratio,
              resolution,
              modelSlug: videoProfile.model || 'video',
            });
            assistantMsg = {
              id: randomId('assistant'),
              role: 'assistant',
              content,
              created_at: new Date().toISOString(),
              meta: { type: 'video' },
            };
          } else {
            // Other agents: use configured text model.
            const profile = resolveTextProfile(cfg, undefined);
            let reply = '';
            await runTextModel(
              ctx,
              profile,
              [{ role: 'user', content: message }],
              {},
              (type, c) => {
                if (type === 'token') reply += c;
              }
            );
            assistantMsg = {
              id: randomId('assistant'),
              role: 'assistant',
              content: reply || '（已收到）',
              created_at: new Date().toISOString(),
              meta: {},
            };
          }
        } catch (e) {
          assistantMsg = {
            id: randomId('assistant'),
            role: 'assistant',
            content: `⚠️ 生成失败：${e && e.message ? e.message : String(e)}`,
            created_at: new Date().toISOString(),
            meta: {},
          };
        }
        const rawOutMsgs = Array.isArray(assistantMsg && assistantMsg._messages) && assistantMsg._messages.length
          ? assistantMsg._messages
          : [assistantMsg];
        const normMsgs = rawOutMsgs.map((m) => normalizeHistoryMessage(m));
        for (const nm of normMsgs) hist.push(nm);
        if(scope){
          const session=db.data.dramaSessions[scope.sk];
          const pid=session?.projectId||scope.id;
          const k=pid?Scope.key(pid,scope.ep):scope.k;
          db.data.agentHistory[k]=hist;
          if(!scope.id&&session&&(scope.fresh||pid&&scope.active.draft===scope.sk)){
            if(pid||scope.fresh)Scope.activate(db.data,{...scope,id:pid,draft:pid?undefined:scope.sk});
          }
          if(pid&&session?.projectId===pid&&scope.sk!=='106')db.data.dramaSessions[k]=session;
          if(scope.change&&normMsgs[0]?.meta)normMsgs[0].meta.scopeChanged=true;
          if(scope.p&&scope.command!=null&&!scope.change)normMsgs[0].content='《'+scope.p.title+'》 · '+normMsgs[0].content;
        }else db.data.agentHistory[agentId] = hist;
        const primaryNorm = normMsgs[0];
        const lastNorm = normMsgs[normMsgs.length - 1];
        const preview = lastNorm.meta && lastNorm.meta.type === 'image'
          ? '[图片]'
          : lastNorm.meta && lastNorm.meta.type === 'video'
          ? '[视频]'
          : String(lastNorm.content || '').slice(0, 80);
        upsertConversation(db, cfg, 'agent', agentId, { touch: true, lastMessage: preview, lastTime: Date.now() });
        db.save();
        scope?.unlock?.();
        const respObj = { message: primaryNorm };
        if (normMsgs.length > 1) respObj.messages = normMsgs;
        return ok(res, respObj);
      }

      /* ---------------------------------- misc --------------------------------- */
      if (p === '/agent/translate') {
        const body = await readJsonBody(req);
        return ok(res, { texts: Array.isArray(body.texts) ? body.texts : [] });
      }
      return ok(res, null);
    } catch (e) {
      console.log('offline backend error', req.method, p, e && e.stack ? e.stack : e);
      if (res.headersSent) {
        try {
          res.end();
        } catch {}
        return;
      }
      fail(res, e && e.message ? e.message : String(e), 500);
    }
  });

  return {
    server,
    ctx,
    configPath,
    start() {
      return new Promise((resolve, reject) => {
        const tryListen = (port, attempt) => {
          server.once('error', (err) => {
            if (err && err.code === 'EADDRINUSE' && port > 0 && attempt < 20) {
              tryListen(port + 1, attempt + 1);
            } else reject(err);
          });
          server.listen(port, '127.0.0.1', () => {
            const address = server.address();
            const actual = address && address.port ? address.port : port;
            ctx.port = actual;
            ctx.baseUrl = `http://127.0.0.1:${actual}`;
            resolve(actual);
          });
        };
        const hasOptPort = opts && opts.port !== undefined && opts.port !== null && opts.port !== '';
        const hasEnvPort = process.env.VICVIC_OFFLINE_PORT !== undefined && process.env.VICVIC_OFFLINE_PORT !== '';
        const startPort = Number(hasOptPort ? opts.port : (hasEnvPort ? process.env.VICVIC_OFFLINE_PORT : 38217));
        tryListen(startPort, 0);
      });
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

async function startOfflineBackend(options) {
  const backend = createServer(options);
  const port = await backend.start();
  return { ...backend, port };
}

module.exports = {
  startOfflineBackend,
  createServer,
  DEFAULT_CONFIG,
  DEFAULT_MODELS,
  loadConfigFile,
  isDramaConfirmMessage,
  routeDramaIntent,
  buildDramaReply,
  buildDramaCardMeta,
  normalizeDramaChoice,
  checkStageGate,
  computeDramaAssetSummary,
  generateDramaCharacters,
  runDramaGeneration,
  buildVideoRequestPayload,
  clampVideoDuration,
  sanitizeVideoReference,
  isLocalOrPrivateUrl,
  isRemotePublicUrl,
  createDramaProject,
  normalizeDramaPlan,
  recordDramaError,
};
