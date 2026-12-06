import { h, toast, safeColor, slug, uid } from '../core/util.js';
import { t, L, getLang, setLang } from '../core/i18n.js';
import { GitHubBackend } from '../core/backends.js';
import { ADDONS } from '../addons/index.js';
import { parseCoords, parseMapsLink, searchAddress } from '../core/geo.js';
import { AUTO_FIELDS, OPS, testCond } from '../core/autotags.js';
import { randomColor } from './components.js';

function guessRepo() {
  const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
  return m ? { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io` } : {};
}

function connectionCard(v) {
  const c = v.app.conn || {};
  const g = guessRepo();
  const owner = h('input', { value: c.owner || g.owner || '', placeholder: 'github-user' });
  const repo = h('input', { value: c.repo || g.repo || '', placeholder: 'sitehistory' });
  const branch = h('input', { value: c.branch || 'main' });
  const token = h('input', { type: 'password', value: c.token || '', placeholder: 'github_pat_…', autocomplete: 'off' });
  const msg = h('p', { class: 'small' });
  const save = h('button', { class: 'btn primary', onclick: async () => {
    const conn = { owner: owner.value.trim(), repo: repo.value.trim(), branch: branch.value.trim() || 'main', token: token.value.trim() };
    if (!conn.owner || !conn.repo || !conn.token) return toast(t('set.ghMissing'), 'warn');
    save.disabled = true;
    msg.textContent = t('set.ghTesting');
    try {
      const info = await new GitHubBackend(conn).test();
      if (!info.canPush) throw new Error(t('set.ghNoPush'));
      await v.app.setConnection(conn);
      msg.textContent = t('set.ghOk');
      toast(t('set.ghOk'), 'ok');
    } catch (e) {
      msg.textContent = `⚠ ${e.message}`;
    } finally {
      save.disabled = false;
    }
  } }, t('set.ghSave'));
  const disconnect = h('button', { class: 'btn ghost', onclick: async () => { await v.app.setConnection(null); toast(t('set.ghRemoved')); } }, t('set.ghDisconnect'));
  return h('section', { class: 'card' },
    h('h2', null, `☁️ ${t('set.storage')}`),
    h('p', null, h('span', { class: `badge ${v.mode === 'static' ? 'warn' : 'ok'}` }, t(`mode.${v.mode}`)), ' ', h('span', { class: 'muted small' }, t(`mode.${v.mode}.hint`))),
    v.mode === 'dev' ? h('p', { class: 'muted small' }, t('set.devNote')) : null,
    h('div', { class: 'form-grid' },
      h('label', { class: 'field' }, t('set.ghOwner'), owner),
      h('label', { class: 'field' }, t('set.ghRepo'), repo),
      h('label', { class: 'field' }, t('set.ghBranch'), branch),
      h('label', { class: 'field' }, t('set.ghToken'), token)),
    h('details', { class: 'help' }, h('summary', null, t('set.ghHowTo')), h('ol', null,
      h('li', null, t('set.ghStep1')), h('li', null, t('set.ghStep2')), h('li', null, t('set.ghStep3')), h('li', null, t('set.ghStep4')))),
    h('div', { class: 'row end' }, c.token ? disconnect : null, save),
    msg);
}

function interestsCard(v) {
  const rows = v.index.interests.map((i) => ({ ...i }));
  const list = h('div', { class: 'edit-list' });
  const count = (id) => v.index.sites.filter((s) => s.interests.includes(id)).length;
  const draw = () => list.replaceChildren(...rows.map((r, k) => h('div', { class: 'row' },
    h('input', { type: 'color', value: safeColor(r.color), oninput: (e) => { r.color = e.target.value; } }),
    h('input', { value: r.name, oninput: (e) => { r.name = e.target.value; } }),
    h('span', { class: 'muted small' }, t('set.used', { n: count(r.id) })),
    h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => { rows.splice(k, 1); draw(); } }, '✕'))));
  draw();
  const save = async () => {
    const clean = rows.filter((r) => r.name.trim()).map((r) => ({ ...r, name: r.name.trim() }));
    const ids = new Set(clean.map((r) => r.id));
    await v.store.update((idx) => {
      idx.interests = clean;
      for (const s of idx.sites) s.interests = s.interests.filter((id) => ids.has(id));
    }, 'Update interests');
    toast(t('common.saved'), 'ok');
  };
  return h('section', { class: 'card' },
    h('h2', null, `🏷️ ${t('set.interests')}`),
    h('p', { class: 'muted small' }, t('set.interestsHint')),
    list,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', onclick: () => { rows.push({ id: `${slug('new')}-${uid()}`, name: '', color: randomColor() }); draw(); } }, `＋ ${t('interest.add')}`),
      h('button', { class: 'btn primary', disabled: !v.canWrite, onclick: save }, t('common.save'))));
}

/** Auto-tags: "if ALL these conditions match → add this tag". Changes take effect after Save. */
function autoTagsCard(v) {
  const idx = v.index;
  const rules = structuredClone(idx.settings.autoTags || []);
  const box = h('div');
  const interestOptions = (selectedId) => idx.interests.map((i) => h('option', { value: i.id, selected: i.id === selectedId }, i.name));
  const defaultValue = (kind) => (kind === 'num' ? 0 : kind === 'tag' ? idx.interests[0]?.id || '' : kind === 'text' ? '' : null);

  const condEl = (c, r) => {
    const f = AUTO_FIELDS[c.field] || AUTO_FIELDS.price;
    const field = h('select', { onchange: (e) => {
      c.field = e.target.value;
      const k = AUTO_FIELDS[c.field].kind;
      c.op = OPS[k][0];
      c.value = defaultValue(k);
      draw();
    } }, Object.entries(AUTO_FIELDS).map(([key, d]) => h('option', { value: key, selected: key === c.field }, L(d.label))));
    const op = h('select', { onchange: (e) => { c.op = e.target.value; draw(); } },
      OPS[f.kind].map((o) => h('option', { value: o, selected: o === c.op }, t(`auto.op.${o}`))));
    let value = null;
    if (f.kind === 'num') value = [h('input', { type: 'number', step: 'any', value: c.value ?? 0, onchange: (e) => { c.value = +e.target.value; draw(); } }), h('span', { class: 'muted small' }, f.unit)];
    if (f.kind === 'text') value = h('input', { type: 'text', value: c.value ?? '', placeholder: t('auto.textHint'), onchange: (e) => { c.value = e.target.value; draw(); } });
    if (f.kind === 'tag') value = h('select', { onchange: (e) => { c.value = e.target.value; draw(); } }, interestOptions(c.value));
    return h('div', { class: 'cond' },
      h('span', { class: 'muted small' }, r.conds.indexOf(c) === 0 ? t('auto.if') : t('auto.and')),
      field, op, value,
      h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => { r.conds.splice(r.conds.indexOf(c), 1); draw(); } }, '✕'));
  };

  const ruleEl = (r) => {
    const n = r.conds.length ? idx.sites.filter((s) => r.conds.every((c) => testCond(c, s))).length : 0;
    return h('div', { class: `rule ${r.enabled === false ? 'off' : ''}` },
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.enabled !== false, onchange: (e) => { r.enabled = e.target.checked; draw(); } }), ' ⚡'),
        h('span', null, t('auto.addTag')),
        h('select', { onchange: (e) => { r.tag = e.target.value; } }, interestOptions(r.tag)),
        h('span', { class: 'muted small' }, t('auto.matches', { n })),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => { rules.splice(rules.indexOf(r), 1); draw(); } }, '✕')),
      r.conds.map((c) => condEl(c, r)),
      h('button', { class: 'btn tiny', onclick: () => { r.conds.push({ field: 'price', op: 'le', value: 150 }); draw(); } }, `＋ ${t('auto.addCond')}`));
  };

  const draw = () => box.replaceChildren(...(rules.length ? rules.map(ruleEl) : [h('p', { class: 'muted small' }, t('auto.none'))]));
  draw();
  return h('section', { class: 'card' },
    h('h2', null, `⚡ ${t('auto.title')}`),
    h('p', { class: 'muted small' }, t('auto.hint')),
    box,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', disabled: !idx.interests.length, onclick: () => {
        rules.push({ id: `rule-${uid()}`, tag: idx.interests[0]?.id, enabled: true, conds: [{ field: 'price', op: 'le', value: 150 }] });
        draw();
      } }, `＋ ${t('auto.addRule')}`),
      h('button', { class: 'btn primary', disabled: !v.canWrite, onclick: async () => {
        await v.store.update((x) => { x.settings.autoTags = rules.filter((r) => r.tag && r.conds.length); }, 'Update auto-tags');
        toast(t('common.saved'), 'ok');
      } }, t('common.save'))));
}

async function geocode(q) {
  const direct = parseCoords(q) || parseMapsLink(q);
  if (direct) return direct;
  const [hit] = await searchAddress(q, null, 1);
  if (!hit) throw new Error(t('set.notFound', { q }));
  return { lat: hit.lat, lng: hit.lng };
}

function destinationsCard(v) {
  const rows = v.index.destinations.map((d) => ({ ...d }));
  const list = h('div', { class: 'edit-list' });
  const draw = () => list.replaceChildren(...rows.map((r, k) => {
    const lat = h('input', { type: 'number', step: 'any', value: r.lat ?? '', class: 'w-coord', oninput: (e) => { r.lat = e.target.value === '' ? null : +e.target.value; } });
    const lng = h('input', { type: 'number', step: 'any', value: r.lng ?? '', class: 'w-coord', oninput: (e) => { r.lng = e.target.value === '' ? null : +e.target.value; } });
    return h('div', { class: 'dest-row' },
      h('input', { value: r.label, placeholder: t('set.destLabel'), oninput: (e) => { r.label = e.target.value; } }),
      h('input', { value: r.address || '', placeholder: t('set.destAddress'), oninput: (e) => { r.address = e.target.value; } }),
      lat, lng,
      h('button', { class: 'btn small', onclick: async (e) => {
        e.target.disabled = true;
        try {
          Object.assign(r, await geocode(r.address || r.label));
          lat.value = r.lat; lng.value = r.lng;
        } catch (err) { toast(err.message, 'error'); }
        e.target.disabled = false;
      } }, `📍 ${t('set.find')}`),
      h('button', { class: 'btn tiny ghost', title: t('common.delete'), onclick: () => { rows.splice(k, 1); draw(); } }, '✕'));
  }));
  draw();
  const save = async () => {
    await v.store.update((idx) => { idx.destinations = rows.filter((r) => r.label.trim()); }, 'Update destinations');
    toast(t('set.destSaved'), 'ok');
  };
  const recalc = h('button', { class: 'btn', disabled: !v.canWrite, onclick: async () => {
    recalc.disabled = true;
    const sites = v.index.sites.filter((s) => s.location);
    let n = 0;
    for (const s of sites) {
      recalc.textContent = `${t('li.working')} ${++n}/${sites.length}`;
      try { await v.enrichSite(s.id); } catch (e) { toast(`${s.title}: ${e.message}`, 'error'); }
    }
    recalc.textContent = `↻ ${t('set.recalc')}`;
    recalc.disabled = false;
    toast(t('common.done'), 'ok');
  } }, `↻ ${t('set.recalc')}`);
  return h('section', { class: 'card' },
    h('h2', null, `🎯 ${t('set.destinations')}`),
    h('p', { class: 'muted small' }, t('set.destHint')),
    list,
    h('div', { class: 'row end' },
      h('button', { class: 'btn ghost', onclick: () => { rows.push({ id: `dest-${uid()}`, label: '', address: '', lat: null, lng: null }); draw(); } }, `＋ ${t('set.addDest')}`),
      recalc,
      h('button', { class: 'btn primary', disabled: !v.canWrite, onclick: save }, t('common.save'))));
}

function addonsCard(v) {
  const off = new Set(v.index.settings.disabledAddons);
  return h('section', { class: 'card' },
    h('h2', null, `🧩 ${t('set.addons')}`),
    h('p', { class: 'muted small' }, t('set.addonsHint')),
    h('ul', { class: 'plain addon-list' }, ADDONS.map((a) => h('li', null,
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: !off.has(a.id), disabled: a.core || !v.canWrite, onchange: async (e) => {
          await v.store.update((idx) => {
            const s = new Set(idx.settings.disabledAddons);
            e.target.checked ? s.delete(a.id) : s.add(a.id);
            idx.settings.disabledAddons = [...s];
          }, `Toggle addon ${a.id}`);
        } }),
        ' ', h('strong', null, L(a.name)), h('span', { class: 'muted small' }, ` v${a.version} · ${t(`set.kind.${a.kind}`)}`)),
      h('div', { class: 'muted small' }, L(a.description))))));
}

function updaterLoginCard(v) {
  const code = h('input', { type: 'password', placeholder: t('role.code'), autocomplete: 'off' });
  const msg = h('p', { class: 'error small' });
  return h('section', { class: 'card' },
    h('h2', null, `✏️ ${t('role.loginTitle')}`),
    h('p', { class: 'muted small' }, t('role.loginHint')),
    h('form', {
      class: 'row',
      onsubmit: async (e) => {
        e.preventDefault();
        if (await v.app.enterUpdater(code.value)) toast(t('role.welcome'), 'ok');
        else { msg.textContent = t('role.wrong'); code.select(); }
      },
    }, code, h('button', { class: 'btn primary', type: 'submit' }, t('role.enter'))),
    msg);
}

function updaterCard(v) {
  const hasCode = !!v.index.settings.updater;
  const code = h('input', { type: 'password', placeholder: t('role.newCode'), autocomplete: 'new-password', minlength: 6 });
  const again = h('input', { type: 'password', placeholder: t('role.repeat'), autocomplete: 'new-password' });
  return h('section', { class: 'card' },
    h('h2', null, `✏️ ${t('role.title')}`),
    h('p', { class: 'muted small' }, hasCode ? t('role.on') : t('role.noCode')),
    hasCode ? h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => v.app.leaveUpdater() }, `👁 ${t('role.leave')}`)) : null,
    h('form', {
      class: 'row',
      onsubmit: async (e) => {
        e.preventDefault();
        if (code.value.length < 6) return toast(t('role.tooShort'), 'warn');
        if (code.value !== again.value) return toast(t('role.mismatch'), 'warn');
        try {
          await v.app.setUpdaterCode(code.value);
          toast(t('role.changed'), 'ok');
          v.rerender();
        } catch (err) { toast(err.message, 'error'); }
      },
    }, code, again, h('button', { class: 'btn', type: 'submit', disabled: !v.canWrite }, hasCode ? t('role.change') : t('role.set'))));
}

export default {
  sticky: true,
  render(v) {
    const language = h('section', { class: 'card' },
      h('h2', null, `🌐 ${t('set.language')}`),
      h('div', { class: 'row' }, ['en', 'hu'].map((l) => h('button', {
        class: `btn ${getLang() === l ? 'primary' : ''}`,
        onclick: () => { setLang(l); v.rerender(); },
      }, l === 'en' ? 'English' : 'Magyar'))));
    const security = h('section', { class: 'card' },
      h('h2', null, `🔒 ${t('set.security')}`),
      h('p', { class: 'muted small' }, t('set.securityHint')),
      h('button', { class: 'btn', onclick: () => v.app.lock() }, t('set.lockForget')));
    if (!v.updater) return h('div', { class: 'settings' }, h('h1', null, t('nav.settings')), language, updaterLoginCard(v), security);
    return h('div', { class: 'settings' },
      h('h1', null, t('nav.settings')),
      language,
      updaterCard(v),
      connectionCard(v),
      interestsCard(v),
      autoTagsCard(v),
      destinationsCard(v),
      addonsCard(v),
      security,
    );
  },
};
