import { db, getSetting } from '../db/database.js';
import { formatEventForAssistant, getVisibleEventsForDate } from './calendarDisplay.js';
import { getSportsStatuses } from './sports.js';
import { recordGeminiUsage } from './usageTracker.js';
import { getWeather } from './weather.js';

export interface MorningBriefResult {
  script: string;
  generatedAt: string;
  summary: {
    weatherLine: string;
    eventsCount: number;
    sportsCount: number;
    dinner: string;
  };
}

function formatLocalIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getTodayIso(): string {
  return formatLocalIso(new Date());
}

function getYesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalIso(d);
}

function toLocalIsoDate(dateInput?: string): string | null {
  if (!dateInput) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return dateInput;
  const parsed = new Date(dateInput);
  if (isNaN(parsed.getTime())) return null;
  return formatLocalIso(parsed);
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00`);
  const b = new Date(`${toIso}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export async function generateMorningBrief(): Promise<MorningBriefResult> {
  const today = getTodayIso();
  const yesterday = getYesterdayIso();
  const now = new Date();
  const dateReadable = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const [weatherRes, sportsRes] = await Promise.all([
    getWeather().catch(() => null),
    getSportsStatuses().catch(() => []),
  ]);

  // 1. Weather
  const todayForecast = weatherRes?.daily?.find((d) => d.date === today) || weatherRes?.daily?.[0];
  let weatherLine = 'Weather is currently unavailable.';
  if (weatherRes) {
    const parts: string[] = [
      `Currently ${Math.round(weatherRes.temperature)} degrees and ${weatherRes.description.toLowerCase()}`,
    ];
    if (todayForecast) {
      parts.push(`high of ${Math.round(todayForecast.high)}, low of ${Math.round(todayForecast.low)}`);
      if ((todayForecast.precipProb ?? 0) >= 30) {
        parts.push(`${todayForecast.precipProb}% chance of precipitation`);
      }
    }
    if ((weatherRes.windSpeed ?? 0) >= 12) {
      parts.push(`winds around ${Math.round(weatherRes.windSpeed || 0)} miles per hour`);
    }
    weatherLine = parts.join(', ') + '.';
  }

  // 2. Calendar Events (exact same filtered & formatted events as the Calendar page)
  const eventRows = getVisibleEventsForDate(today);
  const eventLines = eventRows.map((ev) => formatEventForAssistant(ev));

  // 3. Sporting Events (live, recent finals, or playing today)
  const sportsHighlights: string[] = [];
  for (const team of sportsRes) {
    if (team.id === 'bubble_hockey' || team.id === 'reinsvold-hockey-league') continue;
    if (team.statusType === 'live' && team.liveLine) {
      sportsHighlights.push(`${team.shortName} is live right now: ${team.liveLine}`);
      continue;
    }
    const isPlayingToday = toLocalIsoDate(team.nextGameDate) === today;
    if (isPlayingToday && team.nextGame) {
      sportsHighlights.push(
        `${team.shortName} plays today: ${team.nextGame}${team.nextDetail ? ` (${team.nextDetail})` : ''}`
      );
    }
    if (team.lastScore) {
      // Include recent score if played today or yesterday, or if the team plays today
      const lastLocal = toLocalIsoDate(team.lastGameDate);
      const detail = (team.lastDetail || '').toLowerCase();
      if (
        lastLocal === today ||
        lastLocal === yesterday ||
        detail.includes('yesterday') ||
        detail.includes('today') ||
        isPlayingToday
      ) {
        const whenLabel =
          lastLocal === today || detail.includes('today')
            ? 'earlier today'
            : lastLocal === yesterday || detail.includes('yesterday')
            ? 'yesterday'
            : team.lastDetail || 'recently';
        sportsHighlights.push(`${team.shortName} result (${whenLabel}): ${team.lastScore}`);
      }
    }
  }

  // Also check recent Reinsvold Hockey League game from today
  const recentBubble = db
    .prepare(
      `SELECT home_team, away_team, home_score, away_score, status, updated_at
       FROM bubble_hockey_games
       ORDER BY id DESC LIMIT 1`
    )
    .get() as
    | {
        home_team: string;
        away_team: string;
        home_score: number;
        away_score: number;
        status: string;
        updated_at: string;
      }
    | undefined;
  if (recentBubble && recentBubble.updated_at?.slice(0, 10) === today) {
    sportsHighlights.push(
      `Reinsvold Hockey League: ${recentBubble.away_team} ${recentBubble.away_score}, ${recentBubble.home_team} ${recentBubble.home_score}`
    );
  }

  // 4. Tonight's Dinner
  const mealRow = db
    .prepare('SELECT meal_name FROM meal_plan WHERE date = ?')
    .get(today) as { meal_name: string } | undefined;
  const dinner = mealRow?.meal_name?.trim() || '';

  // 5. Notable Countdowns (<= 7 days or today)
  const countdownRows = db
    .prepare('SELECT title, target_date FROM countdowns ORDER BY target_date ASC')
    .all() as { title: string; target_date: string }[];
  const notableCountdowns = countdownRows
    .map((c) => ({ title: c.title, days: daysBetween(today, c.target_date) }))
    .filter((c) => c.days >= 0 && c.days <= 7)
    .map((c) =>
      c.days === 0
        ? `Today is ${c.title}`
        : c.days === 1
        ? `${c.title} is tomorrow`
        : `${c.days} days until ${c.title}`
    );

  // Build deterministic fallback script
  const fallbackParts: string[] = [
    `Good morning! Today is ${dateReadable}.`,
    weatherLine,
  ];
  if (eventLines.length > 0) {
    fallbackParts.push(`On the family calendar today: ${eventLines.join('; ')}.`);
  } else {
    fallbackParts.push('Your family calendar is clear today.');
  }
  if (sportsHighlights.length > 0) {
    fallbackParts.push(`In sports: ${sportsHighlights.slice(0, 4).join('. ')}.`);
  }
  if (dinner) {
    fallbackParts.push(`Tonight's planned dinner is ${dinner}.`);
  }
  if (notableCountdowns.length > 0) {
    fallbackParts.push(`Quick reminder: ${notableCountdowns.join(', ')}.`);
  }
  const fallbackScript = fallbackParts.join(' ');

  // Polish with Gemini if configured
  const apiKey = getSetting('gemini_api_key', '').trim();
  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';
  let script = fallbackScript;

  if (apiKey) {
    try {
      const prompt = [
        `Write a warm, friendly, natural spoken morning briefing for the Reinsvold family for ${dateReadable}.`,
        `Keep it around 30 to 45 seconds when read aloud (roughly 75 to 120 words).`,
        `IMPORTANT: Output plain spoken prose ONLY—no bullet points, no markdown, no asterisks, no emojis.`,
        `Cover these facts accurately:`,
        `- Weather: ${weatherLine}`,
        `- Calendar today: ${eventLines.length > 0 ? eventLines.join('; ') : 'No events scheduled today'}`,
        `- Sports: ${sportsHighlights.length > 0 ? sportsHighlights.slice(0, 5).join('; ') : 'No tracked team games today or yesterday'} (use the exact day labels shown, e.g. "earlier today" vs. "yesterday")`,
        dinner ? `- Tonight's dinner: ${dinner}` : `- Tonight's dinner: Not set (skip mentioning dinner)`,
        notableCountdowns.length > 0
          ? `- Countdown milestones: ${notableCountdowns.join('; ')}`
          : `- Countdown milestones: None within 7 days (skip)`,
      ].join('\n');

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.5, maxOutputTokens: 280 },
          }),
          signal: AbortSignal.timeout(12000),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        const generated = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (generated) {
          script = generated.replace(/[*_`#]/g, '');
        }
        recordGeminiUsage({
          inputTokens: data.usageMetadata?.promptTokenCount || 0,
          outputTokens: data.usageMetadata?.candidatesTokenCount || 0,
          usedSearch: false,
        });
      }
    } catch {
      // keep clean deterministic fallbackScript
    }
  }

  return {
    script,
    generatedAt: new Date().toISOString(),
    summary: {
      weatherLine,
      eventsCount: eventRows.length,
      sportsCount: sportsHighlights.length,
      dinner,
    },
  };
}
