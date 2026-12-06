// Turning what the user types into a location: coordinates, a Google Maps link, or an address.

import { getLang } from './i18n.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const round = (n) => +(+n).toFixed(6);
const valid = (lat, lng) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** "47.5393, 19.2027" (also with ; or space) → {lat, lng}, otherwise null. */
export function parseCoords(text) {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return valid(lat, lng) ? { lat: round(lat), lng: round(lng) } : null;
}

export const isShortMapsLink = (text) => /^\s*https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(text);

/** The searched place's name in a Google Maps link ("/maps/place/Csömör,+Ibolya+u.+7/…"), if any. */
function placeName(url) {
  const m = /\/maps\/place\/([^/@]+)/.exec(url.pathname);
  let name = m ? m[1] : (url.searchParams.get('q') || url.searchParams.get('query') || '');
  try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { name = name.replace(/\+/g, ' '); }
  name = name.trim();
  // A dropped pin is named by its coordinates (47°32'21.5"N …) – that's not an address.
  if (!name || /°|^-?\d+(\.\d+)?\s*[,; ]\s*-?\d+(\.\d+)?$/.test(name)) return null;
  return name;
}

/** Reads a location (and the place name, when the link has one) from a full Google Maps URL, otherwise null. */
export function parseMapsLink(text) {
  let url;
  try { url = new URL(text.trim()); } catch { return null; }
  if (!/(^|\.)google\.[a-z.]+$/i.test(url.hostname) || !/maps/i.test(url.hostname + url.pathname)) return null;
  const s = decodeURIComponent(url.href);
  const num = '(-?\\d{1,3}\\.\\d+)';
  const name = placeName(url);
  const out = (lat, lng) => ({ lat: round(lat), lng: round(lng), ...(name ? { name } : {}) });
  // A dropped pin / place: !3d<lat>!4d<lng> is the marker itself, so prefer it over the view centre.
  const place = new RegExp(`!3d${num}!4d${num}`).exec(s);
  if (place) return out(place[1], place[2]);
  for (const key of ['q', 'query', 'll', 'destination', 'center']) {
    const c = parseCoords(url.searchParams.get(key) || '');
    if (c) return { ...c };
  }
  const at = new RegExp(`@${num},${num}`).exec(s);
  if (at && valid(+at[1], +at[2])) return out(at[1], at[2]);
  return null;
}

/**
 * The exact address as text. Older data may hold a pasted Google Maps link instead of an address:
 * then the place name from the link is used (or nothing, for a link without one).
 */
export function addressText(address) {
  const a = (address || '').trim();
  if (!/^https?:\/\//i.test(a)) return a || null;
  return parseMapsLink(a)?.name || null;
}

/** Google Maps at the exact address when there is one (Google knows house numbers), else at the pin. */
export const googleMapsUrl = (loc, address = null) => `https://www.google.com/maps/search/?api=1&query=${
  addressText(address) ? encodeURIComponent(addressText(address)) : `${loc.lat},${loc.lng}`}`;
/**
 * Street View. `street` (from streetViewPoint) puts the camera on the street in front of the
 * house, facing it; without it Google may pick a photo taken inside the building.
 */
export function streetViewUrl(loc, street = null) {
  const p = street || loc;
  const extra = street?.heading != null ? `&heading=${street.heading}&pitch=5&fov=80` : '';
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}${extra}`;
}

// ---- OpenStreetMap Overpass (stops, streets) -------------------------------------------------
// Public, free servers that are sometimes overloaded. When busy they answer with an XML/HTML error
// page instead of JSON (often still with HTTP 200), so every answer is checked before use.
export const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter', // last resort (VK); only gets a listing's coordinates
];

export class OverpassBusyError extends Error {
  constructor(detail) {
    super(`Overpass busy: ${detail}`);
    this.code = 'overpass-busy';
  }
}

/** Runs an Overpass query (must use [out:json]); tries each server with a 15 s limit. */
export async function overpassQuery(query, { timeoutMs = 15000 } = {}) {
  let detail = 'no answer';
  for (const server of OVERPASS_SERVERS) {
    try {
      const r = await fetch(server, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(timeoutMs) });
      const text = await r.text();
      if (r.ok && /^\s*\{/.test(text)) {
        const json = JSON.parse(text);
        // Overpass can also report a timeout inside an otherwise valid JSON answer.
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark) && !json.elements?.length) {
          detail = json.remark;
          continue;
        }
        return json;
      }
      // Error page: keep its short explanation (e.g. "rate_limited", "Dispatcher: timeout").
      detail = `HTTP ${r.status} ${(/<p><strong[^>]*>Error<\/strong>:\s*([^<]+)/.exec(text)?.[1] || /<remark>\s*([^<]+)/.exec(text)?.[1] || '').trim()}`.trim();
    } catch (e) {
      detail = e.name === 'TimeoutError' ? 'timeout' : String(e.message || e);
    }
  }
  throw new OverpassBusyError(detail);
}

/** The street's name word from an address: "Csömör, Ibolya u. 7, 2141" → "ibolya". */
export function streetKey(address) {
  const m = /([A-Za-zÀ-ž][A-Za-zÀ-ž.\- ]*?)\s+(u\.|utca|út|útja|krt\.?|körút|tér|köz|sor|sétány|dűlő|lakónegyed|ltp\.?|lakótelep|fasor|park)(?=[\s,.\d]|$)/i
    .exec(address || '');
  return m ? m[1].trim().split(/\s+/).pop().toLowerCase() : null;
}

/** Closest point to `p` on a polyline (lat/lng points), using a local flat projection (fine at street scale). */
export function closestOnLine(p, line) {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111320, ky = 110540;
  let best = null;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = (line[i].lng - p.lng) * kx, ay = (line[i].lat - p.lat) * ky;
    const bx = (line[i + 1].lng - p.lng) * kx, by = (line[i + 1].lat - p.lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const tt = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const x = ax + tt * dx, y = ay + tt * dy;
    const d = Math.hypot(x, y);
    if (!best || d < best.dist) best = { lat: p.lat + y / ky, lng: p.lng + x / kx, dist: d };
  }
  return best;
}

/** Compass bearing (0 = north) from a to b, in whole degrees. */
export function bearing(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return Math.round(((Math.atan2(y, x) / r) + 360) % 360);
}

/**
 * Where to stand for Street View: the closest point on the house's street (matched by name from the
 * address, otherwise the nearest drivable street), facing the house. Uses OpenStreetMap streets.
 */
export async function streetViewPoint(loc, address = null) {
  const q = `[out:json][timeout:15];way(around:120,${loc.lat},${loc.lng})[highway~"^(residential|living_street|unclassified|tertiary|secondary|primary|service|pedestrian|road)$"];out tags geom;`;
  const json = await overpassQuery(q);
  const ways = json.elements.filter((w) => w.geometry?.length > 1);
  const key = streetKey(address);
  const candidates = (key && ways.filter((w) => (w.tags?.name || '').toLowerCase().includes(key))) || [];
  let best = null;
  for (const w of candidates.length ? candidates : ways.filter((x) => x.tags?.highway !== 'service' || !ways.some((y) => y.tags?.highway !== 'service'))) {
    const c = closestOnLine(loc, w.geometry.map((g) => ({ lat: g.lat, lng: g.lon })));
    if (c && (!best || c.dist < best.dist)) best = { ...c, street: w.tags?.name || null };
  }
  if (!best || best.dist > 120) return null;
  return { lat: +best.lat.toFixed(6), lng: +best.lng.toFixed(6), heading: bearing(best, loc), street: best.street };
}

/** Nearest address in the map data for a point, e.g. "Ibolya utca 13-19, Csömör". */
export async function reverseGeocode(lat, lng) {
  const p = new URLSearchParams({ format: 'jsonv2', lat: String(lat), lon: String(lng), zoom: '18', addressdetails: '1', 'accept-language': getLang() });
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${p}`);
  if (!r.ok) throw new Error(`Address lookup failed (HTTP ${r.status})`);
  const j = await r.json();
  if (!j || j.error) return null;
  const a = j.address || {};
  const street = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(' ');
  const town = a.city || a.town || a.village || a.municipality;
  const district = a.city_district || a.suburb;
  const place = [town, town === 'Budapest' ? district : null].filter(Boolean).join(', ');
  return street ? [street, place].filter(Boolean).join(', ') : j.display_name || null;
}

/** Address search in Hungary; results near `near` are preferred. */
export async function searchAddress(q, near = null, limit = 5) {
  // Names in the app's language (Hungarian: "Magyarország", "Pest megye", …).
  const p = new URLSearchParams({ format: 'jsonv2', limit: String(limit), countrycodes: 'hu', addressdetails: '0', 'accept-language': getLang(), q });
  if (near) {
    const d = 0.4;
    p.set('viewbox', `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  }
  const r = await fetch(`${NOMINATIM}?${p}`);
  if (!r.ok) throw new Error(`Address search failed (HTTP ${r.status})`);
  return (await r.json()).map((x) => ({ lat: round(x.lat), lng: round(x.lon), label: x.display_name, type: x.type }));
}
