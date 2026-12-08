import { Router } from 'express';
import { getSetting } from '../db/database.js';
import { processAssistantAudio, processAssistantMessage } from '../services/geminiAssistant.js';
import { addSseClient, broadcastHubEvent } from '../services/hubEvents.js';

export const assistantRouter = Router();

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
    model: getSetting('gemini_model', 'gemini-3.5-flash'),
  });
});

assistantRouter.post('/assistant/ask', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: 'Message is required' });
    const result = await processAssistantMessage(message);
    if (result.actions.length > 0) {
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
    if (!audioBase64) return res.status(400).json({ error: 'audioBase64 is required' });

    const result = await processAssistantAudio(audioBase64, mimeType);
    broadcastHubEvent({ type: 'assistant_action', reply: result.reply, actions: result.actions });
    res.json(result);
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
  naturalSampleRateHertz?: number;
}

let cachedCloudVoices: { key: string; voices: CloudTtsVoice[]; expiresAt: number } | null = null;

function voiceTierRank(name: string): number {
  if (/Chirp3-HD/i.test(name)) return 0;
  if (/Chirp-HD|Journey|Studio/i.test(name)) return 1;
  if (/Neural2|Polyglot/i.test(name)) return 2;
  if (/Wavenet/i.test(name)) return 3;
  if (/News|Casual/i.test(name)) return 4;
  return 5;
}

async function fetchEnglishCloudVoices(apiKey: string): Promise<CloudTtsVoice[]> {
  if (cachedCloudVoices && cachedCloudVoices.key === apiKey && Date.now() < cachedCloudVoices.expiresAt) {
    return cachedCloudVoices.voices;
  }
  const url = `https://texttospeech.googleapis.com/v1/voices?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`Cloud TTS API error (${res.status}): ${errText.slice(0, 260)}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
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
  cachedCloudVoices = { key: apiKey, voices: english, expiresAt: Date.now() + 30 * 60 * 1000 };
  return english;
}

assistantRouter.get('/assistant/tts-voices', async (_req, res) => {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) {
    return res.json({ ok: false, voices: [], error: 'Add your Google API key in Settings to load Google Cloud voices.' });
  }
  try {
    const voices = await fetchEnglishCloudVoices(apiKey);
    res.json({ ok: true, voices });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load Google Cloud TTS voices';
    const needsEnableApi = /SERVICE_DISABLED|has not been used|Cloud Text-to-Speech API|403/i.test(msg);
    res.json({
      ok: false,
      needsEnableApi,
      enableUrl: 'https://console.cloud.google.com/apis/library/texttospeech.googleapis.com',
      voices: [],
      error: needsEnableApi
        ? 'Enable the Cloud Text-to-Speech API in Google Cloud Console on your project to unlock all Google Cloud voices.'
        : msg,
    });
  }
});

assistantRouter.post('/assistant/tts', async (req, res) => {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) return res.status(400).json({ error: 'Google API key not configured' });

  const text = String(req.body?.text || '').trim();
  const rawVoice = String(req.body?.voiceName || '').trim();
  if (!text) return res.status(400).json({ error: 'text is required' });

  try {
    let voiceSpec: Record<string, string>;
    if (rawVoice === 'en-GB-auto' || rawVoice === 'en-US-auto') {
      const targetLang = rawVoice === 'en-GB-auto' ? 'en-GB' : 'en-US';
      let pickedName = '';
      try {
        const voices = await fetchEnglishCloudVoices(apiKey);
        const match = voices.find((v) => v.languageCodes.includes(targetLang));
        if (match) pickedName = match.name;
      } catch {
        // fallback to languageCode only
      }
      voiceSpec = pickedName ? { languageCode: targetLang, name: pickedName } : { languageCode: targetLang };
    } else if (rawVoice) {
      const langMatch = rawVoice.match(/^([a-z]{2}-[A-Z]{2})-/);
      const languageCode = String(req.body?.languageCode || langMatch?.[1] || 'en-US');
      voiceSpec = { languageCode, name: rawVoice };
    } else {
      voiceSpec = { languageCode: 'en-GB' };
    }

    const endpoint = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;
    const ttsRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: voiceSpec,
        audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      return res.status(ttsRes.status).json({ error: `Cloud TTS error (${ttsRes.status}): ${errText.slice(0, 200)}` });
    }
    const json = (await ttsRes.json()) as { audioContent?: string };
    if (!json.audioContent) {
      return res.status(502).json({ error: 'No audio returned from Google Cloud TTS' });
    }
    res.json({ audioContent: json.audioContent });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'TTS error' });
  }
});
