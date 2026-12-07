/* =========================================================================
   inventory.js — Nexora Inventory (Week 1 interface + Week 2 equip/unequip)
   -------------------------------------------------------------------------
   Shows what the signed-in user owns — right now that's almost entirely
   Advent Calendar rewards (festive/advent-rewards.js), read via its
   ownedByCategory() helper, which itself reads the app's EXISTING
   getQuestProfile().inventory array (script.js). No new data store.

   Week 2: every card whose reward has an equip slot (festive/equipment.js's
   EQUIP_META) gets a real Equip/Unequip button. Categories with no equip
   slot yet (Collectibles) stay display-only, with a small note instead of
   a button — equipping those isn't supported anywhere in Nexora yet.
   Seasonal Decorations needs one extra thing a normal card doesn't: WHICH
   Hub to equip into, since a decoration lives on a Hub, not on the user —
   see the Hub selector built into that category's body.

   Load this file AFTER festive/advent-rewards.js and festive/equipment.js.
   ========================================================================= */
(function () {
  'use strict';
  if (window.NexoraInventory) return;

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const CLOSE_SVG = svg('<path d="M6 6l12 12M18 6 6 18"/>');
  const EMPTY_SVG = svg('<rect x="3.5" y="7" width="17" height="13" rx="2"/><path d="M3.5 11h17"/><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7"/>');

  let root = null, navEl = null, bodyEl = null, headEl = null, lastFocus = null;
  let activeCategory = null, selectedHubId = null;

  function rewards() { return window.NexoraRewards || null; }
  function equip() { return window.NexoraEquip || null; }

  /* ---------------------------------------------------------------------
     BUILD — lazily construct the overlay once, on first open()
     --------------------------------------------------------------------- */
  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'inventory-overlay';
    root.className = 'modal inv-modal hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Your Inventory');

    root.innerHTML = `
      <div class="inv-workspace" role="document">
        <button type="button" class="inv-close-btn" aria-label="Close Inventory" data-inv="close">${CLOSE_SVG}</button>
        <div class="inv-header">
          <h2 class="inv-title">Inventory</h2>
          <p class="inv-subtitle" id="inv-subtitle"></p>
        </div>
        <div class="inv-layout">
          <nav class="inv-nav" id="inv-nav" aria-label="Reward categories"></nav>
          <div class="inv-body" id="inv-body"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    navEl = root.querySelector('#inv-nav');
    bodyEl = root.querySelector('#inv-body');
    headEl = root.querySelector('#inv-subtitle');

    root.addEventListener('click', (e) => {
      if (e.target === root || e.target.closest('[data-inv="close"]')) return close();
      const catBtn = e.target.closest('.inv-cat'); if (catBtn) return setActive(catBtn.dataset.cat);
      const equipBtn = e.target.closest('[data-inv-equip]'); if (equipBtn) return onEquipClick(equipBtn);
    });
    root.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'inv-hub-select') { selectedHubId = e.target.value || null; render(); }
    });
  }

  function onEquipClick(btn) {
    const E = equip(); if (!E) return;
    const id = btn.dataset.invEquip;
    const ctx = btn.dataset.invHub ? { hubId: btn.dataset.invHub } : undefined;
    const already = E.isEquipped(id, ctx);
    if (already) E.unequip(id, ctx); else E.equip(id, ctx);
    render();
  }

  /* ---------------------------------------------------------------------
     RENDER — category nav (with counts) + reward cards for the active one
     --------------------------------------------------------------------- */
  function render() {
    const R = rewards();
    if (!navEl || !bodyEl) return;
    if (!R) { // festive/advent-rewards.js didn't load — fail quietly but visibly
      navEl.innerHTML = '';
      bodyEl.innerHTML = `<div class="inv-empty-state">${EMPTY_SVG}<p>Inventory isn’t available right now.</p></div>`;
      return;
    }
    const grouped = R.ownedByCategory();
    const totalOwned = Object.values(grouped).reduce((n, list) => n + list.length, 0);
    if (!activeCategory || !R.CATEGORIES[activeCategory]) activeCategory = R.CATEGORY_ORDER[0];

    headEl.textContent = totalOwned === 0
      ? 'Open a door on the Advent Calendar to find your first reward.'
      : `${totalOwned} item${totalOwned === 1 ? '' : 's'} collected`;

    navEl.innerHTML = R.CATEGORY_ORDER.map((key) => {
      const cat = R.CATEGORIES[key];
      const count = (grouped[key] || []).length;
      const active = key === activeCategory ? ' is-active' : '';
      return `<button type="button" class="inv-cat${active}" data-cat="${key}" aria-current="${key === activeCategory ? 'true' : 'false'}">` +
        `<span class="inv-cat-icon" aria-hidden="true">${cat.icon}</span><span class="inv-cat-label">${esc(cat.label)}</span>` +
        `<span class="inv-cat-count${count ? '' : ' is-zero'}">${count}</span></button>`;
    }).join('');

    const items = grouped[activeCategory] || [];
    const cat = R.CATEGORIES[activeCategory];
    if (items.length === 0) {
      bodyEl.innerHTML = `<div class="inv-empty-state">` +
        `<span class="inv-empty-icon" aria-hidden="true">${cat.icon}</span>` +
        `<p>Nothing in ${esc(cat.label)} yet.</p>` +
        `<p class="inv-empty-hint">Open Advent Calendar doors to find some.</p></div>`;
      return;
    }

    // Seasonal Decorations equip onto a specific Hub, so this category alone gets a Hub
    // picker above its cards. Everything else equips onto the user directly, no picker needed.
    let hubRowHtml = '';
    let ctx; // undefined unless this category needs a Hub target
    if (activeCategory === 'decor') {
      const E = equip();
      const hubs = E ? E.manageableHubs() : [];
      if (!hubs.length) {
        hubRowHtml = `<p class="inv-hub-note">You need to own or manage a Hub before you can equip a decoration into it.</p>`;
      } else {
        if (!selectedHubId || !hubs.some((h) => h.id === selectedHubId)) selectedHubId = hubs[0].id;
        hubRowHtml = `<div class="inv-hub-select-row"><label for="inv-hub-select">Decorate:</label>` +
          `<select id="inv-hub-select">${hubs.map((h) => `<option value="${h.id}"${h.id === selectedHubId ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>`;
        ctx = { hubId: selectedHubId };
      }
    }

    bodyEl.innerHTML = hubRowHtml + `<div class="inv-grid">` + items.map((item) => cardHtml(item, cat, ctx)).join('') + `</div>`;
  }

  function cardHtml(item, cat, ctx) {
    const E = equip();
    const meta = E ? E.meta(item.id) : null;
    const equipped = meta ? E.isEquipped(item.id, ctx) : false;
    let actionsHtml;
    if (!meta) {
      // Collectibles (and anything else with no equip slot yet): display only.
      actionsHtml = `<div class="inv-card-actions"><span class="inv-card-note">Display only</span></div>`;
    } else if ((meta.kind === 'hub-background' || meta.kind === 'hub-ambient') && !ctx) {
      actionsHtml = `<div class="inv-card-actions"><button type="button" class="inv-equip-btn" disabled>No Hub available</button></div>`;
    } else {
      const label = meta.kind === 'reaction' ? (equipped ? 'Disable' : 'Enable') : (equipped ? 'Unequip' : 'Equip');
      const hubAttr = ctx ? ` data-inv-hub="${esc(ctx.hubId)}"` : '';
      actionsHtml = `<div class="inv-card-actions"><button type="button" class="inv-equip-btn${equipped ? ' is-on' : ''}" data-inv-equip="${esc(item.id)}"${hubAttr}>${label}</button></div>`;
    }
    return `<div class="inv-card${equipped ? ' is-equipped' : ''}" data-day="${item.day}">` +
      `<div class="inv-card-icon">${item.icon}</div>` +
      `<span class="inv-card-equipped-badge" title="Equipped" aria-hidden="true">&#10003;</span>` +
      `<div class="inv-card-name">${esc(item.name)}</div>` +
      `<div class="inv-card-category">${esc(cat.label)}</div>` +
      `<p class="inv-card-desc">${esc(item.desc || '')}</p>` +
      actionsHtml +
      `</div>`;
  }

  function setActive(cat) { if (cat === activeCategory) return; activeCategory = cat; render(); }

  /* ---------------------------------------------------------------------
     OPEN / CLOSE
     --------------------------------------------------------------------- */
  function onKeydown(e) { if (e.key === 'Escape') close(); }

  function open() {
    build();
    render();
    lastFocus = document.activeElement;
    root.classList.remove('hidden');
    document.getElementById('sb-inventory-nav')?.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onKeydown);
    setTimeout(() => root.querySelector('.inv-close-btn')?.focus({ preventScroll: true }), 60);
  }
  function close() {
    if (!root) return;
    root.classList.add('hidden');
    document.getElementById('sb-inventory-nav')?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKeydown);
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  }

  window.toggleInventory = function () {
    if (root && !root.classList.contains('hidden')) close(); else open();
  };

  window.NexoraInventory = { open, close, render };
})();
