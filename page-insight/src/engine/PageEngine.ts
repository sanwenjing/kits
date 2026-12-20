// 页面引擎：侧边栏页面内的总调度（采集、索引、工具执行、运行时、改动单、页面小工具、对话）
import type {
  AnalyzeResult, ChatMessage, ModelProfile, ModelSettings, PageScriptRecord, Patch,
  ScriptDraft, ScriptDrama, ScriptInput, ScriptTestResult, SkillRecord,
} from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import { uid, baseName, uniqueName, simpleDiff, shortUrl, truncate } from '../shared/util';
import { PageIndex } from './PageIndex';
import { deepCrawlForMedia } from './crawl';
import { pageScriptMain } from './pageRuntime';
import { RuntimeManager } from '../runtime/runtime';
import { runAgentTurn } from '../agent/agent';
import { listModels } from '../agent/model';
import { loadModelStore, normalizeProfile } from '../shared/modelStore';
import { normalizeHost } from '../shared/pageScripts';
import {
  SKILLS_STORAGE_KEY, MAX_SKILLS, normalizeSkill, skillMatchesSite, buildSkillCatalog, skillFromDraft,
} from '../shared/skills';

export class PageEngine {
  listener: (() => void) | null = null;
  emit(): void { if (this.listener) this.listener(); }
  subscribe(fn: () => void): () => void {
    this.listener = fn;
    return () => { if (this.listener === fn) this.listener = null; };
  }

  tabId: number | null = null;
  /** 仅用于自动化测试/调试：sidepanel.html?testTabId=123 可指定要分析的标签页，不依赖“当前活动标签” */
  forcedTabId: number | null = null;
  url = '';
  title = '';
  status: 'idle' | 'collecting' | 'indexing' | 'ready' | 'error' = 'idle';
  statusText = '';
  index: PageIndex | null = null;
  sources: ScriptInput[] = [];
  fetchNotes: string[] = [];
  indexError: string | null = null;
  /** 采集时的资源 / 媒体快照（get_media_urls 用） */
  pageMeta: { resources: { url: string; type: string; size: number }[]; media: any[]; frames: string[] } = { resources: [], media: [], frames: [] };
  private epoch = 0;

  settings: ModelSettings = { ...DEFAULT_SETTINGS };
  /** 所有已保存的模型档案（对话顶部的模型下拉列表） */
  profiles: ModelProfile[] = [];
  messages: ChatMessage[] = [];
  apiHistory: any[] = [];
  busy = false;

  patches: Patch[] = [];
  /** 对话里“刚生成、还没安装”的页面小工具卡片 */
  scriptDrafts: ScriptDraft[] = [];
  /** 已安装到站点上的页面小工具（chrome.storage.local.pageScripts） */
  installedScripts: PageScriptRecord[] = [];
  /** 技能库（chrome.storage.local.skills）：SKILL.md 式经验文档，模型按需 read_skill / create_skill */
  skills: SkillRecord[] = [];
  srcView: { file: string; line: number } | null = null;

  runtime = new RuntimeManager();
  runtimeError = '';
  runtimeNote = '';

  private scriptIdCache = new Map<string, string>();
  private settingsEpoch = 0;
  private worker: Worker;
  private rpc = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  private rpcId = 0;
  private textCache = new Map<string, Promise<string | null>>();
  private tabsHooked = false;
  private inited = false;

  constructor() {
    try {
      const q = new URLSearchParams(location.search);
      const p = q.get('tabId') || q.get('testTabId');
      if (p && /^\d+$/.test(p)) this.forcedTabId = Number(p);
    } catch { /* ignore */ }
    this.runtime.notify = () => this.emit();
    this.worker = new Worker(chrome.runtime.getURL('assets/analyzer.worker.js'));
    this.worker.onmessage = (ev: MessageEvent) => {
      const d = ev.data || {};
      const p = this.rpc.get(d.id);
      if (!p) return;
      this.rpc.delete(d.id);
      if (d.error) p.reject(new Error(d.error));
      else p.resolve(d.result);
    };
    this.worker.onerror = (e) => { console.error('[page-insight] analyzer worker error', e); };
  }

  async init(): Promise<void> {
    if (this.inited) return;
    this.inited = true;
    await this.loadSettings();
    await this.loadInstalledScripts();
    await this.loadSkills();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.models || changes.activeModelId) {
        void this.loadSettings().then(() => this.emit());
      }
      if (changes.pageScripts) {
        this.installedScripts = Array.isArray(changes.pageScripts.newValue) ? changes.pageScripts.newValue : [];
        this.emit();
      }
      if (changes[SKILLS_STORAGE_KEY]) {
        this.skills = Array.isArray(changes[SKILLS_STORAGE_KEY].newValue) ? changes[SKILLS_STORAGE_KEY].newValue : [];
        this.emit();
      }
    });
    if (!this.tabsHooked) {
      this.tabsHooked = true;
      chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
        if (tabId === this.tabId && changeInfo.status === 'complete') void this.refreshPage(false);
      });
      chrome.tabs.onRemoved.addListener((tabId) => {
        if (tabId !== this.tabId) return;
        this.tabId = null;
        this.status = 'error';
        this.index = null;
        this.indexError = this.forcedTabId != null
          ? '目标标签页已关闭：请回到要分析的页面，再点一次扩展图标'
          : '当前标签页已关闭';
        this.emit();
      });
      // 独立小窗模式绑定点击时的那一个标签页，不跟随活动标签变化
      if (this.forcedTabId == null) {
        chrome.tabs.onActivated.addListener(() => { void this.refreshPage(false); });
      }
    }
    await this.refreshPage(false);
  }

  async loadSettings(): Promise<void> {
    const epoch = this.settingsEpoch;
    try {
      const st = await loadModelStore();
      // 读取期间用户切换过模型（selectModel/saveSettings 会递增 epoch）：丢弃这次过期结果
      if (epoch !== this.settingsEpoch) return;
      this.profiles = st.profiles;
      const active = st.profiles.find((p) => p.id === st.activeId) || st.profiles[0];
      if (active) this.settings = { ...DEFAULT_SETTINGS, ...active, temperature: active.temperature ?? 0.2 };
    } catch { /* ignore */ }
  }

  private async loadInstalledScripts(): Promise<void> {
    try {
      const r: any = await chrome.storage.local.get('pageScripts');
      this.installedScripts = Array.isArray(r.pageScripts) ? r.pageScripts : [];
    } catch { this.installedScripts = []; }
  }

  private async loadSkills(): Promise<void> {
    try {
      const r: any = await chrome.storage.local.get(SKILLS_STORAGE_KEY);
      this.skills = Array.isArray(r[SKILLS_STORAGE_KEY]) ? r[SKILLS_STORAGE_KEY] : [];
    } catch { this.skills = []; }
  }

  /** 当前站点命中的技能（启用且 host 匹配；通用技能不参与站点命中提示） */
  matchingSkills(): SkillRecord[] {
    return (this.skills || []).filter((s) => skillMatchesSite(s, this.url));
  }

  /** 给系统提示词用的技能目录（名字 + 一句话，命中的标注当前站点可用） */
  skillCatalogText(): string {
    return buildSkillCatalog(this.skills, this.url);
  }

  private async saveSkills(next: SkillRecord[]): Promise<void> {
    this.skills = next.slice(0, MAX_SKILLS);
    this.emit();
    await chrome.storage.local.set({ [SKILLS_STORAGE_KEY]: this.skills });
  }

  /** 工具 read_skill：按名字/id 读技能全文（正文 + 可选脚本），并累计使用次数 */
  async readSkillTool(args: any = {}): Promise<any> {
    const key = String(args.name ?? args.id ?? '').trim();
    const list = this.skills || [];
    if (!list.length) return { error: '技能库还是空的。可以先让用户说“把这个总结成技能”，或用 create_skill 新建一个技能。' };
    const low = key.toLowerCase();
    let hit = key ? list.find((s) => s.id === key) : undefined;
    if (!hit && key) hit = list.find((s) => s.name.toLowerCase() === low);
    if (!hit && key) {
      const cands = list.filter((s) => s.name.toLowerCase().includes(low) || (s.description || '').toLowerCase().includes(low));
      if (cands.length === 1) hit = cands[0];
      else if (cands.length > 1) return { error: `匹配到多个技能，请用完整名称再调一次：${cands.map((s) => s.name).join('、')}` };
    }
    if (!hit) return { error: `没有找到技能「${key}」`, available: list.map((s) => s.name) };
    hit.uses = (hit.uses || 0) + 1;
    hit.lastUsedAt = Date.now();
    try { await this.saveSkills(list.map((s) => (s.id === hit!.id ? hit! : s))); } catch { /* 记次数失败不影响读取 */ }
    return {
      ok: true, id: hit.id, name: hit.name, description: hit.description,
      host: hit.host || '', pathRegex: hit.pathRegex || '',
      content: hit.content,
      ...(hit.code ? { code: hit.code } : {}),
      note: '已读到技能全文。请照着 content 里的步骤做；如果附带 code，可直接把它作为 propose_page_script 的 code 提交（仍会试跑并由用户点【安装到页面】）。',
    };
  }

  /** 工具 create_skill：新建或更新（同 id / 同名）一份技能 */
  async createSkillTool(args: any = {}): Promise<any> {
    const name = String(args.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const description = String(args.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const content = String(args.content ?? args.body ?? '').trim();
    if (!name) return { error: 'name 不能为空（技能名称，短一点，如“示例站点-抓M3U8”）' };
    if (!description) return { error: 'description 不能为空（一句话说明什么时候该用这个技能）' };
    if (!content) return { error: 'content 不能为空（技能正文：页面规律、步骤、注意事项）' };
    const rawHost = String(args.host ?? args.match_host ?? '').trim();
    const host = rawHost ? normalizeHost(rawHost) : '';
    if (rawHost && !host) return { error: 'host 无效：请填站点主机名，如 www.example.com；通用技能请留空' };
    const pathRegex = String(args.path_regex ?? args.pathRegex ?? args.match_path ?? '').trim();
    if (pathRegex) { try { new RegExp(pathRegex); } catch (e: any) { return { error: 'path_regex 不是合法正则：' + String(e?.message || e) }; } }
    const code = String(args.code ?? '').trim();
    if (code.length > 40000) return { error: 'code 太长（超过 40000 字符），请精简' };
    const list = this.skills || [];
    const idArg = String(args.id ?? '').trim();
    const now = Date.now();
    let idx = idArg ? list.findIndex((s) => s.id === idArg) : -1;
    if (idx < 0) idx = list.findIndex((s) => s.name === name && (s.host || '') === host);
    const existing = idx >= 0 ? list[idx] : null;
    const rec = normalizeSkill({
      id: existing ? existing.id : uid('sk'),
      name, description, host, pathRegex, content, code,
      enabled: existing ? existing.enabled !== false : true,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      uses: existing ? existing.uses : undefined,
      lastUsedAt: existing ? existing.lastUsedAt : undefined,
    }, now);
    const next = existing ? list.map((s) => (s.id === rec.id ? rec : s)) : [rec, ...list];
    try { await this.saveSkills(next); } catch (e: any) { return { error: '保存技能失败：' + String(e?.message || e) }; }
    return {
      ok: true, skillId: rec.id, updated: !!existing, name: rec.name,
      message: `${existing ? '已更新' : '已新建'}技能「${rec.name}」并存入技能库（${rec.host ? '站点：' + rec.host + (rec.pathRegex ? ' · 路径 ' + rec.pathRegex : '') : '通用技能'}${rec.code ? ' · 带已验证脚本' : ''}）。下次可以直接用 read_skill 读取它照着做，也可以在设置页查看/编辑/导出。`,
    };
  }

  /** 脚本卡片上的「存为技能」：把试跑通过的小工具直接沉淀成站点技能（脚本原样带上） */
  async saveSkillFromDraft(draftId: string): Promise<SkillRecord | null> {
    const d = this.scriptDrafts.find((x) => x.id === draftId);
    if (!d) return null;
    const rec = skillFromDraft(d);
    const list = this.skills || [];
    const today = Date.now();
    let next: SkillRecord[];
    const exIdx = list.findIndex((s) => (d.skillId && s.id === d.skillId) || (s.name === rec.name && (s.host || '') === (rec.host || '')));
    if (exIdx >= 0) {
      const ex = list[exIdx];
      const merged = normalizeSkill({ ...rec, id: ex.id, createdAt: ex.createdAt, updatedAt: today, uses: ex.uses, lastUsedAt: ex.lastUsedAt, enabled: ex.enabled }, today);
      next = list.map((s) => (s.id === ex.id ? merged : s));
      d.skillId = ex.id;
    } else {
      next = [rec, ...list];
      d.skillId = rec.id;
    }
    try { await this.saveSkills(next); } catch { /* ignore */ }
    this.emit();
    return d.skillId ? next.find((s) => s.id === d.skillId) || null : null;
  }

  /** 切换当前使用的模型（对话顶部的下拉） */
  async selectModel(id: string): Promise<void> {
    const p = this.profiles.find((x) => x.id === id);
    if (!p) return;
    this.settingsEpoch++;
    this.settings = { ...DEFAULT_SETTINGS, ...p, temperature: p.temperature ?? 0.2 };
    try { await chrome.storage.local.set({ activeModelId: id }); } catch { /* ignore */ }
    this.emit();
  }

  async saveSettings(patch: Partial<ModelSettings>): Promise<void> {
    this.settingsEpoch++;
    const next = normalizeProfile({ ...this.settings, ...patch, id: this.settings.id || 'default' });
    this.settings = { ...DEFAULT_SETTINGS, ...next };
    const profiles = this.profiles.some((p) => p.id === next.id)
      ? this.profiles.map((p) => (p.id === next.id ? next : p))
      : [...this.profiles, next];
    this.profiles = profiles;
    try { await chrome.storage.local.set({ models: profiles, activeModelId: next.id }); } catch { /* ignore */ }
    this.emit();
  }

  async listModelsForSettings(): Promise<{ ok: boolean; models?: string[]; error?: string }> {
    return await listModels(this.settings);
  }

  // ---------------- 采集与索引 ----------------
  private async refreshPage(keepPatches: boolean): Promise<void> {
    const myEpoch = ++this.epoch;
    try {
      let tab: chrome.tabs.Tab | undefined;
      if (this.forcedTabId != null) {
        try { tab = await chrome.tabs.get(this.forcedTabId); } catch { tab = undefined; }
      } else {
        const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
        tab = t;
      }
      const url = tab?.url || '';
      const blocked = !tab || tab.id == null || !url ||
        /^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url) ||
        url.startsWith('https://chrome.google.com/webstore') || url.startsWith('https://chromewebstore.google.com') ||
        url.startsWith('https://microsoftedge.microsoft.com/addons') || url.startsWith('https://ext.se.360.cn');
      if (blocked) {
        if (this.tabId !== (tab?.id ?? null)) this.expirePatches('页面已切换，临时改动已失效');
        this.tabId = tab?.id ?? null;
        this.url = url;
        this.title = tab?.title || '';
        this.status = 'error';
        this.index = null;
        this.pageMeta = { resources: [], media: [], frames: [] };
        this.indexError = '当前页面不支持分析（浏览器内置页面 / 扩展页 / 应用商店）';
        this.emit();
        return;
      }
      const tabId = tab!.id as number;
      if (this.tabId !== tabId) {
        this.expirePatches('页面已切换，临时改动已失效');
        this.scriptIdCache.clear();
        if (this.runtime.attached) await this.runtime.detach().catch(() => {});
        this.messages = [];
        this.apiHistory = [];
        this.srcView = null;
      } else if (this.url && this.url !== url) {
        this.expirePatches('页面已跳转，临时改动已失效');
        this.scriptIdCache.clear();
        this.apiHistory = [];
      } else if (!keepPatches) {
        this.expirePatches('页面已刷新，临时改动已随页面销毁');
      }
      this.tabId = tabId;
      this.url = url;
      this.title = tab!.title || '';
      this.status = 'collecting';
      this.statusText = '正在采集页面…';
      this.indexError = null;
      this.fetchNotes = [];
      this.emit();

      await this.ensureContentScript(tabId);
      const col: any = await chrome.tabs.sendMessage(tabId, { cmd: 'collect' });
      if (myEpoch !== this.epoch) return;
      if (!col || col.error) throw new Error(col?.error || '页面采集失败');
      this.title = col.title || this.title;
      this.url = col.url || this.url;
      this.pageMeta = {
        resources: Array.isArray(col.resources) ? col.resources.filter((r: any) => r && typeof r.url === 'string') : [],
        media: Array.isArray(col.media) ? col.media : [],
        frames: Array.isArray(col.frames) ? col.frames.filter((u: any) => typeof u === 'string') : [],
      };

      const inputs: ScriptInput[] = [];
      const used = new Set<string>();
      inputs.push({ name: uniqueName('document.html', used), url: this.url, kind: 'html', source: col.html || '' });

      const tasks: Promise<void>[] = [];
      let inlineNo = 0;
      for (const sc of col.scripts || []) {
        if (sc.kind === 'inline') {
          inlineNo++;
          inputs.push({
            name: uniqueName(`inline-${inlineNo}.js`, used), url: this.url, kind: 'inline',
            source: sc.text || '', htmlStartLine: sc.htmlStartLine,
          });
        } else if (sc.kind === 'external' && sc.url) {
          const name = uniqueName(baseName(sc.url), used);
          const extUrl = sc.url;
          tasks.push((async () => {
            const text = await this.fetchText(extUrl);
            if (text == null) {
              this.fetchNotes.push(`无法获取外部脚本：${shortUrl(extUrl)}（可能受登录/权限限制）`);
              return;
            }
            inputs.push({ name, url: extUrl, kind: 'external', source: text });
          })());
        }
      }
      let cssNo = 0;
      for (const sh of col.styleSheets || []) {
        if (sh.text) {
          cssNo++;
          const name = sh.href ? uniqueName(baseName(sh.href), used) : uniqueName(`inline-style-${cssNo}.css`, used);
          inputs.push({ name, url: sh.href || this.url, kind: 'css', source: sh.text });
        } else if (sh.blocked && sh.href) {
          const name = uniqueName(baseName(sh.href), used);
          const href = sh.href;
          tasks.push((async () => {
            const text = await this.fetchText(href);
            if (text != null) inputs.push({ name, url: href, kind: 'css', source: text });
          })());
        }
      }
      await Promise.all(tasks);
      if (myEpoch !== this.epoch) return;

      this.status = 'indexing';
      this.statusText = `正在解析 ${inputs.filter((i) => i.kind === 'inline' || i.kind === 'external').length} 个脚本…`;
      this.emit();

      const result = await this.analyzeInWorker(inputs);
      if (myEpoch !== this.epoch) return;
      this.sources = inputs;
      this.index = new PageIndex(inputs, result);
      this.status = 'ready';
      this.statusText = '';
      this.indexError = null;
      this.emit();
    } catch (e: any) {
      if (myEpoch !== this.epoch) return;
      this.status = 'error';
      this.indexError = String(e?.message || e);
      this.index = null;
      this.emit();
    }
  }

  async reindex(): Promise<void> {
    await this.refreshPage(true);
  }

  private analyzeInWorker(inputs: ScriptInput[]): Promise<AnalyzeResult> {
    return new Promise((resolve, reject) => {
      const id = ++this.rpcId;
      this.rpc.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'analyze', id, inputs });
    });
  }

  private fetchText(url: string): Promise<string | null> {
    const cached = this.textCache.get(url);
    if (cached) return cached;
    const p = (async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const resp = await fetch(url, { credentials: 'omit', signal: ctrl.signal });
        clearTimeout(timer);
        if (!resp.ok) return null;
        const text = await resp.text();
        return text.slice(0, 3_000_000);
      } catch { return null; }
    })();
    this.textCache.set(url, p);
    return p;
  }

  private async ensureContentScript(tabId: number): Promise<void> {
    try {
      const r: any = await chrome.tabs.sendMessage(tabId, { cmd: 'ping' });
      if (r && r.ok) return;
    } catch { /* 需要注入 */ }
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    } catch (e: any) {
      throw new Error('无法在该页面注入内容脚本：' + String(e?.message || e));
    }
  }

  async sendTab(msg: any): Promise<any> {
    if (this.tabId == null) throw new Error('没有活动标签页');
    try {
      return await chrome.tabs.sendMessage(this.tabId, msg);
    } catch {
      await this.ensureContentScript(this.tabId);
      return await chrome.tabs.sendMessage(this.tabId, msg);
    }
  }

  // ---------------- 页面摘要 ----------------
  summaryObj(): any {
    const idx = this.index;
    if (!idx) return { error: this.indexError || '页面尚未完成索引' };
    const s = idx.result.stats;
    const files = idx.result.files.map((f) => ({
      name: f.name, kind: f.kind, lines: f.lines, size: f.size,
      parseError: f.parseError, url: f.kind === 'external' ? f.url : undefined,
    }));
    const frameworks: string[] = [];
    let all = '';
    for (const src of this.sources) all += '\n' + src.source.slice(0, 500000);
    if (/\breact(-dom)?(\.production|\.development)?\.js\b|ReactDOM\.|__REACT_DEVTOOLS/i.test(all)) frameworks.push('React');
    if (/Vue\.|__VUE__|createApp\(/.test(all)) frameworks.push('Vue');
    if (/jQuery|jquery/.test(all)) frameworks.push('jQuery');
    if (/__NEXT_DATA__|__NUXT__/.test(all)) frameworks.push('Next/Nuxt');
    return {
      url: this.url, title: this.title, stats: s, frameworksGuessed: frameworks, files,
      fetchNotes: this.fetchNotes, errors: idx.result.errors,
    };
  }

  promptSummary(): string {
    const o = this.summaryObj();
    if (o.error) return '（页面索引不可用：' + o.error + '）';
    const files = o.files.map((f: any) => `- ${f.name}（${f.kind}，${f.lines} 行${f.parseError ? '，' + f.parseError : ''}${f.url ? '，' + shortUrl(f.url, 70) : ''}）`).join('\n');
    const notes = o.fetchNotes?.length ? `\n采集备注：${o.fetchNotes.join('；')}` : '';
    const mm = this.pageMeta;
    const mediaLine = `\n页面线索：已加载资源 ${mm.resources.length} 条，<video>/<audio> ${mm.media.length} 个，iframe ${mm.frames.length} 个（找媒体地址见 get_media_urls；列表/目录页可用 find_media_deep 抽样看下层页面与 m3u8 的规律；要让页面长出“一键按钮”就用 propose_page_script 写页面小工具）`;
    return `URL：${o.url}\n标题：${o.title}\n统计：${o.stats.files} 个文件（JS ${o.stats.jsFiles} 个），${o.stats.symbols} 个符号，${o.stats.edges} 条调用边，${o.stats.literals} 个字面量\n疑似框架：${o.frameworksGuessed.join('、') || '未识别'}\n文件列表：\n${files}${notes}${mediaLine}`;
  }

  /** 跨页面深挖：从当前页沿链接下钻（列表→详情→播放页…）找 .m3u8 地址 */
  async deepFindMedia(args: any = {}): Promise<any> {
    if (!this.url) return { error: '没有当前页面 URL' };
    const startHtml = this.sources.find((s) => s.kind === 'html')?.source || null;
    const report = await deepCrawlForMedia(this.url, startHtml, (u) => this.fetchText(u), {
      keyword: args.keyword ? String(args.keyword) : '',
      maxDepth: args.max_depth,
      maxPages: args.max_pages,
      maxResults: args.max_results,
    });
    return {
      ...report,
      note: 'find_media_deep 从当前页出发，自动沿链接下钻（按“像播放入口”的程度优先）并抓取页面 HTML 找 .m3u8；results 里每项包含命中页面 pageUrl、标题/入口名 title、以及该页源码里的 m3u8 地址列表（有时含下一集的地址，如 url_next）。若 truncated=true 表示还有候选没追完。',
    };
  }

  /** 媒体 / 资源地址报告：已加载资源请求（performance 时间线）、<video>/<audio> 地址、iframe 地址 */
  mediaReport(rawQuery: any = '', includeAll = false): any {
    const q = String(rawQuery ?? '').trim();
    let re: RegExp | null = null;
    if (q) { try { re = new RegExp(q, 'i'); } catch { re = null; } }
    const match = (s: string): boolean => {
      if (!q) return true;
      const str = String(s || '');
      if (re) return re.test(str);
      return str.toLowerCase().includes(q.toLowerCase());
    };
    const MEDIA_RE = /\.(m3u8|mpd|mp4|m4s|m4v|flv|f4v|ts|webm|mkv|mov|mp3|m4a|aac|ogg)(\?|#|$)/i;
    const all = this.pageMeta.resources || [];
    const picked = q
      ? all.filter((r) => match(r.url))
      : all.filter((r) => includeAll || MEDIA_RE.test(r.url) || /media|video|audio/i.test(r.type || ''));
    const mediaEls = (this.pageMeta.media || []).map((m: any) => ({
      tag: m.tag, id: m.id,
      currentSrc: match(m.currentSrc || '') ? (m.currentSrc || '') : undefined,
      sources: (m.sources || []).filter((u: string) => match(u)),
    })).filter((m: any) => m.currentSrc || (m.sources && m.sources.length));
    const frames = q ? (this.pageMeta.frames || []).filter((u) => match(u)) : (this.pageMeta.frames || []);
    const srcHints = q ? this.findUrlHintsInSources(q).slice(0, 12) : [];
    const notes: string[] = [];
    if (!all.length) notes.push('没有资源记录：页面可能还没加载完，或内容脚本是在页面加载后才注入的（可按右上角“重新索引”）。');
    if (q && !picked.length && !mediaEls.length && !frames.length && !srcHints.length) notes.push('没有匹配的地址。若用户刚点过播放/切换剧集，请让用户按一下右上角“重新索引”再查。');
    return {
      query: q || null,
      resourceCount: all.length,
      resourceHits: picked.slice(0, 80).map((r) => ({ url: r.url, type: r.type, size: r.size })),
      resourceHitsTruncated: picked.length > 80,
      mediaElements: mediaEls.slice(0, 20),
      iframes: frames.slice(0, 30),
      sourceHints: srcHints,
      note: 'resourceHits 来自浏览器 performance 时间线（页面加载以来请求过的资源，常含 .m3u8/.mp4/.ts 流地址和 XHR 接口）；mediaElements 是 <video>/<audio> 的地址（blob: 开头表示用 MSE 播放，真实流地址看 resourceHits）；iframes 是内嵌播放器地址；sourceHints 是页面 HTML/JS 源码里含该关键词的 URL 片段。若用户刚点过播放，请让用户按右上角“重新索引”后再查。'
        + (notes.length ? ' ' + notes.join(' ') : ''),
    };
  }

  /** 源码里含关键词的 URL 片段（如 m3u8 地址写在内联脚本里） */
  private findUrlHintsInSources(q: string): string[] {
    const out: string[] = [];
    // 兼顾 JSON 里转义的 https:\/\/xxx 写法
    const re = /https?:(?:\\\/|\/){2}[^\s"'<>]+/g;
    const lower = q.toLowerCase();
    for (const src of this.sources) {
      const text = src.source || '';
      if (text.length > 2_000_000) continue;
      let cnt = 0;
      let m: RegExpExecArray | null;
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        const url = m[0].replace(/\\\//g, '/').replace(/[),;\]}]+$/, '');
        if (url.toLowerCase().includes(lower)) {
          if (!out.includes(url)) out.push(url);
          if (++cnt >= 6 || out.length >= 12) break;
        }
      }
      if (out.length >= 12) break;
    }
    return out;
  }

  // ---------------- 运行时控制 ----------------
  async enableRuntime(): Promise<void> {
    if (this.tabId == null) return;
    this.runtimeError = '';
    try {
      // debugger 已声明为必需权限（Chrome 137+ 不再接受把 debugger 当作可选权限在运行时申请）。
      // 仍保留 contains/request 兜底：万一权限被用户在扩展管理页手动关闭，这里会给出明确提示。
      const has = await chrome.permissions.contains({ permissions: ['debugger'] } as any).catch(() => true);
      if (!has) {
        this.runtimeError = '缺少“调试器(debugger)”权限：请到扩展管理页重新启用/重新加载本扩展后再试';
        this.emit();
        return;
      }
      await this.runtime.attach(this.tabId);
      this.scriptIdCache.clear();
      this.runtimeNote = '运行时观测已开启。页面顶部会出现调试提示条，使用期间请勿打开该页 DevTools。';
    } catch (e: any) {
      this.runtimeError = '开启运行时失败：' + String(e?.message || e) + '（请确认该页未打开 DevTools）';
    }
    this.emit();
  }

  async disableRuntime(): Promise<void> {
    await this.runtime.detach().catch(() => {});
    this.scriptIdCache.clear();
    this.runtimeNote = '';
    this.runtimeError = '';
    this.emit();
  }

  private async resolveRuntimeScriptId(fileName: string): Promise<{ scriptId?: string; error?: string }> {
    if (!this.index) return { error: '页面尚未索引' };
    const f = this.index.resolveFile(fileName);
    if (!f) return { error: `未找到文件：${fileName}` };
    const name = f.meta.name;
    const cached = this.scriptIdCache.get(name);
    if (cached && this.runtime.scripts.has(cached)) return { scriptId: cached };
    const scripts = [...this.runtime.scripts.values()];
    if (f.meta.kind === 'external') {
      const url = (f.meta.url || '').split('#')[0];
      const matches = scripts.filter((s) => (s.url || '').split('#')[0] === url);
      if (matches.length) {
        const sid = matches[matches.length - 1].scriptId;
        this.scriptIdCache.set(name, sid);
        return { scriptId: sid };
      }
      return { error: `运行时脚本列表里没有 ${name}（脚本可能未执行或被缓存，可刷新页面后重试）` };
    }
    if (f.meta.kind === 'inline') {
      const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();
      const target = norm(f.source);
      const pageUrl = this.url.split('#')[0];
      const cands = scripts.filter((s) => !s.url || s.url.split('#')[0] === pageUrl || s.url === f.meta.url);
      for (const s of cands.slice(0, 40)) {
        try {
          const r = await this.runtime.send('Debugger.getScriptSource', { scriptId: s.scriptId });
          if (norm(r.scriptSource || '') === target) {
            this.scriptIdCache.set(name, s.scriptId);
            return { scriptId: s.scriptId };
          }
        } catch { /* 继续尝试 */ }
      }
      return { error: `运行时找不到内联脚本 ${name} 对应的 scriptId（可能未被执行）` };
    }
    return { error: '只有 JS 文件可以下断点' };
  }

  async runtimeFindValue(value: string): Promise<any> {
    if (!this.runtime.attached) return { error: '未开启运行时观测：请点侧边栏顶部的「开启运行时」' };
    try { return await this.runtime.findValueInWindow(value); }
    catch (e: any) { return { error: String(e?.message || e) }; }
  }

  // ---------------- 改动单 ----------------
  private newPatch(p: Omit<Patch, 'id' | 'createdAt' | 'status'>): Patch {
    const patch: Patch = { ...p, id: uid('p'), status: 'draft', createdAt: Date.now() };
    this.patches.unshift(patch);
    this.emit();
    return patch;
  }

  async applyPatch(id: string): Promise<void> {
    const p = this.patches.find((x) => x.id === id);
    if (!p || p.status !== 'draft') return;
    try {
      if (p.type === 'dom') {
        const r = await this.sendTab({ cmd: 'applyDomEdit', patchId: p.id, selector: p.meta.selector, mode: p.meta.mode, value: p.meta.value });
        if (r?.ok) { p.status = 'applied'; p.meta.originalHtml = r.originalHtml; }
        else { p.status = 'failed'; p.error = r?.error || '应用失败'; }
      } else if (p.type === 'css') {
        const r = await this.sendTab({ cmd: 'applyCssOverride', patchId: p.id, selector: p.meta.selector, declarations: p.meta.declarations, important: !!p.meta.important });
        if (r?.ok) p.status = 'applied';
        else { p.status = 'failed'; p.error = r?.error || '应用失败'; }
      } else if (p.type === 'js') {
        if (this.tabId == null) throw new Error('没有活动标签页');
        const code: string = p.meta.code;
        const results: any = await chrome.scripting.executeScript({
          target: { tabId: this.tabId },
          world: 'MAIN',
          args: [code],
          func: (src: string) => {
            try {
              const v = (0, eval)(src);
              let s: string;
              try { s = typeof v === 'string' ? v : (v === undefined ? 'undefined' : JSON.stringify(v)); } catch { s = String(v); }
              return { ok: true, value: (s || '').slice(0, 300) };
            } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
          },
        } as any);
        const r = results?.[0]?.result;
        if (r?.ok) { p.status = 'applied'; p.note = `已执行，返回：${r.value || 'undefined'}`; }
        else { p.status = 'failed'; p.error = r?.error || '执行失败（页面 CSP 可能禁止 eval，可开启运行时观测后重试）'; }
      } else {
        p.status = 'failed'; p.error = '该改动类型尚未实现';
      }
    } catch (e: any) {
      p.status = 'failed'; p.error = String(e?.message || e);
    }
    this.emit();
  }

  async revertPatch(id: string): Promise<void> {
    const p = this.patches.find((x) => x.id === id);
    if (!p) return;
    if (p.status === 'draft') { this.patches = this.patches.filter((x) => x.id !== id); this.emit(); return; }
    if (p.status !== 'applied') return;
    if (!p.revertable) { p.error = '该改动无法自动撤销（运行时代码），刷新页面即可还原'; this.emit(); return; }
    p.error = '';
    try {
      if (p.type === 'dom') {
        const r = await this.sendTab({ cmd: 'revertDomEdit', patchId: p.id });
        if (r?.ok) p.status = 'reverted'; else p.error = r?.error || '还原失败';
      } else if (p.type === 'css') {
        const r = await this.sendTab({ cmd: 'revertCssOverride', patchId: p.id });
        if (r?.ok) p.status = 'reverted'; else p.error = r?.error || '还原失败';
      }
    } catch (e: any) { p.error = String(e?.message || e); }
    this.emit();
  }

  async revertAll(): Promise<void> {
    for (const p of [...this.patches]) {
      if (p.status === 'applied' && p.revertable) await this.revertPatch(p.id);
    }
  }

  private expirePatches(reason: string): void {
    let changed = false;
    for (const p of this.patches) {
      if (p.status === 'applied') { p.status = 'expired'; p.error = reason; changed = true; }
      else if (p.status === 'draft') { p.status = 'expired'; p.error = '页面已变化，草案作废'; changed = true; }
    }
    if (changed) this.emit();
  }

  // ---------------- 页面小工具（模型写脚本 → 试跑 → 用户点安装 → 页面长出按钮） ----------------

  /** 在标签页的页面主世界试跑脚本：不挂 UI，只把 run(ctx) 跑一遍并拿回「片名 → 线路 → 集」结果 */
  private async runScriptTest(rec: PageScriptRecord, tabId: number): Promise<ScriptTestResult> {
    const t0 = performance.now();
    let timer: any = null;
    try {
      const runner: any = chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN',
        args: [rec.id, rec.code, { name: rec.name, button: rec.button }, true],
        func: pageScriptMain,
      } as any);
      const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('__timeout__'), 120000); });
      const results: any = await Promise.race([runner, timeout]);
      if (timer) { clearTimeout(timer); timer = null; }
      if (results === '__timeout__') return { ok: false, error: '试跑超时（120 秒内没跑完）', tookMs: Math.round(performance.now() - t0) };
      const r = results && results[0] ? results[0].result : null;
      if (!r) return { ok: false, error: '页面没有返回试跑结果（脚本注入失败，可能被页面 CSP 拦截）', tookMs: Math.round(performance.now() - t0) };
      if (!r.ok) {
        const logHint = Array.isArray(r.logs) && r.logs.length ? '。脚本日志：' + r.logs.slice(-3).join(' | ') : '';
        return {
          ok: false, count: typeof r.count === 'number' ? r.count : 0, counts: r.counts,
          legacy: !!r.legacy, legacyItems: Array.isArray(r.legacyItems) ? r.legacyItems : undefined,
          error: (r.error || '试跑出错') + (r.error && /结构不符合要求/.test(r.error) ? '' : logHint),
          tookMs: r.tookMs ?? Math.round(performance.now() - t0), logs: r.logs,
        };
      }
      const dramas = Array.isArray(r.dramas) ? r.dramas : [];
      const counts = r.counts && typeof r.counts === 'object'
        ? r.counts
        : { dramas: dramas.length, lines: 0, episodes: Array.isArray(r.dramas) ? dramas.reduce((n: number, d: any) => n + (d.lines || []).reduce((k: number, l: any) => k + (l.episodes || []).length, 0), 0) : 0 };
      const count = typeof r.count === 'number' && r.count > 0 ? r.count : counts.episodes;
      if (!count) {
        return { ok: false, count: 0, counts, error: '试跑完成，但没有拿到任何剧集（需要 return [{ title: 片名, lines: [{ name, episodes: [{ title, url }] }] }] 非空数组）', tookMs: r.tookMs, logs: r.logs };
      }
      return { ok: true, count, counts, dramas, note: r.note || undefined, tookMs: r.tookMs ?? Math.round(performance.now() - t0), logs: r.logs };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e), tookMs: Math.round(performance.now() - t0) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** 给模型看的紧凑预览：每部片只列片名、线路名、集数、首尾两集样例 */
  private previewDramasForModel(dramas: ScriptDrama[]): any[] {
    return (dramas || []).slice(0, 8).map((d) => ({
      title: d.title,
      lines: d.lines.slice(0, 6).map((l) => ({
        name: l.name,
        count: l.episodes.length,
        first: l.episodes[0],
        ...(l.episodes.length > 1 ? { last: l.episodes[l.episodes.length - 1] } : {}),
      })),
      ...(d.lines.length > 6 ? { moreLines: d.lines.length - 6 } : {}),
    }));
  }

  /** 工具 propose_page_script 的实现：生成脚本草案 → 当前页面试跑 → 返回结果给模型 */
  async proposePageScript(args: any): Promise<any> {
    const tabId = this.tabId;
    if (tabId == null) return { error: '没有活动标签页' };
    args = args || {};
    const name = String(args.name ?? '').trim().slice(0, 60) || '页面小工具';
    const description = String(args.description ?? '').trim().slice(0, 300);
    const button = String(args.button ?? '').trim().slice(0, 16) || '运行';
    const code = String(args.code ?? '').trim();
    if (!code) return { error: 'code 不能为空' };
    if (code.length > 40000) return { error: 'code 太长（超过 40000 字符），请精简' };
    const host = normalizeHost(String(args.match_host ?? '')) || normalizeHost(this.url);
    if (!host) return { error: 'match_host 无效：请填站点主机名，如 www.example.com' };
    const pathRegex = String(args.match_path ?? '').trim();
    if (pathRegex) {
      try { new RegExp(pathRegex); } catch (e: any) { return { error: 'match_path 不是合法正则：' + String(e?.message || e) }; }
    }
    const rec: PageScriptRecord = {
      id: uid('ps'), name, description, button, host,
      ...(pathRegex ? { pathRegex } : {}),
      code, enabled: true, createdAt: Date.now(),
    };
    const draft: ScriptDraft = { id: rec.id, record: rec, status: 'testing', createdAt: Date.now() };
    this.scriptDrafts.unshift(draft);
    this.emit();
    const test = await this.runScriptTest(rec, tabId);
    draft.test = test;
    draft.status = test.ok ? 'tested' : 'failed';
    draft.error = test.ok ? undefined : (test.error || '试跑没有拿到结果');
    this.emit();
    const summary = test.counts
      ? `${test.counts.dramas} 部剧 / ${test.counts.lines} 条线路 / ${test.counts.episodes} 集`
      : `${test.count} 集`;
    return {
      draftId: draft.id,
      status: draft.status,
      test: {
        ok: test.ok, count: test.count ?? 0, counts: test.counts, tookMs: test.tookMs,
        dramas: this.previewDramasForModel(test.dramas || []),
        legacy: test.legacy || undefined,
        error: test.error, logs: test.logs,
      },
      message: test.ok
        ? `已生成页面小工具「${name}」并在当前页面试跑通过：${summary}（共 ${test.count} 条地址，${((test.tookMs || 0) / 1000).toFixed(1)}s）。脚本卡片已出现在对话下方，等用户点【安装到页面】；现在还没有安装。`
        : `已生成页面小工具「${name}」但试跑未通过：${test.error || '没有拿到结果'}。请根据 test 里的 error / logs 检查代码或重新确认页面规律，再调用 propose_page_script。`,
    };
  }

  /** 用户把脚本卡片上的「安装到页面」按钮点下去：写入 storage + 当前页面立刻挂上按钮 */
  async installDraft(id: string): Promise<void> {
    const d = this.scriptDrafts.find((x) => x.id === id);
    if (!d) return;
    const rec: PageScriptRecord = {
      ...d.record, enabled: true,
      lastTest: { ok: !!d.test?.ok, count: d.test?.count, tookMs: d.test?.tookMs, at: Date.now() },
    };
    try {
      const r: any = await chrome.storage.local.get('pageScripts');
      const list: PageScriptRecord[] = Array.isArray(r.pageScripts) ? r.pageScripts : [];
      const next = [rec, ...list.filter((s) => s && s.id !== rec.id)];
      await chrome.storage.local.set({ pageScripts: next });
      this.installedScripts = next;
      d.status = 'installed';
      d.error = '';
      if (this.tabId != null) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: this.tabId }, world: 'MAIN',
            args: [rec.id, rec.code, { name: rec.name, button: rec.button }, false],
            func: pageScriptMain,
          } as any);
        } catch (e: any) {
          d.error = '已保存，但当前页面注入失败：' + String(e?.message || e);
        }
      }
    } catch (e: any) {
      d.error = '安装失败：' + String(e?.message || e);
    }
    this.emit();
  }

  /** 脚本卡片上的「重新试跑」 */
  async retestDraft(id: string): Promise<void> {
    const d = this.scriptDrafts.find((x) => x.id === id);
    if (!d || this.tabId == null) return;
    d.status = 'testing';
    d.error = undefined;
    d.test = undefined;
    this.emit();
    const test = await this.runScriptTest(d.record, this.tabId);
    d.test = test;
    d.status = test.ok ? 'tested' : 'failed';
    d.error = test.ok ? undefined : (test.error || '试跑没有拿到结果');
    this.emit();
  }

  /** 脚本卡片上的「放弃」 */
  discardDraft(id: string): void {
    this.scriptDrafts = this.scriptDrafts.filter((d) => d.id !== id);
    this.emit();
  }

  /** 卸载已安装的小工具（从 storage 删除；已打开的页面上的按钮刷新后消失） */
  async uninstallScript(id: string): Promise<void> {
    try {
      const r: any = await chrome.storage.local.get('pageScripts');
      const list: PageScriptRecord[] = Array.isArray(r.pageScripts) ? r.pageScripts : [];
      const next = list.filter((s) => s && s.id !== id);
      await chrome.storage.local.set({ pageScripts: next });
      this.installedScripts = next;
    } catch { /* ignore */ }
    const d = this.scriptDrafts.find((x) => x.id === id);
    if (d && d.status === 'installed') { d.status = 'tested'; d.error = undefined; }
    this.emit();
  }

  // ---------------- 工具执行 ----------------
  async executeTool(name: string, args: any): Promise<any> {
    args = args || {};
    const idx = this.index;
    const needIndex = () => {
      if (!idx) throw new Error('页面尚未完成索引' + (this.indexError ? '：' + this.indexError : ''));
      return idx;
    };
    const needRuntime = () => {
      if (!this.runtime.attached) return { error: '未开启运行时观测：请让用户点击侧边栏顶部的「开启运行时」按钮后再试' };
      return null;
    };

    switch (name) {
      case 'get_page_summary':
        return this.summaryObj();
      case 'search_code':
        return needIndex().searchCode(String(args.query ?? ''), { regex: !!args.regex, file: args.file, max: args.max_results });
      case 'get_source':
        return needIndex().getSource(String(args.file ?? ''), args.start_line, args.end_line);
      case 'get_outline':
        return needIndex().outline(String(args.file ?? ''));
      case 'find_symbol':
        return { symbols: needIndex().findSymbols(String(args.name ?? '')) };
      case 'get_callers':
        return needIndex().traverse(String(args.symbol ?? ''), 'in', args.depth ?? 1);
      case 'get_callees':
        return needIndex().traverse(String(args.symbol ?? ''), 'out', args.depth ?? 1);
      case 'find_call_path':
        return needIndex().findCallPath(String(args.from ?? ''), String(args.to ?? ''));
      case 'find_value_in_source':
        return needIndex().findValue(String(args.value ?? ''));
      case 'get_element_info':
        return await this.sendTab({ cmd: 'elementInfo', selector: String(args.selector ?? '') });
      case 'get_media_urls':
        return this.mediaReport(args.query, !!args.include_all);
      case 'find_media_deep':
        return await this.deepFindMedia(args);
      case 'propose_page_script':
        return await this.proposePageScript(args);
      case 'create_skill':
        return await this.createSkillTool(args);
      case 'read_skill':
        return await this.readSkillTool(args);

      case 'get_event_listeners': {
        const e = needRuntime(); if (e) return e;
        try { return await this.runtime.getEventListeners(String(args.selector ?? '')); }
        catch (err: any) { return { error: String(err?.message || err) }; }
      }
      case 'find_value_runtime': {
        const e = needRuntime(); if (e) return e;
        try { return await this.runtime.findValueInWindow(String(args.value ?? '')); }
        catch (err: any) { return { error: String(err?.message || err) }; }
      }
      case 'start_profile': {
        const e = needRuntime(); if (e) return e;
        try { return await this.runtime.profile(args.duration_ms ?? 3000); }
        catch (err: any) { return { error: String(err?.message || err) }; }
      }
      case 'set_breakpoint': {
        const e = needRuntime(); if (e) return e;
        const file = String(args.file ?? '');
        const line = Number(args.line);
        if (!Number.isFinite(line) || line < 1) return { error: 'line 必须是 ≥1 的整数' };
        const r = await this.resolveRuntimeScriptId(file);
        if (r.error) return { error: r.error };
        try {
          const bp = await this.runtime.setBreakpoint(r.scriptId!, line);
          const timeout = args.timeout_ms ?? 10000;
          const paused = await this.runtime.waitForPause(timeout);
          if (paused) {
            return {
              paused: true, breakpointFile: file, breakpointLine: bp.actualLine,
              pause: this.runtime.getPausedSummary(),
              note: '已暂停。用 get_scope_vars(frame_index) 读变量、get_call_stack 看调用栈，结束后调用 resume_page（30 秒不操作会自动恢复）。',
            };
          }
          return {
            paused: false, breakpointLine: bp.actualLine,
            note: `已在 ${file}:${bp.actualLine} 下断点，但 ${timeout}ms 内没有执行到该行；断点仍保留，页面之后再执行到时会暂停。`,
          };
        } catch (err: any) { return { error: String(err?.message || err) }; }
      }
      case 'get_scope_vars': {
        const e = needRuntime(); if (e) return e;
        try { return await this.runtime.getScopeVars(args.frame_index ?? 0); }
        catch (err: any) { return { error: String(err?.message || err) }; }
      }
      case 'get_call_stack': {
        const e = needRuntime(); if (e) return e;
        const s = this.runtime.getPausedSummary();
        return s ? { paused: true, ...s } : { paused: false, note: '当前页面没有暂停' };
      }
      case 'resume_page': {
        const e = needRuntime(); if (e) return e;
        await this.runtime.resume();
        return { ok: true, note: '已恢复运行' };
      }

      case 'propose_dom_edit': {
        const selector = String(args.selector ?? '').trim();
        const mode = String(args.mode ?? '');
        if (!selector) return { error: 'selector 不能为空' };
        if (!['html', 'text', 'attrs'].includes(mode)) return { error: 'mode 只能是 html / text / attrs' };
        let value = args.value;
        if (mode === 'attrs' && typeof value !== 'string') value = JSON.stringify(value ?? {});
        if (typeof value !== 'string' && mode !== 'attrs') value = String(value ?? '');
        let before = '';
        let info: any = null;
        try { info = await this.sendTab({ cmd: 'elementInfo', selector }); } catch (e: any) { info = { error: String(e?.message || e) }; }
        if (info?.error) return { error: `无法保存改动对象：${info.error}` };
        before = info.outerHTML || '';
        const after = mode === 'html' ? String(value) : mode === 'text' ? `【文本替换为】${String(value)}` : `【属性更新为】${String(value)}`;
        const p = this.newPatch({
          type: 'dom', title: `修改元素 ${selector}（${mode}）`, target: selector,
          before, after, diff: simpleDiff(before, after), scope: 'temp', revertable: true,
          note: String(args.reason || ''), meta: { selector, mode, value: String(value) },
        });
        return { patchId: p.id, status: 'draft', message: '已生成改动草案，等待用户点击「应用」后才生效；现在还没有生效，不要声称已改。' };
      }
      case 'propose_css_override': {
        const selector = String(args.selector ?? '').trim();
        const declarations = String(args.declarations ?? '').trim();
        if (!selector || !declarations) return { error: 'selector 和 declarations 不能为空' };
        const important = args.important !== false;
        let before = '(当前样式)';
        try {
          const info: any = await this.sendTab({ cmd: 'elementInfo', selector });
          if (!info?.error) {
            const props = declarations.split(';').map((s: string) => s.split(':')[0].trim().toLowerCase()).filter(Boolean);
            const lines: string[] = [];
            for (const k of props) {
              const v = info.computed && info.computed[k];
              if (v != null && v !== '') lines.push(`${k}: ${v};`);
            }
            if (lines.length) before = `${selector} 当前计算值：\n${lines.join('\n')}`;
            else if (info.outerHTML) before = String(info.outerHTML).slice(0, 300);
          }
        } catch { /* ignore */ }
        const after = `${selector} { ${declarations}${important ? '  /* !important 自动追加 */' : ''} }`;
        const p = this.newPatch({
          type: 'css', title: `覆盖样式 ${selector}`, target: selector,
          before, after, diff: simpleDiff(before, after), scope: 'temp', revertable: true,
          note: String(args.reason || ''), meta: { selector, declarations, important },
        });
        return { patchId: p.id, status: 'draft', message: '已生成改动草案，等待用户点击「应用」后才生效；现在还没有生效。' };
      }
      case 'propose_js_patch': {
        const code = String(args.code ?? '').trim();
        if (!code) return { error: 'code 不能为空' };
        const before = '(页面当前运行中的 JS)';
        const p = this.newPatch({
          type: 'js', title: `运行 JS 补丁：${truncate(String(args.description || '未命名'), 40)}`, target: 'MAIN world（当前页）',
          before, after: code, diff: simpleDiff('', code), scope: 'temp', revertable: false,
          note: String(args.reason || '') + '（刷新页面即可还原；该改动不支持自动撤销）', meta: { code },
        });
        return { patchId: p.id, status: 'draft', message: '已生成改动草案，等待用户点击「应用」后才执行；现在还没有执行。' };
      }
      default:
        return { error: `未知工具：${name}` };
    }
  }

  // ---------------- 对话 ----------------
  async send(text: string, images?: string[]): Promise<void> {
    const t = String(text || '').trim();
    const imgs = (images || []).filter((s) => typeof s === 'string' && s.length > 0).slice(0, 4);
    if ((!t && !imgs.length) || this.busy) return;
    this.messages.push({ id: uid('m'), role: 'user', content: t, ...(imgs.length ? { images: imgs } : {}) });
    this.emit();
    await runAgentTurn(this, t, imgs);
  }

  newChat(): void {
    if (this.busy) return;
    this.messages = [];
    this.apiHistory = [];
    this.emit();
  }

  /** 错误气泡上的「重试」：保留原用户气泡，去掉错误气泡后重发同一轮请求 */
  async retryMessage(id: string): Promise<void> {
    if (this.busy) return;
    const idx = this.messages.findIndex((m) => m.id === id);
    if (idx < 0 || idx !== this.messages.length - 1) return;
    const msg = this.messages[idx];
    if (msg.role !== 'error' || !msg.retry) return;
    const { text, images } = msg.retry;
    this.messages.splice(idx, 1);
    this.emit();
    await runAgentTurn(this, text, images || []);
  }

  trimHistory(): void {
    while (this.apiHistory.length > 70) this.apiHistory.shift();
    while (this.apiHistory.length && this.apiHistory[0].role === 'tool') this.apiHistory.shift();
  }

  // ---------------- 视图辅助 ----------------
  openSource(file: string, line: number): void {
    const idx = this.index;
    if (!idx) return;
    const f = idx.resolveFile(file);
    if (!f) return;
    const ln = Math.min(Math.max(1, Math.floor(line || 1)), Math.max(1, f.lineArr.length));
    this.srcView = { file: f.meta.name, line: ln };
    this.emit();
  }

  closeSource(): void {
    this.srcView = null;
    this.emit();
  }

  async pickElement(): Promise<{ selector?: string; cancelled?: boolean; error?: string }> {
    try { return await this.sendTab({ cmd: 'pick' }); }
    catch (e: any) { return { error: String(e?.message || e) }; }
  }
}

export const engine = new PageEngine();