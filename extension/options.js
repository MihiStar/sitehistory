import { api, getAppUrl, LISTING_SITES } from './common.js';

const url = document.getElementById('url');
const msg = document.getElementById('msg');

url.value = await getAppUrl();
document.getElementById('ver').textContent = `v${api.runtime.getManifest().version}`;

// Website access. Chrome/Edge grant the listing sites and the app page at install; Firefox and
// Waterfox ask once here. permissions.request must be the first thing a click does.
const BASIC = { origins: [...LISTING_SITES, 'https://*.github.io/*', 'http://localhost/*', 'http://127.0.0.1/*'] };
const ALL = { origins: ['https://*/*', 'http://*/*'] };
const basicMsg = document.getElementById('basicMsg');
const allowMsg = document.getElementById('allowMsg');
const show = async () => {
  basicMsg.textContent = (await api.permissions.contains(BASIC)) ? 'Allowed ✓' : 'Not allowed yet';
  allowMsg.textContent = (await api.permissions.contains(ALL)) ? 'Allowed ✓' : '';
};
show();
document.getElementById('allowBasic').addEventListener('click', () => api.permissions.request(BASIC).then(show, show));
document.getElementById('allow').addEventListener('click', () => api.permissions.request(ALL).then(show, show));
document.getElementById('save').addEventListener('click', async () => {
  try {
    const u = new URL(url.value.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error('Use an http(s) address.');
    let value = u.href;
    if (!value.endsWith('/')) value += '/';
    await api.storage.sync.set({ appUrl: value });
    url.value = value;
    msg.textContent = 'Saved ✓';
  } catch (e) {
    msg.textContent = e.message;
  }
});
