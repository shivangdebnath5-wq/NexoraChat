/* =========================================================================
   advent-rewards.js — Nexora Winter Wonderland Advent Calendar: reward data
   -------------------------------------------------------------------------
   Shared between festive/advent-calendar.js (grants a reward when a door is
   opened, shows the "You got X!" reveal) and festive/inventory.js (lists what
   the signed-in user owns). Load this file BEFORE both of those.

   Storage: reuses the app's EXISTING per-user inventory array instead of a
   new data store — see getQuestProfile()/saveQuestProfile() in script.js
   (already used for profile-frame rewards: 'frame-gold', 'frame-spectral',
   etc). Every reward below grants an id into that same array, just under a
   category-prefixed namespace ('title-…', 'reaction-…', 'msgfx-…', …) so it
   can never collide with an existing frame id. Nothing new is written to
   localStorage directly by this file.

   Scope (Week 1): this file only defines WHAT the 25 rewards are and how to
   grant/check them. It does not equip anything, apply a theme, change the
   cursor, add a message effect, or touch Hub decorations — those are later
   weeks. Rewards are inert collectibles you can see in the Inventory.

   All 25 icons below are placeholder emoji, not final artwork (see the
   Week 1 completion report for details).
   ========================================================================= */
(function () {
  'use strict';
  if (window.NexoraRewards) return;

  const g = (fn, fb) => { try { return fn(); } catch (e) { return fb; } };

  // Keys match the Inventory's category navigation (Week 1 spec, section 5).
  const CATEGORIES = {
    titles: { label: 'Titles', icon: '🏷️' },
    reactions: { label: 'Custom Reactions', icon: '😊' },
    msgfx: { label: 'Message Effects', icon: '✨' },
    frames: { label: 'Avatar Frames', icon: '🖼️' },
    avatarfx: { label: 'Avatar Effects', icon: '🌠' },
    themes: { label: 'Themes', icon: '🎨' },
    cursors: { label: 'Cursors', icon: '🖱️' },
    collectibles: { label: 'Collectibles', icon: '🧸' },
    decor: { label: 'Seasonal Decorations', icon: '🎄' }
  };
  const CATEGORY_ORDER = ['titles', 'reactions', 'msgfx', 'frames', 'avatarfx', 'themes', 'cursors', 'collectibles', 'decor'];

  // day -> reward. `id` is what's actually stored in profile.inventory.
  // Two of these (day 4's Hub Banner, day 5's wreath) are filed under
  // "Seasonal Decorations" for inventory purposes even though the real
  // Hub-decoration picker itself isn't getting a Christmas pack yet (that's
  // explicitly out of scope this week) — see the completion report.
  const REWARDS = {
    1: { id: 'title-winter-wanderer', name: 'Winter Wanderer', category: 'titles', icon: '🥾', desc: 'A title for the first ones brave enough to step out into the snow.' },
    2: { id: 'reaction-peppermint-pop', name: 'Peppermint Pop', category: 'reactions', icon: '🍬', desc: 'A cheerful peppermint-swirl reaction to drop on any message.' },
    3: { id: 'cursor-candy-cane', name: 'Candy Cane Cursor', category: 'cursors', icon: '🍭', desc: 'Swaps your cursor for a candy-cane-striped pointer.' },
    4: { id: 'decor-everfrost-village', name: 'Everfrost Village', category: 'decor', icon: '🏘️', desc: 'A snow-draped village banner for your Hub.' },
    5: { id: 'decor-holly-wreath', name: 'Holly Wreath', category: 'decor', icon: '🎍', desc: 'A holly wreath decoration, ready to hang once Hub Christmas decor arrives.' },
    6: { id: 'msgfx-starlight', name: 'Starlight', category: 'msgfx', icon: '✨', desc: 'A gentle shimmer of stars trailing behind your messages.' },
    7: { id: 'frame-northstar-halo', name: 'Northstar Halo', category: 'frames', icon: '⭐', desc: 'A ring of starlight around your avatar.' },
    8: { id: 'theme-gingerbread-dreams', name: 'Gingerbread Dreams', category: 'themes', icon: '🍪', desc: 'A warm, spiced gingerbread-and-icing app theme.' },
    9: { id: 'collectible-sticker-bundle', name: 'Christmas Sticker Bundle', category: 'collectibles', icon: '🎁', desc: 'A bundle of exclusive Christmas stickers.' },
    10: { id: 'title-snowbound-soul', name: 'Snowbound Soul', category: 'titles', icon: '❄️', desc: 'A title for those who have made peace with the cold.' },
    11: { id: 'msgfx-snowfall', name: 'Snowfall', category: 'msgfx', icon: '🌨️', desc: 'Soft snow drifts quietly down over your messages.' },
    12: { id: 'collectible-clockwork-reindeer', name: 'Clockwork Reindeer', category: 'collectibles', icon: '🦌', desc: 'A tiny wind-up reindeer collectible for your shelf.' },
    13: { id: 'title-yuletide-spirit', name: 'Yuletide Spirit', category: 'titles', icon: '🕯️', desc: 'A title for the ones keeping the Yuletide spirit alive.' },
    14: { id: 'collectible-music-box', name: 'Christmas Music Box', category: 'collectibles', icon: '🎶', desc: 'A collectible music box that plays a quiet winter tune.' },
    15: { id: 'theme-peppermint-wonderland', name: 'Peppermint Wonderland', category: 'themes', icon: '🍥', desc: 'A crisp red-and-white peppermint-striped app theme.' },
    16: { id: 'collectible-mini-game', name: 'Christmas Mini-game', category: 'collectibles', icon: '🕹️', desc: 'Unlocks a small Christmas mini-game to play between chats.' },
    17: { id: 'msgfx-candy-glow', name: 'Candy Glow', category: 'msgfx', icon: '🍡', desc: 'A warm candy-colored glow behind your messages.' },
    18: { id: 'collectible-santas-workshop', name: "Santa's Workshop", category: 'collectibles', icon: '🧰', desc: 'A miniature workshop collectible, gears and all.' },
    19: { id: 'avatarfx-jingle-orbit', name: 'Jingle Orbit', category: 'avatarfx', icon: '🔔', desc: 'Tiny jingling bells that orbit your avatar.' },
    20: { id: 'collectible-challenge-reward', name: 'Christmas Challenge Reward', category: 'collectibles', icon: '🏅', desc: 'A badge for completing a Christmas challenge.' },
    21: { id: 'title-northstar-keeper', name: 'Northstar Keeper', category: 'titles', icon: '🧭', desc: 'A title for those who keep watch over the Northstar.' },
    22: { id: 'theme-midnight-noel', name: 'Midnight Noel', category: 'themes', icon: '🌌', desc: 'A deep midnight-blue, star-dusted app theme.' },
    23: { id: 'msgfx-yuletide-spark', name: 'Yuletide Spark', category: 'msgfx', icon: '🎇', desc: 'A little spark of light that pops beside your messages.' },
    24: { id: 'collectible-midnight-present', name: 'Midnight Present Bundle', category: 'collectibles', icon: '🎀', desc: "A wrapped bundle of surprises, opened the night before Christmas." },
    25: { id: 'collectible-northstar-legacy', name: 'Northstar Legacy Collection', category: 'collectibles', icon: '🌟', desc: 'The grand finale reward — a whole collection to mark the season.', grand: true },

    // Not a calendar door — "100" is just an unused key so this slots into the
    // SAME REWARDS table/Cursors category without colliding with any of the
    // 25 day ids above. TOTAL_DAYS (festive/advent-calendar.js) is 25, so the
    // calendar grid/door-opening flow never iterates this far and can never
    // grant or display it. See festive/sugar-snow-cursors.js for how this one
    // is actually granted (a standalone unlock, not a calendar door).
    100: { id: 'cursor-sugar-snow', name: 'Sugar & Snow Collection', category: 'cursors', icon: '🎅', desc: 'A coordinated six-piece Christmas cursor set: candy cane, gingerbread, frostflake, present, northstar and holly.' }
  };

  function questProfile() { return g(() => getQuestProfile(), null); }
  function questSave(p) { g(() => saveQuestProfile(p)); }

  function rewardForDay(day) { return REWARDS[day] || null; }

  // Grants day's reward to the signed-in user's inventory (idempotent — safe
  // to call more than once for the same day). Returns the reward def, or
  // null if there's no signed-in user, no such day, or it's already owned.
  function grant(day) {
    const reward = rewardForDay(day);
    const profile = questProfile();
    if (!reward || !profile) return null;
    if (profile.inventory.includes(reward.id)) return null;
    profile.inventory.push(reward.id);
    questSave(profile);
    return reward;
  }

  function isOwned(id) {
    const profile = questProfile();
    return !!(profile && profile.inventory.includes(id));
  }

  // All 25 rewards the signed-in user currently owns, in day order.
  function ownedRewards() {
    const profile = questProfile();
    if (!profile) return [];
    const owned = new Set(profile.inventory);
    return Object.keys(REWARDS).map(Number).sort((a, b) => a - b)
      .map((day) => ({ day, ...REWARDS[day] }))
      .filter((r) => owned.has(r.id));
  }

  // Owned rewards grouped by category, in CATEGORY_ORDER.
  function ownedByCategory() {
    const owned = ownedRewards();
    const grouped = {};
    CATEGORY_ORDER.forEach((cat) => { grouped[cat] = []; });
    owned.forEach((r) => { (grouped[r.category] || (grouped[r.category] = [])).push(r); });
    return grouped;
  }

  window.NexoraRewards = {
    CATEGORIES, CATEGORY_ORDER, REWARDS,
    rewardForDay, grant, isOwned, ownedRewards, ownedByCategory
  };
})();
