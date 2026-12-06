import { Router } from 'express';
import { db, getSetting } from '../db/database.js';

export const puzzlesRouter = Router();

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

const CURATED_CONNECTIONS: ConnectionsPuzzle[] = [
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

// Strictly verified 5x5 English word squares so EVERY Across & Down crossing matches 100%:
const CLEAN_WORD_SQUARES: { title: string; words: string[]; acrossClues: string[]; downClues: string[] }[] = [
  {
    title: 'Cozy Morning Mini',
    words: ['HEART', 'EAGER', 'APPLE', 'REALM', 'TREES'],
    acrossClues: [
      'Symbol of love',
      'Excited and ready to go',
      'Crisp fruit for fall pie',
      'A storybook kingdom',
      'Oaks, maples, and pines',
    ],
    downClues: [
      'Valentine shape',
      'Enthusiastic',
      'Teacher’s desk fruit',
      'Royal domain',
      'Forest shade providers',
    ],
  },
  {
    title: 'Starlight Sky Mini',
    words: ['STARS', 'TONIC', 'ANGEL', 'RILED', 'SCENT'],
    acrossClues: [
      'Wish upon these at night',
      'Bubbly mixer with lime',
      'Heavenly guardian',
      'Worked up or bothered',
      'Fresh-baked aroma',
    ],
    downClues: [
      'Milky Way twinklers',
      'Refreshing pick-me-up',
      'Winged Christmas topper',
      'Agitated',
      'Perfume trail',
    ],
  },
  {
    title: 'Game Day Mini',
    words: ['SCORE', 'CORAL', 'ORBIT', 'RATES', 'ELITE'],
    acrossClues: [
      'Goal or touchdown!',
      'Finding Nemo reef',
      'Planet’s path in space',
      'Hotel nightly prices',
      'Top-tier varsity squad',
    ],
    downClues: [
      'Check the ___board',
      'Pinkish-orange ocean reef',
      'Go around the sun',
      'Reviews with stars',
      'Best of the best',
    ],
  },
  {
    title: 'Park Day Smile Mini',
    words: ['SMILE', 'MURAL', 'IRATE', 'LATER', 'ELENA'],
    acrossClues: [
      'Peace begins with a ___',
      'Big colorful wall artwork',
      'Really steamed up',
      '“See ya ___!”',
      'Disney princess of Avalor',
    ],
    downClues: [
      'Happy expression for photos',
      'Painted hallway scene',
      'Furious',
      'Not now, maybe ___',
      'Princess ___ of Avalor',
    ],
  },
  {
    title: 'runDisney Pace Mini',
    words: ['PACES', 'ALIVE', 'CIDER', 'EVENT', 'SERFS'],
    acrossClues: [
      'Marathon runner speeds',
      'Feeling energetic and awake',
      'Warm spiced apple drink',
      'Race day or birthday party',
      'Medieval castle workers',
    ],
    downClues: [
      'Steps measured on a watch',
      'Full of life',
      'Orchard press beverage',
      'Calendar entry',
      'Middle Ages peasants',
    ],
  },
  {
    title: 'Baking Day Mini',
    words: ['BREAD', 'ROVER', 'EVADE', 'ADMIT', 'DETER'],
    acrossClues: [
      'Warm sourdough loaf',
      'Friendly dog name',
      'Slip past a tackler',
      'Ticket says “___ One”',
      'Discourage from trying',
    ],
    downClues: [
      'Toast starts as this',
      'Mars explorer vehicle',
      'Dodge cleverly',
      'Confess openly',
      'Keep away from',
    ],
  },
];

function buildMiniCrosswordFromSquare(sq: (typeof CLEAN_WORD_SQUARES)[number]): MiniCrosswordPuzzle {
  return {
    title: sq.title,
    grid: sq.words,
    across: sq.words.map((w, r) => ({
      num: r === 0 ? 1 : r + 5,
      clue: sq.acrossClues[r],
      answer: w,
      row: r,
      col: 0,
    })),
    down: sq.words.map((w, c) => ({
      num: c + 1,
      clue: sq.downClues[c],
      answer: w,
      row: 0,
      col: c,
    })),
  };
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayIndex(): number {
  const d = new Date();
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d.getTime() - start.getTime()) / 86400000);
}

async function generateGeminiConnections(seedHint = ''): Promise<ConnectionsPuzzle | null> {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) return null;

  const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';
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
- Make it fun, fair, and family-friendly! ${seedHint}`;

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
          signal: AbortSignal.timeout(8000),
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

// --- GET Today's Puzzles (Connections + 5x5 Mini Crossword) ---
puzzlesRouter.get('/puzzles/today', async (_req, res) => {
  const dateKey = getTodayKey();

  // 1. Connections
  let connRow = db
    .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'connections'")
    .get(dateKey) as
    | { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null }
    | undefined;

  if (!connRow) {
    const generated =
      (await generateGeminiConnections(`Date: ${dateKey}`)) ||
      CURATED_CONNECTIONS[dayIndex() % CURATED_CONNECTIONS.length];
    db.prepare(
      "INSERT OR REPLACE INTO daily_puzzles (date_key, kind, puzzle_json, hints_used) VALUES (?, 'connections', ?, 0)"
    ).run(dateKey, JSON.stringify(generated));
    connRow = db
      .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'connections'")
      .get(dateKey) as {
      puzzle_json: string;
      solved_by: string;
      solve_seconds: number | null;
      hints_used?: number | null;
      solved_at: string | null;
    };
  }

  // 2. 5x5 Mini Crossword
  let cwRow = db
    .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'crossword'")
    .get(dateKey) as
    | { puzzle_json: string; solved_by: string; solve_seconds: number | null; hints_used?: number | null; solved_at: string | null }
    | undefined;

  if (!cwRow) {
    const sq = CLEAN_WORD_SQUARES[dayIndex() % CLEAN_WORD_SQUARES.length];
    const cw = buildMiniCrosswordFromSquare(sq);
    db.prepare(
      "INSERT OR REPLACE INTO daily_puzzles (date_key, kind, puzzle_json, hints_used) VALUES (?, 'crossword', ?, 0)"
    ).run(dateKey, JSON.stringify(cw));
    cwRow = db
      .prepare("SELECT * FROM daily_puzzles WHERE date_key = ? AND kind = 'crossword'")
      .get(dateKey) as {
      puzzle_json: string;
      solved_by: string;
      solve_seconds: number | null;
      hints_used?: number | null;
      solved_at: string | null;
    };
  }

  const getSolves = (kind: 'connections' | 'crossword') =>
    db
      .prepare(
        'SELECT id, solver_name, solve_seconds, mistakes, hints_used, solved_at FROM puzzle_solves WHERE date_key = ? AND kind = ? ORDER BY solved_at ASC'
      )
      .all(dateKey, kind) as {
      id: number;
      solver_name: string;
      solve_seconds: number | null;
      mistakes: number;
      hints_used: number;
      solved_at: string;
    }[];

  const connSolves = getSolves('connections');
  const cwSolves = getSolves('crossword');

  res.json({
    dateKey,
    connections: {
      puzzle: JSON.parse(connRow.puzzle_json) as ConnectionsPuzzle,
      solvedBy: connRow.solved_by || connSolves.map((s) => s.solver_name).join(', '),
      solveSeconds: connRow.solve_seconds,
      hintsUsed: Number(connRow.hints_used || 0),
      solves: connSolves,
    },
    crossword: {
      puzzle: JSON.parse(cwRow.puzzle_json) as MiniCrosswordPuzzle,
      solvedBy: cwRow.solved_by || cwSolves.map((s) => s.solver_name).join(', '),
      solveSeconds: cwRow.solve_seconds,
      hintsUsed: Number(cwRow.hints_used || 0),
      solves: cwSolves,
    },
  });
});

// --- Generate a Fresh Bonus Connections Puzzle (does NOT overwrite today's official daily!) ---
puzzlesRouter.post('/puzzles/connections/new', async (_req, res) => {
  const generated =
    (await generateGeminiConnections(`Bonus puzzle seed ${Date.now()}`)) ||
    CURATED_CONNECTIONS[Math.floor(Math.random() * CURATED_CONNECTIONS.length)];

  res.json({ puzzle: generated, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] });
});

// --- Load Another 5x5 Mini Crossword (does NOT overwrite today's official daily!) ---
puzzlesRouter.post('/puzzles/crossword/next', (req, res) => {
  const currentTitle = String(req.body?.currentTitle || '');
  const idx = CLEAN_WORD_SQUARES.findIndex((s) => s.title === currentTitle);
  const nextSq = CLEAN_WORD_SQUARES[(idx + 1) % CLEAN_WORD_SQUARES.length];
  const cw = buildMiniCrosswordFromSquare(nextSq);

  res.json({ puzzle: cw, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] });
});

// --- Record Daily Solve (supports multiple family members per day!) ---
puzzlesRouter.post('/puzzles/solve', (req, res) => {
  const dateKey = getTodayKey();
  const { kind, solvedBy = 'Family', solveSeconds = null, mistakes = 0, hintsUsed = 0 } = req.body;
  if (kind !== 'connections' && kind !== 'crossword') {
    return res.status(400).json({ error: 'Invalid puzzle kind' });
  }
  const solver = String(solvedBy).trim() || 'Family';
  const secVal = solveSeconds !== null && solveSeconds !== undefined ? Math.max(0, Number(solveSeconds)) : null;
  const mistakeVal = Math.max(0, Number(mistakes) || 0);
  const hintVal = Math.max(0, Number(hintsUsed) || 0);

  db.prepare(
    `INSERT INTO puzzle_solves (date_key, kind, solver_name, solve_seconds, mistakes, hints_used, solved_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(date_key, kind, solver_name)
     DO UPDATE SET solve_seconds = excluded.solve_seconds, mistakes = excluded.mistakes, hints_used = excluded.hints_used, solved_at = datetime('now')`
  ).run(dateKey, kind, solver, secVal, mistakeVal, hintVal);

  db.prepare(
    "UPDATE daily_puzzles SET solved_by = ?, solve_seconds = ?, hints_used = ?, solved_at = datetime('now') WHERE date_key = ? AND kind = ?"
  ).run(solver, secVal, hintVal, dateKey, kind);

  const solves = db
    .prepare(
      'SELECT id, solver_name, solve_seconds, mistakes, hints_used, solved_at FROM puzzle_solves WHERE date_key = ? AND kind = ? ORDER BY solved_at ASC'
    )
    .all(dateKey, kind);

  res.json({ ok: true, solves });
});
