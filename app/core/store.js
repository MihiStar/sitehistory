// The encrypted catalog (data/index.enc) and page snapshots (data/snapshots/<site>/<version>.enc).

import { encryptJSON, decryptJSON } from './crypto.js';
import { ConflictError } from './backends.js';

export const META_PATH = 'data/meta.json';
export const INDEX_PATH = 'data/index.enc';

export function migrate(index) {
  index.schema ??= 1;
  index.settings ??= {};
  index.settings.disabledAddons ??= [];
  index.interests ??= [];
  index.destinations ??= [];
  index.sites ??= [];
  for (const s of index.sites) {
    s.versions ??= [];
    s.interests ??= [];
    s.manualPrices ??= [];
    s.addonData ??= {};
    s.notes ??= '';
  }
  return index;
}

export class Store {
  constructor(backend, key) {
    this.backend = backend;
    this.key = key;
    this.index = null;
    this.sha = null;
    this.snapCache = new Map();
    this.listeners = new Set();
  }
  get canWrite() {
    return !!this.backend.canWrite;
  }
  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    for (const fn of this.listeners) fn(this.index);
  }
  async load() {
    const f = await this.backend.read(INDEX_PATH);
    if (!f) throw new Error('data/index.enc is missing. Run "npm run init" first.');
    this.index = migrate(await decryptJSON(this.key, f.text));
    this.sha = f.sha;
    this.emit();
    return this.index;
  }
  /**
   * Applies `mutator` to a copy of the catalog and saves it. If another device saved in the
   * meantime, the latest catalog is reloaded and the mutator runs again on top of it.
   */
  async update(mutator, message) {
    if (!this.canWrite) throw new Error('Read-only: connect GitHub in Settings to save.');
    for (let attempt = 0; attempt < 4; attempt++) {
      const draft = structuredClone(this.index);
      const result = await mutator(draft);
      draft.updatedAt = new Date().toISOString();
      try {
        const { sha } = await this.backend.write(INDEX_PATH, await encryptJSON(this.key, draft), this.sha, message);
        this.index = migrate(draft);
        this.sha = sha;
        this.emit();
        return result;
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        await this.load();
      }
    }
    throw new Error('Could not save: the data kept changing on another device. Try again.');
  }
  async writeSnapshot(path, snapshot, message) {
    await this.backend.write(path, await encryptJSON(this.key, snapshot), null, message);
    this.snapCache.set(path, snapshot);
  }
  async readSnapshot(path) {
    if (this.snapCache.has(path)) return this.snapCache.get(path);
    const f = await this.backend.read(path);
    if (!f) throw new Error(`Snapshot not found: ${path}`);
    const snap = await decryptJSON(this.key, f.text);
    this.snapCache.set(path, snap);
    return snap;
  }
}
