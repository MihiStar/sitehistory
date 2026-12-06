// Helpers shared by addons.

export function parseHtml(html) {
  return new DOMParser().parseFromString(html, 'text/html');
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'CANVAS']);
const BLOCK = new Set(['P', 'DIV', 'BR', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE',
  'HEADER', 'FOOTER', 'TABLE', 'UL', 'OL', 'NAV', 'MAIN', 'ASIDE', 'FORM', 'BLOCKQUOTE', 'PRE', 'DL', 'DT', 'DD']);

/** Readable text of an element: skips scripts/styles, keeps line breaks between blocks. */
export function visibleText(root) {
  if (!root) return '';
  const out = [];
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out.push(c.nodeValue);
      else if (c.nodeType === 1) {
        const tag = c.tagName.toUpperCase();
        if (SKIP.has(tag) || c.hasAttribute('hidden')) continue;
        const block = BLOCK.has(tag);
        if (block) out.push('\n');
        else if (tag === 'TD' || tag === 'TH') out.push(' ');
        walk(c);
        if (block) out.push('\n');
      }
    }
  };
  walk(root);
  return out.join('')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** All JSON-LD objects on the page (flattened @graph). */
export function jsonLd(doc) {
  const out = [];
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const j = JSON.parse(s.textContent);
      for (const item of [j].flat()) {
        if (item?.['@graph']) out.push(...item['@graph']);
        else if (item) out.push(item);
      }
    } catch { /* ignore broken JSON-LD */ }
  }
  return out;
}

export const meta = (doc, name) =>
  doc.querySelector(`meta[name="${name}"],meta[property="${name}"]`)?.getAttribute('content')?.trim() || null;

export function num(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = parseFloat(String(v).replace(/[\s ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Parses `var name = {...};` from inline scripts, accepting JS object literals as well as JSON. */
export function scriptObject(html, name) {
  const m = new RegExp(`var\\s+${name}\\s*=\\s*`).exec(html);
  if (!m) return null;
  const start = m.index + m[0].length;
  if (html[start] !== '{') return null;
  let depth = 0, quote = null, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quote) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return looseParse(html.slice(start, i + 1));
  }
  return null;
}

export function looseParse(src) {
  try { return JSON.parse(src); } catch { /* not plain JSON */ }
  try {
    const json = src
      .replace(/'((?:[^'\\]|\\.)*)'/g, (_, s) => JSON.stringify(s.replace(/\\'/g, "'")))
      .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function canonicalUrl(html) {
  const doc = parseHtml(html);
  return doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || meta(doc, 'og:url') || null;
}
