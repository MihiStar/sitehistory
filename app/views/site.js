import { h, money, fmtDate, latest, priceSeries, toast, modal, downloadText, safeColor } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { addonById, enrichers, generic, extractorFor } from '../addons/index.js';
import { sha256Hex } from '../core/crypto.js';
import { TRANSIT_TYPES } from '../addons/location-insights.js';
import { parseCoords, parseMapsLink, isShortMapsLink, searchAddress, reverseGeocode, googleMapsUrl, streetViewUrl, addressText, streetViewPoint } from '../core/geo.js';
import { createMap, whenMounted, pinIcon, destIcon, emojiIcon, decodePolyline, DEST_COLORS } from '../core/mapkit.js';
import { chip, siteChips, interestPicker, changeBadge, fieldsTable, detailsTable, priceChart, snapshotFrame } from './components.js';
import { allTags, autoTags } from '../core/autotags.js';
import { pinColor } from '../core/pins.js';

export async function openSnapshot(v, site, version) {
  const body = h('div', { class: 'muted' }, t('common.loading'));
  modal(`${site.title} – ${fmtDate(version.capturedAt)}`, body, { wide: true });
  try {
    const snap = await v.store.readSnapshot(version.file);
    body.replaceChildren(
      h('div', { class: 'row' },
        h('a', { href: snap.url, target: '_blank', rel: 'noopener noreferrer', class: 'small' }, snap.url, ' ↗'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: () => downloadText(`${site.id}-${version.id}.html`, snap.html, 'text/html') }, `⬇ ${t('site.downloadHtml')}`)),
      snapshotFrame(snap.html, snap.url));
  } catch (e) {
    body.replaceChildren(h('p', { class: 'error' }, e.message));
  }
}

/** Saves an exact location for the site and recalculates routes and transit. */
async function setLocation(v, site, { lat, lng, label = null, address = null }) {
  if (!v.updater) return;
  if (!v.canWrite) return toast(t('common.readonly'), 'warn');
  // Name the spot in words (nearest address in the map data) so it can be shown as text.
  if (!label) label = await reverseGeocode(lat, lng).catch(() => null);
  // Street View point: on the street in front of the house, facing it.
  const street = await streetViewPoint({ lat, lng }, address || addressText(site.address)).catch(() => null);
  await v.updateSite(site.id, (s) => {
    s.location = { lat, lng, approx: false, label: label || null, ...(street ? { street } : {}) };
    if (address) s.address = address;
  }, `Set location for ${site.title}`);
  toast(t('site.pinMoved'), 'ok');
  v.enrichSite(site.id).catch((e) => toast(e.message, 'error'));
}

/** Type an address, coordinates or a Google Maps link to place the pin exactly. */
function addressBox(v, site) {
  const input = h('input', { type: 'text', placeholder: t('loc.placeholder'), class: 'grow', disabled: !v.canWrite });
  const results = h('div', { class: 'loc-results' });
  const btn = h('button', { class: 'btn small primary', type: 'submit', disabled: !v.canWrite }, `🔎 ${t('loc.search')}`);
  const pick = (hit) => {
    results.replaceChildren();
    return setLocation(v, site, hit);
  };
  const run = async () => {
    const text = input.value.trim();
    if (!text) return;
    const direct = parseCoords(text) || parseMapsLink(text);
    // A Google Maps place link carries the place name ("Csömör, Ibolya u. 7") – that is the exact address.
    if (direct) return pick({ lat: direct.lat, lng: direct.lng, address: direct.name || null });
    if (isShortMapsLink(text)) {
      results.replaceChildren(h('p', { class: 'warn-box small' }, t('loc.shortLink')));
      return;
    }
    btn.disabled = true;
    results.replaceChildren(h('p', { class: 'muted small' }, t('common.loading')));
    try {
      const hits = await searchAddress(text, site.location);
      results.replaceChildren(...(hits.length
        // The typed text becomes the exact address; the map match only places the pin.
        ? [h('ul', { class: 'plain loc-list' }, hits.map((x) => h('li', null,
          h('button', { class: 'btn small ghost loc-hit', onclick: () => pick({ ...x, address: text }) }, `📍 ${x.label}`))))]
        : [h('p', { class: 'muted small' }, t('loc.none'))]));
    } catch (e) {
      results.replaceChildren(h('p', { class: 'error small' }, e.message));
    } finally {
      btn.disabled = false;
    }
  };
  return h('div', { class: 'loc-box' },
    h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); run(); } }, input, btn),
    h('p', { class: 'muted small' }, t('loc.hint')),
    results);
}

/**
 * Where the listing is, in words: the exact address (Pontos cím) and where the pin is, plus
 * buttons to open the spot in Google Maps and Street View. Shown to everyone.
 */
function locationSummary(v, site) {
  const loc = site.location;
  const address = addressText(site.address);
  if (!loc && !address) return null;
  const pinText = h('span', null, loc?.label || '…');
  if (loc && !loc.label) {
    // Older pins have no name yet: look it up for display (not saved, so viewing never writes).
    reverseGeocode(loc.lat, loc.lng).then((l) => { pinText.textContent = l || t('addr.unknown'); }).catch(() => { pinText.textContent = t('addr.unknown'); });
  }
  const streetLink = loc ? h('a', { class: 'btn tiny', href: streetViewUrl(loc, loc.street), target: '_blank', rel: 'noopener noreferrer', title: t('addr.streetViewHint') }, `👁 ${t('addr.streetView')}`) : null;
  if (loc && !loc.street && !loc.approx) {
    // Older pins: work out the street point now (display only, never written while just viewing).
    streetViewPoint(loc, address).then((st) => { if (st) streetLink.href = streetViewUrl(loc, st); }).catch(() => {});
  }
  return h('div', { class: 'loc-summary' },
    address ? h('div', { class: 'loc-line big' }, '📍 ', h('strong', null, `${t('addr.title')}: `), address) : null,
    loc ? h('div', { class: 'loc-line' },
      `${loc.approx ? '◌' : '📌'} `, h('span', { class: 'muted' }, `${loc.approx ? t('addr.pinApprox') : t('addr.pin')}: `), pinText,
      h('span', { class: 'muted small' }, ` (${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)})`)) : null,
    loc ? h('div', { class: 'row' },
      h('a', { class: 'btn small', href: googleMapsUrl(loc, address), target: '_blank', rel: 'noopener noreferrer', title: address ? t('addr.mapsByAddress') : t('addr.mapsByPin') }, `🗺️ ${t('addr.openMaps')}`),
      streetLink) : null);
}

/** "Pontos cím" editor (updaters). Trip links use it as the starting point. */
function exactAddressEditor(v, site) {
  if (!v.updater) return null;
  const input = h('input', { type: 'text', value: site.address || '', placeholder: t('addr.placeholder'), class: 'grow', disabled: !v.canWrite });
  return h('div', { class: 'exact-addr' },
    h('label', { class: 'field' }, h('strong', null, t('addr.edit')),
      h('form', {
        class: 'row',
        onsubmit: async (e) => {
          e.preventDefault();
          const raw = input.value.trim();
          // A Google Maps link (or coordinates) here: take the address from it AND move the pin to it.
          const point = parseMapsLink(raw) || parseCoords(raw);
          if (point) {
            await setLocation(v, site, { lat: point.lat, lng: point.lng, address: point.name || null });
            if (!point.name) toast(t('addr.linkNoName'), 'warn', 7000);
            return;
          }
          if (isShortMapsLink(raw)) return toast(t('loc.shortLink'), 'warn', 8000);
          // The street name may have changed: work out the Street View point again.
          const street = site.location ? await streetViewPoint(site.location, raw).catch(() => null) : null;
          await v.updateSite(site.id, (s) => {
            s.address = raw;
            if (street && s.location) s.location.street = street;
          }, `Exact address for ${site.title}`);
          toast(t('common.saved'), 'ok');
        },
      }, input, h('button', { class: 'btn small', type: 'submit', disabled: !v.canWrite }, t('common.save')))),
    h('div', { class: 'muted small' }, t('addr.hint')));
}

function locationMap(v, site) {
  const el = h('div', { class: 'mini-map' });
  whenMounted(el, async () => {
    try {
      const loc = site.location;
      const { L: Lf, map } = await createMap(el, { center: loc ? [loc.lat, loc.lng] : [47.5, 19.2], zoom: loc ? 13 : 9 });
      const li = site.addonData?.['location-insights'];
      v.index.destinations.forEach((d, i) => {
        if (d.lat == null) return;
        Lf.marker([d.lat, d.lng], { icon: destIcon(Lf, i), title: d.label }).addTo(map).bindTooltip(d.label);
        const r = li?.routes?.[d.id];
        if (r?.polyline) Lf.polyline(decodePolyline(r.polyline), { color: DEST_COLORS[i % DEST_COLORS.length], weight: 4, opacity: 0.65 }).addTo(map);
      });
      for (const s of li?.transit?.stops || []) {
        Lf.marker([s.lat, s.lng], { icon: emojiIcon(Lf, TRANSIT_TYPES[s.type]?.icon || '•') }).addTo(map)
          .bindTooltip(`${s.name}${s.lines.length ? ` (${s.lines.slice(0, 8).join(', ')})` : ''} · ${s.dist} m`);
      }
      const place = (ll) => setLocation(v, site, { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) });
      const color = pinColor(site, v.index);
      if (loc) {
        const m = Lf.marker([loc.lat, loc.lng], { draggable: v.canWrite, icon: pinIcon(Lf, color, { size: 24, exact: !loc.approx }), zIndexOffset: 1000 }).addTo(map);
        m.bindTooltip(loc.approx ? (v.updater ? t('site.pinApprox') : t('site.approxViewer')) : t('site.pinExact'));
        m.on('dragend', () => place(m.getLatLng()));
      } else {
        map.on('click', (e) => place(e.latlng));
      }
    } catch (e) {
      el.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  });
  return el;
}

function manualPriceForm(v, site) {
  const date = h('input', { type: 'date', required: true });
  const price = h('input', { type: 'number', step: '0.01', min: '0', placeholder: 'M Ft', class: 'w-num', required: true });
  const note = h('input', { type: 'text', placeholder: t('site.priceNote') });
  return h('form', {
    class: 'row',
    onsubmit: async (e) => {
      e.preventDefault();
      const p = parseFloat(price.value);
      if (!date.value || !p) return;
      await v.updateSite(site.id, (s) => {
        s.manualPrices.push({ date: date.value, price: Math.round(p * 1e6), note: note.value.trim() });
      }, `Add known price for ${site.title}`);
      toast(t('common.saved'), 'ok');
    },
  }, date, price, note, h('button', { class: 'btn small', type: 'submit' }, `＋ ${t('site.addPrice')}`));
}

export default {
  async render(v, { args }) {
    const idx = v.index;
    const site = idx.sites.find((s) => s.id === args[0]);
    if (!site) return h('div', { class: 'card' }, t('site.notFound'), ' ', h('a', { href: '#/' }, t('nav.sites')));
    const addon = addonById(site.addon) || generic;
    const lv = latest(site);
    const ro = !v.canWrite;
    const pts = priceSeries(site);

    // Change the saved link (e.g. the same house found on ingatlan.com, which has a better addon).
    // The site keeps its id and history; the new page's id goes to altIds so captures/checks of it land here.
    const linkBox = h('div');
    const editLink = () => {
      const input = h('input', { type: 'url', value: site.url, class: 'grow', required: true });
      const msg = h('p', { class: 'error small' });
      linkBox.replaceChildren(h('form', { class: 'card link-edit', onsubmit: async (e) => {
        e.preventDefault();
        let url;
        try { url = new URL(input.value.trim()).href; } catch { msg.textContent = t('site.linkBad'); return; }
        if (!/^https?:$/.test(new URL(url).protocol)) { msg.textContent = t('site.linkBad'); return; }
        if (url === site.url) { linkBox.replaceChildren(); return; }
        const na = extractorFor(url, idx);
        const key = na.siteKey?.(url, null) || generic.siteKey(url);
        const newId = (await sha256Hex(key)).slice(0, 12);
        const other = idx.sites.find((s) => s.id !== site.id && (s.id === newId || s.altIds?.includes(newId)));
        if (other) { msg.replaceChildren(t('site.linkTaken'), ' ', h('a', { href: `#/site/${other.id}` }, other.title)); return; }
        await v.updateSite(site.id, (s) => {
          s.previousUrls = [...(s.previousUrls || []), { url: s.url, until: new Date().toISOString() }];
          s.url = url;
          s.key = key;
          s.addon = na.id;
          if (newId !== s.id) s.altIds = [...new Set([...(s.altIds || []), newId])];
          s.status = null;
          s.removedAt = null;
        }, `Change link: ${site.title}`);
        toast(t('site.linkSaved'), 'ok', 6000);
      } },
      h('label', null, t('site.linkNew')),
      h('div', { class: 'row' }, input,
        h('button', { class: 'btn primary', type: 'submit' }, t('common.save')),
        h('button', { class: 'btn ghost', onclick: () => linkBox.replaceChildren() }, t('common.cancel'))),
      h('p', { class: 'muted small' }, t('site.linkHint')),
      msg));
      input.select();
    };

    // Manual override for "no longer available" (e.g. a wrong automatic mark, or sold but still online).
    const setGone = (gone) => v.updateSite(site.id, (s) => {
      s.status = gone ? 'removed' : null;
      s.removedAt = gone ? new Date().toISOString() : null;
    }, `${gone ? 'Mark no longer available' : 'Mark available'}: ${site.title}`);

    const del = async () => {
      if (!confirm(t('site.confirmDelete', { title: site.title }))) return;
      await v.store.update((x) => { x.sites = x.sites.filter((s) => s.id !== site.id); }, `Remove ${site.title}`);
      v.nav('#/');
    };

    // Interests
    const selected = new Set(site.interests);
    const saveInterests = () => v.updateSite(site.id, (s) => { s.interests = [...selected]; }, `Interests for ${site.title}`);
    const picker = interestPicker({
      interests: idx.interests,
      selected,
      disabled: ro,
      onCreate: (it) => v.store.update((x) => { x.interests.push(it); }, `New interest ${it.name}`),
      onChange: () => saveInterests().catch((e) => toast(e.message, 'error')),
    });

    // Auto-tags added by rules (Settings → Auto-tags); they can't be toggled here.
    const autos = [...autoTags(site, idx)].map((id) => idx.interests.find((i) => i.id === id)).filter(Boolean);
    const autoLine = autos.length
      ? h('div', { class: 'auto-line' }, h('span', { class: 'muted small' }, `${t('auto.added')}: `), autos.map((i) => chip(i, { auto: true })),
        h('a', { href: '#/settings', class: 'small' }, t('auto.edit')))
      : null;

    // Notes
    const notes = h('textarea', { rows: 3, placeholder: t('site.notesPlaceholder'), disabled: ro }, site.notes);
    const saveNotes = h('button', { class: 'btn small', disabled: ro, onclick: async () => {
      await v.updateSite(site.id, (s) => { s.notes = notes.value; }, `Notes for ${site.title}`);
      toast(t('common.saved'), 'ok');
    } }, t('common.save'));

    // All details + description (from the latest snapshot)
    const detailsBox = h('div');
    const showDetails = h('button', { class: 'btn small ghost', onclick: async () => {
      showDetails.disabled = true;
      try {
        const snap = await v.store.readSnapshot(lv.file);
        const ex = (addonById(snap.addon) || addon).extract({ html: snap.html, url: snap.url });
        detailsBox.replaceChildren(detailsTable(ex.details), ex.text ? h('pre', { class: 'page-text' }, ex.text) : null);
        showDetails.remove();
      } catch (e) {
        detailsBox.replaceChildren(h('p', { class: 'error' }, e.message));
      }
    } }, t('site.showDetails'));

    // Versions (newest first)
    const versions = [...site.versions].reverse();
    const versionRows = versions.map((ver, i) => {
      const prev = versions[i + 1];
      const priceChanged = prev && prev.fields?.price !== ver.fields?.price;
      return h('tr', null,
        h('td', null, fmtDate(ver.capturedAt)),
        h('td', { class: priceChanged ? 'changed' : '' }, money(ver.fields?.price)),
        h('td', { class: 'muted small' }, t(`source.${ver.source || 'extension'}`)),
        h('td', { class: 'actions' },
          h('button', { class: 'btn tiny', onclick: () => openSnapshot(v, site, ver) }, t('site.view')),
          prev ? h('a', { class: 'btn tiny', href: `#/compare/${site.id}?a=${prev.id}&b=${ver.id}` }, t('site.diffPrev')) : null));
    });

    const enricherPanels = enrichers(idx).filter((a) => a.panel).map((a) =>
      h('section', { class: 'card' }, h('h2', null, L(a.name)), a.panel(site, v)));

    return h('div', { class: 'site-page' },
      h('div', { class: 'site-head' },
        h('div', null,
          site.status === 'removed' ? h('div', { class: 'warn-box' }, `⛔ ${t('site.goneSince', { date: fmtDate(site.removedAt, false) })} `,
            v.canWrite ? h('button', { class: 'btn small', onclick: () => setGone(false) }, `✓ ${t('site.markAvailable')}`) : null) : null,
          h('h1', null, site.title),
          h('div', { class: 'link-row' },
            h('a', { href: site.url, target: '_blank', rel: 'noopener noreferrer', class: 'muted small break' }, site.url, ' ↗'),
            v.canWrite ? h('button', { class: 'btn tiny ghost', title: t('site.linkChange'), onclick: editLink }, `✏️ ${t('site.linkChange')}`) : null),
          site.previousUrls?.length ? h('div', { class: 'muted small' }, `${t('site.linkEarlier')}: `,
            site.previousUrls.map((p, i) => [i ? ', ' : '', h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', class: 'break' }, (() => { try { return new URL(p.url).host; } catch { return p.url; } })())])) : null,
          linkBox,
          h('div', { class: 'dates small' },
            h('span', null, `🔄 ${t('site.checkedAt')}: `, h('strong', null, fmtDate(site.lastCheckedAt || latest(site)?.capturedAt))),
            h('span', null, `★ ${t('site.updatedAt')}: `, h('strong', null, fmtDate(latest(site)?.capturedAt))))),
        h('div', { class: 'actions' },
          // Check just this page through the extension (opens the Check page, which starts right away).
          v.updater ? h('a', { class: 'btn primary', href: `#/check?site=${site.id}`, title: t('site.checkHint') }, `🔄 ${t('site.check')}`) : null,
          site.versions.length > 1 ? h('a', { class: 'btn', href: `#/compare/${site.id}` }, `⇄ ${t('site.compare')}`) : null,
          v.canWrite && site.status !== 'removed' ? h('button', { class: 'btn ghost', title: t('site.markGoneHint'), onclick: () => setGone(true) }, `⛔ ${t('site.markGone')}`) : null,
          v.updater ? h('button', { class: 'btn danger', disabled: ro, onclick: del }, t('common.delete')) : null)),

      h('div', { class: 'cols' },
        h('div', { class: 'col' },
          h('section', { class: 'card' },
            h('div', { class: 'price-row big' }, h('span', { class: 'price' }, money(lv?.fields?.price)), changeBadge(pts)),
            fieldsTable(addon.fieldDefs, lv?.fields),
            lv ? showDetails : null,
            detailsBox),
          h('section', { class: 'card' },
            h('h2', null, t('site.priceHistory')),
            priceChart(pts),
            pts.length < 2 && v.updater ? h('p', { class: 'muted small' }, t('site.priceHistoryHint')) : null,
            site.manualPrices.length ? h('ul', { class: 'plain small' }, site.manualPrices.map((m, i) => h('li', null,
              `${fmtDate(m.date, false)}: ${money(m.price)}${m.note ? ` – ${m.note}` : ''} `,
              ro ? null : h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => v.updateSite(site.id, (s) => { s.manualPrices.splice(i, 1); }, 'Remove known price') }, '✕')))) : null,
            ro ? null : manualPriceForm(v, site)),
          h('section', { class: 'card' },
            h('h2', null, t('site.versions', { n: site.versions.length })),
            h('table', { class: 'list' },
              h('thead', null, h('tr', null, h('th', null, t('site.captured')), h('th', null, t('field.price')), h('th', null, t('site.source')), h('th', null, ''))),
              h('tbody', null, versionRows)),
            site.lastCheckedAt ? h('p', { class: 'muted small' }, t('site.lastChecked', { date: fmtDate(site.lastCheckedAt), n: site.checks || 1 })) : null),
        ),
        h('div', { class: 'col' },
          v.updater
            ? h('section', { class: 'card' }, h('h2', null, t('site.interests')), picker, autoLine)
            : (allTags(site, idx).length ? h('section', { class: 'card' }, h('h2', null, t('site.interests')),
              h('div', { class: 'chips' }, siteChips(site, idx))) : null),
          v.updater
            ? h('section', { class: 'card' }, h('h2', null, t('site.notes')), notes, h('div', { class: 'row end' }, saveNotes))
            : (site.notes ? h('section', { class: 'card' }, h('h2', null, t('site.notes')), h('p', { class: 'pre-line' }, site.notes)) : null),
          h('section', { class: 'card' },
            h('h2', null, t('site.location')),
            locationSummary(v, site),
            v.updater
              ? [h('p', { class: 'muted small' }, site.location ? (site.location.approx ? t('site.dragHint') : t('site.exactHint')) : t('site.clickHint')), addressBox(v, site)]
              : (site.location?.approx ? h('p', { class: 'muted small' }, t('site.approxViewer')) : null),
            site.location || v.updater ? locationMap(v, site) : h('p', { class: 'muted' }, t('site.noLocationViewer')),
            exactAddressEditor(v, site)),
          enricherPanels,
        ),
      ),
    );
  },
};
