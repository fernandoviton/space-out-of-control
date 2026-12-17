// Builds the game and copies it into the folder a web server serves it from.
//
//   npm run deploy -- <folder> [--allow-dirty]      (or set DEPLOY_DIR instead of <folder>)
//
// By default it refuses to deploy uncommitted changes, so the live game always matches a
// commit. The script (main.js) and icons are copied before index.html, so a visitor never
// gets a page whose script isn't there yet. The single-file build is not deployed.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const allowDirty = args.includes('--allow-dirty');
const dir = args.find((a) => !a.startsWith('--')) || process.env.DEPLOY_DIR;
if (!dir) {
  console.error('Usage: npm run deploy -- <folder> [--allow-dirty]   (or set DEPLOY_DIR)');
  process.exit(1);
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
let version;
try {
  const dirty = git('status', '--porcelain') !== '';
  if (dirty && !allowDirty) {
    console.error('There are uncommitted changes. Commit them first, or pass --allow-dirty.');
    process.exit(1);
  }
  version = git('rev-parse', '--short', 'HEAD') + (dirty ? ' + uncommitted changes' : '');
} catch {
  if (!allowDirty) {
    console.error('Not a git checkout (or no commits yet). Pass --allow-dirty to deploy anyway.');
    process.exit(1);
  }
  version = 'unversioned';
}

execFileSync(process.execPath, ['tools/build.mjs'], { stdio: 'inherit' });

const out = resolve(dir);
mkdirSync(out, { recursive: true });
const files = readdirSync('dist').filter((f) => f !== 'index.html' && !f.startsWith('space-out-of-control'));
for (const f of [...files, 'index.html']) copyFileSync(join('dist', f), join(out, f));
console.log(`Deployed ${version} to ${out} (${files.length + 1} files)`);
