import { db } from '../db/database.js';

export interface MonthlyUsageSummary {
  monthKey: string;
  geminiRequests: number;
  geminiInputTokens: number;
  geminiOutputTokens: number;
  geminiSearchCalls: number;
  ttsRequests: number;
  ttsChirpChars: number;
  ttsNeuralChars: number;
  ttsWavenetChars: number;
  ttsStandardChars: number;
  totalTtsChars: number;
  sttRequests: number;
  sttSeconds: number;
  estimatedGeminiUsd: number;
  estimatedTtsUsd: number;
  estimatedSttUsd: number;
  estimatedTotalUsd: number;
}

export function getCurrentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function recordGeminiUsage(opts: { inputTokens?: number; outputTokens?: number; usedSearch?: boolean }): void {
  try {
    const monthKey = getCurrentMonthKey();
    const inTok = Math.max(0, Math.floor(opts.inputTokens || 0));
    const outTok = Math.max(0, Math.floor(opts.outputTokens || 0));
    const searchInc = opts.usedSearch ? 1 : 0;

    db.prepare(
      `INSERT INTO api_usage_monthly
        (month_key, gemini_requests, gemini_input_tokens, gemini_output_tokens, gemini_search_calls, updated_at)
       VALUES (?, 1, ?, ?, ?, datetime('now'))
       ON CONFLICT(month_key) DO UPDATE SET
        gemini_requests = gemini_requests + 1,
        gemini_input_tokens = gemini_input_tokens + excluded.gemini_input_tokens,
        gemini_output_tokens = gemini_output_tokens + excluded.gemini_output_tokens,
        gemini_search_calls = gemini_search_calls + excluded.gemini_search_calls,
        updated_at = datetime('now')`
    ).run(monthKey, inTok, outTok, searchInc);
  } catch {
    // non-fatal
  }
}

export function recordTtsUsage(opts: { voiceName: string; charCount: number }): void {
  try {
    const monthKey = getCurrentMonthKey();
    const chars = Math.max(0, Math.floor(opts.charCount || 0));
    const v = opts.voiceName || '';

    let chirp = 0;
    let neural = 0;
    let wavenet = 0;
    let standard = 0;

    if (/Chirp|Journey|Studio/i.test(v)) chirp = chars;
    else if (/Neural2|Polyglot|News|Casual/i.test(v)) neural = chars;
    else if (/Wavenet/i.test(v)) wavenet = chars;
    else standard = chars;

    db.prepare(
      `INSERT INTO api_usage_monthly
        (month_key, tts_requests, tts_chirp_chars, tts_neural_chars, tts_wavenet_chars, tts_standard_chars, updated_at)
       VALUES (?, 1, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(month_key) DO UPDATE SET
        tts_requests = tts_requests + 1,
        tts_chirp_chars = tts_chirp_chars + excluded.tts_chirp_chars,
        tts_neural_chars = tts_neural_chars + excluded.tts_neural_chars,
        tts_wavenet_chars = tts_wavenet_chars + excluded.tts_wavenet_chars,
        tts_standard_chars = tts_standard_chars + excluded.tts_standard_chars,
        updated_at = datetime('now')`
    ).run(monthKey, chirp, neural, wavenet, standard);
  } catch {
    // non-fatal
  }
}

export function recordSttUsage(opts: { durationSeconds: number }): void {
  try {
    const monthKey = getCurrentMonthKey();
    const secs = Math.max(1, Math.round(opts.durationSeconds || 0));
    db.prepare(
      `INSERT INTO api_usage_monthly
        (month_key, stt_requests, stt_seconds, updated_at)
       VALUES (?, 1, ?, datetime('now'))
       ON CONFLICT(month_key) DO UPDATE SET
        stt_requests = stt_requests + 1,
        stt_seconds = stt_seconds + excluded.stt_seconds,
        updated_at = datetime('now')`
    ).run(monthKey, secs);
  } catch {
    // non-fatal
  }
}

export function getDailyLiveDuplexSeconds(): number {
  const today = new Date().toISOString().slice(0, 10);
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(`live_duplex_sec_${today}`) as { value: string } | undefined;
  return row ? Number(row.value) || 0 : 0;
}

export function recordLiveDuplexSeconds(seconds: number, tier: 'free' | 'paid'): void {
  if (seconds <= 0) return;
  const today = new Date().toISOString().slice(0, 10);
  const key = `live_duplex_sec_${today}`;
  const current = getDailyLiveDuplexSeconds();
  const next = Math.round(current + seconds);
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(next));
  if (tier === 'paid') {
    // Also log approximate audio cost ($0.09/min = $0.0015/sec) into monthly usage
    const month = getCurrentMonthKey();
    db.prepare(
      `INSERT INTO api_usage_monthly (month_key, gemini_requests) VALUES (?, 1)
       ON CONFLICT(month_key) DO UPDATE SET gemini_requests = gemini_requests + 1`
    ).run(month);
  }
}

export function getMonthlyUsageSummary(monthKey = getCurrentMonthKey()): MonthlyUsageSummary {
  const row = db.prepare('SELECT * FROM api_usage_monthly WHERE month_key = ?').get(monthKey) as
    | {
        gemini_requests: number;
        gemini_input_tokens: number;
        gemini_output_tokens: number;
        gemini_search_calls: number;
        tts_requests: number;
        tts_chirp_chars: number;
        tts_neural_chars: number;
        tts_wavenet_chars: number;
        tts_standard_chars: number;
        stt_requests?: number;
        stt_seconds?: number;
      }
    | undefined;

  const geminiRequests = row?.gemini_requests ?? 0;
  const geminiInputTokens = row?.gemini_input_tokens ?? 0;
  const geminiOutputTokens = row?.gemini_output_tokens ?? 0;
  const geminiSearchCalls = row?.gemini_search_calls ?? 0;
  const ttsRequests = row?.tts_requests ?? 0;
  const ttsChirpChars = row?.tts_chirp_chars ?? 0;
  const ttsNeuralChars = row?.tts_neural_chars ?? 0;
  const ttsWavenetChars = row?.tts_wavenet_chars ?? 0;
  const ttsStandardChars = row?.tts_standard_chars ?? 0;
  const totalTtsChars = ttsChirpChars + ttsNeuralChars + ttsWavenetChars + ttsStandardChars;
  const sttRequests = row?.stt_requests ?? 0;
  const sttSeconds = row?.stt_seconds ?? 0;

  // Estimated Gemini Flash-Lite cost: ~$0.10 / 1M input tokens, ~$0.40 / 1M output tokens
  const estimatedGeminiUsd =
    (geminiInputTokens / 1_000_000) * 0.1 + (geminiOutputTokens / 1_000_000) * 0.4;

  // Google Cloud TTS monthly free tiers: 1M free for Chirp3-HD & Neural2; 4M free for WaveNet & Standard
  const estimatedTtsUsd =
    (Math.max(0, ttsChirpChars - 1_000_000) / 1_000_000) * 30 +
    (Math.max(0, ttsNeuralChars - 1_000_000) / 1_000_000) * 16 +
    (Math.max(0, ttsWavenetChars - 4_000_000) / 1_000_000) * 4 +
    (Math.max(0, ttsStandardChars - 4_000_000) / 1_000_000) * 4;

  // Google Cloud STT V1 monthly free tier: 60 minutes (3,600s) free, then $0.016/min
  const estimatedSttUsd = (Math.max(0, sttSeconds - 3600) / 60) * 0.016;

  return {
    monthKey,
    geminiRequests,
    geminiInputTokens,
    geminiOutputTokens,
    geminiSearchCalls,
    ttsRequests,
    ttsChirpChars,
    ttsNeuralChars,
    ttsWavenetChars,
    ttsStandardChars,
    totalTtsChars,
    sttRequests,
    sttSeconds,
    estimatedGeminiUsd,
    estimatedTtsUsd,
    estimatedSttUsd,
    estimatedTotalUsd: estimatedGeminiUsd + estimatedTtsUsd + estimatedSttUsd,
  };
}
