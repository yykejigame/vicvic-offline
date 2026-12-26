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

async function downloadBuffer(url, headers) {
  let res = await fetch(url, { headers: headers || {} });
  if (!res.ok && headers && Object.keys(headers).length) {
    // Some CDNs (e.g. OSS signed URLs) reject an unexpected Authorization header; retry bare.
    res = await fetch(url);
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`下载失败 HTTP ${res.status} ${t.slice(0, 200)}`);
  }
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim();
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: ct || 'application/octet-stream' };
}

function extractImageResult(ctx, json, headers) {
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
  return downloadBuffer(pick.url, headers).then((dl) => ({ ...dl, remoteUrl: pick.url }));
}

async function generateImage(ctx, cfg, prompt, reference) {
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
      imageUrl: reference ? (reference.remoteUrl || reference.url || '') : '',
      imageDataUrl: refDataUrl,
      imageBase64: reference && reference.buffer ? reference.buffer.toString('base64') : '',
      imageMime: reference && reference.mime ? reference.mime : '',
    };
    let body = interpolateValue(profile.bodyTemplate, vars);
    if (!isObject(body)) body = {};
    if (!Object.keys(body).length) body = { prompt: vars.prompt, size: vars.size };
    const method = String(profile.submitMethod || 'POST').toUpperCase();
    const res = await fetch(url, { method, headers: hdrs, body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body) });
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new Error(`图片模型 HTTP ${res.status} ${buf.toString('utf8').slice(0, 500)}`);
    if (ct.startsWith('image/')) return { buffer: buf, mime: ct };
    const txt = buf.toString('utf8').trim();
    if (txt.startsWith('{') || txt.startsWith('[')) {
      try {
        const j = JSON.parse(txt);
        const out = await extractImageResult(ctx, j, hdrs);
        if (out) return out;
      } catch (e) {}
    }
    if (!buf.length) throw new Error('图片模型返回空响应');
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
      parts.push({ inline_data: { mime_type: reference.mime || 'image/png', data: reference.buffer.toString('base64') } });
    }
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'], ...(isObject(profile.extraBody) ? profile.extraBody : {}) },
    };
    const h = { 'Content-Type': 'application/json', ...headers };
    if (key) h['x-goog-api-key'] = key;
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent${key ? `?key=${encodeURIComponent(key)}` : ''}`;
    const res = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(body) });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`图片模型 HTTP ${res.status} ${t.slice(0, 500)}`);
    }
    const j = await res.json();
    const out = await extractImageResult(ctx, j, headers);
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

  if (reference && reference.buffer && String(profile.editMode || '').toLowerCase() === 'json') {
    // Some providers (e.g. Seedream on 370.ai) accept reference images inside /images/generations JSON.
    const pathPart = profile.generationPath || '/images/generations';
    url = `${base}${pathPart}`;
    const dataUrl = `data:${reference.mime || 'image/png'};base64,${reference.buffer.toString('base64')}`;
    const body = { model, prompt: prompt || '', n: 1, size, ...(isObject(profile.extraBody) ? profile.extraBody : {}), image: dataUrl };
    res = await fetch(url, {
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
    res = await fetch(url, { method: 'POST', headers: h, body: fd });
  } else {
    const pathPart = profile.generationPath || '/images/generations';
    url = `${base}${pathPart}`;
    const body = { model, prompt: prompt || '', n: 1, size, ...(isObject(profile.extraBody) ? profile.extraBody : {}) };
    res = await fetch(url, {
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
  const out = await extractImageResult(ctx, j, headers);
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

async function generateVideoOpenAI(ctx, profile, vars, reference, pollLog) {
  const base = normalizeOpenAIBase(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const model = String(profile.model || '').trim();
  if (!model) throw new Error('视频模型名称未配置');
  const key = String(profile.apiKey || '').trim();
  const headers = { ...(profile.headers || {}) };
  if (key) headers.Authorization = `Bearer ${key}`;

  const fd = new FormData();
  fd.append('model', model);
  fd.append('prompt', vars.prompt || '');
  fd.append('seconds', String(vars.duration || 5));
  fd.append('size', profile.size || mapVideoSize(vars.resolution, vars.ratio));
  if (reference && reference.buffer) {
    const ext = extFromMime(reference.mime || 'image/png');
    fd.append('input_reference', new Blob([reference.buffer], { type: reference.mime || 'image/png' }), `reference.${ext}`);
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

async function generateVideoGeneric(ctx, profile, vars, reference, pollLog) {
  const base = stripTrailingSlash(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const model = String(profile.model || '').trim();
  const key = String(profile.apiKey || '').trim();
  const headers = { ...(profile.headers || {}) };
  if (key && !headers.Authorization && !headers.authorization) headers.Authorization = `Bearer ${key}`;

  const tplVars = {
    ...vars,
    model,
    apiKey: key,
    resolutionUpper: String(vars.resolution || '720p').toUpperCase().replace(/P$/, 'P'),
    imageUrl: reference ? reference.remoteUrl || reference.url || '' : '',
    imageBase64: reference && reference.buffer ? reference.buffer.toString('base64') : '',
    imageMime: reference && reference.mime ? reference.mime : '',
    imageDataUrl:
      reference && reference.buffer
        ? `data:${reference.mime || 'image/png'};base64,${reference.buffer.toString('base64')}`
        : '',
  };

  const submitPath = interpolateString(profile.submitPath || '/v1/videos/generations', tplVars);
  let submitUrl = `${base}${submitPath.startsWith('/') ? submitPath : '/' + submitPath}`;
  if (profile.apiKeyQueryParam && key && !submitUrl.includes(`${profile.apiKeyQueryParam}=`)) {
    submitUrl += `${submitUrl.includes('?') ? '&' : '?'}${encodeURIComponent(profile.apiKeyQueryParam)}=${encodeURIComponent(key)}`;
  }
  const tpl = isObject(profile.submitBody) ? profile.submitBody : DEFAULT_CONFIG.video.submitBody;
  let body = interpolateValue(tpl, tplVars);
  if (!isObject(body)) body = {};
  if (isObject(profile.extraBody)) {
    for (const [k, v] of Object.entries(profile.extraBody)) {
      if (v !== undefined) body[k] = v;
    }
  }
  const method = String(profile.submitMethod || 'POST').toUpperCase();
  const fetchOpts = { method, headers: { 'Content-Type': 'application/json', ...headers } };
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

async function generateVideoDirect(ctx, profile, vars, reference, pollLog) {
  const base = stripTrailingSlash(profile.baseUrl);
  if (!base) throw new Error('视频模型 Base URL 未配置');
  const pathPart = profile.submitPath || '/v1/generate';
  const url = `${base}${pathPart.startsWith('/') ? pathPart : '/' + pathPart}`;
  const headers = { 'Content-Type': 'application/json', ...(profile.headers || {}) };
  const key = String(profile.apiKey || '').trim();
  if (key && !headers.Authorization && !headers.authorization) headers.Authorization = `Bearer ${key}`;
  const tplVars = {
    ...vars,
    model: String(profile.model || ''),
    apiKey: key,
    resolutionUpper: String(vars.resolution || '720p').toUpperCase(),
    imageUrl: reference ? reference.remoteUrl || reference.url || '' : '',
    imageBase64: reference && reference.buffer ? reference.buffer.toString('base64') : '',
    imageMime: reference && reference.mime ? reference.mime : '',
    imageDataUrl: reference && reference.buffer ? `data:${reference.mime || 'image/png'};base64,${reference.buffer.toString('base64')}` : '',
  };
  const tpl = isObject(profile.bodyTemplate) ? profile.bodyTemplate : { prompt: '{prompt}', duration: '{duration}', aspect_ratio: '{ratio}' };
  let body = interpolateValue(tpl, tplVars);
  if (!isObject(body)) body = { prompt: vars.prompt || '' };
  if (isObject(profile.extraBody)) {
    for (const [k, v] of Object.entries(profile.extraBody)) {
      if (v !== undefined && body[k] === undefined) body[k] = v;
    }
  }
  const method = String(profile.submitMethod || 'POST').toUpperCase();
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

async function generateVideo(ctx, cfg, vars, reference, pollLog) {
  const profile = cfg.video || {};
  const provider = String(profile.provider || 'generic').toLowerCase();
  if (isObject(profile.bodyTemplate) || provider === 'direct' || provider === 'custom') {
    return generateVideoDirect(ctx, profile, vars, reference, pollLog);
  }
  if (provider === 'openai' || provider === 'sora' || provider === 'openai-video') {
    return generateVideoOpenAI(ctx, profile, vars, reference, pollLog);
  }
  return generateVideoGeneric(ctx, profile, vars, reference, pollLog);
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
  const save = () => {
    try {
      ensureDir(path.dirname(dbPath));
      const tmp = dbPath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, dbPath);
    } catch (e) {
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
  await runTextModel(ctx, profile, messages, opts || {}, (type, c) => {
    if (type === 'token') text += c;
  });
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
          '要求：本方案只策划开篇第一章（第001章）的内容；如果用户提供的是整本小说或多章正文，不要跳选后续章节的高潮、人物或事件；characters 2-3 个；scenes 1-3 个；shots 恰好 ' + shotCount + ' 个；每个 durationSec 为 5 或 10；所有字段使用简体中文（提示词可包含英文关键词）。\n' +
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
  for (let i = 0; i < Math.min(3, Math.max(1, charsIn.length)); i++) {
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
    synopsis: String(plan.synopsis || message),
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
  const charGroups = (project.characters || []).map((c) => {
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

function createDramaProject(cfg, plan, prompt) {
  const id = 'drama_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const now = Date.now();
  const characters = plan.characters.map((c, i) => ({
    slug: 'char-' + (i + 1) + '-' + slugifyAscii(c.name, 'role'),
    name: c.name,
    bio: c.bio,
    appearance: c.appearance,
  }));
  const shots = plan.shots.map((s, i) => ({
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
    title: plan.title,
    genre: plan.genre,
    synopsis: plan.synopsis,
    coverUrl: '',
    coverThumbUrl: '',
    episodeCount: 1,
    totalDurationMs: 0,
    createdAt: now,
    updatedAt: now,
    generating: true,
    settings: { style: plan.style, setting: plan.setting },
    characters,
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
        status: 'ready',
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

async function runDramaGeneration(ctx, cfg, projectId) {
  const db = ctx.db;
  const project = db.data.dramas && db.data.dramas[projectId];
  if (!project) return;
  const save = () => {
    project.updatedAt = Date.now();
    syncDramaSections(project);
    db.save();
  };
  const prefs = getDramaPrefs(db, cfg);
  const imageProfile = resolveImageProfile(cfg, prefs.imageModelKey);
  const videoProfile = resolveVideoProfile(cfg, prefs.videoModelKey);
  const cfgImage = { ...cfg, image: imageProfile };
  const cfgVideo = { ...cfg, video: videoProfile };
  const imageReady = profileReady(imageProfile);
  const videoReady = profileReady(videoProfile);
  try {
    // 1) character portraits
    if (imageReady) {
      for (const c of project.characters) {
        try {
          const prompt =
            '角色定妆照，' + c.name + '，' + c.appearance + '。' +
            (project.settings && project.settings.style ? project.settings.style + '。' : '') +
            '竖屏短剧人物设定图，半身，干净背景，高清细腻';
          const out = await generateImage(ctx, cfgImage, prompt, null);
          const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-char');
          const asset = project.assets.character.find((a) => a.groupKey === c.slug);
          if (asset) {
            asset.url = saved.url;
            asset.thumbUrl = saved.url;
            asset.mimeType = saved.mime;
          }
          if (!project.coverUrl) {
            project.coverUrl = saved.url;
            project.coverThumbUrl = saved.url;
          }
          save();
        } catch (e) {
          console.log('drama character image failed:', e && e.message ? e.message : e);
        }
      }
    }
    // 2) keyframes + video clips
    const ratio = (cfg.drama && cfg.drama.ratio) || '9:16';
    const resolution = (cfg.drama && cfg.drama.resolution) || '720p';
    for (const shot of project.shots) {
      let ref = null;
      let posterUrl = '';
      if (imageReady) {
        try {
          const prompt = shot.imagePrompt + (project.settings && project.settings.style ? '。' + project.settings.style : '');
          const out = await generateImage(ctx, cfgImage, prompt, null);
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
            episode: 1,
            groupKey: shot.id,
            remoteUrl: out.remoteUrl || '',
            meta: { prompt: shot.imagePrompt },
          };
          project.assets.image = project.assets.image.filter((a) => a.id !== imgAsset.id).concat([imgAsset]);
          ref = { buffer: out.buffer, mime: out.mime, url: saved.url, remoteUrl: out.remoteUrl || '' };
          posterUrl = saved.url;
          if (!project.coverUrl) {
            project.coverUrl = saved.url;
            project.coverThumbUrl = saved.url;
          }
          save();
        } catch (e) {
          console.log('drama keyframe image failed:', e && e.message ? e.message : e);
        }
      }
      if (videoReady) {
        try {
          const out = await generateVideo(
            ctx,
            cfgVideo,
            { prompt: shot.videoPrompt, ratio, resolution, duration: shot.durationSec },
            ref
          );
          const vMime = out.mime && String(out.mime).startsWith('video/') ? out.mime : 'video/mp4';
          const saved = saveMedia(ctx, out.buffer, vMime, 'drama-clip');
          const clipAsset = {
            id: project.id + '-clip-' + shot.id,
            section: 'clip',
            groupKey: shot.id,
            title: shot.title,
            url: saved.url,
            posterUrl: posterUrl || project.coverUrl || '',
            durationMs: Math.round(shot.durationSec * 1000),
            status: 'ready',
            episode: 1,
            meta: { prompt: shot.videoPrompt },
          };
          project.assets.clip = project.assets.clip.filter((a) => a.id !== clipAsset.id).concat([clipAsset]);
          const cutAsset = {
            ...clipAsset,
            id: project.id + '-cut-' + shot.id,
            section: 'cut',
            title: '成片 · ' + shot.title,
          };
          project.assets.cut = project.assets.cut.filter((a) => a.id !== cutAsset.id).concat([cutAsset]);
          save();
        } catch (e) {
          console.log('drama video shot failed:', e && e.message ? e.message : e);
        }
      }
    }
  } catch (e) {
    console.log('drama generation error:', e && e.stack ? e.stack : e);
  } finally {
    project.generating = false;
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
  for (let i = 0; i < Math.min(6, Math.max(1, charsIn.length)); i++) {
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

function isDramaConfirmMessage(text) {
  const norm = String(text || '').replace(/[\s，。,.!！?？~～、:：;；"'“”‘’]/g, '').toLowerCase();
  if (!norm) return false;
  const words = ['确认', '确定', '可以', '好的', '好', '没问题', '继续', '下一步', '同意', 'ok', 'okay', 'yes', 'y', '是', '对', '就这样', '开始生成', '生成吧', '通过', '没意见'];
  if (words.includes(norm)) return true;
  if (norm.length <= 8 && words.some((w) => norm.includes(w))) return true;
  return false;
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
        next.characters = parsed.characters.slice(0, 6).map((c, i) => ({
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
  const cur = db && db.data && isObject(db.data.dramaPrefs) ? db.data.dramaPrefs : {};
  const prefs = {
    textModelId: opts.text.some((x) => x.id === String(cur.textModelId)) ? String(cur.textModelId) : opts.text[0].id,
    imageModelKey: opts.image.some((x) => x.key === String(cur.imageModelKey)) ? String(cur.imageModelKey) : opts.image[0].key,
    videoModelKey: opts.video.some((x) => x.key === String(cur.videoModelKey)) ? String(cur.videoModelKey) : opts.video[0].key,
  };
  if (db && db.data) db.data.dramaPrefs = prefs;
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
    '请回复「确认」进入第 5 步（场景）；也可以直接回复修改意见，例如「把林知夏改成…」「增加一个反派」。'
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
    const cfg = loadConfigFile(configPath);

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
      if (p === '/drama/prefs') {
        const opts = getDramaModelOptions(cfg);
        const cur = getDramaPrefs(db, cfg);
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          if (body && body.textModelId && opts.text.some((x) => x.id === String(body.textModelId))) cur.textModelId = String(body.textModelId);
          if (body && body.imageModelKey && opts.image.some((x) => x.key === String(body.imageModelKey))) cur.imageModelKey = String(body.imageModelKey);
          if (body && body.videoModelKey && opts.video.some((x) => x.key === String(body.videoModelKey))) cur.videoModelKey = String(body.videoModelKey);
          db.data.dramaPrefs = cur;
          db.save();
        }
        return ok(res, { prefs: cur, options: opts });
      }
      if (p === '/drama/session/state') {
        const sess = (db.data.dramaSessions || {})['106'] || null;
        const prefs = getDramaPrefs(db, cfg);
        const stage = sess ? sess.stage : null;
        const total = DRAMA_STEPS.length;
        const step = dramaStageIndex(stage, total);
        let generating = false;
        let projectId = sess ? sess.projectId || null : null;
        if (projectId && db.data.dramas && db.data.dramas[projectId]) generating = !!db.data.dramas[projectId].generating;
        return ok(res, {
          mode: (cfg.drama && cfg.drama.mode) || 'auto',
          stage,
          step,
          total,
          steps: DRAMA_STEPS,
          generating,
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
        const items = Object.values(db.data.dramas || {})
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
          .map((d) => ({
            id: d.id,
            title: d.title || '未命名短剧',
            coverUrl: d.coverUrl || null,
            coverThumbUrl: d.coverThumbUrl || null,
            episodeCount: d.episodeCount || 1,
            updatedAt: d.updatedAt || d.createdAt || Date.now(),
          }));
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
      if (p === '/agent/drama/status') return ok(res, {});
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
        const msgs = (db.data.agentHistory[agentId] || []).map(normalizeHistoryMessage);
        return ok(res, { messages: msgs, hasMore: false });
      }
      if (p === '/agent/chat') {
        const body = await readJsonBody(req);
        const agentId = body.agentId !== undefined ? String(body.agentId) : '';
        const agent = agents.find((a) => String(a.id) === agentId) || { id: agentId, slug: 'image', name: 'Agent' };
        const slug = agent.slug;
        const message = String(body.message || '');
        let reference = null;
        if (body.reference && body.reference.objectKey) {
          const file = uploadPath(ctx, body.reference.objectKey);
          if (fs.existsSync(file)) {
            const mime = body.reference.mimeType || (db.data.uploads[body.reference.objectKey] || {}).mime || mimeFromExt(file);
            reference = { buffer: fs.readFileSync(file), mime, url: `${ctx.baseUrl}/upload/${encodeURIComponent(body.reference.objectKey)}` };
          }
        }
        const hist = db.data.agentHistory[agentId] || [];
        const userMsg = {
          id: randomId('user'),
          role: 'user',
          content: message,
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
            const out = await generateImage(ctx, { ...cfg, image: imageProfile }, message, reference);
            const saved = saveMedia(ctx, out.buffer, out.mime, 'image');
            const content = JSON.stringify({
              url: saved.url,
              imageUrl: saved.url,
              thumbUrl: saved.url,
              aspectRatio: '1:1',
              modelSlug: imageProfile.model || requestedKey || 'image',
              mimeType: saved.mime,
            });
            assistantMsg = {
              id: randomId('assistant'),
              role: 'assistant',
              content,
              created_at: new Date().toISOString(),
              meta: { type: 'image' },
            };
          } else if (slug === 'drama') {
            const confirmMode = cfg.drama && (String(cfg.drama.mode || '').toLowerCase() === 'confirm' || cfg.drama.confirmSteps === true);
            if (!confirmMode) {
              const prefsAuto = getDramaPrefs(db, cfg);
              const plan = await buildDramaPlan(ctx, cfg, message, prefsAuto.textModelId);
              const project = createDramaProject(cfg, plan, message);
              db.data.dramas[project.id] = project;
              db.save();
              // Kick off media generation in the background (does not block the chat reply).
              setTimeout(() => { runDramaGeneration(ctx, cfg, project.id).catch(() => {}); }, 50);
              assistantMsg = {
                id: randomId('assistant'),
                role: 'assistant',
                content:
                  '已创建短剧项目《' + project.title + '》，类型：' + project.genre +
                  '。故事大纲与剧本已生成，人物定妆、分镜画面与视频正在后台生成，可点击卡片或前往「资源库 → 短剧」查看。',
                created_at: new Date().toISOString(),
                meta: {
                  dramaCard: {
                    projectId: project.id,
                    title: project.title,
                    coverUrl: project.coverUrl || null,
                    episodeCount: 1,
                    focus: { section: 'story', episode: 1 },
                  },
                },
              };
            } else {
              const sessionKey = String(agentId);
              const prefs = getDramaPrefs(db, cfg);
              const mtrim = String(message || '').trim();
              const resetOnly = /^(重新开始|重来|重置|reset|\/reset|从头开始)$/i.test(mtrim);
              // A long pasted text (novel/script) always starts a fresh story, even if a previous session is mid-way.
              const isNewStoryText = !resetOnly && (mtrim.length >= 300 || (/《[^》]{2,}》|第[0-9一二三四五六七八九十百千]+章|完整版|全文/.test(mtrim) && mtrim.length >= 120));
              let sess = db.data.dramaSessions[sessionKey];
              const makeMsg = (text) => ({
                id: randomId('assistant'),
                role: 'assistant',
                content: text,
                created_at: new Date().toISOString(),
                meta: {},
              });
              const cardMetaFor = (project) => ({
                dramaCard: {
                  projectId: project.id,
                  title: project.title,
                  coverUrl: project.coverUrl || null,
                  episodeCount: 1,
                  focus: { section: 'story', episode: 1 },
                },
              });
              const setStage = (stage) => {
                sess.stage = stage;
                sess.updatedAt = Date.now();
                db.save();
              };
              const applyRevision = async (stage) => {
                const r = await reviseDramaPlanPart(ctx, cfg, sess.plan, mtrim, stage, prefs.textModelId);
                if (r.changed) {
                  sess.plan = r.plan;
                  sess.updatedAt = Date.now();
                  db.save();
                }
                return r.changed ? '已按你的意见修改。\n\n' : '模型未返回有效修改或超时，已保留当前方案。如需换新小说，请发送「重新开始」或直接粘贴新的小说正文（会自动重新开始）。\n\n';
              };
              if (resetOnly && sess) {
                delete db.data.dramaSessions[sessionKey];
                db.save();
                assistantMsg = makeMsg('已重置，请发送小说/梗概，我们从第 1 步（故事）重新开始。');
              } else if (!sess || isNewStoryText) {
                const plan = normalizeDramaPlan(await buildDramaPlan(ctx, cfg, mtrim, prefs.textModelId), mtrim, Number(cfg.drama && cfg.drama.shots) || 2);
                sess = { stage: 'story', plan, sourceText: mtrim, updatedAt: Date.now() };
                db.data.dramaSessions[sessionKey] = sess;
                db.save();
                assistantMsg = makeMsg(formatDramaStoryStep(sess.plan));
              } else if (sess.stage === 'done') {
                if (isDramaConfirmMessage(mtrim)) {
                  const p = sess.projectId ? (db.data.dramas || {})[sess.projectId] : null;
                  assistantMsg = {
                    id: randomId('assistant'),
                    role: 'assistant',
                    content: '短剧项目已完成，可点击项目卡片或在「资源库 → 短剧」查看。发送新的小说/梗概可开始下一部短剧。',
                    created_at: new Date().toISOString(),
                    ...(p ? { meta: cardMetaFor(p) } : { meta: {} }),
                  };
                } else {
                  const plan = normalizeDramaPlan(await buildDramaPlan(ctx, cfg, mtrim, prefs.textModelId), mtrim, Number(cfg.drama && cfg.drama.shots) || 2);
                  sess = { stage: 'story', plan, sourceText: mtrim, updatedAt: Date.now() };
                  db.data.dramaSessions[sessionKey] = sess;
                  db.save();
                  assistantMsg = makeMsg(formatDramaStoryStep(sess.plan));
                }
              } else if (/按原著.*(重写|修改|再写|写)|重写.*剧本|原著.*重写/.test(mtrim)) {
                const newScript = await generateEpisodeScript(ctx, cfg, sess.plan, prefs.textModelId, mtrim, sess.sourceText);
                let prefix = '未获取到重写结果，已保留当前剧本。\n\n';
                if (newScript && newScript !== (sess.plan.episodeScript || '')) {
                  sess.plan.episodeScript = newScript;
                  const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                  if (syncShots && syncShots.length) sess.plan.shots = syncShots;
                  sess.stage = 'script';
                  sess.updatedAt = Date.now();
                  db.save();
                  prefix = '已按原著正文重写本集剧本。\n\n';
                }
                assistantMsg = makeMsg(prefix + formatDramaScriptStep(sess.plan));
              } else if (sess.stage === 'story') {
                if (isDramaConfirmMessage(mtrim)) {
                  sess.plan = normalizeDramaPlan(sess.plan, sess.sourceText, (sess.plan.shots || []).length || Number(cfg.drama && cfg.drama.shots) || 2);
                  if (!sess.plan.episodeScript) {
                    sess.plan.episodeScript = await generateEpisodeScript(ctx, cfg, sess.plan, prefs.textModelId, null, sess.sourceText);
                    const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                    if (syncShots && syncShots.length) sess.plan.shots = syncShots;
                  }
                  setStage('script');
                  assistantMsg = makeMsg(formatDramaScriptStep(sess.plan));
                } else {
                  const prefix = await applyRevision('story');
                  assistantMsg = makeMsg(prefix + formatDramaStoryStep(sess.plan));
                }
              } else if (sess.stage === 'script') {
                if (isDramaConfirmMessage(mtrim)) {
                  setStage('style');
                  assistantMsg = makeMsg(formatDramaStyleStep(sess.plan));
                } else {
                  const newScript = await generateEpisodeScript(ctx, cfg, sess.plan, prefs.textModelId, mtrim, sess.sourceText);
                  const changed = !!newScript && newScript !== (sess.plan.episodeScript || '');
                  if (changed) {
                    sess.plan.episodeScript = newScript;
                    const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                    if (syncShots && syncShots.length) sess.plan.shots = syncShots;
                    sess.updatedAt = Date.now();
                    db.save();
                  }
                  assistantMsg = makeMsg((changed ? '已按你的意见修改剧本。\n\n' : '未识别到修改内容，已保留当前剧本。\n\n') + formatDramaScriptStep(sess.plan));
                }
              } else if (sess.stage === 'style') {
                if (isDramaConfirmMessage(mtrim)) {
                  setStage('characters');
                  assistantMsg = makeMsg(formatDramaCharactersStep(sess.plan));
                } else {
                  const prefix = await applyRevision('style');
                  assistantMsg = makeMsg(prefix + formatDramaStyleStep(sess.plan));
                }
              } else if (sess.stage === 'characters') {
                if (isDramaConfirmMessage(mtrim)) {
                  setStage('scenes');
                  assistantMsg = makeMsg(formatDramaScenesStep(sess.plan));
                } else {
                  const prefix = await applyRevision('characters');
                  assistantMsg = makeMsg(prefix + formatDramaCharactersStep(sess.plan));
                }
              } else if (sess.stage === 'scenes') {
                if (isDramaConfirmMessage(mtrim)) {
                  const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                  if (syncShots && syncShots.length) {
                    sess.plan.shots = syncShots;
                    sess.updatedAt = Date.now();
                    db.save();
                  }
                  setStage('shots');
                  assistantMsg = makeMsg(formatDramaShotsStep(sess.plan));
                } else {
                  const prefix = await applyRevision('scenes');
                  assistantMsg = makeMsg(prefix + formatDramaScenesStep(sess.plan));
                }
              } else if (sess.stage === 'shots') {
                if (/按剧本.*(重排|重写|生成|拆).*分镜|重排分镜|重新生成分镜|按本集.*分镜/.test(mtrim)) {
                  const syncShots = await generateShotsFromScript(ctx, cfg, sess.plan, prefs.textModelId);
                  const ok = syncShots && syncShots.length;
                  if (ok) { sess.plan.shots = syncShots; sess.updatedAt = Date.now(); db.save(); }
                  assistantMsg = makeMsg((ok ? '已按本集剧本重新生成分镜。\n\n' : '分镜重排失败，已保留当前分镜。\n\n') + formatDramaShotsStep(sess.plan));
                } else if (isDramaConfirmMessage(mtrim)) {
                  const plan = normalizeDramaPlan(sess.plan, sess.sourceText, (sess.plan.shots || []).length);
                  plan.episodeScript = sess.plan.episodeScript || sess.plan.scriptText || '';
                  plan.scenes = sess.plan.scenes && sess.plan.scenes.length ? sess.plan.scenes : plan.scenes;
                  const project = createDramaProject(cfg, plan, sess.sourceText);
                  db.data.dramas[project.id] = project;
                  sess.stage = 'video';
                  sess.projectId = project.id;
                  sess.updatedAt = Date.now();
                  db.save();
                  setTimeout(() => { runDramaGeneration(ctx, cfg, project.id).catch(() => {}); }, 50);
                  assistantMsg = makeMsg(
                    '【第 7 步 / 共 9 步 · 视频】\n\n已确认全部方案，正在后台生成角色定妆照、分镜关键帧与视频镜头…\n' +
                    '请稍等片刻后回复「继续」查看进度（完成后进入第 8 步成片）。'
                  );
                } else {
                  const prefix = await applyRevision('shots');
                  assistantMsg = makeMsg(prefix + formatDramaShotsStep(sess.plan));
                }
              } else if (sess.stage === 'video') {
                const p = sess.projectId ? (db.data.dramas || {})[sess.projectId] : null;
                const wantsProgress = isDramaConfirmMessage(mtrim) || /进度|继续|好了|完成|刷新|状态/.test(mtrim);
                if (!wantsProgress) {
                  assistantMsg = makeMsg('【第 7 步 / 共 9 步 · 视频】\n\n视频正在后台生成中，请稍等后回复「继续」查看进度。');
                } else {
                  const generating = !!(p && p.generating);
                  if (generating) {
                    const charsDone = p.assets.character.filter((a) => a.url).length;
                    assistantMsg = makeMsg(
                      '【第 7 步 / 共 9 步 · 视频】\n\n仍在生成中：角色定妆 ' + charsDone + '/' + p.assets.character.length +
                      '，关键帧 ' + p.assets.image.length + '/' + p.shots.length +
                      '，视频 ' + p.assets.clip.length + '/' + p.shots.length + '。\n请稍等片刻再回复「继续」。'
                    );
                  } else {
                    if (p && p.assets.cut.length === 0 && p.assets.clip.length > 0) {
                      p.assets.cut = p.assets.clip.map((c) => ({ ...c, id: c.id.replace('-clip-', '-cut-'), section: 'cut', title: '成片 · ' + c.title }));
                      syncDramaSections(p);
                      p.updatedAt = Date.now();
                      db.save();
                    }
                    setStage('cut');
                    const clips = (p && p.assets.clip) || [];
                    const totalMs = clips.reduce((n, c) => n + (Number(c.durationMs) || 0), 0);
                    assistantMsg = makeMsg(
                      '【第 8 步 / 共 9 步 · 成片】\n\n视频镜头已生成：' + clips.length + ' 段，总时长约 ' +
                      Math.round(totalMs / 1000) + ' 秒。\n请回复「确认」生成成片并进入第 9 步（封面）。'
                    );
                  }
                }
              } else if (sess.stage === 'cut') {
                if (isDramaConfirmMessage(mtrim)) {
                  const p = sess.projectId ? (db.data.dramas || {})[sess.projectId] : null;
                  if (p && p.assets.cut.length === 0 && p.assets.clip.length > 0) {
                    p.assets.cut = p.assets.clip.map((c) => ({ ...c, id: c.id.replace('-clip-', '-cut-'), section: 'cut', title: '成片 · ' + c.title }));
                    syncDramaSections(p);
                    p.updatedAt = Date.now();
                    db.save();
                  }
                  setStage('cover');
                  assistantMsg = makeMsg(
                    '【第 9 步 / 共 9 步 · 封面】\n\n将为短剧《' + (p ? p.title : sess.plan.title) +
                    '》生成封面海报（使用当前选择的图片模型）。\n请回复「确认」生成封面并完成项目。'
                  );
                } else {
                  assistantMsg = makeMsg('【第 8 步 / 共 9 步 · 成片】\n\n请回复「确认」生成成片并进入第 9 步（封面）。');
                }
              } else if (sess.stage === 'cover') {
                const p = sess.projectId ? (db.data.dramas || {})[sess.projectId] : null;
                const coverHint = isDramaConfirmMessage(mtrim) ? '' : mtrim;
                if (p) {
                  const imageProfile = resolveImageProfile(cfg, prefs.imageModelKey);
                  const cfgImage = { ...cfg, image: imageProfile };
                  if (profileReady(imageProfile)) {
                    try {
                      const prompt =
                        '竖屏短剧封面海报，剧名《' + p.title + '》，' + (p.synopsis || '') + '，' +
                        ((p.settings && p.settings.style) || '') + '，电影级构图，人物群像，高清细腻，9:16 竖屏' +
                        (coverHint ? '，额外要求：' + coverHint : '');
                      const out = await generateImage(ctx, cfgImage, prompt, null);
                      const saved = saveMedia(ctx, out.buffer, out.mime, 'drama-cover');
                      p.coverUrl = saved.url;
                      p.coverThumbUrl = saved.url;
                      p.updatedAt = Date.now();
                      syncDramaSections(p);
                      db.save();
                    } catch (e) {
                      console.log('drama cover generation failed:', e && e.message ? e.message : e);
                    }
                  }
                  if (!p.coverUrl) {
                    const fallback = (p.assets.image || [])[0]?.url || (p.assets.character || []).find((a) => a.url)?.url || '';
                    if (fallback) { p.coverUrl = fallback; p.coverThumbUrl = fallback; db.save(); }
                  }
                  setStage('done');
                  assistantMsg = {
                    id: randomId('assistant'),
                    role: 'assistant',
                    content: '【第 9 步 / 共 9 步 · 封面】\n\n短剧项目《' + p.title + '》已完成！角色定妆、关键帧、视频、成片与封面均已保存，可点击卡片或前往「资源库 → 短剧」查看。',
                    created_at: new Date().toISOString(),
                    meta: cardMetaFor(p),
                  };
                } else {
                  setStage('done');
                  assistantMsg = makeMsg('【第 9 步 / 共 9 步 · 封面】\n\n项目已完成。');
                }
              } else {
                const plan = normalizeDramaPlan(await buildDramaPlan(ctx, cfg, mtrim, prefs.textModelId), mtrim, Number(cfg.drama && cfg.drama.shots) || 2);
                sess = { stage: 'story', plan, sourceText: mtrim, updatedAt: Date.now() };
                db.data.dramaSessions[sessionKey] = sess;
                db.save();
                assistantMsg = makeMsg(formatDramaStoryStep(plan));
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
        hist.push(normalizeHistoryMessage(assistantMsg));
        db.data.agentHistory[agentId] = hist;
        const preview = assistantMsg.meta && assistantMsg.meta.type === 'image'
          ? '[图片]'
          : assistantMsg.meta && assistantMsg.meta.type === 'video'
          ? '[视频]'
          : String(assistantMsg.content || '').slice(0, 80);
        upsertConversation(db, cfg, 'agent', agentId, { touch: true, lastMessage: preview, lastTime: Date.now() });
        db.save();
        return ok(res, { message: normalizeHistoryMessage(assistantMsg) });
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
            if (err && err.code === 'EADDRINUSE' && attempt < 20) {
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
        const startPort = Number((opts && opts.port) || process.env.VICVIC_OFFLINE_PORT || 38217);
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
};
