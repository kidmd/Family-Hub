import { google } from 'googleapis';
import { db, getSetting, setSetting } from '../db/database.js';

const SCOPES = ['https://www.googleapis.com/auth/calendar'];

export function getRedirectUri(reqOrigin?: string) {
  const base = reqOrigin || `http://localhost:${process.env.PORT || 3000}`;
  return `${base}/api/google/callback`;
}

export function createOAuthClient(reqOrigin?: string) {
  const clientId = getSetting('google_client_id', '').trim();
  const clientSecret = getSetting('google_client_secret', '').trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  const client = new google.auth.OAuth2(clientId, clientSecret, getRedirectUri(reqOrigin));
  const tokensRaw = getSetting('google_tokens_json', '');
  if (tokensRaw) {
    try {
      client.setCredentials(JSON.parse(tokensRaw));
    } catch {
      // ignore invalid stored tokens
    }
  }
  client.on('tokens', (newTokens) => {
    const existingRaw = getSetting('google_tokens_json', '{}');
    let merged: Record<string, unknown> = {};
    try {
      merged = JSON.parse(existingRaw);
    } catch {
      merged = {};
    }
    setSetting('google_tokens_json', JSON.stringify({ ...merged, ...newTokens }));
  });
  return client;
}

export function getGoogleStatus() {
  const clientId = getSetting('google_client_id', '').trim();
  const clientSecret = getSetting('google_client_secret', '').trim();
  const tokensRaw = getSetting('google_tokens_json', '').trim();
  const lastSync = getSetting('google_last_sync', '');
  return {
    configured: Boolean(clientId && clientSecret),
    connected: Boolean(clientId && clientSecret && tokensRaw),
    lastSync,
  };
}

export function getGoogleAuthUrl(reqOrigin?: string): string {
  const client = createOAuthClient(reqOrigin);
  if (!client) throw new Error('Google Client ID and Client Secret must be saved first.');
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
  });
}

export async function handleGoogleCallback(code: string, reqOrigin?: string) {
  const client = createOAuthClient(reqOrigin);
  if (!client) throw new Error('Google OAuth client not configured.');
  const { tokens } = await client.getToken(code);
  setSetting('google_tokens_json', JSON.stringify(tokens));
  await syncGoogleCalendars();
  await syncGoogleEvents();
}

export function disconnectGoogle() {
  setSetting('google_tokens_json', '');
  setSetting('google_last_sync', '');
}

export async function syncGoogleCalendars() {
  const client = createOAuthClient();
  if (!client || !getGoogleStatus().connected) {
    throw new Error('Google Calendar is not connected.');
  }
  const calendar = google.calendar({ version: 'v3', auth: client });
  const res = await calendar.calendarList.list();
  const items = res.data.items || [];

  for (const item of items) {
    if (!item.id) continue;
    const summary = item.summaryOverride || item.summary || item.id;
    const isRunDisneyGuess = /rundisney|run\s*disney|marathon|half\s*marathon|training/i.test(summary) ? 1 : 0;
    db.prepare(
      `INSERT INTO google_calendars (id, summary, background_color, selected, is_rundisney)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         summary = excluded.summary,
         background_color = excluded.background_color`
    ).run(item.id, summary, item.backgroundColor || '#3B82F6', isRunDisneyGuess);
  }

  return db.prepare('SELECT * FROM google_calendars ORDER BY summary ASC').all();
}

export async function syncGoogleEvents() {
  const client = createOAuthClient();
  if (!client || !getGoogleStatus().connected) {
    return { synced: 0, connected: false };
  }

  const calendar = google.calendar({ version: 'v3', auth: client });
  const selectedCalendars = db
    .prepare('SELECT * FROM google_calendars WHERE selected = 1')
    .all() as {
    id: string;
    summary: string;
    background_color: string | null;
    member_id: number | null;
    is_rundisney: number;
  }[];

  if (selectedCalendars.length === 0) {
    await syncGoogleCalendars();
  }

  const activeCalendars = db
    .prepare('SELECT * FROM google_calendars WHERE selected = 1')
    .all() as {
    id: string;
    summary: string;
    background_color: string | null;
    member_id: number | null;
    is_rundisney: number;
  }[];

  const timeMin = new Date();
  timeMin.setDate(timeMin.getDate() - 30);
  const timeMax = new Date();
  timeMax.setDate(timeMax.getDate() + 180);

  let totalSynced = 0;

  for (const cal of activeCalendars) {
    try {
      const res = await calendar.events.list({
        calendarId: cal.id,
        timeMin: timeMin.toISOString(),
        timeMax: timeMax.toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults: 500,
      });

      const events = res.data.items || [];
      const seenIds = new Set<string>();

      for (const ev of events) {
        if (!ev.id || ev.status === 'cancelled') continue;
        const startRaw = ev.start?.dateTime || ev.start?.date;
        const endRaw = ev.end?.dateTime || ev.end?.date || startRaw;
        if (!startRaw || !endRaw) continue;

        const allDay = Boolean(ev.start?.date && !ev.start?.dateTime) ? 1 : 0;
        const compositeId = `${cal.id}::${ev.id}`;
        seenIds.add(compositeId);

        db.prepare(
          `INSERT INTO calendar_events
            (google_event_id, google_calendar_id, title, description, location, start_time, end_time, all_day, member_id, is_rundisney, color, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(google_event_id) DO UPDATE SET
            title = excluded.title,
            description = excluded.description,
            location = excluded.location,
            start_time = excluded.start_time,
            end_time = excluded.end_time,
            all_day = excluded.all_day,
            member_id = excluded.member_id,
            is_rundisney = excluded.is_rundisney,
            color = excluded.color,
            updated_at = datetime('now')`
        ).run(
          compositeId,
          cal.id,
          ev.summary || '(Untitled Event)',
          ev.description || '',
          ev.location || '',
          startRaw,
          endRaw,
          allDay,
          cal.member_id ?? null,
          cal.is_rundisney ? 1 : 0,
          cal.background_color || '#3B82F6'
        );
        totalSynced++;
      }

      // Remove stale synced events from this calendar within the sync window
      const existing = db
        .prepare(
          `SELECT id, google_event_id FROM calendar_events
           WHERE google_calendar_id = ? AND google_event_id IS NOT NULL`
        )
        .all(cal.id) as { id: number; google_event_id: string }[];

      for (const row of existing) {
        if (!seenIds.has(row.google_event_id)) {
          db.prepare('DELETE FROM calendar_events WHERE id = ?').run(row.id);
        }
      }
    } catch (err) {
      console.error(`Failed syncing Google calendar ${cal.summary}:`, err);
    }
  }

  setSetting('google_last_sync', new Date().toISOString());
  return { synced: totalSynced, connected: true };
}

export async function pushCreateEventToGoogle(params: {
  calendarId: string;
  title: string;
  description?: string;
  location?: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
}): Promise<string | null> {
  const client = createOAuthClient();
  if (!client || !getGoogleStatus().connected) return null;

  const calendar = google.calendar({ version: 'v3', auth: client });
  const body = {
    summary: params.title,
    description: params.description || undefined,
    location: params.location || undefined,
    start: params.all_day ? { date: params.start_time.slice(0, 10) } : { dateTime: params.start_time },
    end: params.all_day ? { date: params.end_time.slice(0, 10) } : { dateTime: params.end_time },
  };

  const created = await calendar.events.insert({
    calendarId: params.calendarId,
    requestBody: body,
  });

  return created.data.id ? `${params.calendarId}::${created.data.id}` : null;
}

export async function pushUpdateEventToGoogle(params: {
  googleEventId: string;
  calendarId: string;
  title: string;
  description?: string;
  location?: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
}) {
  const client = createOAuthClient();
  if (!client || !getGoogleStatus().connected) return;
  const rawEventId = params.googleEventId.includes('::')
    ? params.googleEventId.split('::').slice(1).join('::')
    : params.googleEventId;

  const calendar = google.calendar({ version: 'v3', auth: client });
  await calendar.events.patch({
    calendarId: params.calendarId,
    eventId: rawEventId,
    requestBody: {
      summary: params.title,
      description: params.description || '',
      location: params.location || '',
      start: params.all_day ? { date: params.start_time.slice(0, 10) } : { dateTime: params.start_time },
      end: params.all_day ? { date: params.end_time.slice(0, 10) } : { dateTime: params.end_time },
    },
  });
}

export async function pushDeleteEventToGoogle(googleEventId: string, calendarId: string) {
  const client = createOAuthClient();
  if (!client || !getGoogleStatus().connected) return;
  const rawEventId = googleEventId.includes('::')
    ? googleEventId.split('::').slice(1).join('::')
    : googleEventId;

  const calendar = google.calendar({ version: 'v3', auth: client });
  await calendar.events.delete({
    calendarId,
    eventId: rawEventId,
  });
}
