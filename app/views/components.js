import { h, safeColor, money, pct, fmtDate, fmtValue, slug, uid, modal, toast } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { allTags, autoTags } from '../core/autotags.js';

export function chip(interest, { active = true, onclick, auto = false } = {}) {
  return h(onclick ? 'button' : 'span', {
    class: `chip ${active ? 'on' : ''} ${auto ? 'auto' : ''}`,
    style: { '--c': safeColor(interest.color) },
    type: onclick ? 'button' : null,
    title: auto ? t('auto.chipHint') : null,
    onclick,
  }, auto ? `⚡ ${interest.name}` : interest.name);
}

/** A tag filter: `inc` = must have one of these (empty = any), `exc` = must have none of these. */
export const makeFilter = (inc = [], exc = []) => ({ inc: new Set(inc), exc: new Set(exc) });

/**
 * Interest filter chips. Each click cycles a chip: off → ✓ include → ✕ exclude → off.
 * "All" clears both.
 */
export function filterChips(index, filter, onChange) {
  const wrap = h('div', { class: 'chips filter' });
  const draw = () => {
    const none = filter.inc.size === 0 && filter.exc.size === 0;
    wrap.replaceChildren(
      h('button', { type: 'button', class: `chip all ${none ? 'on' : ''}`, onclick: () => { filter.inc.clear(); filter.exc.clear(); draw(); onChange(); } }, t('filter.all')),
      ...index.interests.map((i) => {
        const state = filter.inc.has(i.id) ? 'inc' : filter.exc.has(i.id) ? 'exc' : 'off';
        return h('button', {
          type: 'button',
          class: `chip ${state === 'inc' ? 'on' : ''} ${state === 'exc' ? 'exc' : ''}`,
          style: { '--c': safeColor(i.color) },
          title: t(`filter.${state}`),
          onclick: () => {
            if (state === 'off') filter.inc.add(i.id);
            else if (state === 'inc') { filter.inc.delete(i.id); filter.exc.add(i.id); } else filter.exc.delete(i.id);
            draw();
            onChange();
          },
        }, state === 'inc' ? `✓ ${i.name}` : state === 'exc' ? `✕ ${i.name}` : i.name);
      }),
      index.interests.length ? h('span', { class: 'muted small filter-hint' }, t('filter.hint')) : null,
    );
  };
  draw();
  return wrap;
}

/** Tag filter from a shared link's query (?inc=a,b&exc=c); unknown tag ids are ignored. */
export function filterFromQuery(index, query) {
  const ids = (s) => (s || '').split(',').filter((id) => index.interests.some((i) => i.id === id));
  return makeFilter(ids(query.inc), ids(query.exc));
}

/** Link to the shared list (#/list) for this tag filter. */
export function shareUrl(filter) {
  const q = new URLSearchParams();
  if (filter.inc.size) q.set('inc', [...filter.inc].join(','));
  if (filter.exc.size) q.set('exc', [...filter.exc].join(','));
  const qs = q.toString().replace(/%2C/g, ',');
  return `${location.origin}${location.pathname}#/list${qs ? `?${qs}` : ''}`;
}

/** 🔗 Share: shows the link to a simple list of the listings matching the current tag filter. */
export function shareButton(index, filter) {
  return h('button', { class: 'btn', title: t('share.hint'), onclick: () => {
    const url = shareUrl(filter);
    const names = (set, mark) => [...set].map((id) => `${mark} ${index.interests.find((i) => i.id === id)?.name}`);
    const what = [...names(filter.inc, '✓'), ...names(filter.exc, '✕')].join(' · ') || t('list.all');
    const n = index.sites.filter((s) => matchesFilter(s, filter, index)).length;
    const input = h('input', { type: 'text', readonly: true, value: url, class: 'grow', onfocus: (e) => e.target.select() });
    const copy = async () => {
      try { await navigator.clipboard.writeText(url); toast(t('share.copied'), 'ok'); } catch { input.select(); document.execCommand('copy'); toast(t('share.copied'), 'ok'); }
    };
    modal(`🔗 ${t('share.title')}`, h('div', null,
      h('p', null, h('strong', null, what), ` – ${t('share.count', { n })}`),
      h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: copy }, t('share.copy')),
        h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, t('share.open'))),
      h('p', { class: 'muted small' }, t('share.note'))));
    setTimeout(() => input.select(), 50);
  } }, `🔗 ${t('share.button')}`);
}

/** Filters on manual AND auto-tags (pass the index so auto-tag rules can be applied). */
export function matchesFilter(site, filter, index) {
  const tags = index ? allTags(site, index) : site.interests;
  return (filter.inc.size === 0 || tags.some((id) => filter.inc.has(id))) && !tags.some((id) => filter.exc.has(id));
}

/** Tag chips for a site: manual ones, then auto-tags marked ⚡. */
export function siteChips(site, index) {
  const auto = autoTags(site, index);
  return [...site.interests, ...auto]
    .map((id) => index.interests.find((i) => i.id === id)).filter(Boolean)
    .map((i) => (auto.has(i.id) ? chip(i, { auto: true }) : chip(i)));
}

const PALETTE = ['#e8590c', '#1971c2', '#2f9e44', '#9c36b5', '#c2255c', '#0c8599', '#f08c00', '#5c940d'];
export const randomColor = () => PALETTE[Math.floor(Math.random() * PALETTE.length)];

/** Toggle existing interests and create new ones inline. */
export function interestPicker({ interests, selected, onChange, onCreate, disabled = false }) {
  const list = [...interests];
  const chips = h('div', { class: 'chips' });
  const draw = () => {
    chips.replaceChildren(...list.map((i) => chip(i, {
      active: selected.has(i.id),
      onclick: disabled ? null : () => { selected.has(i.id) ? selected.delete(i.id) : selected.add(i.id); draw(); onChange?.(selected); },
    })));
    if (!list.length) chips.append(h('span', { class: 'muted small' }, t('interest.none')));
  };
  const name = h('input', { placeholder: t('interest.new'), maxlength: 40 });
  const color = h('input', { type: 'color', value: randomColor(), title: t('interest.color') });
  const add = async () => {
    const n = name.value.trim();
    if (!n) return;
    const it = { id: `${slug(n)}-${uid()}`, name: n, color: color.value };
    list.push(it);
    selected.add(it.id);
    name.value = '';
    color.value = randomColor();
    draw();
    await onCreate?.(it);
    onChange?.(selected);
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  draw();
  return h('div', { class: 'picker' }, chips,
    disabled ? null : h('div', { class: 'row' }, name, color, h('button', { class: 'btn small', type: 'button', onclick: add }, `＋ ${t('interest.add')}`)));
}

export function changeBadge(points) {
  if (points.length < 2) return null;
  const a = points[0].price, b = points[points.length - 1].price;
  if (a === b) return h('span', { class: 'delta same', title: t('delta.same') }, '＝');
  const p = pct(a, b);
  return h('span', { class: `delta ${b < a ? 'down' : 'up'}`, title: `${money(a)} → ${money(b)}` }, `${b < a ? '▼' : '▲'} ${Math.abs(p).toFixed(1)}%`);
}

export function fieldsTable(defs, fields) {
  const rows = (defs || []).filter((d) => fields?.[d.key] != null && fields[d.key] !== '')
    .map((d) => h('tr', null, h('th', null, L(d.label)), h('td', null, fmtValue(fields[d.key], d.type))));
  return rows.length ? h('table', { class: 'kv' }, h('tbody', null, rows)) : h('p', { class: 'muted' }, t('fields.none'));
}

export function detailsTable(details) {
  const rows = Object.entries(details || {}).map(([k, v]) => h('tr', null, h('th', null, k), h('td', null, v)));
  return rows.length ? h('table', { class: 'kv' }, h('tbody', null, rows)) : h('p', { class: 'muted' }, t('fields.none'));
}

/** Step chart of prices over time; hand-entered prices are drawn hollow. */
export function priceChart(points) {
  if (!points.length) return h('p', { class: 'muted' }, t('chart.none'));
  const W = 640, H = 180, P = { l: 78, r: 18, t: 14, b: 28 };
  const xs = points.map((p) => new Date(p.date).getTime());
  const ys = points.map((p) => p.price);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 864e5; x1 += 864e5; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y0 === y1) { y0 *= 0.97; y1 *= 1.03; }
  const pad = (y1 - y0) * 0.12;
  y0 -= pad; y1 += pad;
  const X = (v) => P.l + ((v - x0) / (x1 - x0)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, text) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
  };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': t('chart.label') });
  for (let i = 0; i <= 2; i++) {
    const v = y0 + ((y1 - y0) * i) / 2;
    svg.append(s('line', { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), class: 'grid' }));
    svg.append(s('text', { x: P.l - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'axis' }, money(v)));
  }
  svg.append(s('text', { x: P.l, y: H - 8, class: 'axis' }, fmtDate(points[0].date, false)));
  if (points.length > 1) svg.append(s('text', { x: W - P.r, y: H - 8, 'text-anchor': 'end', class: 'axis' }, fmtDate(points[points.length - 1].date, false)));
  let d = `M${X(xs[0]).toFixed(1)},${Y(ys[0]).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) d += ` H${X(xs[i]).toFixed(1)} V${Y(ys[i]).toFixed(1)}`;
  svg.append(s('path', { d, class: 'line' }));
  points.forEach((p, i) => {
    const c = s('circle', { cx: X(xs[i]), cy: Y(p.price), r: 4.5, class: p.kind === 'manual' ? 'pt manual' : 'pt' });
    c.append(s('title', {}, `${fmtDate(p.date, false)}: ${money(p.price)}${p.note ? ` – ${p.note}` : ''}`));
    svg.append(c);
  });
  return svg;
}

/** Page snapshot shown in a sandboxed iframe: no scripts, links open in a new tab. */
export function snapshotFrame(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,noscript,meta[http-equiv],iframe,object,embed,link[rel="preload"],link[rel="modulepreload"]').forEach((n) => n.remove());
  const base = doc.createElement('base');
  base.href = url;
  base.target = '_blank';
  doc.head.prepend(base);
  return h('iframe', {
    class: 'snap',
    sandbox: 'allow-popups allow-popups-to-escape-sandbox',
    referrerpolicy: 'no-referrer',
    srcdoc: `<!DOCTYPE html>${doc.documentElement.outerHTML}`,
  });
}
