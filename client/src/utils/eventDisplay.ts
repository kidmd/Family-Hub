import { CalendarEvent } from '../types';

export function getRunDisneyRaceLabel(ev: CalendarEvent): string | null {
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

export function getRunDisneyWorkout(ev: CalendarEvent): string {
  if (!ev.description) return '';
  const lines = ev.description
    .replace(/<[^>]+>/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0] || '';
}

export function formatEventTitle(ev: CalendarEvent): string {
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
    const is24Hr = !isNaN(startMs) && !isNaN(endMs) && endMs - startMs >= 23 * 60 * 60 * 1000;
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

export function isDadCallEvent(ev: CalendarEvent): boolean {
  const isAmion = (ev.calendar_summary || '').toLowerCase().includes('amion.com');
  if (isAmion) return true;
  const lower = (ev.title || '').toLowerCase();
  return lower.includes('dad on call') || lower.includes('dad long days');
}

export function sortEventsDadCallFirst(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const aCall = isDadCallEvent(a) ? 0 : 1;
    const bCall = isDadCallEvent(b) ? 0 : 1;
    if (aCall !== bCall) return aCall - bCall;
    if (a.all_day !== b.all_day) return b.all_day - a.all_day;
    return a.start_time.localeCompare(b.start_time);
  });
}

export function shouldHideEventLocation(ev: CalendarEvent): boolean {
  const src = `${ev.calendar_summary || ''} ${ev.title || ''}`.toLowerCase();
  return src.includes('iowa wild') || src.includes('hawkeye');
}

export function isAwayIowaWildEvent(ev: CalendarEvent): boolean {
  const src = `${ev.calendar_summary || ''} ${ev.title || ''}`.toLowerCase();
  if (!src.includes('iowa wild')) return false;
  return /\biowa wild\s+(@|at)\b/i.test(ev.title || '');
}
