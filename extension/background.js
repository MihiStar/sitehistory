// "Check all": opens each saved page in your own browser (a minimised window), one at a time at a
// gentle pace, captures it like the Save button does, and queues the result for the app, which
// decides whether it is a new version. If a "verify you are human" page appears the run stops –
// it is never bypassed; open the page yourself, then run again.

import { getAppUrl } from './common.js';

const state = { running: false, cancel: false, appTabId: null, autoTabId: null };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function grab() {
  const challenge = /^(just a moment|egy pillanat|attention required|checking your browser|one more step)/i.test(document.title)
    || !!document.querySelector('#challenge-form, #cf-challenge-running, .cf-turnstile-wrapper');
  return { url: location.href, title: document.title, html: `<!DOCTYPE html>\n${document.documentElement.outerHTML}`, challenge };
}

function waitForLoad(tabId, timeout = 45000) {
  return new Promise((resolve) => {
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve(ok);
    };
    const onUpdated = (id, info) => { if (id === tabId && info.status === 'complete') done(true); };
    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(() => done(false), timeout);
  });
}

async function notify(event, data) {
  if (state.appTabId == null) return;
  try {
    await chrome.tabs.sendMessage(state.appTabId, { type: 'sitehistory-check', event, data });
  } catch { /* app tab closed – results stay queued */ }
}

async function queueResult(item) {
  const { checkResults = [] } = await chrome.storage.local.get('checkResults');
  checkResults.push(item);
  await chrome.storage.local.set({ checkResults });
}

async function hasPermission(url) {
  try {
    return await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] });
  } catch {
    return false;
  }
}

async function run(jobs, pace) {
  state.running = true;
  state.cancel = false;
  const [minMs, maxMs] = pace || [10000, 20000];
  let win = null;
  let stopReason = null;
  try {
    for (let i = 0; i < jobs.length; i++) {
      if (state.cancel) { stopReason = 'stopped'; break; }
      const job = jobs[i];
      await notify('progress', { done: i, total: jobs.length, current: job });
      let item = { id: crypto.randomUUID(), siteId: job.siteId, requestedUrl: job.url, checkedAt: new Date().toISOString() };
      if (!(await hasPermission(job.url))) {
        item.error = 'no-permission';
      } else {
        try {
          if (!win) {
            win = await chrome.windows.create({ url: job.url, focused: false, state: 'minimized' });
          } else {
            await chrome.tabs.update(win.tabs[0].id, { url: job.url });
          }
          const tabId = win.tabs[0].id;
          const loaded = await waitForLoad(tabId);
          await sleep(2500); // let late content settle
          const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: grab });
          if (!loaded && !result?.html) throw new Error('timeout');
          item = { ...item, ...result, source: 'check' };
        } catch (e) {
          item.error = String(e.message || e);
        }
      }
      await queueResult(item);
      await notify('item', { siteId: item.siteId, url: job.url, error: item.error || null, challenge: !!item.challenge });
      if (item.challenge) { stopReason = 'challenge'; break; }
      if (i < jobs.length - 1) await sleep(minMs + Math.random() * (maxMs - minMs));
    }
  } finally {
    if (win) chrome.windows.remove(win.id).catch(() => {});
    state.running = false;
    await chrome.storage.local.set({ lastCheckRun: new Date().toISOString() });
    await notify('done', { stopReason });
    if (state.autoTabId != null && state.autoTabId === state.appTabId && !stopReason) {
      const id = state.autoTabId;
      state.autoTabId = null;
      setTimeout(() => chrome.tabs.remove(id).catch(() => {}), 15000);
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'check-start') {
    if (state.running) sendResponse({ ok: false, reason: 'running' });
    else {
      state.appTabId = sender.tab?.id ?? null;
      run(msg.jobs || [], msg.pace);
      sendResponse({ ok: true });
    }
  } else if (msg?.type === 'check-stop') {
    state.cancel = true;
    sendResponse({ ok: true });
  } else if (msg?.type === 'check-status') {
    sendResponse({ running: state.running });
  }
  return false;
});

// Daily check: once an hour, if enabled and the last automatic run is ~a day old, open the app's
// check page in the background. The app only starts if this device is unlocked and in updater mode.
async function maybeDaily() {
  const { dailyCheck = false } = await chrome.storage.sync.get('dailyCheck');
  if (!dailyCheck || state.running) return;
  const { lastAutoCheck } = await chrome.storage.local.get('lastAutoCheck');
  if (lastAutoCheck && Date.now() - new Date(lastAutoCheck).getTime() < 23 * 3600 * 1000) return;
  await chrome.storage.local.set({ lastAutoCheck: new Date().toISOString() });
  const tab = await chrome.tabs.create({ url: `${await getAppUrl()}#/check?auto=1`, active: false });
  state.autoTabId = tab.id;
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('sh-daily', { periodInMinutes: 60, delayInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('sh-daily', { periodInMinutes: 60, delayInMinutes: 2 });
});
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'sh-daily') maybeDaily(); });
