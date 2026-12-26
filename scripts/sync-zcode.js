#!/usr/bin/env node
// Sync text model providers configured in ZCode into VicVic's offline-config.json.
// Usage: node scripts/sync-zcode.js [path/to/offline-config.json]
// Reads ~/.zcode/v2/provider_config.json and ~/.zcode/v2/config.json (override dir with ZCODE_DIR).

const fs = require('fs');
const os = require('os');
const path = require('path');

const zdir = process.env.ZCODE_DIR || path.join(os.homedir(), '.zcode', 'v2');
const cfgPath =
  process.argv[2] ||
  path.join(os.homedir(), 'Library', 'Application Support', 'VicVic', 'offline-config.json');

const LABELS = {
  '无审核bazaarlink': 'BazaarLink',
  OpenUncensored: 'OpenUncensored',
  SilkCompute: 'SilkCompute',
  K3: 'K3',
};

const NICE_MODELS = {
  'deepseek-v4.1-flash-1214-abliterated': 'DeepSeek V4.1 Flash 1214 Abliterated',
  'deepseek-v4.1-flash-1017-uncensored': 'DeepSeek V4.1 Flash 1017 Uncensored',
  'deepseek-v4.1-flash-1017-uncensored-thinking': 'DeepSeek V4.1 Flash 1017 Uncensored Thinking',
  'deepseek-v4.1-flash-1017-heretic': 'DeepSeek V4.1 Flash 1017 Heretic',
  'kimi-k3.1-pro-uncensored': 'Kimi K3.1 Pro Uncensored',
  'glm-5.3-uncensored': 'GLM 5.3 Uncensored',
  'hy4-uncensored': 'HY4 Uncensored',
  'ergo-1.0-cyber': 'Ergo 1.0 Cyber',
  'kimi-k3.1-pro': 'Kimi K3.1 Pro',
  'glm-5.3-flash-uncensored': 'GLM 5.3 Flash Uncensored',
  'deepseek-v4.1-flash-1017': 'DeepSeek V4.1 Flash 1017',
  'qwen4-35b-a3b-uncensored': 'Qwen4 35B A3B Uncensored',
  'GLM-5.3': 'GLM-5.3',
  'GLM-5.3-Flash': 'GLM-5.3-Flash',
  '得到的': '得到的',
};

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

const pc = readJson(path.join(zdir, 'provider_config.json'), {});
const zcfg = readJson(path.join(zdir, 'config.json'), {});
const cfg = readJson(cfgPath);

const existing = Array.isArray(cfg.text && cfg.text.models) ? cfg.text.models : [];
const nonZc = existing.filter((m) => !String(m.id || '').startsWith('zc-'));
const existingKeys = new Set(nonZc.map((m) => `${String(m.baseUrl || '').replace(/\/+$/, '')}|${m.model || ''}`));

const entries = [];
const seenIds = new Set();

function add(providerName, pid, apiType, baseUrl, apiKey, model, maxTokens) {
  if (!apiKey || !baseUrl || !model) return;
  const key = `${baseUrl.replace(/\/+$/, '')}|${model}`;
  if (existingKeys.has(key)) return;
  existingKeys.add(key);

  let slug = `zc-${pid}-1`;
  for (let n = 1; seenIds.has(slug); n++) slug = `zc-${pid}-${n + 1}`;
  seenIds.add(slug);

  const label = LABELS[providerName] || providerName;
  const nice = NICE_MODELS[model] || model;
  const entry = {
    id: slug,
    slug,
    name: `${label} · ${nice}`,
    model_name: `${label} · ${nice}`,
    description: `ZCode · ${providerName} · ${baseUrl}`,
    provider: /anthropic/i.test(apiType) ? 'anthropic' : 'openai',
    baseUrl,
    apiKey,
    model,
    vision: true,
    reasoning: true,
  };
  if (maxTokens) entry.maxTokens = maxTokens;
  entries.push(entry);
}

// Current ZCode provider_config.json providers.
const rules = (pc.config && pc.config.providerConfigRules && pc.config.providerConfigRules.providerRules) || [];
for (const r of rules) {
  const c = r.config || {};
  const api = c.api || {};
  const name = r.providerName || r.providerId || 'ZCode';
  const type = api.type || '';
  let base = api.baseUrl || '';
  const key = (c.access && c.access.apiKey) || '';
  if (!key || !base) continue;
  // Moonshot's Anthropic-compatible endpoint is /anthropic/v1/messages, not /v1/messages.
  if (name === 'K3' && /moonshot\.cn/.test(base)) base = 'https://api.moonshot.cn/anthropic';
  // BazaarLink accepts max_tokens=32768 (verified); keep it high so long scripts don't truncate.
  const maxTokens = /anthropic/i.test(type) || name === '无审核bazaarlink' ? 32768 : 0;
  for (const model of c.personalModelIds || []) {
    add(name, String(r.providerId || 'zcode').slice(0, 8), type, base, key, model, maxTokens);
  }
}

// Legacy config.json: Z.ai Coding Plan (enabled + has API key).
const providers = zcfg.provider || {};
for (const [pid, v] of Object.entries(providers)) {
  if (!v || v.enabled === false) continue;
  const opts = v.options || {};
  const key = opts.apiKey || '';
  const base = opts.baseURL || '';
  if (!key || !base) continue;
  if (pid === 'builtin:zai-coding-plan') {
    for (const model of Object.keys(v.models || {})) {
      add('Z.ai Coding Plan', 'zai', 'anthropic-messages', base, key, model, 32768);
    }
  }
}

cfg.text = cfg.text || {};
cfg.text.models = nonZc.concat(entries);

const backup = `${cfgPath}.bak-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
fs.copyFileSync(cfgPath, backup);
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

console.log(`Synced ${entries.length} ZCode models -> ${cfgPath}`);
console.log(`Total text models: ${cfg.text.models.length} (backup: ${backup})`);
for (const m of entries) console.log(`  ${m.id} | ${m.name} | ${m.provider} | ${m.baseUrl} | ${m.model}`);
