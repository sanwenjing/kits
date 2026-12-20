/** @jsxImportSource preact */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { engine } from '../engine/PageEngine';
import type { Patch, ScriptDraft } from '../shared/types';
import { renderMarkdown } from './markdown';
import { shortUrl } from '../shared/util';
import { compressImageFile } from '../shared/image';

function openSettingsPage() {
  try {
    if (new URLSearchParams(location.search).has('detached')) {
      // 独立小窗模式（360 等无侧边栏的浏览器）：设置页另开一个小窗，避免把面板页顶掉
      void chrome.windows.create({ url: chrome.runtime.getURL('options.html'), type: 'popup', width: 760, height: 900, focused: true });
      return;
    }
  } catch { /* ignore */ }
  try { void chrome.runtime.openOptionsPage(); } catch { /* ignore */ }
}

function handleCiteClick(e: any) {
  const el = (e.target as HTMLElement)?.closest?.('.cite');
  if (!el) return;
  const file = el.getAttribute('data-file') || '';
  const line = Number(el.getAttribute('data-line') || '1');
  engine.openSource(file, line);
}

/* ---------- 淡线条图标（豆包风） ---------- */
const IconSliders = () => (
  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <line x1="4" y1="7" x2="20" y2="7" /><circle cx="9" cy="7" r="2.2" fill="#fff" />
    <line x1="4" y1="12" x2="20" y2="12" /><circle cx="15" cy="12" r="2.2" fill="#fff" />
    <line x1="4" y1="17" x2="20" y2="17" /><circle cx="7" cy="17" r="2.2" fill="#fff" />
  </svg>
);
const IconPlus = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
);
const IconTarget = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" /></svg>
);
const IconImage = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><circle cx="8.5" cy="10" r="1.5" /><path d="M21 15.5l-4.8-4.8-7.2 7.2" /></svg>
);
const IconSend = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" /></svg>
);

const TYPE_LABEL: Record<string, string> = {
  dom: 'DOM 修改', css: 'CSS 覆盖', js: 'JS 补丁', 'js-live': 'Live Edit', response: '响应重写', runtime: '运行时值',
};
const STATUS_LABEL: Record<string, string> = {
  draft: '草案 · 待确认', applied: '已应用', reverted: '已撤销', failed: '失败', expired: '已失效',
};

function PatchCard({ patch }: { patch: Patch }) {
  return (
    <div class={`patch-card status-${patch.status}`}>
      <div class="patch-head">
        <span class="badge badge-type">{TYPE_LABEL[patch.type] || patch.type}</span>
        <span class={`badge badge-status st-${patch.status}`}>{STATUS_LABEL[patch.status] || patch.status}</span>
        <span class="patch-title">{patch.title}</span>
      </div>
      <div class="patch-target">目标：<code>{patch.target}</code> · {patch.scope === 'temp' ? '临时（刷新即还原）' : '持久'}</div>
      {patch.note && <div class="patch-note">理由：{patch.note}</div>}
      <pre class="diff-view">{patch.diff}</pre>
      {patch.error && <div class="patch-error">{patch.error}</div>}
      <div class="patch-actions">
        {patch.status === 'draft' && (
          <>
            <button class="btn btn-primary btn-sm" onClick={() => { void engine.applyPatch(patch.id); }}>应用</button>
            <button class="btn btn-sm" onClick={() => { void engine.revertPatch(patch.id); }}>放弃</button>
            <span class="muted">确认后才会生效</span>
          </>
        )}
        {patch.status === 'applied' && patch.revertable && (
          <button class="btn btn-sm" onClick={() => { void engine.revertPatch(patch.id); }}>撤销</button>
        )}
        {patch.status === 'applied' && !patch.revertable && (
          <span class="muted">运行时代码无法自动撤销，刷新页面即可还原</span>
        )}
      </div>
    </div>
  );
}

function ScriptCard({ draft }: { draft: ScriptDraft }) {
  const rec = draft.record;
  const t = draft.test;
  const [showCode, setShowCode] = useState(false);
  const target = `${rec.host}${rec.pathRegex ? ` · 路径 ${rec.pathRegex}` : ' · 全站'}`;
  return (
    <div class={`script-card sc-${draft.status}`}>
      <div class="script-head">
        <span class="badge badge-script">小工具</span>
        <span class="script-name">{rec.name}</span>
        {draft.status === 'testing' && <span class="badge st-draft">试跑中…</span>}
        {draft.status === 'tested' && <span class="badge st-applied">试跑通过</span>}
        {draft.status === 'failed' && <span class="badge st-failed">试跑未通过</span>}
        {draft.status === 'installed' && <span class="badge st-applied">已安装</span>}
      </div>
      {rec.description && <div class="script-desc">{rec.description}</div>}
      <div class="script-meta">站点：<code>{target}</code> · 按钮：<code>{rec.button}</code></div>
      {draft.status === 'testing' && <div class="script-test muted">正在当前页面试跑…（会真的跑一遍，稍等）</div>}
      {draft.status === 'installed' && (
        <div class="script-test ok">已保存。页面右下角会出现按钮「{rec.button}」，点它即可运行；以后打开这个站点会自动出现。</div>
      )}
      {t && draft.status !== 'testing' && draft.status !== 'installed' && (
        t.ok ? (
          <div class="script-test ok">
            <div>
              试跑通过：{t.counts ? `${t.counts.dramas} 部剧 · ${t.counts.lines} 条线路 · ${t.counts.episodes} 集` : `找到 ${t.count} 条`}（{((t.tookMs || 0) / 1000).toFixed(1)}s）
            </div>
            {(t.dramas || []).slice(0, 2).map((d) => {
              const eps = d.lines.reduce((n, l) => n + l.episodes.length, 0);
              return (
                <div class="script-item">
                  <div class="script-item-title">{d.title || '（未命名）'} <span class="muted">· {d.lines.length} 条线路 · {eps} 集</span></div>
                  {d.lines.slice(0, 3).map((l) => (
                    <div class="script-line">
                      <span class="script-line-name">{l.name}</span>
                      <span class="muted">{l.episodes.length} 集</span>
                    </div>
                  ))}
                  {d.lines.length > 3 && <div class="muted script-line">…共 {d.lines.length} 条线路</div>}
                </div>
              );
            })}
            {(t.dramas || []).length > 2 && <div class="muted">…共 {t.dramas!.length} 部剧</div>}
          </div>
        ) : <div class="script-test err">试跑未通过：{t.error || draft.error || '没有结果'}</div>
      )}
      {draft.error && draft.status === 'installed' && <div class="patch-error">{draft.error}</div>}
      {showCode && <pre class="code-pre">{rec.code}</pre>}
      <div class="patch-actions">
        {draft.status === 'tested' && <button class="btn btn-primary btn-sm" onClick={() => void engine.installDraft(draft.id)}>安装到页面</button>}
        {(draft.status === 'tested' || draft.status === 'failed') && (
          <button class="btn btn-sm" onClick={() => void engine.retestDraft(draft.id)}>重新试跑</button>
        )}
        {(draft.status === 'tested' || draft.status === 'failed') && (
          <button class="btn btn-sm" onClick={() => engine.discardDraft(draft.id)}>放弃</button>
        )}
        {draft.status === 'installed' && <button class="btn btn-sm" onClick={() => void engine.uninstallScript(rec.id)}>卸载</button>}
        {draft.skillId
          ? <span class="badge st-applied">已存为技能</span>
          : (draft.status === 'tested' || draft.status === 'installed') && (
            <button class="btn btn-sm" title="把这份已验证的脚本和做法存进技能库，下次直接复用" onClick={() => void engine.saveSkillFromDraft(draft.id)}>存为技能</button>
          )}
        <button class="btn btn-sm" onClick={() => setShowCode((v) => !v)}>{showCode ? '收起代码' : '查看代码'}</button>
      </div>
    </div>
  );
}

function ChatView() {
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [imgError, setImgError] = useState('');
  const [picking, setPicking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  });

  const addFiles = async (files: File[]) => {
    const imgs = files.filter((f) => /^image\//.test(f.type || '')).slice(0, 4);
    if (!imgs.length) return;
    setImgError('');
    const out: string[] = [];
    for (const f of imgs) {
      try {
        const url = await compressImageFile(f);
        if (url) out.push(url);
      } catch (e: any) {
        setImgError('图片处理失败：' + String(e?.message || e));
      }
    }
    if (out.length) setPendingImages((cur) => [...cur, ...out].slice(0, 4));
  };

  const send = () => {
    const text = input.trim();
    if (engine.busy) return;
    if (!text && pendingImages.length === 0) return;
    const imgs = pendingImages;
    setInput('');
    setPendingImages([]);
    setImgError('');
    void engine.send(text, imgs);
  };
  const onPick = async () => {
    if (picking) return;
    setPicking(true);
    const r = await engine.pickElement();
    setPicking(false);
    if (r?.selector) setInput(`分析元素 ${r.selector}：它绑定了哪些事件、命中哪些样式、作用是什么？`);
    else if (r?.error) setInput('');
  };

  const drafts = engine.scriptDrafts;
  const matchedSkills = engine.matchingSkills();
  const enabledSkills = engine.skills.filter((s) => s.enabled !== false);
  const useSkill = (name: string) => {
    if (engine.busy) return;
    void engine.send(`用「${name}」技能处理当前页面`);
  };
  const hints = [
    '帮我看看这个页面用了哪些脚本',
    '这个页面加载时执行了哪些函数？',
    '页面里这个值存在哪个变量里：',
  ];
  const canSend = !engine.busy && (!!input.trim() || pendingImages.length > 0);

  return (
    <div class="chat-wrap">
      <div class="chat-scroll" ref={scrollRef} onClick={handleCiteClick}>
        {engine.messages.length === 0 && (
          <div class="welcome">
            <div class="welcome-hello">你好，我是页面洞察</div>
            <div class="welcome-title">说说你的想法，我来读页面、写小工具</div>
            <div class="welcome-sub">回答会带 <code>文件:行号</code> 证据，点引用可跳到源码。</div>
            <div class="hints">
              {hints.map((h) => (
                <button class="hint-chip" onClick={() => setInput(h)}>
                  <span class="hint-text">{h}</span>
                  <span class="hint-arrow">›</span>
                </button>
              ))}
            </div>
            {engine.status !== 'ready' && (
              <div class="muted" style="margin-top:10px">
                {engine.status === 'error' ? (engine.indexError || '当前页面不可分析') : '页面索引准备中…'}
              </div>
            )}
            {enabledSkills.length > 0 && (
              <div class="welcome-scripts welcome-skills">
                <div class="welcome-scripts-title">技能库（点一下直接用；也可以在对话里说“用 XX 技能”）</div>
                {enabledSkills.map((s) => (
                  <div class="installed-row">
                    <button class="skill-chip" title={s.description} disabled={engine.busy} onClick={() => useSkill(s.name)}>✨ {s.name}</button>
                    <span class="muted installed-meta">{s.host || '通用'}{s.description ? ' · ' + s.description : ''}</span>
                  </div>
                ))}
              </div>
            )}
            {engine.installedScripts.length > 0 && (
              <div class="welcome-scripts">
                <div class="welcome-scripts-title">已安装的页面小工具（打开对应站点自动出现按钮）</div>
                {engine.installedScripts.map((s) => (
                  <div class="installed-row">
                    <span class="chip">🛠 {s.name}</span>
                    <span class="muted installed-meta">{s.host}{s.pathRegex ? ' · ' + s.pathRegex : ''} · 按钮「{s.button}」</span>
                    <button class="btn btn-xs" onClick={() => void engine.uninstallScript(s.id)}>卸载</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {engine.messages.map((m, idx) => (
          <div class={`msg msg-${m.role}`} key={m.id}>
            <div class="bubble">
              {m.images && m.images.length > 0 && (
                <div class="msg-imgs">
                  {m.images.map((src) => <img src={src} alt="用户图片" />)}
                </div>
              )}
              {m.pending && !m.content && <span class="thinking">思考中<span class="dots">…</span></span>}
              {m.content && <div class="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />}
              {m.role === 'error' && m.retry && idx === engine.messages.length - 1 && (
                <div class="msg-retry-row">
                  <button class="btn btn-primary btn-sm" disabled={engine.busy} onClick={() => void engine.retryMessage(m.id)}>重试</button>
                  <span class="muted">模型服务恢复后点这里重发上一条</span>
                </div>
              )}
              {m.trace && m.trace.length > 0 && (
                <details class="trace">
                  <summary>工具调用 {m.trace.length} 次（{m.trace.filter((t) => t.ok).length} 成功）</summary>
                  <div class="trace-list">
                    {m.trace.map((t) => (
                      <div class={`trace-item ${t.ok ? '' : 'trace-fail'}`}>
                        <div><strong>{t.name}</strong> <span class="muted">{t.ms}ms</span></div>
                        <div class="trace-args">{t.args}</div>
                        <div class="trace-preview">{t.preview}</div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        ))}
        {drafts.map((d) => <ScriptCard key={d.id} draft={d} />)}
        {engine.patches.map((p) => <PatchCard key={p.id} patch={p} />)}
      </div>

      <div
        class="composer-wrap"
        onDragOver={(e) => { e.preventDefault(); }}
        onDrop={(e: any) => {
          e.preventDefault();
          const fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []) as File[];
          if (fs.some((f) => /^image\//.test(f.type || ''))) void addFiles(fs);
        }}
      >
        {matchedSkills.length > 0 && (
          <div class="skill-hint-row">
            <span class="skill-hint-label">现成技能</span>
            {matchedSkills.map((s) => (
              <button class="skill-chip" title={s.description} disabled={engine.busy} onClick={() => useSkill(s.name)}>✨ {s.name}</button>
            ))}
          </div>
        )}
        <div class="composer">
          {pendingImages.length > 0 && (
            <div class="img-pending">
              {pendingImages.map((src, i) => (
                <div class="img-thumb">
                  <img src={src} alt="待发送图片" />
                  <button class="img-rm" title="移除" onClick={() => setPendingImages((cur) => cur.filter((_, k) => k !== i))}>×</button>
                </div>
              ))}
            </div>
          )}
          {engine.settings.supportsVision === false && pendingImages.length > 0 && (
            <div class="inline-note">当前模型未标记“支持图片”，图片不会发给模型（可在设置里勾选）。</div>
          )}
          {imgError && <div class="inline-err">{imgError}</div>}
          <textarea
            placeholder="说说你想做什么，比如：给这个页面加个小工具，或分析一下页面里的代码"
            value={input}
            rows={2}
            onInput={(e) => setInput((e.target as HTMLTextAreaElement).value)}
            onPaste={(e: any) => {
              const items = Array.from((e.clipboardData && e.clipboardData.items) || []) as any[];
              const files: File[] = [];
              for (const it of items) {
                if (it && it.kind === 'file' && /^image\//.test(it.type || '')) {
                  const f = it.getAsFile();
                  if (f) files.push(f);
                }
              }
              if (files.length) { e.preventDefault(); void addFiles(files); }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !(e as any).isComposing) { e.preventDefault(); send(); }
            }}
          />
          <div class="composer-bar">
            <div class="composer-left">
              <button class="tool-btn" title="开始一段新对话" onClick={() => void engine.newChat()} disabled={engine.busy || engine.messages.length === 0}>
                <IconPlus /><span>新对话</span>
              </button>
              <button class="tool-btn" title="在页面上点选一个元素再提问" onClick={onPick} disabled={picking || engine.status !== 'ready'}>
                <IconTarget /><span>{picking ? '请在页面点选…' : '选元素'}</span>
              </button>
              <button class="tool-btn" title="选择图片（也可以直接 Ctrl+V 粘贴截图，或把图片拖进来）" onClick={() => fileRef.current?.click()} disabled={engine.busy}>
                <IconImage /><span>图片</span>
              </button>
              <input
                type="file" accept="image/*" multiple ref={fileRef} style="display:none"
                onChange={(e: any) => { const fs = Array.from(e.target.files || []) as File[]; e.target.value = ''; void addFiles(fs); }}
              />
            </div>
            <div class="composer-right">
              {engine.busy && <span class="busy-text">运行中…</span>}
              <span class="model-wrap" title={`当前模型：${engine.settings.model || '未设置'}（点击切换）`}>
                <select
                  class="model-select"
                  value={engine.settings.id || ''}
                  disabled={engine.busy || engine.profiles.length === 0}
                  onChange={(e: any) => void engine.selectModel(e.target.value)}
                >
                  {engine.profiles.length === 0 && <option value="">未配置模型</option>}
                  {engine.profiles.map((p) => (
                    <option value={p.id}>{p.name}</option>
                  ))}
                </select>
              </span>
              <button class="send-btn" title="发送（Enter）" onClick={send} disabled={!canSend}>
                <IconSend />
              </button>
            </div>
          </div>
        </div>
        <div class="composer-hint">Enter 发送 · Shift+Enter 换行 · 可直接粘贴截图（Ctrl+V）</div>
      </div>
    </div>
  );
}

function SourceViewer() {
  const sv = engine.srcView;
  const idx = engine.index;
  if (!sv || !idx) return null;
  const f = idx.resolveFile(sv.file);
  if (!f) return null;
  const total = f.lineArr.length;
  const start = Math.max(1, sv.line - 30);
  const end = Math.min(total, Math.max(start + 59, sv.line + 30));
  const rows: number[] = [];
  for (let i = start; i <= end; i++) rows.push(i);
  return (
    <div class="modal-mask" onClick={(e) => { if (e.target === e.currentTarget) engine.closeSource(); }}>
      <div class="modal">
        <div class="modal-head">
          <strong>{f.meta.name}</strong>
          <span class="muted">第 {sv.line} / {total} 行</span>
          <span class="spacer" />
          <button class="btn btn-xs" onClick={() => engine.openSource(sv.file, Math.max(1, sv.line - 40))}>↑ 上翻</button>
          <button class="btn btn-xs" onClick={() => engine.openSource(sv.file, Math.min(total, sv.line + 40))}>↓ 下翻</button>
          <button class="btn btn-xs" onClick={() => engine.closeSource()}>关闭</button>
        </div>
        <div class="code-view">
          {rows.map((i) => (
            <div class={`code-line ${i === sv.line ? 'hl' : ''}`}>
              <span class="ln">{i}</span>
              <span class="lc">{f.lineArr[i - 1]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function drawerDiagLine(diag: any): string {
  const at = Array.isArray(diag && diag.attempts) ? diag.attempts : [];
  const parts: string[] = [];
  for (const a of at) {
    if (!a) continue;
    if (a.step === 'send' || a.step === 'send-after-inject') parts.push('内容脚本无响应（' + String(a.error || '').slice(0, 90) + '）');
    else if (a.step === 'inject') parts.push(a.ok ? '补注入成功' : '补注入失败（' + String(a.error || '').slice(0, 90) + '）');
  }
  return parts.join(' → ') || '未知原因';
}

function App() {
  const [, setTick] = useState(0);
  const [diag, setDiag] = useState<any>(null);

  useEffect(() => {
    const un = engine.subscribe(() => setTick((t) => t + 1));
    void engine.init();
    return un;
  }, []);

  // 仅独立小窗兜底时：读后台记下的“为什么没能内嵌抽屉”，显示原因，方便排查/重试
  useEffect(() => {
    let detached = false;
    try { detached = new URLSearchParams(location.search).has('detached'); } catch { /* ignore */ }
    if (!detached) return;
    const read = () => {
      try {
        chrome.storage.local.get('piDrawerDiag').then((r: any) => setDiag((r && r.piDrawerDiag) || null)).catch(() => {});
      } catch { /* ignore */ }
    };
    read();
    const onCh = (changes: any, area: string) => {
      if (area === 'local' && changes.piDrawerDiag) setDiag(changes.piDrawerDiag.newValue || null);
    };
    try { chrome.storage.onChanged.addListener(onCh); } catch { /* ignore */ }
    return () => { try { chrome.storage.onChanged.removeListener(onCh); } catch { /* ignore */ } };
  }, []);

  const dismissDiag = () => {
    setDiag(null);
    try { void chrome.storage.local.remove('piDrawerDiag'); } catch { /* ignore */ }
    try { void chrome.action.setBadgeText({ text: '' }); } catch { /* ignore */ }
  };

  const idx = engine.index;
  const stats = idx?.result.stats;
  const paused = engine.runtime.paused;

  return (
    <div class="app">
      {diag && (
        <div class="drawer-diag">
          <span>没能把面板内嵌到当前页面，已用独立小窗兜底：{drawerDiagLine(diag)}。刷新页面后再点一次扩展图标可重试内嵌。</span>
          <button class="link-btn" onClick={dismissDiag}>知道了</button>
        </div>
      )}
      <div class="topbar">
        <div class="brand-row">
          <span class="brand-dot" />
          <span class="brand">页面洞察</span>
          <span class="page-title" title={engine.url}>{engine.title || shortUrl(engine.url, 40) || '（未获取页面）'}</span>
          <button class="icon-btn" onClick={openSettingsPage} title="设置：模型与页面小工具管理"><IconSliders /></button>
        </div>
        <div class="stats-line">
          {engine.status === 'ready' && stats && (
            <span class="stats-text">JS {stats.jsFiles} · 文件 {stats.files} · 符号 {stats.symbols} · 常量 {stats.literals}{stats.skippedFiles > 0 ? ` · 跳过 ${stats.skippedFiles}` : ''}</span>
          )}
          {(engine.status === 'collecting' || engine.status === 'indexing') && <span class="chip chip-busy">{engine.statusText || '处理中…'}</span>}
          {engine.status === 'error' && <span class="chip chip-err">{engine.indexError || '索引失败'}</span>}
          <span class="spacer" />
          <button class="link-btn" onClick={() => void engine.reindex()} disabled={engine.status === 'collecting' || engine.status === 'indexing'}>重新索引</button>
          {engine.runtime.attached ? (
            <>
              <span class="dot dot-on" />
              <button class="link-btn" onClick={() => void engine.disableRuntime()}>关闭运行时</button>
            </>
          ) : (
            <>
              <span class="dot" />
              <button class="link-btn" onClick={() => { void engine.enableRuntime(); }} title="事件监听 / 断点 / 真实调用树等运行时工具需要它">开启运行时</button>
            </>
          )}
        </div>
        {engine.runtimeError && <div class="inline-err">{engine.runtimeError}</div>}
        {engine.runtimeNote && !engine.runtimeError && <div class="inline-note">{engine.runtimeNote}</div>}
        {paused && (
          <div class="paused-bar">
            <span>⏸ 页面已暂停：{paused.frames[0]?.functionName || '?'}（{shortUrl(paused.frames[0]?.url || '', 40)}:{paused.frames[0]?.line}）</span>
            <button class="btn btn-xs btn-primary" onClick={() => { void engine.runtime.resume(); }}>继续运行</button>
          </div>
        )}
      </div>

      <div class="body">
        <ChatView />
      </div>

      <SourceViewer />
    </div>
  );
}

render(<App />, document.getElementById('app')!);

// 调试/自动化测试入口（扩展页面自身可见，页面脚本访问不到）
(window as any).__engine = engine;

// 内嵌抽屉里的 CSV 导出：由扩展页面自己创建 blob + a[download]，
// 不受站点全局点击拦截影响，文件名也不会被浏览器下载接口改名。
if (window.parent && window.parent !== window) {
  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window.parent) return;
    const d: any = ev.data;
    if (!d || d.__pi !== 'extDownloadCsv' || typeof d.filename !== 'string' || typeof d.text !== 'string') return;
    const requestId = String(d.requestId || '');
    try {
      const blob = new Blob([d.text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = d.filename;
      a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      setTimeout(() => {
        try { a.remove(); } catch { /* ignore */ }
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      }, 2000);
      try { window.parent.postMessage({ __pi: 'extDownloadCsvResult', requestId, ok: true }, '*'); } catch { /* ignore */ }
    } catch (e: any) {
      try { window.parent.postMessage({ __pi: 'extDownloadCsvResult', requestId, ok: false, error: String((e && e.message) || e) }, '*'); } catch { /* ignore */ }
    }
  });
}