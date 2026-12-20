// 跨页面深挖媒体地址（列表页 → 封面详情页 → 播放页 …）
// 纯函数 + 注入式 fetch，不依赖浏览器 API，方便在 Node 里单测。

export interface RawLink { url: string; text: string; }

export interface CrawlHit {
  /** 命中的页面（通常是播放页） */
  pageUrl: string;
  /** 命中页面的 <title>（取不到时退回链接文字） */
  title: string;
  /** 入口名：第一跳链接的文字（如列表页里的片名） */
  via: string;
  /** 该页源码里出现的 .m3u8 地址（已解码 JSON 转义，绝对地址） */
  m3u8: string[];
}

export interface DeepCrawlOptions {
  /** 可选：只追链接文字含该关键词的入口（如片名） */
  keyword?: string;
  /** 最多下钻几层，1–4，默认 3（列表页→详情页→播放页 是 2 层） */
  maxDepth?: number;
  /** 最多抓取多少页，1–80，默认 24 */
  maxPages?: number;
  /** 最多返回多少个命中页面，1–30，默认 8 */
  maxResults?: number;
}

export interface DeepCrawlReport {
  startUrl: string;
  keyword: string | null;
  /** 第一跳候选入口数（同域、过滤后） */
  candidatesAtFirstHop: number;
  /** 实际抓取的页面数（不含直接取自当前页快照的起始页） */
  pagesFetched: number;
  results: CrawlHit[];
  /** 是否因预算/结果数上限提前停下（还有候选没追） */
  truncated: boolean;
  notes: string[];
}

export type FetchHtml = (url: string) => Promise<string | null>;

const CONCURRENCY = 5;

function clampInt(v: any, def: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

export function decodeEntities(s: string): string {
  return String(s || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
        try { return String.fromCodePoint(n); } catch { return m; }
      }
      return m;
    }
    const v = ENTITY_MAP[code.toLowerCase()];
    return v != null ? v : m;
  });
}

function pickAttr(attrs: string, name: string): string {
  const re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
  const m = re.exec(attrs);
  if (!m) return '';
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? '');
}

const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;

/**
 * 从 HTML 里提取链接（按文档顺序、按绝对 URL 去重）。
 * 同一 URL 有多个 <a> 时保留更长的文字（如封面链接文字是“全24集”、标题链接是片名）。
 */
export function extractLinks(html: string, baseUrl: string): RawLink[] {
  const out: RawLink[] = [];
  const index = new Map<string, number>();
  const text = String(html || '');
  ANCHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANCHOR_RE.exec(text)) !== null) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const href = pickAttr(attrs, 'href').trim();
    if (!href || /^(javascript:|#|mailto:|tel:|data:)/i.test(href)) continue;
    let u: URL;
    try { u = new URL(href, baseUrl); } catch { continue; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    u.hash = '';
    const url = u.href;
    let label = decodeEntities(inner.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!label) label = pickAttr(inner, 'alt').trim() || pickAttr(attrs, 'title').trim();
    label = label.slice(0, 60);
    const at = index.get(url);
    if (at == null) {
      index.set(url, out.length);
      out.push({ url, text: label });
    } else if (label && label.length > (out[at].text || '').length) {
      out[at].text = label;
    }
  }
  return out;
}

/**
 * 在一段 HTML（含内联脚本）里找 .m3u8 地址。
 * 兼容 JSON 里的转义写法（https:\/\/…、\u002F）与 &amp; 实体，返回绝对地址。
 */
export function scanM3u8(html: string, baseUrl: string): string[] {
  const text = String(html || '')
    .replace(/\\\//g, '/')
    .replace(/\\u002[fF]/g, '/')
    .replace(/&amp;/g, '&');
  const out: string[] = [];
  const add = (raw: string) => {
    let s = String(raw || '').trim().replace(/[),;\]}'"<>]+$/g, '');
    if (!s) return;
    if (s.startsWith('//')) s = 'https:' + s;
    else if (s.startsWith('/')) { try { s = new URL(s, baseUrl).href; } catch { return; } }
    if (!/^https?:\/\//i.test(s)) return;
    if (!/\.m3u8(\?|$)/i.test(s)) return;
    if (!out.includes(s)) out.push(s);
  };
  let m: RegExpExecArray | null;
  const abs = /(?:https?:)?\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi;
  while ((m = abs.exec(text)) !== null) {
    add(m[0]);
    if (out.length >= 12) break;
  }
  if (!out.length) {
    const rel = /["'(]\s*(\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?)/gi;
    while ((m = rel.exec(text)) !== null) {
      add(m[1]);
      if (out.length >= 12) break;
    }
  }
  return out.slice(0, 4);
}

export function extractTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
}

// 不想追的链接：导航/筛选/搜索/用户页，以及静态资源 / 媒体文件
const SKIP_PATH_RE = /(?:\/(?:list|category|type|search|login|logout|register|signup|user|member|gbook|comment|ajax|tag|label|author|about|contact|copyright|rss|feed)(?:\/|\.|$))/i;
const SKIP_EXT_RE = /\.(?:jpe?g|png|gif|webp|svg|ico|css|js|mjs|map|json|xml|txt|pdf|zip|rar|7z|apk|exe|mp4|m3u8|ts|flv|mp3|m4a|woff2?|ttf|eot)(?:$|\?)/i;

/** 同域、非导航/非静态资源、不是当前页本身，才值得追 */
export function isSkippedLink(url: string, currentUrl: string): boolean {
  let u: URL, cur: URL;
  try { u = new URL(url); cur = new URL(currentUrl); } catch { return true; }
  if (u.origin !== cur.origin) return true;
  if (!u.pathname || u.pathname === '/') return true;
  const pathAndQuery = u.pathname + u.search;
  if (SKIP_EXT_RE.test(pathAndQuery)) return true;
  if (SKIP_PATH_RE.test(u.pathname)) return true;
  const strip = (x: string) => x.replace(/\/+$/, '').replace(/#.*$/, '');
  if (strip(u.href) === strip(cur.href)) return true;
  return false;
}

/**
 * 链接“像哪一层”的粗打分：播放入口 3 > 详情/内容页 2 > 其他 1 > 不追 0。
 * 只用于决定抓取优先级，不做硬过滤。
 */
export function scoreLink(url: string): number {
  let p = '';
  try { const u = new URL(url); p = (u.pathname + ' ' + u.search).toLowerCase(); } catch { return 0; }
  if (/(\/play|\/player|watch|episode|\/ep-?\d|\/vod\/play)/.test(p)) return 3;
  if (/(\/detail|\/info|\/content|\/subject|\/movie|\/album|\/video\/|\/vod\/detail)/.test(p)) return 2;
  return 1;
}

interface QueueItem { url: string; text: string; rootText: string; depth: number; score: number; seq: number; }

function normUrl(u: string): string {
  try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/+$/, ''); } catch { return String(u || ''); }
}

/**
 * 从 startUrl（当前页）出发，按优先级逐页抓取，收集源码里的 .m3u8 地址。
 * - 先看当前页自身有没有 m3u8（有就直接返回）；
 * - 否则从当前页的链接里按 keyword（可选）筛入口，逐页抓取；
 * - 抓到的页面没 m3u8 就继续追它“最像播放入口”的 1 个链接（如详情页的 第01集/立即播放）；
 * - 直到拿到 maxResults 个命中页面 / 抓满 maxPages 页 / 追到 maxDepth 层 / 候选追完。
 */
export async function deepCrawlForMedia(
  startUrl: string,
  startHtml: string | null,
  fetchHtml: FetchHtml,
  opts: DeepCrawlOptions = {},
): Promise<DeepCrawlReport> {
  const maxDepth = clampInt(opts.maxDepth, 3, 1, 4);
  const maxPages = clampInt(opts.maxPages, 24, 1, 80);
  const maxResults = clampInt(opts.maxResults, 8, 1, 30);
  const keyword = String(opts.keyword ?? '').trim();
  const kwLower = keyword.toLowerCase();

  const report: DeepCrawlReport = {
    startUrl, keyword: keyword || null, candidatesAtFirstHop: 0, pagesFetched: 0,
    results: [], truncated: false, notes: [],
  };

  let html0 = startHtml;
  if (!html0) {
    html0 = await fetchHtml(startUrl).catch(() => null);
    report.pagesFetched++;
  }
  if (!html0) { report.notes.push('无法获取当前页面的 HTML（网络失败或被拦截）。'); return report; }

  // 0) 当前页自己就有 m3u8
  const own = scanM3u8(html0, startUrl);
  if (own.length) {
    report.results.push({ pageUrl: startUrl, title: extractTitle(html0), via: '', m3u8: own });
    return report;
  }

  // 1) 第一跳候选：当前页的同域链接（可选 keyword 只留文字匹配的入口）
  let entries = extractLinks(html0, startUrl).filter((l) => !isSkippedLink(l.url, startUrl));
  const beforeKw = entries.length;
  if (kwLower) {
    entries = entries.filter((l) => l.text.toLowerCase().includes(kwLower) || l.url.toLowerCase().includes(kwLower));
  }
  report.candidatesAtFirstHop = entries.length;
  if (!entries.length) {
    report.notes.push(kwLower
      ? `当前页没有文字含「${keyword}」的入口链接（同域候选链接 ${beforeKw} 个）。`
      : '当前页没有可继续追踪的同域链接（可能链接都指向站外或只是导航/筛选）。');
    return report;
  }

  const visited = new Set<string>([normUrl(startUrl)]);
  const q: QueueItem[] = entries.map((l, i) => ({
    url: l.url, text: l.text, rootText: l.text, depth: 1, score: scoreLink(l.url), seq: i,
  }));
  let seq = q.length;

  // 2) 逐批抓取：每批挑分数最高的几个，串起“详情→播放”的优先顺序
  while (q.length && report.results.length < maxResults && report.pagesFetched < maxPages) {
    q.sort((a, b) => b.score - a.score || a.seq - b.seq);
    const left = maxResults - report.results.length;
    const room = Math.min(CONCURRENCY, maxPages - report.pagesFetched, Math.max(1, left));
    const batch: QueueItem[] = [];
    while (q.length && batch.length < room) {
      const it = q.shift() as QueueItem;
      const key = normUrl(it.url);
      if (visited.has(key)) continue;
      visited.add(key);
      batch.push(it);
    }
    if (!batch.length) break;
    report.pagesFetched += batch.length;

    const fetched = await Promise.all(batch.map(async (it) => ({
      it, html: await fetchHtml(it.url).catch(() => null),
    })));

    for (const f of fetched) {
      if (f.html == null) continue;
      const hits = scanM3u8(f.html, f.it.url);
      if (hits.length) {
        report.results.push({
          pageUrl: f.it.url,
          title: (extractTitle(f.html) || f.it.text || '').slice(0, 80),
          via: f.it.rootText || f.it.text || '',
          m3u8: hits,
        });
        continue;
      }
      if (f.it.depth >= maxDepth) continue;
      // 没命中就往下追一层：每页只挑“最像下一层入口”的 1 个链接
      const kids = extractLinks(f.html, f.it.url)
        .filter((l) => !isSkippedLink(l.url, f.it.url) && !visited.has(normUrl(l.url)))
        .map((l, i) => ({ url: l.url, text: l.text, score: scoreLink(l.url), seq: i }))
        .sort((a, b) => b.score - a.score || a.seq - b.seq);
      const top = kids[0];
      if (top && top.score >= 2) {
        q.push({ url: top.url, text: top.text, rootText: f.it.rootText || f.it.text, depth: f.it.depth + 1, score: top.score, seq: seq++ });
      }
    }
    // 本批已出结果时优先处理新产生的“下一层入口”（下一轮 sort 后高分自然排前）
  }

  report.truncated = q.length > 0 && (report.results.length >= maxResults || report.pagesFetched >= maxPages);
  if (!report.results.length) {
    report.notes.push(`已抓取 ${report.pagesFetched} 个页面，没有在页面源码里发现 .m3u8 地址：可能播放地址在独立 JS/接口里（需在播放页用 get_media_urls / 开启运行时观测），或页面结构不同。`);
  } else if (report.truncated) {
    report.notes.push(`已达上限（最多 ${maxResults} 个结果 / ${maxPages} 页），还有候选没追完；可加 keyword 只追某一部，或调大 max_pages / max_results。`);
  }
  return report;
}