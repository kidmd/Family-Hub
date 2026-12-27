import { db } from '../db/database.js';
import { broadcastHubEvent } from './hubEvents.js';

export interface SportsTeamStatus {
  id: string;
  name: string;
  shortName: string;
  sport: string;
  icon: string;
  record: string;
  logo?: string;
  statusType: 'live' | 'upcoming' | 'recent' | 'news';
  liveLine?: string;
  lastScore?: string;
  lastDetail?: string;
  lastGameDate?: string;
  nextGame?: string;
  nextDetail?: string;
  nextGameDate?: string;
  matchup: string;
  detail: string;
}

interface EspnTeamConfig {
  id: string;
  name: string;
  shortName: string;
  sport: string;
  icon: string;
  espnPath: string;
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const BUBBLE_HOCKEY_LIVE_TIMEOUT_MINUTES = 30;

function formatGameDate(ms: number, includeTime = false): string {
  const d = new Date(ms);
  const datePart = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  if (!includeTime) return datePart;
  const timePart = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${datePart} · ${timePart}`;
}

const ESPN_TEAMS: EspnTeamConfig[] = [
  {
    id: 'nebraska-vb',
    name: 'Nebraska Cornhuskers Volleyball',
    shortName: 'Nebraska VB',
    sport: 'NCAA VB',
    icon: '🏐',
    espnPath: 'volleyball/womens-college-volleyball/teams/158',
  },
  {
    id: 'nebraska-fb',
    name: 'Nebraska Cornhuskers Football',
    shortName: 'Nebraska FB',
    sport: 'NCAA FB',
    icon: '🏈',
    espnPath: 'football/college-football/teams/158',
  },
  {
    id: 'notre-dame-fb',
    name: 'Notre Dame Fighting Irish Football',
    shortName: 'Notre Dame FB',
    sport: 'NCAA FB',
    icon: '☘️',
    espnPath: 'football/college-football/teams/87',
  },
  {
    id: 'buffalo-bills',
    name: 'Buffalo Bills',
    shortName: 'Buffalo Bills',
    sport: 'NFL',
    icon: '🏈',
    espnPath: 'football/nfl/teams/2',
  },
  {
    id: 'kansas-city-chiefs',
    name: 'Kansas City Chiefs',
    shortName: 'KC Chiefs',
    sport: 'NFL',
    icon: '🏈',
    espnPath: 'football/nfl/teams/12',
  },
  {
    id: 'la-rams',
    name: 'Los Angeles Rams',
    shortName: 'LA Rams',
    sport: 'NFL',
    icon: '🏈',
    espnPath: 'football/nfl/teams/14',
  },
  {
    id: 'la-kings',
    name: 'Los Angeles Kings',
    shortName: 'LA Kings',
    sport: 'NHL',
    icon: '🏒',
    espnPath: 'hockey/nhl/teams/8',
  },
  {
    id: 'anaheim-ducks',
    name: 'Anaheim Ducks',
    shortName: 'Anaheim Ducks',
    sport: 'NHL',
    icon: '🏒',
    espnPath: 'hockey/nhl/teams/25',
  },
  {
    id: 'buffalo-sabres',
    name: 'Buffalo Sabres',
    shortName: 'Buffalo Sabres',
    sport: 'NHL',
    icon: '🏒',
    espnPath: 'hockey/nhl/teams/2',
  },
  {
    id: 'la-dodgers',
    name: 'Los Angeles Dodgers',
    shortName: 'LA Dodgers',
    sport: 'MLB',
    icon: '⚾',
    espnPath: 'baseball/mlb/teams/19',
  },
];

const NEWS_TEAMS = [
  {
    id: 'benedictine-fb',
    name: 'Benedictine College Football',
    shortName: 'Benedictine FB',
    sport: 'NAIA FB',
    icon: '🏈',
    query: '"Benedictine" Ravens football score',
  },
];

async function fetchIowaWild(): Promise<SportsTeamStatus | null> {
  try {
    const url =
      'https://lscluster.hockeytech.com/feed/index.php?feed=modulekit&view=schedule&key=50c2cd9b5e18e390&fmt=json&client_code=ahl&team_id=389';
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      SiteKit?: {
        Schedule?: {
          date_played?: string;
          GameDateISO8601?: string;
          visiting_team_code?: string;
          home_team_code?: string;
          visiting_goal_count?: string;
          home_goal_count?: string;
          game_status?: string;
          started?: string;
          final?: string;
        }[];
      };
    };

    const games = json.SiteKit?.Schedule || [];
    const nowMs = Date.now();

    let liveGame: (typeof games)[number] | null = null;
    let lastRecent: { g: (typeof games)[number]; ms: number } | null = null;
    let nextUpcoming: { g: (typeof games)[number]; ms: number } | null = null;

    for (const g of games) {
      const iso = g.GameDateISO8601 || (g.date_played ? `${g.date_played}T19:00:00-06:00` : '');
      if (!iso) continue;
      const ms = new Date(iso).getTime();
      if (isNaN(ms)) continue;

      const isFinal = g.final === '1' || /final/i.test(g.game_status || '');
      const isLive = !isFinal && g.started === '1';

      if (isLive) {
        liveGame = g;
      } else if (isFinal) {
        if (nowMs - ms <= THREE_DAYS_MS && nowMs - ms >= -3600000) {
          if (!lastRecent || ms > lastRecent.ms) lastRecent = { g, ms };
        }
      } else {
        if (ms >= nowMs - 3600000 && ms - nowMs <= THIRTY_DAYS_MS) {
          if (!nextUpcoming || ms < nextUpcoming.ms) nextUpcoming = { g, ms };
        }
      }
    }

    if (!liveGame && !lastRecent && !nextUpcoming) return null;

    const liveLine = liveGame
      ? `${liveGame.visiting_team_code} ${liveGame.visiting_goal_count} – ${liveGame.home_team_code} ${liveGame.home_goal_count} (${liveGame.game_status || 'LIVE'})`
      : undefined;

    const lastScore = lastRecent
      ? `${lastRecent.g.visiting_team_code} ${lastRecent.g.visiting_goal_count} – ${lastRecent.g.home_team_code} ${lastRecent.g.home_goal_count}`
      : undefined;
    const lastDetail = lastRecent ? formatGameDate(lastRecent.ms) : undefined;

    const nextGame = nextUpcoming
      ? `${nextUpcoming.g.visiting_team_code} @ ${nextUpcoming.g.home_team_code}`
      : undefined;
    const nextDetail = nextUpcoming ? formatGameDate(nextUpcoming.ms, true) : undefined;

    const statusType: SportsTeamStatus['statusType'] = liveGame ? 'live' : nextUpcoming ? 'upcoming' : 'recent';
    return {
      id: 'iowa-wild',
      name: 'Iowa Wild',
      shortName: 'Iowa Wild',
      sport: 'AHL',
      icon: '🏒',
      record: '',
      statusType,
      liveLine,
      lastScore,
      lastDetail,
      lastGameDate: lastRecent?.g.GameDateISO8601 || lastRecent?.g.date_played,
      nextGame,
      nextDetail,
      nextGameDate: nextUpcoming?.g.GameDateISO8601 || nextUpcoming?.g.date_played,
      matchup: liveLine || nextGame || lastScore || '',
      detail: liveGame ? 'LIVE' : nextDetail || (lastDetail ? `Final · ${lastDetail}` : ''),
    };
  } catch {
    return null;
  }
}

let cachedSports: { data: SportsTeamStatus[]; expiresAt: number } | null = null;

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

interface EspnEvent {
  id?: string;
  date?: string;
  shortName?: string;
  competitions?: {
    status?: { type?: { state?: string; shortDetail?: string } };
    competitors?: {
      team?: { abbreviation?: string };
      score?: { displayValue?: string } | string;
    }[];
  }[];
}

function readCompetitorScore(score: { displayValue?: string } | string | undefined): string {
  if (typeof score === 'string') return score.trim();
  return score?.displayValue !== undefined && score?.displayValue !== null ? String(score.displayValue).trim() : '';
}

function hasMissingScores(ev: EspnEvent): boolean {
  const competitors = ev.competitions?.[0]?.competitors || [];
  if (competitors.length === 0) return true;
  return competitors.some((c) => readCompetitorScore(c.score) === '');
}

async function fetchLiveScoreboardEvent(espnPath: string, liveEv: EspnEvent): Promise<EspnEvent | null> {
  try {
    const scoreboardPath = espnPath.replace(/\/teams\/\d+$/, '/scoreboard');
    if (scoreboardPath === espnPath) return null;
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${scoreboardPath}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { events?: EspnEvent[] };
    const events = json.events || [];
    if (liveEv.id) {
      const byId = events.find((e) => e.id === liveEv.id);
      if (byId) return byId;
    }
    const targetAbbrs = (liveEv.competitions?.[0]?.competitors || [])
      .map((c) => c.team?.abbreviation)
      .filter(Boolean);
    if (targetAbbrs.length === 2) {
      return (
        events.find((e) => {
          const abbrs = (e.competitions?.[0]?.competitors || []).map((c) => c.team?.abbreviation);
          return targetAbbrs.every((a) => abbrs.includes(a));
        }) || null
      );
    }
    return null;
  } catch {
    return null;
  }
}

function formatScoreLine(ev: EspnEvent, isLive = false): string {
  const comp = ev.competitions?.[0];
  const parts = (comp?.competitors || []).map((c) => {
    const abbr = c.team?.abbreviation || '';
    const raw = readCompetitorScore(c.score);
    const sc = raw !== '' ? raw : isLive ? '0' : '';
    return `${abbr} ${sc}`.trim();
  });
  return parts.filter(Boolean).join(' – ') || ev.shortName || '';
}

async function fetchEspnTeam(cfg: EspnTeamConfig): Promise<SportsTeamStatus | null> {
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${cfg.espnPath}/schedule`, {
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      team?: {
        logo?: string;
        recordSummary?: string;
      };
      events?: EspnEvent[];
    };

    const nowMs = Date.now();
    const events = json.events || [];
    const record = json.team?.recordSummary || '';
    const logo = json.team?.logo;

    let liveEv: EspnEvent | null = null;
    let lastRecentEv: { ev: EspnEvent; ms: number } | null = null;
    let nextUpcomingEv: { ev: EspnEvent; ms: number } | null = null;

    for (const ev of events) {
      if (!ev.date) continue;
      const ms = new Date(ev.date).getTime();
      const state = ev.competitions?.[0]?.status?.type?.state;

      if (state === 'in') {
        liveEv = ev;
      } else if (state === 'post') {
        if (nowMs - ms <= THREE_DAYS_MS && nowMs - ms >= -3600000) {
          if (!lastRecentEv || ms > lastRecentEv.ms) {
            lastRecentEv = { ev, ms };
          }
        }
      } else if (state === 'pre') {
        if (ms >= nowMs - 3600000 && ms - nowMs <= THIRTY_DAYS_MS) {
          if (!nextUpcomingEv || ms < nextUpcomingEv.ms) {
            nextUpcomingEv = { ev, ms };
          }
        }
      }
    }

    // If no live game, no game within last 3 days, AND no next game within 30 days -> omit team!
    if (!liveEv && !lastRecentEv && !nextUpcomingEv) {
      return null;
    }

    // ESPN's /schedule endpoint omits live scores while a game is in progress — fetch /scoreboard for real scores
    if (liveEv && hasMissingScores(liveEv)) {
      const sbEv = await fetchLiveScoreboardEvent(cfg.espnPath, liveEv);
      if (sbEv) liveEv = sbEv;
    }

    const liveLine = liveEv
      ? `${formatScoreLine(liveEv, true)} (${liveEv.competitions?.[0]?.status?.type?.shortDetail || 'LIVE'})`
      : undefined;

    const lastScore = lastRecentEv ? formatScoreLine(lastRecentEv.ev) : undefined;
    const lastDetail = lastRecentEv ? formatGameDate(lastRecentEv.ms) : undefined;

    const nextGame = nextUpcomingEv ? nextUpcomingEv.ev.shortName || '' : undefined;
    const nextDetail = nextUpcomingEv ? formatGameDate(nextUpcomingEv.ms, true) : undefined;

    const statusType: SportsTeamStatus['statusType'] = liveEv ? 'live' : nextUpcomingEv ? 'upcoming' : 'recent';
    const matchup = liveLine || nextGame || lastScore || '';
    const detail = liveEv ? 'LIVE' : nextDetail || (lastDetail ? `Final · ${lastDetail}` : '');

    return {
      id: cfg.id,
      name: cfg.name,
      shortName: cfg.shortName,
      sport: cfg.sport,
      icon: cfg.icon,
      record,
      logo,
      statusType,
      liveLine,
      lastScore,
      lastDetail,
      lastGameDate: lastRecentEv?.ev.date,
      nextGame,
      nextDetail,
      nextGameDate: nextUpcomingEv?.ev.date,
      matchup,
      detail,
    };
  } catch {
    return null;
  }
}

async function fetchNewsTeam(cfg: (typeof NEWS_TEAMS)[number]): Promise<SportsTeamStatus | null> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(cfg.query)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const xml = await res.text();
    const firstItem = xml.match(/<item>([\s\S]*?)<\/item>/)?.[1] || '';
    const title = decodeXml(firstItem.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const pubDateStr = decodeXml(firstItem.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
    if (!title || !pubDateStr) return null;

    const pubMs = new Date(pubDateStr).getTime();
    if (isNaN(pubMs) || Date.now() - pubMs > THREE_DAYS_MS) {
      return null; // Older than 3 days -> don't list it
    }

    const cleanTitle = title.replace(/\s+-\s+[^-]+$/, '').slice(0, 74);
    const shortDate = formatGameDate(pubMs);
    return {
      id: cfg.id,
      name: cfg.name,
      shortName: cfg.shortName,
      sport: cfg.sport,
      icon: cfg.icon,
      record: '',
      statusType: 'news',
      lastScore: cleanTitle,
      lastDetail: shortDate,
      matchup: cleanTitle,
      detail: shortDate,
    };
  } catch {
    return null;
  }
}

export function invalidateSportsCache() {
  cachedSports = null;
}

/**
 * Discard any live bubble hockey game that has not received an update within the timeout window
 * (e.g., when the table is turned off mid-game without sending a final score).
 */
export function expireStaleLiveBubbleHockeyGames(): number {
  try {
    const result = db
      .prepare(
        `DELETE FROM bubble_hockey_games
         WHERE status = 'live'
           AND updated_at < datetime('now', ?)`
      )
      .run(`-${BUBBLE_HOCKEY_LIVE_TIMEOUT_MINUTES} minutes`);
    const changes = Number(result.changes);
    if (changes > 0) {
      invalidateSportsCache();
      broadcastHubEvent({ type: 'sports_update' });
    }
    return changes;
  } catch {
    return 0;
  }
}

function getBubbleHockeyTeamStatus(): SportsTeamStatus | null {
  try {
    expireStaleLiveBubbleHockeyGames();
    const live = db
      .prepare("SELECT * FROM bubble_hockey_games WHERE status = 'live' ORDER BY updated_at DESC, id DESC LIMIT 1")
      .get() as
      | {
          home_team: string;
          away_team: string;
          home_score: number;
          away_score: number;
          period: string;
          clock: string;
          series_summary: string;
        }
      | undefined;

    if (live) {
      const timeInfo = [live.period, live.clock].filter(Boolean).join(' ');
      const line = `${live.home_team} ${live.home_score} - ${live.away_team} ${live.away_score}${timeInfo ? ` (${timeInfo})` : ''}`;
      return {
        id: 'reinsvold-hockey-league',
        name: 'Reinsvold Hockey League',
        shortName: 'Reinsvold Hockey League',
        sport: 'RHL',
        icon: '🏒',
        record: live.series_summary || 'RHL Bubble Hockey',
        statusType: 'live',
        liveLine: line,
        matchup: line,
        detail: live.series_summary || 'LIVE',
      };
    }

    const latest = db
      .prepare("SELECT * FROM bubble_hockey_games WHERE status = 'final' ORDER BY updated_at DESC, id DESC LIMIT 1")
      .get() as
      | {
          home_team: string;
          away_team: string;
          home_score: number;
          away_score: number;
          series_summary: string;
          note: string;
          updated_at: string;
        }
      | undefined;

    if (!latest) return null;
    const scoreLine = `${latest.home_team} ${latest.home_score} - ${latest.away_team} ${latest.away_score}`;
    const playedDate = latest.updated_at
      ? new Date(latest.updated_at.includes('T') ? latest.updated_at : `${latest.updated_at.replace(' ', 'T')}Z`).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        })
      : '';
    const detailWithDate = [playedDate, latest.note || 'Final'].filter(Boolean).join(' · ');
    return {
      id: 'reinsvold-hockey-league',
      name: 'Reinsvold Hockey League',
      shortName: 'Reinsvold Hockey League',
      sport: 'RHL',
      icon: '🏒',
      record: latest.series_summary || 'RHL',
      statusType: 'recent',
      lastScore: scoreLine,
      lastDetail: detailWithDate,
      matchup: scoreLine,
      detail: latest.series_summary || detailWithDate,
    };
  } catch {
    return null;
  }
}

export async function getSportsStatuses(force = false): Promise<SportsTeamStatus[]> {
  if (!force && cachedSports && Date.now() < cachedSports.expiresAt) {
    return cachedSports.data;
  }

  const [espnResults, iowaWild, newsResults] = await Promise.all([
    Promise.all(ESPN_TEAMS.map(fetchEspnTeam)),
    fetchIowaWild(),
    Promise.all(NEWS_TEAMS.map(fetchNewsTeam)),
  ]);

  const rhl = getBubbleHockeyTeamStatus();
  const combined = [...espnResults, iowaWild, ...newsResults, rhl].filter(
    (x): x is SportsTeamStatus => x !== null
  );

  // Sort: Live games first, then soonest upcoming games, then recent scores
  combined.sort((a, b) => {
    if (a.statusType === 'live' && b.statusType !== 'live') return -1;
    if (b.statusType === 'live' && a.statusType !== 'live') return 1;
    if (a.nextGameDate && b.nextGameDate) return a.nextGameDate.localeCompare(b.nextGameDate);
    if (a.nextGameDate) return -1;
    if (b.nextGameDate) return 1;
    return 0;
  });

  cachedSports = { data: combined, expiresAt: Date.now() + 10 * 60 * 1000 };
  return combined;
}
