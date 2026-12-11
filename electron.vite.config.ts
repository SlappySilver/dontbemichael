import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'node:path';
import { readFileSync, copyFileSync, mkdirSync, statSync } from 'node:fs';

// Single source of truth for the displayed app version: package.json.
const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8'));
const define = { __APP_VERSION__: JSON.stringify(pkg.version) };

// A git-ignored .env may hold a developer's own Google key (never committed).
const googleEnv = loadEnv('', __dirname, 'GOOGLE_');

// Main-process only build-time values.
const defineMain = {
  ...define,
  // Automatic failure reports (docs/designs/auto-report-failures.md): a key that
  // can write issues in the private reports repo only. Release CI injects it;
  // local and forked builds get '' and never send.
  __REPORT_KEY__: JSON.stringify(process.env.FAILURE_REPORT_KEY ?? ''),
  // Google sign-in (docs/designs/google-workspace.md): the project's desktop
  // Google key. Release CI injects it from repository secrets; a developer may
  // put their own in a git-ignored .env. Without it Google shows as unavailable.
  __GOOGLE_CLIENT_ID__: JSON.stringify(process.env.GOOGLE_CLIENT_ID ?? googleEnv.GOOGLE_CLIENT_ID ?? ''),
  __GOOGLE_CLIENT_SECRET__: JSON.stringify(process.env.GOOGLE_CLIENT_SECRET ?? googleEnv.GOOGLE_CLIENT_SECRET ?? '')
};

// Copy raw .cjs main-process sidecars into out/main after the main bundle is
// written. electron-vite/rollup neither bundles nor copies require()'d .cjs
// sidecars, so without this a runtime `require('./kg-core.cjs')` finds
// nothing in out/main (a missing sidecar crashed the packaged app, #66, and
// `npm run dev`, #67). A writeBundle hook runs after the main build in BOTH dev and
// build, so the sidecar is emitted from a single place for every path.
function copyMainSidecars() {
  const ASSETS: Array<[string, string]> = [
    // Knowledge Graph core: required by knowledge.ts at runtime (pure-JS, no
    // native deps), so it must be emitted next to the main bundle.
    ['src/main/kg-core.cjs', 'out/main/kg-core.cjs'],
    // The case study page's faces (src/main/caseStudy.ts): main reads them for
    // the screen's preview and the PDF, so both draw the same fonts.
    ['src/renderer/src/assets/fonts/sora-latin-var.woff2', 'out/main/fonts/sora-latin-var.woff2'],
    ['src/renderer/src/assets/fonts/ibm-plex-mono-regular.woff2', 'out/main/fonts/ibm-plex-mono-regular.woff2'],
    ['src/renderer/src/assets/fonts/ibm-plex-mono-medium.woff2', 'out/main/fonts/ibm-plex-mono-medium.woff2']
  ];
  return {
    name: 'copy-main-cjs-sidecars',
    writeBundle() {
      for (const [fromRel, toRel] of ASSETS) {
        const from = resolve(__dirname, fromRel);
        const to = resolve(__dirname, toRel);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
        const copied = statSync(to);
        if (!copied.isFile() || copied.size === 0) {
          throw new Error(`Failed to copy main-process sidecar: ${fromRel} -> ${toRel}`);
        }
      }
    }
  };
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), copyMainSidecars()],
    define: defineMain,
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          // Agent-facing `doc-text` CLI (F6): same converter, same bundled libraries.
          docTextCli: resolve(__dirname, 'src/main/docTextCli.ts'),
          // Reads a file a member attaches to an email, inside its folder walls (agent-attach-files.md).
          fileReaderCli: resolve(__dirname, 'src/main/fileReaderCli.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    define,
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') }
      }
    }
  },
  renderer: {
    define,
    root: resolve(__dirname, 'src/renderer'),
    build: {
      // The main screen shipped as readable source (3.5 MB). Minified it is a third of that, so it loads and parses faster.
      minify: 'esbuild',
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') }
      }
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src/renderer/src'),
        '@brand': resolve(__dirname, 'docs'),
        '@brandkit': resolve(__dirname, 'branding'),
        '@shared': resolve(__dirname, 'src/shared')
      }
    }
  }
});
