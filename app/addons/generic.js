// Fallback addon for any website: title, description, price from JSON-LD offers, page text.

import { parseHtml, visibleText, jsonLd, meta, num } from './helpers.js';

export default {
  id: 'generic',
  kind: 'extractor',
  core: true,
  version: '1.0.0',
  name: { en: 'Any website', hu: 'Bármely weboldal' },
  description: {
    en: 'Saves title, description, price (when the page publishes one) and the readable text of any page.',
    hu: 'Bármely oldal címét, leírását, árát (ha az oldal megadja) és olvasható szövegét menti.',
  },
  fieldDefs: [
    { key: 'price', label: { en: 'Price', hu: 'Ár' }, type: 'money' },
    { key: 'description', label: { en: 'Description', hu: 'Leírás' }, type: 'text', table: false },
  ],
  matches: () => true,
  isGone: (ex) => (ex.text || '').length < 40,

  siteKey(url) {
    try {
      const u = new URL(url);
      return `${u.host}${u.pathname}`.replace(/\/+$/, '').toLowerCase();
    } catch {
      return url;
    }
  },

  extract({ html, url }) {
    const doc = parseHtml(html);
    const ld = jsonLd(doc);
    let offers = ld.map((x) => x.offers || x.mainEntity?.offers).find(Boolean);
    if (Array.isArray(offers)) offers = offers[0];
    return {
      title: meta(doc, 'og:title') || doc.title?.trim() || url,
      fields: { price: num(offers?.price), description: meta(doc, 'description') || meta(doc, 'og:description') },
      details: {},
      text: visibleText(doc.body || doc.documentElement),
      location: null,
      extra: { photos: [meta(doc, 'og:image')].filter(Boolean) },
    };
  },
};
