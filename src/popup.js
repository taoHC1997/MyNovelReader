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
    $('#status').textContent = '当前页面未加载阅读器';
    $('#body').innerHTML = `
        <div class="empty">这个网站不在站点规则里，或规则被停用了。<br>
        可以在设置里添加规则，也可以临时在当前页启用一次。</div>
        <button class="cmd primary" id="inject">在当前页启用</button>`;

    $('#inject').addEventListener('click', async () => {
        const tab = await activeTab();
        const resp = await sendToBackground({ type: 'mnr:inject-tab', tabId: tab.id });
        if (!resp || !resp.ok) {
            $('#status').textContent = '注入失败：' + ((resp && resp.error) || '未知原因');
            return;
        }
        // 等内容脚本初始化完再触发启动
        setTimeout(async () => {
            await sendToTab(tab.id, { type: 'mnr:toggle' });
            window.close();
        }, 350);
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
