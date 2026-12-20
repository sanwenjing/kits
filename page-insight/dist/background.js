"use strict";
(() => {
  // src/engine/pageRuntime.ts
  function pageScriptMain(id, code, meta, dryRun) {
    const g = window;
    const m = meta || {};
    const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
    function decodeEntities(s) {
      return String(s || "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (mm, cd) => {
        if (cd[0] === "#") {
          const n = cd[1] === "x" || cd[1] === "X" ? parseInt(cd.slice(2), 16) : parseInt(cd.slice(1), 10);
          if (Number.isFinite(n) && n > 0 && n <= 1114111) {
            try {
              return String.fromCodePoint(n);
            } catch {
              return mm;
            }
          }
          return mm;
        }
        const v = ENT[cd.toLowerCase()];
        return v != null ? v : mm;
      });
    }
    function pickAttr(attrs, name) {
      const re = new RegExp("\\b" + name + `\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i");
      const mm = re.exec(attrs);
      if (!mm) return "";
      return decodeEntities(mm[1] ?? mm[2] ?? mm[3] ?? "");
    }
    function extractLinks(html, baseUrl) {
      const base = baseUrl || location.href;
      const out = [];
      const index = /* @__PURE__ */ Object.create(null);
      const text = String(html || "");
      const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
      let mm;
      while ((mm = re.exec(text)) !== null) {
        const attrs = mm[1] || "";
        const inner = mm[2] || "";
        const href = pickAttr(attrs, "href").trim();
        if (!href || /^(javascript:|#|mailto:|tel:|data:)/i.test(href)) continue;
        let u;
        try {
          u = new URL(href, base);
        } catch {
          continue;
        }
        if (u.protocol !== "http:" && u.protocol !== "https:") continue;
        u.hash = "";
        const url = u.href;
        let label = decodeEntities(inner.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
        if (!label) label = pickAttr(inner, "alt").trim() || pickAttr(attrs, "title").trim();
        label = label.slice(0, 60);
        if (index[url] == null) {
          index[url] = out.length;
          out.push({ url, text: label });
        } else if (label && label.length > (out[index[url]].text || "").length) {
          out[index[url]].text = label;
        }
        if (out.length >= 800) break;
      }
      return out;
    }
    function extractTitle(html) {
      const mm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ""));
      return mm ? decodeEntities(mm[1]).replace(/\s+/g, " ").trim().slice(0, 80) : "";
    }
    function scanM3u8(html, baseUrl) {
      const base = baseUrl || location.href;
      const text = String(html || "").replace(/\\\//g, "/").replace(/\\u002[fF]/g, "/").replace(/&amp;/g, "&");
      const out = [];
      const add = (raw) => {
        let s = String(raw || "").trim().replace(/[),;\]}'"<>]+$/g, "");
        if (!s) return;
        if (s.startsWith("//")) s = "https:" + s;
        else if (s.startsWith("/")) {
          try {
            s = new URL(s, base).href;
          } catch {
            return;
          }
        }
        if (!/^https?:\/\//i.test(s)) return;
        if (!/\.m3u8(\?|$)/i.test(s)) return;
        if (!out.includes(s)) out.push(s);
      };
      const abs = /(?:https?:)?\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi;
      let mm;
      while ((mm = abs.exec(text)) !== null) {
        add(mm[0]);
        if (out.length >= 12) break;
      }
      if (!out.length) {
        const rel = /["'(]\s*(\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?)/gi;
        while ((mm = rel.exec(text)) !== null) {
          add(mm[1]);
          if (out.length >= 12) break;
        }
      }
      return out.slice(0, 6);
    }
    const MAX_DRAMAS = 60;
    const MAX_LINES_PER_DRAMA = 12;
    const MAX_EPS_PER_LINE = 500;
    const MAX_TOTAL_EPS = 4e3;
    const MAX_LEGACY_ITEMS = 200;
    const INDENT = "\u3000\u3000";
    const EPISODE_TITLE_RE = /^第?\s*[0-9零一二三四五六七八九十百]+\s*[集话期回]/;
    function pad2(n) {
      return n < 10 ? "0" + n : String(n);
    }
    function str(v) {
      return v == null ? "" : String(v).trim();
    }
    function normalizeResult(raw) {
      let arr = raw;
      let note = "";
      if (raw && !Array.isArray(raw) && typeof raw === "object") {
        if (typeof raw.note === "string") note = raw.note.trim().slice(0, 500);
        if (Array.isArray(raw.dramas)) arr = raw.dramas;
        else if (Array.isArray(raw.items)) arr = raw.items;
        else if (Array.isArray(raw.result)) arr = raw.result;
      }
      if (typeof raw === "string") arr = [raw];
      const dramas = [];
      const legacyItems = [];
      let legacyRaw = false;
      let totalEps = 0;
      const parseEpisodes = (list) => {
        const out = [];
        if (!Array.isArray(list)) return out;
        for (const ep of list) {
          if (out.length >= MAX_EPS_PER_LINE || totalEps >= MAX_TOTAL_EPS) break;
          let title = "";
          let url = "";
          if (typeof ep === "string") {
            url = ep.trim();
          } else if (ep && typeof ep === "object") {
            title = str(ep.title ?? ep.name ?? ep.label ?? ep.ep ?? ep.episode).slice(0, 60);
            url = str(ep.url ?? ep.m3u8 ?? ep.src ?? ep.link ?? ep.href);
            if (!url && Array.isArray(ep.urls) && ep.urls.length) url = str(ep.urls[0]);
          }
          if (!url) continue;
          if (!title) title = "\u7B2C" + pad2(out.length + 1) + "\u96C6";
          out.push({ title, url: url.slice(0, 2e3) });
          totalEps++;
        }
        return out;
      };
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (dramas.length >= MAX_DRAMAS) break;
          if (typeof it === "string") {
            if (legacyItems.length < MAX_LEGACY_ITEMS) legacyItems.push({ title: "", urls: [it.trim()].filter(Boolean) });
            legacyRaw = true;
            continue;
          }
          if (!it || typeof it !== "object") continue;
          const title = str(it.title ?? it.name ?? it.label).slice(0, 120);
          let rawLines = null;
          if (Array.isArray(it.lines)) rawLines = it.lines;
          else if (Array.isArray(it.episodes)) rawLines = [{ name: "", episodes: it.episodes }];
          if (rawLines) {
            const lines = [];
            const usedNames = /* @__PURE__ */ Object.create(null);
            for (const ln of rawLines) {
              if (lines.length >= MAX_LINES_PER_DRAMA || totalEps >= MAX_TOTAL_EPS) break;
              if (!ln || typeof ln !== "object") continue;
              let name = str(ln.name ?? ln.title ?? ln.label).slice(0, 40);
              if (!name) name = "\u7EBF\u8DEF" + (lines.length + 1);
              if (usedNames[name]) {
                usedNames[name]++;
                name = name + " (" + usedNames[name] + ")";
              } else {
                usedNames[name] = 1;
              }
              lines.push({ name, episodes: parseEpisodes(ln.episodes) });
            }
            dramas.push({ title, lines });
            continue;
          }
          legacyRaw = true;
          if (legacyItems.length >= MAX_LEGACY_ITEMS) continue;
          let urls = [];
          if (Array.isArray(it.urls)) urls = it.urls.map((x) => str(x)).filter(Boolean);
          else if (typeof it.url === "string") urls = [it.url.trim()].filter(Boolean);
          else if (typeof it.m3u8 === "string") urls = [it.m3u8.trim()].filter(Boolean);
          const itNote = typeof it.note === "string" && it.note.trim() ? it.note.trim().slice(0, 200) : "";
          if (!title && !urls.length && !itNote) continue;
          const dedup = [];
          for (const u of urls) if (!dedup.includes(u)) dedup.push(u);
          const item = { title, urls: dedup.slice(0, 12) };
          if (itNote) item.note = itNote;
          legacyItems.push(item);
        }
      }
      let lineCount = 0;
      let epCount = 0;
      for (const d of dramas) {
        lineCount += d.lines.length;
        for (const l of d.lines) epCount += l.episodes.length;
      }
      return {
        dramas,
        legacyItems,
        isLegacy: dramas.length === 0 && legacyRaw,
        counts: { dramas: dramas.length, lines: lineCount, episodes: epCount },
        note
      };
    }
    function validateResult(res) {
      const errs = [];
      if (res.isLegacy) {
        errs.push('\u8FD4\u56DE\u7684\u662F\u65E7\u7248\u6241\u5E73\u7ED3\u6784\uFF08{ title, urls: [...] }\uFF09\u3002\u73B0\u5728\u5FC5\u987B\u8FD4\u56DE\u300C\u7247\u540D \u2192 \u7EBF\u8DEF \u2192 \u96C6\u300D\u4E09\u5C42\uFF1Areturn [{ title: "\u7247\u540D", lines: [{ name: "\u7EBF\u8DEF1", episodes: [{ title: "\u7B2C01\u96C6", url: "https://.../index.m3u8" }] }] }]');
        return errs;
      }
      if (!res.dramas.length) {
        errs.push('run() \u6CA1\u6709\u8FD4\u56DE\u4EFB\u4F55\u5267\u96C6\u6570\u636E\uFF08\u9700\u8981 return [{ title: "\u7247\u540D", lines: [...] }] \u975E\u7A7A\u6570\u7EC4\uFF09');
        return errs;
      }
      if (res.legacyItems.length) {
        errs.push("\u7ED3\u679C\u91CC\u6DF7\u6709\u65E7\u7248\u6241\u5E73\u9879\uFF08{ title, urls }\uFF09\uFF1B\u6240\u6709\u7ED3\u679C\u90FD\u8981\u7EDF\u4E00\u6210 { title: \u7247\u540D, lines: [{ name, episodes: [{ title, url }] }] }");
      }
      res.dramas.forEach((d, di) => {
        if (errs.length >= 6) return;
        const label = d.title ? "\u300A" + d.title + "\u300B" : "\u7B2C " + (di + 1) + " \u90E8";
        if (!d.title) {
          errs.push("\u7B2C " + (di + 1) + " \u90E8\u7F3A\u5C11\u7247\u540D\uFF1A\u6700\u5916\u5C42 title \u5FC5\u987B\u662F\u7247\u540D");
        } else if (EPISODE_TITLE_RE.test(d.title)) {
          errs.push(label + " \u7684 title\u300C" + d.title + "\u300D\u50CF\u96C6\u540D\u800C\u4E0D\u662F\u7247\u540D\uFF1A\u6700\u5916\u5C42 title \u8981\u5199\u7247\u540D\uFF0C\u96C6\u540D\u5199\u8FDB episodes[].title");
        } else if (/^https?:\/\//i.test(d.title)) {
          errs.push(label + " \u7684 title \u662F\u7F51\u5740\uFF0C\u4E0D\u662F\u7247\u540D");
        }
        if (!d.lines.length) {
          errs.push(label + ' \u6CA1\u6709 lines\uFF08\u7EBF\u8DEF\uFF09\uFF1A\u81F3\u5C11\u8981\u6709 [{ name: "\u7EBF\u8DEF1", episodes: [...] }]');
          return;
        }
        d.lines.forEach((l) => {
          if (errs.length >= 6) return;
          if (!l.episodes.length) errs.push(label + " \u7684\u300C" + l.name + "\u300D\u6CA1\u6709\u4EFB\u4F55\u6709\u6548\u5267\u96C6\uFF08episodes \u4E3A\u7A7A\uFF0C\u6216\u6BCF\u96C6\u7F3A url\uFF09");
        });
      });
      return errs;
    }
    function buildTreeText(dramas) {
      return dramas.map((d) => {
        const rows = [d.title];
        for (const l of d.lines) {
          rows.push("  " + l.name);
          for (const e of l.episodes) rows.push("    " + e.title + "  " + e.url);
        }
        return rows.join("\n");
      }).join("\n\n");
    }
    function csvCell(v) {
      const s = String(v == null ? "" : v);
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function buildCsv(dramas) {
      const rows = [["\u76EE\u5F55", "\u5730\u5740"]];
      for (const d of dramas) {
        rows.push([d.title, ""]);
        for (const l of d.lines) {
          rows.push([INDENT + l.name, ""]);
          for (const e of l.episodes) rows.push([INDENT + INDENT + e.title, e.url]);
        }
      }
      return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
    }
    function csvFileName(dramas) {
      const d = /* @__PURE__ */ new Date();
      const ymd = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
      const clean = (s) => String(s || "").replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 30);
      const first = clean(dramas && dramas[0] ? dramas[0].title : "") || "\u7ED3\u679C";
      const name = dramas.length > 1 ? first + "\u7B49" + dramas.length + "\u90E8" : first;
      return "M3U8-" + name + "-" + ymd + ".csv";
    }
    const logs = [];
    const fetchCache = /* @__PURE__ */ Object.create(null);
    let progressSink = () => {
    };
    function fetchHtml(u) {
      const url = String(u || "");
      if (!url) return Promise.resolve(null);
      const cached = fetchCache[url];
      if (cached) return cached;
      const p = (async () => {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 15e3);
          const r = await fetch(url, { credentials: "include", signal: ctrl.signal });
          clearTimeout(timer);
          if (!r.ok) return null;
          const t = await r.text();
          return t.slice(0, 8e5);
        } catch {
          return null;
        }
      })();
      fetchCache[url] = p;
      return p;
    }
    async function mapLimit(list, limit, fn) {
      const arr = Array.isArray(list) ? list : [];
      const n = Math.max(1, Math.min(12, Math.floor(Number(limit) || 4)));
      const out = new Array(arr.length);
      let next = 0;
      const workers = [];
      for (let w = 0; w < Math.min(n, arr.length); w++) {
        workers.push((async () => {
          for (; ; ) {
            const i = next++;
            if (i >= arr.length) return;
            try {
              out[i] = await fn(arr[i], i);
            } catch {
              out[i] = void 0;
            }
          }
        })());
      }
      await Promise.all(workers);
      return out;
    }
    const ctx = {
      url: location.href,
      title: document.title,
      // true=当前是「试跑」（有 120 秒超时）：脚本应收敛到前 1–2 部/前几集快速验证规律与结构；false=用户点按钮正式全量运行
      isTest: dryRun,
      log: (msg) => {
        try {
          const s = typeof msg === "string" ? msg : JSON.stringify(msg);
          logs.push(String(s).slice(0, 300));
          if (logs.length > 50) logs.shift();
        } catch {
        }
      },
      sleep: (ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(6e4, Number(ms) || 0)))),
      progress: (done, total, text) => {
        try {
          progressSink(Number(done) || 0, Number(total) || 0, text == null ? "" : String(text));
        } catch {
        }
      },
      fetchHtml,
      extractLinks,
      extractTitle,
      scanM3u8,
      mapLimit
    };
    return (async () => {
      let def = null;
      try {
        const register = (d) => {
          def = d;
        };
        const geval = eval;
        geval("(function(piScript){\n" + code + "\n})")(register);
      } catch (e) {
        return { ok: false, error: "\u811A\u672C\u8BED\u6CD5/\u6267\u884C\u51FA\u9519\uFF1A" + String(e && e.message || e) };
      }
      if (!def || typeof def !== "object") return { ok: false, error: "\u811A\u672C\u6CA1\u6709\u8C03\u7528 piScript({...}) \u6CE8\u518C" };
      if (typeof def.run !== "function") return { ok: false, error: "piScript({...}) \u91CC\u7F3A\u5C11 async run(ctx) \u51FD\u6570" };
      const title = String(def.title || m.name || "\u9875\u9762\u5C0F\u5DE5\u5177").slice(0, 80);
      const buttonLabel = String(def.button || m.button || title || "\u8FD0\u884C").slice(0, 16);
      if (dryRun) {
        const t0 = Date.now();
        try {
          const raw = await def.run(ctx);
          const res = normalizeResult(raw);
          const tookMs = Date.now() - t0;
          const errs = validateResult(res);
          if (errs.length) {
            return {
              ok: false,
              error: "\u7ED3\u679C\u7ED3\u6784\u4E0D\u7B26\u5408\u8981\u6C42\uFF1A" + errs.join("\uFF1B"),
              count: res.counts.episodes,
              counts: res.counts,
              legacy: res.isLegacy,
              legacyItems: res.isLegacy ? res.legacyItems.slice(0, 20) : void 0,
              tookMs,
              logs: logs.slice(-10)
            };
          }
          return {
            ok: true,
            count: res.counts.episodes,
            counts: res.counts,
            dramas: res.dramas,
            note: res.note || void 0,
            tookMs,
            logs: logs.slice(-10)
          };
        } catch (e) {
          return { ok: false, error: String(e && e.message || e), tookMs: Date.now() - t0, logs: logs.slice(-10) };
        }
      }
      const mounted = g.__PI_SCRIPT_MOUNTED__ = g.__PI_SCRIPT_MOUNTED__ || {};
      const prev = mounted[id];
      if (prev && prev.host && prev.host.parentNode) {
        try {
          prev.host.parentNode.removeChild(prev.host);
        } catch {
        }
      }
      const host = document.createElement("div");
      host.setAttribute("data-pi-script", id);
      host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483646;";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = [
        '.pi-fab{display:inline-flex;align-items:center;gap:6px;border:none;border-radius:999px;padding:10px 16px;background:#2563eb;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;font-weight:600;line-height:1;cursor:pointer;box-shadow:0 6px 20px rgba(37,99,235,.35);}',
        ".pi-fab:hover{background:#1d4ed8;}",
        '.pi-panel{width:390px;max-width:calc(100vw - 32px);max-height:64vh;display:none;flex-direction:column;margin-bottom:10px;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 40px rgba(15,23,42,.25);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;line-height:1.5;overflow:hidden;}',
        ".pi-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid #e2e8f0;background:#f8fafc;}",
        ".pi-title{font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".pi-x{border:none;background:none;font-size:18px;line-height:1;color:#64748b;cursor:pointer;padding:0 2px;}",
        ".pi-status{padding:7px 12px;font-size:12px;color:#475569;background:#fff;}",
        ".pi-status.ok{color:#15803d;}",
        ".pi-status.err{color:#b91c1c;white-space:pre-wrap;word-break:break-word;}",
        ".pi-list{flex:1;overflow:auto;padding:0 10px 8px;display:flex;flex-direction:column;gap:6px;}",
        ".pi-list:empty{display:none;}",
        ".pi-drama{border:1px solid #e2e8f0;border-radius:9px;background:#f8fafc;}",
        ".pi-drama>summary{list-style:none;display:flex;align-items:center;gap:6px;padding:7px 8px;cursor:pointer;user-select:none;}",
        ".pi-drama>summary::-webkit-details-marker{display:none;}",
        '.pi-drama>summary::before{content:"\u25B8";flex:none;color:#64748b;font-size:11px;width:10px;}',
        '.pi-drama[open]>summary::before{content:"\u25BE";}',
        ".pi-drama-title{font-weight:700;font-size:12.5px;color:#0f172a;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".pi-drama-meta{flex:none;font-size:11px;color:#64748b;}",
        ".pi-lines{padding:0 8px 6px 10px;display:flex;flex-direction:column;gap:4px;}",
        ".pi-line{border-left:2px solid #dbeafe;padding-left:6px;margin-left:3px;}",
        ".pi-line>summary{list-style:none;display:flex;align-items:center;gap:5px;padding:3px 2px;cursor:pointer;user-select:none;}",
        ".pi-line>summary::-webkit-details-marker{display:none;}",
        '.pi-line>summary::before{content:"\u25B8";flex:none;color:#64748b;font-size:10px;width:9px;}',
        '.pi-line[open]>summary::before{content:"\u25BE";}',
        ".pi-line-name{font-weight:600;font-size:12px;color:#334155;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".pi-line-meta{flex:none;font-size:11px;color:#94a3b8;}",
        ".pi-line-copy{flex:none;border:1px solid #cbd5e1;background:#fff;color:#2563eb;border-radius:999px;padding:1px 8px;font-family:inherit;font-size:11px;line-height:1.5;cursor:pointer;}",
        ".pi-line-copy:hover{background:#eff6ff;border-color:#93c5fd;}",
        ".pi-eps{margin:1px 0 3px 4px;padding-left:8px;border-left:1px dashed #e2e8f0;display:flex;flex-direction:column;}",
        ".pi-ep{display:flex;align-items:center;gap:6px;padding:2px 5px;border-radius:6px;cursor:pointer;}",
        ".pi-ep:hover{background:#eff6ff;}",
        ".pi-ep-title{flex:none;min-width:46px;font-weight:600;font-size:11.5px;color:#0f172a;}",
        ".pi-ep-url{flex:1;min-width:0;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:#2563eb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
        ".pi-ep-ok{display:none;flex:none;font-size:10.5px;color:#15803d;font-weight:600;}",
        ".pi-ep.copied .pi-ep-ok{display:inline;}",
        ".pi-ep.copied{background:#f0fdf4;}",
        ".pi-note{font-size:11px;color:#64748b;margin-top:2px;white-space:pre-wrap;}",
        ".pi-legacy-warn{font-size:12px;line-height:1.55;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 8px;}",
        ".pi-item{border:1px solid #e2e8f0;border-radius:8px;padding:5px 7px;background:#f8fafc;}",
        ".pi-item-title{font-weight:600;font-size:12px;color:#0f172a;margin-bottom:2px;}",
        ".pi-url{display:block;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;line-height:1.45;color:#2563eb;word-break:break-all;text-decoration:none;}",
        ".pi-foot{display:flex;gap:6px;padding:8px 10px;border-top:1px solid #e2e8f0;background:#f8fafc;}",
        ".pi-btn{flex:1;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:7px;padding:5px 6px;font-family:inherit;font-size:12px;line-height:1.2;cursor:pointer;white-space:nowrap;}",
        ".pi-btn:hover:not(:disabled){background:#f1f5f9;}",
        ".pi-btn:disabled{opacity:.45;cursor:not-allowed;}",
        ".pi-primary{background:#2563eb;border-color:#2563eb;color:#fff;}",
        ".pi-primary:hover:not(:disabled){background:#1d4ed8;}"
      ].join("\n");
      const panel = document.createElement("div");
      panel.className = "pi-panel";
      const head = document.createElement("div");
      head.className = "pi-head";
      const hTitle = document.createElement("div");
      hTitle.className = "pi-title";
      hTitle.textContent = title;
      const closeBtn = document.createElement("button");
      closeBtn.className = "pi-x";
      closeBtn.type = "button";
      closeBtn.title = "\u6536\u8D77";
      closeBtn.textContent = "\xD7";
      head.appendChild(hTitle);
      head.appendChild(closeBtn);
      const statusEl = document.createElement("div");
      statusEl.className = "pi-status";
      statusEl.textContent = "\u70B9\u300C" + buttonLabel + "\u300D\u5F00\u59CB";
      const listEl = document.createElement("div");
      listEl.className = "pi-list";
      const foot = document.createElement("div");
      foot.className = "pi-foot";
      const copyBtn = document.createElement("button");
      copyBtn.className = "pi-btn pi-copy-all";
      copyBtn.type = "button";
      copyBtn.textContent = "\u590D\u5236\u5168\u90E8";
      copyBtn.disabled = true;
      const exportBtn = document.createElement("button");
      exportBtn.className = "pi-btn pi-export";
      exportBtn.type = "button";
      exportBtn.textContent = "\u5BFC\u51FA CSV";
      exportBtn.disabled = true;
      const runBtn = document.createElement("button");
      runBtn.className = "pi-btn pi-primary pi-run";
      runBtn.type = "button";
      runBtn.textContent = "\u91CD\u65B0\u8FD0\u884C";
      foot.appendChild(copyBtn);
      foot.appendChild(exportBtn);
      foot.appendChild(runBtn);
      panel.appendChild(head);
      panel.appendChild(statusEl);
      panel.appendChild(listEl);
      panel.appendChild(foot);
      const fab = document.createElement("button");
      fab.className = "pi-fab";
      fab.type = "button";
      fab.textContent = buttonLabel;
      shadow.appendChild(style);
      shadow.appendChild(panel);
      shadow.appendChild(fab);
      (document.body || document.documentElement).appendChild(host);
      mounted[id] = { host, title };
      let running = false;
      let started = false;
      let currentDramas = [];
      let legacyUrls = [];
      const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
      };
      const setStatus = (text, cls) => {
        statusEl.textContent = text;
        statusEl.className = "pi-status" + (cls ? " " + cls : "");
      };
      const fallbackCopy = (text, done) => {
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.cssText = "position:fixed;left:-9999px;top:0;";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
          done();
        } catch {
        }
      };
      const copyText = (text, done) => {
        const fin = () => {
          try {
            done();
          } catch {
          }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(fin, () => fallbackCopy(text, fin));
          } else fallbackCopy(text, fin);
        } catch {
          fallbackCopy(text, fin);
        }
      };
      const flashLabel = (btn, text, restore) => {
        btn.textContent = text;
        setTimeout(() => {
          try {
            btn.textContent = restore;
          } catch {
          }
        }, 1500);
      };
      const downloadByAnchor = (filename, text, mime) => {
        try {
          const blob = new Blob([text], { type: mime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          a.style.display = "none";
          (document.body || document.documentElement).appendChild(a);
          a.click();
          setTimeout(() => {
            try {
              a.remove();
            } catch {
            }
            try {
              URL.revokeObjectURL(url);
            } catch {
            }
          }, 1500);
          return true;
        } catch {
          return false;
        }
      };
      const downloadText = (filename, text, mime) => {
        return new Promise((resolve) => {
          const requestId = "pi-dl-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
          let done = false;
          let timer = 0;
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
            if (ev.source !== window) return;
            const d = ev.data;
            if (!d || d.__pi !== "downloadResult" || d.requestId !== requestId) return;
            if (d.ok) finish(true);
            else finish(downloadByAnchor(filename, text, mime));
          };
          try {
            window.addEventListener("message", onMsg);
          } catch {
          }
          timer = setTimeout(() => finish(downloadByAnchor(filename, text, mime)), 2500);
          try {
            window.postMessage({ __pi: "downloadRequest", requestId, filename, text, mime }, "*");
          } catch {
            finish(downloadByAnchor(filename, text, mime));
          }
        });
      };
      const renderLegacy = (res) => {
        legacyUrls = [];
        const warn = el("div", "pi-legacy-warn", "\u26A0 \u8FD9\u662F\u65E7\u7248\u5C0F\u5DE5\u5177\u7684\u8F93\u51FA\uFF08\u6241\u5E73\u7684\u201C\u6807\u9898 + \u82E5\u5E72\u5730\u5740\u201D\uFF0C\u6CA1\u6709 \u7247\u540D \u2192 \u7EBF\u8DEF \u2192 \u96C6 \u7ED3\u6784\uFF09\u3002\u56DE\u5230\u300C\u9875\u9762\u6D1E\u5BDF\u300D\u5BF9\u6A21\u578B\u8BF4\u201C\u6309\u65B0\u7ED3\u6784\u91CD\u65B0\u751F\u6210\u5C0F\u5DE5\u5177\u201D\u3002");
        warn.setAttribute("data-pi-legacy", "1");
        listEl.appendChild(warn);
        for (const it of res.legacyItems) {
          const row = el("div", "pi-item");
          if (it.title) row.appendChild(el("div", "pi-item-title", it.title));
          for (const u of it.urls) {
            legacyUrls.push(u);
            const a = document.createElement("a");
            a.className = "pi-url";
            a.href = u;
            a.target = "_blank";
            a.rel = "noreferrer";
            a.textContent = u;
            row.appendChild(a);
          }
          if (it.note) row.appendChild(el("div", "pi-note", it.note));
          listEl.appendChild(row);
        }
        if (res.note) listEl.appendChild(el("div", "pi-note", res.note));
        copyBtn.disabled = legacyUrls.length === 0;
        exportBtn.disabled = true;
      };
      const renderResult = (res) => {
        listEl.textContent = "";
        currentDramas = [];
        legacyUrls = [];
        copyBtn.disabled = true;
        exportBtn.disabled = true;
        if (res.isLegacy) {
          renderLegacy(res);
          return;
        }
        currentDramas = res.dramas;
        res.dramas.forEach((d, di) => {
          const dEl = document.createElement("details");
          dEl.className = "pi-drama";
          dEl.open = di === 0;
          let epsTotal = 0;
          for (const l of d.lines) epsTotal += l.episodes.length;
          const dSum = document.createElement("summary");
          dSum.appendChild(el("span", "pi-drama-title", d.title));
          dSum.appendChild(el("span", "pi-drama-meta", d.lines.length + " \u6761\u7EBF\u8DEF \xB7 " + epsTotal + " \u96C6"));
          dEl.appendChild(dSum);
          const linesEl = el("div", "pi-lines");
          d.lines.forEach((l, li) => {
            const lEl = document.createElement("details");
            lEl.className = "pi-line";
            lEl.open = di === 0 && li === 0;
            const lSum = document.createElement("summary");
            lSum.appendChild(el("span", "pi-line-name", l.name));
            lSum.appendChild(el("span", "pi-line-meta", l.episodes.length + " \u96C6"));
            const lCopy = document.createElement("button");
            lCopy.className = "pi-line-copy";
            lCopy.type = "button";
            lCopy.textContent = "\u590D\u5236\u672C\u7EBF\u8DEF\u5730\u5740";
            lCopy.addEventListener("click", (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const text = l.episodes.map((e) => e.url).join("\n");
              copyText(text, () => flashLabel(lCopy, "\u5DF2\u590D\u5236 \u2713", "\u590D\u5236\u672C\u7EBF\u8DEF\u5730\u5740"));
            });
            lSum.appendChild(lCopy);
            lEl.appendChild(lSum);
            const epsEl = el("div", "pi-eps");
            for (const e of l.episodes) {
              const epEl = el("div", "pi-ep");
              epEl.setAttribute("data-url", e.url);
              epEl.title = "\u70B9\u51FB\u590D\u5236\u8FD9\u4E00\u96C6\u7684\u5730\u5740\uFF1A" + e.url;
              epEl.appendChild(el("span", "pi-ep-title", e.title));
              epEl.appendChild(el("span", "pi-ep-url", e.url));
              epEl.appendChild(el("span", "pi-ep-ok", "\u5DF2\u590D\u5236 \u2713"));
              epEl.addEventListener("click", () => {
                copyText(e.url, () => {
                  epEl.classList.add("copied");
                  setTimeout(() => {
                    try {
                      epEl.classList.remove("copied");
                    } catch {
                    }
                  }, 1200);
                });
              });
              epsEl.appendChild(epEl);
            }
            lEl.appendChild(epsEl);
            linesEl.appendChild(lEl);
          });
          dEl.appendChild(linesEl);
          listEl.appendChild(dEl);
        });
        if (res.note) listEl.appendChild(el("div", "pi-note", res.note));
        copyBtn.disabled = res.counts.episodes === 0;
        exportBtn.disabled = res.counts.episodes === 0;
      };
      const doRun = async () => {
        if (running) return;
        running = true;
        runBtn.disabled = true;
        copyBtn.disabled = true;
        exportBtn.disabled = true;
        listEl.textContent = "";
        setStatus("\u8FD0\u884C\u4E2D\u2026", "");
        const t0 = Date.now();
        progressSink = (done, total, txt) => {
          setStatus("\u8FD0\u884C\u4E2D " + (total ? done + "/" + total : String(done)) + (txt ? " \xB7 " + txt : ""), "");
        };
        try {
          const raw = await def.run(ctx);
          const res = normalizeResult(raw);
          renderResult(res);
          const sec = ((Date.now() - t0) / 1e3).toFixed(1) + "s";
          if (res.isLegacy) {
            let n = 0;
            for (const it of res.legacyItems) n += it.urls.length;
            setStatus("\u5B8C\u6210\uFF08\u65E7\u7248\u811A\u672C\uFF0C\u65E0\u7EBF\u8DEF/\u5206\u96C6\u7ED3\u6784\uFF09\uFF1A" + n + " \u4E2A\u5730\u5740 \xB7 " + sec, "ok");
          } else {
            const c = res.counts;
            setStatus("\u5B8C\u6210\uFF1A" + c.dramas + " \u90E8\u5267 \xB7 " + c.lines + " \u6761\u7EBF\u8DEF \xB7 " + c.episodes + " \u96C6 \xB7 " + sec, "ok");
          }
        } catch (e) {
          setStatus("\u51FA\u9519\uFF1A" + String(e && e.message || e), "err");
        } finally {
          running = false;
          runBtn.disabled = false;
        }
      };
      fab.addEventListener("click", () => {
        const open = panel.style.display === "flex";
        if (open) {
          panel.style.display = "none";
          return;
        }
        panel.style.display = "flex";
        if (!started) {
          started = true;
          void doRun();
        }
      });
      closeBtn.addEventListener("click", () => {
        panel.style.display = "none";
      });
      runBtn.addEventListener("click", () => {
        void doRun();
      });
      copyBtn.addEventListener("click", () => {
        const text = currentDramas.length ? buildTreeText(currentDramas) : legacyUrls.join("\n");
        if (!text) return;
        copyText(text, () => flashLabel(copyBtn, "\u5DF2\u590D\u5236 \u2713", "\u590D\u5236\u5168\u90E8"));
      });
      exportBtn.addEventListener("click", () => {
        if (!currentDramas.length || exportBtn.disabled) return;
        exportBtn.disabled = true;
        exportBtn.textContent = "\u5BFC\u51FA\u4E2D\u2026";
        void downloadText(csvFileName(currentDramas), buildCsv(currentDramas), "text/csv;charset=utf-8").then((ok) => {
          exportBtn.disabled = false;
          flashLabel(exportBtn, ok ? "\u5DF2\u5BFC\u51FA \u2713" : "\u5BFC\u51FA\u5931\u8D25", "\u5BFC\u51FA CSV");
        });
      });
      return { ok: true, mounted: true, id, title, button: buttonLabel };
    })();
  }

  // src/shared/pageScripts.ts
  function normalizeHost(raw) {
    let s = String(raw || "").trim().toLowerCase();
    if (!s) return "";
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
    s = s.split("/")[0].split("?")[0].split("#")[0];
    if (s.startsWith("*.")) s = s.slice(2);
    s = s.replace(/:\d+$/, "");
    if (!s || !/^[a-z0-9.-]+$/.test(s) || s.startsWith(".") || s.endsWith(".") || s.includes("..")) return "";
    return s;
  }
  function matchesPageScript(rec, url) {
    if (!rec) return false;
    let u;
    try {
      u = new URL(String(url || ""));
    } catch {
      return false;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = normalizeHost(rec.host || "");
    if (!host) return false;
    const hn = u.hostname.toLowerCase();
    if (hn !== host && !hn.endsWith("." + host)) return false;
    const pr = String(rec.pathRegex || "").trim();
    if (pr) {
      try {
        if (!new RegExp(pr).test(u.pathname)) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  // src/background/index.ts
  var sp = chrome.sidePanel;
  var PANEL_KEY = "piPanelWin";
  var DIAG_KEY = "piDrawerDiag";
  function sanitizeCsvName(name) {
    let n = String(name || "page-insight.csv").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
    if (!n) n = "page-insight.csv";
    if (!/\.csv$/i.test(n)) n += ".csv";
    if (n.length > 120) n = n.slice(0, 116) + ".csv";
    return n;
  }
  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    const chunk = 32768;
    for (let i = 0; i < bytes.length; i += chunk) {
      const sub = bytes.subarray(i, i + chunk);
      let s = "";
      for (let j = 0; j < sub.length; j++) s += String.fromCharCode(sub[j]);
      binary += s;
    }
    return btoa(binary);
  }
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.cmd === "piSwFetch") {
      const url = String(msg.url || "");
      if (!/^https?:\/\//i.test(url)) {
        sendResponse({ ok: false, error: "\u65E0\u6548\u7684\u8BF7\u6C42\u5730\u5740" });
        return;
      }
      const timeoutMs = Math.max(1e3, Number(msg.timeoutMs) || 24e4);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const method = String(msg.method || "GET").toUpperCase();
      const headers = msg.headers && typeof msg.headers === "object" ? msg.headers : {};
      const body = typeof msg.body === "string" ? msg.body : void 0;
      fetch(url, { method, headers, body, signal: ctrl.signal, credentials: "omit" }).then(async (resp) => {
        const text = await resp.text();
        sendResponse({ ok: true, status: resp.status, statusText: resp.statusText, text });
      }).catch((e) => {
        if (e && e.name === "AbortError") sendResponse({ ok: false, timeout: true, error: `\u8BF7\u6C42\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)} \u79D2\uFF09` });
        else sendResponse({ ok: false, error: String(e && e.message || e) });
      }).finally(() => clearTimeout(timer));
      return true;
    }
    if (msg.cmd === "piDownloadCsv") {
      const filename = sanitizeCsvName(msg.filename);
      const text = String(msg.text == null ? "" : msg.text);
      const dataUrl = "data:text/csv;charset=utf-8;base64," + utf8ToBase64(text);
      const testApi = globalThis.__piTest;
      if (testApi && testApi.captureDownloads) {
        testApi.lastDownload = { filename, text, dataUrlPrefix: dataUrl.slice(0, 48) };
        sendResponse({ ok: true, id: 0, test: true });
        return;
      }
      const dl = chrome.downloads;
      if (!dl || typeof dl.download !== "function") {
        sendResponse({ ok: false, error: "downloads API \u4E0D\u53EF\u7528" });
        return;
      }
      try {
        Promise.resolve(dl.download({ url: dataUrl, filename, saveAs: false, conflictAction: "uniquify" })).then((id) => sendResponse({ ok: true, id })).catch((e) => {
          const le = chrome.runtime.lastError;
          sendResponse({ ok: false, error: String(e && e.message || le && le.message || e || "\u4E0B\u8F7D\u5931\u8D25") });
        });
      } catch (e) {
        sendResponse({ ok: false, error: String(e && e.message || e) });
      }
      return true;
    }
  });
  async function clearDiag() {
    try {
      await chrome.storage.local.remove(DIAG_KEY);
    } catch {
    }
    try {
      await chrome.action.setBadgeText({ text: "" });
    } catch {
    }
  }
  async function recordDiag(diag) {
    try {
      await chrome.storage.local.set({ [DIAG_KEY]: diag });
    } catch {
    }
    try {
      await chrome.action.setBadgeBackgroundColor({ color: "#d92d20" });
      await chrome.action.setBadgeText({ text: "!" });
    } catch {
    }
  }
  async function tryToggleDrawer(tabId) {
    try {
      const r = await chrome.tabs.sendMessage(tabId, { cmd: "piToggleDrawer", tabId });
      if (r && r.ok) return { ok: true, res: r };
      return { ok: false, error: r && r.error ? String(r.error) : "\u5185\u5BB9\u811A\u672C\u6CA1\u6709\u8FD4\u56DE\u6709\u6548\u7ED3\u679C" };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  var sidePanelOk = null;
  var probe = null;
  function probeSidePanel() {
    if (probe) return probe;
    probe = (async () => {
      try {
        if (!sp || typeof sp.open !== "function" || typeof sp.setPanelBehavior !== "function") {
          sidePanelOk = false;
          return false;
        }
        await sp.setPanelBehavior({ openPanelOnActionClick: true });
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
  chrome.runtime.onInstalled.addListener(() => {
    probe = null;
    sidePanelOk = null;
    void probeSidePanel();
  });
  chrome.runtime.onStartup.addListener(() => {
    probe = null;
    sidePanelOk = null;
    void probeSidePanel();
  });
  function panelUrl(tabId) {
    return `${chrome.runtime.getURL("sidepanel.html")}?tabId=${tabId}&detached=1`;
  }
  async function openDetachedPanel(tab) {
    if (tab.id == null) return;
    const url = panelUrl(tab.id);
    try {
      const st = await chrome.storage.session.get(PANEL_KEY);
      const pi = st && st[PANEL_KEY];
      if (pi && pi.windowId != null && pi.tabId != null) {
        try {
          await chrome.tabs.update(pi.tabId, { url });
          await chrome.windows.update(pi.windowId, { focused: true });
          return;
        } catch {
        }
      }
    } catch {
    }
    const width = 470;
    let height = 900;
    let left;
    let top;
    try {
      const win = await chrome.windows.get(tab.windowId);
      const ww = win.width || 1280, wh = win.height || 900, wl = win.left || 0, wt = win.top || 0;
      height = Math.min(1e3, Math.max(560, wh - 90));
      left = Math.max(0, wl + ww - width - 16);
      top = Math.max(0, wt + 40);
    } catch {
    }
    const created = await chrome.windows.create({ url, type: "popup", width, height, left, top, focused: true });
    if (!created) return;
    try {
      const panelTabId = created.tabs && created.tabs[0] ? created.tabs[0].id : null;
      await chrome.storage.session.set({ [PANEL_KEY]: { windowId: created.id, tabId: panelTabId } });
    } catch {
    }
  }
  chrome.windows.onRemoved.addListener((wid) => {
    void (async () => {
      try {
        const st = await chrome.storage.session.get(PANEL_KEY);
        if (st && st[PANEL_KEY] && st[PANEL_KEY].windowId === wid) await chrome.storage.session.remove(PANEL_KEY);
      } catch {
      }
    })();
  });
  async function onActionClick(tab) {
    if (tab.id == null) return { via: "none" };
    const attempts = [];
    const t1 = await tryToggleDrawer(tab.id);
    if (t1.ok) {
      await clearDiag();
      return { via: "drawer" };
    }
    attempts.push({ step: "send", error: t1.error });
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
      attempts.push({ step: "inject", ok: true });
      await new Promise((r) => setTimeout(r, 60));
      const t2 = await tryToggleDrawer(tab.id);
      if (t2.ok) {
        await clearDiag();
        return { via: "drawer-after-inject" };
      }
      attempts.push({ step: "send-after-inject", error: t2.error });
    } catch (e) {
      attempts.push({ step: "inject", error: String(e && e.message || e) });
    }
    const ok = await probeSidePanel();
    if (ok) {
      try {
        await sp.open({ tabId: tab.id, windowId: tab.windowId });
        await clearDiag();
        return { via: "sidePanel" };
      } catch (e) {
        attempts.push({ step: "sidePanel.open", error: String(e && e.message || e) });
      }
    }
    try {
      await openDetachedPanel(tab);
      await recordDiag({ at: Date.now(), url: tab.url || "", title: tab.title || "", attempts, fallback: "popup" });
      return { via: "popup" };
    } catch (e) {
      const err = String(e && e.message || e);
      attempts.push({ step: "popup", error: err });
      await recordDiag({ at: Date.now(), url: tab.url || "", title: tab.title || "", attempts, fallback: "failed" });
      console.error("[page-insight] \u6253\u5F00\u9762\u677F\u5931\u8D25", e);
      return { via: "failed", error: err };
    }
  }
  chrome.action.onClicked.addListener((tab) => {
    if (!tab || tab.id == null) return;
    void onActionClick(tab);
  });
  try {
    globalThis.__piTest = {
      captureDownloads: false,
      lastDownload: null,
      actionClickTab: async (tabId) => {
        const t = await chrome.tabs.get(tabId);
        return await onActionClick(t);
      },
      // 验证「补注入 content.js 是幂等的」：重复注入后仍能正常切换抽屉且只有一个宿主
      injectAndToggle: async (tabId) => {
        await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
        await new Promise((r2) => setTimeout(r2, 60));
        const r = await tryToggleDrawer(tabId);
        return r.ok ? r.res : { ok: false, error: r.error };
      }
    };
  } catch {
  }
  async function injectPageScriptsForTab(tabId, url) {
    if (!/^https?:/i.test(url || "")) return;
    try {
      const r = await chrome.storage.local.get("pageScripts");
      const list = Array.isArray(r.pageScripts) ? r.pageScripts : [];
      for (const s of list) {
        if (!s || !s.code || s.enabled === false) continue;
        if (!matchesPageScript(s, url)) continue;
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            world: "MAIN",
            args: [s.id, s.code, { name: s.name || "", button: s.button || "" }, false],
            func: pageScriptMain
          });
        } catch {
        }
      }
    } catch {
    }
  }
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== "complete") return;
    const url = tab && tab.url || "";
    if (url) void injectPageScriptsForTab(tabId, url);
  });
})();
