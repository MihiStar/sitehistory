import { h, money, fmtDate, latest, priceSeries, hostOf } from '../core/util.js';
import { t } from '../core/i18n.js';
import { makeFilter, filterChips, matchesFilter, changeBadge, siteChips, shareButton } from './components.js';

const state = { filter: makeFilter(), q: '', sort: 'recent' };
const LAYOUT_KEY = 'sh.sitesLayout'; // 'tiles' | 'rows', remembered per device

function card(s, idx) {
  const lv = latest(s);
  const chips = siteChips(s, idx);
  return h('a', { class: 'card site-card', href: `#/site/${s.id}` },
    s.thumb ? h('img', { class: 'thumb', src: s.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'thumb empty' }, '🏠'),
    h('div', { class: 'site-card-body' },
      s.status === 'removed' ? h('span', { class: 'badge gone' }, `⛔ ${t('site.gone')}`) : null,
      h('div', { class: 'title' }, s.title),
      h('div', { class: 'muted small' }, lv?.fields?.location || hostOf(s.url)),
      h('div', { class: 'price-row' }, h('span', { class: 'price' }, money(lv?.fields?.price)), changeBadge(priceSeries(s))),
      h('div', { class: 'muted small' }, t('sites.versions', { n: s.versions.length }),
        ' · ', `🔄 ${fmtDate(s.lastCheckedAt || lv?.capturedAt, false)}`,
        ' · ', `★ ${fmtDate(lv?.capturedAt || s.createdAt, false)}`),
      chips.length ? h('div', { class: 'chips' }, chips) : null,
    ),
  );
}

function emptyState(v) {
  if (!v.updater) return h('div', { class: 'card empty-state' }, h('h2', null, t('sites.emptyTitle')), h('p', { class: 'muted' }, t('sites.emptyViewer')));
  return h('div', { class: 'card empty-state' },
    h('h2', null, t('sites.emptyTitle')),
    h('ol', null,
      h('li', null, t('sites.emptyStep1')),
      h('li', null, t('sites.emptyStep2')),
      h('li', null, t('sites.emptyStep3')),
    ),
    h('a', { class: 'btn primary', href: '#/capture' }, `＋ ${t('nav.add')}`),
  );
}

export default {
  render(v) {
    const idx = v.index;
    if (!idx.sites.length) return emptyState(v);
    let layout = localStorage.getItem(LAYOUT_KEY) === 'rows' ? 'rows' : 'tiles';
    const grid = h('div', { class: `grid ${layout}` });
    const layoutBtn = (id, icon) => h('button', {
      class: `btn ghost ${layout === id ? 'on' : ''}`, title: t(id === 'rows' ? 'sites.viewRows' : 'sites.viewTiles'), 'aria-pressed': String(layout === id),
      onclick: () => {
        layout = id;
        localStorage.setItem(LAYOUT_KEY, id);
        grid.className = `grid ${id}`;
        for (const b of toggle.children) { const on = b === tiles ? id === 'tiles' : id === 'rows'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      },
    }, icon);
    const tiles = layoutBtn('tiles', '▦');
    const toggle = h('span', { class: 'view-toggle' }, tiles, layoutBtn('rows', '☰'));
    const price = (s) => latest(s)?.fields?.price;
    const sorters = {
      recent: (a, b) => (latest(b)?.capturedAt || '').localeCompare(latest(a)?.capturedAt || ''),
      priceAsc: (a, b) => (price(a) ?? Infinity) - (price(b) ?? Infinity),
      priceDesc: (a, b) => (price(b) ?? -1) - (price(a) ?? -1),
      name: (a, b) => a.title.localeCompare(b.title),
    };
    const draw = () => {
      const q = state.q.toLowerCase();
      const list = idx.sites
        .filter((s) => matchesFilter(s, state.filter, idx))
        .filter((s) => !q || `${s.title} ${s.url} ${latest(s)?.fields?.location || ''} ${s.notes}`.toLowerCase().includes(q))
        .sort(sorters[state.sort]);
      grid.replaceChildren(...(list.length ? list.map((s) => card(s, idx)) : [h('p', { class: 'muted' }, t('sites.noMatch'))]));
      count.textContent = t('sites.count', { shown: list.length, total: idx.sites.length });
    };
    const count = h('strong', { class: 'count' });
    draw();
    return h('div', null,
      h('div', { class: 'toolbar' },
        h('input', { type: 'search', placeholder: t('sites.search'), value: state.q, oninput: (e) => { state.q = e.target.value; draw(); } }),
        h('select', { onchange: (e) => { state.sort = e.target.value; draw(); } },
          ['recent', 'priceAsc', 'priceDesc', 'name'].map((k) => h('option', { value: k, selected: state.sort === k }, t(`sort.${k}`)))),
        toggle,
        shareButton(idx, state.filter),
        h('span', { class: 'spacer' }),
        v.updater ? h('a', { class: 'btn primary', href: '#/capture' }, `＋ ${t('nav.add')}`) : null,
      ),
      filterChips(idx, state.filter, draw),
      h('p', { class: 'muted small' },
        count, ' · ',
        `🔄 ${t('sites.lastCheckAll', { date: fmtDate(idx.settings.lastCheckAll) })}`,
        v.updater ? [' · ', h('a', { href: '#/check' }, t('sites.checkNow'))] : null,
        ' · ', t('sites.legend')),
      grid,
    );
  },
};
