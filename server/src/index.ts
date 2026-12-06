import express from 'express';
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
import { getGoogleStatus, syncGoogleEvents } from './services/googleCalendar.js';
import { getLocalIpAddresses } from './services/network.js';
import { runOnThisDayScan } from './services/photos.js';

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

// Production static frontend serving (used on Raspberry Pi & `npm start`)
const clientDist = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/doodles')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIpAddresses();
  console.log(`\n✨ Family Hub Server running on http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(`📱 Phone / Wall Display Wi-Fi URL: http://${ips[0]}:${PORT}`);
  }
  // Pre-warm "On This Day" NAS photo cache in the background on startup
  runOnThisDayScan(false).catch(() => {});
});

// Background Google Calendar auto-sync every 10 minutes
setInterval(() => {
  if (getGoogleStatus().connected) {
    syncGoogleEvents().catch((err) => console.error('Background Google sync error:', err));
  }
}, 10 * 60 * 1000);
