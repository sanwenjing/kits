// 页面索引：在 AnalyzeResult 之上提供查询能力（搜索、调用图遍历、字面量反查）
// 纯逻辑，不依赖浏览器 API，可在 Node 测试里直接用。
import type {
  ScriptInput, AnalyzeResult, FileInfo, SymbolInfo, CallEdge, LiteralHit, SymbolKind,
} from '../shared/types';

export interface IndexedFile {
  meta: FileInfo;
  source: string;
  lineArr: string[];
}

export interface SymbolBrief {
  id: string;
  name: string;
  display: string;
  kind: SymbolKind;
  file: string;
  line: number;
  endLine: number;
  className?: string | null;
}

export interface SearchHit { file: string; line: number; col: number; preview: string }

export class PageIndex {
  result: AnalyzeResult;
  files = new Map<string, IndexedFile>();
  symbols = new Map<string, SymbolInfo>();
  byName = new Map<string, SymbolInfo[]>();
  outgoing = new Map<string, CallEdge[]>();
  incoming = new Map<string, CallEdge[]>();
  literalExact = new Map<string, LiteralHit[]>();
  literals: LiteralHit[] = [];

  constructor(inputs: ScriptInput[], result: AnalyzeResult) {
    this.result = result;
    const metaByName = new Map(result.files.map((f) => [f.name, f]));
    for (const inp of inputs) {
      const meta: FileInfo = metaByName.get(inp.name) || {
        id: inp.name, name: inp.name, url: inp.url, kind: inp.kind,
        lines: inp.source.split('\n').length, size: inp.source.length, htmlStartLine: inp.htmlStartLine,
      };
      this.files.set(inp.name, { meta, source: inp.source, lineArr: inp.source.split('\n') });
    }
    for (const s of result.symbols) {
      this.symbols.set(s.id, s);
      const arr = this.byName.get(s.name) || [];
      arr.push(s);
      this.byName.set(s.name, arr);
    }
    for (const e of result.edges) {
      if (e.from) {
        const a = this.outgoing.get(e.from) || [];
        a.push(e);
        this.outgoing.set(e.from, a);
      }
      if (e.to) {
        const a = this.incoming.get(e.to) || [];
        a.push(e);
        this.incoming.set(e.to, a);
      }
    }
    for (const h of result.literals) {
      const a = this.literalExact.get(h.value) || [];
      a.push(h);
      this.literalExact.set(h.value, a);
      this.literals.push(h);
    }
  }

  displayName(s: SymbolInfo): string {
    if (s.kind === 'toplevel') return s.name;
    if (s.className && !s.name.startsWith(s.className + '.')) return `${s.className}.${s.name}`;
    return s.name;
  }

  brief(s: SymbolInfo): SymbolBrief {
    return {
      id: s.id, name: s.name, display: this.displayName(s), kind: s.kind,
      file: s.file, line: s.line, endLine: s.endLine, className: s.className,
    };
  }

  resolveFile(ref: string): IndexedFile | undefined {
    if (!ref) return undefined;
    const r = ref.trim();
    if (this.files.has(r)) return this.files.get(r);
    // 去掉路径前缀再匹配
    const base = r.split('/').pop() || r;
    if (this.files.has(base)) return this.files.get(base);
    for (const [name, f] of this.files) {
      if (name.toLowerCase() === base.toLowerCase()) return f;
    }
    for (const [name, f] of this.files) {
      if (f.meta.url && f.meta.url.endsWith(r)) return f;
    }
    return undefined;
  }

  resolveSymbols(ref: string): SymbolInfo[] {
    if (!ref) return [];
    const r = ref.trim();
    if (this.symbols.has(r)) return [this.symbols.get(r)!];
    const exact = this.byName.get(r) || [];
    if (exact.length) return exact;
    const dot = r.lastIndexOf('.');
    if (dot > 0) {
      const cls = r.slice(0, dot);
      const nm = r.slice(dot + 1);
      const m = (this.byName.get(nm) || []).filter((s) => s.className === cls || (s.className && s.className.endsWith('.' + cls)));
      if (m.length) return m;
    }
    return [];
  }

  findSymbols(query: string, limit = 25): SymbolBrief[] {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const scored: Array<{ s: SymbolInfo; score: number }> = [];
    for (const s of this.result.symbols) {
      if (s.kind === 'toplevel') continue;
      const dn = this.displayName(s).toLowerCase();
      const nm = s.name.toLowerCase();
      let score = 0;
      if (nm === q) score = 100;
      else if (dn === q) score = 95;
      else if (dn.startsWith(q)) score = 80;
      else if (nm.includes(q)) score = 60;
      else if (dn.includes(q)) score = 50;
      if (score > 0) {
        if (s.kind === 'function' || s.kind === 'method') score += 5;
        scored.push({ s, score });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.s.line - b.s.line);
    return scored.slice(0, limit).map((x) => this.brief(x.s));
  }

  getSource(file: string, startLine = 1, endLine?: number): any {
    const f = this.resolveFile(file);
    if (!f) return { error: `未找到文件：${file}。可用文件：${[...this.files.keys()].join(', ')}` };
    const total = f.lineArr.length;
    let s = Math.max(1, Math.floor(Number(startLine) || 1));
    let e = Math.min(total, Math.floor(Number(endLine) || s + 119));
    if (e < s) e = s;
    if (e - s + 1 > 200) e = s + 199;
    const code: string[] = [];
    for (let i = s; i <= e; i++) code.push(`${String(i).padStart(5, ' ')}| ${f.lineArr[i - 1] ?? ''}`);
    return { file: f.meta.name, start: s, end: e, totalLines: total, truncated: e < total, code: code.join('\n') };
  }

  outline(file: string): any {
    const f = this.resolveFile(file);
    if (!f) return { error: `未找到文件：${file}` };
    if (f.meta.kind !== 'inline' && f.meta.kind !== 'external') {
      return { file: f.meta.name, kind: f.meta.kind, lines: f.lineArr.length, note: '非 JS 文件，无函数大纲；可用 get_source 查看内容' };
    }
    const list = this.result.symbols
      .filter((s) => s.file === f.meta.name && s.kind !== 'toplevel')
      .slice(0, 150)
      .map((s) => ({ id: s.id, name: this.displayName(s), kind: s.kind, line: s.line, endLine: s.endLine }));
    return { file: f.meta.name, lines: f.lineArr.length, parseError: f.meta.parseError, symbols: list, count: list.length };
  }

  searchCode(query: string, opts: { regex?: boolean; file?: string; max?: number } = {}): { hits: SearchHit[]; truncated?: boolean; error?: string } {
    const q = String(query ?? '');
    if (!q) return { hits: [], error: 'query 不能为空' };
    const max = Math.min(Math.max(1, Math.floor(Number(opts.max) || 20)), 60);
    let matcher: (line: string) => number;
    if (opts.regex) {
      let re: RegExp;
      try { re = new RegExp(q, 'i'); } catch (e: any) { return { hits: [], error: '正则无效: ' + String(e?.message || e) }; }
      matcher = (line) => { const m = re.exec(line); return m ? m.index : -1; };
    } else {
      const needle = q.toLowerCase();
      matcher = (line) => line.toLowerCase().indexOf(needle);
    }
    let targets: IndexedFile[];
    if (opts.file) {
      const f = this.resolveFile(opts.file);
      if (!f) return { hits: [], error: `未找到文件：${opts.file}` };
      targets = [f];
    } else {
      targets = [...this.files.values()];
    }
    const hits: SearchHit[] = [];
    let truncated = false;
    outer: for (const f of targets) {
      const arr = f.lineArr;
      for (let i = 0; i < arr.length; i++) {
        const line = arr[i];
        if (!line) continue;
        const idx = matcher(line);
        if (idx >= 0) {
          if (hits.length >= max) { truncated = true; break outer; }
          hits.push({ file: f.meta.name, line: i + 1, col: idx + 1, preview: line.trim().slice(0, 220) });
        }
      }
    }
    return { hits, truncated };
  }

  traverse(ref: string, dir: 'in' | 'out', depth = 1): any {
    const syms = this.resolveSymbols(ref);
    if (!syms.length) return { error: `未找到符号："${ref}"。可先调用 find_symbol 查找` };
    if (syms.length > 1) {
      return {
        error: `"${ref}" 匹配到 ${syms.length} 个同名符号，请从候选中选一个符号 id 再查`,
        candidates: syms.slice(0, 12).map((s) => this.brief(s)),
      };
    }
    const start = syms[0];
    const d0 = Math.min(Math.max(1, Math.floor(Number(depth) || 1)), 3);
    const visited = new Set<string>([start.id]);
    const nodes: any[] = [];
    const unresolved: any[] = [];
    let frontier = [start.id];
    for (let d = 1; d <= d0; d++) {
      const next: string[] = [];
      for (const cur of frontier) {
        const edges = dir === 'in' ? (this.incoming.get(cur) || []) : (this.outgoing.get(cur) || []);
        for (const e of edges) {
          const otherId = dir === 'in' ? e.from : e.to;
          const edgeInfo: any = { kind: e.kind, confidence: e.confidence, at: `${e.file}:${e.line}` };
          if (e.label) edgeInfo.label = e.label;
          if (!otherId) {
            if (unresolved.length < 25) unresolved.push({ level: d, name: e.toName || e.label || '?', edge: edgeInfo });
            continue;
          }
          if (visited.has(otherId)) continue;
          visited.add(otherId);
          const s = this.symbols.get(otherId);
          if (!s) continue;
          if (nodes.length >= 80) continue;
          nodes.push({ level: d, ...this.brief(s), via: edgeInfo });
          next.push(otherId);
        }
      }
      frontier = next;
      if (!frontier.length) break;
    }
    return {
      symbol: this.brief(start),
      direction: dir === 'in' ? 'callers：谁（静态）调用了它' : 'callees：它（静态）调用了谁',
      depth: d0,
      nodes,
      unresolved,
      note: 'confidence=certain 为确定解析；probable 靠同名唯一匹配；unknown 为未解析/动态调用，记在 unresolved 里。',
    };
  }

  findCallPath(fromRef: string, toRef: string): any {
    const fromS = this.resolveSymbols(fromRef);
    const toS = this.resolveSymbols(toRef);
    if (fromS.length !== 1) return { error: fromS.length ? `from "${fromRef}" 有多个同名符号，请传符号 id` : `未找到 from 符号："${fromRef}"` };
    if (toS.length !== 1) return { error: toS.length ? `to "${toRef}" 有多个同名符号，请传符号 id` : `未找到 to 符号："${toRef}"` };
    const from = fromS[0].id, to = toS[0].id;
    if (from === to) return { found: true, path: [this.brief(fromS[0])] };
    const prev = new Map<string, { prevId: string; edge: CallEdge }>();
    const queue = [from];
    const seen = new Set<string>([from]);
    let visitedCount = 0;
    let found = false;
    while (queue.length && visitedCount < 5000) {
      const cur = queue.shift()!;
      visitedCount++;
      const edges = this.outgoing.get(cur) || [];
      for (const e of edges) {
        if (!e.to || seen.has(e.to)) continue;
        seen.add(e.to);
        prev.set(e.to, { prevId: cur, edge: e });
        if (e.to === to) { found = true; break; }
        queue.push(e.to);
      }
      if (found) break;
    }
    if (!found) return { found: false, from: this.brief(fromS[0]), to: this.brief(toS[0]), note: '静态调用图中未找到路径（可能在未解析的动态边处断了）' };
    const steps: any[] = [];
    let cur = to;
    while (cur !== from) {
      const p = prev.get(cur)!;
      const pSym = this.symbols.get(p.prevId);
      const cSym = this.symbols.get(cur);
      steps.unshift({
        from: pSym ? this.brief(pSym) : p.prevId, to: cSym ? this.brief(cSym) : cur,
        edge: { kind: p.edge.kind, confidence: p.edge.confidence, at: `${p.edge.file}:${p.edge.line}`, label: p.edge.label },
      });
      cur = p.prevId;
    }
    return { found: true, from: this.brief(fromS[0]), to: this.brief(toS[0]), steps, note: '这是静态最短路径之一，不代表唯一调用路径' };
  }

  findValue(query: string): any {
    const q = String(query ?? '');
    if (!q) return { error: 'value 不能为空' };
    const exact = (this.literalExact.get(q) || []).slice(0, 40);
    const similar: LiteralHit[] = [];
    if (q.length >= 2) {
      const ql = q.toLowerCase();
      outer: for (const [k, hits] of this.literalExact) {
        if (k === q || !k.toLowerCase().includes(ql)) continue;
        for (const h of hits) {
          if (similar.length >= 25) break outer;
          similar.push(h);
        }
      }
    }
    const code = this.searchCode(q, { max: 12 });
    return {
      value: q,
      literalHits: exact,
      similarLiteralHits: similar,
      codeHits: code.hits,
      note: 'literalHits：完全相等的字面量及其所属变量路径（owner）；similarLiteralHits：包含该子串的常量；codeHits：源码文本命中（含注释/压缩代码）。若都没找到，值可能是运行时算出来的，需要运行时工具。',
    };
  }

  literalList(limit = 80): LiteralHit[] {
    return this.literals.slice(0, limit);
  }
}