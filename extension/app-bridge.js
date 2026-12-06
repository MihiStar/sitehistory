// Runs on the SiteHistory app page only (the configured app address). Passes captured pages and
// "Check all" results to the app. Everything stays in extension storage until the app confirms
// (ack) that it saved it.
(async () => {
  if (!document.querySelector('meta[name="sitehistory-app"]')) return;
  const { appUrl = 'http://localhost:8787/' } = await chrome.storage.sync.get('appUrl');
  const base = appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
  if (!location.href.startsWith(base)) return; // never hand captures to other sites

  const post = (msg) => window.postMessage(msg, location.origin);
  const pending = async () => (await chrome.storage.local.get('pendingCapture')).pendingCapture || null;
  const results = async () => (await chrome.storage.local.get('checkResults')).checkResults || [];
  const version = chrome.runtime.getManifest().version;
  const hello = async () => {
    const { dailyCheck = false } = await chrome.storage.sync.get('dailyCheck');
    post({ type: 'sh:bridge', version, features: ['check'], dailyCheck, queued: (await results()).length });
  };

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || typeof m.type !== 'string') return;
    switch (m.type) {
      case 'sh:hello':
        await hello();
        if (await pending()) post({ type: 'sh:available' });
        break;
      case 'sh:request': {
        const p = await pending();
        if (p) post({ type: 'sh:capture', capture: p });
        break;
      }
      case 'sh:ack': {
        const p = await pending();
        if (p && p.id === m.id) await chrome.storage.local.remove('pendingCapture');
        break;
      }
      case 'sh:checkStart': {
        const r = await chrome.runtime.sendMessage({ type: 'check-start', jobs: m.jobs, pace: m.pace });
        post({ type: 'sh:checkEvent', event: r?.ok ? 'started' : 'busy', data: r });
        break;
      }
      case 'sh:checkStop':
        await chrome.runtime.sendMessage({ type: 'check-stop' });
        break;
      case 'sh:checkStatus': {
        const r = await chrome.runtime.sendMessage({ type: 'check-status' });
        post({ type: 'sh:checkEvent', event: 'status', data: { running: !!r?.running, queued: (await results()).length } });
        break;
      }
      case 'sh:checkResultsRequest':
        post({ type: 'sh:checkResults', items: await results() });
        break;
      case 'sh:checkAck': {
        const ids = new Set(m.ids || []);
        await chrome.storage.local.set({ checkResults: (await results()).filter((x) => !ids.has(x.id)) });
        break;
      }
      case 'sh:setDaily':
        await chrome.storage.sync.set({ dailyCheck: !!m.enabled });
        await hello();
        break;
      default:
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'sitehistory-capture-ready') post({ type: 'sh:available' });
    if (msg?.type === 'sitehistory-check') post({ type: 'sh:checkEvent', event: msg.event, data: msg.data });
  });

  await hello();
  if (await pending()) post({ type: 'sh:available' });
})();
