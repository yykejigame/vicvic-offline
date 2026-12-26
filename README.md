# VicVic Offline（开源离线版 · 免登录 · 第三方模型 API）

基于 **VicVic 2.3.5** 桌面版改造的开源离线版本：去掉官方账号登录与官方服务端依赖，直接对接你自己的
**文本模型 / 图片模型 / 视频模型 API**，并完整保留 **短剧（Drama）生成工作流**。

> 原版 VicVic 是闭源的短剧生成桌面软件。本仓库提供：
> - 已修改好的完整 `app/` 目录（可直接打包运行）
> - 可读的本地离线后端 `app/offline/offline-backend.js`（MIT）
> - 可视化「第三方模型设置」面板 `app/offline/settings.html`（MIT）
> - 一键构建脚本 `scripts/build.sh`（自动下载官方 2.3.5 安装包作为 Electron 外壳，替换其中的 `2.3.5.asar`）

## 功能特性

- **免登录**：启动直接进入主界面，使用本地用户 `Local User`；不显示官方登录窗口，不请求 `api.vicvic.im`。
- **不消耗官方积分**：积分页本地固定显示 `999,999`，所有生成请求都走你配置的第三方 API。
- **文本 / 图片 / 视频全部可换第三方**：
  - 文本：OpenAI 兼容 `/chat/completions` 流式、Anthropic Claude 原生、Google Gemini 原生
  - 图片：OpenAI 兼容 Images API（文生图 + 参考图 `/images/edits`）、Google Gemini 原生图片生成
  - 视频：OpenAI Sora 兼容 `/videos`、通用 JSON 提交+轮询模板（适配大多数第三方视频 API）
- **短剧生成工作流**：
  - 给「短剧」Agent 发一段梗概，本地后端自动完成：
    1. 文本模型生成：标题 / 题材 / 简介 / 美术风格 / 场景设定 / 角色 / 分镜脚本
    2. 图片模型生成：角色定妆照、分镜关键帧
    3. 视频模型生成：9:16 竖屏短剧镜头（支持以关键帧作为参考图）
    4. 保存为本地短剧项目：聊天里出现可点击的短剧卡片，`资源库 → 短剧` 可查看项目
  - 项目页支持：剧情、剧本、角色、图片、视频、成片、设定 全部标签页，素材可直接预览/播放。
  - 媒体在后台生成，不阻塞聊天；生成完成后刷新项目或重新打开即可看到。
- **本地 IM / 社交功能可用**：内置离线 IM 适配器替代 TRTC 网络连接；支持添加好友、创建群聊、AI 群聊（群内 AI 用配置的文本模型回复）、添加 AI Bot 并对话，消息与群组保存在本地。
- **完全本地持久化**：会话、历史、群组、好友、Bot、短剧项目、图片、视频、上传文件都保存在 `userData` 目录。
- **设置界面**：首次启动自动弹出；之后可点击窗口右上角「⚙ 模型设置」或菜单栏 `VicVic → 第三方模型设置…`（⌘,）。
- **其它 Agent**：PPT / 白板 / 动效 Agent 使用文本模型回复；图片 / 视频 Agent 使用对应第三方模型。
- **聊天界面增强**：侧栏拖拽分隔条命中区扩大到约 20px（4px 视觉条 + 悬停高亮）；滚动条加宽到 10px 更好抓取；聊天右侧新增**消息锚点轨道**（紫点=我发送的消息，灰点=AI 回复），点击跳转对应消息，悬停显示内容预览。
- **图片对话批量生成**：消息里写「生成 10 张……」「来十张……」会自动生成对应数量的图片（支持阿拉伯数字/中文数字，上限 20 张，3 路并发），每张作为独立图片消息返回并渲染在对话中；未写数量时仍生成 1 张。

## 快速开始

### 方式一：直接使用构建好的 DMG

下载 `dist/VicVic-2.3.5-arm64-offline.dmg`，拖入「应用程序」。

首次启动会自动弹出「VicVic 第三方模型设置」：

1. **文本模型**：选接口类型，填 Base URL / API Key / 模型名
2. **图片模型**：选接口类型，填 Base URL / API Key / 模型名
3. **视频模型**：选接口类型，填 Base URL / API Key / 模型名（通用接口可在高级选项里改提交/轮询模板）
4. **短剧生成**：设置分镜数量（默认 2）、画面比例（默认 9:16）、分辨率（默认 720p）
5. 保存 → 立即生效，无需重启

<details>
<summary>Gatekeeper 提示「已损坏 / 无法验证开发者」？</summary>

项目修改后使用了本地 ad-hoc 签名。若被系统拦截：

```bash
xattr -cr /Applications/VicVic.app
sudo codesign --force --deep --sign - /Applications/VicVic.app
```
</details>

### 方式二：从源码构建

要求：macOS、Node.js（`npx @electron/asar`）、Xcode Command Line Tools（`codesign`、`hdiutil`）。

```bash
git clone https://github.com/yykejigame/vicvic-offline.git && cd vicvic-offline
npm run build                # 默认 arm64
# 或
ARCH=x64 npm run build
# 使用本地官方 DMG（离线构建）
BASE_DMG=/path/to/VicVic-2.3.5-arm64.dmg npm run build
```

构建流程：`scripts/build.sh` 会下载官方 `VicVic-2.3.5-arm64.dmg` 作为外壳，把 `app/` 打包成
`2.3.5.asar` 替换原版 asar，ad-hoc 签名并输出 `dist/VicVic-2.3.5-arm64-offline.dmg`。

## 第三方 API 配置说明

配置文件路径：

```
~/Library/Application Support/VicVic/offline-config.json
```

完整示例见 [`config.example.json`](config.example.json)。首次启动会自动生成默认配置。

### 文本模型 `text`

| 字段 | 说明 |
| --- | --- |
| `provider` | `openai`（OpenAI 兼容）、`anthropic`、`gemini` |
| `baseUrl` | OpenAI 兼容如 `https://api.openai.com/v1`、`https://api.deepseek.com/v1`；Anthropic 填 `https://api.anthropic.com` |
| `apiKey` | API Key |
| `model` | 模型名称，如 `gpt-4o-mini`、`claude-sonnet-4-5`、`gemini-2.5-pro` |
| `maxTokens` | 可选，最大输出 tokens |
| `headers` / `extraBody` | 可选，自定义请求头 / 额外请求体 JSON |
| `thinkingExtraBody` | 可选，开启「深度思考」时合并到请求体的 JSON，如 `{"reasoning_effort":"high"}` |
| `models` | 可选数组：为内置 3 个入口分别配置不同后端（每项含 `id/slug/name/provider/baseUrl/apiKey/model` 等） |

> OpenAI 兼容模式对任何兼容 `/chat/completions` 的服务都可用（OpenAI、DeepSeek、OpenRouter、硅基流动、OneAPI、Ollama 等）。

### 图片模型 `image`

| 字段 | 说明 |
| --- | --- |
| `provider` | `openai`（OpenAI 兼容 Images API）、`gemini`（Gemini 原生图片生成） |
| `baseUrl` | OpenAI 兼容如 `https://api.openai.com/v1`；Gemini 可填 `https://generativelanguage.googleapis.com` |
| `model` | 如 `gpt-image-1`、`gemini-2.5-flash-image` |
| `size` | 默认 `1024x1024` |
| `generationPath` / `editPath` | 默认 `/images/generations`、`/images/edits` |
| `headers` / `extraBody` | 可选 |

带参考图时走 `/images/edits`（multipart，字段 `model` `prompt` `size` `n` `image`）；
Gemini 模式走 `generateContent`（支持参考图 inline_data）。

### 视频模型 `video`

支持两种模式：

1. `provider: "openai"`（Sora 兼容）：`POST {baseUrl}/videos`（multipart：`model` `prompt` `seconds` `size`，参考图 `input_reference`），轮询 `GET {baseUrl}/videos/{id}`，完成后 `GET {baseUrl}/videos/{id}/content`。
2. `provider: "generic"`（通用 JSON + 轮询）：通过配置适配任意第三方异步视频接口：

```json
{
  "provider": "generic",
  "baseUrl": "https://api.example.com",
  "apiKey": "sk-xxx",
  "model": "kling-v2",
  "submitPath": "/v1/videos/generations",
  "pollPath": "/v1/videos/generations/{id}",
  "submitBody": {
    "model": "{model}",
    "prompt": "{prompt}",
    "duration": "{duration}",
    "ratio": "{ratio}",
    "resolution": "{resolution}",
    "image_url": "{imageDataUrl}"
  },
  "idFields": ["id", "task_id", "data.task_id"],
  "statusField": "status",
  "successValues": ["succeeded", "completed", "done"],
  "failedValues": ["failed", "error"],
  "urlFields": ["url", "video_url", "data.video_url", "data.0.url"],
  "pollIntervalMs": 3000,
  "maxWaitMs": 600000
}
```

模板占位符：`{model}` `{prompt}` `{duration}` `{ratio}` `{resolution}` `{resolutionUpper}` `{imageUrl}` `{imageBase64}`
`{imageMime}` `{imageDataUrl}` `{apiKey}`。其中 `{imageUrl}` 优先使用图片模型返回的公网 URL（否则回退本地 URL），
`{imageDataUrl}` 是 `data:image/...;base64,...` 内嵌数据；字段路径支持 `a.b.0.c` 形式；`pollPath` 中的 `{id}` 会被任务 ID 替换。
模板中缺失的可选占位符（例如无参考图时的 `{imageUrl}` / `{imageDataUrl}`）会自动从请求体中省略。

### 短剧 `drama`

```json
{
  "mode": "auto",
  "shots": 2,
  "ratio": "9:16",
  "resolution": "720p"
}
```

`mode`：
- `auto`（默认）：发送梗概后直接创建项目并自动生成图片、视频。
- `confirm`：**对话分步确认模式（对齐网页版 9 步）**。发送小说/梗概后，聊天顶部显示 9 步进度条，每步可回复「确认」继续或直接回复修改意见：
  1. 故事：标题 / 题材 / 简介 / 场景设定
  2. 剧本：本集完整剧本（对白、动作、情节转折）
  3. 画风：整体视觉风格与质感
  4. 角色：角色姓名 / 小传 / 外貌与服装
  5. 场景：主要场景设定与画面提示词
  6. 分镜：镜头脚本、景别运镜、关键帧提示词、视频动态、时长
  7. 视频：确认后生成角色定妆照、关键帧与视频镜头；生成期间回复「继续」查看进度
  8. 成片：确认生成成片剪辑
  9. 封面：确认后生成短剧封面并完成项目，聊天中出现项目卡片
  发送「重新开始」可随时从第 1 步重来。

聊天输入框上方还有三个可点击的模型选择器（对齐网页版）：
- **编排模型**：选择用于剧本/分镜编排的文本模型
- **图片模型**：选择角色定妆/关键帧/封面使用的图片模型
- **视频模型**：选择镜头生成使用的视频模型

所选模型会保存到 `offline-db.json` 的 `dramaPrefs`，并在短剧生成时实际生效。可在 `text.models` / `image.models` / `video.models` 数组里配置多个可选模型（完整示例见 `configs/370ai.example.json`）。

## 本地数据

```
~/Library/Application Support/VicVic/
├── offline-config.json     # 第三方 API 配置（可在设置界面或直接编辑）
├── offline-db.json         # 会话 / 历史 / 短剧项目 / 上传索引
├── offline-media/          # 生成的图片、视频、关键帧
└── offline-uploads/        # 参考图等上传文件
```

本地后端监听 `http://127.0.0.1:38217`（被占用时自动顺延到下一个可用端口，preload 会把实际端口注入渲染层）。
它实现了原版 `api.vicvic.im` 用到的接口，并把 `/ai/chat`、`/agent/chat`、`/drama/*` 等请求代理到配置的第三方模型。

## 内网生图 / 视频接口（已接入）

内网媒体服务可直接作为图片/视频模型选项接入，配置示例见 [`configs/zcode-internal.example.json`](configs/zcode-internal.example.json)：

- 生图：`POST http://100.101.137.13:18092/v1/images/generations`
  - 请求模板：`{"prompt":"{prompt}","size":"{size}","response_format":"png"}`
  - 返回二进制图片（也兼容 JSON `url` / `b64_json`）
- 视频：`POST http://100.101.137.13:18090/v1/generate`
  - 请求模板：`{"prompt":"{prompt}","duration":"{duration}","aspect_ratio":"{ratio}"}`
  - 返回二进制 mp4（也兼容 JSON `url` / `video_base64`）

在短剧对话底部的「🖼 图片模型 / 🎬 视频模型」下拉中可直接选择「内网生图 · 18092」「内网视频 · 18090」使用；选择结果同样会作用于图片 / 视频 Agent。

## ZCode 模型接入（外部 API + 内网，已接入）

本机 ZCode 配置（`~/.zcode/v2/provider_config.json` 与 `config.json`）里的全部可用文本模型已同步到
`offline-config.json` 的 `text.models`，在短剧对话底部「🧠 编排模型」下拉里可直接切换，共 25 个模型：

| 来源 | 模型 | 协议 | 当前状态（2026-12-26 实测） |
| --- | --- | --- | --- |
| BazaarLink | `deepseek-v4.1-flash-1214-abliterated` | OpenAI 兼容 | ✅ 可用（ZCode 当前模型） |
| OpenUncensored | `deepseek-v4.1-flash-1017-uncensored` / `-thinking` / `-heretic` | OpenAI 兼容 | ⚠️ 402 额度用尽，充值后可用 |
| SilkCompute | `kimi-k3.1-pro-uncensored`、`glm-5.3-uncensored`、`hy4-uncensored`、`ergo-1.0-cyber`、`deepseek-v4.1-flash-1017-uncensored`、`kimi-k3.1-pro`、`glm-5.3-flash-uncensored`、`deepseek-v4.1-flash-1017`、`qwen4-35b-a3b-uncensored` | OpenAI 兼容 | ⚠️ 402 套餐用尽（至 2027-01-02），续费后可用 |
| Z.ai Coding Plan | `GLM-5.3`、`GLM-5.3-Flash` | Anthropic Messages | ⚠️ 429 周/月限额，2026-12-27 17:39 重置 |
| K3 | `得到的` | Anthropic Messages | ⚠️ 401：ZCode 里该 key 为 `sk-or-v1-` 前缀，与 Moonshot 不匹配，换 key 后可用 |
| 内网 GB10 / M4 / 本地 | `GB10 V4.1`、`GB10 V4.1 后台`、`GB10 千问4`、`M4 -128千问4`、`GB10 Glimmer`、`本地MINI` | OpenAI 兼容 | 千问4 / M4 可连；其余机器当前未开机/端口未开 |
| 370.ai | `deepseek-v4.1-flash-1214`、`claude-sonnet-5-6`、`gpt-6.2-sol` | OpenAI 兼容 | ✅ 可用 |

完整脱敏配置见 [`configs/zcode-internal.example.json`](configs/zcode-internal.example.json)（25 个文本模型 + 内网图片/视频模型，所有 `apiKey` 已替换为 `YOUR_API_KEY`）。
修改 `offline-config.json` 后无需重启：后端每次请求都会重新读取配置，短剧页面轮询会自动刷新模型下拉。

后续 ZCode 里增删 provider / 换 key 后，可运行同步脚本自动更新（保留 370.ai 与内网模型，只重建 `zc-*` 条目）：

```bash
node scripts/sync-zcode.js
# 或指定配置文件路径
node scripts/sync-zcode.js "/path/to/offline-config.json"
```

> 说明：ZCode 的 `builtin:zai`（OAuth 模式）没有独立 API Key，已用同端点同模型的 `Z.ai Coding Plan` 覆盖；`builtin:bigmodel*` 为禁用状态，未接入。

## 短剧生成流程

1. 主页点击「短剧」卡片（或 AI → VicVic Drama）进入短剧 Agent。
2. 输入一段梗概，例如：「一个外卖小哥意外获得时间暂停能力，决定改变命运」。
3. 本地后端用文本模型生成完整方案并创建短剧项目，聊天中出现「打开项目」卡片。
4. 后台依次调用图片模型生成角色定妆照/分镜关键帧，再调用视频模型生成竖屏镜头，写入项目。
5. 点击卡片，或 `资源库 → 短剧` 打开项目，即可查看：
   - **剧情 / 剧本**：故事大纲与分镜剧本（Markdown）
   - **角色**：角色定妆照、姓名、小传
   - **图片**：分镜关键帧
   - **视频 / 成片**：可播放的短剧镜头
   - **设定**：美术风格与场景设定

## 项目结构

```
vicvic-offline/
├── app/                         # 已打补丁的完整应用源码（可直接用 @electron/asar 打包）
│   ├── main/index.js            # Electron 主进程（启动本地后端、免登录、设置窗口、菜单项）
│   ├── main/preload.js          # 注入本地会话、API base、设置按钮
│   ├── renderer/                # 前端资源（含已 patch 的 JS bundle）
│   ├── offline/
│   │   ├── offline-backend.js   # 本地后端：模拟官方 API + 第三方模型代理 + 短剧编排
│   │   ├── settings.html        # 第三方模型设置面板
│   │   ├── settings-preload.js
│   │   ├── emoji/               # 离线表情资源
│   │   └── logo-512.png
│   └── package.json
├── scripts/build.sh             # 一键构建 DMG
├── scripts/sync-zcode.js        # 同步 ZCode 已配置的外部/内网文本模型
├── configs/                     # 370.ai / ZCode 模型脱敏配置示例
├── config.example.json          # 配置示例
├── docs/MODIFICATIONS.md        # 对原版应用的全部修改点说明
├── LICENSE
└── README.md
```

## 修改点概览

详见 [`docs/MODIFICATIONS.md`](docs/MODIFICATIONS.md)。核心改动：

- 主进程：直接打开主窗口；退出登录后重开主窗口而非登录窗口；启动 `offline-backend.js`；新增设置 IPC 与菜单项；关闭官方更新检查。
- preload：写入本地 `userid/usertoken/refreshtoken/userInfo`；注入 `__vicvicApiBase`；右上角注入「⚙ 模型设置」按钮；隐藏退出登录/删除账号。
- 渲染层：API / media 基地址改为本地；表情/logo/头像改为本地资源；Agent 回复支持直接注入结果 / 刷新历史。
- 本地后端：实现官方接口的本地版本，对接第三方模型；短剧项目工作流。

## 370.ai 配置示例（已实测）

[370.ai](https://370.ai)（API Base：`https://api.router.ai/v1`）是 OpenAI 兼容聚合网关，可直接作为本项目的第三方模型来源。
完整配置见 [`configs/370ai.example.json`](configs/370ai.example.json)，本机实测可用模型：

- 文本：`deepseek-v4.1-flash-1214`（便宜、中文好、输出 JSON 稳定）
- 图片：`dola-seedream-5.0-flash`（约 $0.0117/张，`editMode: "json"` 以 `data:` URL 支持参考图）
- 视频：`wan3.0-video`（约 $0.0175/秒，通用提交+轮询模板；`output.video_url` 取结果）

```json
{
  "text": {
    "provider": "openai",
    "baseUrl": "https://api.router.ai/v1",
    "apiKey": "sk-xxx",
    "model": "deepseek-v4.1-flash-1214"
  },
  "image": {
    "provider": "openai",
    "baseUrl": "https://api.router.ai/v1",
    "apiKey": "sk-xxx",
    "model": "dola-seedream-5.0-flash",
    "size": "1024x1024",
    "editMode": "json",
    "extraBody": { "response_format": "url", "watermark": false }
  },
  "video": {
    "provider": "generic",
    "baseUrl": "https://api.router.ai",
    "apiKey": "sk-xxx",
    "model": "wan3.0-video",
    "submitPath": "/v1/videos/generations",
    "pollPath": "/v1/videos/generations/{id}",
    "submitBody": {
      "model": "{model}",
      "input": {
        "prompt": "{prompt}",
        "media": [{ "type": "first_frame", "url": "{imageUrl}" }]
      },
      "parameters": {
        "resolution": "{resolutionUpper}",
        "duration": "{duration}",
        "ratio": "{ratio}",
        "prompt_extend": true,
        "watermark": false
      }
    },
    "idFields": ["id"],
    "statusField": "status",
    "successValues": ["succeeded"],
    "failedValues": ["failed", "timeout", "canceled"],
    "urlFields": ["output.video_url", "content.video_url", "data.video_url", "url", "data.url"],
    "pollIntervalMs": 3000,
    "maxWaitMs": 600000
  },
  "drama": { "shots": 2, "ratio": "9:16", "resolution": "720p" }
}
```

## License / 声明

- 本仓库新增的离线后端、设置面板、构建脚本及补丁代码：**MIT License**（见 `LICENSE`）。
- VicVic 原版应用、前端资源与商标版权归 **VICVIC LLC** 所有；`app/` 中的原始前端文件来自 VicVic 2.3.5 安装包，仅作修改与学习/个人使用之用。
- 构建脚本默认从官方 CDN 下载原版 DMG 作为 Electron 外壳，不随仓库分发 Electron 运行时。
