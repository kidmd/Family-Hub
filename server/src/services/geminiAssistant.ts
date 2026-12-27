import { db, getSetting, setSetting } from '../db/database.js';
import {
  formatEventForAssistant,
  getVisibleCalendarEvents,
  getVisibleEventsForDate,
  toLocalDateStr,
} from './calendarDisplay.js';
import { getGoogleStatus, pushCreateEventToGoogle } from './googleCalendar.js';
import { generateMorningBrief } from './morningBrief.js';
import {
  controlTransport,
  discoverSonosDevices,
  getSonosFavorites,
  getSonosStatus,
  groupRooms,
  playSonosFavorite,
  playSpotifyUri,
  setRoomVolume,
  ungroupRoom,
} from './sonos.js';
import { searchSpotify } from './spotify.js';
import { getSportsStatuses } from './sports.js';
import { recordGeminiUsage } from './usageTracker.js';
import { getWeather } from './weather.js';

// Rolling short-term conversation buffer (last 8 messages within 15 minutes) for natural follow-up questions
const CONVERSATION_TTL_MS = 15 * 60 * 1000;
const MAX_HISTORY_TURNS = 8;
let recentTurns: { role: 'user' | 'model'; text: string; ts: number }[] = [];

function getRecentHistoryContents(): Record<string, unknown>[] {
  const cutoff = Date.now() - CONVERSATION_TTL_MS;
  recentTurns = recentTurns.filter((t) => t.ts >= cutoff).slice(-MAX_HISTORY_TURNS);
  return recentTurns.map((t) => ({ role: t.role, parts: [{ text: t.text }] }));
}

function recordConversationTurn(userText: string, modelReply: string) {
  const now = Date.now();
  const cleanUser = userText.trim();
  const cleanReply = modelReply.trim();
  if (cleanUser) recentTurns.push({ role: 'user', text: cleanUser.slice(0, 600), ts: now });
  if (cleanReply) recentTurns.push({ role: 'model', text: cleanReply.slice(0, 800), ts: now });
  recentTurns = recentTurns.slice(-MAX_HISTORY_TURNS);
}

export function clearConversationHistory() {
  recentTurns = [];
}

export interface AssistantActionResult {
  type: string;
  summary: string;
}

export interface AssistantResponse {
  reply: string;
  actions: AssistantActionResult[];
  usedGemini: boolean;
  endConversation?: boolean;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function normalizeStoreQuery(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (/hy\s*-?\s*v|high\s*-?\s*v|hi\s*-?\s*v|hyvee|ivy|grocery|groceries|shopping/.test(s)) return 'hy-vee';
  if (/menard|minard/.test(s)) return 'menards';
  if (/target/.test(s)) return 'target';
  if (/costco/.test(s)) return 'costco';
  return s;
}

function guessGroceryCategory(itemName: string): string {
  const s = itemName.toLowerCase();
  if (/milk|cheese|butter|yogurt|cream|egg|sour cream|half and half/.test(s)) return 'Dairy';
  if (/apple|banana|berr|strawberr|blueberr|grape|orange|lemon|lime|lettuce|spinach|tomato|onion|potato|carrot|broccoli|avocado|pepper|salad|fruit|veggie|celery|cucumber/.test(s))
    return 'Produce';
  if (/chicken|beef|pork|steak|bacon|sausage|turkey|ham|salmon|shrimp|fish|meat|deli/.test(s)) return 'Meat & Deli';
  if (/bread|bagel|bun|roll|tortilla|muffin|donut|cake|bakery|croissant/.test(s)) return 'Bakery';
  if (/ice cream|frozen|pizza|waffle|nugget|fries/.test(s)) return 'Frozen';
  if (/paper towel|toilet paper|soap|detergent|shampoo|toothpaste|trash bag|foil|ziploc|napkin|cleaner|dish/.test(s))
    return 'Household';
  if (/pasta|rice|cereal|sauce|soup|beans|chips|cracker|coffee|tea|sugar|flour|oil|peanut butter|jelly|snack|oat|granola|salsa/.test(s))
    return 'Pantry';
  return 'Other';
}

function findStoreList(storeName: string): { id: number; name: string; is_grocery: number } | undefined {
  const lists = db.prepare('SELECT id, name, is_grocery FROM custom_lists ORDER BY is_grocery DESC, id ASC').all() as {
    id: number;
    name: string;
    is_grocery: number;
  }[];
  if (!storeName) return lists[0];
  const normalized = normalizeStoreQuery(storeName);
  const needle = normalized.replace(/[^a-z0-9]/g, '');
  const exact = lists.find((l) => l.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(needle));
  return exact || lists[0];
}

function findMemberId(memberName?: string): number | null {
  if (!memberName) return null;
  const members = db.prepare('SELECT id, name, aliases FROM family_members').all() as {
    id: number;
    name: string;
    aliases?: string;
  }[];
  const needle = memberName.toLowerCase().trim();
  // 1. Exact primary name or exact alias match first
  for (const m of members) {
    if (m.name.toLowerCase().trim() === needle) return m.id;
    const aliasList = String(m.aliases || '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);
    if (aliasList.includes(needle)) return m.id;
  }
  // 2. Partial match on primary name or alias
  const partial = members.find((m) => {
    if (m.name.toLowerCase().includes(needle)) return true;
    return String(m.aliases || '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean)
      .some((a) => a.includes(needle) || needle.includes(a));
  });
  return partial ? partial.id : null;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function performLiveWebSearch(query: string): Promise<string> {
  const results: string[] = [];

  // 1. Live Google News RSS search (sports, current events, rankings, weather, news)
  try {
    const newsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(newsUrl, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const xml = await res.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 8);
      for (const m of items) {
        const block = m[1];
        const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
        const pubDate = decodeXml(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
        const desc = decodeXml(block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '');
        if (title) {
          results.push(`- [${pubDate.slice(0, 16)}] ${title}${desc && desc !== title ? ` — ${desc.slice(0, 140)}` : ''}`);
        }
      }
    }
  } catch {
    // ignore news failure
  }

  // 2. Wikipedia summary fallback for general factual lookups
  if (results.length < 3) {
    try {
      const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json`;
      const res = await fetch(wikiUrl, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const j = (await res.json()) as { query?: { search?: { title: string; snippet: string }[] } };
        for (const item of j.query?.search || []) {
          results.push(`- ${item.title}: ${decodeXml(item.snippet)}`);
        }
      }
    } catch {
      // ignore wiki failure
    }
  }

  return results.length > 0 ? results.join('\n') : 'No live search results found for that query.';
}

async function performGroundedGeminiSearch(apiKey: string, model: string, query: string): Promise<string | null> {
  try {
    const searchModel = model.includes('lite') ? model : 'gemini-flash-lite-latest';
    const { json } = await callGeminiWithFallback(
      apiKey,
      searchModel,
      {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Use live Google Search to answer this query accurately and concisely (include exact standings, scores, rankings, or dates): ${query}`,
              },
            ],
          },
        ],
        tools: [{ google_search: {} }],
      },
      10000
    );
    const parts = json.candidates?.[0]?.content?.parts || [];
    const text = parts
      .filter((p) => p.text)
      .map((p) => p.text!)
      .join(' ')
      .trim();
    return text || null;
  } catch {
    return null;
  }
}

const GRANDKID_ALLOWED_TOOLS = new Set([
  'web_search',
  'lookup_calendar_dates',
  'end_conversation',
  'control_screen',
]);

const GRANDKID_ALLOWED_SCREENS = new Set([
  'overview',
  'calendar',
  'calendar_day',
  'calendar_week',
  'calendar_month',
  'draw',
  'puzzles',
  'disney',
  'photos',
  'newspaper',
  'next_photo',
  'prev_photo',
  'pause_photos',
  'resume_photos',
  'morning_brief',
  'weather',
]);

export async function executeToolCall(
  name: string,
  args: Record<string, unknown>,
  geminiConfig?: { apiKey: string; model: string; grandkidMode?: boolean; speakerName?: string | null }
): Promise<{ action?: AssistantActionResult; toolOutput: Record<string, unknown> }> {
  if (geminiConfig?.grandkidMode) {
    if (!GRANDKID_ALLOWED_TOOLS.has(name)) {
      return {
        toolOutput: {
          blocked: true,
          message:
            'Grandkid Mode is locked, so I can only answer questions right now. Ask an adult to unlock it to make changes!',
        },
      };
    }
    if (name === 'control_screen') {
      const targetScreen = String(args.screen || 'overview').trim().toLowerCase();
      if (!GRANDKID_ALLOWED_SCREENS.has(targetScreen)) {
        return {
          toolOutput: {
            blocked: true,
            message:
              'That screen or photo action is locked during Grandkid Mode. Ask an adult to unlock it!',
          },
        };
      }
    }
  }

  if (name === 'web_search') {
    const q = String(args.query || '').trim();
    if (!q) return { toolOutput: { query: q, results: 'Empty query' } };
    const grounded = geminiConfig
      ? await performGroundedGeminiSearch(geminiConfig.apiKey, geminiConfig.model, q)
      : null;
    const summary = grounded || (await performLiveWebSearch(q));
    return {
      toolOutput: { query: q, results: summary },
    };
  }

  if (name === 'control_screen') {
    const screen = String(args.screen || 'overview').trim().toLowerCase();
    return {
      action: { type: 'control_screen', summary: screen },
      toolOutput: { ok: true, screen },
    };
  }

  if (name === 'lookup_calendar_dates') {
    const startStr = String(args.start_date || '').trim();
    const endStr = String(args.end_date || startStr).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
      return { toolOutput: { error: 'Provide start_date and optional end_date in YYYY-MM-DD format.' } };
    }
    const startDate = new Date(`${startStr}T00:00:00`);
    const endDate = new Date(`${endStr}T00:00:00`);
    const prevDay = new Date(startDate);
    prevDay.setDate(prevDay.getDate() - 1);
    const nextDay = new Date(endDate);
    nextDay.setDate(nextDay.getDate() + 1);

    const visibleEvents = getVisibleCalendarEvents({
      start: toLocalDateStr(prevDay),
      end: `${toLocalDateStr(nextDay)}T23:59:59.999Z`,
    });

    const lines: string[] = [];
    const cur = new Date(startDate);
    let safety = 0;
    while (cur <= endDate && safety < 31) {
      const iso = toLocalDateStr(cur);
      const weekday = cur.toLocaleDateString('en-US', { weekday: 'short' });
      const dayEvents = getVisibleEventsForDate(iso, visibleEvents);
      for (const ev of dayEvents) {
        lines.push(formatEventForAssistant(ev, { includeLocation: true, datePrefix: `${weekday} ${iso}` }));
      }
      cur.setDate(cur.getDate() + 1);
      safety++;
    }
    return {
      toolOutput: {
        start_date: startStr,
        end_date: endStr,
        events: lines.length ? lines : ['No events found in this date range.'],
      },
    };
  }

  if (name === 'add_shopping_items') {
    const store = String(args.store || 'Hy-Vee');
    const list = findStoreList(store);
    if (!list) return { action: { type: 'error', summary: 'No shopping lists found.' }, toolOutput: { ok: false } };

    const rawItems = Array.isArray(args.items) ? args.items : [];
    const addedNames: string[] = [];
    for (const entry of rawItems) {
      if (typeof entry === 'string' && entry.trim()) {
        db.prepare('INSERT INTO list_items (list_id, name, category) VALUES (?, ?, ?)').run(
          list.id,
          entry.trim(),
          list.is_grocery ? guessGroceryCategory(entry.trim()) : 'To Buy'
        );
        addedNames.push(entry.trim());
      } else if (entry && typeof entry === 'object') {
        const obj = entry as { name?: string; category?: string; quantity?: string };
        if (obj.name?.trim()) {
          db.prepare('INSERT INTO list_items (list_id, name, category, quantity) VALUES (?, ?, ?, ?)').run(
            list.id,
            obj.name.trim(),
            list.is_grocery ? obj.category || guessGroceryCategory(obj.name.trim()) : 'To Buy',
            obj.quantity || ''
          );
          addedNames.push(obj.name.trim());
        }
      }
    }
    const summary = `Added ${addedNames.join(', ')} to ${list.name}`;
    return {
      action: { type: 'shopping', summary },
      toolOutput: { ok: true, summary },
    };
  }

  if (name === 'add_todo') {
    const title = String(args.title || '').trim();
    if (!title) return { action: { type: 'error', summary: 'Missing task title.' }, toolOutput: { ok: false } };
    const rawMemberArg = args.member_name ? String(args.member_name).trim() : '';
    const resolvedMemberName =
      !rawMemberArg || /^(me|my|myself|i)$/i.test(rawMemberArg)
        ? geminiConfig?.speakerName || rawMemberArg
        : rawMemberArg;
    const memberId = findMemberId(resolvedMemberName || undefined);
    const dueDate = args.due_date ? String(args.due_date) : null;
    db.prepare('INSERT INTO todos (member_id, title, due_date) VALUES (?, ?, ?)').run(memberId, title, dueDate);
    const summary = `Added to-do: "${title}"${resolvedMemberName ? ` for ${resolvedMemberName}` : ''}`;
    return {
      action: { type: 'todo', summary },
      toolOutput: {
        ok: true,
        summary,
        ...(geminiConfig?.speakerName ? { current_speaker: geminiConfig.speakerName } : {}),
      },
    };
  }

  if (name === 'add_calendar_event') {
    const title = String(args.title || '').trim();
    const date = String(args.date || getTodayIso());
    const allDay = Boolean(args.all_day ?? !args.start_time);
    const startTimeStr = String(args.start_time || '09:00');
    const endTimeStr = String(args.end_time || '10:00');
    const start_time = allDay ? date : new Date(`${date}T${startTimeStr}:00`).toISOString();
    const end_time = allDay ? date : new Date(`${date}T${endTimeStr}:00`).toISOString();
    const location = String(args.location || '');
    const memberId = findMemberId(args.member_name ? String(args.member_name) : undefined);

    let googleEventId: string | null = null;
    let googleCalId: string | null = null;
    if (getGoogleStatus().connected) {
      const primaryCal = db.prepare('SELECT id FROM google_calendars WHERE selected = 1 LIMIT 1').get() as
        | { id: string }
        | undefined;
      if (primaryCal) {
        googleCalId = primaryCal.id;
        try {
          googleEventId = await pushCreateEventToGoogle({
            calendarId: googleCalId,
            title,
            location,
            start_time,
            end_time,
            all_day: allDay,
          });
        } catch {
          // keep local if push fails
        }
      }
    }

    db.prepare(
      `INSERT INTO calendar_events (google_event_id, google_calendar_id, title, location, start_time, end_time, all_day, member_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(googleEventId, googleCalId, title, location, start_time, end_time, allDay ? 1 : 0, memberId);

    const summary = `Scheduled "${title}" on ${date}${allDay ? ' (All Day)' : ` at ${startTimeStr}`}`;
    return {
      action: { type: 'calendar', summary },
      toolOutput: { ok: true, summary },
    };
  }

  if (name === 'set_dinner_meal') {
    const date = String(args.date || getTodayIso());
    const mealName = String(args.meal_name || '').trim();
    const notes = String(args.notes || '');
    if (!mealName) return { action: { type: 'error', summary: 'Missing meal name.' }, toolOutput: { ok: false } };
    db.prepare(
      `INSERT INTO meal_plan (date, meal_name, notes, ingredients_json)
       VALUES (?, ?, ?, '[]')
       ON CONFLICT(date) DO UPDATE SET meal_name = excluded.meal_name, notes = excluded.notes`
    ).run(date, mealName, notes);
    const summary = `Set dinner on ${date} to "${mealName}"`;
    return {
      action: { type: 'meal', summary },
      toolOutput: { ok: true, summary },
    };
  }

  if (name === 'set_timer') {
    const label = String(args.label || 'Kitchen Timer').trim() || 'Kitchen Timer';
    const minutes = Number(args.minutes || 0);
    const seconds = Number(args.seconds || 0);
    const totalSeconds = Math.max(1, Math.round(minutes * 60 + seconds));
    const targetTime = new Date(Date.now() + totalSeconds * 1000).toISOString();
    db.prepare('INSERT INTO timers (kind, label, duration_seconds, target_time) VALUES (?, ?, ?, ?)').run(
      'timer',
      label,
      totalSeconds,
      targetTime
    );
    const prettyDur =
      minutes >= 1 && seconds > 0
        ? `${minutes}m ${seconds}s`
        : minutes >= 1
        ? `${minutes} minute${minutes === 1 ? '' : 's'}`
        : `${totalSeconds} seconds`;
    const summary = `Started ${prettyDur} timer: "${label}"`;
    return { action: { type: 'timer', summary }, toolOutput: { ok: true, summary } };
  }

  if (name === 'set_reminder') {
    const label = String(args.label || 'Reminder').trim() || 'Reminder';
    const inMinutes = Number(args.in_minutes || 0);
    const timeOfDay = args.time_of_day ? String(args.time_of_day).trim() : '';
    let targetDate: Date;

    if (inMinutes > 0) {
      targetDate = new Date(Date.now() + inMinutes * 60 * 1000);
    } else if (/^\d{1,2}:\d{2}$/.test(timeOfDay)) {
      const [h, m] = timeOfDay.split(':').map(Number);
      targetDate = new Date();
      targetDate.setHours(h, m, 0, 0);
      if (targetDate.getTime() <= Date.now()) {
        targetDate.setDate(targetDate.getDate() + 1);
      }
    } else {
      targetDate = new Date(Date.now() + 15 * 60 * 1000);
    }

    const durationSeconds = Math.max(1, Math.round((targetDate.getTime() - Date.now()) / 1000));
    db.prepare('INSERT INTO timers (kind, label, duration_seconds, target_time) VALUES (?, ?, ?, ?)').run(
      'reminder',
      label,
      durationSeconds,
      targetDate.toISOString()
    );
    const timeLabel = targetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const summary = `Set reminder "${label}" for ${timeLabel}`;
    return { action: { type: 'reminder', summary }, toolOutput: { ok: true, summary } };
  }

  if (name === 'add_bulletin_note') {
    const title = String(args.title || 'Voice Note');
    const body = String(args.body || '').trim();
    if (!body) return { action: { type: 'error', summary: 'Missing note text.' }, toolOutput: { ok: false } };
    db.prepare('INSERT INTO bulletin_notes (title, body, author, pinned) VALUES (?, ?, ?, 1)').run(
      title,
      body,
      'Voice'
    );
    const summary = `Pinned note: "${body}"`;
    return {
      action: { type: 'bulletin', summary },
      toolOutput: { ok: true, summary },
    };
  }

  if (name === 'remember_fact') {
    const fact = String(args.fact || '').trim();
    if (!fact) return { toolOutput: { ok: false, error: 'Fact is empty' } };
    const existing = db
      .prepare('SELECT id FROM assistant_memories WHERE lower(trim(fact)) = lower(trim(?))')
      .get(fact) as { id: number } | undefined;
    if (!existing) {
      db.prepare('INSERT INTO assistant_memories (fact) VALUES (?)').run(fact);
    }
    return {
      action: { type: 'remember_fact', summary: `Remembered: ${fact}` },
      toolOutput: { ok: true, fact },
    };
  }

  if (name === 'forget_fact') {
    const query = String(args.query || '').trim();
    if (!query) return { toolOutput: { ok: false, error: 'Query is empty' } };
    const info = db
      .prepare('DELETE FROM assistant_memories WHERE lower(fact) LIKE ?')
      .run(`%${query.toLowerCase()}%`);
    return {
      action: {
        type: 'forget_fact',
        summary: info.changes > 0 ? `Forgot ${info.changes} saved memory item(s)` : 'No matching memory found',
      },
      toolOutput: { ok: true, deleted: Number(info.changes) },
    };
  }

  if (name === 'set_assistant_name') {
    const newName = String(args.name || '').trim().slice(0, 40);
    if (!newName) return { toolOutput: { ok: false, error: 'Name is empty' } };
    setSetting('assistant_name', newName);
    return {
      action: { type: 'set_assistant_name', summary: `Assistant name set to ${newName}` },
      toolOutput: { ok: true, assistantName: newName },
    };
  }

  if (name === 'end_conversation') {
    const fallbacks = [
      "See you later! I'll be right here waiting if you need anything.",
      "Take care! Just holler if you need a hand with anything.",
      "Sounds good—I'm here whenever you need me!",
      "Catch you later! Have a wonderful rest of your day.",
      "Anytime! Just give me a shout if you need anything else.",
    ];
    const farewell =
      String(args.farewell || '').trim() ||
      fallbacks[Math.floor(Math.random() * fallbacks.length)];
    return {
      action: { type: 'end_conversation', summary: farewell },
      toolOutput: { ok: true, ended: true, farewell },
    };
  }

  if (name === 'sonos_play_favorite') {
    const favQuery = String(args.favorite_name || '').trim().toLowerCase();
    const rawRooms = Array.isArray(args.room_names)
      ? args.room_names.map((r) => String(r).trim()).filter(Boolean)
      : args.room_names
      ? [String(args.room_names).trim()]
      : [];

    const [devices, favorites] = await Promise.all([
      discoverSonosDevices(),
      getSonosFavorites(),
    ]);
    if (devices.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos speakers found on the network' } };
    }
    if (favorites.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos Favorites found' } };
    }

    const fav =
      favorites.find((f) => f.title.toLowerCase() === favQuery) ||
      favorites.find((f) => f.title.toLowerCase().includes(favQuery)) ||
      favorites.find((f) => favQuery.split(/\s+/).some((w) => w.length > 2 && f.title.toLowerCase().includes(w)));
    if (!fav) {
      return {
        toolOutput: {
          ok: false,
          error: `Could not find "${args.favorite_name}" in Sonos Favorites. Available: ${favorites.map((f) => f.title).join(', ')}`,
        },
      };
    }

    const wantsAll =
      rawRooms.length === 0 ||
      rawRooms.some((r) => /everywhere|all|whole\s*house|house/i.test(r));
    const matchedDevices = wantsAll
      ? devices
      : devices.filter((d) =>
          rawRooms.some((rn) => d.name.toLowerCase().includes(rn.toLowerCase()) || rn.toLowerCase().includes(d.name.toLowerCase()))
        );
    const targetDevices = matchedDevices.length > 0 ? matchedDevices : devices;
    const coordinatorIp = targetDevices[0].ip;
    const roomIps = targetDevices.map((d) => d.ip);

    await playSonosFavorite({
      coordinatorIp,
      uri: fav.uri,
      metadata: fav.metadata,
      roomIps,
    });
    const targetDesc = wantsAll || targetDevices.length === devices.length
      ? 'Everywhere'
      : targetDevices.map((d) => d.name).join(' and ');
    const summary = `Playing "${fav.title}" on ${targetDesc}`;
    return {
      action: { type: 'sonos', summary },
      toolOutput: { ok: true, summary, favorite: fav.title, rooms: targetDesc },
    };
  }

  if (name === 'sonos_control') {
    const action = String(args.action || '').trim().toLowerCase() as 'play' | 'pause' | 'stop' | 'next' | 'previous';
    const roomName = String(args.room_name || '').trim().toLowerCase();
    const status = await getSonosStatus();
    if (status.rooms.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos speakers found' } };
    }

    const isAll = !roomName || /everywhere|all|house/i.test(roomName);
    const targets = isAll
      ? Array.from(new Set(status.rooms.map((r) => r.coordinatorIp)))
      : Array.from(
          new Set(
            status.rooms
              .filter((r) => r.name.toLowerCase().includes(roomName) || roomName.includes(r.name.toLowerCase()))
              .map((r) => r.coordinatorIp)
          )
        );
    if (targets.length === 0) {
      return { toolOutput: { ok: false, error: `Room "${args.room_name}" not found` } };
    }
    await Promise.all(targets.map((ip) => controlTransport(ip, action).catch(() => {})));
    const summary = `${action[0].toUpperCase() + action.slice(1)} Sonos (${isAll ? 'all rooms' : args.room_name})`;
    return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
  }

  if (name === 'sonos_volume') {
    const roomName = String(args.room_name || '').trim().toLowerCase();
    const status = await getSonosStatus();
    if (status.rooms.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos speakers found' } };
    }
    const isAll = !roomName || /everywhere|all|house/i.test(roomName);
    const matched = isAll
      ? status.rooms
      : status.rooms.filter((r) => r.name.toLowerCase().includes(roomName) || roomName.includes(r.name.toLowerCase()));
    if (matched.length === 0) {
      return { toolOutput: { ok: false, error: `Room "${args.room_name}" not found` } };
    }

    const absVol = args.volume !== undefined ? Number(args.volume) : undefined;
    const delta = args.delta !== undefined ? Number(args.delta) : undefined;
    const muted = args.muted !== undefined ? Boolean(args.muted) : undefined;

    await Promise.all(
      matched.map((r) => {
        const nextVol =
          absVol !== undefined
            ? Math.max(0, Math.min(100, Math.round(absVol)))
            : delta !== undefined
            ? Math.max(0, Math.min(100, Math.round(r.volume + delta)))
            : undefined;
        return setRoomVolume(r.ip, { volume: nextVol, muted });
      })
    );
    const targetDesc = isAll ? 'all speakers' : matched.map((r) => r.name).join(' and ');
    const summary =
      muted !== undefined
        ? `${muted ? 'Muted' : 'Unmuted'} ${targetDesc}`
        : absVol !== undefined
        ? `Set ${targetDesc} volume to ${Math.round(absVol)}%`
        : `Adjusted ${targetDesc} volume`;
    return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
  }

  if (name === 'sonos_group') {
    const action = String(args.action || 'group').trim().toLowerCase();
    const rawRooms = Array.isArray(args.room_names) ? args.room_names.map((r) => String(r).trim()) : [];
    const devices = await discoverSonosDevices();
    if (devices.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos speakers found' } };
    }
    if (action === 'group_all') {
      await groupRooms(devices[0].ip, devices.slice(1).map((d) => d.ip));
      const summary = 'Grouped all Sonos speakers together';
      return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
    }
    const matched = devices.filter((d) =>
      rawRooms.some((rn) => d.name.toLowerCase().includes(rn.toLowerCase()) || rn.toLowerCase().includes(d.name.toLowerCase()))
    );
    if (action === 'ungroup') {
      if (matched.length === 0) return { toolOutput: { ok: false, error: 'Specify which room to ungroup' } };
      await Promise.all(matched.map((d) => ungroupRoom(d.ip)));
      const summary = `Ungrouped ${matched.map((d) => d.name).join(' and ')}`;
      return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
    }
    if (matched.length < 2) {
      return { toolOutput: { ok: false, error: 'Need at least 2 rooms to group together' } };
    }
    await groupRooms(matched[0].ip, matched.slice(1).map((d) => d.ip));
    const summary = `Grouped ${matched.map((d) => d.name).join(' + ')}`;
    return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
  }

  if (name === 'sonos_search_and_play_spotify') {
    const query = String(args.query || '').trim();
    const kind = String(args.kind || 'auto').trim().toLowerCase();
    const rawRooms = Array.isArray(args.room_names)
      ? args.room_names.map((r) => String(r).trim()).filter(Boolean)
      : args.room_names
      ? [String(args.room_names).trim()]
      : [];
    if (!query) return { toolOutput: { ok: false, error: 'Search query is required' } };

    const [devices, results] = await Promise.all([
      discoverSonosDevices(),
      searchSpotify(query),
    ]);
    if (devices.length === 0) {
      return { toolOutput: { ok: false, error: 'No Sonos speakers found' } };
    }

    const picked =
      kind === 'playlist'
        ? results.playlists[0] || results.tracks[0] || results.albums[0]
        : kind === 'album'
        ? results.albums[0] || results.tracks[0] || results.playlists[0]
        : results.tracks[0] || results.playlists[0] || results.albums[0];

    if (!picked) {
      return { toolOutput: { ok: false, error: `No Spotify results found for "${query}"` } };
    }

    const wantsAll =
      rawRooms.length === 0 ||
      rawRooms.some((r) => /everywhere|all|whole\s*house|house/i.test(r));
    const matchedDevices = wantsAll
      ? devices
      : devices.filter((d) =>
          rawRooms.some(
            (rn) =>
              d.name.toLowerCase().includes(rn.toLowerCase()) ||
              rn.toLowerCase().includes(d.name.toLowerCase())
          )
        );
    const targetDevices = matchedDevices.length > 0 ? matchedDevices : devices;
    const coordinatorIp = targetDevices[0].ip;
    const roomIps = targetDevices.map((d) => d.ip);

    await playSpotifyUri({
      coordinatorIp,
      spotifyUri: picked.uri,
      title: picked.title,
      roomIps,
    });
    const targetDesc =
      wantsAll || targetDevices.length === devices.length
        ? 'Everywhere'
        : targetDevices.map((d) => d.name).join(' and ');
    const summary = `Playing "${picked.title}" (${picked.subtitle}) from Spotify on ${targetDesc}`;
    return { action: { type: 'sonos', summary }, toolOutput: { ok: true, summary } };
  }

  return { toolOutput: { error: `Unknown action: ${name}` } };
}

export async function buildHubContext(): Promise<string> {
  const today = getTodayIso();
  const in7DaysDate = new Date();
  in7DaysDate.setDate(in7DaysDate.getDate() + 7);
  const in7DaysIso = toLocalDateStr(in7DaysDate);

  const prevDayDate = new Date();
  prevDayDate.setDate(prevDayDate.getDate() - 1);
  const in15DaysDate = new Date();
  in15DaysDate.setDate(in15DaysDate.getDate() + 15);

  const nowStr = new Date().toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  const hubName = getSetting('hub_name', 'Our Family Hub');
  const assistantName = getSetting('assistant_name', '').trim();
  const members = db
    .prepare('SELECT name, aliases FROM family_members ORDER BY sort_order ASC, id ASC')
    .all() as { name: string; aliases?: string }[];
  const stores = db.prepare('SELECT id, name FROM custom_lists ORDER BY sort_order ASC').all() as { id: number; name: string }[];

  // Pull the exact same filtered, deduplicated, and formatted events shown on the Calendar page
  const visibleEvents = getVisibleCalendarEvents({
    start: toLocalDateStr(prevDayDate),
    end: `${toLocalDateStr(in15DaysDate)}T23:59:59.999Z`,
  });

  const todayEvents = getVisibleEventsForDate(today, visibleEvents);
  const todayEventLines = todayEvents.map((e) => formatEventForAssistant(e, { includeLocation: true }));

  const laterEventLines: string[] = [];
  for (let offset = 1; offset <= 14; offset++) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const iso = toLocalDateStr(d);
    const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
    const dayEvents = getVisibleEventsForDate(iso, visibleEvents);
    for (const ev of dayEvents) {
      laterEventLines.push(
        formatEventForAssistant(ev, { includeLocation: true, datePrefix: `${weekday} ${iso}` })
      );
    }
  }

  const mealRows = db
    .prepare('SELECT date, meal_name FROM meal_plan WHERE date >= ? AND date <= ? ORDER BY date ASC')
    .all(today, in7DaysIso) as { date: string; meal_name: string }[];
  const tonightMeal = mealRows.find((m) => m.date === today);

  const countdownRows = db
    .prepare('SELECT title, target_date, end_date FROM countdowns ORDER BY target_date ASC')
    .all() as { title: string; target_date: string; end_date: string }[];

  const bulletinRows = db
    .prepare('SELECT title, body, author FROM bulletin_notes ORDER BY pinned DESC, id DESC LIMIT 10')
    .all() as { title: string; body: string; author: string }[];

  const listItems = db
    .prepare(
      `SELECT cl.name as list_name, li.name as item_name, li.quantity
       FROM list_items li
       JOIN custom_lists cl ON cl.id = li.list_id
       WHERE li.checked = 0
       ORDER BY cl.sort_order ASC, li.id DESC
       LIMIT 60`
    )
    .all() as { list_name: string; item_name: string; quantity: string }[];
  const itemsByList = new Map<string, string[]>();
  for (const row of listItems) {
    const arr = itemsByList.get(row.list_name) || [];
    arr.push(row.quantity ? `${row.quantity} ${row.item_name}` : row.item_name);
    itemsByList.set(row.list_name, arr);
  }

  const puzzleSolves = db
    .prepare(
      `SELECT kind, solver_name, solve_seconds, mistakes, hints_used
       FROM puzzle_solves
       WHERE date_key = ?
       ORDER BY kind ASC, mistakes ASC, hints_used ASC, solve_seconds ASC`
    )
    .all(today) as {
      kind: string;
      solver_name: string;
      solve_seconds: number | null;
      mistakes: number | null;
      hints_used: number | null;
    }[];

  const activeTimerRows = db
    .prepare('SELECT label, target_time, paused_remaining_seconds FROM timers WHERE dismissed = 0 ORDER BY id DESC LIMIT 10')
    .all() as { label: string; target_time: string; paused_remaining_seconds: number | null }[];
  const activeTimerLines = activeTimerRows
    .map((t) => {
      if (t.paused_remaining_seconds != null) {
        const mins = Math.floor(t.paused_remaining_seconds / 60);
        const secs = t.paused_remaining_seconds % 60;
        return `${t.label} (paused, ${mins}m ${secs}s left)`;
      }
      const remSec = Math.max(0, Math.round((new Date(t.target_time).getTime() - Date.now()) / 1000));
      const mins = Math.floor(remSec / 60);
      const secs = remSec % 60;
      return remSec > 0 ? `${t.label} (${mins}m ${secs}s left)` : `${t.label} (ringing/done)`;
    });

  const recentRhlRows = db
    .prepare(
      "SELECT home_team, away_team, home_score, away_score, note, updated_at FROM bubble_hockey_games WHERE status = 'final' ORDER BY updated_at DESC, id DESC LIMIT 5"
    )
    .all() as {
    home_team: string;
    away_team: string;
    home_score: number;
    away_score: number;
    note: string;
    updated_at: string;
  }[];
  const rhlHistoryLines = recentRhlRows.map((g) => {
    const dt = g.updated_at
      ? new Date(g.updated_at.includes('T') ? g.updated_at : `${g.updated_at.replace(' ', 'T')}Z`).toLocaleDateString(
          'en-US',
          { month: 'short', day: 'numeric' }
        )
      : '';
    return `${dt ? `${dt}: ` : ''}${g.home_team} ${g.home_score} - ${g.away_team} ${g.away_score}${g.note ? ` (${g.note})` : ''}`;
  });

  const activeTrip = db.prepare('SELECT name, resort, start_date FROM disney_trips WHERE is_active = 1 LIMIT 1').get() as
    | { name: string; resort: string; start_date: string }
    | undefined;
  const memories = db
    .prepare('SELECT fact FROM assistant_memories ORDER BY id DESC LIMIT 40')
    .all() as { fact: string }[];
  const openTodos = db
    .prepare(
      `SELECT t.title, t.due_date, t.priority, fm.name as member_name
       FROM todos t
       LEFT JOIN family_members fm ON fm.id = t.member_id
       WHERE t.completed = 0
       ORDER BY t.due_date IS NULL ASC, t.due_date ASC, t.id DESC
       LIMIT 40`
    )
    .all() as { title: string; due_date: string | null; priority: string; member_name: string | null }[];
  const todoLines = openTodos.map((t) => {
    const who = t.member_name || 'Unassigned';
    const due = t.due_date ? ` (due ${t.due_date})` : '';
    return `[${who}] ${t.title}${due}`;
  });

  const [weather, sports, sonos] = await Promise.all([
    getWeather().catch(() => null),
    getSportsStatuses().catch(() => []),
    getSonosStatus().catch(() => null),
  ]);

  const weatherLine = weather
    ? `${weather.city}: ${Math.round(weather.temperature)}°F (${weather.description}), Today H:${Math.round(weather.high)}° L:${Math.round(weather.low)}°; Forecast: ${(weather.daily || []).slice(0, 5).map((d) => `${d.date} ${d.description} ${Math.round(d.high)}°/${Math.round(d.low)}°`).join(', ')}`
    : 'Unavailable';

  const sportsLines = sports.map((s) => {
    const parts: string[] = [s.shortName];
    if (s.statusType === 'live' && s.liveLine) parts.push(`LIVE: ${s.liveLine}`);
    if (s.lastScore) parts.push(`Last: ${s.lastScore}${s.lastDetail ? ` (${s.lastDetail})` : ''}`);
    if (s.nextGame) parts.push(`Next: ${s.nextGame}${s.nextDetail ? ` (${s.nextDetail})` : ''}`);
    return parts.join(' | ');
  });

  return [
    `Hub Name: ${hubName}`,
    ...(assistantName ? [`Your Name: ${assistantName}`] : []),
    `Current Local Date/Time: ${nowStr} (ISO date: ${today}, ignore UTC — TODAY is ${today})`,
    `Family Members (use each person's primary default name for to-dos and addressing them; understand their aliases when anyone asks about them): ${
      members
        .map((m) => {
          const al = String(m.aliases || '').trim();
          return al ? `${m.name} (aliases: ${al})` : m.name;
        })
        .join(', ') || 'None added yet'
    }`,
    `Weather & Forecast: ${weatherLine}`,
    `Today's Events: ${todayEventLines.length ? todayEventLines.join('; ') : 'None'}`,
    `Upcoming Events (Next 14 Days): ${laterEventLines.length ? laterEventLines.join('; ') : 'None'}`,
    `Countdowns: ${countdownRows.length ? countdownRows.map((c) => `${c.title} (${c.target_date}${c.end_date ? ` to ${c.end_date}` : ''})`).join('; ') : 'None'}`,
    `Open To-Dos: ${todoLines.length ? todoLines.join('; ') : 'None'}`,
    `Shopping Stores: ${stores.map((s) => s.name).join(', ')}`,
    `Active Shopping / List Items: ${
      itemsByList.size > 0
        ? Array.from(itemsByList.entries())
            .map(([listName, items]) => `${listName}: ${items.join(', ')}`)
            .join(' | ')
        : 'None'
    }`,
    `Tonight's Dinner: ${tonightMeal ? tonightMeal.meal_name : 'Not planned yet'}`,
    `Weekly Meal Plan: ${mealRows.length ? mealRows.map((m) => `${m.date}: ${m.meal_name}`).join('; ') : 'None planned'}`,
    `Bulletin Board Notes: ${bulletinRows.length ? bulletinRows.map((b) => `${b.title ? `${b.title}: ` : ''}${b.body}${b.author ? ` (${b.author})` : ''}`).join(' | ') : 'None'}`,
    `Today's Puzzle Solvers: ${puzzleSolves.length ? puzzleSolves.map((p) => `${p.kind}: ${p.solver_name} (${p.solve_seconds ?? '?'}s, ${p.kind === 'connections' ? `${p.mistakes ?? 0} mistakes` : `${p.hints_used ?? 0} hints`})`).join('; ') : 'None yet today'}`,
    `Active Kitchen Timers: ${activeTimerLines.length ? activeTimerLines.join('; ') : 'None running'}`,
    `Reinsvold Hockey League (Last 5 Games): ${rhlHistoryLines.length ? rhlHistoryLines.join(' ; ') : 'No games recorded'}`,
    `Sports & Reinsvold Hockey League: ${sportsLines.join(' ; ') || 'Unavailable'}`,
    `Sonos Speakers: ${sonos?.rooms.length ? sonos.rooms.map((r) => `${r.name} (${r.transportState}, vol ${r.volume}%${r.trackTitle ? `, playing ${r.trackTitle}` : ''})`).join('; ') : 'None found'}`,
    `Sonos Favorites: ${sonos?.favorites.length ? sonos.favorites.map((f) => `${f.title} [${f.serviceLabel}]`).join(', ') : 'None'}`,
    `Next Disney Trip: ${activeTrip ? `${activeTrip.name} (${activeTrip.resort}) starting ${activeTrip.start_date}` : 'Not set yet'}`,
    ...(memories.length > 0
      ? [`Saved Family Memories:\n${memories.map((m) => `- ${m.fact}`).join('\n')}`]
      : []),
  ].join('\n');
}

export const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'control_screen',
        description:
          'Navigate or control what is displayed on the Family Hub screen (tabs, calendar day/week/month view, photo frame, Gazette newspaper, night sleep clock, morning brief, weather radar, or photo frame playback controls).',
        parameters: {
          type: 'OBJECT',
          properties: {
            screen: {
              type: 'STRING',
              description:
                'Target screen or photo control: overview, calendar, calendar_day, calendar_week, calendar_month, todos, meals, shopping, disney, draw, puzzles, sonos, settings, photos, newspaper, sleep, morning_brief, weather, next_photo, prev_photo, pause_photos, resume_photos, or hide_photo.',
            },
          },
          required: ['screen'],
        },
      },
      {
        name: 'lookup_calendar_dates',
        description:
          'Look up filtered Family Hub / Google Calendar events for any specific date or date range (up to 31 days), including dates more than 14 days in the future or in the past.',
        parameters: {
          type: 'OBJECT',
          properties: {
            start_date: { type: 'STRING', description: 'Start date in YYYY-MM-DD format.' },
            end_date: {
              type: 'STRING',
              description: 'Optional end date in YYYY-MM-DD format (defaults to start_date).',
            },
          },
          required: ['start_date'],
        },
      },
      {
        name: 'web_search',
        description:
          'Search live news and web information for current events, sports scores/rankings (e.g. College Football Playoff, NFL, NBA), recent news, or up-to-date facts.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: {
              type: 'STRING',
              description: 'Concise search query for current news or facts.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'add_shopping_items',
        description: 'Add one or more items to a family shopping store list (e.g. Hy-Vee, Target, Menards, Costco).',
        parameters: {
          type: 'OBJECT',
          properties: {
            store: {
              type: 'STRING',
              description: 'Store name such as Hy-Vee, Target, Menards, or Costco. Defaults to Hy-Vee for groceries.',
            },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING' },
                  category: {
                    type: 'STRING',
                    description: 'For groceries: Produce, Dairy, Meat & Deli, Bakery, Pantry, Frozen, Household, or Other.',
                  },
                  quantity: { type: 'STRING' },
                },
                required: ['name'],
              },
            },
          },
          required: ['store', 'items'],
        },
      },
      {
        name: 'add_todo',
        description:
          'ONLY call when the user explicitly asks to ADD or CREATE a new task/to-do. NEVER call this when the user is asking what is on a to-do list.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            member_name: { type: 'STRING', description: 'Optional family member name; omit for Household.' },
            due_date: { type: 'STRING', description: 'Optional YYYY-MM-DD date.' },
          },
          required: ['title'],
        },
      },
      {
        name: 'add_calendar_event',
        description: 'Schedule an event on the Family Calendar.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            date: { type: 'STRING', description: 'YYYY-MM-DD date.' },
            start_time: { type: 'STRING', description: '24-hour HH:MM time (omit for all-day).' },
            end_time: { type: 'STRING', description: '24-hour HH:MM time.' },
            all_day: { type: 'BOOLEAN' },
            member_name: { type: 'STRING' },
            location: { type: 'STRING' },
          },
          required: ['title', 'date'],
        },
      },
      {
        name: 'set_dinner_meal',
        description: 'Set dinner for a specific date on the Weekly Meal Plan.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date: { type: 'STRING', description: 'YYYY-MM-DD date.' },
            meal_name: { type: 'STRING' },
            notes: { type: 'STRING' },
          },
          required: ['date', 'meal_name'],
        },
      },
      {
        name: 'remember_fact',
        description:
          'Save a long-term family fact, preference, or detail to permanent memory when the user says "remember that..." or shares something to recall in future conversations.',
        parameters: {
          type: 'OBJECT',
          properties: {
            fact: { type: 'STRING', description: 'Concise, clear statement of the fact to remember.' },
          },
          required: ['fact'],
        },
      },
      {
        name: 'forget_fact',
        description: 'Delete a previously saved family memory matching a keyword when the user asks to forget it.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: 'Keyword or phrase to match against saved memories.' },
          },
          required: ['query'],
        },
      },
      {
        name: 'set_assistant_name',
        description:
          'Set or update the assistant’s own name when the user tells the assistant its name (e.g. "Your name is Clara" or "Call yourself Pippa").',
        parameters: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING', description: 'The new name for the assistant.' },
          },
          required: ['name'],
        },
      },
      {
        name: 'end_conversation',
        description:
          'Call this whenever the user signals they are finished talking or says any farewell—such as goodbye, bye, see you later, that is enough for now, I am good, all done, thanks, or talk to you later.',
        parameters: {
          type: 'OBJECT',
          properties: {
            farewell: {
              type: 'STRING',
              description:
                'A warm, natural, spontaneous spoken sign-off (never say "Ended voice conversation"), e.g. "See you later! I\'ll be here waiting if you need anything." or "Take care, just holler if you need me!"',
            },
          },
          required: ['farewell'],
        },
      },
      {
        name: 'set_timer',
        description: 'Start a kitchen countdown timer for a number of minutes and/or seconds.',
        parameters: {
          type: 'OBJECT',
          properties: {
            label: { type: 'STRING', description: 'Short label like Pizza, Pasta, Oven, or Laundry.' },
            minutes: { type: 'NUMBER', description: 'Number of minutes.' },
            seconds: { type: 'NUMBER', description: 'Optional extra seconds.' },
          },
          required: ['label'],
        },
      },
      {
        name: 'set_reminder',
        description: 'Set a short-term timed reminder either in X minutes or at a specific 24-hour time today (HH:MM).',
        parameters: {
          type: 'OBJECT',
          properties: {
            label: { type: 'STRING', description: 'What to remind the family about.' },
            in_minutes: { type: 'NUMBER', description: 'Minutes from now (e.g. 20 for "in 20 minutes").' },
            time_of_day: { type: 'STRING', description: 'Optional 24-hour HH:MM time (e.g. "16:30" for 4:30 PM).' },
          },
          required: ['label'],
        },
      },
      {
        name: 'add_bulletin_note',
        description: 'Pin a family note or reminder to the Home Bulletin Board.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            body: { type: 'STRING' },
          },
          required: ['body'],
        },
      },
      {
        name: 'sonos_play_favorite',
        description:
          'Play a saved Sonos Favorite on one or more Sonos speakers or Everywhere.',
        parameters: {
          type: 'OBJECT',
          properties: {
            favorite_name: {
              type: 'STRING',
              description: 'Name of the Sonos Favorite / Spotify playlist / radio station (e.g. "Reinsvold Christmas", "Disney Long Run", "2000s Country").',
            },
            room_names: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'Room name(s) such as ["Kitchen"], ["Kitchen", "Foyer"], or ["everywhere"]. Omit or use ["everywhere"] for all rooms.',
            },
          },
          required: ['favorite_name'],
        },
      },
      {
        name: 'sonos_search_and_play_spotify',
        description:
          'Search all of Spotify for any song, artist, album, or playlist (that is not in Sonos Favorites) and play it on Sonos speakers.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: 'Song, artist, album, or playlist search query.' },
            kind: { type: 'STRING', description: 'Optional: track, playlist, album, or auto.' },
            room_names: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'Room name(s) such as ["Kitchen"] or ["everywhere"].',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'sonos_control',
        description: 'Control Sonos playback: play, pause, stop, next track, or previous track.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'One of: play, pause, stop, next, previous.' },
            room_name: { type: 'STRING', description: 'Optional room name (e.g. Kitchen, Foyer, Pool), or omit for all rooms.' },
          },
          required: ['action'],
        },
      },
      {
        name: 'sonos_volume',
        description: 'Set or adjust volume, or mute/unmute Sonos speaker(s).',
        parameters: {
          type: 'OBJECT',
          properties: {
            room_name: { type: 'STRING', description: 'Optional room name (e.g. Kitchen, Pool), or omit for all speakers.' },
            volume: { type: 'NUMBER', description: 'Exact volume 0-100 (e.g. 25).' },
            delta: { type: 'NUMBER', description: 'Relative volume change (e.g. +10 for louder, -10 for quieter).' },
            muted: { type: 'BOOLEAN', description: 'True to mute, false to unmute.' },
          },
        },
      },
      {
        name: 'sonos_group',
        description: 'Group or ungroup Sonos speakers.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'One of: group, ungroup, group_all.' },
            room_names: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Rooms to group or ungroup.' },
          },
          required: ['action'],
        },
      },
    ],
  },
];

// Built-in plain-English fallback so basic voice/text commands work even before Gemini API key is added
async function localFallback(prompt: string): Promise<AssistantResponse> {
  const cleanedPrompt = prompt
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+(?:please|thanks|thank you)$/i, '')
    .trim();
  const lower = cleanedPrompt.toLowerCase();
  const actions: AssistantActionResult[] = [];

  const storePattern =
    /(?:hy\s*-?\s*vee'?s?|hy\s*-?\s*v'?s?|high\s*-?\s*vee'?s?|high\s*-?\s*v'?s?|hi\s*-?\s*vee'?s?|hi\s*-?\s*v'?s?|ivy'?s?|target'?s?|menards?'?s?|minards?'?s?|costco'?s?|grocery|groceries|shopping)/i;

  const parseItems = (raw: string) =>
    raw
      .replace(/\s+(?:to|on|onto|at|from|for)\s+(?:the\s+|my\s+|our\s+|a\s+)?.*?(?:list|store)$/i, '')
      .split(/,|\band\b/i)
      .map((s) => s.replace(/^(?:some|a|an)\s+/i, '').trim())
      .filter(Boolean);

  // 1. Shopping command with explicit store:
  // Handles: "add milk and eggs to the Hy-Vee shopping list", "add milk to the Hy-Vee list",
  // "put paper towels on our Target list", "we need mulch from Menards", "buy batteries on Amazon"
  const shopWithStore = cleanedPrompt.match(
    new RegExp(
      `^(?:please\\s+|can you\\s+|could you\\s+|hey\\s+)?(?:add|put|buy|we need|i need|need|get)\\s+(.+?)\\s+(?:to|on|onto|at|from|for)\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+)?(${storePattern.source})(?:\\s+(?:shopping|grocery|store))?(?:\\s+list)?$`,
      'i'
    )
  );

  if (shopWithStore) {
    const rawItems = parseItems(shopWithStore[1]);
    const store = normalizeStoreQuery(shopWithStore[2]);
    if (rawItems.length > 0) {
      const { action } = await executeToolCall('add_shopping_items', {
        store,
        items: rawItems.map((name) => ({ name, category: guessGroceryCategory(name) })),
      });
      if (action) actions.push(action);
      return {
        reply: `Got it! ${action?.summary || 'Added!'}.`,
        actions,
        usedGemini: false,
      };
    }
  }

  // 2. Store-first phrasing: "on Hy-Vee add milk and bread" / "Hy-Vee list: milk and eggs"
  const storeFirst = cleanedPrompt.match(
    new RegExp(
      `^(?:on|to|for)?\\s*(?:the\\s+|my\\s+|our\\s+)?(${storePattern.source})(?:\\s+(?:shopping|grocery|store))?(?:\\s+list)?\\s*(?:add|put|:)\\s+(.+)$`,
      'i'
    )
  );
  if (storeFirst) {
    const rawItems = parseItems(storeFirst[2]);
    const store = normalizeStoreQuery(storeFirst[1]);
    if (rawItems.length > 0) {
      const { action } = await executeToolCall('add_shopping_items', {
        store,
        items: rawItems.map((name) => ({ name, category: guessGroceryCategory(name) })),
      });
      if (action) actions.push(action);
      return {
        reply: `Got it! ${action?.summary || 'Added!'}.`,
        actions,
        usedGemini: false,
      };
    }
  }

  // 3. To-do command: "remind me to..." or "add to-do..."
  const todoMatch = cleanedPrompt.match(
    /^(?:please\s+)?(?:remind (?:me|us) to|add (?:a )?to-?do:?|add (?:a )?task:?)\s+(.+)/i
  );
  if (todoMatch) {
    const { action } = await executeToolCall('add_todo', { title: todoMatch[1].trim() });
    if (action) actions.push(action);
    return {
      reply: `Done! ${action?.summary || 'Added!'}.`,
      actions,
      usedGemini: false,
    };
  }

  // 4. Note command: "add a note ..."
  const noteMatch = cleanedPrompt.match(/^(?:please\s+)?(?:add (?:a )?note:?|pin (?:a )?note:?)\s+(.+)/i);
  if (noteMatch) {
    const { action } = await executeToolCall('add_bulletin_note', { title: 'Family Note', body: noteMatch[1].trim() });
    if (action) actions.push(action);
    return {
      reply: `Pinned! ${action?.summary || 'Pinned!'}.`,
      actions,
      usedGemini: false,
    };
  }

  // 5. Simple "add <items>" with no store named -> default to Hy-Vee (stripping any trailing "to the ... list")
  const simpleAdd = cleanedPrompt.match(/^(?:please\s+|can you\s+)?(?:add|we need|i need|buy)\s+(.+)$/i);
  if (simpleAdd && !/\b(event|meeting|appointment|calendar|dinner|note|task|to-?do)\b/i.test(simpleAdd[1])) {
    const rawItems = parseItems(simpleAdd[1]);
    if (rawItems.length > 0) {
      const { action } = await executeToolCall('add_shopping_items', {
        store: 'Hy-Vee',
        items: rawItems.map((name) => ({ name, category: guessGroceryCategory(name) })),
      });
      if (action) actions.push(action);
      return {
        reply: `Got it! ${action?.summary || 'Added!'}.`,
        actions,
        usedGemini: false,
      };
    }
  }

  if (lower.includes('dinner')) {
    const today = getTodayIso();
    const meal = db.prepare('SELECT meal_name FROM meal_plan WHERE date = ?').get(today) as
      | { meal_name: string }
      | undefined;
    return {
      reply: meal ? `Tonight’s dinner is ${meal.meal_name}!` : 'Nothing is planned for dinner tonight yet.',
      actions: [],
      usedGemini: false,
    };
  }

  return {
    reply:
      'I didn’t catch a store or action in that phrase. Try "Add milk and eggs to the Hy-Vee list" or "Remind me to call the dentist" — or add a free Google Gemini API key in Settings for full conversational understanding!',
    actions: [],
    usedGemini: false,
  };
}

async function callGeminiWithFallback(
  apiKey: string,
  primaryModel: string,
  body: Record<string, unknown>,
  timeoutMs = 8000
): Promise<{
  modelUsed: string;
  json: {
    candidates?: {
      content?: {
        parts?: {
          text?: string;
          functionCall?: { name: string; args?: Record<string, unknown> };
        }[];
      };
    }[];
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };
}> {
  const candidates = Array.from(
    new Set([primaryModel, 'gemini-flash-lite-latest', 'gemini-flash-latest'])
  );

  let lastErr = 'Gemini is temporarily busy.';

  for (const model of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const bodyWithFastConfig = {
      ...body,
      generationConfig: {
        ...(typeof body.generationConfig === 'object' && body.generationConfig !== null
          ? (body.generationConfig as Record<string, unknown>)
          : {}),
        thinkingConfig: { thinkingBudget: 0 },
      },
    };
    try {
      let res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyWithFastConfig),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 400) {
        // Some model aliases may not support thinkingConfig; retry once without it
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      }
      if (res.ok) {
        const parsedJson = (await res.json()) as {
          candidates?: {
            content?: {
              parts?: {
                text?: string;
                functionCall?: { name: string; args?: Record<string, unknown> };
              }[];
            };
          }[];
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        };
        const usedSearch = Array.isArray(body.tools) && body.tools.some((t: unknown) => Boolean((t as { google_search?: unknown })?.google_search));
        recordGeminiUsage({
          inputTokens: parsedJson.usageMetadata?.promptTokenCount,
          outputTokens: parsedJson.usageMetadata?.candidatesTokenCount,
          usedSearch,
        });
        return {
          modelUsed: model,
          json: parsedJson,
        };
      }
      const errText = await res.text();
      lastErr = `Gemini API error (${res.status}): ${errText.slice(0, 200)}`;
      if (res.status === 404 || res.status === 429 || res.status === 503) {
        continue;
      }
      throw new Error(lastErr);
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'Request timed out';
      // Timeout or transient network error -> immediately try next fast model
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        continue;
      }
      if (lastErr.includes('Gemini API error (400)') || lastErr.includes('Gemini API error (401)') || lastErr.includes('Gemini API error (403)')) {
        throw err;
      }
    }
  }

  throw new Error(lastErr);
}

async function runGeminiConversation(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userParts: Record<string, unknown>[],
  historyUserLabel?: string,
  grandkidMode = false
): Promise<AssistantResponse> {
  const contents: Record<string, unknown>[] = [
    ...getRecentHistoryContents(),
    { role: 'user', parts: userParts },
  ];
  const actions: AssistantActionResult[] = [];
  let activeModel = model;

  for (let turn = 0; turn < 4; turn++) {
    const body = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: GEMINI_TOOLS,
    };

    const { json, modelUsed } = await callGeminiWithFallback(apiKey, activeModel, body);
    activeModel = modelUsed;
    const modelContent = json.candidates?.[0]?.content;
    const parts = modelContent?.parts || [];
    const functionCalls = parts.filter((p) => p.functionCall?.name);
    const texts = parts.filter((p) => p.text).map((p) => p.text!);

    if (functionCalls.length === 0) {
      const replyText =
        texts.join(' ').trim() ||
        (actions.length > 0 ? `All set! ${actions.map((a) => a.summary).join('. ')}.` : 'Sorry, I could not find an answer to that.');
      if (historyUserLabel) recordConversationTurn(historyUserLabel, replyText);
      return {
        reply: replyText,
        actions,
        usedGemini: true,
      };
    }

    const functionResponses: Record<string, unknown>[] = [];
    let needsFollowup = false;

    for (const fc of functionCalls) {
      const name = fc.functionCall!.name;
      const args = fc.functionCall!.args || {};
      const { action, toolOutput } = await executeToolCall(name, args, {
        apiKey,
        model: activeModel,
        grandkidMode,
      });
      if (action) actions.push(action);
      if (name === 'web_search' || name === 'lookup_calendar_dates' || Boolean(toolOutput?.blocked)) {
        needsFollowup = true;
      }
      functionResponses.push({
        functionResponse: {
          name,
          response: toolOutput,
        },
      });
    }

    // If Gemini only executed local hub actions (shopping/todo/etc.), return immediately for max speed!
    if (!needsFollowup) {
      const endAct = actions.find((a) => a.type === 'end_conversation');
      const reply =
        texts.join(' ').trim() ||
        (actions.length === 1 && endAct
          ? endAct.summary
          : actions.length > 0
          ? `All set! ${actions.map((a) => a.summary).join('. ')}.`
          : 'Done!');
      return {
        reply,
        actions,
        usedGemini: true,
        endConversation: Boolean(endAct),
      };
    }

    // Feed live web search results back to Gemini so it can answer the user's question!
    contents.push({ role: 'model', parts });
    contents.push({ role: 'user', parts: functionResponses });
  }

  // Final forced text turn (no tools) if Gemini kept calling web_search across all tool turns
  try {
    const { json: finalJson } = await callGeminiWithFallback(apiKey, activeModel, {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
    });
    const finalText = (finalJson.candidates?.[0]?.content?.parts || [])
      .filter((p) => p.text)
      .map((p) => p.text!)
      .join(' ')
      .trim();
    if (finalText) {
      return { reply: finalText, actions, usedGemini: true };
    }
  } catch {
    // ignore final fallback error
  }

  return {
    reply:
      actions.length > 0
        ? `All set! ${actions.map((a) => a.summary).join('. ')}.`
        : 'Sorry, I could not find an answer to that.',
    actions,
    usedGemini: true,
  };
}

function isHubContextQuestion(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  const needsWeb =
    /\b(standings|ranking|rankings|ranked|playoff|seed|stats|roster|injury|injuries|trade|news|headline|price|stock|who won the super bowl|world series|stanley cup)\b/.test(
      lower
    );
  if (needsWeb) return false;
  return /\b(weather|forecast|rain|snow|temp|temperature|calendar|schedule|event|events|call|on-?call|shift|shifts|busy|free|plans|happening|tomorrow|this week|next week|to-?do|todos|task|tasks|chore|chores|shopping|grocery|groceries|hy-?vee|target|menards|costco|list|dinner|meal|supper|countdown|disney|puzzle|crossword|connections|bulletin|note|iowa wild|wild|nebraska|huskers|notre dame|buffalo|bills|sabres|kings|ducks|dodgers|reinsvold|bubble hockey)\b/.test(
    lower
  );
}

function isLikelyInfoQuestion(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  const hasActionVerb =
    /\b(add|put|buy|need|get|remind|timer|alarm|schedule|book|plan|pin|note|create|set|make|remember|forget|call yourself|your name is|rename|play|pause|stop|skip|next|previous|mute|unmute|volume|louder|quieter|turn up|turn down|group|ungroup|sonos|spotify)\b/.test(
      lower
    );
  if (hasActionVerb) return false;
  return (
    lower.endsWith('?') ||
    /^(what|who|when|where|why|how|is|are|was|were|do|does|did|can|could|will|would|tell me|check|look up)\b/.test(
      lower
    )
  );
}

function buildPersonaHeader(): string {
  const hubName = getSetting('hub_name', 'Our Family Hub');
  const assistantName = getSetting('assistant_name', '').trim();
  const backstory = getSetting('assistant_backstory', '').trim();
  const base = assistantName
    ? `Your name is "${assistantName}". You are the warm, welcoming, gracious voice assistant inside "${hubName}". Always know and use your name ("${assistantName}") naturally when asked or greeted.`
    : `You are the warm, welcoming, gracious voice assistant inside "${hubName}".`;
  return backstory
    ? `${base}\n\nYOUR BACKSTORY & PERSONALITY (treat this as your natural identity and share fun pieces of it whenever asked about yourself, especially with the grandkids — while keeping everyday task replies warm and concise):\n${backstory}`
    : base;
}

export async function processAssistantMessage(
  prompt: string,
  opts: { grandkidMode?: boolean; speakerName?: string | null } = {}
): Promise<AssistantResponse> {
  const grandkidMode = Boolean(opts.grandkidMode);
  const speakerName = opts.speakerName?.trim() || null;
  if (/^\s*(good morning|morning brief(ing)?|give me (my|the) morning brief(ing)?)\s*[.!?]*$/i.test(prompt)) {
    const brief = await generateMorningBrief();
    recordConversationTurn(prompt, brief.script);
    return {
      reply: brief.script,
      actions: [{ type: 'morning_brief', summary: 'Generated Morning Briefing' }],
      usedGemini: true,
    };
  }

  const apiKey = getSetting('gemini_api_key', '').trim();
  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';

  if (!apiKey) {
    if (grandkidMode) {
      return {
        reply: 'Grandkid Mode is locked, so I can only answer questions right now!',
        actions: [],
        usedGemini: false,
      };
    }
    return localFallback(prompt);
  }

  const grandkidRule = grandkidMode
    ? '\nGRANDKID MODE IS ON: You are in read-only Q&A mode for kids! NEVER add, edit, or delete shopping items, to-dos, calendar events, meals, bulletin notes, timers, memories, Sonos music, or hide photos. If asked to change anything, kindly say an adult needs to unlock Grandkid Mode first.'
    : '';
  const speakerRule = speakerName
    ? `\nCURRENT SPEAKER: You recognized ${speakerName} by voice! Address them naturally by their default name (${speakerName}) when appropriate. Whenever they say "my to-do list", "my tasks", "my schedule", "my calendar", or "my list", automatically target ${speakerName} (pass member_name="${speakerName}" to add_todo/add_calendar_event or filter to ${speakerName}'s items).`
    : '';

  const liveContext = await buildHubContext();
  const systemInstruction = `${buildPersonaHeader()}${speakerRule}${grandkidRule}
Always respond in a warm, welcoming, hospitable tone—like a kind, cheerful host in the family kitchen—while keeping replies concise and easy to hear read aloud (1-3 short sentences).
When the user asks about live sports, rankings, scores, current news, recent events, or anything needing up-to-date internet info, ALWAYS call the web_search tool first! Never say you don't have internet access.
When the user asks to add items to a shopping list, schedule an event, add a to-do, plan dinner, pin a note, remember/forget a family fact, or set your name, ALWAYS call the matching tool function immediately.
IMPORTANT: NEVER call add_todo, add_shopping_items, add_calendar_event, or set_meal when the user is ASKING a question (like "What is on Dad's to-do list?" or "Do we have anything on Hy-Vee?")—just answer directly from LIVE FAMILY CONTEXT!
Default grocery items to "Hy-Vee" unless the user specifies Target, Menards, Costco, or another store.
When answering questions about the calendar or call schedule, report ONLY the events listed in Today's Events / Upcoming Events using those exact concise titles (they already match the filtered Family Calendar page).
Use the live family context and saved memories below (plus any recent conversation history) to answer follow-up questions accurately.

LIVE FAMILY CONTEXT:
${liveContext}`;

  // Fast single-pass path for informational questions (skip Google Search when answer is already in Family Hub's live context!)
  if (isLikelyInfoQuestion(prompt)) {
    const fastModel = model.includes('lite') ? model : 'gemini-flash-lite-latest';
    const useGoogleSearch = !isHubContextQuestion(prompt);
    try {
      const { json } = await callGeminiWithFallback(
        apiKey,
        fastModel,
        {
          system_instruction: {
            parts: [
              {
                text: `${buildPersonaHeader()}
Always respond in a warm, welcoming, hospitable tone—like a kind, cheerful host in the family kitchen—while keeping replies concise and easy to hear read aloud (1-3 short sentences).
${
  useGoogleSearch
    ? 'Use live Google Search when needed for sports standings, scores, news, weather, or current facts, and use the live family context, saved memories, and recent conversation history below for family or follow-up questions.'
    : 'Answer directly from the live family context, saved memories, and recent conversation history below.'
}
When answering questions about the calendar or call schedule, report ONLY the events listed in Today's Events / Upcoming Events using those exact concise titles (they already match the filtered Family Calendar page).

LIVE FAMILY CONTEXT:
${liveContext}`,
              },
            ],
          },
          contents: [...getRecentHistoryContents(), { role: 'user', parts: [{ text: prompt }] }],
          ...(useGoogleSearch ? { tools: [{ google_search: {} }] } : {}),
        },
        7000
      );
      const reply = (json.candidates?.[0]?.content?.parts || [])
        .filter((p) => p.text)
        .map((p) => p.text!)
        .join(' ')
        .trim();
      if (reply) {
        recordConversationTurn(prompt, reply);
        return { reply, actions: [], usedGemini: true };
      }
    } catch {
      // Fall through to standard multi-tool conversation if Google Search grounding isn't supported on this model
    }
  }

  try {
    return await runGeminiConversation(apiKey, model, systemInstruction, [{ text: prompt }], prompt, grandkidMode);
  } catch (err) {
    if (grandkidMode) throw err;
    const fallback = await localFallback(prompt);
    if (fallback.actions.length > 0) {
      return fallback;
    }
    throw err;
  }
}

export async function processAssistantAudio(
  audioBase64: string,
  mimeType = 'audio/wav',
  opts: { grandkidMode?: boolean; speakerName?: string | null } = {}
): Promise<AssistantResponse> {
  const grandkidMode = Boolean(opts.grandkidMode);
  const speakerName = opts.speakerName?.trim() || null;
  const apiKey = getSetting('gemini_api_key', '').trim();
  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';

  if (!apiKey) {
    return {
      reply:
        'Please paste your free Google Gemini API key in Settings so I can understand hands-free voice audio!',
      actions: [],
      usedGemini: false,
    };
  }

  const grandkidRule = grandkidMode
    ? '\nGRANDKID MODE IS ON: You are in read-only Q&A mode for kids! NEVER add, edit, or delete shopping items, to-dos, calendar events, meals, bulletin notes, timers, memories, Sonos music, or hide photos. If asked to change anything, kindly say an adult needs to unlock Grandkid Mode first.'
    : '';
  const speakerRule = speakerName
    ? `\nCURRENT SPEAKER: You recognized ${speakerName} by voice! Address them naturally by their default name (${speakerName}) when appropriate. Whenever they say "my to-do list", "my tasks", "my schedule", "my calendar", or "my list", automatically target ${speakerName} (pass member_name="${speakerName}" to add_todo/add_calendar_event or filter to ${speakerName}'s items).`
    : '';

  const systemInstruction = `${buildPersonaHeader()}${speakerRule}${grandkidRule}
Listen carefully to the user's spoken audio.
Always respond in a warm, welcoming, hospitable tone—like a kind, cheerful host in the family kitchen—while keeping replies concise and easy to hear read aloud (1-2 short sentences).
When the user asks about live sports, rankings, scores, current news, or up-to-date info, ALWAYS call the web_search tool first!
When the user asks to add items to a shopping list, schedule an event, add a to-do, plan dinner, pin a note, remember/forget a fact, or set your name, ALWAYS call the matching tool function immediately.
IMPORTANT: NEVER call add_todo, add_shopping_items, add_calendar_event, or set_meal when the user is ASKING a question (like "What is on the to-do list?")—just read the answer from LIVE FAMILY CONTEXT!
If the user says anything that means goodbye or that they are done talking (such as "goodbye", "see you later", "that's enough for now", "I'm good", "all done", or "thanks, talk later"), call end_conversation with a warm, spontaneous farewell!
Default grocery items to "Hy-Vee" unless the user specifies Target, Menards, Costco, or another store.
When answering questions about the calendar or call schedule, report ONLY the events listed in Today's Events / Upcoming Events using those exact concise titles (they already match the filtered Family Calendar page).
Use the live family context and saved memories below to answer questions accurately.

LIVE FAMILY CONTEXT:
${await buildHubContext()}`;

  const res = await runGeminiConversation(
    apiKey,
    model,
    systemInstruction,
    [
      { inline_data: { mime_type: mimeType, data: audioBase64 } },
      {
        text: 'Listen to this spoken family request, execute any needed tools (web_search, shopping list, calendar, to-dos, meals, bulletin, remember_fact, set_assistant_name, end_conversation), and respond concisely.',
      },
    ],
    '[Voice audio request]',
    grandkidMode
  );
  return {
    ...res,
    endConversation: res.actions.some((a) => a.type === 'end_conversation'),
  };
}
