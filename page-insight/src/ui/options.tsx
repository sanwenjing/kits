/** @jsxImportSource preact */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ModelProfile, PageScriptRecord, SkillRecord } from '../shared/types';
import { listModels } from '../agent/model';
import { DEFAULT_PROFILE, loadModelStore, normalizeProfile, saveModelStore } from '../shared/modelStore';
import { uid } from '../shared/util';
import { normalizeHost } from '../shared/pageScripts';
import {
  SKILLS_STORAGE_KEY, normalizeSkill, formatSkillMarkdown, parseSkillsImport, mergeSkills,
} from '../shared/skills';

interface SkillDraft {
  id: string;
  name: string;
  description: string;
  host: string;
  pathRegex: string;
  content: string;
  code: string;
  enabled: boolean;
}

const EMPTY_SKILL: SkillDraft = { id: '', name: '', description: '', host: '', pathRegex: '', content: '', code: '', enabled: true };

function Options() {
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [activeId, setActiveId] = useState('');
  const [editing, setEditing] = useState<ModelProfile | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [scripts, setScripts] = useState<PageScriptRecord[]>([]);
  const [skills, setSkills] = useState<SkillRecord[]>([]);
  const [skillEditing, setSkillEditing] = useState<SkillDraft | null>(null);
  const [skillIsNew, setSkillIsNew] = useState(false);
  const [skillMsg, setSkillMsg] = useState('');
  const importInput = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState(false);

  const loadScripts = async () => {
    try {
      const r: any = await chrome.storage.local.get('pageScripts');
      setScripts(Array.isArray(r.pageScripts) ? r.pageScripts : []);
    } catch { setScripts([]); }
  };

  const loadSkills = async () => {
    try {
      const r: any = await chrome.storage.local.get(SKILLS_STORAGE_KEY);
      setSkills(Array.isArray(r[SKILLS_STORAGE_KEY]) ? r[SKILLS_STORAGE_KEY] : []);
    } catch { setSkills([]); }
  };

  useEffect(() => {
    (async () => {
      const st = await loadModelStore();
      setProfiles(st.profiles);
      setActiveId(st.activeId);
      setLoaded(true);
      await loadScripts();
      await loadSkills();
    })();
    const onChanged = (changes: any, area: string) => {
      if (area !== 'local') return;
      if (changes.pageScripts) {
        setScripts(Array.isArray(changes.pageScripts.newValue) ? changes.pageScripts.newValue : []);
      }
      if (changes[SKILLS_STORAGE_KEY]) {
        setSkills(Array.isArray(changes[SKILLS_STORAGE_KEY].newValue) ? changes[SKILLS_STORAGE_KEY].newValue : []);
      }
    };
    try { chrome.storage.onChanged.addListener(onChanged); } catch { /* ignore */ }
    return () => { try { chrome.storage.onChanged.removeListener(onChanged); } catch { /* ignore */ } };
  }, []);

  const upd = (patch: Partial<ModelProfile>) => setEditing((cur) => (cur ? { ...cur, ...patch } : cur));

  const startAdd = () => {
    setEditing(normalizeProfile({ ...DEFAULT_PROFILE, id: uid('m'), name: '', model: '', baseUrl: 'http://localhost:11434/v1', apiKey: '' }));
    setIsNew(true);
    setModels([]);
    setMsg('');
  };

  const startEdit = (p: ModelProfile) => {
    setEditing({ ...p });
    setIsNew(false);
    setModels([]);
    setMsg('');
  };

  const saveEditing = async () => {
    if (!editing) return;
    const clean = normalizeProfile(editing);
    if (!clean.baseUrl) { setMsg('接口地址不能为空'); return; }
    const next = isNew ? [...profiles, clean] : profiles.map((p) => (p.id === clean.id ? clean : p));
    let nextActive = activeId;
    if (isNew && (!activeId || profiles.length === 0 || !next.some((p) => p.id === activeId))) nextActive = clean.id;
    await saveModelStore(next, nextActive);
    setProfiles(next);
    setActiveId(nextActive);
    setEditing(null);
    setMsg('已保存 ✓（对话顶部可随时切换）');
  };

  const removeProfile = async (p: ModelProfile) => {
    const next = profiles.filter((x) => x.id !== p.id);
    const nextActive = activeId === p.id ? (next[0] ? next[0].id : '') : activeId;
    await saveModelStore(next, nextActive);
    setProfiles(next);
    setActiveId(nextActive);
    if (editing && editing.id === p.id) setEditing(null);
    setMsg(next.length ? '已删除' : '已删除（现在没有模型配置了）');
  };

  const useProfile = async (p: ModelProfile) => {
    await saveModelStore(profiles, p.id);
    setActiveId(p.id);
    setMsg(`当前使用：${p.name}`);
  };

  const refreshModels = async () => {
    if (busy || !editing) return;
    setBusy(true);
    setMsg('');
    const r = await listModels(editing);
    setBusy(false);
    if (r.ok) {
      setModels(r.models || []);
      setMsg(`连接成功，发现 ${(r.models || []).length} 个模型${(r.models || []).length ? '，点下面的模型名可填入' : ''}`);
    } else {
      setMsg('获取模型列表失败：' + r.error);
    }
  };

  const saveScripts = async (next: PageScriptRecord[]) => {
    setScripts(next);
    try { await chrome.storage.local.set({ pageScripts: next }); } catch { /* ignore */ }
  };
  const toggleScript = async (s: PageScriptRecord) => {
    await saveScripts(scripts.map((x) => (x.id === s.id ? { ...x, enabled: x.enabled === false } : x)));
  };
  const removeScript = async (s: PageScriptRecord) => {
    await saveScripts(scripts.filter((x) => x.id !== s.id));
  };

  /* ---------- 技能库 ---------- */
  const saveSkills = async (next: SkillRecord[]) => {
    setSkills(next);
    try { await chrome.storage.local.set({ [SKILLS_STORAGE_KEY]: next }); } catch { /* ignore */ }
  };
  const startAddSkill = () => {
    setSkillEditing({ ...EMPTY_SKILL, id: uid('sk') });
    setSkillIsNew(true);
    setSkillMsg('');
  };
  const startEditSkill = (s: SkillRecord) => {
    setSkillEditing({
      id: s.id, name: s.name, description: s.description || '', host: s.host || '', pathRegex: s.pathRegex || '',
      content: s.content || '', code: s.code || '', enabled: s.enabled !== false,
    });
    setSkillIsNew(false);
    setSkillMsg('');
  };
  const updSkill = (patch: Partial<SkillDraft>) => setSkillEditing((cur) => (cur ? { ...cur, ...patch } : cur));
  const saveSkillEditing = async () => {
    const d = skillEditing;
    if (!d) return;
    if (!d.name.trim()) { setSkillMsg('技能名称不能为空'); return; }
    if (!d.description.trim()) { setSkillMsg('一句话说明不能为空（写清什么时候该用这个技能）'); return; }
    if (!d.content.trim()) { setSkillMsg('技能正文不能为空'); return; }
    const rawHost = d.host.trim();
    const host = rawHost ? normalizeHost(rawHost) : '';
    if (rawHost && !host) { setSkillMsg('适用站点主机名无效，例如 www.example.com（留空 = 通用技能）'); return; }
    if (d.pathRegex.trim()) {
      try { new RegExp(d.pathRegex.trim()); } catch { setSkillMsg('路径正则不合法'); return; }
    }
    const now = Date.now();
    const old = skillIsNew ? null : skills.find((s) => s.id === d.id) || null;
    const rec = normalizeSkill({
      id: d.id || uid('sk'), name: d.name, description: d.description, host, pathRegex: d.pathRegex,
      content: d.content, code: d.code, enabled: d.enabled,
      createdAt: old ? old.createdAt : now, updatedAt: now,
      uses: old ? old.uses : undefined, lastUsedAt: old ? old.lastUsedAt : undefined,
    }, now);
    const next = old ? skills.map((s) => (s.id === rec.id ? rec : s)) : [rec, ...skills];
    await saveSkills(next);
    setSkillEditing(null);
    setSkillMsg(old ? `已保存技能「${rec.name}」✓` : `已新建技能「${rec.name}」✓`);
  };
  const removeSkill = async (s: SkillRecord) => {
    await saveSkills(skills.filter((x) => x.id !== s.id));
    if (skillEditing && skillEditing.id === s.id) setSkillEditing(null);
    setSkillMsg(`已删除技能「${s.name}」`);
  };
  const toggleSkill = async (s: SkillRecord) => {
    await saveSkills(skills.map((x) => (x.id === s.id ? { ...x, enabled: !(x.enabled !== false), updatedAt: Date.now() } : x)));
  };
  const exportSkills = () => {
    if (!skills.length) { setSkillMsg('技能库还是空的，没有可导出的技能'); return; }
    const payload = { version: 1, exportedAt: new Date().toISOString(), skills };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.href = URL.createObjectURL(blob);
    a.download = `page-insight-skills-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    setSkillMsg(`已导出 ${skills.length} 个技能`);
  };
  const importSkillsFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const incoming = parseSkillsImport(text);
      const merged = mergeSkills(skills, incoming);
      await saveSkills(merged.skills);
      setSkillMsg(`已导入 ${incoming.length} 个技能（新增 ${merged.added}，更新 ${merged.updated}）✓`);
    } catch (e: any) {
      setSkillMsg('导入失败：' + String((e && e.message) || e));
    }
  };

  return (
    <div class="opt-wrap">
      <h1>页面洞察 · 设置</h1>
      <p class="opt-desc">模型和页面小工具都在这里管理，配置只保存在本机浏览器里。对话顶部的下拉可直接切换模型。</p>

      <div class="opt-card">
        <h2 class="opt-h2">模型</h2>
        <p class="opt-hint">支持 OpenAI 兼容的 <code>/chat/completions</code>（带 tools / function calling）。本地 Ollama、LM Studio 和云端服务都走同一套配置。</p>
        {!loaded && <div class="opt-hint">读取中…</div>}
        {loaded && profiles.length === 0 && <div class="opt-hint">还没有模型配置，点下面「＋ 添加模型」。</div>}
        {profiles.map((p) => (
          <div class={`prof-row ${p.id === activeId ? 'on' : ''}`}>
            <div class="prof-main">
              <div class="prof-name">
                {p.name}
                {p.id === activeId && <span class="badge badge-on">当前使用</span>}
                {p.supportsVision !== false && <span class="badge">支持图片</span>}
              </div>
              <div class="prof-meta">模型：{p.model || '（未填）'} · 接口：{p.baseUrl || '（未填）'}{p.apiKey ? ' · 已填 Key' : ''}</div>
            </div>
            <div class="prof-actions">
              {p.id !== activeId && <button class="btn btn-sm" onClick={() => void useProfile(p)}>设为当前</button>}
              <button class="btn btn-sm" onClick={() => startEdit(p)}>编辑</button>
              <button class="btn btn-sm" onClick={() => void removeProfile(p)}>删除</button>
            </div>
          </div>
        ))}
        {!editing && (
          <div class="opt-actions" style="margin-top:10px">
            <button class="btn btn-primary" onClick={startAdd}>＋ 添加模型</button>
            {msg && <span class="opt-msg">{msg}</span>}
          </div>
        )}

        {editing && (
          <div class="prof-editor">
            <h3>{isNew ? '添加模型' : '编辑模型'}</h3>
            <div class="opt-row">
              <label>显示名称</label>
              <input type="text" value={editing.name} placeholder="例如 本地 Qwen / 云端 DeepSeek"
                onInput={(e) => upd({ name: (e.target as HTMLInputElement).value })} />
            </div>
            <div class="opt-row">
              <label>接口地址（Base URL）</label>
              <input type="text" value={editing.baseUrl} placeholder="http://localhost:11434/v1"
                onInput={(e) => upd({ baseUrl: (e.target as HTMLInputElement).value })} />
              <div class="opt-hint">
                本地示例：
                <button class="link-btn" onClick={() => upd({ baseUrl: 'http://localhost:11434/v1' })}>Ollama（:11434/v1）</button>
                ·
                <button class="link-btn" onClick={() => upd({ baseUrl: 'http://localhost:1234/v1' })}>LM Studio（:1234/v1）</button>
              </div>
            </div>
            <div class="opt-row">
              <label>模型名称</label>
              <div class="opt-inline">
                <input type="text" value={editing.model} placeholder="例如 qwen2.5:7b / deepseek-chat"
                  onInput={(e) => upd({ model: (e.target as HTMLInputElement).value })} />
                <button class="btn" onClick={() => void refreshModels()} disabled={busy || !editing.baseUrl.trim()}>{busy ? '连接中…' : '刷新模型列表'}</button>
              </div>
              {models.length > 0 && (
                <div class="model-list">
                  {models.map((m) => (
                    <button class={`model-chip ${editing.model === m ? 'on' : ''}`} onClick={() => upd({ model: m })}>{m}</button>
                  ))}
                </div>
              )}
            </div>
            <div class="opt-row">
              <label>API Key（本地模型通常留空）</label>
              <input type="password" value={editing.apiKey} placeholder="sk-..."
                onInput={(e) => upd({ apiKey: (e.target as HTMLInputElement).value })} />
              <div class="opt-hint">明文保存在浏览器本地存储（chrome.storage.local），仅在请求你配置的接口时作为 Bearer 头发送。</div>
            </div>
            <div class="opt-row opt-row-short">
              <label>temperature</label>
              <input type="number" step="0.1" min="0" max="1" value={String(editing.temperature ?? 0.2)}
                onInput={(e) => upd({ temperature: Number((e.target as HTMLInputElement).value) })} />
            </div>
            <div class="opt-row">
              <label class="opt-check">
                <input type="checkbox" checked={editing.supportsVision !== false}
                  onChange={(e) => upd({ supportsVision: (e.target as HTMLInputElement).checked })} />
                这个模型支持图片输入（视觉）
              </label>
              <div class="opt-hint">勾选后，对话框里粘贴/拖入的图片会作为多模态消息发给模型；不勾选则图片不会发出（会附一句提示）。</div>
            </div>
            <div class="opt-actions">
              <button class="btn btn-primary" onClick={() => void saveEditing()}>保存</button>
              <button class="btn" onClick={() => { setEditing(null); setMsg(''); }}>取消</button>
              {msg && <span class="opt-msg">{msg}</span>}
            </div>
          </div>
        )}
      </div>

      <div class="opt-card">
        <h2 class="opt-h2">已安装的页面小工具</h2>
        <p class="opt-hint">在对话框里让模型“写个页面小工具”，试跑通过后点【安装到页面】就会出现在这里。装好后打开对应站点的网页，右下角会自动出现按钮。</p>
        {scripts.length === 0 && <div class="opt-hint">还没有安装任何小工具。</div>}
        {scripts.map((s) => (
          <div class="prof-row">
            <div class="prof-main">
              <div class="prof-name">
                {s.name}
                <span class={`badge ${s.enabled === false ? '' : 'badge-on'}`}>{s.enabled === false ? '已停用' : '已启用'}</span>
              </div>
              <div class="prof-meta">
                站点：{s.host}{s.pathRegex ? ' · 路径：' + s.pathRegex : ' · 全站'} · 按钮「{s.button}」
                {s.lastTest && typeof s.lastTest.count === 'number' ? ` · 上次试跑 ${s.lastTest.count} 集` : ''}
              </div>
              <details><summary>查看代码</summary><pre class="code-pre">{s.code}</pre></details>
            </div>
            <div class="prof-actions">
              <button class="btn btn-sm" onClick={() => void toggleScript(s)}>{s.enabled === false ? '启用' : '停用'}</button>
              <button class="btn btn-sm" onClick={() => void removeScript(s)}>删除</button>
            </div>
          </div>
        ))}
      </div>

      <div class="opt-card">
        <h2 class="opt-h2">技能库</h2>
        <p class="opt-hint">
          技能是 SKILL.md 式的经验文档（名称 + 一句话说明何时用 + 正文 + 可选的已验证脚本）。对话里只把目录给模型看，命中时模型自己用 <code>read_skill</code> 读全文照着做；你也可以说“把这个总结成技能”或让模型调 <code>create_skill</code> 新建。点页面小工具卡片上的【存为技能】也会存到这里。
        </p>
        {skills.length === 0 && <div class="opt-hint">技能库还是空的。可以在对话里让模型总结，或点下面「＋ 新建技能」。</div>}
        {skills.map((s) => (
          <div class="prof-row">
            <div class="prof-main">
              <div class="prof-name">
                ✨ {s.name}
                <span class={`badge ${s.enabled === false ? '' : 'badge-on'}`}>{s.enabled === false ? '已停用' : '已启用'}</span>
                <span class="badge">{s.host ? '站点：' + s.host : '通用'}</span>
                {s.code && <span class="badge">带脚本</span>}
                {Number(s.uses) > 0 && <span class="badge">用过 {s.uses} 次</span>}
              </div>
              <div class="prof-meta">
                {s.description || '（没有一句话说明）'}
                {s.pathRegex ? ' · 路径：' + s.pathRegex : ''}
              </div>
              <details><summary>查看技能全文（SKILL.md 预览）</summary><pre class="code-pre skill-pre">{formatSkillMarkdown(s)}</pre></details>
            </div>
            <div class="prof-actions">
              <button class="btn btn-sm" onClick={() => void toggleSkill(s)}>{s.enabled === false ? '启用' : '停用'}</button>
              <button class="btn btn-sm" onClick={() => startEditSkill(s)}>编辑</button>
              <button class="btn btn-sm" onClick={() => void removeSkill(s)}>删除</button>
            </div>
          </div>
        ))}
        <div class="opt-actions" style="margin-top:10px">
          <button class="btn btn-primary" onClick={startAddSkill}>＋ 新建技能</button>
          <button class="btn" onClick={exportSkills} disabled={skills.length === 0}>导出 JSON</button>
          <input ref={importInput} type="file" accept=".json,application/json" style="display:none"
            onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; void importSkillsFile(f); (e.target as HTMLInputElement).value = ''; }} />
          <button class="btn" onClick={() => importInput.current?.click()}>导入 JSON</button>
          {skillMsg && <span class="opt-msg">{skillMsg}</span>}
        </div>
        {skillEditing && (
          <div class="prof-editor">
            <h3>{skillIsNew ? '新建技能' : '编辑技能'}</h3>
            <div class="opt-row">
              <label>技能名称</label>
              <input type="text" value={skillEditing.name} placeholder="例如 示例站点-抓M3U8"
                onInput={(e) => updSkill({ name: (e.target as HTMLInputElement).value })} />
            </div>
            <div class="opt-row">
              <label>一句话说明（什么时候该用）</label>
              <input type="text" value={skillEditing.description} placeholder="例如 在示例站点列表页想抓全部剧集的 M3U8 时使用"
                onInput={(e) => updSkill({ description: (e.target as HTMLInputElement).value })} />
            </div>
            <div class="opt-row">
              <label>适用站点主机名（可选，留空 = 通用技能）</label>
              <input type="text" value={skillEditing.host} placeholder="www.example.com"
                onInput={(e) => updSkill({ host: (e.target as HTMLInputElement).value })} />
            </div>
            <div class="opt-row">
              <label>路径正则（可选，只在 pathname 匹配时生效）</label>
              <input type="text" value={skillEditing.pathRegex} placeholder="^/list/"
                onInput={(e) => updSkill({ pathRegex: (e.target as HTMLInputElement).value })} />
            </div>
            <div class="opt-row">
              <label>技能正文（Markdown：页面规律、步骤、注意事项）</label>
              <textarea class="skill-textarea" rows={8} value={skillEditing.content} placeholder="## 页面规律&#10;...&#10;## 步骤&#10;..."
                onInput={(e) => updSkill({ content: (e.target as HTMLTextAreaElement).value })} />
            </div>
            <div class="opt-row">
              <label>附带脚本（可选：已验证的页面小工具 code，模型可直接复用）</label>
              <textarea class="skill-textarea code-textarea" rows={6} value={skillEditing.code} placeholder="piScript({ ... });"
                onInput={(e) => updSkill({ code: (e.target as HTMLTextAreaElement).value })} />
            </div>
            <div class="opt-actions">
              <button class="btn btn-primary" onClick={() => void saveSkillEditing()}>保存技能</button>
              <button class="btn" onClick={() => { setSkillEditing(null); setSkillMsg(''); }}>取消</button>
            </div>
          </div>
        )}
      </div>

      <div class="opt-card opt-note">
        <h3>说明</h3>
        <ul>
          <li>分析（HTML/CSS/JS 解析、调用链、字面量索引、运行时观测）全部在本地完成；只有“对话”时才会把问题、页面摘要、工具查到的小段代码以及你发的图片发给上面选中的模型接口。</li>
          <li>模型需要支持工具调用（tool calling / function calling），例如 qwen2.5、llama3.1、deepseek 等；要发图片还需要模型本身支持视觉。</li>
          <li>页面小工具是模型写的 JS（跑在页面主世界里），安装前会在当前页面试跑一遍并给你看结果，你点【安装到页面】才会保存并挂上按钮；脚本只保存在本机，可在这里停用或删除。</li>
        </ul>
      </div>
    </div>
  );
}

render(<Options />, document.getElementById('app')!);