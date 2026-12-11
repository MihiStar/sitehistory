// Turns "Check all" results from the extension into saved data:
//   changed page  → new encrypted snapshot + version
//   same content  → "checked" timestamp only
//   page gone     → site marked "no longer available" (sold / removed)
// All index changes are written in ONE commit at the end; snapshots are written first.

import { latest } from './util.js';
import { ConflictError } from './backends.js';
import { addonById, generic } from '../addons/index.js';
import { analyse, versionId } from '../views/capture.js';

/**
 * `full`: the run covered the whole selection (sets the "last full check" date).
 * `record`: { runId, merge } – keep these results as the "last check results" (saved with the data, so they
 * show on every device). Batches of the same run are added together; `merge` (re-check of a few) updates
 * the previous results per listing instead of replacing them.
 */
export async function processResults(v, items, { full = false, record = null } = {}) {
  const idx = v.index;
  const outcomes = [];
  const applied = [];
  for (const item of items) {
    const site = idx.sites.find((s) => s.id === item.siteId);
    const base = { id: item.id, siteId: item.siteId, title: site?.title || item.requestedUrl };
    if (!site) { outcomes.push({ ...base, kind: 'skipped' }); continue; }
    // Already saved (by another SiteHistory tab, or an earlier attempt): nothing to do.
    if (item.checkedAt && site.lastCheckedAt && site.lastCheckedAt >= item.checkedAt) continue;
    if (item.error) { outcomes.push({ ...base, kind: item.error === 'skipped' ? 'skipped' : 'error', error: item.error }); continue; }
    if (item.challenge) { outcomes.push({ ...base, kind: 'challenge' }); continue; }
    let a;
    try {
      a = await analyse(idx, { url: item.url, html: item.html });
    } catch (e) {
      outcomes.push({ ...base, kind: 'error', error: e.message });
      continue;
    }
    const addon = addonById(site.addon) || generic;
    // A different listing came back (redirect, or the page changed under us): don't guess, report it.
    if (addon.id !== 'generic' && a.siteId !== site.id && !addon.isGone?.(a.ex)) {
      outcomes.push({ ...base, kind: 'error', error: 'other-page' });
      continue;
    }
    // Gone: the addon says the page has no listing any more.
    if (addon.isGone?.(a.ex)) {
      outcomes.push({ ...base, kind: 'removed' });
      applied.push({ siteId: site.id, checkedAt: item.checkedAt, removed: true });
    } else if (a.unchanged) {
      outcomes.push({ ...base, kind: 'same' });
      applied.push({ siteId: site.id, checkedAt: item.checkedAt, fields: a.ex.fields });
    } else {
      const vid = versionId(item.checkedAt);
      const file = `data/snapshots/${site.id}/${vid}.enc`;
      try {
        await v.store.writeSnapshot(file, { url: a.url, title: a.ex.title, capturedAt: item.checkedAt, addon: a.addon.id, source: 'check', html: item.html },
          `Snapshot (check): ${a.ex.title}`);
      } catch (e) {
        // The file name comes from the check time, so an existing file is this same result saved before.
        if (!(e instanceof ConflictError)) throw e;
      }
      outcomes.push({ ...base, kind: 'changed', versionId: vid, prevId: latest(site)?.id,
        oldPrice: latest(site)?.fields?.price ?? null, newPrice: a.ex.fields.price ?? null });
      applied.push({
        siteId: site.id,
        checkedAt: item.checkedAt,
        ex: a.ex,
        version: { id: vid, capturedAt: item.checkedAt, hash: a.hash, file, fields: a.ex.fields, details: a.ex.details, source: 'check', size: item.html.length },
      });
    }
  }
  if ((applied.length || record) && v.canWrite) {
    const n = (k) => outcomes.filter((o) => o.kind === k).length;
    const finished = full && !outcomes.some((o) => o.kind === 'challenge' || o.kind === 'skipped');
    await v.store.update((x) => {
      for (const ap of applied) {
        const s = x.sites.find((y) => y.id === ap.siteId);
        if (!s) continue;
        if (s.lastCheckedAt && s.lastCheckedAt >= ap.checkedAt) continue; // already saved (e.g. by another tab)
        s.lastCheckedAt = ap.checkedAt;
        s.checks = (s.checks || 0) + 1;
        if (ap.removed) {
          if (s.status !== 'removed') { s.status = 'removed'; s.removedAt = ap.checkedAt; }
          continue;
        }
        s.status = null;
        s.removedAt = null;
        // Unchanged page: refresh fields that don't count as a change (e.g. loan flags) in place.
        if (ap.fields && latest(s)) latest(s).fields = { ...latest(s).fields, ...ap.fields };
        if (ap.version && latest(s)?.hash !== ap.version.hash) {
          s.versions.push(ap.version);
          if (ap.ex.extra?.photos?.[0]) s.thumb = ap.ex.extra.photos[0];
          if (ap.ex.location && (!s.location || s.location.approx)) s.location = ap.ex.location;
        }
      }
      if (finished) x.settings.lastCheckAll = new Date().toISOString();
      if (record) {
        const now = new Date().toISOString();
        const slim = outcomes.map(({ id, ...o }) => o);
        const prev = x.settings.lastCheck;
        if (prev && (prev.runId === record.runId || record.merge)) {
          const bySite = new Map(prev.outcomes.map((o) => [o.siteId, o]));
          for (const o of slim) bySite.set(o.siteId, { ...o, recheckedAt: record.merge ? now : undefined });
          prev.outcomes = [...bySite.values()];
          prev.updatedAt = now;
        } else {
          x.settings.lastCheck = { runId: record.runId, at: now, outcomes: slim };
        }
      }
    }, `Check all: ${n('changed')} changed, ${n('removed')} no longer available, ${n('same')} unchanged`);
  }
  return outcomes;
}
