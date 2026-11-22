# 站点规则说明（JSON 格式）

阅读器靠「站点规则」判断：当前页面是不是小说章节页、正文在哪、下一页在哪。
内置 173 条，可整套覆盖，也可以自己加。

设置页路径：`设置 → 站点规则`。列表视图用于启停与删除，JSON 视图用于批量编辑。

---

## 一、规则存在哪

`chrome.storage.local` 的 `sites_config` 一个键，结构：

```json
{
  "disabled": ["顶点小说"],
  "custom": [ { "siteName": "example.com", "url": "^https?://example\\.com/" } ],
  "removed": ["23中文"]
}
```

| 字段 | 含义 |
|---|---|
| `disabled` | 停用的站点名。勾选框取消后写这里 |
| `custom` | 用户自定义规则。与内置规则**同名**时覆盖内置规则 |
| `removed` | 删除掉的内置规则名。内置数据在代码里，删不掉，只能记在这里让列表和注入都跳过 |

三者都按 `siteName` 匹配，所以规则名要唯一。内置数据里有重名（如「全本小说网」两条），
启停和删除会同时作用于同名规则。

## 二、一条规则的字段

### 基础

| 字段 | 类型 | 作用 |
|---|---|---|
| `siteName` | string，必填 | 唯一标识。启停、删除、覆盖都按它匹配 |
| `url` | string（正则）**必填** | 匹配章节页地址。同时用于推导注入域名 |
| `exclude` | string（正则） | 命中则不接管，用于排除同站的列表页/作者页 |
| `exampleUrl` | string | 示例地址，只作文档用途，不参与判断 |

`url` 在 JSON 里写**正则的字符串形式**，内部按 `new RegExp(str, 'ig')` 处理，所以反斜杠要写两遍：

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
| `bookTitleSelector` | string 或 `[选择器, 替换正则]` | 取书名 |
| `bookTitleReplace` | string（正则） | 从书名里删掉的尾巴 |

`titleReg` 的捕获组顺序：`titlePos` 默认 0，即**第 1 组是书名、第 2 组是章节名**；
`titlePos: 1` 则反过来（第 2 组书名、第 1 组章节）。

```json
{ "titleReg": "^(.*?)\\s+(第[^-]*?章[^-]*)-", "titlePos": 0 }
```

对应 `书名 第74章 自然-站点名`，得到书名「书名」、章节「第74章 自然」。

### 正文

| 字段 | 类型 | 作用 |
|---|---|---|
| `contentSelector` | string，逗号分隔多个选择器 | 正文容器。不填则用内置候选列表自动识别 |
| `contentRemove` | string | 在正文内额外删掉的选择器，如广告 div |
| `contentReplace` | 见下 | 正文文本清理规则 |
| `contentHandle` | boolean，默认 true | 设 `false` 跳过内置的屏蔽字/拼音字修复 |

`contentReplace` 支持三种写法：

```json
"contentReplace": "本站.*?最快更新"                          // 字符串 = 正则，命中的直接删除
"contentReplace": ["广告一.*?完", "www\\.example\\.com"]     // 数组，逐条删除
"contentReplace": { "『(.)』": "$1" }                        // 对象 = 正则 → 替换内容
```

数组里也可以混对象，按顺序执行。匹配一律 `i` + `g`。

数组里的字符串还支持一个简写：`\P` 代表「小说里常见的一类特殊符号」区间
（`[\u2000-\u2FFF\u3004-\u303F\uFE00-\uFF60\uFFC0-\uFFFF]`），如 `"\\P?[樂乐]\\P文"`。

### 翻页

| 字段 | 类型 | 作用 |
|---|---|---|
| `nextSelector` | string（jQuery 选择器） | 下一页链接。不填用内置候选（`a[rel=next]`、含「下一页/下一章」的 a） |
| `prevSelector` | string | 上一页链接 |
| `indexSelector` | string | 目录链接，用于侧边栏标题跳转 |
| `nextUrlCompare` | string（正则） | 判断「下一页链接类型是否变了」，防止把章末的「下一章」误当同一章的分页 |
| `checkSection` | boolean | 分页章节标记。`/数字_数字.html` 这类地址会被当成一节处理 |
| `nDelay` | number（ms） | 请求下一页前的延迟 |
| `useiframe` | boolean | 用 iframe 加载下一页。适合有防盗链、正文靠 JS 渲染的站 |

`nextUrlCompare` 的默认值是 `Rule.nextUrlCompare`，多数站点不用写。
只有当分页地址格式特殊（如 `4509600-2.html`）且章末链接同形时，才需要给这条规则单独指定。

### 启动时机与运行时钩子

| 字段 | 类型 | 作用 |
|---|---|---|
| `timeout` | number（ms） | 延迟启动，等页面自身脚本跑完 |
| `mutationSelector` | string | 等该元素出现再解析（配合下面两个字段） |
| `mutationChildText` | string | 该元素文本包含此串时才算就绪 |
| `mutationChildCount` | number | 该元素子节点数不超过此值才算就绪 |
| `cleanSelector` | string | 渲染后从页面移除的元素 |
| `style` | string（CSS） | 进入阅读模式后额外注入的样式 |

### 仅内置规则可用（函数，JSON 存不下来）

这些字段是函数，写不进 JSON。需要这类行为时改 `src/rules.js` 后重新构建：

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

## 三、`url` 与注入范围的关系

扩展不是全站注入。后台会从每条规则的 `url` 里抠出域名，拼成 `*://host/*` 注册内容脚本。
推导时做了这些处理：

1. 展开分组交替：`(www|read)\.(qidian)\.com` → 每个子域都算
2. 可选片段 `X?` 会产生两种变体：`www.ranwena?\.(cc|net)` → `ranwen` 与 `ranwena`
3. 自动补 `www.`：规则写 `suduguu.com`，同时注册 `www.suduguu.com`
4. 只看 `://` 到第一个 `/` 之间的部分，路径里的 `xxx.html` 不会被误当域名

所以：

- 域名能抠出来 → 该站点打开即注入
- 抠不出来（正则太绕）→ 不会自动注入，需用工具栏「在当前站点启用」手动注入一次，或补一条规则

## 四、怎么加一条规则

**方式一：让扩展自己加**

工具栏图标 →「在当前站点启用」。命中内置规则但被停用则恢复启用；完全未知的站点会新增：

```json
{ "siteName": "example.com", "url": "^https?://(?:www\\.)?example\\.com/" }
```

只有 `siteName` 和 `url`，正文靠自动识别。多数小说站到这一步就能用。

**方式二：手写**

设置页 `站点规则 → JSON`，在数组里加一条：

```json
{
  "siteName": "示例小说网",
  "url": "^https?://www\\.example\\.com/book/\\d+/\\d+\\.html",
  "titleReg": "^(.*?)_(.*?)_",
  "contentSelector": "#chapterContent",
  "contentRemove": ".ad, .recommend",
  "nextSelector": "a:contains('下一章')",
  "indexSelector": "a:contains('目录')"
}
```

点「保存 JSON」即写入并刷新注入范围。

**方式三：覆盖内置规则**

JSON 视图里直接改某条内置规则的选择器，保存后会存成**同名自定义规则**（`custom` 里多一条），
内置数据不动。想还原就删掉那条同名自定义规则。

## 五、常见问题

**改了规则没反应**

1. 保存后需要**刷新页面**，内容脚本才按新规则跑
2. 内置规则只改启用状态，字段改动要落成同名自定义规则才生效（点保存 JSON 时自动判断）
3. 站点没被注入时，页面根本没有阅读器，先看「重新注册注入范围」返回的匹配数

**保存 JSON 报错**

顶层必须是数组，每条必须有 `siteName`；`url` 是字符串，不是 `/.../` 形式。

**整站都不想要了**

列表里点「删除」。自定义规则真删；内置规则进 `removed`，可用「恢复已删除」找回。

**导出与导入**

「导出规则」下载 `mnr-site-rules.json`，内容与 JSON 视图一致（含 `enabled` / `builtin` 标记），
改完粘回 JSON 视图保存即可。注意导出只含规则，不含阅读样式等其它配置；
整包迁移请用「数据」标签的「导出全部配置」。

**调试**

设置页「行为」勾选「调试模式」，控制台会打印：

```
找到规则： {siteName: "...", ...}     // 命中哪条规则
没有找到规则，尝试自动模式。          // 没命中，走自动识别
自动启动判断：example.com 的记忆 = true
```
