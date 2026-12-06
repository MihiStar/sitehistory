// Leaflet + OpenStreetMap helpers. Leaflet is loaded on demand from unpkg.

import { safeColor } from './util.js';

let loading;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  loading ||= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = () => resolve(window.L);
    s.onerror = () => reject(new Error('The map library could not be loaded.'));
    document.head.append(s);
  });
  return loading;
}

export async function createMap(el, { center = [47.5, 19.2], zoom = 10 } = {}) {
  const L = await loadLeaflet();
  const map = L.map(el).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return { L, map };
}

/** Runs fn once the element is attached to the page (Leaflet needs a real size). */
export function whenMounted(el, fn) {
  const tick = () => (el.isConnected ? fn() : requestAnimationFrame(tick));
  requestAnimationFrame(tick);
}

export const DEST_COLORS = ['#1971c2', '#2f9e44', '#c2255c', '#f08c00', '#6741d9', '#0c8599'];

export function pinIcon(L, color, { size = 18, exact = true } = {}) {
  return L.divIcon({
    className: 'sh-pin',
    html: `<span class="${exact ? '' : 'approx'}" style="background:${safeColor(color)};width:${size}px;height:${size}px"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function destIcon(L, n) {
  const color = DEST_COLORS[n % DEST_COLORS.length];
  return L.divIcon({
    className: 'sh-dest',
    html: `<span style="background:${color}">${n + 1}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export function emojiIcon(L, emoji) {
  return L.divIcon({ className: 'sh-emoji', html: `<span>${emoji}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
}

/** Decodes an encoded polyline (OSRM "polyline" format, precision 5). */
export function decodePolyline(str, precision = 5) {
  const factor = 10 ** precision;
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lng += d;
    }
    pts.push([lat / factor, lng / factor]);
  }
  return pts;
}
