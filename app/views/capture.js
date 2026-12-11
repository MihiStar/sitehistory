// Add a page: from the browser extension (automatic) or by pasting / uploading HTML.

import { h, money, toast, latest, fmtDate } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { sha256Hex } from '../core/crypto.js';
import { bridge } from '../core/bridge.js';
import { extractorFor, generic } from '../addons/index.js';
import { canonicalUrl } from '../addons/helpers.js';
import { interestPicker, fieldsTable } from './components.js';

export const versionId = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

export async function analyse(idx, cap) {
  const url = cap.url || canonicalUrl(cap.html);
  if (!url) throw new Error(t('cap.needUrl'));
  const addon = extractorFor(url, idx);
  const ex = addon.extract({ html: cap.html, url });
  const key = addon.siteKey?.(url, ex) || generic.siteKey(url);
  const siteId = (await sha256Hex(key)).slice(0, 12);
  // Some fields (e.g. loan flags) don't count as a change of the page.
  const hashed = { ...ex.fields };
  for (const k of addon.hashIgnore || []) delete hashed[k];
  const hash = await sha256Hex(JSON.stringify({ f: hashed, d: ex.details, t: ex.text }));
  // A site keeps its first id; if its link was changed later, the new page's id is listed in altIds.
  const existing = idx.sites.find((s) => s.id === siteId) || idx.sites.find((s) => s.altIds?.includes(siteId)) || null;
  return { url, addon, ex, key, siteId: existing?.id || siteId, hash, existing, unchanged: !!existing && latest(existing)?.hash === hash };
}

async function save(v, cap, a, { selected, newInterests, notes }) {
  const now = new Date().toISOString();
  const vid = versionId(now);
  const file = `data/snapshots/${a.siteId}/${vid}.enc`;
  const source = cap.source || 'extension';
  if (!a.unchanged) {
    await v.store.writeSnapshot(file, { url: a.url, title: a.ex.title, capturedAt: now, addon: a.addon.id, source, html: cap.html }, `Snapshot: ${a.ex.title}`);
  }
  await v.store.update((idx) => {
    for (const it of newInterests) if (!idx.interests.some((i) => i.id === it.id)) idx.interests.push(it);
    let s = idx.sites.find((x) => x.id === a.siteId);
    if (!s) {
      s = { id: a.siteId, key: a.key, url: a.url, title: a.ex.title, addon: a.addon.id, interests: [], notes: '', createdAt: now, versions: [], manualPrices: [], addonData: {}, location: null };
      idx.sites.push(s);
    }
    s.interests = [...selected];
    s.notes = notes;
    s.title = a.ex.title || s.title;
    s.url = a.url;
    s.addon = a.addon.id;
    s.status = null; // saved again by hand: it's available
    s.removedAt = null;
    s.lastCheckedAt = now;
    s.checks = (s.checks || 0) + 1;
    if (a.ex.extra?.photos?.[0]) s.thumb = a.ex.extra.photos[0];
    if (a.ex.location && (!s.location || s.location.approx)) s.location = a.ex.location;
    const last = latest(s);
    if (!a.unchanged && last?.hash !== a.hash) {
      s.versions.push({ id: vid, capturedAt: now, hash: a.hash, file, fields: a.ex.fields, details: a.ex.details, source, size: cap.html.length });
    } else if (last) {
      last.fields = { ...last.fields, ...a.ex.fields }; // same page: refresh fields like loan flags in place
    }
  }, a.unchanged ? `Checked: ${a.ex.title}` : `${a.existing ? 'New version' : 'New site'}: ${a.ex.title}`);
  return a.siteId;
}

async function preview(v, cap, box, onDone) {
  box.replaceChildren(h('div', { class: 'card muted' }, t('common.loading')));
  let a;
  try {
    a = await analyse(v.index, cap);
  } catch (e) {
    box.replaceChildren(h('div', { class: 'card error' }, e.message));
    return;
  }
  const selected = new Set(a.existing?.interests || []);
  const newInterests = [];
  const notes = h('textarea', { rows: 2, placeholder: t('cap.notes') }, a.existing?.notes || '');
  const prevPrice = latest(a.existing)?.fields?.price;
  const status = a.existing
    ? (a.unchanged ? t('cap.unchanged', { date: fmtDate(latest(a.existing).capturedAt) }) : t('cap.newVersion', { n: a.existing.versions.length + 1 }))
    : t('cap.newSite');

  const saveBtn = h('button', { class: 'btn primary', disabled: !v.canWrite }, a.unchanged ? t('cap.markChecked') : t('cap.save'));
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');
    try {
      const siteId = await save(v, cap, a, { selected, newInterests, notes: notes.value });
      bridge.ack(cap.id);
      toast(a.unchanged ? t('cap.checkedToast') : t('cap.savedToast'), 'ok');
      onDone();
      v.nav(`#/site/${siteId}`);
      v.enrichSite(siteId).catch((e) => toast(e.message, 'error'));
    } catch (e) {
      toast(e.message, 'error', 8000);
      saveBtn.disabled = false;
      saveBtn.textContent = t('cap.save');
    }
  };
  const discard = h('button', { class: 'btn ghost', onclick: () => { bridge.ack(cap.id); onDone(); box.replaceChildren(); } }, t('cap.discard'));

  box.replaceChildren(h('section', { class: 'card capture-preview' },
    h('div', { class: 'row' }, h('span', { class: `badge ${a.unchanged ? 'warn' : 'ok'}` }, status), h('span', { class: 'muted small' }, L(a.addon.name))),
    h('h2', null, a.ex.title),
    h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer', class: 'muted small break' }, a.url),
    prevPrice != null && a.ex.fields.price != null && prevPrice !== a.ex.fields.price
      ? h('p', { class: 'warn-box' }, t('cap.priceChanged', { from: money(prevPrice), to: money(a.ex.fields.price) })) : null,
    fieldsTable(a.addon.fieldDefs, a.ex.fields),
    a.ex.location ? h('p', { class: 'muted small' }, `📍 ${a.ex.location.label || ''} (${t('cap.approxLoc')})`) : null,
    h('h3', null, t('site.interests')),
    interestPicker({ interests: v.index.interests, selected, onCreate: (it) => { newInterests.push(it); } }),
    h('h3', null, t('site.notes')),
    notes,
    v.canWrite ? null : h('p', { class: 'warn-box' }, t('common.readonly')),
    h('div', { class: 'row end' }, discard, saveBtn),
  ));
}

export default {
  sticky: true,
  render(v) {
    const box = h('div');
    const extStatus = h('p', { class: 'muted' });
    const setStatus = () => { extStatus.textContent = bridge.installed ? t('cap.extReady') : t('cap.extMissing'); };
    setStatus();
    let current = null;
    const show = (cap) => {
      if (!cap || cap.id && current?.id === cap.id) return;
      current = cap;
      preview(v, cap, box, () => { current = null; });
    };
    const off = bridge.on((ev) => {
      if (!location.hash.startsWith('#/capture')) return off();
      setStatus();
      if (ev === 'available') bridge.request();
      if (ev === 'capture') show(bridge.peek());
    });
    if (bridge.peek()) show(bridge.peek());
    else bridge.request();

    const url = h('input', { type: 'url', placeholder: 'https://…' });
    const html = h('textarea', { rows: 6, placeholder: t('cap.pasteHere'), class: 'mono' });
    const file = h('input', { type: 'file', accept: '.html,.htm,text/html', onchange: async () => {
      const f = file.files[0];
      if (!f) return;
      html.value = await f.text();
      if (!url.value) url.value = canonicalUrl(html.value) || '';
    } });
    const go = () => {
      if (!html.value.trim()) return toast(t('cap.needHtml'), 'warn');
      const u = url.value.trim() || canonicalUrl(html.value);
      if (!u) return toast(t('cap.needUrl'), 'warn');
      url.value = u;
      show({ id: null, url: u, html: html.value, source: file.files[0] ? 'upload' : 'paste', capturedAt: new Date().toISOString() });
    };

    return h('div', { class: 'capture' },
      h('h1', null, t('cap.title')),
      h('section', { class: 'card' }, h('h2', null, `🧩 ${t('cap.fromExt')}`), extStatus),
      box,
      h('section', { class: 'card' },
        h('h2', null, `📋 ${t('cap.manual')}`),
        h('p', { class: 'muted small' }, t('cap.manualHint')),
        h('label', { class: 'field' }, t('cap.url'), url),
        h('label', { class: 'field' }, t('cap.file'), file),
        html,
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: go }, t('cap.preview')))),
    );
  },
};
