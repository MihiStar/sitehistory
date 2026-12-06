// Quick checks: encryption round trip, wrong-password rejection, and that every UI text key exists
// in both languages.   npm test

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createMeta, unlock, encryptJSON, decryptJSON } from '../app/core/crypto.js';
import { DICT } from '../app/core/i18n.js';
import { decodePolyline } from '../app/core/mapkit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Crypto
const { meta, key } = await createMeta('correct horse');
const data = { hello: 'világ', n: 42, big: 'x'.repeat(100000) };
const box = await encryptJSON(key, data);
assert.ok(box.length < 5000, 'gzip should shrink repetitive data');
assert.deepEqual(await decryptJSON(key, box), data);
assert.ok(await unlock('correct horse', meta), 'right password unlocks');
assert.equal(await unlock('wrong', meta), null, 'wrong password is rejected');
const other = await unlock('correct horse', meta);
assert.deepEqual(await decryptJSON(other, box), data, 'key derived again decrypts');
console.log('✓ crypto');

// Polyline (Google's reference example)
assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
console.log('✓ polyline');

// i18n: every t('key') used in the app exists in en and hu
const files = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p);
});
walk(path.join(ROOT, 'app'));
const missing = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['`]([\w.]+)['`]/g)) {
    for (const lang of ['en', 'hu']) if (!(m[1] in DICT[lang])) missing.push(`${lang}:${m[1]} (${path.relative(ROOT, f)})`);
  }
}
const dyn = ['mode.dev', 'mode.github', 'mode.static', 'mode.dev.hint', 'mode.github.hint', 'mode.static.hint',
  'sort.recent', 'sort.priceAsc', 'sort.priceDesc', 'sort.name', 'source.extension', 'source.paste', 'source.upload',
  'set.kind.extractor', 'set.kind.enricher'];
for (const k of dyn) for (const lang of ['en', 'hu']) if (!(k in DICT[lang])) missing.push(`${lang}:${k}`);
assert.deepEqual(missing, [], `missing translations:\n${missing.join('\n')}`);
console.log(`✓ i18n (${Object.keys(DICT.en).length} keys)`);
