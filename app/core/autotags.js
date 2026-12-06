// Auto-tags: rules that add an interest to every site matching ALL of the rule's conditions.
// They are "live": worked out whenever the list is shown, never stored on the sites, so they follow
// price changes and your manual tags automatically. Rules live in index.settings.autoTags:
//   { id, tag: <interest id>, enabled: true, conds: [{ field, op, value }] }

const latestFields = (s) => s.versions?.[s.versions.length - 1]?.fields || {};
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const norm = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const list = (v) => String(v ?? '').split(',').map((x) => norm(x).trim()).filter(Boolean);

/** What a condition can test. `scale`: the number typed in the editor × scale = stored value. */
export const AUTO_FIELDS = {
  price: { kind: 'num', scale: 1e6, unit: 'M Ft', label: { en: 'Price', hu: 'Ár' }, get: (s) => latestFields(s).price },
  pricePerM2: { kind: 'num', scale: 1, unit: 'Ft/m²', label: { en: 'Price / m²', hu: 'Ár / m²' }, get: (s) => latestFields(s).pricePerM2 },
  area: { kind: 'num', scale: 1, unit: 'm²', label: { en: 'Floor area', hu: 'Alapterület' }, get: (s) => latestFields(s).area },
  lotSize: { kind: 'num', scale: 1, unit: 'm²', label: { en: 'Lot size', hu: 'Telekterület' }, get: (s) => latestFields(s).lotSize },
  rooms: { kind: 'num', scale: 1, unit: '', label: { en: 'Rooms', hu: 'Szobák' }, get: (s) => latestFields(s).rooms },
  condition: { kind: 'text', label: { en: 'Condition', hu: 'Állapot' }, get: (s) => latestFields(s).condition },
  propertyType: { kind: 'text', label: { en: 'Type', hu: 'Típus' }, get: (s) => latestFields(s).propertyType },
  location: { kind: 'text', label: { en: 'Location / title', hu: 'Hely / cím' }, get: (s) => `${latestFields(s).location || ''} ${s.title || ''} ${s.address || ''}` },
  website: { kind: 'text', label: { en: 'Website', hu: 'Weboldal' }, get: (s) => host(s.url) },
  tag: { kind: 'tag', label: { en: 'My tag', hu: 'Saját címke' }, get: (s) => s.interests || [] },
  wekerlePlus: { kind: 'bool', label: { en: 'Wekerle+ eligible (per ingatlan.com)', hu: 'Wekerle+ jogosult (ingatlan.com szerint)' }, get: (s) => latestFields(s).wekerlePlus },
  fixLoan3: { kind: 'bool', label: { en: '3% fixed loan eligible (per ingatlan.com)', hu: '3%-os fix hitelre jogosult (ingatlan.com szerint)' }, get: (s) => latestFields(s).fixLoan3 },
  status: { kind: 'status', label: { en: 'Availability', hu: 'Elérhetőség' }, get: (s) => (s.status === 'removed' ? 'removed' : 'available') },
};

export const OPS = {
  num: ['le', 'ge', 'eq'],
  text: ['contains', 'notContains'],
  tag: ['has', 'notHas'],
  bool: ['isTrue', 'isFalse'],
  status: ['isAvailable', 'isRemoved'],
};

export function testCond(cond, site) {
  const f = AUTO_FIELDS[cond.field];
  if (!f) return false;
  const v = f.get(site);
  const n = Number(cond.value) * (f.scale || 1);
  switch (cond.op) {
    case 'le': return v != null && v <= n;
    case 'ge': return v != null && v >= n;
    case 'eq': return v != null && Math.abs(v - n) < 1e-6;
    case 'contains': return v != null && list(cond.value).some((x) => norm(v).includes(x));
    case 'notContains': return !list(cond.value).some((x) => norm(v).includes(x));
    case 'has': return (site.interests || []).includes(cond.value);
    case 'notHas': return !(site.interests || []).includes(cond.value);
    case 'isTrue': return v === true;
    case 'isFalse': return v === false;
    case 'isRemoved': return v === 'removed';
    case 'isAvailable': return v === 'available';
    default: return false;
  }
}

/** Interest ids the rules add to this site (only tags you didn't set by hand). */
export function autoTags(site, index) {
  const out = new Set();
  const known = new Set((index?.interests || []).map((i) => i.id));
  for (const r of index?.settings?.autoTags || []) {
    if (r.enabled === false || !known.has(r.tag) || !r.conds?.length) continue;
    if (r.conds.every((c) => testCond(c, site))) out.add(r.tag);
  }
  for (const id of site.interests || []) out.delete(id);
  return out;
}

/** Manual tags first, then auto-tags. */
export const allTags = (site, index) => [...(site.interests || []), ...autoTags(site, index)];
