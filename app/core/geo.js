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

/** Reads a location from a full Google Maps URL, otherwise null. */
export function parseMapsLink(text) {
  let url;
  try { url = new URL(text.trim()); } catch { return null; }
  if (!/(^|\.)google\.[a-z.]+$/i.test(url.hostname) || !/maps/i.test(url.hostname + url.pathname)) return null;
  const s = decodeURIComponent(url.href);
  const num = '(-?\\d{1,3}\\.\\d+)';
  // A dropped pin / place: !3d<lat>!4d<lng> is the marker itself, so prefer it over the view centre.
  const place = new RegExp(`!3d${num}!4d${num}`).exec(s);
  if (place) return { lat: round(place[1]), lng: round(place[2]) };
  for (const key of ['q', 'query', 'll', 'destination', 'center']) {
    const c = parseCoords(url.searchParams.get(key) || '');
    if (c) return c;
  }
  const at = new RegExp(`@${num},${num}`).exec(s);
  if (at && valid(+at[1], +at[2])) return { lat: round(at[1]), lng: round(at[2]) };
  return null;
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
