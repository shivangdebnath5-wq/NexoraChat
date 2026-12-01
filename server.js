// Nexora backend
// ---------------------------------------------------------------------------
// This server proxies third-party APIs that need a secret credential kept
// server-side (GIPHY), and handles media uploads to Supabase Storage. The
// frontend (index.html / script.js / profile.js) never holds any of these
// secrets itself — it only calls the routes below, which do the real API
// calls and hand back small, pre-shaped JSON objects. No secret or key value
// is ever sent to the browser in any response from this server.
// ---------------------------------------------------------------------------

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const { ALLOWED_ORIGIN, PORT } = process.env;

const app = express();

// Render (and most hosts like it) sit in front of this app as a reverse
// proxy, adding an X-Forwarded-For header with the real client IP. Express
// ignores that header by default, which makes express-rate-limit unable to
// tell users apart by IP (and it refuses to run at all until this is set).
// `1` means "trust exactly one hop" — Render's own edge proxy — not an
// arbitrary client-supplied header.
app.set('trust proxy', 1);

// Lock CORS down to your actual frontend origin(s). Never '*' here — this
// server holds secrets, so only your own deployed Nexora frontend should be
// allowed to call it.
const allowedOrigins = (ALLOWED_ORIGIN || '').split(',').map(o => o.trim()).filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Not allowed by CORS'));
  }
}));

// These endpoints are unauthenticated from the frontend's side — anyone who
// can load Nexora can trigger a request — so rate-limit them rather than let
// them become an open relay on your credentials.
app.use('/api/', rateLimit({ windowMs: 60 * 1000, max: 30 }));

app.get('/health', (req, res) => res.json({ ok: true }));
app.get('/healthz', (req, res) => res.json({ ok: true }));

// --- GIPHY integration ------------------------------------------------------
// The GIPHY API key lives only in this process's environment (already set on
// Render), never in the frontend. Reuses the /api/ rate limiter and CORS
// setup already configured above — nothing about those needed to change for
// this to be covered by them.
const { GIPHY_API_KEY } = process.env;
if (!GIPHY_API_KEY) {
  console.warn('⚠️  GIPHY_API_KEY is not set in the environment — GIPHY endpoints will fail until it is. (Expected env var name: GIPHY_API_KEY — rename in Render if you used a different one.)');
}

const giphyCache = new Map(); // cacheKey -> { data, expiresAt } — in-memory only, short-lived, wiped on every restart.
const GIPHY_CACHE_TTL_MS = 5 * 60 * 1000;

function mapGiphyResults(json) {
  return (json.data || []).map(g => ({
    id: g.id,
    title: g.title || '',
    preview: g.images?.fixed_width?.url || g.images?.downsized?.url || g.images?.original?.url,
    url: g.images?.original?.url || g.images?.downsized?.url
  })).filter(g => g.preview && g.url);
}

async function giphyRequest(cacheKey, giphyUrl) {
  const cached = giphyCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.data;
  if (!GIPHY_API_KEY) throw new Error('GIPHY_API_KEY not configured');
  const res = await fetch(giphyUrl);
  if (!res.ok) {
    // Surface GIPHY's actual status + response body in the log instead of a
    // bare "GIPHY API error", so the real cause (bad/revoked key, rate
    // limit, etc.) is visible in Render's logs rather than having to guess.
    const rawBody = await res.text();
    let detail = rawBody;
    try {
      const parsed = JSON.parse(rawBody);
      detail = parsed.meta ? `GIPHY code ${parsed.meta.status}: ${parsed.meta.msg || parsed.meta.error_message || rawBody}` : rawBody;
    } catch { /* not JSON — rawBody stands as-is */ }
    console.error(`GIPHY request failed (HTTP ${res.status}) — ${detail}`);
    throw Object.assign(new Error('GIPHY API error'), { status: res.status });
  }
  const json = await res.json();
  const data = { ok: true, gifs: mapGiphyResults(json) };
  giphyCache.set(cacheKey, { data, expiresAt: Date.now() + GIPHY_CACHE_TTL_MS });
  return data;
}

app.get('/api/giphy/search', async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.status(400).json({ ok: false, error: 'Missing q' });
  try {
    const data = await giphyRequest(
      `search:${q.toLowerCase()}`,
      `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(GIPHY_API_KEY)}&q=${encodeURIComponent(q)}&limit=24&rating=pg-13`
    );
    res.json(data);
  } catch (err) {
    console.error('GIPHY search error:', err.message);
    res.status(err.status || 500).json({ ok: false, error: 'Failed to search GIPHY' });
  }
});

app.get('/api/giphy/trending', async (req, res) => {
  try {
    const data = await giphyRequest(
      'trending',
      `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(GIPHY_API_KEY)}&limit=24&rating=pg-13`
    );
    res.json(data);
  } catch (err) {
    console.error('GIPHY trending error:', err.message);
    res.status(err.status || 500).json({ ok: false, error: 'Failed to load trending GIFs' });
  }
});

// --- Media uploads (Supabase Storage) ---------------------------------------
// Replaces the earlier Firebase Storage plan (that required upgrading to
// Firebase's paid Blaze plan just to create a bucket). Nexora's frontend
// (profile.js's uploadMedia/uploadAvatar/uploadAttachment, and script.js's
// hub image uploads, which all route through profile.js) now POST the file
// here instead of talking to a storage SDK directly from the browser — same
// "secrets/keys never touch the frontend" posture as the GIPHY proxying
// above, since the Supabase service_role key must never be shipped to the
// browser.
const {
  SUPABASE_URL: RAW_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: RAW_SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_BUCKET: RAW_SUPABASE_BUCKET
} = process.env;
const SUPABASE_URL = RAW_SUPABASE_URL?.trim();
const SUPABASE_SERVICE_ROLE_KEY = RAW_SUPABASE_SERVICE_ROLE_KEY?.trim();
const SUPABASE_BUCKET = (RAW_SUPABASE_BUCKET?.trim()) || 'nexora-media';

let supabase = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
} else {
  console.warn('⚠️  SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set — /api/upload will return 503 until they are.');
}

// Buffered in memory (files here are small — capped below) then handed
// straight to Supabase; never written to this server's disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });

// Mirrors the folder names the frontend already uses in its storage `path`
// values (avatars/{uid}, banners/{uid}, hubs/{hubId}/{field},
// attachments/{uid}/{id}) — this just validates the shape, it doesn't trust
// any uid/hubId beyond basic character/length sanitization, same trust
// model the rest of this app already has (no server-side auth token
// verification exists anywhere else in Nexora today either).
const ALLOWED_FOLDERS = new Set(['avatars', 'banners', 'hubs', 'attachments']);
const ALLOWED_MIME = /^image\/(png|jpe?g|jpg|webp|gif)$/i;

function sanitizePath(rawPath, folder) {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath.replace(/\\/g, '/').replace(/\.\.+/g, '').replace(/[^\w\-./]+/g, '_').replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 180 || !cleaned.startsWith(`${folder}/`)) return null;
  return cleaned;
}

app.use('/api/upload', rateLimit({ windowMs: 60 * 1000, max: 30 }));

app.post('/api/upload', upload.single('file'), async (req, res) => {
  if (!supabase) return res.status(503).json({ ok: false, error: 'Storage is not configured on the server yet.' });
  if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded.' });
  if (!ALLOWED_MIME.test(req.file.mimetype)) return res.status(400).json({ ok: false, error: 'Unsupported file type — only images are accepted.' });

  const folder = req.body.folder;
  if (!ALLOWED_FOLDERS.has(folder)) return res.status(400).json({ ok: false, error: 'Invalid folder.' });

  let objectPath = sanitizePath(req.body.path, folder);
  if (!objectPath) {
    // No usable deterministic path given (or it failed sanitization) — fall
    // back to a random, collision-free name under the requested folder.
    const safeName = String(req.body.name || req.file.originalname || 'file').replace(/[^\w.\-]+/g, '_').slice(-80);
    objectPath = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
  }

  try {
    const { error } = await supabase.storage.from(SUPABASE_BUCKET).upload(objectPath, req.file.buffer, {
      contentType: req.file.mimetype,
      upsert: true // deterministic paths (avatar/banner/hub fields) should replace the old file, not accumulate
    });
    if (error) throw error;
    const { data } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(objectPath);
    res.json({ ok: true, url: data.publicUrl, path: objectPath });
  } catch (err) {
    console.error('[upload] Supabase upload failed:', err.message || err);
    res.status(500).json({ ok: false, error: 'Upload failed. Please try again.' });
  }
});

// Best-effort cleanup (e.g. clearing a banner/avatar) — mirrors the old
// deleteObject() calls this replaced. Never treated as fatal by any caller.
app.delete('/api/upload', async (req, res) => {
  if (!supabase) return res.status(503).json({ ok: false, error: 'Storage is not configured on the server yet.' });
  const folder = String(req.query.path || '').split('/')[0];
  const objectPath = sanitizePath(req.query.path, folder);
  if (!objectPath || !ALLOWED_FOLDERS.has(folder)) return res.status(400).json({ ok: false, error: 'Invalid path.' });
  try {
    await supabase.storage.from(SUPABASE_BUCKET).remove([objectPath]);
    res.json({ ok: true });
  } catch (err) {
    res.status(200).json({ ok: true }); // deletion is cleanup, not a feature — never block the caller on it
  }
});

const port = PORT || 3001;
app.listen(port, '0.0.0.0', () => console.log(`Nexora backend listening on :${port}`));
