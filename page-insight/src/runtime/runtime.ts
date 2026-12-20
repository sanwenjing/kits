// 运行时观测层：通过 chrome.debugger 调 Chrome DevTools Protocol (CDP)
// 提供：真实事件监听、window 值搜索、真实调用树(Profiler)、断点与作用域变量
import { shortUrl, sleep } from '../shared/util';

export interface CdpScript {
  scriptId: string;
  url: string;
  startLine: number;
  endLine: number;
  isModule?: boolean;
  sourceMapURL?: string;
}

export interface PausedFrame {
  index: number;
  callFrameId: string;
  functionName: string;
  scriptId: string;
  url: string;
  line: number;
  column: number;
  scopes: Array<{ type: string; objectId: string; name?: string }>;
}

export interface PausedState {
  reason: string;
  frames: PausedFrame[];
  at: number;
}

export class RuntimeManager {
  attached = false;
  tabId: number | null = null;
  scripts = new Map<string, CdpScript>();
  paused: PausedState | null = null;
  breakpointIds: string[] = [];
  autoResumeMs = 30000;
  notify: () => void = () => {};
  // Chrome 125+ 的 chrome.debugger 挂在 tab 目标上，页面级域（Runtime/Debugger/Profiler…）
  // 需要发到自动附加得到的 page 子会话；老内核（如 Chromium 122）为 null，直接发到根目标。
  sessionId: string | null = null;
  private sessionWaiters: Array<(sid: string | null) => void> = [];
  // CPU 采样：新版 Chrome 的 chrome.debugger tab 目标不暴露 Profiler 域，退回 Tracing 域的 cpu_profiler 事件
  private profilerMode: 'cdp' | 'tracing' | null = null;
  private traceActive = false;
  private traceEvents: any[] = [];
  private traceDone: (() => void) | null = null;
  private listenersBound = false;
  private pauseWaiters: Array<(p: PausedState | null) => void> = [];
  private autoResumeTimer: any = null;
  private autoResumedCount = 0;

  private onEvent = (source: any, method: string, params: any) => {
    if (!this.attached || !source || source.tabId !== this.tabId) return;
    if (method === 'Target.attachedToTarget') {
      // 自动附加上来的子目标：只认主页面（type=page）作为页面级域的会话
      const info = params && params.targetInfo;
      if (info && info.type === 'page' && params.sessionId) {
        if (!this.sessionId) {
          this.sessionId = params.sessionId;
          this.flushSessionWaiters(this.sessionId);
          this.notify();
        }
      }
      return;
    }
    if (method === 'Target.detachedFromTarget') {
      if (params && params.sessionId && params.sessionId === this.sessionId) {
        this.sessionId = null;
        this.notify();
      }
      return;
    }
    if (this.sessionId && source.sessionId && source.sessionId !== this.sessionId) return;
    if (method === 'Tracing.dataCollected') {
      if (this.traceActive && params && Array.isArray(params.value)) {
        for (const ev of params.value) {
          if (this.traceEvents.length >= 200000) break;
          this.traceEvents.push(ev);
        }
      }
      return;
    }
    if (method === 'Tracing.tracingComplete') {
      const done = this.traceDone;
      this.traceDone = null;
      if (done) done();
      return;
    }
    if (method === 'Debugger.scriptParsed') {
      const s: CdpScript = {
        scriptId: params.scriptId,
        url: params.url || '',
        startLine: params.startLine || 0,
        endLine: params.endLine || 0,
        isModule: !!params.isModule,
        sourceMapURL: params.sourceMapURL || '',
      };
      this.scripts.set(s.scriptId, s);
    } else if (method === 'Debugger.paused') {
      const frames: PausedFrame[] = (params.callFrames || []).map((f: any, index: number) => {
        const sc = this.scripts.get(f.location?.scriptId);
        return {
          index,
          callFrameId: f.callFrameId,
          functionName: f.functionName || '(匿名)',
          scriptId: f.location?.scriptId || '',
          url: sc?.url || '',
          line: (f.location?.lineNumber ?? 0) + 1,
          column: (f.location?.columnNumber ?? 0) + 1,
          scopes: (f.scopeChain || [])
            .map((s: any) => ({ type: s.type, objectId: s.object?.objectId, name: s.name }))
            .filter((s: any) => !!s.objectId),
        };
      });
      this.paused = { reason: params.reason || '', frames, at: Date.now() };
      this.scheduleAutoResume();
      const ws = this.pauseWaiters;
      this.pauseWaiters = [];
      ws.forEach((w) => w(this.paused));
      this.notify();
    } else if (method === 'Debugger.resumed') {
      this.clearTimer();
      this.paused = null;
      this.notify();
    } else if (method === 'Runtime.executionContextsCleared') {
      this.scripts.clear();
      this.breakpointIds = [];
      this.paused = null;
      this.clearTimer();
      this.notify();
    }
  };

  private onDetach = (source: any) => {
    if (source && this.tabId != null && source.tabId === this.tabId) {
      this.unbind();
      this.resetLocal();
      this.notify();
    }
  };

  private bind() {
    if (this.listenersBound) return;
    this.listenersBound = true;
    chrome.debugger.onEvent.addListener(this.onEvent as any);
    chrome.debugger.onDetach.addListener(this.onDetach as any);
  }

  private unbind() {
    if (!this.listenersBound) return;
    this.listenersBound = false;
    try { chrome.debugger.onEvent.removeListener(this.onEvent as any); } catch { /* ignore */ }
    try { chrome.debugger.onDetach.removeListener(this.onDetach as any); } catch { /* ignore */ }
  }

  private clearTimer() {
    if (this.autoResumeTimer) { clearTimeout(this.autoResumeTimer); this.autoResumeTimer = null; }
  }

  private scheduleAutoResume() {
    this.clearTimer();
    this.autoResumeTimer = setTimeout(() => {
      this.autoResumeTimer = null;
      if (this.paused) {
        this.autoResumedCount++;
        this.resume().catch(() => {});
      }
    }, this.autoResumeMs);
  }

  autoResumedCountValue(): number { return this.autoResumedCount; }

  private flushSessionWaiters(sid: string | null) {
    const ws = this.sessionWaiters;
    this.sessionWaiters = [];
    ws.forEach((w) => { try { w(sid); } catch { /* ignore */ } });
  }

  private waitForChildSession(timeoutMs: number): Promise<string | null> {
    if (this.sessionId) return Promise.resolve(this.sessionId);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeoutMs);
      this.sessionWaiters.push((sid) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(sid);
      });
    });
  }

  private resetLocal() {
    this.attached = false;
    this.tabId = null;
    this.sessionId = null;
    this.flushSessionWaiters(null);
    this.scripts.clear();
    this.breakpointIds = [];
    this.paused = null;
    this.clearTimer();
    const ws = this.pauseWaiters;
    this.pauseWaiters = [];
    ws.forEach((w) => w(null));
  }

  private rawSend(target: any, method: string, params: any = {}): Promise<any> {
    return (chrome.debugger.sendCommand as any)(target, method, params);
  }

  private async bootstrapSession(): Promise<void> {
    // Chrome 125+：挂到 tab 目标后，通过 Target.setAutoAttach(flatten) 拿到主页面的子会话
    const ua = String((globalThis as any).navigator?.userAgent || '');
    const major = parseInt((ua.match(/Chrome\/(\d+)/) || [])[1] || '0', 10);
    if (!(major >= 125)) return; // 老内核：页面就是根目标，走直发模式
    const wait = this.waitForChildSession(2000);
    try {
      await this.rawSend({ tabId: this.tabId }, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    } catch {
      return; // tab 目标不支持 Target 域时退回根目标直发
    }
    const sid = await wait;
    if (sid) this.sessionId = sid;
  }

  async attach(tabId: number): Promise<void> {
    if (this.attached && this.tabId === tabId) return;
    if (this.attached) await this.detach();
    this.tabId = tabId;
    this.sessionId = null;
    await chrome.debugger.attach({ tabId } as any, '1.3');
    this.attached = true;
    this.bind();
    try {
      await this.bootstrapSession();
      await this.send('Runtime.enable');
      await this.send('Debugger.enable');
      await this.send('DOM.enable');
      await this.send('CSS.enable');
    } catch (e) {
      await this.detach().catch(() => {});
      throw e;
    }
    this.notify();
  }

  async detach(): Promise<void> {
    const tabId = this.tabId;
    this.unbind();
    this.resetLocal();
    if (tabId != null) {
      try { await chrome.debugger.detach({ tabId } as any); } catch { /* ignore */ }
    }
    this.notify();
  }

  async send(method: string, params: any = {}): Promise<any> {
    if (this.tabId == null) throw new Error('运行时观测未开启');
    const target: any = { tabId: this.tabId };
    if (this.sessionId) target.sessionId = this.sessionId;
    return await (chrome.debugger.sendCommand as any)(target, method, params);
  }

  // ---------- 元素事件监听 ----------
  async getEventListeners(selector: string): Promise<any> {
    const sel = String(selector || '').trim();
    if (!sel) return { error: 'selector 不能为空' };
    const expr = sel === 'window' ? 'window' : sel === 'document'
      ? 'document'
      : `(function(){try{return document.querySelector(${JSON.stringify(sel)})}catch(e){return null}})()`;
    const r = await this.send('Runtime.evaluate', { expression: expr, objectGroup: 'pi-ev', silent: true });
    if (r.exceptionDetails) return { error: '页面求值失败' };
    if (!r.result || !r.result.objectId) return { error: `未找到元素：${sel}` };
    try {
      const res = await this.send('DOMDebugger.getEventListeners', { objectId: r.result.objectId, depth: 1, pierce: false });
      const listeners = (res.listeners || []).map((l: any) => {
        const sc = this.scripts.get(l.scriptId);
        return {
          type: l.type,
          useCapture: !!l.useCapture,
          passive: !!l.passive,
          once: !!l.once,
          url: shortUrl(sc?.url || '', 90),
          scriptId: l.scriptId || '',
          line: (l.lineNumber ?? -1) + 1,
          col: (l.columnNumber ?? 0) + 1,
          handler: (l.handler?.description || '').split('\n')[0].slice(0, 100),
        };
      });
      return { selector: sel, count: listeners.length, listeners, note: 'line/url 指向处理函数在已加载脚本中的位置（可作为 set_breakpoint 的参考，行号是脚本内绝对行号）' };
    } finally {
      try { await this.send('Runtime.releaseObjectGroup', { objectGroup: 'pi-ev' }); } catch { /* ignore */ }
    }
  }

  // ---------- 运行时找值：从 window 限深遍历 ----------
  async findValueInWindow(value: string): Promise<any> {
    const target = String(value ?? '');
    if (!target) return { error: 'value 不能为空' };
    const fn = `function(target, maxDepth, maxNodes) {
      var out = [];
      var seen = [];
      function isDom(v) { try { return v instanceof Node || v instanceof Window || v === window || v === document; } catch (e) { return false; } }
      var queue = [{ obj: window, path: 'window', depth: 0 }];
      seen.push(window);
      var visited = 0;
      while (queue.length && visited < maxNodes && out.length < 30) {
        var cur = queue.shift();
        if (cur.depth > maxDepth) continue;
        var keys;
        try { keys = Object.getOwnPropertyNames(cur.obj); } catch (e) { continue; }
        for (var i = 0; i < keys.length && out.length < 30; i++) {
          var k = keys[i];
          if (k === 'window' || k === 'self' || k === 'top' || k === 'parent' || k === 'frames' || k === 'globalThis' || k === 'document' || k === 'location') continue;
          var desc;
          try { desc = Object.getOwnPropertyDescriptor(cur.obj, k); } catch (e) { continue; }
          if (!desc || !('value' in desc)) continue;
          var v = desc.value;
          var isArr = false; try { isArr = Array.isArray(cur.obj); } catch (e) {}
          var p = cur.path + (isArr ? '[' + JSON.stringify(k) + ']' : /^[A-Za-z_$][\\w$]*$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']');
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            if (v === target || String(v) === String(target)) out.push({ path: p, type: typeof v, value: String(v).slice(0, 200) });
          } else if (v && typeof v === 'object' && typeof v !== 'function') {
            if (seen.indexOf(v) >= 0) continue;
            if (isDom(v)) continue;
            try { seen.push(v); } catch (e) {}
            visited++;
            queue.push({ obj: v, path: p, depth: cur.depth + 1 });
          }
        }
      }
      try {
        for (var s = 0; s < 2; s++) {
          var store = s === 0 ? window.localStorage : window.sessionStorage;
          var sname = s === 0 ? 'localStorage' : 'sessionStorage';
          for (var j = 0; j < store.length; j++) {
            var key = store.key(j); var val = store.getItem(key);
            if (val === String(target)) out.push({ path: sname + '[' + JSON.stringify(key) + ']', type: 'string', value: String(val).slice(0, 200) });
          }
        }
      } catch (e) {}
      return JSON.stringify(out);
    }`;
    const expression = `(${fn})(${JSON.stringify(target)}, 5, 25000)`;
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, timeout: 5000, silent: true });
    if (r.exceptionDetails) return { error: '遍历页面对象时出错：' + (r.exceptionDetails.text || '') };
    let matches: any[] = [];
    try { matches = JSON.parse(r.result?.value || '[]'); } catch { return { error: '遍历结果解析失败' }; }
    return {
      value: target,
      matchCount: matches.length,
      matches,
      note: '从 window 出发、深度≤5、最多 2.5 万个对象的数据属性遍历（跳过 getter 避免副作用），另查 localStorage / sessionStorage。找不到说明值可能在闭包局部变量、DOM 里或已计算成别的形式；局部/闭包变量可用 set_breakpoint + get_scope_vars 查。',
    };
  }

  // ---------- 真实调用树 ----------
  async profile(durationMs = 3000): Promise<any> {
    const dur = Math.min(Math.max(Math.floor(Number(durationMs) || 3000), 300), 15000);
    if (this.profilerMode !== 'tracing') {
      try {
        await this.send('Profiler.enable');
        await this.send('Profiler.start');
        await sleep(dur);
        const res = await this.send('Profiler.stop');
        this.profilerMode = 'cdp';
        return this.summarizeProfile(res.profile, dur);
      } catch {
        this.profilerMode = 'tracing'; // 新版 Chrome：tab 目标没有 Profiler 域，改用 Tracing 采集
      }
    }
    return await this.traceProfile(dur);
  }

  private async traceProfile(dur: number): Promise<any> {
    this.traceEvents = [];
    this.traceActive = true;
    let resolveDone: (() => void) | null = null;
    const done = new Promise<void>((r) => { resolveDone = r; });
    this.traceDone = resolveDone;
    try {
      await this.send('Tracing.start', { categories: 'disabled-by-default-v8.cpu_profiler', transferMode: 'ReportEvents' });
      await sleep(dur);
      await this.send('Tracing.end');
      await Promise.race([done, sleep(5000)]);
    } finally {
      this.traceActive = false;
      this.traceDone = null;
    }
    const out = this.summarizeTraceProfile(dur);
    this.traceEvents = [];
    return out;
  }

  // 解析 Tracing(disabled-by-default-v8.cpu_profiler) 产生的 Profile / ProfileChunk 事件（结构与 V8 CPU profile 一致）
  private summarizeTraceProfile(dur: number): any {
    interface TNode { id: number; name: string; url: string; line: number; parent?: number; children: number[]; hits: number; }
    const nodes = new Map<number, TNode>();
    let totalSamples = 0;
    for (const ev of this.traceEvents) {
      if (!ev || ev.name !== 'ProfileChunk' || ev.ph !== 'P') continue;
      const cp = ev.args && ev.args.data && ev.args.data.cpuProfile;
      if (!cp) continue;
      if (Array.isArray(cp.nodes)) {
        for (const n of cp.nodes) {
          if (!n || typeof n.id !== 'number' || nodes.has(n.id)) continue;
          const cf = n.callFrame || {};
          const sc = cf.scriptId ? this.scripts.get(String(cf.scriptId)) : undefined;
          const tn: TNode = {
            id: n.id,
            name: cf.functionName || '(匿名)',
            url: cf.url || sc?.url || '',
            line: (cf.lineNumber ?? 0) + 1,
            parent: typeof n.parent === 'number' ? n.parent : undefined,
            children: [],
            hits: 0,
          };
          nodes.set(n.id, tn);
        }
      }
      if (Array.isArray(cp.samples)) {
        for (const sid of cp.samples) {
          const tn = nodes.get(sid);
          if (tn) tn.hits++;
          totalSamples++;
        }
      }
    }
    for (const tn of nodes.values()) {
      if (tn.parent != null) { const p = nodes.get(tn.parent); if (p) p.children.push(tn.id); }
    }
    let built = 0;
    const build = (id: number, depth: number): any => {
      if (built > 160 || depth > 10) return null;
      const tn = nodes.get(id);
      if (!tn) return null;
      built++;
      const children = tn.children
        .map((cid) => build(cid, depth + 1))
        .filter((c) => c && c.hits > 0)
        .sort((a: any, b: any) => b.hits - a.hits)
        .slice(0, 10);
      return { name: tn.name, url: shortUrl(tn.url, 90), line: tn.line, hits: tn.hits, children };
    };
    const roots = [...nodes.values()].filter((n) => n.parent == null || !nodes.has(n.parent));
    let tree: any[] = [];
    for (const r of roots) {
      for (const cid of r.children) {
        const c = build(cid, 1);
        if (c && c.hits > 0) tree.push(c);
      }
    }
    tree = tree.sort((a, b) => b.hits - a.hits).slice(0, 12);
    return {
      durationMs: dur,
      totalSamples,
      totalHits: totalSamples,
      note: '这是实际执行过的调用树（CPU 采样），hits 越大耗时越长；与静态调用图互补。',
      tree,
    };
  }

  private summarizeProfile(profile: any, dur: number): any {
    const nodes: any[] = profile?.nodes || [];
    const map = new Map<number, any>();
    for (const n of nodes) map.set(n.id, n);
    let totalHits = 0;
    for (const n of nodes) totalHits += n.hitCount || 0;
    let count = 0;
    const build = (id: number, depth: number): any => {
      const n = map.get(id);
      if (!n || count > 160 || depth > 10) return null;
      count++;
      const cf = n.callFrame || {};
      const url = cf.url || this.scripts.get(cf.scriptId || '')?.url || '';
      const children = (n.children || [])
        .map((cid: number) => build(cid, depth + 1))
        .filter(Boolean)
        .sort((a: any, b: any) => b.hits - a.hits)
        .slice(0, 10);
      return {
        name: cf.functionName || '(匿名)',
        url: shortUrl(url, 90),
        line: (cf.lineNumber ?? -1) + 1,
        hits: n.hitCount || 0,
        children,
      };
    };
    const root = nodes.length ? build(nodes[0].id, 0) : null;
    return {
      durationMs: dur,
      totalSamples: profile?.samples?.length || 0,
      totalHits,
      note: '这是实际执行过的调用树（CPU 采样），hits 越大耗时越长；与静态调用图互补。',
      tree: root ? root.children : [],
    };
  }

  // ---------- 断点与暂停 ----------
  async setBreakpoint(scriptId: string, line: number): Promise<any> {
    const res = await this.send('Debugger.setBreakpoint', {
      location: { scriptId, lineNumber: Math.max(0, Math.floor(Number(line) || 1) - 1), columnNumber: 0 },
    });
    if (res.breakpointId) this.breakpointIds.push(res.breakpointId);
    return {
      breakpointId: res.breakpointId,
      actualLine: (res.actualLocation?.lineNumber ?? Math.max(0, line - 1)) + 1,
      actualScriptId: res.actualLocation?.scriptId,
    };
  }

  waitForPause(timeoutMs = 10000): Promise<PausedState | null> {
    if (this.paused) return Promise.resolve(this.paused);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, Math.max(500, Math.min(Number(timeoutMs) || 10000, 60000)));
      this.pauseWaiters.push((p) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(p);
      });
    });
  }

  getPausedSummary(): any {
    if (!this.paused) return null;
    return {
      reason: this.paused.reason,
      autoResumedCount: this.autoResumedCount,
      frames: this.paused.frames.map((f) => ({
        index: f.index,
        functionName: f.functionName,
        url: shortUrl(f.url, 90),
        line: f.line,
        column: f.column,
      })),
    };
  }

  async getScopeVars(frameIndex = 0): Promise<any> {
    if (!this.paused) return { error: '当前没有暂停。请先用 set_breakpoint 命中或让页面触发暂停' };
    const frame = this.paused.frames[frameIndex];
    if (!frame) return { error: `帧索引无效（当前共 ${this.paused.frames.length} 帧，最大 ${this.paused.frames.length - 1}）` };
    this.scheduleAutoResume(); // 用户在用工具读作用域，重置自动恢复计时
    const out: any[] = [];
    for (const sc of frame.scopes) {
      if (sc.type === 'global') continue;
      let props: any;
      try {
        props = await this.send('Runtime.getProperties', { objectId: sc.objectId, ownProperties: true, accessorPropertiesOnly: false, generatePreview: false });
      } catch { continue; }
      const vars: any[] = [];
      for (const p of (props.result || [])) {
        if (!p.value) continue;
        if (p.name && p.name.startsWith('.')) continue;
        const v = p.value;
        let val: string;
        if ('value' in v) val = typeof v.value === 'string' ? JSON.stringify(v.value).slice(0, 160) : String(v.value);
        else if (v.type === 'undefined') val = 'undefined';
        else if (v.type === 'function') val = `[function ${v.className || ''}]`;
        else val = String(v.description || v.className || v.type || '').slice(0, 160);
        vars.push({ name: p.name, value: val });
        if (vars.length >= 80) break;
      }
      out.push({ type: sc.type, name: sc.name, vars });
    }
    return {
      frameIndex: frame.index,
      functionName: frame.functionName,
      url: shortUrl(frame.url, 90),
      line: frame.line,
      scopes: out,
      note: '这是暂停那一刻作用域链里各变量的真实值（Local / Closure 等）。',
    };
  }

  async resume(): Promise<void> {
    if (!this.paused) return;
    try { await this.send('Debugger.resume'); } catch { /* ignore */ }
  }
}