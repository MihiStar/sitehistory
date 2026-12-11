// Captures the current page exactly as the browser shows it, then hands it to the SiteHistory app
// (which encrypts and saves it). Nothing is sent anywhere else.
import { api, getAppUrl } from './common.js';

const $ = (s) => document.querySelector(s);
const status = (msg) => { $('#status').textContent = msg; };

async function save(tab, appUrl) {
  const btn = $('#save');
  btn.disabled = true;
  status('Capturing…');
  try {
    if (!/^https?:/.test(tab.url || '')) throw new Error('Only web pages can be saved.');
    if (tab.url.startsWith(appUrl)) throw new Error('This is the SiteHistory app itself.');
    const [{ result }] = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ url: location.href, title: document.title, html: `<!DOCTYPE html>\n${document.documentElement.outerHTML}` }),
    });
    const capture = { ...result, id: crypto.randomUUID(), capturedAt: new Date().toISOString(), source: 'extension' };
    await api.storage.local.set({ pendingCapture: capture });

    const tabs = await api.tabs.query({});
    const appTab = tabs.find((t) => t.url && t.url.startsWith(appUrl));
    if (appTab) {
      await api.tabs.update(appTab.id, { active: true });
      await api.windows.update(appTab.windowId, { focused: true });
      try {
        await api.tabs.sendMessage(appTab.id, { type: 'sitehistory-capture-ready' });
      } catch {
        await api.tabs.reload(appTab.id);
      }
    } else {
      await api.tabs.create({ url: `${appUrl}#/capture` });
    }
    status(`Captured ${Math.round(capture.html.length / 1024)} KB – confirm it in the app.`);
  } catch (e) {
    status(`Error: ${e.message}`);
    btn.disabled = false;
  }
}

/** Switches to an open SiteHistory tab, or opens the app's start page. */
async function openApp(appUrl) {
  const appTab = (await api.tabs.query({})).find((t) => t.url && t.url.startsWith(appUrl));
  if (appTab) {
    await api.tabs.update(appTab.id, { active: true });
    await api.windows.update(appTab.windowId, { focused: true });
  } else {
    await api.tabs.create({ url: appUrl });
  }
  window.close();
}

(async () => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const appUrl = await getAppUrl();
  $('#ver').textContent = `v${api.runtime.getManifest().version}`;
  $('#title').textContent = tab?.title || '';
  $('#app').textContent = appUrl;
  $('#save').addEventListener('click', () => save(tab, appUrl));
  $('#open').addEventListener('click', () => openApp(appUrl));
})();
