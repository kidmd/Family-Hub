import { Router } from 'express';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { db } from '../db/database.js';
import {
  CURATED_CONNECTIONS,
  ConnectionsPuzzle,
  MiniCrosswordPuzzle,
  assembleConnectionsFromBank,
  clearConnectionsBankCache,
  createMiniCrosswordPuzzle,
  ensurePuzzlesForDate,
  generateGeminiConnections,
  getConnectionsBankStats,
  getTodayKey,
} from '../services/dailyPuzzles.js';

export const puzzlesRouter = Router();

// --- GET Today's Puzzles (Connections + 5x5 Mini Crossword) ---
puzzlesRouter.get('/puzzles/today', async (_req, res) => {
  const dateKey = getTodayKey();
  const { connections: connRow, crossword: cwRow } = await ensurePuzzlesForDate(dateKey);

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
    connectionsBank: getConnectionsBankStats(),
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
    assembleConnectionsFromBank() ||
    (await generateGeminiConnections(`Bonus puzzle seed ${Date.now()}`)) ||
    CURATED_CONNECTIONS[Math.floor(Math.random() * CURATED_CONNECTIONS.length)];

  res.json({ puzzle: generated, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] });
});

// --- Load Another Fresh 5x5 Mini Crossword (does NOT overwrite today's official daily!) ---
puzzlesRouter.post('/puzzles/crossword/next', async (_req, res) => {
  const { puzzle } = await createMiniCrosswordPuzzle(new Set(), true);
  res.json({ puzzle, isBonus: true, solvedBy: '', solveSeconds: null, hintsUsed: 0, solves: [] });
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

puzzlesRouter.get('/puzzles/connections/bank-stats', (_req, res) => {
  res.json(getConnectionsBankStats());
});

let generatingBank = false;
puzzlesRouter.post('/puzzles/connections/generate-bank', (_req, res) => {
  if (generatingBank) {
    return res.status(409).json({ error: 'Connections bank generation is already running.' });
  }
  generatingBank = true;
  const scriptPath = path.resolve(process.cwd(), 'server', 'scripts', 'generateConnectionsBank.mjs');
  execFile(process.execPath, [scriptPath], { cwd: process.cwd(), timeout: 5 * 60 * 1000 }, (err, stdout, stderr) => {
    generatingBank = false;
    if (!err) {
      db.prepare('DELETE FROM connections_used_groups').run();
      clearConnectionsBankCache();
      console.log('[puzzles] Regenerated Connections bank:', stdout.trim().split('\n').pop());
    } else {
      console.error('[puzzles] Bank regeneration error:', err.message, stderr);
    }
  });
  res.json({ ok: true, message: 'Generating ~2,200+ fresh Connections groups in the background (~2 minutes).' });
});
