# 对原版 VicVic 2.3.5 的修改说明

原版安装包结构：

```
VicVic.app/Contents/Resources/app/
├── package.json          # main: "2.3.5.asar/main/index.js"
└── 2.3.5.asar/           # 解包后包含 main/、renderer/、package.json
```

本仓库 `app/` 即解包并修改后的 2.3.5.asar 内容；`scripts/build.sh` 会将其重新打包成
`2.3.5.asar`（实际文件名 `2.3.5.asar`）并替换原版 asar。外层 `package.json` 保持原版不变。

## 1. `main/index.js`（Electron 主进程）

- **跳过登录窗口**：`openWindow()` 改为始终 `await openIMWindow()`，不再读取 `config.json` 的
  `isLogin`，也不再打开 `login.electron.html`。
- **退出登录不回到登录页**：`logoutSuccess(win)` 改为销毁当前窗口后重新打开主窗口
  （preload 会重新写入本地会话）。
- **关闭官方热更新**：`init()` 中不再调用 `initTask()`，不再请求 `api.vicvic.im/app/update`；
  `API_BASE_URL` 也改为本地占位地址。
- **启动本地离线后端**：`app.whenReady()` 中在创建窗口之前调用
  `offline/offline-backend.js` 的 `startOfflineBackend({ userDataDir, configPath, emojiDir, logoFile })`，
  监听 `127.0.0.1`（默认 38217，占用时顺延）。
- **新增 IPC**：
  - `ipc-offline-port`（同步）：返回本地后端实际端口，供 preload 注入渲染层
  - `ipc-offline-config-get` / `ipc-offline-config-save` / `ipc-offline-config-open`：设置面板读写配置
  - `ipc-offline-open-settings` / `ipc-offline-settings-close`：打开/关闭设置窗口
- **首次启动自动打开设置窗口**：`offline-config.json` 不存在时自动调用 `openOfflineSettingsWindow()`。
- **菜单项**：`initMenu()` 中在 macOS 应用菜单插入「第三方模型设置…」(`⌘,`)。
- **兼容目录布局**：`require$1("../../package.json")` 增加 `../package.json` 回退，兼容
  `app/main/index.js` 与 `2.3.5.asar/main/index.js` 两种布局。

## 2. `main/preload.js`（预加载脚本）

- 通过 `ipcRenderer.sendSync("ipc-offline-port")` 获取本地端口并
  `contextBridge.exposeInMainWorld("__vicvicApiBase", "http://127.0.0.1:<port>")`。
- 始终写入本地会话到 `localStorage`：
  `userid`、`usertoken`、`refreshtoken`、`userInfo`（`Local User` + 本地头像 URL），
  并清除 `authLogoutReason`。这样渲染层的 `isAuthenticated` 判断始终通过，无需登录。
- 暴露 `openOfflineSettingsIPC`。
- 在主窗口 `DOMContentLoaded` 时：
  - 在顶部 `#title` 拖拽区右侧注入「⚙ 模型设置」按钮；
  - 注入样式隐藏 `me-menu-logout`、`me-menu-delete-account`。

## 3. `renderer/assets/attribution-DRj9XdQa.js`

- `lm = window.__vicvicApiBase || "https://api.vicvic.im"`：所有 API 请求改到本地后端。
- `ma = window.__vicvicApiBase ? window.__vicvicApiBase + "/m" : "https://media.vicvic.im"`：媒体基地址本地化。
- PostHog `lw = window.__vicvicApiBase || "https://us.i.posthog.com"`：统计请求也发往本地，后端返回空/成功。

## 4. `renderer/assets/chat-store-Sndfw-PN.js`

原版 Agent 发送 `/agent/chat` 后，结果通过官方 IM（融云）推送；离线模式没有 IM 连接，
所以修改了 `Aa()` 中 `/agent/chat` Promise 的处理：

```js
(gi(s) ? Ii(...) : Ia(...)).then(x => {
  if (x && x.message) {
    // 本地后端直接把 assistant 消息放在 obj.message 中
    const q = Nn([x.message], r, s)[0];
    if (q) Ds(e, t, q);       // 复用原版消息归一化/入库逻辑，替换 generating 占位
  } else {
    // PPT / 白板 / 动效 走 Ii() 返回 "sent"，清空占位并从 /agent/history 重新加载
    Lr(r);
    e(st => { const mm = { ...(st.messages || {}) }; mm[r] = []; return { messages: mm }; });
    Sa(e, t, r);
  }
})
```

- 图片/视频/短剧 Agent：后端返回 `{ message }`（含 `agentImage`/`agentVideo`/`dramaCard` meta），直接注入。
- PPT/白板/动效 Agent：后端把文本回复写入 `/agent/history`，清空本地占位后重新加载历史。

## 5. 本地资源替换

- `renderer/assets/InputArea-BuA69N1B.js`
  - 表情 CDN 基地址：`qo = window.__vicvicApiBase ? ... + "/emoji/fluent/3d" : "https://cdn.vicvic.im/emoji/fluent/3d"`
  - logo：`Al = window.__vicvicApiBase ? ... + "/logo-512.png" : ...`
- `renderer/assets/checkbox-DKVPa88t.js`：logo 常量同样本地化。
- `renderer/assets/main-BwxsJM9o.js`：内置 VicVic 联系人头像本地化为 `/avatar.svg`。
- `renderer/index.electron.html`、`renderer/login.electron.html`：移除 `<link rel="preconnect" href="https://media.vicvic.im">`。

## 6. `offline/`（新增本地后端与设置界面）

### `offline-backend.js`

纯 Node.js（无第三方依赖）HTTP 服务，实现原版接口：

- 用户 / 会话 / 模型列表 / Agent 列表 / 会员积分 / 仓库列表等返回本地数据
- `/ai/chat`：SSE 流式代理到第三方文本模型（OpenAI 兼容 / Anthropic / Gemini），并持久化历史
- `/agent/chat`：
  - `image`：调用第三方图片模型（文生图 / 参考图 edits / Gemini），保存媒体到本地
  - `video`：调用第三方视频模型（Sora 兼容 / 通用 JSON 轮询），以参考图作为首帧（如支持）
  - `drama`：调用文本模型生成短剧方案 → 创建本地短剧项目 → 返回带 `meta.dramaCard` 的消息
    → 后台用图片模型生成定妆照/关键帧，用视频模型生成竖屏镜头，写入项目素材
  - 其它 Agent（PPT/白板/动效）：使用文本模型生成文本回复
- `/drama/list`、`/drama/get`、`/drama/assets`、`/drama/doc`：本地短剧项目读取
- `/agent/image/sign`、`/agent/video/sign` 与 `/upload/*`：本地文件上传（参考图）
- `/media/*`：本地生成的图片 / 视频 / 关键帧静态服务
- `/emoji/*`、`/logo-512.png`、`/avatar.svg`：离线静态资源
- 数据保存到 `userData/offline-db.json`、`offline-media/`、`offline-uploads/`

配置从 `userData/offline-config.json` 每次请求时读取，因此设置面板保存后立即生效。

### `settings.html` / `settings-preload.js`

可视化配置面板：文本 / 图片 / 视频 / 短剧四个分区，支持 JSON 高级选项，保存写入配置文件。

## 7. 聊天界面增强（`offline/offline-chat-ui.js`）

- 注入全局样式：侧栏拖拽分隔条（`cursor-col-resize`）保留 4px 视觉条，`::before` 扩展约 20px 命中区并高亮；滚动条命中区加宽到 10px。
- 聊天右侧新增消息锚点轨道 `#vv-msg-anchors`：每条消息一个圆点（紫点=用户消息，灰点=AI 回复），点击平滑跳转到对应消息，悬停显示消息摘要；随消息数量和高度变化自动重建。
- 「回到最新消息」按钮放大到 44px。

## 8. 打包

`scripts/build.sh`：

1. 下载官方 DMG（或使用 `BASE_DMG`）作为 Electron 外壳
2. `npx @electron/asar pack app .build/2.3.5.asar`
3. 替换 `VicVic.app/Contents/Resources/app/2.3.5.asar`
4. `codesign --force --deep --sign -`
5. 生成 DMG
