---
title: SiteHistory – Decisions and Context
aliases: [SiteHistory, SiteHistory decisions]
tags: [project/sitehistory, real-estate, decisions]
created: 2026-12-06
updated: 2026-12-11
repo: https://github.com/MihiStar/sitehistory
site: https://mihistar.github.io/sitehistory/
---

# SiteHistory – Decisions and Context

> [!summary]
> A personal, encrypted archive of web pages – mainly **ingatlan.com house listings** – with version history, price
> tracking, comparison, map, routes, public transport, tags and auto-tags. Hosted on **GitHub Pages**, data stored
> **encrypted in the same public repo**, pages captured with a **browser extension** in your own browser.

- Repo: https://github.com/MihiStar/sitehistory
- Website: https://mihistar.github.io/sitehistory/
- Local copy: `C:\Users\MihiStar\Documents\SiteHistory`
- Technical setup and usage: `README.md` in the repo

> [!warning] Secrets are not in this note
> This file is in a **public** repository. Passwords, the updater code, GitHub tokens and the route destination
> addresses are deliberately not written here – see [[#Where secrets live]].

---

## Origin

The project started from one question: *"What was this listing's first price?"* (Csömör, Majorszegidűlő, ingatlan.com
#35447860, then 199.8 M Ft). The saved listing page only contains the **current** price; ingatlan.com shows price
history only to logged-in users with *Kereső Pro*, and only back to the last two price changes. The Wayback Machine
had no copy. Conclusion: to know price history you must **record it yourself** → SiteHistory.

---

## Decision log

All decisions 2026-12-06 unless noted. Each line: what was chosen – why.

### Hosting, storage, sync
- **GitHub-hosted static app (GitHub Pages)** – open from any device, no server to run, free.
- **One public repo, data encrypted in the browser** (chosen over a separate private data repo) – free Pages works,
  one repo to manage; without the password the data is unreadable.
- **Every save is a git commit** – version history and multi-device sync come from git.
- **Saving needs a fine-grained GitHub token per device** (Contents: read & write, only this repo), stored on that
  device only, encrypted with the password. Without a token the site is read-only.
- **Local mode** (`npm run serve`) saves to the folder and auto-commits; mixing local and website saves needs
  `git pull` / `git push`. Simplest: use only the website.

### Security & access
- **Encryption:** AES-256-GCM, key from the password via PBKDF2-SHA256 (600 000 rounds, random salt); everything is
  gzip-compressed before encryption. `data/meta.json` holds only the salt and a check value.
- **Password kept locally in `.env`, DPAPI-encrypted** (only this Windows account can read it); `.env` is git-ignored.
- **"Remember this device"** stores a non-extractable key in the browser (IndexedDB), never the password.
- **Viewer vs updater:** everyone with the password sees a clean read-only site; the **updater code** shows the
  editing tools on a device until switched off. The code is stored only as a salted hash inside the encrypted data.
  It controls what is *shown*; real write protection is the GitHub token.
- **Weak-password note:** a public repo means anyone can download the encrypted data and try passwords offline; a
  long passphrase is much safer. (Changing the password = re-encrypting everything; tool not built yet.)

### Capturing pages
- **Browser extension button** (Alt+Shift+S) captures the page exactly as you see it – ingatlan.com is behind
  Cloudflare bot protection, so server-side downloading is not used.
- **No bot-protection bypass, ever.** No disguised user agents, no CAPTCHA solving.
- Pages can also be **pasted / uploaded** as HTML.
- Same listing on the mirror sites (realestatehungary.hu, immobilienungarn.net) = same site (keyed by listing ID).
- A new **version** is saved only when the content changed (fields, details, text); otherwise "checked".

- **Change a listing's link** (2026-12-11): e.g. a Zenga ad later found on ingatlan.com → switch to the ingatlan.com
  link (better addon). The listing keeps its id, history, tags and notes; the new page's id is stored as an alias
  (`altIds`) so saves and checks of it land on the same listing; earlier links are listed. A link that is already
  its own listing is refused (no merging).
- Extension popup has **🏠 Open SiteHistory** (switches to an open app tab or opens it) – v1.3.2.

### Check all (re-checking)
- **Manual only** (daily automatic check was built, then removed on request) – you start it.
- Runs in **your own browser**, minimised window, **one page at a time, 10–20 s apart**.
- **CAPTCHA → pause**: window comes to the front, badge "!", notification; you solve it yourself; the run continues
  by itself (or Continue / Skip / Stop in the app). Run state lives in extension storage, so waiting survives the
  browser suspending the extension.
- Listings taken down → **"no longer available"** (history kept).
- **Per-listing Check button**; dates shown: *last checked*, *last updated*; start page shows *last full check*
  (only complete runs set it).
- **Re-check button after a run** (2026-12-07) for the gone / failed / skipped ones; a different listing coming
  back is reported as an error, never as "no longer available". Fixed (ext v1.3.1): a page reporting "loaded" twice
  made the extension save the previous listing under the next one's name, falsely marking it gone.
- ingatlan.com's **area average price / m²** changes often; it **does** create a new version (kept on purpose –
  the area trend is of interest).
- Extension shows its **version**; the app warns when it's older than expected (`EXPECTED_EXTENSION` in
  `app/core/bridge.js` must match `extension/manifest.json`).

### Browsers
- **One extension for Chrome, Edge, Firefox (≥128) and Waterfox** (2026-12-06, v1.3.0). Firefox/Waterfox need
  website access granted once in the extension options; permanent Firefox install needs free Mozilla signing
  (unlisted); Waterfox can install unsigned. Tested in headless Firefox 160: install, app connection, background
  messaging and a full local check run.

### Location, routes, transit
- Listings only give the **area**, so the pin starts at the area centre (dashed); you place it exactly.
- Ways to place it: **drag**, **address search** (suggestions in the app language), **coordinates**, or a
  **Google Maps link** (best – Google knows every house number; OpenStreetMap often doesn't, e.g. Ibolya utca only
  has "13-19" mapped).
- **"Pontos cím" (exact address)**: what you type or the place name from a Google link. Google Maps button and
  trip links use the address; **Street View** uses a point on the street in front of the house, facing it (avoids
  photos from inside buildings).
- **Routes:** car distance/time to each destination (OSRM, free) + Google Maps car/transit links. Transit times are
  *not* computed; you can **save transit trips** by hand.
- **Public transport nearby:** stops grouped by type (metro, HÉV, train, tram, trolleybus, bus) with line numbers,
  from OpenStreetMap **Overpass** (saved automatically). Overpass is free and often overloaded → 4 servers with
  checks and timeouts; a failed refresh keeps the last good list. Last-resort server is VK/mail.ru (gets only
  listing coordinates).
- **Destinations** (3 route targets) are private: stored only inside the encrypted data.

### Tags, filters, auto-tags
- **Interests = your own tags** with colours.
- **Filter chips cycle:** off → ✓ only these → ✕ exclude → off (Sites, Compare all, Map, Check all).
- **Auto-tags are live** (computed, never stored, shown with ⚡): rules "if ALL conditions → add tag" on price,
  Ft/m², area, lot, rooms, condition, type, location, website, own tags, availability, ingatlan.com flags.
- **Starter rules:** *Nem néztük* (no "Megnéztük egyszer" tag) · *Wekerle 5% / CSOK 3%* (price ≤ 150 M Ft – the
  limit is your own number, verify current rules) · *Wekerle+ (ingatlan.com)* and *3% fix hitel (ingatlan.com)* from
  ingatlan.com's own eligibility flags · *Ingatlan.com* by website.
- ingatlan.com's loan flags don't count as a page change (no extra versions); unchanged checks refresh them.

- **Share a selection** (2026-12-11): 🔗 Share on Listings, Compare all and Map gives a link
  `#/list?inc=<tag ids>&exc=<tag ids>` to a simple list (photo, price, size, rooms, tags). A row opens the saved
  listing in SiteHistory (new tab); ↗ opens the original ad. The list follows the tags, so it stays current; the link
  holds only tag ids, the password is still needed.

### Map
- **Pin colours:** one default colour for all pins; you choose tags that recolour pins and their priority
  (e.g. *Tetszik* above *Nézzük meg*). Auto-tags count too. Set on the Map page → 🎨 Pin colours.
- **Hover preview:** photo, price, size and rooms when hovering a pin or a row in the list.
- **Listing list beside the map** follows the tag filter, shows "X of Y listings · Z on the map", sortable;
  click a row to zoom to its pin. Sites and Compare all also show "X of Y listings".

### Interface
- **Hungarian / English**, switchable.
- Ask-don't-assume: design questions are asked during development.

---

## Architecture

```
Browser extension ──(page HTML)──► SiteHistory app (static, runs in the browser)
                                     │  addons extract data, encrypt
                                     ▼
            data/meta.json     salt + password check (no secrets)
            data/index.enc     encrypted catalogue: sites, versions, tags, rules, destinations, routes
            data/snapshots/    encrypted page snapshots (one per version)
                                     │
            website: GitHub Contents API (each save = commit) · local: tools/serve.mjs + git
```

- **App:** plain HTML/JS, no build step (`index.html`, `app/`). Leaflet map and the diff library load from CDNs.
- **Addons** (`app/addons/`): *ingatlan.com listings* (extractor), *Location insights* (routes/transit enricher),
  *Any website* (fallback). Writing your own: README → "Writing an addon".
- **Extension** (`extension/`): popup (save), content script bridge (only on the configured app address),
  background (Check all). Pack for Firefox/Waterfox: `npm run pack:extension` → `dist/*.xpi`.
- **Tools** (`tools/`): `serve.mjs`, `init-data.mjs`, `set-password.ps1`, `set-updater-code.mjs`,
  `pack-extension.mjs`, `test.mjs`.

### External services (free, public)
| Service | Used for | Receives |
|---|---|---|
| GitHub API / Pages | hosting, saving | encrypted files only |
| OpenStreetMap tiles | map | map area viewed |
| OSRM | car routes | listing + destination coordinates |
| Overpass (4 servers) | stops, streets | listing coordinates |
| Nominatim | address search / naming | typed address, pin coordinates |
| Google Maps | only when you click a link | the address / coordinates in that link |

---

## Where secrets live
- **App password:** `.env` in the local folder (DPAPI-encrypted), and in your head. Not in the repo.
- **Updater code:** only as a salted hash inside the encrypted data. Change it in Settings → Updater mode.
- **GitHub token:** per device, in that browser's storage, encrypted with the password.
- **Route destinations:** inside the encrypted data only.

---

## Operations cheat sheet
- Run locally: `npm run serve` → http://localhost:8787/
- Tests: `npm test`
- Pack extension: `npm run pack:extension`
- Releasing an extension change: bump `version` in `extension/manifest.json` **and** `EXPECTED_EXTENSION` in
  `app/core/bridge.js`, then reload/reinstall the extension in each browser.
- Before using the local app after website saves: `git pull`.

---

## Known limitations
- Price history starts when you first save a listing (earlier prices only if entered by hand, e.g. from Kereső Pro).
- OpenStreetMap lacks many house numbers → use Google Maps links for exact pins.
- HÉV stations often show no line numbers (not linked in OpenStreetMap).
- Overpass outages can delay stop lists.
- Google decides the final Street View photo.
- Password change tool not built yet.

## Ideas / backlog
- Password change tool (re-encrypt all data).
- Suggested auto-tag: "Újépítésű / Wekerle 3%" via condition *Állapot contains új, újépítésű*.
- ingatlan.com's price-change e-mail alerts as a complement to manual checks.
