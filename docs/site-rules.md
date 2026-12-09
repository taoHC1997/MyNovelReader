# 站点规则说明（JSON 格式）

阅读器靠「站点规则」判断：当前页面是不是小说章节页、正文在哪、下一页在哪。
规则以**域名为主键**，一个域名下可以有多条规则（结构差异大的站点需要）。

内置规则已全部清空，所有站点都要自己导入。数据文件放本地 `data/`（`.gitignore`，不入库）。

设置页路径：`设置 → 站点规则`。列表视图用于启停、删除、双击编辑；JSON 视图用于批量编辑与导入。

---

## 一、主键与存储结构

`chrome.storage.local` 的 `sites_config` 一个键：

```json
{
  "disabled": ["qidian.com"],
  "custom": [ { "siteName": "速读谷", "url": "^https?://(?:www\\.)?suduguu\\.com/\\d+/\\d+\\.html", "contentSelector": ".con" } ],
  "removed": ["78xs.com"]
}
```

| 字段 | 含义 |
|---|---|
| `disabled` | 停用的域名。列表里取消勾选写这里 |
| `custom` | 用户自定义规则（扁平数组，每条仍是规则对象）。与内置域名相同即**整组覆盖**该域名的规则 |
| `removed` | 删除掉的内置域名。内置数据在代码里，删不掉，只能记在这里让列表与注入都跳过 |

主键取规则 `url` 里能抠出的第一个域名，去掉 `www.`。所以 `https://www.example.com/...` 的主键是 `example.com`。

> 旧版本以站点名（`siteName`）作主键。读取配置时会自动迁移成域名并写回，不需要手动处理。

## 二、导入 / 导出

三种方式，结果都是写进 `custom`：

| 方式 | 操作 |
|---|---|
| 文件导入 | 站点规则页 →「导入 JSON」→ 选 `.json` 文件。同域名会覆盖旧的自定义规则，并自动解除该域名的停用/删除标记 |
| 粘贴 | 切到「JSON」视图，把内容贴进文本框 →「保存 JSON」 |
| 手工添加 | 「添加域名」→ 输入域名 → 自动生成一条最宽松的规则并弹出编辑框 |

导出：「导出规则」下载 `mnr-site-rules.json`，内容是**分组结构**（见下），可直接再导入。

### 分组结构（导出 / 导入用）

```json
[
  {
    "host": "suduguu.com",
    "enabled": true,
    "builtin": false,
    "rules": [ { "siteName": "速读谷", "url": "^https?://(?:www\\.)?suduguu\\.com/\\d+/\\d+(?:-\\d+)?\\.html", "contentSelector": ".con" } ]
  }
]
```

- `host`：主键，必须与规则 `url` 里的域名一致
- `enabled`：`false` 等价于停用
- `builtin`：仅导出时用于标记，导入时忽略
- `rules`：该域名下的规则数组，可多条

也兼容**扁平的规则数组**（每条只有 `url` 和选择器），导入时按 `url` 里的域名自动归组。

### 本地 data 目录

`data/` 存放个人维护的站点规则，**已加入 `.gitignore`，不进仓库**，克隆下来的项目里没有这些文件。
在设置页用「导入 JSON」导入即可。目前两个文件：

| 文件 | 内容 |
|---|---|
| `data/sites.json` | 常用站点规则，5 个域名：zhuzhudao.com、zhuzhudao.cc、book.sfacg.com、78xs.com、suduguu.com |
| `data/legacy-builtin.json` | 原内置的 169 条规则备份（167 个域名），需要恢复时导入 |

内置规则已从代码里移除，`src/rules.js` 现在是空数组。这样规则完全由本地数据决定，
也避免仓库里带着一堆长期不维护的站点。

> `legacy-builtin.json` 是从代码导出的，函数型字段（`isVipChapter`、`startLaunch` 等）
> 存不进 JSON，会丢失。依赖这些钩子的老站点导入后可能退化。

### 双击编辑（表单）

双击列表里的站点名，弹出该域名的规则表单：

- 按「基础 / 标题 / 正文 / 翻页 / 启动与清理」分组，空字段显示灰色示例
- 只填需要的字段，留空不会写进规则
- 一个域名有多条规则时，顶部「规则 N」下拉可切换，也能新增或删除单条
- 右上角「JSON」可切到原始结构直接改
- 内置规则被覆盖后，底部出现「还原内置」

## 三、单条规则的完整字段示例

一条规则把所有可写字段都带上，长这样（实际使用时只写需要的）：

```json
{
  "siteName": "示例小说网",
  "url": "^https?://(?:www\\.)?example\\.com/book/\\d+/\\d+\\.html",
  "exclude": "^https?://(?:www\\.)?example\\.com/book/\\d+/?$",
  "exampleUrl": "https://www.example.com/book/123/456.html",

  "titleReg": "^(.*?)\\s+(第[^-]*?章[^-]*)-",
  "titlePos": 0,
  "titleSelector": ["h1.chapter-title", "最新章节|全文阅读"],
  "chapterTitleReplace": "最新章节|全文阅读",
  "bookTitleSelector": [".book-info h1 a", "最新章节"],
  "bookTitleReplace": "全文阅读$",

  "contentSelector": "#content, .chapter-content",
  "contentRemove": ".ad, .recommend",
  "contentReplace": { "本站.*?最快更新": "", "『(.)』": "$1" },
  "contentHandle": true,

  "nextSelector": "a:contains('下一章')",
  "prevSelector": "a:contains('上一章')",
  "indexSelector": "a:contains('目录')",
  "nextUrlCompare": "^https?://(?:www\\.)?example\\.com/book/\\d+/\\d+\\.html",
  "checkSection": false,
  "sectionPattern": "\\/\\d+-\\d+$",
  "nDelay": 0,
  "useiframe": false,

  "timeout": 0,
  "mutationSelector": "#content",
  "mutationChildText": "正在加载",
  "mutationChildCount": 0,
  "cleanSelector": ".toolbar, .comment",
  "style": "#mynovelreader-content p { text-indent: 2em; }"
}
```

## 四、字段说明

### 基础

| 字段 | 类型 | 作用 |
|---|---|---|
| `siteName` | string | 显示名，列表里展示用。已不作主键，重名无妨 |
| `url` | string（正则）**必填** | 匹配章节页地址。同时用于推导主键与注入域名 |
| `exclude` | string（正则） | 命中则不接管，用于排除同站的列表页/作者页 |
| `exampleUrl` | string | 示例地址，只作文档用途（旧字段名 `siteExample` 同义） |

`url` 写正则的**字符串形式**，内部按 `new RegExp(str, 'ig')` 处理，反斜杠要写两遍：

```json
"url": "^https?://www\\.example\\.com/\\d+/\\d+\\.html"
```

### 标题

| 字段 | 类型 | 作用 |
|---|---|---|
| `titleReg` | string（正则，带捕获组） | 从 `<title>` 里拆书名与章节名 |
| `titlePos` | number，默认 0 | 指定哪个捕获组是书名 |
| `titleSelector` | string 或 `[选择器, 替换正则]` | 直接从页面取章节标题，**优先级高于 `titleReg`** |
| `chapterTitleReplace` | string（正则） | 从章节标题里删掉的尾巴，如站点名 |
| `bookTitleSelector` | string 或 `[选择器, 替换正则]` | 取书名（`titleReg` 没拿到书名时才用） |
| `bookTitleReplace` | string（正则） | 从书名里删掉的尾巴 |

`titleReg` 捕获组顺序：`titlePos` 默认 0，即**第 1 组是书名、第 2 组是章节名**；
`titlePos: 1` 则反过来。

```json
{ "titleReg": "^(.*?)\\s+(第[^-]*?章[^-]*)-", "titlePos": 0 }
```

匹配 `书名 第74章 自然-站点名`，得到书名「书名」、章节「第74章 自然」。

### 正文

| 字段 | 类型 | 作用 |
|---|---|---|
| `contentSelector` | string，逗号分隔多个选择器 | 正文容器。不填则用内置候选列表自动识别 |
| `contentRemove` | string | 在正文内额外删掉的选择器，如广告 div |
| `contentReplace` | 见下 | 正文文本清理规则 |
| `contentHandle` | boolean，默认 true | 设 `false` 跳过内置的屏蔽字/拼音字修复 |

`contentReplace` 三种写法，可按顺序混用：

```json
"contentReplace": "本站.*?最快更新"
"contentReplace": ["广告一.*?完", "www\\.example\\.com"]
"contentReplace": { "『(.)』": "$1" }
```

字符串 = 正则，命中直接删除；对象 = 正则 → 替换内容。匹配一律 `i` + `g`。

数组里的字符串支持简写 `\P`，代表小说里常见的特殊符号区间
（`[\u2000-\u2FFF\u3004-\u303F\uFE00-\uFF60\uFFC0-\uFFFF]`），如 `"\\P?[樂乐]\\P文"`。

### 翻页

| 字段 | 类型 | 作用 |
|---|---|---|
| `nextSelector` | string（jQuery 选择器） | 下一页链接。不填用内置候选（`a[rel=next]`、含「下一页/下一章」的 a） |
| `prevSelector` | string | 上一页链接 |
| `indexSelector` | string | 目录链接，用于侧边栏标题跳转 |
| `nextUrlCompare` | string（正则） | 判断「下一页链接类型是否变了」，防止把章末的「下一章」误当同一章的分页 |
| `checkSection` | boolean | 分页章节标记。开启后，分页地址会被当成同一章的续页合并，不新增侧栏条目 |
| `sectionPattern` | string（正则） | 自定义分页地址特征。默认 `\/\d+_\d+\.html$`；像 `/1139/946695-2` 这种要写 `\/\d+-\d+$` |
| `nDelay` | number（ms） | 请求下一页前的延迟 |
| `useiframe` | boolean | 用 iframe 加载下一页，适合有防盗链或正文靠 JS 渲染的站 |

`nextUrlCompare` 不填时用全局默认值。只有分页地址格式特殊（如 `4509600-2.html`）且章末链接同形时才需要单独写。

### 启动时机与清理

| 字段 | 类型 | 作用 |
|---|---|---|
| `timeout` | number（ms） | 延迟启动，等页面自身脚本跑完 |
| `mutationSelector` | string | 等该元素出现再解析 |
| `mutationChildText` | string | 该元素文本包含此串时才认为就绪 |
| `mutationChildCount` | number | 该元素子节点数不超过此值时才认为就绪 |
| `cleanSelector` | string | 渲染后从页面移除的元素 |
| `style` | string（CSS） | 进入阅读模式后额外注入的样式 |

### 仅内置规则可用（函数，JSON 存不下来）

这些字段是函数，写不进 JSON。需要时改 `src/rules.js` 后重新构建：

| 字段 | 签名 | 作用 |
|---|---|---|
| `isVipChapter` | `($doc) => boolean` | 返回 true 视为 VIP 章节，停止续章 |
| `startLaunch` | `() => void` | 解析前执行，如点「展开全文」 |
| `startFilter` | `() => void` | 解析前过滤页面 |
| `fInit` | `() => void` | 解析完成后执行 |
| `contentPatch` | `($doc)` | 直接修补文档再取正文 |
| `contentPatchAsync` | `($doc, done)` | 异步修补，完成后调 `done()` |
| `getContent` | `() => string` | 完全自定义正文获取 |
| `fixImage` | — | 历史字段，当前版本已不生效 |

## 五、注入范围怎么来的

扩展不是全站注入。后台从每条规则的 `url` 抠出域名，拼成 `*://host/*` 注册内容脚本。推导规则：

1. 展开分组交替：`(www|read)\.(qidian)\.com` → 每个子域都算
2. 可选片段 `X?` 产生两种变体：`www.ranwena?\.(cc|net)` → `ranwen` 与 `ranwena`
3. 自动补 `www.`：规则写 `suduguu.com`，同时注册 `www.suduguu.com`
4. 只看 `://` 到第一个 `/` 之间的部分，路径里的 `xxx.html` 不会被误当域名

域名抠不出来的规则不会自动注入，需要用工具栏「在当前站点启用」手动注入一次。

## 六、常见问题

**改了规则没反应**

1. 保存后要**刷新页面**，内容脚本才按新规则跑
2. 站点没被注入时页面根本没有阅读器，看「重新注册注入范围」返回的匹配数
3. 内置规则被覆盖后，列表里会显示「已修改」，弹窗里可「还原内置」

**双击站点名没反应**

只有双击**站点名那一列**才会打开编辑弹窗；双击域名（链接）会打开网站。

**弹窗里怎么填**

弹窗是按字段渲染的表单，空字段显示灰色示例，照着填即可：

- 只填你需要的字段，留空的不写进规则
- `contentReplace`、`style` 是文本域；`contentReplace` 支持字符串/数组/对象三种 JSON 写法
- 一个域名有多条规则时，顶部有「规则 N」下拉可以切换，也能新增/删除单条
- 需要直接改结构时切到右上角「JSON」
- 内置规则被改过时，底部有「还原内置」

**一章被拆成好几页，侧栏出现重复章节**

站点分页地址不是 `/数字_数字.html` 时，默认规则认不出来，会把每页当成独立章节。
开 `checkSection: true`，再用 `sectionPattern` 指定分页特征。例如笔趣阁的 `946695-2`：

```json
{ "checkSection": true, "sectionPattern": "\\/\\d+-\\d+$" }
```

**保存 JSON 报错**

顶层必须是数组；分组结构要有 `host` 与 `rules`，扁平结构每条要有 `url`；`url` 是字符串，不是 `/.../` 形式。

**整站都不想要了**

列表里点「删除」。自定义域名真删；内置域名进 `removed`，可用「恢复已删除」找回。

**调试**

设置页「行为」勾选「调试模式」，控制台会打印：

```
找到规则： {siteName: "...", ...}     // 命中哪条规则
没有找到规则，尝试自动模式。          // 没命中，走自动识别
自动启动判断：example.com 的记忆 = true
```
