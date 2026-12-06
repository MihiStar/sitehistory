// Captures the current page exactly as the browser shows it, then hands it to the SiteHistory app
// (which encrypts and saves it). Nothing is sent anywhere else.
import { getAppUrl } from './common.js';

const $ = (s) => document.querySelector(s);
const status = (msg) => { $('#status').textContent = msg; };

async function save(tab, appUrl) {
  const btn = $('#save');
  btn.disabled = true;
  status('Capturing…');
  try {
    if (!/^https?:/.test(tab.url || '')) throw new Error('Only web pages can be saved.');
    if (tab.url.startsWith(appUrl)) throw new Error('This is the SiteHistory app itself.');
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ url: location.href, title: document.title, html: `<!DOCTYPE html>\n${document.documentElement.outerHTML}` }),
    });
    const capture = { ...result, id: crypto.randomUUID(), capturedAt: new Date().toISOString(), source: 'extension' };
    await chrome.storage.local.set({ pendingCapture: capture });

    const tabs = await chrome.tabs.query({});
    const appTab = tabs.find((t) => t.url && t.url.startsWith(appUrl));
    if (appTab) {
      await chrome.tabs.update(appTab.id, { active: true });
      await chrome.windows.update(appTab.windowId, { focused: true });
      try {
        await chrome.tabs.sendMessage(appTab.id, { type: 'sitehistory-capture-ready' });
      } catch {
        await chrome.tabs.reload(appTab.id);
      }
    } else {
      await chrome.tabs.create({ url: `${appUrl}#/capture` });
    }
    status(`Captured ${Math.round(capture.html.length / 1024)} KB – confirm it in the app.`);
  } catch (e) {
    status(`Error: ${e.message}`);
    btn.disabled = false;
  }
}

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const appUrl = await getAppUrl();
  $('#ver').textContent = `v${chrome.runtime.getManifest().version}`;
  $('#title').textContent = tab?.title || '';
  $('#app').textContent = appUrl;
  $('#save').addEventListener('click', () => save(tab, appUrl));
})();
