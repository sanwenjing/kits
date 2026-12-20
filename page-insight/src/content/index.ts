// 内容脚本（隔离世界）：页面采集、元素信息、DOM/CSS 改动、元素选择器、页面内嵌抽屉
import { toggleDrawer, getDrawerFrame } from './drawer';

(() => {
  const g = globalThis as any;
  if (g.__pageInsightContentLoaded) return;
  g.__pageInsightContentLoaded = true;

  const domBackup = new Map<string, { el: Element; originalHtml: string }>();

  function cssEscape(s: string): string {
    try {
      if ((window as any).CSS && (window as any).CSS.escape) return (window as any).CSS.escape(s);
    } catch { /* ignore */ }
    return String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c);
  }

  function buildSelector(el: Element): string {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + cssEscape(el.id);
    const parts: string[] = [];
    let cur: Element | null = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 6) {
      if (cur.id && depth > 0) { parts.unshift('#' + cssEscape(cur.id)); break; }
      let part = cur.tagName.toLowerCase();
      const cls = Array.from(cur.classList).filter((c) => !/^(active|hover|selected|focus|open|show)$/.test(c)).slice(0, 2);
      if (cls.length) part += '.' + cls.map(cssEscape).join('.');
      const parent: Element | null = cur.parentElement;
      if (parent) {
        const tag = cur.tagName;
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === tag);
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      const next: Element | null = cur.parentElement;
      if (!next || next === document.documentElement) break;
      cur = next;
      depth++;
    }
    return parts.join(' > ');
  }

  function collect(): any {
    const fullHtml = document.documentElement.outerHTML;
    const scripts: any[] = [];
    let inlineIdx = 0;
    Array.from(document.scripts).forEach((s) => {
      if (s.src) {
        scripts.push({ kind: 'external', url: s.src, type: s.type || '' });
      } else {
        const text = s.textContent || '';
        if (!text.trim()) return;
        inlineIdx++;
        let htmlStartLine: number | undefined;
        try {
          const idx = fullHtml.indexOf(text);
          if (idx >= 0) htmlStartLine = fullHtml.slice(0, idx).split('\n').length;
        } catch { /* ignore */ }
        scripts.push({ kind: 'inline', text, type: s.type || '', htmlStartLine });
      }
    });

    const styleSheets: any[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      const href = sheet.href || '';
      try {
        const rules = sheet.cssRules;
        let txt = '';
        for (const r of Array.from(rules)) txt += r.cssText + '\n';
        styleSheets.push({ href, text: txt.slice(0, 400000) });
      } catch {
        styleSheets.push({ href, blocked: true });
      }
    }

    const resources: any[] = [];
    try {
      performance.getEntriesByType('resource').forEach((e: any) => {
        resources.push({ url: String(e.name || ''), type: String(e.initiatorType || ''), size: Math.round(e.transferSize || 0) });
      });
    } catch { /* ignore */ }

    // 媒体与内嵌播放器线索：<video>/<audio> 的地址、<iframe> 的 src（找 m3u8 等流地址时用）
    const media: any[] = [];
    try {
      document.querySelectorAll('video, audio').forEach((v: any) => {
        const sources: string[] = [];
        const cur = v.currentSrc || v.src || '';
        if (cur) sources.push(cur);
        v.querySelectorAll('source[src]').forEach((s: any) => { if (s.src && !sources.includes(s.src)) sources.push(s.src); });
        media.push({ tag: v.tagName.toLowerCase(), id: v.id || '', currentSrc: cur, sources: sources.slice(0, 6) });
      });
    } catch { /* ignore */ }
    const frames: string[] = [];
    try {
      document.querySelectorAll('iframe[src]').forEach((f: any) => { try { frames.push(f.src); } catch { /* ignore */ } });
    } catch { /* ignore */ }

    return {
      url: location.href,
      title: document.title || '',
      html: fullHtml.slice(0, 800000),
      htmlTruncated: fullHtml.length > 800000,
      scripts,
      styleSheets,
      resources: resources.slice(0, 800),
      media: media.slice(0, 30),
      frames: frames.slice(0, 60),
    };
  }

  function elementInfo(selector: string): any {
    let el: Element | null = null;
    const sel = String(selector || '').trim();
    if (!sel) return { error: 'selector 不能为空' };
    if (sel === 'html') el = document.documentElement;
    else if (sel === 'body') el = document.body;
    else if (sel === 'document' || sel === 'window') el = document.documentElement;
    else {
      try { el = document.querySelector(sel); } catch (e: any) { return { error: '无效选择器: ' + String(e?.message || e) }; }
    }
    if (!el) return { error: `未找到匹配元素：${sel}` };
    let matchedCount = 1;
    if (sel !== 'document' && sel !== 'window' && sel !== 'html' && sel !== 'body') {
      try { matchedCount = document.querySelectorAll(sel).length; } catch { /* ignore */ }
    }
    const attrs: Record<string, string> = {};
    for (const a of Array.from(el.attributes)) attrs[a.name] = a.value.slice(0, 300);

    const matchedRules: any[] = [];
    let blockedSheets = 0;
    let totalRulesChecked = 0;
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { blockedSheets++; continue; }
      for (const r of Array.from(rules)) {
        totalRulesChecked++;
        if (totalRulesChecked > 20000) break;
        const consider = (rule: CSSStyleRule, media: string) => {
          let hit = false;
          try { hit = el!.matches(rule.selectorText); } catch { hit = false; }
          if (hit) matchedRules.push({ selector: rule.selectorText, decl: rule.style.cssText.slice(0, 400), href: sheet.href || 'inline', media });
        };
        if (r instanceof CSSStyleRule) consider(r, '');
        else if (r instanceof CSSMediaRule && window.matchMedia(r.conditionText).matches) {
          for (const rr of Array.from(r.cssRules)) if (rr instanceof CSSStyleRule) consider(rr, r.conditionText);
        }
      }
    }

    const cs = getComputedStyle(el);
    const computed: Record<string, string> = {};
    for (const k of ['display', 'position', 'color', 'background-color', 'font-size', 'width', 'height', 'margin', 'padding', 'z-index', 'opacity', 'visibility', 'border-radius']) {
      computed[k] = cs.getPropertyValue(k);
    }
    const inlineListeners: string[] = [];
    for (const a of Array.from(el.attributes)) {
      if (/^on[a-z]/.test(a.name)) inlineListeners.push(`${a.name}="${a.value.slice(0, 120)}"`);
    }
    return {
      tag: el.tagName.toLowerCase(),
      selector: buildSelector(el),
      matchedCount,
      attrs,
      outerHTML: el.outerHTML.slice(0, 3000),
      text: (el.textContent || '').trim().slice(0, 300),
      matchedRules: matchedRules.slice(0, 40),
      matchedRulesTotal: matchedRules.length,
      blockedSheets,
      computed,
      inlineListeners,
    };
  }

  function applyDomEdit(patchId: string, selector: string, mode: string, value: any): any {
    let el: Element | null = null;
    try { el = document.querySelector(selector); } catch (e: any) { return { ok: false, error: '无效选择器: ' + String(e?.message || e) }; }
    if (!el) return { ok: false, error: `未找到匹配元素：${selector}` };
    const originalHtml = el.outerHTML;
    try {
      if (mode === 'html') el.innerHTML = String(value);
      else if (mode === 'text') el.textContent = String(value);
      else if (mode === 'attrs') {
        const obj = typeof value === 'string' ? JSON.parse(value) : value;
        for (const [k, v] of Object.entries(obj || {})) {
          if (v === null || v === '') el.removeAttribute(k);
          else el.setAttribute(k, String(v));
        }
      } else return { ok: false, error: '未知 mode：' + mode };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) };
    }
    domBackup.set(patchId, { el, originalHtml });
    return { ok: true, originalHtml };
  }

  function revertDomEdit(patchId: string): any {
    const b = domBackup.get(patchId);
    if (!b) return { ok: false, error: '没有找到该改动的原始备份（页面可能已刷新）' };
    try {
      if (!b.el.isConnected) return { ok: false, error: '元素已被页面移除，无法还原' };
      b.el.outerHTML = b.originalHtml;
      domBackup.delete(patchId);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e) };
    }
  }

  function applyCssOverride(patchId: string, selector: string, declarations: string, important: boolean): any {
    const styleId = 'page-insight-style-' + patchId;
    let style = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = styleId;
      style.setAttribute('data-page-insight', '1');
      (document.head || document.documentElement).appendChild(style);
    }
    let decls = String(declarations || '').trim();
    if (important) {
      decls = decls.replace(/;+$/, '').split(';').map((s) => s.trim()).filter(Boolean)
        .map((s) => (/!important/i.test(s) ? s : s + ' !important')).join('; ');
    }
    style.textContent = `${selector} { ${decls} }`;
    return { ok: true };
  }

  function revertCssOverride(patchId: string): any {
    const el = document.getElementById('page-insight-style-' + patchId);
    if (el) el.remove();
    return { ok: true };
  }

  // ---------- 元素选择器 ----------
  let pickerActive = false;
  let pickerCb: ((r: any) => void) | null = null;

  function startPicker(): Promise<any> {
    return new Promise((resolve) => {
      if (pickerActive && pickerCb) { pickerCb({ cancelled: true }); pickerCb = null; pickerActive = false; }
      pickerActive = true;
      pickerCb = resolve;
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #2f7cf6;background:rgba(47,124,246,0.14);border-radius:2px;box-sizing:border-box;';
      const label = document.createElement('div');
      label.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#111827;color:#fff;font:12px/1.4 system-ui,sans-serif;padding:2px 6px;border-radius:3px;white-space:nowrap;';
      document.documentElement.appendChild(overlay);
      document.documentElement.appendChild(label);

      const move = (e: MouseEvent) => {
        const t = document.elementFromPoint(e.clientX, e.clientY);
        if (!t || t === overlay || t === label) return;
        const r = t.getBoundingClientRect();
        overlay.style.left = r.left + 'px';
        overlay.style.top = r.top + 'px';
        overlay.style.width = Math.max(1, r.width) + 'px';
        overlay.style.height = Math.max(1, r.height) + 'px';
        label.style.left = Math.min(e.clientX + 12, window.innerWidth - 220) + 'px';
        label.style.top = Math.min(e.clientY + 16, window.innerHeight - 30) + 'px';
        label.textContent = t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + (t.classList.length ? '.' + Array.from(t.classList).slice(0, 2).join('.') : '');
      };
      const cleanup = () => {
        document.removeEventListener('mousemove', move, true);
        document.removeEventListener('click', click, true);
        document.removeEventListener('keydown', key, true);
        overlay.remove();
        label.remove();
        pickerActive = false;
      };
      const click = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const t = e.target as Element;
        const result = { selector: buildSelector(t), tag: t.tagName.toLowerCase() };
        cleanup();
        const cb = pickerCb;
        pickerCb = null;
        cb?.(result);
      };
      const key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          cleanup();
          const cb = pickerCb;
          pickerCb = null;
          cb?.({ cancelled: true });
        }
      };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('click', click, true);
      document.addEventListener('keydown', key, true);
    });
  }

  chrome.runtime.onMessage.addListener((msg: any, _sender, sendResponse) => {
    if (!msg || typeof msg.cmd !== 'string') return;
    try {
      switch (msg.cmd) {
        case 'ping':
          sendResponse({ ok: true });
          break;
        case 'collect':
          sendResponse(collect());
          break;
        case 'elementInfo':
          sendResponse(elementInfo(msg.selector));
          break;
        case 'applyDomEdit':
          sendResponse(applyDomEdit(msg.patchId, msg.selector, msg.mode, msg.value));
          break;
        case 'revertDomEdit':
          sendResponse(revertDomEdit(msg.patchId));
          break;
        case 'applyCssOverride':
          sendResponse(applyCssOverride(msg.patchId, msg.selector, msg.declarations, !!msg.important));
          break;
        case 'revertCssOverride':
          sendResponse(revertCssOverride(msg.patchId));
          break;
        case 'pick':
          startPicker().then(sendResponse);
          return true;
        case 'piToggleDrawer':
          sendResponse(toggleDrawer(Number(msg.tabId) || 0));
          break;
        default:
          sendResponse({ error: '未知指令: ' + msg.cmd });
      }
    } catch (e: any) {
      sendResponse({ error: String(e?.message || e) });
    }
    return;
  });

  // 页面小工具运行在主世界（拿不到 chrome.*）：它用 postMessage 把 CSV 交给这里。
  // 优先让内嵌抽屉里的扩展页面自己用 blob+a[download] 下载（文件名最准、不受站点点击拦截）；
  // 抽屉还没创建时退回后台 chrome.downloads。
  const downloadViaFrame = (frame: HTMLIFrameElement, filename: string, text: string, requestId: string): Promise<boolean> => {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        try { window.removeEventListener('message', onMsg); } catch { /* ignore */ }
        clearTimeout(timer);
        resolve(ok);
      };
      const onMsg = (ev: MessageEvent) => {
        if (ev.source !== frame.contentWindow) return;
        const r: any = ev.data;
        if (!r || r.__pi !== 'extDownloadCsvResult' || r.requestId !== requestId) return;
        finish(!!r.ok);
      };
      window.addEventListener('message', onMsg);
      const timer = setTimeout(() => finish(false), 600);
      try {
        frame.contentWindow?.postMessage({ __pi: 'extDownloadCsv', requestId, filename, text }, '*');
      } catch {
        finish(false);
      }
    });
  };

  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window) return;
    const d: any = ev.data;
    if (!d || d.__pi !== 'downloadRequest' || typeof d.filename !== 'string' || typeof d.text !== 'string') return;
    const requestId = String(d.requestId || '');
    const reply = (ok: boolean, error?: string) => {
      try { window.postMessage({ __pi: 'downloadResult', requestId, ok, error: error || '' }, '*'); } catch { /* ignore */ }
    };
    const viaBackground = () => {
      try {
        chrome.runtime.sendMessage({ cmd: 'piDownloadCsv', filename: d.filename, text: d.text }, (resp: any) => {
          const le = chrome.runtime.lastError;
          if (le) { reply(false, String(le.message || le)); return; }
          if (resp && resp.ok) reply(true);
          else reply(false, String((resp && resp.error) || '后台下载失败'));
        });
      } catch (e: any) {
        reply(false, String((e && e.message) || e));
      }
    };
    const frame = getDrawerFrame();
    if (frame) {
      void downloadViaFrame(frame, d.filename, d.text, requestId).then((ok) => {
        if (ok) reply(true);
        else viaBackground();
      });
    } else {
      viaBackground();
    }
  });
})();