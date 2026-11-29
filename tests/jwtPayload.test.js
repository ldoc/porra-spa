const assert = require('assert');

// ── Mock de atob/TextDecoder (entorno navegador) ────────────────
global.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
global.TextDecoder = class {
  decode(bytes) { return Buffer.from(bytes).toString('utf8'); }
};

// ── Función espejo de main.js (decodeJwtPayload, versión corregida) ──
function decodeJwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('JWT malformado');
  let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

// ── Tests ───────────────────────────────────────────────────────

// Regresión: atob nativo lanza InvalidCharacterError con '-'/'_' del
// base64url; el payload que los contiene debe decodificarse sin error.
test('decodifica payloads base64url que contienen caracteres - y _', () => {
  // Los emoji de 4 bytes generan '-' y 'ß' genera '_' en base64url; ambos
  // hacían lanzar InvalidCharacterError a atob (expulsión de sesión válida)
  const payload = { username: 'juan', nota: '🏆🏆🏆ßßß' };
  const b64url = Buffer.from(JSON.stringify(payload)).toString('base64url');
  assert.ok(b64url.includes('-'), 'el payload de prueba no genera "-" (ajustar el test)');
  assert.ok(b64url.includes('_'), 'el payload de prueba no genera "_" (ajustar el test)');
  const token = `header.${b64url}.signature`;
  assert.deepEqual(decodeJwtPayload(token), payload);
});

test('decodifica un payload típico de la porra', () => {
  const payload = { username: 'juan123', iat: 1750000000, exp: 1750604800 };
  const token = `eyJhbGciOiJIUzI1NiJ9.${b64url(payload)}.sig`;
  assert.deepEqual(decodeJwtPayload(token), payload);
});

test('decodifica payloads con caracteres UTF-8', () => {
  const payload = { username: 'juan', nota: 'campeón ⚽' };
  const token = `h.${b64url(payload)}.s`;
  assert.deepEqual(decodeJwtPayload(token), payload);
});

test('lanza con tokens malformados', () => {
  assert.throws(() => decodeJwtPayload('no-un-jwt'));
  assert.throws(() => decodeJwtPayload('a.b.c.d'));
});

function test(name, fn) {
  try {
    fn();
    console.log(`✔ ${name}`);
  } catch (e) {
    console.error(`✖ ${name}`);
    console.error(e);
    process.exitCode = 1;
  }
}
