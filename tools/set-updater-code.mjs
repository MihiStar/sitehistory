// Sets the updater code (stored as a salted SHA-256 hash inside the encrypted index).
// Run `git pull` first so you change the latest data, then commit and push data/index.enc.
//
//   node tools/set-updater-code.mjs            (asks for the code)
//   SITEHISTORY_UPDATER_CODE=... node tools/set-updater-code.mjs
//
// Updaters can also change the code later in the app: Settings → Updater mode.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { unlock, decryptJSON, encryptJSON, sha256Hex, randomB64 } from '../app/core/crypto.js';
import { getPassword } from './env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'meta.json'), 'utf8'));
const key = await unlock(getPassword(ROOT), meta);
if (!key) throw new Error('The password in .env does not open data/meta.json.');

let code = process.env.SITEHISTORY_UPDATER_CODE;
if (!code) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  code = (await rl.question('New updater code: ')).trim();
  rl.close();
}
if (!code || code.length < 6) throw new Error('Use at least 6 characters.');

const file = path.join(ROOT, 'data', 'index.enc');
const index = await decryptJSON(key, fs.readFileSync(file, 'utf8'));
const salt = randomB64(16);
index.settings ??= {};
index.settings.updater = { salt, hash: await sha256Hex(`${salt}:${code}`) };
index.updatedAt = new Date().toISOString();
fs.writeFileSync(file, await encryptJSON(key, index));
console.log(`Updater code set (${index.sites?.length ?? 0} sites kept). Commit and push data/index.enc.`);
