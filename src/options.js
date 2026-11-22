/**
 * 设置页
 *
 * 读写的就是内容脚本用的那份 chrome.storage.local（键名见 settings-schema.js），
 * 页面内快捷面板与这里改的是同一份数据，靠 storage.onChanged 自动同步。
 */
import { SECTIONS } from './settings-schema.js';
import { sites } from './rules.js';
import { SITES_KEY, loadSitesConfig, ruleHosts, ensureUniqueName } from './sites.js';

const MEM_PREFIX = 'reading_mode_by_site::';

const state = {
    all: {},
    sitesCfg: { disabled: [], custom: [], removed: [] },
    tab: SECTIONS[0].id,
    siteView: 'list',
    search: '',
};

const TABS = SECTIONS
    .map((s) => ({ id: s.id, title: s.title, desc: s.desc }))
    .concat([
        {
            id: 'sites',
            title: '站点规则',
            desc: '勾选启停、单条删除、批量导出。删除内置规则只会记进本地列表，可随时恢复；JSON 视图里改过的内置规则会存成同名覆盖项。',
        },
        {
            id: 'data',
            title: '数据',
            desc: '配置导入导出，以及按站点记住的阅读模式。',
        },
    ]);

const $ = (sel) => document.querySelector(sel);

/* ------------------------------ 小组件 ------------------------------ */

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

let toastTimer = null;
function toast(msg, isError) {
    const box = $('#toast');
    box.textContent = msg;
    box.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.className = 'toast'; }, 1800);
}

/** 与 shim.js 的按键归一化保持一致的简化版（设置页只用于录制） */
function eventToCombo(e) {
    const codeMap = {
        Enter: 'enter', Escape: 'esc', Space: 'space', Tab: 'tab',
        ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
        Slash: '/', Comma: ',', Period: '.', Semicolon: ';', Quote: "'",
        BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
    };

    let name;
    const code = e.code || '';
    if (/^Key[A-Z]$/.test(code)) name = code.slice(3).toLowerCase();
    else if (/^Digit\d$/.test(code)) name = code.slice(5);
    else if (codeMap[code]) name = codeMap[code];
    else name = String(e.key || '').toLowerCase();

    const parts = [];
    if (e.ctrlKey) parts.push('ctrl');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    if (e.metaKey) parts.push('meta');
    parts.push(name);
    return parts.join('+');
}

/* ------------------------------ 渲染 ------------------------------ */

function renderNav() {
    $('#nav-list').innerHTML = TABS.map((t) => (
        `<button data-tab="${t.id}" class="${t.id === state.tab ? 'active' : ''}">${t.title}</button>`
    )).join('');
}

function render() {
    const tab = TABS.find((t) => t.id === state.tab) || TABS[0];
    $('#page-title').textContent = tab.title;
    $('#page-desc').textContent = tab.desc || '';
    renderNav();

    if (tab.id === 'sites') {
        $('#panel').innerHTML = renderSites();
        return;
    }
    if (tab.id === 'data') {
        $('#panel').innerHTML = renderData();
        return;
    }

    const section = SECTIONS.find((s) => s.id === tab.id);
    $('#panel').innerHTML = `<div class="card">${section.fields.map(renderField).join('')}</div>`;
}

function renderField(f) {
    const raw = state.all[f.key];
    const cur = raw === undefined ? f.def : raw;
    const hint = f.hint ? `<span class="hint">${escapeHtml(f.hint)}</span>` : '';

    if (f.type === 'textarea') {
        return `<div class="row" style="display:block">
            <div class="row-label">${escapeHtml(f.label)}${hint}</div>
            <div class="row-control">
                <textarea data-key="${f.key}" class="${f.tall ? 'tall' : ''}">${escapeHtml(cur)}</textarea>
            </div>
        </div>`;
    }

    let control = '';
    switch (f.type) {
        case 'checkbox':
            control = `<label class="check"><input type="checkbox" data-key="${f.key}"${cur ? ' checked' : ''}></label>`;
            break;
        case 'select': {
            const opts = f.options.map((o) => (typeof o === 'string' ? { label: o, value: o } : o));
            // 存的是旧值或自定义值时不丢，补一条选中项
            if (cur && !opts.some((o) => o.value === cur)) opts.unshift({ label: '当前：' + cur, value: cur });

            const select = `<select data-key="${f.key}" style="min-width:220px">${opts
                .map((o) => `<option value="${escapeHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
                .join('')}</select>`;

            control = f.key === 'font_family'
                ? `${select}<span id="font-preview" style="margin-left:10px;font-size:14px;font-family:${escapeHtml(cur)}">春江潮水连海平</span>`
                : select;
            break;
        }
        case 'number':
            control = `<input type="number" data-key="${f.key}" value="${escapeHtml(cur)}" style="width:120px">`;
            break;
        case 'key':
            control = `<input class="key-input" data-key="${f.key}" value="${escapeHtml(cur)}" readonly title="点击后按下想用的键">`;
            break;
        default:
            control = `<input type="text" data-key="${f.key}" value="${escapeHtml(cur)}"${f.wide ? ' style="min-width:320px"' : ''}>`;
    }

    return `<div class="row">
        <div class="row-label">${escapeHtml(f.label)}${hint}</div>
        <div class="row-control">${control}</div>
    </div>`;
}

/* ------------------------------ 站点规则 ------------------------------ */

function isDisabled(name) {
    return state.sitesCfg.disabled.indexOf(name) > -1;
}

function isRemoved(name) {
    return (state.sitesCfg.removed || []).indexOf(name) > -1;
}

function siteRows() {
    const customNames = new Set(state.sitesCfg.custom.map((r) => r.siteName));
    const rows = [];

    sites.forEach((rule) => {
        if (isRemoved(rule.siteName)) return;
        rows.push({
            name: rule.siteName,
            hosts: ruleHosts(rule.url),
            custom: customNames.has(rule.siteName),
            builtin: true,
        });
    });

    state.sitesCfg.custom.forEach((rule) => {
        if (sites.some((b) => b.siteName === rule.siteName)) return;
        rows.push({ name: rule.siteName, hosts: ruleHosts(rule.url), custom: true, builtin: false });
    });

    return rows;
}

/** 域名渲染成可点击链接，新标签页打开 */
function hostLinks(hosts) {
    if (!hosts.length) return '<span class="hosts">(无域名，仅正则匹配)</span>';
    return `<span class="hosts">${hosts.map((h) => (
        `<a href="https://${escapeHtml(h)}/" target="_blank" rel="noopener noreferrer">${escapeHtml(h)}</a>`
    )).join(' ')}</span>`;
}

function renderSites() {
    const tabBtns = `<div class="seg">
        <button data-view="list" class="${state.siteView === 'list' ? 'active' : ''}">列表</button>
        <button data-view="json" class="${state.siteView === 'json' ? 'active' : ''}">JSON</button>
    </div>`;

    const toolbar = `<div class="toolbar">
        ${tabBtns}
        ${state.siteView === 'list' ? `<input type="text" id="site-search" value="${escapeHtml(state.search)}" placeholder="搜索站点名或域名" style="min-width:240px">` : ''}
        <span class="spacer"></span>
        <button class="btn" id="export-sites">导出规则</button>
        <button class="btn" id="refresh-inject">重新注册注入范围</button>
        <button class="btn primary" id="add-site">添加自定义规则</button>
    </div>`;

    if (state.siteView === 'json') {
        return `${toolbar}
            <div class="card" style="padding:16px 20px">
                <textarea id="sites-json" class="tall" style="min-height:420px" spellcheck="false">${escapeHtml(sitesToJson())}</textarea>
                <div class="toolbar" style="margin-top:12px;margin-bottom:0">
                    <button class="btn primary" id="save-sites-json">保存 JSON</button>
                    <button class="btn" id="reload-sites-json">放弃修改</button>
                    <span class="spacer"></span>
                    <span id="site-status" class="status"></span>
                </div>
            </div>`;
    }

    const q = state.search.trim().toLowerCase();
    const rows = siteRows().filter((r) => {
        if (!q) return true;
        return r.name.toLowerCase().indexOf(q) > -1
            || r.hosts.some((h) => h.toLowerCase().indexOf(q) > -1);
    });

    const list = rows.length
        ? rows.map((r) => {
            const on = !isDisabled(r.name);
            return `<div class="site-item ${on ? '' : 'off'}">
                <label class="check"><input type="checkbox" data-site="${escapeHtml(r.name)}"${on ? ' checked' : ''}></label>
                <div class="name" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
                ${hostLinks(r.hosts)}
                <span class="tag ${r.custom ? 'custom' : ''}">${r.custom ? '自定义' : '内置'}</span>
                <button class="btn tiny danger" data-del="${escapeHtml(r.name)}" title="删除这条规则">删除</button>
            </div>`;
        }).join('')
        : '<div class="empty">没有匹配的站点规则</div>';

    const removedCount = (state.sitesCfg.removed || []).length;

    return `${toolbar}
        <div class="site-list">${list}</div>
        <div class="status">共 ${rows.length} 条${q ? '（已筛选）' : ''}，取消勾选即停用该站点，删除按钮把规则从列表移除。
            ${removedCount ? `<button class="btn tiny" id="restore-removed" style="margin-left:8px">恢复已删除（${removedCount}）</button>` : ''}
        </div>`;
}

function serializeRule(rule) {
    const out = {};
    Object.keys(rule).forEach((k) => {
        const v = rule[k];
        if (typeof v === 'function') return;
        out[k] = v instanceof RegExp ? v.source : v;
    });
    return out;
}

function sitesToJson() {
    const originals = new Map(sites.map((r) => [r.siteName, r]));
    const arr = [];

    sites.forEach((rule) => {
        if (isRemoved(rule.siteName)) return;
        const override = state.sitesCfg.custom.find((r) => r.siteName === rule.siteName);
        arr.push(Object.assign(serializeRule(override || rule), {
            enabled: !isDisabled(rule.siteName),
            builtin: true,
        }));
    });

    state.sitesCfg.custom.forEach((rule) => {
        if (originals.has(rule.siteName)) return;
        arr.push(Object.assign(serializeRule(rule), {
            enabled: !isDisabled(rule.siteName),
            builtin: false,
        }));
    });

    return JSON.stringify(arr, null, 2);
}

async function saveSitesJson() {
    const text = $('#sites-json').value;
    let arr;
    try {
        arr = JSON.parse(text);
        if (!Array.isArray(arr)) throw new Error('顶层必须是数组');
    } catch (e) {
        setSiteStatus('JSON 解析失败：' + e.message, true);
        return;
    }

    // 规则里存在重名站点，不能按名字比对；导出顺序与 sites 一致，按顺序核对
    const disabled = [];
    const custom = [];
    let builtinIndex = 0;

    for (const item of arr) {
        if (!item || !item.siteName) continue;
        const { enabled = true, builtin = false, ...rule } = item;

        if (builtin) {
            const original = sites[builtinIndex] && sites[builtinIndex].siteName === rule.siteName
                ? sites[builtinIndex]
                : sites.find((r) => r.siteName === rule.siteName);
            builtinIndex += 1;

            if (!enabled) {
                disabled.push(rule.siteName);
                continue;
            }
            if (!original) continue;
            if (JSON.stringify(rule) !== JSON.stringify(serializeRule(original))) custom.push(rule);
            continue;
        }

        if (!rule.url) continue;
        if (!enabled) disabled.push(rule.siteName);
        custom.push(rule);
    }

    // 之前删掉的规则如果又出现在 JSON 里，说明要恢复它
    const removed = (state.sitesCfg.removed || []).filter((name) => !arr.some((it) => it && it.siteName === name));

    await saveSitesConfig({ disabled, custom, removed });
    setSiteStatus(`已保存：${disabled.length} 条停用，${custom.length} 条自定义/覆盖，${removed.length} 条已删除`, false);
    toast('站点规则已保存');
    render();
}

function setSiteStatus(msg, isError) {    const box = $('#site-status');
    if (box) {
        box.textContent = msg;
        box.style.color = isError ? '#dc2626' : '';
    }
    if (isError) toast(msg, true);
}

/** 删除单条规则：自定义规则直接移除，内置规则记入 removed（可恢复） */
async function removeSite(name) {
    const isBuiltin = sites.some((r) => r.siteName === name);
    const tip = isBuiltin
        ? `删除内置规则「${name}」？\n它会从列表移除、不再注入，可用「恢复已删除」找回。`
        : `删除自定义规则「${name}」？\n删除后不可恢复。`;
    if (!confirm(tip)) return;

    const custom = state.sitesCfg.custom.filter((r) => r.siteName !== name);
    const disabled = state.sitesCfg.disabled.filter((n) => n !== name);
    const removed = (state.sitesCfg.removed || []).slice();
    if (isBuiltin && removed.indexOf(name) < 0) removed.push(name);

    await saveSitesConfig({ disabled, custom, removed });
    render();
    toast('已删除 ' + name);
}

/** 批量导出当前规则（与 JSON 视图同格式，可直接粘回导入） */
function exportSites() {
    const text = sitesToJson();
    let count = 0;
    try { count = JSON.parse(text).length; } catch (e) { /* 忽略 */ }

    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mnr-site-rules.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已导出 ${count} 条规则`);
}

async function saveSitesConfig(cfg) {
    state.sitesCfg = {
        disabled: cfg.disabled || [],
        custom: cfg.custom || [],
        removed: cfg.removed || [],
    };
    await chrome.storage.local.set({ [SITES_KEY]: state.sitesCfg });
    await refreshInjection();
}

async function refreshInjection() {
    try {
        const resp = await chrome.runtime.sendMessage({ type: 'mnr:refresh-sites' });
        if (resp && resp.ok) {
            setSiteStatus(`注入范围已更新：${resp.count} 个匹配`, false);
        } else if (resp && resp.error) {
            setSiteStatus('注册失败：' + resp.error, true);
        }
    } catch (e) {
        setSiteStatus('后台未响应：' + e.message, true);
    }
}

/* ------------------------------ 数据 ------------------------------ */

function memoryKeys() {
    return Object.keys(state.all).filter((k) => k.indexOf(MEM_PREFIX) === 0).sort();
}

function renderData() {
    const mems = memoryKeys();
    const memList = mems.length
        ? mems.map((k) => {
            const host = k.slice(MEM_PREFIX.length);
            const on = state.all[k] === true || state.all[k] === 'true';
            return `<div class="mem-item">
                <span class="host">${escapeHtml(host)}</span>
                <span class="pill ${on ? '' : 'off'}">${on ? '自动进入阅读模式' : '保持原网页'}</span>
                <button class="btn" data-clear-mem="${escapeHtml(k)}">清除</button>
            </div>`;
        }).join('')
        : '<div class="empty">还没有记录。进入或退出阅读模式后，这里会记住每个网站的选择。</div>';

    return `<div class="card" style="padding:16px 20px">
            <div class="toolbar" style="margin-bottom:0">
                <button class="btn primary" id="export-all">导出全部配置</button>
                <button class="btn" id="import-all">导入配置</button>
                <button class="btn danger" id="clear-all-mem">清除全部站点记忆</button>
                <input type="file" id="import-file" accept="application/json" hidden>
            </div>
            <div class="status">导出内容包含全部设置、站点规则与站点记忆，可用于换机器迁移。</div>
        </div>
        <div class="card" style="padding:14px 20px 6px">
            <div class="row-label" style="font-weight:500">站点记忆（${mems.length}）</div>
            <div style="margin:8px -20px 0">${memList}</div>
        </div>`;
}

async function exportAll() {
    const data = await chrome.storage.local.get(null);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-novel-reader-config.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('已导出');
}

async function importAll(file) {
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('格式不对');
        await chrome.storage.local.set(data);
        state.all = await chrome.storage.local.get(null);
        state.sitesCfg = await loadSitesConfig();
        await refreshInjection();
        render();
        toast('导入完成');
    } catch (e) {
        toast('导入失败：' + e.message, true);
    }
}

/* ------------------------------ 事件 ------------------------------ */

function bindEvents() {
    document.addEventListener('click', async (e) => {
        const navBtn = e.target.closest('[data-tab]');
        if (navBtn) {
            state.tab = navBtn.dataset.tab;
            render();
            return;
        }

        const viewBtn = e.target.closest('[data-view]');
        if (viewBtn) {
            state.siteView = viewBtn.dataset.view;
            render();
            return;
        }

        if (e.target.id === 'refresh-inject') {
            await refreshInjection();
            return;
        }

        if (e.target.id === 'add-site') {
            const name = prompt('站点名称（唯一，用作启停标识）');
            if (!name) return;
            const url = prompt('该站点章节页的 URL 正则，例如 https?://www.example.com/\\d+/\\d+\\.html');
            if (!url) return;
            const custom = state.sitesCfg.custom.slice();
            custom.push({
                siteName: ensureUniqueName({ siteName: name }, (n) => custom.some((r) => r.siteName === n)),
                url,
            });
            await saveSitesConfig({ disabled: state.sitesCfg.disabled, custom, removed: state.sitesCfg.removed });
            state.siteView = 'json';
            render();
            toast('已添加，可在 JSON 视图里补全选择器');
            return;
        }

        if (e.target.id === 'export-sites') {
            exportSites();
            return;
        }

        const delBtn = e.target.closest('[data-del]');
        if (delBtn) {
            await removeSite(delBtn.dataset.del);
            return;
        }

        if (e.target.id === 'restore-removed') {
            await saveSitesConfig({
                disabled: state.sitesCfg.disabled,
                custom: state.sitesCfg.custom,
                removed: [],
            });
            render();
            toast('已恢复删除的内置规则');
            return;
        }

        if (e.target.id === 'save-sites-json') {
            await saveSitesJson();
            return;
        }

        if (e.target.id === 'reload-sites-json') {
            render();
            return;
        }

        if (e.target.id === 'export-all') {
            await exportAll();
            return;
        }

        if (e.target.id === 'import-all') {
            $('#import-file').click();
            return;
        }

        if (e.target.id === 'clear-all-mem') {
            if (!confirm('清除所有网站的阅读模式记忆？')) return;
            const keys = memoryKeys();
            if (keys.length) await chrome.storage.local.remove(keys);
            keys.forEach((k) => { delete state.all[k]; });
            render();
            toast('已清除');
            return;
        }

        const clearMem = e.target.closest('[data-clear-mem]');
        if (clearMem) {
            const key = clearMem.dataset.clearMem;
            await chrome.storage.local.remove(key);
            delete state.all[key];
            render();
            toast('已清除');
        }
    });

    document.addEventListener('change', async (e) => {
        if (e.target.id === 'import-file') {
            const file = e.target.files && e.target.files[0];
            if (file) importAll(file);
            e.target.value = '';
            return;
        }

        const siteBox = e.target.closest('[data-site]');
        if (siteBox) {
            const name = siteBox.dataset.site;
            const disabled = state.sitesCfg.disabled.filter((n) => n !== name);
            if (!siteBox.checked) disabled.push(name);
            await saveSitesConfig({ disabled, custom: state.sitesCfg.custom, removed: state.sitesCfg.removed });
            render();
            return;
        }

        const key = e.target.dataset && e.target.dataset.key;
        if (!key) return;

        let value;
        if (e.target.type === 'checkbox') value = e.target.checked;
        else if (e.target.type === 'number') value = parseInt(e.target.value, 10) || 0;
        else value = e.target.value;

        await chrome.storage.local.set({ [key]: value });
        state.all[key] = value;

        if (key === 'font_family') {
            const preview = document.querySelector('#font-preview');
            if (preview) preview.style.fontFamily = value;
        }

        toast('已保存');
    });

    document.addEventListener('input', (e) => {
        if (e.target.id !== 'site-search') return;
        state.search = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const box = $('#site-search');
        if (box) {
            box.focus();
            box.setSelectionRange(pos, pos);
        }
    });

    document.addEventListener('keydown', async (e) => {
        const input = e.target;
        if (!input.classList || !input.classList.contains('key-input')) return;

        e.preventDefault();
        if (e.key === 'Escape') {
            input.blur();
            return;
        }

        const combo = eventToCombo(e);
        input.value = combo;
        await chrome.storage.local.set({ [input.dataset.key]: combo });
        state.all[input.dataset.key] = combo;
        toast('快捷键已设为 ' + combo);
    });
}

/* ------------------------------ 启动 ------------------------------ */

async function init() {
    state.all = await chrome.storage.local.get(null);
    state.sitesCfg = await loadSitesConfig();
    render();
    bindEvents();
}

init();
