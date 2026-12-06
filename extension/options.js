import { getAppUrl } from './common.js';

const url = document.getElementById('url');
const msg = document.getElementById('msg');

url.value = await getAppUrl();
document.getElementById('save').addEventListener('click', async () => {
  try {
    const u = new URL(url.value.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error('Use an http(s) address.');
    let value = u.href;
    if (!value.endsWith('/')) value += '/';
    await chrome.storage.sync.set({ appUrl: value });
    url.value = value;
    msg.textContent = 'Saved ✓';
  } catch (e) {
    msg.textContent = e.message;
  }
});
