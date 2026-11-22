/**
 * 设置页
 *
 * 读写的就是内容脚本用的那份 chrome.storage.local（键名见 settings-schema.js），
 * 页面内快捷面板与这里改的是同一份数据，靠 storage.onChanged 自动同步。
 */
import { SECTIONS } from './settings-schema.js';
import { sites } from './rules.js';
import { SITES_KEY, loadSitesConfig, groupByHost, ruleKey, normalizeKey } from './sites.js';
import { RULE_FIELDS } from './rule-fields.js';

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

/* ------------------------------ 站点规则（域名主键） ------------------------------ */

function isDisabled(host) {
    return state.sitesCfg.disabled.indexOf(host) > -1;
}

function allGroups() {
    return groupByHost(sites, state.sitesCfg).sort((a, b) => a.host.localeCompare(b.host));
}

function groupName(g) {
    const rule = g.custom[0] || g.builtin[0] || {};
    return rule.siteName || g.host;
}

function groupRules(g) {
    return g.custom.length ? g.custom : g.builtin;
}

function hostLink(host) {
    return `<a href="https://${escapeHtml(host)}/" target="_blank" rel="noopener noreferrer">${escapeHtml(host)}</a>`;
}

function renderSites() {
    const tabBtns = `<div class="seg">
        <button data-view="list" class="${state.siteView === 'list' ? 'active' : ''}">列表</button>
        <button data-view="json" class="${state.siteView === 'json' ? 'active' : ''}">JSON</button>
    </div>`;

    const toolbar = `<div class="toolbar">
        ${tabBtns}
        ${state.siteView === 'list' ? `<input type="text" id="site-search" value="${escapeHtml(state.search)}" placeholder="搜索域名或站点名" style="min-width:240px">` : ''}
        <span class="spacer"></span>
        <button class="btn" id="import-sites">导入 JSON</button>
        <button class="btn" id="export-sites">导出规则</button>
        <button class="btn" id="refresh-inject">重新注册注入范围</button>
        <button class="btn primary" id="add-site">添加域名</button>
        <input type="file" id="import-sites-file" accept="application/json,.json" hidden>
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
    const rows = allGroups().filter((g) => {
        if (!q) return true;
        return g.host.indexOf(q) > -1 || groupName(g).toLowerCase().indexOf(q) > -1;
    });

    const list = rows.length
        ? rows.map((g) => {
            const on = !g.disabled;
            const count = groupRules(g).length;
            const status = g.custom.length ? (g.builtin.length ? '已修改' : '自定义') : '';
            return `<div class="site-item ${on ? '' : 'off'}">
                <label class="check"><input type="checkbox" data-site="${escapeHtml(g.host)}"${on ? ' checked' : ''}></label>
                <div class="name" data-edit="${escapeHtml(g.host)}" title="双击编辑该域名的规则 JSON">${escapeHtml(groupName(g))}</div>
                <span class="hosts">${hostLink(g.host)}${count > 1 ? `<span class="rule-count">${count} 条</span>` : ''}</span>
                ${status ? `<span class="tag ${g.builtin.length ? '' : 'custom'}">${status}</span>` : '<span class="tag">内置</span>'}
                <button class="btn tiny danger" data-del="${escapeHtml(g.host)}" title="删除这个域名的全部规则">删除</button>
            </div>`;
        }).join('')
        : `<div class="empty">${state.search ? '没有匹配的站点规则' : '还没有任何站点规则。点上方「导入 JSON」，选 data/sites.json 导入即可。'}</div>`;

    const removedCount = (state.sitesCfg.removed || []).length;

    return `${toolbar}
        <div class="site-list">${list}</div>
        <div class="status">共 ${rows.length} 个域名${q ? '（已筛选）' : ''}。双击站点名可编辑该域名的规则 JSON，取消勾选即停用。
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

/** JSON 视图：以域名为单位，一个域名一组 */
function sitesToJson() {
    const arr = allGroups()
        .filter((g) => !g.removed)
        .map((g) => ({
            host: g.host,
            enabled: !g.disabled,
            builtin: g.builtin.length > 0 && g.custom.length === 0,
            rules: groupRules(g).map(serializeRule),
        }));
    return JSON.stringify(arr, null, 2);
}

/**
 * 把导入或粘贴的内容归一化成 [{host, rules}]。
 * 同时接受两种写法：分组结构，以及扁平的规则数组（每条含 url）。
 */
function normalizeGroups(input) {
    if (!Array.isArray(input)) throw new Error('顶层必须是数组');

    // 扁平的规则数组：按 url 里的域名归组
    if (input.length && !input[0].rules && (input[0].url || input[0].siteName)) {
        const map = new Map();
        input.forEach((rule) => {
            if (!rule || !rule.url) return;
            const host = ruleKey(rule);
            if (!host) return;
            if (!map.has(host)) map.set(host, []);
            map.get(host).push(rule);
        });
        return [...map.entries()].map(([host, rules]) => ({ host, rules }));
    }

    return input
        .filter((g) => g && g.host && Array.isArray(g.rules) && g.rules.length)
        .map((g) => ({ host: normalizeKey(g.host), rules: g.rules }));
}

/** 按 host 写入 custom：先清掉该域名的旧自定义规则，再写入新的 */
function withHostRules(host, rules) {
    const custom = state.sitesCfg.custom.filter((r) => ruleKey(r) !== host);
    rules.forEach((r) => custom.push(r));
    return custom;
}

async function saveSitesJson() {
    let raw;
    try {
        raw = JSON.parse($('#sites-json').value);
    } catch (e) {
        setSiteStatus('JSON 解析失败：' + e.message, true);
        return;
    }

    let arr;
    try {
        arr = normalizeGroups(raw);
    } catch (e) {
        setSiteStatus('JSON 结构不对：' + e.message, true);
        return;
    }

    // enabled 标记只存在于分组结构里，按域名取出来
    const enabledByHost = new Map();
    if (Array.isArray(raw)) {
        raw.forEach((item) => {
            if (item && item.host) enabledByHost.set(normalizeKey(item.host), item.enabled !== false);
        });
    }

    const builtinByHost = new Map();
    sites.forEach((r) => {
        const h = ruleKey(r);
        if (!builtinByHost.has(h)) builtinByHost.set(h, []);
        builtinByHost.get(h).push(r);
    });

    const disabled = [];
    const custom = [];
    const seen = new Set();

    arr.forEach((g) => {
        if (!g.rules.length) return;
        seen.add(g.host);

        if (enabledByHost.get(g.host) === false) disabled.push(g.host);

        const builtinRules = builtinByHost.get(g.host) || [];
        const sameAsBuiltin = builtinRules.length === g.rules.length
            && JSON.stringify(builtinRules.map(serializeRule)) === JSON.stringify(g.rules);

        // 内置域名且内容没改就不写 custom，避免产生一堆无意义的覆盖
        if (!sameAsBuiltin) g.rules.forEach((r) => custom.push(r));
    });

    // JSON 里没出现的内置域名保留原来的删除标记；出现了就视为恢复
    const removed = (state.sitesCfg.removed || []).filter((h) => !seen.has(h));

    await saveSitesConfig({ disabled, custom, removed });
    setSiteStatus(`已保存：${seen.size} 个域名，${disabled.length} 个停用，${custom.length} 条自定义/覆盖`, false);
    toast('站点规则已保存');
    render();
}

function setSiteStatus(msg, isError) {
    const box = $('#site-status');
    if (box) {
        box.textContent = msg;
        box.style.color = isError ? '#dc2626' : '';
    }
    if (isError) toast(msg, true);
}

/** 删除一个域名的全部规则：自定义真删，内置记入 removed（可恢复） */
async function removeSite(host) {
    const g = allGroups().find((x) => x.host === host);
    if (!g) return;

    const isBuiltin = g.builtin.length > 0;
    const tip = isBuiltin
        ? `删除内置站点「${groupName(g)}」（${host}）？\n它会从列表移除、不再注入，可用「恢复已删除」找回。`
        : `删除自定义站点「${groupName(g)}」（${host}）？\n删除后不可恢复。`;
    if (!confirm(tip)) return;

    const custom = state.sitesCfg.custom.filter((r) => ruleKey(r) !== host);
    const disabled = state.sitesCfg.disabled.filter((h) => h !== host);
    const removed = (state.sitesCfg.removed || []).slice();
    if (isBuiltin && removed.indexOf(host) < 0) removed.push(host);

    await saveSitesConfig({ disabled, custom, removed });
    render();
    toast('已删除 ' + host);
}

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
    toast(`已导出 ${count} 个域名`);
}

/** 导入 JSON：同域名覆盖，顺带解除停用与删除标记 */
async function importSites(file) {
    let groupsIn;
    try {
        const text = await file.text();
        groupsIn = normalizeGroups(JSON.parse(text));
    } catch (e) {
        toast('导入失败：' + e.message, true);
        return;
    }
    if (!groupsIn.length) {
        toast('文件里没有可用规则', true);
        return;
    }

    const hosts = groupsIn.map((g) => g.host);
    const hostSet = new Set(hosts);

    let custom = state.sitesCfg.custom.filter((r) => !hostSet.has(ruleKey(r)));
    groupsIn.forEach((g) => g.rules.forEach((r) => custom.push(r)));

    await saveSitesConfig({
        disabled: state.sitesCfg.disabled.filter((h) => !hostSet.has(h)),
        removed: (state.sitesCfg.removed || []).filter((h) => !hostSet.has(h)),
        custom,
    });
    render();
    toast(`已导入 ${groupsIn.length} 个域名：${hosts.slice(0, 3).join(', ')}${hosts.length > 3 ? '…' : ''}`);
}

/* ------------------------------ 单条规则编辑弹窗 ------------------------------ */

function closeRuleEditor() {
    const box = $('#rule-editor');
    if (box) box.remove();
    state.editor = null;
}

function openRuleEditor(host) {
    const g = allGroups().find((x) => x.host === host);
    if (!g) return;

    state.editor = {
        host,
        name: groupName(g),
        rules: groupRules(g).map(serializeRule),
        index: 0,
        mode: 'form',
        hasOverride: g.custom.length > 0 && g.builtin.length > 0,
    };
    renderRuleEditor();
}

/* ---------------- 表单渲染 ---------------- */

function fieldHtml(f, value) {
    const kind = f.type;
    const cls = `rf${f.wide ? ' wide' : ''}`;
    const hint = f.hint ? `<span class="rf-hint">${escapeHtml(f.hint)}</span>` : '';

    if (kind === 'checkbox') {
        // contentHandle 默认开启，其余勾选框默认关闭
        const checked = f.key === 'contentHandle' ? value !== false : value === true;
        return `<label class="${cls} check">
            <input type="checkbox" data-field="${f.key}" data-kind="checkbox"${checked ? ' checked' : ''}>
            <span class="rf-label">${escapeHtml(f.label)}${hint}</span>
        </label>`;
    }

    let input;
    if (kind === 'json' || kind === 'textarea') {
        const text = value === undefined || value === null
            ? ''
            : (typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
        input = `<textarea data-field="${f.key}" data-kind="${kind}" rows="3" spellcheck="false"
            placeholder="${escapeHtml(f.ph || '')}">${escapeHtml(text)}</textarea>`;
    } else if (kind === 'number') {
        input = `<input type="number" data-field="${f.key}" data-kind="number"
            value="${value === undefined || value === null ? '' : escapeHtml(value)}"
            placeholder="${escapeHtml(f.ph || '')}">`;
    } else {
        input = `<input type="text" data-field="${f.key}" data-kind="text"
            value="${value === undefined || value === null ? '' : escapeHtml(value)}"
            placeholder="${escapeHtml(f.ph || '')}">`;
    }

    return `<label class="${cls}">
        <span class="rf-label">${escapeHtml(f.label)}${hint}</span>
        ${input}
    </label>`;
}

function ruleFormHtml(rule) {
    return RULE_FIELDS.map((g) => `
        <section class="field-group">
            <h3>${escapeHtml(g.group)}</h3>
            <div class="field-grid">
                ${g.fields.map((f) => fieldHtml(f, rule[f.key])).join('')}
            </div>
        </section>`).join('');
}

function renderRuleEditor() {
    const ed = state.editor;
    if (!ed) return;

    closeRuleEditorOnly();

    const box = document.createElement('div');
    box.id = 'rule-editor';
    const rule = ed.rules[ed.index] || {};
    const multiple = ed.rules.length > 1;

    box.innerHTML = `
        <div class="modal-mask"></div>
        <div class="modal wide">
            <div class="modal-head">
                <div>
                    <div class="modal-title">${escapeHtml(ed.name)}</div>
                    <div class="modal-sub">${escapeHtml(ed.host)} ·
                        ${ed.rules.length} 条规则${multiple ? `，当前编辑第 ${ed.index + 1} 条` : ''}</div>
                </div>
                <div class="modal-tools">
                    ${multiple ? `<select id="rule-index">${ed.rules.map((_, i) => (
                        `<option value="${i}"${i === ed.index ? ' selected' : ''}>规则 ${i + 1}</option>`
                    )).join('')}</select>` : ''}
                    <button class="btn tiny" id="rule-add">新增规则</button>
                    ${multiple ? '<button class="btn tiny danger" id="rule-remove">删除此条</button>' : ''}
                    <button class="btn tiny" data-mode="form"${ed.mode === 'form' ? ' disabled' : ''}>表单</button>
                    <button class="btn tiny" data-mode="json"${ed.mode === 'json' ? ' disabled' : ''}>JSON</button>
                    <button class="btn tiny" data-editor-close="1">关闭</button>
                </div>
            </div>
            <div class="modal-body">
                ${ed.mode === 'form'
                    ? `<form id="rule-form" autocomplete="off">${ruleFormHtml(rule)}</form>`
                    : `<textarea id="rule-json" class="tall" spellcheck="false">${escapeHtml(JSON.stringify(ed.rules, null, 2))}</textarea>`}
            </div>
            <div class="modal-foot">
                <span id="rule-editor-msg" class="status"></span>
                <span class="spacer"></span>
                ${ed.hasOverride ? '<button class="btn" id="rule-editor-reset">还原内置</button>' : ''}
                <button class="btn primary" id="rule-editor-save">保存</button>
            </div>
        </div>`;

    document.body.appendChild(box);

    box.querySelector('.modal-mask').addEventListener('click', closeRuleEditor);
    box.querySelector('[data-editor-close]').addEventListener('click', closeRuleEditor);

    box.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            switchEditorMode(btn.dataset.mode);
        });
    });

    const idxSelect = box.querySelector('#rule-index');
    if (idxSelect) {
        idxSelect.addEventListener('change', () => {
            syncFormToState();
            state.editor.index = parseInt(idxSelect.value, 10) || 0;
            renderRuleEditor();
        });
    }

    box.querySelector('#rule-add').addEventListener('click', () => {
        syncFormToState();
        state.editor.rules.push({});
        state.editor.index = state.editor.rules.length - 1;
        renderRuleEditor();
        toast('已新增一条，填好 URL 正则再保存');
    });

    const removeBtn = box.querySelector('#rule-remove');
    if (removeBtn) {
        removeBtn.addEventListener('click', () => {
            syncFormToState();
            state.editor.rules.splice(state.editor.index, 1);
            state.editor.index = Math.max(0, state.editor.index - 1);
            renderRuleEditor();
        });
    }

    box.querySelector('#rule-editor-save').addEventListener('click', saveRuleEditor);

    const resetBtn = box.querySelector('#rule-editor-reset');
    if (resetBtn) {
        resetBtn.addEventListener('click', async () => {
            await saveSitesConfig({
                disabled: state.sitesCfg.disabled,
                removed: (state.sitesCfg.removed || []).filter((h) => h !== state.editor.host),
                custom: state.sitesCfg.custom.filter((r) => ruleKey(r) !== state.editor.host),
            });
            closeRuleEditor();
            render();
            toast('已还原内置规则');
        });
    }
}

/** 只移除 DOM，不清 state（切换模式/新增时用） */
function closeRuleEditorOnly() {
    const box = $('#rule-editor');
    if (box) box.remove();
}

function switchEditorMode(mode) {
    if (!state.editor || state.editor.mode === mode) return;
    syncFormToState();
    state.editor.mode = mode;
    renderRuleEditor();
}

/* ---------------- 表单与状态互转 ---------------- */

function parseLoose(raw) {
    // 以 { 或 [ 开头才当 JSON，写在里面的格式错误要报出来，不静默转成字符串
    if (!/^\s*[[{]/.test(raw)) return raw;
    try {
        return JSON.parse(raw);
    } catch (e) {
        throw new Error('JSON 格式不对：' + e.message);
    }
}

/** 把当前表单内容写回 state.editor.rules[index] */
function syncFormToState() {
    const ed = state.editor;
    if (!ed || ed.mode !== 'form') return;

    const form = $('#rule-form');
    if (!form) return;

    const rule = {};
    form.querySelectorAll('[data-field]').forEach((el) => {
        const key = el.dataset.field;
        const kind = el.dataset.kind;

        if (kind === 'checkbox') {
            if (key === 'contentHandle') {
                if (!el.checked) rule[key] = false;
            } else if (el.checked) {
                rule[key] = true;
            }
            return;
        }

        const raw = String(el.value || '').trim();
        if (!raw) return;

        if (kind === 'number') {
            const num = Number(raw);
            if (!Number.isNaN(num)) rule[key] = num;
            return;
        }

        if (kind === 'textarea') {
            rule[key] = el.value;
            return;
        }

        // text / json 都走宽松解析：选择器这类纯文本会原样保留
        try {
            rule[key] = parseLoose(raw);
        } catch (e) {
            rule[key] = raw;
        }
    });

    ed.rules[ed.index] = rule;
}

function collectRules() {
    const ed = state.editor;
    if (!ed) return [];

    if (ed.mode === 'json') {
        const text = $('#rule-json') ? $('#rule-json').value : '[]';
        const arr = JSON.parse(text);
        if (!Array.isArray(arr)) throw new Error('需要一个规则数组');
        return arr;
    }

    syncFormToState();
    return ed.rules.slice();
}

async function saveRuleEditor() {
    const msg = $('#rule-editor-msg');
    const ed = state.editor;

    let rules;
    try {
        rules = collectRules();
    } catch (e) {
        msg.textContent = e.message;
        msg.style.color = '#dc2626';
        return;
    }

    const valid = rules.filter((r) => r && String(r.url || '').trim());
    if (!valid.length) {
        msg.textContent = '至少要有一条带 URL 正则的规则';
        msg.style.color = '#dc2626';
        return;
    }

    const hosts = new Set([ed.host]);
    valid.forEach((r) => {
        const h = ruleKey(r);
        if (h) hosts.add(h);
    });

    // 改过 URL 导致域名变化时，旧域名的自定义规则一并清掉
    const custom = state.sitesCfg.custom.filter((r) => !hosts.has(ruleKey(r)));
    valid.forEach((r) => custom.push(r));

    await saveSitesConfig({
        disabled: state.sitesCfg.disabled.filter((h) => !hosts.has(h)),
        removed: (state.sitesCfg.removed || []).filter((h) => !hosts.has(h)),
        custom,
    });

    closeRuleEditor();
    render();
    toast(`已保存 ${ed.host}`);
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
        state.sitesCfg = await loadSitesConfig(sites);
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
            const host = normalizeKey(prompt('域名（主键，例如 example.com）') || '');
            if (!host || host.indexOf('.') < 0) {
                if (host) toast('域名格式不对', true);
                return;
            }
            if (allGroups().some((g) => g.host === host)) {
                toast('这个域名已经在列表里了，双击它即可编辑', true);
                return;
            }

            await saveSitesConfig({
                disabled: state.sitesCfg.disabled.filter((h) => h !== host),
                removed: (state.sitesCfg.removed || []).filter((h) => h !== host),
                custom: withHostRules(host, [{
                    siteName: host,
                    url: '^https?://(?:www\\.)?' + host.replace(/\./g, '\\.') + '/',
                }]),
            });
            render();
            openRuleEditor(host);
            toast('已添加，可在弹窗里补全选择器');
            return;
        }

        if (e.target.id === 'export-sites') {
            exportSites();
            return;
        }

        if (e.target.id === 'import-sites') {
            $('#import-sites-file').click();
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

    // 双击站点名打开该域名的规则 JSON
    document.addEventListener('dblclick', (e) => {
        const cell = e.target.closest('[data-edit]');
        if (cell) openRuleEditor(cell.dataset.edit);
    });

    document.addEventListener('change', async (e) => {
        if (e.target.id === 'import-sites-file') {
            const file = e.target.files && e.target.files[0];
            if (file) await importSites(file);
            e.target.value = '';
            return;
        }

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
    state.sitesCfg = await loadSitesConfig(sites);
    render();
    bindEvents();
}

init();
