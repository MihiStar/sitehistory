// "Check all" (manual): opens each saved page in a minimised window of your own browser, one at a
// time at a gentle pace, captures it like the Save button does, and queues the result for the app.
//
// If a "verify you are human" page (CAPTCHA) appears, the run PAUSES: the window comes to the front
// and you solve it yourself. When the real page has loaded, the run captures it and continues.
// Nothing is ever solved or bypassed automatically.
//
// Chrome may stop this background script while it waits, so the run's state lives in
// api.storage and every step is driven by events (page loaded, message from the app).

import { api } from './common.js';

const RUN = 'checkRun';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function grab() {
  // Only the full-page Cloudflare check counts; small CAPTCHA widgets inside a listing do not.
  const challenge = /^(just a moment|egy pillanat|attention required|checking your browser|one more step)/i.test(document.title)
    || !!document.querySelector('#challenge-form, #cf-challenge-running, #challenge-stage');
  return { url: location.href, title: document.title, html: `<!DOCTYPE html>\n${document.documentElement.outerHTML}`, challenge };
}

const getRun = async () => (await api.storage.local.get(RUN))[RUN] || null;
const setRun = (run) => (run ? api.storage.local.set({ [RUN]: run }) : api.storage.local.remove(RUN));

async function notify(run, event, data) {
  if (run?.appTabId == null) return;
  try {
    await api.tabs.sendMessage(run.appTabId, { type: 'sitehistory-check', event, data });
  } catch { /* app tab closed – results stay queued */ }
}

async function queueResult(item) {
  const { checkResults = [] } = await api.storage.local.get('checkResults');
  checkResults.push(item);
  await api.storage.local.set({ checkResults });
}

async function hasPermission(url) {
  // Match patterns can't contain a port, so use scheme + host only.
  try { const u = new URL(url); return await api.permissions.contains({ origins: [`${u.protocol}//${u.hostname}/*`] }); } catch { return false; }
}

const sameSite = (a, b) => { try { return new URL(a).hostname.replace(/^www\./, '') === new URL(b).hostname.replace(/^www\./, ''); } catch { return false; } };

/** A minimised window for checking (browsers differ in which window options they accept). */
async function createCheckWindow(url) {
  for (const opts of [{ url, focused: false, state: 'minimized' }, { url, state: 'minimized' }, { url, focused: false }]) {
    try { return await api.windows.create(opts); } catch { /* try the next combination */ }
  }
  return api.windows.create({ url });
}

/** Opens job number run.index (or finishes). */
async function openCurrent(run) {
  if (run.index >= run.jobs.length) return finish(run, null);
  const job = run.jobs[run.index];
  await notify(run, 'progress', { done: run.index, total: run.jobs.length, current: job });
  if (!(await hasPermission(job.url))) {
    await record(run, { error: 'no-permission' });
    return next(run, false);
  }
  try {
    if (run.windowId != null) {
      try { await api.tabs.update(run.tabId, { url: job.url }); } catch { run.windowId = null; }
    }
    if (run.windowId == null) {
      const win = await createCheckWindow(job.url);
      run.windowId = win.id;
      run.tabId = win.tabs[0].id;
    }
    run.loadingSince = Date.now();
    run.opened = run.index; // the page now loading belongs to this job
    await setRun(run);
  } catch (e) {
    await record(run, { error: String(e.message || e) });
    await next(run, false);
  }
}

async function record(run, data) {
  const job = run.jobs[run.index];
  const item = { id: crypto.randomUUID(), siteId: job.siteId, requestedUrl: job.url, checkedAt: new Date().toISOString(), source: 'check', ...data };
  await queueResult(item);
  await notify(run, 'item', { siteId: job.siteId, url: job.url, error: item.error || null, challenge: false });
}

async function next(run, wait = true) {
  run.index += 1;
  await setRun(run);
  if (run.index < run.jobs.length && wait) {
    const [minMs, maxMs] = run.pace || [10000, 20000];
    await sleep(minMs + Math.random() * (maxMs - minMs));
    const fresh = await getRun();
    if (!fresh || fresh.id !== run.id || fresh.cancel) return fresh?.cancel ? finish(fresh, 'stopped') : undefined;
    return openCurrent(fresh);
  }
  return openCurrent(run);
}

async function finish(run, stopReason) {
  if (run.windowId != null) api.windows.remove(run.windowId).catch(() => {});
  api.action.setBadgeText({ text: '' });
  await setRun(null);
  await api.storage.local.set({ lastCheckRun: new Date().toISOString() });
  await notify(run, 'done', { stopReason, single: run.jobs.length === 1 });
}

async function pause(run) {
  run.paused = true;
  await setRun(run);
  api.action.setBadgeBackgroundColor({ color: '#e8590c' });
  api.action.setBadgeText({ text: '!' });
  await api.windows.update(run.windowId, { state: 'normal', focused: true }).catch(() => {});
  api.notifications?.create('sh-captcha', {
    type: 'basic',
    iconUrl: 'icon128.png',
    title: 'SiteHistory – check paused',
    message: 'The website wants to verify you are human. Solve it in the window that just opened; the check continues by itself.',
    priority: 2,
  });
  const job = run.jobs[run.index];
  await notify(run, 'paused', { siteId: job.siteId, url: job.url });
}

async function resumeWindow(run) {
  run.paused = false;
  api.action.setBadgeText({ text: '' });
  api.notifications?.clear('sh-captcha');
  await api.windows.update(run.windowId, { state: 'minimized' }).catch(() => {});
  await notify(run, 'resumed', {});
}

/** The check tab finished loading: capture it (or pause on a CAPTCHA). */
async function onLoaded(tabId) {
  let run = await getRun();
  // Pages can report "loaded" more than once. Only capture for the job whose page we opened, once;
  // otherwise a late second event would save the previous listing under the next listing's name.
  if (!run || run.tabId !== tabId || run.capturing || run.opened !== run.index) return;
  run.capturing = true;
  await setRun(run);
  try {
    await sleep(2500); // let late content (and Cloudflare's silent check) settle
    run = await getRun();
    if (!run || run.tabId !== tabId || run.opened !== run.index) return;
    const job = run.jobs[run.index];
    const [{ result }] = await api.scripting.executeScript({ target: { tabId }, func: grab });
    if (result.challenge) {
      if (!run.paused) await pause(run);
      return;
    }
    if (!sameSite(result.url, job.url)) return; // you navigated somewhere else in the window – keep waiting
    if (run.paused) await resumeWindow(run);
    await record(run, result);
    run.opened = null;
    run.capturing = false;
    await setRun(run);
    await next(run);
  } catch (e) {
    const fresh = await getRun();
    if (fresh) {
      fresh.capturing = false;
      await setRun(fresh);
      if (!fresh.paused) { await record(fresh, { error: String(e.message || e) }); await next(fresh, false); }
    }
  } finally {
    const fresh = await getRun();
    if (fresh?.capturing) { fresh.capturing = false; await setRun(fresh); }
  }
}

api.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'complete') onLoaded(tabId); });
api.windows.onRemoved.addListener(async (windowId) => {
  const run = await getRun();
  if (run?.windowId === windowId) { run.windowId = null; run.tabId = null; await setRun(run); }
});
api.notifications?.onClicked.addListener(async () => {
  const run = await getRun();
  if (run?.windowId != null) api.windows.update(run.windowId, { state: 'normal', focused: true });
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const run = await getRun();
    switch (msg?.type) {
      case 'check-start': {
        if (run) return sendResponse({ ok: false, reason: 'running' });
        const fresh = { id: crypto.randomUUID(), jobs: msg.jobs || [], index: 0, pace: msg.pace, appTabId: sender.tab?.id ?? null, windowId: null, tabId: null, paused: false };
        await setRun(fresh);
        sendResponse({ ok: true });
        return openCurrent(fresh);
      }
      case 'check-status': {
        if (run && sender.tab?.id != null) { run.appTabId = sender.tab.id; await setRun(run); }
        return sendResponse({ running: !!run, paused: !!run?.paused, current: run ? run.jobs[run.index] : null, done: run?.index ?? 0, total: run?.jobs.length ?? 0 });
      }
      case 'check-continue': {
        // After solving a CAPTCHA (if it didn't continue by itself), or if a run got stuck.
        if (!run) return sendResponse({ ok: false });
        sendResponse({ ok: true });
        if (run.tabId != null) { try { await api.tabs.get(run.tabId); return onLoaded(run.tabId); } catch { /* window closed */ } }
        run.windowId = null;
        run.tabId = null;
        return openCurrent(run);
      }
      case 'check-skip': {
        if (!run) return sendResponse({ ok: false });
        sendResponse({ ok: true });
        if (run.paused) await resumeWindow(run);
        await record(run, { error: 'skipped' });
        return next(run, false);
      }
      case 'check-stop': {
        sendResponse({ ok: true });
        if (run) return finish(run, 'stopped');
        return undefined;
      }
      default:
        return sendResponse({});
    }
  })();
  return true; // async sendResponse
});

