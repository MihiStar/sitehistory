// Shared by popup.js and options.js.
export const DEFAULT_APP_URL = 'http://localhost:8787/';

export async function getAppUrl() {
  const { appUrl } = await chrome.storage.sync.get({ appUrl: DEFAULT_APP_URL });
  return appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
}
