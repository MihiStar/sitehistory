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

// Typed locations
const { parseCoords, parseMapsLink, isShortMapsLink } = await import('../app/core/geo.js');
assert.deepEqual(parseCoords('47.5393, 19.2027'), { lat: 47.5393, lng: 19.2027 });
assert.deepEqual(parseCoords('47.5393;19.2027'), { lat: 47.5393, lng: 19.2027 });
assert.equal(parseCoords('Csömör, Petőfi utca 12'), null);
assert.equal(parseCoords('120, 19'), null);
assert.deepEqual(parseMapsLink('https://www.google.com/maps/place/Cs%C3%B6m%C3%B6r,+Ibolya+u.+7,+2141/@47.55,19.22,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d47.5523811!4d19.2258143'), { lat: 47.552381, lng: 19.225814, name: 'Csömör, Ibolya u. 7, 2141' });
assert.deepEqual(parseMapsLink("https://www.google.com/maps/place/47%C2%B032'21.5%22N+19%C2%B012'09.8%22E/@47.5393,19.2027,17z/data=!3m1!4b1!4m4!3m3!8m2!3d47.5393!4d19.2027"), { lat: 47.5393, lng: 19.2027 });
assert.deepEqual(parseMapsLink('https://www.google.com/maps/@47.5393,19.2027,17z'), { lat: 47.5393, lng: 19.2027 });
assert.deepEqual(parseMapsLink('https://www.google.com/maps/search/?api=1&query=47.5393,19.2027'), { lat: 47.5393, lng: 19.2027 });
assert.deepEqual(parseMapsLink('https://maps.google.hu/?q=47.5393,19.2027'), { lat: 47.5393, lng: 19.2027 });
assert.equal(parseMapsLink('https://example.com/@47.5,19.2'), null);
assert.ok(isShortMapsLink('https://maps.app.goo.gl/AbCd123'));
// The exact link from the user's report
const userLink = 'https://www.google.com/maps/place/Cs%C3%B6m%C3%B6r,+Ibolya+u.+7,+2141/@47.5381901,19.2008465,17z/data=!3m1!4b1!4m6!3m5!1s0x4741c51eb99fa361:0xdcd029ddda1aae00!8m2!3d47.5381901!4d19.2034214!16s%2Fg%2F11l5ctvls3?entry=ttu&g_ep=EgoyMDI2MTIwMi4wIKXMDSoASAFQAw%3D%3D';
assert.deepEqual(parseMapsLink(userLink), { lat: 47.53819, lng: 19.203421, name: 'Csömör, Ibolya u. 7, 2141' });
const { addressText, googleMapsUrl, streetViewUrl } = await import('../app/core/geo.js');
assert.equal(addressText(userLink), 'Csömör, Ibolya u. 7, 2141');
assert.equal(addressText(' Csömör, Ibolya utca 7 '), 'Csömör, Ibolya utca 7');
assert.equal(googleMapsUrl({ lat: 1, lng: 2 }, userLink), 'https://www.google.com/maps/search/?api=1&query=Cs%C3%B6m%C3%B6r%2C%20Ibolya%20u.%207%2C%202141');
assert.equal(googleMapsUrl({ lat: 1, lng: 2 }, null), 'https://www.google.com/maps/search/?api=1&query=1,2');
assert.equal(streetViewUrl({ lat: 47.53819, lng: 19.203421 }), 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.53819,19.203421');
const { streetKey, closestOnLine, bearing } = await import('../app/core/geo.js');
assert.equal(streetKey('Csömör, Ibolya u. 7, 2141'), 'ibolya');
assert.equal(streetKey('Budapest, Krisztina körút 55'), 'krisztina');
assert.equal(streetKey('Széchényi utca 59, Csömör'), 'széchényi');
assert.equal(streetKey('Petőfi Sándor utca 12'), 'sándor');
assert.equal(streetKey('Csömör'), null);
// House 20 m north of an east–west street: stand on the street below it, look north.
const house = { lat: 47.5002, lng: 19.2 };
const st = closestOnLine(house, [{ lat: 47.5, lng: 19.199 }, { lat: 47.5, lng: 19.201 }]);
assert.ok(Math.abs(st.lat - 47.5) < 1e-9 && Math.abs(st.lng - 19.2) < 1e-6 && Math.abs(st.dist - 22.1) < 0.5);
assert.equal(bearing(st, house), 0);
assert.equal(bearing({ lat: 47.5, lng: 19.2 }, { lat: 47.5, lng: 19.201 }), 90);
console.log('✓ typed locations');

// Auto-tags
const { autoTags, allTags, testCond } = await import('../app/core/autotags.js');
const site = (o = {}) => ({ url: 'https://ingatlan.com/x/123456', title: 'Csömör ház', interests: [], status: null,
  versions: [{ fields: { price: 149.9e6, area: 120, condition: 'Újépítésű', wekerlePlus: true, fixLoan3: false } }], ...o });
assert.ok(testCond({ field: 'price', op: 'le', value: 150 }, site()));
assert.ok(!testCond({ field: 'price', op: 'le', value: 150 }, site({ versions: [{ fields: { price: 150.1e6 } }] })));
assert.ok(testCond({ field: 'condition', op: 'contains', value: 'felújított, ujepitesu' }, site()), 'accents ignored, any of list');
assert.ok(testCond({ field: 'website', op: 'contains', value: 'ingatlan.com, realestatehungary.hu' }, site()));
assert.ok(testCond({ field: 'wekerlePlus', op: 'isTrue' }, site()) && testCond({ field: 'fixLoan3', op: 'isFalse' }, site()));
assert.ok(!testCond({ field: 'wekerlePlus', op: 'isFalse' }, site({ versions: [{ fields: {} }] })), 'unknown flag matches neither');
const index = { interests: [{ id: 'seen' }, { id: 'notseen' }, { id: 'cheap' }],
  settings: { autoTags: [
    { tag: 'notseen', conds: [{ field: 'tag', op: 'notHas', value: 'seen' }] },
    { tag: 'cheap', conds: [{ field: 'price', op: 'le', value: 150 }, { field: 'status', op: 'isAvailable' }] },
    { tag: 'cheap', enabled: false, conds: [{ field: 'price', op: 'ge', value: 0 }] },
  ] } };
assert.deepEqual([...autoTags(site(), index)].sort(), ['cheap', 'notseen']);
assert.deepEqual(allTags(site({ interests: ['seen'] }), index), ['seen', 'cheap'], '"not seen" disappears once tagged seen');
assert.deepEqual([...autoTags(site({ status: 'removed' }), index)], ['notseen']);
console.log('✓ auto-tags');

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
  'set.kind.extractor', 'set.kind.enricher', 'source.check',
  ...['le', 'ge', 'eq', 'contains', 'notContains', 'has', 'notHas', 'isTrue', 'isFalse', 'isAvailable', 'isRemoved'].map((o) => `auto.op.${o}`),
  'filter.off', 'filter.inc', 'filter.exc',
  'chk.k.changed', 'chk.k.same', 'chk.k.removed', 'chk.k.challenge', 'chk.k.error', 'chk.k.skipped'];
for (const k of dyn) for (const lang of ['en', 'hu']) if (!(k in DICT[lang])) missing.push(`${lang}:${k}`);
assert.deepEqual(missing, [], `missing translations:\n${missing.join('\n')}`);
console.log(`✓ i18n (${Object.keys(DICT.en).length} keys)`);
