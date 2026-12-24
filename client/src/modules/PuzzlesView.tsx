import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Delete, Lightbulb, RefreshCw, Shuffle, Sparkles, Trophy } from 'lucide-react';
import { api } from '../api';
import {
  ConnectionsGroup,
  ConnectionsPuzzle,
  FamilyMember,
  MiniCrosswordPuzzle,
  PuzzleSolveRecord,
  TodayPuzzlesPayload,
} from '../types';

interface Props {
  members: FamilyMember[];
  initialGame?: 'connections' | 'crossword';
  onSolved?: () => void;
}

const DIFFICULTY_STYLES: Record<1 | 2 | 3 | 4, { bg: string; border: string; label: string }> = {
  1: { bg: '#f4d35e', border: '#d9b53b', label: 'Yellow · Straightforward' },
  2: { bg: '#a3c962', border: '#82a944', label: 'Green · Medium' },
  3: { bg: '#9ec5f8', border: '#75a3e0', label: 'Blue · Tricky' },
  4: { bg: '#c59ef0', border: '#a378d6', label: 'Purple · Wordplay' },
};

const KEYBOARD_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatSolveStats(s: PuzzleSolveRecord, game: 'connections' | 'crossword'): string {
  const parts: string[] = [];
  if (s.solve_seconds !== null && s.solve_seconds !== undefined) {
    parts.push(formatClock(s.solve_seconds));
  }
  if (game === 'connections') {
    const m = s.mistakes ?? 0;
    parts.push(m === 0 ? '0 mistakes' : `${m} mistake${m === 1 ? '' : 's'}`);
  } else {
    const h = s.hints_used ?? 0;
    parts.push(h === 0 ? 'no hints' : `${h} hint${h === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

export const PuzzlesView: React.FC<Props> = ({ members, initialGame, onSolved }) => {
  const [activeGame, setActiveGame] = useState<'connections' | 'crossword'>(initialGame || 'connections');
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);

  useEffect(() => {
    if (initialGame) setActiveGame(initialGame);
  }, [initialGame]);

  useEffect(() => {
    setLeaderboardOpen(false);
  }, [activeGame]);
  const [loading, setLoading] = useState(true);
  const [dateKey, setDateKey] = useState('');
  const [customNameModal, setCustomNameModal] = useState<{
    open: boolean;
    game: 'connections' | 'crossword';
    value: string;
  }>({ open: false, game: 'connections', value: '' });
  const extraGuestNames = useMemo(
    () => ['Bobby', 'Lauren'].filter((g) => !members.some((m) => m.name.toLowerCase() === g.toLowerCase())),
    [members]
  );

  // --- Connections State ---
  const [dailyConnData, setDailyConnData] = useState<{
    puzzle: ConnectionsPuzzle;
    solvedBy: string;
    solves: PuzzleSolveRecord[];
  } | null>(null);
  const [connIsBonus, setConnIsBonus] = useState(false);
  const [connPuzzle, setConnPuzzle] = useState<ConnectionsPuzzle | null>(null);
  const [connSolvedBy, setConnSolvedBy] = useState('');
  const [connSolves, setConnSolves] = useState<PuzzleSolveRecord[]>([]);
  const [connElapsed, setConnElapsed] = useState(0);
  const [connWords, setConnWords] = useState<string[]>([]);
  const [selectedWords, setSelectedWords] = useState<string[]>([]);
  const [solvedGroups, setSolvedGroups] = useState<ConnectionsGroup[]>([]);
  const [mistakesLeft, setMistakesLeft] = useState(4);
  const [previousGuesses, setPreviousGuesses] = useState<string[]>([]);
  const [connMessage, setConnMessage] = useState('');
  const [generatingConn, setGeneratingConn] = useState(false);

  // --- 5x5 Mini Crossword State ---
  const [dailyCwData, setDailyCwData] = useState<{
    puzzle: MiniCrosswordPuzzle;
    solvedBy: string;
    solveSeconds: number | null;
    hintsUsed: number;
    solves: PuzzleSolveRecord[];
  } | null>(null);
  const [cwIsBonus, setCwIsBonus] = useState(false);
  const [cwPuzzle, setCwPuzzle] = useState<MiniCrosswordPuzzle | null>(null);
  const [cwSolvedBy, setCwSolvedBy] = useState('');
  const [cwSolves, setCwSolves] = useState<PuzzleSolveRecord[]>([]);
  const [cwSolveSeconds, setCwSolveSeconds] = useState<number | null>(null);
  const [cwSolvedHints, setCwSolvedHints] = useState<number>(0);
  const [cwHintsUsed, setCwHintsUsed] = useState<number>(0);
  const [cwEntries, setCwEntries] = useState<string[][]>(() =>
    Array.from({ length: 5 }, () => Array(5).fill(''))
  );
  const [cwSelected, setCwSelected] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [cwDir, setCwDir] = useState<'across' | 'down'>('across');
  const [cwCheckedErrors, setCwCheckedErrors] = useState<Set<string>>(new Set());
  const [cwElapsed, setCwElapsed] = useState(0);
  const [cwCompleted, setCwCompleted] = useState(false);
  const [loadingNextCw, setLoadingNextCw] = useState(false);

  const initConnections = useCallback((puzzle: ConnectionsPuzzle, solvedBy: string, isBonus = false) => {
    setConnIsBonus(isBonus);
    setConnPuzzle(puzzle);
    setConnSolvedBy(solvedBy);
    setConnElapsed(0);
    const allWords = puzzle.groups.flatMap((g) => g.words);
    setConnWords(shuffleArray(allWords));
    setSelectedWords([]);
    setSolvedGroups([]);
    setMistakesLeft(4);
    setPreviousGuesses([]);
    setConnMessage('');
  }, []);

  const initCrossword = useCallback(
    (puzzle: MiniCrosswordPuzzle, solvedBy: string, solveSeconds: number | null, hintsUsed = 0, isBonus = false) => {
      setCwIsBonus(isBonus);
      setCwPuzzle(puzzle);
      setCwSolvedBy(solvedBy);
      setCwSolveSeconds(solveSeconds);
      setCwSolvedHints(hintsUsed);
      setCwHintsUsed(0);
      setCwEntries(Array.from({ length: 5 }, () => Array(5).fill('')));
      setCwSelected({ row: 0, col: 0 });
      setCwDir('across');
      setCwCheckedErrors(new Set());
      setCwElapsed(0);
      setCwCompleted(false);
    },
    []
  );

  useEffect(() => {
    setLoading(true);
    api
      .get<TodayPuzzlesPayload>('/api/puzzles/today')
      .then((data) => {
        setDateKey(data.dateKey);
        const cSolves = data.connections.solves || [];
        const wSolves = data.crossword.solves || [];
        setConnSolves(cSolves);
        setCwSolves(wSolves);
        setDailyConnData({ puzzle: data.connections.puzzle, solvedBy: data.connections.solvedBy, solves: cSolves });
        setDailyCwData({
          puzzle: data.crossword.puzzle,
          solvedBy: data.crossword.solvedBy,
          solveSeconds: data.crossword.solveSeconds,
          hintsUsed: data.crossword.hintsUsed || 0,
          solves: wSolves,
        });
        initConnections(data.connections.puzzle, data.connections.solvedBy, false);
        initCrossword(
          data.crossword.puzzle,
          data.crossword.solvedBy,
          data.crossword.solveSeconds,
          data.crossword.hintsUsed || 0,
          false
        );
      })
      .catch((err) => {
        console.error('Failed to load puzzles:', err);
      })
      .finally(() => setLoading(false));
  }, [initConnections, initCrossword]);

  // --- Connections Handlers ---
  const connFinished =
    connPuzzle !== null && (solvedGroups.length === 4 || mistakesLeft === 0);
  const connWon = solvedGroups.length === 4;

  // Live timer for Daily Connections while playing
  useEffect(() => {
    if (activeGame !== 'connections' || !connPuzzle || connFinished) return;
    const t = setInterval(() => {
      setConnElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [activeGame, connPuzzle, connFinished]);

  // Live timer for Mini Crossword while playing
  useEffect(() => {
    if (activeGame !== 'crossword' || !cwPuzzle || cwCompleted) return;
    const t = setInterval(() => {
      setCwElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [activeGame, cwPuzzle, cwCompleted]);

  const toggleWord = (word: string) => {
    if (connFinished) return;
    setConnMessage('');
    setSelectedWords((prev) => {
      if (prev.includes(word)) return prev.filter((w) => w !== word);
      if (prev.length >= 4) return prev;
      return [...prev, word];
    });
  };

  const submitConnectionsGuess = () => {
    if (!connPuzzle || selectedWords.length !== 4 || connFinished) return;
    const key = [...selectedWords].sort().join('|');
    if (previousGuesses.includes(key)) {
      setConnMessage('Already guessed that combination!');
      return;
    }
    setPreviousGuesses((prev) => [...prev, key]);

    const remainingGroups = connPuzzle.groups.filter(
      (g) => !solvedGroups.some((sg) => sg.category === g.category)
    );

    const exactMatch = remainingGroups.find((g) =>
      selectedWords.every((w) => g.words.includes(w))
    );

    if (exactMatch) {
      const nextSolved = [...solvedGroups, exactMatch];
      setSolvedGroups(nextSolved);
      setConnWords((prev) => prev.filter((w) => !exactMatch.words.includes(w)));
      setSelectedWords([]);
      setConnMessage(
        nextSolved.length === 4 ? '🎉 Amazing! You solved all 4 groups!' : `✨ Found: ${exactMatch.category}`
      );
      return;
    }

    const oneAway = remainingGroups.some(
      (g) => selectedWords.filter((w) => g.words.includes(w)).length === 3
    );

    const nextMistakes = mistakesLeft - 1;
    setMistakesLeft(nextMistakes);

    if (nextMistakes === 0) {
      // Reveal remaining groups when out of tries
      setSolvedGroups([...solvedGroups, ...remainingGroups]);
      setConnWords([]);
      setSelectedWords([]);
      setConnMessage('Out of tries — here are the remaining connections!');
    } else if (oneAway) {
      setConnMessage('👀 One away! Three of those belong together.');
    } else {
      setConnMessage('Not quite — try a different grouping.');
    }
  };

  const handleNewBonusConnections = async () => {
    setGeneratingConn(true);
    setConnMessage('');
    try {
      const data = await api.post<{ puzzle: ConnectionsPuzzle; solvedBy: string }>(
        '/api/puzzles/connections/new',
        {}
      );
      initConnections(data.puzzle, '', true);
    } catch {
      setConnMessage('Could not load a new puzzle right now.');
    } finally {
      setGeneratingConn(false);
    }
  };

  const handleBackToDailyConnections = () => {
    if (!dailyConnData) return;
    initConnections(dailyConnData.puzzle, dailyConnData.solvedBy, false);
  };

  const recordSolve = async (kind: 'connections' | 'crossword', who: string) => {
    const seconds = kind === 'crossword' ? cwElapsed : connElapsed;
    const mistakes = kind === 'connections' ? 4 - mistakesLeft : 0;
    const hints = kind === 'crossword' ? cwHintsUsed : 0;
    try {
      const resp = await api.post<{ ok: boolean; solves?: PuzzleSolveRecord[] }>('/api/puzzles/solve', {
        kind,
        solvedBy: who,
        solveSeconds: seconds,
        mistakes,
        hintsUsed: hints,
      });
      const updatedSolves = resp.solves || [];
      if (kind === 'connections') {
        setConnSolvedBy(who);
        setConnSolves(updatedSolves);
        setDailyConnData((prev) => (prev ? { ...prev, solvedBy: who, solves: updatedSolves } : prev));
      } else {
        setCwSolvedBy(who);
        setCwSolveSeconds(seconds);
        setCwSolvedHints(hints);
        setCwSolves(updatedSolves);
        setDailyCwData((prev) =>
          prev ? { ...prev, solvedBy: who, solveSeconds: seconds, hintsUsed: hints, solves: updatedSolves } : prev
        );
      }
      onSolved?.();
    } catch {
      // ignore
    }
  };

  // --- 5x5 Mini Crossword Helpers ---
  const checkCrosswordSolved = useCallback(
    (gridEntries: string[][]) => {
      if (!cwPuzzle) return false;
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const target = cwPuzzle.grid[r]?.[c] || '#';
          if (target === '#') continue;
          if ((gridEntries[r]?.[c] || '').toUpperCase() !== target.toUpperCase()) {
            return false;
          }
        }
      }
      return true;
    },
    [cwPuzzle]
  );

  const handleCrosswordLetter = useCallback(
    (letter: string) => {
      if (!cwPuzzle || cwCompleted) return;
      const { row, col } = cwSelected;
      if (cwPuzzle.grid[row]?.[col] === '#') return;

      const next = cwEntries.map((r) => [...r]);
      next[row][col] = letter.toUpperCase();
      setCwEntries(next);
      setCwCheckedErrors((prev) => {
        if (!prev.has(`${row}-${col}`)) return prev;
        const copy = new Set(prev);
        copy.delete(`${row}-${col}`);
        return copy;
      });

      if (checkCrosswordSolved(next)) {
        setCwCompleted(true);
        return;
      }

      // Advance cursor in current direction
      if (cwDir === 'across') {
        if (col < 4) setCwSelected({ row, col: col + 1 });
        else if (row < 4) setCwSelected({ row: row + 1, col: 0 });
      } else {
        if (row < 4) setCwSelected({ row: row + 1, col });
        else if (col < 4) setCwSelected({ row: 0, col: col + 1 });
      }
    },
    [cwPuzzle, cwCompleted, cwSelected, cwEntries, cwDir, checkCrosswordSolved]
  );

  const handleCrosswordBackspace = useCallback(() => {
    if (!cwPuzzle || cwCompleted) return;
    const { row, col } = cwSelected;
    const next = cwEntries.map((r) => [...r]);

    if (next[row][col]) {
      next[row][col] = '';
      setCwEntries(next);
      return;
    }

    // Move back one cell and clear it
    let prevRow = row;
    let prevCol = col;
    if (cwDir === 'across') {
      if (col > 0) prevCol = col - 1;
      else if (row > 0) {
        prevRow = row - 1;
        prevCol = 4;
      }
    } else {
      if (row > 0) prevRow = row - 1;
      else if (col > 0) {
        prevCol = col - 1;
        prevRow = 4;
      }
    }
    next[prevRow][prevCol] = '';
    setCwEntries(next);
    setCwSelected({ row: prevRow, col: prevCol });
  }, [cwPuzzle, cwCompleted, cwSelected, cwEntries, cwDir]);

  // Physical keyboard support for PC users
  useEffect(() => {
    if (activeGame !== 'crossword' || !cwPuzzle || cwCompleted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        handleCrosswordLetter(e.key.toUpperCase());
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleCrosswordBackspace();
      } else if (e.key === ' ' || e.key === 'Tab') {
        e.preventDefault();
        setCwDir((d) => (d === 'across' ? 'down' : 'across'));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCwDir('across');
        setCwSelected((s) => ({ row: s.row, col: Math.min(4, s.col + 1) }));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCwDir('across');
        setCwSelected((s) => ({ row: s.row, col: Math.max(0, s.col - 1) }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCwDir('down');
        setCwSelected((s) => ({ row: Math.min(4, s.row + 1), col: s.col }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCwDir('down');
        setCwSelected((s) => ({ row: Math.max(0, s.row - 1), col: s.col }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGame, cwPuzzle, cwCompleted, handleCrosswordLetter, handleCrosswordBackspace]);

  const activeClue = useMemo(() => {
    if (!cwPuzzle) return null;
    if (cwDir === 'across') {
      return cwPuzzle.across.find((c) => c.row === cwSelected.row) || cwPuzzle.across[0];
    }
    return cwPuzzle.down.find((c) => c.col === cwSelected.col) || cwPuzzle.down[0];
  }, [cwPuzzle, cwDir, cwSelected]);

  const handleCheckCrossword = () => {
    if (!cwPuzzle) return;
    const errors = new Set<string>();
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const val = (cwEntries[r]?.[c] || '').toUpperCase();
        const target = cwPuzzle.grid[r]?.[c] || '#';
        if (val && target !== '#' && val !== target.toUpperCase()) {
          errors.add(`${r}-${c}`);
        }
      }
    }
    setCwCheckedErrors(errors);
  };

  const handleRevealLetter = () => {
    if (!cwPuzzle || cwCompleted) return;
    const { row, col } = cwSelected;
    const target = cwPuzzle.grid[row]?.[col];
    if (!target || target === '#') return;
    const current = (cwEntries[row]?.[col] || '').toUpperCase();
    if (current !== target.toUpperCase()) {
      setCwHintsUsed((h) => h + 1);
    }
    handleCrosswordLetter(target);
  };

  const handleNextCrossword = async () => {
    if (!cwPuzzle) return;
    setLoadingNextCw(true);
    try {
      const data = await api.post<{ puzzle: MiniCrosswordPuzzle }>(
        '/api/puzzles/crossword/next',
        { currentTitle: cwPuzzle.title }
      );
      initCrossword(data.puzzle, '', null, 0, true);
    } catch {
      // ignore
    } finally {
      setLoadingNextCw(false);
    }
  };

  const handleBackToDailyCrossword = () => {
    if (!dailyCwData) return;
    initCrossword(
      dailyCwData.puzzle,
      dailyCwData.solvedBy,
      dailyCwData.solveSeconds,
      dailyCwData.hintsUsed,
      false
    );
  };

  const getCellNumber = (r: number, c: number): number | null => {
    if (!cwPuzzle) return null;
    const a = cwPuzzle.across.find((cl) => cl.row === r && cl.col === c);
    if (a) return a.num;
    const d = cwPuzzle.down.find((cl) => cl.row === r && cl.col === c);
    if (d) return d.num;
    return null;
  };

  if (loading) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 48 }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>🧩</div>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 22 }}>
          Setting up today’s Daily Puzzles…
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Top Bar: Mode Switcher + Status + Action */}
      <div
        className="card"
        style={{
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 19, margin: 0 }}>
            🧩 Daily Puzzle Corner
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className={`btn btn-sm ${activeGame === 'connections' ? 'btn-gold' : ''}`}
              onClick={() => {
                setActiveGame('connections');
                if (dailyConnData) {
                  initConnections(dailyConnData.puzzle, dailyConnData.solvedBy, false);
                }
              }}
            >
              🟦 Daily Connections
            </button>
            <button
              className={`btn btn-sm ${activeGame === 'crossword' ? 'btn-gold' : ''}`}
              onClick={() => {
                setActiveGame('crossword');
                if (dailyCwData) {
                  initCrossword(
                    dailyCwData.puzzle,
                    dailyCwData.solvedBy,
                    dailyCwData.solveSeconds,
                    dailyCwData.hintsUsed,
                    false
                  );
                }
              }}
            >
              ✏️ 5×5 Mini Crossword
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {(() => {
            const isBonus = activeGame === 'connections' ? connIsBonus : cwIsBonus;
            const rawSolves = activeGame === 'connections' ? connSolves : cwSolves;
            const fallbackSolvedBy = activeGame === 'connections' ? connSolvedBy : cwSolvedBy;
            if (isBonus) return null;

            const rankedSolves = [...rawSolves].sort((a, b) => {
              const penaltyA = activeGame === 'connections' ? (a.mistakes ?? 0) : (a.hints_used ?? 0);
              const penaltyB = activeGame === 'connections' ? (b.mistakes ?? 0) : (b.hints_used ?? 0);
              if (penaltyA !== penaltyB) return penaltyA - penaltyB;
              const timeA = a.solve_seconds ?? Number.MAX_SAFE_INTEGER;
              const timeB = b.solve_seconds ?? Number.MAX_SAFE_INTEGER;
              return timeA - timeB;
            });

            const leader = rankedSolves[0];
            if (!leader && !fallbackSolvedBy) return null;

            return (
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => rankedSolves.length > 0 && setLeaderboardOpen((o) => !o)}
                  style={{
                    background: 'rgba(163, 201, 98, 0.22)',
                    border: '1px solid #82a944',
                    borderRadius: 999,
                    padding: '5px 12px',
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#26221e',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: rankedSolves.length > 0 ? 'pointer' : 'default',
                  }}
                >
                  <Trophy size={14} style={{ color: '#2f6a28' }} />
                  {leader ? (
                    <>
                      <span>{leader.solver_name}</span>
                      <span style={{ fontWeight: 600, color: '#3b4a26' }}>
                        ({formatSolveStats(leader, activeGame)})
                      </span>
                    </>
                  ) : (
                    <span>Solved by {fallbackSolvedBy}</span>
                  )}
                  {rankedSolves.length > 0 &&
                    (leaderboardOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </button>

                {leaderboardOpen && rankedSolves.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      right: 0,
                      zIndex: 50,
                      minWidth: 270,
                      background: '#fffdf8',
                      border: '1.5px solid #82a944',
                      borderRadius: 14,
                      boxShadow: '0 10px 24px rgba(38, 34, 30, 0.16)',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: '#2f6a28',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        paddingBottom: 4,
                        borderBottom: '1px solid rgba(130, 169, 68, 0.3)',
                      }}
                    >
                      <Trophy size={13} /> Today’s Leaderboard
                    </div>
                    {rankedSolves.map((s, idx) => (
                      <div
                        key={s.solver_name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '5px 8px',
                          borderRadius: 8,
                          background: idx === 0 ? 'rgba(163, 201, 98, 0.16)' : 'transparent',
                          fontSize: 13,
                        }}
                      >
                        <span style={{ fontWeight: idx === 0 ? 800 : 600, color: '#26221e' }}>
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`} {s.solver_name}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                          {formatSolveStats(s, activeGame)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {activeGame === 'connections' ? (
            <>
              {connIsBonus && (
                <button className="btn btn-sm btn-gold" onClick={handleBackToDailyConnections}>
                  ← Back to Today’s Daily
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={handleNewBonusConnections}
                disabled={generatingConn}
                title="Generate a brand-new bonus Connections puzzle (keeps today's daily intact!)"
              >
                <Sparkles size={15} />
                {generatingConn ? 'Creating…' : 'New Bonus Puzzle'}
              </button>
            </>
          ) : (
            <>
              {cwIsBonus && (
                <button className="btn btn-sm btn-gold" onClick={handleBackToDailyCrossword}>
                  ← Back to Today’s Daily
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={handleNextCrossword}
                disabled={loadingNextCw}
                title="Load another bonus 5×5 Mini Crossword (keeps today's daily intact!)"
              >
                <RefreshCw size={15} />
                {loadingNextCw ? 'Loading…' : 'Bonus Mini'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ===================== DAILY CONNECTIONS ===================== */}
      {activeGame === 'connections' && connPuzzle && (
        <div
          className="card"
          style={{
            maxWidth: 820,
            width: '100%',
            margin: '0 auto',
            padding: '12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>
                {connPuzzle.title}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Group four words that share a hidden theme · {connIsBonus ? '✨ Bonus Round' : `📅 Daily Edition (${dateKey})`}
                {connPuzzle.source === 'gemini' ? ' · AI Crafted' : ' · Curated'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 14, fontWeight: 700, flexWrap: 'wrap' }}>
              <span
                style={{
                  background: 'rgba(38, 34, 30, 0.07)',
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 13.5,
                }}
              >
                ⏱️ {formatClock(connElapsed)}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>Mistakes left:</span>
                <div style={{ display: 'flex', gap: 5 }}>
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      style={{
                        width: 13,
                        height: 13,
                        borderRadius: '50%',
                        background: i < mistakesLeft ? '#26221e' : 'rgba(38, 34, 30, 0.16)',
                        transition: 'background 0.2s',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Solved Category Banners */}
          {solvedGroups.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {solvedGroups.map((g) => {
                const st = DIFFICULTY_STYLES[g.difficulty] || DIFFICULTY_STYLES[1];
                return (
                  <div
                    key={g.category}
                    style={{
                      background: st.bg,
                      border: `2px solid ${st.border}`,
                      borderRadius: 14,
                      padding: '10px 16px',
                      textAlign: 'center',
                      color: '#1f1c18',
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 14, letterSpacing: '0.06em' }}>
                      {g.category}
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
                      {g.words.join('  ·  ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Remaining 4x4 Word Tiles */}
          {connWords.length > 0 && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 10,
              }}
            >
              {connWords.map((word) => {
                const selected = selectedWords.includes(word);
                return (
                  <button
                    key={word}
                    onClick={() => toggleWord(word)}
                    style={{
                      minHeight: 54,
                      padding: '6px 8px',
                      borderRadius: 12,
                      border: selected ? '2px solid var(--gold)' : '2px solid var(--border)',
                      background: selected ? '#26221e' : 'var(--bg-elevated, #fffdf8)',
                      color: selected ? '#f8f3e6' : 'var(--text)',
                      fontWeight: 800,
                      fontSize: word.length > 11 ? 13 : 15,
                      letterSpacing: '0.03em',
                      cursor: 'pointer',
                      transition: 'transform 0.1s, background 0.15s',
                      transform: selected ? 'scale(0.97)' : 'scale(1)',
                      boxShadow: selected ? '0 4px 12px rgba(0,0,0,0.18)' : '0 2px 4px rgba(0,0,0,0.04)',
                      wordBreak: 'break-word',
                    }}
                  >
                    {word}
                  </button>
                );
              })}
            </div>
          )}

          {/* Feedback Message */}
          {connMessage && (
            <div
              style={{
                textAlign: 'center',
                padding: '8px 14px',
                borderRadius: 12,
                background: 'rgba(200, 149, 46, 0.15)',
                border: '1px solid rgba(200, 149, 46, 0.45)',
                fontWeight: 700,
                fontSize: 14,
              }}
            >
              {connMessage}
            </div>
          )}

          {/* Action Controls or Family Solver Celebration */}
          {!connFinished ? (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <button
                className="btn"
                onClick={() => setConnWords((prev) => shuffleArray(prev))}
              >
                <Shuffle size={16} /> Shuffle
              </button>
              <button
                className="btn"
                onClick={() => setSelectedWords([])}
                disabled={selectedWords.length === 0}
              >
                Deselect All
              </button>
              <button
                className="btn btn-gold"
                onClick={submitConnectionsGuess}
                disabled={selectedWords.length !== 4}
                style={{ minWidth: 130 }}
              >
                <Check size={16} /> Submit ({selectedWords.length}/4)
              </button>
            </div>
          ) : (
            <div
              style={{
                background: 'rgba(200, 149, 46, 0.12)',
                border: '2px solid var(--gold)',
                borderRadius: 14,
                padding: '8px 12px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                alignItems: 'center',
              }}
            >
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700 }}>
                {connWon
                  ? `🏆 Solved in ${formatClock(connElapsed)} · ${4 - mistakesLeft === 0 ? '0 mistakes!' : `${4 - mistakesLeft} mistake${4 - mistakesLeft === 1 ? '' : 's'}`}`
                  : '📰 Good Effort!'}
              </div>
              {connWon && !connIsBonus && (
                <>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    Tap your name to add your score to today’s board:
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {members.map((m) => (
                      <button
                        key={m.id}
                        className={`btn btn-sm ${connSolves.some((s) => s.solver_name === m.name) ? 'btn-gold' : ''}`}
                        onClick={() => recordSolve('connections', m.name)}
                      >
                        {m.avatar} {m.name}
                      </button>
                    ))}
                    {extraGuestNames.map((guest) => (
                      <button
                        key={guest}
                        className={`btn btn-sm ${connSolves.some((s) => s.solver_name === guest) ? 'btn-gold' : ''}`}
                        onClick={() => recordSolve('connections', guest)}
                      >
                        {guest}
                      </button>
                    ))}
                    <button
                      className={`btn btn-sm ${connSolves.some((s) => s.solver_name === 'Team Family') ? 'btn-gold' : ''}`}
                      onClick={() => recordSolve('connections', 'Team Family')}
                    >
                      🏡 Team Family
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => setCustomNameModal({ open: true, game: 'connections', value: '' })}
                    >
                      ✏️ Other Name
                    </button>
                  </div>
                </>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                {!connIsBonus && dailyConnData && (
                  <button className="btn btn-sm" onClick={handleBackToDailyConnections}>
                    ↻ Reset for Next Player
                  </button>
                )}
                {connIsBonus && (
                  <button className="btn btn-sm" onClick={handleBackToDailyConnections}>
                    ← Back to Today’s Daily
                  </button>
                )}
                <button
                  className="btn btn-sm btn-gold"
                  onClick={handleNewBonusConnections}
                  disabled={generatingConn}
                >
                  <Sparkles size={14} /> Play Another Bonus Puzzle
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== 5x5 MINI CROSSWORD ===================== */}
      {activeGame === 'crossword' && cwPuzzle && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(340px, 410px) 1fr',
            gap: 16,
            alignItems: 'start',
          }}
        >
          {/* Left Column: Active Clue + 5x5 Grid + Tools */}
          <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 19, fontWeight: 700 }}>
                {cwPuzzle.title}
              </div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: 15,
                  background: 'rgba(38, 34, 30, 0.07)',
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                ⏱️ {formatClock(cwElapsed)}
              </div>
            </div>

            {/* Active Clue Banner */}
            {activeClue && (
              <div
                onClick={() => setCwDir((d) => (d === 'across' ? 'down' : 'across'))}
                style={{
                  background: 'rgba(200, 149, 46, 0.18)',
                  border: '2px solid var(--gold)',
                  borderRadius: 12,
                  padding: '8px 12px',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
                title="Tap to switch Across / Down"
              >
                <span style={{ color: '#8a5d10', marginRight: 6 }}>
                  {activeClue.num}
                  {cwDir === 'across' ? 'A' : 'D'}:
                </span>
                {activeClue.clue}
              </div>
            )}

            {/* 5x5 Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, 1fr)',
                gap: 4,
                background: '#26221e',
                padding: 5,
                borderRadius: 12,
                width: '100%',
                maxWidth: 260,
                margin: '0 auto',
              }}
            >
              {cwPuzzle.grid.map((rowStr, r) =>
                rowStr.split('').map((ch, c) => {
                  const isBlack = ch === '#';
                  const isSelected = cwSelected.row === r && cwSelected.col === c;
                  const isInWord =
                    !isBlack &&
                    ((cwDir === 'across' && cwSelected.row === r) ||
                      (cwDir === 'down' && cwSelected.col === c));
                  const isError = cwCheckedErrors.has(`${r}-${c}`);
                  const num = getCellNumber(r, c);
                  const val = cwEntries[r]?.[c] || '';

                  if (isBlack) {
                    return <div key={`${r}-${c}`} style={{ aspectRatio: '1 / 1', background: '#26221e' }} />;
                  }

                  let bg = '#fffdf8';
                  if (cwCompleted) bg = '#dff0c8';
                  else if (isSelected) bg = '#f4d35e';
                  else if (isError) bg = '#ffd5d5';
                  else if (isInWord) bg = '#f7ecd0';

                  return (
                    <button
                      key={`${r}-${c}`}
                      onClick={() => {
                        if (isSelected) {
                          setCwDir((d) => (d === 'across' ? 'down' : 'across'));
                        } else {
                          setCwSelected({ row: r, col: c });
                        }
                      }}
                      style={{
                        position: 'relative',
                        aspectRatio: '1 / 1',
                        border: 'none',
                        borderRadius: 6,
                        background: bg,
                        color: isError ? '#b3261e' : '#1f1c18',
                        fontSize: 22,
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                      }}
                    >
                      {num !== null && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 3,
                            left: 5,
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#6b6257',
                            lineHeight: 1,
                          }}
                        >
                          {num}
                        </span>
                      )}
                      {val}
                    </button>
                  );
                })
              )}
            </div>

            {/* Grid Helper Buttons */}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-sm" onClick={handleCheckCrossword} disabled={cwCompleted}>
                <Check size={14} /> Check
              </button>
              <button className="btn btn-sm" onClick={handleRevealLetter} disabled={cwCompleted}>
                <Lightbulb size={14} /> Reveal Letter{cwHintsUsed > 0 ? ` (${cwHintsUsed})` : ''}
              </button>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setCwEntries(Array.from({ length: 5 }, () => Array(5).fill('')));
                  setCwCheckedErrors(new Set());
                  setCwHintsUsed(0);
                  setCwCompleted(false);
                }}
              >
                Clear
              </button>
            </div>
          </div>

          {/* Right Column: Clues + Touch QWERTY Keyboard */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Celebratory Banner on Solve */}
            {cwCompleted && (
              <div
                className="card"
                style={{
                  background: 'rgba(163, 201, 98, 0.2)',
                  border: '2px solid #82a944',
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: 19, fontWeight: 700 }}>
                    🎉 Mini Crossword Solved in {formatClock(cwElapsed)} ·{' '}
                    {cwHintsUsed === 0 ? 'No hints!' : `${cwHintsUsed} hint${cwHintsUsed === 1 ? '' : 's'} used`}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {cwIsBonus
                      ? 'Bonus Mini complete! Your official daily puzzle is still saved.'
                      : cwSolvedBy
                        ? `Credited to ${cwSolvedBy}`
                        : 'Tap who solved it today:'}
                  </div>
                </div>
                {cwIsBonus ? (
                  <button className="btn btn-sm btn-gold" onClick={handleBackToDailyCrossword}>
                    ← Back to Today’s Daily
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {members.map((m) => (
                      <button
                        key={m.id}
                        className={`btn btn-sm ${cwSolvedBy === m.name ? 'btn-gold' : ''}`}
                        onClick={() => recordSolve('crossword', m.name)}
                      >
                        {m.avatar} {m.name}
                      </button>
                    ))}
                    {extraGuestNames.map((guest) => (
                      <button
                        key={guest}
                        className={`btn btn-sm ${cwSolvedBy === guest ? 'btn-gold' : ''}`}
                        onClick={() => recordSolve('crossword', guest)}
                      >
                        {guest}
                      </button>
                    ))}
                    <button
                      className={`btn btn-sm ${cwSolvedBy === 'Team Family' ? 'btn-gold' : ''}`}
                      onClick={() => recordSolve('crossword', 'Team Family')}
                    >
                      🏡 Team
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => setCustomNameModal({ open: true, game: 'crossword', value: '' })}
                    >
                      ✏️ Other Name
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Across & Down Clues Side-by-Side */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="card" style={{ padding: '12px 14px' }}>
                <div style={{ fontWeight: 800, fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 8, color: 'var(--text-muted)' }}>
                  Across
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {cwPuzzle.across.map((cl) => {
                    const isActive = cwDir === 'across' && cwSelected.row === cl.row;
                    return (
                      <button
                        key={`a-${cl.num}`}
                        onClick={() => {
                          setCwDir('across');
                          setCwSelected({ row: cl.row, col: cl.col });
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '6px 8px',
                          borderRadius: 8,
                          border: 'none',
                          background: isActive ? 'rgba(200, 149, 46, 0.22)' : 'transparent',
                          color: 'var(--text)',
                          fontSize: 13.5,
                          fontWeight: isActive ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        <strong>{cl.num}.</strong> {cl.clue}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="card" style={{ padding: '12px 14px' }}>
                <div style={{ fontWeight: 800, fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 8, color: 'var(--text-muted)' }}>
                  Down
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {cwPuzzle.down.map((cl) => {
                    const isActive = cwDir === 'down' && cwSelected.col === cl.col;
                    return (
                      <button
                        key={`d-${cl.num}`}
                        onClick={() => {
                          setCwDir('down');
                          setCwSelected({ row: cl.row, col: cl.col });
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '6px 8px',
                          borderRadius: 8,
                          border: 'none',
                          background: isActive ? 'rgba(200, 149, 46, 0.22)' : 'transparent',
                          color: 'var(--text)',
                          fontSize: 13.5,
                          fontWeight: isActive ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        <strong>{cl.num}.</strong> {cl.clue}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Built-in Touchscreen QWERTY Keyboard */}
            <div
              className="card"
              style={{
                padding: '12px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
                userSelect: 'none',
              }}
            >
              {KEYBOARD_ROWS.map((rowKeys, rowIdx) => (
                <div key={rowIdx} style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                  {rowIdx === 2 && (
                    <button
                      onClick={() => setCwDir((d) => (d === 'across' ? 'down' : 'across'))}
                      style={{
                        height: 38,
                        padding: '0 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: 'rgba(200, 149, 46, 0.16)',
                        color: 'var(--text)',
                        fontWeight: 800,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {cwDir === 'across' ? '↔ Across' : '↕ Down'}
                    </button>
                  )}
                  {rowKeys.map((k) => (
                    <button
                      key={k}
                      onClick={() => handleCrosswordLetter(k)}
                      style={{
                        flex: '1 1 0',
                        maxWidth: 52,
                        height: 38,
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: 'var(--bg-elevated, #fffdf8)',
                        color: 'var(--text)',
                        fontWeight: 800,
                        fontSize: 17,
                        cursor: 'pointer',
                        boxShadow: '0 2px 0 rgba(0,0,0,0.08)',
                      }}
                    >
                      {k}
                    </button>
                  ))}
                  {rowIdx === 2 && (
                    <button
                      onClick={handleCrosswordBackspace}
                      style={{
                        height: 38,
                        padding: '0 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: '#26221e',
                        color: '#f8f3e6',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      title="Backspace"
                    >
                      <Delete size={18} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Touchscreen Name Entry Modal */}
      {customNameModal.open && (
        <div
          onClick={() => setCustomNameModal((p) => ({ ...p, open: false }))}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 280,
            background: 'rgba(0, 0, 0, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fffdf8',
              border: '2px solid var(--gold)',
              borderRadius: 18,
              padding: 18,
              width: '100%',
              maxWidth: 540,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              boxShadow: '0 20px 56px rgba(0,0,0,0.45)',
            }}
          >
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 700, textAlign: 'center' }}>
              Enter Player Name
            </div>
            <input
              className="input"
              value={customNameModal.value}
              placeholder="Tap keys below or type..."
              onChange={(e) => setCustomNameModal((p) => ({ ...p, value: e.target.value }))}
              style={{ textAlign: 'center', fontSize: 18, fontWeight: 700 }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {KEYBOARD_ROWS.map((rowKeys, rIdx) => (
                <div key={rIdx} style={{ display: 'flex', justifyContent: 'center', gap: 5 }}>
                  {rowKeys.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        setCustomNameModal((p) => ({
                          ...p,
                          value: p.value.length === 0 || p.value.endsWith(' ') ? p.value + k : p.value + k.toLowerCase(),
                        }))
                      }
                      style={{
                        minWidth: 38,
                        height: 40,
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: '#f5efe2',
                        fontWeight: 700,
                        fontSize: 15,
                        cursor: 'pointer',
                      }}
                    >
                      {k}
                    </button>
                  ))}
                  {rIdx === 2 && (
                    <button
                      type="button"
                      onClick={() => setCustomNameModal((p) => ({ ...p, value: p.value.slice(0, -1) }))}
                      style={{
                        minWidth: 54,
                        height: 40,
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        background: '#e9dfd0',
                        fontWeight: 700,
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      ⌫
                    </button>
                  )}
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCustomNameModal((p) => ({ ...p, value: p.value + ' ' }))}
                >
                  Space
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCustomNameModal((p) => ({ ...p, value: '' }))}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCustomNameModal((p) => ({ ...p, open: false }))}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-gold"
                  onClick={() => {
                    const clean = customNameModal.value.trim();
                    if (!clean) return;
                    recordSolve(customNameModal.game, clean);
                    setCustomNameModal({ open: false, game: customNameModal.game, value: '' });
                  }}
                >
                  Save Score
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
