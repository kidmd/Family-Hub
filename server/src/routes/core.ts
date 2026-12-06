import { Router } from 'express';
import { db, getAllSettings, setSetting } from '../db/database.js';
import { geocodeCity, getWeather } from '../services/weather.js';
import { getOnThisDaySnapshot, listNasPhotosAsync, resolveNasPhotoPath, runOnThisDayScan } from '../services/photos.js';
import { getCompanionQrInfo } from '../services/network.js';
import { getSportsStatuses } from '../services/sports.js';

export const coreRouter = Router();

// --- Settings ---
coreRouter.get('/settings', (_req, res) => {
  const all = getAllSettings();
  // Never leak raw OAuth token JSON to client
  const { google_tokens_json: _tokens, ...safe } = all;
  res.json(safe);
});

coreRouter.put('/settings', (req, res) => {
  const updates = req.body as Record<string, unknown>;
  if (!updates || typeof updates !== 'object') {
    return res.status(400).json({ error: 'Invalid settings payload' });
  }
  const blocked = new Set(['google_tokens_json']);
  for (const [k, v] of Object.entries(updates)) {
    if (blocked.has(k)) continue;
    setSetting(k, String(v ?? ''));
  }
  const all = getAllSettings();
  const { google_tokens_json: _tokens, ...safe } = all;
  res.json(safe);
});

// --- Family Members ---
coreRouter.get('/members', (_req, res) => {
  const rows = db.prepare('SELECT * FROM family_members ORDER BY sort_order ASC, id ASC').all();
  res.json(rows);
});

coreRouter.post('/members', (req, res) => {
  const { name, color = '#3B82F6', avatar = '✨', google_calendar_id = null } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name is required' });
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM family_members').get() as { m: number }).m;
  const info = db
    .prepare(
      'INSERT INTO family_members (name, color, avatar, google_calendar_id, sort_order) VALUES (?, ?, ?, ?, ?)'
    )
    .run(name.trim(), color, avatar, google_calendar_id, maxOrder + 1);
  const created = db.prepare('SELECT * FROM family_members WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(created);
});

coreRouter.put('/members/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, color, avatar, google_calendar_id } = req.body;
  db.prepare(
    `UPDATE family_members
     SET name = COALESCE(?, name),
         color = COALESCE(?, color),
         avatar = COALESCE(?, avatar),
         google_calendar_id = ?
     WHERE id = ?`
  ).run(name?.trim() ?? null, color ?? null, avatar ?? null, google_calendar_id ?? null, id);
  const updated = db.prepare('SELECT * FROM family_members WHERE id = ?').get(id);
  res.json(updated);
});

coreRouter.delete('/members/:id', (req, res) => {
  db.prepare('DELETE FROM family_members WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Weather ---
coreRouter.get('/weather', async (req, res) => {
  try {
    const force = req.query.force === '1';
    const data = await getWeather(force);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Weather unavailable' });
  }
});

coreRouter.get('/weather/geocode', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const results = await geocodeCity(q);
    res.json(results);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Geocode failed' });
  }
});

// --- Companion Phone QR Code ---
coreRouter.get('/companion-qr', async (req, res) => {
  try {
    const port = Number(req.query.port) || Number(process.env.PORT) || 3000;
    const info = await getCompanionQrInfo(port);
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'QR error' });
  }
});

// --- NAS Photos ---
coreRouter.get('/photos', async (req, res) => {
  const force = req.query.refresh === '1';
  if (force) {
    runOnThisDayScan(true).catch(() => {});
  }
  res.json(await listNasPhotosAsync(force));
});

coreRouter.get('/photos/on-this-day', (req, res) => {
  const force = req.query.refresh === '1';
  res.json(getOnThisDaySnapshot(force));
});

coreRouter.get('/photos/image/:id', (req, res) => {
  const filePath = resolveNasPhotoPath(req.params.id);
  if (!filePath) return res.status(404).send('Photo not found');
  res.sendFile(filePath);
});

// --- Favorite Sports Teams ---
coreRouter.get('/sports', async (req, res) => {
  try {
    const force = req.query.force === '1';
    res.json(await getSportsStatuses(force));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Sports unavailable' });
  }
});
