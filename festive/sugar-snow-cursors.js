/* =========================================================================
   sugar-snow-cursors.js — Nexora: Sugar & Snow Christmas Cursor Collection
   -------------------------------------------------------------------------
   Adds ONE coordinated, ownable cursor collection ("cursor-sugar-snow") on
   top of the Week 2 equip system (festive/equipment.js). The reward itself
   already equips/unequips/persists for free — it's registered as an
   ordinary `kind: 'cursor'` item there (same body-class mechanism as the
   existing single Candy Cane Cursor), so equipping it just swaps the body
   class, and unequipping restores Nexora's normal cursors exactly like any
   other cursor reward already does. Nothing in this file touches that core
   equip/unequip/persistence logic — it only adds:

     1. How you OWN the collection — there's no shop or calendar door for it,
        so (mirroring the exact precedent already in script.js for the
        Spectral Flame frame: `grantSpectralFlame`, gated behind a
        localStorage flag set by the Hollow Night minigame) this grants the
        collection into the SAME existing profile.inventory array once
        localStorage 'nexora_sugar_snow_cursors' is '1' — idempotent, never
        removes anything, never grants to someone who hasn't unlocked it.
        This is a judgment call (the spec doesn't define an acquisition
        flow for this one); see the completion report.
     2. The *behaviour* of the coordinated set once equipped: which of the
        six cursors appears over which kind of element is pure CSS (see the
        "SUGAR & SNOW" block in style.css) scoped under body.cursor-sugar-
        snow and ONLY on fine-pointer devices, so nothing here ever forces a
        custom cursor onto a touchscreen.
     3. The two effects that genuinely can't be pure CSS:
          - a peppermint sparkle burst on click
          - the bouncing Present cursor during real async waits (wraps the
            app's own existing upload/search functions — "wrap, never
            replace", same pattern as loadApp elsewhere in this codebase)

   Load this file AFTER festive/equipment.js (needs NexoraEquip to exist)
   and AFTER script.js / profile.js (needs loadApp, NexoraProfile, DB).
   ========================================================================= */
(function () {
  'use strict';
  if (window.NexoraSugarSnow) return;

  const g = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };
  const REWARD_ID = 'cursor-sugar-snow';
  const GRANT_FLAG = 'nexora_sugar_snow_cursors';
  const fineInput = () => g(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches, false);
  const reducedMotion = () => g(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, false);
  const isEquippedNow = () => g(() => document.body.classList.contains('cursor-sugar-snow'), false);

  /* ---------------------------------------------------------------------
     1. OWNERSHIP — idempotent grant, mirrors script.js's grantSpectralFlame
     --------------------------------------------------------------------- */
  function showUnlockToast() {
    document.querySelectorAll('.ss-unlock-toast').forEach((n) => n.remove());
    const toast = document.createElement('div');
    toast.className = 'ss-unlock-toast';
    toast.innerHTML = '<div><strong>New cursor collection unlocked!</strong>' +
      '<span>Sugar &amp; Snow — a coordinated six-piece Christmas cursor set.</span></div>' +
      '<button type="button">Equip</button><button type="button" class="ss-unlock-dismiss" aria-label="Dismiss">×</button>';
    toast.querySelector('button').onclick = () => {
      g(() => window.NexoraEquip && window.NexoraEquip.equip(REWARD_ID));
      g(() => window.NexoraInventory && window.NexoraInventory.render());
      toast.remove();
    };
    toast.querySelector('.ss-unlock-dismiss').onclick = () => toast.remove();
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 12000);
  }
  function grantIfUnlocked(announce) {
    const unlocked = g(() => localStorage.getItem(GRANT_FLAG) === '1', false);
    if (!unlocked) return;
    if (typeof currentUser === 'undefined' || !currentUser) return;
    const profile = g(() => getQuestProfile(), null);
    if (!profile || !Array.isArray(profile.inventory)) return;
    if (!profile.inventory.includes(REWARD_ID)) {
      profile.inventory.push(REWARD_ID);
      g(() => saveQuestProfile(profile));
      if (announce) showUnlockToast();
    }
  }

  // Same "wrap, never replace" precedent as loadApp elsewhere: run the grant
  // check right after the app finishes loading a signed-in user (fresh
  // login AND restoring a session on refresh both go through loadApp).
  // profile.js is a deferred ES module, so window.NexoraProfile isn't
  // guaranteed to exist yet when this (classic, non-deferred) script runs —
  // it reliably exists by the time loadApp actually fires (sign-in/refresh
  // happens well after the page finishes loading), so the upload-wrapping
  // below also happens here, once.
  let profileWrapped = false;
  function wrapProfileUploadsOnce() {
    if (profileWrapped || !window.NexoraProfile) return;
    profileWrapped = true;
    ['uploadAttachment', 'uploadAvatar', 'uploadBanner', 'uploadMedia'].forEach((k) => wrapAsync(window.NexoraProfile, k));
  }
  g(() => {
    if (typeof loadApp === 'function') {
      const _loadApp = loadApp;
      loadApp = function () { const r = _loadApp.apply(this, arguments); grantIfUnlocked(true); wrapProfileUploadsOnce(); return r; };
    }
  });
  window.addEventListener('storage', (e) => { if (e.key === GRANT_FLAG) grantIfUnlocked(true); });

  /* ---------------------------------------------------------------------
     2. CLICK SPARKLES — small peppermint-colored burst at the click point.
        Only while the collection is actually equipped, only on fine
        pointers (never fights with tap-to-scroll/tap-to-select on touch),
        and skipped outright under prefers-reduced-motion.
     --------------------------------------------------------------------- */
  function spawnSparkles(x, y) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i');
      s.className = 'ss-sparkle';
      const angle = (Math.PI * 2 * i) / n + Math.random() * 0.6;
      const dist = 14 + Math.random() * 10;
      s.style.left = x + 'px';
      s.style.top = y + 'px';
      s.style.setProperty('--sx', (Math.cos(angle) * dist).toFixed(1) + 'px');
      s.style.setProperty('--sy', (Math.sin(angle) * dist).toFixed(1) + 'px');
      s.style.setProperty('--sc', i % 2 ? '#D1283B' : '#FFFFFF');
      document.body.appendChild(s);
      s.addEventListener('animationend', () => s.remove());
      setTimeout(() => s.remove(), 700); // fallback if animationend never fires
    }
  }
  document.addEventListener('click', (e) => {
    if (!isEquippedNow() || !fineInput() || reducedMotion()) return;
    spawnSparkles(e.clientX, e.clientY);
  }, true);

  /* ---------------------------------------------------------------------
     3. PRESENT CURSOR WHILE LOADING/WAITING — a small fixed-position
        element that follows the real pointer and bounces, shown only for
        the duration of a genuine async wait (never permanently, per spec).
        Ref-counted so overlapping waits don't fight each other.
     --------------------------------------------------------------------- */
  let busyCount = 0, busyEl = null, moveHandler = null;
  function ensureBusyEl() {
    if (busyEl) return busyEl;
    busyEl = document.createElement('div');
    busyEl.className = 'ss-present-cursor';
    busyEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(busyEl);
    return busyEl;
  }
  function busyStart() {
    busyCount++;
    if (busyCount > 1 || !isEquippedNow() || !fineInput()) return;
    const el = ensureBusyEl();
    el.classList.add('is-on');
    document.body.classList.add('ss-busy');
    moveHandler = (e) => { el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px'; };
    document.addEventListener('mousemove', moveHandler);
  }
  function busyEnd() {
    busyCount = Math.max(0, busyCount - 1);
    if (busyCount > 0) return;
    document.body.classList.remove('ss-busy');
    if (busyEl) busyEl.classList.remove('is-on');
    if (moveHandler) { document.removeEventListener('mousemove', moveHandler); moveHandler = null; }
  }
  async function withBusyCursor(promise) {
    busyStart();
    try { return await promise; } finally { busyEnd(); }
  }
  // Wrap the app's own existing async "waiting" calls — real waits, not a
  // fake spinner invented for this task. "Wrap, never replace": each
  // function keeps doing exactly what it already did; this only brackets
  // the call with the busy-cursor toggle.
  function wrapAsync(obj, key) {
    if (!obj || typeof obj[key] !== 'function') return;
    const orig = obj[key];
    obj[key] = function (...args) { return withBusyCursor(orig.apply(this, args)); };
  }
  g(() => {
    wrapProfileUploadsOnce(); // in case NexoraProfile is already defined by now
    if (typeof searchGifs === 'function') {
      const _searchGifs = searchGifs;
      searchGifs = function (...args) { return withBusyCursor(_searchGifs.apply(this, args)); };
    }
  });

  window.NexoraSugarSnow = { REWARD_ID, grantIfUnlocked };
})();
