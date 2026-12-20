import { build, context } from 'esbuild';
import { mkdirSync, rmSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const isTest = args.includes('--test');
const isWatch = args.includes('--watch');
const dist = path.join(root, 'dist');

const common = {
  bundle: true,
  target: 'chrome114',
  logLevel: 'info',
  sourcemap: false,
  minify: false,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { 'process.env.NODE_ENV': '"production"' },
};

const entries = [
  { entryPoints: [path.join(root, 'src/ui/sidepanel.tsx')], outfile: path.join(dist, 'assets/sidepanel.js'), format: 'iife' },
  { entryPoints: [path.join(root, 'src/ui/options.tsx')], outfile: path.join(dist, 'assets/options.js'), format: 'iife' },
  { entryPoints: [path.join(root, 'src/background/index.ts')], outfile: path.join(dist, 'background.js'), format: 'iife' },
  { entryPoints: [path.join(root, 'src/content/index.ts')], outfile: path.join(dist, 'content.js'), format: 'iife' },
  { entryPoints: [path.join(root, 'src/analyzer/worker.ts')], outfile: path.join(dist, 'assets/analyzer.worker.js'), format: 'iife' },
];

// 手动递归复制：Windows 下路径含中文时 fs.cpSync 会让 Node 直接崩溃（0xC0000409）
function copyDir(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else copyFileSync(from, to);
  }
}

function copyStatic() {
  if (!existsSync(dist)) mkdirSync(dist, { recursive: true });
  copyDir(path.join(root, 'public'), dist);
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  copyFileSync(path.join(root, 'src/ui/sidepanel.css'), path.join(dist, 'assets/sidepanel.css'));
  copyFileSync(path.join(root, 'src/ui/options.css'), path.join(dist, 'assets/options.css'));
}

async function buildTest() {
  const outdir = path.join(root, 'test/.bundle');
  mkdirSync(outdir, { recursive: true });
  await build({
    entryPoints: [path.join(root, 'test/run-tests.ts')],
    outfile: path.join(outdir, 'run-tests.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    logLevel: 'info',
  });
}

if (isTest) {
  await buildTest();
} else if (isWatch) {
  copyStatic();
  const ctxs = await Promise.all(entries.map((e) => context({ ...common, ...e })));
  await Promise.all(ctxs.map((c) => c.watch()));
  console.log('watching...');
} else {
  if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
  copyStatic();
  await Promise.all(entries.map((e) => build({ ...common, ...e })));
  console.log('build done ->', dist);
}