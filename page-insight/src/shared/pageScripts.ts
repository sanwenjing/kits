// 页面小工具的纯函数：主机/路径匹配、结果归一（片名 → 线路 → 集）、结构校验、缩进文本 / CSV 导出
// （可在 node 单测里使用；pageRuntime.ts 里内联了一份等价实现，改这里时记得同步）
import type {
  ScriptDrama, ScriptEpisode, ScriptLine, ScriptResultCounts, ScriptResultItem,
} from './types';

/** 把模型/用户填的站点写成规范主机名：去协议、路径、端口、通配前缀，转小写；非法返回 '' */
export function normalizeHost(raw: string): string {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split('/')[0].split('?')[0].split('#')[0];
  if (s.startsWith('*.')) s = s.slice(2);
  s = s.replace(/:\d+$/, '');
  if (!s || !/^[a-z0-9.-]+$/.test(s) || s.startsWith('.') || s.endsWith('.') || s.includes('..')) return '';
  return s;
}

/**
 * 判断某个页面 URL 是否命中这条小工具：
 * - 只匹配 http/https；
 * - host 等于站点的主机名，或是它的子域名；
 * - pathRegex 为空表示全站生效；否则对 pathname 做正则测试。
 */
export function matchesPageScript(rec: { host: string; pathRegex?: string } | null | undefined, url: string): boolean {
  if (!rec) return false;
  let u: URL;
  try { u = new URL(String(url || '')); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = normalizeHost(rec.host || '');
  if (!host) return false;
  const hn = u.hostname.toLowerCase();
  if (hn !== host && !hn.endsWith('.' + host)) return false;
  const pr = String(rec.pathRegex || '').trim();
  if (pr) {
    try {
      if (!new RegExp(pr).test(u.pathname)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** 归一后的结果：新版是 dramas 树；旧版（已安装的老脚本）只有 legacyItems */
export interface NormalizedScriptResult {
  dramas: ScriptDrama[];
  legacyItems: ScriptResultItem[];
  isLegacy: boolean;
  counts: ScriptResultCounts;
  note?: string;
}

const MAX_DRAMAS = 60;
const MAX_LINES_PER_DRAMA = 12;
const MAX_EPS_PER_LINE = 500;
const MAX_TOTAL_EPS = 4000;
const MAX_LEGACY_ITEMS = 200;
const INDENT = '\u3000\u3000'; // CSV 缩进：一层两个全角空格

function str(v: any): string {
  return v == null ? '' : String(v).trim();
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** 从各种别名里取地址 / 名称，并归一出「片名 → 线路 → 集」 */
export function normalizeScriptResult(raw: any): NormalizedScriptResult {
  let arr: any = raw;
  let note: string | undefined;
  if (raw && !Array.isArray(raw) && typeof raw === 'object') {
    if (typeof raw.note === 'string' && raw.note.trim()) note = raw.note.trim().slice(0, 500);
    if (Array.isArray(raw.dramas)) arr = raw.dramas;
    else if (Array.isArray(raw.items)) arr = raw.items;
    else if (Array.isArray(raw.result)) arr = raw.result;
  }
  if (typeof raw === 'string') arr = [raw];

  const dramas: ScriptDrama[] = [];
  const legacyItems: ScriptResultItem[] = [];
  let legacyRaw = false;
  let totalEps = 0;

  const parseEpisodes = (list: any): ScriptEpisode[] => {
    const out: ScriptEpisode[] = [];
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
      else if (Array.isArray(it.episodes)) rawLines = [{ name: '', episodes: it.episodes }]; // 单线路简写 → 线路1
      if (rawLines) {
        const lines: ScriptLine[] = [];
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
          const episodes = parseEpisodes((ln as any).episodes);
          lines.push({ name, episodes });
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
      legacyItems.push({ title, urls: dedup.slice(0, 12), ...(itNote ? { note: itNote } : {}) });
    }
  }

  let lineCount = 0;
  let epCount = 0;
  for (const d of dramas) {
    lineCount += d.lines.length;
    for (const l of d.lines) epCount += l.episodes.length;
  }
  const isLegacy = dramas.length === 0 && legacyRaw;
  return {
    dramas, legacyItems, isLegacy,
    counts: { dramas: dramas.length, lines: lineCount, episodes: epCount },
    ...(note ? { note } : {}),
  };
}

const EPISODE_TITLE_RE = /^第?\s*[0-9零一二三四五六七八九十百]+\s*[集话期回]/;

/** 试跑时的结构校验：通过返回 []；不合格返回给模型看的中文原因列表 */
export function validateScriptResult(res: NormalizedScriptResult): string[] {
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
    const label = d.title ? `《${d.title}》` : `第 ${di + 1} 部`;
    if (!d.title) {
      errs.push(`第 ${di + 1} 部缺少片名：最外层 title 必须是片名`);
    } else if (EPISODE_TITLE_RE.test(d.title)) {
      errs.push(`${label} 的 title「${d.title}」像集名而不是片名：最外层 title 要写片名，集名写进 episodes[].title`);
    } else if (/^https?:\/\//i.test(d.title)) {
      errs.push(`${label} 的 title 是网址，不是片名`);
    }
    if (!d.lines.length) {
      errs.push(`${label} 没有 lines（线路）：至少要有 [{ name: "线路1", episodes: [...] }]`);
      return;
    }
    d.lines.forEach((l) => {
      if (errs.length >= 6) return;
      if (!l.episodes.length) errs.push(`${label} 的「${l.name}」没有任何有效剧集（episodes 为空，或每集缺 url）`);
    });
  });
  return errs;
}

/** 旧版扁平结果：把 legacyItems 的所有地址摊平（仅给旧脚本的“复制全部”用） */
export function flattenLegacyItems(items: ScriptResultItem[]): string[] {
  const out: string[] = [];
  for (const it of items || []) for (const u of it.urls || []) if (u) out.push(u);
  return out;
}

/** 缩进树形文本：片名 / 缩进 2 空格 线路 / 缩进 4 空格 集 + 地址；多部片之间空一行 */
export function buildTreeText(dramas: ScriptDrama[]): string {
  return (dramas || []).map((d) => {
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

/** Excel 友好的 CSV：UTF-8 带 BOM、CRLF；两列「目录,地址」，目录用全角空格缩进表示三层 */
export function buildResultCsv(dramas: ScriptDrama[]): string {
  const rows: string[][] = [['目录', '地址']];
  for (const d of dramas || []) {
    rows.push([d.title, '']);
    for (const l of d.lines) {
      rows.push([INDENT + l.name, '']);
      for (const e of l.episodes) rows.push([INDENT + INDENT + e.title, e.url]);
    }
  }
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** 导出文件名：M3U8-首片名(-等N部)-YYYYMMDD.csv */
export function csvFileName(dramas: ScriptDrama[], now?: Date): string {
  const d = now || new Date();
  const ymd = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  const clean = (s: string) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 30);
  const first = clean(dramas && dramas[0] ? dramas[0].title : '') || '结果';
  const name = dramas.length > 1 ? first + '等' + dramas.length + '部' : first;
  return 'M3U8-' + name + '-' + ymd + '.csv';
}