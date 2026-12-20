import { t, getLang, setLang } from './core/i18n.js';
import { h, toast } from './core/util.js';
import { StaticBackend, DevBackend, GitHubBackend } from './core/backends.js';
import { Store, META_PATH } from './core/store.js';
import { unlock, checkKey, sha256Hex, randomB64 } from './core/crypto.js';
import { rememberKey, recallKey, forgetKey, loadConnection, saveConnection } from './core/keystore.js';
import { initBridge, bridge, EXPECTED_EXTENSION } from './core/bridge.js';
import { enrichers } from './addons/index.js';
import { routes } from './views/index.js';

const root = document.getElementById('app');

const app = {
  meta: null,
  key: null,
  store: null,
  conn: null,
  mode: 'static',

  async pickBackend() {
    if (await DevBackend.detect()) { this.mode = 'dev'; return new DevBackend(); }
    if (this.conn?.token) { this.mode = 'github'; return new GitHubBackend(this.conn); }
    this.mode = 'static';
    return new StaticBackend();
  },

  async setConnection(conn) {
    this.conn = conn;
    await saveConnection(this.key, this.meta.kdf.salt, conn);
    this.store.backend = await this.pickBackend();
    await this.store.load();
    render();
  },

  async lock() {
    await forgetKey(this.meta.kdf.salt);
    localStorage.removeItem(this.updaterKey());
    location.reload();
  },

  // Viewer / updater. The updater code only decides what is shown; saving still needs a GitHub
  // token. The code is stored as a salted hash inside the encrypted index.
  updaterKey() {
    return `sh.updater.${this.meta.kdf.salt}`;
  },
  get updater() {
    const cfg = this.store?.index?.settings?.updater;
    return !cfg || localStorage.getItem(this.updaterKey()) === cfg.hash;
  },
  async enterUpdater(code) {
    const cfg = this.store.index.settings.updater;
    if (!cfg) return true;
    const hash = await sha256Hex(`${cfg.salt}:${code}`);
    if (hash !== cfg.hash) return false;
    localStorage.setItem(this.updaterKey(), hash);
    render();
    return true;
  },
  leaveUpdater() {
    localStorage.removeItem(this.updaterKey());
    location.hash = '#/';
    render();
  },
  async setUpdaterCode(code) {
    const salt = randomB64(16);
    const hash = await sha256Hex(`${salt}:${code}`);
    localStorage.setItem(this.updaterKey(), hash);
    await this.store.update((idx) => { idx.settings.updater = { salt, hash }; }, 'Change updater code');
  },

  updateSite(id, fn, message) {
    return this.store.update((idx) => {
      const s = idx.sites.find((x) => x.id === id);
      if (!s) throw new Error('Site not found');
      return fn(s, idx);
    }, message);
  },

  /** Runs enricher addons (routes, transit, …) for one site and stores their results. */
  async enrichSite(id, { force = false } = {}) {
    for (const addon of enrichers(this.store.index)) {
      const site = this.store.index.sites.find((s) => s.id === id);
      if (!site?.location) return;
      const result = await addon.enrich(site, { index: this.store.index, force });
      if (!result) continue;
      if (!this.store.canWrite) {
        site.addonData[addon.id] = result; // show it, but it can't be saved
        this.store.emit();
        continue;
      }
      await this.updateSite(id, (s) => {
        // The pin may have moved while this was running; then these results are outdated.
        if (result.from && (s.location?.lat !== result.from.lat || s.location?.lng !== result.from.lng)) return;
        const trips = s.addonData[addon.id]?.trips;
        s.addonData[addon.id] = { ...result, trips: trips || result.trips || {} };
      }, `${addon.id}: ${site.title}`);
    }
  },
};

function viewCtx() {
  return {
    app,
    get index() { return app.store.index; },
    store: app.store,
    mode: app.mode,
    updater: app.updater,
    canWrite: app.store.canWrite && app.updater,
    nav: (hash) => { location.hash = hash; },
    rerender: render,
    updateSite: (...a) => app.updateSite(...a),
    enrichSite: (...a) => app.enrichSite(...a),
  };
}

function langToggle(after) {
  return h('button', { class: 'btn ghost lang', title: t('lang.switch'), onclick: () => { setLang(getLang() === 'en' ? 'hu' : 'en'); after(); } },
    getLang() === 'en' ? 'HU' : 'EN');
}

function header(active) {
  const updater = app.updater;
  const nav = [['sites', 'nav.sites'], ['table', 'nav.table'], ['map', 'nav.map'], updater ? ['capture', 'nav.add'] : null, updater ? ['check', 'nav.check'] : null, ['settings', 'nav.settings']].filter(Boolean);
  const badge = { dev: 'ok', github: 'ok', static: 'warn' }[app.mode];
  const current = nav.find(([id]) => id === active) || nav[0];
  // Phones: a ☰ button with a dropdown instead of the menu row (see .mnav in styles.css).
  const mobileMenu = h('details', { class: 'mnav' },
    h('summary', { 'aria-label': t('nav.menu') }, h('span', { class: 'mnav-current' }, t(current[1])), h('span', { class: 'mnav-icon' }, '☰')),
    h('div', { class: 'mnav-panel', onclick: (e) => { if (e.target.closest('a,button')) mobileMenu.open = false; } },
      nav.map(([id, k]) => h('a', { href: `#/${id}`, class: active === id ? 'active' : '' }, t(k))),
      h('hr'),
      h('button', { class: 'btn ghost', onclick: () => { setLang(getLang() === 'en' ? 'hu' : 'en'); render(); } }, `🌐 ${getLang() === 'en' ? 'Magyar' : 'English'}`),
      h('button', { class: 'btn ghost', onclick: () => app.lock() }, `🔒 ${t('lock.title')}`)));
  return h('header', { class: 'top' },
    h('a', { class: 'brand', href: '#/' }, '🏠', h('span', { class: 'wide-only' }, ' SiteHistory')),
    h('nav', { class: 'desk-nav' }, nav.map(([id, k]) => h('a', { href: `#/${id}`, class: active === id ? 'active' : '' }, t(k)))),
    h('span', { class: 'spacer' }),
    updater
      ? h('a', { class: `badge ${badge}`, href: '#/settings', title: t(`mode.${app.mode}.hint`) }, '✏️', h('span', { class: 'wide-only' }, ` ${t(`mode.${app.mode}`)}`))
      : h('a', { class: 'badge view', href: '#/settings', title: t('role.viewerHint') }, '👁', h('span', { class: 'wide-only' }, ` ${t('role.viewer')}`)),
    extSlot(),
    h('span', { class: 'desk-only' }, langToggle(render)),
    h('button', { class: 'btn ghost desk-only', title: t('lock.title'), onclick: () => app.lock() }, '🔒'),
    mobileMenu);
}

/** Header badges from the extension (updaters only): a captured page waiting to be saved, outdated version. */
function extSlot() {
  const slot = h('span', { class: 'ext-slot' });
  const waiting = () => (app.updater && bridge.waiting && !location.hash.startsWith('#/capture')
    ? [h('a', { class: 'badge warn', href: '#/capture', title: t('ext.waitingHint') }, '📥', h('span', { class: 'wide-only' }, ` ${t('ext.waiting')}`))]
    : []);
  const fill = () => slot.replaceChildren(...waiting(), ...(app.updater && bridge.outdated
    ? [h('a', { class: 'badge warn', href: '#/check', title: t('ext.outdated', { have: bridge.version || '?', want: EXPECTED_EXTENSION }) },
      `🧩 ${t('ext.badge', { v: bridge.version || '?' })}`)]
    : []));
  fill();
  const off = bridge.on((ev) => { if (!slot.isConnected) off(); else if (ev === 'bridge' || ev === 'waiting') fill(); });
  return slot;
}

let currentRoute = null;
let renderSeq = 0;

async function render() {
  const seq = ++renderSeq;
  const raw = location.hash.slice(1) || '/';
  const [pathPart, qs = ''] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  let name = routes[parts[0]] ? parts[0] : 'sites';
  if ((name === 'capture' || name === 'check') && !app.updater) name = 'sites'; // updaters only
  const route = routes[name];
  currentRoute = route;
  const main = h('main', { class: 'main' }, h('p', { class: 'muted' }, t('common.loading')));
  root.replaceChildren(header(name), main);
  try {
    const node = await route.render(viewCtx(), {
      args: parts.slice(1).map(decodeURIComponent),
      query: Object.fromEntries(new URLSearchParams(qs)),
    });
    if (seq === renderSeq) main.replaceChildren(node);
  } catch (e) {
    console.error(e);
    if (seq === renderSeq) main.replaceChildren(h('div', { class: 'card error' }, String(e.message || e)));
  }
}

function fatal(msg) {
  root.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'card unlock' },
    h('h1', null, '🏠 SiteHistory'), h('p', { class: 'error' }, msg), h('p', { class: 'muted small' }, t('boot.help')))));
}

function showUnlock() {
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: t('unlock.password'), required: true });
  const remember = h('input', { type: 'checkbox' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, t('unlock.button'));
  const msg = h('p', { class: 'error' });
  const form = h('form', {
    class: 'card unlock',
    onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = t('unlock.working');
      const key = await unlock(pw.value, app.meta);
      if (!key) {
        btn.disabled = false;
        btn.textContent = t('unlock.button');
        msg.textContent = t('unlock.wrong');
        pw.select();
        return;
      }
      if (remember.checked) await rememberKey(app.meta.kdf.salt, key);
      start(key);
    },
  },
  h('div', { class: 'row' }, h('h1', null, '🏠 SiteHistory'), h('span', { class: 'spacer' }), langToggle(showUnlock)),
  h('p', { class: 'muted' }, t('unlock.intro')),
  pw,
  h('label', { class: 'check' }, remember, ' ', t('unlock.remember')),
  btn,
  msg);
  root.replaceChildren(h('div', { class: 'center' }, form));
  pw.focus();
}

async function start(key) {
  app.key = key;
  app.conn = await loadConnection(key, app.meta.kdf.salt);
  app.store = new Store(await app.pickBackend(), key);
  try {
    await app.store.load();
  } catch (e) {
    return fatal(e.message);
  }
  app.store.on(() => { if (!currentRoute?.sticky) render(); });
  window.addEventListener('hashchange', render);
  render();
}

async function boot() {
  initBridge();
  root.replaceChildren(h('p', { class: 'center muted' }, t('common.loading')));
  let metaFile;
  try {
    metaFile = await new StaticBackend().read(META_PATH);
  } catch (e) {
    return fatal(e.message);
  }
  if (!metaFile) return fatal(t('boot.noData'));
  app.meta = JSON.parse(metaFile.text);
  const remembered = await recallKey(app.meta.kdf.salt);
  if (remembered && (await checkKey(remembered, app.meta))) return start(remembered);
  showUnlock();
}

window.addEventListener('unhandledrejection', (e) => toast(String(e.reason?.message || e.reason), 'error'));
boot();
