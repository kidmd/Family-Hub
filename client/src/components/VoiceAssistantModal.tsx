import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { api } from '../api';
import { cancelHubSpeech, speakWithHubVoice } from '../utils/speechVoice';

interface ActionItem {
  type: string;
  summary: string;
}

interface ChatEntry {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  actions?: ActionItem[];
  usedGemini?: boolean;
}

interface Props {
  open: boolean;
  handsFree?: boolean;
  grandkidMode?: boolean;
  initialSpeakerName?: string | null;
  onClose: () => void;
  onActionCompleted: () => void;
  onListeningChange?: (listening: boolean) => void;
  geminiConfigured: boolean;
  assistantName?: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

const EXAMPLE_PROMPTS = [
  'Add milk and strawberries to Hy-Vee',
  'Add paper towels to Target',
  'What is for dinner tonight?',
  'Remind me to pack running shoes',
];

const GRANDKID_EXAMPLE_PROMPTS = [
  'What is the weather tomorrow?',
  'Tell me a fun animal fact!',
  'What is for dinner tonight?',
  'Tell me a silly joke!',
];

export const VoiceAssistantModal: React.FC<Props> = ({
  open,
  handsFree = false,
  grandkidMode = false,
  initialSpeakerName = null,
  onClose,
  onActionCompleted,
  onListeningChange,
  geminiConfigured,
  assistantName = '',
}) => {
  const displayName = assistantName.trim();
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [speakAloud, setSpeakAloud] = useState(() => localStorage.getItem('hub_speak_aloud') !== 'false');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 1,
      role: 'assistant',
      text: displayName
        ? `Hello! I’m ${displayName}. Tap the mic or type in plain English — I can add items to Hy-Vee, Target, Menards, or Costco, schedule events, remember family facts, or answer questions!`
        : 'Hi! Tap the mic or type in plain English — I can add items to Hy-Vee, Target, Menards, or Costco, schedule calendar events, remember family facts, or answer questions!',
    },
  ]);

  const [liveTranscript, setLiveTranscript] = useState('');
  const [micError, setMicError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef('');
  const listeningRef = useRef(false);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setSpeechSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    if ('speechSynthesis' in window) {
      const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  useEffect(() => {
    onListeningChange?.(listening);
  }, [listening, onListeningChange]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const [liveDuplexActive, setLiveDuplexActive] = useState(false);
  const [verifiedAdultName, setVerifiedAdultName] = useState<string | null>(null);
  const [recognizedSpeaker, setRecognizedSpeaker] = useState<string | null>(initialSpeakerName);

  useEffect(() => {
    if (open) {
      setRecognizedSpeaker(initialSpeakerName);
    }
  }, [open, initialSpeakerName]);

  useEffect(() => {
    if (!open) {
      setLiveDuplexActive(false);
      setVerifiedAdultName(null);
      setRecognizedSpeaker(null);
      return;
    }
    let cancelled = false;
    let ws: WebSocket | null = null;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let playCtx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let nextPlayTime = 0;
    const activeSources: AudioBufferSourceNode[] = [];

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams();
    if (grandkidMode) params.set('grandkid', '1');
    if (initialSpeakerName) params.set('speaker', initialSpeakerName);
    const wsQuery = params.toString() ? `?${params.toString()}` : '';
    ws = new WebSocket(`${proto}//${window.location.host}/api/live-duplex${wsQuery}`);

    ws.onmessage = async (evt) => {
      if (cancelled) return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'adult_voice_verified' && msg.name) {
          setVerifiedAdultName(String(msg.name));
          setRecognizedSpeaker(String(msg.name));
          return;
        }
        if (msg.type === 'speaker_recognized' && msg.name) {
          setRecognizedSpeaker(String(msg.name));
          return;
        }
        if (msg.type === 'fallback_standard' || msg.type === 'handoff_standard') {
          setLiveDuplexActive(false);
          ws?.close();
          return;
        }
        if (msg.type === 'ready') {
          setLiveDuplexActive(true);
          cancelHubSpeech();
          onListeningChange?.(true);
          let preferredMicId = '';
          try {
            preferredMicId = localStorage.getItem('hub_mic_device_id') || '';
            if (!preferredMicId && navigator.mediaDevices?.enumerateDevices) {
              const devs = await navigator.mediaDevices.enumerateDevices();
              const anker = devs.find(
                (d) => d.kind === 'audioinput' && /anker|powerconf/i.test(d.label || '')
              );
              if (anker?.deviceId) preferredMicId = anker.deviceId;
            }
          } catch {
            // fallback to default mic
          }
          stream = await navigator.mediaDevices.getUserMedia({
            audio: preferredMicId
              ? {
                  deviceId: { ideal: preferredMicId },
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                }
              : {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                },
          });
          audioCtx = new AudioContext({ sampleRate: 16000 });
          if (audioCtx.state === 'suspended') await audioCtx.resume();
          playCtx = new AudioContext();
          if (playCtx.state === 'suspended') await playCtx.resume();
          const src = audioCtx.createMediaStreamSource(stream);
          processor = audioCtx.createScriptProcessor(2048, 1, 1);
          const silentGain = audioCtx.createGain();
          silentGain.gain.value = 0;
          processor.onaudioprocess = (e) => {
            if (!ws || ws.readyState !== WebSocket.OPEN) return;
            const input = e.inputBuffer.getChannelData(0);
            const pcm16 = new Int16Array(input.length);
            for (let i = 0; i < input.length; i++) {
              const s = Math.max(-1, Math.min(1, input[i]));
              pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
            }
            const bytes = new Uint8Array(pcm16.buffer);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            ws.send(JSON.stringify({ type: 'audio', data: btoa(bin) }));
          };
          src.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(audioCtx.destination);
        } else if (msg.type === 'interrupted') {
          while (activeSources.length > 0) {
            const s = activeSources.pop();
            try {
              s?.stop();
            } catch {
              // ignore
            }
          }
          nextPlayTime = 0;
        } else if (msg.type === 'goodbye_done') {
          const remainingMs = playCtx
            ? Math.max(0, (nextPlayTime - playCtx.currentTime) * 1000) + 350
            : 350;
          setTimeout(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'close' }));
              ws.close();
            }
          }, remainingMs);
        } else if (msg.type === 'audio' && msg.data && playCtx) {
          const bin = atob(msg.data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const pcm16 = new Int16Array(bytes.buffer);
          const float32 = new Float32Array(pcm16.length);
          for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768;
          const buf = playCtx.createBuffer(1, float32.length, 24000);
          buf.getChannelData(0).set(float32);
          const source = playCtx.createBufferSource();
          source.buffer = buf;
          source.connect(playCtx.destination);
          const startAt = Math.max(playCtx.currentTime + 0.01, nextPlayTime);
          source.start(startAt);
          activeSources.push(source);
          source.onended = () => {
            const idx = activeSources.indexOf(source);
            if (idx >= 0) activeSources.splice(idx, 1);
          };
          nextPlayTime = startAt + buf.duration;
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      while (activeSources.length > 0) {
        try {
          activeSources.pop()?.stop();
        } catch {
          // ignore
        }
      }
      if (cancelled) return;
      setLiveDuplexActive(false);
      onListeningChange?.(false);
      if (handsFree) onClose();
    };

    return () => {
      cancelled = true;
      onListeningChange?.(false);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'close' }));
        ws.close();
      }
      processor?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      audioCtx?.close().catch(() => {});
      playCtx?.close().catch(() => {});
    };
  }, [open, onListeningChange]);

  if (!open) return null;

  if (handsFree) {
    return (
      <div
        style={{
          position: 'fixed',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 260,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 20px',
          borderRadius: 999,
          background: 'linear-gradient(135deg, rgba(25, 55, 109, 0.95), rgba(37, 99, 235, 0.92))',
          border: '1.5px solid rgba(147, 197, 253, 0.7)',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.45)',
          color: '#ffffff',
          fontSize: 15,
          fontWeight: 600,
        }}
      >
        <Mic size={18} />
        <span>
          {liveDuplexActive
            ? `${assistantName || 'Penny'} is listening…`
            : `Connecting to ${assistantName || 'Penny'}…`}
        </span>
        <button
          type="button"
          onClick={onClose}
          title="End conversation"
          style={{
            background: 'rgba(255,255,255,0.18)',
            border: 'none',
            borderRadius: 999,
            color: '#fff',
            width: 26,
            height: 26,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  const speakText = (text: string) => {
    if (!speakAloud) return;
    void speakWithHubVoice(text);
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || loading) return;

    setMessages((prev) => [...prev, { id: Date.now(), role: 'user', text: clean }]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.post<{ reply: string; actions: ActionItem[]; usedGemini: boolean }>(
        '/api/assistant/ask',
        { message: clean, grandkidMode }
      );
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: 'assistant',
          text: res.reply,
          actions: res.actions,
          usedGemini: res.usedGemini,
        },
      ]);
      speakText(res.reply);
      if (res.actions && res.actions.length > 0) {
        onActionCompleted();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong';
      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, role: 'assistant', text: `Oops! ${msg}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const stopAndSubmitVoice = () => {
    listeningRef.current = false;
    setListening(false);
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    const finalText = transcriptRef.current.trim();
    transcriptRef.current = '';
    setLiveTranscript('');
    if (finalText) {
      sendMessage(finalText);
    }
  };

  const resetSilenceTimer = () => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    // Allow 3.5 seconds of pause between items before auto-submitting
    silenceTimerRef.current = setTimeout(() => {
      if (listeningRef.current) {
        stopAndSubmitVoice();
      }
    }, 3500);
  };

  const toggleMic = () => {
    if (liveDuplexActive) return;
    if (listeningRef.current) {
      stopAndSubmitVoice();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicError('Voice recognition is not supported in this browser. Type your question below.');
      return;
    }

    setMicError('');
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    transcriptRef.current = '';
    setLiveTranscript('');

    let finalizedSoFar = '';

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const chunk = e.results[i][0]?.transcript || '';
        if (e.results[i].isFinal) {
          finalizedSoFar += (finalizedSoFar ? ', ' : '') + chunk.trim();
        } else {
          interim += chunk;
        }
      }
      const combined = `${finalizedSoFar}${finalizedSoFar && interim ? ' ' : ''}${interim}`.trim();
      transcriptRef.current = combined;
      setLiveTranscript(combined);
      resetSilenceTimer();
    };

    rec.onerror = (e) => {
      if (e.error === 'no-speech' && listeningRef.current) {
        return;
      }
      listeningRef.current = false;
      setListening(false);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        const isInsecure = typeof window !== 'undefined' && !window.isSecureContext;
        setMicError(
          isInsecure
            ? 'Microphone is blocked by browser security on non-localhost http:// pages. Use https:// (or localhost), or type your question below.'
            : 'Microphone permission was denied. Allow mic access in your browser address bar, or type below.'
        );
      } else if (e.error === 'audio-capture') {
        setMicError('No microphone detected on this device.');
      } else {
        setMicError(`Voice error (${e.error}). Try typing your question below.`);
      }
    };

    rec.onend = () => {
      // Keep listening across short breaths until the 3.5s silence timer fires or user taps stop
      if (listeningRef.current) {
        try {
          rec.start();
        } catch {
          stopAndSubmitVoice();
        }
      }
    };

    recognitionRef.current = rec;
    listeningRef.current = true;
    setListening(true);
    try {
      rec.start();
    } catch {
      listeningRef.current = false;
      setListening(false);
      setMicError('Unable to start microphone. Type your question below.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal stack"
        style={{ maxWidth: 640, padding: 22 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row">
            <Sparkles size={22} className="gold-sparkle" />
            <div>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 22 }}>
                {displayName ? `Ask ${displayName}` : 'Family Voice & Gemini Assistant'}
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {grandkidMode
                  ? verifiedAdultName
                    ? `✅ Adult voice recognized: ${verifiedAdultName} (full commands unlocked)`
                    : '🔒 Kids Q&A Mode — questions only (or speak with an enrolled adult voice)'
                  : recognizedSpeaker
                  ? `👋 Talking with ${recognizedSpeaker} • Powered by Google Gemini`
                  : geminiConfigured
                  ? '✨ Powered by Google Gemini'
                  : '⚡ Quick Local Mode (add Gemini API key in Settings for full AI)'}
              </div>
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              className={`btn btn-sm ${speakAloud ? 'btn-gold' : ''}`}
              onClick={() => {
                const next = !speakAloud;
                setSpeakAloud(next);
                localStorage.setItem('hub_speak_aloud', String(next));
                if (!next) cancelHubSpeech();
              }}
              title={speakAloud ? 'Voice replies ON (click to mute)' : 'Voice replies muted (click to unmute)'}
            >
              {speakAloud ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Big Tap-to-Speak Mic Button */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '6px 0' }}>
          <button
            type="button"
            onClick={toggleMic}
            disabled={!speechSupported}
            style={{
              width: 82,
              height: 82,
              borderRadius: '50%',
              border: '3px solid var(--gold)',
              background: listening
                ? 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)'
                : 'linear-gradient(135deg, #273063 0%, #484f91 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: speechSupported ? 'pointer' : 'not-allowed',
              boxShadow: listening
                ? '0 0 0 12px rgba(225, 29, 72, 0.22)'
                : '0 10px 24px rgba(39, 48, 99, 0.28)',
              transition: 'all 0.2s ease',
            }}
            title={speechSupported ? 'Tap to speak' : 'Voice recognition requires Chrome/Edge'}
          >
            {listening ? <MicOff size={32} /> : <Mic size={32} />}
          </button>
          <div style={{ fontSize: 13, fontWeight: 700, marginTop: 8, color: listening ? 'var(--danger)' : 'var(--text-muted)' }}>
            {listening
              ? 'Listening... take your time! Tap the red mic when done (or pause 3.5s).'
              : speechSupported
              ? 'Tap the mic to talk'
              : 'Type your request below (mic needs Chrome/Edge)'}
          </div>
          {listening && liveTranscript && (
            <div
              style={{
                marginTop: 8,
                padding: '8px 14px',
                borderRadius: 14,
                background: 'var(--gold-soft)',
                border: '1.5px solid var(--gold)',
                fontSize: 14,
                fontWeight: 600,
                maxWidth: '100%',
                textAlign: 'center',
              }}
            >
              🎙️ “{liveTranscript}”
            </div>
          )}
        </div>

        {/* Chat History */}
        <div
          ref={scrollRef}
          className="stack"
          style={{
            maxHeight: 260,
            overflowY: 'auto',
            padding: 12,
            borderRadius: 18,
            background: 'var(--bg)',
            border: '1.5px solid var(--border)',
            gap: 10,
          }}
        >
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '88%',
                padding: '10px 14px',
                borderRadius: 18,
                background: m.role === 'user' ? 'var(--navy)' : 'var(--surface)',
                color: m.role === 'user' ? '#fff9e6' : 'var(--text)',
                border: m.role === 'user' ? 'none' : '1.5px solid var(--border)',
                fontSize: 14,
                lineHeight: 1.45,
              }}
            >
              <div>{m.text}</div>
              {m.actions && m.actions.length > 0 && (
                <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                  {m.actions.map((a, idx) => (
                    <div
                      key={idx}
                      className="row"
                      style={{
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        color: 'var(--success)',
                        background: 'rgba(22, 163, 74, 0.1)',
                        padding: '4px 10px',
                        borderRadius: 999,
                      }}
                    >
                      <CheckCircle2 size={14} /> {a.summary}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic' }}>
              ✨ Thinking...
            </div>
          )}
        </div>

        {micError && (
          <div
            style={{
              fontSize: 12.5,
              color: '#b91c1c',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 12,
              padding: '8px 12px',
              fontWeight: 600,
            }}
          >
            {micError}
          </div>
        )}

        {/* Quick Example Chips */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(grandkidMode ? GRANDKID_EXAMPLE_PROMPTS : EXAMPLE_PROMPTS).map((ex) => (
            <button
              key={ex}
              type="button"
              className="pill"
              style={{ fontSize: 12 }}
              onClick={() => sendMessage(ex)}
            >
              “{ex}”
            </button>
          ))}
        </div>

        {/* Plain-English Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="row"
        >
          <input
            className="input"
            placeholder="Type or ask anything in plain English..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="btn btn-gold" disabled={loading}>
            <Send size={16} /> Send
          </button>
        </form>
      </div>
    </div>
  );
};
