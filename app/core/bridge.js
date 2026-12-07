// Talks to the SiteHistory browser extension (extension/app-bridge.js) through window.postMessage.
// The extension keeps captured pages and "Check all" results until the app confirms (ack) them.

/** The extension version this app was built for. Bump together with extension/manifest.json. */
export const EXPECTED_EXTENSION = '1.3.1';

const vnum = (v) => (v || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0);

let pending = null;
const listeners = new Set();
const post = (msg) => window.postMessage(msg, location.origin);

export const bridge = {
  installed: false,
  version: null,
  canCheck: false,
  queued: 0,
  /** True when an extension is installed but older than this app expects. */
  get outdated() { return this.installed && vnum(this.version) < vnum(EXPECTED_EXTENSION); },
  peek: () => pending,
  on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  request: () => post({ type: 'sh:request' }),
  ack(id) {
    if (pending?.id === id) pending = null;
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
      Object.assign(bridge, {
        installed: true,
        version: m.version || null,
        canCheck: (m.features || []).includes('check'),
        queued: m.queued || 0,
      });
      emit('bridge');
    } else if (m.type === 'sh:available') {
      bridge.installed = true;
      if (!location.hash.startsWith('#/capture')) location.hash = '#/capture';
      emit('available');
    } else if (m.type === 'sh:capture' && typeof m.capture?.html === 'string') {
      pending = m.capture;
      emit('capture');
    } else if (m.type === 'sh:checkEvent') {
      emit(`check:${m.event}`, m.data);
    } else if (m.type === 'sh:checkResults' && Array.isArray(m.items)) {
      emit('check:results', m.items);
    }
  });
  post({ type: 'sh:hello' });
}
