import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, doodlesDir, getSetting } from '../db/database.js';
import { broadcastHubEvent } from '../services/hubEvents.js';
import { recordGeminiUsage } from '../services/usageTracker.js';

const RECIPE_PHOTOS_DIR = path.resolve(process.cwd(), 'data', 'recipe-photos');
fs.mkdirSync(RECIPE_PHOTOS_DIR, { recursive: true });

export const familyRouter = Router();

// --- To-Dos ---
familyRouter.get('/todos', (_req, res) => {
  const rows = db.prepare('SELECT * FROM todos ORDER BY completed ASC, due_date ASC, id DESC').all();
  res.json(rows);
});

familyRouter.post('/todos', (req, res) => {
  const { title, member_id = null, due_date = null, priority = 'normal' } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'Title is required' });
  const info = db
    .prepare('INSERT INTO todos (member_id, title, due_date, priority) VALUES (?, ?, ?, ?)')
    .run(member_id ? Number(member_id) : null, title.trim(), due_date || null, priority);
  const created = db.prepare('SELECT * FROM todos WHERE id = ?').get(info.lastInsertRowid);
  broadcastHubEvent({ type: 'todos_update' });
  res.status(201).json(created);
});

familyRouter.put('/todos/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, completed, member_id, due_date, priority } = req.body;
  db.prepare(
    `UPDATE todos
     SET title = COALESCE(?, title),
         completed = COALESCE(?, completed),
         member_id = CASE WHEN ? THEN ? ELSE member_id END,
         due_date = COALESCE(?, due_date),
         priority = COALESCE(?, priority)
     WHERE id = ?`
  ).run(
    title !== undefined ? String(title).trim() : null,
    completed !== undefined ? (completed ? 1 : 0) : null,
    member_id !== undefined ? 1 : 0,
    member_id ? Number(member_id) : null,
    due_date !== undefined ? due_date : null,
    priority ?? null,
    id
  );
  const updated = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
  broadcastHubEvent({ type: 'todos_update' });
  res.json(updated);
});

familyRouter.delete('/todos/:id', (req, res) => {
  db.prepare('DELETE FROM todos WHERE id = ?').run(Number(req.params.id));
  broadcastHubEvent({ type: 'todos_update' });
  res.json({ ok: true });
});

// --- Recipes (Saved Favorite Meals + Cooking Mode) ---
familyRouter.get('/recipe-photos/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!safeName) return res.status(400).end();
  const fullPath = path.join(RECIPE_PHOTOS_DIR, safeName);
  if (!fs.existsSync(fullPath)) return res.status(404).end();
  res.sendFile(fullPath);
});

familyRouter.get('/recipes', (_req, res) => {
  const rows = db.prepare('SELECT * FROM recipes ORDER BY name ASC').all() as {
    id: number;
    name: string;
    notes: string;
    ingredients_json: string;
    steps_json?: string;
    photo_filename?: string;
    source_url?: string;
    tags: string;
  }[];
  res.json(
    rows.map((r) => ({
      ...r,
      ingredients: safeParseJson(r.ingredients_json, []),
      steps: safeParseJson(r.steps_json || '[]', []),
      photo_filename: r.photo_filename || '',
      source_url: r.source_url || '',
    }))
  );
});

familyRouter.post('/recipes', (req, res) => {
  const { name, notes = '', ingredients = [], steps = [], photo_filename = '', source_url = '', tags = '' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Recipe name is required' });
  const info = db
    .prepare(
      'INSERT INTO recipes (name, notes, ingredients_json, steps_json, photo_filename, source_url, tags) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      name.trim(),
      notes,
      JSON.stringify(ingredients),
      JSON.stringify(Array.isArray(steps) ? steps : []),
      String(photo_filename || ''),
      String(source_url || ''),
      tags
    );
  const created = db.prepare('SELECT * FROM recipes WHERE id = ?').get(info.lastInsertRowid) as {
    ingredients_json: string;
    steps_json?: string;
  };
  res.status(201).json({
    ...created,
    ingredients: safeParseJson(created.ingredients_json, []),
    steps: safeParseJson(created.steps_json || '[]', []),
  });
});

familyRouter.put('/recipes/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, notes, ingredients, steps, tags } = req.body;
  const existing = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as
    | {
        id: number;
        name: string;
        notes: string;
        ingredients_json: string;
        steps_json?: string;
        tags: string;
      }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Recipe not found' });

  db.prepare(
    'UPDATE recipes SET name = ?, notes = ?, ingredients_json = ?, steps_json = ?, tags = ? WHERE id = ?'
  ).run(
    name !== undefined ? String(name).trim() : existing.name,
    notes !== undefined ? String(notes) : existing.notes,
    ingredients !== undefined ? JSON.stringify(ingredients) : existing.ingredients_json,
    steps !== undefined ? JSON.stringify(steps) : existing.steps_json || '[]',
    tags !== undefined ? String(tags) : existing.tags,
    id
  );
  const updated = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as {
    ingredients_json: string;
    steps_json?: string;
  };
  res.json({
    ...updated,
    ingredients: safeParseJson(updated.ingredients_json, []),
    steps: safeParseJson(updated.steps_json || '[]', []),
  });
});

familyRouter.post('/recipes/magic-import', async (req, res) => {
  try {
    const apiKey = getSetting('gemini_api_key', '').trim();
    if (!apiKey) {
      return res.status(400).json({ error: 'Please add your Google Gemini API key in Settings first.' });
    }
    const model = getSetting('gemini_model', 'gemini-flash-lite-latest').trim() || 'gemini-flash-lite-latest';

    const imageBase64 = String(req.body?.imageBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'image/jpeg').trim();
    const url = String(req.body?.url || '').trim();
    const text = String(req.body?.text || '').trim();

    if (!imageBase64 && !url && !text) {
      return res.status(400).json({ error: 'Provide a recipe photo, website URL, or recipe text.' });
    }

    // 1. Save uploaded recipe card / cookbook photo permanently to data/recipe-photos/
    let savedPhotoFilename = '';
    if (imageBase64) {
      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
      savedPhotoFilename = `recipe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      fs.writeFileSync(path.join(RECIPE_PHOTOS_DIR, savedPhotoFilename), Buffer.from(cleanB64, 'base64'));
    }

    // 2. Fetch webpage content if URL was provided
    let urlContext = '';
    if (url) {
      try {
        const pageRes = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FamilyHub/1.0)' },
          signal: AbortSignal.timeout(10000),
        });
        const html = await pageRes.text();
        // Prefer JSON-LD Recipe blocks if present, otherwise clean visible text
        const ldMatches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
          .map((m) => m[1])
          .join('\n');
        const stripped = html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        urlContext = (ldMatches ? `JSON-LD:\n${ldMatches.slice(0, 12000)}\n\nPAGE TEXT:\n` : '') + stripped.slice(0, 12000);
      } catch (err) {
        return res.status(400).json({
          error: `Could not fetch recipe URL: ${err instanceof Error ? err.message : 'Network error'}`,
        });
      }
    }

    const prompt = `Extract a complete, clean kitchen recipe from the provided ${
      imageBase64 ? 'photo of a recipe card/cookbook page' : url ? 'recipe webpage' : 'recipe text'
    }.
Return ONLY valid JSON matching this exact shape:
{
  "name": "Recipe Title",
  "tags": "comma-separated tags like Dinner, Chicken, Quick, Family Favorite",
  "notes": "Short 1-2 sentence summary, prep/cook time, oven temp, or helpful tips",
  "ingredients": [
    { "name": "chicken breast", "quantity": "2 lbs", "category": "Meat & Deli" }
  ],
  "steps": [
    "Preheat oven to 375°F and grease a 9x13 baking dish.",
    "Season chicken and bake for 25 minutes until internal temp reaches 165°F."
  ]
}
For ingredient category use ONLY one of: Produce, Dairy, Meat & Deli, Bakery, Pantry, Frozen, Household, Other.
Keep steps clear, numbered-ready instructions in the right cooking order, preserving all temperatures and times.`;

    const parts: Record<string, unknown>[] = [{ text: prompt }];
    if (imageBase64) {
      const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      parts.push({ inline_data: { mime_type: mimeType, data: cleanB64 } });
    }
    if (urlContext) parts.push({ text: urlContext });
    if (text) parts.push({ text });

    const gemRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(25000),
      }
    );

    if (!gemRes.ok) {
      const errText = await gemRes.text();
      return res.status(500).json({ error: `Gemini error (${gemRes.status}): ${errText.slice(0, 220)}` });
    }

    const gemJson = (await gemRes.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    recordGeminiUsage({
      inputTokens: gemJson.usageMetadata?.promptTokenCount || 0,
      outputTokens: gemJson.usageMetadata?.candidatesTokenCount || 0,
      usedSearch: false,
    });

    const rawText = gemJson.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText.replace(/^```json\s*|\s*```$/g, '').trim()) as {
      name?: string;
      tags?: string;
      notes?: string;
      ingredients?: { name: string; quantity?: string; category?: string }[];
      steps?: string[];
    };

    const recipeName = String(parsed.name || 'Imported Recipe').trim();
    const ingredients = Array.isArray(parsed.ingredients)
      ? parsed.ingredients
          .filter((i) => i && i.name)
          .map((i) => ({
            name: String(i.name).trim(),
            quantity: String(i.quantity || '').trim(),
            category: String(i.category || 'Other').trim(),
          }))
      : [];
    const steps = Array.isArray(parsed.steps)
      ? parsed.steps.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const info = db
      .prepare(
        'INSERT INTO recipes (name, notes, ingredients_json, steps_json, photo_filename, source_url, tags) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        recipeName,
        String(parsed.notes || '').trim(),
        JSON.stringify(ingredients),
        JSON.stringify(steps),
        savedPhotoFilename,
        url,
        String(parsed.tags || '').trim()
      );

    const created = db.prepare('SELECT * FROM recipes WHERE id = ?').get(info.lastInsertRowid) as {
      id: number;
      name: string;
      notes: string;
      ingredients_json: string;
      steps_json: string;
      photo_filename: string;
      source_url: string;
      tags: string;
    };

    res.status(201).json({
      ...created,
      ingredients: safeParseJson(created.ingredients_json, []),
      steps: safeParseJson(created.steps_json, []),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Recipe import failed' });
  }
});

familyRouter.delete('/recipes/:id', (req, res) => {
  db.prepare('DELETE FROM recipes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Meal Plan ---
familyRouter.get('/meals', (req, res) => {
  const { start, end } = req.query;
  const rows = (
    start && end
      ? db.prepare('SELECT * FROM meal_plan WHERE date >= ? AND date <= ? ORDER BY date ASC').all(String(start), String(end))
      : db.prepare('SELECT * FROM meal_plan ORDER BY date ASC').all()
  ) as { id: number; date: string; meal_name: string; recipe_id: number | null; notes: string; ingredients_json: string }[];
  res.json(
    rows.map((r) => ({
      ...r,
      ingredients: safeParseJson(r.ingredients_json, []),
    }))
  );
});

familyRouter.put('/meals/:date', (req, res) => {
  const date = req.params.date;
  const { meal_name, recipe_id = null, notes = '', ingredients = [] } = req.body;
  if (!meal_name?.trim()) {
    db.prepare('DELETE FROM meal_plan WHERE date = ?').run(date);
    return res.json({ deleted: true, date });
  }
  db.prepare(
    `INSERT INTO meal_plan (date, meal_name, recipe_id, notes, ingredients_json)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       meal_name = excluded.meal_name,
       recipe_id = excluded.recipe_id,
       notes = excluded.notes,
       ingredients_json = excluded.ingredients_json`
  ).run(date, meal_name.trim(), recipe_id ? Number(recipe_id) : null, notes, JSON.stringify(ingredients));

  const row = db.prepare('SELECT * FROM meal_plan WHERE date = ?').get(date) as { ingredients_json: string };
  res.json({ ...row, ingredients: safeParseJson(row.ingredients_json, []) });
});

familyRouter.post('/meals/:date/send-to-grocery', (req, res) => {
  const date = req.params.date;
  const meal = db.prepare('SELECT * FROM meal_plan WHERE date = ?').get(date) as
    | { ingredients_json: string; meal_name: string }
    | undefined;
  if (!meal) return res.status(404).json({ error: 'Meal not found for that date' });

  const groceryList = db.prepare('SELECT id FROM custom_lists WHERE is_grocery = 1 ORDER BY id ASC LIMIT 1').get() as
    | { id: number }
    | undefined;
  if (!groceryList) return res.status(400).json({ error: 'No Grocery List found' });

  const ingredients = safeParseJson<{ name: string; category?: string }[]>(meal.ingredients_json, []);
  let added = 0;
  for (const ing of ingredients) {
    if (!ing.name?.trim()) continue;
    db.prepare('INSERT INTO list_items (list_id, name, category) VALUES (?, ?, ?)').run(
      groceryList.id,
      ing.name.trim(),
      ing.category || 'Other'
    );
    added++;
  }
  res.json({ added, listId: groceryList.id });
});

// --- Custom Lists & Items ---
familyRouter.get('/lists', (_req, res) => {
  const lists = db.prepare('SELECT * FROM custom_lists ORDER BY is_grocery DESC, sort_order ASC, id ASC').all() as {
    id: number;
    name: string;
    icon: string;
    is_grocery: number;
  }[];
  const items = db.prepare('SELECT * FROM list_items ORDER BY checked ASC, category ASC, id DESC').all() as {
    list_id: number;
  }[];

  res.json(
    lists.map((l) => ({
      ...l,
      items: items.filter((i) => i.list_id === l.id),
    }))
  );
});

familyRouter.post('/lists', (req, res) => {
  const { name, icon = '📝', is_grocery = false } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'List name is required' });
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM custom_lists').get() as { m: number }).m;
  const info = db
    .prepare('INSERT INTO custom_lists (name, icon, is_grocery, sort_order) VALUES (?, ?, ?, ?)')
    .run(name.trim(), icon, is_grocery ? 1 : 0, maxOrder + 1);
  const created = db.prepare('SELECT * FROM custom_lists WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ...created, items: [] });
});

familyRouter.delete('/lists/:id', (req, res) => {
  db.prepare('DELETE FROM custom_lists WHERE id = ? AND is_grocery = 0').run(Number(req.params.id));
  res.json({ ok: true });
});

familyRouter.post('/lists/:listId/items', (req, res) => {
  const listId = Number(req.params.listId);
  const { name, category = 'Other', quantity = '' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Item name is required' });
  const info = db
    .prepare('INSERT INTO list_items (list_id, name, category, quantity) VALUES (?, ?, ?, ?)')
    .run(listId, name.trim(), category, quantity);
  res.status(201).json(db.prepare('SELECT * FROM list_items WHERE id = ?').get(info.lastInsertRowid));
});

familyRouter.put('/list-items/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, category, quantity, checked } = req.body;
  db.prepare(
    `UPDATE list_items
     SET name = COALESCE(?, name),
         category = COALESCE(?, category),
         quantity = COALESCE(?, quantity),
         checked = COALESCE(?, checked)
     WHERE id = ?`
  ).run(
    name !== undefined ? String(name).trim() : null,
    category ?? null,
    quantity !== undefined ? String(quantity) : null,
    checked !== undefined ? (checked ? 1 : 0) : null,
    id
  );
  res.json(db.prepare('SELECT * FROM list_items WHERE id = ?').get(id));
});

familyRouter.delete('/list-items/:id', (req, res) => {
  db.prepare('DELETE FROM list_items WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

familyRouter.post('/lists/:listId/clear-checked', (req, res) => {
  db.prepare('DELETE FROM list_items WHERE list_id = ? AND checked = 1').run(Number(req.params.listId));
  res.json({ ok: true });
});

// --- Countdowns ---
familyRouter.get('/countdowns', (_req, res) => {
  res.json(db.prepare('SELECT * FROM countdowns ORDER BY target_date ASC, id ASC').all());
});

familyRouter.post('/countdowns', (req, res) => {
  const { title, target_date, end_date = '', icon = '✨', color = '#D4AF37', is_disney = false, is_rundisney = false, notes = '' } =
    req.body;
  if (!title?.trim() || !target_date) return res.status(400).json({ error: 'Title and target_date are required' });
  const info = db
    .prepare(
      'INSERT INTO countdowns (title, target_date, end_date, icon, color, is_disney, is_rundisney, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(title.trim(), target_date, end_date || '', icon, color, is_disney ? 1 : 0, is_rundisney ? 1 : 0, notes);
  res.status(201).json(db.prepare('SELECT * FROM countdowns WHERE id = ?').get(info.lastInsertRowid));
});

familyRouter.put('/countdowns/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, target_date, end_date, icon, color, notes } = req.body;
  if (title !== undefined && !String(title).trim()) {
    return res.status(400).json({ error: 'Title cannot be empty' });
  }
  db.prepare(
    `UPDATE countdowns
     SET title = COALESCE(?, title),
         target_date = COALESCE(?, target_date),
         end_date = COALESCE(?, end_date),
         icon = COALESCE(?, icon),
         color = COALESCE(?, color),
         notes = COALESCE(?, notes)
     WHERE id = ?`
  ).run(
    title !== undefined ? String(title).trim() : null,
    target_date ?? null,
    end_date !== undefined ? String(end_date || '') : null,
    icon ?? null,
    color ?? null,
    notes ?? null,
    id
  );
  const updated = db.prepare('SELECT * FROM countdowns WHERE id = ?').get(id);
  if (!updated) return res.status(404).json({ error: 'Countdown not found' });
  res.json(updated);
});

familyRouter.delete('/countdowns/:id', (req, res) => {
  db.prepare('DELETE FROM countdowns WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Bulletin Notes ---
familyRouter.get('/bulletin', (_req, res) => {
  res.json(db.prepare('SELECT * FROM bulletin_notes ORDER BY pinned DESC, id DESC').all());
});

familyRouter.post('/bulletin', (req, res) => {
  const { title = '', body, author = '', color = '#FEF3C7', pinned = true } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: 'Note body is required' });
  const info = db
    .prepare('INSERT INTO bulletin_notes (title, body, author, color, pinned) VALUES (?, ?, ?, ?, ?)')
    .run(title.trim(), body.trim(), author.trim(), color, pinned ? 1 : 0);
  res.status(201).json(db.prepare('SELECT * FROM bulletin_notes WHERE id = ?').get(info.lastInsertRowid));
});

familyRouter.delete('/bulletin/:id', (req, res) => {
  db.prepare('DELETE FROM bulletin_notes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- Doodles (Touchscreen Drawing Pad) ---
function withDoodleVersion(row: { id: number; filename: string; [key: string]: unknown }) {
  if (!row.filename || row.filename.startsWith('data:')) return row;
  try {
    const stat = fs.statSync(path.join(doodlesDir, row.filename));
    return { ...row, version: Math.floor(stat.mtimeMs) };
  } catch {
    return row;
  }
}

familyRouter.get('/doodles', (_req, res) => {
  // Automatically unpin active doodles whose last pin/edit is older than 7 days (never deletes them)
  db.prepare(
    `UPDATE doodles
     SET pinned = 0
     WHERE pinned = 1
       AND archived = 0
       AND datetime(COALESCE(pinned_at, created_at)) <= datetime('now', '-7 days')`
  ).run();

  const rows = db
    .prepare(
      'SELECT * FROM doodles ORDER BY archived ASC, pinned DESC, COALESCE(pinned_at, created_at) DESC, id DESC'
    )
    .all() as {
    id: number;
    filename: string;
    [key: string]: unknown;
  }[];
  res.json(rows.map(withDoodleVersion));
});

familyRouter.post('/doodles', (req, res) => {
  const { title = 'Family Doodle', author = '', dataUrl, pinned = false } = req.body;
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
    return res.status(400).json({ error: 'Valid PNG dataUrl is required' });
  }
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  const filename = `doodle-${Date.now()}.png`;
  const fullPath = path.join(doodlesDir, filename);
  fs.writeFileSync(fullPath, Buffer.from(base64, 'base64'));

  const isPinned = pinned ? 1 : 0;
  const info = db
    .prepare(
      `INSERT INTO doodles (title, author, filename, pinned, pinned_at, archived)
       VALUES (?, ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, 0)`
    )
    .run(title.trim() || 'Family Doodle', author.trim(), filename, isPinned, isPinned);

  const created = db.prepare('SELECT * FROM doodles WHERE id = ?').get(info.lastInsertRowid) as {
    id: number;
    filename: string;
    [key: string]: unknown;
  };
  broadcastHubEvent({ type: 'doodles_update' });
  res.status(201).json(withDoodleVersion(created));
});

familyRouter.put('/doodles/:id', (req, res) => {
  const id = Number(req.params.id);
  const { pinned, archived, title, author, dataUrl } = req.body;
  const existing = db.prepare('SELECT filename, pinned FROM doodles WHERE id = ?').get(id) as
    | { filename: string; pinned: number }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Doodle not found' });

  const hasNewImage = Boolean(
    dataUrl && typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')
  );
  if (hasNewImage) {
    const currentPath = path.join(doodlesDir, existing.filename);
    const archivedDir = path.join(doodlesDir, '.archived');
    if (!fs.existsSync(archivedDir)) {
      fs.mkdirSync(archivedDir, { recursive: true });
    }
    // Preserve a timestamped backup copy of the previous version before overwriting
    if (fs.existsSync(currentPath)) {
      const base = existing.filename.replace(/\.png$/i, '');
      const backupName = `${base}-v${Date.now()}.png`;
      fs.copyFileSync(currentPath, path.join(archivedDir, backupName));
    }
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(currentPath, Buffer.from(base64, 'base64'));
  }

  const nextArchived = archived !== undefined ? (archived ? 1 : 0) : null;
  const nextPinned =
    nextArchived === 1 ? 0 : pinned !== undefined ? (pinned ? 1 : 0) : null;
  const nextPinnedAfterUpdate = nextPinned === null ? existing.pinned === 1 : (nextPinned as number) === 1;
  const shouldResetPinnedAt =
    nextArchived !== 1 && (nextPinned === 1 || (hasNewImage && nextPinnedAfterUpdate));

  db.prepare(
    `UPDATE doodles
     SET pinned = COALESCE(?, pinned),
         archived = COALESCE(?, archived),
         pinned_at = CASE WHEN ? = 1 THEN datetime('now') ELSE pinned_at END,
         title = COALESCE(?, title),
         author = COALESCE(?, author)
     WHERE id = ?`
  ).run(
    nextPinned,
    nextArchived,
    shouldResetPinnedAt ? 1 : 0,
    title !== undefined ? String(title).trim() || 'Family Doodle' : null,
    author !== undefined ? String(author).trim() : null,
    id
  );
  const updated = db.prepare('SELECT * FROM doodles WHERE id = ?').get(id) as {
    id: number;
    filename: string;
    [key: string]: unknown;
  };
  broadcastHubEvent({ type: 'doodles_update' });
  res.json(withDoodleVersion(updated));
});

familyRouter.delete('/doodles/:id', (req, res) => {
  const id = Number(req.params.id);
  // Soft-archive: keep the DB row and PNG file intact so it stays viewable/restorable in the Archived folder
  db.prepare('UPDATE doodles SET archived = 1, pinned = 0 WHERE id = ?').run(id);
  broadcastHubEvent({ type: 'doodles_update' });
  res.json({ ok: true, archived: true });
});

// --- Kitchen Timers & Short-Term Reminders ---
familyRouter.get('/timers', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM timers WHERE dismissed = 0 ORDER BY target_time ASC, id ASC')
    .all();
  res.json(rows);
});

familyRouter.post('/timers', (req, res) => {
  const { kind = 'timer', label = 'Kitchen Timer', duration_seconds, target_time } = req.body;
  let computedTarget = target_time ? String(target_time) : '';
  let computedDuration = Number(duration_seconds) || 0;

  if (!computedTarget) {
    if (computedDuration <= 0) {
      return res.status(400).json({ error: 'Provide duration_seconds or target_time' });
    }
    computedTarget = new Date(Date.now() + computedDuration * 1000).toISOString();
  } else if (computedDuration <= 0) {
    computedDuration = Math.max(0, Math.round((new Date(computedTarget).getTime() - Date.now()) / 1000));
  }

  const info = db
    .prepare('INSERT INTO timers (kind, label, duration_seconds, target_time) VALUES (?, ?, ?, ?)')
    .run(kind === 'reminder' ? 'reminder' : 'timer', String(label).trim() || 'Kitchen Timer', computedDuration, computedTarget);

  const created = db.prepare('SELECT * FROM timers WHERE id = ?').get(info.lastInsertRowid);
  broadcastHubEvent({ type: 'timer_update' });
  res.status(201).json(created);
});

familyRouter.put('/timers/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM timers WHERE id = ?').get(id) as
    | { id: number; target_time: string; paused_remaining_seconds: number | null; duration_seconds: number }
    | undefined;
  if (!existing) return res.status(404).json({ error: 'Timer not found' });

  const { action, add_seconds } = req.body as { action?: string; add_seconds?: number };

  if (action === 'dismiss') {
    db.prepare('UPDATE timers SET dismissed = 1 WHERE id = ?').run(id);
  } else if (action === 'pause') {
    const rem = Math.max(0, Math.round((new Date(existing.target_time).getTime() - Date.now()) / 1000));
    db.prepare('UPDATE timers SET paused_remaining_seconds = ? WHERE id = ?').run(rem, id);
  } else if (action === 'resume') {
    const rem = existing.paused_remaining_seconds ?? 0;
    const nextTarget = new Date(Date.now() + rem * 1000).toISOString();
    db.prepare('UPDATE timers SET target_time = ?, paused_remaining_seconds = NULL WHERE id = ?').run(nextTarget, id);
  } else if (action === 'snooze') {
    const snoozeSec = Number(add_seconds) || 300;
    const nextTarget = new Date(Date.now() + snoozeSec * 1000).toISOString();
    db.prepare('UPDATE timers SET target_time = ?, paused_remaining_seconds = NULL, dismissed = 0 WHERE id = ?').run(
      nextTarget,
      id
    );
  } else if (add_seconds) {
    if (existing.paused_remaining_seconds !== null) {
      db.prepare('UPDATE timers SET paused_remaining_seconds = ? WHERE id = ?').run(
        Math.max(0, existing.paused_remaining_seconds + Number(add_seconds)),
        id
      );
    } else {
      const baseMs = Math.max(Date.now(), new Date(existing.target_time).getTime());
      const nextTarget = new Date(baseMs + Number(add_seconds) * 1000).toISOString();
      db.prepare('UPDATE timers SET target_time = ? WHERE id = ?').run(nextTarget, id);
    }
  }

  broadcastHubEvent({ type: 'timer_update' });
  res.json(db.prepare('SELECT * FROM timers WHERE id = ?').get(id));
});

familyRouter.delete('/timers/:id', (req, res) => {
  db.prepare('DELETE FROM timers WHERE id = ?').run(Number(req.params.id));
  broadcastHubEvent({ type: 'timer_update' });
  res.json({ ok: true });
});

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
