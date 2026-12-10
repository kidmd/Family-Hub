import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting } from '../db/database.js';
import { CROSSWORD_WORDS, generateDailyMiniGrid, GeneratedCrosswordSlot } from './crosswordGenerator.js';

export interface ConnectionsGroup {
  category: string;
  difficulty: 1 | 2 | 3 | 4;
  words: string[];
}

export interface ConnectionsPuzzle {
  title: string;
  groups: ConnectionsGroup[];
  source: 'gemini' | 'curated';
}

interface BankGroup {
  id: string;
  category: string;
  difficulty: 1 | 2 | 3 | 4;
  words: [string, string, string, string];
  isFamily: boolean;
  trapTags: string[];
}

let cachedBank: BankGroup[] | null = null;

function loadConnectionsBank(): BankGroup[] {
  if (cachedBank) return cachedBank;
  const candidates = [
    path.resolve(process.cwd(), 'server', 'src', 'data', 'connections-bank.json'),
    path.resolve(process.cwd(), 'dist', 'server', 'data', 'connections-bank.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (Array.isArray(parsed) && parsed.length >= 20) {
          cachedBank = parsed as BankGroup[];
          return cachedBank;
        }
      } catch {
        // try next
      }
    }
  }
  return [];
}

function getTodayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function clearConnectionsBankCache(): void {
  cachedBank = null;
}

export function getConnectionsBankStats(): { totalGroups: number; usedGroups: number; remainingPuzzles: number } {
  const bank = loadConnectionsBank();
  const usedCount = (db.prepare('SELECT COUNT(*) as c FROM connections_used_groups').get() as { c: number }).c;
  const remainingGroups = Math.max(0, bank.length - usedCount);
  return {
    totalGroups: bank.length,
    usedGroups: usedCount,
    remainingPuzzles: Math.floor(remainingGroups / 4),
  };
}

export function assembleConnectionsFromBank(dateKey?: string): ConnectionsPuzzle | null {
  const bank = loadConnectionsBank();
  if (bank.length < 20) return null;

  const usedRows = db.prepare('SELECT group_id FROM connections_used_groups').all() as { group_id: string }[];
  const usedIds = new Set(usedRows.map((r) => r.group_id));
  let unused = bank.filter((g) => !usedIds.has(g.id));

  const hasAllDiffs = (pool: BankGroup[]) =>
    ([1, 2, 3, 4] as const).every((d) => pool.some((g) => g.difficulty === d));

  if (unused.length < 40 || !hasAllDiffs(unused)) {
    db.prepare('DELETE FROM connections_used_groups').run();
    unused = bank;
  }

  // Pick 1 family-flavored group + 3 classic NYT groups across difficulties 1, 2, 3, 4
  const familyDiffs = ([1, 2, 3, 4] as const).filter((d) =>
    unused.some((g) => g.isFamily && g.difficulty === d)
  );
  const chosenFamilyDiff =
    familyDiffs.length > 0
      ? familyDiffs[Math.floor(Math.random() * familyDiffs.length)]
      : null;

  const picked: BankGroup[] = [];
  const usedWords = new Set<string>();

  if (chosenFamilyDiff) {
    const famPool = unused.filter((g) => g.isFamily && g.difficulty === chosenFamilyDiff);
    const famPick = famPool[Math.floor(Math.random() * famPool.length)];
    picked.push(famPick);
    famPick.words.forEach((w) => usedWords.add(w.toUpperCase()));
  }

  const remainingDiffs = ([1, 2, 3, 4] as const).filter((d) => d !== chosenFamilyDiff);
  for (const diff of remainingDiffs) {
    const activeTags = new Set(picked.flatMap((g) => g.trapTags || []));
    const candidates = unused.filter(
      (g) =>
        g.difficulty === diff &&
        !g.isFamily &&
        g.words.every((w) => !usedWords.has(w.toUpperCase()))
    );
    const fallbackCandidates =
      candidates.length > 0
        ? candidates
        : unused.filter(
            (g) => g.difficulty === diff && g.words.every((w) => !usedWords.has(w.toUpperCase()))
          );
    if (fallbackCandidates.length === 0) return null;

    // Score candidates for red-herring trap overlap (shared trapTags or word-tag matches)
    const scored = fallbackCandidates.map((c) => {
      let score = Math.random() * 1.5; // keep variety
      for (const tag of c.trapTags || []) {
        if (activeTags.has(tag)) score += 4;
      }
      for (const w of c.words) {
        if (activeTags.has(w.toLowerCase())) score += 5;
      }
      return { g: c, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const topSlice = scored.slice(0, Math.min(8, scored.length));
    const choice = topSlice[Math.floor(Math.random() * topSlice.length)].g;
    picked.push(choice);
    choice.words.forEach((w) => usedWords.add(w.toUpperCase()));
  }

  if (picked.length !== 4 || usedWords.size !== 16) return null;

  // Before Christmas (2026-12-25), don't permanently consume groups so the full 2-year bank is fresh on Dec 25!
  const effectiveDate = dateKey || getTodayIsoLocal();
  if (effectiveDate >= '2026-12-25') {
    const ins = db.prepare('INSERT OR IGNORE INTO connections_used_groups (group_id) VALUES (?)');
    for (const g of picked) ins.run(g.id);
  }

  picked.sort((a, b) => a.difficulty - b.difficulty);
  return {
    title: picked.find((g) => g.difficulty === 4)?.category
      ? `Daily Connections · ${picked[0].category.slice(0, 22)}`
      : 'Daily Family Connections',
    groups: picked.map((g) => ({
      category: g.category,
      difficulty: g.difficulty,
      words: g.words,
    })),
    source: 'curated',
  };
}

export interface MiniCrosswordClue {
  num: number;
  clue: string;
  answer: string;
  row: number;
  col: number;
}

export interface MiniCrosswordPuzzle {
  title: string;
  grid: string[]; // 5 strings of length 5, '#' for black square
  across: MiniCrosswordClue[];
  down: MiniCrosswordClue[];
}

export const CURATED_CONNECTIONS: ConnectionsPuzzle[] = [
  {
    title: 'Kitchen & Magic Edition',
    source: 'curated',
    groups: [
      { category: 'DISNEY PARK LANDS', difficulty: 1, words: ['FANTASYLAND', 'TOMORROWLAND', 'ADVENTURELAND', 'FRONTIERLAND'] },
      { category: 'MIDWEST GROCERY STAPLES', difficulty: 2, words: ['SWEET CORN', 'CHEESE CURDS', 'RANCH', 'APPLE CIDER'] },
      { category: 'THINGS ON A MARATHON COURSE', difficulty: 3, words: ['BIB', 'CORRAL', 'MEDAL', 'MILE MARKER'] },
      { category: '___ KING', difficulty: 4, words: ['LION', 'BURGER', 'STEPHEN', 'LA'] },
    ],
  },
  {
    title: 'Classic Wordplay Edition',
    source: 'curated',
    groups: [
      { category: 'MORNING COFFEE DRINKS', difficulty: 1, words: ['LATTE', 'MOCHA', 'ESPRESSO', 'CAPPUCCINO'] },
      { category: 'PIXAR SIDEKICKS', difficulty: 2, words: ['DORY', 'MATER', 'DUG', 'REX'] },
      { category: 'HOCKEY TERMS', difficulty: 3, words: ['ICING', 'HAT TRICK', 'POWER PLAY', 'FACEOFF'] },
      { category: 'WORDS BEFORE "BALL"', difficulty: 4, words: ['FOOT', 'BASE', 'SNOW', 'CRYSTAL'] },
    ],
  },
  {
    title: 'Sunday Morning Edition',
    source: 'curated',
    groups: [
      { category: 'SEVEN DWARFS', difficulty: 1, words: ['DOC', 'GRUMPY', 'SLEEPY', 'BASHFUL'] },
      { category: 'FOOTBALL POSITIONS', difficulty: 2, words: ['QUARTERBACK', 'TIGHT END', 'SAFETY', 'CENTER'] },
      { category: 'THINGS IN A PARK BAG', difficulty: 3, words: ['PONCHO', 'SUNSCREEN', 'CHARGER', 'LANYARD'] },
      { category: '___ STAR', difficulty: 4, words: ['NORTH', 'POP', 'ALL', 'WISHING'] },
    ],
  },
  {
    title: 'Family Night Edition',
    source: 'curated',
    groups: [
      { category: 'PIZZA TOPPINGS', difficulty: 1, words: ['PEPPERONI', 'MUSHROOM', 'SAUSAGE', 'OLIVE'] },
      { category: 'EPCOT WORLD SHOWCASE PAVILIONS', difficulty: 2, words: ['NORWAY', 'MEXICO', 'JAPAN', 'FRANCE'] },
      { category: 'THINGS THAT HAVE KEYS', difficulty: 3, words: ['PIANO', 'MAP', 'FLORIDA', 'KEYBOARD'] },
      { category: '___ HOUSE', difficulty: 4, words: ['BOAT', 'WAFFLE', 'GREEN', 'LIGHT'] },
    ],
  },
  {
    title: 'Storybook Edition',
    source: 'curated',
    groups: [
      { category: 'WINTER WEATHER WORDS', difficulty: 1, words: ['BLIZZARD', 'FROST', 'SLEET', 'FLURRY'] },
      { category: 'FAMOUS DISNEY PRINCESSES', difficulty: 2, words: ['BELLE', 'TIANA', 'MOANA', 'ARIEL'] },
      { category: 'THINGS YOU CAN "RUN"', difficulty: 3, words: ['MARATHON', 'ERRAND', 'WATER', 'LATE'] },
      { category: 'PALINDROMES', difficulty: 4, words: ['KAYAK', 'LEVEL', 'RADAR', 'CIVIC'] },
    ],
  },
  {
    title: 'Cozy Gazette Edition',
    source: 'curated',
    groups: [
      { category: 'PARTS OF A NEWSPAPER', difficulty: 1, words: ['HEADLINE', 'BYLINE', 'MASTHEAD', 'COLUMN'] },
      { category: 'DISNEY RESORT HOTELS', difficulty: 2, words: ['POLYNESIAN', 'CONTEMPORARY', 'BOARDWALK', 'RIVIERA'] },
      { category: 'CAMPING GEAR', difficulty: 3, words: ['TENT', 'LANTERN', 'COMPASS', 'THERMOS'] },
      { category: '___ CAKE', difficulty: 4, words: ['PAN', 'CUP', 'CHEESE', 'SHORT'] },
    ],
  },
];

export function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getTodayKey(): string {
  return formatDateKey(new Date());
}

function dayIndexFromKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const start = new Date(dt.getFullYear(), 0, 0);
  return Math.floor((dt.getTime() - start.getTime()) / 86400000);
}

export function isValidMiniCrossword(cw: MiniCrosswordPuzzle | null | undefined): boolean {
  if (!cw || !Array.isArray(cw.grid) || cw.grid.length !== 5) return false;
  for (const a of cw.across || []) {
    for (let i = 0; i < a.answer.length; i++) {
      if (cw.grid[a.row]?.[a.col + i] !== a.answer[i]) return false;
    }
  }
  for (const d of cw.down || []) {
    for (let i = 0; i < d.answer.length; i++) {
      if (cw.grid[d.row + i]?.[d.col] !== d.answer[i]) return false;
    }
  }
  return (cw.across?.length || 0) > 0 && (cw.down?.length || 0) > 0;
}

export async function generateGeminiConnections(seedHint = '', avoidTitles: string[] = []): Promise<ConnectionsPuzzle | null> {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) return null;

  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';
  const avoidNote =
    avoidTitles.length > 0
      ? `\n- Do NOT reuse these recent puzzle titles/themes: ${avoidTitles.slice(-20).join(', ')}.`
      : '';

  const prompt = `Create a fun, clever NYT-style "Connections" puzzle for a family kitchen touchscreen.
Mix clever general trivia/wordplay categories with 1 fun family-friendly category (like Disney, Midwest/Iowa, sports, food, or holidays).
Return ONLY valid JSON with NO markdown fences in this exact schema:
{
  "title": "Short fun puzzle title",
  "groups": [
    { "category": "EASY CATEGORY IN CAPS", "difficulty": 1, "words": ["WORD1", "WORD2", "WORD3", "WORD4"] },
    { "category": "MEDIUM CATEGORY IN CAPS", "difficulty": 2, "words": ["WORD5", "WORD6", "WORD7", "WORD8"] },
    { "category": "TRICKY CATEGORY IN CAPS", "difficulty": 3, "words": ["WORD9", "WORD10", "WORD11", "WORD12"] },
    { "category": "CLEVER WORDPLAY CATEGORY IN CAPS", "difficulty": 4, "words": ["WORD13", "WORD14", "WORD15", "WORD16"] }
  ]
}
Rules:
- Exactly 4 groups, each with exactly 4 short uppercase words/phrases (1-2 words max).
- All 16 words MUST be completely unique.
- Make it fun, fair, and family-friendly!${avoidNote} ${seedHint}`;

  const candidates = Array.from(new Set([model, 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite']));
  for (const m of candidates) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(9000),
        }
      );
      if (!res.ok) continue;
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const rawText = j.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as { title?: string; groups?: ConnectionsGroup[] };

      if (!Array.isArray(parsed.groups) || parsed.groups.length !== 4) continue;
      const allWords = new Set<string>();
      let valid = true;
      for (let i = 0; i < 4; i++) {
        const g = parsed.groups[i];
        if (!g?.category || !Array.isArray(g.words) || g.words.length !== 4) {
          valid = false;
          break;
        }
        g.difficulty = (i + 1) as 1 | 2 | 3 | 4;
        g.words = g.words.map((w) => String(w).trim().toUpperCase());
        for (const w of g.words) {
          if (!w || allWords.has(w)) valid = false;
          allWords.add(w);
        }
      }
      if (valid && allWords.size === 16) {
        return {
          title: parsed.title || 'Daily Family Connections',
          groups: parsed.groups,
          source: 'gemini',
        };
      }
    } catch {
      continue;
    }
  }
  return null;
}

const MINI_TITLES = [
  'Morning Coffee Mini',
  'Kitchen Table Mini',
  'Sunny Day Mini',
  'Family Game Mini',
  'Storybook Mini',
  'Weekend Gazette Mini',
  'Starlight Mini',
];

async function generateGeminiCrosswordClues(
  slots: GeneratedCrosswordSlot[]
): Promise<{ title?: string; clues: Record<string, string> }> {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) return { clues: {} };

  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';
  const wordsList = slots.map((s) => `${s.num}${s.dir === 'across' ? 'A' : 'D'}: ${s.answer}`).join(', ');
  const prompt = `Write a short fun puzzle title (2-4 words ending in "Mini") and crisp, clever, family-friendly NYT Mini crossword clues for these exact answers:
${wordsList}

Return ONLY valid JSON with NO markdown fences:
{
  "title": "Example Morning Mini",
  "clues": {
    "WORD": "Short clever clue without giving away the word itself"
  }
}
Rules:
- Every key in "clues" must be the exact uppercase word from the list.
- Keep clues short (3-8 words), playful, and family-friendly.`;

  const candidates = Array.from(new Set([model, 'gemini-flash-lite-latest']));
  for (const m of candidates) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!res.ok) continue;
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const rawText = j.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as { title?: string; clues?: Record<string, string> };
      const clueMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed.clues || {})) {
        if (typeof v === 'string' && v.trim()) {
          clueMap[k.trim().toUpperCase()] = v.trim();
        }
      }
      return { title: parsed.title?.trim(), clues: clueMap };
    } catch {
      continue;
    }
  }
  return { clues: {} };
}

function getExistingCrosswordSignatures(): Set<string> {
  const rows = db.prepare("SELECT puzzle_json FROM daily_puzzles WHERE kind = 'crossword'").all() as {
    puzzle_json: string;
  }[];
  const sigs = new Set<string>();
  for (const r of rows) {
    try {
      const p = JSON.parse(r.puzzle_json) as MiniCrosswordPuzzle;
      if (Array.isArray(p.grid)) sigs.add(p.grid.join('|'));
    } catch {
      // ignore
    }
  }
  return sigs;
}

function getRecentConnectionsTitles(limit = 35): string[] {
  const rows = db
    .prepare("SELECT puzzle_json FROM daily_puzzles WHERE kind = 'connections' ORDER BY date_key DESC LIMIT ?")
    .all(limit) as { puzzle_json: string }[];
  const titles: string[] = [];
  for (const r of rows) {
    try {
      const p = JSON.parse(r.puzzle_json) as ConnectionsPuzzle;
      if (p.title) titles.push(p.title);
    } catch {
      // ignore
    }
  }
  return titles;
}

export async function createMiniCrosswordPuzzle(
  excludeSigs: Set<string>,
  useGeminiClues = true
): Promise<{ puzzle: MiniCrosswordPuzzle; signature: string }> {
  const generated = generateDailyMiniGrid(excludeSigs) || generateDailyMiniGrid(new Set());
  if (!generated) {
    throw new Error('Could not generate a valid 5x5 Mini Crossword grid');
  }

  const aiClues = useGeminiClues ? await generateGeminiCrosswordClues(generated.slots) : { clues: {} };
  const title = aiClues.title || MINI_TITLES[Math.floor(Math.random() * MINI_TITLES.length)];

  const across: MiniCrosswordClue[] = [];
  const down: MiniCrosswordClue[] = [];

  for (const slot of generated.slots) {
    const clue = aiClues.clues[slot.answer] || CROSSWORD_WORDS[slot.answer] || `${slot.len}-letter word`;
    const item: MiniCrosswordClue = {
      num: slot.num,
      clue,
      answer: slot.answer,
      row: slot.row,
      col: slot.col,
    };
    if (slot.dir === 'across') across.push(item);
    else down.push(item);
  }

  return {
    puzzle: { title, grid: generated.grid, across, down },
    signature: generated.signature,
  };
}

export async function ensurePuzzlesForDate(
  dateKey: string,
  sharedUsedSigs?: Set<string>,
  sharedRecentTitles?: string[]
): Promise<{
  connections: { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null };
  crossword: { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null };
}> {
  // 1. Connections
  let connRow = db
    .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'connections'")
    .get(dateKey) as
    | { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null }
    | undefined;

  if (!connRow) {
    const recentTitles = sharedRecentTitles ?? getRecentConnectionsTitles();
    const generated =
      assembleConnectionsFromBank(dateKey) ||
      (await generateGeminiConnections(`Date: ${dateKey}`, recentTitles)) ||
      CURATED_CONNECTIONS[dayIndexFromKey(dateKey) % CURATED_CONNECTIONS.length];
    if (generated.title) recentTitles.push(generated.title);
    db.prepare(
      "INSERT OR REPLACE INTO daily_puzzles (date_key, kind, puzzle_json, hints_used) VALUES (?, 'connections', ?, 0)"
    ).run(dateKey, JSON.stringify(generated));
    connRow = db
      .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'connections'")
      .get(dateKey) as typeof connRow;
  }

  // 2. 5x5 Mini Crossword
  let cwRow = db
    .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'crossword'")
    .get(dateKey) as
    | { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null }
    | undefined;

  let needsCrosswordRebuild = !cwRow;
  if (cwRow) {
    try {
      const parsed = JSON.parse(cwRow.puzzle_json) as MiniCrosswordPuzzle;
      if (!isValidMiniCrossword(parsed)) needsCrosswordRebuild = true;
    } catch {
      needsCrosswordRebuild = true;
    }
  }

  if (!cwRow || needsCrosswordRebuild) {
    const usedSigs = sharedUsedSigs ?? getExistingCrosswordSignatures();
    const { puzzle, signature } = await createMiniCrosswordPuzzle(usedSigs, true);
    usedSigs.add(signature);
    db.prepare(
      "INSERT OR REPLACE INTO daily_puzzles (date_key, kind, puzzle_json, hints_used) VALUES (?, 'crossword', ?, 0)"
    ).run(dateKey, JSON.stringify(puzzle));
    cwRow = db
      .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'crossword'")
      .get(dateKey) as typeof cwRow;
  }

  return { connections: connRow!, crossword: cwRow! };
}

let prewarmingMonth = false;

/**
 * Generates an entire month's worth of daily Connections + Mini Crosswords
 * (used on the last day of each month at 23:00 so the entire upcoming month is ready).
 */
export async function prewarmMonthPuzzles(year: number, monthIndex0: number): Promise<number> {
  if (prewarmingMonth) return 0;
  prewarmingMonth = true;
  let created = 0;
  try {
    const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
    const usedSigs = getExistingCrosswordSignatures();
    const recentTitles = getRecentConnectionsTitles(60);

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = formatDateKey(new Date(year, monthIndex0, day));
      const existingCount = (
        db
          .prepare('SELECT COUNT(*) as cnt FROM daily_puzzles WHERE date_key = ?')
          .get(dateKey) as { cnt: number }
      ).cnt;
      if (existingCount >= 2) continue;

      await ensurePuzzlesForDate(dateKey, usedSigs, recentTitles);
      created++;
    }
    return created;
  } finally {
    prewarmingMonth = false;
  }
}
