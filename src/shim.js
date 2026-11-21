/**
 * 依赖替身：Underscore 的最小实现 + keymaster 兼容的按键绑定
 *
 * 原脚本通过 @require 引入 underscore 1.7 与 keymaster 1.6，实际只用到少量 API。
 * 这里用原生实现替掉，避免把两个过期 UMD 包塞进 bundle（keymaster 的
 * `(function(global){...})(this)` 在 ESM 打包后 this 为 undefined，会直接报错）。
 */

/* ----------------------------- Underscore ----------------------------- */

const _ = {
    isUndefined: (v) => v === void 0,
    isFunction: (v) => typeof v === 'function',
    isString: (v) => Object.prototype.toString.call(v) === '[object String]',
    isArray: Array.isArray,
    isObject: (v) => v === Object(v),
    isRegExp: (v) => Object.prototype.toString.call(v) === '[object RegExp]',

    /** 与 underscore 一致：数组给 (value, index, list)，对象给 (value, key, obj) */
    each(obj, fn) {
        if (obj == null) return obj;
        if (Array.isArray(obj) || typeof obj.length === 'number') {
            for (let i = 0; i < obj.length; i++) {
                if (fn(obj[i], i, obj) === false) break;
            }
        } else {
            for (const k of Object.keys(obj)) {
                if (fn(obj[k], k, obj) === false) break;
            }
        }
        return obj;
    },

    extend(target, ...sources) {
        for (const src of sources) {
            if (!src) continue;
            for (const k of Object.keys(src)) target[k] = src[k];
        }
        return target;
    },

    find(list, pred) {
        for (let i = 0; i < (list || []).length; i++) {
            if (pred(list[i], i, list)) return list[i];
        }
        return undefined;
    },

    throttle(fn, wait) {
        let last = 0;
        let timer = null;
        return function (...args) {
            const now = Date.now();
            const remain = wait - (now - last);
            if (remain <= 0) {
                clearTimeout(timer);
                timer = null;
                last = now;
                return fn.apply(this, args);
            }
            if (!timer) {
                timer = setTimeout(() => {
                    last = Date.now();
                    timer = null;
                    fn.apply(this, args);
                }, remain);
            }
        };
    },

    debounce(fn, wait) {
        let timer = null;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), wait);
        };
    },
};

/* ------------------------------ keymaster ----------------------------- */

/** 把 KeyboardEvent 归一成 keymaster 风格的字符串：'a' / 'shift+/' / 'ctrl+s' */
function eventToKeyString(e) {
    const codeMap = {
        Enter: 'enter', Escape: 'esc', Space: 'space', Tab: 'tab', Backspace: 'backspace',
        ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
        Slash: '/', Comma: ',', Period: '.', Semicolon: ';', Quote: "'",
        BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
    };

    let name = '';
    const code = e.code || '';
    if (/^Key[A-Z]$/.test(code)) {
        name = code.slice(3).toLowerCase();
    } else if (/^Digit\d$/.test(code)) {
        name = code.slice(5);
    } else if (codeMap[code]) {
        name = codeMap[code];
    } else if (e.key && e.key.length === 1) {
        name = e.key.toLowerCase();
    } else {
        name = String(e.key || '').toLowerCase();
    }

    const parts = [];
    if (e.ctrlKey) parts.push('ctrl');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    if (e.metaKey) parts.push('meta');
    parts.push(name);
    return parts.join('+');
}

/** 输入框里不触发快捷键，与 keymaster 的 filter 行为一致 */
function isEditableTarget(e) {
    const el = e.target;
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return !!el.isContentEditable;
}

function createKey() {
    const bindings = new Map();
    let scope = 'all';

    function key(keys, handler) {
        if (typeof handler !== 'function') return key;
        String(keys).split(',').forEach((combo) => {
            bindings.set(combo.trim().toLowerCase(), handler);
        });
        return key;
    }

    key.setScope = (name) => { scope = name || 'all'; };
    key.getScope = () => scope;
    key.deleteScope = () => { scope = 'all'; };
    key.unbind = (keys) => { bindings.delete(String(keys).toLowerCase()); };
    key.filter = (e) => !isEditableTarget(e);

    document.addEventListener('keydown', (e) => {
        if (isEditableTarget(e)) return;
        const combo = eventToKeyString(e);
        const handler = bindings.get(combo);
        if (!handler) return;
        if (handler(e) === false) {
            e.preventDefault();
            e.stopPropagation();
        }
    }, true);

    return key;
}

const key = createKey();

/* --------------------- 油猴专有全局的最小替身 --------------------- */

/**
 * 内容脚本运行在隔离世界，拿不到页面的 window 对象。
 * 少数站点规则会调用页面里的函数（如 qidian 旧版、创世），这些站点在扩展版里
 * 会退化为普通解析；需要页面上下文的规则属于已知限制。
 */
const unsafeWindow = window;

function exportFunction(fn, scope, defAs) {
    try {
        if (scope && defAs && defAs.defineAs) scope[defAs.defineAs] = fn;
    } catch (e) { /* 隔离世界里写不到页面，忽略 */ }
}

export { _, key, unsafeWindow, exportFunction };
export default _;
