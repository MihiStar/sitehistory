// Compare two saved versions of one site: changed fields, changed details, word-level text diff,
// and the two pages side by side.

import { h, fmtDate, fmtValue, money, pct } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { addonById, generic } from '../addons/index.js';
import { snapshotFrame } from './components.js';

const same = (a, b) => (a ?? null) === (b ?? null) || String(a ?? '') === String(b ?? '');

function delta(a, b, type) {
  if (type !== 'money' && type !== 'area' && type !== 'number') return null;
  if (a == null || b == null || a === b) return null;
  const p = pct(+a, +b);
  const diff = +b - +a;
  const txt = type === 'money' ? money(Math.abs(diff)) : fmtValue(Math.abs(diff), type);
  return h('span', { class: `delta ${diff < 0 ? 'down' : 'up'}` }, `${diff < 0 ? '▼' : '▲'} ${txt} (${p.toFixed(1)}%)`);
}

async function textDiff(a, b) {
  if (a === b) return h('p', { class: 'muted' }, t('cmp.textSame'));
  const { diffWords } = await import('https://esm.sh/diff@5.2.0');
  const out = h('div', { class: 'diff' });
  for (const part of diffWords(a || '', b || '')) {
    if (part.added) out.append(h('ins', null, part.value));
    else if (part.removed) out.append(h('del', null, part.value));
    else if (part.value.length > 400) {
      const v = part.value;
      const more = h('button', { class: 'btn tiny ghost' }, t('cmp.showUnchanged', { n: v.length }));
      const span = h('span', null, v.slice(0, 160), more, v.slice(-160));
      more.onclick = () => span.replaceChildren(v);
      out.append(span);
    } else out.append(part.value);
  }
  return out;
}

export default {
  async render(v, { args, query }) {
    const site = v.index.sites.find((s) => s.id === args[0]);
    if (!site) return h('div', { class: 'card' }, t('site.notFound'));
    const vs = site.versions;
    const back = h('a', { href: `#/site/${site.id}`, class: 'small' }, `← ${site.title}`);
    if (vs.length < 2) return h('div', null, back, h('div', { class: 'card' }, t('cmp.needTwo')));

    const A = vs.find((x) => x.id === query.a) || vs[vs.length - 2];
    const B = vs.find((x) => x.id === query.b) || vs[vs.length - 1];
    const label = (x) => `${fmtDate(x.capturedAt)} · ${money(x.fields?.price)}`;
    const picker = (cur, which) => h('select', {
      onchange: (e) => v.nav(`#/compare/${site.id}?a=${which === 'a' ? e.target.value : A.id}&b=${which === 'b' ? e.target.value : B.id}`),
    }, vs.map((x) => h('option', { value: x.id, selected: x.id === cur.id }, label(x))));

    const addon = addonById(site.addon) || generic;
    const [sa, sb] = await Promise.all([v.store.readSnapshot(A.file), v.store.readSnapshot(B.file)]);
    // After a link change the two versions can come from different sites/addons.
    const adA = addonById(sa.addon) || addon;
    const adB = addonById(sb.addon) || addon;
    const ea = adA.extract({ html: sa.html, url: sa.url });
    const eb = adB.extract({ html: sb.html, url: sb.url });
    const defs = [...new Map([...(adA.fieldDefs || []), ...(adB.fieldDefs || [])].map((d) => [d.key, d])).values()];

    const fieldRows = defs
      .filter((d) => ea.fields[d.key] != null || eb.fields[d.key] != null)
      .map((d) => {
        const changed = !same(ea.fields[d.key], eb.fields[d.key]);
        return h('tr', { class: changed ? 'changed' : '' },
          h('th', null, L(d.label)),
          h('td', null, fmtValue(ea.fields[d.key], d.type)),
          h('td', null, fmtValue(eb.fields[d.key], d.type)),
          h('td', null, changed ? (delta(ea.fields[d.key], eb.fields[d.key], d.type) || '≠') : ''));
      });

    const keys = [...new Set([...Object.keys(ea.details), ...Object.keys(eb.details)])];
    const changedDetails = keys.filter((k) => !same(ea.details[k], eb.details[k]));
    const detailRows = changedDetails.map((k) => h('tr', { class: 'changed' },
      h('th', null, k), h('td', null, ea.details[k] ?? '–'), h('td', null, eb.details[k] ?? '–')));

    const pages = h('div', { class: 'side-by-side' });
    const showPages = h('button', { class: 'btn', onclick: () => {
      pages.replaceChildren(
        h('div', null, h('div', { class: 'muted small' }, label(A)), snapshotFrame(sa.html, sa.url)),
        h('div', null, h('div', { class: 'muted small' }, label(B)), snapshotFrame(sb.html, sb.url)));
      showPages.remove();
    } }, `🗎 ${t('cmp.showPages')}`);

    return h('div', { class: 'compare' },
      back,
      h('h1', null, t('cmp.title')),
      h('div', { class: 'row cmp-pickers' }, h('label', null, 'A ', picker(A, 'a')), '→', h('label', null, 'B ', picker(B, 'b'))),
      h('section', { class: 'card' },
        h('h2', null, t('cmp.fields')),
        h('table', { class: 'kv diff-table' },
          h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'A'), h('th', null, 'B'), h('th', null, t('cmp.change')))),
          h('tbody', null, fieldRows))),
      keys.length ? h('section', { class: 'card' },
        h('h2', null, t('cmp.details', { n: changedDetails.length })),
        detailRows.length ? h('table', { class: 'kv diff-table' }, h('tbody', null, detailRows)) : h('p', { class: 'muted' }, t('cmp.detailsSame'))) : null,
      h('section', { class: 'card' }, h('h2', null, t('cmp.text')), await textDiff(ea.text, eb.text)),
      h('section', { class: 'card' }, showPages, pages),
    );
  },
};
