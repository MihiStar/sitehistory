// Addon registry.
//
// To add your own addon: create a file in this folder that default-exports an object like the
// ones below, import it here and add it to ADDONS. See README.md → "Writing an addon".
//
//   kind: 'extractor'  → reads data out of saved pages (matches(url), extract({html,url}), fieldDefs)
//   kind: 'enricher'   → adds extra data to a site after saving (enrich(site, ctx), panel(site, v))

import ingatlan from './ingatlan-com.js';
import locationInsights from './location-insights.js';
import generic from './generic.js';

export const ADDONS = [ingatlan, locationInsights, generic];

export { generic };

export function enabledAddons(index) {
  const off = new Set(index?.settings?.disabledAddons || []);
  return ADDONS.filter((a) => a.core || !off.has(a.id));
}

export function extractorFor(url, index) {
  return enabledAddons(index).find((a) => a.kind === 'extractor' && !a.core && a.matches(url)) || generic;
}

export const enrichers = (index) => enabledAddons(index).filter((a) => a.kind === 'enricher');
export const addonById = (id) => ADDONS.find((a) => a.id === id);

/** Field definitions from every extractor, deduplicated by key (for the comparison table). */
export function allFieldDefs(index) {
  const seen = new Map();
  for (const a of enabledAddons(index)) for (const d of a.fieldDefs || []) if (!seen.has(d.key)) seen.set(d.key, d);
  return [...seen.values()];
}
