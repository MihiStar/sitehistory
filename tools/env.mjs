// Reads the local .env file (never committed).
// The password is stored there encrypted with Windows DPAPI (SITEHISTORY_PASSWORD_DPAPI), so only
// your Windows user on this PC can decrypt it. Create it with: powershell -File tools/set-password.ps1

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function readEnv(root) {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

export function getPassword(root) {
  if (process.env.SITEHISTORY_PASSWORD) return process.env.SITEHISTORY_PASSWORD;
  const env = readEnv(root);
  if (env.SITEHISTORY_PASSWORD_DPAPI) {
    if (process.platform !== 'win32') throw new Error('SITEHISTORY_PASSWORD_DPAPI can only be decrypted on the Windows account that created it.');
    const script = '$s = ConvertTo-SecureString $env:SH_BLOB; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))';
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, SH_BLOB: env.SITEHISTORY_PASSWORD_DPAPI },
      encoding: 'utf8',
    });
    return out.replace(/\r?\n$/, '');
  }
  throw new Error('No password found. Run: powershell -ExecutionPolicy Bypass -File tools/set-password.ps1');
}
