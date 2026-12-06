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
export const streetViewUrl = ({ lat, lng }) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;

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
