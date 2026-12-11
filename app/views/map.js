// Map of all sites with a location, the destinations, and (for the selected site) routes and stops.
// Side list: every listing that matches the tag filter (also those without a pin), with counts.
// Hovering a pin or a list row shows a photo preview. Pin colours: Settings live on this page.

import { h, money, latest, toast, safeColor, fmtValue, priceSeries } from '../core/util.js';
import { t } from '../core/i18n.js';
import { TRANSIT_TYPES } from '../addons/location-insights.js';
import { createMap, whenMounted, pinIcon, destIcon, emojiIcon, decodePolyline, DEST_COLORS } from '../core/mapkit.js';
import { makeFilter, filterChips, matchesFilter, changeBadge, shareButton } from './components.js';
import { pinColor, pinSettings } from '../core/pins.js';

const state = { filter: makeFilter(), focus: null, editPins: false, view: null, sort: 'price' };

/** Photo + key facts, used for pin hover and list rows. */
function preview(s) {
  const f = latest(s)?.fields || {};
  return h('div', { class: 'pin-tip' },
    s.thumb ? h('img', { src: s.thumb, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'pin-tip-empty' }, '🏠'),
    h('strong', null, s.title),
    h('div', null, money(f.price), f.area ? ` · ${fmtValue(f.area, 'area')}` : '', f.rooms ? ` · ${f.rooms} ${t('map.rooms')}` : ''),
    s.status === 'removed' ? h('div', { class: 'error small' }, `⛔ ${t('site.gone')}`) : null);
}

/** Pin colour settings: a default colour plus tags that recolour pins, highest priority first. */
function pinPanel(v, onPreview) {
  const idx = v.index;
  const cfg = pinSettings(idx);
  let defaultPin = cfg.defaultPin;
  const order = [...cfg.pinTags];
  const box = h('div');
  const nameOf = (id) => idx.interests.find((i) => i.id === id);
  const changed = () => { onPreview({ defaultPin, pinTags: [...order] }); draw(); };
  const draw = () => {
    const unused = idx.interests.filter((i) => !order.includes(i.id));
    box.replaceChildren(
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'color', value: defaultPin, oninput: (e) => { defaultPin = e.target.value; onPreview({ defaultPin, pinTags: [...order] }); } }), ` ${t('pins.default')}`)),
      h('p', { class: 'muted small' }, t('pins.hint')),
      h('ol', { class: 'pin-order' }, order.map((id, k) => h('li', null,
        h('span', { class: 'dot', style: { background: safeColor(nameOf(id)?.color) } }), ` ${nameOf(id)?.name || id} `,
        h('button', { class: 'btn tiny ghost', title: t('pins.up'), disabled: k === 0, onclick: () => { [order[k - 1], order[k]] = [order[k], order[k - 1]]; changed(); } }, '↑'),
        h('button', { class: 'btn tiny ghost', title: t('pins.down'), disabled: k === order.length - 1, onclick: () => { [order[k + 1], order[k]] = [order[k], order[k + 1]]; changed(); } }, '↓'),
        h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => { order.splice(k, 1); changed(); } }, '✕')))),
      unused.length ? h('select', { onchange: (e) => { if (e.target.value) { order.push(e.target.value); changed(); } } },
        h('option', { value: '' }, `＋ ${t('pins.addTag')}`), unused.map((i) => h('option', { value: i.id }, i.name))) : null,
      h('div', { class: 'row end' },
        h('button', { class: 'btn small primary', disabled: !v.canWrite, onclick: async () => {
          await v.store.update((x) => { x.settings.map = { ...(x.settings.map || {}), defaultPin, pinTags: [...order] }; }, 'Map pin colours');
          toast(t('common.saved'), 'ok');
        } }, t('common.save'))));
  };
  draw();
  return h('details', { class: 'pin-panel card' }, h('summary', null, `🎨 ${t('pins.title')}`), box);
}

export default {
  render(v) {
    const idx = v.index;
    const el = h('div', { class: 'big-map' });
    const listBox = h('div', { class: 'map-list' });
    const counts = h('span', { class: 'muted small' });
    const legend = h('div', { class: 'legend small muted' });
    let api = null;
    let layers = null;
    let previewCfg = null; // unsaved pin colour changes, shown live
    const markers = new Map();

    const colorOf = (s) => pinColor(s, idx, previewCfg);

    const filtered = () => idx.sites.filter((s) => matchesFilter(s, state.filter, idx));

    const sorters = {
      price: (a, b) => (latest(a)?.fields?.price ?? Infinity) - (latest(b)?.fields?.price ?? Infinity),
      priceDesc: (a, b) => (latest(b)?.fields?.price ?? -1) - (latest(a)?.fields?.price ?? -1),
      name: (a, b) => a.title.localeCompare(b.title, 'hu'),
    };

    const drawList = () => {
      const list = filtered().sort(sorters[state.sort]);
      const onMap = list.filter((s) => s.location).length;
      counts.textContent = t('map.counts', { shown: list.length, total: idx.sites.length, onMap });
      listBox.replaceChildren(...(list.length ? list.map((s) => {
        const row = h('div', { class: `map-row ${state.focus === s.id ? 'focus' : ''}` },
          h('span', { class: 'dot', style: { background: colorOf(s) } }),
          s.thumb ? h('img', { class: 'map-row-thumb', src: s.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'map-row-thumb empty' }, '🏠'),
          h('div', { class: 'map-row-text' },
            h('div', { class: 'title' }, s.title),
            h('div', { class: 'small' }, h('strong', null, money(latest(s)?.fields?.price)), ' ', changeBadge(priceSeries(s)),
              s.location ? null : h('span', { class: 'muted' }, ` · ${t('map.noPin')}`),
              s.status === 'removed' ? h('span', { class: 'error' }, ` · ⛔`) : null)),
          h('a', { href: `#/site/${s.id}`, class: 'btn tiny', title: t('map.open'), onclick: (e) => e.stopPropagation() }, '→'));
        row.addEventListener('mouseenter', () => markers.get(s.id)?.openTooltip());
        row.addEventListener('mouseleave', () => markers.get(s.id)?.closeTooltip());
        row.addEventListener('click', () => {
          const m = markers.get(s.id);
          if (!m || !api) return;
          state.focus = s.id;
          api.map.setView(m.getLatLng(), Math.max(api.map.getZoom(), 14));
          drawPins();
          markers.get(s.id)?.openPopup();
          drawList();
        });
        return row;
      }) : [h('p', { class: 'muted' }, t('sites.noMatch'))]));
    };

    const drawLegend = () => {
      const cfg = previewCfg || pinSettings(idx);
      legend.replaceChildren(
        h('span', null, h('span', { class: 'dot', style: { background: safeColor(cfg.defaultPin) } }), ` ${t('pins.defaultShort')}`),
        ...cfg.pinTags.map((id) => idx.interests.find((i) => i.id === id)).filter(Boolean)
          .map((i) => h('span', null, h('span', { class: 'dot', style: { background: safeColor(i.color) } }), ` ${i.name}`)),
        ...idx.destinations.map((d, i) => h('span', null, h('span', { class: 'dest-sq', style: { background: DEST_COLORS[i % DEST_COLORS.length] } }, i + 1), ` ${d.label}`)),
        h('span', null, h('span', { class: 'dot hollow' }), ` ${t('map.approx')}`));
    };

    const drawPins = () => {
      if (!api) return;
      const { L: Lf, map } = api;
      layers?.remove();
      markers.clear();
      layers = Lf.layerGroup().addTo(map);
      idx.destinations.forEach((d, i) => {
        if (d.lat == null) return;
        Lf.marker([d.lat, d.lng], { icon: destIcon(Lf, i), zIndexOffset: 500 }).addTo(layers).bindTooltip(`${i + 1}. ${d.label}`);
      });
      const visible = filtered().filter((s) => s.location);
      for (const s of visible) {
        const focused = state.focus === s.id;
        const m = Lf.marker([s.location.lat, s.location.lng], {
          icon: pinIcon(Lf, colorOf(s), { size: focused ? 26 : 18, exact: !s.location.approx }),
          draggable: state.editPins && v.canWrite,
          zIndexOffset: focused ? 1000 : 0,
        }).addTo(layers);
        m.bindTooltip(() => preview(s), { direction: 'top', offset: [0, -12], opacity: 1, className: 'pin-tip-wrap' });
        m.bindPopup(() => popup(v, s, idx));
        m.on('click', () => { state.focus = s.id; drawFocus(); drawList(); });
        m.on('dragend', async () => {
          const ll = m.getLatLng();
          try {
            await v.updateSite(s.id, (x) => { x.location = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), approx: false, label: x.location?.label || null }; }, `Move pin for ${s.title}`);
            toast(t('site.pinMoved'), 'ok');
            v.enrichSite(s.id).catch((e) => toast(e.message, 'error'));
          } catch (e) { toast(e.message, 'error'); }
        });
        markers.set(s.id, m);
      }
      drawFocus();
      if (!state.view && visible.length) {
        map.fitBounds(visible.map((s) => [s.location.lat, s.location.lng]), { padding: [40, 40], maxZoom: 14 });
      }
    };

    let focusLayer = null;
    const drawFocus = () => {
      if (!api) return;
      const { L: Lf } = api;
      focusLayer?.remove();
      focusLayer = Lf.layerGroup().addTo(api.map);
      const s = idx.sites.find((x) => x.id === state.focus);
      const li = s?.addonData?.['location-insights'];
      if (!li) return;
      idx.destinations.forEach((d, i) => {
        const r = li.routes?.[d.id];
        if (r?.polyline) Lf.polyline(decodePolyline(r.polyline), { color: DEST_COLORS[i % DEST_COLORS.length], weight: 4, opacity: 0.7 }).addTo(focusLayer);
      });
      for (const st of li.transit?.stops || []) {
        Lf.marker([st.lat, st.lng], { icon: emojiIcon(Lf, TRANSIT_TYPES[st.type]?.icon || '•') }).addTo(focusLayer)
          .bindTooltip(`${st.name}${st.lines.length ? ` (${st.lines.slice(0, 8).join(', ')})` : ''} · ${st.dist} m`);
      }
    };

    const redraw = () => { drawPins(); drawList(); drawLegend(); };

    whenMounted(el, async () => {
      try {
        api = await createMap(el, state.view || {});
        api.map.on('moveend', () => { state.view = { center: api.map.getCenter(), zoom: api.map.getZoom() }; });
        drawPins();
      } catch (e) {
        el.replaceChildren(h('p', { class: 'error' }, e.message));
      }
    });
    drawList();
    drawLegend();

    const editToggle = h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: state.editPins, disabled: !v.canWrite, onchange: (e) => { state.editPins = e.target.checked; drawPins(); } }),
      ' ', t('map.editPins'));
    const sortSel = h('select', { onchange: (e) => { state.sort = e.target.value; drawList(); } },
      [['price', 'sort.priceAsc'], ['priceDesc', 'sort.priceDesc'], ['name', 'sort.name']].map(([k, l]) => h('option', { value: k, selected: state.sort === k }, t(l))));

    return h('div', { class: 'map-page' },
      h('div', { class: 'toolbar' }, h('h1', null, t('map.title')), counts, h('span', { class: 'spacer' }), shareButton(idx, state.filter), v.updater ? editToggle : null),
      filterChips(idx, state.filter, redraw),
      v.updater ? pinPanel(v, (cfg) => { previewCfg = cfg; drawPins(); drawList(); drawLegend(); }) : null,
      h('div', { class: 'map-layout' },
        el,
        h('aside', { class: 'map-side' }, h('div', { class: 'row' }, h('strong', null, t('map.list')), h('span', { class: 'spacer' }), sortSel), listBox)),
      legend,
    );
  },
};

function popup(v, s, idx) {
  const li = s.addonData?.['location-insights'];
  return h('div', { class: 'map-popup' },
    preview(s),
    h('ul', { class: 'plain small' }, idx.destinations.map((d) => {
      const r = li?.routes?.[d.id];
      return h('li', null, `🚗 ${d.label}: ${r && !r.error ? `${r.min} min · ${r.km} km` : '–'}`);
    })),
    h('a', { href: `#/site/${s.id}` }, `${t('map.open')} →`));
}
