# Gemini Live Duplex (`gemini-live-duplex-1`) — Planning & Architecture Notes

Summary of design discussion for upgrading Penny's voice experience on the **N100 (Windows)** Family Hub while keeping costs predictable.

---

## 1. What Gemini Live Duplex Is
- **Model / API:** `gemini-live-duplex-1` via the **Gemini Live API** (Live Interactions API).
- **Full-duplex speech-to-speech:** Listens, sees, thinks, and speaks on the same timeline—no walkie-talkie turn boundaries. Supports natural mid-sentence interruptions (barge-in), conversational backchannels, and native audio expression without a separate STT → LLM → TTS pipeline.
- **Turn-based sibling:** `gemini-live-1` is also available for more structured, turn-based Live API workflows.

---

## 2. Current Penny Architecture in This Repo
- **Wake-word satellite (`pi-wakeword/wakeword_service.py`):** Runs `openWakeWord` locally, records until `SILENCE_SECONDS = 2.0`, sends audio/text to `/api/assistant/ask-audio` or `/api/assistant/ask`, and plays replies via `/api/assistant/tts` (Google Cloud TTS) + `sounddevice`.
- **Browser UI (`client/src/components/VoiceAssistantModal.tsx`, `client/src/utils/speechVoice.ts`):** Uses Web Speech API (`SpeechRecognition`) → `/api/assistant/ask` → Google Cloud TTS / browser `speechSynthesis`.
- **Assistant brain (`server/src/services/geminiAssistant.ts`):** Uses `gemini-flash-lite-latest`, `buildPersonaHeader()`, `buildHubContext()`, a rolling `recentTurns` buffer, and local tool handlers (`add_shopping_items`, `add_calendar_event`, `add_todo`, `set_meal`, `web_search`, Sonos controls, `remember_fact`, `end_conversation`, etc.).
- **Usage & events (`server/src/services/usageTracker.ts`, `server/src/services/hubEvents.ts`):** Tracks Gemini/TTS/STT usage and broadcasts real-time SSE events (`voice_state`, `assistant_action`) to connected clients.

---

## 3. Target N100 (Windows) Hardware & Audio Architecture
- **Mic & Speaker:** **Anker PowerConf** USB conference speakerphone (provides built-in hardware DSP Acoustic Echo Cancellation and noise reduction).
- **Python Wake-Word Only (`pi-wakeword/wakeword_service.py`):**
  - Keep Python strictly for local `openWakeWord` detection (zero API cost while idle, and no AEC needed because it isn't playing audio while waiting for the wake word).
  - Avoid handling full-duplex audio I/O in Python `sounddevice` (PortAudio has no built-in AEC on Windows).
  - When the wake word triggers, Python notifies the Node server, which broadcasts an SSE event via `hubEvents.ts` so the **browser on the N100** opens the Gemini Live session using Chrome/Edge's built-in WebRTC AEC (`echoCancellation: true`) + the Anker PowerConf hardware AEC.

---

## 4. Tool Calling & Context Reuse
- Existing tool declarations and execution logic in `server/src/services/geminiAssistant.ts` (`add_shopping_items`, `add_calendar_event`, `web_search`, Sonos, `remember_fact`, `end_conversation`, etc.) and `buildHubContext()` can be **reused directly**.
- **New plumbing needed:**
  1. A WebSocket (or WebRTC + ephemeral token) bridge between the browser/server and the Gemini Live API (`BidiGenerateContent`).
  2. Initial session `setup` payload sending `buildPersonaHeader()`, `await buildHubContext()`, and existing tool schemas.
  3. Mid-stream `toolCall` listener on the server that runs the existing tool dispatcher and sends back `toolResponse`.
  4. Tight idle-silence timeout (e.g., 6–8s after Penny finishes speaking) + `end_conversation` close hook so the per-minute meter stops promptly.

---

## 5. Pricing, Free Tier & Cost Controls

### Paid Tier (`gemini-live-duplex-1`)
- **Audio-only:** **$0.09 / minute** (billed per second while the session is open, *including silence*).
- **Audio + Video (1 FPS):** **$0.105 / minute**.
- **Background thinking & tool calls:** Billed separately at standard text token rates.
- **Estimated household spend:**
  - Quick commands (~15–20s each) ≈ `$0.02–$0.03` per command.
  - ~4–5 min/day ≈ `$11–$13.50/month`; ~10 min/day ≈ `$27/month`.

### Free Tier (Google AI Studio)
- Available on an **unbilled** AI Studio project at **$0** for session time and thinking tokens (capped at **3 concurrent sessions** and **1,000,000 TPM** per project).
- **Caveats:**
  1. If the API key's Google Cloud project has billing linked, it automatically uses the **Paid Tier**.
  2. Free Tier interactions (including audio/context) may be reviewed by Google to improve products.
  3. Intended for prototyping/testing rather than guaranteed always-on production SLAs.

### Recommended Cost-Control Safeguards
1. **Per-conversation time cap (e.g., 60s max):**
   - At ~50s, inject a silent text cue telling Penny to wrap up politely (or announce switching modes).
   - At 60s, hard-close the Live WebSocket (caps any single session at `$0.09`).
2. **Seamless handoff to current STT + TTS:**
   - Sync Live API transcripts (`inputTranscription` / `outputTranscription`) into `recentTurns` in `geminiAssistant.ts`.
   - At the time cap, Penny announces she's switching to standard voice mode, closes the Live session, and hands off to `/api/assistant/ask` + Google Cloud TTS with full conversation context preserved.
3. **Daily / monthly minute budget:**
   - Track Live Duplex seconds in `usageTracker.ts` with a configurable daily limit (e.g., 3 min/day). Once reached, new wake-word triggers automatically use the current low-cost STT + TTS pipeline until the next day.
4. **3-way voice mode toggle & dual API keys in Settings:**
   - **Primary Gemini API Key:** Existing key (used for Standard mode and Paid Live Duplex).
   - **Free-Tier Live Duplex API Key (optional):** Key from a separate, *unbilled* Google AI Studio project.
   - **3-way selector** (in Settings and/or quick switcher in the voice modal):
     - **Standard (STT + TTS):** Current ~$0/month pipeline.
     - **Live Duplex (Free):** `gemini-live-duplex-1` using the unbilled Free-Tier key.
     - **Live Duplex (Paid):** `gemini-live-duplex-1` using the billed key (with 60s cap / daily minute budget / auto-fallback to Standard).
