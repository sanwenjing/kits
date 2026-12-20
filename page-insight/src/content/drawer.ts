// 页面内停靠面板（F12 停靠风格）：点扩展图标时，在当前页面右侧贴边停靠一个全高面板（无圆角、无外边距、左侧可拖拽调宽），
// 页面内容自动缩窄让位（给 <html> 加 margin-right），而不是盖在页面上的浮动卡片；也不弹独立窗口、不抢焦点。
// 面板里用 iframe 嵌入 sidepanel.html?tabId=..&embed=1（仍是扩展页面，chrome.* 能力完整、不受站点脚本干扰）。
// 页面切换/刷新后自动消失，再点图标重新出现。

const HOST_ID = 'pi-drawer-host';
const WIDTH_KEY = 'piDrawerWidth';
const DEFAULT_WIDTH = 420;
const MIN_WIDTH = 320;
const MAX_WIDTH = 760;
const MIN_PAGE_WIDTH = 160; // 页面至少留这么宽

export interface DrawerToggleResult {
  ok: boolean;
  open?: boolean;
  error?: string;
}

interface DrawerState {
  host: HTMLElement;
  panel: HTMLElement;
  frameWrap: HTMLElement;
  resizer: HTMLElement;
  fab: HTMLButtonElement;
  collapse: HTMLButtonElement;
  iframe: HTMLIFrameElement | null;
  open: boolean;
  tabId: number;
  width: number;
  setOpen: (v: boolean) => void;
  applyLayout: () => void;
  setWidth: (w: number) => void;
}

const CSS = `
.pd-panel{position:fixed;top:0;right:0;bottom:0;width:${DEFAULT_WIDTH}px;max-width:calc(100vw - ${MIN_PAGE_WIDTH}px);pointer-events:auto;transform:translateX(100%);transition:transform .22s cubic-bezier(.2,.8,.2,1);background:#fff;border-left:1px solid #dcdfe6;box-shadow:-10px 0 28px rgba(15,23,42,.10);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;box-sizing:border-box;}
.pd-panel.open{transform:translateX(0);}
.pd-panel.resizing{transition:none;}
.pd-frame{width:100%;height:100%;background:#fff;overflow:hidden;}
.pd-frame iframe{display:block;width:100%;height:100%;border:0;background:#fff;}
.pd-resizer{position:absolute;left:-4px;top:0;bottom:0;width:8px;cursor:col-resize;z-index:2;background:transparent;touch-action:none;}
.pd-resizer::after{content:'';position:absolute;left:3px;top:0;bottom:0;width:1px;background:transparent;transition:background .12s,width .12s;}
.pd-resizer:hover::after,.pd-resizer.dragging::after{background:#2b6bff;width:2px;}
.pd-collapse{position:absolute;left:-27px;top:14px;width:27px;height:52px;border-radius:10px 0 0 10px;border:1px solid #dcdfe6;border-right:0;background:#fff;color:#4e5969;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:-4px 4px 12px rgba(15,23,42,.10);padding:0;margin:0;font-size:16px;line-height:1;z-index:3;}
.pd-collapse:hover{background:#f7f8fa;color:#1f2329;}
.pd-fab{position:fixed;right:0;top:50%;transform:translateY(-50%);pointer-events:auto;border:0;border-radius:12px 0 0 12px;padding:11px 7px;margin:0;background:linear-gradient(180deg,#2b6bff,#5b8cff);color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:12.5px;font-weight:600;letter-spacing:2px;writing-mode:vertical-rl;line-height:1.2;cursor:pointer;box-shadow:-4px 4px 16px rgba(43,107,255,.35);transition:opacity .18s,transform .18s;}
.pd-fab:hover{background:linear-gradient(180deg,#1f5ae0,#4d7df0);}
.pd-fab.hidden{opacity:0;pointer-events:none;transform:translateY(-50%) translateX(12px);}
`;

function clampWidth(w: number, viewportW: number): number {
  const maxByViewport = Math.max(MIN_WIDTH, viewportW - MIN_PAGE_WIDTH);
  const n = Math.round(Number(w) || DEFAULT_WIDTH);
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, maxByViewport, n));
}

// fixed 定位的参照宽度 = 视口去掉经典滚动条后的宽度（documentElement.clientWidth），
// 不能用 window.innerWidth（含滚动条，会多出 ~17px，导致拖拽时面板左缘和鼠标错位）。
function layoutWidth(): number {
  return (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 1280;
}

function ensureDrawer(tabId: number): DrawerState {
  const g = globalThis as any;
  const existing: DrawerState | undefined = g.__piDrawerState;
  if (existing && existing.host.isConnected) {
    if (tabId && existing.tabId !== tabId) existing.tabId = tabId;
    return existing;
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-pi-drawer', '1');
  host.setAttribute('data-open', '0');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;';

  const sr = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;

  const panel = document.createElement('div');
  panel.className = 'pd-panel';
  panel.setAttribute('role', 'complementary');
  panel.setAttribute('aria-label', '页面洞察');

  const resizer = document.createElement('div');
  resizer.className = 'pd-resizer';
  resizer.title = '左右拖拽调整面板宽度（双击恢复默认）';

  const collapse = document.createElement('button');
  collapse.className = 'pd-collapse';
  collapse.type = 'button';
  collapse.title = '收起页面洞察';
  collapse.setAttribute('aria-label', '收起页面洞察');
  collapse.textContent = '›';

  const frameWrap = document.createElement('div');
  frameWrap.className = 'pd-frame';
  panel.appendChild(resizer);
  panel.appendChild(collapse);
  panel.appendChild(frameWrap);

  const fab = document.createElement('button');
  fab.className = 'pd-fab';
  fab.type = 'button';
  fab.title = '打开页面洞察';
  fab.setAttribute('aria-label', '打开页面洞察');
  fab.textContent = '页面洞察';

  sr.appendChild(style);
  sr.appendChild(panel);
  sr.appendChild(fab);
  const rootEl = document.documentElement || document.body;
  rootEl.appendChild(host);

  const state: DrawerState = {
    host, panel, frameWrap, resizer, fab, collapse, iframe: null, open: false, tabId,
    width: DEFAULT_WIDTH,
    setOpen: () => { /* 下面立即赋值 */ },
    applyLayout: () => { /* 下面立即赋值 */ },
    setWidth: () => { /* 下面立即赋值 */ },
  };

  // 记住打开面板前 <html> 的 margin-right（内联值和优先级），关闭时原样还原
  let prevHtmlMargin: { value: string; priority: string } | null = null;

  const applyLayout = () => {
    const html = document.documentElement;
    const w = clampWidth(state.width, layoutWidth());
    state.width = w;
    panel.style.width = w + 'px';
    host.setAttribute('data-width', String(w));
    if (!html) return;
    if (state.open) {
      if (!prevHtmlMargin) prevHtmlMargin = { value: html.style.getPropertyValue('margin-right'), priority: html.style.getPropertyPriority('margin-right') };
      // 页面让位：右侧留出面板宽度（像 F12 停靠后页面缩窄重排）
      html.style.setProperty('margin-right', w + 'px', 'important');
    } else if (prevHtmlMargin) {
      if (prevHtmlMargin.value) html.style.setProperty('margin-right', prevHtmlMargin.value, prevHtmlMargin.priority || '');
      else html.style.removeProperty('margin-right');
      prevHtmlMargin = null;
    }
  };

  const setOpen = (v: boolean) => {
    state.open = v;
    if (v && !state.iframe) {
      const iframe = document.createElement('iframe');
      iframe.className = 'pd-iframe';
      iframe.title = '页面洞察';
      iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
      iframe.src = chrome.runtime.getURL('sidepanel.html') + '?tabId=' + encodeURIComponent(String(state.tabId)) + '&embed=1';
      state.iframe = iframe;
      frameWrap.appendChild(iframe);
    }
    panel.classList.toggle('open', v);
    fab.classList.toggle('hidden', v);
    host.setAttribute('data-open', v ? '1' : '0');
    fab.setAttribute('aria-expanded', v ? 'true' : 'false');
    applyLayout();
  };

  const setWidth = (w: number) => {
    state.width = clampWidth(w, layoutWidth());
    applyLayout();
  };

  // 拖拽左侧分隔线调宽；松手后把宽度记到 chrome.storage.local
  let dragging = false;
  let captureId: number | null = null;
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    e.preventDefault();
    setWidth(layoutWidth() - Number(e.clientX || 0));
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
    panel.classList.remove('resizing');
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('blur', onUp);
    try {
      if (captureId !== null && resizer.hasPointerCapture && resizer.hasPointerCapture(captureId)) {
        resizer.releasePointerCapture(captureId);
      }
    } catch { /* ignore */ }
    captureId = null;
    try { chrome.storage.local.set({ [WIDTH_KEY]: state.width }); } catch { /* ignore */ }
  };
  resizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    captureId = typeof e.pointerId === 'number' ? e.pointerId : null;
    resizer.classList.add('dragging');
    panel.classList.add('resizing');
    // 关键：捕获指针。往左拖宽时鼠标会滑进面板里的 iframe（独立文档），
    // 不捕获的话后续 pointermove / pointerup 全被 iframe 吃掉，dragging 永远为 true，
    // 之后鼠标在页面上随便移动都会继续改宽度、收起按钮也点不到。
    try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onUp);
  });
  resizer.addEventListener('lostpointercapture', onUp);
  resizer.addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setWidth(DEFAULT_WIDTH);
    try { chrome.storage.local.set({ [WIDTH_KEY]: state.width }); } catch { /* ignore */ }
  });
  resizer.addEventListener('mousedown', (e) => e.stopPropagation());

  fab.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); });
  collapse.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setOpen(false); });
  // 鼠标事件别冒泡到页面自己的全局监听（有些站点了全页的 mousedown 会切页/暂停视频）
  panel.addEventListener('mousedown', (e) => e.stopPropagation());
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.addEventListener('keydown', (e) => e.stopPropagation());

  // 读回上次记住的宽度（异步；不影响立即打开）
  try {
    chrome.storage.local.get(WIDTH_KEY).then((r: any) => {
      const saved = Number(r && r[WIDTH_KEY]);
      if (Number.isFinite(saved) && saved >= MIN_WIDTH) {
        state.width = saved;
        applyLayout();
      }
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }

  state.setOpen = setOpen;
  state.applyLayout = applyLayout;
  state.setWidth = setWidth;
  g.__piDrawerState = state;
  // 调试/自动化测试用：挂在 window 上（隔离世界，页面脚本访问不到）
  g.__PI_DRAWER__ = {
    toggle: (id?: number) => toggleDrawer(id || state.tabId),
    close: () => closeDrawer(),
    setWidth: (w: number) => setWidth(w),
    get open() { return state.open; },
    get width() { return state.width; },
  };
  return state;
}

export function toggleDrawer(tabId: number): DrawerToggleResult {
  try {
    const st = ensureDrawer(tabId);
    st.setOpen(!st.open);
    return { ok: true, open: st.open };
  } catch (e: any) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

export function closeDrawer(): DrawerToggleResult {
  try {
    const st: DrawerState | undefined = (globalThis as any).__piDrawerState;
    if (st) st.setOpen(false);
    return { ok: true, open: false };
  } catch (e: any) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

/** 内嵌抽屉的 sidepanel iframe（收起后仍保留，用于让扩展页面代发 CSV 下载） */
export function getDrawerFrame(): HTMLIFrameElement | null {
  try {
    const st: DrawerState | undefined = (globalThis as any).__piDrawerState;
    return st && st.iframe && st.iframe.isConnected ? st.iframe : null;
  } catch {
    return null;
  }
}