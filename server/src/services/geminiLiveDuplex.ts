import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { getSetting } from '../db/database.js';
import { getDailyLiveDuplexSeconds, recordLiveDuplexSeconds } from './usageTracker.js';
import { buildHubContext, executeToolCall, GEMINI_TOOLS } from './geminiAssistant.js';
import { broadcastHubEvent } from './hubEvents.js';
import { isPersonalizationEnabled, pcm16LeToFloat32, verifyVoiceprintFromSamples } from './voiceprint.js';

const GEMINI_LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent';

let activeLiveCleanup: (() => void) | null = null;

export function attachGeminiLiveDuplex(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/api/live-duplex' });

  wss.on('connection', (clientWs, req) => {
    const reqUrl = new URL(req.url || '/api/live-duplex', 'http://localhost');
    const isPreview = reqUrl.searchParams.get('preview') === '1';
    const isGrandkidMode = reqUrl.searchParams.get('grandkid') === '1';
    const personalizationOn = isPersonalizationEnabled();
    const initialSpeaker = personalizationOn ? (reqUrl.searchParams.get('speaker') || '').trim() || null : null;
    let verifiedAdultName: string | null = isGrandkidMode ? null : initialSpeaker;
    let recognizedSpeaker: string | null = initialSpeaker;
    const pcmChunksForVerify: Buffer[] = [];
    let pcmBytesCollected = 0;
    let voiceprintChecked = false;
    const previewVoice = reqUrl.searchParams.get('voice') || '';
    const previewLocale = reqUrl.searchParams.get('locale') || '';

    const voiceMode = getSetting('voice_mode', 'standard');
    const dailyLimitSec = Math.max(30, Number(getSetting('live_duplex_daily_limit_sec', '3600')) || 3600);
    console.log('[LiveDuplex] connect:', { voiceMode, isPreview, dailySec: getDailyLiveDuplexSeconds(), dailyLimitSec });

    if (!isPreview && voiceMode === 'standard') {
      clientWs.send(JSON.stringify({ type: 'fallback_standard', reason: 'Standard mode active' }));
      clientWs.close();
      return;
    }

    const isTurnBased = voiceMode === 'live_turn';
    const turnTier = getSetting('live_turn_tier', 'free');
    const isFree = voiceMode === 'live_free' || (isTurnBased && turnTier === 'free');
    if (!isFree && getDailyLiveDuplexSeconds() >= dailyLimitSec) {
      clientWs.send(JSON.stringify({ type: 'fallback_standard', reason: 'Daily Live budget reached' }));
      clientWs.close();
      return;
    }

    const apiKey = isFree
      ? getSetting('gemini_live_free_api_key', '').trim()
      : getSetting('gemini_api_key', '').trim();

    if (!apiKey) {
      clientWs.send(JSON.stringify({ type: 'fallback_standard', reason: 'Missing Gemini API key' }));
      clientWs.close();
      return;
    }

    const startedAt = Date.now();
    let closed = false;
    let pendingGoodbyeClose = false;
    let goodbyeFallbackTimer: NodeJS.Timeout | undefined;
    if (!isPreview && activeLiveCleanup) {
      activeLiveCleanup();
    }
    const upstreamWs = new WebSocket(`${GEMINI_LIVE_WS_URL}?key=${encodeURIComponent(apiKey)}`);

    let warnTimer: NodeJS.Timeout | undefined;
    let capTimer: NodeJS.Timeout | undefined;

    const cleanup = (reason?: string) => {
      if (closed) return;
      closed = true;
      if (activeLiveCleanup === cleanup) activeLiveCleanup = null;
      if (warnTimer) clearTimeout(warnTimer);
      if (capTimer) clearTimeout(capTimer);
      if (goodbyeFallbackTimer) clearTimeout(goodbyeFallbackTimer);
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      recordLiveDuplexSeconds(elapsedSec, isFree ? 'free' : 'paid');
      if (reason && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: reason }));
      }
      if (upstreamWs.readyState === WebSocket.OPEN) upstreamWs.close();
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close();
    };
    if (!isPreview) activeLiveCleanup = cleanup;

    if (!isFree && !isPreview) {
      const capMs = isTurnBased ? 300_000 : 60_000;
      const warnMs = capMs - 10_000;
      // 10-second wrap-up cue before Paid session cap (5 min for Live Turn-Based, 1 min for Live Duplex)
      warnTimer = setTimeout(() => {
        if (upstreamWs.readyState === WebSocket.OPEN) {
          upstreamWs.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: '[System note: You have about 10 seconds left before this session closes. Briefly let the user know you are wrapping up and say goodbye.]',
                      },
                    ],
                  },
                ],
                turnComplete: true,
              },
            })
          );
        }
      }, warnMs);

      // Hard cap -> handoff to Standard mode (Paid mode only)
      capTimer = setTimeout(() => {
        cleanup('handoff_standard');
      }, capMs);
    }

    upstreamWs.on('open', async () => {
      const hubName = getSetting('hub_name', 'Family Hub');
      const liveVoice = (isPreview && previewVoice) || getSetting('gemini_live_voice', 'Aoede').trim() || 'Aoede';
      const liveLocale = (isPreview && previewLocale) || getSetting('gemini_live_locale', 'en-US').trim() || 'en-US';
      let hubContext = '';
      if (!isPreview) {
        try {
          hubContext = await buildHubContext();
        } catch {
          // ignore context fetch errors
        }
      }
      const accentHintMap: Record<string, string> = {
        'de-DE': ' with a natural German accent',
        'nl-NL': ' with a natural Dutch accent',
        'nb-NO': ' with a natural Norwegian accent',
        'en-GB': ' with a natural British accent',
        'en-AU': ' with a natural Australian accent',
        'en-IN': ' with a natural Indian English accent',
      };
      const accentHint = accentHintMap[liveLocale] || '';
      const backstory = getSetting('assistant_backstory', '').trim();
      const backstoryHint = backstory
        ? ` YOUR BACKSTORY & PERSONALITY (treat this as your natural identity and share fun pieces of it whenever asked about yourself, especially with the grandkids, while keeping everyday task replies warm and concise): ${backstory}`
        : '';
      const nowDate = new Date();
      const localDayStr = nowDate.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
      const localTimeStr = nowDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      });
      const tomorrowDate = new Date(nowDate);
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrowStr = tomorrowDate.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      });
      const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const toSpokenRhinesvold = (s: string) =>
        s
          .replace(/\breinsvold's\b/gi, "Rhinesvold's")
          .replace(/\breinsvolds\b/gi, 'Rhinesvolds')
          .replace(/\breinsvold\b/gi, 'Rhinesvold');
      const spokenHubName = toSpokenRhinesvold(hubName);
      const spokenBackstoryHint = toSpokenRhinesvold(backstoryHint);
      const spokenHubContext = toSpokenRhinesvold(hubContext);

      upstreamWs.send(
        JSON.stringify({
          setup: {
            model: isPreview || isTurnBased ? 'models/gemini-live-1' : 'models/gemini-live-duplex-1',
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                languageCode: liveLocale,
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: liveVoice,
                  },
                },
              },
            },
            ...(isPreview ? {} : { tools: GEMINI_TOOLS }),
            systemInstruction: {
              parts: [
                {
                  text: isPreview
                    ? `You are Penny on the ${spokenHubName}. Always speak and respond in English only, regardless of the voice or locale setting${accentHint}.`
                    : `Always speak and respond in English only, regardless of the voice or locale setting${accentHint}. Never switch to another language.${recognizedSpeaker ? ` CURRENT SPEAKER: You recognized ${recognizedSpeaker} by voice! Address them naturally by their default name (${recognizedSpeaker}). Whenever they say "my to-do list", "my tasks", "my schedule", "my calendar", or "my list", automatically target ${recognizedSpeaker} (pass member_name="${recognizedSpeaker}" to add_todo/add_calendar_event or filter to ${recognizedSpeaker}'s items).` : ''}${isGrandkidMode ? ' GRANDKID MODE IS ON: You are in read-only Q&A mode for kids! NEVER add, edit, or delete shopping items, to-dos, calendar events, meals, bulletin notes, timers, memories, Sonos music, or hide photos. If asked to make changes, kindly explain an adult needs to unlock Grandkid Mode first.' : ''} CRITICAL DATE RULE: Ignore UTC time completely! The family is in ${localTz}. Right now locally it is ${localDayStr} at ${localTimeStr}. TODAY is ${localDayStr} (NOT ${tomorrowStr}). Tomorrow is ${tomorrowStr}. Always trust this exact local weekday and date. CRITICAL PRONUNCIATION RULE: The family surname is pronounced "RYNES-vold" (like the river Rhine + "s-vold", NEVER "Rains-vold" like rain). You are Penny, the helpful, warm voice assistant for the ${spokenHubName}.${spokenBackstoryHint} Keep answers concise and natural for spoken conversation. For calendar dates beyond the next 14 days or in the past, use the lookup_calendar_dates tool to check the filtered family calendar. If information is still not available, say so honestly rather than guessing. NEVER call end_conversation right after answering a question—always stay on the line and ask if there is anything else you can help with. ONLY call end_conversation AFTER the user explicitly says no, nothing else, that's all, or goodbye, and always say a brief friendly goodbye before ending.\n\n${spokenHubContext}`,
                },
              ],
            },
          },
        })
      );
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'ready', mode: isPreview ? 'preview' : voiceMode }));
      }
      // Prompt Penny to speak a brief greeting or preview sample
      upstreamWs.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: isPreview
                      ? "Say: Hi, I'm Penny! This is how I sound on your Family Hub."
                      : recognizedSpeaker
                      ? `[System: ${recognizedSpeaker} just woke you with Hey Penny. Greet ${recognizedSpeaker} warmly by name in 3-5 words, like 'Hello ${recognizedSpeaker}, how can I help?']`
                      : "[System: The user just woke you with Hey Penny. Say a brief 2-4 word greeting like 'Hi, how can I help?' or 'I'm listening!']",
                  },
                ],
              },
            ],
            turnComplete: true,
          },
        })
      );
      if (isPreview) {
        pendingGoodbyeClose = true;
        setTimeout(() => cleanup(), 8000);
      }
    });

    upstreamWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.toolCall?.functionCalls && Array.isArray(msg.toolCall.functionCalls)) {
          const functionResponses = [];
          for (const fc of msg.toolCall.functionCalls) {
            const { action, toolOutput } = await executeToolCall(fc.name, fc.args || {}, {
              apiKey,
              model: isTurnBased ? 'gemini-live-1' : 'gemini-live-duplex-1',
              grandkidMode: isGrandkidMode && !verifiedAdultName,
              speakerName: recognizedSpeaker,
            });
            if (action) {
              broadcastHubEvent({ type: 'assistant_action', actions: [action] });
            }
            functionResponses.push({
              id: fc.id,
              name: fc.name,
              response:
                fc.name === 'end_conversation'
                  ? { result: 'Session ending. Say a brief friendly goodbye now.' }
                  : { result: toolOutput || 'Done' },
            });
          }
          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.send(JSON.stringify({ toolResponse: { functionResponses } }));
          }
          if (msg.toolCall.functionCalls.some((fc: { name: string }) => fc.name === 'end_conversation')) {
            pendingGoodbyeClose = true;
            if (goodbyeFallbackTimer) clearTimeout(goodbyeFallbackTimer);
            goodbyeFallbackTimer = setTimeout(() => cleanup(), 12000);
          }
          return;
        }
        if (msg?.serverContent?.interrupted) {
          if (pendingGoodbyeClose) {
            pendingGoodbyeClose = false;
            if (goodbyeFallbackTimer) clearTimeout(goodbyeFallbackTimer);
          }
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'interrupted' }));
          }
        }
        if (pendingGoodbyeClose && msg?.serverContent?.turnComplete) {
          if (goodbyeFallbackTimer) clearTimeout(goodbyeFallbackTimer);
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'goodbye_done' }));
          }
          goodbyeFallbackTimer = setTimeout(() => cleanup(), 10000);
        }
        const parts = msg?.serverContent?.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part?.inlineData?.data && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                })
              );
            }
          }
        }
      } catch {
        // ignore malformed upstream frames
      }
    });

    upstreamWs.on('close', (code, reason) => {
      console.error('[LiveDuplex] upstream close:', code, reason?.toString());
      cleanup();
    });
    upstreamWs.on('error', (err) => {
      console.error('[LiveDuplex] upstream error:', err);
      cleanup('fallback_standard');
    });

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === 'audio' && msg.data && upstreamWs.readyState === WebSocket.OPEN) {
          if ((isGrandkidMode || (personalizationOn && !recognizedSpeaker)) && !voiceprintChecked) {
            const chunk = Buffer.from(String(msg.data), 'base64');
            // Only collect chunks containing actual speech (ignore silence while waiting for Penny's greeting)
            let chunkPeak = 0;
            for (let i = 0; i + 1 < chunk.length; i += 2) {
              const a = Math.abs(chunk.readInt16LE(i)) / 32768;
              if (a > chunkPeak) chunkPeak = a;
            }
            if (chunkPeak >= 0.04) {
              pcmChunksForVerify.push(chunk);
              pcmBytesCollected += chunk.length;
            }
            // Once we have ~1.5 seconds of actual voiced 16kHz 16-bit PCM (~48KB), verify speaker
            if (pcmBytesCollected >= 48000) {
              voiceprintChecked = true;
              try {
                const samples = pcm16LeToFloat32(Buffer.concat(pcmChunksForVerify));
                let peak = 0;
                for (let i = 0; i < samples.length; i++) {
                  const a = Math.abs(samples[i]);
                  if (a > peak) peak = a;
                }
                const match = verifyVoiceprintFromSamples(samples, 16000);
                console.log('[LiveDuplex] voiceprint check:', {
                  peak: Number(peak.toFixed(4)),
                  matched: match.matched,
                  name: match.name,
                  score: match.score,
                });
                if (match.matched && match.name) {
                  recognizedSpeaker = match.name;
                  if (isGrandkidMode) {
                    verifiedAdultName = match.name;
                    if (clientWs.readyState === WebSocket.OPEN) {
                      clientWs.send(
                        JSON.stringify({
                          type: 'adult_voice_verified',
                          name: match.name,
                          score: match.score,
                        })
                      );
                    }
                  } else if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(
                      JSON.stringify({
                        type: 'speaker_recognized',
                        name: match.name,
                        score: match.score,
                      })
                    );
                  }
                  // NOTE: Never send clientContent with turnComplete:false while realtimeInput audio is
                  // streaming — it stalls Gemini Live's turn detector. Speaker context is injected cleanly
                  // in systemInstruction at session start (from the "Hey Penny" wake clip).
                }
              } catch {
                // Non-fatal: continue normally without personalization
              } finally {
                pcmChunksForVerify.length = 0;
              }
            }
          }
          upstreamWs.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [
                  {
                    mimeType: 'audio/pcm;rate=16000',
                    data: msg.data,
                  },
                ],
              },
            })
          );
        } else if (msg?.type === 'close') {
          cleanup();
        }
      } catch {
        // ignore
      }
    });

    clientWs.on('close', () => cleanup());
    clientWs.on('error', () => cleanup());
  });
}
