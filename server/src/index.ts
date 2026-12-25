import http from 'node:http';
import express from 'express';
import { attachGeminiLiveDuplex } from './services/geminiLiveDuplex.js';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { initDatabase, doodlesDir } from './db/database.js';
import { coreRouter } from './routes/core.js';
import { calendarRouter } from './routes/calendar.js';
import { familyRouter } from './routes/family.js';
import { disneyRouter } from './routes/disney.js';
import { assistantRouter } from './routes/assistant.js';
import { puzzlesRouter } from './routes/puzzles.js';
import { sonosRouter } from './routes/sonos.js';
import { getGoogleStatus, syncGoogleEvents } from './services/googleCalendar.js';
import { getLocalIpAddresses } from './services/network.js';
import { runOnThisDayScan } from './services/photos.js';
import { pollEmailFrameOnce, startEmailFramePoller } from './services/emailFrame.js';
import { ensurePuzzlesForDate, formatDateKey, getTodayKey, prewarmMonthPuzzles } from './services/dailyPuzzles.js';
import { expireStaleLiveBubbleHockeyGames } from './services/sports.js';

initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Static saved family doodles
app.use('/doodles', express.static(doodlesDir));

// API routes
app.use('/api', coreRouter);
app.use('/api', calendarRouter);
app.use('/api', familyRouter);
app.use('/api', disneyRouter);
app.use('/api', assistantRouter);
app.use('/api', puzzlesRouter);
app.use('/api', sonosRouter);

// Production static frontend serving (used on Raspberry Pi & `npm start`)
const clientDist = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/doodles')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const server = http.createServer(app);
attachGeminiLiveDuplex(server);

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIpAddresses();
  console.log(`\n✨ Family Hub Server running on http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(`📱 Phone / Wall Display Wi-Fi URL: http://${ips[0]}:${PORT}`);
  }
  // Pre-warm "On This Day" NAS photo cache and today's puzzles in the background on startup
  expireStaleLiveBubbleHockeyGames();
  runOnThisDayScan(false).catch(() => {});
  pollEmailFrameOnce().catch(() => {});
  startEmailFramePoller();
  ensurePuzzlesForDate(getTodayKey()).catch((err) => console.error('Startup puzzle prep error:', err));
});

// Background Google Calendar auto-sync every 10 minutes
setInterval(() => {
  if (getGoogleStatus().connected) {
    syncGoogleEvents().catch((err) => console.error('Background Google sync error:', err));
  }
}, 10 * 60 * 1000);

// Scheduled nightly jobs:
// - 23:00 on the last day of each month: pre-generate all Connections & Mini Crosswords for next month
// - 23:45 every night: pre-warm enhanced "On This Day" photos for tomorrow
let lastPhotoPrewarmDay = '';
let lastPuzzlePrewarmMonth = '';

setInterval(() => {
  expireStaleLiveBubbleHockeyGames();
  const now = new Date();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const todayKey = formatDateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  if (tomorrow.getDate() === 1 && hour === 23 && minute >= 0) {
    const nextMonthKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}`;
    if (lastPuzzlePrewarmMonth !== nextMonthKey) {
      lastPuzzlePrewarmMonth = nextMonthKey;
      prewarmMonthPuzzles(tomorrow.getFullYear(), tomorrow.getMonth())
        .then((n) => console.log(`🧩 Pre-warmed ${n} days of puzzles for ${nextMonthKey}`))
        .catch((err) => console.error('Monthly puzzle pre-warm error:', err));
    }
  }

  if (hour === 23 && minute >= 45) {
    if (lastPhotoPrewarmDay !== todayKey) {
      lastPhotoPrewarmDay = todayKey;
      runOnThisDayScan(true, tomorrow)
        .then((r) => console.log(`📸 Pre-warmed ${r.photos.length} photos for tomorrow`))
        .catch((err) => console.error('Nightly photo pre-warm error:', err));
    }
  }
}, 60 * 1000);
