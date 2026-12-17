// Bundles the game into dist/:
//  - dist/index.html + dist/main.js (+ manifest & icons from public/) for hosting
//  - dist/space-out-of-control.html: one self-contained file that runs by double-clicking, no server needed
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';

const dev = process.argv.includes('--dev');
mkdirSync('dist', { recursive: true });
const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  target: 'es2020',
  write: false,
  legalComments: 'eof', // keep the libraries' license notices (three.js is MIT) at the end of the bundle
});
const js = result.outputFiles[0].text;
writeFileSync('dist/main.js', js);
for (const f of readdirSync('public')) copyFileSync(`public/${f}`, `dist/${f}`);

const html = readFileSync('src/index.html', 'utf8');
// version the script URL so browsers (iOS Safari especially) never run a stale cached build
const version = createHash('sha1').update(js).digest('hex').slice(0, 10);
writeFileSync(
  'dist/index.html',
  html
    .replace(
      '<!--APPLE_ICON-->',
      '<link rel="apple-touch-icon" href="apple-touch-icon.png" />\n    <link rel="manifest" href="manifest.json" />',
    )
    .replace('src="./main.js"', `src="./main.js?v=${version}"`),
);
const icon = readFileSync('public/apple-touch-icon.png').toString('base64');
const inline = html
  .replace('<!--APPLE_ICON-->', `<link rel="apple-touch-icon" href="data:image/png;base64,${icon}" />`)
  .replace(
    '<script type="module" src="./main.js"></script>',
    () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`,
  );
writeFileSync('dist/space-out-of-control.html', inline);
console.log(`built dist/ (${(js.length / 1024).toFixed(0)} KB js, single file ${(inline.length / 1024).toFixed(0)} KB)`);
