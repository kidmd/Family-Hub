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
