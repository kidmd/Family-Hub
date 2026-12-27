import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { dataDir, getSetting, setSetting } from '../db/database.js';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.webm']);

function isVideoPath(filePath: string): boolean {
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export interface OnThisDayPhoto {
  id: string;
  name: string;
  year: number | null;
  label: string;
  fullPath?: string;
}

export interface OnThisDayResult {
  configured: boolean;
  accessible: boolean;
  scanning: boolean;
  mode: 'exact_day' | 'this_week' | 'this_month' | 'archive';
  photos: OnThisDayPhoto[];
}

interface PhotoEntry {
  id: string;
  name: string;
  relativePath: string;
  fullPath: string;
  year?: number | null;
  month?: number | null;
  day?: number | null;
  label?: string;
}

let cachedList: {
  root: string;
  photos: { id: string; name: string }[];
  photoAccessible: boolean;
  photoError?: string;
  videoAccessible: boolean;
  videoError?: string;
  scannedAt: number;
} | null = null;
let cachedOnThisDay: {
  root: string;
  dateKey: string;
  mode: 'exact_day' | 'this_week' | 'this_month' | 'archive';
  photos: OnThisDayPhoto[];
} | null = null;
let scanningOnThisDay = false;

const MONTH_NAMES = [
  '',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const MONTH_SHORT = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function folderMatchesMonth(dirName: string, targetMonth: number): boolean {
  const lower = dirName.toLowerCase().trim();
  const mm = String(targetMonth).padStart(2, '0');
  const m = String(targetMonth);
  const full = MONTH_NAMES[targetMonth];
  const short = MONTH_SHORT[targetMonth];

  if (lower === mm || lower === m) return true;
  if (lower.includes(full)) return true;
  if (new RegExp(`(^|[^a-z])${short}([^a-z]|$)`).test(lower)) return true;
  if (new RegExp(`(^|[-_\\s])${mm}([-_\\s]|$)`).test(lower)) return true;
  return false;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Compute a 64-bit perceptual difference hash (dHash) by shrinking the photo to 9x8 grayscale
 * and comparing each pixel against its right neighbor.
 */
async function computeDHash(filePath: string): Promise<bigint | null> {
  if (isVideoPath(filePath)) return null;
  try {
    const raw = await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize(9, 8, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer();

    if (raw.length < 72) return null;
    let hash = 0n;
    let bit = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const left = raw[y * 9 + x];
        const right = raw[y * 9 + x + 1];
        if (left > right) {
          hash |= 1n << bit;
        }
        bit++;
      }
    }
    return hash;
  } catch {
    return null;
  }
}

function hammingDistance(a: bigint, b: bigint): number {
  let xor = a ^ b;
  let count = 0;
  while (xor > 0n) {
    xor &= xor - 1n;
    count++;
  }
  return count;
}

/**
 * Visually deduplicate photos using 64-bit perceptual dHash (drops bursts & timelapses
 * with Hamming distance <= 10, while keeping totally different shots taken seconds apart),
 * then interleave round-robin across years so every year gets fair representation.
 */
async function selectVisuallyDistinctByYear(
  photos: OnThisDayPhoto[],
  maxPerYear = 10,
  maxTotal = 60
): Promise<OnThisDayPhoto[]> {
  const SIMILARITY_THRESHOLD = 10; // <= 10/64 bits different = burst or same-frame timelapse

  const byYear = new Map<string, OnThisDayPhoto[]>();
  for (const p of photos) {
    const key = String(p.year ?? 'unknown');
    if (!byYear.has(key)) byYear.set(key, []);
    byYear.get(key)!.push(p);
  }

  // Shuffle each year and take up to 28 candidates to hash (fast over SMB!)
  const yearGroups = shuffle(Array.from(byYear.values())).map((list) => shuffle(list).slice(0, 28));
  const flatCandidates = yearGroups.flat();

  // Compute perceptual hashes in parallel (6 concurrent sharp decodes)
  const hashMap = new Map<string, bigint | null>();
  await mapWithConcurrency(flatCandidates, 6, async (p) => {
    if (!p.fullPath) {
      hashMap.set(p.id, null);
      return;
    }
    hashMap.set(p.id, await computeDHash(p.fullPath));
  });

  // For each year, keep only visually distinct photos (random order already applied!)
  const distinctBuckets: OnThisDayPhoto[][] = [];
  for (const group of yearGroups) {
    const kept: OnThisDayPhoto[] = [];
    const keptHashes: bigint[] = [];

    for (const p of group) {
      if (kept.length >= maxPerYear) break;
      const h = hashMap.get(p.id) ?? null;
      if (h !== null && keptHashes.some((existing) => hammingDistance(existing, h) <= SIMILARITY_THRESHOLD)) {
        continue; // Visually too similar (burst shot or timelapse frame)
      }
      if (h !== null) keptHashes.push(h);
      kept.push({ id: p.id, name: p.name, year: p.year, label: p.label });
    }

    if (kept.length > 0) distinctBuckets.push(kept);
  }

  // Round-robin interleave across years
  const out: OnThisDayPhoto[] = [];
  let round = 0;
  while (out.length < maxTotal) {
    let addedInRound = false;
    for (const bucket of distinctBuckets) {
      if (round < bucket.length && out.length < maxTotal) {
        out.push(bucket[round]);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round++;
  }
  return out;
}

function parseFilenameOrPathDate(relativePath: string): { year: number; month: number; day: number } | null {
  const base = path.basename(relativePath);
  const m1 = base.match(/(19\d{2}|20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/);
  if (m1) return { year: Number(m1[1]), month: Number(m1[2]), day: Number(m1[3]) };

  const m2 = relativePath.match(/(19\d{2}|20\d{2})[-_.\\/](0[1-9]|1[0-2])[-_.\\/](0[1-9]|[12]\d|3[01])/);
  if (m2) return { year: Number(m2[1]), month: Number(m2[2]), day: Number(m2[3]) };

  return null;
}

async function walkPhotosAsync(
  rootDir: string,
  currentDir: string,
  out: PhotoEntry[],
  limit: number,
  maxDepth = 3,
  depth = 0,
  idPrefix = '',
  allowedExts: Set<string> = ALLOWED_EXTENSIONS
) {
  if (out.length >= limit || depth > maxDepth) return;
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (out.length >= limit) return;
    if (
      entry.name.startsWith('.') ||
      entry.name.startsWith('#') ||
      entry.name === '@eaDir' ||
      entry.name === 'Thumbs.db' ||
      (entry.isDirectory() && /uncle\s*mike/i.test(entry.name))
    ) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (allowedExts.has(ext)) {
        const relativePath = path.relative(rootDir, fullPath);
        out.push({
          id: `${idPrefix}${Buffer.from(relativePath).toString('base64url')}`,
          name: entry.name,
          relativePath,
          fullPath,
        });
      }
    } else if (entry.isDirectory() && depth < maxDepth) {
      await walkPhotosAsync(rootDir, fullPath, out, limit, maxDepth, depth + 1, idPrefix, allowedExts);
    }
  }
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function getDateKeyFor(d: Date): { dateKey: string; targetMonth: number; targetDay: number } {
  const targetMonth = d.getMonth() + 1;
  const targetDay = d.getDate();
  return {
    dateKey: `${d.getFullYear()}-${targetMonth}-${targetDay}`,
    targetMonth,
    targetDay,
  };
}

function getTodayDateKey(): { dateKey: string; targetMonth: number; targetDay: number } {
  return getDateKeyFor(new Date());
}

function parseCacheSetting(key: string, folder: string, dateKey: string) {
  const raw = getSetting(key, '');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      root: string;
      dateKey: string;
      mode: 'exact_day' | 'this_week' | 'this_month' | 'archive';
      photos: OnThisDayPhoto[];
    };
    if (parsed.root === folder && parsed.dateKey === dateKey && Array.isArray(parsed.photos)) {
      return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function writeCacheMeta(dateKey: string, photos: OnThisDayPhoto[]): void {
  try {
    const dayDir = path.join(PHOTO_CACHE_ROOT, dateKey);
    fs.mkdirSync(dayDir, { recursive: true });
    const metaPath = path.join(dayDir, 'meta.json');
    let existing: Record<string, { name: string; year: number | null; label: string }> = {};
    if (fs.existsSync(metaPath)) {
      try {
        existing = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch {
        existing = {};
      }
    }
    for (const p of photos) {
      if (!p?.id) continue;
      const hashKey = crypto.createHash('sha1').update(p.id).digest('hex');
      existing[hashKey] = {
        name: p.name,
        year: p.year ?? null,
        label: p.label,
      };
    }
    fs.writeFileSync(metaPath, JSON.stringify(existing, null, 2));
  } catch {
    // non-fatal metadata write
  }
}

function readCacheMeta(dateKey: string): Record<string, { name: string; year: number | null; label: string }> {
  try {
    const metaPath = path.join(PHOTO_CACHE_ROOT, dateKey, 'meta.json');
    if (!fs.existsSync(metaPath)) return {};
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveRollingHistoryEntry(dateKey: string, photos: OnThisDayPhoto[]): void {
  try {
    const raw = getSetting('on_this_day_history', '');
    const history: Record<string, OnThisDayPhoto[]> = raw ? JSON.parse(raw) : {};
    history[dateKey] = photos;
    const activeMs = parseDateKeyMs(dateKey) ?? Date.now();
    const maxAgeMs = 6 * 24 * 60 * 60 * 1000; // keep today + prior 6 days = 7 days total
    for (const k of Object.keys(history)) {
      const kMs = parseDateKeyMs(k);
      if (kMs === null || activeMs - kMs > maxAgeMs) {
        delete history[k];
      }
    }
    setSetting('on_this_day_history', JSON.stringify(history));
    writeCacheMeta(dateKey, photos);
  } catch {
    // ignore corrupt history
  }
}

function getRollingWeekPhotos(dateKey: string, todayPhotos: OnThisDayPhoto[]): OnThisDayPhoto[] {
  try {
    const raw = getSetting('on_this_day_history', '');
    const history: Record<string, OnThisDayPhoto[]> = raw ? JSON.parse(raw) : {};
    const activeMs = parseDateKeyMs(dateKey) ?? Date.now();
    const maxAgeMs = 6 * 24 * 60 * 60 * 1000;

    const seen = new Set<string>();
    const seenHashes = new Set<string>();
    const metaByHash = new Map<string, { name: string; year: number | null; label: string }>();
    const merged: OnThisDayPhoto[] = [];
    const isVideoEntry = (p: OnThisDayPhoto) =>
      p.id.startsWith('vid:') || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(p.name || '');

    // Today first, then previous days newest -> oldest (skipping videos from recent/rolling days)
    const addBatch = (batch: OnThisDayPhoto[], skipVideos = false, dayLabel?: string) => {
      for (const p of batch) {
        if (!p?.id || seen.has(p.id)) continue;
        if (skipVideos && isVideoEntry(p)) continue;
        seen.add(p.id);
        const h = crypto.createHash('sha1').update(p.id).digest('hex');
        seenHashes.add(h);
        const normalizedLabel =
          dayLabel && p.year && /^On This Day in \d{4}$/i.test(p.label || '')
            ? `This Week in ${p.year} · ${dayLabel}`
            : p.label;
        const normalizedPhoto: OnThisDayPhoto =
          normalizedLabel !== p.label ? { ...p, label: normalizedLabel } : p;
        if (!metaByHash.has(h)) {
          metaByHash.set(h, {
            name: normalizedPhoto.name,
            year: normalizedPhoto.year ?? null,
            label: normalizedPhoto.label,
          });
        }
        merged.push(normalizedPhoto);
      }
    };
    addBatch(todayPhotos, true);
    // Seed seenHashes with recent shared/local photos so they are never duplicated from daily cache folders
    for (const sp of getRecentSharedPhotosSync(SHARED_DISPLAY_DAYS)) {
      seenHashes.add(crypto.createHash('sha1').update(sp.id).digest('hex'));
    }
    const keys = Object.keys(history)
      .map((k) => ({ k, ms: parseDateKeyMs(k) ?? -1 }))
      .filter(({ ms }) => ms >= 0 && activeMs - ms <= maxAgeMs && ms <= activeMs + 86400000)
      .sort((a, b) => b.ms - a.ms);
    for (const { k, ms } of keys) {
      if (Array.isArray(history[k])) {
        const dayLabel =
          k === dateKey ? undefined : new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
        addBatch(history[k], true, dayLabel);
      }
    }
    // Also read directly from existing data/photo-cache/<dateKey>/ folders from the last 7 days
    if (fs.existsSync(PHOTO_CACHE_ROOT)) {
      const cacheDirs = fs.readdirSync(PHOTO_CACHE_ROOT, { withFileTypes: true });
      const matchingDirs = cacheDirs
        .filter((d) => d.isDirectory())
        .map((d) => ({ name: d.name, ms: parseDateKeyMs(d.name) ?? 0 }))
        .filter((d) => d.ms > 0)
        .sort((a, b) => b.ms - a.ms);
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      for (const dir of matchingDirs) {
        if (activeMs - dir.ms > sevenDaysMs || dir.ms > activeMs + 86400000) continue;
        if (dir.name === dateKey) continue; // today's photos are already added above
        const dirPath = path.join(PHOTO_CACHE_ROOT, dir.name);
        const dirMonthDay = new Date(dir.ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
        const dirMeta = readCacheMeta(dir.name);
        try {
          const files = fs.readdirSync(dirPath, { withFileTypes: true });
          for (const f of files) {
            if (!f.isFile()) continue;
            const ext = path.extname(f.name).toLowerCase();
            if (!ALLOWED_EXTENSIONS.has(ext) || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(ext)) continue;
            const fileHash = f.name.replace(/\.[^.]+$/, '');
            if (seenHashes.has(fileHash)) continue;
            const meta = dirMeta[fileHash] || metaByHash.get(fileHash);
            // Skip orphaned cache files with no saved year metadata so the frame never shows "This Week · <Date>" without a year
            if (!meta?.year) continue;
            const cid = `cache:${dir.name}:${Buffer.from(f.name).toString('base64url')}`;
            if (!seen.has(cid)) {
              seen.add(cid);
              const label =
                meta.label && !/^On This Day in \d{4}$/i.test(meta.label)
                  ? meta.label
                  : `This Week in ${meta.year} · ${dirMonthDay}`;
              merged.push({
                id: cid,
                name: meta.name || f.name,
                year: meta.year,
                label,
              });
            }
          }
        } catch {
          // ignore unreadable dir
        }
      }
    }
    return merged;
  } catch {
    return todayPhotos;
  }
}

function loadDiskCache(folder: string, dateKey: string) {
  const current = parseCacheSetting('on_this_day_cache', folder, dateKey);
  if (current) return current;
  const prewarmed = parseCacheSetting('on_this_day_next_cache', folder, dateKey);
  if (prewarmed) {
    setSetting('on_this_day_cache', JSON.stringify(prewarmed));
    return prewarmed;
  }
  return null;
}

export async function runOnThisDayScan(forceRefresh = false, targetDate?: Date): Promise<OnThisDayResult> {
  const photoFolder = getSetting('nas_photo_path', '').trim();
  const videoFolder = getSetting('nas_video_path', '').trim();
  if (!photoFolder && !videoFolder) {
    return { configured: false, accessible: false, scanning: false, mode: 'archive', photos: [] };
  }
  const rootKey = `${photoFolder}|${videoFolder}`;

  const todayKey = getTodayDateKey().dateKey;
  const { dateKey, targetMonth, targetDay } = getDateKeyFor(targetDate || new Date());
  const isTomorrowPrewarm = dateKey !== todayKey;

  if (!forceRefresh && !isTomorrowPrewarm) {
    if (cachedOnThisDay && cachedOnThisDay.root === rootKey && cachedOnThisDay.dateKey === dateKey) {
      return {
        configured: true,
        accessible: true,
        scanning: false,
        mode: cachedOnThisDay.mode,
        photos: cachedOnThisDay.photos,
      };
    }
    const disk = loadDiskCache(rootKey, dateKey);
    if (disk) {
      cachedOnThisDay = disk;
      pruneOldPhotoCaches(dateKey).catch(() => {});
      prewarmDailyPhotoCache(disk.photos, dateKey).catch(() => {});
      return {
        configured: true,
        accessible: true,
        scanning: false,
        mode: disk.mode,
        photos: disk.photos,
      };
    }
  }

  if (scanningOnThisDay) {
    return {
      configured: true,
      accessible: true,
      scanning: true,
      mode: cachedOnThisDay?.mode || 'archive',
      photos: cachedOnThisDay?.photos || [],
    };
  }

  scanningOnThisDay = true;
  try {
    const candidates: { entry: PhotoEntry; folderYear: number | null }[] = [];
    let anyFolderAccessible = false;

    const scanFolderRoot = async (
      folderPath: string,
      idPrefix: string,
      allowedExts: Set<string>,
      perMonthLimit: number,
      flatLimit: number
    ) => {
      if (!folderPath) return;
      let topEntries: fs.Dirent[];
      try {
        topEntries = await fsp.readdir(folderPath, { withFileTypes: true });
        anyFolderAccessible = true;
      } catch {
        return;
      }

      const yearDirs = topEntries.filter((e) => e.isDirectory() && /^(19\d{2}|20\d{2})$/.test(e.name));
      if (yearDirs.length > 0) {
        // Scan matching month folders across all years in parallel!
        await mapWithConcurrency(yearDirs, 8, async (yd) => {
          const yNum = Number(yd.name);
          const yearPath = path.join(folderPath, yd.name);
          let subEntries: fs.Dirent[] = [];
          try {
            subEntries = await fsp.readdir(yearPath, { withFileTypes: true });
          } catch {
            return;
          }
          const monthDirs = subEntries.filter((s) => s.isDirectory() && folderMatchesMonth(s.name, targetMonth));
          if (monthDirs.length > 0) {
            for (const md of monthDirs) {
              const found: PhotoEntry[] = [];
              await walkPhotosAsync(folderPath, path.join(yearPath, md.name), found, perMonthLimit, 2, 0, idPrefix, allowedExts);
              for (const f of found) candidates.push({ entry: f, folderYear: yNum });
            }
          } else {
            // Year folder without month subfolders (common for videography folders)
            const found: PhotoEntry[] = [];
            await walkPhotosAsync(folderPath, yearPath, found, Math.min(perMonthLimit, 40), 2, 0, idPrefix, allowedExts);
            for (const f of found) candidates.push({ entry: f, folderYear: yNum });
          }
        });
      } else {
        const found: PhotoEntry[] = [];
        await walkPhotosAsync(folderPath, folderPath, found, flatLimit, 2, 0, idPrefix, allowedExts);
        for (const f of found) candidates.push({ entry: f, folderYear: null });
      }
    };

    await scanFolderRoot(photoFolder, '', ALLOWED_EXTENSIONS, 180, 160);
    await scanFolderRoot(videoFolder, 'video:', VIDEO_EXTENSIONS, 40, 60);

    if (!anyFolderAccessible) {
      return { configured: true, accessible: false, scanning: false, mode: 'archive', photos: [] };
    }

    // Parallel fast date extraction (24 concurrent stat calls over SMB!)
    const dated = await mapWithConcurrency(candidates, 24, async ({ entry, folderYear }) => {
      const fromPath = parseFilenameOrPathDate(entry.relativePath);
      if (fromPath) {
        return { entry, dt: fromPath };
      }
      try {
        const st = await fsp.stat(entry.fullPath);
        const d = st.mtime;
        return {
          entry,
          dt: { year: folderYear || d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() },
        };
      } catch {
        return { entry, dt: null };
      }
    });

    const exactDay: OnThisDayPhoto[] = [];
    const thisWeek: OnThisDayPhoto[] = [];
    const thisMonth: OnThisDayPhoto[] = [];

    for (const { entry, dt } of dated) {
      if (!dt) continue;
      if (dt.month === targetMonth && dt.day === targetDay) {
        exactDay.push({ id: entry.id, name: entry.name, year: dt.year, label: `On This Day in ${dt.year}`, fullPath: entry.fullPath });
      } else if (dt.month === targetMonth && Math.abs(dt.day - targetDay) <= 3) {
        const monLabel = MONTH_SHORT[dt.month].toUpperCase();
        thisWeek.push({
          id: entry.id,
          name: entry.name,
          year: dt.year,
          label: `This Week in ${dt.year} · ${monLabel} ${dt.day}`,
          fullPath: entry.fullPath,
        });
      } else if (dt.month === targetMonth) {
        const monName = MONTH_NAMES[dt.month];
        const capMon = monName.charAt(0).toUpperCase() + monName.slice(1);
        thisMonth.push({ id: entry.id, name: entry.name, year: dt.year, label: `${capMon} ${dt.year}`, fullPath: entry.fullPath });
      }
    }

    const rangePref = getSetting('on_this_day_range', 'today');
    let mode: 'exact_day' | 'this_week' | 'this_month' | 'archive' = 'exact_day';
    let chosen: OnThisDayPhoto[];

    if (exactDay.length > 0) {
      mode = 'exact_day';
      // Start with visually distinct exact-day photos across all years
      chosen = await selectVisuallyDistinctByYear(exactDay, 15, 60);

      // Top up to 60 photos with visually distinct This Week (±3 days) and then This Month photos
      if (chosen.length < 60 && thisWeek.length > 0) {
        const chosenIds = new Set(chosen.map((p) => p.id));
        const extraWeek = await selectVisuallyDistinctByYear(
          thisWeek.filter((p) => !chosenIds.has(p.id)),
          10,
          60 - chosen.length
        );
        chosen = [...chosen, ...extraWeek];
      }
      if (chosen.length < 60 && thisMonth.length > 0) {
        const chosenIds = new Set(chosen.map((p) => p.id));
        const extraMonth = await selectVisuallyDistinctByYear(
          thisMonth.filter((p) => !chosenIds.has(p.id)),
          8,
          60 - chosen.length
        );
        chosen = [...chosen, ...extraMonth];
      }
      chosen = shuffle(chosen).slice(0, 60);
    } else if (thisWeek.length > 0) {
      mode = 'this_week';
      chosen = await selectVisuallyDistinctByYear(thisWeek, 12, 60);
      if (chosen.length < 60 && thisMonth.length > 0) {
        const chosenIds = new Set(chosen.map((p) => p.id));
        const extraMonth = await selectVisuallyDistinctByYear(
          thisMonth.filter((p) => !chosenIds.has(p.id)),
          10,
          60 - chosen.length
        );
        chosen = shuffle([...chosen, ...extraMonth]).slice(0, 60);
      }
    } else if (thisMonth.length > 0) {
      mode = 'this_month';
      chosen = await selectVisuallyDistinctByYear(thisMonth, 12, 60);
    } else {
      mode = 'archive';
      const fallbackPool: OnThisDayPhoto[] = candidates.map(({ entry, folderYear }) => ({
        id: entry.id,
        name: entry.name,
        year: folderYear,
        label: folderYear ? `From the ${folderYear} Archives` : 'From the Family Archives',
        fullPath: entry.fullPath,
      }));
      chosen = await selectVisuallyDistinctByYear(fallbackPool, 12, 60);
    }

    const payload = { root: rootKey, dateKey, mode, photos: chosen };
    if (isTomorrowPrewarm) {
      setSetting('on_this_day_next_cache', JSON.stringify(payload));
    } else {
      cachedOnThisDay = payload;
      setSetting('on_this_day_cache', JSON.stringify(payload));
      saveRollingHistoryEntry(dateKey, chosen);
    }
    // Clean up cached copies older than 7 days and pre-warm enhanced copies in the background
    pruneOldPhotoCaches(dateKey).catch(() => {});
    prewarmDailyPhotoCache(chosen, dateKey).catch(() => {});
    const returnedPhotos = rangePref === 'week' ? getRollingWeekPhotos(dateKey, chosen) : chosen;

    return { configured: true, accessible: true, scanning: false, mode, photos: returnedPhotos };
  } finally {
    scanningOnThisDay = false;
  }
}

const SHARED_PHOTOS_ROOT = path.join(dataDir, 'shared-photos');
const LEGACY_UPLOADED_ROOT = path.join(dataDir, 'uploaded-photos');
const SHARED_DISPLAY_DAYS = 30;

export function getRecentSharedPhotosSync(maxAgeDays = SHARED_DISPLAY_DAYS): OnThisDayPhoto[] {
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const results: { photo: OnThisDayPhoto; mtimeMs: number }[] = [];

  const scanDir = (dirPath: string, prefix: 'shared:' | 'local:') => {
    try {
      if (!fs.existsSync(dirPath)) return;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile()) continue;
        if (!ALLOWED_EXTENSIONS.has(path.extname(e.name).toLowerCase())) continue;
        const fullPath = path.join(dirPath, e.name);
        const stat = fs.statSync(fullPath);
        if (stat.mtimeMs < cutoffMs) continue;
        const d = new Date(stat.mtimeMs);
        const dateLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        results.push({
          mtimeMs: stat.mtimeMs,
          photo: {
            id: `${prefix}${Buffer.from(e.name, 'utf8').toString('base64url')}`,
            name: e.name,
            year: d.getFullYear(),
            label: `Shared Recently · ${dateLabel}`,
          },
        });
      }
    } catch {
      // ignore folder read errors
    }
  };

  scanDir(SHARED_PHOTOS_ROOT, 'shared:');
  scanDir(LEGACY_UPLOADED_ROOT, 'local:');

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.map((r) => r.photo);
}

function mergeSharedWithArchive(shared: OnThisDayPhoto[], archive: OnThisDayPhoto[]): OnThisDayPhoto[] {
  if (shared.length === 0) return archive;
  if (archive.length === 0) return shared;
  // Interleave recent shared photos into the rotation so both new and old photos appear regularly
  const merged: OnThisDayPhoto[] = [];
  const step = Math.max(1, Math.floor(archive.length / Math.max(shared.length, 1)));
  let sIdx = 0;
  for (let i = 0; i < archive.length; i++) {
    if (sIdx < shared.length && i % Math.min(step, 3) === 0) {
      merged.push(shared[sIdx++]);
    }
    merged.push(archive[i]);
  }
  while (sIdx < shared.length) {
    merged.push(shared[sIdx++]);
  }
  return merged;
}

export function getOnThisDaySnapshot(forceRefresh = false): OnThisDayResult {
  const photoFolder = getSetting('nas_photo_path', '').trim();
  const videoFolder = getSetting('nas_video_path', '').trim();
  const rootKey = `${photoFolder}|${videoFolder}`;
  const recentShared = getRecentSharedPhotosSync(SHARED_DISPLAY_DAYS);

  if (!photoFolder && !videoFolder) {
    if (recentShared.length > 0) {
      return { configured: true, accessible: true, scanning: false, mode: 'archive', photos: recentShared };
    }
    return { configured: false, accessible: false, scanning: false, mode: 'archive', photos: [] };
  }

  const { dateKey } = getTodayDateKey();
  const rangePref = getSetting('on_this_day_range', 'today');

  if (!forceRefresh) {
    if (cachedOnThisDay && cachedOnThisDay.root === rootKey && cachedOnThisDay.dateKey === dateKey) {
      const archivePhotos =
        rangePref === 'week' ? getRollingWeekPhotos(dateKey, cachedOnThisDay.photos) : cachedOnThisDay.photos;
      return {
        configured: true,
        accessible: true,
        scanning: false,
        mode: cachedOnThisDay.mode,
        photos: mergeSharedWithArchive(recentShared, archivePhotos),
      };
    }
    const disk = loadDiskCache(rootKey, dateKey);
    if (disk) {
      cachedOnThisDay = disk;
      pruneOldPhotoCaches(dateKey).catch(() => {});
      prewarmDailyPhotoCache(disk.photos).catch(() => {});
      const archivePhotos = rangePref === 'week' ? getRollingWeekPhotos(dateKey, disk.photos) : disk.photos;
      return {
        configured: true,
        accessible: true,
        scanning: false,
        mode: disk.mode,
        photos: mergeSharedWithArchive(recentShared, archivePhotos),
      };
    }
  }

  // Kick off async background scan without blocking HTTP!
  if (!scanningOnThisDay) {
    runOnThisDayScan(forceRefresh).catch((err) => console.error('On-this-day scan failed:', err));
  }

  // Fall back to in-memory cache, rolling 7-day disk cache, or last saved on_this_day_cache
  // so a server restart or temporarily offline NAS never drops the frame to only recent uploads.
  let fallbackPhotos: OnThisDayPhoto[] = cachedOnThisDay?.photos || [];
  let fallbackMode: OnThisDayResult['mode'] = cachedOnThisDay?.mode || 'archive';
  if (fallbackPhotos.length === 0) {
    if (rangePref === 'week') {
      fallbackPhotos = getRollingWeekPhotos(dateKey, []);
    }
    if (fallbackPhotos.length === 0) {
      const rawLast = getSetting('on_this_day_cache', '');
      if (rawLast) {
        try {
          const parsed = JSON.parse(rawLast) as {
            root?: string;
            mode?: OnThisDayResult['mode'];
            photos?: OnThisDayPhoto[];
          };
          if (parsed.root === rootKey && Array.isArray(parsed.photos) && parsed.photos.length > 0) {
            fallbackPhotos = parsed.photos;
            fallbackMode = parsed.mode || 'archive';
          }
        } catch {
          // ignore corrupt fallback cache
        }
      }
    }
  }

  return {
    configured: true,
    accessible: true,
    scanning: true,
    mode: fallbackMode,
    photos: mergeSharedWithArchive(recentShared, fallbackPhotos),
  };
}

export async function saveUploadedPhoto(opts: {
  name?: string;
  base64: string;
}): Promise<{ id: string; name: string; savedTo: 'shared' }> {
  const buf = Buffer.from(opts.base64, 'base64');
  if (buf.length === 0) throw new Error('Empty image data');

  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const slug = (opts.name || 'photo')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 32);
  const rand = crypto.randomBytes(3).toString('hex');
  const fileName = `shared_${yyyy}-${mm}-${dd}_${slug || 'photo'}_${rand}.jpg`;

  const processed = await sharp(buf, { failOn: 'none' })
    .rotate()
    .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();

  // Always save mobile/emailed photos into the dedicated permanent shared-photos folder
  await fsp.mkdir(SHARED_PHOTOS_ROOT, { recursive: true });
  const targetFile = path.join(SHARED_PHOTOS_ROOT, fileName);
  await fsp.writeFile(targetFile, processed);
  cachedList = null;

  return {
    id: `shared:${Buffer.from(fileName, 'utf8').toString('base64url')}`,
    name: fileName,
    savedTo: 'shared',
  };
}

export async function listNasPhotosAsync(forceRefresh = false): Promise<{
  configured: boolean;
  path: string;
  accessible: boolean;
  error?: string;
  videoConfigured: boolean;
  videoPath: string;
  videoAccessible: boolean;
  videoError?: string;
  photoCount: number;
  videoCount: number;
  photos: { id: string; name: string }[];
}> {
  const photoFolder = getSetting('nas_photo_path', '').trim();
  const videoFolder = getSetting('nas_video_path', '').trim();
  const rootKey = `${photoFolder}|${videoFolder}`;
  const recentShared = getRecentSharedPhotosSync(SHARED_DISPLAY_DAYS).map((p) => ({ id: p.id, name: p.name }));

  if (!photoFolder && !videoFolder) {
    if (recentShared.length > 0) {
      return {
        configured: true,
        path: SHARED_PHOTOS_ROOT,
        accessible: true,
        videoConfigured: false,
        videoPath: '',
        videoAccessible: false,
        photoCount: recentShared.filter((p) => !isVideoPath(p.name)).length,
        videoCount: recentShared.filter((p) => isVideoPath(p.name)).length,
        photos: shuffle(recentShared),
      };
    }
    return {
      configured: false,
      path: '',
      accessible: false,
      videoConfigured: false,
      videoPath: '',
      videoAccessible: false,
      photoCount: 0,
      videoCount: 0,
      photos: [],
    };
  }

  if (!forceRefresh && cachedList && cachedList.root === rootKey && Date.now() - cachedList.scannedAt < 30 * 60 * 1000) {
    const nasOnly = cachedList.photos.filter((p) => !p.id.startsWith('shared:') && !p.id.startsWith('local:'));
    const combined = [...recentShared, ...nasOnly];
    return {
      configured: Boolean(photoFolder),
      path: photoFolder,
      accessible: cachedList.photoAccessible,
      error: cachedList.photoError,
      videoConfigured: Boolean(videoFolder),
      videoPath: videoFolder,
      videoAccessible: cachedList.videoAccessible,
      videoError: cachedList.videoError,
      photoCount: combined.filter((p) => !isVideoPath(p.name)).length,
      videoCount: combined.filter((p) => isVideoPath(p.name)).length,
      photos: shuffle(combined),
    };
  }

  const scanSample = async (
    folderPath: string,
    idPrefix: string,
    allowedExts: Set<string>,
    perYearCap: number,
    flatCap: number
  ): Promise<{ accessible: boolean; error?: string; items: { id: string; name: string }[] }> => {
    if (!folderPath) return { accessible: false, items: [] };
    let topEntries: fs.Dirent[];
    try {
      topEntries = await fsp.readdir(folderPath, { withFileTypes: true });
    } catch {
      return { accessible: false, error: `Folder not found or unreachable: ${folderPath}`, items: [] };
    }

    const found: PhotoEntry[] = [];
    const yearDirs = topEntries.filter((e) => e.isDirectory() && /^(19\d{2}|20\d{2})$/.test(e.name));
    if (yearDirs.length > 0) {
      await mapWithConcurrency(shuffle(yearDirs).slice(0, 8), 4, async (yd) => {
        const sample: PhotoEntry[] = [];
        await walkPhotosAsync(folderPath, path.join(folderPath, yd.name), sample, perYearCap, 2, 0, idPrefix, allowedExts);
        found.push(...sample);
      });
    } else {
      await walkPhotosAsync(folderPath, folderPath, found, flatCap, 2, 0, idPrefix, allowedExts);
    }

    return { accessible: true, items: found.map((p) => ({ id: p.id, name: p.name })) };
  };

  const [photoRes, videoRes] = await Promise.all([
    scanSample(photoFolder, '', ALLOWED_EXTENSIONS, 20, 120),
    scanSample(videoFolder, 'video:', VIDEO_EXTENSIONS, 12, 60),
  ]);

  const nasMedia = [...photoRes.items, ...videoRes.items];
  cachedList = {
    root: rootKey,
    photos: nasMedia,
    photoAccessible: photoRes.accessible,
    photoError: photoRes.error,
    videoAccessible: videoRes.accessible,
    videoError: videoRes.error,
    scannedAt: Date.now(),
  };

  const combined = [...recentShared, ...nasMedia];
  return {
    configured: Boolean(photoFolder),
    path: photoFolder,
    accessible: photoFolder ? photoRes.accessible : recentShared.length > 0,
    error: photoRes.error,
    videoConfigured: Boolean(videoFolder),
    videoPath: videoFolder,
    videoAccessible: videoRes.accessible,
    videoError: videoRes.error,
    photoCount: combined.filter((p) => !isVideoPath(p.name)).length,
    videoCount: combined.filter((p) => isVideoPath(p.name)).length,
    photos: shuffle(combined),
  };
}

export function resolveNasPhotoPath(id: string): string | null {
  if (id.startsWith('cache:')) {
    try {
      const parts = id.split(':');
      if (parts.length !== 3) return null;
      const dateDir = path.basename(parts[1]);
      const fileName = path.basename(Buffer.from(parts[2], 'base64url').toString('utf8'));
      const fullPath = path.join(PHOTO_CACHE_ROOT, dateDir, fileName);
      return fs.existsSync(fullPath) ? fullPath : null;
    } catch {
      return null;
    }
  }
  if (id.startsWith('shared:')) {
    try {
      const name = Buffer.from(id.slice('shared:'.length), 'base64url').toString('utf8');
      const resolvedRoot = path.resolve(SHARED_PHOTOS_ROOT);
      const resolvedFile = path.resolve(resolvedRoot, name);
      if (!resolvedFile.startsWith(resolvedRoot)) return null;
      if (!fs.existsSync(resolvedFile)) return null;
      return resolvedFile;
    } catch {
      return null;
    }
  }
  if (id.startsWith('local:')) {
    try {
      const name = Buffer.from(id.slice('local:'.length), 'base64url').toString('utf8');
      const resolvedRoot = path.resolve(LEGACY_UPLOADED_ROOT);
      const resolvedFile = path.resolve(resolvedRoot, name);
      if (!resolvedFile.startsWith(resolvedRoot)) return null;
      if (!fs.existsSync(resolvedFile)) return null;
      return resolvedFile;
    } catch {
      return null;
    }
  }
  if (id.startsWith('video:')) {
    const videoFolder = getSetting('nas_video_path', '').trim();
    if (!videoFolder) return null;
    try {
      const rel = Buffer.from(id.slice('video:'.length), 'base64url').toString('utf8');
      const resolvedRoot = path.resolve(videoFolder);
      const resolvedFile = path.resolve(resolvedRoot, rel);
      if (!resolvedFile.startsWith(resolvedRoot)) return null;
      if (!fs.existsSync(resolvedFile)) return null;
      return resolvedFile;
    } catch {
      return null;
    }
  }
  const folder = getSetting('nas_photo_path', '').trim();
  if (!folder) return null;
  try {
    const rel = Buffer.from(id, 'base64url').toString('utf8');
    const resolvedRoot = path.resolve(folder);
    const resolvedFile = path.resolve(resolvedRoot, rel);
    if (!resolvedFile.startsWith(resolvedRoot)) return null;
    if (!fs.existsSync(resolvedFile)) return null;
    return resolvedFile;
  } catch {
    return null;
  }
}

// --- Non-Destructive Daily Photo Cache & Auto Quick-Fix (Brightness / Contrast) ---

const PHOTO_CACHE_ROOT = path.join(dataDir, 'photo-cache');
const PHOTO_CACHE_RETENTION_DAYS = 30;
const inFlightPhotoFixes = new Map<string, Promise<string | null>>();

function parseDateKeyMs(dateKey: string): number | null {
  const m = dateKey.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

async function pruneOldPhotoCaches(activeDateKey: string): Promise<void> {
  try {
    if (!fs.existsSync(PHOTO_CACHE_ROOT)) return;
    const activeMs = parseDateKeyMs(activeDateKey) ?? Date.now();
    const maxAgeMs = PHOTO_CACHE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const entries = await fsp.readdir(PHOTO_CACHE_ROOT, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === activeDateKey) continue;
      const entryMs = parseDateKeyMs(entry.name);
      if (entryMs === null || activeMs - entryMs >= maxAgeMs) {
        await fsp.rm(path.join(PHOTO_CACHE_ROOT, entry.name), { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch {
    // non-fatal cache cleanup
  }
}

interface LumaAnalysis {
  mean: number;
  stdDev: number;
  p2: number;
  p50: number;
  p98: number;
}

/**
 * Fast luminance analysis on a tiny 160px grayscale thumbnail (<5ms) so we can detect
 * underexposed, overexposed, or flat/low-contrast photos without being fooled by stray pixels.
 */
async function analyzePhotoLuminance(sourcePath: string): Promise<LumaAnalysis | null> {
  try {
    const raw = await sharp(sourcePath, { failOn: 'none' })
      .rotate()
      .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
      .grayscale()
      .raw()
      .toBuffer();

    const n = raw.length;
    if (n === 0) return null;

    const hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = raw[i];
      hist[v]++;
      sum += v;
    }
    const mean = sum / n;

    let varSum = 0;
    for (let i = 0; i < n; i++) {
      const d = raw[i] - mean;
      varSum += d * d;
    }
    const stdDev = Math.sqrt(varSum / n);

    const percentile = (pct: number): number => {
      const target = Math.floor(n * pct);
      let acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) return v;
      }
      return 255;
    };

    return {
      mean,
      stdDev,
      p2: percentile(0.02),
      p50: percentile(0.5),
      p98: percentile(0.98),
    };
  } catch {
    return null;
  }
}

/**
 * Fast, non-blocking check for an already-cached enhanced photo (or a file that
 * needs no sharp re-encoding such as uploaded/shared/cache JPEGs, GIFs, or videos).
 */
export function peekCachedEnhancedPhotoPath(id: string, targetDateKey?: string): string | null {
  if (id.startsWith('shared:') || id.startsWith('local:') || id.startsWith('cache:')) {
    return resolveNasPhotoPath(id);
  }

  // Check local daily photo cache FIRST so cached photos still serve instantly when the NAS is offline/slow
  const dateKey = targetDateKey || getTodayDateKey().dateKey;
  const hashKey = crypto.createHash('sha1').update(id).digest('hex');
  const cachedPath = path.join(PHOTO_CACHE_ROOT, dateKey, `${hashKey}.jpg`);
  if (fs.existsSync(cachedPath)) {
    return cachedPath;
  }

  const sourcePath = resolveNasPhotoPath(id);
  if (!sourcePath) return null;

  const ext = path.extname(sourcePath).toLowerCase();
  if (ext === '.gif' || VIDEO_EXTENSIONS.has(ext)) {
    return sourcePath;
  }

  return null;
}

/**
 * Generates a non-destructive daily cached copy of a NAS photo in `data/photo-cache/<dateKey>/`,
 * applying gentle brightness/contrast quick-fixes ONLY when luminance stats indicate a dark,
 * washed-out/overexposed, or flat/low-contrast photo. Originals on the NAS are never modified.
 */
export async function getCachedEnhancedPhotoPath(id: string, targetDateKey?: string): Promise<string | null> {
  // Serve already-processed uploaded/shared/cached photos untouched
  if (id.startsWith('shared:') || id.startsWith('local:') || id.startsWith('cache:')) {
    return resolveNasPhotoPath(id);
  }

  // Check local daily photo cache FIRST so cached photos still serve instantly when the NAS is offline/slow
  const dateKey = targetDateKey || getTodayDateKey().dateKey;
  const dayDir = path.join(PHOTO_CACHE_ROOT, dateKey);
  const hashKey = crypto.createHash('sha1').update(id).digest('hex');
  const cachedPath = path.join(dayDir, `${hashKey}.jpg`);

  if (fs.existsSync(cachedPath)) {
    return cachedPath;
  }

  const sourcePath = resolveNasPhotoPath(id);
  if (!sourcePath) return null;

  const ext = path.extname(sourcePath).toLowerCase();
  if (ext === '.gif' || VIDEO_EXTENSIONS.has(ext)) {
    return sourcePath;
  }

  const existing = inFlightPhotoFixes.get(cachedPath);
  if (existing) return existing;

  const job = (async (): Promise<string | null> => {
    try {
      await fsp.mkdir(dayDir, { recursive: true });
      const stats = await analyzePhotoLuminance(sourcePath);

      let pipeline = sharp(sourcePath, { failOn: 'none' })
        .rotate()
        .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true });

      if (stats) {
        const dynamicRange = stats.p98 - stats.p2;
        const isTooDark = stats.mean < 85 && stats.p50 < 82;
        const isTooBright = stats.mean > 188 && stats.p2 > 45;
        const isFlatContrast = dynamicRange < 155 || stats.stdDev < 36;

        if (isTooDark) {
          // Gentle shadow/midtone lift without washing out true night scenes
          const deficit = Math.min(1, (85 - stats.mean) / 55);
          const brightness = Number((1.08 + deficit * 0.22).toFixed(2)); // 1.08..1.30
          const gammaVal = Number((1.12 + deficit * 0.28).toFixed(2)); // 1.12..1.40
          pipeline = pipeline.gamma(gammaVal).modulate({ brightness, saturation: 1.05 });
          if (isFlatContrast) {
            pipeline = pipeline.normalise({ lower: 1, upper: 99 });
          }
        } else if (isTooBright) {
          // Gently recover overexposed / washed-out photos
          const excess = Math.min(1, (stats.mean - 188) / 45);
          const brightness = Number((0.94 - excess * 0.1).toFixed(2)); // 0.84..0.94
          pipeline = pipeline.modulate({ brightness, saturation: 1.06 }).normalise({ lower: 1, upper: 99 });
        } else if (isFlatContrast) {
          // Stretch flat/hazy contrast gently while preserving skin tones
          pipeline = pipeline.normalise({ lower: 1, upper: 99 }).modulate({ saturation: 1.05 });
        }
      }

      const tmpPath = `${cachedPath}.tmp`;
      await pipeline.jpeg({ quality: 88, mozjpeg: false }).toFile(tmpPath);
      await fsp.rename(tmpPath, cachedPath);
      return cachedPath;
    } catch {
      return sourcePath;
    } finally {
      inFlightPhotoFixes.delete(cachedPath);
    }
  })();

  inFlightPhotoFixes.set(cachedPath, job);
  return job;
}

async function prewarmDailyPhotoCache(photos: OnThisDayPhoto[], targetDateKey?: string): Promise<void> {
  // Process quietly in background (2 concurrent) so daily Gazette photos load instantaneously
  await mapWithConcurrency(photos, 2, async (p) => {
    if (p.id.startsWith('shared:') || p.id.startsWith('local:')) return;
    await getCachedEnhancedPhotoPath(p.id, targetDateKey).catch(() => null);
  });
}
