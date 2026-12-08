import { Router } from 'express';
import { db, getSetting, setSetting } from '../db/database.js';

export const disneyRouter = Router();

/**
 * RFC-4180 compliant CSV parser (handles quoted multi-line cells cleanly).
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function parseSheetDate(raw: string, fallbackYear: number): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  // Matches "Mon Jan 4", "Tues Jan 5", "Thurs Jan 7", "Jan 10", etc.
  const m = clean.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i);
  if (!m) return null;
  const mon = MONTH_MAP[m[1].toLowerCase().slice(0, 3)];
  const day = Number(m[2]);
  if (!mon || day < 1 || day > 31) return null;
  return `${fallbackYear}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function cleanCell(raw?: string): string {
  return (raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' · ');
}

function subtractDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function createDefaultMilestones(tripId: number, startDate: string, onProperty = true) {
  const llDays = onProperty ? 7 : 3;
  const milestones = [
    {
      title: '60-Day Advance Dining & Enchanting Extras Window Opens (6:00 AM ET)',
      daysBefore: 60,
      category: 'Dining',
      notes: 'Book table-service dining, Bibbidi Bobbidi Boutique, Savi’s, dessert parties',
    },
    {
      title: onProperty
        ? 'Lightning Lane Multi Pass & Single Pass Window (7 Days — On-Property Resort)'
        : 'Lightning Lane Multi Pass & Single Pass Window (3 Days — Off-Property)',
      daysBefore: llDays,
      category: 'Parks',
      notes: onProperty
        ? 'Opens 7:00 AM ET for Disney Resort guests'
        : 'Opens 7:00 AM ET for off-property guests',
    },
    {
      title: 'Pack Park Bags, Portable Chargers & Rain Ponchos',
      daysBefore: 2,
      category: 'Packing',
      notes: 'Double-check IDs, runDisney waiver/Expo pass if racing, and sunscreen',
    },
  ];

  for (const m of milestones) {
    db.prepare(
      `INSERT INTO disney_milestones (trip_id, title, due_date, days_before, category, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(tripId, m.title, subtractDays(startDate, m.daysBefore), m.daysBefore, m.category, m.notes);
  }
}

function createDefaultPacking(tripId: number) {
  const items = [
    ['Travel Docs', 'IDs, Boarding Passes & Resort Confirmation'],
    ['Travel Docs', 'My Disney Experience App Updated + Payment Method'],
    ['Park Bag', 'Portable Phone Chargers (FuelRod / Anker) & Cables'],
    ['Park Bag', 'Refillable Insulated Water Bottles'],
    ['Park Bag', 'Rain Ponchos / Compact Umbrellas'],
    ['Park Bag', 'Sunscreen, Lip Balm & Cooling Towels'],
    ['MagicBands & Tech', 'MagicBand+ & Charging Pucks'],
    ['MagicBands & Tech', 'Mickey Ears & Loungefly Backpack'],
    ['Clothing', 'Broken-in Walking Shoes (2 pairs recommended)'],
    ['Clothing', 'Matching Family Park Shirts'],
    ['runDisney Gear', 'Race Outfit, Running Shoes & Body Glide'],
    ['runDisney Gear', 'Expo Check-In Pass & Early Morning Wake-Up Fuel'],
  ];
  for (const [category, item] of items) {
    db.prepare('INSERT INTO disney_packing (trip_id, category, item) VALUES (?, ?, ?)').run(tripId, category, item);
  }
}

function createDefaultItinerary(tripId: number, startDate: string, endDate: string) {
  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  const diffDays = Math.min(14, Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000)));
  for (let i = 0; i <= diffDays; i++) {
    const date = addDays(startDate, i);
    const label = i === 0 ? 'Arrival / Disney Springs' : i === diffDays ? 'Departure Day' : '';
    db.prepare('INSERT INTO disney_itinerary (trip_id, date, park) VALUES (?, ?, ?)').run(tripId, date, label);
  }
}

// --- Get active Disney Trip + all sub-records + runDisney Google Calendar events ---
disneyRouter.get('/disney', (_req, res) => {
  const trips = db.prepare('SELECT * FROM disney_trips ORDER BY is_active DESC, start_date ASC').all() as {
    id: number;
    name: string;
    resort: string;
    start_date: string;
    end_date: string;
    notes: string;
    is_active: number;
  }[];

  const activeTrip = trips[0] || null;
  let milestones: unknown[] = [];
  let itinerary: unknown[] = [];
  let packing: unknown[] = [];

  if (activeTrip) {
    milestones = db
      .prepare('SELECT * FROM disney_milestones WHERE trip_id = ? ORDER BY due_date ASC, id ASC')
      .all(activeTrip.id);
    itinerary = db
      .prepare('SELECT * FROM disney_itinerary WHERE trip_id = ? ORDER BY date ASC')
      .all(activeTrip.id);
    packing = db
      .prepare('SELECT * FROM disney_packing WHERE trip_id = ? ORDER BY packed ASC, category ASC, id ASC')
      .all(activeTrip.id);
  }

  // Pull runDisney training events synced from selected Google Calendars (or local runDisney events)
  const runDisneyEvents = db
    .prepare(
      `SELECT e.*, c.summary AS calendar_summary
       FROM calendar_events e
       LEFT JOIN google_calendars c ON c.id = e.google_calendar_id
       WHERE (e.google_calendar_id IS NULL OR COALESCE(c.selected, 1) = 1)
         AND (
           e.is_rundisney = 1
           OR lower(e.title) LIKE '%rundisney%'
           OR lower(e.title) LIKE '%run disney%'
         )
       ORDER BY e.start_time ASC`
    )
    .all();

  const runDisneyCountdowns = db
    .prepare('SELECT * FROM countdowns WHERE is_rundisney = 1 ORDER BY target_date ASC')
    .all();

  res.json({
    trips,
    activeTrip,
    milestones,
    itinerary,
    packing,
    runDisneyEvents,
    runDisneyCountdowns,
    sheetUrl: getSetting('disney_sheet_url', ''),
  });
});

// --- Sync Active Disney Trip Itinerary & Packing List from Published Google Sheet CSV ---
disneyRouter.post('/disney/sync-sheet', async (req, res) => {
  try {
    const incomingUrl = String(req.body?.url || getSetting('disney_sheet_url', '')).trim();
    if (!incomingUrl) {
      return res.status(400).json({ error: 'Google Sheet CSV URL is required.' });
    }

    // Normalize normal Google Sheets share URLs to CSV export if needed
    let fetchUrl = incomingUrl;
    const normalMatch = incomingUrl.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (normalMatch && !incomingUrl.includes('/d/e/') && !incomingUrl.includes('output=csv') && !incomingUrl.includes('format=csv')) {
      fetchUrl = `https://docs.google.com/spreadsheets/d/${normalMatch[1]}/export?format=csv`;
    }

    setSetting('disney_sheet_url', incomingUrl);

    const activeTrip = db
      .prepare('SELECT * FROM disney_trips ORDER BY is_active DESC, start_date ASC LIMIT 1')
      .get() as { id: number; start_date: string } | undefined;

    if (!activeTrip) {
      return res.status(400).json({ error: 'Create a Disney trip first before syncing a sheet.' });
    }

    const tripYear = Number(activeTrip.start_date.slice(0, 4)) || new Date().getFullYear();
    const response = await fetch(fetchUrl, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) {
      return res.status(502).json({ error: `Could not fetch Google Sheet (${response.status})` });
    }

    const csvText = await response.text();
    const rows = parseCsv(csvText);

    // 1. Find itinerary header row ("Day", "Race", "Park", "Meals", "Notes")
    let headerIdx = -1;
    let colDay = 0;
    let colRace = 1;
    let colPark = 2;
    let colMeals = 3;
    let colNotes = 4;

    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const lowerRow = rows[i].map((c) => c.trim().toLowerCase());
      const dIdx = lowerRow.findIndex((c) => c === 'day' || c === 'date');
      const pIdx = lowerRow.findIndex((c) => c.includes('park'));
      if (dIdx >= 0 && pIdx >= 0) {
        headerIdx = i;
        colDay = dIdx;
        colPark = pIdx;
        const rIdx = lowerRow.findIndex((c) => c.includes('race') || c.includes('event'));
        const mIdx = lowerRow.findIndex((c) => c.includes('meal') || c.includes('dining'));
        const nIdx = lowerRow.findIndex((c) => c.includes('note'));
        if (rIdx >= 0) colRace = rIdx;
        if (mIdx >= 0) colMeals = mIdx;
        if (nIdx >= 0) colNotes = nIdx;
        break;
      }
    }

    let syncedDays = 0;
    if (headerIdx >= 0) {
      for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        const isoDate = parseSheetDate(r[colDay] || '', tripYear);
        if (!isoDate) {
          // Stop itinerary scan once we hit blank rows after dates started
          if (syncedDays > 0 && r.every((c) => !c.trim())) break;
          continue;
        }

        const specialEvents = cleanCell(r[colRace]);
        const park = cleanCell(r[colPark]);
        const dining = cleanCell(r[colMeals]);
        const notes = cleanCell(r[colNotes]);

        // Skip completely empty travel buffer days (like Mon Jan 4 or Fri Jan 15 if blank)
        if (!specialEvents && !park && !dining && !notes) continue;

        const existing = db
          .prepare('SELECT id FROM disney_itinerary WHERE trip_id = ? AND date = ?')
          .get(activeTrip.id, isoDate) as { id: number } | undefined;

        if (existing) {
          db.prepare(
            `UPDATE disney_itinerary
             SET park = ?, dining = ?, special_events = ?, notes = ?
             WHERE id = ?`
          ).run(park, dining, specialEvents, notes, existing.id);
        } else {
          db.prepare(
            `INSERT INTO disney_itinerary (trip_id, date, park, dining, special_events, notes)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(activeTrip.id, isoDate, park, dining, specialEvents, notes);
        }
        syncedDays++;
      }
    }

    // 2. Also pull new Packing List items if a "Packing List" column header exists in the sheet
    let addedPacking = 0;
    for (let i = 0; i < rows.length; i++) {
      const packCol = rows[i].findIndex((c) => c.trim().toLowerCase() === 'packing list');
      if (packCol >= 0) {
        const existingItems = new Set(
          (db.prepare('SELECT item FROM disney_packing WHERE trip_id = ?').all(activeTrip.id) as { item: string }[]).map(
            (x) => x.item.trim().toLowerCase()
          )
        );
        for (let j = i + 1; j < rows.length; j++) {
          const val = cleanCell(rows[j][packCol]);
          if (!val) break;
          if (/^things to do before$/i.test(val)) break;
          if (!existingItems.has(val.toLowerCase())) {
            db.prepare('INSERT INTO disney_packing (trip_id, category, item) VALUES (?, ?, ?)').run(
              activeTrip.id,
              'From Google Sheet',
              val
            );
            existingItems.add(val.toLowerCase());
            addedPacking++;
          }
        }
        break;
      }
    }

    res.json({ ok: true, syncedDays, addedPacking });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Google Sheet sync failed' });
  }
});

// --- Create Disney Trip ---
disneyRouter.post('/disney/trips', (req, res) => {
  const { name, resort = '', start_date, end_date, on_property = true, notes = '', auto_populate = true } = req.body;
  if (!name?.trim() || !start_date || !end_date) {
    return res.status(400).json({ error: 'Trip name, start_date, and end_date are required' });
  }
  const isOnProperty = Boolean(on_property);
  db.prepare('UPDATE disney_trips SET is_active = 0').run();
  const info = db
    .prepare(
      'INSERT INTO disney_trips (name, resort, start_date, end_date, on_property, notes, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
    )
    .run(name.trim(), resort.trim(), start_date, end_date, isOnProperty ? 1 : 0, notes);
  const tripId = Number(info.lastInsertRowid);

  if (auto_populate) {
    createDefaultMilestones(tripId, start_date, isOnProperty);
    createDefaultPacking(tripId);
    createDefaultItinerary(tripId, start_date, end_date);
  }

  res.status(201).json(db.prepare('SELECT * FROM disney_trips WHERE id = ?').get(tripId));
});

disneyRouter.put('/disney/trips/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, resort, start_date, end_date, on_property, notes, is_active } = req.body;
  if (is_active) {
    db.prepare('UPDATE disney_trips SET is_active = 0').run();
  }
  db.prepare(
    `UPDATE disney_trips
     SET name = COALESCE(?, name),
         resort = COALESCE(?, resort),
         start_date = COALESCE(?, start_date),
         end_date = COALESCE(?, end_date),
         on_property = COALESCE(?, on_property),
         notes = COALESCE(?, notes),
         is_active = COALESCE(?, is_active)
     WHERE id = ?`
  ).run(
    name ?? null,
    resort ?? null,
    start_date ?? null,
    end_date ?? null,
    on_property !== undefined ? (on_property ? 1 : 0) : null,
    notes ?? null,
    is_active ? 1 : null,
    id
  );

  const updated = db.prepare('SELECT * FROM disney_trips WHERE id = ?').get(id) as
    | { id: number; start_date: string; on_property: number }
    | undefined;

  if (updated && (on_property !== undefined || start_date !== undefined)) {
    const isOnProperty = Boolean(updated.on_property);
    const llDays = isOnProperty ? 7 : 3;
    const llTitle = isOnProperty
      ? 'Lightning Lane Multi Pass & Single Pass Window (7 Days — On-Property Resort)'
      : 'Lightning Lane Multi Pass & Single Pass Window (3 Days — Off-Property)';
    const llNotes = isOnProperty
      ? 'Opens 7:00 AM ET for Disney Resort guests'
      : 'Opens 7:00 AM ET for off-property guests';
    db.prepare(
      `UPDATE disney_milestones
       SET title = ?,
           due_date = ?,
           days_before = ?,
           notes = ?
       WHERE trip_id = ? AND lower(title) LIKE '%lightning lane%'`
    ).run(llTitle, subtractDays(updated.start_date, llDays), llDays, llNotes, id);
  }

  res.json(updated);
});

disneyRouter.delete('/disney/trips/:id', (req, res) => {
  db.prepare('DELETE FROM disney_trips WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Milestones ---
disneyRouter.post('/disney/milestones', (req, res) => {
  const { trip_id, title, due_date, category = 'Planning', notes = '' } = req.body;
  if (!trip_id || !title?.trim() || !due_date) {
    return res.status(400).json({ error: 'trip_id, title, and due_date are required' });
  }
  const info = db
    .prepare('INSERT INTO disney_milestones (trip_id, title, due_date, category, notes) VALUES (?, ?, ?, ?, ?)')
    .run(Number(trip_id), title.trim(), due_date, category, notes);
  res.status(201).json(db.prepare('SELECT * FROM disney_milestones WHERE id = ?').get(info.lastInsertRowid));
});

disneyRouter.put('/disney/milestones/:id', (req, res) => {
  const id = Number(req.params.id);
  const { completed, title, due_date, notes } = req.body;
  db.prepare(
    `UPDATE disney_milestones
     SET completed = COALESCE(?, completed),
         title = COALESCE(?, title),
         due_date = COALESCE(?, due_date),
         notes = COALESCE(?, notes)
     WHERE id = ?`
  ).run(completed !== undefined ? (completed ? 1 : 0) : null, title ?? null, due_date ?? null, notes ?? null, id);
  res.json(db.prepare('SELECT * FROM disney_milestones WHERE id = ?').get(id));
});

disneyRouter.delete('/disney/milestones/:id', (req, res) => {
  db.prepare('DELETE FROM disney_milestones WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Park Day Itinerary ---
disneyRouter.post('/disney/itinerary', (req, res) => {
  const { trip_id, date, park = '', dining = '', lightning_lanes = '', special_events = '', notes = '' } = req.body;
  if (!trip_id || !date) return res.status(400).json({ error: 'trip_id and date required' });
  const info = db
    .prepare(
      `INSERT INTO disney_itinerary (trip_id, date, park, dining, lightning_lanes, special_events, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(Number(trip_id), date, park, dining, lightning_lanes, special_events, notes);
  res.status(201).json(db.prepare('SELECT * FROM disney_itinerary WHERE id = ?').get(info.lastInsertRowid));
});

disneyRouter.put('/disney/itinerary/:id', (req, res) => {
  const id = Number(req.params.id);
  const { park, dining, lightning_lanes, special_events, notes } = req.body;
  db.prepare(
    `UPDATE disney_itinerary
     SET park = COALESCE(?, park),
         dining = COALESCE(?, dining),
         lightning_lanes = COALESCE(?, lightning_lanes),
         special_events = COALESCE(?, special_events),
         notes = COALESCE(?, notes)
     WHERE id = ?`
  ).run(park ?? null, dining ?? null, lightning_lanes ?? null, special_events ?? null, notes ?? null, id);
  res.json(db.prepare('SELECT * FROM disney_itinerary WHERE id = ?').get(id));
});

disneyRouter.delete('/disney/itinerary/:id', (req, res) => {
  db.prepare('DELETE FROM disney_itinerary WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Packing Checklist ---
disneyRouter.post('/disney/packing', (req, res) => {
  const { trip_id, category = 'Park Bag', item } = req.body;
  if (!trip_id || !item?.trim()) return res.status(400).json({ error: 'trip_id and item required' });
  const info = db
    .prepare('INSERT INTO disney_packing (trip_id, category, item) VALUES (?, ?, ?)')
    .run(Number(trip_id), category, item.trim());
  res.status(201).json(db.prepare('SELECT * FROM disney_packing WHERE id = ?').get(info.lastInsertRowid));
});

disneyRouter.put('/disney/packing/:id', (req, res) => {
  const id = Number(req.params.id);
  const { packed, item, category } = req.body;
  db.prepare(
    `UPDATE disney_packing
     SET packed = COALESCE(?, packed),
         item = COALESCE(?, item),
         category = COALESCE(?, category)
     WHERE id = ?`
  ).run(packed !== undefined ? (packed ? 1 : 0) : null, item ?? null, category ?? null, id);
  res.json(db.prepare('SELECT * FROM disney_packing WHERE id = ?').get(id));
});

disneyRouter.delete('/disney/packing/:id', (req, res) => {
  db.prepare('DELETE FROM disney_packing WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
