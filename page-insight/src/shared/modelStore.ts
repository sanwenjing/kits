// 模型档案存取（chrome.storage.local: models / activeModelId）
// 旧版本只有一个扁平 settings 对象，这里负责自动迁移成第一条模型档案。
import type { ModelProfile } from './types';
import { uid } from './util';

export const DEFAULT_PROFILE: ModelProfile = {
  id: 'default',
  name: '默认模型',
  baseUrl: 'http://localhost:11434/v1',
  model: '',
  apiKey: '',
  temperature: 0.2,
  supportsVision: true,
};

export function normalizeProfile(raw: any, fallbackId?: string): ModelProfile {
  const p = raw || {};
  const model = String(p.model ?? '').trim();
  const name = String(p.name ?? '').trim() || model || '未命名模型';
  return {
    id: String(p.id || fallbackId || uid('m')),
    name,
    baseUrl: String(p.baseUrl ?? '').trim(),
    model,
    apiKey: String(p.apiKey ?? '').trim(),
    temperature: typeof p.temperature === 'number' && isFinite(p.temperature) ? p.temperature : 0.2,
    supportsVision: p.supportsVision !== false,
  };
}

export async function loadModelStore(): Promise<{ profiles: ModelProfile[]; activeId: string }> {
  let r: any = {};
  try { r = await chrome.storage.local.get(['models', 'activeModelId', 'settings']); } catch { /* ignore */ }
  let profiles: ModelProfile[] = Array.isArray(r.models)
    ? r.models.map((x: any) => normalizeProfile(x)).filter((x: ModelProfile) => !!x.id)
    : [];
  if (!profiles.length) {
    // 旧版单模型设置 → 迁移成第一条模型档案
    const legacy = r.settings && typeof r.settings === 'object' ? r.settings : {};
    const first = normalizeProfile({ ...DEFAULT_PROFILE, ...legacy, id: 'default', name: legacy.name || legacy.model || '默认模型' });
    profiles = [first];
    try { await chrome.storage.local.set({ models: profiles, activeModelId: first.id }); } catch { /* ignore */ }
    return { profiles, activeId: first.id };
  }
  let activeId = String(r.activeModelId || '');
  if (!profiles.some((p) => p.id === activeId)) activeId = profiles[0].id;
  return { profiles, activeId };
}

export async function saveModelStore(profiles: ModelProfile[], activeId: string): Promise<void> {
  await chrome.storage.local.set({ models: profiles, activeModelId: activeId });
}