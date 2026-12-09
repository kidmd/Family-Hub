import { Router } from 'express';
import {
  controlTransport,
  getSonosStatus,
  groupRooms,
  playSonosFavorite,
  setRoomVolume,
  ungroupRoom,
} from '../services/sonos.js';

export const sonosRouter = Router();

sonosRouter.get('/sonos/status', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    res.json(await getSonosStatus(force));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sonos unavailable' });
  }
});

sonosRouter.post('/sonos/control', async (req, res) => {
  try {
    const ip = String(req.body?.ip || '').trim();
    const action = String(req.body?.action || '').trim() as 'play' | 'pause' | 'stop' | 'next' | 'previous';
    if (!ip || !['play', 'pause', 'stop', 'next', 'previous'].includes(action)) {
      return res.status(400).json({ error: 'Valid ip and action are required' });
    }
    await controlTransport(ip, action);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sonos control failed' });
  }
});

sonosRouter.post('/sonos/volume', async (req, res) => {
  try {
    const ip = String(req.body?.ip || '').trim();
    if (!ip) return res.status(400).json({ error: 'ip is required' });
    const volume = req.body?.volume !== undefined ? Number(req.body.volume) : undefined;
    const muted = req.body?.muted !== undefined ? Boolean(req.body.muted) : undefined;
    await setRoomVolume(ip, { volume, muted });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sonos volume failed' });
  }
});

sonosRouter.post('/sonos/group', async (req, res) => {
  try {
    const action = String(req.body?.action || '').trim();
    if (action === 'ungroup') {
      const ip = String(req.body?.ip || '').trim();
      if (!ip) return res.status(400).json({ error: 'ip is required' });
      await ungroupRoom(ip);
      return res.json({ ok: true });
    }
    const coordinatorIp = String(req.body?.coordinatorIp || '').trim();
    const memberIps = Array.isArray(req.body?.memberIps) ? req.body.memberIps.map(String) : [];
    if (!coordinatorIp) return res.status(400).json({ error: 'coordinatorIp is required' });
    await groupRooms(coordinatorIp, memberIps);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sonos grouping failed' });
  }
});

sonosRouter.post('/sonos/play-favorite', async (req, res) => {
  try {
    const coordinatorIp = String(req.body?.coordinatorIp || '').trim();
    const uri = String(req.body?.uri || '').trim();
    const metadata = String(req.body?.metadata || '');
    const roomIps = Array.isArray(req.body?.roomIps) ? req.body.roomIps.map(String) : undefined;
    if (!coordinatorIp || !uri) {
      return res.status(400).json({ error: 'coordinatorIp and uri are required' });
    }
    await playSonosFavorite({ coordinatorIp, uri, metadata, roomIps });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start Sonos favorite' });
  }
});
