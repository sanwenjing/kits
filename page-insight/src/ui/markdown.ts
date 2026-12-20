// 极简 Markdown → 安全 HTML（先全量转义，再做结构替换；file:line 变成可点击引用）
export function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderMarkdown(md: string): string {
  let text = String(md || '');
  const blocks: string[] = [];
  text = text.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_m, code) => {
    blocks.push(`<pre class="md-code"><code>${escapeHtml(String(code).replace(/\n$/, ''))}</code></pre>`);
    return `\u0000BLOCK${blocks.length - 1}\u0000`;
  });
  let s = escapeHtml(text);
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  // 文件名:行号 → 可点击引用
  const citeRe = /([A-Za-z0-9_\u4e00-\u9fa5][\w\u4e00-\u9fa5.\-]*\.(?:js|mjs|cjs|ts|tsx|jsx|html|htm|css)):(\d+)/g;
  s = s.replace(citeRe, (_m, file, line) => `<span class="cite" data-file="${file}" data-line="${line}" title="点击查看源码">${file}:${line}</span>`);
  s = s.replace(/^#{1,4}\s+(.+)$/gm, '<div class="md-h">$1</div>');
  s = s.replace(/^\s*[-*]\s+/gm, '• ');
  s = s.replace(/\n/g, '<br/>');
  blocks.forEach((b, i) => { s = s.replace(`\u0000BLOCK${i}\u0000`, b); });
  return s;
}