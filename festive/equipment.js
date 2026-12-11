/* =========================================================================
   equipment.js — Nexora Week 2: functional Equip / Unequip
   -------------------------------------------------------------------------
   Turns the Week 1 Inventory from "things you own" into "things you can
   turn on". Reuses existing storage wherever Nexora already has a slot for
   it (frames, themes), and adds small sibling fields on the SAME existing
   per-user record (DB.getUsers()[user]) for the categories that don't have
   one yet — no new storage architecture, no Cloudflare/Firebase work.

   Where each category's "equipped" state actually lives:
     - frames   → DB.getUsers()[user].frame   (ALREADY existed — untouched,
                  equip/unequip here just call the app's own
                  changeProfileFrame(), same as the Bazaar/Settings UI does)
     - themes   → localStorage 'theme' (ALREADY existed — equip/unequip call
                  the app's own changeTheme(); we only add ownership-gating
                  for the 3 reward themes, see the index.html THEMES patch)
     - titles, avatar effects, cursors, message effects → new sibling
       fields on DB.getUsers()[user]: .title / .avatarfx / .cursor / .msgfx
     - custom reactions → DB.getUsers()[user].customReactions (an array —
       multiple can be enabled at once, there's no single "slot")
     - hub decorations  → written straight onto the chosen Hub's own
       hub.decor (via the existing getHubs()/saveHubs()), using two new
       catalog entries added in festive/hub-decors.js (BACKGROUNDS
       'everfrost-village', AMBIENT 'holly'), both marked `reward:true` so
       they stay out of the manual Hub Editor picker and can only be turned
       on by someone who actually owns the reward.
     - collectibles → no equip slot. Nothing in Nexora can display a
       "collectible" anywhere yet, so these stay inventory-only this week
       (see the completion report).

   Ownership is always re-checked from NexoraRewards.isOwned() before any
   equip — nothing here can equip something the user doesn't own, and
   nothing here removes an item from profile.inventory (equipping only
   ever writes to the "currently equipped" fields above, never to
   inventory/ownership).

   Load this file AFTER festive/advent-rewards.js and AFTER index.html has
   defined changeProfileFrame/changeTheme/DB (i.e. after script.js), and
   BEFORE festive/inventory.js (which calls into this to draw its Equip/
   Unequip buttons).
   ========================================================================= */
(function () {
  'use strict';
  if (window.NexoraEquip) return;

  const g = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };

  /* ---------------------------------------------------------------------
     1. WHICH SLOT A REWARD ID EQUIPS INTO
     --------------------------------------------------------------------- */
  // kind decides the equip/unequip behaviour below. `value` is the actual
  // value written into that slot when it differs from the reward id itself
  // (themes/hub decor use their own shorter catalog ids).
  const EQUIP_META = {
    'title-winter-wanderer': { kind: 'title' },
    'title-snowbound-soul': { kind: 'title' },
    'title-yuletide-spirit': { kind: 'title' },
    'title-northstar-keeper': { kind: 'title' },
    'reaction-peppermint-pop': { kind: 'reaction' },
    'cursor-candy-cane': { kind: 'cursor' },
    'cursor-sugar-snow': { kind: 'cursor' },
    'decor-everfrost-village': { kind: 'hub-background', value: 'everfrost-village' },
    'decor-holly-wreath': { kind: 'hub-ambient', value: 'holly' },
    'msgfx-starlight': { kind: 'msgfx' },
    'msgfx-snowfall': { kind: 'msgfx' },
    'msgfx-candy-glow': { kind: 'msgfx' },
    'msgfx-yuletide-spark': { kind: 'msgfx' },
    'frame-northstar-halo': { kind: 'frame' },
    'theme-gingerbread-dreams': { kind: 'theme', value: 'gingerbread-dreams' },
    'theme-peppermint-wonderland': { kind: 'theme', value: 'peppermint-wonderland' },
    'theme-midnight-noel': { kind: 'theme', value: 'midnight-noel' },
    'avatarfx-jingle-orbit': { kind: 'avatarfx' }
    // collectible-* ids are deliberately absent: no equip slot exists for them yet.
  };

  // Icy blue / white / silver for Winter Wanderer, as specified; everything
  // else gets a warm gold/evergreen default until future weeks give titles
  // their own palettes.
  const TITLE_PALETTES = {
    'title-winter-wanderer': { a: '#AEEFFF', b: '#FFFFFF', c: '#C9D6E4', glow: 'rgba(174,239,255,.55)' }
  };
  const DEFAULT_TITLE_PALETTE = { a: '#F4D98A', b: '#FFFFFF', c: '#D9B66F', glow: 'rgba(217,182,111,.5)' };

  function rewardsApi() { return window.NexoraRewards || null; }
  function rewardById(id) {
    const R = rewardsApi(); if (!R) return null;
    return Object.values(R.REWARDS).find((r) => r.id === id) || null;
  }
  function meta(id) { return EQUIP_META[id] || null; }
  function isOwned(id) { const R = rewardsApi(); return !!(R && R.isOwned(id)); }

  function users() { return g(() => (typeof DB !== 'undefined' && DB.getUsers) ? DB.getUsers() : {}, {}); }
  function saveUsers(u) { g(() => { if (typeof DB !== 'undefined' && DB.saveUsers) DB.saveUsers(u); }); }
  function me() { const u = users(); return (typeof currentUser !== 'undefined' && currentUser && u[currentUser]) ? u[currentUser] : null; }

  /* ---------------------------------------------------------------------
     2. HUB DECOR HELPERS (reuse getHubs/saveHubs/hubCanManage/hubById)
     --------------------------------------------------------------------- */
  function manageableHubs() {
    return g(() => (typeof getHubs === 'function' ? getHubs() : []).filter((h) => typeof hubCanManage === 'function' && hubCanManage(h)), []);
  }
  function hubDecorOf(hub) {
    // Mirrors festive/hub-decors.js's own emptyDecor()/normDecor() shape so a
    // Hub that has never been decorated still behaves correctly here.
    const d = (hub && hub.decor) || {};
    return { v: 2, background: d.background || 'none', pattern: d.pattern || null, banner: d.banner || 'none', ambient: Array.isArray(d.ambient) ? d.ambient : [], items: Array.isArray(d.items) ? d.items : [] };
  }
  function saveHub(hub) {
    const hubs = g(() => (typeof getHubs === 'function' ? getHubs() : []), []);
    const idx = hubs.findIndex((h) => h.id === hub.id);
    if (idx === -1) return;
    hubs[idx] = hub;
    g(() => saveHubs(hubs));
    g(() => window.NexoraHubDecors && window.NexoraHubDecors.refresh());
  }
  function applyHubBackground(hubId, value, on) {
    const hub = g(() => hubById(hubId), null); if (!hub) return false;
    const decor = hubDecorOf(hub);
    decor.background = on ? value : (decor.background === value ? 'none' : decor.background);
    hub.decor = decor; saveHub(hub); return true;
  }
  function applyHubAmbient(hubId, value, on) {
    const hub = g(() => hubById(hubId), null); if (!hub) return false;
    const decor = hubDecorOf(hub);
    decor.ambient = on ? Array.from(new Set([...decor.ambient, value])) : decor.ambient.filter((x) => x !== value);
    hub.decor = decor; saveHub(hub); return true;
  }

  /* ---------------------------------------------------------------------
     3. CURSOR — applied as a body class; CSS (style.css) supplies the
        actual cursor:url(...) for each one.
     --------------------------------------------------------------------- */
  function applyCursorClass(id) {
    g(() => {
      document.body.classList.forEach((c) => { if (c.indexOf('cursor-') === 0) document.body.classList.remove(c); });
      if (id) document.body.classList.add(id);
    });
  }

  /* ---------------------------------------------------------------------
     4. AVATAR EFFECTS — generic wrap, same pattern as script.js's existing
        ring-frame wrap (a MutationObserver that decorates any
        img.avatarfx-* it finds, wherever it's rendered). Render call sites
        only need to add the class name; this is the one place that turns
        it into the actual orbiting decoration.
     --------------------------------------------------------------------- */
  const AVFX_GLYPH = { 'avatarfx-jingle-orbit': '🔔' };
  function wrapAvatarfx(img) {
    if (!img || img.dataset.avfxWrapped) return;
    const cls = Array.from(img.classList).find((c) => c.indexOf('avatarfx-') === 0);
    if (!cls || !AVFX_GLYPH[cls]) return;
    img.dataset.avfxWrapped = '1';
    const wrap = document.createElement('span');
    wrap.className = 'avfx-wrap';
    img.parentNode.insertBefore(wrap, img);
    wrap.appendChild(img);
    const orb = document.createElement('i');
    orb.className = 'avfx-orbit'; orb.textContent = AVFX_GLYPH[cls]; orb.setAttribute('aria-hidden', 'true');
    wrap.appendChild(orb);
  }
  function unwrapAvatarfxIfStale(img) {
    // called when an avatar re-renders without an avatarfx-* class anymore
    if (!img || !img.dataset.avfxWrapped) return;
    const wrap = img.parentNode;
    if (wrap && wrap.classList.contains('avfx-wrap')) { wrap.parentNode.insertBefore(img, wrap); wrap.remove(); }
    delete img.dataset.avfxWrapped;
  }
  function syncAvatarfx() {
    document.querySelectorAll('img.avatar').forEach((img) => {
      const hasFx = Array.from(img.classList).some((c) => c.indexOf('avatarfx-') === 0);
      if (hasFx) wrapAvatarfx(img); else unwrapAvatarfxIfStale(img);
    });
  }
  let avfxObserver = null;
  function ensureAvatarfxObserver() {
    if (avfxObserver) return;
    avfxObserver = new MutationObserver(() => syncAvatarfx());
    avfxObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    syncAvatarfx();
  }

  /* ---------------------------------------------------------------------
     5. PER-USER CLASS STRING for render call sites (frame/avatarfx/msgfx),
        and the title badge, so index.html/script.js/profile.js only need
        one line each rather than re-deriving this logic themselves.
     --------------------------------------------------------------------- */
  function equippedField(username, field) {
    const u = users()[username];
    return (u && typeof u[field] === 'string') ? u[field] : '';
  }
  function avatarClassesFor(username) {
    const frame = equippedField(username, 'frame');
    const avatarfx = equippedField(username, 'avatarfx');
    return [frame, avatarfx].filter(Boolean).join(' ');
  }
  function msgfxClassFor(username) { return equippedField(username, 'msgfx'); }
  function titleBadgeHTML(username) {
    const titleId = equippedField(username, 'title');
    if (!titleId) return '';
    const reward = rewardById(titleId);
    if (!reward) return '';
    const pal = TITLE_PALETTES[titleId] || DEFAULT_TITLE_PALETTE;
    const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<div class="equipped-title" style="--et-a:${pal.a};--et-b:${pal.b};--et-c:${pal.c};--et-glow:${pal.glow}">` +
      `<span aria-hidden="true">✦</span> ${esc(reward.name)} <span aria-hidden="true">✦</span></div>`;
  }
  function enabledReactionEmoji() {
    const u = me();
    const ids = (u && Array.isArray(u.customReactions)) ? u.customReactions : [];
    return ids.map((id) => rewardById(id)).filter(Boolean).map((r) => r.icon);
  }

  /* ---------------------------------------------------------------------
     6. isEquipped / equip / unequip — the actual public toggle API
     --------------------------------------------------------------------- */
  function isEquipped(id, ctx) {
    const m = meta(id); if (!m) return false;
    const u = me();
    switch (m.kind) {
      case 'title': return !!(u && u.title === id);
      case 'frame': return !!(u && u.frame === id);
      case 'avatarfx': return !!(u && u.avatarfx === id);
      case 'cursor': return !!(u && u.cursor === id);
      case 'msgfx': return !!(u && u.msgfx === id);
      case 'theme': return g(() => localStorage.getItem('theme'), '') === m.value;
      case 'reaction': return !!(u && Array.isArray(u.customReactions) && u.customReactions.includes(id));
      case 'hub-background': { const hub = ctx && ctx.hubId ? g(() => hubById(ctx.hubId), null) : null; return !!(hub && hubDecorOf(hub).background === m.value); }
      case 'hub-ambient': { const hub = ctx && ctx.hubId ? g(() => hubById(ctx.hubId), null) : null; return !!(hub && hubDecorOf(hub).ambient.includes(m.value)); }
      default: return false;
    }
  }

  function equip(id, ctx) {
    if (!isOwned(id)) return false;
    const m = meta(id); if (!m) return false;
    const u = users(); const rec = u[currentUser]; if (!rec) return false;
    switch (m.kind) {
      case 'title': rec.title = id; saveUsers(u); break;
      case 'frame': g(() => typeof changeProfileFrame === 'function' && changeProfileFrame(id)); break;
      case 'avatarfx': rec.avatarfx = id; saveUsers(u); syncAvatarfx(); break;
      case 'cursor': rec.cursor = id; saveUsers(u); applyCursorClass(id); break;
      case 'msgfx': rec.msgfx = id; saveUsers(u); g(() => typeof renderHubMessages === 'function' && activeHub && renderHubMessages(false)); break;
      case 'theme': g(() => typeof changeTheme === 'function' && changeTheme(m.value)); break;
      case 'reaction': rec.customReactions = Array.isArray(rec.customReactions) ? rec.customReactions : []; if (!rec.customReactions.includes(id)) rec.customReactions.push(id); saveUsers(u); break;
      case 'hub-background': if (!ctx || !ctx.hubId) return false; applyHubBackground(ctx.hubId, m.value, true); break;
      case 'hub-ambient': if (!ctx || !ctx.hubId) return false; applyHubAmbient(ctx.hubId, m.value, true); break;
      default: return false;
    }
    return true;
  }

  function unequip(id, ctx) {
    const m = meta(id); if (!m) return false;
    const u = users(); const rec = u[currentUser]; if (!rec) return false;
    switch (m.kind) {
      case 'title': if (rec.title === id) { rec.title = ''; saveUsers(u); } break;
      case 'frame': if (rec.frame === id) g(() => typeof changeProfileFrame === 'function' && changeProfileFrame('')); break;
      case 'avatarfx': if (rec.avatarfx === id) { rec.avatarfx = ''; saveUsers(u); syncAvatarfx(); } break;
      case 'cursor': if (rec.cursor === id) { rec.cursor = ''; saveUsers(u); applyCursorClass(''); } break;
      case 'msgfx': if (rec.msgfx === id) { rec.msgfx = ''; saveUsers(u); g(() => typeof renderHubMessages === 'function' && activeHub && renderHubMessages(false)); } break;
      case 'theme': if (g(() => localStorage.getItem('theme'), '') === m.value) g(() => typeof changeTheme === 'function' && changeTheme('light')); break;
      case 'reaction': if (Array.isArray(rec.customReactions)) { rec.customReactions = rec.customReactions.filter((x) => x !== id); saveUsers(u); } break;
      case 'hub-background': if (!ctx || !ctx.hubId) return false; applyHubBackground(ctx.hubId, m.value, false); break;
      case 'hub-ambient': if (!ctx || !ctx.hubId) return false; applyHubAmbient(ctx.hubId, m.value, false); break;
      default: return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------------
     7. PERSIST ON LOAD — re-apply cursor + avatarfx wrap + validate the
        equipped theme is still owned (if a theme was equipped, then the
        reward were somehow lost, fall back to 'light' rather than leaving
        an unowned theme active). Frames/messages/titles need no re-apply
        step: they're read fresh from DB.getUsers() every time they render.
     --------------------------------------------------------------------- */
  function applyPersisted() {
    const u = me();
    applyCursorClass(u && u.cursor ? u.cursor : '');
    ensureAvatarfxObserver();
    const currentTheme = g(() => localStorage.getItem('theme'), '');
    if (currentTheme) {
      const themeRewardId = Object.keys(EQUIP_META).find((id) => EQUIP_META[id].kind === 'theme' && EQUIP_META[id].value === currentTheme);
      if (themeRewardId && !isOwned(themeRewardId)) g(() => typeof changeTheme === 'function' && changeTheme('light'));
    }
  }

  // Wrap loadApp exactly like the existing Spectral Flame / hub-decors hooks
  // do (see script.js's `loadApp = function(){ loadAppWithSpectral...}` and
  // hub-decors.js's `selectHub = function(){ ... }`) — same established
  // "wrap, never replace" precedent, so every other page that calls loadApp
  // keeps working unchanged. Deliberately the ONLY trigger for
  // applyPersisted(): loadApp is the app's own "a user is now signed in and
  // the UI is populated" moment (fresh login AND restoring an existing
  // session on refresh both go through it) — running this any earlier,
  // before currentUser exists, would see no owned rewards yet and
  // incorrectly revert an already-equipped theme/cursor.
  g(() => {
    if (typeof loadApp === 'function') {
      const _loadApp = loadApp;
      loadApp = function () { const r = _loadApp.apply(this, arguments); applyPersisted(); return r; };
    }
  });

  window.NexoraEquip = {
    meta, isOwned, isEquipped, equip, unequip,
    avatarClassesFor, msgfxClassFor, titleBadgeHTML, enabledReactionEmoji,
    manageableHubs, rewardById, applyPersisted
  };
})();
