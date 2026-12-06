import { getLang } from './i18n.js';

/** Tiny DOM builder. Strings become text nodes, so page content is never parsed as HTML. */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  // Buttons are plain buttons unless they say otherwise, so Enter in a form never triggers the wrong one.
  if (tag === 'button' && !attrs?.type) el.type = 'button';
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [p, val] of Object.entries(v)) el.style.setProperty(p.startsWith('--') ? p : p.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), val);
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  return append(el, kids);
}

export function append(el, kids) {
  for (const kid of [kids].flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

export const locale = () => (getLang() === 'hu' ? 'hu-HU' : 'en-GB');

export function money(v) {
  if (v == null || Number.isNaN(+v)) return '–';
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString(locale(), { maximumFractionDigits: 2 })} M Ft`;
  return `${Math.round(v).toLocaleString(locale())} Ft`;
}

export function fmtValue(v, type) {
  if (v == null || v === '') return '–';
  switch (type) {
    case 'money': return money(v);
    case 'area': return `${(+v).toLocaleString(locale())} m²`;
    case 'number': return (+v).toLocaleString(locale());
    case 'bool': return v ? (getLang() === 'hu' ? 'igen' : 'yes') : (getLang() === 'hu' ? 'nem' : 'no');
    default: return String(v);
  }
}

export function fmtDate(iso, withTime = true) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(locale(), withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}

export const pct = (a, b) => (a == null || b == null || !a ? null : ((b - a) / a) * 100);
export const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#868e96');

export function slug(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'x';
}
export const uid = () => Math.random().toString(36).slice(2, 8);

export function toast(msg, kind = 'info', ms = 4000) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div', { id: 'toasts' });
    document.body.append(box);
  }
  const el = h('div', { class: `toast ${kind}` }, msg);
  box.append(el);
  setTimeout(() => el.remove(), ms);
}

export function downloadText(name, text, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function modal(title, content, { wide = false } = {}) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: `modal ${wide ? 'wide' : ''}` },
      h('div', { class: 'modal-head' }, h('strong', null, title), h('button', { class: 'btn ghost', onclick: close }, '✕')),
      h('div', { class: 'modal-body' }, content)));
  document.addEventListener('keydown', onKey);
  document.body.append(wrap);
  return close;
}

export const latest = (site) => site?.versions?.[site.versions.length - 1] || null;

/** All known prices for a site: captured versions plus prices entered by hand. */
export function priceSeries(site) {
  const pts = [];
  for (const v of site.versions || []) if (v.fields?.price != null) pts.push({ date: v.capturedAt, price: v.fields.price, kind: 'capture' });
  for (const m of site.manualPrices || []) pts.push({ date: m.date, price: m.price, kind: 'manual', note: m.note });
  return pts.sort((a, b) => new Date(a.date) - new Date(b.date));
}

export const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };
