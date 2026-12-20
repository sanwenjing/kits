// 静态分析器：把 JS 源码解析成 符号表 / 调用图 / 字面量→变量索引
// 纯函数、无浏览器依赖，可在 Worker 或 Node 测试里直接运行。
import { parse } from 'acorn';
import type {
  ScriptInput, FileInfo, SymbolInfo, CallEdge, LiteralHit, AnalyzeResult,
  EdgeKind, Confidence, SymbolKind,
} from '../shared/types';

const MAX_PARSE_SIZE = 2_000_000;

const GLOBAL_IDENT_SKIP = new Set([
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent',
  'encodeURI', 'decodeURI', 'escape', 'unescape', 'Number', 'String', 'Boolean', 'Array', 'Object',
  'JSON', 'Math', 'Date', 'RegExp', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError',
  'Promise', 'Symbol', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Proxy', 'Reflect', 'BigInt', 'Intl',
  'ArrayBuffer', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array',
  'Float32Array', 'Float64Array', 'DataView', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'alert', 'confirm', 'prompt', 'console', 'eval',
  'Function', 'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader', 'FormData', 'Headers', 'Request',
  'Response', 'CustomEvent', 'Event', 'EventTarget', 'AbortController', 'TextEncoder', 'TextDecoder',
  'structuredClone', 'queueMicrotask', 'atob', 'btoa', 'globalThis', 'window', 'document', 'navigator',
  'location', 'history', 'localStorage', 'sessionStorage', 'performance', 'screen', 'XMLHttpRequest',
  'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'Image', 'Audio', 'Option', 'Worker',
]);

const GLOBAL_OBJ_NAMES = new Set([
  'window', 'document', 'console', 'JSON', 'Math', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'Date', 'RegExp', 'Promise', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
  'performance', 'screen', 'globalThis', 'self', 'top', 'parent', 'frames', 'Reflect', 'Intl',
]);

const BUILTIN_METHODS = new Set([
  'log', 'warn', 'error', 'info', 'debug', 'trace', 'stringify', 'parse', 'keys', 'values', 'entries',
  'assign', 'freeze', 'defineProperty', 'defineProperties', 'getOwnPropertyNames', 'getOwnPropertyDescriptor',
  'getPrototypeOf', 'create', 'isArray', 'from', 'is', 'now', 'random', 'floor', 'ceil', 'round', 'min',
  'max', 'abs', 'pow', 'sqrt', 'trim', 'trimStart', 'trimEnd', 'toLowerCase', 'toUpperCase', 'split',
  'join', 'slice', 'splice', 'push', 'pop', 'shift', 'unshift', 'concat', 'indexOf', 'lastIndexOf',
  'includes', 'startsWith', 'endsWith', 'replace', 'replaceAll', 'match', 'matchAll', 'search', 'charAt',
  'charCodeAt', 'substr', 'substring', 'padStart', 'padEnd', 'repeat', 'toString', 'valueOf', 'toFixed',
  'toPrecision', 'filter', 'map', 'forEach', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex',
  'findLast', 'flat', 'flatMap', 'sort', 'reverse', 'hasOwnProperty', 'add', 'delete', 'has', 'get', 'set',
  'clear', 'getItem', 'setItem', 'removeItem', 'key', 'querySelector', 'querySelectorAll', 'getElementById',
  'getElementsByClassName', 'getElementsByTagName', 'createElement', 'createElementNS', 'createTextNode',
  'appendChild', 'removeChild', 'insertBefore', 'replaceChild', 'append', 'prepend', 'remove', 'cloneNode',
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'preventDefault', 'stopPropagation',
  'stopImmediatePropagation', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute',
  'classList', 'closest', 'contains', 'focus', 'blur', 'click', 'then', 'catch', 'finally', 'bind', 'call',
  'apply', 'getContext', 'toDataURL', 'toBlob', 'toJSON', 'has', 'isConnected', 'matches', 'scrollIntoView',
  'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
]);

const EVENT_SHORTHANDS = new Set([
  'click', 'dblclick', 'change', 'submit', 'focus', 'blur', 'focusin', 'focusout', 'keydown', 'keyup',
  'keypress', 'mousedown', 'mouseup', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'mousemove',
  'input', 'scroll', 'resize', 'load', 'unload', 'error', 'select', 'contextmenu', 'wheel', 'touchstart',
  'touchend', 'touchmove', 'ready',
]);

function isFunctionNode(n: any): boolean {
  return !!n && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression');
}

function propName(key: any): string | null {
  if (!key) return null;
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'Literal' && (typeof key.value === 'string' || typeof key.value === 'number')) return String(key.value);
  return null;
}

function serializePath(n: any): string | null {
  if (!n) return null;
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'ThisExpression') return 'this';
  if (n.type === 'MemberExpression') {
    const base = serializePath(n.object);
    if (!base) return null;
    let prop: string | null = null;
    if (n.computed) {
      if (n.property?.type === 'Literal' && (typeof n.property.value === 'string' || typeof n.property.value === 'number')) prop = String(n.property.value);
      else return null;
    } else prop = n.property?.name ?? null;
    if (!prop) return null;
    return `${base}.${prop}`;
  }
  return null;
}

function calleeText(callee: any): string {
  const p = serializePath(callee);
  if (p) return p;
  if (callee?.type === 'MemberExpression' && callee.computed) return `${calleeText(callee.object)}[…]`;
  return 'fn';
}

function children(node: any): any[] {
  const out: any[] = [];
  if (!node || typeof node !== 'object') return out;
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range' || k === 'parent') continue;
    const v = node[k];
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c === 'object' && typeof c.type === 'string') out.push(c);
    } else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v);
  }
  return out;
}

function patternNames(p: any): string[] {
  const out: string[] = [];
  const visit = (n: any) => {
    if (!n) return;
    if (n.type === 'Identifier') out.push(n.name);
    else if (n.type === 'ObjectPattern') for (const pr of n.properties || []) visit(pr.value ?? pr.argument);
    else if (n.type === 'ArrayPattern') for (const e of n.elements || []) visit(e);
    else if (n.type === 'AssignmentPattern') visit(n.left);
    else if (n.type === 'RestElement') visit(n.argument);
  };
  visit(p);
  return out;
}

interface Scope {
  parent: Scope | null;
  fnId: string;
  bindings: Map<string, Binding>;
}
interface Binding {
  symbolId?: string;
  kind: 'func' | 'class' | 'var' | 'param' | 'other';
  className?: string;
  objectPath?: string;
}

class FileAnalyzer {
  file: FileInfo;
  source: string;
  lines: string[];
  ast: any;
  topId: string;
  symbols: SymbolInfo[] = [];
  edges: CallEdge[] = [];
  literals: LiteralHit[] = [];
  private counter = 0;
  private symById = new Map<string, SymbolInfo>();
  private nodeSymbol = new WeakMap<any, string>();
  private parentMap = new WeakMap<any, any>();
  private pathSymbols = new Map<string, string>();
  private classMethods = new Map<string, Map<string, string>>();
  private scopeByFn = new WeakMap<any, Scope>();
  private edgeKeys = new Set<string>();
  private literalKeys = new Set<string>();

  constructor(file: FileInfo, source: string, lines: string[], ast: any) {
    this.file = file;
    this.source = source;
    this.lines = lines;
    this.ast = ast;
    this.topId = `${file.id}#top`;
    this.symbols.push({
      id: this.topId, name: `(顶层) ${file.name}`, kind: 'toplevel', file: file.id,
      line: 1, endLine: lines.length, col: 0, className: null,
    });
  }

  run(): void {
    this.linkParents(this.ast, null);
    this.pass0(this.ast);
    const rootScope: Scope = { parent: null, fnId: this.topId, bindings: new Map() };
    this.pass1(this.ast, rootScope);
    this.pass2(this.ast, rootScope, [], []);
  }

  private linkParents(node: any, parent: any): void {
    if (!node || typeof node !== 'object') return;
    if (parent) this.parentMap.set(node, parent);
    for (const c of children(node)) this.linkParents(c, node);
  }

  // ---------- 工具 ----------
  private createSym(node: any, name: string, kind: SymbolKind, extra?: { className?: string | null }): SymbolInfo {
    const line = node?.loc?.start?.line ?? 1;
    const col = node?.loc?.start?.column ?? 0;
    const endLine = node?.loc?.end?.line ?? line;
    const id = `${this.file.id}#s${++this.counter}`;
    const sym: SymbolInfo = {
      id, name: (name || '匿名').slice(0, 80), kind, file: this.file.id,
      line, endLine, col, className: extra?.className ?? null,
    };
    this.symbols.push(sym);
    this.symById.set(id, sym);
    return sym;
  }

  private registerPath(p: string, sid: string): void {
    if (!p) return;
    this.pathSymbols.set(p, sid);
    for (const pref of ['window.', 'globalThis.', 'self.']) {
      if (p.startsWith(pref)) this.pathSymbols.set(p.slice(pref.length), sid);
    }
  }

  private addClassMethod(cls: string, method: string, sid: string): void {
    if (!cls) return;
    let m = this.classMethods.get(cls);
    if (!m) { m = new Map(); this.classMethods.set(cls, m); }
    m.set(method, sid);
  }

  private addEdge(from: string, to: string | null, kind: EdgeKind, confidence: Confidence, line: number, col = 0, label?: string, toName?: string): void {
    const key = `${from}|${to ?? toName ?? label ?? ''}|${kind}|${line}`;
    if (this.edgeKeys.has(key)) return;
    this.edgeKeys.add(key);
    const e: CallEdge = { from, to, kind, confidence, file: this.file.id, line, col };
    if (label) e.label = label;
    if (to == null && toName) e.toName = toName;
    this.edges.push(e);
  }

  private lookup(scope: Scope, name: string): Binding | undefined {
    let s: Scope | null = scope;
    while (s) {
      const b = s.bindings.get(name);
      if (b) return b;
      s = s.parent;
    }
    return undefined;
  }

  // ---------- Pass 0：收集函数/类/对象成员符号与路径 ----------
  private inferFnName(node: any): string {
    if (node.id?.name) return node.id.name;
    const p = this.parentMap.get(node);
    const line = node.loc?.start?.line ?? 1;
    if (!p) return `匿名函数@${line}`;
    if (p.type === 'VariableDeclarator' && p.init === node && p.id?.type === 'Identifier') return p.id.name;
    if (p.type === 'Property' && p.value === node) { const k = propName(p.key); if (k) return k; }
    if (p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') { const k = propName(p.key); if (k) return k; }
    if (p.type === 'AssignmentExpression' && p.right === node) {
      const left = p.left;
      if (left.type === 'MemberExpression') { const k = propName(left.property); if (k) return k; }
      if (left.type === 'Identifier') return left.name;
      const lp = serializePath(left); if (lp) return lp;
    }
    return `匿名函数@${line}`;
  }

  private classOfMethod(methodNode: any): string | null {
    const cls = this.parentMap.get(methodNode)?.parent; // MethodDefinition.parent 是 ClassBody 的父
    // 实际结构：FunctionExpression -> MethodDefinition -> ClassBody -> ClassDeclaration
    let p = this.parentMap.get(methodNode);
    if (p && p.type === 'MethodDefinition') p = this.parentMap.get(p);
    if (p && p.type === 'ClassBody') p = this.parentMap.get(p);
    if (p && (p.type === 'ClassDeclaration' || p.type === 'ClassExpression')) {
      const sid = this.nodeSymbol.get(p);
      const s = sid ? this.symById.get(sid) : null;
      if (s) return s.name;
      return p.id?.name || null;
    }
    return null;
  }

  private objectBasePath(objNode: any): string | null {
    const p = this.parentMap.get(objNode);
    if (!p) return null;
    if (p.type === 'VariableDeclarator' && p.init === objNode && p.id?.type === 'Identifier') return p.id.name;
    if (p.type === 'AssignmentExpression' && p.right === objNode && p.operator === '=') {
      const lp = serializePath(p.left);
      if (lp) return lp.replace(/^(window|globalThis|self)\./, '');
    }
    return null;
  }

  private registerObjectLiteral(obj: any, base: string, depth: number): void {
    if (depth > 3 || !obj || obj.type !== 'ObjectExpression') return;
    for (const prop of obj.properties || []) {
      if (prop.type !== 'Property' || prop.computed) continue;
      const key = propName(prop.key);
      if (!key) continue;
      const val = prop.value;
      if (isFunctionNode(val)) {
        let sid = this.nodeSymbol.get(val);
        if (!sid) {
          const sym = this.createSym(val, key, 'method', { className: base });
          sid = sym.id;
          this.nodeSymbol.set(val, sid);
        }
        this.registerPath(`${base}.${key}`, sid);
      } else if (val?.type === 'ObjectExpression') {
        this.registerObjectLiteral(val, `${base}.${key}`, depth + 1);
      } else if (val?.type === 'ClassExpression') {
        // 忽略类表达式成员
      }
    }
  }

  private pass0(node: any): void {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    const t = node.type;
    if (t === 'FunctionDeclaration' || t === 'FunctionExpression' || t === 'ArrowFunctionExpression') {
      if (!this.nodeSymbol.has(node)) {
        const parent = this.parentMap.get(node);
        let className: string | null = null;
        let kind: SymbolKind = 'function';
        if (parent && parent.type === 'MethodDefinition') {
          className = this.classOfMethod(node);
          kind = 'method';
        } else if (parent && parent.type === 'Property') {
          kind = 'method';
        }
        const name = this.inferFnName(node);
        const sym = this.createSym(node, name, kind, { className });
        this.nodeSymbol.set(node, sym.id);
        if (parent?.type === 'AssignmentExpression' && parent.right === node && parent.operator === '=') {
          const lp = serializePath(parent.left);
          if (lp) {
            this.registerPath(lp, sym.id);
            const m = /^(?:(?:window|globalThis|self)\.)?(.+?)\.prototype\.([A-Za-z_$][\w$]*)$/.exec(lp);
            if (m) {
              const clsFull = m[1];
              const clsLast = clsFull.split('.').pop() || clsFull;
              const method = m[2];
              this.addClassMethod(clsFull, method, sym.id);
              this.addClassMethod(clsLast, method, sym.id);
              this.registerPath(`${clsFull}.${method}`, sym.id);
              this.registerPath(`${clsLast}.${method}`, sym.id);
            }
          }
        }
      }
    } else if (t === 'ClassDeclaration' || t === 'ClassExpression') {
      if (!this.nodeSymbol.has(node)) {
        let name = node.id?.name;
        if (!name) {
          const p = this.parentMap.get(node);
          if (p?.type === 'VariableDeclarator' && p.id?.type === 'Identifier') name = p.id.name;
          else if (p?.type === 'AssignmentExpression') name = serializePath(p.left)?.split('.').pop();
          if (!name) name = `匿名类@${node.loc?.start?.line ?? 1}`;
        }
        const sym = this.createSym(node, name, 'class');
        this.nodeSymbol.set(node, sym.id);
        this.registerPath(name, sym.id);
      }
      const clsSym = this.symById.get(this.nodeSymbol.get(node)!);
      const clsName = clsSym?.name || '';
      for (const m of node.body?.body || []) {
        if ((m.type === 'MethodDefinition' || m.type === 'PropertyDefinition') && m.value && m.value.type === 'FunctionExpression') {
          const fn = m.value;
          if (!this.nodeSymbol.has(fn)) {
            const mn = propName(m.key) || `方法@${m.loc?.start?.line ?? 1}`;
            const msym = this.createSym(fn, mn, 'method', { className: clsName });
            this.nodeSymbol.set(fn, msym.id);
          }
          const sid = this.nodeSymbol.get(fn)!;
          const mn = this.symById.get(sid)!.name;
          this.addClassMethod(clsName, mn, sid);
          this.registerPath(`${clsName}.${mn}`, sid);
          this.registerPath(`${clsName}.prototype.${mn}`, sid);
        }
      }
    } else if (t === 'ObjectExpression') {
      const base = this.objectBasePath(node);
      if (base) this.registerObjectLiteral(node, base, 0);
    }
    for (const c of children(node)) this.pass0(c);
  }

  // ---------- Pass 1：作用域与绑定 ----------
  private makeFnScope(parent: Scope, fnNode: any, sid: string | undefined): Scope {
    const fs: Scope = { parent, fnId: sid || parent.fnId, bindings: new Map() };
    this.scopeByFn.set(fnNode, fs);
    return fs;
  }

  private bindParams(scope: Scope, params: any[]): void {
    for (const p of params || []) {
      if (!p) continue;
      if (p.type === 'Identifier') scope.bindings.set(p.name, { kind: 'param' });
      else if (p.type === 'AssignmentPattern' && p.left?.type === 'Identifier') scope.bindings.set(p.left.name, { kind: 'param' });
      else if (p.type === 'RestElement' && p.argument?.type === 'Identifier') scope.bindings.set(p.argument.name, { kind: 'param' });
      else for (const n of patternNames(p)) scope.bindings.set(n, { kind: 'param' });
    }
  }

  private hoist(scope: Scope, stmts: any[]): void {
    const visit = (n: any) => {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'FunctionDeclaration') {
        if (n.id) scope.bindings.set(n.id.name, { symbolId: this.nodeSymbol.get(n), kind: 'func' });
        return;
      }
      if (n.type === 'VariableDeclaration' && n.kind === 'var') {
        for (const d of n.declarations) {
          if (d.id.type === 'Identifier' && !scope.bindings.has(d.id.name)) scope.bindings.set(d.id.name, { kind: 'var' });
        }
      }
      if (n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return;
      for (const c of children(n)) visit(c);
    };
    for (const s of stmts || []) visit(s);
  }

  private bindingForDeclarator(d: any): Binding {
    const init = d.init;
    if (!init) return { kind: 'var' };
    if (isFunctionNode(init)) return { symbolId: this.nodeSymbol.get(init), kind: 'func' };
    if (init.type === 'ClassExpression' || init.type === 'ClassDeclaration') return { symbolId: this.nodeSymbol.get(init), kind: 'class' };
    if (init.type === 'ObjectExpression') return { kind: 'var', objectPath: d.id.name };
    if (init.type === 'NewExpression' && init.callee?.type === 'Identifier') return { kind: 'var', className: init.callee.name };
    return { kind: 'var' };
  }

  private pass1(node: any, scope: Scope): void {
    if (!node || typeof node !== 'object') return;
    switch (node.type) {
      case 'Program': {
        this.hoist(scope, node.body);
        for (const s of node.body) this.pass1(s, scope);
        return;
      }
      case 'FunctionDeclaration': {
        const sid = this.nodeSymbol.get(node);
        if (node.id) scope.bindings.set(node.id.name, { symbolId: sid, kind: 'func' });
        const fs = this.makeFnScope(scope, node, sid);
        if (node.id) fs.bindings.set(node.id.name, { symbolId: sid, kind: 'func' });
        this.bindParams(fs, node.params);
        if (node.body?.type === 'BlockStatement') {
          this.hoist(fs, node.body.body);
          for (const s of node.body.body) this.pass1(s, fs);
        }
        return;
      }
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const sid = this.nodeSymbol.get(node);
        const fs = this.makeFnScope(scope, node, sid);
        if (node.type === 'FunctionExpression' && node.id) fs.bindings.set(node.id.name, { symbolId: sid, kind: 'func' });
        this.bindParams(fs, node.params);
        if (node.body?.type === 'BlockStatement') {
          this.hoist(fs, node.body.body);
          for (const s of node.body.body) this.pass1(s, fs);
        } else if (node.body) {
          this.pass1(node.body, fs);
        }
        return;
      }
      case 'ClassDeclaration':
      case 'ClassExpression': {
        if (node.id) scope.bindings.set(node.id.name, { symbolId: this.nodeSymbol.get(node), kind: 'class' });
        for (const m of node.body?.body || []) {
          if (m.type === 'MethodDefinition' && m.value) this.pass1(m.value, scope);
          else if (m.type === 'PropertyDefinition' && m.value) this.pass1(m.value, scope);
          else if (m.type === 'StaticBlock') for (const s of m.body || []) this.pass1(s, scope);
        }
        return;
      }
      case 'VariableDeclaration': {
        for (const d of node.declarations) {
          if (d.id.type === 'Identifier') {
            if (!(d.init == null && node.kind === 'var' && scope.bindings.has(d.id.name))) {
              scope.bindings.set(d.id.name, this.bindingForDeclarator(d));
            }
          } else {
            for (const n of patternNames(d.id)) { if (!scope.bindings.has(n)) scope.bindings.set(n, { kind: 'other' }); }
          }
          if (d.init) this.pass1(d.init, scope);
        }
        return;
      }
      case 'AssignmentExpression': {
        if (node.operator === '=' && node.left?.type === 'Identifier') {
          if (isFunctionNode(node.right) || node.right?.type === 'ClassExpression') {
            const sid = this.nodeSymbol.get(node.right);
            if (sid) scope.bindings.set(node.left.name, { symbolId: sid, kind: isFunctionNode(node.right) ? 'func' : 'class' });
          } else if (node.right?.type === 'ObjectExpression') {
            scope.bindings.set(node.left.name, { kind: 'var', objectPath: node.left.name });
          } else if (node.right?.type === 'NewExpression' && node.right.callee?.type === 'Identifier') {
            scope.bindings.set(node.left.name, { kind: 'var', className: node.right.callee.name });
          }
        }
        if (node.left) this.pass1(node.left, scope);
        if (node.right) this.pass1(node.right, scope);
        return;
      }
      case 'CatchClause': {
        if (node.param?.type === 'Identifier') scope.bindings.set(node.param.name, { kind: 'other' });
        if (node.body) this.pass1(node.body, scope);
        return;
      }
      default:
        for (const c of children(node)) this.pass1(c, scope);
    }
  }

  // ---------- Pass 2：调用关系与字面量 ----------
  private pass2(node: any, scope: Scope, fnStack: string[], classStack: string[]): void {
    if (!node || typeof node !== 'object') return;
    const t = node.type;
    if (isFunctionNode(node)) {
      const sid = this.nodeSymbol.get(node) || fnStack[fnStack.length - 1] || this.topId;
      const fs = this.scopeByFn.get(node) || scope;
      fnStack.push(sid);
      if (node.body?.type === 'BlockStatement') {
        for (const s of node.body.body) this.pass2(s, fs, fnStack, classStack);
      } else if (node.body) {
        this.pass2(node.body, fs, fnStack, classStack);
      }
      fnStack.pop();
      return;
    }
    if (t === 'ClassDeclaration' || t === 'ClassExpression') {
      const clsName = this.symById.get(this.nodeSymbol.get(node) || '')?.name || '';
      const cs = [...classStack, clsName];
      for (const m of node.body?.body || []) {
        if ((m.type === 'MethodDefinition' || m.type === 'PropertyDefinition') && m.value) this.pass2(m.value, scope, fnStack, cs);
        else if (m.type === 'StaticBlock') for (const s of m.body || []) this.pass2(s, scope, fnStack, cs);
      }
      return;
    }
    switch (t) {
      case 'CallExpression':
        this.handleCall(node, scope, fnStack, classStack);
        for (const c of children(node)) this.pass2(c, scope, fnStack, classStack);
        return;
      case 'NewExpression':
        this.handleNew(node, scope, fnStack, classStack);
        for (const c of children(node)) this.pass2(c, scope, fnStack, classStack);
        return;
      case 'AssignmentExpression':
        this.handleAssign(node, scope, fnStack, classStack);
        for (const c of children(node)) this.pass2(c, scope, fnStack, classStack);
        return;
      case 'Literal':
        this.collectLiteral(node);
        return;
      case 'TemplateLiteral': {
        if (!node.expressions || node.expressions.length === 0) {
          const q = node.quasis?.[0]?.value?.cooked;
          if (typeof q === 'string') this.collectLiteralValue(q, node);
        } else {
          for (const c of children(node)) this.pass2(c, scope, fnStack, classStack);
        }
        return;
      }
      default:
        for (const c of children(node)) this.pass2(c, scope, fnStack, classStack);
    }
  }

  private resolveFunctionArg(arg: any, scope: Scope, classStack: string[] = []): string | null {
    if (!arg) return null;
    if (isFunctionNode(arg)) return this.nodeSymbol.get(arg) || null;
    if (arg.type === 'Identifier') {
      const b = this.lookup(scope, arg.name);
      return b?.symbolId && (b.kind === 'func' || b.kind === 'class') ? b.symbolId : null;
    }
    if (arg.type === 'MemberExpression' && !arg.computed && arg.object?.type !== 'ThisExpression') {
      const prop = arg.property?.name;
      if (prop) {
        const t = this.resolveMemberTarget(arg.object, prop, scope, classStack);
        if (t.id) return t.id;
      }
    }
    return null;
  }

  private resolveMemberTarget(obj: any, prop: string, scope: Scope, classStack: string[]): { id?: string; confidence?: Confidence; label?: string; silent?: boolean } {
    if (!obj) return {};
    if (obj.type === 'ThisExpression') {
      const cls = classStack[classStack.length - 1];
      if (cls) {
        const id = this.classMethods.get(cls)?.get(prop);
        if (id) return { id, confidence: 'certain' };
      }
      return { silent: true };
    }
    if (obj.type === 'Identifier') {
      const b = this.lookup(scope, obj.name);
      if (b?.className) {
        const id = this.classMethods.get(b.className)?.get(prop);
        if (id) return { id, confidence: 'certain' };
      }
      if (b?.symbolId) {
        const sym = this.symById.get(b.symbolId);
        if (sym?.kind === 'class') {
          const id = this.classMethods.get(sym.name)?.get(prop);
          if (id) return { id, confidence: 'certain' };
        }
      }
      if (b?.objectPath) {
        const p = this.pathSymbols.get(`${b.objectPath}.${prop}`);
        if (p) return { id: p, confidence: 'certain' };
      }
      const p0 = this.pathSymbols.get(`${obj.name}.${prop}`);
      if (p0) return { id: p0, confidence: 'certain' };
      if (GLOBAL_OBJ_NAMES.has(obj.name)) return { silent: true };
      return {};
    }
    const path = serializePath(obj);
    if (path) {
      const p = this.pathSymbols.get(`${path}.${prop}`);
      if (p) return { id: p, confidence: 'certain' };
      const stripped = path.replace(/^(window|globalThis|self)\./, '');
      if (stripped !== path) {
        const p2 = this.pathSymbols.get(`${stripped}.${prop}`);
        if (p2) return { id: p2, confidence: 'certain' };
      }
      const root = path.split('.')[0];
      if (GLOBAL_OBJ_NAMES.has(root) || root === 'this') return { silent: true };
    }
    return {};
  }

  private handleCall(node: any, scope: Scope, fnStack: string[], classStack: string[]): void {
    const from = fnStack[fnStack.length - 1] || this.topId;
    const callee = node.callee;
    const line = node.loc?.start?.line ?? 1;
    const col = node.loc?.start?.column ?? 0;
    const args: any[] = node.arguments || [];

    if (isFunctionNode(callee)) {
      const sid = this.nodeSymbol.get(callee);
      if (sid) this.addEdge(from, sid, 'direct', 'certain', line, col, '立即执行函数');
      return;
    }

    const linkedArgs = new Set<any>();
    const tryLinkArg = (arg: any, kind: EdgeKind, label: string) => {
      if (!arg) return;
      linkedArgs.add(arg);
      const tid = this.resolveFunctionArg(arg, scope, classStack);
      if (tid) {
        this.addEdge(from, tid, kind, 'certain', line, col, label);
      } else if (arg.type === 'Identifier') {
        this.addEdge(from, null, kind, 'unknown', line, col, `${label} → ${arg.name}`, arg.name);
      } else if (isFunctionNode(arg)) {
        // 匿名函数节点理论上都有符号，兜底忽略
      }
    };

    let skipMain = false;
    const prop: string | null = callee.type === 'MemberExpression'
      ? (callee.computed ? null : (callee.property?.name ?? null))
      : null;

    if (callee.type === 'Identifier') {
      const n = callee.name;
      if (n === 'setTimeout' || n === 'setInterval' || n === 'requestAnimationFrame' || n === 'requestIdleCallback' || n === 'queueMicrotask') {
        tryLinkArg(args[0], 'callback', n);
        skipMain = true;
      } else if (n === 'addEventListener' || n === 'attachEvent') {
        const ev = args[0]?.type === 'Literal' && typeof args[0].value === 'string' ? args[0].value : '?';
        tryLinkArg(args[1], 'event', ev);
        skipMain = true;
      }
    } else if (callee.type === 'MemberExpression' && prop) {
      if (prop === 'addEventListener' || prop === 'attachEvent') {
        const ev = args[0]?.type === 'Literal' && typeof args[0].value === 'string' ? args[0].value : '?';
        tryLinkArg(args[1], 'event', ev);
        skipMain = true;
      } else if (prop === 'removeEventListener' || prop === 'detachEvent' || prop === 'removeListener' || prop === 'off') {
        skipMain = true;
      } else if (prop === 'setTimeout' || prop === 'setInterval' || prop === 'requestAnimationFrame' || prop === 'requestIdleCallback' || prop === 'queueMicrotask') {
        tryLinkArg(args[0], 'callback', prop);
        skipMain = true;
      } else if (prop === 'then' || prop === 'catch' || prop === 'finally') {
        if (args[0]) tryLinkArg(args[0], 'callback', '.' + prop);
        skipMain = true;
      } else if (['map', 'forEach', 'filter', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'flatMap', 'sort'].includes(prop)) {
        if (args[0] && (isFunctionNode(args[0]) || this.resolveFunctionArg(args[0], scope, classStack))) {
          tryLinkArg(args[0], 'callback', '.' + prop);
          skipMain = true;
        }
      } else if (prop === 'on' || prop === 'once') {
        const handler = this.isArgFunctionLike(args[1], scope) ? args[1] : (this.isArgFunctionLike(args[2], scope) ? args[2] : null);
        if (handler) {
          const ev = args[0]?.type === 'Literal' && typeof args[0].value === 'string' ? args[0].value : '?';
          tryLinkArg(handler, 'event', ev);
        }
        skipMain = true;
      } else if (prop === 'addListener') {
        tryLinkArg(args[0], 'callback', 'addListener');
        skipMain = true;
      } else if (EVENT_SHORTHANDS.has(prop) && args.length >= 1 && this.isArgFunctionLike(args[0], scope)) {
        tryLinkArg(args[0], 'event', prop);
        skipMain = true;
      } else if (prop === 'call' || prop === 'apply' || prop === 'bind') {
        // foo.call(this, ...) → 指向 foo
        const obj = callee.object;
        let target: string | null = null;
        if (isFunctionNode(obj)) target = this.nodeSymbol.get(obj) || null;
        else if (obj.type === 'Identifier') target = this.resolveFunctionArg(obj, scope, classStack);
        else if (obj.type === 'MemberExpression' && !obj.computed && obj.object?.type !== 'ThisExpression') {
          const t = this.resolveMemberTarget(obj.object, obj.property?.name, scope, classStack);
          if (t.id) target = t.id;
        }
        if (target) this.addEdge(from, target, 'call-apply', 'certain', line, col, `.${prop}()`);
        skipMain = true;
      }
    }

    if (!skipMain) {
      if (callee.type === 'Identifier') {
        const nm = callee.name;
        if (!GLOBAL_IDENT_SKIP.has(nm)) {
          const b = this.lookup(scope, nm);
          if (b?.symbolId && (b.kind === 'func' || b.kind === 'class')) {
            this.addEdge(from, b.symbolId, 'direct', 'certain', line, col);
          } else if (b) {
            this.addEdge(from, null, 'direct', 'unknown', line, col, `${nm}（变量/参数，类型未知）`, nm);
          } else if (!nm.startsWith('_0x')) {
            this.addEdge(from, null, 'direct', 'unknown', line, col, nm, nm);
          }
        }
      } else if (callee.type === 'MemberExpression') {
        if (callee.computed) {
          const propTxt = serializePath(callee.property) || '?';
          this.addEdge(from, null, 'dynamic', 'unknown', line, col, `obj[${propTxt}]()`, `[${propTxt}]`);
        } else {
          const p = callee.property?.name || '?';
          const target = this.resolveMemberTarget(callee.object, p, scope, classStack);
          if (target.id) {
            this.addEdge(from, target.id, 'method', target.confidence || 'certain', line, col, target.label);
          } else if (!target.silent) {
            const cands = this.symbols.filter((s) => s.name === p && (s.kind === 'function' || s.kind === 'method'));
            if (cands.length === 1) {
              this.addEdge(from, cands[0].id, 'method', 'probable', line, col, '按名称匹配（唯一同名）');
            } else if (cands.length > 1) {
              this.addEdge(from, null, 'method', 'unknown', line, col, `${p}（同名候选 ${cands.length} 个）`, p);
            } else if (!BUILTIN_METHODS.has(p) && !p.startsWith('_0x')) {
              this.addEdge(from, null, 'method', 'unknown', line, col, p, p);
            }
          }
        }
      }
    }

    // 其余函数实参：通用回调边
    for (const a of args) {
      if (linkedArgs.has(a) || !a) continue;
      if (isFunctionNode(a)) {
        const sid = this.nodeSymbol.get(a);
        if (sid) this.addEdge(from, sid, 'callback', 'probable', line, col, `作为参数传给 ${calleeText(callee)}()`);
      } else if (a.type === 'Identifier') {
        const b = this.lookup(scope, a.name);
        if (b?.symbolId && (b.kind === 'func' || b.kind === 'class')) {
          this.addEdge(from, b.symbolId, 'callback', 'probable', line, col, `作为参数传给 ${calleeText(callee)}()`);
        }
      }
    }
  }

  private isArgFunctionLike(arg: any, scope: Scope): boolean {
    if (!arg) return false;
    if (isFunctionNode(arg)) return true;
    if (arg.type === 'Identifier') {
      const b = this.lookup(scope, arg.name);
      return !!b?.symbolId && (b.kind === 'func' || b.kind === 'class');
    }
    return false;
  }

  private handleNew(node: any, scope: Scope, fnStack: string[], classStack: string[]): void {
    const from = fnStack[fnStack.length - 1] || this.topId;
    const callee = node.callee;
    const line = node.loc?.start?.line ?? 1;
    const col = node.loc?.start?.column ?? 0;
    const nm: string | null = callee?.type === 'Identifier' ? callee.name : (callee?.type === 'MemberExpression' && !callee.computed ? callee.property?.name : null);
    if (callee?.type === 'Identifier') {
      if (!GLOBAL_IDENT_SKIP.has(callee.name)) {
        const b = this.lookup(scope, callee.name);
        if (b?.symbolId) this.addEdge(from, b.symbolId, 'new', 'certain', line, col);
      }
    } else if (callee?.type === 'MemberExpression' && !callee.computed) {
      const t = this.resolveMemberTarget(callee.object, callee.property?.name, scope, classStack);
      if (t.id) this.addEdge(from, t.id, 'new', 'certain', line, col);
    }
    if (nm === 'Promise' && node.arguments?.[0]) {
      const id = this.resolveFunctionArg(node.arguments[0], scope, classStack);
      if (id) this.addEdge(from, id, 'callback', 'certain', line, col, 'Promise 执行器');
    }
  }

  private handleAssign(node: any, scope: Scope, fnStack: string[], classStack: string[]): void {
    if (node.operator !== '=') return;
    const left = node.left;
    const from = fnStack[fnStack.length - 1] || this.topId;
    const line = node.loc?.start?.line ?? 1;
    const col = node.loc?.start?.column ?? 0;
    if (left?.type === 'MemberExpression' && !left.computed) {
      const prop = left.property?.name || '';
      if (/^on[a-z]/.test(prop)) {
        const id = this.resolveFunctionArg(node.right, scope, classStack);
        if (id) this.addEdge(from, id, 'event', 'certain', line, col, prop.slice(2));
      }
    }
  }

  private collectLiteral(node: any): void {
    if (typeof node.value === 'string' || typeof node.value === 'number') {
      this.collectLiteralValue(node.value, node);
    }
  }

  private collectLiteralValue(value: string | number, node: any): void {
    const p = this.parentMap.get(node);
    if (p) {
      if (p.type === 'Property' && p.key === node && !p.computed) return;
      if (p.type === 'MemberExpression' && p.property === node && p.computed) return;
      if (p.type === 'ImportDeclaration' || p.type === 'ExportNamedDeclaration' || p.type === 'ExportAllDeclaration') return;
      if (p.type === 'CallExpression' && p.callee?.type === 'Identifier' && p.callee.name === 'require') return;
      if (p.type === 'ExpressionStatement' && p.directive) return;
    }
    const sv = String(value);
    if (sv.length === 0 || sv.length > 400) return;
    const line = node.loc?.start?.line ?? 1;
    const col = node.loc?.start?.column ?? 0;
    const key = `${line}|${col}|${sv}`;
    if (this.literalKeys.has(key)) return;
    this.literalKeys.add(key);
    const owner = this.describeOwner(node);
    const srcLine = (this.lines[line - 1] || '').trim();
    this.literals.push({ value: sv, file: this.file.id, line, col, owner, snippet: srcLine.slice(0, 180) });
  }

  private enclosingFnName(node: any): string | null {
    let p = this.parentMap.get(node);
    while (p) {
      if (isFunctionNode(p)) {
        const s = this.symById.get(this.nodeSymbol.get(p) || '');
        return s ? s.name : null;
      }
      p = this.parentMap.get(p);
    }
    return null;
  }

  private describeOwner(node: any): string {
    let path = '';
    let cur = node;
    for (let i = 0; i < 30; i++) {
      const p = this.parentMap.get(cur);
      if (!p) break;
      if (p.type === 'Property' && p.value === cur) {
        const k = propName(p.key);
        if (k) path = path ? `${k}.${path}` : k;
        cur = p;
        continue;
      }
      if (p.type === 'ObjectExpression' || p.type === 'ArrayExpression') { cur = p; continue; }
      if (p.type === 'VariableDeclarator' && p.init === cur) {
        const n = p.id?.type === 'Identifier' ? p.id.name : '(解构)';
        return n + (path ? '.' + path : '');
      }
      if (p.type === 'AssignmentExpression' && p.right === cur) {
        const l = serializePath(p.left);
        return (l || '(赋值目标)') + (path ? '.' + path : '');
      }
      if (p.type === 'CallExpression' && (p.arguments || []).includes(cur)) {
        return `实参 of ${calleeText(p.callee)}() @${p.loc?.start?.line ?? '?'}` + (path ? ` .${path}` : '');
      }
      if (p.type === 'ReturnStatement') {
        const fn = this.enclosingFnName(p);
        return `返回值 of ${fn || '(匿名函数)'}` + (path ? ` .${path}` : '');
      }
      if (p.type === 'BinaryExpression' || p.type === 'LogicalExpression' || p.type === 'ConditionalExpression' || p.type === 'TemplateLiteral' || p.type === 'UnaryExpression' || p.type === 'SpreadElement' || p.type === 'AwaitExpression' || p.type === 'ExpressionStatement' || p.type === 'SequenceExpression' || p.type === 'AssignmentPattern' || p.type === 'YieldExpression' || p.type === 'NewExpression') {
        cur = p;
        continue;
      }
      break;
    }
    const fn = this.enclosingFnName(node);
    return `(表达式常量 @${node.loc?.start?.line ?? 1}${fn ? ` in ${fn}` : ''})` + (path ? ` .${path}` : '');
  }
}

export function analyzeScripts(inputs: ScriptInput[]): AnalyzeResult {
  const files: FileInfo[] = [];
  const symbols: SymbolInfo[] = [];
  const edges: CallEdge[] = [];
  const literals: LiteralHit[] = [];
  const errors: string[] = [];
  let skipped = 0;

  for (const inp of inputs) {
    const lines = inp.source.split('\n');
    const meta: FileInfo = {
      id: inp.name, name: inp.name, url: inp.url, kind: inp.kind,
      lines: lines.length, size: inp.source.length, htmlStartLine: inp.htmlStartLine,
    };
    files.push(meta);
    if (inp.kind !== 'inline' && inp.kind !== 'external') continue;
    if (!inp.source.trim()) { meta.parseError = '空脚本'; continue; }
    if (inp.source.length > MAX_PARSE_SIZE) {
      meta.parseError = '脚本过大，仅支持文本搜索与运行时观测';
      skipped++;
      continue;
    }
    let ast: any = null;
    let lastErr: any = null;
    for (const sourceType of ['module', 'script'] as const) {
      try {
        ast = parse(inp.source, {
          ecmaVersion: 'latest' as any,
          sourceType,
          locations: true,
          allowHashBang: true,
          allowReturnOutsideFunction: true,
          allowAwaitOutsideFunction: true,
          allowSuperOutsideMethod: true,
        });
        break;
      } catch (e) { lastErr = e; }
    }
    if (!ast) {
      meta.parseError = '解析失败: ' + String(lastErr?.message || lastErr).slice(0, 160);
      skipped++;
      continue;
    }
    try {
      const fa = new FileAnalyzer(meta, inp.source, lines, ast);
      fa.run();
      symbols.push(...fa.symbols);
      edges.push(...fa.edges);
      literals.push(...fa.literals);
    } catch (e: any) {
      meta.parseError = '分析异常: ' + String(e?.message || e).slice(0, 160);
      errors.push(`${inp.name}: ${meta.parseError}`);
    }
  }

  // 跨文件全局符号解析：classic script 共享全局作用域，某文件里调用了另一个文件的顶层函数
  const globalIndex = new Map<string, SymbolInfo[]>();
  for (const s of symbols) {
    if (s.kind === 'function' || s.kind === 'class') {
      const arr = globalIndex.get(s.name) || [];
      arr.push(s);
      globalIndex.set(s.name, arr);
    }
  }
  for (const e of edges) {
    if (e.to != null || !e.toName) continue;
    if (e.kind !== 'direct' && e.kind !== 'new' && e.kind !== 'callback' && e.kind !== 'event') continue;
    const cands = (globalIndex.get(e.toName) || []).filter((s) => s.file !== e.file);
    if (cands.length === 1) {
      e.to = cands[0].id;
      e.confidence = 'probable';
      e.label = (e.label ? e.label + '；' : '') + '跨文件全局匹配';
    } else if (cands.length > 1 && e.label) {
      e.label += `；跨文件同名候选 ${cands.length} 个`;
    }
  }

  return {
    files, symbols, edges, literals,
    stats: {
      files: files.length,
      jsFiles: files.filter((f) => f.kind === 'inline' || f.kind === 'external').length,
      symbols: symbols.length,
      edges: edges.length,
      literals: literals.length,
      skippedFiles: skipped,
    },
    errors,
  };
}