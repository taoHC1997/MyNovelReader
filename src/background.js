/**
 * 后台 Service Worker
 *
 *  1. 按站点规则动态注册内容脚本 —— 新增站点只改规则，不用重新打包，也不会在
 *     所有网站上白跑一套 jQuery+Vue；
 *  2. 跨域抓取（贴吧、booklink 等）由这里代理，能带 Cookie；
 *  3. popup 的手动注入 / 打开链接请求。
 */
import { sites } from './rules.js';
import { SITES_KEY, loadSitesConfig, collectMatches, resolveRules } from './sites.js';

const SCRIPT_ID = 'mnr-reader';
const CONTENT_FILE = 'reader.js';

async function buildMatches() {
    const cfg = await loadSitesConfig();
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

chrome.runtime.onInstalled.addListener(() => { refreshContentScripts(); });
chrome.runtime.onStartup.addListener(() => { refreshContentScripts(); });

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SITES_KEY]) refreshContentScripts();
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
            refreshContentScripts().then(sendResponse);
            return true;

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
