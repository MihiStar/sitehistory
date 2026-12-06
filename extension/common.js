// Shared by popup.js, options.js and background.js.

/** Extension API: Firefox/Waterfox provide `browser` (promise-based), Chrome/Edge provide `chrome`. */
export const api = globalThis.browser ?? globalThis.chrome;
export const isFirefox = typeof globalThis.browser !== 'undefined' && /firefox|waterfox/i.test(navigator.userAgent);

export const DEFAULT_APP_URL = 'http://localhost:8787/';

/** Websites "Check all" can always open (Firefox asks once for these in the options page). */
export const LISTING_SITES = ['https://ingatlan.com/*', 'https://realestatehungary.hu/*', 'https://immobilienungarn.net/*'];

export async function getAppUrl() {
  const { appUrl } = await api.storage.sync.get({ appUrl: DEFAULT_APP_URL });
  return appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
}
