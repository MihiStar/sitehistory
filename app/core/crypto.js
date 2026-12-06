// Encryption used for everything stored in the repo.
// Shared by the browser app and the Node tools, so it uses only Web Crypto + standard streams.
//
// Password --PBKDF2-SHA256 (600k rounds, random salt)--> AES-256-GCM key.
// Every file is gzip-compressed, then encrypted with a fresh random IV.

const te = new TextEncoder();
const td = new TextDecoder();

export const KDF_ITERATIONS = 600000;
export const CHECK_VALUE = 'sitehistory-ok';

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromB64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const utf8 = (s) => te.encode(s);
export const fromUtf8 = (b) => td.decode(b);
export const randomB64 = (n) => toB64(crypto.getRandomValues(new Uint8Array(n)));

async function pipe(bytes, transform) {
  const out = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
export const gzip = (b) => pipe(b, new CompressionStream('gzip'));
export const gunzip = (b) => pipe(b, new DecompressionStream('gzip'));

export async function deriveKey(password, kdf) {
  const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: kdf.hash || 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytes(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const packed = await gzip(bytes);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed));
  return JSON.stringify({ v: 1, alg: 'AES-GCM', gz: true, iv: toB64(iv), ct: toB64(ct) });
}

export async function decryptBytes(key, text) {
  const box = JSON.parse(text);
  if (box.v !== 1) throw new Error('Unsupported encrypted file version');
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, key, fromB64(box.ct)),
  );
  return box.gz ? gunzip(plain) : plain;
}

export const encryptJSON = (key, obj) => encryptBytes(key, utf8(JSON.stringify(obj)));
export const decryptJSON = async (key, text) => JSON.parse(fromUtf8(await decryptBytes(key, text)));

export async function sha256Hex(str) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(str)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Creates data/meta.json content: KDF settings plus an encrypted check value used to verify the password. */
export async function createMeta(password) {
  const kdf = { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: randomB64(16) };
  const key = await deriveKey(password, kdf);
  return { meta: { schema: 1, kdf, check: await encryptJSON(key, { ok: CHECK_VALUE }) }, key };
}

export async function checkKey(key, meta) {
  try {
    return (await decryptJSON(key, meta.check)).ok === CHECK_VALUE;
  } catch {
    return false;
  }
}

/** Returns the key if the password is right, otherwise null. */
export async function unlock(password, meta) {
  const key = await deriveKey(password, meta.kdf);
  return (await checkKey(key, meta)) ? key : null;
}
