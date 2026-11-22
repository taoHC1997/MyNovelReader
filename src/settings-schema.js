/**
 * 设置项定义：设置页按这张表渲染，也是各配置键的文档
 *
 * 键名与 reader.js 里的 GM_getValue 完全一致。刻意保持扁平结构：
 * reader 里有 30 多个同步 getter 分散在各处，改成嵌套对象得在每个 getter
 * 里加一层解析，收益只是"看起来整齐"，风险却是全局的。
 */

import { FONT_OPTIONS } from './fonts.js';

export const SKIN_NAMES = [
    '缺省皮肤', '暗色皮肤', '白底黑字', '夜间模式', '夜间模式1', '夜间模式2',
    '夜间模式（多看）', '橙色背景', '绿色背景', '绿色背景2', '蓝色背景',
    '棕黄背景', '经典皮肤', '起点牛皮纸（深色）', '起点牛皮纸（浅色）',
    '起点黑色', '绿色亮字',
];

export const SECTIONS = [
    {
        id: 'reading',
        title: '阅读样式',
        desc: '控制阅读模式下的字体、排版与配色，保存后刷新页面生效。',
        fields: [
            { key: 'skin_name', label: '皮肤', type: 'select', def: '缺省皮肤', options: SKIN_NAMES },
            {
                key: 'font_family',
                label: '阅读字体',
                type: 'select',
                def: FONT_OPTIONS[0].value,
                options: FONT_OPTIONS,
                hint: '只影响阅读界面的正文，不改动原网页字体',
            },
            { key: 'font_size', label: '字号', type: 'text', def: '18px', hint: '如 18px、1.2em' },
            { key: 'text_line_height', label: '行高', type: 'text', def: '2em', hint: '如 2em、1.8' },
            { key: 'content_width', label: '行宽', type: 'text', def: '800px', hint: '正文最大宽度' },
            { key: 'extra_css', label: '自定义样式', type: 'textarea', def: '', hint: '追加到阅读样式的最后，可覆盖任意规则' },
            { key: 'cn2tw', label: '网页转繁体', type: 'checkbox', def: false },
            { key: 'split_content', label: '强制分段', type: 'checkbox', def: true, hint: '把一大坨未分段的内容按句号拆开' },
            { key: 'scrollAnimate', label: '章节直达滚动效果', type: 'checkbox', def: false },
        ],
    },
    {
        id: 'behavior',
        title: '行为',
        desc: '自动启动、翻页触发与界面元素的显隐。',
        fields: [
            { key: 'disable_auto_launch', label: '强制手动启用', type: 'checkbox', def: false, hint: '勾选后不再自动进入阅读模式，只保留手动入口' },
            { key: 'booklink_enable', label: 'booklink 自动启用', type: 'checkbox', def: true, hint: '从 booklink.me 点进来的网站强制启用（不受上一项影响）' },
            { key: 'picNightModeCheck', label: '夜间模式图片章节检测', type: 'checkbox', def: true, hint: '图片章节遇到夜间皮肤时自动切回缺省皮肤' },
            { key: 'menu_list_hidden', label: '默认隐藏左侧章节列表', type: 'checkbox', def: true },
            { key: 'hide_footer_nav', label: '隐藏底部导航栏', type: 'checkbox', def: true },
            { key: 'hide_preferences_button', label: '隐藏页面上的设置按钮', type: 'checkbox', def: false },
            { key: 'copyCurTitle', label: '打开目录时复制当前标题', type: 'checkbox', def: true },
            { key: 'remain_height', label: '距离底部多少像素加载下一页', type: 'number', def: 400, hint: '数值越大越早预读' },
            { key: 'add_nextpage_to_history', label: '下一页写入历史记录', type: 'checkbox', def: true },
            { key: 'dblclick_pause', label: '双击暂停翻页', type: 'checkbox', def: true },
            { key: 'debug', label: '调试模式', type: 'checkbox', def: false, hint: '在控制台输出自动启动判断等日志' },
        ],
    },
    {
        id: 'keys',
        title: '快捷键',
        desc: '点击输入框后直接按下想用的键，支持 ctrl+ / shift+ 组合。',
        fields: [
            { key: 'hide_menulist_key', label: '显示/隐藏侧边栏', type: 'key', def: 'c' },
            { key: 'open_preferences_key', label: '打开设置面板', type: 'key', def: 's' },
            { key: 'quietModeKey', label: '安静模式', type: 'key', def: 'q' },
            { key: 'openSpeechKey', label: '朗读', type: 'key', def: 'a' },
        ],
    },
    {
        id: 'text',
        title: '文本修正',
        desc: '修正防盗版替换字、乱码等，一行一条，空格两侧为原文本与替换文本。',
        fields: [
            {
                key: 'custom_replace_rules',
                label: '自定义替换规则',
                type: 'textarea',
                def: "b[āà]ng=棒\n『(.)』=$1",
                hint: '每行格式：正则=替换内容。保存后刷新页面生效',
                tall: true,
            },
        ],
    },
];
