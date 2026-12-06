# 🏠 SiteHistory

A personal, encrypted archive of web pages – built for following house listings, works for any site.

- **Save pages** with one click from the browser (extension), or by pasting / uploading HTML.
- **Version history**: saving a page again adds a new version only when something changed. Every save is also a git commit, so the full history lives in the repository and is available on every device.
- **Compare**: changed fields (price, m², …) with differences, word-level text changes, and both pages side by side. A table compares all listings at once (sortable, CSV export).
- **Interests**: your own categories with colours; filter everything by them.
- **Map & routes**: listings on a map, car routes and times to your destinations, nearby public transport grouped by type (metro, HÉV, train, tram, trolleybus, bus) with line numbers, Google Maps trip links and saved transit trips.
- **Addons**: small JS modules that read data from pages or add information. Included: *ingatlan.com listings*, *Location insights*, *Any website*.
- **English / Magyar** interface.
- **Private**: everything in `data/` is encrypted in the browser before it is saved (AES-256-GCM, key from your password via PBKDF2-SHA256 with 600 000 rounds). The repository can be public – without the password the data is unreadable.

## How it fits together

```
Browser extension ──(page HTML)──► SiteHistory app (static, runs in the browser)
                                     │  extracts data with addons, encrypts
                                     ▼
                      data/meta.json      password check + salt (no secrets)
                      data/index.enc      encrypted catalogue: sites, versions, interests, destinations, routes
                      data/snapshots/…    encrypted page snapshots (one file per version)
                                     │
              local: tools/serve.mjs writes files + git commit
              anywhere: GitHub Contents API (each save = commit)
```

The app is plain HTML/JS (no build step), so GitHub Pages can host it directly.

## Setup

### 1. Password (once per computer that runs the tools)
The password is kept in `.env`, encrypted with Windows DPAPI (only your Windows account can read it). `.env` is git-ignored.

```powershell
powershell -ExecutionPolicy Bypass -File tools/set-password.ps1
```

### 2. Create the data store (only once – already done in this folder)
```powershell
node tools/init-data.mjs --dest "Name=Street 1, City" --dest "Other=Street 2, City"
```
Destination addresses are only stored inside the encrypted index. `--force` starts over (old data becomes unreadable).

### 3. Run locally
```powershell
npm run serve
```
Open http://localhost:8787/. Saves go to `./data` and are committed to the local git repository automatically.

### 4. Host on GitHub (access from every device)
1. Push this folder to a GitHub repository.
2. Repository → Settings → Pages → *Deploy from a branch* → `main` / root.
3. Open `https://<user>.github.io/<repo>/`, unlock, then Settings → *Storage & sync*: enter user, repository and a **fine-grained token** (Contents: read & write, only this repository). The token is stored on that device only, encrypted with your password.
4. Without a token the app works read-only (handy on a phone just to look).

### 5. Browser extension
One extension folder works in **Chrome, Edge, Firefox and Waterfox** (Manifest V3; Firefox ≥ 128).

**Chrome / Edge**
1. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**.
2. **Load unpacked** → choose the `extension` folder.
3. Extension **Options** → set the app address (`http://localhost:8787/` or your GitHub Pages address).

**Waterfox** (permanent install)
1. `about:config` → set `xpinstall.signatures.required` to `false` (Waterfox allows unsigned add-ons).
2. `npm run pack:extension` → creates `dist/sitehistory-<version>.xpi`.
3. `about:addons` → ⚙ → **Install Add-on From File…** → choose the `.xpi`.
4. Extension **Options** → set the app address, then click **Allow ingatlan.com and the SiteHistory app**.

**Firefox**
- *Quick test:* `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `extension/manifest.json`
  (removed when Firefox restarts).
- *Permanent:* regular Firefox only installs signed add-ons. Sign it for free as an **unlisted** (private) add-on at
  addons.mozilla.org (Developer Hub → Submit a New Add-on → "On your own"), upload the `.xpi`, then install the signed
  file. Firefox Developer Edition / Nightly can instead turn off `xpinstall.signatures.required` like Waterfox.
- Then Options → set the app address and click **Allow ingatlan.com and the SiteHistory app** (Firefox asks for website
  access separately from installing).

Use: on any page click the extension (or press **Alt+Shift+S**) → the app opens with the page ready to confirm.
The extension only hands captured pages to the address set in its options. After changing the extension files,
reload it (Chrome: ↻ in `chrome://extensions`; Firefox/Waterfox: reinstall the new `.xpi`). The app warns when the
installed extension is older than it expects.

## Check all (re-check saved pages)
Updaters get a **Check all** page. It sends the list of saved pages to the extension, which opens them one by one in a
minimised window of your own browser (10–20 s apart, like a person browsing), captures each page, and the app saves a new
version only when something changed. Pages taken off the website are marked **no longer available**. Each listing also
has a **Check** button for just that page. Checks are always started by you.

If a site shows a "verify you are human" page (CAPTCHA), the run **pauses**: the window comes to the front, the
extension icon shows "!" and a notification appears. You solve it yourself; once the listing loads, the run continues
(or click *Continue* / *Skip this page* in the app). Nothing is ever solved automatically.

The app shows the installed extension version and warns in the header when it is older than the app expects.

A server-side bot (e.g. a GitHub Action) is not used on purpose: ingatlan.com is behind Cloudflare bot protection.

After updating the extension files, click **reload ↻** on SiteHistory in `chrome://extensions`. ingatlan.com and its
mirrors work out of the box; for other websites click *Allow checking all websites* in the extension options.

## Using it with ingatlan.com
- Save a listing → price, price/m², area average, size, lot, rooms, condition, heating, parking, advertiser and photo are read automatically. The same listing on realestatehungary.hu / immobilienungarn.net is recognised as the same site.
- The listing only tells the *area*, so the pin starts at the area centre (dashed pin). Drag it to the real house on the listing page or the map – routes and transit update.
- Save the listing again every now and then (or when you get a price alert): a changed price adds a version and a point on the price chart. Earlier prices you know from elsewhere (e.g. Kereső Pro) can be added by hand.

## Writing an addon
Create `app/addons/my-addon.js` and add it to the list in `app/addons/index.js`.

**Extractor** – reads data from saved pages:
```js
import { parseHtml, visibleText, num } from './helpers.js';
export default {
  id: 'my-site', kind: 'extractor', version: '1.0.0',
  name: { en: 'My site', hu: 'Saját oldal' },
  description: { en: 'What it reads', hu: 'Mit olvas ki' },
  fieldDefs: [ { key: 'price', label: { en: 'Price', hu: 'Ár' }, type: 'money' } ], // money | area | number | text
  matches: (url) => url.includes('my-site.example'),
  siteKey: (url, extracted) => null,          // optional: same key = same site (e.g. listing id)
  extract({ html, url }) {
    const doc = parseHtml(html);
    return {
      title: doc.title,
      fields: { price: num(doc.querySelector('.price')?.textContent) },
      details: {},                             // any label → value pairs
      text: visibleText(doc.querySelector('main')), // used for the text diff
      location: null,                          // { lat, lng, approx, label } to put it on the map
      extra: { photos: [] },
    };
  },
};
```

**Enricher** – adds information to saved sites (see `location-insights.js`): `enrich(site, { index })` returns data stored in `site.addonData[id]`; optional `panel(site, v)` renders it on the site page and `tableColumns(index)` adds columns to the comparison table.

## Services used
Map tiles and routing come from free public services: OpenStreetMap tiles, OSRM (car routes), Overpass (stops), Nominatim (address search), and Google Maps when you click a trip link. They receive the coordinates involved, never your saved pages. Leaflet and the diff library load from unpkg / esm.sh.

## Tests
```powershell
npm test
```
Checks encryption, password rejection, polyline decoding and that every interface text exists in both languages. `tests/fixtures/` holds two small listing pages for trying the comparison.
