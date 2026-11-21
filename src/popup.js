/**
 * 工具栏弹窗
 *
 * 油猴的"脚本菜单"在扩展里没有对等物，这里向当前标签页的内容脚本要一份菜单命令
 * （就是原来 GM_registerMenuCommand 注册的那几条），渲染成按钮。
 */
const $ = (sel) => document.querySelector(sel);

function activeTab() {
    return new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs && tabs[0]));
    });
}

function sendToTab(tabId, msg) {
    return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, msg, (resp) => {
            if (chrome.runtime.lastError) resolve(null);
            else resolve(resp);
        });
    });
}

function sendToBackground(msg) {
    return new Promise((resolve) => {
        chrome.runtime.sendMessage(msg, (resp) => {
            if (chrome.runtime.lastError) resolve(null);
            else resolve(resp);
        });
    });
}

function renderCommands(commands, enabled) {
    $('#body').innerHTML = commands.map((name, i) => (
        `<button class="cmd${i === commands.length - 1 ? ' primary' : ''}" data-cmd="${name}">${name}</button>`
    )).join('');

    $('#status').textContent = enabled ? '当前页面已进入阅读模式' : '当前页面未进入阅读模式';

    $('#body').querySelectorAll('[data-cmd]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const tab = await activeTab();
            await sendToTab(tab.id, { type: 'mnr:menu-run', name: btn.dataset.cmd });
            window.close();
        });
    });
}

function renderNotInjected() {
    $('#status').textContent = '这个站点还没启用阅读器';
    $('#body').innerHTML = `
        <div class="empty">该站点不在规则列表里，或规则被停用了。<br>
        启用后会记住这个站点，以后打开自动注入。</div>
        <button class="cmd primary" id="enable-site">在当前站点启用</button>`;

    $('#enable-site').addEventListener('click', async () => {
        const tab = await activeTab();
        if (!tab || !tab.id || !tab.url) {
            $('#status').textContent = '拿不到当前标签页';
            return;
        }

        const enabled = await sendToBackground({ type: 'mnr:enable-site', url: tab.url });
        if (!enabled || !enabled.ok) {
            $('#status').textContent = '启用失败：' + ((enabled && enabled.error) || '未知原因');
            return;
        }

        $('#status').textContent = '已启用 ' + (enabled.siteName || '该站点') + '，正在载入…';

        const injected = await sendToBackground({ type: 'mnr:inject-tab', tabId: tab.id });
        if (!injected || !injected.ok) {
            $('#status').textContent = '注入失败：' + ((injected && injected.error) || '未知原因');
            return;
        }

        // 等内容脚本初始化完再触发启动
        setTimeout(async () => {
            await sendToTab(tab.id, { type: 'mnr:toggle' });
            window.close();
        }, 400);
    });
}

async function init() {
    $('#open-options').addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
        window.close();
    });

    const tab = await activeTab();
    if (!tab || !tab.id) {
        renderNotInjected();
        return;
    }

    const resp = await sendToTab(tab.id, { type: 'mnr:menu-list' });
    if (!resp || !resp.commands || !resp.commands.length) {
        renderNotInjected();
        return;
    }

    renderCommands(resp.commands, resp.enabled);
}

init();
