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

interface GeminiTtsVoice {
  name: string;
  gender: 'female' | 'male';
  style: string;
}

const GEMINI_TTS_VOICES: GeminiTtsVoice[] = [
  { name: 'Aoede', gender: 'female', style: 'Breezy & Warm' },
  { name: 'Zephyr', gender: 'female', style: 'Bright & Friendly' },
  { name: 'Kore', gender: 'female', style: 'Clear & Confident' },
  { name: 'Leda', gender: 'female', style: 'Youthful & Light' },
  { name: 'Callirrhoe', gender: 'female', style: 'Easy-going' },
  { name: 'Autonoe', gender: 'female', style: 'Bright' },
  { name: 'Despina', gender: 'female', style: 'Smooth & Warm' },
  { name: 'Erinome', gender: 'female', style: 'Clear' },
  { name: 'Laomedeia', gender: 'female', style: 'Upbeat' },
  { name: 'Achernar', gender: 'female', style: 'Soft & Gentle' },
  { name: 'Pulcherrima', gender: 'female', style: 'Forward & Crisp' },
  { name: 'Vindemiatrix', gender: 'female', style: 'Gentle & Calm' },
  { name: 'Sulafat', gender: 'female', style: 'Warm & Welcoming' },
  { name: 'Charon', gender: 'male', style: 'Informative & Smooth' },
  { name: 'Puck', gender: 'male', style: 'Upbeat & Cheerful' },
  { name: 'Fenrir', gender: 'male', style: 'Excitable & Lively' },
  { name: 'Orus', gender: 'male', style: 'Firm & Steady' },
  { name: 'Enceladus', gender: 'male', style: 'Breathy & Soft' },
  { name: 'Iapetus', gender: 'male', style: 'Clear' },
  { name: 'Umbriel', gender: 'male', style: 'Easy-going' },
  { name: 'Algieba', gender: 'male', style: 'Smooth' },
  { name: 'Algenib', gender: 'male', style: 'Gravelly' },
  { name: 'Rasalgethi', gender: 'male', style: 'Informative' },
  { name: 'Alnilam', gender: 'male', style: 'Firm' },
  { name: 'Schedar', gender: 'male', style: 'Even & Calm' },
  { name: 'Gacrux', gender: 'male', style: 'Mature & Warm' },
  { name: 'Achird', gender: 'male', style: 'Friendly' },
  { name: 'Zubenelgenubi', gender: 'male', style: 'Casual' },
  { name: 'Sadachbia', gender: 'male', style: 'Lively' },
  { name: 'Sadaltager', gender: 'male', style: 'Knowledgeable' },
];

function pcmBase64ToWavBase64(pcmBase64: string, sampleRate = 24000, channels = 1, bitsPerSample = 16): string {
  const pcm = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]).toString('base64');
}

assistantRouter.get('/assistant/tts-voices', (_req, res) => {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) {
    return res.json({ ok: false, voices: [], error: 'Add your Gemini API key in Settings to unlock Google AI voices.' });
  }
  res.json({ ok: true, voices: GEMINI_TTS_VOICES });
});

assistantRouter.post('/assistant/tts', async (req, res) => {
  const apiKey = getSetting('gemini_api_key', '').trim();
  if (!apiKey) return res.status(400).json({ error: 'Gemini API key not configured' });

  const text = String(req.body?.text || '').trim();
  const rawVoice = String(req.body?.voiceName || 'Sulafat').trim() || 'Sulafat';
  const britishAccent = Boolean(req.body?.britishAccent);
  if (!text) return res.status(400).json({ error: 'text is required' });

  const voiceName = GEMINI_TTS_VOICES.some((v) => v.name.toLowerCase() === rawVoice.toLowerCase())
    ? GEMINI_TTS_VOICES.find((v) => v.name.toLowerCase() === rawVoice.toLowerCase())!.name
    : 'Sulafat';

  const styleDirective = britishAccent
    ? 'Speak in a warm, welcoming, friendly British accent'
    : 'Speak in a warm, welcoming, friendly tone';

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;
    const ttsRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: `${styleDirective}: ${text}` }],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      return res.status(ttsRes.status).json({ error: `Gemini TTS error (${ttsRes.status}): ${errText.slice(0, 220)}` });
    }

    const json = (await ttsRes.json()) as {
      candidates?: {
        content?: {
          parts?: {
            inlineData?: { mimeType?: string; data?: string };
          }[];
        };
      }[];
    };
    const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) {
      return res.status(502).json({ error: 'No audio returned from Gemini TTS' });
    }

    const mime = (inline.mimeType || '').toLowerCase();
    if (mime.includes('wav') || mime.includes('mpeg') || mime.includes('mp3')) {
      return res.json({ audioContent: inline.data, mimeType: inline.mimeType || 'audio/wav' });
    }

    const rateMatch = mime.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const wavBase64 = pcmBase64ToWavBase64(inline.data, sampleRate);
    res.json({ audioContent: wavBase64, mimeType: 'audio/wav' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'TTS error' });
  }
});
