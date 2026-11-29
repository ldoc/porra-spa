import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const RUNTIME = ['index.html', 'css', 'js', 'data', 'sounds', 'reglas', 'config.json'];
const JS_OPTS = {
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: false,
  legalComments: 'none',
  target: 'es2020'
};
const CSS_OPTS = {
  minifyWhitespace: true,
  minifySyntax: true,
  legalComments: 'none'
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const entry of RUNTIME) {
  await cp(path.join(root, entry), path.join(out, entry), { recursive: true });
}

async function minifyDir(rel, loader) {
  const dir = path.join(out, rel);
  for (const file of await readdir(dir)) {
    if (!file.endsWith(`.${loader}`)) continue;
    const full = path.join(dir, file);
    const source = await readFile(full, 'utf8');
    const result = await transform(source, { loader, ...(loader === 'js' ? JS_OPTS : CSS_OPTS) });
    await writeFile(full, result.code);
  }
}

await minifyDir('js', 'js');
await minifyDir('css', 'css');

// Renombrado con hash de contenido: name.js -> name.<sha1-10>.js
// Mismo contenido -> mismo hash -> cachea 1 anio (immutable) sin sustos:
// el HTML siempre fresco (max-age=0) apunta a los nombres hasheados.
async function hashDir(rel, ext) {
  const dir = path.join(out, rel);
  const renames = new Map();
  for (const file of await readdir(dir)) {
    if (!file.endsWith(`.${ext}`)) continue;
    const full = path.join(dir, file);
    const content = await readFile(full);
    const hash = createHash('sha1').update(content).digest('hex').slice(0, 10);
    const base = file.slice(0, -(ext.length + 1));
    const hashedName = `${base}.${hash}.${ext}`;
    if (hashedName !== file) {
      await rename(full, path.join(dir, hashedName));
    }
    renames.set(`${rel}/${file}`, `${rel}/${hashedName}`);
  }
  return renames;
}

const renames = new Map([...await hashDir('js', 'js'), ...await hashDir('css', 'css')]);

// Reescritura de referencias en dist/index.html (admite restos ?v=N del source)
// + inyeccion de version: <meta name="app-version"> pasa de "dev" a
// "<package.json version> · <short sha del commit>" (VERCEL_GIT_COMMIT_SHA en Vercel).
const indexPath = path.join(out, 'index.html');
let html = await readFile(indexPath, 'utf8');
for (const [from, to] of renames) {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  html = html.replace(new RegExp(`${escaped}(\\?v=\\d+)?`, 'g'), to);
}
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const shortSha = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'local';
const versionLabel = `${pkg.version} · ${shortSha}`;
html = html.replace(
  /<meta name="app-version" content="[^"]*">/,
  `<meta name="app-version" content="${versionLabel}">`
);
await writeFile(indexPath, html);
console.log(`build ok: ${out} (${renames.size} assets hasheados, version ${versionLabel})`);
