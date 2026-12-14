// Bundles the React client and the Node server with esbuild.
//   node scripts/build.mjs          production build
//   node scripts/build.mjs --watch  rebuild on change (development)
import { build, context } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const watch = process.argv.includes('--watch');
const prod = !watch;
const root = process.cwd();
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'public'), { recursive: true });

const client = {
  entryPoints: { app: 'src/main.tsx' },
  bundle: true, format: 'esm', target: ['es2020', 'safari15'],
  outdir: path.join(out, 'public/assets'), entryNames: prod ? '[name]-[hash]' : '[name]',
  minify: prod, sourcemap: !prod, metafile: true, jsx: 'automatic', logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development') },
  loader: { '.svg': 'dataurl', '.png': 'dataurl' },
};
const server = {
  entryPoints: { server: 'server/index.ts' },
  bundle: true, platform: 'node', format: 'cjs', target: 'node20',
  outdir: out, packages: 'external', sourcemap: true, logLevel: 'info',
};

function writeHtml(meta) {
  const files = Object.keys(meta.outputs).map((f) => path.basename(f));
  const js = files.find((f) => f.startsWith('app') && f.endsWith('.js'));
  const css = files.find((f) => f.startsWith('app') && f.endsWith('.css'));
  let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  html = html.replace('<!--CSS-->', css ? `<link rel="stylesheet" href="/assets/${css}">` : '')
             .replace('<!--JS-->', `<script type="module" src="/assets/${js}"></script>`);
  fs.writeFileSync(path.join(out, 'public/index.html'), html);
  for (const f of fs.readdirSync(path.join(root, 'public'))) {
    if (f !== 'index.html') fs.copyFileSync(path.join(root, 'public', f), path.join(out, 'public', f));
  }
}

if (watch) {
  const c = await context({ ...client, plugins: [{ name: 'html', setup(b) { b.onEnd((r) => r.metafile && writeHtml(r.metafile)); } }] });
  const s = await context(server);
  await c.watch(); await s.watch();
  console.log('watching… run `npm run start` in another terminal (restart after server changes).');
} else {
  const r = await build(client);
  writeHtml(r.metafile);
  await build(server);
}
