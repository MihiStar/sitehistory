// Shared list: #/list?inc=<tag ids>&exc=<tag ids> – a simple, read-only list of the listings that match a tag
// filter (made with the 🔗 Share button). Each row opens the saved listing in SiteHistory; ↗ opens the original ad.
// The link only carries tag ids; whoever opens it still needs the password.

import { h, money, fmtValue, latest, hostOf, priceSeries } from '../core/util.js';
import { t } from '../core/i18n.js';
import { matchesFilter, siteChips, changeBadge, filterFromQuery, shareButton } from './components.js';

const SORTS = {
  priceAsc: (a, b) => (price(a) ?? Infinity) - (price(b) ?? Infinity),
  priceDesc: (a, b) => (price(b) ?? -1) - (price(a) ?? -1),
  name: (a, b) => a.title.localeCompare(b.title, 'hu'),
};
const price = (s) => latest(s)?.fields?.price;

export default {
  render(v, { query }) {
    const idx = v.index;
    const filter = filterFromQuery(idx, query);
    let sort = SORTS[query.sort] ? query.sort : 'priceAsc';
    const name = (id) => idx.interests.find((i) => i.id === id)?.name;
    const parts = [
      ...[...filter.inc].map((id) => `✓ ${name(id)}`),
      ...[...filter.exc].map((id) => `✕ ${name(id)}`),
    ];
    const list = h('div', { class: 'share-list' });
    const count = h('p', { class: 'muted' });
    const draw = () => {
      const sites = idx.sites.filter((s) => matchesFilter(s, filter, idx)).sort(SORTS[sort]);
      count.textContent = t('sites.count', { shown: sites.length, total: idx.sites.length });
      list.replaceChildren(...(sites.length ? sites.map((s) => row(s, idx)) : [h('p', { class: 'muted' }, t('sites.noMatch'))]));
    };
    draw();
    return h('div', { class: 'list-page' },
      h('div', { class: 'toolbar' },
        h('h1', null, parts.length ? parts.join(' · ') : t('list.all')),
        h('span', { class: 'spacer' }),
        h('select', { onchange: (e) => { sort = e.target.value; draw(); } },
          Object.keys(SORTS).map((k) => h('option', { value: k, selected: k === sort }, t(`sort.${k}`)))),
        shareButton(idx, filter)),
      count,
      list);
  },
};

function row(s, idx) {
  const lv = latest(s);
  const f = lv?.fields || {};
  const facts = [
    f.area != null ? fmtValue(f.area, 'area') : null,
    f.lotSize != null ? `${t('list.lot')} ${fmtValue(f.lotSize, 'area')}` : null,
    f.rooms != null ? `${f.rooms} ${t('list.rooms')}` : null,
  ].filter(Boolean).join(' · ');
  return h('div', { class: `card share-row ${s.status === 'removed' ? 'gone' : ''}` },
    h('a', { class: 'share-main', href: `#/site/${s.id}`, target: '_blank', rel: 'noopener', title: t('list.openSaved') },
      s.thumb ? h('img', { class: 'thumb', src: s.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'thumb empty' }, '🏠'),
      h('div', { class: 'share-body' },
        s.status === 'removed' ? h('span', { class: 'badge gone' }, `⛔ ${t('site.gone')}`) : null,
        h('div', { class: 'title' }, s.title),
        h('div', { class: 'muted small' }, f.location || hostOf(s.url)),
        h('div', { class: 'price-row' }, h('span', { class: 'price' }, money(f.price)), changeBadge(priceSeries(s))),
        facts ? h('div', { class: 'small' }, facts) : null,
        h('div', { class: 'chips' }, siteChips(s, idx)))),
    h('a', { class: 'btn small share-ad', href: s.url, target: '_blank', rel: 'noopener noreferrer', title: t('list.openAd') }, `↗ ${hostOf(s.url)}`));
}
