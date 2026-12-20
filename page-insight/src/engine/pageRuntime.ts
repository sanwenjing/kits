// 注入到页面主世界（MAIN world）的“页面小工具”运行时。
// ⚠️ pageScriptMain 会被 chrome.scripting.executeScript 序列化后单独注入页面执行：
//    函数体内只能用它自己的参数和浏览器全局（window / document / fetch …），
//    不能引用模块里的任何其他变量或函数，否则页面里会找不到。
//
// 模型写的脚本契约（会写进系统提示词）：
//   piScript({
//     title: '面板标题',
//     button: '按钮文字',
//     async run(ctx) {
//       // ctx.progress(done, total, text?)
//       // await ctx.fetchHtml(url) -> string | null
//       // ctx.extractLinks(html, baseUrl?) -> [{ url, text }]
//       // ctx.extractTitle(html) -> string
//       // ctx.scanM3u8(html, baseUrl?) -> string[]
//       // await ctx.mapLimit(list, limit, async (item, i) => ...)
//       // await ctx.sleep(ms) / ctx.log(msg)
//       return [{
//         title: '片名',
//         lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://.../index.m3u8' }] }],
//       }];
//     }
//   });
//
// 结果统一归一成「片名 → 线路 → 集」三层树（一集只有一条地址）；旧版 { title, urls } 只做兼容展示。
// dryRun=true：不挂 UI，只把 run(ctx) 跑一遍并返回 { ok, count, counts, dramas, error, tookMs, logs }；
//   —— 结构不合格（片名写成“第03集”、没有 lines、仍是旧版扁平结构…）直接 ok=false，把原因回给模型重写。
// dryRun=false：在页面右下角挂悬浮按钮 + 结果面板：缩进的树（片名 / 线路 / 每集一行），
//   点某集复制单集地址；每条线路「复制本线路地址」（纯 URL、一行一条）；底部「复制全部」（缩进文本）、「导出 CSV」、「重新运行」。
export function pageScriptMain(
  id: string,
  code: string,
  meta: { name?: string; button?: string } | null,
  dryRun: boolean,
): Promise<any> {
  const g: any = window;
  const m: any = meta || {};

  // ---------- HTML 解析小工具（与 crawl.ts 同款规则，这里内联一份保持自包含） ----------
  const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  function decodeEntities(s: string): string {
    return String(s || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (mm: string, cd: string) => {
      if (cd[0] === '#') {
        const n = cd[1] === 'x' || cd[1] === 'X' ? parseInt(cd.slice(2), 16) : parseInt(cd.slice(1), 10);
        if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
          try { return String.fromCodePoint(n); } catch { return mm; }
        }
        return mm;
      }
      const v = ENT[cd.toLowerCase()];
      return v != null ? v : mm;
    });
  }

  function pickAttr(attrs: string, name: string): string {
    const re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
    const mm = re.exec(attrs);
    if (!mm) return '';
    return decodeEntities(mm[1] ?? mm[2] ?? mm[3] ?? '');
  }

  function extractLinks(html: string, baseUrl?: string): Array<{ url: string; text: string }> {
    const base = baseUrl || location.href;
    const out: Array<{ url: string; text: string }> = [];
    const index: Record<string, number> = Object.create(null);
    const text = String(html || '');
    const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(text)) !== null) {
      const attrs = mm[1] || '';
      const inner = mm[2] || '';
      const href = pickAttr(attrs, 'href').trim();
      if (!href || /^(javascript:|#|mailto:|tel:|data:)/i.test(href)) continue;
      let u: URL;
      try { u = new URL(href, base); } catch { continue; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      u.hash = '';
      const url = u.href;
      let label = decodeEntities(inner.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!label) label = pickAttr(inner, 'alt').trim() || pickAttr(attrs, 'title').trim();
      label = label.slice(0, 60);
      if (index[url] == null) {
        index[url] = out.length;
        out.push({ url, text: label });
      } else if (label && label.length > (out[index[url]].text || '').length) {
        out[index[url]].text = label;
      }
      if (out.length >= 800) break;
    }
    return out;
  }

  function extractTitle(html: string): string {
    const mm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
    return mm ? decodeEntities(mm[1]).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  }

  function scanM3u8(html: string, baseUrl?: string): string[] {
    const base = baseUrl || location.href;
    const text = String(html || '')
      .replace(/\\\//g, '/')
      .replace(/\\u002[fF]/g, '/')
      .replace(/&amp;/g, '&');
    const out: string[] = [];
    const add = (raw: string) => {
      let s = String(raw || '').trim().replace(/[),;\]}'"<>]+$/g, '');
      if (!s) return;
      if (s.startsWith('//')) s = 'https:' + s;
      else if (s.startsWith('/')) { try { s = new URL(s, base).href; } catch { return; } }
      if (!/^https?:\/\//i.test(s)) return;
      if (!/\.m3u8(\?|$)/i.test(s)) return;
      if (!out.includes(s)) out.push(s);
    };
    const abs = /(?:https?:)?\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi;
    let mm: RegExpExecArray | null;
    while ((mm = abs.exec(text)) !== null) { add(mm[0]); if (out.length >= 12) break; }
    if (!out.length) {
      const rel = /["'(]\s*(\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?)/gi;
      while ((mm = rel.exec(text)) !== null) { add(mm[1]); if (out.length >= 12) break; }
    }
    return out.slice(0, 6);
  }

  // ---------- 结果归一：片名 → 线路 → 集（与 shared/pageScripts.ts 等价，内联一份） ----------
  interface NEp { title: string; url: string }
  interface NLine { name: string; episodes: NEp[] }
  interface NDrama { title: string; lines: NLine[] }
  interface NLegacyItem { title: string; urls: string[]; note?: string }
  interface NormResult {
    dramas: NDrama[];
    legacyItems: NLegacyItem[];
    isLegacy: boolean;
    counts: { dramas: number; lines: number; episodes: number };
    note: string;
  }

  const MAX_DRAMAS = 60;
  const MAX_LINES_PER_DRAMA = 12;
  const MAX_EPS_PER_LINE = 500;
  const MAX_TOTAL_EPS = 4000;
  const MAX_LEGACY_ITEMS = 200;
  const INDENT = '\u3000\u3000'; // CSV 缩进：一层两个全角空格
  const EPISODE_TITLE_RE = /^第?\s*[0-9零一二三四五六七八九十百]+\s*[集话期回]/;

  function pad2(n: number): string { return n < 10 ? '0' + n : String(n); }
  function str(v: any): string { return v == null ? '' : String(v).trim(); }

  function normalizeResult(raw: any): NormResult {
    let arr: any = raw;
    let note = '';
    if (raw && !Array.isArray(raw) && typeof raw === 'object') {
      if (typeof raw.note === 'string') note = raw.note.trim().slice(0, 500);
      if (Array.isArray(raw.dramas)) arr = raw.dramas;
      else if (Array.isArray(raw.items)) arr = raw.items;
      else if (Array.isArray(raw.result)) arr = raw.result;
    }
    if (typeof raw === 'string') arr = [raw];

    const dramas: NDrama[] = [];
    const legacyItems: NLegacyItem[] = [];
    let legacyRaw = false;
    let totalEps = 0;

    const parseEpisodes = (list: any): NEp[] => {
      const out: NEp[] = [];
      if (!Array.isArray(list)) return out;
      for (const ep of list) {
        if (out.length >= MAX_EPS_PER_LINE || totalEps >= MAX_TOTAL_EPS) break;
        let title = '';
        let url = '';
        if (typeof ep === 'string') {
          url = ep.trim();
        } else if (ep && typeof ep === 'object') {
          title = str(ep.title ?? ep.name ?? ep.label ?? ep.ep ?? ep.episode).slice(0, 60);
          url = str(ep.url ?? ep.m3u8 ?? ep.src ?? ep.link ?? ep.href);
          if (!url && Array.isArray(ep.urls) && ep.urls.length) url = str(ep.urls[0]);
        }
        if (!url) continue;
        if (!title) title = '第' + pad2(out.length + 1) + '集';
        out.push({ title, url: url.slice(0, 2000) });
        totalEps++;
      }
      return out;
    };

    if (Array.isArray(arr)) {
      for (const it of arr) {
        if (dramas.length >= MAX_DRAMAS) break;
        if (typeof it === 'string') {
          if (legacyItems.length < MAX_LEGACY_ITEMS) legacyItems.push({ title: '', urls: [it.trim()].filter(Boolean) });
          legacyRaw = true;
          continue;
        }
        if (!it || typeof it !== 'object') continue;
        const title = str(it.title ?? it.name ?? it.label).slice(0, 120);
        let rawLines: any[] | null = null;
        if (Array.isArray(it.lines)) rawLines = it.lines;
        else if (Array.isArray(it.episodes)) rawLines = [{ name: '', episodes: it.episodes }];
        if (rawLines) {
          const lines: NLine[] = [];
          const usedNames: Record<string, number> = Object.create(null);
          for (const ln of rawLines) {
            if (lines.length >= MAX_LINES_PER_DRAMA || totalEps >= MAX_TOTAL_EPS) break;
            if (!ln || typeof ln !== 'object') continue;
            let name = str((ln as any).name ?? (ln as any).title ?? (ln as any).label).slice(0, 40);
            if (!name) name = '线路' + (lines.length + 1);
            if (usedNames[name]) {
              usedNames[name]++;
              name = name + ' (' + usedNames[name] + ')';
            } else {
              usedNames[name] = 1;
            }
            lines.push({ name, episodes: parseEpisodes((ln as any).episodes) });
          }
          dramas.push({ title, lines });
          continue;
        }
        // 旧版扁平结果项：{ title, urls: [...] } / { title, url } / { title, m3u8 }
        legacyRaw = true;
        if (legacyItems.length >= MAX_LEGACY_ITEMS) continue;
        let urls: string[] = [];
        if (Array.isArray(it.urls)) urls = it.urls.map((x: any) => str(x)).filter(Boolean);
        else if (typeof it.url === 'string') urls = [it.url.trim()].filter(Boolean);
        else if (typeof it.m3u8 === 'string') urls = [it.m3u8.trim()].filter(Boolean);
        const itNote = typeof it.note === 'string' && it.note.trim() ? it.note.trim().slice(0, 200) : '';
        if (!title && !urls.length && !itNote) continue;
        const dedup: string[] = [];
        for (const u of urls) if (!dedup.includes(u)) dedup.push(u);
        const item: NLegacyItem = { title, urls: dedup.slice(0, 12) };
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
      dramas, legacyItems,
      isLegacy: dramas.length === 0 && legacyRaw,
      counts: { dramas: dramas.length, lines: lineCount, episodes: epCount },
      note,
    };
  }

  /** 结构校验：返回中文原因列表（通过为 []） */
  function validateResult(res: NormResult): string[] {
    const errs: string[] = [];
    if (res.isLegacy) {
      errs.push('返回的是旧版扁平结构（{ title, urls: [...] }）。现在必须返回「片名 → 线路 → 集」三层：return [{ title: "片名", lines: [{ name: "线路1", episodes: [{ title: "第01集", url: "https://.../index.m3u8" }] }] }]');
      return errs;
    }
    if (!res.dramas.length) {
      errs.push('run() 没有返回任何剧集数据（需要 return [{ title: "片名", lines: [...] }] 非空数组）');
      return errs;
    }
    if (res.legacyItems.length) {
      errs.push('结果里混有旧版扁平项（{ title, urls }）；所有结果都要统一成 { title: 片名, lines: [{ name, episodes: [{ title, url }] }] }');
    }
    res.dramas.forEach((d, di) => {
      if (errs.length >= 6) return;
      const label = d.title ? '《' + d.title + '》' : '第 ' + (di + 1) + ' 部';
      if (!d.title) {
        errs.push('第 ' + (di + 1) + ' 部缺少片名：最外层 title 必须是片名');
      } else if (EPISODE_TITLE_RE.test(d.title)) {
        errs.push(label + ' 的 title「' + d.title + '」像集名而不是片名：最外层 title 要写片名，集名写进 episodes[].title');
      } else if (/^https?:\/\//i.test(d.title)) {
        errs.push(label + ' 的 title 是网址，不是片名');
      }
      if (!d.lines.length) {
        errs.push(label + ' 没有 lines（线路）：至少要有 [{ name: "线路1", episodes: [...] }]');
        return;
      }
      d.lines.forEach((l) => {
        if (errs.length >= 6) return;
        if (!l.episodes.length) errs.push(label + ' 的「' + l.name + '」没有任何有效剧集（episodes 为空，或每集缺 url）');
      });
    });
    return errs;
  }

  // ---------- 文本 / CSV 导出 ----------
  function buildTreeText(dramas: NDrama[]): string {
    return dramas.map((d) => {
      const rows: string[] = [d.title];
      for (const l of d.lines) {
        rows.push('  ' + l.name);
        for (const e of l.episodes) rows.push('    ' + e.title + '  ' + e.url);
      }
      return rows.join('\n');
    }).join('\n\n');
  }

  function csvCell(v: string): string {
    const s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildCsv(dramas: NDrama[]): string {
    const rows: string[][] = [['目录', '地址']];
    for (const d of dramas) {
      rows.push([d.title, '']);
      for (const l of d.lines) {
        rows.push([INDENT + l.name, '']);
        for (const e of l.episodes) rows.push([INDENT + INDENT + e.title, e.url]);
      }
    }
    return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  function csvFileName(dramas: NDrama[]): string {
    const d = new Date();
    const ymd = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    const clean = (s: string) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 30);
    const first = clean(dramas && dramas[0] ? dramas[0].title : '') || '结果';
    const name = dramas.length > 1 ? first + '等' + dramas.length + '部' : first;
    return 'M3U8-' + name + '-' + ymd + '.csv';
  }

  // ---------- ctx：给 run(ctx) 用的能力 ----------
  const logs: string[] = [];
  const fetchCache: { [url: string]: Promise<string | null> | undefined } = Object.create(null);
  let progressSink: (done: number, total: number, text: string) => void = () => { /* noop */ };

  function fetchHtml(u: string): Promise<string | null> {
    const url = String(u || '');
    if (!url) return Promise.resolve(null);
    const cached = fetchCache[url];
    if (cached) return cached;
    const p = (async (): Promise<string | null> => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const r = await fetch(url, { credentials: 'include', signal: ctrl.signal });
        clearTimeout(timer);
        if (!r.ok) return null;
        const t = await r.text();
        return t.slice(0, 800000);
      } catch {
        return null;
      }
    })();
    fetchCache[url] = p;
    return p;
  }

  async function mapLimit(list: any[], limit: number, fn: (item: any, index: number) => any): Promise<any[]> {
    const arr = Array.isArray(list) ? list : [];
    const n = Math.max(1, Math.min(12, Math.floor(Number(limit) || 4)));
    const out: any[] = new Array(arr.length);
    let next = 0;
    const workers: Array<Promise<void>> = [];
    for (let w = 0; w < Math.min(n, arr.length); w++) {
      workers.push((async () => {
        for (;;) {
          const i = next++;
          if (i >= arr.length) return;
          try { out[i] = await fn(arr[i], i); } catch { out[i] = undefined; }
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
    log: (msg: any) => {
      try {
        const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
        logs.push(String(s).slice(0, 300));
        if (logs.length > 50) logs.shift();
      } catch { /* ignore */ }
    },
    sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, Math.min(60000, Number(ms) || 0)))),
    progress: (done: number, total: number, text?: string) => {
      try { progressSink(Number(done) || 0, Number(total) || 0, text == null ? '' : String(text)); } catch { /* ignore */ }
    },
    fetchHtml,
    extractLinks,
    extractTitle,
    scanM3u8,
    mapLimit,
  };

  return (async () => {
    // ---------- 载入模型写的脚本（拿到 piScript 注册的定义，先不运行） ----------
    let def: any = null;
    try {
      const register = (d: any) => { def = d; };
      const geval: any = eval; // 间接调用 eval：在页面全局作用域里执行模型写的代码
      geval('(function(piScript){\n' + code + '\n})')(register);
    } catch (e: any) {
      return { ok: false, error: '脚本语法/执行出错：' + String((e && e.message) || e) };
    }
    if (!def || typeof def !== 'object') return { ok: false, error: '脚本没有调用 piScript({...}) 注册' };
    if (typeof def.run !== 'function') return { ok: false, error: 'piScript({...}) 里缺少 async run(ctx) 函数' };

    const title = String(def.title || m.name || '页面小工具').slice(0, 80);
    const buttonLabel = String(def.button || m.button || title || '运行').slice(0, 16);

    // ---------- 试跑：不挂 UI，直接跑 run(ctx) 并做结构校验 ----------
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
            error: '结果结构不符合要求：' + errs.join('；'),
            count: res.counts.episodes,
            counts: res.counts,
            legacy: res.isLegacy,
            legacyItems: res.isLegacy ? res.legacyItems.slice(0, 20) : undefined,
            tookMs, logs: logs.slice(-10),
          };
        }
        return {
          ok: true, count: res.counts.episodes, counts: res.counts, dramas: res.dramas,
          note: res.note || undefined, tookMs, logs: logs.slice(-10),
        };
      } catch (e: any) {
        return { ok: false, error: String((e && e.message) || e), tookMs: Date.now() - t0, logs: logs.slice(-10) };
      }
    }

    // ---------- 正常模式：页面右下角悬浮按钮 + 结果面板（Shadow DOM 隔离样式） ----------
    const mounted = g.__PI_SCRIPT_MOUNTED__ = g.__PI_SCRIPT_MOUNTED__ || {};
    const prev = mounted[id];
    if (prev && prev.host && prev.host.parentNode) {
      try { prev.host.parentNode.removeChild(prev.host); } catch { /* ignore */ }
    }

    const host = document.createElement('div');
    host.setAttribute('data-pi-script', id);
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483646;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = [
      '.pi-fab{display:inline-flex;align-items:center;gap:6px;border:none;border-radius:999px;padding:10px 16px;background:#2563eb;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;font-weight:600;line-height:1;cursor:pointer;box-shadow:0 6px 20px rgba(37,99,235,.35);}',
      '.pi-fab:hover{background:#1d4ed8;}',
      '.pi-panel{width:390px;max-width:calc(100vw - 32px);max-height:64vh;display:none;flex-direction:column;margin-bottom:10px;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 12px 40px rgba(15,23,42,.25);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;line-height:1.5;overflow:hidden;}',
      '.pi-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid #e2e8f0;background:#f8fafc;}',
      '.pi-title{font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pi-x{border:none;background:none;font-size:18px;line-height:1;color:#64748b;cursor:pointer;padding:0 2px;}',
      '.pi-status{padding:7px 12px;font-size:12px;color:#475569;background:#fff;}',
      '.pi-status.ok{color:#15803d;}',
      '.pi-status.err{color:#b91c1c;white-space:pre-wrap;word-break:break-word;}',
      '.pi-list{flex:1;overflow:auto;padding:0 10px 8px;display:flex;flex-direction:column;gap:6px;}',
      '.pi-list:empty{display:none;}',
      '.pi-drama{border:1px solid #e2e8f0;border-radius:9px;background:#f8fafc;}',
      '.pi-drama>summary{list-style:none;display:flex;align-items:center;gap:6px;padding:7px 8px;cursor:pointer;user-select:none;}',
      '.pi-drama>summary::-webkit-details-marker{display:none;}',
      '.pi-drama>summary::before{content:"▸";flex:none;color:#64748b;font-size:11px;width:10px;}',
      '.pi-drama[open]>summary::before{content:"▾";}',
      '.pi-drama-title{font-weight:700;font-size:12.5px;color:#0f172a;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pi-drama-meta{flex:none;font-size:11px;color:#64748b;}',
      '.pi-lines{padding:0 8px 6px 10px;display:flex;flex-direction:column;gap:4px;}',
      '.pi-line{border-left:2px solid #dbeafe;padding-left:6px;margin-left:3px;}',
      '.pi-line>summary{list-style:none;display:flex;align-items:center;gap:5px;padding:3px 2px;cursor:pointer;user-select:none;}',
      '.pi-line>summary::-webkit-details-marker{display:none;}',
      '.pi-line>summary::before{content:"▸";flex:none;color:#64748b;font-size:10px;width:9px;}',
      '.pi-line[open]>summary::before{content:"▾";}',
      '.pi-line-name{font-weight:600;font-size:12px;color:#334155;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pi-line-meta{flex:none;font-size:11px;color:#94a3b8;}',
      '.pi-line-copy{flex:none;border:1px solid #cbd5e1;background:#fff;color:#2563eb;border-radius:999px;padding:1px 8px;font-family:inherit;font-size:11px;line-height:1.5;cursor:pointer;}',
      '.pi-line-copy:hover{background:#eff6ff;border-color:#93c5fd;}',
      '.pi-eps{margin:1px 0 3px 4px;padding-left:8px;border-left:1px dashed #e2e8f0;display:flex;flex-direction:column;}',
      '.pi-ep{display:flex;align-items:center;gap:6px;padding:2px 5px;border-radius:6px;cursor:pointer;}',
      '.pi-ep:hover{background:#eff6ff;}',
      '.pi-ep-title{flex:none;min-width:46px;font-weight:600;font-size:11.5px;color:#0f172a;}',
      '.pi-ep-url{flex:1;min-width:0;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:#2563eb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pi-ep-ok{display:none;flex:none;font-size:10.5px;color:#15803d;font-weight:600;}',
      '.pi-ep.copied .pi-ep-ok{display:inline;}',
      '.pi-ep.copied{background:#f0fdf4;}',
      '.pi-note{font-size:11px;color:#64748b;margin-top:2px;white-space:pre-wrap;}',
      '.pi-legacy-warn{font-size:12px;line-height:1.55;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 8px;}',
      '.pi-item{border:1px solid #e2e8f0;border-radius:8px;padding:5px 7px;background:#f8fafc;}',
      '.pi-item-title{font-weight:600;font-size:12px;color:#0f172a;margin-bottom:2px;}',
      '.pi-url{display:block;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;line-height:1.45;color:#2563eb;word-break:break-all;text-decoration:none;}',
      '.pi-foot{display:flex;gap:6px;padding:8px 10px;border-top:1px solid #e2e8f0;background:#f8fafc;}',
      '.pi-btn{flex:1;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:7px;padding:5px 6px;font-family:inherit;font-size:12px;line-height:1.2;cursor:pointer;white-space:nowrap;}',
      '.pi-btn:hover:not(:disabled){background:#f1f5f9;}',
      '.pi-btn:disabled{opacity:.45;cursor:not-allowed;}',
      '.pi-primary{background:#2563eb;border-color:#2563eb;color:#fff;}',
      '.pi-primary:hover:not(:disabled){background:#1d4ed8;}',
    ].join('\n');

    const panel = document.createElement('div');
    panel.className = 'pi-panel';
    const head = document.createElement('div');
    head.className = 'pi-head';
    const hTitle = document.createElement('div');
    hTitle.className = 'pi-title';
    hTitle.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'pi-x';
    closeBtn.type = 'button';
    closeBtn.title = '收起';
    closeBtn.textContent = '×';
    head.appendChild(hTitle);
    head.appendChild(closeBtn);

    const statusEl = document.createElement('div');
    statusEl.className = 'pi-status';
    statusEl.textContent = '点「' + buttonLabel + '」开始';
    const listEl = document.createElement('div');
    listEl.className = 'pi-list';
    const foot = document.createElement('div');
    foot.className = 'pi-foot';
    const copyBtn = document.createElement('button');
    copyBtn.className = 'pi-btn pi-copy-all';
    copyBtn.type = 'button';
    copyBtn.textContent = '复制全部';
    copyBtn.disabled = true;
    const exportBtn = document.createElement('button');
    exportBtn.className = 'pi-btn pi-export';
    exportBtn.type = 'button';
    exportBtn.textContent = '导出 CSV';
    exportBtn.disabled = true;
    const runBtn = document.createElement('button');
    runBtn.className = 'pi-btn pi-primary pi-run';
    runBtn.type = 'button';
    runBtn.textContent = '重新运行';
    foot.appendChild(copyBtn);
    foot.appendChild(exportBtn);
    foot.appendChild(runBtn);

    panel.appendChild(head);
    panel.appendChild(statusEl);
    panel.appendChild(listEl);
    panel.appendChild(foot);

    const fab = document.createElement('button');
    fab.className = 'pi-fab';
    fab.type = 'button';
    fab.textContent = buttonLabel;

    shadow.appendChild(style);
    shadow.appendChild(panel);
    shadow.appendChild(fab);
    (document.body || document.documentElement).appendChild(host);
    mounted[id] = { host, title };

    let running = false;
    let started = false;
    let currentDramas: NDrama[] = [];
    let legacyUrls: string[] = [];

    const el = (tag: string, cls?: string, text?: string) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };

    const setStatus = (text: string, cls: string) => {
      statusEl.textContent = text;
      statusEl.className = 'pi-status' + (cls ? ' ' + cls : '');
    };

    const fallbackCopy = (text: string, done: () => void) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        done();
      } catch { /* ignore */ }
    };

    const copyText = (text: string, done: () => void) => {
      const fin = () => { try { done(); } catch { /* ignore */ } };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(fin, () => fallbackCopy(text, fin));
        } else fallbackCopy(text, fin);
      } catch { fallbackCopy(text, fin); }
    };

    const flashLabel = (btn: HTMLButtonElement, text: string, restore: string) => {
      btn.textContent = text;
      setTimeout(() => { try { btn.textContent = restore; } catch { /* ignore */ } }, 1500);
    };

    const downloadByAnchor = (filename: string, text: string, mime: string): boolean => {
      try {
        const blob = new Blob([text], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        (document.body || document.documentElement).appendChild(a);
        a.click();
        setTimeout(() => { try { a.remove(); } catch { /* ignore */ } try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1500);
        return true;
      } catch { return false; }
    };

    // 优先交给扩展后台用 chrome.downloads 保存；内容脚本不在/接口失败时再退回页面里的 a[download]
    const downloadText = (filename: string, text: string, mime: string): Promise<boolean> => {
      return new Promise((resolve) => {
        const requestId = 'pi-dl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
        let done = false;
        let timer: any = 0;
        const finish = (ok: boolean) => {
          if (done) return;
          done = true;
          try { window.removeEventListener('message', onMsg); } catch { /* ignore */ }
          clearTimeout(timer);
          resolve(ok);
        };
        const onMsg = (ev: MessageEvent) => {
          if (ev.source !== window) return;
          const d: any = ev.data;
          if (!d || d.__pi !== 'downloadResult' || d.requestId !== requestId) return;
          if (d.ok) finish(true);
          else finish(downloadByAnchor(filename, text, mime));
        };
        try { window.addEventListener('message', onMsg); } catch { /* ignore */ }
        timer = setTimeout(() => finish(downloadByAnchor(filename, text, mime)), 2500);
        try {
          window.postMessage({ __pi: 'downloadRequest', requestId, filename, text, mime }, '*');
        } catch {
          finish(downloadByAnchor(filename, text, mime));
        }
      });
    };

    const renderLegacy = (res: NormResult) => {
      legacyUrls = [];
      const warn = el('div', 'pi-legacy-warn', '⚠ 这是旧版小工具的输出（扁平的“标题 + 若干地址”，没有 片名 → 线路 → 集 结构）。回到「页面洞察」对模型说“按新结构重新生成小工具”。');
      warn.setAttribute('data-pi-legacy', '1');
      listEl.appendChild(warn);
      for (const it of res.legacyItems) {
        const row = el('div', 'pi-item');
        if (it.title) row.appendChild(el('div', 'pi-item-title', it.title));
        for (const u of it.urls) {
          legacyUrls.push(u);
          const a = document.createElement('a');
          a.className = 'pi-url';
          a.href = u;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.textContent = u;
          row.appendChild(a);
        }
        if (it.note) row.appendChild(el('div', 'pi-note', it.note));
        listEl.appendChild(row);
      }
      if (res.note) listEl.appendChild(el('div', 'pi-note', res.note));
      copyBtn.disabled = legacyUrls.length === 0;
      exportBtn.disabled = true;
    };

    const renderResult = (res: NormResult) => {
      listEl.textContent = '';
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
        const dEl = document.createElement('details');
        dEl.className = 'pi-drama';
        dEl.open = di === 0; // 默认展开第一部的第一条线路，其余折叠
        let epsTotal = 0;
        for (const l of d.lines) epsTotal += l.episodes.length;
        const dSum = document.createElement('summary');
        dSum.appendChild(el('span', 'pi-drama-title', d.title));
        dSum.appendChild(el('span', 'pi-drama-meta', d.lines.length + ' 条线路 · ' + epsTotal + ' 集'));
        dEl.appendChild(dSum);
        const linesEl = el('div', 'pi-lines');
        d.lines.forEach((l, li) => {
          const lEl = document.createElement('details');
          lEl.className = 'pi-line';
          lEl.open = di === 0 && li === 0;
          const lSum = document.createElement('summary');
          lSum.appendChild(el('span', 'pi-line-name', l.name));
          lSum.appendChild(el('span', 'pi-line-meta', l.episodes.length + ' 集'));
          const lCopy = document.createElement('button');
          lCopy.className = 'pi-line-copy';
          lCopy.type = 'button';
          lCopy.textContent = '复制本线路地址';
          lCopy.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const text = l.episodes.map((e) => e.url).join('\n');
            copyText(text, () => flashLabel(lCopy, '已复制 ✓', '复制本线路地址'));
          });
          lSum.appendChild(lCopy);
          lEl.appendChild(lSum);
          const epsEl = el('div', 'pi-eps');
          for (const e of l.episodes) {
            const epEl = el('div', 'pi-ep');
            epEl.setAttribute('data-url', e.url);
            epEl.title = '点击复制这一集的地址：' + e.url;
            epEl.appendChild(el('span', 'pi-ep-title', e.title));
            epEl.appendChild(el('span', 'pi-ep-url', e.url));
            epEl.appendChild(el('span', 'pi-ep-ok', '已复制 ✓'));
            epEl.addEventListener('click', () => {
              copyText(e.url, () => {
                epEl.classList.add('copied');
                setTimeout(() => { try { epEl.classList.remove('copied'); } catch { /* ignore */ } }, 1200);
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
      if (res.note) listEl.appendChild(el('div', 'pi-note', res.note));
      copyBtn.disabled = res.counts.episodes === 0;
      exportBtn.disabled = res.counts.episodes === 0;
    };

    const doRun = async () => {
      if (running) return;
      running = true;
      runBtn.disabled = true;
      copyBtn.disabled = true;
      exportBtn.disabled = true;
      listEl.textContent = '';
      setStatus('运行中…', '');
      const t0 = Date.now();
      progressSink = (done, total, txt) => {
        setStatus('运行中 ' + (total ? done + '/' + total : String(done)) + (txt ? ' · ' + txt : ''), '');
      };
      try {
        const raw = await def.run(ctx);
        const res = normalizeResult(raw);
        renderResult(res);
        const sec = ((Date.now() - t0) / 1000).toFixed(1) + 's';
        if (res.isLegacy) {
          let n = 0;
          for (const it of res.legacyItems) n += it.urls.length;
          setStatus('完成（旧版脚本，无线路/分集结构）：' + n + ' 个地址 · ' + sec, 'ok');
        } else {
          const c = res.counts;
          setStatus('完成：' + c.dramas + ' 部剧 · ' + c.lines + ' 条线路 · ' + c.episodes + ' 集 · ' + sec, 'ok');
        }
      } catch (e: any) {
        setStatus('出错：' + String((e && e.message) || e), 'err');
      } finally {
        running = false;
        runBtn.disabled = false;
      }
    };

    fab.addEventListener('click', () => {
      const open = panel.style.display === 'flex';
      if (open) { panel.style.display = 'none'; return; }
      panel.style.display = 'flex';
      if (!started) { started = true; void doRun(); }
    });
    closeBtn.addEventListener('click', () => { panel.style.display = 'none'; });
    runBtn.addEventListener('click', () => { void doRun(); });
    copyBtn.addEventListener('click', () => {
      const text = currentDramas.length ? buildTreeText(currentDramas) : legacyUrls.join('\n');
      if (!text) return;
      copyText(text, () => flashLabel(copyBtn, '已复制 ✓', '复制全部'));
    });
    exportBtn.addEventListener('click', () => {
      if (!currentDramas.length || exportBtn.disabled) return;
      exportBtn.disabled = true;
      exportBtn.textContent = '导出中…';
      void downloadText(csvFileName(currentDramas), buildCsv(currentDramas), 'text/csv;charset=utf-8').then((ok) => {
        exportBtn.disabled = false;
        flashLabel(exportBtn, ok ? '已导出 ✓' : '导出失败', '导出 CSV');
      });
    });

    return { ok: true, mounted: true, id, title, button: buttonLabel };
  })();
}