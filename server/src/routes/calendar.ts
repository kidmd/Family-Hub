import { Router } from 'express';
import { db, getSetting } from '../db/database.js';
import {
  disconnectGoogle,
  getGoogleAuthUrl,
  getGoogleStatus,
  handleGoogleCallback,
  pushCreateEventToGoogle,
  pushDeleteEventToGoogle,
  pushUpdateEventToGoogle,
  syncGoogleCalendars,
  syncGoogleEvents,
} from '../services/googleCalendar.js';
import { recordGeminiUsage } from '../services/usageTracker.js';

export const calendarRouter = Router();

// --- Calendar Events ---
calendarRouter.get('/events', (req, res) => {
  const { start, end } = req.query;
  const baseQuery = `
    SELECT e.*, c.summary AS calendar_summary
    FROM calendar_events e
    LEFT JOIN google_calendars c ON c.id = e.google_calendar_id
    WHERE (e.google_calendar_id IS NULL OR COALESCE(c.selected, 1) = 1)
      AND NOT (
        lower(COALESCE(c.summary, '')) LIKE '%amion.com%'
        AND (
          lower(e.title) LIKE '%backup%'
          OR lower(e.title) LIKE '%back-up%'
          OR lower(e.title) LIKE '%backu-up%'
          OR lower(e.title) LIKE '%simulation%'
        )
      )
  `;
  let rows;
  if (start && end) {
    rows = db
      .prepare(
        `${baseQuery}
         AND e.end_time >= ? AND e.start_time <= ?
         ORDER BY e.all_day DESC, e.start_time ASC`
      )
      .all(String(start), String(end));
  } else {
    rows = db.prepare(`${baseQuery} ORDER BY e.all_day DESC, e.start_time ASC`).all();
  }

  // Deduplicate identical Amion events synced from multiple subscribed Amion feeds
  // (and ensure 24-hour shifts only appear once on their start day)
  const seenAmion = new Set<string>();
  const deduped = (rows as { title: string; start_time: string; calendar_summary?: string | null }[]).filter((ev) => {
    const isAmion = (ev.calendar_summary || '').toLowerCase().includes('amion.com');
    if (!isAmion) return true;
    const key = `${ev.title.trim().toLowerCase()}::${ev.start_time.slice(0, 16)}`;
    if (seenAmion.has(key)) return false;
    seenAmion.add(key);
    return true;
  });

  res.json(deduped);
});

calendarRouter.post('/events', async (req, res) => {
  try {
    const {
      title,
      description = '',
      location = '',
      start_time,
      end_time,
      all_day = false,
      member_id = null,
      google_calendar_id = null,
      is_rundisney = false,
      color = null,
    } = req.body;

    if (!title?.trim() || !start_time || !end_time) {
      return res.status(400).json({ error: 'Title, start_time, and end_time are required' });
    }

    let googleEventId: string | null = null;
    let targetCalId = google_calendar_id || null;

    if (!targetCalId && member_id) {
      const member = db
        .prepare('SELECT google_calendar_id FROM family_members WHERE id = ?')
        .get(Number(member_id)) as { google_calendar_id: string | null } | undefined;
      if (member?.google_calendar_id) targetCalId = member.google_calendar_id;
    }

    if (targetCalId && getGoogleStatus().connected) {
      try {
        googleEventId = await pushCreateEventToGoogle({
          calendarId: targetCalId,
          title: title.trim(),
          description,
          location,
          start_time,
          end_time,
          all_day: Boolean(all_day),
        });
      } catch (err) {
        console.error('Google Calendar push create failed (saving locally):', err);
      }
    }

    const info = db
      .prepare(
        `INSERT INTO calendar_events
         (google_event_id, google_calendar_id, title, description, location, start_time, end_time, all_day, member_id, is_rundisney, color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        googleEventId,
        targetCalId,
        title.trim(),
        description,
        location,
        start_time,
        end_time,
        all_day ? 1 : 0,
        member_id ? Number(member_id) : null,
        is_rundisney ? 1 : 0,
        color
      );

    const created = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create event' });
  }
});

calendarRouter.put('/events/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as
      | {
          id: number;
          google_event_id: string | null;
          google_calendar_id: string | null;
          title: string;
          description: string;
          location: string;
          start_time: string;
          end_time: string;
          all_day: number;
          member_id: number | null;
          is_rundisney: number;
          rundisney_completed: number;
          color: string | null;
        }
      | undefined;

    if (!existing) return res.status(404).json({ error: 'Event not found' });

    const next = {
      title: req.body.title !== undefined ? String(req.body.title).trim() : existing.title,
      description: req.body.description !== undefined ? String(req.body.description) : existing.description,
      location: req.body.location !== undefined ? String(req.body.location) : existing.location,
      start_time: req.body.start_time ?? existing.start_time,
      end_time: req.body.end_time ?? existing.end_time,
      all_day: req.body.all_day !== undefined ? (req.body.all_day ? 1 : 0) : existing.all_day,
      member_id: req.body.member_id !== undefined ? (req.body.member_id ? Number(req.body.member_id) : null) : existing.member_id,
      is_rundisney: req.body.is_rundisney !== undefined ? (req.body.is_rundisney ? 1 : 0) : existing.is_rundisney,
      rundisney_completed:
        req.body.rundisney_completed !== undefined
          ? req.body.rundisney_completed
            ? 1
            : 0
          : existing.rundisney_completed,
      color: req.body.color !== undefined ? req.body.color : existing.color,
    };

    if (existing.google_event_id && existing.google_calendar_id && getGoogleStatus().connected) {
      try {
        await pushUpdateEventToGoogle({
          googleEventId: existing.google_event_id,
          calendarId: existing.google_calendar_id,
          title: next.title,
          description: next.description,
          location: next.location,
          start_time: next.start_time,
          end_time: next.end_time,
          all_day: Boolean(next.all_day),
        });
      } catch (err) {
        console.error('Google Calendar push update failed:', err);
      }
    }

    db.prepare(
      `UPDATE calendar_events
       SET title = ?, description = ?, location = ?, start_time = ?, end_time = ?,
           all_day = ?, member_id = ?, is_rundisney = ?, rundisney_completed = ?, color = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      next.title,
      next.description,
      next.location,
      next.start_time,
      next.end_time,
      next.all_day,
      next.member_id,
      next.is_rundisney,
      next.rundisney_completed,
      next.color,
      id
    );

    const updated = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update event' });
  }
});

calendarRouter.delete('/events/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as
    | { google_event_id: string | null; google_calendar_id: string | null }
    | undefined;

  if (existing?.google_event_id && existing?.google_calendar_id && getGoogleStatus().connected) {
    try {
      await pushDeleteEventToGoogle(existing.google_event_id, existing.google_calendar_id);
    } catch (err) {
      console.error('Google Calendar push delete failed:', err);
    }
  }

  db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
  res.json({ ok: true });
});

calendarRouter.post('/calendar/magic-import', async (req, res) => {
  try {
    const apiKey = getSetting('gemini_api_key', '').trim();
    if (!apiKey) {
      return res.status(400).json({ error: 'Add your Gemini API key in Settings to use Magic Import.' });
    }

    const text = String(req.body?.text || '').trim();
    const fileBase64 = String(req.body?.fileBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'image/jpeg').trim();
    if (!text && !fileBase64) {
      return res.status(400).json({ error: 'Provide an image, PDF, or schedule text to extract events.' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const parts: Record<string, unknown>[] = [];
    if (fileBase64) {
      parts.push({ inline_data: { mime_type: mimeType, data: fileBase64 } });
    }
    parts.push({
      text: `Extract all calendar events from the provided ${fileBase64 ? 'document/image' : 'text'}${text ? `:\n\n${text}` : ''}.
Today's date is ${today}. If a year is omitted, infer the next upcoming occurrence relative to ${today}.
Return ONLY a JSON array of objects with these fields:
- title (string, concise event name)
- date (string, YYYY-MM-DD)
- all_day (boolean, true if no specific start time is given)
- start_time (string, 24-hour HH:MM, or "09:00" if all_day is true)
- end_time (string, 24-hour HH:MM, default 1 hour after start_time if not specified)
- location (string, empty string if none)
- description (string, brief extra details or empty string)`,
    });

    const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';
    const candidates = Array.from(new Set([model, 'gemini-flash-lite-latest', 'gemini-flash-latest']));
    let extractedText = '';
    let lastErr = 'Magic Import failed';

    for (const m of candidates) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      try {
        const gRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (gRes.ok) {
          const json = (await gRes.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          recordGeminiUsage({
            inputTokens: json.usageMetadata?.promptTokenCount,
            outputTokens: json.usageMetadata?.candidatesTokenCount,
          });
          extractedText = (json.candidates?.[0]?.content?.parts || [])
            .map((p) => p.text || '')
            .join('')
            .trim();
          break;
        }
        lastErr = `Gemini API error (${gRes.status})`;
      } catch (e) {
        lastErr = e instanceof Error ? e.message : 'Request failed';
      }
    }

    if (!extractedText) {
      return res.status(502).json({ error: lastErr });
    }

    const cleaned = extractedText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as unknown;
    const list = Array.isArray(parsed) ? parsed : [];
    const events = list
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((ev) => ({
        title: String(ev.title || '').trim(),
        date: String(ev.date || today).slice(0, 10),
        all_day: Boolean(ev.all_day),
        start_time: String(ev.start_time || '09:00').slice(0, 5),
        end_time: String(ev.end_time || '10:00').slice(0, 5),
        location: String(ev.location || '').trim(),
        description: String(ev.description || '').trim(),
      }))
      .filter((ev) => ev.title && /^\d{4}-\d{2}-\d{2}$/.test(ev.date));

    res.json({ events });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Magic Import failed' });
  }
});

// --- Google Calendar OAuth & Sync ---
calendarRouter.get('/google/status', (_req, res) => {
  const status = getGoogleStatus();
  const calendars = db.prepare('SELECT * FROM google_calendars ORDER BY summary ASC').all();
  res.json({ ...status, calendars });
});

calendarRouter.get('/google/auth-url', (req, res) => {
  try {
    const origin = `${req.protocol}://${req.get('host')}`;
    const url = getGoogleAuthUrl(origin);
    res.json({ url });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Cannot generate Google auth URL' });
  }
});

calendarRouter.get('/google/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    if (!code) return res.status(400).send('Missing authorization code');
    const origin = `${req.protocol}://${req.get('host')}`;
    await handleGoogleCallback(code, origin);
    res.send(`
      <html>
        <body style="font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
          <div style="text-align:center;padding:2rem;border-radius:16px;background:#1e293b;border:1px solid #d4af37;">
            <h2>✨ Google Calendar Connected!</h2>
            <p>Your calendars and events are syncing now. You can close this tab or return to your Family Hub.</p>
            <script>setTimeout(() => { window.location.href = '/'; }, 1800);</script>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    res.status(500).send(`Google Calendar connection failed: ${err instanceof Error ? err.message : String(err)}`);
  }
});

calendarRouter.post('/google/disconnect', (_req, res) => {
  disconnectGoogle();
  res.json({ ok: true });
});

calendarRouter.post('/google/sync', async (_req, res) => {
  try {
    await syncGoogleCalendars();
    const result = await syncGoogleEvents();
    const calendars = db.prepare('SELECT * FROM google_calendars ORDER BY summary ASC').all();
    res.json({ ...result, calendars });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sync failed' });
  }
});

calendarRouter.put('/google/calendars/:calId', (req, res) => {
  const calId = decodeURIComponent(req.params.calId);
  const { selected, member_id, is_rundisney } = req.body;
  db.prepare(
    `UPDATE google_calendars
     SET selected = COALESCE(?, selected),
         member_id = ?,
         is_rundisney = COALESCE(?, is_rundisney)
     WHERE id = ?`
  ).run(
    selected !== undefined ? (selected ? 1 : 0) : null,
    member_id !== undefined ? (member_id ? Number(member_id) : null) : null,
    is_rundisney !== undefined ? (is_rundisney ? 1 : 0) : null,
    calId
  );

  // Immediately update already-synced events for this calendar so UI reflects mapping right away
  db.prepare(
    `UPDATE calendar_events
     SET member_id = ?, is_rundisney = COALESCE(?, is_rundisney)
     WHERE google_calendar_id = ?`
  ).run(
    member_id !== undefined ? (member_id ? Number(member_id) : null) : null,
    is_rundisney !== undefined ? (is_rundisney ? 1 : 0) : null,
    calId
  );

  const updated = db.prepare('SELECT * FROM google_calendars WHERE id = ?').get(calId);
  res.json(updated);
});
