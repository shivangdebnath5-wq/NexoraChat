/* =========================================================================
   inventory.js — Nexora Inventory (Week 1: basic interface)
   -------------------------------------------------------------------------
   Shows what the signed-in user owns — right now that's almost entirely
   Advent Calendar rewards (festive/advent-rewards.js), read via its
   ownedByCategory() helper, which itself reads the app's EXISTING
   getQuestProfile().inventory array (script.js). No new data store.

   Scope (Week 1): category navigation across the 9 given categories,
   reward cards (icon/name/category/description), owned + empty states,
   and a visual "equipped" indicator that is prepared but inert — nothing
   can actually be equipped yet, so it never lights up this week. Equip/
   unequip, and anything a reward actually DOES (apply a theme, change the
   cursor, add a message effect, place a Hub decoration, …), is explicitly
   out of scope and left for a later week.

   Load this file AFTER festive/advent-rewards.js.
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
  let activeCategory = null;

  function rewards() { return window.NexoraRewards || null; }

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
      const catBtn = e.target.closest('.inv-cat'); if (catBtn) setActive(catBtn.dataset.cat);
    });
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
    bodyEl.innerHTML = `<div class="inv-grid">` + items.map((item) => cardHtml(item, cat)).join('') + `</div>`;
  }

  // Equip indicator is prepared (markup + CSS) but intentionally always
  // off this week — there's no equip/unequip logic yet to turn it on.
  function cardHtml(item, cat) {
    const isEquipped = false;
    return `<div class="inv-card${isEquipped ? ' is-equipped' : ''}" data-day="${item.day}">` +
      `<div class="inv-card-icon">${item.icon}</div>` +
      `<span class="inv-card-equipped-badge" title="Equipped" aria-hidden="true">&#10003;</span>` +
      `<div class="inv-card-name">${esc(item.name)}</div>` +
      `<div class="inv-card-category">${esc(cat.label)}</div>` +
      `<p class="inv-card-desc">${esc(item.desc || '')}</p>` +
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
