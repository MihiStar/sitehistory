// Where the (encrypted) data files are read from and written to.
//   StaticBackend  - reads files next to the app (GitHub Pages). Read-only.
//   DevBackend     - local dev server (tools/serve.mjs). Writes to ./data and commits to local git.
//   GitHubBackend  - GitHub Contents API with a fine-grained token. Every save is a git commit.

import { toB64, fromB64, utf8, fromUtf8 } from './crypto.js';

export class ConflictError extends Error {}

export class StaticBackend {
  constructor() {
    this.kind = 'static';
    this.canWrite = false;
  }
  async read(path) {
    const r = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return { text: await r.text(), sha: null };
  }
}

export class DevBackend extends StaticBackend {
  constructor() {
    super();
    this.kind = 'dev';
    this.canWrite = true;
  }
  static async detect() {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return false;
    try {
      const r = await fetch('/__dev/ping', { cache: 'no-store' });
      return r.ok;
    } catch {
      return false;
    }
  }
  async write(path, text, _sha, message) {
    const r = await fetch(`/__dev/write?path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      body: text,
      headers: { 'X-Message': encodeURIComponent(message || 'Update data') },
    });
    if (!r.ok) throw new Error(`Saving ${path} failed: HTTP ${r.status}`);
    return { sha: null };
  }
}

const API = 'https://api.github.com';

const TOKEN_WRITE_HELP = 'The GitHub token can read but not write this repository. On GitHub → Settings → Developer settings → '
  + 'Fine-grained tokens → edit the token: Repository access must include this repository and '
  + 'Repository permissions → Contents must be "Read and write". Then paste the token again in Settings.';

export class GitHubBackend {
  constructor({ owner, repo, branch = 'main', token }) {
    Object.assign(this, { owner, repo, branch, token });
    this.kind = 'github';
    this.canWrite = !!token;
  }
  url(path) {
    return `${API}/repos/${this.owner}/${this.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  }
  headers(accept = 'application/vnd.github+json') {
    const h = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }
  async read(path) {
    const u = `${this.url(path)}?ref=${encodeURIComponent(this.branch)}`;
    const r = await fetch(u, { headers: this.headers(), cache: 'no-store' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub: reading ${path} failed (HTTP ${r.status})`);
    const j = await r.json();
    let text;
    if (j.encoding === 'base64' && j.content) {
      text = fromUtf8(fromB64(j.content.replace(/\s/g, '')));
    } else {
      // Files over 1 MB come without content; fetch them raw.
      const raw = await fetch(u, { headers: this.headers('application/vnd.github.raw+json'), cache: 'no-store' });
      if (!raw.ok) throw new Error(`GitHub: reading ${path} failed (HTTP ${raw.status})`);
      text = await raw.text();
    }
    return { text, sha: j.sha };
  }
  async write(path, text, sha, message) {
    const body = { message: message || `Update ${path}`, content: toB64(utf8(text)), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await fetch(this.url(path), {
      method: 'PUT',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.status === 409 || r.status === 422) throw new ConflictError(`Conflict writing ${path}`);
    if (r.status === 403 || r.status === 404) throw new Error(TOKEN_WRITE_HELP);
    if (!r.ok) throw new Error(`GitHub: saving ${path} failed (HTTP ${r.status}) ${await r.text()}`);
    const j = await r.json();
    return { sha: j.content.sha };
  }
  /**
   * Checks that the token can really write. `permissions.push` on the repo describes the *account*,
   * not a fine-grained token, so we create a tiny unreferenced git blob instead (needs Contents:
   * write, adds no commit, and GitHub garbage-collects it).
   */
  async test() {
    const r = await fetch(`${API}/repos/${this.owner}/${this.repo}`, { headers: this.headers(), cache: 'no-store' });
    if (!r.ok) throw new Error(`GitHub: repository not reachable (HTTP ${r.status}). Check user, repository and that the token includes this repository.`);
    const j = await r.json();
    const w = await fetch(`${API}/repos/${this.owner}/${this.repo}/git/blobs`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'sitehistory write check', encoding: 'utf-8' }),
    });
    if (w.status === 403 || w.status === 404) throw new Error(TOKEN_WRITE_HELP);
    if (!w.ok) throw new Error(`GitHub: write check failed (HTTP ${w.status})`);
    return { canPush: true, private: j.private, defaultBranch: j.default_branch };
  }
}
