// "Check all" (manual): re-open saved pages through the extension and record what changed.
// #/check            → choose pages and start
// #/check?site=<id>  → check just that page (the Check button on a listing)

import { h, money, fmtDate, toast } from '../core/util.js';
import { t } from '../core/i18n.js';
import { bridge, EXPECTED_EXTENSION } from '../core/bridge.js';
import { processResults } from '../core/checker.js';
import { makeFilter, filterChips, matchesFilter } from './components.js';

const PACE = [10000, 20000]; // gentle: 10–20 s between pages
const PREFS = 'sh.check';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const RUN_KEY = 'sh.checkRunInfo';
const ICON = { changed: '★', same: '✓', removed: '⛔', challenge: '⚠', error: '✗', skipped: '–' };

export function extensionStatus() {
  if (!bridge.installed) return h('p', { class: 'warn-box' }, t('chk.noExt'));
  if (bridge.outdated || !bridge.canCheck) {
    return h('p', { class: 'warn-box' }, t('ext.outdated', { have: bridge.version || '?', want: EXPECTED_EXTENSION }));
  }
  return h('p', { class: 'muted small' }, `🧩 ${t('ext.ok', { v: bridge.version })}`);
}

export default {
  sticky: true,
  render(v, { query }) {
    const idx = v.index;
    const single = query.site ? idx.sites.find((s) => s.id === query.site) : null;
    const prefs = loadPrefs();
    const known = (ids) => (ids || []).filter((id) => idx.interests.some((i) => i.id === id));
    const filter = makeFilter(known(prefs.interests), known(prefs.exclude));
    let skipRemoved = prefs.skipRemoved !== false;
    const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify({ interests: [...filter.inc], exclude: [...filter.exc], skipRemoved }));

    let retry = null; // "Re-check these": the sites from the last run that didn't come back cleanly
    const jobs = () => (retry || (single ? [single] : idx.sites.filter((s) => matchesFilter(s, filter, idx) && !(skipRemoved && s.status === 'removed'))))
      .map((s) => ({ siteId: s.id, url: s.url }));
    const ready = () => v.canWrite && bridge.canCheck && !bridge.outdated;

    let running = false;
    let runFull = false;
    const count = h('p', { class: 'muted' });
    const bar = h('progress', { max: 1, value: 0, class: 'chk-bar', hidden: true });
    const status = h('p', { class: 'small' });
    const log = h('ul', { class: 'plain chk-log' });
    const summary = h('div');
    const ext = h('div');
    const last = h('p', { class: 'muted small' }, t('chk.last', { date: fmtDate(idx.settings.lastCheckAll) }));

    const titleOf = (siteId) => idx.sites.find((s) => s.id === siteId)?.title || siteId;

    // Paused on a CAPTCHA: you solve it in the window that popped up.
    const pausedBox = h('div', { class: 'warn-box paused', hidden: true },
      h('strong', null, `⏸ ${t('chk.pausedTitle')}`),
      h('p', { class: 'small' }, t('chk.pausedHint')),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => bridge.checkContinue() }, `▶ ${t('chk.continue')}`),
        h('button', { class: 'btn', onclick: () => bridge.checkSkip() }, `⏭ ${t('chk.skip')}`)));
    const setPaused = (on, siteId) => {
      pausedBox.hidden = !on;
      if (on) status.textContent = t('chk.pausedOn', { title: titleOf(siteId) });
    };

    const start = h('button', { class: 'btn primary', onclick: () => {
      const list = jobs();
      if (!list.length || !ready()) return;
      running = true;
      runFull = !single && !retry;
      // Remembered so results that arrive after a page reload still know which run they belong to.
      localStorage.setItem(RUN_KEY, JSON.stringify(single ? null : { runId: new Date().toISOString(), merge: !!retry }));
      log.replaceChildren();
      summary.replaceChildren();
      Object.assign(bar, { hidden: false, max: list.length, value: 0 });
      status.textContent = t('chk.starting');
      stop.hidden = false;
      update();
      bridge.checkStart(list, PACE);
    } }, `▶ ${single ? t('chk.startOne') : t('chk.start')}`);
    const stop = h('button', { class: 'btn', hidden: true, onclick: () => { bridge.checkStop(); status.textContent = t('chk.stopping'); } }, `■ ${t('chk.stop')}`);

    const update = () => {
      const n = jobs().length;
      count.textContent = single ? '' : t('chk.count', { n, min: Math.max(1, Math.round((n * 18) / 60)) });
      start.disabled = !n || !ready() || running;
      ext.replaceChildren(extensionStatus());
    };

    const done = new Set();
    let busy = false;
    const finish = async (all) => {
      if (busy || !all.some((x) => !done.has(x.id))) return;
      busy = true;
      // Several SiteHistory tabs can receive the same results: only one at a time saves them, and results that
      // another tab (or an earlier attempt) already saved are only confirmed, not saved twice.
      const withLock = (fn) => (navigator.locks ? navigator.locks.request('sh-check-results', fn) : fn());
      await withLock(async () => {
        try {
          if (v.canWrite) await v.store.load(); // newest data, including saves from other tabs
          const isSaved = (x) => {
            const s = v.index.sites.find((y) => y.id === x.siteId);
            return !!(s?.lastCheckedAt && x.checkedAt && s.lastCheckedAt >= x.checkedAt);
          };
          const already = all.filter((x) => !done.has(x.id) && isSaved(x));
          if (already.length) { already.forEach((x) => done.add(x.id)); bridge.ackResults(already.map((x) => x.id)); }
          const items = all.filter((x) => !done.has(x.id));
          if (!items.length) {
            const saved = v.index.settings.lastCheck;
            if (saved?.outcomes?.length) showSummary(saved.outcomes, saved);
            status.textContent = t('chk.finished', { date: fmtDate(new Date().toISOString()) });
            return;
          }
          status.textContent = t('chk.saving', { n: items.length });
          let record = null;
          try { record = JSON.parse(localStorage.getItem(RUN_KEY)); } catch { /* none */ }
          const outcomes = await processResults(v, items, { full: runFull, record });
          items.forEach((x) => done.add(x.id));
          bridge.ackResults(items.map((x) => x.id));
          showSummary(record && v.index.settings.lastCheck ? v.index.settings.lastCheck.outcomes : outcomes, record ? v.index.settings.lastCheck : null);
          status.textContent = t('chk.finished', { date: fmtDate(new Date().toISOString()) });
          last.textContent = t('chk.last', { date: fmtDate(v.index.settings.lastCheckAll) });
        } catch (e) {
          status.textContent = `⚠ ${e.message}`;
          toast(e.message, 'error', 8000);
        } finally {
          busy = false;
        }
      });
    };
    const showSummary = (outcomes, saved = null) => {
      const counts = {};
      outcomes.forEach((o) => { counts[o.kind] = (counts[o.kind] || 0) + 1; });
      summary.replaceChildren(
        saved ? h('h3', null, t('chk.lastResults', { date: fmtDate(saved.updatedAt || saved.at) })) : null,
        h('p', null, ['changed', 'same', 'removed', 'challenge', 'error', 'skipped'].filter((k) => counts[k])
          .map((k) => h('span', { class: `chk-pill ${k}` }, `${ICON[k]} ${t(`chk.k.${k}`)}: ${counts[k]}`))),
        h('ul', { class: 'plain chk-log' }, outcomes.map((o) => h('li', { class: o.kind },
          `${ICON[o.kind]} `,
          h('a', { href: `#/site/${o.siteId}`, target: '_blank', rel: 'noopener' }, titleOf(o.siteId) === o.siteId ? o.title : titleOf(o.siteId)),
          o.recheckedAt ? h('span', { class: 'muted small' }, ` (↻ ${fmtDate(o.recheckedAt)})`) : '',
          o.kind === 'changed' ? changeText(o) : '',
          o.kind === 'removed' ? ` – ${t('chk.removedHint')}` : '',
          o.kind === 'error' ? ` – ${errorText(o.error)}` : ''))),
        retryButton(outcomes),
      );
    };
    const changeText = (o) => [
      o.oldPrice !== o.newPrice ? ` – ${money(o.oldPrice)} → ${money(o.newPrice)} ` : ` – ${t('chk.textChanged')} `,
      o.prevId ? h('a', { class: 'btn tiny', target: '_blank', rel: 'noopener', href: `#/compare/${o.siteId}?a=${o.prevId}&b=${o.versionId}` }, `⇄ ${t('chk.seeDiff')}`) : null,
    ];
    const errorText = (e) => ({ 'no-permission': t('chk.noPermission'), 'other-page': t('chk.otherPage') }[e] || e);
    // After a run: check again just the ones that were gone / failed / skipped (e.g. a missed bot check).
    const retryButton = (outcomes) => {
      const ids = [...new Set(outcomes.filter((o) => ['removed', 'error', 'challenge', 'skipped'].includes(o.kind)).map((o) => o.siteId))];
      const sites = ids.map((id) => v.index.sites.find((s) => s.id === id)).filter(Boolean);
      if (!sites.length || !v.canWrite) return null;
      return h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { retry = sites; start.click(); } }, `↻ ${t('chk.retry', { n: sites.length })}`),
        h('span', { class: 'muted small' }, t('chk.retryHint')));
    };

    const off = bridge.on((ev, data) => {
      if (!location.hash.startsWith('#/check')) { off(); return; }
      if (ev === 'bridge') update();
      if (ev === 'check:busy') { running = true; status.textContent = t('chk.busy'); stop.hidden = false; }
      if (ev === 'check:status') {
        running = !!data?.running;
        stop.hidden = !running;
        if (running) {
          Object.assign(bar, { hidden: false, max: data.total || 1, value: data.done || 0 });
          status.textContent = t('chk.busy');
          setPaused(!!data.paused, data.current?.siteId);
        } else if (data?.queued) bridge.requestResults(); // results from an earlier run
        update();
      }
      if (ev === 'check:progress') {
        bar.value = data.done;
        status.textContent = t('chk.progress', { i: data.done + 1, n: data.total, title: titleOf(data.current.siteId) });
      }
      if (ev === 'check:paused') setPaused(true, data.siteId);
      if (ev === 'check:resumed') { setPaused(false); status.textContent = t('chk.resumed'); }
      if (ev === 'check:item') log.append(h('li', { class: data.error ? 'error' : 'ok' }, `${data.error ? ICON.error : '·'} ${titleOf(data.siteId)}`));
      if (ev === 'check:done') {
        running = false;
        stop.hidden = true;
        setPaused(false);
        bar.value = bar.max;
        bridge.requestResults();
        update();
      }
      if (ev === 'check:results') finish(data);
    });

    bridge.checkStatus();
    update();
    // Show the saved results of the last check (also after reopening the page or on another device).
    if (!single && idx.settings.lastCheck?.outcomes?.length) showSummary(idx.settings.lastCheck.outcomes, idx.settings.lastCheck);
    // The Check button on a listing opens this page with ?site=…: start right away.
    if (single) setTimeout(() => { if (!running && ready()) start.click(); }, 800);

    const skip = h('input', { type: 'checkbox', checked: skipRemoved, onchange: (e) => { skipRemoved = e.target.checked; savePrefs(); update(); } });
    return h('div', { class: 'check-page' },
      h('h1', null, single ? t('chk.titleOne') : t('chk.title')),
      h('section', { class: 'card' },
        single ? h('p', null, h('a', { href: `#/site/${single.id}` }, `← ${single.title}`)) : h('p', { class: 'muted small' }, t('chk.intro')),
        ext,
        v.canWrite ? null : h('p', { class: 'warn-box' }, t('common.readonly')),
        single ? null : [
          h('h3', null, t('chk.which')),
          filterChips(idx, filter, () => { savePrefs(); update(); }),
          h('label', { class: 'check' }, skip, ' ', t('chk.skipRemoved')),
        ],
        count,
        h('div', { class: 'row' }, start, stop),
        bar, status, pausedBox, log, summary,
        single ? null : last),
    );
  },
};
