/**
 * 阅读界面可选字体
 *
 * 值仍然是 CSS font-family（阅读样式模板里直接插进去），但用户看到的是字体名，
 * 不需要自己会写 font-family。
 */
export const FONT_OPTIONS = [
    { label: '微软雅黑（默认）', value: '微软雅黑,宋体,黑体,楷体' },
    { label: '微软雅黑 / 无衬线', value: '"Microsoft YaHei", 微软雅黑, sans-serif' },
    { label: '宋体 / 衬线', value: 'SimSun, 宋体, serif' },
    { label: '黑体', value: 'SimHei, 黑体, sans-serif' },
    { label: '楷体', value: 'KaiTi, 楷体, serif' },
    { label: '仿宋', value: 'FangSong, 仿宋, serif' },
    { label: '思源宋体', value: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", serif' },
    { label: '思源黑体', value: '"Noto Sans SC", "Source Han Sans SC", "Heiti SC", sans-serif' },
    { label: '苹方', value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
    { label: '华文楷体', value: 'STKaiti, "Kaiti SC", 楷体, serif' },
    { label: '系统默认', value: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
];

export function fontLabel(value) {
    const hit = FONT_OPTIONS.find((f) => f.value === value);
    return hit ? hit.label : value;
}
