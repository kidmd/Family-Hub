import { db } from '../db/database.js';

export interface VisibleCalendarEvent {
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
  rundisney_completed?: number;
  color: string | null;
  updated_at?: string;
  calendar_summary: string | null;
  member_name: string | null;
}

export function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Single source of truth for visible calendar events across the Calendar page,
 * Morning Brief, and Penny voice/chat assistant.
 *
 * - Excludes any Google Calendar unchecked (`selected = 0`) in Settings
 * - Excludes Amion backup / simulation shifts
 * - Deduplicates identical Amion events synced from multiple subscribed feeds
 */
export function getVisibleCalendarEvents(options?: { start?: string; end?: string }): VisibleCalendarEvent[] {
  const baseQuery = `
    SELECT e.*, c.summary AS calendar_summary, fm.name AS member_name
    FROM calendar_events e
    LEFT JOIN google_calendars c ON c.id = e.google_calendar_id
    LEFT JOIN family_members fm ON fm.id = e.member_id
    WHERE (e.google_calendar_id IS NULL OR COALESCE(c.selected, 0) = 1)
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

  let rows: VisibleCalendarEvent[];
  if (options?.start && options?.end) {
    rows = db
      .prepare(
        `${baseQuery}
         AND e.end_time >= ? AND e.start_time <= ?
         ORDER BY e.all_day DESC, e.start_time ASC`
      )
      .all(options.start, options.end) as unknown as VisibleCalendarEvent[];
  } else {
    rows = db
      .prepare(`${baseQuery} ORDER BY e.all_day DESC, e.start_time ASC`)
      .all() as unknown as VisibleCalendarEvent[];
  }

  // Deduplicate identical Amion events synced from multiple subscribed Amion feeds
  const seenAmion = new Set<string>();
  return rows.filter((ev) => {
    const isAmion = (ev.calendar_summary || '').toLowerCase().includes('amion.com');
    if (!isAmion) return true;
    const key = `${ev.title.trim().toLowerCase()}::${ev.start_time.slice(0, 16)}`;
    if (seenAmion.has(key)) return false;
    seenAmion.add(key);
    return true;
  });
}

export function getRunDisneyRaceLabel(ev: Pick<VisibleCalendarEvent, 'calendar_summary' | 'title' | 'is_rundisney'>): string | null {
  const src = `${ev.calendar_summary || ''} ${ev.title || ''}`.toLowerCase();
  if (src.includes('dopey')) return 'Dopey';
  if (src.includes('goofy')) return 'Goofy';
  if (src.includes('two course')) return 'Two Course';
  if (src.includes('half marathon') || src.includes('half-marathon')) return 'Half';
  if (src.includes('marathon')) return 'Marathon';
  if (src.includes('10k') || src.includes('10 k')) return '10K';
  if (src.includes('5k') || src.includes('5 k')) return '5K';
  if (src.includes('10-miler') || src.includes('10 miler')) return '10-Miler';
  return ev.is_rundisney ? 'runDisney' : null;
}

export function getRunDisneyWorkout(ev: Pick<VisibleCalendarEvent, 'description'>): string {
  if (!ev.description) return '';
  const lines = ev.description
    .replace(/<[^>]+>/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0] || '';
}

/**
 * Mirrors client/src/utils/eventDisplay.ts `formatEventTitle` so Penny and Morning Brief
 * use the exact same clear, concise event names shown on the Calendar page.
 */
export function formatCalendarEventTitle(
  ev: Pick<VisibleCalendarEvent, 'calendar_summary' | 'title' | 'start_time' | 'end_time' | 'is_rundisney' | 'description'>
): string {
  const isAmion = (ev.calendar_summary || '').toLowerCase().includes('amion.com');
  if (isAmion) {
    const lower = (ev.title || '').toLowerCase();
    if (lower.includes('main night')) {
      return 'Dad on call night';
    }
    if (lower.includes('main 7a-5p') || lower.includes('main 7a')) {
      return 'Dad long days';
    }
    const startMs = new Date(ev.start_time).getTime();
    const endMs = new Date(ev.end_time).getTime();
    const is24Hr = !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs - startMs >= 23 * 60 * 60 * 1000;
    if (lower.includes('main weekend') || lower.includes('7a-7a') || is24Hr) {
      return 'Dad on call 24 hours';
    }
  }

  if (!ev.is_rundisney) return ev.title;
  const race = getRunDisneyRaceLabel(ev);
  const workout = getRunDisneyWorkout(ev);
  if (race && workout) return `${race}: ${workout}`;
  if (workout) return `${ev.title} — ${workout}`;
  if (race) return `${race} Training`;
  return ev.title;
}

export function isDadCallEvent(ev: Pick<VisibleCalendarEvent, 'calendar_summary' | 'title'>): boolean {
  const isAmion = (ev.calendar_summary || '').toLowerCase().includes('amion.com');
  if (isAmion) return true;
  const lower = (ev.title || '').toLowerCase();
  return lower.includes('dad on call') || lower.includes('dad long days');
}

export function sortEventsDadCallFirst(events: VisibleCalendarEvent[]): VisibleCalendarEvent[] {
  return [...events].sort((a, b) => {
    const aCall = isDadCallEvent(a) ? 0 : 1;
    const bCall = isDadCallEvent(b) ? 0 : 1;
    if (aCall !== bCall) return aCall - bCall;
    if (a.all_day !== b.all_day) return b.all_day - a.all_day;
    return a.start_time.localeCompare(b.start_time);
  });
}

export function shouldHideEventLocation(ev: Pick<VisibleCalendarEvent, 'calendar_summary' | 'title'>): boolean {
  const src = `${ev.calendar_summary || ''} ${ev.title || ''}`.toLowerCase();
  return src.includes('iowa wild') || src.includes('hawkeye');
}

/**
 * Mirrors CalendarView.tsx `eventsForDate` so a given YYYY-MM-DD day returns the exact
 * same filtered, deduplicated, and sorted events shown on the Calendar page.
 */
export function getVisibleEventsForDate(
  isoDate: string,
  preloadedEvents?: VisibleCalendarEvent[]
): VisibleCalendarEvent[] {
  let pool = preloadedEvents;
  if (!pool) {
    // Pad SQL range by ±1 day so local-date all-day events and UTC-offset timed events are never missed
    const base = new Date(`${isoDate}T12:00:00`);
    const prev = new Date(base);
    prev.setDate(prev.getDate() - 1);
    const next = new Date(base);
    next.setDate(next.getDate() + 1);
    pool = getVisibleCalendarEvents({
      start: toLocalDateStr(prev),
      end: `${toLocalDateStr(next)}T23:59:59.999Z`,
    });
  }

  const matching = pool.filter((ev) => {
    if (ev.all_day) {
      const s = ev.start_time.slice(0, 10);
      const end = ev.end_time.slice(0, 10);
      // For Amion 24-hour all-day events, show only on the start day
      if ((ev.calendar_summary || '').toLowerCase().includes('amion.com')) {
        return isoDate === s;
      }
      return isoDate >= s && (isoDate < end || isoDate === s);
    }
    const localStart =
      ev.start_time.length > 10 ? toLocalDateStr(new Date(ev.start_time)) : ev.start_time.slice(0, 10);
    return localStart === isoDate;
  });

  return sortEventsDadCallFirst(matching);
}

/**
 * Formats an event for Penny and Morning Brief using the Calendar page's display title,
 * local time, non-redundant member tag, and location (respecting hidden locations).
 */
export function formatEventForAssistant(
  ev: VisibleCalendarEvent,
  options?: { includeLocation?: boolean; datePrefix?: string }
): string {
  const displayTitle = formatCalendarEventTitle(ev);
  const memberName = ev.member_name?.trim() || '';
  const titleAlreadyHasMember =
    Boolean(memberName) && displayTitle.toLowerCase().includes(memberName.toLowerCase());
  const who = memberName && !titleAlreadyHasMember ? ` (${memberName})` : '';

  let timePart = 'All day';
  if (!ev.all_day) {
    const dt = new Date(ev.start_time);
    timePart = Number.isNaN(dt.getTime())
      ? ''
      : dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  const loc =
    options?.includeLocation && ev.location && !shouldHideEventLocation(ev)
      ? ` @ ${ev.location}`
      : '';
  const prefix = options?.datePrefix ? `${options.datePrefix} ` : '';
  return `${prefix}${timePart ? `${timePart}: ` : ''}${displayTitle}${who}${loc}`;
}
