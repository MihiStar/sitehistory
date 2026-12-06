// Map of all sites with a location, the destinations, and (for the selected site) routes and stops.

import { h, money, latest, safeColor, toast } from '../core/util.js';
import { t } from '../core/i18n.js';
import { TRANSIT_TYPES } from '../addons/location-insights.js';
import { createMap, whenMounted, pinIcon, destIcon, emojiIcon, decodePolyline, DEST_COLORS } from '../core/mapkit.js';
import { makeFilter, filterChips, matchesFilter } from './components.js';
import { allTags } from '../core/autotags.js';

const state = { filter: makeFilter(), focus: null, editPins: false, view: null };

export default {
  render(v) {
    const idx = v.index;
    const el = h('div', { class: 'big-map' });
    let api = null;
    let layers = null;

    const draw = () => {
      if (!api) return;
      const { L: Lf, map } = api;
      layers?.remove();
      layers = Lf.layerGroup().addTo(map);
      idx.destinations.forEach((d, i) => {
        if (d.lat == null) return;
        Lf.marker([d.lat, d.lng], { icon: destIcon(Lf, i), zIndexOffset: 500 }).addTo(layers).bindTooltip(`${i + 1}. ${d.label}`);
      });
      const visible = idx.sites.filter((s) => s.location && matchesFilter(s, state.filter, idx));
      for (const s of visible) {
        const color = safeColor(idx.interests.find((i) => i.id === allTags(s, idx)[0])?.color || '#e8590c');
        const focused = state.focus === s.id;
        const m = Lf.marker([s.location.lat, s.location.lng], {
          icon: pinIcon(Lf, color, { size: focused ? 26 : 18, exact: !s.location.approx }),
          draggable: state.editPins && v.canWrite,
          zIndexOffset: focused ? 1000 : 0,
        }).addTo(layers);
        m.bindTooltip(`${s.title} · ${money(latest(s)?.fields?.price)}`);
        m.bindPopup(() => popup(v, s, idx));
        m.on('click', () => { state.focus = s.id; drawFocus(); });
        m.on('dragend', async () => {
          const ll = m.getLatLng();
          try {
            await v.updateSite(s.id, (x) => { x.location = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), approx: false, label: x.location?.label || null }; }, `Move pin for ${s.title}`);
            toast(t('site.pinMoved'), 'ok');
            v.enrichSite(s.id).catch((e) => toast(e.message, 'error'));
          } catch (e) { toast(e.message, 'error'); }
        });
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

    whenMounted(el, async () => {
      try {
        api = await createMap(el, state.view || {});
        api.map.on('moveend', () => { state.view = { center: api.map.getCenter(), zoom: api.map.getZoom() }; });
        draw();
      } catch (e) {
        el.replaceChildren(h('p', { class: 'error' }, e.message));
      }
    });

    const editToggle = h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: state.editPins, disabled: !v.canWrite, onchange: (e) => { state.editPins = e.target.checked; draw(); } }),
      ' ', t('map.editPins'));

    const noLoc = idx.sites.filter((s) => !s.location).length;
    return h('div', { class: 'map-page' },
      h('div', { class: 'toolbar' }, h('h1', null, t('map.title')), h('span', { class: 'spacer' }), v.updater ? editToggle : null),
      filterChips(idx, state.filter, draw),
      el,
      h('div', { class: 'legend small muted' },
        idx.destinations.map((d, i) => h('span', null, h('span', { class: 'dot', style: { background: DEST_COLORS[i % DEST_COLORS.length] } }), ` ${i + 1}. ${d.label}`)),
        h('span', null, h('span', { class: 'dot hollow' }), ` ${t('map.approx')}`),
        noLoc ? h('span', null, t('map.noLocation', { n: noLoc })) : null),
    );
  },
};

function popup(v, s, idx) {
  const li = s.addonData?.['location-insights'];
  return h('div', { class: 'map-popup' },
    h('strong', null, s.title),
    h('div', null, money(latest(s)?.fields?.price)),
    h('ul', { class: 'plain small' }, idx.destinations.map((d) => {
      const r = li?.routes?.[d.id];
      return h('li', null, `🚗 ${d.label}: ${r && !r.error ? `${r.min} min · ${r.km} km` : '–'}`);
    })),
    h('a', { href: `#/site/${s.id}` }, `${t('map.open')} →`));
}
