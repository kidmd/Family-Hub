import { db, getSetting } from '../db/database.js';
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

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTimeShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00`);
  const b = new Date(`${toIso}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export async function generateMorningBrief(): Promise<MorningBriefResult> {
  const today = getTodayIso();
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

  // 2. Calendar Events
  const eventRows = db
    .prepare(
      `SELECT ce.title, ce.start_time, ce.all_day, ce.location, fm.name as member_name
       FROM calendar_events ce
       LEFT JOIN family_members fm ON fm.id = ce.member_id
       WHERE substr(ce.start_time, 1, 10) = ?
       ORDER BY ce.all_day DESC, ce.start_time ASC`
    )
    .all(today) as {
      title: string;
      start_time: string;
      all_day: number;
      location: string;
      member_name: string | null;
    }[];

  const eventLines = eventRows.map((ev) => {
    const who = ev.member_name ? ` (${ev.member_name})` : '';
    const when = ev.all_day ? 'All day' : formatTimeShort(ev.start_time);
    return `${when}: ${ev.title}${who}`;
  });

  // 3. Sporting Events (live, recent finals, or playing today)
  const sportsHighlights: string[] = [];
  for (const team of sportsRes) {
    if (team.id === 'bubble_hockey') continue;
    if (team.statusType === 'live' && team.liveLine) {
      sportsHighlights.push(`${team.shortName} is live right now: ${team.liveLine}`);
      continue;
    }
    if (team.nextGameDate === today && team.nextGame) {
      sportsHighlights.push(`${team.shortName} plays today: ${team.nextGame}`);
    }
    if (team.lastScore) {
      // Include recent score if within last day or notable
      const detail = (team.lastDetail || '').toLowerCase();
      if (detail.includes('yesterday') || detail.includes('today') || team.nextGameDate === today) {
        sportsHighlights.push(`${team.shortName} recent result: ${team.lastScore}`);
      }
    }
  }

  // Also check recent Reinsvold Hockey League game from last 24h
  const recentBubble = db
    .prepare(
      `SELECT home_team, away_team, home_score, away_score, status, played_at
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
        played_at: string;
      }
    | undefined;
  if (recentBubble && recentBubble.played_at?.slice(0, 10) === today) {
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
        `- Sports: ${sportsHighlights.length > 0 ? sportsHighlights.slice(0, 5).join('; ') : 'No tracked team games today or yesterday'}`,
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
