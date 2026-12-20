import sharp from 'sharp';
import { db } from '../db/database.js';

export interface PhotoMetadataRow {
  id: string;
  name: string;
  album: string;
  focal_x: number;
  focal_y: number;
  sharpness: number;
  phash: string;
  is_blurry: number;
  is_duplicate: number;
  sender_name: string;
  sender_email: string;
  caption: string;
  ingested_at: string;
}

const BLUR_THRESHOLD = 18;
const DUPLICATE_HAMMING_THRESHOLD = 4;

function hammingDistance(hexA: string, hexB: string): number {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    let x = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

async function computeDHash(filePath: string): Promise<string> {
  const { data } = await sharp(filePath)
    .rotate()
    .resize(9, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

async function computeSharpnessAndFocalPoint(
  filePath: string
): Promise<{ sharpness: number; focalX: number; focalY: number }> {
  const size = 96;
  const { data } = await sharp(filePath)
    .rotate()
    .resize(size, size, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Laplacian variance for sharpness + weighted energy centroid for focal point
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      const lap =
        data[idx - size] +
        data[idx + size] +
        data[idx - 1] +
        data[idx + 1] -
        4 * data[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;

      // Bias slightly toward upper-center where faces/heads typically sit
      const energy = Math.abs(lap) * (y < size * 0.65 ? 1.25 : 0.85);
      weightedX += x * energy;
      weightedY += y * energy;
      totalWeight += energy;
    }
  }

  const mean = count > 0 ? sum / count : 0;
  const variance = count > 0 ? sumSq / count - mean * mean : 100;
  const sharpness = Math.round(Math.sqrt(Math.max(0, variance)) * 10) / 10;

  const focalX =
    totalWeight > 0 ? Math.min(85, Math.max(15, Math.round((weightedX / totalWeight / size) * 100))) : 50;
  const focalY =
    totalWeight > 0 ? Math.min(80, Math.max(15, Math.round((weightedY / totalWeight / size) * 100))) : 35;

  return { sharpness, focalX, focalY };
}

export async function analyzeAndStorePhoto(
  id: string,
  name: string,
  filePath: string,
  album = '',
  extra?: { senderName?: string; senderEmail?: string; caption?: string }
): Promise<PhotoMetadataRow | null> {
  const senderName = extra?.senderName || '';
  const senderEmail = extra?.senderEmail || '';
  const caption = extra?.caption || '';

  if (/\.(mp4|mov|webm)$/i.test(name)) {
    db.prepare(
      `INSERT OR IGNORE INTO photo_metadata (id, name, album, focal_x, focal_y, sharpness, phash, is_blurry, is_duplicate, sender_name, sender_email, caption)
       VALUES (?, ?, ?, 50, 50, 100, '', 0, 0, ?, ?, ?)`
    ).run(id, name, album, senderName, senderEmail, caption);
    return (db.prepare('SELECT * FROM photo_metadata WHERE id = ?').get(id) as unknown as PhotoMetadataRow) ?? null;
  }

  try {
    const [{ sharpness, focalX, focalY }, phash] = await Promise.all([
      computeSharpnessAndFocalPoint(filePath),
      computeDHash(filePath),
    ]);

    const isBlurry = sharpness < BLUR_THRESHOLD ? 1 : 0;

    // Check against recent hashes for burst duplicates
    const existingHashes = db
      .prepare('SELECT id, phash FROM photo_metadata WHERE phash != "" AND id != ? LIMIT 500')
      .all(id) as { id: string; phash: string }[];
    const isDuplicate = existingHashes.some((row) => hammingDistance(phash, row.phash) <= DUPLICATE_HAMMING_THRESHOLD)
      ? 1
      : 0;

    db.prepare(
      `INSERT INTO photo_metadata (id, name, album, focal_x, focal_y, sharpness, phash, is_blurry, is_duplicate, sender_name, sender_email, caption)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         album = excluded.album,
         focal_x = excluded.focal_x,
         focal_y = excluded.focal_y,
         sharpness = excluded.sharpness,
         phash = excluded.phash,
         is_blurry = excluded.is_blurry,
         is_duplicate = excluded.is_duplicate,
         sender_name = CASE WHEN excluded.sender_name != '' THEN excluded.sender_name ELSE photo_metadata.sender_name END,
         sender_email = CASE WHEN excluded.sender_email != '' THEN excluded.sender_email ELSE photo_metadata.sender_email END,
         caption = CASE WHEN excluded.caption != '' THEN excluded.caption ELSE photo_metadata.caption END`
    ).run(id, name, album, focalX, focalY, sharpness, phash, isBlurry, isDuplicate, senderName, senderEmail, caption);

    return (db.prepare('SELECT * FROM photo_metadata WHERE id = ?').get(id) as unknown as PhotoMetadataRow) ?? null;
  } catch {
    return null;
  }
}

export function getPhotoMetadataMap(): Record<string, PhotoMetadataRow> {
  const rows = db.prepare('SELECT * FROM photo_metadata').all() as unknown as PhotoMetadataRow[];
  const map: Record<string, PhotoMetadataRow> = {};
  for (const r of rows) {
    map[r.id] = r;
  }
  return map;
}
