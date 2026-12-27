import { db, getSetting } from '../db/database.js';

export interface AdultVoiceprintRow {
  id: number;
  name: string;
  samples_count: number;
  embedding_json: string;
  created_at: string;
  updated_at: string;
}

export interface VoiceprintMatchResult {
  matched: boolean;
  name: string | null;
  memberId: number | null;
  score: number;
  threshold: number;
  enrolledCount: number;
}

/**
 * Parses a standard 16-bit PCM WAV buffer into normalized mono float samples [-1, 1] and sample rate.
 */
export function parsePcm16Wav(buf: Buffer): { samples: Float32Array; sampleRate: number } {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected a 16-bit PCM WAV audio recording.');
  }
  let offset = 12;
  let sampleRate = 16000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      numChannels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buf.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || bitsPerSample !== 16) {
    throw new Error('Unsupported WAV format (requires 16-bit PCM).');
  }

  const bytesPerFrame = 2 * Math.max(1, numChannels);
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += buf.readInt16LE(dataOffset + i * bytesPerFrame + ch * 2) / 32768;
    }
    mono[i] = sum / numChannels;
  }

  return { samples: mono, sampleRate };
}

/**
 * Converts raw 16-bit signed little-endian PCM (e.g. from Live Duplex 16kHz stream) to normalized Float32Array.
 */
export function pcm16LeToFloat32(buf: Buffer): Float32Array {
  const count = Math.floor(buf.length / 2);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = buf.readInt16LE(i * 2) / 32768;
  }
  return out;
}

// Simple in-place radix-2 Cooley-Tukey FFT (power-of-two N)
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

function buildMelFilterbank(numFilters: number, fftSize: number, sampleRate: number): Float64Array[] {
  const lowMel = hzToMel(80);
  const highMel = hzToMel(Math.min(7600, sampleRate / 2));
  const melPoints: number[] = [];
  for (let i = 0; i < numFilters + 2; i++) {
    melPoints.push(lowMel + ((highMel - lowMel) * i) / (numFilters + 1));
  }
  const bins = melPoints.map((m) => Math.floor(((fftSize + 1) * melToHz(m)) / sampleRate));
  const halfBins = (fftSize >> 1) + 1;
  const bank: Float64Array[] = [];

  for (let m = 1; m <= numFilters; m++) {
    const filter = new Float64Array(halfBins);
    const left = bins[m - 1];
    const center = bins[m];
    const right = bins[m + 1];
    for (let k = left; k < center && k < halfBins; k++) {
      if (center > left) filter[k] = (k - left) / (center - left);
    }
    for (let k = center; k <= right && k < halfBins; k++) {
      if (right > center) filter[k] = (right - k) / (right - center);
    }
    bank.push(filter);
  }
  return bank;
}

/**
 * Estimates fundamental frequency (F0 in Hz) of a voiced frame via normalized autocorrelation (70Hz–450Hz).
 */
function estimateFramePitchHz(frame: Float64Array, sampleRate: number): number | null {
  const minLag = Math.max(2, Math.floor(sampleRate / 450));
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / 70));
  let energy = 0;
  for (let i = 0; i < frame.length; i++) energy += frame[i] * frame[i];
  if (energy < 1e-6) return null;

  let bestLag = -1;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let d1 = 0;
    let d2 = 0;
    for (let i = 0; i < frame.length - lag; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      num += a * b;
      d1 += a * a;
      d2 += b * b;
    }
    const corr = d1 > 0 && d2 > 0 ? num / Math.sqrt(d1 * d2) : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  if (bestCorr < 0.48 || bestLag <= 0) return null;
  return sampleRate / bestLag;
}

/**
 * Extracts a compact, L2-normalized acoustic voiceprint vector from mono float samples:
 * - 16 MFCC means + 16 MFCC stds (skipping c0 energy so volume doesn't skew matching)
 * - 2 pitch features (normalized log-F0 mean & std — strongly separates adults vs. young grandkids)
 */
export function extractVoiceEmbedding(samples: Float32Array, sampleRate = 16000): number[] {
  if (samples.length < sampleRate * 0.35) {
    throw new Error('Recording is too short — please speak for at least 1–2 seconds.');
  }

  // Normalize amplitude so distant/quiet wall microphones extract clean MFCC & pitch features
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 0.0005) {
    throw new Error('Microphone audio was silent — check that your mic is unmuted and try again.');
  }
  const gain = peak > 0 ? Math.min(25, 0.8 / peak) : 1;
  const normSamples = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    normSamples[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  }

  // Pre-emphasis filter (0.97)
  const pre = new Float64Array(normSamples.length);
  pre[0] = normSamples[0];
  for (let i = 1; i < normSamples.length; i++) {
    pre[i] = normSamples[i] - 0.97 * normSamples[i - 1];
  }

  const frameLen = Math.round(sampleRate * 0.025); // 25ms
  const hopLen = Math.round(sampleRate * 0.01); // 10ms
  let fftSize = 1;
  while (fftSize < frameLen) fftSize <<= 1;

  const numFilters = 26;
  const numMfcc = 16; // c1..c16
  const melBank = buildMelFilterbank(numFilters, fftSize, sampleRate);

  // Precompute Hamming window
  const hamming = new Float64Array(frameLen);
  for (let i = 0; i < frameLen; i++) {
    hamming[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (frameLen - 1));
  }

  // Compute frame RMS for adaptive VAD (keep voiced/speech frames only)
  const frameStarts: number[] = [];
  const frameRms: number[] = [];
  for (let start = 0; start + frameLen <= normSamples.length; start += hopLen) {
    let sumSq = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = normSamples[start + i];
      sumSq += s * s;
    }
    frameStarts.push(start);
    frameRms.push(Math.sqrt(sumSq / frameLen));
  }

  const sortedRms = [...frameRms].sort((a, b) => a - b);
  const p90 = sortedRms[Math.floor(sortedRms.length * 0.9)] || 0;
  const rmsThresh = Math.max(0.01, p90 * 0.16);

  const mfccFrames: number[][] = [];
  const logF0Values: number[] = [];

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const rawFrame = new Float64Array(frameLen);
  const halfBins = (fftSize >> 1) + 1;
  const powerSpec = new Float64Array(halfBins);
  const logMel = new Float64Array(numFilters);

  for (let f = 0; f < frameStarts.length; f++) {
    if (frameRms[f] < rmsThresh) continue;
    const start = frameStarts[f];

    re.fill(0);
    im.fill(0);
    for (let i = 0; i < frameLen; i++) {
      re[i] = pre[start + i] * hamming[i];
      rawFrame[i] = normSamples[start + i];
    }
    fftRadix2(re, im);

    for (let k = 0; k < halfBins; k++) {
      powerSpec[k] = (re[k] * re[k] + im[k] * im[k]) / fftSize;
    }

    for (let m = 0; m < numFilters; m++) {
      const filt = melBank[m];
      let e = 1e-10;
      for (let k = 0; k < halfBins; k++) {
        if (filt[k] > 0) e += powerSpec[k] * filt[k];
      }
      logMel[m] = Math.log(e);
    }

    // DCT-II for c1..c16 (skip c0 overall loudness)
    const coeffs: number[] = [];
    for (let c = 1; c <= numMfcc; c++) {
      let sum = 0;
      for (let m = 0; m < numFilters; m++) {
        sum += logMel[m] * Math.cos((Math.PI * c * (m + 0.5)) / numFilters);
      }
      coeffs.push(sum);
    }
    mfccFrames.push(coeffs);

    // Pitch on every 2nd voiced frame for speed
    if (mfccFrames.length % 2 === 0) {
      const pitch = estimateFramePitchHz(rawFrame, sampleRate);
      if (pitch) logF0Values.push(Math.log2(pitch / 150)); // centered around 150 Hz
    }
  }

  if (mfccFrames.length < 8) {
    throw new Error('Could not hear clear speech — please speak a little louder and closer to the mic.');
  }

  const means = new Array<number>(numMfcc).fill(0);
  for (const frame of mfccFrames) {
    for (let c = 0; c < numMfcc; c++) means[c] += frame[c];
  }
  for (let c = 0; c < numMfcc; c++) means[c] /= mfccFrames.length;

  const stds = new Array<number>(numMfcc).fill(0);
  for (const frame of mfccFrames) {
    for (let c = 0; c < numMfcc; c++) {
      const diff = frame[c] - means[c];
      stds[c] += diff * diff;
    }
  }
  for (let c = 0; c < numMfcc; c++) stds[c] = Math.sqrt(stds[c] / mfccFrames.length);

  // Pitch mean & std (weighted so adult vs. child pitch difference contributes meaningfully)
  let pitchMean = 0;
  let pitchStd = 0;
  if (logF0Values.length >= 3) {
    pitchMean = logF0Values.reduce((a, b) => a + b, 0) / logF0Values.length;
    pitchStd = Math.sqrt(
      logF0Values.reduce((a, b) => a + (b - pitchMean) * (b - pitchMean), 0) / logF0Values.length
    );
  }

  const vec = [
    ...means,
    ...stds.map((s) => s * 0.65),
    pitchMean * 8.0,
    pitchStd * 4.0,
  ];

  // L2 normalize
  const norm = Math.sqrt(vec.reduce((a, b) => a + b * b, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function averageEmbeddings(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const avg = new Array<number>(dim).fill(0);
  for (const emb of embeddings) {
    for (let i = 0; i < dim; i++) avg[i] += emb[i] || 0;
  }
  const norm = Math.sqrt(avg.reduce((a, b) => a + b * b, 0)) || 1;
  return avg.map((v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function getVoiceprintThreshold(): number {
  const raw = getSetting('grandkid_voiceprint_sensitivity', 'balanced').trim().toLowerCase();
  if (raw === 'strict') return 0.9;
  if (raw === 'relaxed') return 0.78;
  return 0.84; // balanced
}

export function isPersonalizationEnabled(): boolean {
  return getSetting('voiceprint_personalization_enabled', 'true').trim().toLowerCase() !== 'false';
}

function resolveMemberMatchByName(name: string): { id: number; name: string } | null {
  const clean = name.trim().toLowerCase();
  if (!clean) return null;
  const members = db
    .prepare('SELECT id, name, aliases FROM family_members ORDER BY sort_order ASC, id ASC')
    .all() as { id: number; name: string; aliases?: string }[];
  for (const m of members) {
    if (m.name.trim().toLowerCase() === clean) return { id: m.id, name: m.name };
    const aliasList = String(m.aliases || '')
      .split(',')
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean);
    if (aliasList.includes(clean)) return { id: m.id, name: m.name };
  }
  return null;
}

export function listAdultVoiceprints(): {
  id: number;
  name: string;
  member_id: number | null;
  samples_count: number;
  updated_at: string;
}[] {
  return db
    .prepare('SELECT id, name, member_id, samples_count, updated_at FROM adult_voiceprints ORDER BY name ASC, id ASC')
    .all() as {
    id: number;
    name: string;
    member_id: number | null;
    samples_count: number;
    updated_at: string;
  }[];
}

export function enrollAdultVoiceprint(name: string, wavBase64Samples: string[], explicitMemberId?: number | null) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Adult name is required.');
  if (!Array.isArray(wavBase64Samples) || wavBase64Samples.length < 1) {
    throw new Error('Please record at least 1 voice sample.');
  }

  const embeddings: number[][] = [];
  for (const b64 of wavBase64Samples) {
    const cleanB64 = String(b64).replace(/^data:audio\/[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    const { samples, sampleRate } = parsePcm16Wav(buf);
    embeddings.push(extractVoiceEmbedding(samples, sampleRate));
  }

  const combined = averageEmbeddings(embeddings);
  const json = JSON.stringify(combined);
  const resolvedMemberId =
    explicitMemberId !== undefined
      ? explicitMemberId
      : resolveMemberMatchByName(cleanName)?.id ?? null;

  const existing = db
    .prepare('SELECT id FROM adult_voiceprints WHERE LOWER(name) = LOWER(?)')
    .get(cleanName) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE adult_voiceprints
       SET name = ?, member_id = COALESCE(?, member_id), samples_count = ?, embedding_json = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(cleanName, resolvedMemberId, embeddings.length, json, existing.id);
    return db
      .prepare('SELECT id, name, member_id, samples_count, updated_at FROM adult_voiceprints WHERE id = ?')
      .get(existing.id);
  }

  const info = db
    .prepare('INSERT INTO adult_voiceprints (name, member_id, samples_count, embedding_json) VALUES (?, ?, ?, ?)')
    .run(cleanName, resolvedMemberId, embeddings.length, json);
  return db
    .prepare('SELECT id, name, member_id, samples_count, updated_at FROM adult_voiceprints WHERE id = ?')
    .get(info.lastInsertRowid);
}

export function updateAdultVoiceprintMember(id: number, memberId: number | null) {
  db.prepare('UPDATE adult_voiceprints SET member_id = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
    memberId,
    id
  );
  return db
    .prepare('SELECT id, name, member_id, samples_count, updated_at FROM adult_voiceprints WHERE id = ?')
    .get(id);
}

export function deleteAdultVoiceprint(id: number): void {
  db.prepare('DELETE FROM adult_voiceprints WHERE id = ?').run(id);
}

export function verifyVoiceprintFromSamples(samples: Float32Array, sampleRate = 16000): VoiceprintMatchResult {
  const rows = db
    .prepare(
      `SELECT v.id, v.name, v.member_id, v.embedding_json, m.name AS member_name
       FROM adult_voiceprints v
       LEFT JOIN family_members m ON m.id = v.member_id`
    )
    .all() as {
    id: number;
    name: string;
    member_id: number | null;
    embedding_json: string;
    member_name?: string | null;
  }[];
  const threshold = getVoiceprintThreshold();
  if (rows.length === 0) {
    return { matched: false, name: null, memberId: null, score: 0, threshold, enrolledCount: 0 };
  }

  const probe = extractVoiceEmbedding(samples, sampleRate);
  let bestRow: (typeof rows)[number] | null = null;
  let bestScore = -1;

  for (const row of rows) {
    try {
      const emb = JSON.parse(row.embedding_json) as number[];
      const sim = cosineSimilarity(probe, emb);
      if (sim > bestScore) {
        bestScore = sim;
        bestRow = row;
      }
    } catch {
      // ignore malformed embedding
    }
  }

  const rounded = Number(Math.max(0, bestScore).toFixed(3));
  if (bestRow) {
    const autoMember = bestRow.member_id
      ? { id: bestRow.member_id, name: bestRow.member_name || bestRow.name }
      : resolveMemberMatchByName(bestRow.name);
    // Always use the linked Family Member's primary/default name when linked
    const displayName = autoMember ? autoMember.name : bestRow.name;
    const isMatched = bestScore >= threshold;
    return {
      matched: isMatched,
      name: isMatched ? displayName : bestScore >= threshold - 0.1 ? displayName : null,
      memberId: isMatched && autoMember ? autoMember.id : null,
      score: rounded,
      threshold,
      enrolledCount: rows.length,
    };
  }

  return {
    matched: false,
    name: null,
    memberId: null,
    score: rounded,
    threshold,
    enrolledCount: rows.length,
  };
}

export function verifyVoiceprintFromWavBase64(wavBase64: string): VoiceprintMatchResult {
  const cleanB64 = String(wavBase64).replace(/^data:audio\/[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');
  const { samples, sampleRate } = parsePcm16Wav(buf);
  return verifyVoiceprintFromSamples(samples, sampleRate);
}
