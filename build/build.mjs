/**
 * 构建脚本：把 src 下的模块打成一个可加载的扩展目录 dist/
 *
 * 产物随源码一起提交，克隆下来直接「加载已解压的扩展程序」指向 dist/ 就能用，
 * 不需要装 Node。
 */
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, 'dist');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const common = {
    bundle: true,
    minify: true,
    target: 'chrome109',
    charset: 'utf8',
    logLevel: 'info',
    // jQuery 的 UMD 会探测 global.document；Vue 的 ESM 构建读 process.env
    define: {
        global: 'globalThis',
        'process.env.NODE_ENV': '"production"',
    },
};

await esbuild.build({
    ...common,
    entryPoints: [path.join(root, 'src/main.js')],
    outfile: path.join(dist, 'reader.js'),
    format: 'iife',
});

await esbuild.build({
    ...common,
    entryPoints: [path.join(root, 'src/background.js')],
    outfile: path.join(dist, 'background.js'),
    format: 'iife',
});

await esbuild.build({
    ...common,
    entryPoints: [path.join(root, 'src/options.js')],
    outfile: path.join(dist, 'options.js'),
    format: 'iife',
});

await esbuild.build({
    ...common,
    entryPoints: [path.join(root, 'src/popup.js')],
    outfile: path.join(dist, 'popup.js'),
    format: 'iife',
});

const staticFiles = [
    ['manifest.json', 'manifest.json'],
    ['src/pages/options.html', 'options.html'],
    ['src/pages/options.css', 'options.css'],
    ['src/pages/popup.html', 'popup.html'],
    ['src/pages/popup.css', 'popup.css'],
];

for (const [from, to] of staticFiles) {
    const src = path.join(root, from);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dist, to));
}

const iconsSrc = path.join(root, 'icons');
if (fs.existsSync(iconsSrc)) {
    fs.mkdirSync(path.join(dist, 'icons'), { recursive: true });
    for (const f of fs.readdirSync(iconsSrc)) {
        fs.copyFileSync(path.join(iconsSrc, f), path.join(dist, 'icons', f));
    }
}

const size = fs.readdirSync(dist)
    .filter((f) => f.endsWith('.js'))
    .map((f) => `${f} ${(fs.statSync(path.join(dist, f)).size / 1024).toFixed(1)}KB`)
    .join('  ');

console.log('构建完成:', size);
