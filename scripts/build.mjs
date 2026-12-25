#!/usr/bin/env node
// Bundles the extension host (Node, CommonJS) and the two webview bundles (browser, IIFE).
import { build, context } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  metafile: true,
  minify: production,
  sourcemap: production ? false : 'linked',
  logLevel: 'info',
  legalComments: 'none',
};

const targets = [
  {
    ...common,
    entryPoints: ['src/extension.ts'],
    outfile: 'dist/extension.js',
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
    // The MCP SDK ships ESM; prefer its module builds and keep Node built-ins external.
    mainFields: ['module', 'main'],
  },
  {
    // The saved-secrets tool server each engine starts (see src/vault/server.ts): plain Node, no vscode.
    ...common,
    entryPoints: ['src/vault/server.ts'],
    outfile: 'dist/vaultServer.js',
    platform: 'node',
    format: 'cjs',
    target: 'node18',
  },
  {
    // The secret check before an agent pushes: what OpenHub's pre-push hook runs (see src/core/prePush.ts). Plain Node, no vscode.
    ...common,
    entryPoints: ['src/core/prePush.ts'],
    outfile: 'dist/prePush.js',
    platform: 'node',
    format: 'cjs',
    target: 'node18',
  },
  {
    // The check of what an agent's commands print (see src/filter/run.ts), and the program an engine starts as a hook (src/filter/hook.ts). Plain Node, no vscode.
    ...common,
    entryPoints: { outputFilter: 'src/filter/run.ts', outputHook: 'src/filter/hook.ts' },
    outdir: 'dist',
    platform: 'node',
    format: 'cjs',
    target: 'node18',
  },
  {
    // The picture reader (see src/pictures/worker.ts): a thread of its own, with Tesseract's recogniser and its English data beside it.
    ...common,
    entryPoints: ['src/pictures/worker.ts'],
    outfile: 'dist/pictureReader.js',
    platform: 'node',
    format: 'cjs',
    target: 'node20',
  },
  {
    ...common,
    entryPoints: ['webview/src/main.tsx'],
    outfile: 'dist/webview.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    // The agents' portraits are a few KB each and go into the bundle.
    loader: { '.css': 'css', '.webp': 'dataurl' },
  },
  {
    ...common,
    entryPoints: ['webview/src/avatar/index.ts'],
    outfile: 'dist/avatar.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  },
  {
    // Mermaid, for diagrams in replies. Its own file: loaded only when a reply has a diagram.
    ...common,
    entryPoints: ['webview/src/mermaid/index.ts'],
    outfile: 'dist/mermaid.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  },
  {
    // KaTeX, for LaTeX math in replies. Its own file, with its stylesheet (dist/katex.css) and
    // fonts (dist/katex-fonts/): loaded only when a reply has math.
    ...common,
    entryPoints: ['webview/src/katex/index.ts'],
    outfile: 'dist/katex.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    loader: { '.css': 'css', '.woff2': 'file' },
    assetNames: 'katex-fonts/[name]',
    plugins: [woff2Only()],
  },
  {
    // Live visuals: the parser, the guard and the sealed frame. Loaded only when a reply has one.
    ...common,
    entryPoints: ['webview/src/visual/index.ts'],
    outfile: 'dist/visual.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  },
  {
    // three.js as text, for the frame of a live visual that draws in 3D. Loaded only for those.
    ...common,
    sourcemap: false,
    entryPoints: ['webview/src/visual/threeSource.ts'],
    outfile: 'dist/visualThree.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    plugins: [bundledText()],
  },
  {
    // The living start screen: sky, snow, rain. Loaded after the chat is up, for the start screen only.
    ...common,
    entryPoints: ['webview/src/start/index.ts'],
    outfile: 'dist/start.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  },
  {
    // The spelling dictionary and its worker, as text. Loaded with the first word typed.
    ...common,
    sourcemap: false,
    entryPoints: ['webview/src/spell/index.ts'],
    outfile: 'dist/spell.js',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    plugins: [bundledText()],
  },
];

/** What went into the bundles that are shipped as text, for the licence list. */
const inner = [];

/** `import text from 'bundled-text:./entry'`: that entry, bundled and minified, as a string that can stand in an inline script. */
function bundledText() {
  return {
    name: 'bundled-text',
    setup(b) {
      b.onResolve({ filter: /^bundled-text:/ }, (args) => ({ path: path.resolve(args.resolveDir, `${args.path.slice('bundled-text:'.length)}.ts`), namespace: 'bundled-text' }));
      b.onLoad({ filter: /.*/, namespace: 'bundled-text' }, async (args) => {
        const { outputFiles, metafile } = await build({ entryPoints: [args.path], bundle: true, minify: true, write: false, metafile: true, platform: 'browser', format: 'iife', target: 'es2022', legalComments: 'none', charset: 'ascii', loader: { '.aff': 'text', '.dic': 'text' } });
        inner.push({ metafile });
        return { contents: outputFiles[0].text.replace(/<(?=\/script|!--)/gi, '\\x3C'), loader: 'text', watchFiles: Object.keys(metafile.inputs).map((f) => path.resolve(f)) };
      });
    },
  };
}

/**
 * KaTeX's stylesheet lists every font three times (woff2, woff, ttf). Every browser the editor
 * runs in reads woff2, so only those are shipped.
 */
function woff2Only() {
  return {
    name: 'katex-woff2-only',
    setup(b) {
      b.onLoad({ filter: /katex(\.min)?\.css$/ }, (args) => ({
        contents: readFileSync(args.path, 'utf8').replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g, ''),
        loader: 'css',
      }));
    },
  };
}

mkdirSync('dist', { recursive: true });
copyFileSync('node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm', 'dist/reader.wasm');
copyFileSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'dist/reader-eng.gz');
if (watch) {
  for (const t of targets) await (await context(t)).watch();
  console.log('watching…');
} else {
  const results = await Promise.all(targets.map((t) => build(t)));
  writeNotices([...results, ...inner]);
  for (const f of ['dist/extension.js', 'dist/webview.js', 'dist/webview.css', 'dist/avatar.js', 'dist/mermaid.js', 'dist/katex.js', 'dist/katex.css', 'dist/visual.js', 'dist/visualThree.js', 'dist/spell.js', 'dist/start.js']) {
    console.log(`${f}  ${(statSync(f).size / 1024).toFixed(0)} kB`);
  }
  const fonts = existsSync('dist/katex-fonts') ? readdirSync('dist/katex-fonts') : [];
  console.log(`dist/katex-fonts/  ${(fonts.reduce((n, f) => n + statSync(path.join('dist/katex-fonts', f)).size, 0) / 1024).toFixed(0)} kB in ${fonts.length} fonts`);
}

/** List every npm package that ended up in a bundle, with its licence text, as the licences require. */
function writeNotices(results) {
  const packages = new Map();
  for (const r of results) {
    for (const input of Object.keys(r.metafile?.inputs ?? {})) {
      const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input.split('node_modules/').length > 1 ? input.replace(/^.*?(node_modules\/)/, '$1').replace(/^(.*)node_modules\//, 'node_modules/') : '');
      if (!m) continue;
      const dir = path.resolve(m[1]);
      if (packages.has(dir) || !existsSync(path.join(dir, 'package.json'))) continue;
      const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const licenceFile = readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.|$)/i.test(f));
      packages.set(dir, { name: pkg.name, version: pkg.version, license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'see package'), text: licenceFile ? readFileSync(path.join(dir, licenceFile), 'utf8').trim() : '' });
    }
  }
  const data = path.resolve('node_modules/@tesseract.js-data/eng');
  packages.set(data, { name: '@tesseract.js-data/eng', version: JSON.parse(readFileSync(path.join(data, 'package.json'), 'utf8')).version, license: 'Apache-2.0', text: 'Trained data of Tesseract OCR (https://github.com/tesseract-ocr/tessdata_best), Apache License 2.0. The licence text is the one under tesseract.js-core.' });
  // Not a package: the key formats of the secret check are made from its rules (src/shared/secretFormats.json).
  packages.set('betterleaks', { name: 'betterleaks', version: 'rules', license: 'MIT', text: readFileSync('scripts/licences/betterleaks.txt', 'utf8').trim() });
  const list = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
  const out = ['THIRD-PARTY NOTICES', '', 'OpenHub bundles the following open-source packages.', '', ...list.map((p) => `- ${p.name}@${p.version} (${p.license})`), '', ...list.flatMap((p) => ['='.repeat(78), `${p.name}@${p.version} (${p.license})`, '='.repeat(78), p.text || '(no licence file shipped with the package)', ''])];
  writeFileSync('dist/THIRD_PARTY_NOTICES.txt', out.join('\n'));
  console.log(`dist/THIRD_PARTY_NOTICES.txt  ${list.length} packages`);
}
