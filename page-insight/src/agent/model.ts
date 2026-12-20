// 模型适配：OpenAI 兼容的 /chat/completions（本地 Ollama / LM Studio 与云端通用）
import type { ModelSettings } from '../shared/types';

export interface ChatResult {
  ok: boolean;
  message?: any;
  error?: string;
}

export function normalizeBase(baseUrl: string): string {
  let b = String(baseUrl || '').trim();
  if (!b) return '';
  b = b.replace(/\/+$/, '');
  return b;
}

export async function chatCompletion(settings: ModelSettings, messages: any[], tools: any[], timeoutMs = 240000): Promise<ChatResult> {
  const base = normalizeBase(settings.baseUrl);
  if (!base) return { ok: false, error: '未配置模型接口地址（设置页填写，如 http://localhost:11434/v1）' };
  if (!settings.model) return { ok: false, error: '未配置模型名称（设置页可“刷新模型列表”后选择）' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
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
    const resp = await fetch(base + '/chat/completions', {
      method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal,
    });
    const text = await resp.text();
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}：${text.slice(0, 500)}` };
    let data: any;
    try { data = JSON.parse(text); } catch { return { ok: false, error: '模型返回的不是 JSON：' + text.slice(0, 200) }; }
    const message = data?.choices?.[0]?.message;
    if (!message) return { ok: false, error: '模型响应缺少 choices[0].message：' + text.slice(0, 200) };
    return { ok: true, message };
  } catch (e: any) {
    if (e?.name === 'AbortError') return { ok: false, error: `请求超时（${Math.round(timeoutMs / 1000)} 秒）` };
    return { ok: false, error: String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function listModels(settings: ModelSettings): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  const base = normalizeBase(settings.baseUrl);
  if (!base) return { ok: false, error: '未填写接口地址' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const headers: Record<string, string> = {};
    if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
    const resp = await fetch(base + '/models', { headers, signal: ctrl.signal });
    const text = await resp.text();
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}：${text.slice(0, 300)}` };
    let data: any;
    try { data = JSON.parse(text); } catch { return { ok: false, error: '返回不是 JSON' }; }
    const arr: any[] = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    const models = arr.map((m: any) => m?.id || m?.name || m?.model).filter(Boolean);
    return { ok: true, models: Array.from(new Set(models)) as string[] };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? '请求超时' : String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}