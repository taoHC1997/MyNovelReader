/**
 * 站点配置的公共部分：存储键、规则归一化、由规则推导注入范围
 *
 * 后台（决定往哪些页面注入）和设置页（增删改规则）都要用，抽出来避免两份实现。
 */

export const SITES_KEY = 'sites_config';

/** 内置规则的启停/删除 + 用户自定义规则 */
export function emptySitesConfig() {
    return { disabled: [], custom: [], removed: [] };
}

export async function loadSitesConfig() {
    try {
        const data = await chrome.storage.local.get(SITES_KEY);
        const cfg = data[SITES_KEY] || {};
        return {
            disabled: Array.isArray(cfg.disabled) ? cfg.disabled : [],
            custom: Array.isArray(cfg.custom) ? cfg.custom : [],
            // 内置规则不能真的从代码里抹掉，删掉只是记在这里，列表与注入都跳过
            removed: Array.isArray(cfg.removed) ? cfg.removed : [],
        };
    } catch (e) {
        return emptySitesConfig();
    }
}

/**
 * 把正则里的分组交替展开成若干条"候选正则"。
 * 例如 (www|read)\.(qidian|qdmm)\.com 会展开成 4 条，这样每个子域都能被提取到。
 * 最多展开 64 条，防止极端写法把内存打满。
 */
function expandGroups(src, budget) {
    const m = /\((?!\?[:=!])([^()]*)\)/.exec(src);
    if (!m) return [src];

    const alts = m[1].split('|');
    const out = [];
    for (const alt of alts) {
        const next = src.slice(0, m.index) + alt + src.slice(m.index + m[0].length);
        out.push(...expandGroups(next, budget));
        if (out.length >= budget) break;
    }
    return out.slice(0, budget);
}

/**
 * 从一条规则的 url 正则里提取域名。
 * 内置规则写的是正则（原脚本 @include 的等价物），Chrome 的 match pattern
 * 只认通配符，所以这里把域名抠出来，再拼成 *://host/* 形式。
 */
export function ruleHosts(url) {
    const src = url instanceof RegExp ? url.source : String(url || '');
    const cleaned = src
        .replace(/\\\./g, '.')
        .replace(/\\\//g, '/')
        .replace(/\\/g, '')
        .replace(/\(\?:/g, '(')
        // 把 X? 改写成 (X|)，这样 ranwena? 能同时得到 ranwen 和 ranwena 两种域名
        .replace(/([a-z0-9.]+)\?/gi, '($1|)');

    const out = new Set();
    const hostRe = /[a-z0-9*][a-z0-9.*-]*\.[a-z]{2,6}/gi;

    expandGroups(cleaned, 64).forEach((variant) => {
        // 只看 :// 到第一个 / 之间的部分，避免把路径里的 x.html 当成域名
        const schemeAt = variant.indexOf('://');
        const from = schemeAt > -1 ? schemeAt + 3 : 0;
        const slashAt = variant.indexOf('/', from);
        const head = slashAt > -1 ? variant.slice(from, slashAt) : variant.slice(from);

        let m;
        hostRe.lastIndex = 0;
        while ((m = hostRe.exec(head))) {
            const host = m[0].toLowerCase().replace(/^\*\.?/, '').replace(/^\.+/, '');
            // 末级必须是 2~6 位字母的顶级域，"www.ranwena" 这类截断产物会被过滤掉
            if (!/\.[a-z]{2,6}$/.test(host)) continue;
            out.add(host);
        }
    });

    return [...out];
}

/** 把规则列表转成去重后的 match patterns */
export function collectMatches(rules) {
    const set = new Set();
    rules.forEach((rule) => {
        ruleHosts(rule && rule.url).forEach((host) => {
            set.add('*://' + host + '/*');
            // 规则里带不带 www 不一定，两个都注册上
            if (host.startsWith('www.')) set.add('*://' + host.slice(4) + '/*');
            else set.add('*://www.' + host + '/*');
        });
    });
    return [...set];
}

/**
 * 合并内置规则与自定义规则：
 *  - 同名自定义规则覆盖内置规则（设置页里改一条内置规则时，存成同名的自定义版本）；
 *  - disabled 里的站点名整体跳过。
 */
export function resolveRules(builtin, cfg) {
    const disabled = new Set((cfg && cfg.disabled) || []);
    const removed = new Set((cfg && cfg.removed) || []);
    const custom = (cfg && cfg.custom) || [];
    const customByName = new Map(custom.map((r) => [r.siteName, r]));

    const merged = [];
    const seen = new Set();

    builtin.forEach((rule) => {
        if (!rule || !rule.siteName) return;
        if (removed.has(rule.siteName)) return;
        const override = customByName.get(rule.siteName);
        const effective = override || rule;
        if (disabled.has(effective.siteName)) return;
        merged.push(effective);
        seen.add(effective.siteName);
    });

    custom.forEach((rule) => {
        if (!rule || !rule.siteName || seen.has(rule.siteName)) return;
        if (disabled.has(rule.siteName)) return;
        merged.push(rule);
    });

    return merged;
}

/** 规则名用于启停开关，重名会串，这里保证唯一 */
export function ensureUniqueName(rule, exists) {
    let name = (rule.siteName || '').trim() || '未命名站点';
    if (!exists(name)) return name;

    let i = 2;
    while (exists(name + ' (' + i + ')')) i += 1;
    return name + ' (' + i + ')';
}
