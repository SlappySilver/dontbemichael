#!/usr/bin/env node
/**
 * Builds the phone page (src/phone/) into out/main/phone/: index.html with the
 * script, styles and fonts inlined (no outside addresses), plus the manifest and
 * icons the home screen needs. `npm run build` runs it after electron-vite.
 *   node tools/phone-build.mjs [outDir]
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'out/main/phone'));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const res = await build({
  entryPoints: [path.join(root, 'src/phone/main.tsx')],
  bundle: true, write: false, outdir: path.join(out, '.tmp'),
  format: 'iife', jsx: 'automatic', minify: true, target: 'safari15',
  nodePaths: [path.join(root, 'node_modules')],
  alias: { '@': path.join(root, 'src/renderer/src'), '@shared': path.join(root, 'src/shared'), '@brandkit': path.join(root, 'branding') },
  loader: { '.woff2': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', __APP_VERSION__: JSON.stringify(version), 'import.meta.env.DEV': 'false' },
  // The brand kit's `x.svg?url` imports, as data URLs (as tools/studio-lab does).
  plugins: [{
    name: 'url-as-data-url',
    setup(b) {
      const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
      b.onResolve({ filter: /\?url$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?url$/, '').replace(/^@brandkit/, path.join(root, 'branding'))), namespace: 'data-url' }));
      b.onLoad({ filter: /.*/, namespace: 'data-url' }, (a) => ({ contents: `export default ${JSON.stringify(`data:${MIME[path.extname(a.path)] ?? 'application/octet-stream'};base64,${fs.readFileSync(a.path).toString('base64')}`)};`, loader: 'js' }));
    }
  }],
  logLevel: 'error'
});
// A dash character inside a regex is written as its \u escape (the site refuses any dash it serves).
const js = (res.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? '').replace(/[\u2013\u2014]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).replace(/<\/script/gi, '<\\/script');
const css = res.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#F7F7FB" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14131C" media="(prefers-color-scheme: dark)">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Michael">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" href="icon-256.png">
<title>Don't Be Michael</title>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script>${js}</script>
</body>
</html>
`;
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.copyFileSync(path.join(root, 'src/phone/manifest.webmanifest'), path.join(out, 'manifest.webmanifest'));
for (const [from, to] of [['branding/app-icon/icon-256.png', 'icon-256.png'], ['branding/app-icon/icon-512.png', 'icon-512.png'], ['branding/web/apple-touch-icon.png', 'apple-touch-icon.png']]) fs.copyFileSync(path.join(root, from), path.join(out, to));
// The Android app (npm run android:build) is handed out from the same folder; keep it when the page is rebuilt.
const apk = path.join(root, 'android/dist/app.apk');
if (fs.existsSync(apk)) fs.copyFileSync(apk, path.join(out, 'app.apk'));
// Nothing may point outside: no address in the page except the ones inside the bundled code's own strings are checked by test.
console.log(`phone page: ${path.relative(root, out)} (${(html.length / 1024).toFixed(0)} KB)`);
