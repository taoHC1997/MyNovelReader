/**
 * 后台 Service Worker
 *
 *  1. 按站点规则动态注册内容脚本 —— 新增站点只改规则，不用重新打包，也不会在
 *     所有网站上白跑一套 jQuery+Vue；
 *  2. 跨域抓取（贴吧、booklink 等）由这里代理，能带 Cookie；
 *  3. popup 的手动注入 / 打开链接请求。
 */
import { sites } from './rules.js';
import {
    SITES_KEY, loadSitesConfig, collectMatches, resolveRules,
    groupByHost, normalizeKey,
} from './sites.js';

const SCRIPT_ID = 'mnr-reader';
const CONTENT_FILE = 'reader.js';

async function buildMatches() {
    const cfg = await loadSitesConfig(sites);
    return collectMatches(resolveRules(sites, cfg));
}

async function refreshContentScripts() {
    let matches = [];
    try {
        matches = await buildMatches();
    } catch (e) {
        console.error('[MNR] 计算注入范围失败', e);
        return { ok: false, error: String(e), count: 0 };
    }

    try {
        const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
        if (existing && existing.length) {
            await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
        }
    } catch (e) {
        // 首次安装时没有已注册项，忽略
    }

    if (!matches.length) return { ok: true, count: 0 };

    try {
        await chrome.scripting.registerContentScripts([{
            id: SCRIPT_ID,
            js: [CONTENT_FILE],
            matches,
            runAt: 'document_start',
            allFrames: false,
        }]);
    } catch (e) {
        console.error('[MNR] 注册内容脚本失败', e, matches.slice(0, 5));
        return { ok: false, error: String(e), count: 0 };
    }

    return { ok: true, count: matches.length };
}

/** 串行化：卸载/注册不能并发跑，否则会撞 "duplicate id" */
let refreshChain = Promise.resolve();
function queueRefresh() {
    refreshChain = refreshChain.then(refreshContentScripts, refreshContentScripts);
    return refreshChain;
}

/**
 * 把当前站点加入启用列表：
 *  - 命中内置规则但被停用 → 重新启用
 *  - 完全未知的站点 → 新增一条自定义规则（正文靠自动识别），下次打开即自动注入
 */
async function enableSite(url) {
    let host = '';
    try {
        host = normalizeKey(new URL(url).hostname);
    } catch (e) {
        return { ok: false, error: '无法解析当前网址' };
    }
    if (!host) return { ok: false, error: '无法解析当前网址' };

    const cfg = await loadSitesConfig(sites);
    const known = groupByHost(sites, cfg).find((g) => g.host === host);

    // 内置或已存在的域名：取消停用与删除标记即可
    if (known) {
        cfg.disabled = cfg.disabled.filter((n) => n !== host);
        cfg.removed = cfg.removed.filter((n) => n !== host);
        await chrome.storage.local.set({ [SITES_KEY]: cfg });
        await queueRefresh();
        return { ok: true, host, siteName: (known.builtin[0] || known.custom[0] || {}).siteName || host, action: 'enabled' };
    }

    // 完全未知的域名：加一条最宽松的规则，正文交给自动识别
    cfg.disabled = cfg.disabled.filter((n) => n !== host);
    cfg.removed = cfg.removed.filter((n) => n !== host);
    cfg.custom = cfg.custom.concat([{
        siteName: host,
        url: '^https?://(?:www\\.)?' + host.replace(/\./g, '\\.') + '/',
    }]);
    await chrome.storage.local.set({ [SITES_KEY]: cfg });
    await queueRefresh();
    return { ok: true, host, siteName: host, action: 'added' };
}

chrome.runtime.onInstalled.addListener(() => { queueRefresh(); });
chrome.runtime.onStartup.addListener(() => { queueRefresh(); });

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SITES_KEY]) queueRefresh();
});

/* ------------------------------ 跨域抓取 ------------------------------ */

async function proxyFetch(url, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout || 15000);
    try {
        const resp = await fetch(url, { credentials: 'include' });
        const text = await resp.text();
        return { text, status: resp.status };
    } catch (e) {
        return { error: String(e) };
    } finally {
        clearTimeout(timer);
    }
}

/* ------------------------------ 消息路由 ------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;

    switch (msg.type) {
        case 'mnr:fetch':
            proxyFetch(msg.url, msg.timeout).then(sendResponse);
            return true;

        case 'mnr:openTab':
            chrome.tabs.create({ url: msg.url });
            sendResponse({ ok: true });
            break;

        case 'mnr:refresh-sites':
            queueRefresh().then(sendResponse);
            return true;

        case 'mnr:enable-site':
            enableSite(msg.url).then(sendResponse);
            return true;

        case 'mnr:open-options':
            // 内容脚本没有 openOptionsPage，只能由后台打开
            chrome.runtime.openOptionsPage();
            sendResponse({ ok: true });
            break;

        case 'mnr:inject-tab':
            chrome.scripting.executeScript({
                target: { tabId: msg.tabId },
                files: [CONTENT_FILE],
            }).then(() => sendResponse({ ok: true }))
                .catch((e) => sendResponse({ ok: false, error: String(e) }));
            return true;

        default:
            break;
    }
});
