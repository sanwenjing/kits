// 模型适配：OpenAI 兼容的 /chat/completions（本地 Ollama / LM Studio 与云端通用）
import type { ModelSettings } from '../shared/types';

export interface ChatResult {
  ok: boolean;
  message?: any;
  error?: string;
  /** 实际尝试次数（含自动重试） */
  attempts?: number;
}

/** 本地模型服务重启/加载时常见瞬时失败：短退避重试几次再报错 */
const DEFAULT_RETRY_DELAYS = [350, 800, 1600];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function isTransientFetchError(msg: string): boolean {
  return /Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED|ECONNRESET|network error|socket hang up|Could not establish connection|message port closed|后台没有响应|Receiving end does not exist/i.test(msg);
}

function canBridgeFetch(): boolean {
  try {
    const c: any = (globalThis as any).chrome;
    return !!(c && c.runtime && c.runtime.id && typeof c.runtime.sendMessage === 'function');
  } catch {
    return false;
  }
}

function bridgeFetch(url: string, method: string, headers: Record<string, string>, body: string | undefined, timeoutMs: number): Promise<any> {
  return new Promise((resolve) => {
    let settled = false;
    let guard: any;
    const finish = (v: any) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve(v);
    };
    guard = setTimeout(() => finish({ ok: false, timeout: true, error: `请求超时（${Math.round(timeoutMs / 1000)} 秒）` }), timeoutMs + 2000);
    try {
      const c: any = (globalThis as any).chrome;
      c.runtime.sendMessage({ cmd: 'piSwFetch', url, method, headers, body, timeoutMs }, (resp: any) => {
        const le = c.runtime.lastError;
        if (le) finish({ ok: false, error: String(le.message || le) });
        else if (!resp) finish({ ok: false, error: '后台没有响应' });
        else finish(resp);
      });
    } catch (e: any) {
      finish({ ok: false, error: String((e && e.message) || e) });
    }
  });
}

/** 统一请求出口：扩展页面走后台 Service Worker，避免 360 把 HTTPS 页面内抽屉的 HTTP 模型请求当混合内容拦截；单测等无 chrome 环境直连 */
async function transportFetch(
  url: string,
  opts: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  if (canBridgeFetch()) {
    const r = await bridgeFetch(url, opts.method, opts.headers, opts.body, timeoutMs);
    if (r && r.timeout) {
      const err: any = new Error(String(r.error || '请求超时'));
      err.name = 'AbortError';
      throw err;
    }
    if (!r || !r.ok) throw new Error(String((r && r.error) || 'Failed to fetch'));
    return { status: Number(r.status) || 0, text: String(r.text == null ? '' : r.text) };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { method: opts.method, headers: opts.headers, body: opts.body, signal: ctrl.signal });
    const text = await resp.text();
    return { status: resp.status, text };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeBase(baseUrl: string): string {
  let b = String(baseUrl || '').trim();
  if (!b) return '';
  b = b.replace(/\/+$/, '');
  return b;
}

export async function chatCompletion(
  settings: ModelSettings,
  messages: any[],
  tools: any[],
  timeoutMs = 240000,
  retryDelays: number[] = DEFAULT_RETRY_DELAYS,
): Promise<ChatResult> {
  const base = normalizeBase(settings.baseUrl);
  if (!base) return { ok: false, error: '未配置模型接口地址（设置页填写，如 http://localhost:11434/v1）', attempts: 0 };
  if (!settings.model) return { ok: false, error: '未配置模型名称（设置页可“刷新模型列表”后选择）', attempts: 0 };

  const url = base + '/chat/completions';
  const body: any = {
    model: settings.model,
    messages,
    temperature: typeof settings.temperature === 'number' ? settings.temperature : 0.2,
    stream: false,
  };
  if (tools && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
  const bodyText = JSON.stringify(body);
  const maxAttempts = retryDelays.length + 1;
  let lastError = '';

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) await sleep(retryDelays[attempt - 1]);
    try {
      const r = await transportFetch(url, { method: 'POST', headers, body: bodyText }, timeoutMs);
      if (r.status < 200 || r.status >= 300) {
        const err = `HTTP ${r.status}：${r.text.slice(0, 500)}`;
        if (isRetryableStatus(r.status) && attempt + 1 < maxAttempts) {
          lastError = err;
          continue;
        }
        return { ok: false, error: err, attempts: attempt + 1 };
      }
      const text = r.text;
      let data: any;
      try { data = JSON.parse(text); } catch { return { ok: false, error: '模型返回的不是 JSON：' + text.slice(0, 200), attempts: attempt + 1 }; }
      const message = data?.choices?.[0]?.message;
      if (!message) return { ok: false, error: '模型响应缺少 choices[0].message：' + text.slice(0, 200), attempts: attempt + 1 };
      return { ok: true, message, attempts: attempt + 1 };
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        return { ok: false, error: `请求超时（${Math.round(timeoutMs / 1000)} 秒）`, attempts: attempt + 1 };
      }
      const raw = String(e?.message || e);
      if (isTransientFetchError(raw) && attempt + 1 < maxAttempts) {
        lastError = raw;
        continue;
      }
      const err = isTransientFetchError(raw) ? `连接不上模型服务 ${url}（${raw}）` : raw;
      return { ok: false, error: err, attempts: attempt + 1 };
    }
  }
  return { ok: false, error: lastError || '模型调用失败', attempts: maxAttempts };
}

export async function listModels(settings: ModelSettings): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  const base = normalizeBase(settings.baseUrl);
  if (!base) return { ok: false, error: '未填写接口地址' };
  try {
    const headers: Record<string, string> = {};
    if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
    const r = await transportFetch(base + '/models', { method: 'GET', headers }, 15000);
    if (r.status < 200 || r.status >= 300) return { ok: false, error: `HTTP ${r.status}：${r.text.slice(0, 300)}` };
    let data: any;
    try { data = JSON.parse(r.text); } catch { return { ok: false, error: '返回不是 JSON' }; }
    const arr: any[] = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    const models = arr.map((m: any) => m?.id || m?.name || m?.model).filter(Boolean);
    return { ok: true, models: Array.from(new Set(models)) as string[] };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? '请求超时' : String((e && e.message) || e) };
  }
}