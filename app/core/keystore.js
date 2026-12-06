// Per-device storage.
// - "Remember this device": the derived key is kept in IndexedDB as a non-extractable CryptoKey,
//   so the password itself is never stored and the raw key can't be read out.
// - The GitHub connection (incl. token) is kept in localStorage, encrypted with that key.

import { encryptJSON, decryptJSON } from './crypto.js';

const DB = 'sitehistory';
const STORE = 'keys';

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const rememberKey = (id, key) => run('readwrite', (s) => s.put(key, id));
export const recallKey = (id) => run('readonly', (s) => s.get(id)).catch(() => null);
export const forgetKey = (id) => run('readwrite', (s) => s.delete(id)).catch(() => null);

const connKey = (id) => `sh.conn.${id}`;

export async function loadConnection(key, id) {
  const raw = localStorage.getItem(connKey(id));
  if (!raw) return null;
  try {
    return await decryptJSON(key, raw);
  } catch {
    return null;
  }
}

export async function saveConnection(key, id, conn) {
  if (!conn) localStorage.removeItem(connKey(id));
  else localStorage.setItem(connKey(id), await encryptJSON(key, conn));
}
