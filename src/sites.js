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

export async function loadSitesConfig(builtin) {
    try {
        const data = await chrome.storage.local.get(SITES_KEY);
        const cfg = data[SITES_KEY] || {};
        const raw = {
            disabled: Array.isArray(cfg.disabled) ? cfg.disabled : [],
            custom: Array.isArray(cfg.custom) ? cfg.custom : [],
            // 内置规则不能真的从代码里抹掉，删掉只是记在这里，列表与注入都跳过
            removed: Array.isArray(cfg.removed) ? cfg.removed : [],
        };
        if (!builtin) return raw;

        // 传了内置规则就把旧版按站点名存的配置迁移成域名主键，并写回一次
        const migrated = migrateConfig(raw, builtin);
        if (JSON.stringify(migrated) !== JSON.stringify(raw)) {
            try { chrome.storage.local.set({ [SITES_KEY]: migrated }); } catch (e) { /* 忽略 */ }
        }
        return migrated;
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

/* ------------------------------ 域名主键 ------------------------------ */

/** 主键归一化：小写、去 www */
export function normalizeKey(name) {
    return String(name || '').trim().toLowerCase().replace(/^www\./, '');
}

/**
 * 规则的主键：取 url 里能抠出的第一个域名。
 * 一个域名下可以有多条规则（起点新版/旧版结构不同），启停与删除都以域名为单位。
 */
export function ruleKey(rule) {
    const hosts = ruleHosts(rule && rule.url);
    return normalizeKey(hosts[0] || '');
}

/**
 * 按域名分组。
 * custom 里的规则如果与某个内置域名相同，视为对该域名整组规则的覆盖。
 */
export function groupByHost(builtin, cfg) {
    const disabled = new Set(((cfg && cfg.disabled) || []).map(normalizeKey));
    const removed = new Set(((cfg && cfg.removed) || []).map(normalizeKey));
    const groups = new Map();

    const ensure = (host) => {
        if (!groups.has(host)) {
            groups.set(host, {
                host,
                builtin: [],
                custom: [],
                disabled: disabled.has(host),
                removed: removed.has(host),
            });
        }
        return groups.get(host);
    };

    (builtin || []).forEach((rule) => {
        const host = ruleKey(rule);
        if (!host) return;
        ensure(host).builtin.push(rule);
    });

    ((cfg && cfg.custom) || []).forEach((rule) => {
        const host = ruleKey(rule);
        if (!host) return;
        ensure(host).custom.push(rule);
    });

    return [...groups.values()];
}

/** 分组后实际生效的规则列表：被删/被停用跳过，有自定义覆盖则用自定义 */
export function resolveRules(builtin, cfg) {
    const out = [];
    groupByHost(builtin, cfg).forEach((g) => {
        if (g.removed || g.disabled) return;
        (g.custom.length ? g.custom : g.builtin).forEach((r) => out.push(r));
    });
    return out;
}

/**
 * 旧版本以 siteName 作主键，升级后统一成域名。
 * 传入内置规则，把历史配置里的站点名映射到域名。
 */
export function migrateConfig(cfg, builtin) {
    const nameToHost = new Map();
    (builtin || []).forEach((rule) => {
        if (rule && rule.siteName) nameToHost.set(rule.siteName, ruleKey(rule));
    });

    const fix = (list) => {
        const out = new Set();
        (list || []).forEach((item) => {
            const mapped = nameToHost.get(item) || normalizeKey(item);
            // 映射不到域名的旧站点名（规则已被删掉）直接丢弃，避免留下脏数据
            if (mapped && mapped.indexOf('.') > -1) out.add(mapped);
        });
        return [...out];
    };

    return {
        disabled: fix(cfg && cfg.disabled),
        removed: fix(cfg && cfg.removed),
        custom: ((cfg && cfg.custom) || []).slice(),
    };
}
