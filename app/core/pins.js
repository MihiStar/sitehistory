// Pin colours. Every pin uses one default colour, except listings that have one of the tags you
// chose to colour pins (manual or auto-tags): then the colour of the highest-priority such tag wins.
// Settings live in index.settings.map = { defaultPin: '#rrggbb', pinTags: [interest ids, highest first] }.

import { allTags } from './autotags.js';
import { safeColor } from './util.js';

export const DEFAULT_PIN = '#e8590c';

export function pinSettings(index) {
  const m = index?.settings?.map || {};
  const known = new Set((index?.interests || []).map((i) => i.id));
  return { defaultPin: safeColor(m.defaultPin || DEFAULT_PIN), pinTags: (m.pinTags || []).filter((id) => known.has(id)) };
}

/** The tag that decides this site's pin colour, or null for the default colour. `cfg`: unsaved settings to preview. */
export function pinTag(site, index, cfg = null) {
  const { pinTags } = cfg || pinSettings(index);
  if (!pinTags.length) return null;
  const tags = new Set(allTags(site, index));
  const id = pinTags.find((x) => tags.has(x));
  return id ? index.interests.find((i) => i.id === id) || null : null;
}

export function pinColor(site, index, cfg = null) {
  const tag = pinTag(site, index, cfg);
  return tag ? safeColor(tag.color) : safeColor((cfg || pinSettings(index)).defaultPin);
}
