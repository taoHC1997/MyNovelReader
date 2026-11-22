/**
 * 单条规则的表单字段定义
 *
 * 设置页双击站点名时按这张表渲染表单。ph 是空值时的灰色示例（placeholder），
 * 加宽显示的字段（wide）独占整行。
 *
 * type:
 *   text     普通输入框
 *   number   数字输入框
 *   checkbox 勾选框
 *   json     文本域，保存时按 JSON 解析；解析不了就当普通字符串
 *   textarea 文本域，原样字符串
 */
export const RULE_FIELDS = [
    {
        group: '基础',
        fields: [
            { key: 'siteName', label: '站点名', type: 'text', ph: '示例小说网', hint: '只用于列表显示，可留空' },
            {
                key: 'url',
                label: 'URL 正则',
                type: 'text',
                wide: true,
                ph: '^https?://(?:www\\.)?example\\.com/book/\\d+/\\d+\\.html',
                hint: '必填。决定接管哪些页面，也决定注入域名',
            },
            {
                key: 'exclude',
                label: '排除正则',
                type: 'text',
                wide: true,
                ph: '^https?://(?:www\\.)?example\\.com/book/\\d+/?$',
                hint: '命中则不接管，用来排除列表页',
            },
            { key: 'exampleUrl', label: '示例地址', type: 'text', wide: true, ph: 'https://www.example.com/book/123/456.html' },
        ],
    },
    {
        group: '标题',
        fields: [
            { key: 'titleReg', label: '标题正则', type: 'text', ph: '^(.*?)\\s+(第[^-]*?章[^-]*)-', hint: '第 1 组书名、第 2 组章节' },
            { key: 'titlePos', label: '书名所在组', type: 'number', ph: '0', hint: '默认 0' },
            { key: 'titleSelector', label: '章节标题选择器', type: 'text', ph: 'h1.chapter-title', hint: '优先于标题正则' },
            { key: 'chapterTitleReplace', label: '标题清理正则', type: 'text', ph: '最新章节|全文阅读' },
            { key: 'bookTitleSelector', label: '书名选择器', type: 'text', ph: '.book-info h1 a' },
            { key: 'bookTitleReplace', label: '书名清理正则', type: 'text', ph: '全文阅读$' },
        ],
    },
    {
        group: '正文',
        fields: [
            { key: 'contentSelector', label: '正文选择器', type: 'text', wide: true, ph: '#content, .chapter-content', hint: '不填则自动识别' },
            { key: 'contentRemove', label: '正文内移除', type: 'text', wide: true, ph: '.ad, .recommend' },
            {
                key: 'contentReplace',
                label: '文本替换规则',
                type: 'json',
                wide: true,
                ph: '{\n  "本站.*?最快更新": "",\n  "『(.)』": "$1"\n}',
                hint: 'JSON：可写字符串、数组或对象',
            },
            { key: 'contentHandle', label: '启用内置替换', type: 'checkbox', ph: '取消勾选可跳过屏蔽字修复' },
        ],
    },
    {
        group: '翻页',
        fields: [
            { key: 'nextSelector', label: '下一页', type: 'text', ph: "a:contains('下一章')" },
            { key: 'prevSelector', label: '上一页', type: 'text', ph: "a:contains('上一章')" },
            { key: 'indexSelector', label: '目录', type: 'text', ph: "a:contains('目录')" },
            {
                key: 'nextUrlCompare',
                label: '分页判定正则',
                type: 'text',
                wide: true,
                ph: '^https?://(?:www\\.)?example\\.com/book/\\d+/\\d+\\.html',
                hint: '分页地址格式特殊时才需要填',
            },
            { key: 'checkSection', label: '分页章节', type: 'checkbox', ph: '地址形如 /数字_数字.html' },
            { key: 'nDelay', label: '翻页延迟 ms', type: 'number', ph: '0' },
            { key: 'useiframe', label: '用 iframe 翻页', type: 'checkbox', ph: '正文靠 JS 渲染或防盗链时用' },
        ],
    },
    {
        group: '启动与清理',
        fields: [
            { key: 'timeout', label: '延迟启动 ms', type: 'number', ph: '0' },
            { key: 'mutationSelector', label: '等待元素', type: 'text', ph: '#content', hint: '等该元素出现再解析' },
            { key: 'mutationChildText', label: '就绪文本', type: 'text', ph: '正在加载' },
            { key: 'mutationChildCount', label: '就绪子节点数', type: 'number', ph: '0' },
            { key: 'cleanSelector', label: '渲染后移除', type: 'text', wide: true, ph: '.toolbar, .comment' },
            {
                key: 'style',
                label: '附加 CSS',
                type: 'textarea',
                wide: true,
                ph: '#mynovelreader-content p { text-indent: 2em; }',
            },
        ],
    },
];

/** 表单里出现的字段名，保存时只保留这些键，避免把 enabled/builtin 之类的标记写进规则 */
export const FIELD_KEYS = RULE_FIELDS.reduce((all, g) => all.concat(g.fields.map((f) => f.key)), []);
