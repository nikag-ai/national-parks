/* Keep legacy links usable while moving visitors to the canonical host.
 * Collections are transferred only with affirmative user consent. No network
 * requests, cookies, or source-storage deletion are used for a transfer. */
(function () {
  'use strict';
  const PRIMARY = 'https://nationalparkfinder.info';
  const LEGACY = 'https://nikag-ai.github.io';
  const PREFIX = '/national-parks';
  const KEYS = ['favoritedParks', 'visitedParks', 'hiddenParks'];
  const MARKER = '#npf-migrate-v1=';
  const LIMIT = 20000;
  const url = new URL(window.location.href);
  const validNames = new Set(Object.values(window.PARKS_SUMMARY || {}).map(p => p.name));
  const validRoutes = new Set(['', 'index', 'about',
    'january','february','march','april','may','june','july','august','september','october','november','december',
    ...Object.keys(window.PARKS_SUMMARY || {})]);

  function readLists(storage) {
    const result = {};
    for (const key of KEYS) {
      const raw = storage.getItem(key);
      const list = raw == null ? [] : JSON.parse(raw);
      if (!Array.isArray(list) || list.some(v => typeof v !== 'string')) throw new Error('Invalid saved data');
      result[key] = [...new Set(list)];
    }
    return result;
  }
  function validLists(lists) {
    return lists && typeof lists === 'object' && KEYS.every(k => Array.isArray(lists[k]) &&
      lists[k].length <= validNames.size && lists[k].every(n => typeof n === 'string' && validNames.has(n)));
  }
  function targetFromLegacy() {
    if (url.origin !== LEGACY || !(url.pathname === PREFIX || url.pathname.startsWith(PREFIX + '/'))) return null;
    let slug;
    try { slug = decodeURIComponent(url.pathname.slice(PREFIX.length)).replace(/^\//,'').replace(/\/$/,'').replace(/\.html$/i,''); }
    catch (_) { return null; }
    if (!validRoutes.has(slug)) return null;
    const path = slug === 'index' ? '/' : '/' + encodeURIComponent(slug);
    const target = new URL(PRIMARY + path);
    target.search = url.search;
    target.hash = url.hash;
    return target;
  }
  function notice(message, label, action, alternate) {
    const box = document.createElement('aside');
    box.setAttribute('role','region');
    box.setAttribute('aria-label','Website address update');
    box.style.cssText = 'padding:12px 16px;background:#173d35;color:#fff;font:15px/1.5 system-ui,sans-serif;text-align:center;position:relative;z-index:50';
    const text = document.createElement('span');
    text.textContent = message + ' ';
    box.appendChild(text);
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = label;
    button.style.cssText = 'margin:4px;padding:8px 12px;border:0;border-radius:6px;font-weight:600;background:white;color:#173d35;cursor:pointer';
    button.addEventListener('click', action);
    box.appendChild(button);
    if (alternate) {
      const link = document.createElement('button');
      link.type='button'; link.textContent='Stay here';
      link.style.cssText='margin:4px;padding:8px 12px;color:white;background:transparent;border:1px solid white;border-radius:6px;cursor:pointer';
      link.addEventListener('click', () => { box.remove(); alternate(); });
      box.appendChild(link);
    }
    document.body.prepend(box);
  }
  function afterBody(fn) {
    if (document.body) fn(); else document.addEventListener('DOMContentLoaded', fn, {once:true});
  }
  // Destination imports only after explicit confirmation, before app reads state.
  // Strip the fragment before analytics or application scripts run.
  if (url.origin === PRIMARY && url.hash.startsWith(MARKER)) {
    window.npfMigrationNavigation = true;
    const encoded = url.hash.slice(MARKER.length);
    let data = null;
    try {
      if (encoded.length > LIMIT || !validNames.size) throw new Error('Invalid transfer');
      data = JSON.parse(decodeURIComponent(encoded));
      if (data.version !== 1 || !validLists(data.lists) ||
          typeof data.hash !== 'string' || (data.hash && !data.hash.startsWith('#'))) throw new Error('Invalid transfer');
    } catch (_) { data = null; }
    url.hash = data ? data.hash : '';
    try { window.history.replaceState(null, '', url.pathname + url.search + url.hash); }
    catch (_) { return; } // Don't proceed if we couldn't remove the transfer fragment.
    if (!data) return;
    const count = KEYS.reduce((sum,k)=>sum+data.lists[k].length,0);
    if (!count || !window.confirm('Copy your saved, visited and hidden parks to this site? Your existing parks will be kept.')) return;
    const before = {};
    try {
      const storage = window.localStorage;
      const existing = readLists(storage);
      for (const key of KEYS) before[key] = storage.getItem(key);
      for (const key of KEYS) storage.setItem(key, JSON.stringify([...new Set([...existing[key],...data.lists[key]])]));
      afterBody(()=>notice('Your park collections were copied. Your original lists are unchanged.', 'Dismiss', () => document.querySelector('[aria-label="Website address update"]')?.remove()));
    } catch (_) {
      // Best-effort rollback if storage failed after a partial write. Source remains intact.
      try {
        for (const key of Object.keys(before)) {
          if (before[key] === null) localStorage.removeItem(key); else localStorage.setItem(key,before[key]);
        }
      } catch (_) {}
      afterBody(()=>notice('Your browser could not copy the collections. Your originals are still on the previous site.', 'Dismiss', () => document.querySelector('[aria-label="Website address update"]')?.remove()));
    }
    return;
  }
  const target = targetFromLegacy();
  if (!target || !validNames.size) return;
  // Honor existing creator opt-outs and never silently abandon custom prefs.
  // Rollout phase one is an invitation, not an automatic redirect.
  let lists = null;
  try { lists = readLists(window.localStorage); if (!validLists(lists)) lists = null; } catch (_) {}
  const count = lists ? KEYS.reduce((sum,k)=>sum+lists[k].length,0) : 0;
  afterBody(() => notice(
    count ? 'National Park Finder has moved. Copy your saved, visited and hidden parks to the new address.' :
      'National Park Finder has a new home at nationalparkfinder.info. Your old link still works.',
    count ? 'Copy parks and continue' : 'Continue to the new site',
    () => {
      // Refresh the source data in case collections changed after page load.
      let current;
      try { current = readLists(window.localStorage); } catch (_) {}
      if (!validLists(current)) {
        if (!window.confirm('Your saved parks cannot be read in this browser. Continue without copying them? Your originals will remain here.')) return;
      } else if (KEYS.some(k=>current[k].length)) {
        const payload = encodeURIComponent(JSON.stringify({version:1,lists:current,hash:target.hash}));
        if (payload.length > LIMIT) return;
        target.hash = MARKER + payload;
      }
      window.location.assign(target.href);
    }, () => {}));
})();
