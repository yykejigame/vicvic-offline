'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const backendMod = require(fs.existsSync(path.join(__dirname,'offline-backend.js'))?'./offline-backend.js':'../app/offline/offline-backend.js');
const {
  startOfflineBackend,
  isDramaConfirmMessage,
  routeDramaIntent,
  buildDramaReply,
  buildDramaCardMeta,
  checkStageGate,
  computeDramaAssetSummary,
  generateDramaCharacters,
  runDramaGeneration,
  buildVideoRequestPayload,
  clampVideoDuration,
  createDramaProject,
  recordDramaError,
} = backendMod;

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
// Minimal fake MP4 buffer
const TINY_MP4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');

async function postJson(baseUrl, pathname, payload) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const j = await res.json();
  return { status: res.status, json: j };
}

function createMockAiServer() {
  const stats = {
    textCalls: [],
    imageCalls: [],
    videoCalls: [],
    videoFailPrompts: new Set(),
    videoFailAll: false,
    textReplyOverride: null,
    textReturnHttp500: false,
  };

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {}

    if (req.url.startsWith('/v1/chat/completions')) {
      stats.textCalls.push(body);
      if (stats.textReturnHttp500) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('mock text error');
        return;
      }
      const content =
        typeof stats.textReplyOverride === 'function'
          ? stats.textReplyOverride(body)
          : stats.textReplyOverride || JSON.stringify({ intent: 'query_status', targetStep: 'video' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content } }],
        })
      );
      return;
    }

    if (req.url.startsWith('/v1/images/generations')) {
      stats.imageCalls.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [{ b64_json: require('./fixture')(stats.imageCalls.length).toString('base64') }],
        })
      );
      return;
    }

    if (req.url.startsWith('/v1/videos/generations')) {
      stats.videoCalls.push(body);
      const p = String(body.prompt || '');
      if (stats.videoFailAll || [...stats.videoFailPrompts].some((kw) => p.includes(kw))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'mock video provider rejected shot' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': TINY_MP4.length });
      res.end(TINY_MP4);
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  return {
    stats,
    start() {
      return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const { port } = server.address();
          resolve(`http://127.0.0.1:${port}`);
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function assertValidChoice(choice, label) {
  assert(choice && typeof choice === 'object', `${label}: meta.choice should exist`);
  assert.strictEqual(choice.id, 'drama-ask', `${label}: choice.id must be drama-ask`);
  assert.strictEqual(typeof choice.questionId, 'string', `${label}: questionId string`);
  assert.strictEqual(typeof choice.question, 'string', `${label}: question string`);
  assert.strictEqual(choice.multiple, false, `${label}: multiple false`);
  assert.strictEqual(choice.allowCustom, true, `${label}: allowCustom true`);
  assert(Array.isArray(choice.options), `${label}: options array`);
  assert(
    choice.options.length >= 2 && choice.options.length <= 8,
    `${label}: options.length (${choice.options.length}) must be in 2..8`
  );
  for (const o of choice.options) {
    assert(typeof o.id === 'string' && o.id.length > 0, `${label}: option id`);
    assert(typeof o.label === 'string' && o.label.trim().length > 0, `${label}: option label`);
  }
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vicvic-drama-test-'));
  const mockAi = createMockAiServer();
  let backend = null;

  try {
    const mockBase = await mockAi.start();
    const configPath = path.join(tmpDir, 'offline-config.json');
    const cfg = {
      text: {
        provider: 'openai',
        baseUrl: `${mockBase}/v1`,
        apiKey: 'test-key',
        model: 'mock-orchestrator',
      },
      image: {
        provider: 'openai',
        baseUrl: `${mockBase}/v1`,
        apiKey: 'test-key',
        model: 'mock-image-model',editMode:'json',
        size: '1024x1024',
      },
      video: {
        provider: 'direct',
        baseUrl: mockBase,
        apiKey: 'test-key',
        model: 'mock-video-model',
        submitPath: '/v1/videos/generations',
        bodyTemplate: {
          model: '{model}',
          prompt: '{prompt}',
          duration: '{duration}',
          ratio: '{ratio}',
          image_url: '{imageUrl}',
        },
        maxDurationSec: 10,
      },
      drama: {
        mode: 'confirm',
        shots: 2,
        ratio: '9:16',
        resolution: '720p',
      },
    };
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));

    backend = await startOfflineBackend({
      userDataDir: tmpDir,
      configPath,
      port: 0,
    });
    const baseUrl = backend.ctx.baseUrl;
    const db = backend.ctx.db;

    /* ------------------------------------------------------------------ */
    /* Test 1: isDramaConfirmMessage strict confirmation matching          */
    /* ------------------------------------------------------------------ */
    {
      const mustBeFalse = [
        '角色好了吗',
        '好了吗？',
        '好了吗',
        '不要确认',
        '不确认',
        '查看角色图',
        '好',
        '是',
        '对',
        'y',
        '好的吗',
        '看看分镜图',
        '现在视频卡哪了',
        '确认进入下一步？',
        '可以确认吗',
        '重绘角色：林知夏',
        '重试失败视频',
        '跳过视频仅生成封面',
        '把主角画风改一下',
        '',
      ];
      for (const s of mustBeFalse) {
        assert.strictEqual(isDramaConfirmMessage(s), false, `Expected false for "${s}"`);
      }

      const mustBeTrue = [
        '确认',
        '确认进入下一步',
        '确认继续',
        '继续',
        '下一步',
        '同意',
        'ok',
        'OK',
        'yes',
        'confirm',
        '开始生成',
        '确认生成',
        '满意，进入第 5 步（场景）',
      ];
      for (const s of mustBeTrue) {
        assert.strictEqual(isDramaConfirmMessage(s), true, `Expected true for "${s}"`);
      }
      console.log('PASS [1/9] isDramaConfirmMessage strict confirmation rules');
    }

    /* ------------------------------------------------------------------ */
    /* Test 2: Remote video payload sanitization & duration clamping       */
    /* ------------------------------------------------------------------ */
    {
      const remoteProfile = {
        provider: 'generic',
        baseUrl: 'https://api.cloud-video.example.org',
        apiKey: 'secret',
        model: 'cloud-wan-v1',
        submitPath: '/v1/videos/generations',
        submitBody: {
          model: '{model}',
          prompt: '{prompt}',
          duration: '{duration}',
          ratio: '{ratio}',
          image_url: '{imageUrl}',
          first_frame_data: '{imageDataUrl}',
        },
      };
      const localRef = {
        url: 'http://127.0.0.1:38217/media/drama-key-001.png',
        remoteUrl: '',
        buffer: TINY_PNG,
        mime: 'image/png',
      };
      const reqInfo = buildVideoRequestPayload(
        remoteProfile,
        { prompt: '霓虹雨夜追逐', ratio: '9:16', resolution: '720p', duration: 30 },
        localRef
      );
      const serialized = JSON.stringify(reqInfo.body);
      assert(!serialized.includes('127.0.0.1'), 'Remote payload must NOT contain 127.0.0.1');
      assert(!serialized.includes('localhost'), 'Remote payload must NOT contain localhost');
      assert.strictEqual(reqInfo.body.duration, 10, 'durationSec=30 must be clamped to 10');
      assert.strictEqual(reqInfo.body.image_url, undefined, 'loopback image_url must be omitted');
      assert.strictEqual(reqInfo.body.first_frame_data, undefined, 'dataUrl must be omitted unless supportsDataUrl is configured');
      assert.strictEqual(reqInfo.sanitized.degraded, true, 'must flag degraded when falling back to text-to-video');

      // Explicit maxDurationSec=5
      assert.strictEqual(clampVideoDuration(30, { maxDurationSec: 5 }), 5, 'should respect profile.maxDurationSec');

      // With supportsDataUrl: true -> allows dataUrl but still strips 127.0.0.1 imageUrl
      const reqWithB64 = buildVideoRequestPayload(
        { ...remoteProfile, supportsDataUrl: true },
        { prompt: '霓虹雨夜追逐', ratio: '9:16', resolution: '720p', duration: 15 },
        localRef
      );
      assert(!JSON.stringify(reqWithB64.body).includes('127.0.0.1'), 'must still strip 127.0.0.1 even with supportsDataUrl');
      assert(String(reqWithB64.body.first_frame_data || '').startsWith('data:image/png;base64,'), 'should populate dataUrl when supportsDataUrl=true');
      assert.strictEqual(reqWithB64.body.duration, 10, 'duration=15 clamped to 10');

      // Explicit noReference option strips even public remoteUrl
      const reqNoRef = buildVideoRequestPayload(
        remoteProfile,
        { prompt: '纯文生测试', ratio: '9:16', resolution: '720p', duration: 5 },
        { url: 'http://127.0.0.1:38217/media/a.png', remoteUrl: 'https://cdn.example.org/key.png', buffer: TINY_PNG, mime: 'image/png' },
        { noReference: true }
      );
      assert.strictEqual(reqNoRef.body.image_url, undefined, 'noReference must omit image_url');

      console.log('PASS [2/9] Remote video payload sanitization & duration clamping');
    }

    /* ------------------------------------------------------------------ */
    /* Test 3: stage="cut" + clip=[] + "角色好了吗" -> stays cut + rich reply */
    /* ------------------------------------------------------------------ */
    {
      // Seed synthetic project & session at stage="cut" with clip=[] and 2 ready characters
      const plan = {
        title: '雾城侦探',
        genre: '悬疑短剧',
        synopsis: '暴雨夜里的匿名信引出十年前的旧案。',
        style: '冷峻胶片电影质感',
        setting: '雨夜老城区咖啡馆',
        episodeScript: '第1场 雨夜咖啡馆\n林知夏推门而入，把信封拍在桌上。',
        characters: [
          { name: '林知夏', bio: '冷静敏锐的女侦探', appearance: '短发黑色风衣，手持黄铜怀表' },
          { name: '沈宴', bio: '神秘的古董钟表师', appearance: '金丝眼镜，深灰针织衫' },
        ],
        scenes: [{ name: '旧城咖啡馆', description: '昏黄灯光与雨滴玻璃窗', imagePrompt: '雨夜咖啡馆电影画面' }],
        shots: [
          { title: '推门入场', script: '林知夏推门走进咖啡馆', imagePrompt: '女侦探推门', videoPrompt: 'shot1 推门慢镜', durationSec: 5 },
          { title: '递出密信', script: '沈宴将密信推过桌面', imagePrompt: '桌面密信特写', videoPrompt: 'shot2 推信特写', durationSec: 10 },
        ],
      };
      const proj = createDramaProject(cfg, plan, plan.synopsis);
      proj.assets.character[0].url = `${baseUrl}/media/synth-char-1.png`;
      proj.assets.character[0].thumbUrl = proj.assets.character[0].url;
      proj.assets.character[0].status = 'ready';
      proj.assets.character[1].url = `${baseUrl}/media/synth-char-2.png`;
      proj.assets.character[1].thumbUrl = proj.assets.character[1].url;
      proj.assets.character[1].status = 'ready';
      proj.assets.image = [
        { id: proj.id + '-img-shot-1', section: 'image', groupKey: 'shot-1', title: '推门入场', url: `${baseUrl}/media/synth-kf-1.png`, thumbUrl: `${baseUrl}/media/synth-kf-1.png`, status: 'ready', episode: 1 },
        { id: proj.id + '-img-shot-2', section: 'image', groupKey: 'shot-2', title: '递出密信', url: `${baseUrl}/media/synth-kf-2.png`, thumbUrl: `${baseUrl}/media/synth-kf-2.png`, status: 'ready', episode: 1 },
      ];
      proj.assets.clip = [];
      proj.assets.cut = [];
      proj.generating = false;
      recordDramaError(proj, 'video', proj.id + '-clip-shot-1', 'mock upstream timeout');
      db.data.dramas[proj.id] = proj;
      db.data.dramaSessions['106'] = {
        stage: 'cut',
        plan,
        sourceText: plan.synopsis,
        projectId: proj.id,
        updatedAt: Date.now(),
      };
      db.save();

      // Even if LLM hallucinated confirm_advance, our guard must block it!
      mockAi.stats.textReplyOverride = JSON.stringify({ intent: 'confirm_advance' });

      const resp = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '角色好了吗' });
      assert.strictEqual(resp.json.type, 'success');
      const msg = resp.json.obj.message;
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'cut', 'stage MUST remain cut (must NOT jump to cover)');
      assert(msg.content.includes('2/2'), `reply should include real character count 2/2, got: ${msg.content}`);
      assertValidChoice(msg.meta.choice, '角色好了吗');
      const withThumb = msg.meta.choice.options.filter((o) => o.thumbUrl && o.thumbUrl.includes('/media/synth-char-'));
      assert(withThumb.length >= 2, 'meta.choice options should include thumbUrl for ready characters');
      assert(msg.meta.dramaCard && msg.meta.dramaCard.focus && msg.meta.dramaCard.focus.section === 'character', 'meta.dramaCard must focus character');
      console.log('PASS [3/9] stage="cut" + "角色好了吗" preserves stage & returns character cards + thumbUrls');
    }

    /* ------------------------------------------------------------------ */
    /* Test 4: All 9 top step bar view commands never advance stage        */
    /* ------------------------------------------------------------------ */
    {
      const stepBarCommands = [
        '查看故事大纲',
        '查看分集剧本',
        '查看画风设定',
        '查看角色图',
        '查看场景设定',
        '查看分镜和关键帧',
        '查看视频进度',
        '查看成片状态',
        '查看封面状态',
      ];
      const beforeStage = db.data.dramaSessions['106'].stage;
      for (const cmd of stepBarCommands) {
        const r = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: cmd });
        assert.strictEqual(r.json.type, 'success', `step bar command "${cmd}" failed`);
        assert.strictEqual(db.data.dramaSessions['106'].stage, beforeStage, `step bar command "${cmd}" must NOT change stage`);
        assertValidChoice(r.json.obj.message.meta.choice, cmd);
      }
      console.log('PASS [4/9] All 9 top step-bar view commands preserve stage and return valid choices');
    }

    /* ------------------------------------------------------------------ */
    /* Test 5: Stage gates (video->cut with clip=0 & cut->cover bypass)    */
    /* ------------------------------------------------------------------ */
    {
      const sess = db.data.dramaSessions['106'];
      const proj = db.data.dramas[sess.projectId];

      // 5a) video -> cut blocked when clip = 0
      sess.stage = 'video';
      proj.assets.clip = [
        { id: proj.id + '-clip-shot-1', section: 'clip', groupKey: 'shot-1', title: '推门入场', url: '', status: 'failed', errorMsg: 'HTTP 400 bad frame' },
        { id: proj.id + '-clip-shot-2', section: 'clip', groupKey: 'shot-2', title: '递出密信', url: '', status: 'failed', errorMsg: 'HTTP 400 bad frame' },
      ];
      proj.assets.cut = [];
      proj.generating = false;
      db.save();

      const gateRes = checkStageGate(sess, proj, 'video', 'cut');
      assert.strictEqual(gateRes.allowed, false, 'checkStageGate must reject video->cut when clip=0');
      assert.strictEqual(gateRes.code, 'no_clips');

      const r = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '确认进入下一步' });
      assert.strictEqual(r.json.type, 'success');
      const m = r.json.obj.message;
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'video', 'stage must remain video when gate blocks');
      assert(m.content.includes('2/2'), 'gate message must summarize ready characters/keyframes');
      assert(m.content.includes('0/2'), 'gate message must summarize 0/2 videos');
      assert(m.content.includes('HTTP 400 bad frame'), 'gate message must include failure reason');
      assertValidChoice(m.meta.choice, 'video gate blocked');
      const labels = m.meta.choice.options.map((o) => o.label);
      assert(labels.includes('重试失败视频'), 'must offer 重试失败视频');
      assert(labels.includes('不带首帧重试视频'), 'must offer 不带首帧重试视频');
      assert(labels.includes('跳过视频仅生成封面'), 'must offer 跳过视频仅生成封面');

      // 5b) cut -> cover blocked when cut=0 and clip=0
      sess.stage = 'cut';
      db.save();
      const rCutBlock = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '确认' });
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'cut', 'cut->cover must be blocked when no clips/cuts');
      assertValidChoice(rCutBlock.json.obj.message.meta.choice, 'cut gate blocked');

      // 5c) Controlled bypass: 跳过视频仅生成封面 -> allowed to reach cover
      const rBypass = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '跳过视频仅生成封面' });
      assert.strictEqual(rBypass.json.type, 'success');
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'cover', 'explicit 跳过视频仅生成封面 must advance to cover');
      assertValidChoice(rBypass.json.obj.message.meta.choice, 'skip_to_cover');
      console.log('PASS [5/9] Stage gates video->cut & cut->cover + controlled bypass');
    }

    /* ------------------------------------------------------------------ */
    /* Test 6: /drama/session/state & /agent/drama/status contracts        */
    /* ------------------------------------------------------------------ */
    {
      const stateRes = await postJson(baseUrl, '/drama/session/state', {});
      assert.strictEqual(stateRes.json.type, 'success');
      const st = stateRes.json.obj;
      assert(st.assetSummary && typeof st.assetSummary === 'object', 'state must contain assetSummary');
      for (const k of ['story', 'script', 'style', 'characters', 'scenes', 'shots', 'video', 'cut', 'cover']) {
        assert(st.assetSummary[k], `assetSummary.${k} must exist`);
        assert.strictEqual(typeof st.assetSummary[k].ready, 'number');
        assert.strictEqual(typeof st.assetSummary[k].total, 'number');
        assert.strictEqual(typeof st.assetSummary[k].failed, 'number');
      }
      assert.strictEqual(st.assetSummary.characters.ready, 2);
      assert.strictEqual(st.assetSummary.characters.total, 2);
      assert.strictEqual(st.assetSummary.shots.ready, 2);
      assert.strictEqual(st.assetSummary.video.ready, 0);
      assert.strictEqual(st.assetSummary.video.failed, 2);
      assert.strictEqual(typeof st.generating, 'boolean');
      assert.strictEqual(typeof st.generatingStep, 'string');
      assert(Array.isArray(st.recentErrors) && st.recentErrors.length >= 1, 'recentErrors must be persisted');
      assert(st.recentErrors[0].stage && st.recentErrors[0].message && st.recentErrors[0].at);

      const statusRes = await postJson(baseUrl, '/agent/drama/status', {});
      assert.strictEqual(statusRes.json.type, 'success');
      const ds = statusRes.json.obj;
      assert.strictEqual(typeof ds.busy, 'boolean');
      assert.strictEqual(typeof ds.generating, 'boolean');
      assert.strictEqual(ds.stage, 'cover');
      assert.strictEqual(typeof ds.generatingStep, 'string');
      assert.strictEqual(ds.assetSummary.characters.ready, 2);
      assert(Array.isArray(ds.recentErrors) && ds.recentErrors.length >= 1);

      // Verify port: 0 bound an ephemeral port (never default 38217)
      assert.notStrictEqual(backend.port, 38217, 'port: 0 must bind an ephemeral port, not 38217');

      // Verify keyframes -> shots canonicalization between backend & offline-drama-ui.js
      const dramaUi = require('./offline-drama-ui.js');
      const kfTestProj = { recentErrors: [] };
      recordDramaError(kfTestProj, 'keyframes', 'shot-1', 'mock kf error');
      assert.strictEqual(kfTestProj.recentErrors[0].stage, 'shots', 'keyframes stage must normalize to shots');
      const uiBadge = dramaUi.buildStepBadge('shots', {
        generating: true,
        generatingStep: 'shots',
        assetSummary: { shots: { ready: 1, total: 2, failed: 0 } },
        recentErrors: [],
      });
      assert.strictEqual(uiBadge.kind, 'generating');
      assert.strictEqual(uiBadge.text, '1/2');
      const legacyErrs = [{ stage: 'keyframes', assetId: 's1', message: 'legacy err', at: '2026-01-01T00:00:00Z' }];
      assert.strictEqual(dramaUi.getStepErrors(legacyErrs, 'shots').length, 1, 'legacy keyframes error must map to shots');
      const legacyUiBadge = dramaUi.buildStepBadge('shots', {
        generating: false,
        generatingStep: '',
        assetSummary: { shots: { ready: 0, total: 2, failed: 0 } },
        recentErrors: legacyErrs,
      });
      assert.strictEqual(legacyUiBadge.kind, 'error');
      console.log('PASS [6/9] /drama/session/state and /agent/drama/status contract verification');
    }

    /* ------------------------------------------------------------------ */
    /* Test 7: Step 4 early character gen, single redraw & runDrama reuse  */
    /* ------------------------------------------------------------------ */
    {
      mockAi.stats.imageCalls.length = 0;
      mockAi.stats.videoCalls.length = 0;
      mockAi.stats.videoFailPrompts.clear();
      mockAi.stats.videoFailAll = false;

      // Fresh session at Step 4 (characters) with no project yet
      const plan4 = {
        title: '星港来信',
        genre: '科幻轻喜剧',
        synopsis: '空间站快递员收到来自三十年前的语音包裹。',
        style: '明亮赛博日系电影感',
        setting: '近地轨道星港大厅',
        episodeScript: '第1场 星港分拣仓\n陆遥拆开一个老式磁带包裹。',
        characters: [
          { name: '陆遥', bio: '乐观的星港快递员', appearance: '橙白宇航夹克，短发护目镜' },
          { name: '苏禾', bio: '空间站信号工程师', appearance: '银灰工装外套，马尾辫' },
        ],
        scenes: [{ name: '星港分拣仓', description: '失重漂浮的快递箱与蓝白冷光', imagePrompt: '科幻星港大厅' }],
        shots: [
          { title: '拆封磁带', script: '陆遥拿起磁带端详', imagePrompt: '快递员拆封磁带', videoPrompt: 'shotA 陆遥拆磁带', durationSec: 5 },
          { title: '全息回放', script: '苏禾启动全息投影', imagePrompt: '全息投影亮起', videoPrompt: 'shotB 全息投影', durationSec: 5 },
        ],
      };
      db.data.dramaSessions['106'] = {
        stage: 'characters',
        plan: plan4,
        sourceText: plan4.synopsis,
        updatedAt: Date.now(),
      };
      db.save();

      // 7a) Generate character portraits at Step 4
      const rGen = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '生成角色定妆照' });
      assert.strictEqual(rGen.json.type, 'success');
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'characters', 'Step 4 gen should stay in characters stage');
      assert.strictEqual(mockAi.stats.imageCalls.length,0,'Legacy generate must not spend');
      const projId = db.data.dramaSessions['106'].projectId;
      const ids=db.data.dramas[projId].characters.map(c=>c.slug);
      async function approved(spec){
        const send=async (action,extra={})=>{
          const {json}=await postJson(baseUrl,'/drama/roles',{action,projectId:projId,...extra});
          assert.equal(json.type,'success',json.msg);return json.obj;
        };
        const {rev}=await send('open');
        const {plan}=await send('preview',{spec,rev});
        await send('confirm',{planId:plan.id});
        for(let n=0;n<150;n++){
          if(!(await send('open')).summary.busy)return;
          await new Promise(r=>setTimeout(r,15));
        }
        throw Error('stub timed out');
      }
      await approved({ids,base:true});
      assert.equal(mockAi.stats.imageCalls.length,2);
      const urlLuBefore = db.data.dramas[projId].assets.character[0].url;
      const urlSuBefore = db.data.dramas[projId].assets.character[1].url;
      assert(urlLuBefore && urlSuBefore, 'Both characters must have local media URLs');

      // 7b) Single character redraw: 重绘角色：陆遥
      const rRedraw = await postJson(baseUrl, '/agent/chat', { agentId: 106, message: '重绘角色：陆遥' });
      assert.strictEqual(rRedraw.json.type, 'success');
      assert.strictEqual(db.data.dramaSessions['106'].stage, 'characters', 'Single redraw must NOT change stage');
      assert.equal(mockAi.stats.imageCalls.length,2);
      await approved({ids:[ids[0]],base:true,mode:'redraw'});
      assert.strictEqual(mockAi.stats.imageCalls.length, 3, 'Single redraw must make exactly 1 image call (total 3)');
      const urlLuAfter = db.data.dramas[projId].assets.character[0].url;
      const urlSuAfter = db.data.dramas[projId].assets.character[1].url;
      assert.notStrictEqual(urlLuAfter, urlLuBefore, '陆遥 portrait URL must update');
      assert.strictEqual(urlSuAfter, urlSuBefore, '苏禾 portrait URL must NOT change');

      // 7c) runDramaGeneration reuses ready character portraits (0 extra character calls!)
      // Fail shotA video on first run to test error persistence + partial retry
      mockAi.stats.videoFailPrompts.add('shotA');
      await runDramaGeneration(backend.ctx, cfg, projId);

      // Image calls should be 3 (before) + 0 (reused chars!) + 2 (keyframes) = 5
      assert.strictEqual(mockAi.stats.imageCalls.length, 5, 'runDramaGeneration MUST reuse ready Step 4 character portraits (0 redundant char calls)');
      assert.strictEqual(mockAi.stats.videoCalls.length, 2, 'runDramaGeneration should attempt 2 video shots');

      const projAfterRun = db.data.dramas[projId];
      const clipA = projAfterRun.assets.clip.find((c) => c.groupKey === 'shot-1');
      const clipB = projAfterRun.assets.clip.find((c) => c.groupKey === 'shot-2');
      assert.strictEqual(clipA.status, 'failed', 'shot-1 clip must be persisted as failed');
      assert(clipA.errorMsg.includes('mock video provider rejected'), 'failed clip errorMsg must be persisted');
      assert.strictEqual(clipB.status, 'ready', 'shot-2 clip must be ready');
      assert(projAfterRun.recentErrors.some((e) => e.stage === 'video' && e.assetId.includes('shot-1')), 'video error must be recorded in recentErrors');

      // 7d) Partial retry (onlyFailedVideo: true) skips ready chars, keyframes, and shot-2!
      mockAi.stats.videoFailPrompts.clear();
      await runDramaGeneration(backend.ctx, cfg, projId, { onlyFailedVideo: true, noReference: true });
      assert.strictEqual(mockAi.stats.imageCalls.length, 5, 'onlyFailedVideo must NOT regenerate any images');
      assert.strictEqual(mockAi.stats.videoCalls.length, 3, 'onlyFailedVideo must ONLY retry the 1 failed shot');
      assert.strictEqual(mockAi.stats.videoCalls[2].image_url, undefined, 'noReference retry must omit image_url');
      assert.strictEqual(projAfterRun.assets.clip.filter((c) => c.status === 'ready').length, 2, 'Both clips should now be ready');

      console.log('PASS [7/9] Step 4 early character gen, single redraw, runDramaGeneration reuse & partial retry');
    }

    /* ------------------------------------------------------------------ */
    /* Test 8: routeDramaIntent LLM integration + fallback on HTTP 500     */
    /* ------------------------------------------------------------------ */
    {
      const sess = db.data.dramaSessions['106'];
      const proj = db.data.dramas[sess.projectId];

      // LLM returns valid JSON
      mockAi.stats.textReturnHttp500 = false;
      mockAi.stats.textReplyOverride = JSON.stringify({
        intent: 'view_assets',
        targetStep: 'shots',
        targetAsset: 'image',
      });
      const r1 = await routeDramaIntent(cfg, sess, proj, '给我看看分镜画面');
      assert.strictEqual(r1.intent, 'view_assets');
      assert.strictEqual(r1.targetStep, 'shots');

      // LLM fails (HTTP 500) -> deterministic fallback handles status inquiry safely
      mockAi.stats.textReturnHttp500 = true;
      const r2 = await routeDramaIntent(cfg, sess, proj, '现在视频卡哪了？');
      assert.strictEqual(r2.intent, 'query_status');
      assert.strictEqual(r2.targetStep, 'video');
      assert.notStrictEqual(r2.intent, 'confirm_advance');

      // LLM returns non-JSON garbage -> deterministic fallback
      mockAi.stats.textReturnHttp500 = false;
      mockAi.stats.textReplyOverride = 'sorry I cannot output json';
      const r3 = await routeDramaIntent(cfg, sess, proj, '角色好了吗');
      assert.strictEqual(r3.intent, 'view_assets');
      assert.strictEqual(r3.targetStep, 'characters');

      console.log('PASS [8/9] routeDramaIntent LLM orchestration, safety guard & deterministic fallback');
    }

    /* ------------------------------------------------------------------ */
    /* Test 9: buildDramaReply multi-message & choice bounds (2..8)        */
    /* ------------------------------------------------------------------ */
    {
      const tenOpts = Array.from({ length: 10 }, (_, i) => ({ id: 'o' + i, label: '选项' + (i + 1) }));
      const msgTrimmed = buildDramaReply({
        text: '测试裁剪',
        choice: { question: '选择一项', options: tenOpts },
        dramaCard: buildDramaCardMeta({ id: 'd1', title: '测试剧', episodeCount: 1 }, 'character', 1),
      });
      assertValidChoice(msgTrimmed.meta.choice, 'trimmed choice');
      assert.strictEqual(msgTrimmed.meta.choice.options.length, 8, 'Options > 8 must be capped to 8');

      const msgOneOpt = buildDramaReply({
        text: '单选项丢弃',
        choice: { question: '无效', options: [{ id: 'only', label: '唯一选项' }] },
      });
      assert.strictEqual(msgOneOpt.meta.choice, undefined, 'Options < 2 must be omitted so frontend Nc() never rejects');

      console.log('PASS [9/9] buildDramaReply choice 2..8 bounds & dramaCard schema');
    }

    console.log('\nALL 9 DRAMA BACKEND TEST SUITES PASSED!');
  } finally {
    if (backend) await backend.close().catch(() => {});
    await mockAi.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err && err.stack ? err.stack : err);
  process.exit(1);
});
