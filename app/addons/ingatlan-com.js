// Addon: ingatlan.com listing pages (also the realestatehungary.hu / immobilienungarn.net mirrors).
// Reads the structured data the page already contains (JSON-LD, inline script variables, detail tables).

import { parseHtml, visibleText, jsonLd, scriptObject, num } from './helpers.js';

const FIELD_DEFS = [
  { key: 'price', label: { en: 'Price', hu: 'Ár' }, type: 'money', better: 'lower' },
  { key: 'pricePerM2', label: { en: 'Price / m²', hu: 'Ár / m²' }, type: 'money', better: 'lower' },
  { key: 'areaAvgPerM2', label: { en: 'Area average / m²', hu: 'Környék átlag / m²' }, type: 'money' },
  { key: 'area', label: { en: 'Floor area', hu: 'Alapterület' }, type: 'area', better: 'higher' },
  { key: 'lotSize', label: { en: 'Lot size', hu: 'Telekterület' }, type: 'area', better: 'higher' },
  { key: 'rooms', label: { en: 'Rooms', hu: 'Szobák' }, type: 'number', better: 'higher' },
  { key: 'condition', label: { en: 'Condition', hu: 'Állapot' }, type: 'text' },
  { key: 'yearBuilt', label: { en: 'Built', hu: 'Építés éve' }, type: 'text' },
  { key: 'heating', label: { en: 'Heating', hu: 'Fűtés' }, type: 'text' },
  { key: 'parking', label: { en: 'Parking', hu: 'Parkolás' }, type: 'text' },
  { key: 'location', label: { en: 'Location', hu: 'Hely' }, type: 'text' },
  { key: 'propertyType', label: { en: 'Type', hu: 'Típus' }, type: 'text' },
  { key: 'wekerlePlus', label: { en: 'Wekerle+ eligible (ingatlan.com)', hu: 'Wekerle+ jogosult (ingatlan.com)' }, type: 'bool' },
  { key: 'fixLoan3', label: { en: '3% fixed loan eligible (ingatlan.com)', hu: '3%-os fix hitel (ingatlan.com)' }, type: 'bool' },
  { key: 'agent', label: { en: 'Advertiser', hu: 'Hirdető' }, type: 'text', table: false },
  { key: 'listingId', label: { en: 'Listing ID', hu: 'Azonosító' }, type: 'text', table: false },
];

const listingIdFrom = (url) => /\/(\d{6,})(?:[/?#]|$)/.exec(url)?.[1] || null;

function attrJSON(doc, attr) {
  try {
    return JSON.parse(doc.querySelector(`[${attr}]`)?.getAttribute(attr) || 'null');
  } catch {
    return null;
  }
}

export default {
  id: 'ingatlan-com',
  kind: 'extractor',
  version: '1.0.0',
  name: { en: 'ingatlan.com listings', hu: 'ingatlan.com hirdetések' },
  description: {
    en: 'Reads price, price/m², area average, size, lot, rooms, condition, heating, parking, advertiser, photos and area location from ingatlan.com listings.',
    hu: 'Kiolvassa az árat, m²-árat, környékbeli átlagot, méretet, telket, szobákat, állapotot, fűtést, parkolást, hirdetőt, fotókat és a környék helyét az ingatlan.com hirdetésekből.',
  },
  fieldDefs: FIELD_DEFS,
  /** Fields that don't count as a change of the page (they are updated in place on the latest version).
   *  areaAvgPerM2 is ingatlan.com's neighbourhood statistic: it moves daily without the listing changing. */
  hashIgnore: ['wekerlePlus', 'fixLoan3', 'areaAvgPerM2'],

  matches: (url) => /^https?:\/\/(www\.)?(ingatlan\.com|realestatehungary\.hu|immobilienungarn\.net)\//i.test(url),

  /** Same listing on any of the mirror domains maps to the same site. */
  siteKey(url, ex) {
    const id = ex?.fields?.listingId || listingIdFrom(url);
    return id ? `ingatlan.com:${id}` : null;
  },

  /** A taken-down listing page has neither a price nor a floor area. */
  isGone: (ex) => ex.fields.price == null && ex.fields.area == null,

  extract({ html, url }) {
    const doc = parseHtml(html);
    const ld = jsonLd(doc).find((x) => x['@type'] === 'RealEstateListing') || {};
    const main = ld.mainEntity || {};
    const property = scriptObject(html, 'property') || {};
    const listing = scriptObject(html, 'listing') || {};
    const seller = scriptObject(html, 'seller') || {};
    const nonEuro = scriptObject(html, 'nonEuroPrice');
    const loc = scriptObject(html, 'locationHierarchyData');

    // Detail tables ("Ingatlan állapota: felújított", ...). Desktop and mobile copies are deduplicated.
    const details = {};
    for (const tr of doc.querySelectorAll('table tr')) {
      const tds = tr.querySelectorAll('td');
      if (tds.length !== 2) continue;
      const k = visibleText(tds[0]);
      const v = visibleText(tds[1]);
      if (k && v && !(k in details)) details[k] = v;
    }

    const price = num(main.offers?.price) ?? (nonEuro?.amount != null ? num(nonEuro.amount) / 100 : null);
    const area = num(main.floorSize?.value) ?? num(property.areaSize);

    let areaAvg = null;
    const stats = attrJSON(doc, 'data-details-page--price-stat-items-value');
    const other = Array.isArray(stats) ? stats.find((i) => !i.isReference && i.median?.amount) : null;
    if (other) areaAvg = num(other.median.amount) / 100; // amounts are in fillér

    const gallery = attrJSON(doc, 'data-details-page--gallery-elements-value');
    const photos = Array.isArray(gallery) ? gallery.filter((g) => g.type === 'image').map((g) => g.url) : [];

    // ingatlan.com's own loan eligibility flags: the loan widget's listing data, and the ad
    // targeting parameters (base64 "key=value&…", e.g. ad_fix_three_percent_loan_compatible=N).
    const loanData = attrJSON(doc, 'data-details-page--moneycheck-listing-data-value');
    let adParams = null;
    try {
      const raw = doc.querySelector('[data-adverticum-banner-zone-custom-target-value]')?.getAttribute('data-adverticum-banner-zone-custom-target-value');
      if (raw) adParams = new URLSearchParams(atob(raw));
    } catch { /* not base64 */ }
    const yn = (v) => (v === 'Y' ? true : v === 'N' ? false : null);
    const wekerlePlus = typeof loanData?.isWekerlePlusLoanCompatible === 'boolean' ? loanData.isWekerlePlusLoanCompatible : null;
    const fixLoan3 = yn(adParams?.get('ad_fix_three_percent_loan_compatible'));

    const location = loc?.root?.displayName ?? main.address?.streetAddress ?? null;
    const propertyType = doc.querySelector('h1 .lh-lg')?.textContent.trim() || null;
    const title = [location, propertyType].filter(Boolean).join(' – ') || doc.title;
    const description = visibleText(doc.querySelector('#listing-description'));

    const fields = {
      price,
      pricePerM2: num(property.areaPrice) ?? (price && area ? Math.round(price / area) : null),
      areaAvgPerM2: areaAvg,
      area,
      lotSize: num(property.lotSize),
      rooms: num(main.numberOfRooms),
      condition: details['Ingatlan állapota'] ?? null,
      yearBuilt: details['Építés éve'] ?? (main.yearBuilt ? String(main.yearBuilt) : null),
      heating: details['Fűtés'] ?? null,
      parking: details['Parkolás'] ?? null,
      location,
      propertyType,
      wekerlePlus,
      fixLoan3,
      agent: [seller.name, seller.office?.name].filter(Boolean).join(' – ') || null,
      listingId: String(listing.id || listingIdFrom(url) || '') || null,
    };

    const coords = loc?.root?.coordinates;
    return {
      title,
      fields,
      details,
      text: [description, Object.entries(details).map(([k, v]) => `${k}: ${v}`).join('\n')].filter(Boolean).join('\n\n'),
      location: coords ? { lat: +coords.lat, lng: +coords.lon, approx: true, label: location } : null,
      extra: {
        photos,
        transitLines: [...doc.querySelectorAll('.bkk-route')].map((a) => a.textContent.trim()).filter(Boolean),
        clusterId: listing.clusterId ?? null,
      },
    };
  },
};
