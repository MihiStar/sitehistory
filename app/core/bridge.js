// Talks to the SiteHistory browser extension (extension/app-bridge.js) through window.postMessage.
// The extension keeps captured pages and "Check all" results until the app confirms (ack) them.

/** The extension version this app was built for. Bump together with extension/manifest.json. */
export const EXPECTED_EXTENSION = '1.3.2';

const vnum = (v) => (v || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0);

let pending = null;
let helloAt = 0; // when the extension last introduced itself (only happens while a page loads)
const STARTUP_MS = 3000;
const listeners = new Set();
const post = (msg) => window.postMessage(msg, location.origin);

export const bridge = {
  installed: false,
  version: null,
  canCheck: false,
  queued: 0,
  /** A captured page is waiting in the extension to be saved or discarded. */
  waiting: false,
  /** True when an extension is installed but older than this app expects. */
  get outdated() { return this.installed && vnum(this.version) < vnum(EXPECTED_EXTENSION); },
  peek: () => pending,
  on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  request() {
    this.waiting = false; // set again if the extension really has a page (it may be saved in another tab)
    emit('waiting');
    post({ type: 'sh:request' });
  },
  ack(id) {
    if (pending?.id === id) pending = null;
    this.waiting = false;
    emit('waiting');
    if (id) post({ type: 'sh:ack', id });
  },
  // Check all
  checkStart: (jobs, pace) => post({ type: 'sh:checkStart', jobs, pace }),
  checkStop: () => post({ type: 'sh:checkStop' }),
  checkContinue: () => post({ type: 'sh:checkContinue' }),
  checkSkip: () => post({ type: 'sh:checkSkip' }),
  checkStatus: () => post({ type: 'sh:checkStatus' }),
  requestResults: () => post({ type: 'sh:checkResultsRequest' }),
  ackResults: (ids) => post({ type: 'sh:checkAck', ids }),
};

const emit = (ev, data) => listeners.forEach((fn) => fn(ev, data));

export function initBridge() {
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'sh:bridge') {
      helloAt = Date.now();
      Object.assign(bridge, {
        installed: true,
        version: m.version || null,
        canCheck: (m.features || []).includes('check'),
        queued: m.queued || 0,
      });
      emit('bridge');
    } else if (m.type === 'sh:available') {
      bridge.installed = true;
      bridge.waiting = true;
      emit('waiting');
      // "Save this page" was just clicked → go to Add page. But the extension also reports a waiting page whenever
      // a tab loads (right after introducing itself); then stay on the page that was opened, the header shows a badge.
      const atStartup = Date.now() - helloAt < STARTUP_MS;
      if (!atStartup && !location.hash.startsWith('#/capture')) location.hash = '#/capture';
      emit('available');
    } else if (m.type === 'sh:capture' && typeof m.capture?.html === 'string') {
      pending = m.capture;
      bridge.waiting = true;
      emit('waiting');
      emit('capture');
    } else if (m.type === 'sh:checkEvent') {
      emit(`check:${m.event}`, m.data);
    } else if (m.type === 'sh:checkResults' && Array.isArray(m.items)) {
      emit('check:results', m.items);
    }
  });
  post({ type: 'sh:hello' });
}
