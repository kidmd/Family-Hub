import { Router } from 'express';
import { db, getAllSettings, getSetting, setSetting } from '../db/database.js';
import { geocodeCity, getWeather } from '../services/weather.js';
import os from 'node:os';
import QRCode from 'qrcode';
import {
  getCachedEnhancedPhotoPath,
  getOnThisDaySnapshot,
  listNasPhotosAsync,
  peekCachedEnhancedPhotoPath,
  resolveNasPhotoPath,
  runOnThisDayScan,
  saveUploadedPhoto,
} from '../services/photos.js';
import { analyzeAndStorePhoto, getPhotoMetadataMap } from '../services/photoAnalyzer.js';
import { pollEmailFrameOnce, sendThanksEmail } from '../services/emailFrame.js';
import { getCompanionQrInfo } from '../services/network.js';
import { expireStaleLiveBubbleHockeyGames, getSportsStatuses, invalidateSportsCache } from '../services/sports.js';
import { broadcastHubEvent } from '../services/hubEvents.js';
import {
  deleteAdultVoiceprint,
  enrollAdultVoiceprint,
  listAdultVoiceprints,
  updateAdultVoiceprintMember,
  verifyVoiceprintFromWavBase64,
} from '../services/voiceprint.js';

export const coreRouter = Router();

// --- Settings ---
coreRouter.get('/settings', (_req, res) => {
  const all = getAllSettings();
  // Never leak raw OAuth token, service account JSON, or Parent PIN to client
  const {
    google_tokens_json: _tokens,
    google_tts_service_account_json: _sa,
    grandkid_pin: rawPin,
    ...safe
  } = all;
  res.json({ ...safe, grandkid_pin_set: rawPin ? 'true' : 'false' });
});

coreRouter.put('/settings', (req, res) => {
  const updates = req.body as Record<string, unknown>;
  if (!updates || typeof updates !== 'object') {
    return res.status(400).json({ error: 'Invalid settings payload' });
  }
  const blocked = new Set(['google_tokens_json', 'google_tts_service_account_json', 'grandkid_pin_set']);
  for (const [k, v] of Object.entries(updates)) {
    if (blocked.has(k)) continue;
    if (k === 'grandkid_pin') {
      const cleaned = String(v ?? '').trim();
      if (!/^\d{4}$/.test(cleaned)) {
        return res.status(400).json({ error: 'Parent PIN must be exactly 4 digits' });
      }
      setSetting(k, cleaned);
      continue;
    }
    setSetting(k, String(v ?? ''));
  }
  const all = getAllSettings();
  const {
    google_tokens_json: _tokens,
    google_tts_service_account_json: _sa,
    grandkid_pin: rawPin,
    ...safe
  } = all;
  res.json({ ...safe, grandkid_pin_set: rawPin ? 'true' : 'false' });
});

coreRouter.post('/grandkid/verify-pin', (req, res) => {
  const entered = String(req.body?.pin || '').trim();
  const expected = getSetting('grandkid_pin', '1234').trim() || '1234';
  res.json({ ok: entered.length > 0 && entered === expected });
});

// --- Adult Voiceprints (Local Speaker Verification for Grandkid Mode) ---
coreRouter.get('/voiceprints', (_req, res) => {
  res.json(listAdultVoiceprints());
});

coreRouter.post('/voiceprints', (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const samples = Array.isArray(req.body?.samples) ? (req.body.samples as string[]) : [];
    const memberId =
      req.body?.member_id !== undefined && req.body?.member_id !== null && req.body?.member_id !== ''
        ? Number(req.body.member_id)
        : undefined;
    const created = enrollAdultVoiceprint(name, samples, memberId);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Voiceprint enrollment failed' });
  }
});

coreRouter.put('/voiceprints/:id', (req, res) => {
  const id = Number(req.params.id);
  const memberId =
    req.body?.member_id !== undefined && req.body?.member_id !== null && req.body?.member_id !== ''
      ? Number(req.body.member_id)
      : null;
  const updated = updateAdultVoiceprintMember(id, memberId);
  res.json(updated);
});

coreRouter.delete('/voiceprints/:id', (req, res) => {
  deleteAdultVoiceprint(Number(req.params.id));
  res.json({ ok: true });
});

coreRouter.post('/voiceprints/verify', (req, res) => {
  try {
    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    if (!audioBase64) return res.status(400).json({ error: 'audioBase64 is required' });
    const match = verifyVoiceprintFromWavBase64(audioBase64);
    res.json(match);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Voice verification failed' });
  }
});

// --- Family Members ---
coreRouter.get('/members', (_req, res) => {
  const rows = db.prepare('SELECT * FROM family_members ORDER BY sort_order ASC, id ASC').all();
  res.json(rows);
});

coreRouter.post('/members', (req, res) => {
  const { name, color = '#3B82F6', avatar = '✨', google_calendar_id = null, aliases = '' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name is required' });
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM family_members').get() as { m: number }).m;
  const info = db
    .prepare(
      'INSERT INTO family_members (name, color, avatar, google_calendar_id, sort_order, aliases) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name.trim(), color, avatar, google_calendar_id, maxOrder + 1, String(aliases || '').trim());
  const created = db.prepare('SELECT * FROM family_members WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(created);
});

coreRouter.put('/members/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, color, avatar, google_calendar_id, aliases } = req.body;
  db.prepare(
    `UPDATE family_members
     SET name = COALESCE(?, name),
         color = COALESCE(?, color),
         avatar = COALESCE(?, avatar),
         google_calendar_id = CASE WHEN ? THEN ? ELSE google_calendar_id END,
         aliases = COALESCE(?, aliases)
     WHERE id = ?`
  ).run(
    name?.trim() ?? null,
    color ?? null,
    avatar ?? null,
    google_calendar_id !== undefined ? 1 : 0,
    google_calendar_id ?? null,
    aliases !== undefined ? String(aliases).trim() : null,
    id
  );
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

coreRouter.get('/photos/metadata', (_req, res) => {
  res.json({ metadata: getPhotoMetadataMap() });
});

coreRouter.get('/photos/qr', async (req, res) => {
  try {
    const nets = os.networkInterfaces();
    const lanIps: string[] = [];
    for (const list of Object.values(nets)) {
      for (const net of list || []) {
        if (net.family === 'IPv4' && !net.internal) {
          lanIps.push(net.address);
        }
      }
    }
    const preferredIp =
      lanIps.find((ip) => ip.startsWith('192.168.')) ||
      lanIps.find((ip) => ip.startsWith('10.')) ||
      lanIps.find((ip) => !ip.startsWith('100.')) ||
      lanIps[0];

    const hostHeader = req.headers.host;
    const baseUrl = preferredIp
      ? `http://${preferredIp}:3000`
      : hostHeader && !hostHeader.includes('localhost') && !hostHeader.includes('127.0.0.1')
        ? `${req.protocol}://${hostHeader}`
        : 'http://localhost:3000';

    const uploadUrl = `${baseUrl}/?upload=1`;
    const qrDataUrl = await QRCode.toDataURL(uploadUrl, { width: 260, margin: 2 });
    const email = getSetting('email_frame_user', '').trim() || undefined;
    res.json({ url: uploadUrl, qrDataUrl, email });
  } catch {
    res.status(500).json({ error: 'Failed to generate QR code' });
  }
});

coreRouter.post('/photos/:id/thanks', async (req, res) => {
  const result = await sendThanksEmail(req.params.id);
  if (!result.ok) {
    return res.status(400).json({ error: result.error || 'Could not send thanks' });
  }
  res.json({ ok: true });
});

coreRouter.post('/photos/email-poll', async (_req, res) => {
  const imported = await pollEmailFrameOnce(() => broadcastHubEvent({ type: 'photos_update' }));
  res.json({ ok: true, imported });
});

coreRouter.get('/photos/on-this-day', (req, res) => {
  const force = req.query.refresh === '1';
  res.json(getOnThisDaySnapshot(force));
});

coreRouter.get('/photos/image/:id', (req, res) => {
  const id = req.params.id;
  const cachedPath = peekCachedEnhancedPhotoPath(id);
  if (cachedPath) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(cachedPath);
  }
  const sourcePath = resolveNasPhotoPath(id);
  if (!sourcePath) return res.status(404).send('Photo not found');
  // Serve the original immediately instead of blocking on sharp; warm the enhanced cache in background
  getCachedEnhancedPhotoPath(id).catch(() => {});
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(sourcePath);
});

coreRouter.post('/photos/upload', async (req, res) => {
  try {
    const files = Array.isArray(req.body?.files) ? req.body.files : [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Select at least one photo to upload.' });
    }
    const saved: { id: string; name: string; savedTo: 'shared' }[] = [];
    for (const f of files.slice(0, 12)) {
      if (!f?.base64) continue;
      const result = await saveUploadedPhoto({
        name: typeof f.name === 'string' ? f.name : undefined,
        base64: String(f.base64),
      });
      saved.push(result);
      const uploadedPath = resolveNasPhotoPath(result.id);
      if (uploadedPath) {
        analyzeAndStorePhoto(result.id, result.name, uploadedPath, 'Uploaded').catch(() => {});
      }
    }
    if (saved.length > 0) {
      broadcastHubEvent({ type: 'photos_update' });
    }
    res.status(201).json({ ok: true, count: saved.length, saved });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Photo upload failed' });
  }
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

// --- Reinsvold Hockey League (Bubble Hockey Live & Last 5 Games) ---
function getBubbleHockeyPayload() {
  expireStaleLiveBubbleHockeyGames();
  const liveGame =
    db
      .prepare("SELECT * FROM bubble_hockey_games WHERE status = 'live' ORDER BY updated_at DESC, id DESC LIMIT 1")
      .get() || null;
  const recentGames = db
    .prepare("SELECT * FROM bubble_hockey_games WHERE status = 'final' ORDER BY updated_at DESC, id DESC LIMIT 5")
    .all();
  return {
    leagueName: 'Reinsvold Hockey League',
    liveGame,
    recentGames,
  };
}

coreRouter.get('/sports/bubble-hockey', (_req, res) => {
  res.json(getBubbleHockeyPayload());
});

coreRouter.post('/sports/bubble-hockey', (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const homeTeam = String(body.homeTeam ?? body.home_team ?? '').trim();
  const awayTeam = String(body.awayTeam ?? body.away_team ?? '').trim();
  if (!homeTeam || !awayTeam) {
    return res.status(400).json({ error: 'homeTeam and awayTeam are required' });
  }
  const homeScore = Math.max(0, Math.floor(Number(body.homeScore ?? body.home_score ?? 0) || 0));
  const awayScore = Math.max(0, Math.floor(Number(body.awayScore ?? body.away_score ?? 0) || 0));
  const status = String(body.status || 'final').toLowerCase() === 'live' ? 'live' : 'final';
  const period = String(body.period || '').trim();
  const clock = String(body.clock || '').trim();
  const seriesSummary = String(body.series ?? body.seriesSummary ?? body.series_summary ?? '').trim();
  const note = String(body.note || '').trim();
  const rawKey = String(body.gameId ?? body.game_id ?? body.gameKey ?? '').trim();
  const gameKey = rawKey || (status === 'live' ? 'current_live' : `game-${Date.now()}`);

  if (status === 'final') {
    // Clear any leftover live placeholder row once a game finishes
    db.prepare("DELETE FROM bubble_hockey_games WHERE status = 'live' AND game_key != ?").run(gameKey);
  }

  db.prepare(
    `INSERT INTO bubble_hockey_games
      (game_key, home_team, away_team, home_score, away_score, status, period, clock, series_summary, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(game_key) DO UPDATE SET
      home_team = excluded.home_team,
      away_team = excluded.away_team,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      status = excluded.status,
      period = excluded.period,
      clock = excluded.clock,
      series_summary = excluded.series_summary,
      note = excluded.note,
      updated_at = datetime('now')`
  ).run(gameKey, homeTeam, awayTeam, homeScore, awayScore, status, period, clock, seriesSummary, note);

  // Keep database tidy (keep latest 50 final games; API returns top 5)
  db.prepare(
    `DELETE FROM bubble_hockey_games
     WHERE status = 'final'
       AND id NOT IN (SELECT id FROM bubble_hockey_games WHERE status = 'final' ORDER BY updated_at DESC, id DESC LIMIT 50)`
  ).run();

  invalidateSportsCache();
  broadcastHubEvent({ type: 'sports_update' });
  res.json({ ok: true, ...getBubbleHockeyPayload() });
});

coreRouter.delete('/sports/bubble-hockey', (_req, res) => {
  db.prepare('DELETE FROM bubble_hockey_games').run();
  invalidateSportsCache();
  broadcastHubEvent({ type: 'sports_update' });
  res.json({ ok: true, ...getBubbleHockeyPayload() });
});
