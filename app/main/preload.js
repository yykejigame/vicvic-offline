'use strict';

var electron = require('electron');

// electron

/**
 * appGetVersionIPC
 * @returns version
 */
const appGetVersionIPC = async () => {
  return await electron.ipcRenderer.invoke("ipc-app-get-version");
};

/**
 * appGetFormIPC
 * @returns version
 */
const appGetFormIPC = async () => {
  return await electron.ipcRenderer.invoke("ipc-app-get-from");
};

/**
 * appGetPlatformIPC
 * @returns version
 */
const appGetPlatformIPC = async () => {
  return await electron.ipcRenderer.invoke("ipc-app-get-platform");
};

/**
 * openExternalIPC：交给系统浏览器打开 http(s) 链接；返回是否成功。
 * @param {string} url
 */
const openExternalIPC = async (url) => {
  return await electron.ipcRenderer.invoke("ipc-app-open-external", url);
};

/**
 * onMembershipDeepLink：订阅支付回跳深链；返回取消订阅函数。
 * @param {(payload: { id: number; state: string; sessionId?: string }) => void} cb
 */
const onMembershipDeepLink = (cb) => {
  const handler = (_event, payload) => cb(payload);
  electron.ipcRenderer.on("ipc-membership-deeplink", handler);
  return () => electron.ipcRenderer.removeListener("ipc-membership-deeplink", handler);
};

/**
 * consumePendingMembershipDeepLink：渲染层挂载后主动拉取一次待处理深链（原子取走）。
 */
const consumePendingMembershipDeepLink = async () => {
  return await electron.ipcRenderer.invoke("ipc-membership-deeplink-pending");
};

/**
 * ackMembershipDeepLink：处理完成后通知主进程清理去重键。
 * @param {number} id
 */
const ackMembershipDeepLink = (id) => {
  electron.ipcRenderer.send("ipc-membership-deeplink-ack", id);
};

/**
 * onCreditsDeepLink：订阅积分 Stripe 回跳深链（vicvic-desktop://credits/*）；返回取消订阅函数。
 * @param {(payload: { id: number; state: string; sessionId?: string }) => void} cb
 */
const onCreditsDeepLink = (cb) => {
  const handler = (_event, payload) => cb(payload);
  electron.ipcRenderer.on("ipc-credits-deeplink", handler);
  return () => electron.ipcRenderer.removeListener("ipc-credits-deeplink", handler);
};

/**
 * consumePendingCreditsDeepLink：渲染层挂载后主动拉取一次待处理的积分回跳深链（原子取走）。
 */
const consumePendingCreditsDeepLink = async () => {
  return await electron.ipcRenderer.invoke("ipc-credits-deeplink-pending");
};

/**
 * ackCreditsDeepLink：积分回跳处理完成后通知主进程清理去重键。
 * @param {number} id
 */
const ackCreditsDeepLink = (id) => {
  electron.ipcRenderer.send("ipc-credits-deeplink-ack", id);
};

/**
 * onBotUnlockDeepLink：订阅 Bot 解锁 Stripe 回跳深链（vicvic-desktop://bot-unlock/*）；返回取消订阅函数。
 * @param {(payload: { id: number; state: string; sessionId?: string }) => void} cb
 */
const onBotUnlockDeepLink = (cb) => {
  const handler = (_event, payload) => cb(payload);
  electron.ipcRenderer.on("ipc-bot-unlock-deeplink", handler);
  return () => electron.ipcRenderer.removeListener("ipc-bot-unlock-deeplink", handler);
};

/**
 * consumePendingBotUnlockDeepLink：渲染层挂载后主动拉取一次待处理的 Bot 解锁回跳深链（原子取走）。
 */
const consumePendingBotUnlockDeepLink = async () => {
  return await electron.ipcRenderer.invoke("ipc-bot-unlock-deeplink-pending");
};

/**
 * ackBotUnlockDeepLink：Bot 解锁回跳处理完成后通知主进程清理去重键。
 * @param {number} id
 */
const ackBotUnlockDeepLink = (id) => {
  electron.ipcRenderer.send("ipc-bot-unlock-deeplink-ack", id);
};

/**
 * setUnloadPromptIPC：下发关窗确认框文案（白板未保存修改时主进程弹原生确认框，见 main/app/unload-prompt.js）。
 * @param {{ title: string; message: string; leave: string; stay: string }} text
 */
const setUnloadPromptIPC = (text) => {
  electron.ipcRenderer.send("ipc-unload-prompt-set", text);
};

const onLinearCallback = (cb) => {
  const handler = (_event, query) => cb(query);
  electron.ipcRenderer.on("linear-callback", handler);
  return () => electron.ipcRenderer.removeListener("linear-callback", handler);
};

// electron

/**
 * dialogOpenFileIPC
 * @param {*} options
 */
const dialogOpenFileIPC = async (options) => {
  return await electron.ipcRenderer.invoke("ipc-dialog-open-file", options);
};

// electron

/**
 * logIPC
 * @param {*} msg
 * @param {*} type debug,info,warn,error
 */
const logIPC = (msg, type) => {
  electron.ipcRenderer.send("ipc-log", { msg, type });
};

// electron

/**
 * loginSuccessIPC
 * @returns
 */
const loginSuccessIPC = async () => {
  return await electron.ipcRenderer.invoke("ipc-login-success");
};

/**
 * logoutSuccessIPC
 * @returns
 */
const logoutSuccessIPC = async () => {
  return await electron.ipcRenderer.invoke("ipc-logout-success");
};

// electron

/**
 * oauthStartIPC —— 发起 Google 授权。
 * @param {string} provider
 * @param {{ doneText?: string }} [options] doneText：已本地化的浏览器回环页中性文案
 */
const oauthStartIPC = async (provider, options) => {
  return await electron.ipcRenderer.invoke("ipc-oauth-start", { provider, doneText: options?.doneText });
};

/**
 * onOAuthCallback —— 订阅主进程本地回环送回的 token，或授权失败 / 取消的错误码。
 * @param {(data: { userid: string, usertoken: string, refreshtoken: string } | { oauthError: string }) => void} cb
 */
const onOAuthCallback = (cb) => {
  electron.ipcRenderer.on("oauth-callback", (_event, data) => cb(data));
};

// electron

/**
 * showNotificationIPC —— 请求主进程展示一条原生通知。
 * @param {{ title: string, body?: string, conversationId?: string }} payload
 */
const showNotificationIPC = async (payload) => {
  return await electron.ipcRenderer.invoke("ipc-notify-show", payload);
};

/**
 * setBadgeCountIPC —— 设置 Dock 角标未读数（0 清除）。
 * @param {number} count
 */
const setBadgeCountIPC = async (count) => {
  return await electron.ipcRenderer.invoke("ipc-badge-set", count);
};

/**
 * onNotificationClick —— 订阅主进程「原生通知被点击」事件，回传会话 id。
 * @param {(conversationId: string) => void} cb
 */
const onNotificationClick = (cb) => {
  electron.ipcRenderer.on("notify-clicked", (_event, conversationId) => cb(conversationId));
};

/**
 * getPendingNotificationNav —— 拉取主进程暂存的「待跳转会话」（渲染进程就绪时调用一次）。
 * @returns {Promise<string|null>}
 */
const getPendingNotificationNav = async () => {
  return await electron.ipcRenderer.invoke("ipc-notify-pending");
};

// electron


// ===================== VicVic offline patch (start) =====================
const __offlinePort = (() => {
  try { return electron.ipcRenderer.sendSync("ipc-offline-port") || 38217; } catch (e) { return 38217; }
})();
const __offlineBase = `http://127.0.0.1:${__offlinePort}`;
electron.contextBridge.exposeInMainWorld("__vicvicApiBase", __offlineBase);

// Always seed a local offline session so no VicVic account/login is required.
try {
  localStorage.setItem("userid", "local-user-0001");
  localStorage.setItem("usertoken", "local-offline-token");
  localStorage.setItem("refreshtoken", "local-offline-refresh");
  localStorage.setItem("userInfo", JSON.stringify({
    user_item_id: "local-user-0001",
    user_info_id: "local-user-0001",
    user_info_name: "Local User",
    user_info_email: "local@local.test",
    user_info_username: "local",
    user_info_avatar: __offlineBase + "/avatar.svg",
    user_info_welcome_message: "Hello from local",
  }));
  localStorage.removeItem("authLogoutReason");
} catch (e) {}

const openOfflineSettingsIPC = () => {
  electron.ipcRenderer.send("ipc-offline-open-settings");
};

window.addEventListener("DOMContentLoaded", () => {
  try {
    if (!location.pathname.endsWith("index.electron.html")) return;
    const title = document.getElementById("title");
    if (!title) return;
    title.style.display = "flex";
    title.style.alignItems = "center";
    title.style.justifyContent = "flex-end";
    title.style.paddingRight = "12px";
    title.style.boxSizing = "border-box";
    const btn = document.createElement("button");
    btn.id = "vicvic-offline-settings-btn";
    btn.textContent = "⚙ 模型设置";
    btn.title = "配置第三方文本 / 图片 / 视频模型";
    btn.style.cssText = "-webkit-app-region:no-drag;border:1px solid rgba(124,58,237,.35);background:rgba(124,58,237,.08);color:#7c3aed;font-size:11px;font-weight:600;border-radius:6px;padding:1px 8px;cursor:pointer;line-height:18px;";
    btn.addEventListener("click", () => electron.ipcRenderer.send("ipc-offline-open-settings"));
    title.appendChild(btn);
    const style = document.createElement("style");
    style.id = "vicvic-offline-style";
    style.textContent = '[data-testid="me-menu-logout"], [data-testid="me-menu-delete-account"] { display: none !important; }';
    document.head.appendChild(style);
  } catch (e) {}
});
// ===================== VicVic offline patch (end) =======================

// preload
electron.contextBridge.exposeInMainWorld("electron", {
  appGetVersionIPC,
  openOfflineSettingsIPC,
  appGetFormIPC,
  appGetPlatformIPC,
  dialogOpenFileIPC,
  logIPC,
  loginSuccessIPC,
  logoutSuccessIPC,
  oauthStartIPC,
  onOAuthCallback,
  showNotificationIPC,
  setBadgeCountIPC,
  onNotificationClick,
  getPendingNotificationNav,
  openExternalIPC,
  onLinearCallback,
  setUnloadPromptIPC,
  onMembershipDeepLink,
  consumePendingMembershipDeepLink,
  ackMembershipDeepLink,
  onCreditsDeepLink,
  consumePendingCreditsDeepLink,
  ackCreditsDeepLink,
  onBotUnlockDeepLink,
  consumePendingBotUnlockDeepLink,
  ackBotUnlockDeepLink,
});
