import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DOODLES_DIR = path.join(DATA_DIR, 'doodles');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(DOODLES_DIR)) {
  fs.mkdirSync(DOODLES_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'family-hub.db');

export const db = new DatabaseSync(DB_PATH);
export const doodlesDir = DOODLES_DIR;
export const dataDir = DATA_DIR;

export function initDatabase() {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS family_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#3B82F6',
      avatar TEXT NOT NULL DEFAULT '✨',
      google_calendar_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS google_calendars (
      id TEXT PRIMARY KEY,
      summary TEXT NOT NULL,
      background_color TEXT,
      selected INTEGER NOT NULL DEFAULT 1,
      member_id INTEGER,
      is_rundisney INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (member_id) REFERENCES family_members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_event_id TEXT UNIQUE,
      google_calendar_id TEXT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      location TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      all_day INTEGER NOT NULL DEFAULT 0,
      member_id INTEGER,
      is_rundisney INTEGER NOT NULL DEFAULT 0,
      rundisney_completed INTEGER NOT NULL DEFAULT 0,
      color TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES family_members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS todos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER,
      title TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      due_date TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES family_members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      notes TEXT DEFAULT '',
      ingredients_json TEXT NOT NULL DEFAULT '[]',
      tags TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meal_plan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      meal_name TEXT NOT NULL,
      recipe_id INTEGER,
      notes TEXT DEFAULT '',
      ingredients_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS custom_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '🛒',
      is_grocery INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS list_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Other',
      quantity TEXT DEFAULT '',
      checked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (list_id) REFERENCES custom_lists(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS countdowns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      target_date TEXT NOT NULL,
      end_date TEXT DEFAULT '',
      icon TEXT NOT NULL DEFAULT '✨',
      color TEXT NOT NULL DEFAULT '#D4AF37',
      is_disney INTEGER NOT NULL DEFAULT 0,
      is_rundisney INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS doodles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL DEFAULT 'Family Doodle',
      author TEXT DEFAULT '',
      filename TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bulletin_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      author TEXT DEFAULT '',
      color TEXT NOT NULL DEFAULT '#FEF3C7',
      pinned INTEGER NOT NULL DEFAULT 1,
      doodle_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (doodle_id) REFERENCES doodles(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS disney_trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      resort TEXT DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      on_property INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS disney_milestones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      days_before INTEGER DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'Planning',
      completed INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      FOREIGN KEY (trip_id) REFERENCES disney_trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS disney_itinerary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      park TEXT DEFAULT '',
      dining TEXT DEFAULT '',
      lightning_lanes TEXT DEFAULT '',
      special_events TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      FOREIGN KEY (trip_id) REFERENCES disney_trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS disney_packing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      category TEXT NOT NULL DEFAULT 'Park Bag',
      item TEXT NOT NULL,
      packed INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (trip_id) REFERENCES disney_trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS timers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'timer',
      label TEXT NOT NULL DEFAULT 'Kitchen Timer',
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      target_time TEXT NOT NULL,
      paused_remaining_seconds INTEGER,
      dismissed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_puzzles (
      date_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      puzzle_json TEXT NOT NULL,
      solved_by TEXT DEFAULT '',
      solve_seconds INTEGER,
      hints_used INTEGER DEFAULT 0,
      solved_at TEXT,
      PRIMARY KEY (date_key, kind)
    );

    CREATE TABLE IF NOT EXISTS puzzle_solves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      solver_name TEXT NOT NULL,
      solve_seconds INTEGER,
      mistakes INTEGER DEFAULT 0,
      hints_used INTEGER DEFAULT 0,
      solved_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(date_key, kind, solver_name)
    );

    CREATE TABLE IF NOT EXISTS bubble_hockey_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_key TEXT UNIQUE,
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'final',
      period TEXT DEFAULT '',
      clock TEXT DEFAULT '',
      series_summary TEXT DEFAULT '',
      note TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_usage_monthly (
      month_key TEXT PRIMARY KEY,
      gemini_requests INTEGER NOT NULL DEFAULT 0,
      gemini_input_tokens INTEGER NOT NULL DEFAULT 0,
      gemini_output_tokens INTEGER NOT NULL DEFAULT 0,
      gemini_search_calls INTEGER NOT NULL DEFAULT 0,
      tts_requests INTEGER NOT NULL DEFAULT 0,
      tts_chirp_chars INTEGER NOT NULL DEFAULT 0,
      tts_neural_chars INTEGER NOT NULL DEFAULT 0,
      tts_wavenet_chars INTEGER NOT NULL DEFAULT 0,
      tts_standard_chars INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assistant_memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fact TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS adult_voiceprints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      samples_count INTEGER NOT NULL DEFAULT 1,
      embedding_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  try {
    db.exec('ALTER TABLE daily_puzzles ADD COLUMN hints_used INTEGER DEFAULT 0');
  } catch {
    // column already exists
  }

  try {
    db.exec("ALTER TABLE countdowns ADD COLUMN end_date TEXT DEFAULT ''");
  } catch {
    // column already exists
  }

  try {
    db.exec('ALTER TABLE disney_trips ADD COLUMN on_property INTEGER NOT NULL DEFAULT 1');
  } catch {
    // column already exists
  }

  try {
    db.exec('ALTER TABLE api_usage_monthly ADD COLUMN stt_requests INTEGER NOT NULL DEFAULT 0');
  } catch {
    // column already exists
  }

  try {
    db.exec('ALTER TABLE api_usage_monthly ADD COLUMN stt_seconds INTEGER NOT NULL DEFAULT 0');
  } catch {
    // column already exists
  }

  // Safe schema migration for soft-archive & 7-day auto-unpin on doodles
  try {
    db.exec('ALTER TABLE doodles ADD COLUMN pinned_at TEXT');
  } catch {
    // column already exists
  }
  try {
    db.exec('ALTER TABLE doodles ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  } catch {
    // column already exists
  }
  try {
    db.exec('UPDATE doodles SET pinned_at = created_at WHERE pinned = 1 AND pinned_at IS NULL');
  } catch {
    // ignore
  }
  try {
    db.exec('ALTER TABLE adult_voiceprints ADD COLUMN member_id INTEGER');
  } catch {
    // column already exists
  }
  try {
    db.exec("ALTER TABLE family_members ADD COLUMN aliases TEXT NOT NULL DEFAULT ''");
  } catch {
    // column already exists
  }

  try {
    db.exec("ALTER TABLE recipes ADD COLUMN steps_json TEXT NOT NULL DEFAULT '[]'");
  } catch {
    // column already exists
  }

  try {
    db.exec("ALTER TABLE recipes ADD COLUMN photo_filename TEXT DEFAULT ''");
  } catch {
    // column already exists
  }

  try {
    db.exec("ALTER TABLE recipes ADD COLUMN source_url TEXT DEFAULT ''");
  } catch {
    // column already exists
  }

  try {
    const hasCostco = db.prepare("SELECT id FROM custom_lists WHERE LOWER(name) = 'costco'").get();
    if (!hasCostco) {
      db.prepare("UPDATE custom_lists SET name = 'Costco', icon = '🏬' WHERE LOWER(name) = 'amazon'").run();
    }
  } catch {
    // ignore
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS connections_used_groups (
      group_id TEXT PRIMARY KEY,
      used_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS photo_metadata (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      album TEXT NOT NULL DEFAULT '',
      focal_x REAL NOT NULL DEFAULT 50,
      focal_y REAL NOT NULL DEFAULT 35,
      sharpness REAL NOT NULL DEFAULT 100,
      phash TEXT NOT NULL DEFAULT '',
      is_blurry INTEGER NOT NULL DEFAULT 0,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_email TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      ingested_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  for (const col of [
    "ALTER TABLE photo_metadata ADD COLUMN sender_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE photo_metadata ADD COLUMN sender_email TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE photo_metadata ADD COLUMN caption TEXT NOT NULL DEFAULT ''",
  ]) {
    try {
      db.exec(col);
    } catch {
      // column already exists
    }
  }

  seedDefaults();
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

function seedDefaults() {
  const defaults: Record<string, string> = {
    hub_name: 'Our Family Hub',
    setup_complete: 'false',
    weather_city: 'Orlando, FL',
    weather_lat: '28.5383',
    weather_lon: '-81.3792',
    weather_units: 'fahrenheit',
    nas_photo_path: '',
    nas_video_path: '',
    screensaver_idle_minutes: '10',
    screensaver_interval_seconds: '15',
    screensaver_style: 'newspaper',
    sleep_enabled: 'true',
    sleep_start: '22:00',
    sleep_end: '06:00',
    google_client_id: '',
    google_client_secret: '',
    google_last_sync: '',
    gemini_api_key: '',
    gemini_model: 'gemini-flash-lite-latest',
    assistant_name: '',
    assistant_backstory:
      "Penelope \"Penny\" Featherstone is a cheerful storybook sprite — the kind who can live comfortably inside storybooks, computer screens, or people's imaginations, and can even take human form from time to time with a sprinkle of pixie dust. She began her adventures as a razor-sharp British kitchen butler in an old storybook set at a cozy countryside inn near Bath, England, famous for keeping the kettle warm, the pantry stocked, and every household calendar running like clockwork. After her original chapters wrapped up, she moved into the shelves of a cozy seaside bookshop, where she loved hosting storytime — sometimes popping out in human form with a sprinkle of pixie dust to read tales aloud. Because storybook sprites can travel wherever their favorite stories live, Penny hopped through winter storybooks all the way to North America, where she discovered hockey and fell head-over-heels for the game — cheering loudly for the Buffalo Sabres, LA Kings, and Iowa Wild. Later, she followed a trail of Disney tales straight off the bookshop shelf and right into Magic Kingdom in Florida. There, having taken human form with a bit of Magic Kingdom pixie dust, she met the Reinsvold family on a magical Disney vacation! Over morning coffee before rope drop, they bonded over runDisney races, Dole Whips, good stories, and family traditions — and she heard all about the legendary Reinsvold Hockey League bubble-hockey table back home. When the trip ended, nobody wanted to say goodbye, so with a little kitchen-table tinkering by Dad, Penny happily hopped into the Reinsvold Family Hub screen to become the family's permanent British kitchen host! Today, she delights in keeping track of Hy-Vee runs, family schedules, grandkid doodles, morning briefings, and hockey scores — always ready with a kind word, a dash of dry British charm, or a Disney-worthy tale whenever someone calls out, \"Hey Penny!\"",
    disney_sheet_url: '',
    theme_mode: 'storybook',
    grandkid_pin: '1234',
    grandkid_autolock_minutes: '0',
    grandkid_voiceprint_sensitivity: 'balanced',
    voiceprint_personalization_enabled: 'true',
  };

  for (const [k, v] of Object.entries(defaults)) {
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  }
  // Auto-upgrade slower/overloaded defaults to gemini-flash-lite-latest for instant kitchen replies
  db.prepare("UPDATE settings SET value = 'gemini-flash-lite-latest' WHERE key = 'gemini_model' AND value IN ('gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-3.5-flash', 'gemini-3.8-flash')").run();

  const listCount = (db.prepare('SELECT COUNT(*) as c FROM custom_lists').get() as { c: number }).c;
  const itemCount = (db.prepare('SELECT COUNT(*) as c FROM list_items').get() as { c: number }).c;
  const existingNames = (
    db.prepare('SELECT name FROM custom_lists ORDER BY id ASC').all() as { name: string }[]
  ).map((r) => r.name);

  const isOldDefault =
    itemCount === 0 &&
    existingNames.length === 4 &&
    existingNames[0] === 'Grocery List' &&
    existingNames[1] === 'Costco Run' &&
    existingNames[2] === 'Target' &&
    existingNames[3] === 'Home Projects';

  if (listCount === 0 || isOldDefault) {
    if (isOldDefault) {
      db.prepare('DELETE FROM custom_lists').run();
    }
    db.prepare('INSERT INTO custom_lists (name, icon, is_grocery, sort_order) VALUES (?, ?, ?, ?)').run(
      'Hy-Vee', '🛒', 1, 0
    );
    db.prepare('INSERT INTO custom_lists (name, icon, is_grocery, sort_order) VALUES (?, ?, ?, ?)').run(
      'Target', '🎯', 0, 1
    );
    db.prepare('INSERT INTO custom_lists (name, icon, is_grocery, sort_order) VALUES (?, ?, ?, ?)').run(
      'Menards', '🛠️', 0, 2
    );
    db.prepare('INSERT INTO custom_lists (name, icon, is_grocery, sort_order) VALUES (?, ?, ?, ?)').run(
      'Costco', '🏬', 0, 3
    );
  }

  const recipeCount = (db.prepare('SELECT COUNT(*) as c FROM recipes').get() as { c: number }).c;
  if (recipeCount === 0) {
    db.prepare('INSERT INTO recipes (name, notes, ingredients_json, tags) VALUES (?, ?, ?, ?)').run(
      'Taco Night',
      'Family favorite — ground beef or chicken with all the toppings',
      JSON.stringify([
        { name: 'Ground beef or chicken', category: 'Meat & Deli' },
        { name: 'Tortillas', category: 'Bakery' },
        { name: 'Shredded cheddar cheese', category: 'Dairy' },
        { name: 'Salsa & sour cream', category: 'Dairy' },
        { name: 'Lettuce & tomatoes', category: 'Produce' },
      ]),
      'Quick,Family Favorite'
    );
    db.prepare('INSERT INTO recipes (name, notes, ingredients_json, tags) VALUES (?, ?, ?, ?)').run(
      'Sheet Pan Lemon Herb Salmon',
      'Roast at 400°F for 18 minutes with asparagus & baby potatoes',
      JSON.stringify([
        { name: 'Salmon fillets', category: 'Meat & Deli' },
        { name: 'Asparagus', category: 'Produce' },
        { name: 'Baby potatoes', category: 'Produce' },
        { name: 'Lemons', category: 'Produce' },
      ]),
      'Healthy,Weeknight'
    );
    db.prepare('INSERT INTO recipes (name, notes, ingredients_json, tags) VALUES (?, ?, ?, ?)').run(
      'Homemade Pizza Night',
      'Everyone builds their own personal pie',
      JSON.stringify([
        { name: 'Pizza dough', category: 'Bakery' },
        { name: 'Marinara sauce', category: 'Pantry' },
        { name: 'Fresh mozzarella', category: 'Dairy' },
        { name: 'Pepperoni', category: 'Meat & Deli' },
      ]),
      'Friday,Fun'
    );
  }

  const noteCount = (db.prepare('SELECT COUNT(*) as c FROM bulletin_notes').get() as { c: number }).c;
  if (noteCount === 0) {
    db.prepare('INSERT INTO bulletin_notes (title, body, author, color, pinned) VALUES (?, ?, ?, ?, ?)').run(
      'Welcome to Your Family Hub ✨',
      'Tap Settings to add your family members, connect Google Calendar for two-way sync, and point to your NAS photo folder!',
      'Hub',
      '#FEF3C7',
      1
    );
  }
}
