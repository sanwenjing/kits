// 共享类型定义

export type ScriptKind = 'inline' | 'external' | 'html' | 'css';

/** 交给分析器的输入（engine 内持有完整源码） */
export interface ScriptInput {
  /** 唯一显示名，模型引用时也用它，如 app.js、inline-1.js、document.html、style.css */
  name: string;
  url: string;
  kind: ScriptKind;
  source: string;
  /** 内联脚本在 HTML 文档里的起始行（1-based，近似值），用于运行时断点映射 */
  htmlStartLine?: number;
}

export interface FileInfo {
  id: string;
  name: string;
  url: string;
  kind: ScriptKind;
  lines: number;
  size: number;
  parseError?: string;
  htmlStartLine?: number;
}

export type SymbolKind = 'function' | 'method' | 'class' | 'variable' | 'toplevel';

export interface SymbolInfo {
  id: string;
  name: string;
  kind: SymbolKind;
  file: string;
  line: number;
  endLine: number;
  col: number;
  /** 所属类名或对象路径（如 api / Foo），可选 */
  className?: string | null;
}

export type EdgeKind = 'direct' | 'method' | 'callback' | 'event' | 'new' | 'dynamic' | 'call-apply';
export type Confidence = 'certain' | 'probable' | 'unknown';

export interface CallEdge {
  from: string;
  /** 被调函数符号 id；解析不到为 null */
  to: string | null;
  /** 解析不到时的名称（属性名 / 标识符名） */
  toName?: string;
  kind: EdgeKind;
  confidence: Confidence;
  file: string;
  line: number;
  col?: number;
  /** 事件名（click 等）或补充说明 */
  label?: string;
}

export interface LiteralHit {
  value: string;
  file: string;
  line: number;
  col: number;
  /** 这个值挂在哪个变量/属性路径下，如 window.APP.auth.token */
  owner: string;
  snippet: string;
}

export interface AnalyzeStats {
  files: number;
  jsFiles: number;
  symbols: number;
  edges: number;
  literals: number;
  skippedFiles: number;
}

export interface AnalyzeResult {
  files: FileInfo[];
  symbols: SymbolInfo[];
  edges: CallEdge[];
  literals: LiteralHit[];
  stats: AnalyzeStats;
  errors: string[];
}

/** 页面快照（content script 采集） */
export interface CollectedScript {
  kind: 'inline' | 'external';
  url?: string;
  text?: string;
  type?: string;
  htmlStartLine?: number;
}

export interface CollectedStyleSheet {
  href?: string;
  text?: string;
  blocked?: boolean;
}

export interface PageCollection {
  url: string;
  title: string;
  html: string;
  scripts: CollectedScript[];
  styleSheets: CollectedStyleSheet[];
  resources: string[];
}

export interface ElementInfo {
  tag?: string;
  selector?: string;
  matchedCount?: number;
  attrs?: Record<string, string>;
  outerHTML?: string;
  text?: string;
  matchedRules?: Array<{ selector: string; decl: string; href: string; media?: string }>;
  blockedSheets?: number;
  computed?: Record<string, string>;
  inlineListeners?: string[];
  error?: string;
}

/** 改动单 */
export type PatchType = 'dom' | 'css' | 'js' | 'js-live' | 'response' | 'runtime';
export type PatchStatus = 'draft' | 'applied' | 'reverted' | 'failed' | 'expired';

export interface Patch {
  id: string;
  type: PatchType;
  title: string;
  target: string;
  before: string;
  after: string;
  diff: string;
  scope: 'temp' | 'persistent';
  status: PatchStatus;
  revertable: boolean;
  note?: string;
  error?: string;
  createdAt: number;
  meta: Record<string, any>;
}

/** 一条模型配置（对话框顶部可切换；存在 chrome.storage.local 的 models / activeModelId） */
export interface ModelProfile {
  id: string;
  /** 显示名，如“本地 Qwen”“云端 DeepSeek” */
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature?: number;
  /** 是否支持图片输入（视觉）；false 时图片不会随消息发出 */
  supportsVision?: boolean;
}

/** 当前生效的模型配置（沿用旧的扁平字段） */
export interface ModelSettings extends ModelProfile {
  temperature?: number;
  supportsVision?: boolean;
}

/** 页面小工具结果的一集：某条线路里的某一集，只有一条地址 */
export interface ScriptEpisode {
  title: string;
  url: string;
}

/** 一条线路：一组完整的剧集（每集一条地址） */
export interface ScriptLine {
  name: string;
  episodes: ScriptEpisode[];
}

/** 一部片：片名 + 多条线路 */
export interface ScriptDrama {
  title: string;
  lines: ScriptLine[];
}

/** 结果统计（地址总数 = 集数） */
export interface ScriptResultCounts {
  dramas: number;
  lines: number;
  episodes: number;
}

/** 旧版扁平结果项（仅用于兼容已安装的旧小工具：标题 + 若干地址） */
export interface ScriptResultItem {
  title: string;
  urls: string[];
  note?: string;
}

/** 页面小工具“试跑”的结果 */
export interface ScriptTestResult {
  ok: boolean;
  /** 地址总数（= 集数） */
  count?: number;
  counts?: ScriptResultCounts;
  /** 归一后的 片名 → 线路 → 集 数据（预览 / 脚本卡片用） */
  dramas?: ScriptDrama[];
  /** true 表示旧版扁平脚本的输出，没有线路/分集结构 */
  legacy?: boolean;
  legacyItems?: ScriptResultItem[];
  note?: string;
  tookMs?: number;
  error?: string;
  logs?: string[];
}

/** 安装到站点上的页面小工具（chrome.storage.local.pageScripts） */
export interface PageScriptRecord {
  id: string;
  name: string;
  description: string;
  /** 页面右下角悬浮按钮的文字 */
  button: string;
  /** 生效站点主机名（同时匹配其子域名） */
  host: string;
  /** 可选：只在 pathname 匹配该正则的页面生效 */
  pathRegex?: string;
  /** 在页面主世界执行的 JS：调用 piScript({ title, button, async run(ctx){...} }) */
  code: string;
  enabled: boolean;
  createdAt: number;
  lastTest?: { ok: boolean; count?: number; tookMs?: number; at: number };
}

/** 对话里“刚生成、还没安装”的页面小工具卡片 */
export interface ScriptDraft {
  id: string;
  record: PageScriptRecord;
  status: 'testing' | 'tested' | 'failed' | 'installed';
  test?: ScriptTestResult;
  error?: string;
  /** 用户点了卡片上的「存为技能」后记下技能 id */
  skillId?: string;
  createdAt: number;
}

/** 技能：一份 SKILL.md 式的经验文档（名称 + 一句话触发说明 + 正文 + 可选的已验证脚本） */
export interface SkillRecord {
  id: string;
  name: string;
  /** 一句话说明「什么时候该用这个技能」 */
  description: string;
  /** 可选：适用站点主机名（同时匹配子域名）；留空 = 通用技能 */
  host?: string;
  /** 可选：只在 pathname 匹配该正则的页面生效 */
  pathRegex?: string;
  /** 正文（Markdown）：页面规律、步骤、注意事项 */
  content: string;
  /** 可选：已验证的脚本（如页面小工具的 code），在 propose_page_script 里可直接复用 */
  code?: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  uses?: number;
  lastUsedAt?: number;
}

export interface ToolTrace {
  name: string;
  args: string;
  ok: boolean;
  ms: number;
  preview: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'error';
  content: string;
  /** 用户消息附带的图片（data URL），仅用于界面展示与多模态请求 */
  images?: string[];
  trace?: ToolTrace[];
  pending?: boolean;
  /** 请求失败后保留的原始输入，用于「重试」而不重复追加用户消息 */
  retry?: { text: string; images?: string[] };
}

export const DEFAULT_SETTINGS: ModelSettings = {
  id: 'default',
  name: '默认模型',
  baseUrl: 'http://localhost:11434/v1',
  model: '',
  apiKey: '',
  temperature: 0.2,
  supportsVision: true,
};