# 页面洞察 Page Insight

Chrome / 360 极速浏览器（Chromium 内核）扩展：**对着当前页面说一句想法 → 模型看懂页面（HTML / CSS / JS）→ 找规律、写一段 JS 小工具挂到页面上 → 以后点一个按钮就能把这一页要的内容整理出来**。同一个对话框里也能问“这个函数谁调用了它、某个值存在哪个变量里”，模型还能按你的确认临时改页面代码做调试。**分析（解析、调用图、字面量索引、运行时观测、脚本试跑）全部在本地完成；模型只负责编排工具和写脚本，不直接编造结论。**

- 适用内核：Chrome 114+（主要在 Chrome 158 实测）、360 极速浏览器 X（Chromium 122，须在**极速模式**下使用）
- 技术栈：TypeScript + Preact + esbuild，Manifest V3，无运行时外部依赖

## 目录结构

```
page-insight/
├─ build.mjs               # esbuild 打包脚本（5 个入口 + 静态资源，支持 --watch / --test）
├─ public/                 # manifest.json、sidepanel.html、options.html
├─ src/
│  ├─ analyzer/            # 静态分析器（纯函数，无浏览器依赖）+ Web Worker
│  ├─ engine/              # PageEngine（工具分派/改动管理/采集/索引/模型档案/页面小工具）+ PageIndex + crawl + pageRuntime（注入页面的小工具运行时）
│  ├─ runtime/             # chrome.debugger → CDP 封装（事件监听、找值、CPU 采样、断点/作用域）
│  ├─ agent/               # 工具 schema（25 个）、OpenAI 兼容模型适配（含多模态图片消息）、Agent 循环（最多 24 步；会剔除本地小模型漏在正文里的 <tool_call> 原始标记）
│  ├─ content/             # 隔离世界内容脚本（采集页面、读元素样式、临时改 DOM/CSS、选元素）+ drawer.ts（F12 式页面右侧停靠面板：全高贴边、可拖宽、页面让位）
│  ├─ background/          # Service Worker（点图标优先让当前页停靠面板开合；内容脚本不在时自动补注入 content.js 重试；仍失败才兜底原生侧边栏/独立小窗并记诊断原因；标签页加载完成时自动挂已安装的页面小工具）
│  ├─ ui/                  # 豆包风侧边栏面板（一个对话框，模型选择在输入框右下角、发送键旁；站点命中技能提示；卡片「存为技能」）+ 设置页（模型档案 + 已安装小工具 + 技能库）
│  └─ shared/              # 类型、模型档案存取、图片压缩、页面小工具匹配、技能纯函数（skills.ts）、工具函数
├─ fixtures/demo-site/     # 本地演示页（用于单测与冒烟；crawl/ 是列表→详情→播放 的下钻测试页）
├─ test/
│  ├─ run-tests.ts         # 静态分析器 + 跨页下钻 + 页面小工具匹配 + 技能纯函数 + 模型重试 单元测试（44 组）
│  ├─ smoke-test.mjs       # 真实 Chrome 无头端到端冒烟（88 项，含停靠面板/补注入/技能系统/失败重试）
│  └─ artifacts/           # 冒烟测试截图与导出样例
└─ dist/                   # 构建产物（加载这个目录）
```

## 构建与测试

```powershell
cd page-insight
npm install            # 首次
npm run typecheck      # tsc --noEmit
npm test               # 单测（44 组）
npm run smoke          # 构建 + 真实 Chrome 无头冒烟（88 项；需要本机 Chrome，可用 CHROME_PATH 指定）
```

冒烟测试会：用 CDP `Extensions.loadUnpacked` 加载 `dist` → 打开演示页 → 驱动侧边栏引擎完成静态查询、DOM/CSS/JS 改动草案→应用→撤销、运行时观测（事件监听/找值/CPU 采样/断点暂停/作用域变量/调用栈/恢复）→ 在列表页让 mock 模型提议页面小工具（`propose_page_script`：试跑 → 安装 → 页面右下角按钮 → 点按钮抓出「2 部剧 / 3 条线路 / 5 集」缩进树（点单集复制 / 复制本线路纯地址 / 复制全部缩进文本 / 导出带 BOM 的缩进 CSV）→ 结构校验拦下“片名写成第03集”和旧版扁平结构 → 刷新自动挂载 → 不匹配页面不注入）→ **技能系统**（卡片「存为技能」→ 技能库；`create_skill` 新建/同名更新；`read_skill` 全文/部分匹配/找不到列表；系统提示词只放技能目录并标【当前站点可用】；输入框上方「现成技能」chip 点一下 → mock 模型先 read_skill 再作答）→ 多模型切换、图片输入（看图模型 / 纯文本模型）→ **F12 式停靠面板**（`piToggleDrawer` → 页面右侧全高 fixed 面板 top/right/bottom 0、无圆角、默认宽 420px、`html` margin-right 420px 让页面缩窄 → iframe 加载 `sidepanel.html?tabId=..&embed=1` 并完成索引 → 拖拽分隔条 420→520px 且记住宽度 → 收起恢复全宽 → 再展开沿用 520px → 后台真实 `onActionClick` 通道收起 → 重复补注入 `content.js` 幂等且只有 1 个宿主 → 独立小窗兜底诊断条显示失败原因并可清除）→ 设置页（模型编辑、小工具列表、技能库列表 + 新建并保存技能）→ 截图到 `test/artifacts/`。


## 安装（开发者模式加载）

1. 先 `npm run build`（或直接用已构建好的 `dist/`）。
2. Chrome：地址栏打开 `chrome://extensions` → 打开右上角“开发者模式” → “加载已解压的扩展程序” → 选择 `page-insight/dist`。
3. 360 极速浏览器 X：地址栏切到**极速模式** → 打开 `chrome://extensions` 或扩展管理 → 开启开发者模式 → 加载已解压的扩展 → 选择 `page-insight/dist`。
4. 打开任意网页，点工具栏上的扩展图标即可**在当前页面里**打开面板（“页面洞察 Page Insight”）：
   - **默认：F12 式停靠面板**（Chrome / 360 一致）。点图标 → 页面右侧**贴边全高停靠**一块面板（无圆角、无外边距，像 DevTools 停靠右侧）：同时给 `<html>` 加 `margin-right`（默认 420px；`!important`，不改站点原内联值，关闭时原样还原），页面内容缩窄重排让位，而不是盖在页面上的浮层卡片或独立窗口。面板里用 iframe 嵌 `sidepanel.html?tabId=<当前标签页>&embed=1`（仍是扩展页面，`chrome.debugger` / `chrome.storage` 能力完整；模型请求与模型列表查询统一由后台 Service Worker 代发 `piSwFetch`，避开 360 对 HTTPS 页面内 iframe 访问局域网 HTTP 服务的 mixed-content 拦截），不弹新窗口、不抢焦点。左侧分隔线可左右拖拽调宽（320–760px，自动给页面至少留 160px；双击恢复 420px，宽度记在 `chrome.storage.local.piDrawerWidth`）。左上角伸出的「›」收起；收起后页面恢复全宽，右边缘留一条竖着的「页面洞察」按钮，点它再展开（同一个 iframe，不重复加载，记住的宽度一起恢复）。再点一次工具栏图标也会收起。抽屉关闭状态下打开设置页会新开标签页（`options.html`）。
   - **自动补注入**：点图标时后台先给当前页内容脚本发 `piToggleDrawer`；如果发不通（扩展重载前打开的老标签页、静态注入没跑起来、360 下内容脚本不在等），后台**自动用 `chrome.scripting.executeScript({files:['content.js']})` 补注入一次再重试**（`content.js` 有防重复加载守卫，重复注入不会重复注册监听/多出宿主），成功能正常停靠。
   - **兜底与诊断**：补注入仍失败（如 `chrome://*`、扩展商店、浏览器内置页）→ 支持 `chrome.sidePanel` 的 Chrome 走原生侧边栏；360 极速浏览器 X 的 `chrome.sidePanel` 一律报 `API Unavailable`，退回**独立小窗**模式，同时把失败步骤记到 `chrome.storage.local.piDrawerDiag`、工具栏图标标 `!`，小窗顶部会显示一条黄色诊断条（如“内容脚本无响应（…）→ 补注入失败（…）”）和「知道了」按钮；刷新页面后再点图标重试即可。
   - `manifest.json` 的 `web_accessible_resources` 只放行了 `sidepanel.html` 与它用到的 3 个资源（`assets/sidepanel.js`、`assets/sidepanel.css`、`assets/analyzer.worker.js`），供页面内 iframe 加载。
- 360 小提示：工具栏上没有“页”字图标时（360 在扩展“重新加载”后会自动取消固定），点工具栏右侧的“田”（扩展程序）→ 在“页面洞察 Page Insight”右边点一下图钉即可固定到工具栏；改过 `dist/` 后 360 若仍跑旧后台脚本，关掉 360 后删除 `C:\Program Files\360Chrome\User Data\Default\Service Worker` 目录再打开（或在 `chrome://extensions` 点一次“重新加载”，重载后按上面重新固定图标）。正常点“页”图标即停靠，不必再点“田”里的扩展名。
- 权限说明：`debugger` 是必需权限（用于运行时观测；新版 Chrome 已不接受把 debugger 作为可选权限运行时申请）。开启运行时后页面顶部会出现“正在调试此浏览器”提示条，用期间**不要**对该页打开 DevTools（会抢占调试会话）。

## 配置模型（可配多个，随时切换）

侧边栏顶部“模型”下拉直接切换当前模型，“管理模型”/右上角“设置”打开设置页：

| 项 | 说明 |
|---|---|
| 显示名称 | 下拉里显示的名字，如“本地 Qwen” |
| 接口地址 Base URL | OpenAI 兼容地址。本地 Ollama：`http://localhost:11434/v1`；LM Studio：`http://localhost:1234/v1`；云端填对应 `/v1` 地址 |
| 模型名称 | 点“刷新模型列表”从 `/models` 拉取后点选，或手填（如 `qwen2.5:7b`、`deepseek-chat`） |
| API Key | 本地通常留空；云端填 `sk-...`。明文存 `chrome.storage.local`，仅作为 Bearer 头发给上面配置的地址 |
| temperature | 默认 0.2 |
| 支持图片输入 | 勾选后，对话框里粘贴/拖入的截图会以 `image_url` 多模态内容发给模型（压缩到最长边 1280 的 JPEG）；没勾选则不发图，只在文字里提醒“图片没有发给模型” |

模型需支持 tool calling / function calling（`/chat/completions` 带 `tools`）。模型档案存在 `chrome.storage.local` 的 `models` + `activeModelId`；老版本的单份 `settings` 首次加载会自动迁移成一条“默认模型”。

模型连接偶尔抖动或本地服务刚启动时，`chatCompletion` 会自动短退避重试 3 次（HTTP 408/429/5xx 和 `Failed to fetch` 网络错误）；仍失败时错误气泡会回滚这一轮未完成的 API 历史，并带「重试」按钮，服务恢复后点一下即可重发原消息，不会重复追加用户气泡。

为什么模型请求要经后台 `piSwFetch` 转发：360 极速浏览器 X（Chromium 122）会把「HTTPS 页面里的扩展 iframe」向局域网 HTTP 模型服务发起的 `fetch` 当成 `mixed-content` 拦截（`Failed to fetch`，打开 HTTP 页面或顶层扩展页则正常）。改由扩展后台 Service Worker 发请求可绕开该限制，界面和设置页里的模型调用/模型列表走同一通道。

为什么「导出 CSV」不直接在页面里点下载：页面主世界创建的 blob 下载可能被站点全局 click 拦截，而 360 的 `chrome.downloads.download` 实测会忽略 `filename` 参数（文件被存成 `download.csv`）。现在的链路是：结果面板 `postMessage` → 内容脚本 → 内嵌抽屉的扩展页面（`sidepanel.html?embed=1`）里自己用 blob + `<a download>` 触发下载（保留中文文件名，不走站点页面上下文）；抽屉 iframe 尚未创建或超时时，回退到后台 `piDownloadCsv`（`chrome.downloads.download`），最后再兜底页面内 anchor。

## 一个对话框能做什么

- **说想法，让模型给页面写小工具（主线）**：描述你想在这一页做的事（例如“找出规律写个脚本，页面上加个按钮，点一下就能把这一页要的内容整理出来”）。模型会先用本地工具摸规律（看源码 / 找媒体线索 / 小规模下钻抽样），再调 `propose_page_script` 写一段自包含 JS 并在当前页**立即试跑**（同时校验「片名 → 线路 → 集」结构）；对话下方出现小工具卡片（试跑通过：N 部剧 · M 条线路 · K 集 + 片名/线路预览 + 「安装到页面 / 重新试跑 / 放弃 / 查看代码」）。点「安装到页面」后：当前页右下角立刻出现一个悬浮按钮，以后每次打开匹配的页面会自动挂上，点按钮就在页面里自己跑完，结果按「片名 → 线路 → 集」缩进树展示：点某一集复制单集地址；每条线路有「复制本线路地址」（纯 URL、按集序一行一条，直接喂下载器）；底部「复制全部」（带片名/线路/集名的缩进文本）和「导出 CSV」（Excel 双击可开）。
- **问代码**：模型调用本地工具查证后回答，带 `文件:行号` 引用（可点击跳到源码）；每条回答下可展开“工具调用 N 次”。
- **改页面做调试**：模型只能生成改动草案（DOM / CSS / JS 补丁），必须你点“应用”才生效；可“撤销/放弃”；刷新或切页签后临时改动失效并标记“已撤销/已过期”。
- **看图**：输入框支持 Ctrl+V 粘贴截图、拖拽图片、点「图片 🖼」选文件；待发送的缩略图可删。

## 页面小工具（Page Script）

- **脚本契约**：模型写的 `code` 是一段自包含 JS，调用全局 `piScript({ title, button, async run(ctx){ ... } })`。`ctx` 提供：`isTest`（`true`=当前是试跑，有 120 秒超时，脚本应收敛到前 1–2 部剧/前几集快速验证；`false`=用户点按钮正式全量运行）、`progress(done,total,text)`、`fetchHtml(url)`（带 Cookie，15 秒超时、截 800k 字符、缓存）、`extractLinks(html, baseUrl)`、`extractTitle(html)`、`scanM3u8(html, baseUrl)`（兼容 `\/`、`\u002F`、`&amp;`）、`mapLimit(list, limit, fn)`、`sleep(ms)`、`log(msg)`。按钮和结果面板由运行时提供，脚本不用自己画。
- **返回结构（三层树，一条线路一套完整剧集、一集只有一条地址）**：`[{ title: '片名', lines: [{ name: '线路1', episodes: [{ title: '第01集', url: 'https://.../index.m3u8' }] }] }]`。最外层 `title` 必须是片名（不能写成“第03集”）；`lines` 按页面真实线路分组（没有名字按顺序补“线路1/线路2”）；`episodes` 每项只有单个地址 `url`（不再用 `urls` 数组）。试跑会对结构做校验：片名像集名、缺片名、没有 `lines`、线路没有有效剧集、仍是旧版 `{ title, urls }` 扁平结构 → 直接判试跑失败并把原因回给模型重写。
- **结果面板**：按「片名 → 线路 → 集」缩进树展示（片名可折叠，默认只展开第一部的第一条线路）。点某一集 → 复制该集地址；线路标题右侧「复制本线路地址」→ 该线路全部集的纯 URL（按集序一行一条）；底部「复制全部」→ 带片名/线路/集名的缩进文本；「导出 CSV」→ `M3U8-首片名(-等N部)-YYYYMMDD.csv`，UTF-8 带 BOM、CRLF、两列「目录,地址」，目录列用全角空格缩进表示三层（片名 / 　　线路 / 　　　　第01集），Excel 双击打开不乱码。已安装的旧版小工具仍能跑，但面板会显示黄色提示“旧版脚本，无线路/分集结构，建议重新生成”。
- **生效范围**：`match_host`（主域名 + 子域）+ `match_path`（路径正则）；默认取当前页面域名。按域名记住“装过才出现”：background 在标签页加载完成时按规则自动注入。
- **运行环境**：试跑和正式运行都在页面 MAIN world（`chrome.scripting.executeScript`）；试跑不挂 UI，120 秒超时。
- **管理**：设置页「已安装的页面小工具」可停用/启用、删除、查看代码；面板欢迎页也会列出已装的小工具并可卸载。
- 存储：`chrome.storage.local.pageScripts`。

## 技能（Skill · SKILL.md 式经验文档）

技能不是要被调用的 API，而是**模型可读可写的经验文档**——跟豆包的 skill 一个路子：系统提示词只列目录（名字 + 一句话说明 + 适用范围），模型判断命中或用户说“用 XX 技能”时，自己用 `read_skill` 读全文，然后照着正文做。

- **技能长什么样**：`name`（短名，如“示例站点-页面助手”）、`description`（一句话：什么时候该用）、`host`（可选站点主机名，留空 = 通用技能）、`pathRegex`（可选路径正则）、`content`（Markdown 正文：页面规律、步骤、坑）、`code`（可选：已验证的脚本，如页面小工具的完整 `piScript` 代码）。存储：`chrome.storage.local.skills`（`SkillRecord[]`）。
- **两个工具（不加 load/use 分层）**：
  - `create_skill`（界面显示 Create Skill）：新建/更新技能。同名（或传 `id`）会更新已有技能；保存时校验 name/description/content、host 合法性、pathRegex 合法性与长度。用户说“把这个总结成技能”、或模型完成任务后觉得值得沉淀时调用。
  - `read_skill`：按名字/id/关键词读技能全文（返回正文 + 附带 `code` + 站点范围），并累计 `uses`/`lastUsedAt`；记不全时支持关键词部分匹配，找不到时返回可用技能列表。
- **三种来源**：
  1. 对话里模型调 `create_skill`（或用户说“把这个总结成技能”）；
  2. 页面小工具试跑通过后，卡片上的「存为技能」按钮 → 自动把试跑通过的小工具变成站点技能（脚本原样做 `code`，正文含适用场景/做法/验证记录，`host`/`pathRegex` 沿用），存好后卡片显示「已存为技能」；
  3. 设置页「技能库」手动新建、编辑、启停、删除、导出/导入 JSON（导出的格式 `{version, exportedAt, skills}`；导入支持数组、`{skills}` 或单条，同 id 或同名+同站点覆盖更新，其余追加）。
- **站点命中提示**：当前页面命中启用中的站点技能（host 相同或子域，且 pathRegex 匹配）时，输入框上方出现「现成技能」chip（欢迎页也会列出技能库），点一下等于发一句“用「XX」技能处理当前页面”，模型按目录去 `read_skill` 照做。
- **系统提示词里的技能目录**：只占一行一条（名字 + 一句话 + 站点/通用 + 用过次数，当前站点可用的标 `【当前站点可用】`），不带正文和脚本，省上下文；正文只在 `read_skill` 时取。
- 技能里附带的 `code` 仍要走 `propose_page_script` 的正常试跑、结构校验和用户点【安装到页面】，不会自动执行。

## 模型可用的工具（25 个）

- 静态（13）：`get_page_summary`、`search_code`、`get_source`、`get_outline`、`find_symbol`、`get_callers`、`get_callees`、`find_call_path`、`find_value_in_source`、`get_element_info`、`get_media_urls`（已加载资源请求 / `<video>` 地址 / iframe 地址 / 源码里的 m3u8 等 URL 线索）、`find_media_deep`（跨页面找播放地址：列表→封面详情→播放页下钻抓 `.m3u8`，写小工具前可小规模抽样摸规律）、`propose_page_script`（生成页面小工具并试跑）
- 技能（2）：`create_skill`（新建/更新技能）、`read_skill`（读技能全文）
- 运行时（7，需开启运行时观测）：`get_event_listeners`、`find_value_runtime`、`start_profile`、`set_breakpoint`、`get_scope_vars`、`get_call_stack`、`resume_page`
- 改动草案（3）：`propose_dom_edit`、`propose_css_override`、`propose_js_patch`

## 改动能力与边界（当前版本）

| 类型 | 实现 | 撤销 |
|---|---|---|
| DOM 修改（html / text / attrs） | 内容脚本原地修改并备份原值 | 可撤销（恢复备份） |
| CSS 覆盖 | 注入 `<style id="page-insight-style-<id>">`，默认 `!important` | 可撤销（移除 style 标签） |
| JS 补丁 | `chrome.scripting.executeScript` 在页面 MAIN world 执行代码片段（eval） | 不可自动撤销，刷新页面还原 |
| 页面小工具 | 模型写脚本 → 试跑 → 安装 → 悬浮按钮 + 结果面板，按站点+路径自动挂载 | 设置页删除/停用，或欢迎页卸载 |
| 持久覆盖 / Live Edit / 响应重写 / 断点处改变量 | 未实现（后续里程碑） | — |

## 已知限制

- 静态分析基于 acorn + 自研作用域/调用图：不还原 source map，不格式化压缩代码；`eval`、动态属性访问 `obj[name]()`、框架模板事件等只能标为“未解析”或靠运行时补充。
- 跨域 iframe、Web Worker、Shadow DOM 内部事件不处理；只分析当前标签页。
- 运行时 CPU 采样：新版 Chrome 的 debugger tab 目标不暴露 `Profiler` 域，已自动改用 `Tracing` 的 `v8.cpu_profiler` 事件解析成同样的调用树；老内核走 `Profiler` 域。
- 暂停后 30 秒无操作会自动恢复页面，避免把页面卡死。
- 设置了 `Content-Security-Policy` 禁止 eval 的站点，JS 补丁/页面小工具试跑可能被拦（会返回错误提示）；可改用运行时工具调试。
- 模型若不支持 tool calling 则无法驱动工具，只能纯文本回答。
- `find_media_deep` 与页面小工具的 `ctx.fetchHtml` 抓的是页面 HTML（含内联脚本）：不带 `ctx.fetchHtml` 时不执行 JS、不带登录 Cookie；如果播放地址是 XHR 动态取回、或只存在于登录后的页面，需要到播放页用 `get_media_urls` / 开启运行时观测。跨域链接不会追。
- 只在 Chrome 158 无头与 360 极速浏览器 X（Chromium 122）实测；其他 Chromium 内核浏览器未验证。
- 停靠面板给页面让位用的是 `html { margin-right: Npx !important }`：对写死 `min-width` / 大量 `100vw` 的站点可能仍出现横向滚动条或 fixed 元素被面板盖住右侧（视觉上就是页面被截在分隔线处）；它不能像 DevTools 那样真正修改浏览器视口。
- 停靠面板拖拽用 pointer capture：往左拖宽时鼠标会滑进面板内的 iframe（独立文档），不捕获指针的话 `pointerup` 会丢、松手后鼠标再划页面还会继续改宽度且收起按钮点不到；现已在 `pointerdown` 调用 `setPointerCapture` 并监听 `pointercancel` / `lostpointercapture` / `blur` 兜底。宽度按 `documentElement.clientWidth` 计算，对齐 fixed 定位（360 有 17px 级滚动条时鼠标与分隔线不会错位）。
- 实测范围：Chrome 158 无头冒烟 88 项；**360 极速浏览器 X 22.3 桌面端实测**：点工具栏「页」图标 → 页面右侧全高停靠（默认 420px、页面缩窄让位）→ 拖分隔条到约 520px 并记住（松手后移动鼠标不再漂移）→ 双击分隔条恢复 420px → 点「›」收起出现右侧蓝色竖条、点竖条再展开沿用 520px → 刷新页面后再点图标照常停靠。`test/artifacts/` 里保留了 Chrome 无头冒烟在本地演示页生成的截图。