// Analyzer Web Worker 入口
import { analyzeScripts } from './analyze';

self.onmessage = (ev: MessageEvent) => {
  const data = ev.data;
  if (!data || data.type !== 'analyze') return;
  try {
    const result = analyzeScripts(data.inputs || []);
    (self as any).postMessage({ id: data.id, result });
  } catch (err: any) {
    (self as any).postMessage({ id: data.id, error: String(err?.message || err) });
  }
};