// Valida el pipeline de build con hashes de contenido (scripts/build.mjs):
// ejecuta el build, comprueba que dist/index.html referencia solo assets
// hasheados y que cada archivo referenciado existe en dist/.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const distIndexPath = path.join(root, 'dist', 'index.html');

execFileSync('node', ['scripts/build.mjs'], { cwd: root, stdio: 'pipe' });

const html = fs.readFileSync(distIndexPath, 'utf8');

function test_dist_index_existe() {
  assert.ok(fs.existsSync(distIndexPath), 'dist/index.html generado');
}

function test_sin_versiones_manuales() {
  assert.ok(!/[.]js\?v=\d+/.test(html), 'sin restos ?v= en dist');
  assert.ok(!/[.]css\?v=\d+/.test(html), 'sin restos ?v= en dist');
}

function test_assets_hasheados() {
  const refs = [...html.matchAll(/(?:src|href)="(js\/[^"]+\.js|css\/[^"]+\.css)"/g)].map(m => m[1]);
  assert.ok(refs.length >= 19, `referencias js/css encontradas (${refs.length})`);
  for (const ref of refs) {
    assert.ok(/\.[0-9a-f]{10}\.(js|css)$/.test(ref), `hash de contenido en ${ref}`);
  }
}

function test_archivos_existen() {
  const refs = [...html.matchAll(/(?:src|href)="(js\/[^"]+\.js|css\/[^"]+\.css)"/g)].map(m => m[1]);
  for (const ref of refs) {
    assert.ok(fs.existsSync(path.join(root, 'dist', ref)), `existe dist/${ref}`);
  }
}

function test_version_inyectada() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const m = html.match(/<meta name="app-version" content="([^"]*)">/);
  assert.ok(m, 'meta app-version presente en dist');
  assert.strictEqual(m[1], `${pkg.version} · local`, `version inyectada (${m[1]})`);
}

function test_hash_determinista() {
  // El hash se calcula sobre el contenido minificado: mismo source -> mismo hash
  const ref = [...html.matchAll(/(?:src|href)="(js\/[^"]+\.js|css\/[^"]+\.css)"/g)].map(m => m[1])[0];
  execFileSync('node', ['scripts/build.mjs'], { cwd: root, stdio: 'pipe' });
  const html2 = fs.readFileSync(distIndexPath, 'utf8');
  assert.ok(html2.includes(ref), `hash estable entre builds (${ref})`);
}

const assert = require('node:assert');
const tests = [
  test_dist_index_existe,
  test_sin_versiones_manuales,
  test_assets_hasheados,
  test_archivos_existen,
  test_version_inyectada,
  test_hash_determinista
];
let passed = 0, failed = 0;
for (const t of tests) {
  try { t(); passed++; console.log(`  ✓ ${t.name}`); }
  catch (e) { failed++; console.log(`  ✗ ${t.name}\n    ${e.message}`); }
}
console.log(`\n${passed} passing, ${failed} failing`);
process.exit(failed > 0 ? 1 : 0);
