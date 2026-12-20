// 后台 Service Worker：扩展图标点击入口（+ 页面小工具的自动挂载）。
// - 默认：通知当前页面的内容脚本，在页面右侧滑出/收起「页面内嵌抽屉」（iframe 复用 sidepanel.html?embed=1，不弹窗、不抢前台）；
// - 兜底：内容脚本不可用的页面（chrome://、扩展商店、刚装扩展还没刷新的老页面等）→ 支持 sidePanel 的浏览器走原生侧边栏，
//   360 极速浏览器 X 等 sidePanel 调不通的 Chromium 退回“独立小窗”面板。

import { pageScriptMain } from '../engine/pageRuntime';
import { matchesPageScript } from '../shared/pageScripts';

const sp: any = (chrome as any).sidePanel;
const PANEL_KEY = 'piPanelWin';
const DIAG_KEY = 'piDrawerDiag';

async function clearDiag(): Promise<void> {
  try { await chrome.storage.local.remove(DIAG_KEY); } catch { /* ignore */ }
  try { await chrome.action.setBadgeText({ text: '' }); } catch { /* ignore */ }
}

async function recordDiag(diag: any): Promise<void> {
  try { await chrome.storage.local.set({ [DIAG_KEY]: diag }); } catch { /* ignore */ }
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#d92d20' });
    await chrome.action.setBadgeText({ text: '!' });
  } catch { /* ignore */ }
}

/** 给页面内容脚本发 piToggleDrawer；返回成功与否和失败原因 */
async function tryToggleDrawer(tabId: number): Promise<{ ok: boolean; res?: any; error?: string }> {
  try {
    const r: any = await chrome.tabs.sendMessage(tabId, { cmd: 'piToggleDrawer', tabId });
    if (r && r.ok) return { ok: true, res: r };
    return { ok: false, error: r && r.error ? String(r.error) : '内容脚本没有返回有效结果' };
  } catch (e: any) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

let sidePanelOk: boolean | null = null;
let probe: Promise<boolean> | null = null;

function probeSidePanel(): Promise<boolean> {
  if (probe) return probe;
  probe = (async () => {
    try {
      if (!sp || typeof sp.open !== 'function' || typeof sp.setPanelBehavior !== 'function') {
        sidePanelOk = false;
        return false;
      }
      await sp.setPanelBehavior({ openPanelOnActionClick: true });
      // 360X：sidePanel 对象存在，但接口一律抛 "API Unavailable"，以此判定不可用
      await sp.getPanelBehavior();
      sidePanelOk = true;
    } catch {
      sidePanelOk = false;
    }
    return sidePanelOk;
  })();
  return probe;
}
void probeSidePanel();

chrome.runtime.onInstalled.addListener(() => { probe = null; sidePanelOk = null; void probeSidePanel(); });
chrome.runtime.onStartup.addListener(() => { probe = null; sidePanelOk = null; void probeSidePanel(); });

function panelUrl(tabId: number): string {
  return `${chrome.runtime.getURL('sidepanel.html')}?tabId=${tabId}&detached=1`;
}

/** 独立小窗模式：已有面板窗口就复用它并切换目标标签页，否则在浏览器窗口右侧偏上新建一个窄高弹窗 */
async function openDetachedPanel(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id == null) return;
  const url = panelUrl(tab.id);
  try {
    const st: any = await chrome.storage.session.get(PANEL_KEY);
    const pi = st && st[PANEL_KEY];
    if (pi && pi.windowId != null && pi.tabId != null) {
      try {
        await chrome.tabs.update(pi.tabId, { url });
        await chrome.windows.update(pi.windowId, { focused: true });
        return;
      } catch { /* 面板窗口已被关掉，走新建 */ }
    }
  } catch { /* ignore */ }

  const width = 470;
  let height = 900;
  let left: number | undefined;
  let top: number | undefined;
  try {
    const win = await chrome.windows.get(tab.windowId);
    const ww = win.width || 1280, wh = win.height || 900, wl = win.left || 0, wt = win.top || 0;
    height = Math.min(1000, Math.max(560, wh - 90));
    left = Math.max(0, wl + ww - width - 16);
    top = Math.max(0, wt + 40);
  } catch { /* 取不到主窗口位置时用默认位置 */ }
  const created: any = await chrome.windows.create({ url, type: 'popup', width, height, left, top, focused: true } as any);
  if (!created) return;
  try {
    const panelTabId = created.tabs && created.tabs[0] ? created.tabs[0].id : null;
    await chrome.storage.session.set({ [PANEL_KEY]: { windowId: created.id, tabId: panelTabId } });
  } catch { /* ignore */ }
}

chrome.windows.onRemoved.addListener((wid) => {
  void (async () => {
    try {
      const st: any = await chrome.storage.session.get(PANEL_KEY);
      if (st && st[PANEL_KEY] && st[PANEL_KEY].windowId === wid) await chrome.storage.session.remove(PANEL_KEY);
    } catch { /* ignore */ }
  })();
});

async function onActionClick(tab: chrome.tabs.Tab): Promise<{ via: string; error?: string }> {
  if (tab.id == null) return { via: 'none' };
  const attempts: any[] = [];
  // 1) 首选：页面内停靠面板（内容脚本给页面右侧停靠面板并让页面让位，不弹新窗口、不抢焦点）
  const t1 = await tryToggleDrawer(tab.id);
  if (t1.ok) { await clearDiag(); return { via: 'drawer' }; }
  attempts.push({ step: 'send', error: t1.error });
  // 2) 内容脚本不在（扩展重载前打开的老标签页、静态注入没跑起来、360 等环境）：补注入 content.js 再试一次
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    attempts.push({ step: 'inject', ok: true });
    await new Promise((r) => setTimeout(r, 60));
    const t2 = await tryToggleDrawer(tab.id);
    if (t2.ok) { await clearDiag(); return { via: 'drawer-after-inject' }; }
    attempts.push({ step: 'send-after-inject', error: t2.error });
  } catch (e: any) {
    attempts.push({ step: 'inject', error: String((e && e.message) || e) });
  }
  // 3) 兜底：原生侧边栏（Chrome）/ 独立小窗（360 等 sidePanel 调不通的浏览器）
  const ok = await probeSidePanel();
  if (ok) {
    try {
      await sp.open({ tabId: tab.id, windowId: tab.windowId });
      await clearDiag();
      return { via: 'sidePanel' };
    } catch (e: any) {
      attempts.push({ step: 'sidePanel.open', error: String((e && e.message) || e) });
    }
  }
  try {
    await openDetachedPanel(tab);
    await recordDiag({ at: Date.now(), url: tab.url || '', title: tab.title || '', attempts, fallback: 'popup' });
    return { via: 'popup' };
  } catch (e: any) {
    const err = String((e && e.message) || e);
    attempts.push({ step: 'popup', error: err });
    await recordDiag({ at: Date.now(), url: tab.url || '', title: tab.title || '', attempts, fallback: 'failed' });
    console.error('[page-insight] 打开面板失败', e);
    return { via: 'failed', error: err };
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id == null) return;
  void onActionClick(tab);
});

// 自动化测试入口（Service Worker 全局；页面脚本访问不到）
try {
  (globalThis as any).__piTest = {
    actionClickTab: async (tabId: number) => {
      const t = await chrome.tabs.get(tabId);
      return await onActionClick(t);
    },
    // 验证「补注入 content.js 是幂等的」：重复注入后仍能正常切换抽屉且只有一个宿主
    injectAndToggle: async (tabId: number) => {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      await new Promise((r) => setTimeout(r, 60));
      const r = await tryToggleDrawer(tabId);
      return r.ok ? r.res : { ok: false, error: r.error };
    },
  };
} catch { /* ignore */ }

// ---------- 页面小工具：打开匹配的站点页面时，自动把装过的小工具挂上去（右下角出现按钮） ----------
async function injectPageScriptsForTab(tabId: number, url: string): Promise<void> {
  if (!/^https?:/i.test(url || '')) return;
  try {
    const r: any = await chrome.storage.local.get('pageScripts');
    const list: any[] = Array.isArray(r.pageScripts) ? r.pageScripts : [];
    for (const s of list) {
      if (!s || !s.code || s.enabled === false) continue;
      if (!matchesPageScript(s, url)) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN',
          args: [s.id, s.code, { name: s.name || '', button: s.button || '' }, false],
          func: pageScriptMain,
        } as any);
      } catch { /* 单个脚本注入失败不影响其他 */ }
    }
  } catch { /* ignore */ }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const url = (tab && tab.url) || '';
  if (url) void injectPageScriptsForTab(tabId, url);
});