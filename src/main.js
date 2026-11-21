/**
 * 内容脚本入口
 *
 * 只做两件事：加载阅读器主体、接住 popup 发来的消息。
 * 阅读器自身的启动时机由 bridge.ready 控制（配置读进内存之后）。
 */
import './reader.js';
import { getMenuCommands, runMenuCommand } from './bridge.js';

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (!msg || !msg.type) return;

        switch (msg.type) {
            case 'mnr:ping':
                sendResponse({ ok: true, enabled: !!(window.__MNR && window.__MNR.isEnabled()) });
                break;

            case 'mnr:menu-list':
                sendResponse({
                    ok: true,
                    enabled: !!(window.__MNR && window.__MNR.isEnabled()),
                    commands: getMenuCommands(),
                });
                break;

            case 'mnr:menu-run':
                sendResponse({ ok: runMenuCommand(msg.name) });
                break;

            case 'mnr:toggle':
                if (window.__MNR) window.__MNR.toggle();
                sendResponse({ ok: true });
                break;

            default:
                break;
        }
    });
}
