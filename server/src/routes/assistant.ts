import { Router } from 'express';
import { google } from 'googleapis';
import { db, getSetting, setSetting } from '../db/database.js';
import { clearConversationHistory, processAssistantAudio, processAssistantMessage } from '../services/geminiAssistant.js';
import { generateMorningBrief } from '../services/morningBrief.js';
import { addSseClient, broadcastHubEvent } from '../services/hubEvents.js';
import { isPersonalizationEnabled, verifyVoiceprintFromWavBase64 } from '../services/voiceprint.js';
import { getMonthlyUsageSummary, recordSttUsage, recordTtsUsage } from '../services/usageTracker.js';

export const assistantRouter = Router();

let lastWakeBroadcastAt = 0;

assistantRouter.post('/assistant/wake', (req, res) => {
  const voiceMode = getSetting('voice_mode', 'standard');
  const now = Date.now();
  let speakerName: string | null = null;
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
  if (audioBase64 && isPersonalizationEnabled()) {
    try {
      const match = verifyVoiceprintFromWavBase64(audioBase64);
      // Short 2-word wake clips ("Hey Penny") naturally score slightly lower than full sentences,
      // so allow a small greeting margin in normal mode (never weakens Grandkid Mode locking).
      const wakeMatched = match.matched || (match.enrolledCount > 0 && match.score >= match.threshold - 0.08);
      console.log('[Wake] voiceprint check:', {
        matched: wakeMatched,
        name: match.name,
        score: match.score,
        threshold: match.threshold,
      });
      if (wakeMatched && match.name) speakerName = match.name;
    } catch (err) {
      console.log('[Wake] voiceprint skipped:', err instanceof Error ? err.message : err);
    }
  }
  if (
    (voiceMode === 'live_free' || voiceMode === 'live_paid' || voiceMode === 'live_turn') &&
    now - lastWakeBroadcastAt > 5000
  ) {
    lastWakeBroadcastAt = now;
    broadcastHubEvent({
      type: 'assistant_action',
      speakerName,
      actions: [
        {
          type: 'wake_live_duplex',
          summary: voiceMode === 'live_turn' ? 'Live (Turn-Based)' : 'Live Duplex',
        },
      ],
    });
  }
  res.json({ ok: true, voiceMode, speakerName });
});

assistantRouter.get('/hub-events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
  addSseClient(res);
});

assistantRouter.get('/assistant/status', (_req, res) => {
  res.json({
    geminiConfigured: Boolean(getSetting('gemini_api_key', '').trim()),
    model: getSetting('gemini_model', 'gemini-flash-lite-latest'),
    assistantName: getSetting('assistant_name', '').trim(),
  });
});

assistantRouter.get('/assistant/memories', (_req, res) => {
  const memories = db
    .prepare('SELECT id, fact, created_at FROM assistant_memories ORDER BY id DESC')
    .all() as { id: number; fact: string; created_at: string }[];
  res.json({
    assistantName: getSetting('assistant_name', '').trim(),
    memories,
  });
});

assistantRouter.post('/assistant/memories', (req, res) => {
  const fact = String(req.body?.fact || '').trim();
  if (!fact) return res.status(400).json({ error: 'Fact is required' });
  const info = db.prepare('INSERT INTO assistant_memories (fact) VALUES (?)').run(fact);
  res.json({ ok: true, id: Number(info.lastInsertRowid), fact });
});

assistantRouter.delete('/assistant/memories/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM assistant_memories WHERE id = ?').run(id);
  res.json({ ok: true });
});

assistantRouter.post('/assistant/clear-history', (_req, res) => {
  clearConversationHistory();
  res.json({ ok: true });
});

assistantRouter.post('/assistant/voice-state', (req, res) => {
  const active = Boolean(req.body?.active);
  broadcastHubEvent({ type: 'voice_state', active });
  res.json({ ok: true, active });
});

assistantRouter.post('/assistant/morning-brief', async (_req, res) => {
  try {
    const result = await generateMorningBrief();
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate morning briefing',
    });
  }
});

assistantRouter.post('/assistant/ask', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    const shouldBroadcast = Boolean(req.body?.broadcast);
    const grandkidMode = Boolean(req.body?.grandkidMode);
    if (!message) return res.status(400).json({ error: 'Message is required' });
    const result = await processAssistantMessage(message, { grandkidMode });
    if (shouldBroadcast || result.actions.length > 0) {
      broadcastHubEvent({ type: 'assistant_action', reply: result.reply, actions: result.actions });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Assistant error',
    });
  }
});

assistantRouter.post('/assistant/ask-audio', async (req, res) => {
  try {
    const audioBase64 = String(req.body?.audioBase64 || '').trim();
    const mimeType = String(req.body?.mimeType || 'audio/wav');
    let grandkidMode = Boolean(req.body?.grandkidMode);
    let verifiedAdult: string | null = null;
    let speakerName: string | null = null;
    if (!audioBase64) return res.status(400).json({ error: 'audioBase64 is required' });

    if (grandkidMode || isPersonalizationEnabled()) {
      try {
        const match = verifyVoiceprintFromWavBase64(audioBase64);
        if (match.matched && match.name) {
          speakerName = match.name;
          if (grandkidMode) {
            grandkidMode = false;
            verifiedAdult = match.name;
          }
        }
      } catch {
        // Non-fatal: keep grandkidMode as-is and proceed without personalization
      }
    }

    const result = await processAssistantAudio(audioBase64, mimeType, {
      grandkidMode,
      speakerName: isPersonalizationEnabled() ? speakerName : null,
    });
    broadcastHubEvent({ type: 'assistant_action', reply: result.reply, actions: result.actions });
    res.json({ ...result, verifiedAdult, speakerName });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Audio assistant error',
    });
  }
});

interface CloudTtsVoice {
  name: string;
  languageCodes: string[];
  ssmlGender: string;
}

let cachedCloudVoices: { key: string; voices: CloudTtsVoice[]; expiresAt: number } | null = null;
let cachedAuthClient: { key: string; auth: InstanceType<typeof google.auth.GoogleAuth> } | null = null;

function voiceTierRank(name: string): number {
  if (/Chirp3-HD/i.test(name)) return 0;
  if (/Chirp-HD|Journey|Studio/i.test(name)) return 1;
  if (/Neural2|Polyglot/i.test(name)) return 2;
  if (/Wavenet/i.test(name)) return 3;
  if (/News|Casual/i.test(name)) return 4;
  return 5;
}

async function getCloudTtsAccessToken(): Promise<string> {
  const saJson = getSetting('google_tts_service_account_json', '').trim();
  if (!saJson) {
    throw new Error('Google Cloud Service Account JSON is not configured');
  }
  if (!cachedAuthClient || cachedAuthClient.key !== saJson) {
    const credentials = JSON.parse(saJson) as Record<string, unknown>;
    cachedAuthClient = {
      key: saJson,
      auth: new google.auth.GoogleAuth({
        credentials,
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      }),
    };
  }
  const client = await cachedAuthClient.auth.getClient();
  const tokenResp = await client.getAccessToken();
  const token = typeof tokenResp === 'string' ? tokenResp : tokenResp?.token;
  if (!token) throw new Error('Failed to obtain Google Cloud OAuth2 access token');
  return token;
}

async function fetchEnglishCloudVoices(): Promise<CloudTtsVoice[]> {
  const saJson = getSetting('google_tts_service_account_json', '').trim();
  if (cachedCloudVoices && cachedCloudVoices.key === saJson && Date.now() < cachedCloudVoices.expiresAt) {
    return cachedCloudVoices.voices;
  }
  const token = await getCloudTtsAccessToken();
  const res = await fetch('https://texttospeech.googleapis.com/v1/voices', {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloud TTS API error (${res.status}): ${errText.slice(0, 260)}`);
  }
  const json = (await res.json()) as { voices?: CloudTtsVoice[] };
  const english = (json.voices || [])
    .filter((v) => v.languageCodes?.some((c) => c.toLowerCase().startsWith('en-')))
    .sort((a, b) => {
      const aGb = a.languageCodes.some((c) => c.toLowerCase() === 'en-gb') ? 0 : 1;
      const bGb = b.languageCodes.some((c) => c.toLowerCase() === 'en-gb') ? 0 : 1;
      if (aGb !== bGb) return aGb - bGb;
      const aUs = a.languageCodes.some((c) => c.toLowerCase() === 'en-us') ? 0 : 1;
      const bUs = b.languageCodes.some((c) => c.toLowerCase() === 'en-us') ? 0 : 1;
      if (aUs !== bUs) return aUs - bUs;
      const tierDiff = voiceTierRank(a.name) - voiceTierRank(b.name);
      if (tierDiff !== 0) return tierDiff;
      return a.name.localeCompare(b.name);
    });
  cachedCloudVoices = { key: saJson, voices: english, expiresAt: Date.now() + 30 * 60 * 1000 };
  return english;
}

assistantRouter.post('/assistant/tts-credentials', async (req, res) => {
  try {
    const raw = typeof req.body?.serviceAccountJson === 'string'
      ? req.body.serviceAccountJson.trim()
      : JSON.stringify(req.body?.serviceAccountJson || '');
    if (!raw || raw === '{}' || raw === '""') {
      setSetting('google_tts_service_account_json', '');
      cachedCloudVoices = null;
      cachedAuthClient = null;
      return res.json({ ok: true, configured: false, voices: [] });
    }
    const parsed = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (!parsed.client_email || !parsed.private_key) {
      return res.status(400).json({ error: 'Invalid Service Account JSON: missing client_email or private_key.' });
    }
    setSetting('google_tts_service_account_json', JSON.stringify(parsed));
    cachedCloudVoices = null;
    cachedAuthClient = null;
    const voices = await fetchEnglishCloudVoices();
    res.json({ ok: true, configured: true, voices });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid Service Account JSON',
    });
  }
});

assistantRouter.get('/assistant/tts-voices', async (_req, res) => {
  const configured = Boolean(getSetting('google_tts_service_account_json', '').trim());
  if (!configured) {
    return res.json({ ok: false, configured: false, voices: [] });
  }
  try {
    const voices = await fetchEnglishCloudVoices();
    res.json({ ok: true, configured: true, voices });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load Google Cloud TTS voices';
    res.json({ ok: false, configured: true, voices: [], error: msg });
  }
});

assistantRouter.get('/assistant/usage', (_req, res) => {
  res.json(getMonthlyUsageSummary());
});

assistantRouter.post('/assistant/tts', async (req, res) => {
  const configured = Boolean(getSetting('google_tts_service_account_json', '').trim());
  if (!configured) return res.status(400).json({ error: 'Google Cloud TTS not configured' });

  const rawText = String(req.body?.text || '').trim();
  const text = rawText
    .replace(/\breinsvold's\b/gi, "Rhinesvold's")
    .replace(/\breinsvolds\b/gi, 'Rhinesvolds')
    .replace(/\breinsvold\b/gi, 'Rhinesvold');
  const rawVoice = String(
    req.body?.voiceName || getSetting('hub_voice_name', '').replace(/^cloud:/i, '') || ''
  ).trim();
  const britishAccent = Boolean(req.body?.britishAccent);
  const requestedEncoding = req.body?.audioEncoding === 'LINEAR16' ? 'LINEAR16' : 'MP3';
  if (!text) return res.status(400).json({ error: 'text is required' });

  try {
    const token = await getCloudTtsAccessToken();
    let voiceSpec: Record<string, string>;

    if (!rawVoice || rawVoice === 'en-GB-auto' || rawVoice === 'en-US-auto') {
      const targetLang = rawVoice === 'en-GB-auto' || (britishAccent && !rawVoice) ? 'en-GB' : 'en-US';
      let pickedName = '';
      try {
        const voices = await fetchEnglishCloudVoices();
        const match = voices.find((v) => v.languageCodes.includes(targetLang));
        if (match) pickedName = match.name;
      } catch {
        // fallback to languageCode only
      }
      voiceSpec = pickedName ? { languageCode: targetLang, name: pickedName } : { languageCode: targetLang };
    } else {
      const langMatch = rawVoice.match(/^([a-z]{2}-[A-Z]{2})-/);
      const languageCode = String(req.body?.languageCode || langMatch?.[1] || (britishAccent ? 'en-GB' : 'en-US'));
      voiceSpec = { languageCode, name: rawVoice };
    }

    const spokenText = text
      .replace(/\breinsvold's\b/gi, "Rhinesvold's")
      .replace(/\breinsvolds\b/gi, 'Rhinesvolds')
      .replace(/\breinsvold\b/gi, 'Rhinesvold');

    const ttsRes = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        input: { text: spokenText },
        voice: voiceSpec,
        audioConfig: { audioEncoding: requestedEncoding, speakingRate: 1.0 },
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      return res.status(ttsRes.status).json({ error: `Cloud TTS error (${ttsRes.status}): ${errText.slice(0, 220)}` });
    }
    const json = (await ttsRes.json()) as { audioContent?: string };
    if (!json.audioContent) {
      return res.status(502).json({ error: 'No audio returned from Google Cloud TTS' });
    }
    recordTtsUsage({ voiceName: voiceSpec.name || rawVoice || 'Standard', charCount: text.length });
    res.json({
      audioContent: json.audioContent,
      mimeType: requestedEncoding === 'LINEAR16' ? 'audio/wav' : 'audio/mp3',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'TTS error' });
  }
});

assistantRouter.get('/assistant/cloud-token', async (_req, res) => {
  try {
    const token = await getCloudTtsAccessToken();
    res.json({ token });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Google Cloud credentials not configured' });
  }
});

assistantRouter.post('/assistant/stt-usage', (req, res) => {
  const durationSeconds = Number(req.body?.durationSeconds || 0);
  if (durationSeconds > 0) {
    recordSttUsage({ durationSeconds });
  }
  res.json({ ok: true });
});

assistantRouter.post('/assistant/stt', async (req, res) => {
  const configured = Boolean(getSetting('google_tts_service_account_json', '').trim());
  if (!configured) return res.status(400).json({ error: 'Google Cloud Service Account not configured' });

  const audioBase64 = String(req.body?.audioBase64 || '').trim();
  const sampleRateHertz = Number(req.body?.sampleRateHertz || 16000);
  if (!audioBase64) return res.status(400).json({ error: 'audioBase64 is required' });

  try {
    const token = await getCloudTtsAccessToken();
    const sttRes = await fetch('https://speech.googleapis.com/v1/speech:recognize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        config: {
          encoding: 'LINEAR16',
          sampleRateHertz,
          languageCode: 'en-US',
          model: 'latest_short',
          enableAutomaticPunctuation: true,
        },
        audio: { content: audioBase64 },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!sttRes.ok) {
      const errText = await sttRes.text();
      return res.status(sttRes.status).json({ error: `Cloud STT error (${sttRes.status}): ${errText.slice(0, 260)}` });
    }
    const json = (await sttRes.json()) as {
      results?: { alternatives?: { transcript?: string }[] }[];
    };
    const transcript = (json.results || [])
      .map((r) => r.alternatives?.[0]?.transcript || '')
      .join(' ')
      .trim();
    const rawBytes = Buffer.from(audioBase64, 'base64').length;
    const durationSeconds = Math.max(1, Math.round(Math.max(0, rawBytes - 44) / (sampleRateHertz * 2)));
    recordSttUsage({ durationSeconds });
    res.json({ transcript });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'STT error' });
  }
});
