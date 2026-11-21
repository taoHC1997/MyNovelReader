/**
 * GM_* 适配层
 *
 * 设计要点：
 *  1. 函数名与油猴 API 完全一致，reader.js 里 100 多处调用一行不用改；
 *  2. 存储用 chrome.storage.local，但对外是同步接口 —— 启动时一次性把整份存储
 *     读进内存缓存，读走缓存，写走节流落盘（翻页时不要每帧都写 storage）；
 *  3. 同源请求用页面内 fetch（自带 Cookie），跨域交给后台 Service Worker；
 *  4. 菜单命令没有油猴那样的入口，改为注册到内存表，由 popup 取出来渲染。
 */

const IS_CHROME = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);

/** 非扩展环境（如 jsdom 测试）用 localStorage 兜底，保证逻辑可测 */
const LS_KEY = 'mnr_storage_v7';

const cache = Object.create(null);
const dirty = new Set();
let flushTimer = null;

function loadCache() {
    if (IS_CHROME) {
        return new Promise((resolve) => {
            try {
                chrome.storage.local.get(null, (all) => {
                    Object.assign(cache, all || {});
                    resolve(cache);
                });
            } catch (e) {
                resolve(cache);
            }
        });
    }

    try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) Object.assign(cache, JSON.parse(raw));
    } catch (e) { /* 隐私模式等场景读不到，按空配置处理 */ }
    return Promise.resolve(cache);
}

function flush() {
    flushTimer = null;
    if (!dirty.size) return;

    const payload = {};
    dirty.forEach((k) => { payload[k] = cache[k]; });
    dirty.clear();

    if (IS_CHROME) {
        try { chrome.storage.local.set(payload); } catch (e) { /* 忽略配额错误 */ }
        return;
    }

    try { localStorage.setItem(LS_KEY, JSON.stringify(cache)); } catch (e) { /* 忽略 */ }
}

function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(flush, 120);
}

/** 关键写入（站点记忆）后立刻落盘，避免紧接着的页面跳转把定时器掐掉 */
export function flushNow() {
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
    flush();
}

/** 配置就绪信号：reader 必须等它 resolve 后再启动，否则读到的全是默认值 */
export const ready = loadCache();

if (IS_CHROME && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        Object.keys(changes).forEach((k) => {
            // 本地还有待写入的值时，不要被旧值覆盖
            if (dirty.has(k)) return;
            cache[k] = changes[k].newValue;
        });
    });
}

/* ------------------------------ 存储 ------------------------------ */

export function GM_getValue(key, defaultValue) {
    const val = cache[key];
    return val === undefined ? defaultValue : val;
}

export function GM_setValue(key, value) {
    cache[key] = value;
    dirty.add(key);
    scheduleFlush();
}

export function GM_deleteValue(key) {
    delete cache[key];
    dirty.add(key);
    scheduleFlush();
}

/* ------------------------------ 样式 ------------------------------ */

export function GM_addStyle(css) {
    const style = document.createElement('style');
    style.textContent = css;

    // document_start 阶段 <head> 可能还没建好
    const host = document.head || document.documentElement;
    if (host) {
        host.appendChild(style);
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            (document.head || document.documentElement).appendChild(style);
        }, { once: true });
    }
    return style;
}

/* ------------------------------ 请求 ------------------------------ */

function xhrViaFetch(url, opts, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    fetch(url, {
        method: opts.method || 'GET',
        headers: opts.headers,
        credentials: 'include',
        signal: controller.signal,
    }).then((resp) => resp.text().then((text) => {
        clearTimeout(timer);
        if (opts.onload) opts.onload({ responseText: text, status: resp.status, finalUrl: resp.url || url });
    })).catch(() => {
        clearTimeout(timer);
        if (opts.ontimeout) opts.ontimeout({});
        else if (opts.onerror) opts.onerror({});
    });
}

export function GM_xmlhttpRequest(opts) {
    const url = opts.url;
    const timeout = opts.timeout || 15000;

    let sameOrigin = true;
    try {
        sameOrigin = new URL(url, location.href).origin === location.origin;
    } catch (e) { /* 非法 URL 交给 fetch 报错 */ }

    if (!IS_CHROME || sameOrigin) {
        xhrViaFetch(url, opts, timeout);
        return;
    }

    // 跨域：后台 Service Worker 有 host_permissions，能带 Cookie 读回来
    chrome.runtime.sendMessage({ type: 'mnr:fetch', url, timeout }, (resp) => {
        if (chrome.runtime.lastError || !resp || resp.error) {
            if (opts.ontimeout) opts.ontimeout({});
            else if (opts.onerror) opts.onerror({});
            return;
        }
        if (opts.onload) opts.onload({ responseText: resp.text, status: resp.status, finalUrl: url });
    });
}

/* ------------------------------ 其它 ------------------------------ */

export function GM_openInTab(url) {
    if (IS_CHROME) {
        chrome.runtime.sendMessage({ type: 'mnr:openTab', url });
        return;
    }
    window.open(url, '_blank');
}

export function GM_setClipboard(text) {
    const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) { /* 忽略 */ }
        ta.remove();
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(fallback);
    } else {
        fallback();
    }
}

export function GM_getResourceURL(name) {
    if (IS_CHROME) {
        try { return chrome.runtime.getURL(name); } catch (e) { /* 忽略 */ }
    }
    return '';
}

/** 页面内面板上的"完整设置"按钮走这里：内容脚本调不到 openOptionsPage，交给后台 */
export function openOptionsPage() {
    if (IS_CHROME) {
        chrome.runtime.sendMessage({ type: 'mnr:open-options' });
        return;
    }
    window.open('options.html', '_blank');
}

const manifest = IS_CHROME ? chrome.runtime.getManifest() : { name: 'My Novel Reader', version: '7.0.0' };

/**
 * GM_info.script.includes 在原脚本里用于"下一页是否还在本站"的兜底判断。
 * 扩展里没有 @include 列表，用当前 host 生成等价通配串。
 */
function currentIncludes() {
    try {
        return ['*://' + location.host + '/*'];
    } catch (e) {
        return [];
    }
}

export const GM_info = {
    script: {
        name: manifest.name || 'My Novel Reader',
        version: manifest.version || '7.0.0',
        includes: currentIncludes(),
    },
};

/* --------------------------- 菜单命令（popup 用） --------------------------- */

const menuCommands = [];

export function GM_registerMenuCommand(name, fn) {
    const entry = { name, run: fn };
    menuCommands.push(entry);

    // reader 里会改 handle.textContent 来切换"调用阅读器/退出阅读模式"文案
    const handle = {
        get textContent() { return entry.name; },
        set textContent(v) { entry.name = v; },
    };
    return handle;
}

export function getMenuCommands() {
    return menuCommands.map((c) => c.name);
}

export function runMenuCommand(name) {
    const entry = menuCommands.find((c) => c.name === name);
    if (!entry) return false;
    entry.run();
    return true;
}
