"use strict";
(() => {
  // src/content/drawer.ts
  var HOST_ID = "pi-drawer-host";
  var WIDTH_KEY = "piDrawerWidth";
  var DEFAULT_WIDTH = 420;
  var MIN_WIDTH = 320;
  var MAX_WIDTH = 760;
  var MIN_PAGE_WIDTH = 160;
  var CSS = `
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
  function clampWidth(w, viewportW) {
    const maxByViewport = Math.max(MIN_WIDTH, viewportW - MIN_PAGE_WIDTH);
    const n = Math.round(Number(w) || DEFAULT_WIDTH);
    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, maxByViewport, n));
  }
  function layoutWidth() {
    return document.documentElement && document.documentElement.clientWidth || window.innerWidth || 1280;
  }
  function ensureDrawer(tabId) {
    const g = globalThis;
    const existing = g.__piDrawerState;
    if (existing && existing.host.isConnected) {
      if (tabId && existing.tabId !== tabId) existing.tabId = tabId;
      return existing;
    }
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-pi-drawer", "1");
    host.setAttribute("data-open", "0");
    host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;";
    const sr = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const panel = document.createElement("div");
    panel.className = "pd-panel";
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "\u9875\u9762\u6D1E\u5BDF");
    const resizer = document.createElement("div");
    resizer.className = "pd-resizer";
    resizer.title = "\u5DE6\u53F3\u62D6\u62FD\u8C03\u6574\u9762\u677F\u5BBD\u5EA6\uFF08\u53CC\u51FB\u6062\u590D\u9ED8\u8BA4\uFF09";
    const collapse = document.createElement("button");
    collapse.className = "pd-collapse";
    collapse.type = "button";
    collapse.title = "\u6536\u8D77\u9875\u9762\u6D1E\u5BDF";
    collapse.setAttribute("aria-label", "\u6536\u8D77\u9875\u9762\u6D1E\u5BDF");
    collapse.textContent = "\u203A";
    const frameWrap = document.createElement("div");
    frameWrap.className = "pd-frame";
    panel.appendChild(resizer);
    panel.appendChild(collapse);
    panel.appendChild(frameWrap);
    const fab = document.createElement("button");
    fab.className = "pd-fab";
    fab.type = "button";
    fab.title = "\u6253\u5F00\u9875\u9762\u6D1E\u5BDF";
    fab.setAttribute("aria-label", "\u6253\u5F00\u9875\u9762\u6D1E\u5BDF");
    fab.textContent = "\u9875\u9762\u6D1E\u5BDF";
    sr.appendChild(style);
    sr.appendChild(panel);
    sr.appendChild(fab);
    const rootEl = document.documentElement || document.body;
    rootEl.appendChild(host);
    const state = {
      host,
      panel,
      frameWrap,
      resizer,
      fab,
      collapse,
      iframe: null,
      open: false,
      tabId,
      width: DEFAULT_WIDTH,
      setOpen: () => {
      },
      applyLayout: () => {
      },
      setWidth: () => {
      }
    };
    let prevHtmlMargin = null;
    const applyLayout = () => {
      const html = document.documentElement;
      const w = clampWidth(state.width, layoutWidth());
      state.width = w;
      panel.style.width = w + "px";
      host.setAttribute("data-width", String(w));
      if (!html) return;
      if (state.open) {
        if (!prevHtmlMargin) prevHtmlMargin = { value: html.style.getPropertyValue("margin-right"), priority: html.style.getPropertyPriority("margin-right") };
        html.style.setProperty("margin-right", w + "px", "important");
      } else if (prevHtmlMargin) {
        if (prevHtmlMargin.value) html.style.setProperty("margin-right", prevHtmlMargin.value, prevHtmlMargin.priority || "");
        else html.style.removeProperty("margin-right");
        prevHtmlMargin = null;
      }
    };
    const setOpen = (v) => {
      state.open = v;
      if (v && !state.iframe) {
        const iframe = document.createElement("iframe");
        iframe.className = "pd-iframe";
        iframe.title = "\u9875\u9762\u6D1E\u5BDF";
        iframe.setAttribute("allow", "clipboard-read; clipboard-write");
        iframe.src = chrome.runtime.getURL("sidepanel.html") + "?tabId=" + encodeURIComponent(String(state.tabId)) + "&embed=1";
        state.iframe = iframe;
        frameWrap.appendChild(iframe);
      }
      panel.classList.toggle("open", v);
      fab.classList.toggle("hidden", v);
      host.setAttribute("data-open", v ? "1" : "0");
      fab.setAttribute("aria-expanded", v ? "true" : "false");
      applyLayout();
    };
    const setWidth = (w) => {
      state.width = clampWidth(w, layoutWidth());
      applyLayout();
    };
    let dragging = false;
    let captureId = null;
    const onMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      setWidth(layoutWidth() - Number(e.clientX || 0));
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove("dragging");
      panel.classList.remove("resizing");
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", onUp);
      try {
        if (captureId !== null && resizer.hasPointerCapture && resizer.hasPointerCapture(captureId)) {
          resizer.releasePointerCapture(captureId);
        }
      } catch {
      }
      captureId = null;
      try {
        chrome.storage.local.set({ [WIDTH_KEY]: state.width });
      } catch {
      }
    };
    resizer.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      captureId = typeof e.pointerId === "number" ? e.pointerId : null;
      resizer.classList.add("dragging");
      panel.classList.add("resizing");
      try {
        resizer.setPointerCapture(e.pointerId);
      } catch {
      }
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);
      window.addEventListener("blur", onUp);
    });
    resizer.addEventListener("lostpointercapture", onUp);
    resizer.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setWidth(DEFAULT_WIDTH);
      try {
        chrome.storage.local.set({ [WIDTH_KEY]: state.width });
      } catch {
      }
    });
    resizer.addEventListener("mousedown", (e) => e.stopPropagation());
    fab.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setOpen(true);
    });
    collapse.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    });
    panel.addEventListener("mousedown", (e) => e.stopPropagation());
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    panel.addEventListener("keydown", (e) => e.stopPropagation());
    try {
      chrome.storage.local.get(WIDTH_KEY).then((r) => {
        const saved = Number(r && r[WIDTH_KEY]);
        if (Number.isFinite(saved) && saved >= MIN_WIDTH) {
          state.width = saved;
          applyLayout();
        }
      }).catch(() => {
      });
    } catch {
    }
    state.setOpen = setOpen;
    state.applyLayout = applyLayout;
    state.setWidth = setWidth;
    g.__piDrawerState = state;
    g.__PI_DRAWER__ = {
      toggle: (id) => toggleDrawer(id || state.tabId),
      close: () => closeDrawer(),
      setWidth: (w) => setWidth(w),
      get open() {
        return state.open;
      },
      get width() {
        return state.width;
      }
    };
    return state;
  }
  function toggleDrawer(tabId) {
    try {
      const st = ensureDrawer(tabId);
      st.setOpen(!st.open);
      return { ok: true, open: st.open };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  function closeDrawer() {
    try {
      const st = globalThis.__piDrawerState;
      if (st) st.setOpen(false);
      return { ok: true, open: false };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  function getDrawerFrame() {
    try {
      const st = globalThis.__piDrawerState;
      return st && st.iframe && st.iframe.isConnected ? st.iframe : null;
    } catch {
      return null;
    }
  }

  // src/content/index.ts
  (() => {
    const g = globalThis;
    if (g.__pageInsightContentLoaded) return;
    g.__pageInsightContentLoaded = true;
    const domBackup = /* @__PURE__ */ new Map();
    function cssEscape(s) {
      try {
        if (window.CSS && window.CSS.escape) return window.CSS.escape(s);
      } catch {
      }
      return String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => "\\" + c);
    }
    function buildSelector(el) {
      if (!el || el.nodeType !== 1) return "";
      if (el.id) return "#" + cssEscape(el.id);
      const parts = [];
      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 6) {
        if (cur.id && depth > 0) {
          parts.unshift("#" + cssEscape(cur.id));
          break;
        }
        let part = cur.tagName.toLowerCase();
        const cls = Array.from(cur.classList).filter((c) => !/^(active|hover|selected|focus|open|show)$/.test(c)).slice(0, 2);
        if (cls.length) part += "." + cls.map(cssEscape).join(".");
        const parent = cur.parentElement;
        if (parent) {
          const tag = cur.tagName;
          const sameTag = Array.from(parent.children).filter((c) => c.tagName === tag);
          if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
        }
        parts.unshift(part);
        const next = cur.parentElement;
        if (!next || next === document.documentElement) break;
        cur = next;
        depth++;
      }
      return parts.join(" > ");
    }
    function collect() {
      const fullHtml = document.documentElement.outerHTML;
      const scripts = [];
      let inlineIdx = 0;
      Array.from(document.scripts).forEach((s) => {
        if (s.src) {
          scripts.push({ kind: "external", url: s.src, type: s.type || "" });
        } else {
          const text = s.textContent || "";
          if (!text.trim()) return;
          inlineIdx++;
          let htmlStartLine;
          try {
            const idx = fullHtml.indexOf(text);
            if (idx >= 0) htmlStartLine = fullHtml.slice(0, idx).split("\n").length;
          } catch {
          }
          scripts.push({ kind: "inline", text, type: s.type || "", htmlStartLine });
        }
      });
      const styleSheets = [];
      for (const sheet of Array.from(document.styleSheets)) {
        const href = sheet.href || "";
        try {
          const rules = sheet.cssRules;
          let txt = "";
          for (const r of Array.from(rules)) txt += r.cssText + "\n";
          styleSheets.push({ href, text: txt.slice(0, 4e5) });
        } catch {
          styleSheets.push({ href, blocked: true });
        }
      }
      const resources = [];
      try {
        performance.getEntriesByType("resource").forEach((e) => {
          resources.push({ url: String(e.name || ""), type: String(e.initiatorType || ""), size: Math.round(e.transferSize || 0) });
        });
      } catch {
      }
      const media = [];
      try {
        document.querySelectorAll("video, audio").forEach((v) => {
          const sources = [];
          const cur = v.currentSrc || v.src || "";
          if (cur) sources.push(cur);
          v.querySelectorAll("source[src]").forEach((s) => {
            if (s.src && !sources.includes(s.src)) sources.push(s.src);
          });
          media.push({ tag: v.tagName.toLowerCase(), id: v.id || "", currentSrc: cur, sources: sources.slice(0, 6) });
        });
      } catch {
      }
      const frames = [];
      try {
        document.querySelectorAll("iframe[src]").forEach((f) => {
          try {
            frames.push(f.src);
          } catch {
          }
        });
      } catch {
      }
      return {
        url: location.href,
        title: document.title || "",
        html: fullHtml.slice(0, 8e5),
        htmlTruncated: fullHtml.length > 8e5,
        scripts,
        styleSheets,
        resources: resources.slice(0, 800),
        media: media.slice(0, 30),
        frames: frames.slice(0, 60)
      };
    }
    function elementInfo(selector) {
      let el = null;
      const sel = String(selector || "").trim();
      if (!sel) return { error: "selector \u4E0D\u80FD\u4E3A\u7A7A" };
      if (sel === "html") el = document.documentElement;
      else if (sel === "body") el = document.body;
      else if (sel === "document" || sel === "window") el = document.documentElement;
      else {
        try {
          el = document.querySelector(sel);
        } catch (e) {
          return { error: "\u65E0\u6548\u9009\u62E9\u5668: " + String(e?.message || e) };
        }
      }
      if (!el) return { error: `\u672A\u627E\u5230\u5339\u914D\u5143\u7D20\uFF1A${sel}` };
      let matchedCount = 1;
      if (sel !== "document" && sel !== "window" && sel !== "html" && sel !== "body") {
        try {
          matchedCount = document.querySelectorAll(sel).length;
        } catch {
        }
      }
      const attrs = {};
      for (const a of Array.from(el.attributes)) attrs[a.name] = a.value.slice(0, 300);
      const matchedRules = [];
      let blockedSheets = 0;
      let totalRulesChecked = 0;
      for (const sheet of Array.from(document.styleSheets)) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          blockedSheets++;
          continue;
        }
        for (const r of Array.from(rules)) {
          totalRulesChecked++;
          if (totalRulesChecked > 2e4) break;
          const consider = (rule, media) => {
            let hit = false;
            try {
              hit = el.matches(rule.selectorText);
            } catch {
              hit = false;
            }
            if (hit) matchedRules.push({ selector: rule.selectorText, decl: rule.style.cssText.slice(0, 400), href: sheet.href || "inline", media });
          };
          if (r instanceof CSSStyleRule) consider(r, "");
          else if (r instanceof CSSMediaRule && window.matchMedia(r.conditionText).matches) {
            for (const rr of Array.from(r.cssRules)) if (rr instanceof CSSStyleRule) consider(rr, r.conditionText);
          }
        }
      }
      const cs = getComputedStyle(el);
      const computed = {};
      for (const k of ["display", "position", "color", "background-color", "font-size", "width", "height", "margin", "padding", "z-index", "opacity", "visibility", "border-radius"]) {
        computed[k] = cs.getPropertyValue(k);
      }
      const inlineListeners = [];
      for (const a of Array.from(el.attributes)) {
        if (/^on[a-z]/.test(a.name)) inlineListeners.push(`${a.name}="${a.value.slice(0, 120)}"`);
      }
      return {
        tag: el.tagName.toLowerCase(),
        selector: buildSelector(el),
        matchedCount,
        attrs,
        outerHTML: el.outerHTML.slice(0, 3e3),
        text: (el.textContent || "").trim().slice(0, 300),
        matchedRules: matchedRules.slice(0, 40),
        matchedRulesTotal: matchedRules.length,
        blockedSheets,
        computed,
        inlineListeners
      };
    }
    function applyDomEdit(patchId, selector, mode, value) {
      let el = null;
      try {
        el = document.querySelector(selector);
      } catch (e) {
        return { ok: false, error: "\u65E0\u6548\u9009\u62E9\u5668: " + String(e?.message || e) };
      }
      if (!el) return { ok: false, error: `\u672A\u627E\u5230\u5339\u914D\u5143\u7D20\uFF1A${selector}` };
      const originalHtml = el.outerHTML;
      try {
        if (mode === "html") el.innerHTML = String(value);
        else if (mode === "text") el.textContent = String(value);
        else if (mode === "attrs") {
          const obj = typeof value === "string" ? JSON.parse(value) : value;
          for (const [k, v] of Object.entries(obj || {})) {
            if (v === null || v === "") el.removeAttribute(k);
            else el.setAttribute(k, String(v));
          }
        } else return { ok: false, error: "\u672A\u77E5 mode\uFF1A" + mode };
      } catch (e) {
        return { ok: false, error: String(e?.message || e) };
      }
      domBackup.set(patchId, { el, originalHtml });
      return { ok: true, originalHtml };
    }
    function revertDomEdit(patchId) {
      const b = domBackup.get(patchId);
      if (!b) return { ok: false, error: "\u6CA1\u6709\u627E\u5230\u8BE5\u6539\u52A8\u7684\u539F\u59CB\u5907\u4EFD\uFF08\u9875\u9762\u53EF\u80FD\u5DF2\u5237\u65B0\uFF09" };
      try {
        if (!b.el.isConnected) return { ok: false, error: "\u5143\u7D20\u5DF2\u88AB\u9875\u9762\u79FB\u9664\uFF0C\u65E0\u6CD5\u8FD8\u539F" };
        b.el.outerHTML = b.originalHtml;
        domBackup.delete(patchId);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e?.message || e) };
      }
    }
    function applyCssOverride(patchId, selector, declarations, important) {
      const styleId = "page-insight-style-" + patchId;
      let style = document.getElementById(styleId);
      if (!style) {
        style = document.createElement("style");
        style.id = styleId;
        style.setAttribute("data-page-insight", "1");
        (document.head || document.documentElement).appendChild(style);
      }
      let decls = String(declarations || "").trim();
      if (important) {
        decls = decls.replace(/;+$/, "").split(";").map((s) => s.trim()).filter(Boolean).map((s) => /!important/i.test(s) ? s : s + " !important").join("; ");
      }
      style.textContent = `${selector} { ${decls} }`;
      return { ok: true };
    }
    function revertCssOverride(patchId) {
      const el = document.getElementById("page-insight-style-" + patchId);
      if (el) el.remove();
      return { ok: true };
    }
    let pickerActive = false;
    let pickerCb = null;
    function startPicker() {
      return new Promise((resolve) => {
        if (pickerActive && pickerCb) {
          pickerCb({ cancelled: true });
          pickerCb = null;
          pickerActive = false;
        }
        pickerActive = true;
        pickerCb = resolve;
        const overlay = document.createElement("div");
        overlay.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #2f7cf6;background:rgba(47,124,246,0.14);border-radius:2px;box-sizing:border-box;";
        const label = document.createElement("div");
        label.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;background:#111827;color:#fff;font:12px/1.4 system-ui,sans-serif;padding:2px 6px;border-radius:3px;white-space:nowrap;";
        document.documentElement.appendChild(overlay);
        document.documentElement.appendChild(label);
        const move = (e) => {
          const t = document.elementFromPoint(e.clientX, e.clientY);
          if (!t || t === overlay || t === label) return;
          const r = t.getBoundingClientRect();
          overlay.style.left = r.left + "px";
          overlay.style.top = r.top + "px";
          overlay.style.width = Math.max(1, r.width) + "px";
          overlay.style.height = Math.max(1, r.height) + "px";
          label.style.left = Math.min(e.clientX + 12, window.innerWidth - 220) + "px";
          label.style.top = Math.min(e.clientY + 16, window.innerHeight - 30) + "px";
          label.textContent = t.tagName.toLowerCase() + (t.id ? "#" + t.id : "") + (t.classList.length ? "." + Array.from(t.classList).slice(0, 2).join(".") : "");
        };
        const cleanup = () => {
          document.removeEventListener("mousemove", move, true);
          document.removeEventListener("click", click, true);
          document.removeEventListener("keydown", key, true);
          overlay.remove();
          label.remove();
          pickerActive = false;
        };
        const click = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const t = e.target;
          const result = { selector: buildSelector(t), tag: t.tagName.toLowerCase() };
          cleanup();
          const cb = pickerCb;
          pickerCb = null;
          cb?.(result);
        };
        const key = (e) => {
          if (e.key === "Escape") {
            cleanup();
            const cb = pickerCb;
            pickerCb = null;
            cb?.({ cancelled: true });
          }
        };
        document.addEventListener("mousemove", move, true);
        document.addEventListener("click", click, true);
        document.addEventListener("keydown", key, true);
      });
    }
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg.cmd !== "string") return;
      try {
        switch (msg.cmd) {
          case "ping":
            sendResponse({ ok: true });
            break;
          case "collect":
            sendResponse(collect());
            break;
          case "elementInfo":
            sendResponse(elementInfo(msg.selector));
            break;
          case "applyDomEdit":
            sendResponse(applyDomEdit(msg.patchId, msg.selector, msg.mode, msg.value));
            break;
          case "revertDomEdit":
            sendResponse(revertDomEdit(msg.patchId));
            break;
          case "applyCssOverride":
            sendResponse(applyCssOverride(msg.patchId, msg.selector, msg.declarations, !!msg.important));
            break;
          case "revertCssOverride":
            sendResponse(revertCssOverride(msg.patchId));
            break;
          case "pick":
            startPicker().then(sendResponse);
            return true;
          case "piToggleDrawer":
            sendResponse(toggleDrawer(Number(msg.tabId) || 0));
            break;
          default:
            sendResponse({ error: "\u672A\u77E5\u6307\u4EE4: " + msg.cmd });
        }
      } catch (e) {
        sendResponse({ error: String(e?.message || e) });
      }
      return;
    });
    const downloadViaFrame = (frame, filename, text, requestId) => {
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          try {
            window.removeEventListener("message", onMsg);
          } catch {
          }
          clearTimeout(timer);
          resolve(ok);
        };
        const onMsg = (ev) => {
          if (ev.source !== frame.contentWindow) return;
          const r = ev.data;
          if (!r || r.__pi !== "extDownloadCsvResult" || r.requestId !== requestId) return;
          finish(!!r.ok);
        };
        window.addEventListener("message", onMsg);
        const timer = setTimeout(() => finish(false), 600);
        try {
          frame.contentWindow?.postMessage({ __pi: "extDownloadCsv", requestId, filename, text }, "*");
        } catch {
          finish(false);
        }
      });
    };
    window.addEventListener("message", (ev) => {
      if (ev.source !== window) return;
      const d = ev.data;
      if (!d || d.__pi !== "downloadRequest" || typeof d.filename !== "string" || typeof d.text !== "string") return;
      const requestId = String(d.requestId || "");
      const reply = (ok, error) => {
        try {
          window.postMessage({ __pi: "downloadResult", requestId, ok, error: error || "" }, "*");
        } catch {
        }
      };
      const viaBackground = () => {
        try {
          chrome.runtime.sendMessage({ cmd: "piDownloadCsv", filename: d.filename, text: d.text }, (resp) => {
            const le = chrome.runtime.lastError;
            if (le) {
              reply(false, String(le.message || le));
              return;
            }
            if (resp && resp.ok) reply(true);
            else reply(false, String(resp && resp.error || "\u540E\u53F0\u4E0B\u8F7D\u5931\u8D25"));
          });
        } catch (e) {
          reply(false, String(e && e.message || e));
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
})();
