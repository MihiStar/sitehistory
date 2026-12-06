// Talks to the SiteHistory browser extension (extension/app-bridge.js) through window.postMessage.
// The extension keeps a captured page until the app confirms (ack) that it was saved or discarded.

let pending = null;
const listeners = new Set();
const post = (msg) => window.postMessage(msg, location.origin);

export const bridge = {
  installed: false,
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
};

const emit = (ev) => listeners.forEach((fn) => fn(ev));

export function initBridge() {
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'sh:bridge') {
      bridge.installed = true;
      emit('bridge');
    } else if (m.type === 'sh:available') {
      bridge.installed = true;
      if (!location.hash.startsWith('#/capture')) location.hash = '#/capture';
      emit('available');
    } else if (m.type === 'sh:capture' && typeof m.capture?.html === 'string') {
      pending = m.capture;
      emit('capture');
    }
  });
  post({ type: 'sh:hello' });
}
