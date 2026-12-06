// Runs on the SiteHistory app page only (the configured app address) and passes the captured page
// to it. The capture stays in extension storage until the app confirms it was saved or discarded.
(async () => {
  if (!document.querySelector('meta[name="sitehistory-app"]')) return;
  const { appUrl = 'http://localhost:8787/' } = await chrome.storage.sync.get('appUrl');
  const base = appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
  if (!location.href.startsWith(base)) return; // never hand captures to other sites

  const post = (msg) => window.postMessage(msg, location.origin);
  const pending = async () => (await chrome.storage.local.get('pendingCapture')).pendingCapture || null;
  const version = chrome.runtime.getManifest().version;

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'sh:hello') {
      post({ type: 'sh:bridge', version });
      if (await pending()) post({ type: 'sh:available' });
    } else if (m.type === 'sh:request') {
      const p = await pending();
      if (p) post({ type: 'sh:capture', capture: p });
    } else if (m.type === 'sh:ack') {
      const p = await pending();
      if (p && p.id === m.id) await chrome.storage.local.remove('pendingCapture');
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'sitehistory-capture-ready') post({ type: 'sh:available' });
  });

  post({ type: 'sh:bridge', version });
  if (await pending()) post({ type: 'sh:available' });
})();
