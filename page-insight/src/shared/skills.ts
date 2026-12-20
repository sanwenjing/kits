// 技能（SKILL.md 式经验文档）的纯函数：归一、站点匹配、目录、Markdown 预览、从页面小工具生成、导入解析
// 存储键：chrome.storage.local.skills = SkillRecord[]
import type { ScriptDraft, SkillRecord } from './types';
import { normalizeHost, matchesPageScript } from './pageScripts';
import { uid } from './util';

export const SKILLS_STORAGE_KEY = 'skills';
export const MAX_SKILLS = 100;
const MAX_NAME = 60;
const MAX_DESC = 200;
const MAX_CONTENT = 20000;
const MAX_CODE = 40000;

function str(v: any): string {
  return v == null ? '' : String(v);
}

/** 把任意输入归一成 SkillRecord（空名称给默认名；非法 host/pathRegex 丢掉；超长截断） */
export function normalizeSkill(raw: any, now: number = Date.now()): SkillRecord {
  const r = raw && typeof raw === 'object' ? raw : {};
  const name = str(r.name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || '未命名技能';
  const description = str(r.description).replace(/\s+/g, ' ').trim().slice(0, MAX_DESC);
  const host = normalizeHost(str(r.host ?? r.match_host));
  let pathRegex = str(r.pathRegex ?? r.path_regex ?? r.match_path).trim();
  if (pathRegex) {
    try { new RegExp(pathRegex); } catch { pathRegex = ''; }
  }
  const content = str(r.content ?? r.body).trim().slice(0, MAX_CONTENT);
  const code = str(r.code ?? r.script).trim().slice(0, MAX_CODE);
  const createdAt = Number(r.createdAt) > 0 ? Number(r.createdAt) : now;
  const updatedAt = Number(r.updatedAt) > 0 ? Number(r.updatedAt) : now;
  const rec: SkillRecord = {
    id: str(r.id).trim() || uid('sk'),
    name,
    description,
    content,
    enabled: r.enabled !== false,
    createdAt,
    updatedAt,
  };
  if (host) rec.host = host;
  if (pathRegex) rec.pathRegex = pathRegex;
  if (code) rec.code = code;
  if (Number(r.uses) > 0) rec.uses = Math.floor(Number(r.uses));
  if (Number(r.lastUsedAt) > 0) rec.lastUsedAt = Number(r.lastUsedAt);
  return rec;
}

/** 当前页面是否命中某条「站点技能」（通用技能 host 为空 → 不算站点匹配） */
export function skillMatchesSite(skill: SkillRecord | null | undefined, url: string): boolean {
  if (!skill || !skill.enabled) return false;
  if (!skill.host) return false;
  return matchesPageScript({ host: skill.host, pathRegex: skill.pathRegex }, url);
}

/** 系统提示词里的技能目录：每条只占一行（名字 + 一句话 + 适用范围，命中的标注出来） */
export function buildSkillCatalog(skills: SkillRecord[], url: string): string {
  const list = (skills || []).filter((s) => s && s.enabled !== false);
  if (!list.length) return '';
  return list.map((s) => {
    const scope = s.host ? `站点 ${s.host}${s.pathRegex ? ` · 路径 ${s.pathRegex}` : ''}` : '通用';
    const hit = skillMatchesSite(s, url) ? '【当前站点可用】' : '';
    return `- ${s.name}${hit}：${s.description || '（无说明）'}（${scope}${Number(s.uses) > 0 ? ` · 用过 ${s.uses} 次` : ''}）`;
  }).join('\n');
}

/** 把技能渲染成一份可读的 SKILL.md 预览（设置页查看 / 导出单条用） */
export function formatSkillMarkdown(skill: SkillRecord): string {
  const s = normalizeSkill(skill, skill.createdAt || Date.now());
  const head = ['---', `name: ${s.name}`, `description: ${s.description}`];
  if (s.host) head.push(`host: ${s.host}`);
  if (s.pathRegex) head.push(`path_regex: ${s.pathRegex}`);
  head.push('---');
  const parts = [head.join('\n')];
  if (s.content) parts.push(s.content);
  if (s.code) parts.push('## 附带脚本（已验证，可在 propose_page_script 里直接作为 code）\n\n```js\n' + s.code + '\n```');
  return parts.join('\n\n');
}

/** 从试跑通过的页面小工具卡片生成一份技能（脚本原样作为 code 附件） */
export function skillFromDraft(draft: ScriptDraft, now: number = Date.now()): SkillRecord {
  const r = draft.record;
  const t = draft.test;
  const counts = t && t.counts ? `上次试跑：${t.counts.dramas} 部剧 · ${t.counts.lines} 条线路 · ${t.counts.episodes} 集` : '';
  const scope = r.host ? `${r.host}${r.pathRegex ? `（路径匹配 ${r.pathRegex}）` : ' 全站'}` : '当前站点';
  const lines = [
    `# ${r.name}`,
    '',
    '## 什么时候用',
    `用户在 ${scope} 的页面想让页面长出「${r.button}」按钮（一键抓取下层地址 / 写页面小工具）时使用。`,
    '',
    '## 做法',
    `1. 调用 propose_page_script：name 填「${r.name}」，description 填「${r.description || r.name}」，button 填「${r.button}」，match_host 填「${r.host}」${r.pathRegex ? `，match_path 填「${r.pathRegex}」` : ''}，code 用本技能附带的脚本（已试跑通过，直接复用，不要重写）。`,
    '2. 试跑通过后，让用户点卡片上的【安装到页面】。',
    `3. 如果该站点已经装过：直接让用户点页面右下角的「${r.button}」按钮即可。`,
  ];
  if (counts) lines.push('', '## 验证记录', counts + (t && t.tookMs ? `（${(t.tookMs / 1000).toFixed(1)}s）` : ''));
  return normalizeSkill({
    id: uid('sk'), name: r.name,
    description: r.description || `${scope} 一键抓取下层地址（「${r.name}」）时使用`,
    host: r.host, pathRegex: r.pathRegex,
    content: lines.join('\n'), code: r.code,
    enabled: true, createdAt: now, updatedAt: now,
  }, now);
}

/** 解析设置页导入的技能 JSON：支持 SkillRecord[]、{skills:[...]} 或单个 SkillRecord */
export function parseSkillsImport(text: string): SkillRecord[] {
  let data: any;
  try { data = JSON.parse(String(text || '')); } catch (e: any) { throw new Error('不是合法的 JSON：' + String(e?.message || e)); }
  let arr: any[] = [];
  if (Array.isArray(data)) arr = data;
  else if (data && Array.isArray(data.skills)) arr = data.skills;
  else if (data && typeof data === 'object' && (data.name || data.content)) arr = [data];
  const out: SkillRecord[] = [];
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue;
    const rec = normalizeSkill(it);
    if (!rec.name || rec.name === '未命名技能') continue;
    out.push(rec);
    if (out.length >= MAX_SKILLS) break;
  }
  if (!out.length) throw new Error('里面没有可导入的技能（需要 name + description + content）');
  return out;
}

/** 导入合并：同 id 或同名的覆盖更新，其余追加；返回新列表与导入数量 */
export function mergeSkills(existing: SkillRecord[], incoming: SkillRecord[]): { skills: SkillRecord[]; added: number; updated: number } {
  const next = [...(existing || [])];
  let added = 0, updated = 0;
  for (const inc of incoming || []) {
    const i = next.findIndex((s) => s.id === inc.id || (s.name === inc.name && (s.host || '') === (inc.host || '')));
    if (i >= 0) {
      next[i] = { ...inc, id: next[i].id, createdAt: next[i].createdAt || inc.createdAt, uses: next[i].uses, lastUsedAt: next[i].lastUsedAt };
      updated++;
    } else {
      next.push(inc);
      added++;
    }
  }
  return { skills: next.slice(0, MAX_SKILLS), added, updated };
}