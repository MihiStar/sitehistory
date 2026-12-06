// Addon: location insights for any site that has a map location.
//  - Car route (distance, time, line on the map) to each destination, via the public OSRM server.
//  - Nearby public transport stops from OpenStreetMap (Overpass), grouped by type, with line numbers.
//  - One-click trip links (Google Maps) and saved transit trips you enter by hand.
// Results are stored with the site automatically, so they stay available offline and on every device.

import { h, toast, fmtDate } from '../core/util.js';
import { t, L } from '../core/i18n.js';
import { DEST_COLORS } from '../core/mapkit.js';
import { addressText, overpassQuery } from '../core/geo.js';

const ID = 'location-insights';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';

export const TRANSIT_TYPES = {
  metro: { icon: 'Ⓜ️', label: { en: 'Metro', hu: 'Metró' } },
  hev: { icon: '🚈', label: { en: 'HÉV (suburban rail)', hu: 'HÉV' } },
  train: { icon: '🚆', label: { en: 'Train', hu: 'Vonat' } },
  tram: { icon: '🚋', label: { en: 'Tram', hu: 'Villamos' } },
  trolleybus: { icon: '🚎', label: { en: 'Trolleybus', hu: 'Trolibusz' } },
  bus: { icon: '🚌', label: { en: 'Bus', hu: 'Busz' } },
};
const ORDER = Object.keys(TRANSIT_TYPES);

export function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

async function carRoute(from, to) {
  const r = await fetch(`${OSRM}${from.lng},${from.lat};${to.lng},${to.lat}?overview=simplified&geometries=polyline`);
  if (!r.ok) throw new Error(`OSRM HTTP ${r.status}`);
  const j = await r.json();
  if (j.code !== 'Ok' || !j.routes?.length) throw new Error(`OSRM: ${j.code}`);
  const rt = j.routes[0];
  return { km: Math.round(rt.distance / 100) / 10, min: Math.round(rt.duration / 60), polyline: rt.geometry };
}

const isHev = (s) => /H[ÉE]V/i.test(s || '');

function typeFromRoute(tags) {
  const r = tags.route;
  if (r === 'subway') return 'metro';
  if (r === 'light_rail' || ((r === 'train' || r === 'railway') && isHev(`${tags.network} ${tags.operator} ${tags.name}`))) return 'hev';
  if (r === 'train') return 'train';
  if (r === 'tram') return 'tram';
  if (r === 'trolleybus') return 'trolleybus';
  if (r === 'bus') return 'bus';
  return null;
}

function typeFromStop(tags) {
  if (tags.subway === 'yes' || tags.station === 'subway' || tags.railway === 'subway_entrance') return 'metro';
  if (tags.railway === 'tram_stop' || tags.tram === 'yes') return 'tram';
  const rail = tags.railway === 'station' || tags.railway === 'halt' || tags.train === 'yes' || tags.light_rail === 'yes' || tags.station === 'light_rail';
  if (rail) {
    return tags.light_rail === 'yes' || tags.station === 'light_rail' || isHev(`${tags.network} ${tags.operator} ${tags.name}`) ? 'hev' : 'train';
  }
  if (tags.trolleybus === 'yes') return 'trolleybus';
  if (tags.highway === 'bus_stop' || tags.bus === 'yes' || tags.public_transport === 'platform') return 'bus';
  return null;
}

const overpass = (query) => overpassQuery(query, { timeoutMs: 25000 });

export async function nearbyTransit(loc) {
  const p = `${loc.lat},${loc.lng}`;
  const q = `[out:json][timeout:25];
(
  nwr(around:900,${p})[highway=bus_stop];
  nwr(around:900,${p})[public_transport=platform];
  nwr(around:2500,${p})[railway~"^(station|halt|tram_stop|subway_entrance)$"];
  nwr(around:2500,${p})[public_transport=station];
)->.s;
.s out center tags;
(rel(bn.s)[type=route]; rel(bw.s)[type=route];);
out body;`;
  const j = await overpass(q);
  const stops = new Map();
  const lines = new Map(); // "node/123" -> [{ref, type}]
  for (const el of j.elements) {
    if (el.type === 'relation' && el.tags?.type === 'route') {
      const type = typeFromRoute(el.tags);
      const ref = el.tags.ref || el.tags.name;
      if (!type || !ref) continue;
      for (const m of el.members || []) {
        const k = `${m.type}/${m.ref}`;
        if (!lines.has(k)) lines.set(k, []);
        lines.get(k).push({ ref, type });
      }
    } else if (el.tags) {
      const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
      if (lat == null) continue;
      stops.set(`${el.type}/${el.id}`, { tags: el.tags, lat, lng });
    }
  }
  const grouped = new Map();
  for (const [k, s] of stops) {
    const routeLines = lines.get(k) || [];
    const fromRoutes = routeLines.map((l) => l.type).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0];
    const type = fromRoutes || typeFromStop(s.tags);
    const name = s.tags.name || s.tags['name:hu'] || s.tags.ref;
    if (!type || !name) continue;
    const dist = distanceM(loc, s);
    const gk = `${type}|${name}`;
    const g = grouped.get(gk);
    const refs = routeLines.filter((l) => l.type === type).map((l) => l.ref);
    if (!g) grouped.set(gk, { type, name, dist, lat: s.lat, lng: s.lng, lines: new Set(refs) });
    else {
      refs.forEach((r) => g.lines.add(r));
      if (dist < g.dist) Object.assign(g, { dist, lat: s.lat, lng: s.lng });
    }
  }
  const all = [...grouped.values()]
    .map((g) => ({ ...g, lines: [...g.lines].sort((a, b) => a.localeCompare(b, 'hu', { numeric: true })) }))
    .sort((a, b) => a.dist - b.dist);
  const result = [];
  for (const type of ORDER) result.push(...all.filter((s) => s.type === type).slice(0, 6));
  return { stops: result };
}

export function nearestStop(site, types) {
  const stops = site.addonData?.[ID]?.transit?.stops || [];
  return stops.filter((s) => types.includes(s.type)).sort((a, b) => a.dist - b.dist)[0] || null;
}

/** Trip link; starts from the typed exact address when there is one (Google finds house numbers well). */
const gmaps = (from, to, mode) => {
  const origin = typeof from === 'string' ? encodeURIComponent(from) : `${from.lat},${from.lng}`;
  const dest = to.address ? encodeURIComponent(to.address) : `${to.lat},${to.lng}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=${mode}`;
};

export default {
  id: ID,
  kind: 'enricher',
  version: '1.0.0',
  name: { en: 'Location insights', hu: 'Helyszín elemzés' },
  description: {
    en: 'Car routes to your destinations, nearby public transport grouped by type, trip links and saved trips.',
    hu: 'Autós útvonal a célpontokhoz, közeli tömegközlekedés típus szerint, útvonal linkek és mentett utazások.',
  },

  /** Returns fresh data for site.addonData['location-insights']; reuses whatever is still valid. */
  /**
   * `force` (Refresh button): look everything up again. If a lookup fails, the last good result for
   * the same pin is kept (marked stale) instead of being replaced by the error.
   */
  async enrich(site, { index, force = false }) {
    const loc = site.location;
    if (!loc) return null;
    const prev = site.addonData?.[ID] || {};
    const sameFrom = prev.from?.lat === loc.lat && prev.from?.lng === loc.lng;
    const now = new Date().toISOString();
    const errText = (e) => (e?.code === 'overpass-busy' ? 'overpass-busy' : String(e?.message || e));
    const routes = {};
    for (const d of index.destinations) {
      if (d.lat == null || d.lng == null) continue;
      const key = `${d.lat},${d.lng}`;
      const old = sameFrom ? prev.routes?.[d.id] : null;
      const oldGood = old && old.key === key && !old.error ? old : null;
      if (oldGood && !force) {
        routes[d.id] = oldGood;
        continue;
      }
      try {
        routes[d.id] = { ...(await carRoute(loc, d)), key, computedAt: now };
      } catch (e) {
        routes[d.id] = oldGood ? { ...oldGood, stale: true } : { error: errText(e), key };
      }
    }
    const oldTransit = sameFrom && prev.transit && !prev.transit.error ? prev.transit : null;
    let transit = oldTransit && !force ? oldTransit : null;
    if (!transit) {
      try {
        transit = { ...(await nearbyTransit(loc)), computedAt: now };
      } catch (e) {
        transit = oldTransit ? { ...oldTransit, stale: true, lastError: errText(e) } : { error: errText(e), computedAt: now };
      }
    }
    return { from: { lat: loc.lat, lng: loc.lng }, routes, transit, trips: prev.trips || {}, updatedAt: now };
  },

  tableColumns(index) {
    const cols = index.destinations.map((d) => ({
      key: `car:${d.id}`,
      label: `🚗 ${d.label}`,
      value: (s) => s.addonData?.[ID]?.routes?.[d.id]?.min ?? null,
      fmt: (v) => (v == null ? '–' : `${v} min`),
    }));
    const stopCol = (key, label, types) => ({
      key,
      label,
      value: (s) => nearestStop(s, types)?.dist ?? null,
      fmt: (v, s) => {
        const st = nearestStop(s, types);
        return st ? `${TRANSIT_TYPES[st.type].icon} ${st.name} · ${st.dist} m` : '–';
      },
    });
    cols.push(stopCol('rail', t('li.nearestRail'), ['metro', 'hev', 'train', 'tram']));
    cols.push(stopCol('bus', t('li.nearestBus'), ['bus', 'trolleybus']));
    return cols;
  },

  panel(site, v) {
    if (!site.location) return h('p', { class: 'muted' }, t('li.noLocation'));
    const data = site.addonData?.[ID];
    const from = addressText(site.address) || site.location;
    const ro = !v.canWrite;

    const refresh = h('button', {
      class: 'btn small',
      onclick: async () => {
        refresh.disabled = true;
        refresh.textContent = t('li.working');
        try {
          await v.enrichSite(site.id, { force: true });
        } catch (e) {
          toast(e.message, 'error');
          refresh.disabled = false;
          refresh.textContent = `↻ ${t('li.refresh')}`;
        }
      },
    }, `↻ ${t('li.refresh')}`);

    const saveTrips = (destId, fn) => v.updateSite(site.id, (s) => {
      const li = (s.addonData[ID] ||= {});
      const trips = (li.trips ||= {});
      trips[destId] = fn(trips[destId] || []);
    }, `Save trip for ${site.title}`);

    const routeRows = v.index.destinations.map((d, i) => {
      const r = data?.routes?.[d.id];
      const trips = data?.trips?.[d.id] || [];
      const hasCoords = d.lat != null;
      const car = !hasCoords ? t('li.destNoCoords') : !r ? '…' : r.error ? `⚠ ${r.error}` : `${r.km} km · ${r.min} min`;
      const form = tripForm(async (trip) => {
        await saveTrips(d.id, (list) => [...list, trip]);
        toast(t('li.tripSaved'), 'ok');
      });
      form.hidden = true;
      return h('div', { class: 'route-row' },
        h('div', { class: 'route-head' },
          h('span', { class: 'dot', style: { background: DEST_COLORS[i % DEST_COLORS.length] } }),
          h('strong', null, d.label),
          h('span', { class: 'muted small' }, d.address || ''),
        ),
        h('div', { class: 'route-body' },
          h('span', { class: 'car' }, '🚗 ', car),
          hasCoords ? [
            h('a', { href: gmaps(from, d, 'driving'), target: '_blank', rel: 'noopener noreferrer', class: 'small' }, t('li.openCar')),
            h('a', { href: gmaps(from, d, 'transit'), target: '_blank', rel: 'noopener noreferrer', class: 'small' }, t('li.openTransit')),
          ] : null,
          ro ? null : h('button', { class: 'btn small ghost', onclick: () => { form.hidden = !form.hidden; } }, `＋ ${t('li.saveTrip')}`),
        ),
        trips.length ? h('ul', { class: 'trips' }, trips.map((tr, ti) => h('li', null,
          `🚆 ${tr.minutes} min`,
          tr.transfers != null ? ` · ${t('li.transfers', { n: tr.transfers })}` : '',
          tr.notes ? ` · ${tr.notes}` : '',
          h('span', { class: 'muted small' }, ` (${fmtDate(tr.savedAt, false)})`),
          ro ? null : h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => saveTrips(d.id, (list) => list.filter((_, k) => k !== ti)) }, '✕'),
        ))) : null,
        form,
      );
    });

    const transitBox = h('div', { class: 'transit' });
    const tr = data?.transit;
    if (!data) transitBox.append(h('p', { class: 'muted' }, t('li.notYet')));
    else if (tr?.error) transitBox.append(h('p', { class: 'warn-box small' }, `⚠ ${tr.error === 'overpass-busy' || /JSON|Overpass/i.test(tr.error) ? t('li.busy') : tr.error}`));
    else if (!tr?.stops?.length) transitBox.append(h('p', { class: 'muted' }, t('li.noStops')));
    else {
      if (tr.stale) transitBox.append(h('p', { class: 'muted small' }, `⚠ ${t('li.stale', { date: fmtDate(tr.computedAt, false) })}`));
      for (const type of ORDER) {
        const list = tr.stops.filter((s) => s.type === type);
        if (!list.length) continue;
        transitBox.append(h('div', { class: 'transit-group' },
          h('div', { class: 'transit-type' }, `${TRANSIT_TYPES[type].icon} ${L(TRANSIT_TYPES[type].label)}`),
          h('ul', null, list.map((s) => h('li', null,
            h('span', null, s.name),
            h('span', { class: 'muted small' }, ` · ${s.dist} m`),
            s.lines.length ? h('span', { class: 'lines' }, s.lines.slice(0, 12).map((l) => h('span', { class: 'line' }, l))) : null,
          ))),
        ));
      }
    }

    return h('div', { class: 'insights' },
      site.location.approx ? h('p', { class: 'warn-box small' }, v.updater ? t('li.approx') : t('site.approxViewer')) : null,
      h('div', { class: 'section-head' }, h('h3', null, t('li.routes')), v.updater ? refresh : null),
      v.index.destinations.length ? routeRows : h('p', { class: 'muted' }, t('li.noDestinations')),
      h('h3', null, t('li.transit')),
      transitBox,
      data?.updatedAt ? h('p', { class: 'muted small' }, t('li.updated', { date: fmtDate(data.updatedAt) })) : null,
    );
  },
};

function tripForm(onSave) {
  const minutes = h('input', { type: 'number', min: 1, placeholder: 'min', class: 'w-num', required: true });
  const transfers = h('input', { type: 'number', min: 0, placeholder: t('li.transfersShort'), class: 'w-num' });
  const notes = h('input', { type: 'text', placeholder: t('li.tripNotes') });
  return h('form', {
    class: 'trip-form row',
    onsubmit: async (e) => {
      e.preventDefault();
      const m = parseInt(minutes.value, 10);
      if (!m) return;
      await onSave({
        mode: 'transit',
        minutes: m,
        transfers: transfers.value === '' ? null : parseInt(transfers.value, 10),
        notes: notes.value.trim(),
        savedAt: new Date().toISOString(),
      });
    },
  }, minutes, transfers, notes, h('button', { class: 'btn small primary', type: 'submit' }, t('common.save')));
}
