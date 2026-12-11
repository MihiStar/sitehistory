// All listings side by side: sortable comparison table with CSV export.

import { h, fmtDate, fmtValue, latest, priceSeries, pct, downloadText } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { allFieldDefs, enrichers } from '../addons/index.js';
import { makeFilter, filterChips, matchesFilter, shareButton } from './components.js';

const state = { filter: makeFilter(), sortKey: 'price', dir: 1 };

function columns(idx) {
  const cols = [
    { key: 'title', label: t('table.listing'), value: (s) => s.title, fmt: (x, s) => h('a', { href: `#/site/${s.id}` }, x) },
  ];
  for (const d of allFieldDefs(idx)) {
    if (d.table === false) continue;
    cols.push({ key: d.key, label: L(d.label), value: (s) => latest(s)?.fields?.[d.key] ?? null, fmt: (x) => fmtValue(x, d.type) });
    if (d.key === 'price') {
      cols.push({
        key: 'change',
        label: t('table.change'),
        value: (s) => { const p = priceSeries(s); return p.length > 1 ? pct(p[0].price, p[p.length - 1].price) : null; },
        fmt: (x) => (x == null ? '–' : h('span', { class: `delta ${x < 0 ? 'down' : x > 0 ? 'up' : 'same'}` }, `${x > 0 ? '+' : ''}${x.toFixed(1)}%`)),
      });
    }
  }
  for (const a of enrichers(idx)) cols.push(...(a.tableColumns?.(idx) || []));
  cols.push({ key: 'captured', label: t('table.captured'), value: (s) => latest(s)?.capturedAt ?? null, fmt: (x) => fmtDate(x, false) });
  return cols;
}

function compareValues(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'hu', { numeric: true });
}

export default {
  render(v) {
    const idx = v.index;
    const cols = columns(idx);
    const wrap = h('div', { class: 'table-wrap' });
    const rowsFor = () => {
      const col = cols.find((c) => c.key === state.sortKey) || cols[1];
      return idx.sites.filter((s) => matchesFilter(s, state.filter, idx))
        .sort((a, b) => {
          const va = col.value(a), vb = col.value(b);
          if (va == null || vb == null) return compareValues(va, vb); // empty values always last
          return compareValues(va, vb) * state.dir;
        });
    };
    const draw = () => {
      const rows = rowsFor();
      wrap.replaceChildren(h('table', { class: 'list wide' },
        h('thead', null, h('tr', null, cols.map((c) => h('th', {
          class: `sortable ${state.sortKey === c.key ? 'sorted' : ''}`,
          onclick: () => { state.dir = state.sortKey === c.key ? -state.dir : 1; state.sortKey = c.key; draw(); },
        }, c.label, state.sortKey === c.key ? (state.dir > 0 ? ' ▲' : ' ▼') : '')))),
        h('tbody', null, rows.map((s) => h('tr', null, cols.map((c) => h('td', null, c.fmt(c.value(s), s))))))));
      if (!rows.length) wrap.append(h('p', { class: 'muted' }, t('sites.noMatch')));
      count.textContent = t('sites.count', { shown: rows.length, total: idx.sites.length });
    };
    const count = h('strong', { class: 'count small' });
    const exportCsv = () => {
      const esc = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
      const lines = [cols.map((c) => esc(c.label)).join(';')];
      for (const s of rowsFor()) lines.push(cols.map((c) => esc(c.value(s))).join(';'));
      downloadText(`sitehistory-${new Date().toISOString().slice(0, 10)}.csv`, `﻿${lines.join('\r\n')}`, 'text/csv');
    };
    draw();
    return h('div', null,
      h('div', { class: 'toolbar' }, h('h1', null, t('table.title')), count, h('span', { class: 'spacer' }),
        shareButton(idx, state.filter),
        h('button', { class: 'btn', onclick: exportCsv }, `⬇ ${t('table.csv')}`)),
      filterChips(idx, state.filter, draw),
      wrap,
      h('p', { class: 'muted small' }, t('table.hint')),
    );
  },
};
