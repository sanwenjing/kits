// 端到端冒烟测试：启动真实 Chrome（无头）+ 加载扩展 + 打开本地演示页 + 驱动 sidepanel 页面引擎验证
// 用法：node build.mjs && node test/smoke-test.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const fixture = path.join(root, 'fixtures/demo-site');
const artifacts = path.join(root, 'test/artifacts');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 8765;
const DEBUG_PORT = 9333;
const DEBUG = !!process.env.PI_DEBUG;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name + (detail ? ` — ${detail}` : '')); console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

class Cdp {
  constructor(wsUrl, label) { this.wsUrl = wsUrl; this.label = label || 'cdp'; this.id = 0; this.pending = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = (e) => rej(new Error(`${this.label} ws error`));
    });
    this.ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error))); else p.resolve(msg.result);
      }
    };
    return this;
  }
  send(method, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`timeout ${method} (${this.label})`)); } }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression, opts = {}) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...opts }, opts.timeout || 30000);
    if (r.exceptionDetails) throw new Error(`${this.label} eval exception: ` + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  async evalJson(expression, opts = {}) {
    const v = await this.eval(expression, opts);
    try { return JSON.parse(v); } catch { return v; }
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function waitFor(fn, timeoutMs = 15000, interval = 250) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(interval);
  }
  return null;
}

// ---------- 静态服务器 ----------
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(fixture, u === '/' ? 'index.html' : u);
  if (!f.startsWith(fixture) || !fs.existsSync(f)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'text/plain; charset=utf-8' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

// ---------- 模拟 OpenAI 兼容模型服务（验证 Agent 工具调用循环） ----------
const MODEL_PORT = 8899;
const modelCalls = [];
const mockModel = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => body += c);
  req.on('end', () => {
    const cors = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if ((req.url || '').endsWith('/models')) { res.writeHead(200, cors); res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model', object: 'model' }] })); return; }
    if (!(req.url || '').endsWith('/chat/completions')) { res.writeHead(404, cors); res.end('{}'); return; }
    let j = {};
    try { j = JSON.parse(body || '{}'); } catch { /* ignore */ }
    const msgs = j.messages || [];
    const toolMsg = [...msgs].reverse().find((m) => m.role === 'tool');
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
    const userContent = lastUser ? lastUser.content : '';
    const hasImage = Array.isArray(userContent) && userContent.some((p) => p && p.type === 'image_url' && p.image_url && /^data:image\//.test(String(p.image_url.url || '')));
    const userText = typeof userContent === 'string' ? userContent : (Array.isArray(userContent) ? userContent.map((p) => (p && p.text) || '').join(' ') : '');
    const sysText = msgs[0] && msgs[0].role === 'system' ? String(msgs[0].content || '') : '';
    const lastMsg = msgs[msgs.length - 1];
    const lastRole = lastMsg && lastMsg.role;
    modelCalls.push({ toolCount: (j.tools || []).length, msgCount: msgs.length, auth: req.headers.authorization || '', hasToolResult: !!toolMsg, toolResult: toolMsg ? String(toolMsg.content) : '', hasImage, userText, sysText });
    let message;
    let finish = toolMsg ? 'stop' : 'tool_calls';
    if (userText.includes('用「')) {
      // 模拟模型“读技能 → 照做”：先调 read_skill，拿到正文后回答
      const m = userText.match(/用「([^」]+)」/);
      if (lastRole === 'tool') {
        const lr = String(lastMsg.content || '');
        const okSkill = lr.includes('propose_page_script') || lr.includes('演示站技能正文');
        message = { role: 'assistant', content: okSkill ? '技能已读：按技能步骤执行' : '技能内容缺失：' + lr.slice(0, 80) };
        finish = 'stop';
      } else {
        message = { role: 'assistant', content: '', tool_calls: [{ id: 'call_pi_skill', type: 'function', function: { name: 'read_skill', arguments: JSON.stringify({ name: m ? m[1] : '' }) } }] };
        finish = 'tool_calls';
      }
    } else if (!toolMsg) {
      message = { role: 'assistant', content: '', tool_calls: [{ id: 'call_pi_1', type: 'function', function: { name: 'find_value_in_source', arguments: JSON.stringify({ value: 'secret-token-abc123' }) } }] };
    } else {
      message = { role: 'assistant', content: '值 `secret-token-abc123` 存在变量 `window.__APP__.auth.token` 里，位置 app.js:14。' };
    }
    res.writeHead(200, cors);
    res.end(JSON.stringify({ id: 'mock-' + modelCalls.length, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }] }));
  });
});
await new Promise((r) => mockModel.listen(MODEL_PORT, '127.0.0.1', r));

// 预留一个随后关闭的端口，用于模拟模型服务未启动（Failed to fetch）
const deadModelServer = http.createServer();
await new Promise((r) => deadModelServer.listen(0, '127.0.0.1', r));
const DEAD_MODEL_PORT = deadModelServer.address().port;
await new Promise((r) => deadModelServer.close(() => r()));

async function shot(cdp, name, timeoutMs = 20000) {
  try {
    fs.mkdirSync(artifacts, { recursive: true });
    await cdp.send('Page.enable').catch(() => {});
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' }, timeoutMs);
    fs.writeFileSync(path.join(artifacts, name), Buffer.from(s.data, 'base64'));
    console.log(`  截图已保存: test/artifacts/${name}`);
    return true;
  } catch (e) { console.log(`  截图失败(${name}，忽略):`, String(e).slice(0, 120)); return false; }
}

// ---------- 启动 Chrome ----------
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  `--user-data-dir=${userDir}`,
  // Chrome 137+ 正式版忽略了 --load-extension 命令行开关，改用 CDP 的 Extensions.loadUnpacked（需要下面这个开关）
  '--enable-unsafe-extension-debugging',
  `--remote-debugging-port=${DEBUG_PORT}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--window-size=1280,900', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr += String(d); if (DEBUG) process.stderr.write(d); });

let browser = null;
let exitCode = 0;
try {
  const version = await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    return r.ok ? await r.json() : null;
  }, 20000, 300);
  if (!version) throw new Error('Chrome 调试端口未就绪：' + chromeErr.slice(0, 500));
  console.log(`Chrome: ${version.Browser}`);

  browser = await new Cdp(version.webSocketDebuggerUrl, 'browser').connect();

  // 1) 扩展加载：Chrome 137+ 正式版忽略 --load-extension，改用 CDP Extensions.loadUnpacked
  const loaded = await browser.send('Extensions.loadUnpacked', { path: dist });
  const extId = loaded && loaded.id;
  check('扩展已加载（Extensions.loadUnpacked 返回扩展 ID）', typeof extId === 'string' && extId.length > 10, JSON.stringify(loaded));
  if (!extId) throw new Error('扩展未加载');
  console.log(`扩展 ID: ${extId}`);
  const swInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${extId}/`));
  }, 15000, 300);
  check('扩展 background service worker 已启动', !!swInfo, swInfo ? '' : '未找到 background.js 的 SW target');
  if (!swInfo) throw new Error('扩展 SW 未启动');

  // 2) 打开演示页
  const { targetId: pageTargetId } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${PORT}/index.html` });
  const pageInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.id === pageTargetId && t.webSocketDebuggerUrl);
  }, 10000, 200);
  const page = await new Cdp(pageInfo.webSocketDebuggerUrl, 'page').connect();
  await page.send('Runtime.enable');
  const pageLoaded = await waitFor(async () => (await page.eval('document.readyState')) === 'complete', 10000, 200);
  check('演示页加载完成', !!pageLoaded, '');
  await sleep(500);

  // 3) 找到演示页的 tabId（通过扩展 SW 查）
  const sw = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    const t = list.find((x) => x.type === 'service_worker' && x.url.startsWith(`chrome-extension://${extId}/`) && x.webSocketDebuggerUrl);
    if (!t) return null;
    const c = await new Cdp(t.webSocketDebuggerUrl, 'sw').connect();
    try { await c.send('Runtime.enable'); return c; } catch { return c; }
  }, 8000, 300);
  const tabsJson = await sw.evalJson(`(async()=>{ const tabs = await chrome.tabs.query({}); const t = tabs.find(x=>x.active); let hasHost = null; try { hasHost = await chrome.permissions.contains({origins:['http://127.0.0.1/*']}); } catch(e) {} return JSON.stringify({tabs: tabs.map(t=>({id:t.id,url:t.url||null,title:t.title||null,active:t.active})), manifestHost: chrome.runtime.getManifest().host_permissions, perms: await chrome.permissions.getAll(), hasHost}); })()`);
  if (process.env.PI_DEBUG_SW) console.log('SW debug:', JSON.stringify(tabsJson));
  const tabList = Array.isArray(tabsJson) ? tabsJson : tabsJson.tabs;
  const demoTab = tabList.find((t) => t.url && t.url.includes(`127.0.0.1:${PORT}`));
  check('扩展能看到演示页标签', !!demoTab, JSON.stringify(tabsJson).slice(0, 400));
  const tabId = demoTab.id;

  // 4) 内容脚本 collect
  const collect = await sw.evalJson(`(async()=>{ try { const r = await chrome.tabs.sendMessage(${tabId}, {cmd:'collect'}); return JSON.stringify({ok:true, title:r.title, nScripts:r.scripts.length, nSheets:r.styleSheets.length, htmlLen:r.html.length}); } catch(e) { return JSON.stringify({ok:false, error:String(e)}); } })()`);
  check('内容脚本采集可用（collect 返回 HTML/脚本/样式）', collect.ok && collect.nScripts >= 3 && collect.nSheets >= 1, JSON.stringify(collect));

  // 5) 打开 sidepanel 测试页（指定 testTabId 指向演示页）
  const { targetId: spTargetId } = await browser.send('Target.createTarget', { url: `chrome-extension://${extId}/sidepanel.html?testTabId=${tabId}` });
  const spInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.id === spTargetId && t.webSocketDebuggerUrl);
  }, 10000, 200);
  const sp = await new Cdp(spInfo.webSocketDebuggerUrl, 'sidepanel').connect();
  await sp.send('Runtime.enable');

  const status = await waitFor(async () => {
    const s = await sp.eval(`JSON.stringify({ has: !!window.__engine, status: window.__engine ? window.__engine.status : '', err: window.__engine ? window.__engine.indexError : '', stats: window.__engine && window.__engine.index ? window.__engine.index.result.stats : null })`);
    const o = JSON.parse(s);
    return (o.has && (o.status === 'ready' || o.status === 'error')) ? o : null;
  }, 25000, 400);
  check('侧边栏页面加载并完成索引（status=ready）', !!status && status.status === 'ready', JSON.stringify(status));
  if (status && status.status === 'ready') {
    const st = status.stats;
    check('索引统计：3 个 JS 文件（utils.js / app.js / inline-1.js）', st.jsFiles === 3 && st.files >= 5, JSON.stringify(st));
    check('索引统计：符号 ≥15、调用边 ≥12、字面量 ≥10', st.symbols >= 15 && st.edges >= 12 && st.literals >= 10, JSON.stringify(st));
  }

  const tool = async (name, args) => await sp.evalJson(`(async()=>{ try { const r = await window.__engine.executeTool(${JSON.stringify(name)}, ${JSON.stringify(args || {})}); return JSON.stringify(r); } catch(e) { return JSON.stringify({error:String(e && e.message || e)}); } })()`);

  // 6) 静态查询工具
  const fv = await tool('find_value_in_source', { value: 'secret-token-abc123' });
  check('find_value_in_source：secret-token-abc123 → window.__APP__.auth.token', fv.literalHits && fv.literalHits[0] && fv.literalHits[0].owner === 'window.__APP__.auth.token', JSON.stringify(fv).slice(0, 300));

  const callers = await tool('get_callers', { symbol: 'submitOrder' });
  check('get_callers(submitOrder) 包含 handleClick', (callers.nodes || []).some((n) => n.name === 'handleClick'), JSON.stringify(callers).slice(0, 300));

  const callees = await tool('get_callees', { symbol: 'submitOrder' });
  const calleeNames = (callees.nodes || []).map((n) => n.name);
  check('get_callees(submitOrder) 含 validateForm/calcTotal/formatPrice/saveToken', ['validateForm', 'calcTotal', 'formatPrice', 'saveToken'].every((x) => calleeNames.includes(x)), calleeNames.join(','));

  const pathRes = await tool('find_call_path', { from: 'handleClick', to: 'validateForm' });
  check('find_call_path(handleClick → validateForm) 找到路径', pathRes.found === true && (pathRes.steps || []).length >= 2, JSON.stringify(pathRes).slice(0, 300));

  const elInfo = await tool('get_element_info', { selector: '#submit-btn' });
  check('get_element_info(#submit-btn)：tag=button 且命中多条 CSS 规则', elInfo.tag === 'button' && (elInfo.matchedRules || []).length >= 2, JSON.stringify({ tag: elInfo.tag, rules: (elInfo.matchedRules || []).map((r) => r.selector) }));

  const mediaRes = await tool('get_media_urls', {});
  check('get_media_urls：返回已加载资源 / 媒体元素 / iframe 线索', typeof mediaRes.resourceCount === 'number' && mediaRes.resourceCount >= 1 && Array.isArray(mediaRes.mediaElements) && Array.isArray(mediaRes.iframes), JSON.stringify(mediaRes).slice(0, 200));
  const mediaQ = await tool('get_media_urls', { query: 'app.js' });
  check('get_media_urls(query=app.js)：命中已加载的资源 URL', (mediaQ.resourceHits || []).some((h) => /app\.js/.test(h.url)), JSON.stringify(mediaQ).slice(0, 200));

  // 6b) find_media_deep：从列表页顺链接下钻（列表→详情→播放）找 m3u8
  {
    const { targetId: crawlTargetId } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${PORT}/crawl/list.html` });
    const crawlInfo = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      return list.find((t) => t.id === crawlTargetId && t.webSocketDebuggerUrl);
    }, 10000, 200);
    const crawlPage = await new Cdp(crawlInfo.webSocketDebuggerUrl, 'crawl-page').connect();
    await crawlPage.send('Runtime.enable');
    await waitFor(async () => (await crawlPage.eval('document.readyState')) === 'complete', 10000, 200);
    const crawlTabId = await sw.eval(`(async()=>{ const tabs = await chrome.tabs.query({}); const t = tabs.find(x => x.url && x.url.includes('/crawl/list.html')); return t ? t.id : null; })()`);
    check('下钻测试页（/crawl/list.html）已打开并拿到 tabId', typeof crawlTabId === 'number', String(crawlTabId));
    const { targetId: sp2TargetId } = await browser.send('Target.createTarget', { url: `chrome-extension://${extId}/sidepanel.html?testTabId=${crawlTabId}` });
    const sp2Info = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      return list.find((t) => t.id === sp2TargetId && t.webSocketDebuggerUrl);
    }, 10000, 200);
    const sp2 = await new Cdp(sp2Info.webSocketDebuggerUrl, 'sidepanel-crawl').connect();
    await sp2.send('Runtime.enable');
    const st2 = await waitFor(async () => {
      const s = await sp2.eval(`JSON.stringify({ has: !!window.__engine, status: window.__engine ? window.__engine.status : '' })`);
      const o = JSON.parse(s);
      return o.has && (o.status === 'ready' || o.status === 'error') ? o : null;
    }, 25000, 400);
    check('下钻测试页的侧边栏完成索引（ready）', !!st2 && st2.status === 'ready', JSON.stringify(st2));
    const tool2 = async (name, args) => await sp2.evalJson(`(async()=>{ try { const r = await window.__engine.executeTool(${JSON.stringify(name)}, ${JSON.stringify(args || {})}); return JSON.stringify(r); } catch(e) { return JSON.stringify({error:String(e && e.message || e)}); } })()`);
    const deep = await tool2('find_media_deep', {});
    check('find_media_deep：列表页→详情页→播放页 下钻，拿到 2 个入口的 m3u8（4 页）',
      deep.results && deep.results.length === 2 && deep.pagesFetched === 4
      && deep.results.some((r) => (r.m3u8 || []).includes('https://cdn.example.com/a1/index.m3u8'))
      && deep.results.some((r) => (r.m3u8 || []).includes('https://cdn.example.com/b1/index.m3u8')),
      JSON.stringify(deep).slice(0, 400));
    const deepKw = await tool2('find_media_deep', { keyword: '剧集A' });
    check('find_media_deep(keyword=剧集A)：只追匹配入口，拿到对应 m3u8',
      deepKw.results && deepKw.results.length === 1 && deepKw.results[0].via === '示例剧集A'
      && (deepKw.results[0].m3u8 || []).includes('https://cdn.example.com/a1/index.m3u8'),
      JSON.stringify(deepKw).slice(0, 300));

    // 6c) 页面小工具：propose_page_script 试跑（片名→线路→集 结构校验）→ 安装到页面 → 页面长出按钮 → 点按钮自己跑出缩进树结果 → 复制/导出 CSV → 刷新自动挂载
    const scriptCode = [
      'piScript({',
      "  title: '抓取本页所有剧集的 M3U8',",
      "  button: '抓 M3U8',",
      '  async run(ctx) {',
      '    const links = ctx.extractLinks(document.documentElement.outerHTML, location.href);',
      '    const details = []; const names = {};',
      '    for (const l of links) {',
      '      if (/\\/crawl\\/detail-\\d+\\.html$/.test(l.url)) {',
      '        if (!details.includes(l.url)) { details.push(l.url); names[l.url] = l.text || l.url; }',
      '        else if ((l.text || "").length > (names[l.url] || "").length) names[l.url] = l.text;',
      '      }',
      '    }',
      '    let done = 0;',
      '    const out = await ctx.mapLimit(details, 3, async (d) => {',
      '      ctx.progress(++done, details.length, "详情页");',
      '      const dhtml = await ctx.fetchHtml(d);',
      '      if (!dhtml) return null;',
      '      let blocks = [...dhtml.matchAll(/<div class="play-source" data-line="([^"]+)">([\\s\\S]*?)<\\/div>/g)].map((mm) => ({ name: mm[1], html: mm[2] }));',
      '      if (!blocks.length) blocks = [{ name: "线路1", html: dhtml }];',
      '      const lines = [];',
      '      for (const b of blocks) {',
      '        const eps = ctx.extractLinks(b.html, d).filter((x) => /\\/crawl\\/play-\\d+-\\d+\\.html$/.test(x.url));',
      '        const episodes = [];',
      '        for (const e of eps) {',
      '          const phtml = await ctx.fetchHtml(e.url);',
      '          const urls = phtml ? ctx.scanM3u8(phtml, e.url) : [];',
      '          if (urls.length) episodes.push({ title: e.text || ("第" + (episodes.length + 1) + "集"), url: urls[0] });',
      '        }',
      '        if (episodes.length) lines.push({ name: b.name, episodes });',
      '      }',
      '      return lines.length ? { title: names[d] || ctx.extractTitle(dhtml), lines } : null;',
      '    });',
      '    return out.filter(Boolean);',
      '  }',
      '});',
    ].join('\n');
    const ps = await tool2('propose_page_script', {
      name: '抓本页所有剧集 M3U8', description: '从列表页进入每个详情页和播放页，按片名/线路/集抓取 m3u8',
      button: '抓 M3U8', match_host: '127.0.0.1', match_path: '^/crawl/list\\.html$', code: scriptCode,
    });
    check('propose_page_script：生成并试跑通过（2 部剧 / 3 条线路 / 5 集）',
      ps.status === 'tested' && ps.test && ps.test.ok === true && ps.test.count === 5
      && ps.test.counts && ps.test.counts.dramas === 2 && ps.test.counts.lines === 3 && ps.test.counts.episodes === 5
      && Array.isArray(ps.test.dramas) && ps.test.dramas.length === 2
      && ps.test.dramas[0].title === '示例剧集A' && ps.test.dramas[0].lines.length === 2
      && ps.test.dramas[0].lines[0].name === '线路1' && ps.test.dramas[0].lines[0].first.url === 'https://cdn.example.com/a1/index.m3u8'
      && ps.test.dramas[0].lines[1].name === '线路2' && ps.test.dramas[0].lines[1].first.url === 'https://cdn.example.com/c1/index.m3u8'
      && ps.test.dramas[1].title === '示例剧集B' && ps.test.dramas[1].lines[0].first.url === 'https://cdn.example.com/b1/index.m3u8'
      && /2 部剧 \/ 3 条线路 \/ 5 集/.test(ps.message || ''),
      JSON.stringify(ps).slice(0, 700));
    // 结构校验：把片名写成“第03集”的脚本必须被拦下（试跑失败，不挂按钮）
    const badScript = [
      'piScript({', "  title: '坏结构示例',", "  button: '坏',", '  async run(ctx) {',
      '    return [{ title: "第03集", lines: [{ name: "线路1", episodes: [{ title: "第01集", url: "https://cdn.example.com/x/index.m3u8" }] }] }];',
      '  }', '});',
    ].join('\n');
    const badPs = await tool2('propose_page_script', { name: '坏结构示例', description: '片名写成集名', button: '坏', match_host: '127.0.0.1', code: badScript });
    check('结构校验：片名写成“第03集”判试跑失败并提示原因（不生成可安装脚本）',
      badPs.status === 'failed' && badPs.test && badPs.test.ok === false && /像集名/.test(badPs.test.error || ''), JSON.stringify(badPs).slice(0, 400));
    // 旧版扁平结构也必须被拦下
    const legacyScript = [
      'piScript({', "  title: '旧版结构示例',", "  button: '旧',", '  async run(ctx) {',
      '    return [{ title: "第03集", urls: ["https://cdn.example.com/x/1.m3u8", "https://cdn.example.com/x/2.m3u8"] }];',
      '  }', '});',
    ].join('\n');
    const legacyPs = await tool2('propose_page_script', { name: '旧版结构示例', description: '旧 flat', button: '旧', match_host: '127.0.0.1', code: legacyScript });
    check('结构校验：旧版 {title, urls} 扁平结构判试跑失败并提示改用三层结构',
      legacyPs.status === 'failed' && legacyPs.test && legacyPs.test.ok === false && /旧版扁平结构/.test(legacyPs.test.error || ''), JSON.stringify(legacyPs).slice(0, 400));
    await sp2.eval(`window.__engine.scriptDrafts.filter(function(d){ return d.record && (d.record.name === '坏结构示例' || d.record.name === '旧版结构示例'); }).forEach(function(d){ window.__engine.discardDraft(d.id); }); 'cleaned'`);
    check('propose_page_script：试跑不挂按钮（页面上还没有 __PI_SCRIPT_MOUNTED__）',
      (await crawlPage.eval('!!window.__PI_SCRIPT_MOUNTED__')) === false, '');
    const cardText = await sp2.eval('document.body.innerText');
    check('脚本卡片出现在对话下方（含 安装到页面 按钮、片名/线路/集数预览）',
      cardText.includes('小工具') && cardText.includes('抓本页所有剧集 M3U8') && cardText.includes('安装到页面')
      && cardText.includes('试跑通过：2 部剧 · 3 条线路 · 5 集') && cardText.includes('示例剧集A') && cardText.includes('线路1'), cardText.slice(-400));
    await shot(sp2, 'script-card.png');

    const inst = await sp2.evalJson(`(async()=>{ await window.__engine.installDraft(${JSON.stringify(ps.draftId)}); return JSON.stringify({ drafts: window.__engine.scriptDrafts.map(function(d){ return { status: d.status, err: d.error || '' }; }), installed: window.__engine.installedScripts.length }); })()`);
    check('installDraft：写入 pageScripts 并标记已安装', inst.installed === 1 && inst.drafts[0] && inst.drafts[0].status === 'installed', JSON.stringify(inst));
    const fabInfo = await crawlPage.evalJson(`(function(){ var host = document.querySelector('[data-pi-script]'); if (!host) return JSON.stringify({ok:false}); var sr = host.shadowRoot; var fab = sr.querySelector('.pi-fab'); return JSON.stringify({ ok: true, fab: fab ? fab.textContent : '', mounted: Object.keys(window.__PI_SCRIPT_MOUNTED__ || {}).length }); })()`);
    check('安装后页面右下角出现悬浮按钮「抓 M3U8」（Shadow DOM）', fabInfo.ok === true && fabInfo.fab === '抓 M3U8' && fabInfo.mounted === 1, JSON.stringify(fabInfo));

    // 6d) 技能系统：卡片「存为技能」→ 技能库；create_skill / read_skill 工具；系统提示词只放目录；站点命中提示 + 点一下让模型读技能照做
    let cardSkillOk = false;
    for (let i = 0; i < 20 && !cardSkillOk; i++) {
      cardSkillOk = await sp2.eval(`(function(){ var b = Array.prototype.find.call(document.querySelectorAll('.script-card button'), function(x){ return x.textContent.indexOf('存为技能') >= 0; }); if (!b) return false; b.click(); return true; })()`);
      if (!cardSkillOk) await sleep(150);
    }
    const afterCardSkill = await waitFor(async () => {
      const v = await sp2.evalJson(`(function(){ var e = window.__engine; var d = e.scriptDrafts[0] || {}; return JSON.stringify({ n: e.skills.length, skillId: d.skillId || '', name: e.skills[0] && e.skills[0].name, badge: document.body.innerText.indexOf('已存为技能') >= 0 }); })()`);
      return v && v.n === 1 ? v : null;
    }, 5000, 200);
    const storedSkill = await sw.evalJson(`(async()=>{ const r = await chrome.storage.local.get('skills'); const s = (r.skills || [])[0] || {}; return JSON.stringify({ n: (r.skills || []).length, name: s.name, host: s.host, path: s.pathRegex, hasCode: typeof s.code === 'string' && s.code.indexOf('piScript(') >= 0, hasBody: typeof s.content === 'string' && s.content.indexOf('propose_page_script') >= 0 && s.content.indexOf('抓 M3U8') >= 0 }); })()`);
    check('卡片「存为技能」→ 生成站点技能存入技能库（带 host/path、正文规则、原样脚本 code），卡片变「已存为技能」',
      cardSkillOk && !!afterCardSkill && afterCardSkill.badge === true && afterCardSkill.name === '抓本页所有剧集 M3U8'
      && storedSkill.n === 1 && storedSkill.name === '抓本页所有剧集 M3U8' && storedSkill.host === '127.0.0.1' && storedSkill.path === '^/crawl/list\\.html$' && storedSkill.hasCode && storedSkill.hasBody,
      JSON.stringify({ cardSkillOk, afterCardSkill, storedSkill }));

    const cs1 = await tool2('create_skill', { name: '演示站技能', description: '当用户说用演示站技能时使用', content: '演示站技能正文：第一步调用 propose_page_script，试跑通过后让用户点安装。', host: '127.0.0.1', path_regex: '^/crawl/list\\.html$', code: 'piScript({ demo: 1 });' });
    check('create_skill：新建技能成功（写入技能库，返回 skillId / updated=false）',
      cs1.ok === true && cs1.updated === false && typeof cs1.skillId === 'string' && cs1.skillId.startsWith('sk-') && /已新建技能「演示站技能」/.test(cs1.message || ''), JSON.stringify(cs1));
    const cs2 = await tool2('create_skill', { name: '演示站技能', description: '当用户说用演示站技能时使用', content: '演示站技能正文：第一步调用 propose_page_script，试跑通过后让用户点安装。', host: '127.0.0.1', path_regex: '^/crawl/list\\.html$', code: 'piScript({ demo: 2 });' });
    check('create_skill：同名再建 → 更新已有技能（同一个 skillId、updated=true，不重复）',
      cs2.ok === true && cs2.updated === true && cs2.skillId === cs1.skillId, JSON.stringify(cs2));
    const rs1 = await tool2('read_skill', { name: '演示站技能' });
    check('read_skill：按名称读全文（返回正文 content + 附带脚本 code + host/pathRegex，并记使用次数）',
      rs1.ok === true && rs1.content.includes('演示站技能正文') && rs1.code === 'piScript({ demo: 2 });' && rs1.host === '127.0.0.1' && rs1.pathRegex === '^/crawl/list\\.html$' && /propose_page_script/.test(rs1.note || ''), JSON.stringify(rs1).slice(0, 400));
    const rsNone = await tool2('read_skill', { name: '不存在的技能' });
    const rsPartial = await tool2('read_skill', { name: '演示站' });
    check('read_skill：找不到时给 available 列表；记不全时按关键词部分匹配', !!rsNone.error && Array.isArray(rsNone.available) && rsNone.available.includes('演示站技能') && rsPartial.ok === true && rsPartial.name === '演示站技能', JSON.stringify({ rsNone, rsPartial: rsPartial.name }));
    const skillsState = await waitFor(async () => {
      const v = await sp2.evalJson(`(function(){ var e = window.__engine; var m = e.matchingSkills(); var hint = document.querySelector('.skill-hint-row'); var wel = document.querySelector('.welcome-skills'); return JSON.stringify({ n: e.skills.length, matching: m.map(function(s){ return s.name; }), uses: (e.skills.find(function(s){ return s.name === '演示站技能'; }) || {}).uses || 0, catalog: e.skillCatalogText(), hintText: hint ? hint.textContent : '', welcomeText: wel ? wel.textContent : '' }); })()`);
      return v && v.n === 2 && v.uses === 2 ? v : null;
    }, 5000, 200);
    check('系统提示词技能目录：只列名字+一句话+范围，当前站点命中的标注【当前站点可用】，不带正文/脚本',
      !!skillsState && skillsState.catalog.includes('演示站技能【当前站点可用】') && skillsState.catalog.includes('当用户说用演示站技能时使用') && skillsState.catalog.includes('抓本页所有剧集 M3U8【当前站点可用】') && !skillsState.catalog.includes('第一步调用 propose_page_script') && !skillsState.catalog.includes('piScript('),
      JSON.stringify(skillsState || {}).slice(0, 500));
    check('站点命中提示：输入框上方出现「现成技能」chip（演示站技能 / 抓本页所有剧集 M3U8），欢迎页也列出技能库',
      !!skillsState && skillsState.hintText.includes('现成技能') && skillsState.hintText.includes('演示站技能') && skillsState.hintText.includes('抓本页所有剧集 M3U8') && skillsState.welcomeText.includes('技能库') && skillsState.welcomeText.includes('演示站技能'),
      JSON.stringify({ hint: skillsState && skillsState.hintText, welcome: skillsState && skillsState.welcomeText }).slice(0, 400));
    // 点「现成技能」chip → 相当于发“用「演示站技能」处理当前页面” → 模拟模型先调 read_skill 读完再答
    await sp2.eval(`(async()=>{ await chrome.storage.local.set({ models: [{ id: 'mock', name: 'Mock 云', baseUrl: 'http://127.0.0.1:${MODEL_PORT}/v1', model: 'mock-model', apiKey: 'sk-test-123', temperature: 0.2, supportsVision: true }], activeModelId: 'mock' }); return 'ok'; })()`);
    await waitFor(async () => (await sp2.eval(`!!(window.__engine.settings && window.__engine.settings.id === 'mock')`)) === true, 4000, 150);
    modelCalls.length = 0;
    await sp2.eval(`(function(){ var chips = document.querySelectorAll('.skill-hint-row .skill-chip'); var b = Array.prototype.find.call(chips, function(x){ return x.textContent.indexOf('演示站技能') >= 0; }); if (b) b.click(); return !!b; })()`);
    const skillChat = await waitFor(async () => {
      const v = await sp2.evalJson(`(function(){ var e = window.__engine; if (e.busy) return null; var asst = [].concat(e.messages).reverse().find(function(m){ return m.role === 'assistant' && m.content; }); var um = [].concat(e.messages).filter(function(m){ return m.role === 'user'; }).pop(); if (!asst || !um || String(um.content || '').indexOf('演示站技能') < 0) return null; return JSON.stringify({ user: um.content, content: asst.content, trace: asst.trace || [] }); })()`);
      return v && v.content ? v : null;
    }, 15000, 250);
    check('点「现成技能」→ 发“用「演示站技能」处理当前页面” → 模型按系统提示词目录先调 read_skill，读到正文后作答（带工具轨迹）',
      !!skillChat && skillChat.user.includes('用「演示站技能」') && skillChat.content.includes('技能已读') && Array.isArray(skillChat.trace) && skillChat.trace[0] && skillChat.trace[0].name === 'read_skill' && skillChat.trace[0].ok === true
      && modelCalls.length === 2 && modelCalls[0].toolCount === 18 && modelCalls[0].sysText.includes('技能库') && modelCalls[0].sysText.includes('演示站技能【当前站点可用】') && !modelCalls[0].sysText.includes('第一步调用 propose_page_script') && modelCalls[1].toolResult.includes('演示站技能正文'),
      JSON.stringify({ skillChat, calls: modelCalls.map((c) => ({ toolCount: c.toolCount, userText: c.userText, sysHasSkill: c.sysText.includes('演示站技能') })) }).slice(0, 600));

    await crawlPage.eval(`document.querySelector('[data-pi-script]').shadowRoot.querySelector('.pi-fab').click(); 'clicked'`);
    const panelDone = await waitFor(async () => {
      const s = await crawlPage.evalJson(`(function(){ var sr = document.querySelector('[data-pi-script]').shadowRoot; var st = sr.querySelector('.pi-status'); return JSON.stringify({ text: st ? st.textContent : '', dramas: sr.querySelectorAll('.pi-drama').length, lines: sr.querySelectorAll('.pi-line').length, eps: Array.prototype.map.call(sr.querySelectorAll('.pi-ep'), function(e){ return { t: e.querySelector('.pi-ep-title').textContent, u: e.getAttribute('data-url') }; }), lineNames: Array.prototype.map.call(sr.querySelectorAll('.pi-line-name'), function(e){ return e.textContent; }), copyDisabled: sr.querySelector('.pi-copy-all') ? sr.querySelector('.pi-copy-all').disabled : null, exportDisabled: sr.querySelector('.pi-export') ? sr.querySelector('.pi-export').disabled : null }); })()`);
      return s && /^完成/.test(s.text) ? s : null;
    }, 10000, 300);
    const wantEps = [
      ['第01集', 'https://cdn.example.com/a1/index.m3u8'],
      ['第02集', 'https://cdn.example.com/a2/index.m3u8'],
      ['第01集', 'https://cdn.example.com/c1/index.m3u8'],
      ['第02集', 'https://cdn.example.com/c2/index.m3u8'],
      ['第01集', 'https://cdn.example.com/b1/index.m3u8'],
    ];
    check('点按钮后脚本在页面里自己跑完：2 部剧 / 3 条线路 / 5 集，每集标题与地址一一对应',
      !!panelDone && panelDone.dramas === 2 && panelDone.lines === 3 && panelDone.eps.length === 5
      && JSON.stringify(panelDone.lineNames) === JSON.stringify(['线路1', '线路2', '线路1'])
      && JSON.stringify(panelDone.eps.map((e) => [e.t, e.u])) === JSON.stringify(wantEps)
      && panelDone.copyDisabled === false && panelDone.exportDisabled === false,
      JSON.stringify(panelDone).slice(0, 600));
    check('结果面板状态行：完成：2 部剧 · 3 条线路 · 5 集',
      !!panelDone && /^完成：2 部剧 · 3 条线路 · 5 集 · /.test(panelDone.text), panelDone ? panelDone.text : '');

    // 复制 / 导出 CSV：在页面里桩住剪贴板；导出走 页面 → 内容脚本 → 后台 downloads 桥接，用 __piTest 捕获参数验证真实输出文本
    await crawlPage.eval(`(function(){ window.__piCopied = []; var fakeClip = { writeText: function(t){ window.__piCopied.push(t); return Promise.resolve(); } }; try { Object.defineProperty(navigator.clipboard, 'writeText', { value: fakeClip.writeText, configurable: true }); } catch (e) { try { Object.defineProperty(Navigator.prototype, 'clipboard', { get: function(){ return fakeClip; }, configurable: true }); } catch (e2) { window.__piClipErr = String(e2); } } return 'stubbed'; })()`);
    const interceptErr = await crawlPage.eval('window.__piClipErr || ""');
    // 1) 点某一集 → 只复制这一集的地址
    await crawlPage.eval(`document.querySelector('[data-pi-script]').shadowRoot.querySelector('.pi-ep[data-url="https://cdn.example.com/a1/index.m3u8"]').click(); 'ok'`);
    await sleep(200);
    const copied1 = await crawlPage.evalJson(`JSON.stringify(window.__piCopied || [])`);
    check('点某一集 → 剪贴板只有这一集的地址', JSON.stringify(copied1) === JSON.stringify(['https://cdn.example.com/a1/index.m3u8']), JSON.stringify(copied1) + interceptErr);
    // 2) 点「复制本线路地址」（线路2）→ 该线路全部集的纯地址、按集序一行一条
    await crawlPage.eval(`document.querySelector('[data-pi-script]').shadowRoot.querySelectorAll('.pi-line')[1].querySelector('.pi-line-copy').click(); 'ok'`);
    await sleep(200);
    const copied2 = await crawlPage.evalJson(`JSON.stringify(window.__piCopied || [])`);
    check('「复制本线路地址」→ 只含该线路各集纯 URL（一行一条，按集序）',
      copied2.length === 2 && copied2[1] === 'https://cdn.example.com/c1/index.m3u8\nhttps://cdn.example.com/c2/index.m3u8', JSON.stringify(copied2));
    // 3) 点「复制全部」→ 缩进树形文本（片名 / 2 空格线路 / 4 空格集 + 地址；多部剧空行分隔）
    await crawlPage.eval(`document.querySelector('[data-pi-script]').shadowRoot.querySelector('.pi-copy-all').click(); 'ok'`);
    await sleep(200);
    const copied3 = await crawlPage.evalJson(`JSON.stringify(window.__piCopied || [])`);
    const wantTree = [
      '示例剧集A',
      '  线路1',
      '    第01集  https://cdn.example.com/a1/index.m3u8',
      '    第02集  https://cdn.example.com/a2/index.m3u8',
      '  线路2',
      '    第01集  https://cdn.example.com/c1/index.m3u8',
      '    第02集  https://cdn.example.com/c2/index.m3u8',
      '',
      '示例剧集B',
      '  线路1',
      '    第01集  https://cdn.example.com/b1/index.m3u8',
    ].join('\n');
    check('「复制全部」→ 带片名/线路/集名的缩进树文本', copied3.length === 3 && copied3[2] === wantTree, JSON.stringify(copied3[2] || '').slice(0, 500));
    // 4) 点「导出 CSV」→ 经内容脚本 + 后台 downloads 下载：文件名 + 带 BOM 的缩进层级 CSV
    await sw.eval(`(function(){ __piTest.captureDownloads = true; __piTest.lastDownload = null; return 'ok'; })()`);
    await crawlPage.eval(`document.querySelector('[data-pi-script]').shadowRoot.querySelector('.pi-export').click(); 'ok'`);
    const dlRaw = await waitFor(async () => {
      const v = await sw.evalJson(`(function(){ return __piTest.lastDownload ? JSON.stringify(__piTest.lastDownload) : null; })()`);
      return v && v.filename ? v : null;
    }, 4000, 150);
    const dl = dlRaw || { filename: '', text: '', dataUrlPrefix: '' };
    const F = '\u3000\u3000';
    const wantCsv = '\uFEFF' + [
      '目录,地址',
      '示例剧集A,',
      `${F}线路1,`,
      `${F}${F}第01集,https://cdn.example.com/a1/index.m3u8`,
      `${F}${F}第02集,https://cdn.example.com/a2/index.m3u8`,
      `${F}线路2,`,
      `${F}${F}第01集,https://cdn.example.com/c1/index.m3u8`,
      `${F}${F}第02集,https://cdn.example.com/c2/index.m3u8`,
      '示例剧集B,',
      `${F}线路1,`,
      `${F}${F}第01集,https://cdn.example.com/b1/index.m3u8`,
      '',
    ].join('\r\n');
    const codes = dl.text ? [dl.text.charCodeAt(0)] : [];
    check('「导出 CSV」→ 经后台下载，文件名 M3U8-首片名等2部-日期.csv，内容为带 BOM 的两列缩进层级 CSV',
      /^M3U8-示例剧集A等2部-\d{8}\.csv$/.test(dl.filename) && String(dl.dataUrlPrefix || '').startsWith('data:text/csv;charset=utf-8;base64,') && codes[0] === 0xFEFF && dl.text === wantCsv,
      JSON.stringify({ name: dl.filename, dataUrlPrefix: dl.dataUrlPrefix, bom: codes, head: String(dl.text || '').slice(0, 160) }));
    await sw.eval(`(function(){ __piTest.captureDownloads = false; return 'ok'; })()`);
    await crawlPage.eval(`(function(){ var sr = document.querySelector('[data-pi-script]').shadowRoot; sr.querySelectorAll('details').forEach(function(d){ d.open = true; }); return 'opened'; })()`);
    await shot(crawlPage, 'script-panel.png');

    const stored = await sw.evalJson(`(async()=>{ const r = await chrome.storage.local.get('pageScripts'); return JSON.stringify({ n: (r.pageScripts||[]).length, host: r.pageScripts && r.pageScripts[0] ? r.pageScripts[0].host : '', path: r.pageScripts && r.pageScripts[0] ? r.pageScripts[0].pathRegex : '' }); })()`);
    check('pageScripts 已持久化到 chrome.storage.local', stored.n === 1 && stored.host === '127.0.0.1' && stored.path === '^/crawl/list\\.html$', JSON.stringify(stored));
    await crawlPage.send('Page.reload');
    await sleep(600);
    await waitFor(async () => (await crawlPage.eval('document.readyState')) === 'complete', 10000, 200);
    const autoMounted = await waitFor(async () => (await crawlPage.eval(`!!(window.__PI_SCRIPT_MOUNTED__ && document.querySelector('[data-pi-script]'))`)) === true, 8000, 300);
    check('刷新页面后小工具自动挂载（无需再打开面板/问模型）', autoMounted === true, '');

    const { targetId: otherId } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${PORT}/index.html` });
    const otherInfo = await waitFor(async () => {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      return list.find((t) => t.id === otherId && t.webSocketDebuggerUrl);
    }, 10000, 200);
    const otherPage = await new Cdp(otherInfo.webSocketDebuggerUrl, 'other-page').connect();
    await otherPage.send('Runtime.enable');
    await waitFor(async () => (await otherPage.eval('document.readyState')) === 'complete', 10000, 200);
    await sleep(1200);
    const otherMount = await otherPage.eval(`!!(window.__PI_SCRIPT_MOUNTED__ && Object.keys(window.__PI_SCRIPT_MOUNTED__).length)`);
    check('不匹配路径正则的页面不会注入小工具', otherMount === false, String(otherMount));
    await browser.send('Target.closeTarget', { targetId: otherId }).catch(() => {});
    otherPage.close();

    await browser.send('Target.closeTarget', { targetId: sp2TargetId }).catch(() => {});
    await browser.send('Target.closeTarget', { targetId: crawlTargetId }).catch(() => {});
    sp2.close(); crawlPage.close();
  }

  // 7) 改动层：DOM / CSS / JS
  const pDom = await tool('propose_dom_edit', { selector: '#title', mode: 'text', value: '改过的标题', reason: 'smoke test' });
  check('propose_dom_edit 生成草案（未生效）', pDom.status === 'draft' && (await tool('get_element_info', { selector: '#title' })).text === '订单演示页', JSON.stringify(pDom));
  await sp.eval(`window.__engine.applyPatch(${JSON.stringify(pDom.patchId)})`);
  const afterDom = await tool('get_element_info', { selector: '#title' });
  check('应用 DOM 改动后 #title 文本已变', afterDom.text === '改过的标题', JSON.stringify(afterDom).slice(0, 200));
  await sp.eval(`window.__engine.revertPatch(${JSON.stringify(pDom.patchId)})`);
  const revertedDom = await tool('get_element_info', { selector: '#title' });
  check('撤销 DOM 改动后 #title 恢复', revertedDom.text === '订单演示页', JSON.stringify(revertedDom).slice(0, 200));

  const pCss = await tool('propose_css_override', { selector: '#submit-btn', declarations: 'background-color: rgb(220, 38, 38)', reason: 'smoke test' });
  await sp.eval(`window.__engine.applyPatch(${JSON.stringify(pCss.patchId)})`);
  const afterCss = await tool('get_element_info', { selector: '#submit-btn' });
  const bgAfter = afterCss.computed && afterCss.computed['background-color'];
  check('应用 CSS 覆盖后计算样式生效（background-color 变红）', bgAfter === 'rgb(220, 38, 38)', String(bgAfter));
  await sp.eval(`window.__engine.revertPatch(${JSON.stringify(pCss.patchId)})`);
  const revertedCss = await tool('get_element_info', { selector: '#submit-btn' });
  check('撤销 CSS 覆盖后背景色恢复', revertedCss.computed && revertedCss.computed['background-color'] !== 'rgb(220, 38, 38)', String(revertedCss.computed && revertedCss.computed['background-color']));

  const pJs = await tool('propose_js_patch', { description: 'set flag', code: 'window.__PI_PATCH_TEST__ = 42;', reason: 'smoke test' });
  await sp.eval(`window.__engine.applyPatch(${JSON.stringify(pJs.patchId)})`);
  await sleep(200);
  const flag = await page.eval('window.__PI_PATCH_TEST__');
  check('应用 JS 补丁后页面主世界变量生效（__PI_PATCH_TEST__=42）', flag === 42, String(flag));

  // 8) 运行时观测（headless 下不一定能授 debugger 权限，授不了则跳过）
  const rtEnable = await sp.evalJson(`(async()=>{ try { await Promise.race([window.__engine.enableRuntime(), new Promise(r=>setTimeout(r, 4000))]); return JSON.stringify({attached: window.__engine.runtime.attached, err: window.__engine.runtimeError}); } catch(e) { return JSON.stringify({error:String(e && e.message || e)}); } })()`, { userGesture: true });
  if (rtEnable && rtEnable.attached) {
    const evInfo = await tool('get_event_listeners', { selector: '#submit-btn' });
    check('运行时 get_event_listeners(#submit-btn)：有 click 监听', (evInfo.listeners || []).some((l) => l.type === 'click'), JSON.stringify(evInfo).slice(0, 300));

    const rtVal = await tool('find_value_runtime', { value: 'secret-token-abc123' });
    check('运行时 find_value_runtime：找到 window.__APP__.auth.token', (rtVal.matches || []).some((m) => m.path === 'window.__APP__.auth.token'), JSON.stringify(rtVal).slice(0, 300));

    const prof = await tool('start_profile', { duration_ms: 600 });
    check('运行时 start_profile 返回调用树结构', prof && Array.isArray(prof.tree), JSON.stringify(prof).slice(0, 200));

    // 断点：先预约 1.2 秒后点击按钮，再在 handleClick 函数体（app.js:38）下断点等待命中
    await page.eval(`setTimeout(()=>document.getElementById('submit-btn').click(), 1200); 'scheduled'`);
    const bp = await tool('set_breakpoint', { file: 'app.js', line: 38, timeout_ms: 6000 });
    check('运行时 set_breakpoint 命中并暂停（handleClick）', bp.paused === true && bp.pause && bp.pause.frames && bp.pause.frames[0].functionName === 'handleClick', JSON.stringify(bp).slice(0, 300));
    if (bp.paused) {
      const scopes = await tool('get_scope_vars', { frame_index: 0 });
      const hasVars = (scopes.scopes || []).some((s) => (s.vars || []).length > 0);
      check('运行时 get_scope_vars 读到作用域变量', !!hasVars, JSON.stringify(scopes).slice(0, 300));
      const stack = await tool('get_call_stack', {});
      check('运行时 get_call_stack 返回调用栈', stack.paused === true && (stack.frames || []).length >= 1, JSON.stringify(stack).slice(0, 200));
      await tool('resume_page', {});
      await sleep(200);
      const afterResume = await sp.evalJson(`JSON.stringify({paused: !!window.__engine.runtime.paused})`);
      check('resume_page 后页面恢复运行', afterResume.paused === false, JSON.stringify(afterResume));
    }
  } else {
    console.log('  ⚠ 运行时权限未授权（无头模式可能无法弹出权限确认），跳过运行时测试：' + JSON.stringify(rtEnable));
  }

  // 9) 模型档案切换 + 模拟模型对话：验证 Agent 循环（模型发起工具调用 → 本地执行 → 结果回填 → 最终回答）
  await sp.eval(`(async()=>{ await chrome.storage.local.set({ models: [
    { id: 'mock', name: 'Mock 云', baseUrl: 'http://127.0.0.1:${MODEL_PORT}/v1', model: 'mock-model', apiKey: 'sk-test-123', temperature: 0.2, supportsVision: true },
    { id: 'plain', name: '本地纯文本', baseUrl: 'http://127.0.0.1:${MODEL_PORT}/v1', model: 'plain-model', apiKey: 'sk-plain', supportsVision: false }
  ], activeModelId: 'mock' }); return 'ok'; })()`);
  const modelReady = await waitFor(async () => {
    const s = await sp.evalJson(`JSON.stringify({ id: window.__engine.settings.id, model: window.__engine.settings.model, n: window.__engine.profiles.length, opts: document.querySelectorAll('.model-select option').length, sel: document.querySelector('.model-select') ? document.querySelector('.model-select').value : '', tabs: document.querySelectorAll('.tab').length })`);
    return s && s.id === 'mock' && s.n === 2 ? s : null;
  }, 6000, 200);
  check('模型档案：storage 的 models/activeModelId 被加载，顶部下拉有 2 个可选模型', !!modelReady && modelReady.opts === 2 && modelReady.sel === 'mock' && modelReady.model === 'mock-model', JSON.stringify(modelReady));
  check('界面只剩一个对话框：没有 .tab 页签（调用图/值追踪/改动卡片页签已移除）', !!modelReady && modelReady.tabs === 0, JSON.stringify(modelReady));
  const switched = await sp.evalJson(`(async()=>{ await window.__engine.selectModel('plain'); const a = { id: window.__engine.settings.id, model: window.__engine.settings.model, vision: window.__engine.settings.supportsVision }; await window.__engine.selectModel('mock'); const b = { id: window.__engine.settings.id, model: window.__engine.settings.model }; const st = await chrome.storage.local.get('activeModelId'); return JSON.stringify({ a, b, saved: st.activeModelId }); })()`);
  check('模型切换：selectModel 切换生效并持久化 activeModelId', switched.a.id === 'plain' && switched.a.model === 'plain-model' && switched.a.vision === false && switched.b.id === 'mock' && switched.saved === 'mock', JSON.stringify(switched));

  modelCalls.length = 0;
  const chat = await sp.evalJson(`(async()=>{ try {
    const e = window.__engine;
    await e.send('secret-token-abc123 存在哪个变量里？');
    const msgs = e.messages || [];
    const asst = [...msgs].reverse().find((m) => m.role === 'assistant' && m.content);
    return JSON.stringify({ roles: msgs.map((m) => m.role), content: asst ? asst.content : '', trace: asst && asst.trace ? asst.trace : null, lastRole: msgs.length ? msgs[msgs.length - 1].role : '', busy: e.busy });
  } catch (err) { return JSON.stringify({ error: String(err && err.stack || err) }); } })()`, { timeout: 45000 });
  check('Agent：向模型发送两轮请求（先工具调用、再带工具结果收敛；界面消息为 user+assistant）', modelCalls.length === 2 && !modelCalls[0].hasToolResult && modelCalls[1].hasToolResult && chat.roles && chat.roles.join(',') === 'user,assistant', JSON.stringify({ calls: modelCalls.map((c) => ({ msgCount: c.msgCount, hasToolResult: c.hasToolResult })), chat: { roles: chat.roles, error: chat.error } }).slice(0, 400));
  check('Agent：请求带上了 25 个工具定义（含 propose_page_script / create_skill / read_skill）与 Bearer API Key', modelCalls[0] && modelCalls[0].toolCount === 25 && modelCalls[0].auth === 'Bearer sk-test-123', JSON.stringify(modelCalls[0]).slice(0, 200));
  check('Agent：工具结果回填给模型（含 window.__APP__.auth.token）', modelCalls[1] && modelCalls[1].hasToolResult && modelCalls[1].toolResult.includes('window.__APP__.auth.token'), String(modelCalls[1] && modelCalls[1].toolResult).slice(0, 200));
  check('Agent：最终回答显示在对话里且带工具轨迹', (chat.content || '').includes('window.__APP__.auth.token') && Array.isArray(chat.trace) && chat.trace[0] && chat.trace[0].name === 'find_value_in_source' && chat.trace[0].ok === true && chat.busy === false, JSON.stringify({ content: chat.content, trace: chat.trace, error: chat.error }).slice(0, 400));

  // 9b) 图片输入：支持看图的模型收到 image_url 多模态内容；更早的图片会被省略
  const IMG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  modelCalls.length = 0;
  const imgChat = await sp.evalJson(`(async()=>{ try {
    const e = window.__engine;
    await e.send('看看这张图里是什么', [${JSON.stringify(IMG1)}]);
    const um = e.messages.filter(function(m){ return m.role === 'user'; }).pop();
    return JSON.stringify({ hasImage: !!(um && um.images && um.images.length === 1), busy: e.busy });
  } catch (err) { return JSON.stringify({ error: String(err && err.stack || err) }); } })()`, { timeout: 45000 });
  check('图片输入：用户消息带图片，发给模型的是多模态内容（image_url，data:image/）', imgChat.hasImage === true && modelCalls.length >= 1 && modelCalls[0].hasImage === true && modelCalls[0].toolCount === 25, JSON.stringify({ imgChat, call: modelCalls[0] }).slice(0, 400));
  await sp.eval(`(async()=>{ await window.__engine.send('再看一张', [${JSON.stringify(IMG1)}]); return 'ok'; })()`, { timeout: 45000 });
  const stripped = await sp.evalJson(`(function(){ var h = window.__engine.apiHistory; var imgs = 0; for (var i = 0; i < h.length; i++) { if (Array.isArray(h[i].content)) { h[i].content.forEach(function(p){ if (p && p.type === 'image_url') imgs++; }); } } return JSON.stringify({ imgParts: imgs }); })()`);
  check('图片输入：更早消息里的图片被省略，只保留最近一条用户消息的图片', stripped.imgParts === 1, JSON.stringify(stripped));

  // 9c) 不支持图片的模型：不发送 image_url，只附文字提示
  modelCalls.length = 0;
  await sp.eval(`(async()=>{ await window.__engine.selectModel('plain'); await window.__engine.send('再看这张', [${JSON.stringify(IMG1)}]); await window.__engine.selectModel('mock'); return 'ok'; })()`, { timeout: 45000 });
  check('不支持图片的模型：不发送 image_url，消息里说明图片未发送', modelCalls.length >= 1 && modelCalls[0].hasImage === false && modelCalls[0].userText.includes('图片没有发给模型') && modelCalls[0].auth === 'Bearer sk-plain', JSON.stringify(modelCalls[0]).slice(0, 300));

  // 9d) 模型调用失败：自动重试、失败不污染 apiHistory、错误卡片可手动重试恢复
  const failChat = await sp.evalJson(`(async()=>{ try {
    const e = window.__engine;
    const beforeApi = e.apiHistory.length;
    await e.saveSettings({ baseUrl: 'http://127.0.0.1:${DEAD_MODEL_PORT}/v1' });
    await e.send('测试失败后恢复');
    const msgs = e.messages || [];
    const err = msgs[msgs.length - 1];
    const btn = document.querySelector('.msg-error .msg-retry-row button');
    return JSON.stringify({
      beforeApi, afterApi: e.apiHistory.length, lastRole: err && err.role, hasRetry: !!(err && err.retry),
      content: err && err.content, hasBtn: !!btn, roles: msgs.map((m) => m.role),
      userCount: msgs.filter((m) => m.role === 'user').length, busy: e.busy,
    });
  } catch (err) { return JSON.stringify({ error: String(err && err.stack || err) }); } })()`, { timeout: 30000 });
  check('模型调用失败：自动重试后显示错误、回滚 apiHistory、错误卡片带「重试」按钮',
    !!failChat && failChat.lastRole === 'error' && failChat.hasRetry === true && failChat.afterApi === failChat.beforeApi
      && failChat.hasBtn === true && /模型调用失败/.test(failChat.content || '') && /连接不上模型服务/.test(failChat.content || '')
      && /已自动重试 3 次/.test(failChat.content || '') && failChat.busy === false,
    JSON.stringify(failChat).slice(0, 600));
  modelCalls.length = 0;
  const retryChat = await sp.evalJson(`(async()=>{ try {
    const e = window.__engine;
    await e.saveSettings({ baseUrl: 'http://127.0.0.1:${MODEL_PORT}/v1' });
    const btn = document.querySelector('.msg-error .msg-retry-row button');
    if (!btn) return JSON.stringify({ error: 'no retry button' });
    btn.click();
    const t0 = Date.now();
    while (e.busy && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 100));
    const msgs = e.messages || [];
    const last = msgs[msgs.length - 1];
    return JSON.stringify({
      roles: msgs.map((m) => m.role), lastRole: last && last.role, lastContent: last && last.content,
      userCount: msgs.filter((m) => m.role === 'user').length, errCount: msgs.filter((m) => m.role === 'error').length,
      apiLen: e.apiHistory.length, busy: e.busy,
    });
  } catch (err) { return JSON.stringify({ error: String(err && err.stack || err) }); } })()`, { timeout: 20000 });
  check('失败后点「重试」：错误气泡被正常回答替换，不重复追加用户消息，历史恢复正常',
    !!retryChat && retryChat.lastRole === 'assistant' && String(retryChat.lastContent || '').includes('window.__APP__.auth.token')
      && retryChat.errCount === 0 && retryChat.userCount === (failChat && failChat.userCount)
      && retryChat.busy === false && modelCalls.length >= 1,
    JSON.stringify({ retryChat, calls: modelCalls.length }).slice(0, 600));

  // 10) 界面截图
  await sleep(300);
  await shot(sp, 'sidepanel-chat.png');

  // 10b) 页面内嵌抽屉：扩展图标点击入口（背景给当前页内容脚本发 piToggleDrawer）
  //      → 页面右侧滑出抽屉（Shadow DOM、fixed 定位）→ iframe 加载 sidepanel.html?tabId=..&embed=1 → 收起/再展开
  const drawerToggle = await sw.evalJson(`(async()=>{ try { const r = await chrome.tabs.sendMessage(${tabId}, { cmd: 'piToggleDrawer', tabId: ${tabId} }); return JSON.stringify(r); } catch(e) { return JSON.stringify({ error: String(e) }); } })()`);
  check('内嵌抽屉：内容脚本收到 piToggleDrawer → 创建并展开抽屉', !!drawerToggle && drawerToggle.ok === true && drawerToggle.open === true, JSON.stringify(drawerToggle));
  const drawer1 = await waitFor(async () => {
    const v = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); if (!h) return JSON.stringify({ host: false }); var sr = h.shadowRoot; var p = sr.querySelector('.pd-panel'); var f = sr.querySelector('iframe'); var fab = sr.querySelector('.pd-fab'); var col = sr.querySelector('.pd-collapse'); var rz = sr.querySelector('.pd-resizer'); var cs = p ? getComputedStyle(p) : null; var html = document.documentElement; return JSON.stringify({ host: true, open: p ? p.classList.contains('open') : false, dataOpen: h.getAttribute('data-open'), src: f ? f.src : '', fabHidden: fab ? fab.classList.contains('hidden') : false, fabText: fab ? fab.textContent : '', hasCollapse: !!col, hasResizer: !!rz, pos: cs ? cs.position : '', top: cs ? cs.top : '', right: cs ? cs.right : '', bottom: cs ? cs.bottom : '', width: cs ? cs.width : '', radius: cs ? cs.borderTopLeftRadius : '', htmlMargin: html.style.getPropertyValue('margin-right'), htmlMarginPrio: html.style.getPropertyPriority('margin-right'), htmlW: Math.round(html.getBoundingClientRect().width), vw: window.innerWidth }); })()`);
    return v && v.src ? v : null;
  }, 5000, 200);
  check('停靠面板：贴在页面右侧全高（fixed、top/right/bottom 0、无圆角、默认宽 420px）、带收起按钮/拖拽分隔条/「页面洞察」竖条',
    !!drawer1 && drawer1.open === true && drawer1.dataOpen === '1' && drawer1.fabHidden === true && drawer1.hasCollapse === true && drawer1.hasResizer === true && drawer1.pos === 'fixed' && drawer1.top === '0px' && drawer1.right === '0px' && drawer1.bottom === '0px' && drawer1.width === '420px' && drawer1.radius === '0px' && drawer1.fabText === '页面洞察',
    JSON.stringify(drawer1));
  check('停靠面板：打开时页面让位（html margin-right=420px !important，页面内容宽度缩窄 420px）',
    !!drawer1 && drawer1.htmlMargin === '420px' && drawer1.htmlMarginPrio === 'important' && drawer1.htmlW <= drawer1.vw - 420 + 1 && drawer1.htmlW >= drawer1.vw - 420 - 20,
    JSON.stringify({ htmlMargin: drawer1 && drawer1.htmlMargin, prio: drawer1 && drawer1.htmlMarginPrio, htmlW: drawer1 && drawer1.htmlW, vw: drawer1 && drawer1.vw }));
  check('内嵌抽屉：iframe 指向 sidepanel.html?tabId=<当前标签页>&embed=1',
    !!drawer1 && drawer1.src === `chrome-extension://${extId}/sidepanel.html?tabId=${tabId}&embed=1`, drawer1 && drawer1.src);
  // 跨进程 iframe（OOPIF）不会出现在父页面的 Page.getFrameTree 里，而是独立的 target：从调试端口列表里找它并连进去验证
  const embInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.type === 'iframe' && /\/sidepanel\.html\?tabId=\d+&embed=1$/.test(String(t.url || '')) && t.webSocketDebuggerUrl);
  }, 8000, 300);
  check('内嵌抽屉：iframe 真正加载出扩展页面（出现 sidepanel.html?…&embed=1 的 iframe target，未被站点拦截）', !!embInfo, embInfo ? embInfo.url : '未找到 embed iframe target');
  let emb = null;
  let embReady = null;
  if (embInfo) {
    emb = await new Cdp(embInfo.webSocketDebuggerUrl, 'drawer-frame').connect();
    await emb.send('Runtime.enable');
    embReady = await waitFor(async () => {
      const s = await emb.eval(`JSON.stringify({ has: !!window.__engine, status: window.__engine ? window.__engine.status : '', tab: window.__engine ? window.__engine.tabId : null, title: window.__engine ? window.__engine.title : '' })`);
      const o = JSON.parse(s);
      return o.has && (o.status === 'ready' || o.status === 'error') ? o : null;
    }, 20000, 300);
    check('内嵌抽屉：iframe 里的 sidepanel 加载并完成索引（status=ready，引擎绑定当前标签页）', !!embReady && embReady.status === 'ready' && embReady.tab === tabId, JSON.stringify(embReady));
  }
  await sleep(1200);
  // 截图前把目标页切到前台标签（headless 里后台标签不产生合成帧，captureScreenshot 会一直等到超时）
  await browser.send('Target.activateTarget', { targetId: pageTargetId }).catch(() => {});
  await sleep(600);
  await shot(page, 'drawer-open.png');
  // 拖拽左侧分隔条调宽：420 → 520px → 面板变宽、页面让位同步变 520px、记住宽度
  await page.eval(`(function(){ var sr = document.querySelector('[data-pi-drawer]').shadowRoot; var rz = sr.querySelector('.pd-resizer'); var lw = document.documentElement.clientWidth; rz.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, clientX: lw - 420, clientY: 200 })); window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 1, clientX: lw - 520, clientY: 200 })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, clientX: lw - 520, clientY: 200 })); return 'dragged'; })()`);
  await sleep(300);
  const resized = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var p = h.shadowRoot.querySelector('.pd-panel'); var cs = getComputedStyle(p); var html = document.documentElement; return JSON.stringify({ width: cs.width, dataWidth: h.getAttribute('data-width'), htmlMargin: html.style.getPropertyValue('margin-right'), htmlW: Math.round(html.getBoundingClientRect().width), vw: window.innerWidth }); })()`);
  const savedW = await waitFor(async () => { const v = await sw.eval(`(async()=>{ const r = await chrome.storage.local.get('piDrawerWidth'); return r.piDrawerWidth || 0; })()`); return v === 520 ? v : null; }, 3000, 150);
  check('停靠面板：拖拽分隔条调宽 420 → 520px（面板变宽、页面让位同步 520px），并记住宽度（chrome.storage.local.piDrawerWidth=520）',
    resized.width === '520px' && resized.dataWidth === '520' && resized.htmlMargin === '520px' && resized.htmlW <= resized.vw - 520 + 1 && savedW === 520, JSON.stringify({ resized, savedW }));
  await sleep(250);
  await shot(page, 'drawer-open-resized.png');
  // 点收起按钮 → 面板收起、页面恢复全宽、竖条按钮回来
  await page.eval(`document.querySelector('[data-pi-drawer]').shadowRoot.querySelector('.pd-collapse').click(); 'ok'`);
  await sleep(350);
  const drawerClosed = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var sr = h.shadowRoot; var p = sr.querySelector('.pd-panel'); var fab = sr.querySelector('.pd-fab'); var html = document.documentElement; return JSON.stringify({ open: p.classList.contains('open'), dataOpen: h.getAttribute('data-open'), fabHidden: fab.classList.contains('hidden'), htmlMargin: html.style.getPropertyValue('margin-right'), htmlW: Math.round(html.getBoundingClientRect().width), vw: window.innerWidth }); })()`);
  check('停靠面板：点「› 收起」→ 面板收起、页面恢复全宽（margin-right 清空）、右侧「页面洞察」竖条按钮恢复', drawerClosed.open === false && drawerClosed.dataOpen === '0' && drawerClosed.fabHidden === false && drawerClosed.htmlMargin === '' && drawerClosed.htmlW >= drawerClosed.vw - 2, JSON.stringify(drawerClosed));
  // 点竖条按钮 → 再次展开（不重建 iframe，记住的宽度 520px 与页面让位一起恢复）
  await page.eval(`document.querySelector('[data-pi-drawer]').shadowRoot.querySelector('.pd-fab').click(); 'ok'`);
  await sleep(300);
  const drawerReopen = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var sr = h.shadowRoot; var p = sr.querySelector('.pd-panel'); var cs = getComputedStyle(p); var html = document.documentElement; return JSON.stringify({ open: p.classList.contains('open'), iframes: sr.querySelectorAll('iframe').length, width: cs.width, htmlMargin: html.style.getPropertyValue('margin-right') }); })()`);
  check('停靠面板：点右侧竖条按钮 → 再次展开（同一个 iframe 不重复加载；记住的 520px 宽度和页面让位恢复）', drawerReopen.open === true && drawerReopen.iframes === 1 && drawerReopen.width === '520px' && drawerReopen.htmlMargin === '520px', JSON.stringify(drawerReopen));
  // 再点一次扩展图标（走后台真实 onActionClick 入口）→ 收起
  const actionRes = await sw.evalJson(`(async()=>{ try { return JSON.stringify(await __piTest.actionClickTab(${tabId})); } catch(e) { return JSON.stringify({ error: String(e) }); } })()`);
  await sleep(300);
  const drawerFinal = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var sr = h.shadowRoot; var html = document.documentElement; return JSON.stringify({ open: sr.querySelector('.pd-panel').classList.contains('open'), dataOpen: h.getAttribute('data-open'), hosts: document.querySelectorAll('[data-pi-drawer]').length, htmlMargin: html.style.getPropertyValue('margin-right'), htmlW: Math.round(html.getBoundingClientRect().width), vw: window.innerWidth }); })()`);
  check('后台点击入口 onActionClick：走页面内停靠通道（via=drawer）→ 再点一次收起，页面恢复、只有 1 个宿主', !!actionRes && actionRes.via === 'drawer' && drawerFinal.open === false && drawerFinal.dataOpen === '0' && drawerFinal.hosts === 1 && drawerFinal.htmlMargin === '' && drawerFinal.htmlW >= drawerFinal.vw - 2, JSON.stringify({ actionRes, drawerFinal }));
  // 360 等场景兜底的关键：动态补注入 content.js 必须幂等（重复注入不重复注册监听、不产生多个抽屉宿主），注入后照常开合
  const inj1 = await sw.evalJson(`(async()=>{ try { return JSON.stringify(await __piTest.injectAndToggle(${tabId})); } catch(e) { return JSON.stringify({ error: String(e) }); } })()`);
  await sleep(350);
  const afterInj1 = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var sr = h.shadowRoot; var p = sr.querySelector('.pd-panel'); var cs = getComputedStyle(p); var html = document.documentElement; return JSON.stringify({ open: p.classList.contains('open'), hosts: document.querySelectorAll('[data-pi-drawer]').length, iframes: sr.querySelectorAll('iframe').length, width: cs.width, htmlMargin: html.style.getPropertyValue('margin-right') }); })()`);
  check('补注入 content.js 幂等：重复注入后再切抽屉仍正常展开（1 个宿主、1 个 iframe、沿用记住的 520px 宽度）', !!inj1 && inj1.ok === true && inj1.open === true && afterInj1.open === true && afterInj1.hosts === 1 && afterInj1.iframes === 1 && afterInj1.width === '520px' && afterInj1.htmlMargin === '520px', JSON.stringify({ inj1, afterInj1 }));
  const inj2 = await sw.evalJson(`(async()=>{ try { return JSON.stringify(await __piTest.injectAndToggle(${tabId})); } catch(e) { return JSON.stringify({ error: String(e) }); } })()`);
  await sleep(350);
  const afterInj2 = await page.evalJson(`(function(){ var h = document.querySelector('[data-pi-drawer]'); var sr = h.shadowRoot; var html = document.documentElement; return JSON.stringify({ open: sr.querySelector('.pd-panel').classList.contains('open'), hosts: document.querySelectorAll('[data-pi-drawer]').length, htmlMargin: html.style.getPropertyValue('margin-right'), htmlW: Math.round(html.getBoundingClientRect().width), vw: window.innerWidth }); })()`);
  check('补注入 content.js 后再切一次 → 正常收起，宿主仍只有 1 个，页面恢复', !!inj2 && inj2.ok === true && inj2.open === false && afterInj2.open === false && afterInj2.hosts === 1 && afterInj2.htmlMargin === '' && afterInj2.htmlW >= afterInj2.vw - 2, JSON.stringify({ inj2, afterInj2 }));

  // 兜底诊断：独立小窗兜底时（detached=1）显示后台记录的原因，并可点「知道了」清掉
  await sw.eval(`(async()=>{ await chrome.storage.local.set({ piDrawerDiag: { at: Date.now(), url: 'chrome://extensions/', attempts: [{ step: 'send', error: 'Could not establish connection. Receiving end does not exist.' }, { step: 'inject', error: 'Cannot access a chrome:// URL' }], fallback: 'popup' } }); return 'set'; })()`);
  const { targetId: diagTargetId } = await browser.send('Target.createTarget', { url: `chrome-extension://${extId}/sidepanel.html?testTabId=${tabId}&detached=1` });
  const diagInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.id === diagTargetId && t.webSocketDebuggerUrl);
  }, 8000, 200);
  const diagSp = await new Cdp(diagInfo.webSocketDebuggerUrl, 'detached-diag').connect();
  await diagSp.send('Runtime.enable');
  const diagText = await waitFor(async () => {
    const t = await diagSp.eval(`(function(){ var el = document.querySelector('.drawer-diag'); return el ? el.textContent : ''; })()`);
    return t && t.includes('没能把面板内嵌') ? t : null;
  }, 8000, 200);
  check('兜底诊断：独立小窗模式显示后台记录的失败原因（内容脚本无响应 → 补注入失败）', !!diagText && diagText.includes('内容脚本无响应') && diagText.includes('补注入失败') && diagText.includes('Cannot access a chrome:// URL'), String(diagText).slice(0, 240));
  await diagSp.eval(`(function(){ var b = document.querySelector('.drawer-diag .link-btn'); if (b) b.click(); return !!b; })()`);
  const diagCleared = await waitFor(async () => {
    const s = await sw.eval(`(async()=>{ const r = await chrome.storage.local.get('piDrawerDiag'); return r.piDrawerDiag ? 'still' : 'cleared'; })()`);
    const dom = await diagSp.eval(`!!document.querySelector('.drawer-diag')`);
    return s === 'cleared' && dom === false ? true : null;
  }, 4000, 200);
  check('兜底诊断：点「知道了」→ 诊断条消失并清掉 storage.piDrawerDiag', diagCleared === true, String(diagCleared));
  await browser.send('Target.closeTarget', { targetId: diagTargetId }).catch(() => {});
  diagSp.close();

  // 11) 设置页：模型管理 + 已安装的页面小工具
  const { targetId: optTargetId } = await browser.send('Target.createTarget', { url: `chrome-extension://${extId}/options.html` });
  const optInfo = await waitFor(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.id === optTargetId && t.webSocketDebuggerUrl);
  }, 10000, 200);
  const opt = await new Cdp(optInfo.webSocketDebuggerUrl, 'options').connect();
  await opt.send('Runtime.enable');
  const optReady = await waitFor(async () => (await opt.eval(`document.body.innerText.includes('页面洞察 · 设置') && document.body.innerText.includes('已安装的页面小工具') && document.body.innerText.includes('Mock 云')`)) === true, 8000, 200);
  const optText = optReady ? await opt.eval('document.body.innerText') : '';
  check('设置页渲染正常：列出模型档案（Mock 云 / 本地纯文本）与已安装小工具', !!optReady && optText.includes('Mock 云') && optText.includes('本地纯文本') && optText.includes('抓本页所有剧集 M3U8') && optText.includes('添加模型'), optText.slice(0, 300));
  await opt.eval(`(function(){ var b = Array.prototype.find.call(document.querySelectorAll('button'), function(x){ return x.textContent.indexOf('添加模型') >= 0; }); if (b) b.click(); return !!b; })()`);
  const editorReady = await waitFor(async () => (await opt.eval(`!!document.querySelector('.prof-editor input[type=password]')`)) === true, 4000, 150);
  const editorInfo = editorReady ? JSON.parse(await opt.eval(`JSON.stringify({ baseUrl: document.querySelectorAll('.prof-editor input[type=text]')[1].value, check: !!document.querySelector('.prof-editor input[type=checkbox]'), checked: document.querySelector('.prof-editor input[type=checkbox]').checked })`)) : null;
  check('添加模型编辑器：默认本地 Ollama 地址、有“支持图片输入”勾选', !!editorInfo && editorInfo.baseUrl === 'http://localhost:11434/v1' && editorInfo.check === true && editorInfo.checked === true, JSON.stringify(editorInfo));

  // 11b) 设置页技能库：列出技能、新建并保存一个通用技能
  await opt.eval(`(function(){ var b = Array.prototype.find.call(document.querySelectorAll('button'), function(x){ return x.textContent.indexOf('新建技能') >= 0; }); if (b) b.click(); return !!b; })()`);
  const skillEditor = await waitFor(async () => (await opt.eval(`!!document.querySelector('.prof-editor textarea.skill-textarea')`)) === true, 4000, 150);
  const skillEditorInfo = skillEditor ? JSON.parse(await opt.eval(`(function(){ var ed = Array.prototype.find.call(document.querySelectorAll('.prof-editor'), function(x){ return !!x.querySelector('textarea.skill-textarea'); }); return JSON.stringify({ textareas: ed.querySelectorAll('textarea.skill-textarea').length, inputs: ed.querySelectorAll('input[type=text]').length }); })()`)) : null;
  const optSkillsText = await opt.eval('document.body.innerText');
  check('设置页技能库：列出已有技能（抓本页所有剧集 M3U8 / 演示站技能），可新建技能（编辑器含 4 个输入框 + 正文/脚本两个文本域）',
    optSkillsText.includes('技能库') && optSkillsText.includes('抓本页所有剧集 M3U8') && optSkillsText.includes('演示站技能') && optSkillsText.includes('导出 JSON') && optSkillsText.includes('导入 JSON')
    && !!skillEditorInfo && skillEditorInfo.textareas === 2 && skillEditorInfo.inputs === 4, JSON.stringify({ skillEditorInfo, has: optSkillsText.includes('技能库') }));
  await opt.eval(`(function(){ function set(el, v){ el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } var ed = Array.prototype.find.call(document.querySelectorAll('.prof-editor'), function(x){ return !!x.querySelector('textarea.skill-textarea'); }); var ins = ed.querySelectorAll('input[type=text]'); var tas = ed.querySelectorAll('textarea.skill-textarea'); set(ins[0], '通用找流方法'); set(ins[1], '任何站点想找 m3u8 时使用'); set(ins[2], ''); set(ins[3], ''); set(tas[0], '## 通用套路\\n先找 player_data，再 scanM3u8'); set(tas[1], ''); return 'filled'; })()`);
  await opt.eval(`(function(){ var ed = Array.prototype.find.call(document.querySelectorAll('.prof-editor'), function(x){ return !!x.querySelector('textarea.skill-textarea'); }); var b = Array.prototype.find.call(ed.querySelectorAll('button'), function(x){ return x.textContent.indexOf('保存技能') >= 0; }); if (b) b.click(); return !!b; })()`);
  const uiSkill = await waitFor(async () => {
    const s = await sw.evalJson(`(async()=>{ const r = await chrome.storage.local.get('skills'); const sk = (r.skills || []).find(function(x){ return x.name === '通用找流方法'; }); return JSON.stringify(sk ? { name: sk.name, host: sk.host || '', content: sk.content, enabled: sk.enabled } : null); })()`);
    return s && s.name === '通用找流方法' ? s : null;
  }, 5000, 150);
  check('设置页新建技能：填表保存 → 写入 chrome.storage.local.skills（通用技能无 host、正文原样）', !!uiSkill && uiSkill.host === '' && uiSkill.content.includes('player_data') && uiSkill.enabled === true, JSON.stringify(uiSkill));
  const optAfter = await opt.eval('document.body.innerText');
  check('设置页技能列表实时刷新：新技能出现在列表（通用 / 已启用）', optAfter.includes('通用找流方法') && optAfter.includes('通用'), optAfter.slice(0, 200));
  await shot(opt, 'options.png');
  await opt.eval(`(function(){ var cards = document.querySelectorAll('.opt-card'); var c = Array.prototype.find.call(cards, function(x){ var h = x.querySelector('.opt-h2'); return h && h.textContent.indexOf('技能库') >= 0; }); if (c) c.scrollIntoView({ block: 'start' }); return !!c; })()`);
  await sleep(300);
  await shot(opt, 'options-skills.png');

  const errMsg = await waitFor(async () => {
    const s = await sp.evalJson(`JSON.stringify({model: window.__engine.settings.model, id: window.__engine.settings.id, busy: window.__engine.busy})`);
    return s;
  }, 2000, 200);
  check('引擎设置已加载', !!errMsg && errMsg.model === 'mock-model' && errMsg.id === 'mock', JSON.stringify(errMsg));
} catch (e) {
  console.error('SMOKE TEST ERROR:', e);
  exitCode = 1;
} finally {
  try { if (browser) await Promise.race([browser.send('Browser.close'), sleep(1500)]); } catch { /* ignore */ }
  try { browser && browser.close(); } catch { /* ignore */ }
  try { chrome.kill(); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  try { mockModel.close(); } catch { /* ignore */ }
  await sleep(600);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

console.log(`\n冒烟测试结果：${pass} 通过，${fail} 失败`);
if (failures.length) console.log('失败项：\n - ' + failures.join('\n - '));
if (fail > 0) exitCode = 1;
process.exit(exitCode);