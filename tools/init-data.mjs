// Creates the encrypted data store: data/meta.json (salt + password check) and data/index.enc.
//
//   node tools/init-data.mjs --dest "Name=Street 1, City" --dest "..."   [--force] [--no-geocode]
//
// Destination addresses are passed on the command line (not written in any committed file)
// and stored only inside the encrypted index.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMeta, encryptJSON } from '../app/core/crypto.js';
import { getPassword } from './env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const force = args.includes('--force');
const geocodeOn = !args.includes('--no-geocode');
const dests = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--dest' && args[i + 1]) {
    const [label, ...rest] = args[++i].split('=');
    dests.push({ label: label.trim(), address: (rest.join('=') || label).trim() });
  }
}

const metaPath = path.join(ROOT, 'data', 'meta.json');
if (fs.existsSync(metaPath) && !force) {
  console.error('data/meta.json already exists. Use --force to start over (existing data becomes unreadable).');
  process.exit(1);
}

async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=hu&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'SiteHistory/1.0 (personal page archive)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const [hit] = await r.json();
  return hit ? { lat: +(+hit.lat).toFixed(6), lng: +(+hit.lon).toFixed(6), found: hit.display_name } : null;
}

const destinations = [];
for (const [i, d] of dests.entries()) {
  const entry = { id: `dest-${i + 1}`, label: d.label, address: d.address, lat: null, lng: null };
  if (geocodeOn) {
    try {
      let hit = await geocode(d.address);
      if (!hit) {
        // Retry without the house number.
        await new Promise((r) => setTimeout(r, 1100));
        hit = await geocode(d.address.replace(/\s+\d+[a-z]?\.?(?=,|$)/i, ''));
        if (hit) hit.approx = true;
      }
      if (hit) Object.assign(entry, { lat: hit.lat, lng: hit.lng });
      console.log(`${d.label}: ${hit ? `${hit.lat}, ${hit.lng}${hit.approx ? ' (street level)' : ''}` : 'NOT FOUND – set it in Settings'}`);
    } catch (e) {
      console.log(`${d.label}: geocoding failed (${e.message}) – set it in Settings`);
    }
    await new Promise((r) => setTimeout(r, 1100)); // Nominatim allows 1 request per second
  }
  destinations.push(entry);
}

const { meta, key } = await createMeta(getPassword(ROOT));
const now = new Date().toISOString();
const index = {
  schema: 1,
  createdAt: now,
  updatedAt: now,
  settings: { disabledAddons: [] },
  interests: [{ id: 'houses', name: 'Houses / Házak', color: '#e8590c' }],
  destinations,
  sites: [],
};

fs.mkdirSync(path.join(ROOT, 'data', 'snapshots'), { recursive: true });
fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
fs.writeFileSync(path.join(ROOT, 'data', 'index.enc'), await encryptJSON(key, index));
fs.writeFileSync(path.join(ROOT, 'data', 'snapshots', '.gitkeep'), '');
console.log(`Created data/meta.json and data/index.enc with ${destinations.length} destination(s).`);
