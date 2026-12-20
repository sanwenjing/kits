// 工具定义（OpenAI function calling schema）。模型只能通过这些工具访问本地索引与运行时。

const fn = (name: string, description: string, properties: Record<string, any> = {}, required: string[] = []) => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
  },
});

const BASE_TOOLS = [
  fn('get_page_summary', '获取当前页面的概览：URL、标题、文件列表（含大小/行数/解析错误）、符号与调用边统计、疑似框架。'),
  fn('search_code', '在当前页面已加载的全部 JS / HTML / CSS 源码中按子串或正则搜索（不区分大小写）。', {
    query: { type: 'string', description: '要搜的文本或正则' },
    regex: { type: 'boolean', description: 'true 时把 query 当正则' },
    file: { type: 'string', description: '只搜某个文件（文件名见页面摘要），不填搜全部' },
    max_results: { type: 'integer', description: '最多返回条数，默认 20，最大 60' },
  }, ['query']),
  fn('get_source', '读取某个文件的源码片段（带行号，单次最多 200 行）。', {
    file: { type: 'string', description: '文件名，如 app.js / inline-1.js / document.html' },
    start_line: { type: 'integer', description: '起始行，1-based' },
    end_line: { type: 'integer', description: '结束行，1-based（含）' },
  }, ['file']),
  fn('get_outline', '列出某个 JS 文件里的函数 / 方法 / 类符号大纲（名称、种类、行号、符号 id）。', {
    file: { type: 'string', description: '文件名' },
  }, ['file']),
  fn('find_symbol', '按名称查找函数 / 方法 / 类符号，返回符号 id、所在文件和行号。查调用关系前先用它确认符号。', {
    name: { type: 'string', description: '符号名（支持子串，如 submit、App.save）' },
  }, ['name']),
  fn('get_callers', '查“谁调用了它”：沿静态调用图向上游找调用方（含事件绑定、回调、setTimeout 等边）。', {
    symbol: { type: 'string', description: '符号 id，或精确符号名（如 submitOrder / App.saveToken；同名有多个时返回候选）' },
    depth: { type: 'integer', description: '向上追溯层数 1–3，默认 1' },
  }, ['symbol']),
  fn('get_callees', '查“它调用了谁”：沿静态调用图向下游找被调函数。', {
    symbol: { type: 'string', description: '符号 id 或精确符号名' },
    depth: { type: 'integer', description: '向下追溯层数 1–3，默认 1' },
  }, ['symbol']),
  fn('find_call_path', '找两个函数之间的一条最短静态调用路径（from → … → to）。', {
    from: { type: 'string', description: '起点符号 id 或唯一名称' },
    to: { type: 'string', description: '终点符号 id 或唯一名称' },
  }, ['from', 'to']),
  fn('find_value_in_source', '在静态索引里反查一个值：完全相等的字面量在哪个变量/属性路径下（owner）、相似常量、以及源码文本命中。适合回答“某个值存在哪个变量里”。', {
    value: { type: 'string', description: '要找的值（字符串或数字字面量）' },
  }, ['value']),
  fn('get_element_info', '查看页面上某个元素的详情：标签、属性、outerHTML（截断）、命中的 CSS 规则、计算样式、内联 on* 事件属性。', {
    selector: { type: 'string', description: 'CSS 选择器，如 #submit-btn / .btn.primary' },
  }, ['selector']),
  fn('get_media_urls', '列出页面里的媒体/网络资源地址：浏览器已加载过的资源请求（performance 时间线，常含 .m3u8 / .mp4 / .ts / .flv 等流地址与 XHR 接口）、<video>/<audio> 的 src/currentSrc、<iframe> 的 src，以及源码里含关键词的 URL 片段。找视频真实播放地址（m3u8）时优先用它。', {
    query: { type: 'string', description: '可选：只保留 URL 包含该子串/正则的条目，如 m3u8、cdn；不填则列出全部媒体类资源' },
    include_all: { type: 'boolean', description: '不填 query 时是否返回全部已加载资源（默认只返回媒体类，最多 80 条）' },
  }),
  fn('find_media_deep', '【跨页面找播放地址 / 摸规律】当前页只是列表/目录页（或详情页）时用它：从当前页出发，顺着页面里的链接自动往下钻（如 列表页 → 封面详情页 → 播放页，默认最多 3 层），抓取每个页面 HTML 并提取其中的 .m3u8 地址，返回每个命中页面的 m3u8。写页面小工具（propose_page_script）前可以用它小规模抽样看下层页面的结构。', {
    keyword: { type: 'string', description: '可选：只追链接文字含该关键词的入口（如片名「目标片名」）；不填则按页面顺序逐个追' },
    max_depth: { type: 'integer', description: '最多下钻几层，1–4，默认 3（列表页→详情页→播放页 是 2 层）' },
    max_pages: { type: 'integer', description: '最多抓取多少页，默认 24，最大 80' },
    max_results: { type: 'integer', description: '最多返回多少个命中页面，默认 8，最大 30' },
  }),
  fn('create_skill', '【Create Skill · 新建/更新技能】把一套以后还能复用的做法沉淀成“技能”（SKILL.md 式的经验文档）：名称 + 一句话说明什么时候用 + 正文（页面规律、步骤、坑）+ 可选的已验证脚本 code。用户说“把这个总结成技能 / 新建一个技能”，或你刚完成一套下次还会用到的页面规律/脚本时调用。保存后，系统提示词只列技能目录（名字 + 一句话），需要时用 read_skill 读全文照着做。同名（或传 id）会更新已有技能。', {
    name: { type: 'string', description: '技能名称，短一点，如“示例站点-抓M3U8”' },
    description: { type: 'string', description: '一句话说明什么时候该用这个技能（触发条件）' },
    content: { type: 'string', description: '技能正文（Markdown）：页面规律、具体步骤、注意事项/坑' },
    host: { type: 'string', description: '可选：适用站点主机名，如 www.example.com；留空 = 通用技能' },
    path_regex: { type: 'string', description: '可选：只在 pathname 匹配该正则的页面生效，如 ^/list/' },
    code: { type: 'string', description: '可选：已验证可用的脚本（如页面小工具的完整 code），下次可在 propose_page_script 里直接复用' },
    id: { type: 'string', description: '可选：要更新已有技能时传它的 skillId' },
  }, ['name', 'description', 'content']),
  fn('read_skill', '【读技能】读取技能库里某个技能的完整内容（正文 content + 附带脚本 code）。系统提示词只列技能目录（名字 + 一句话）；当你判断当前请求命中某个技能、或用户说“用 XX 技能”时，先调用它读取全文，再照着正文里的步骤做。', {
    name: { type: 'string', description: '技能名称（或 id；记不全时可只写一部分关键词）' },
  }, ['name']),
  fn('propose_page_script', '【生成页面小工具脚本】给当前页面写一个“页面小工具”：安装后网页右下角出现一个按钮（文字为 button），用户以后点一下按钮，脚本就在页面里自己运行（并发 fetch 下层页面、解析 HTML），结果在面板里按「片名 → 线路 → 集」缩进树展示（可点单集复制、复制整条线路地址、复制全部缩进文本、导出 CSV）。适合“找出页面 URL 规律、写一段 JS 挂到页面上、一键抓取本页面所有下层的 m3u8”这类需求。本工具只生成脚本、不会自动安装：生成后会自动在当前页面试跑一次并做结构校验，把试跑结果（ok / counts / dramas 预览 / error / logs）返回给你；用户再点卡片上的【安装到页面】才生效。code 必须按「片名 → 线路 → 集」返回，写法见系统提示词里的“页面脚本契约”。', {
    name: { type: 'string', description: '小工具名称，如“抓本页所有 M3U8”' },
    description: { type: 'string', description: '一句话说明它做什么' },
    button: { type: 'string', description: '页面悬浮按钮的文字，短一点（≤8 个字），如“抓 M3U8”' },
    match_host: { type: 'string', description: '生效站点的主机名，如 www.example.com（子域名也会匹配）；留空则用当前页面的主机名' },
    match_path: { type: 'string', description: '可选：只在 pathname 匹配该正则的页面生效，如 ^/list/ ；留空 = 该站点所有页面都生效' },
    code: { type: 'string', description: '脚本 JS 源码：调用 piScript({ title, button, async run(ctx) { ... return [{ title: 片名, lines: [{ name: 线路名, episodes: [{ title: 集名, url: 单条地址 }] }] }] } })，ctx 能力见系统提示词' },
  }, ['name', 'description', 'button', 'code']),
];

const PATCH_TOOLS = [
  fn('propose_dom_edit', '【生成改动草案，不会立即生效】修改页面某个元素的 HTML / 文本 / 属性。生成后需用户在界面点“应用”才执行。', {
    selector: { type: 'string', description: '目标元素的 CSS 选择器（只改第一个匹配元素）' },
    mode: { type: 'string', enum: ['html', 'text', 'attrs'], description: 'html=替换 innerHTML；text=替换文本；attrs=设置/删除属性' },
    value: { type: 'string', description: 'html/text 时为新内容；attrs 时为 JSON 对象字符串，如 {"data-state":"ok","disabled":""}' },
    reason: { type: 'string', description: '为什么改、想验证什么' },
  }, ['selector', 'mode', 'value', 'reason']),
  fn('propose_css_override', '【生成改动草案，不会立即生效】给匹配的元素注入一条 CSS 覆盖规则（追加到页面最后，默认加 !important）。', {
    selector: { type: 'string', description: 'CSS 选择器' },
    declarations: { type: 'string', description: 'CSS 声明，如 "color: red; font-size: 18px;"' },
    important: { type: 'boolean', description: '是否自动给每条声明加 !important，默认 true' },
    reason: { type: 'string', description: '为什么改' },
  }, ['selector', 'declarations', 'reason']),
  fn('propose_js_patch', '【生成改动草案，不会立即生效】在当前页面主世界（MAIN world）立即执行一段 JS，用于临时打补丁/加日志/改函数行为（刷新后还原，无法自动撤销）。', {
    description: { type: 'string', description: '一句话说明这段代码做什么' },
    code: { type: 'string', description: '要执行的 JS 代码' },
    reason: { type: 'string', description: '为什么需要它' },
  }, ['description', 'code', 'reason']),
];

const RUNTIME_TOOLS = [
  fn('get_event_listeners', '【运行时】读取元素上真实绑定的所有事件监听器（含处理函数所在脚本和行号）。对 Vue/React/jQuery 等动态绑定尤其有用。', {
    selector: { type: 'string', description: 'CSS 选择器；也支持 "window"、"document"' },
  }, ['selector']),
  fn('find_value_runtime', '【运行时】在当前页面运行中的对象里找某个值：从 window 限深遍历 + localStorage/sessionStorage，返回变量路径（如 window.__APP__.auth.token）。', {
    value: { type: 'string', description: '要找的值（按字符串比较）' },
  }, ['value']),
  fn('start_profile', '【运行时】录制一段 CPU 采样，返回实际执行过的函数调用树与命中数（真实调用关系）。用户正在操作页面时很适合用来抓“点按钮后跑了什么”。', {
    duration_ms: { type: 'integer', description: '采样时长毫秒，默认 3000，范围 300–15000' },
  }),
  fn('set_breakpoint', '【运行时会暂停页面】在某个文件的指定行下断点并等待命中（默认最多等 10 秒）。命中后可用 get_scope_vars / get_call_stack 读暂停现场，用 resume_page 恢复运行。命中后 30 秒无操作会自动恢复。', {
    file: { type: 'string', description: '文件名（app.js 等）' },
    line: { type: 'integer', description: '文件内行号，1-based（可先用 get_outline 或 get_source 确定）' },
    timeout_ms: { type: 'integer', description: '等待命中的毫秒数，默认 10000，最大 60000' },
  }, ['file', 'line']),
  fn('get_scope_vars', '【运行时】页面处于暂停状态时，读取某个调用帧的作用域链变量真实值（Local、Closure 等）。用来查局部变量/闭包里的值。', {
    frame_index: { type: 'integer', description: '调用帧序号，默认 0（当前帧）' },
  }),
  fn('get_call_stack', '【运行时】页面处于暂停状态时，返回当前完整调用栈（每帧的函数名、位置）。', {}),
  fn('resume_page', '【运行时】让暂停中的页面继续运行。', {}),
];

export function buildToolSchemas(hasRuntime: boolean): any[] {
  return [...BASE_TOOLS, ...(hasRuntime ? RUNTIME_TOOLS : []), ...PATCH_TOOLS];
}

export const TOOL_NAMES = {
  base: BASE_TOOLS.map((t) => t.function.name),
  runtime: RUNTIME_TOOLS.map((t) => t.function.name),
  patch: PATCH_TOOLS.map((t) => t.function.name),
};