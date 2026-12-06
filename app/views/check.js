// "Check all": re-open saved pages through the extension and record what changed.

import { h, money, fmtDate, toast } from '../core/util.js';
import { t } from '../core/i18n.js';
import { bridge } from '../core/bridge.js';
import { processResults } from '../core/checker.js';
import { filterChips, matchesFilter } from './components.js';

const PACE = [10000, 20000]; // gentle: 10–20 s between pages
const PREFS = 'sh.check';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };

const ICON = { changed: '★', same: '✓', removed: '⛔', challenge: '⚠', error: '✗', skipped: '–' };

export default {
  sticky: true,
  render(v, { query }) {
    const idx = v.index;
    const prefs = loadPrefs();
    const selected = new Set((prefs.interests || []).filter((id) => idx.interests.some((i) => i.id === id)));
    let skipRemoved = prefs.skipRemoved !== false;
    const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify({ interests: [...selected], skipRemoved }));

    const jobs = () => idx.sites
      .filter((s) => matchesFilter(s, selected) && !(skipRemoved && s.status === 'removed'))
      .map((s) => ({ siteId: s.id, url: s.url }));

    const count = h('p', { class: 'muted' });
    const updateCount = () => {
      const n = jobs().length;
      count.textContent = t('chk.count', { n, min: Math.max(1, Math.round((n * 18) / 60)) });
      start.disabled = !n || !v.canWrite || !bridge.canCheck || running;
    };

    let running = false;
    const bar = h('progress', { max: 1, value: 0, class: 'chk-bar', hidden: true });
    const status = h('p', { class: 'small' });
    const log = h('ul', { class: 'plain chk-log' });
    const summary = h('div');

    const start = h('button', { class: 'btn primary', onclick: () => {
      const list = jobs();
      if (!list.length) return;
      running = true;
      log.replaceChildren();
      summary.replaceChildren();
      bar.hidden = false;
      bar.max = list.length;
      bar.value = 0;
      status.textContent = t('chk.starting');
      stop.hidden = false;
      updateCount();
      bridge.checkStart(list, PACE);
    } }, `▶ ${t('chk.start')}`);
    const stop = h('button', { class: 'btn', hidden: true, onclick: () => { bridge.checkStop(); status.textContent = t('chk.stopping'); } }, `■ ${t('chk.stop')}`);

    const titleOf = (siteId) => idx.sites.find((s) => s.id === siteId)?.title || siteId;
    const done = new Set(); // result ids already saved (results may be delivered more than once)
    let busy = false;
    const finish = async (all) => {
      const items = all.filter((x) => !done.has(x.id));
      if (!items.length || busy) return;
      busy = true;
      status.textContent = t('chk.saving', { n: items.length });
      try {
        const outcomes = await processResults(v, items);
        items.forEach((x) => done.add(x.id));
        bridge.ackResults(items.map((x) => x.id));
        showSummary(outcomes);
        status.textContent = t('chk.finished', { date: fmtDate(new Date().toISOString()) });
        last.textContent = t('chk.last', { date: fmtDate(v.index.settings.lastCheckAll) });
      } catch (e) {
        status.textContent = `⚠ ${e.message}`;
        toast(e.message, 'error', 8000);
      } finally {
        busy = false;
      }
    };
    const last = h('p', { class: 'muted small' }, t('chk.last', { date: fmtDate(idx.settings.lastCheckAll) }));
    const showSummary = (outcomes) => {
      const counts = {};
      outcomes.forEach((o) => { counts[o.kind] = (counts[o.kind] || 0) + 1; });
      summary.replaceChildren(
        h('p', null, ['changed', 'same', 'removed', 'challenge', 'error'].filter((k) => counts[k])
          .map((k) => h('span', { class: `chk-pill ${k}` }, `${ICON[k]} ${t(`chk.k.${k}`)}: ${counts[k]}`))),
        h('ul', { class: 'plain chk-log' }, outcomes.map((o) => h('li', { class: o.kind },
          `${ICON[o.kind]} `,
          h('a', { href: `#/site/${o.siteId}` }, o.title),
          o.kind === 'changed' && o.oldPrice !== o.newPrice ? ` – ${money(o.oldPrice)} → ${money(o.newPrice)}` : '',
          o.kind === 'changed' && o.oldPrice === o.newPrice ? ` – ${t('chk.textChanged')}` : '',
          o.kind === 'error' ? ` – ${o.error === 'no-permission' ? t('chk.noPermission') : o.error}` : '',
          o.kind === 'challenge' ? ` – ${t('chk.challenge')}` : ''))),
      );
    };

    const off = bridge.on((ev, data) => {
      if (!location.hash.startsWith('#/check')) { off(); return; }
      if (ev === 'bridge') {
        setExt();
        daily.checked = bridge.dailyCheck;
        daily.disabled = !bridge.canCheck;
        updateCount();
      }
      if (ev === 'check:busy') { running = true; status.textContent = t('chk.busy'); stop.hidden = false; }
      if (ev === 'check:status') {
        running = !!data?.running;
        stop.hidden = !running;
        if (running) status.textContent = t('chk.busy');
        else if (data?.queued) bridge.requestResults(); // results from an earlier run
        updateCount();
      }
      if (ev === 'check:progress') {
        bar.value = data.done;
        status.textContent = t('chk.progress', { i: data.done + 1, n: data.total, title: titleOf(data.current.siteId) });
      }
      if (ev === 'check:item') {
        const kind = data.challenge ? 'challenge' : data.error ? 'error' : 'ok';
        log.append(h('li', { class: kind }, `${data.challenge ? ICON.challenge : data.error ? ICON.error : '·'} ${titleOf(data.siteId)}`));
      }
      if (ev === 'check:done') {
        running = false;
        stop.hidden = true;
        bar.value = bar.max;
        if (data?.stopReason === 'challenge') toast(t('chk.challengeStop'), 'warn', 12000);
        bridge.requestResults();
        updateCount();
      }
      if (ev === 'check:results') finish(data);
    });

    const ext = h('div');
    const setExt = () => {
      const msg = !bridge.installed ? t('chk.noExt') : !bridge.canCheck ? t('chk.oldExt') : null;
      ext.replaceChildren(...(msg ? [h('p', { class: 'warn-box' }, msg)] : []));
    };
    setExt();
    bridge.checkStatus();

    const daily = h('input', { type: 'checkbox', checked: bridge.dailyCheck, disabled: !bridge.canCheck, onchange: (e) => bridge.setDaily(e.target.checked) });
    const skip = h('input', { type: 'checkbox', checked: skipRemoved, onchange: (e) => { skipRemoved = e.target.checked; savePrefs(); updateCount(); } });

    updateCount();
    // Started by the daily alarm: go automatically if everything is ready.
    if (query.auto === '1') {
      setTimeout(() => {
        if (!running && v.canWrite && bridge.canCheck && jobs().length) start.click();
        else if (!v.canWrite) status.textContent = t('chk.autoBlocked');
      }, 1500);
    }

    return h('div', { class: 'check-page' },
      h('h1', null, t('chk.title')),
      h('section', { class: 'card' },
        h('p', { class: 'muted small' }, t('chk.intro')),
        ext,
        v.canWrite ? null : h('p', { class: 'warn-box' }, t('common.readonly')),
        h('h3', null, t('chk.which')),
        filterChips(idx, selected, () => { savePrefs(); updateCount(); }),
        h('label', { class: 'check' }, skip, ' ', t('chk.skipRemoved')),
        count,
        h('div', { class: 'row' }, start, stop),
        bar, status, log, summary),
      h('section', { class: 'card' },
        h('h2', null, `⏰ ${t('chk.dailyTitle')}`),
        h('label', { class: 'check' }, daily, ' ', t('chk.daily')),
        h('p', { class: 'muted small' }, t('chk.dailyHint')),
        last),
    );
  },
};
