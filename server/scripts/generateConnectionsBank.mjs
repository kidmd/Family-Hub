import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const DB_PATH = path.join(ROOT, 'data', 'family-hub.db');
const OUT_PATH = path.join(ROOT, 'server', 'src', 'data', 'connections-bank.json');
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
const keyRow = db.prepare("SELECT value FROM settings WHERE key = 'gemini_api_key'").get();
const apiKey = String(keyRow?.value || '').trim();
if (!apiKey) {
  console.error('Missing gemini_api_key in data/family-hub.db');
  process.exit(1);
}

const MODEL = 'gemini-flash-lite-latest';

// 24 distinct themed batch prompts (~40 groups each, run multiple rounds = ~3,000+ clean groups)
const BATCH_SPECS = [
  // Family-flavored batches (~25% of bank)
  { isFamily: true, count: 40, focus: 'Disney & Pixar movies, theme parks, rides, villains, songs, and characters (mix difficulties 1-4)' },
  { isFamily: true, count: 40, focus: 'Sports: NFL, NHL, college football, volleyball, baseball, hockey terms, and famous mascots (mix difficulties 1-4)' },
  { isFamily: true, count: 40, focus: 'Midwest, Iowa, road trips, seasons, holidays, Christmas, and family traditions (mix difficulties 1-4)' },
  { isFamily: true, count: 40, focus: 'Kitchen, cooking, baking, grocery items, restaurant chains, and breakfast/dinner foods (mix difficulties 1-4)' },
  { isFamily: true, count: 40, focus: 'Classic family board games, card games, Disney/runDisney running terms, and backyard/pool fun (mix difficulties 1-4)' },
  { isFamily: true, count: 40, focus: 'Christmas, Thanksgiving, Halloween, summer vacation, and holiday movie/song wordplay (mix difficulties 1-4)' },

  // Red-herring rich classic NYT-style batches (~75% of bank)
  { isFamily: false, count: 45, focus: 'Polysemous words & overlapping traps: words with multiple meanings like MERCURY, SPRING, CRANE, BASS, BANK, BAT, BARK, SEAL, MATCH, BOW' },
  { isFamily: false, count: 45, focus: 'Purple wordplay (difficulty 3-4): "WORDS BEFORE ___" and "___ AFTER WORDS" (e.g. ___ BALL, ___ HOUSE, BLACK ___, GOLD ___)' },
  { isFamily: false, count: 45, focus: 'Purple wordplay (difficulty 4): Homophones, hidden words inside words, anagrams, palindromes, and silent letters' },
  { isFamily: false, count: 45, focus: 'Yellow & Green (difficulty 1-2): Everyday objects, clothing, tools, furniture, animals, weather, and colors with crossover trap words' },
  { isFamily: false, count: 45, focus: 'Blue & Green (difficulty 2-3): Geography, capitals, rivers, landmarks, U.S. states, and famous buildings' },
  { isFamily: false, count: 45, focus: 'Blue & Green (difficulty 2-3): Classic rock, pop music, instruments, Broadway musicals, and 80s/90s/2000s hits' },
  { isFamily: false, count: 45, focus: 'Blue & Green (difficulty 2-3): Movies, TV sitcoms, Oscar winners, famous directors, and iconic movie props' },
  { isFamily: false, count: 45, focus: 'Science, astronomy, elements, human anatomy, plants, and gems/minerals (with everyday word overlaps)' },
  { isFamily: false, count: 45, focus: 'Literature, mythology, fairy tales, idioms, slang, and parts of speech' },
  { isFamily: false, count: 45, focus: 'Brands, tech companies, cars, currencies, board games, and professions' },
];

// Run 5 rounds across the 16 specs = 80 calls (~3,400 raw groups -> ~3,000+ unique validated groups!)
const JOBS = [];
for (let round = 1; round <= 5; round++) {
  for (let i = 0; i < BATCH_SPECS.length; i++) {
    JOBS.push({ ...BATCH_SPECS[i], round, idx: i });
  }
}

async function generateBatch(job, avoidSample) {
  const prompt = `Generate ${job.count} distinct, clever NYT Connections-style 4-word groups.
Theme focus (Round ${job.round}): ${job.focus}.
Family flag for ALL groups in this batch: ${job.isFamily}.

Rules:
1. Each group MUST have:
   - "category": concise, punchy NYT-style category name in ALL CAPS (e.g., "PLANETS", "WORDS BEFORE 'BALL'", "DISNEY SIDEKICKS").
   - "difficulty": 1 (Yellow/easy), 2 (Green/medium), 3 (Blue/tricky), or 4 (Purple/wordplay). Include a good mix of 1, 2, 3, and 4.
   - "words": array of EXACTLY 4 distinct uppercase words or short 1-2 word phrases (NO duplicates within a group, NO obvious giveaway words that repeat the category name).
   - "trapTags": 2-4 lowercase single-word tags representing themes or double-meanings these words could bait as red herrings (e.g. ["space", "elements", "cars", "colors", "ball"]).
2. Avoid repeating these recently generated categories: ${avoidSample.join(', ')}.
3. Return ONLY a JSON array of objects.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.95,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
        },
      }),
      signal: AbortSignal.timeout(45000),
    }
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
  return Array.isArray(parsed) ? parsed : [];
}

async function main() {
  console.log(`Generating Connections bank across ${JOBS.length} batches...`);
  const bank = [];
  const seenCategories = new Set();
  const seenWordSets = new Set();
  let completed = 0;

  const CONCURRENCY = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < JOBS.length) {
      const job = JOBS[cursor++];
      const avoidSample = Array.from(seenCategories).slice(-40);
      try {
        const items = await generateBatch(job, avoidSample);
        for (const item of items) {
          if (!item || typeof item.category !== 'string' || !Array.isArray(item.words) || item.words.length !== 4) {
            continue;
          }
          const category = item.category.trim().toUpperCase();
          const words = item.words.map((w) => String(w).trim().toUpperCase()).filter(Boolean);
          if (!category || words.length !== 4 || new Set(words).size !== 4) continue;
          // Reject if any word appears verbatim inside category name (too easy giveaway)
          if (words.some((w) => w.length >= 4 && category.includes(w))) continue;

          const wordSig = [...words].sort().join('|');
          if (seenCategories.has(category) || seenWordSets.has(wordSig)) continue;
          seenCategories.add(category);
          seenWordSets.add(wordSig);

          const diff = [1, 2, 3, 4].includes(Number(item.difficulty)) ? Number(item.difficulty) : 2;
          const trapTags = Array.isArray(item.trapTags)
            ? item.trapTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 5)
            : [];

          bank.push({
            id: `g_${String(bank.length + 1).padStart(4, '0')}`,
            category,
            difficulty: diff,
            words,
            isFamily: Boolean(job.isFamily),
            trapTags,
          });
        }
      } catch (err) {
        console.warn(`Batch ${job.round}-${job.idx} skipped: ${err.message}`);
      } finally {
        completed++;
        if (completed % 10 === 0 || completed === JOBS.length) {
          console.log(`Progress: ${completed}/${JOBS.length} batches | ${bank.length} valid unique groups`);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  fs.writeFileSync(OUT_PATH, JSON.stringify(bank));
  const kb = Math.round(fs.statSync(OUT_PATH).size / 1024);
  console.log(`Saved ${bank.length} unique groups to ${OUT_PATH} (${kb} KB)`);
}

main();
