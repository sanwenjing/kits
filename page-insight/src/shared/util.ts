// 通用小工具（无浏览器依赖，可在 node 测试中使用）

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function baseName(url: string): string {
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean).pop();
    return seg || u.hostname || 'script.js';
  } catch {
    const s = url.split('?')[0].split('#')[0].split('/').filter(Boolean).pop();
    return s || 'script.js';
  }
}

export function shortUrl(url: string, max = 60): string {
  const s = url.replace(/^https?:\/\//, '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + `…(截断，共 ${s.length} 字符)`;
}

export function uniqueName(desired: string, used: Set<string>): string {
  if (!used.has(desired)) { used.add(desired); return desired; }
  const dot = desired.lastIndexOf('.');
  const stem = dot > 0 ? desired.slice(0, dot) : desired;
  const ext = dot > 0 ? desired.slice(dot) : '';
  let i = 2;
  while (used.has(`${stem}-${i}${ext}`)) i++;
  const name = `${stem}-${i}${ext}`;
  used.add(name);
  return name;
}

/** 行级简单 diff（LCS；过大时退化为整块前后对比） */
export function simpleDiff(before: string, after: string, context = 2): string {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length, m = b.length;
  if (n * m > 250000) {
    return ['--- 修改前', ...a.slice(0, 200).map((l) => '- ' + l), '+++ 修改后', ...b.slice(0, 200).map((l) => '+ ' + l)].join('\n');
  }
  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: Array<{ t: ' ' | '-' | '+'; s: string }> = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ t: ' ', s: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: '-', s: a[i] }); i++; }
    else { ops.push({ t: '+', s: b[j] }); j++; }
  }
  while (i < n) ops.push({ t: '-', s: a[i++] });
  while (j < m) ops.push({ t: '+', s: b[j++] });
  // 只保留变更附近 context 行
  const keep = new Array(ops.length).fill(false);
  ops.forEach((op, idx) => {
    if (op.t !== ' ') {
      for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k++) keep[k] = true;
    }
  });
  const out: string[] = [];
  let skipped = false;
  for (let k = 0; k < ops.length; k++) {
    if (keep[k]) { out.push(ops[k].t + ' ' + ops[k].s); skipped = false; }
    else if (!skipped) { out.push('  …'); skipped = true; }
  }
  return out.join('\n') || '(无差异)';
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 把 file:line 引用归一化用于定位（去掉路径前缀，保留基名） */
export function normalizeFileRef(ref: string): string {
  const s = ref.trim().replace(/^\.?\//, '');
  return s;
}