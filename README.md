# My Novel Reader · 小说阅读模式

把任意小说章节页变成统一排版的阅读界面：去掉广告与页面噪音、整理段落、自动翻页、章末自动接下一章。

Chrome / Edge 扩展（Manifest V3），由同名的油猴脚本重构而来。原始单文件脚本归档在 `legacy/`。

- 版本：7.2.0
- 站点规则：不内置，全部由 `data/` 目录导入（仓库里不带站点数据）
- 依赖：jQuery、Vue 本地打包，不加载任何外部脚本与字体

---

## 安装

不需要装 Node，仓库里已经带了构建产物。

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）
2. 打开右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择本仓库的 `dist/` 目录
4. 首次会提示「读取和更改您在所有网站上的数据」——这是 `host_permissions` 的一次性授权，
   实际只在站点规则命中时注入（见「注入范围」）

版本要求：Chrome / Edge 109 及以上（Win7 上的最后版本正好是 109）。

## 使用

| 场景 | 操作 |
|---|---|
| 进入阅读模式 | 页面右下角「阅读模式」按钮，或点工具栏图标 →「调用阅读器」 |
| 退出 | 页面右下角「退出」，或工具栏同名命令 |
| 侧边栏 | 默认隐藏，点左侧蓝色细条或按 `c`；栏底有「« 隐藏侧边栏」 |
| 设置 | 页面内快捷键 `s` 打开快捷面板，面板里「完整设置」跳扩展设置页 |
| 新站点 | 工具栏图标 →「在当前站点启用」，会记住该站点并自动注入 |
| 导入规则 | 设置页 →「站点规则」→「导入 JSON」，选 `data/` 下的文件 |

阅读模式按站点记忆：某站进过一次，下次打开该站自动进入；点过退出则保持原网页。记忆可在设置页「数据」标签逐条清除。

默认快捷键（可在设置页录制）：`c` 侧边栏、`s` 设置、`q` 安静模式、`a` 朗读。

## 功能

- 正文提取：`contentSelector` 指定，未指定时按内置候选选择器自动识别
- 标题清洗：从 `<title>` 用正则拆书名与章节名，或用选择器直接取
- 内容净化：移除广告 div、替换盗版替换字与拼音字、统一 `<br>` 为段落
- 自动翻页：滚动到底部按 `remain_height` 预读下一页；分页章节自动拼接
- 章末续章：识别「下一章」链接继续加载；识别 VIP 章节则停止
- 阅读样式：17 种皮肤、11 种字体、字号/行高/行宽、自定义 CSS、繁简转换
- 朗读：Web Speech API，可定时/定章停止

## 架构

```
manifest.json          MV3 清单（权限、popup、options、图标）
src/
  main.js              内容脚本入口：加载 reader、接 popup 消息
  reader.js            阅读器主体（4310 行，从油猴脚本 IIFE 体迁移）
  bridge.js            GM_* 适配层：GM 名字不变，实现换成 chrome.*
  shim.js              Underscore 最小实现 + keymaster 兼容按键
  rules.js             内置规则占位（当前为空数组，规则全部来自导入）
  sites.js             站点配置读写、正则→域名、内置+自定义合并
  templates.js         主样式 / 面板 HTML / 面板 CSS 模板
  settings-schema.js   25 个配置项的定义表，设置页据此渲染
  fonts.js             可选阅读字体
  background.js        动态注册内容脚本、跨域抓取、站点启用
  options.js           设置页逻辑
  popup.js             工具栏弹窗逻辑
  pages/               设置页与弹窗的 HTML / CSS
dist/                  构建产物，可直接加载（与源码一起提交）
build/build.mjs        esbuild 构建脚本
data/                  站点规则 JSON（.gitignore，需在设置页导入）
legacy/                旧油猴脚本 6.5.8，仅存档
```

### 运行链路

1. 后台按站点规则算出域名，`chrome.scripting.registerContentScripts` 动态注册 `reader.js`，
   `runAt: document_start`，只在这些域名上注入。
2. 内容脚本启动 → `bridge.ready` 从 `chrome.storage.local` 拉全量配置进内存缓存（读取同步化）。
3. 配置就绪后 `App.init()`：匹配站点规则 → 判断是否自动进入（站点记忆优先）→ 进入则解析正文并渲染，
   否则只挂一个「阅读模式」按钮。
4. 解析：`Parser` 取标题/正文/上下页/目录 → 净化 → 渲染到 `#mynovelreader-content` → 滚动到底自动请求下一页。

### 适配层设计

原脚本 100 多处 `GM_*` 调用一行没改，全部由 `src/bridge.js` 提供同名实现：

| GM API | 扩展实现 |
|---|---|
| `GM_getValue` / `GM_setValue` | `chrome.storage.local`，启动时全量读进内存，读走缓存、写走 120ms 节流 |
| `GM_xmlhttpRequest` | 同源用页面内 `fetch`（带 Cookie），跨域交后台 Service Worker |
| `GM_addStyle` | 插入 `<style>`，`document_start` 阶段 head 未就绪时延到 DOMContentLoaded |
| `GM_registerMenuCommand` | 注册进内存表，popup 通过消息取出来渲染成按钮 |
| `GM_openInTab` / `GM_setClipboard` / `GM_info` | `chrome.tabs.create` / `navigator.clipboard` / `chrome.runtime.getManifest()` |

## 数据与存储

所有数据在 `chrome.storage.local`：

| 键 | 内容 |
|---|---|
| 各配置项（25 个扁平键） | `font_size`、`skin_name`、`hide_menu_list`… 定义见 `src/settings-schema.js` |
| `sites_config` | `{ disabled: [], custom: [], removed: [] }`，以域名为主键的启停、自定义、删除记录 |
| `reading_mode_by_site::<host>` | 该站点上次是否进入阅读模式，`true` / `false`，host 去掉 `www.` |

设置页「数据」标签可整包导出/导入，用于换机迁移。

### 消息通道

| 类型 | 方向 | 用途 |
|---|---|---|
| `mnr:ping` / `mnr:menu-list` / `mnr:menu-run` / `mnr:toggle` | popup → 内容脚本 | 取菜单命令、触发进入/退出 |
| `mnr:fetch` | 内容脚本 → 后台 | 跨域抓取下一页 |
| `mnr:openTab` / `mnr:open-options` | 内容脚本 → 后台 | 新标签页打开链接、打开设置页 |
| `mnr:enable-site` | popup → 后台 | 把当前站点加入启用列表 |
| `mnr:inject-tab` | popup → 后台 | 当前页手动注入一次 |
| `mnr:refresh-sites` | 设置页 → 后台 | 规则变动后重新注册注入范围 |

## 开发

```bash
npm install          # 只装 jquery / vue / esbuild
npm run build        # 产出 dist/
```

改完在 `chrome://extensions` 点扩展的刷新按钮；改内容脚本后必须刷新页面才生效。

常用位置：

- 改阅读器行为 → `src/reader.js`
- 改版式与样式 → `src/templates.js`（`tpl_mainCss`）、`src/pages/options.css`
- 加站点 → `src/rules.js` 或设置页「站点规则」，字段说明见 [docs/site-rules.md](docs/site-rules.md)
- 加配置项 → `src/settings-schema.js` 加一行，再在 `reader.js` 里读同名键

调试：设置页「行为」勾上「调试模式」，控制台会输出自动启动判断、规则匹配等日志。

## 站点数据

站点规则不再内置。所有规则都放在本地 `data/` 目录（`.gitignore`，不进仓库）：

| 文件 | 内容 |
|---|---|
| `data/sites.json` | 常用站点：zhuzhudao.com、zhuzhudao.cc、book.sfacg.com、78xs.com、suduguu.com |
| `data/legacy-builtin.json` | 原内置 169 条规则的备份，需要时导入 |

装好扩展后到 `设置 → 站点规则 → 导入 JSON` 选文件导入。导入后写进扩展存储，
换机器时用「数据」标签的「导出全部配置」整体迁移。

注意 `legacy-builtin.json` 由代码导出，函数型钩子（`isVipChapter`、`startLaunch` 等）
存不进 JSON，依赖它们的少数老站点导入后会退化。

格式与操作细节见 [docs/site-rules.md](docs/site-rules.md)。

## 已知限制

- 少数老站点的规则依赖页面自身函数（如起点旧版、创世的加密正文）。内容脚本运行在隔离世界，
  拿不到页面 window，这些站点会退化成普通解析或失败。其余站点不受影响。
- 内容脚本注入依赖站点规则命中。不在规则里的站点需先「在当前站点启用」。
- 样式以内联 `<style>` 注入，站点若设了严格的 `style-src` CSP 可能掉样式（小说站极少见）。

## 许可

GPL-3.0，继承自原作者 [ywzhaiqi](https://github.com/ywzhaiqi) 的 My Novel Reader。
站点规则与解析逻辑来自原项目及其贡献者。
