// 分析器 + 索引 单元测试（node 运行，esbuild 打包为 cjs）
import assert from 'node:assert';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { analyzeScripts } from '../src/analyzer/analyze';
import { PageIndex } from '../src/engine/PageIndex';
import { deepCrawlForMedia, extractLinks, scanM3u8, extractTitle, isSkippedLink, scoreLink } from '../src/engine/crawl';
import { chatCompletion } from '../src/agent/model';
import {
  normalizeHost, matchesPageScript, normalizeScriptResult, validateScriptResult,
  flattenLegacyItems, buildTreeText, buildResultCsv, csvFileName,
} from '../src/shared/pageScripts';
import type { ModelSettings, ScriptDrama, ScriptInput, ScriptDraft, SkillRecord } from '../src/shared/types';
import {
  normalizeSkill, skillMatchesSite, buildSkillCatalog, formatSkillMarkdown,
  skillFromDraft, parseSkillsImport, mergeSkills,
} from '../src/shared/skills';

const fixtureDir = path.resolve(process.cwd(), 'fixtures/demo-site');
const read = (f: string) => readFileSync(path.join(fixtureDir, f), 'utf8');

const html = read('index.html');
const css = read('style.css');
const utils = read('utils.js');
const app = read('app.js');
const inlineMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
const inline = inlineMatch ? inlineMatch[1] : '';

const inputs: ScriptInput[] = [
  { name: 'document.html', url: 'http://localhost/index.html', kind: 'html', source: html },
  { name: 'style.css', url: 'http://localhost/style.css', kind: 'css', source: css },
  { name: 'utils.js', url: 'http://localhost/utils.js', kind: 'external', source: utils },
  { name: 'app.js', url: 'http://localhost/app.js', kind: 'external', source: app },
  { name: 'inline-1.js', url: 'http://localhost/index.html', kind: 'inline', source: inline, htmlStartLine: 20 },
];

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e: any) { console.error(`  ✗ ${name}\n    ${e?.stack || e}`); process.exitCode = 1; }
}

const result = analyzeScripts(inputs);
const index = new PageIndex(inputs, result);
const names = (nodes: any[]) => nodes.map((n) => n.name);

console.log('analyzer tests:');

test('全部文件解析成功，无分析异常', () => {
  const bad = result.files.filter((f) => f.parseError);
  assert.deepEqual(bad.map((f) => `${f.name}: ${f.parseError}`), []);
  assert.deepEqual(result.errors, []);
});

test('统计：符号/调用边/字面量数量非零', () => {
  assert.ok(result.stats.symbols >= 15, `symbols=${result.stats.symbols}`);
  assert.ok(result.stats.edges >= 12, `edges=${result.stats.edges}`);
  assert.ok(result.stats.literals >= 10, `literals=${result.stats.literals}`);
  assert.equal(result.stats.jsFiles, 3);
});

test('find_symbol 能定位 submitOrder / handleClick / calcTotal', () => {
  assert.equal(index.findSymbols('submitOrder')[0]?.file, 'app.js');
  assert.equal(index.findSymbols('handleClick')[0]?.kind, 'function');
  assert.ok(index.findSymbols('calcTotal').some((s) => s.file === 'utils.js'));
});

test('点击事件边：顶层 → handleClick（event click）', () => {
  const r = index.traverse('handleClick', 'in', 1);
  const ev = r.nodes.find((n: any) => n.via?.kind === 'event' && n.via?.label === 'click');
  assert.ok(ev, '未找到 click 事件边: ' + JSON.stringify(r));
});

test('submitOrder 的直接调用方包含 handleClick', () => {
  const r = index.traverse('submitOrder', 'in', 1);
  assert.ok(names(r.nodes).includes('handleClick'), JSON.stringify(r.nodes.map((n: any) => n.name)));
});

test('submitOrder 调用了 validateForm / calcTotal / formatPrice / showResult / saveToken', () => {
  const r = index.traverse('submitOrder', 'out', 1);
  const ns = names(r.nodes);
  for (const want of ['validateForm', 'calcTotal', 'formatPrice', 'onPaid', 'request', 'saveToken']) {
    assert.ok(ns.includes(want), `缺少 ${want}，实际: ${ns.join(',')}`);
  }
});

test('跨文件调用：calcTotal 来自 utils.js（probable 跨文件全局匹配）', () => {
  const r = index.traverse('submitOrder', 'out', 1);
  const n = r.nodes.find((x: any) => x.name === 'calcTotal');
  assert.equal(n.file, 'utils.js');
  assert.ok(String(n.via.label || '').includes('跨文件'));
});

test('调用路径：handleClick → … → validateForm', () => {
  const p = index.findCallPath('handleClick', 'validateForm');
  assert.equal(p.found, true, JSON.stringify(p));
  assert.ok(p.steps.length >= 2);
  assert.equal(p.steps[0].from.name, 'handleClick');
  assert.equal(p.steps[p.steps.length - 1].to.name, 'validateForm');
});

test('字面量反查变量：secret-token-abc123 → window.__APP__.auth.token', () => {
  const r = index.findValue('secret-token-abc123');
  assert.equal(r.literalHits.length, 1);
  assert.equal(r.literalHits[0].owner, 'window.__APP__.auth.token');
  assert.equal(r.literalHits[0].line, 14);
});

test('字面量反查变量：/api/v2/pay → API_CONFIG.payPath', () => {
  const r = index.findValue('/api/v2/pay');
  assert.equal(r.literalHits[0].owner, 'API_CONFIG.payPath');
});

test('字面量反查变量：/api/v2 → API_CONFIG.base（同一字面量多处命中也能列出）', () => {
  const r = index.findValue('/api/v2');
  assert.ok(r.literalHits.some((h: any) => h.owner === 'API_CONFIG.base'));
});

test('内联脚本被索引：inline-flag-9z 可查到', () => {
  const r = index.findValue('inline-flag-9z');
  assert.equal(r.literalHits.length, 1);
  assert.equal(r.literalHits[0].file, 'inline-1.js');
});

test('搜索源码：search_code 能搜到 submit-btn（HTML）和 submitOrder（JS）', () => {
  const h1 = index.searchCode('submit-btn');
  assert.ok(h1.hits.some((h) => h.file === 'document.html'));
  const h2 = index.searchCode('submit\\w*Order', { regex: true });
  assert.ok(h2.hits.some((h) => h.file === 'app.js'));
});

test('get_source 返回带行号片段', () => {
  const s = index.getSource('app.js', 1, 5);
  assert.equal(s.file, 'app.js');
  assert.ok(s.code.includes('    1| '));
  assert.ok(s.code.includes('页面主逻辑'));
});

test('get_outline 返回函数大纲', () => {
  const o = index.outline('app.js');
  assert.ok(o.symbols.some((s: any) => s.name === 'submitOrder'));
});

test('setTimeout 回调 & window.onload 事件边', () => {
  const a = index.traverse('initLater', 'in', 1);
  assert.ok(a.nodes.some((n: any) => n.via?.kind === 'callback' && String(n.via?.label).includes('setTimeout')), JSON.stringify(a));
  const b = index.traverse('onLoaded', 'in', 1);
  assert.ok(b.nodes.some((n: any) => n.via?.kind === 'event' && n.via?.label === 'load'), JSON.stringify(b));
});

test('App.saveToken 方法调用解析到对象成员符号', () => {
  const r = index.traverse('submitOrder', 'out', 1);
  const n = r.nodes.find((x: any) => x.name === 'saveToken');
  assert.ok(n, '未找到 saveToken 调用边');
  assert.equal(n.className, 'App');
});

console.log('\npage script helpers:');

const sampleDramas: ScriptDrama[] = [
  {
    title: '示例剧集A', lines: [
      { name: '线路1', episodes: [{ title: '第01集', url: 'https://v1.test/a1.m3u8' }, { title: '第02集', url: 'https://v1.test/a2.m3u8' }] },
      { name: '线路2', episodes: [{ title: '第01集', url: 'https://v2.test/b1.m3u8' }] },
    ],
  },
  {
    title: '示例剧集B', lines: [
      { name: '线路1', episodes: [{ title: '第01集', url: 'https://v3.test/c1.m3u8' }] },
    ],
  },
];

test('normalizeHost：剥协议/路径/端口/通配前缀', () => {
  assert.equal(normalizeHost('https://www.Example.com:443/list/2.html'), 'www.example.com');
  assert.equal(normalizeHost('*.example.com'), 'example.com');
  assert.equal(normalizeHost('  WWW.Example.COM '), 'www.example.com');
  assert.equal(normalizeHost('bad host'), '');
  assert.equal(normalizeHost(''), '');
});

test('matchesPageScript：主机（含子域名）+ 路径正则匹配', () => {
  assert.equal(matchesPageScript({ host: 'example.com' }, 'https://www.example.com/a/b.html'), true);
  assert.equal(matchesPageScript({ host: 'www.example.com' }, 'https://www.example.com/a'), true);
  assert.equal(matchesPageScript({ host: 'www.example.com' }, 'https://other.example.com/a'), false);
  assert.equal(matchesPageScript({ host: 'example.com', pathRegex: '^/list/' }, 'https://www.example.com/list/2.html'), true);
  assert.equal(matchesPageScript({ host: 'example.com', pathRegex: '^/list/' }, 'https://www.example.com/play/1-1-1.html'), false);
  assert.equal(matchesPageScript({ host: 'example.com', pathRegex: '[' }, 'https://example.com/x'), false);
  assert.equal(matchesPageScript({ host: 'www.example.com' }, 'chrome://extensions/'), false);
  assert.equal(matchesPageScript({ host: 'www.example.com' }, 'http://127.0.0.1:8765/crawl/list.html'), false);
  assert.equal(matchesPageScript(null, 'https://example.com/'), false);
});

test('normalizeScriptResult：归一「片名 → 线路 → 集」，自动补线路名/集名、同名线路加序号、单线路简写', () => {
  const r = normalizeScriptResult([
    {
      title: '剧A', lines: [
        { name: '线路1', episodes: [{ title: '第01集', url: 'u1' }, { url: 'u2' }] },
        { episodes: [{ title: '第01集', urls: ['u3', 'u4'] }] },
      ],
    },
    {
      title: '剧B', lines: [
        { name: '线路1', episodes: [{ title: '第01集', url: 'u5' }] },
        { name: '线路1', episodes: [{ title: '第02集', url: 'u6' }] },
      ],
    },
  ]);
  assert.equal(r.isLegacy, false);
  assert.equal(r.dramas.length, 2);
  assert.equal(r.dramas[0].title, '剧A');
  assert.equal(r.dramas[0].lines[0].name, '线路1');
  assert.deepEqual(r.dramas[0].lines[0].episodes, [{ title: '第01集', url: 'u1' }, { title: '第02集', url: 'u2' }]);
  assert.equal(r.dramas[0].lines[1].name, '线路2'); // 没写线路名按顺序补
  assert.deepEqual(r.dramas[0].lines[1].episodes, [{ title: '第01集', url: 'u3' }]); // urls 数组只取第一条
  assert.equal(r.dramas[1].lines[1].name, '线路1 (2)'); // 同名线路加序号
  assert.deepEqual(r.counts, { dramas: 2, lines: 4, episodes: 5 });

  const short = normalizeScriptResult([{ title: '单线路剧', episodes: [{ title: '第01集', url: 'x1' }] }]);
  assert.equal(short.dramas[0].lines.length, 1);
  assert.equal(short.dramas[0].lines[0].name, '线路1');
  assert.equal(short.dramas[0].lines[0].episodes.length, 1);
});

test('normalizeScriptResult：旧版扁平结果识别为 isLegacy，legacyItems 原样保留（去重、最多 12 条/项）', () => {
  const old = normalizeScriptResult([
    { title: '第03集', urls: ['https://a.test/1.m3u8', 'https://a.test/1.m3u8', 'https://a.test/2.m3u8'] },
    'https://b.test/1.m3u8',
  ]);
  assert.equal(old.isLegacy, true);
  assert.equal(old.dramas.length, 0);
  assert.equal(old.counts.episodes, 0);
  assert.equal(old.legacyItems.length, 2);
  assert.deepEqual(old.legacyItems[0].urls, ['https://a.test/1.m3u8', 'https://a.test/2.m3u8']);
  assert.equal(old.legacyItems[1].urls[0], 'https://b.test/1.m3u8');
  assert.deepEqual(flattenLegacyItems(old.legacyItems), ['https://a.test/1.m3u8', 'https://a.test/2.m3u8', 'https://b.test/1.m3u8']);

  const old2 = normalizeScriptResult({ items: [{ title: 'x', url: 'https://c.test/1.m3u8' }], note: '说明' });
  assert.equal(old2.isLegacy, true);
  assert.equal(old2.note, '说明');
  assert.equal(old2.legacyItems[0].title, 'x');
  assert.equal(old2.legacyItems[0].urls[0], 'https://c.test/1.m3u8');

  const empty = normalizeScriptResult(null);
  assert.equal(empty.isLegacy, false);
  assert.equal(empty.dramas.length, 0);
  assert.equal(normalizeScriptResult([12, null, {}]).dramas.length, 0);
});

test('validateScriptResult：合格树通过；片名像集名 / 缺片名 / 没 lines / 线路空 / 旧版 / 新旧混用 都给出原因', () => {
  const good = normalizeScriptResult([{ title: '剧A', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/1.m3u8' }] }] }]);
  assert.deepEqual(validateScriptResult(good), []);

  const badTitle = normalizeScriptResult([{ title: '第03集', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/1.m3u8' }] }] }]);
  assert.ok(validateScriptResult(badTitle).some((e) => e.includes('像集名')));

  const noTitle = normalizeScriptResult([{ lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/1.m3u8' }] }] }]);
  assert.ok(validateScriptResult(noTitle).some((e) => e.includes('缺少片名')));

  const noLines = normalizeScriptResult([{ title: '剧A', lines: [] }]);
  assert.ok(validateScriptResult(noLines).some((e) => e.includes('没有 lines')));

  const emptyLine = normalizeScriptResult([{ title: '剧A', lines: [{ name: '线路1', episodes: [] }, { name: '线路2', episodes: [{ title: '第01集' }] }] }]);
  const es = validateScriptResult(emptyLine);
  assert.equal(es.filter((e) => e.includes('没有任何有效剧集')).length, 2); // 空 episodes 与缺 url 的集都算

  const urlTitle = normalizeScriptResult([{ title: 'https://x.test/a', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/1.m3u8' }] }] }]);
  assert.ok(validateScriptResult(urlTitle).some((e) => e.includes('是网址')));

  const old = normalizeScriptResult([{ title: '第03集', urls: ['https://a.test/1.m3u8'] }]);
  assert.ok(validateScriptResult(old)[0].includes('旧版扁平结构'));
  assert.ok(validateScriptResult(normalizeScriptResult([]))[0].includes('没有返回任何剧集数据'));

  const mixed = normalizeScriptResult([
    { title: '剧A', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/1.m3u8' }] }] },
    { title: '第02集', urls: ['https://x.test/2.m3u8'] },
  ]);
  assert.ok(validateScriptResult(mixed).some((e) => e.includes('混有旧版')));
});

test('buildTreeText：缩进树形文本（片名 / 2 空格线路 / 4 空格集 + 两条空格 + 地址；多部剧空行分隔）', () => {
  assert.equal(buildTreeText(sampleDramas), [
    '示例剧集A',
    '  线路1',
    '    第01集  https://v1.test/a1.m3u8',
    '    第02集  https://v1.test/a2.m3u8',
    '  线路2',
    '    第01集  https://v2.test/b1.m3u8',
    '',
    '示例剧集B',
    '  线路1',
    '    第01集  https://v3.test/c1.m3u8',
  ].join('\n'));
  assert.equal(buildTreeText([]), '');
});

test('buildResultCsv：UTF-8 BOM + CRLF；两列「目录,地址」；全角空格缩进三层；含逗号/引号自动加引号转义', () => {
  const csv = buildResultCsv(sampleDramas);
  const F = '\u3000\u3000';
  const want = '\uFEFF' + [
    '目录,地址',
    '示例剧集A,',
    `${F}线路1,`,
    `${F}${F}第01集,https://v1.test/a1.m3u8`,
    `${F}${F}第02集,https://v1.test/a2.m3u8`,
    `${F}线路2,`,
    `${F}${F}第01集,https://v2.test/b1.m3u8`,
    '示例剧集B,',
    `${F}线路1,`,
    `${F}${F}第01集,https://v3.test/c1.m3u8`,
    '',
  ].join('\r\n');
  assert.equal(csv, want);

  const quoted = buildResultCsv([{ title: '剧,名"引号"', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://x.test/a.m3u8' }] }] }]);
  assert.ok(quoted.includes('"剧,名""引号""",'));
});

test('csvFileName：M3U8-首片名(-等N部)-YYYYMMDD.csv，非法字符替换掉', () => {
  assert.equal(csvFileName(sampleDramas, new Date(2026, 11, 19)), 'M3U8-示例剧集A等2部-20261219.csv');
  assert.equal(csvFileName([sampleDramas[0]], new Date(2026, 0, 5)), 'M3U8-示例剧集A-20260105.csv');
  const bad = csvFileName([{ title: 'a/b:c*?"<>|', lines: [] }], new Date(2026, 11, 19));
  assert.ok(!/[\\/:*?"<>|]/.test(bad), bad);
  assert.ok(bad.startsWith('M3U8-a_b_c_') && bad.endsWith('-20261219.csv'), bad);
  assert.equal(csvFileName([], new Date(2026, 11, 19)), 'M3U8-结果-20261219.csv');
});

console.log('\nskills tests:');
test('normalizeSkill：默认值 / 去空白 / 截断 / 丢弃非法 host 与正则 / 兼容别名字段', () => {
  const s = normalizeSkill({ name: '  示例站点-抓M3U8  ', description: '  抓 M3U8  ', match_host: 'https://www.example.com/list/', path_regex: '/list/', content: ' 步骤一 ', script: 'piScript({});', enabled: false }, 1000);
  assert.equal(s.name, '示例站点-抓M3U8');
  assert.equal(s.host, 'www.example.com');
  assert.equal(s.pathRegex, '/list/');
  assert.equal(s.content, '步骤一');
  assert.equal(s.code, 'piScript({});');
  assert.equal(s.enabled, false);
  assert.equal(s.createdAt, 1000);
  assert.ok(s.id.startsWith('sk-'));
  const bad = normalizeSkill({ name: '', host: 'not a host!!', pathRegex: '([', content: 'x' });
  assert.equal(bad.name, '未命名技能');
  assert.equal(bad.host, undefined);
  assert.equal(bad.pathRegex, undefined);
  const long = normalizeSkill({ name: 'a'.repeat(100), description: 'b'.repeat(300), content: 'c', code: 'd'.repeat(50000) });
  assert.equal(long.name.length, 60);
  assert.equal(long.description.length, 200);
  assert.equal(long.code!.length, 40000);
});

test('skillMatchesSite：站点技能命中自身/子域名/路径正则；通用技能与停用技能不命中', () => {
  const site: SkillRecord = normalizeSkill({ name: 'A', description: 'd', content: 'c', host: 'www.example.com' });
  const apex: SkillRecord = normalizeSkill({ name: 'A2', description: 'd', content: 'c', host: 'example.com' });
  const pathy: SkillRecord = normalizeSkill({ name: 'B', description: 'd', content: 'c', host: 'www.example.com', pathRegex: '^/list/' });
  const generic: SkillRecord = normalizeSkill({ name: 'C', description: 'd', content: 'c' });
  const off: SkillRecord = normalizeSkill({ name: 'D', description: 'd', content: 'c', host: 'www.example.com', enabled: false });
  assert.equal(skillMatchesSite(site, 'https://www.example.com/list/2.html'), true);
  assert.equal(skillMatchesSite(apex, 'https://www.example.com/'), true); // 子域名命中 apex 站点技能
  assert.equal(skillMatchesSite(site, 'https://example.com/'), false); // 不反向上溯到父域
  assert.equal(skillMatchesSite(site, 'https://other.com/'), false);
  assert.equal(skillMatchesSite(pathy, 'https://www.example.com/list/2.html'), true);
  assert.equal(skillMatchesSite(pathy, 'https://www.example.com/detail/1.html'), false);
  assert.equal(skillMatchesSite(generic, 'https://www.example.com/'), false);
  assert.equal(skillMatchesSite(off, 'https://www.example.com/'), false);
});

test('buildSkillCatalog：只列名字+一句话+范围，当前站点命中加标记；空库返回空串', () => {
  const a = normalizeSkill({ name: '示例站点-抓M3U8', description: '抓全站 M3U8', content: '正文内容', host: 'www.example.com', uses: 2 });
  const b = normalizeSkill({ name: '找 m3u8 方法', description: '通用方法论', content: 'y' });
  assert.equal(buildSkillCatalog([], 'https://www.example.com/'), '');
  const cat = buildSkillCatalog([a, b], 'https://www.example.com/list/2.html');
  const lines = cat.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('示例站点-抓M3U8') && lines[0].includes('【当前站点可用】') && lines[0].includes('站点 www.example.com') && lines[0].includes('用过 2 次'));
  assert.ok(lines[1].includes('找 m3u8 方法') && lines[1].includes('通用') && !lines[1].includes('当前站点可用'));
  assert.ok(!lines[0].includes('正文内容') && !lines[0].includes('piScript')); // 目录不带正文
  const other = buildSkillCatalog([a, b], 'https://other.com/');
  assert.ok(!other.includes('当前站点可用'));
});

test('formatSkillMarkdown：frontmatter + 正文 + 附带脚本代码块', () => {
  const s = normalizeSkill({ name: 'N', description: 'D', host: 'x.test', pathRegex: '^/p', content: '正文步骤', code: 'piScript({a:1});' });
  const md = formatSkillMarkdown(s);
  assert.ok(md.includes('---\nname: N\ndescription: D\nhost: x.test\npath_regex: ^/p\n---'));
  assert.ok(md.includes('正文步骤'));
  assert.ok(md.includes('```js\npiScript({a:1});\n```'));
  const noCode = formatSkillMarkdown(normalizeSkill({ name: 'N2', description: 'D2', content: '只有正文' }));
  assert.ok(!noCode.includes('```js'));
});

test('skillFromDraft：把试跑通过的小工具变成站点技能（脚本原样、正文含规则与试跑记录）', () => {
  const draft: ScriptDraft = {
    id: 'ps-1', status: 'tested', createdAt: 1,
    record: { id: 'ps-1', name: '抓本页所有 M3U8', description: '一键抓全部剧', button: '抓 M3U8', host: 'www.example.com', pathRegex: '', code: 'piScript({run(){return [];}});', enabled: true, createdAt: 1 },
    test: { ok: true, count: 120, counts: { dramas: 12, lines: 15, episodes: 120 }, tookMs: 1200 },
  };
  const s = skillFromDraft(draft, 2000);
  assert.equal(s.name, '抓本页所有 M3U8');
  assert.equal(s.host, 'www.example.com');
  assert.equal(s.code, draft.record.code);
  assert.ok(s.description.includes('一键抓全部剧'));
  assert.ok(s.content.includes('propose_page_script') && s.content.includes('抓 M3U8') && s.content.includes('12 部剧 · 15 条线路 · 120 集'));
  assert.equal(s.enabled, true);
  assert.equal(s.createdAt, 2000);
});

test('parseSkillsImport / mergeSkills：支持数组 / {skills} / 单条，非法输入报错；合并按 id 或同名+同站点覆盖', () => {
  const one = parseSkillsImport(JSON.stringify({ name: 'S1', description: 'd1', content: 'c1', host: 'a.test' }));
  assert.equal(one.length, 1);
  assert.equal(one[0].name, 'S1');
  const many = parseSkillsImport(JSON.stringify({ skills: [{ name: 'S2', description: 'd', content: 'c' }, { foo: 1 }] }));
  assert.equal(many.length, 1);
  assert.equal(many[0].name, 'S2');
  assert.throws(() => parseSkillsImport('not json'));
  assert.throws(() => parseSkillsImport('[]'));
  const old = normalizeSkill({ id: 'sk-old', name: 'S1', description: '旧', content: '旧正文', host: 'a.test', createdAt: 10, uses: 5 });
  const incoming = normalizeSkill({ id: 'sk-new', name: 'S1', description: '新', content: '新正文', host: 'a.test' });
  const extra = normalizeSkill({ name: 'S3', description: 'd3', content: 'c3' });
  const m = mergeSkills([old], [incoming, extra]);
  assert.equal(m.skills.length, 2);
  assert.equal(m.updated, 1);
  assert.equal(m.added, 1);
  assert.equal(m.skills[0].id, 'sk-old');
  assert.equal(m.skills[0].description, '新');
  assert.equal(m.skills[0].createdAt, 10);
  assert.equal(m.skills[0].uses, 5);
});

console.log('\ncrawl tests:');
const crawlDir = path.join(fixtureDir, 'crawl');
const crawlRead = (f: string) => readFileSync(path.join(crawlDir, f), 'utf8');
const crawlPages: Record<string, string> = {
  '/crawl/list.html': crawlRead('list.html'),
  '/crawl/detail-1.html': crawlRead('detail-1.html'),
  '/crawl/detail-2.html': crawlRead('detail-2.html'),
  '/crawl/play-1-1.html': crawlRead('play-1-1.html'),
  '/crawl/play-1-2.html': crawlRead('play-1-2.html'),
  '/crawl/play-2-1.html': crawlRead('play-2-1.html'),
};
const crawlFetch = async (u: string): Promise<string | null> => {
  try { return crawlPages[new URL(u).pathname] ?? null; } catch { return null; }
};
const DEMO = 'https://demo.test';

test('extractLinks：相对路径解析、同 URL 多入口合并取长文字、跳过 javascript:', () => {
  const links = extractLinks(crawlRead('list.html'), DEMO + '/crawl/list.html');
  const d1 = links.filter((l) => l.url === DEMO + '/crawl/detail-1.html');
  assert.equal(d1.length, 1);
  assert.equal(d1[0].text, '示例剧集A');
  assert.ok(links.some((l) => l.url === DEMO + '/crawl/list/2.html'));
  const l2 = extractLinks('<a href="javascript:;">x</a><a href="#top">top</a><a href="/a.html">A</a>', DEMO + '/x.html');
  assert.equal(l2.length, 1);
  assert.equal(l2[0].url, DEMO + '/a.html');
});

test('scanM3u8：兼容 JSON 转义 https:\\/\\/、url_next、相对路径与 &amp;', () => {
  const hits = scanM3u8(crawlRead('play-1-1.html'), DEMO + '/crawl/play-1-1.html');
  assert.deepEqual(hits, ['https://cdn.example.com/a1/index.m3u8', 'https://cdn.example.com/a2/index.m3u8']);
  const rel = scanM3u8('<script>var u="/v/abc/index.m3u8?t=1&amp;sig=2";</script>', 'https://x.test/p.html');
  assert.deepEqual(rel, ['https://x.test/v/abc/index.m3u8?t=1&sig=2']);
  assert.deepEqual(scanM3u8('<p>no media here</p>', DEMO), []);
});

test('scoreLink / isSkippedLink：播放入口 3 > 详情 2 > 其他 1；同页/站外/静态资源跳过', () => {
  assert.equal(scoreLink('https://a.test/play/1001-1-1.html'), 3);
  assert.equal(scoreLink('https://a.test/detail/1001.html'), 2);
  assert.equal(scoreLink('https://a.test/abc/1.html'), 1);
  assert.equal(isSkippedLink('https://a.test/list/2.html', 'https://a.test/list/2.html'), true); // 同页
  assert.equal(isSkippedLink('https://b.test/x.html', 'https://a.test/'), true); // 站外
  assert.equal(isSkippedLink('https://a.test/cover.jpg', 'https://a.test/list.html'), true);
  assert.equal(isSkippedLink('https://a.test/list/2-2.html', 'https://a.test/list/2.html'), true); // 列表/筛选页
  assert.equal(isSkippedLink('https://a.test/detail/1.html', 'https://a.test/list/2.html'), false);
});

test('extractTitle：取 <title> 并解码实体', () => {
  assert.equal(extractTitle('<html><head><title>示例剧集A &amp; 更多</title></head></html>'), '示例剧集A & 更多');
});

async function crawlAsyncTests() {
  const atest = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); passed++; console.log(`  ✓ ${name}`); }
    catch (e: any) { console.error(`  ✗ ${name}\n    ${e?.stack || e}`); process.exitCode = 1; }
  };
  console.log('crawl deep tests:');
  const listHtml = crawlPages['/crawl/list.html'];

  await atest('deepCrawlForMedia：列表页→详情页→播放页，拿到每个入口的 m3u8', async () => {
    const rep = await deepCrawlForMedia(DEMO + '/crawl/list.html', listHtml, crawlFetch, {});
    assert.equal(rep.candidatesAtFirstHop, 2);
    assert.equal(rep.results.length, 2);
    assert.equal(rep.pagesFetched, 4);
    const r1 = rep.results[0];
    assert.equal(r1.via, '示例剧集A');
    assert.ok(r1.title.includes('示例剧集A'));
    assert.deepEqual(r1.m3u8, ['https://cdn.example.com/a1/index.m3u8', 'https://cdn.example.com/a2/index.m3u8']);
    assert.ok(rep.results.some((r) => r.m3u8.includes('https://cdn.example.com/b1/index.m3u8')));
    assert.equal(rep.truncated, false);
  });

  await atest('deepCrawlForMedia(keyword=剧集A)：只追匹配入口', async () => {
    const rep = await deepCrawlForMedia(DEMO + '/crawl/list.html', listHtml, crawlFetch, { keyword: '剧集A' });
    assert.equal(rep.candidatesAtFirstHop, 1);
    assert.equal(rep.results.length, 1);
    assert.equal(rep.results[0].via, '示例剧集A');
    assert.equal(rep.pagesFetched, 2);
  });

  await atest('deepCrawlForMedia(keyword 无匹配)：给出说明、不抓页面', async () => {
    const rep = await deepCrawlForMedia(DEMO + '/crawl/list.html', listHtml, crawlFetch, { keyword: '不存在的片名' });
    assert.equal(rep.results.length, 0);
    assert.equal(rep.candidatesAtFirstHop, 0);
    assert.equal(rep.pagesFetched, 0);
    assert.ok(rep.notes.some((n) => n.includes('不存在的片名')));
  });

  await atest('deepCrawlForMedia(maxResults=1)：只拿第一个结果并标记 truncated', async () => {
    const rep = await deepCrawlForMedia(DEMO + '/crawl/list.html', listHtml, crawlFetch, { maxResults: 1 });
    assert.equal(rep.results.length, 1);
    assert.equal(rep.truncated, true);
    assert.equal(rep.pagesFetched, 2);
  });

  await atest('deepCrawlForMedia(maxDepth=1)：只抓列表页的直接链接、不下钻', async () => {
    const rep = await deepCrawlForMedia(DEMO + '/crawl/list.html', listHtml, crawlFetch, { maxDepth: 1 });
    assert.equal(rep.results.length, 0);
    assert.equal(rep.pagesFetched, 2);
    assert.ok(rep.notes.some((n) => n.includes('没有在页面源码里发现')));
  });

  await atest('deepCrawlForMedia：起始页自带 m3u8 直接命中；startHtml=null 时先抓起始页', async () => {
    const playHtml = crawlPages['/crawl/play-1-1.html'];
    const rep = await deepCrawlForMedia(DEMO + '/crawl/play-1-1.html', playHtml, crawlFetch, {});
    assert.equal(rep.results.length, 1);
    assert.equal(rep.pagesFetched, 0);
    const rep2 = await deepCrawlForMedia(DEMO + '/crawl/list.html', null, crawlFetch, {});
    assert.equal(rep2.results.length, 2);
    assert.equal(rep2.pagesFetched, 5); // 起始页 + 2 详情 + 2 播放
  });

  await modelRetryTests();
  console.log(`\n${passed} 项断言组通过${process.exitCode ? '，存在失败项' : ''}`);
  if (process.exitCode) process.exit(1);
}

async function modelRetryTests() {
  const mtest = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); passed++; console.log(`  ✓ ${name}`); }
    catch (e: any) { console.error(`  ✗ ${name}\n    ${e?.stack || e}`); process.exitCode = 1; }
  };
  console.log('model retry tests:');
  let hits = 0;
  let failFirst = 0;
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      hits++;
      if (failFirst > 0) {
        failFirst--;
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end('{"error":"starting"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '恢复了' } }] }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as any).port;
  const settings: ModelSettings = {
    id: 't', name: 't', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'mock', apiKey: '', temperature: 0.2, supportsVision: false,
  };
  try {
    await mtest('chatCompletion：服务临时 503 会自动重试并成功', async () => {
      hits = 0; failFirst = 1;
      const r = await chatCompletion(settings, [{ role: 'user', content: 'hi' }], [], 5000, [5, 5]);
      assert.equal(r.ok, true);
      assert.equal(r.message?.content, '恢复了');
      assert.equal(r.attempts, 2);
      assert.equal(hits, 2);
    });

    await mtest('chatCompletion：连接失败自动重试完所有次数后返回可读错误', async () => {
      const probe = http.createServer();
      await new Promise<void>((r) => probe.listen(0, '127.0.0.1', () => r()));
      const deadPort = (probe.address() as any).port;
      await new Promise<void>((r) => probe.close(() => r()));
      const r = await chatCompletion(
        { ...settings, baseUrl: `http://127.0.0.1:${deadPort}/v1` },
        [{ role: 'user', content: 'hi' }], [], 3000, [5, 5],
      );
      assert.equal(r.ok, false);
      assert.equal(r.attempts, 3);
      assert.ok(/连接不上模型服务/.test(String(r.error)), String(r.error));
    });

    await mtest('chatCompletion：扩展页经后台 piSwFetch 桥接发请求', async () => {
      let seen: any = null;
      const orig = (globalThis as any).chrome;
      (globalThis as any).chrome = {
        runtime: {
          id: 'test-ext',
          lastError: undefined,
          sendMessage: (msg: any, cb: (resp: any) => void) => {
            seen = msg;
            cb({ ok: true, status: 200, text: JSON.stringify({ choices: [{ message: { role: 'assistant', content: '桥接成功' } }] }) });
          },
        },
      };
      try {
        const r = await chatCompletion(settings, [{ role: 'user', content: 'hi' }], [], 5000, [5]);
        assert.equal(r.ok, true);
        assert.equal(r.message?.content, '桥接成功');
        assert.equal(seen?.cmd, 'piSwFetch');
        assert.equal(seen?.url, settings.baseUrl + '/chat/completions');
        assert.equal(seen?.method, 'POST');
        assert.equal(seen?.timeoutMs, 5000);
      } finally {
        if (orig === undefined) delete (globalThis as any).chrome;
        else (globalThis as any).chrome = orig;
      }
    });
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

crawlAsyncTests();