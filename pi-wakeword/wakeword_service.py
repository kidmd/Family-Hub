#!/usr/bin/env python3
"""
Hands-Free Wake Word & Voice Satellite for Family Hub (Raspberry Pi 5 / Windows)

Listens 100% locally for a wake word via openWakeWord. When triggered:
1. Plays a pleasant two-tone chime through the monitor's speakers.
2. Records your spoken request until you pause (configurable SILENCE_SECONDS).
3. Sends the WAV audio to Family Hub's POST /api/assistant/ask-audio (powered by Gemini).
4. Speaks the concise reply aloud via Piper TTS (if installed) or espeak-ng.
"""

import base64
import io
import os
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

import numpy as np
import requests
import sounddevice as sd
from openwakeword.model import Model
import openwakeword

try:
    from faster_whisper import WhisperModel
except ImportError:
    WhisperModel = None

SAMPLE_RATE = 16000
CHUNK_SAMPLES = 1280  # 80ms frame expected by openWakeWord

HUB_URL = os.getenv("HUB_URL", "http://localhost:3000").rstrip("/")
WAKE_WORD = os.getenv("WAKE_WORD", "hey_jarvis")  # Built-in name OR path to custom .onnx file
WAKE_THRESHOLD = float(os.getenv("WAKE_THRESHOLD", "0.55"))
SILENCE_SECONDS = float(os.getenv("SILENCE_SECONDS", "2.0"))
FOLLOWUP_WAIT_SECONDS = float(os.getenv("FOLLOWUP_WAIT_SECONDS", "10.0"))
MAX_RECORD_SECONDS = float(os.getenv("MAX_RECORD_SECONDS", "18.0"))
RMS_SILENCE_THRESHOLD = float(os.getenv("RMS_SILENCE_THRESHOLD", "420"))
PIPER_MODEL = os.getenv("PIPER_MODEL", "")  # Optional path to a Piper .onnx voice model
MIC_DEVICE = os.getenv("MIC_DEVICE", "")


def play_chime(rising: bool = True):
    """Play a gentle two-tone chime using sounddevice (no external audio files needed)."""
    try:
        freqs = (587.33, 880.0) if rising else (659.25, 440.0)
        t = np.linspace(0, 0.11, int(SAMPLE_RATE * 0.11), endpoint=False)
        fade = np.linspace(1.0, 0.0, len(t))
        tone1 = 0.22 * np.sin(2 * np.pi * freqs[0] * t) * fade
        tone2 = 0.22 * np.sin(2 * np.pi * freqs[1] * t) * fade
        audio = np.concatenate([tone1, tone2]).astype(np.float32)
        sd.play(audio, SAMPLE_RATE, blocking=True)
    except Exception as exc:
        print(f"[chime] skipped: {exc}")


def _play_wav_bytes(wav_bytes: bytes):
    """Play 16-bit WAV bytes with a short trailing silence pad so USB speakers don't clip the end."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        sr = wf.getframerate()
        channels = wf.getnchannels()
        pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16)
        if channels > 1:
            pcm = pcm.reshape(-1, channels)
        samples = pcm.astype(np.float32) / 32768.0
    pad_shape = (int(sr * 0.25),) if samples.ndim == 1 else (int(sr * 0.25), samples.shape[1])
    padded = np.concatenate([samples, np.zeros(pad_shape, dtype=np.float32)], axis=0)
    sd.play(padded, sr, blocking=True)
    sd.wait()
    time.sleep(0.15)
    return sr, padded


def speak_reply(text: str):
    """Speak reply using Family Hub Google Cloud TTS (Penny's voice) first, else Piper/espeak/Windows SAPI."""
    if not text:
        return

    # 1. Prefer Family Hub's configured Google Cloud TTS voice (LINEAR16 WAV played directly in memory)
    try:
        res = requests.post(
            f"{HUB_URL}/api/assistant/tts",
            json={"text": text, "audioEncoding": "LINEAR16"},
            timeout=10,
        )
        if res.ok:
            audio_b64 = res.json().get("audioContent")
            if audio_b64:
                _play_wav_bytes(base64.b64decode(audio_b64))
                return
    except Exception as exc:
        print(f"[cloud-tts] fallback triggered: {exc}")

    # 2. Local Piper / espeak / Windows fallback
    if PIPER_MODEL and shutil.which("piper") and Path(PIPER_MODEL).exists():
        try:
            proc = subprocess.Popen(
                ["piper", "--model", PIPER_MODEL, "--output_raw"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            raw_audio, _ = proc.communicate(input=text.encode("utf-8"), timeout=15)
            if raw_audio:
                samples = np.frombuffer(raw_audio, dtype=np.int16).astype(np.float32) / 32768.0
                sd.play(samples, 22050, blocking=True)
                return
        except Exception as exc:
            print(f"[piper] fallback triggered: {exc}")

    if shutil.which("espeak-ng"):
        subprocess.run(["espeak-ng", "-s", "155", text], check=False)
    elif shutil.which("espeak"):
        subprocess.run(["espeak", "-s", "155", text], check=False)
    elif sys.platform == "win32":
        spoken = (
            text.replace("Reinsvold's", "Rhinesvold's")
            .replace("reinsvold's", "Rhinesvold's")
            .replace("Reinsvolds", "Rhinesvolds")
            .replace("reinsvolds", "Rhinesvolds")
            .replace("Reinsvold", "Rhinesvold")
            .replace("reinsvold", "Rhinesvold")
        )
        safe = spoken.replace("'", "''")
        ps_cmd = (
            "Add-Type -AssemblyName System.Speech; "
            "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            f"$s.Speak('{safe}')"
        )
        subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], check=False)


_cached_goodbye_samples = None
_cached_goodbye_sr = 24000


def speak_goodbye():
    """Speak 'Goodbye' cleanly using Penny's cached Cloud TTS audio (never robotic SAPI)."""
    global _cached_goodbye_samples, _cached_goodbye_sr
    if _cached_goodbye_samples is not None:
        sd.play(_cached_goodbye_samples, _cached_goodbye_sr, blocking=True)
        sd.wait()
        time.sleep(0.15)
        return
    try:
        res = requests.post(
            f"{HUB_URL}/api/assistant/tts",
            json={"text": "Goodbye!", "audioEncoding": "LINEAR16"},
            timeout=10,
        )
        if res.ok and res.json().get("audioContent"):
            sr, padded = _play_wav_bytes(base64.b64decode(res.json()["audioContent"]))
            _cached_goodbye_samples = padded
            _cached_goodbye_sr = sr
            return
    except Exception as exc:
        print(f"[goodbye-tts] skipped: {exc}")
    play_chime(rising=False)


def record_until_silence(device_index, wait_for_speech_seconds: float = 5.0):
    """Record 16kHz mono int16 audio until SILENCE_SECONDS of quiet after speech starts."""
    frames = []
    speech_started = False
    silence_start = None
    start_time = time.time()

    with sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="int16",
        blocksize=CHUNK_SAMPLES,
        device=device_index,
    ) as stream:
        while True:
            data, _ = stream.read(CHUNK_SAMPLES)
            pcm = data[:, 0].copy()
            frames.append(pcm)

            rms = float(np.sqrt(np.mean(pcm.astype(np.float32) ** 2)))
            now = time.time()

            if rms > RMS_SILENCE_THRESHOLD:
                speech_started = True
                silence_start = None
            elif speech_started:
                if silence_start is None:
                    silence_start = now
                elif now - silence_start >= SILENCE_SECONDS:
                    break
            elif now - start_time >= wait_for_speech_seconds:
                # No speech within wait window
                break

            if now - start_time >= MAX_RECORD_SECONDS:
                break

    if not speech_started:
        return None

    audio_int16 = np.concatenate(frames)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(audio_int16.tobytes())
    return buf.getvalue()


def set_voice_active(active: bool):
    """Notify Family Hub UI to show/hide the active voice border."""
    try:
        requests.post(
            f"{HUB_URL}/api/assistant/voice-state",
            json={"active": active},
            timeout=1.5,
        )
    except Exception:
        pass


WHISPER_MODEL_NAME = os.getenv("WHISPER_MODEL", "tiny.en")
_whisper_model = None


def load_whisper_model():
    global _whisper_model
    if WhisperModel is None:
        return None
    if _whisper_model is None:
        print(f"⚡ Loading local faster-whisper '{WHISPER_MODEL_NAME}' (int8)...")
        _whisper_model = WhisperModel(WHISPER_MODEL_NAME, device="cpu", compute_type="int8", cpu_threads=4)
    return _whisper_model


_cloud_stt_disabled = False


def send_audio_to_hub(wav_bytes: bytes):
    global _cloud_stt_disabled
    b64 = base64.b64encode(wav_bytes).decode("ascii")

    # 1. Try Google Cloud Speech-to-Text first (super fast & accurate)
    if not _cloud_stt_disabled:
        try:
            t0 = time.time()
            stt_res = requests.post(
                f"{HUB_URL}/api/assistant/stt",
                json={"audioBase64": b64, "sampleRateHertz": SAMPLE_RATE},
                timeout=10,
            )
            if stt_res.ok:
                transcript = (stt_res.json().get("transcript") or "").strip()
                if transcript:
                    print(f"🗣️ Cloud STT ({time.time() - t0:.2f}s): {transcript}")
                    res = requests.post(
                        f"{HUB_URL}/api/assistant/ask",
                        json={"message": transcript},
                        timeout=30,
                    )
                    res.raise_for_status()
                    return res.json()
            elif stt_res.status_code in (400, 403):
                err_msg = stt_res.text[:180]
                print(f"[cloud-stt] disabled or not enabled yet ({stt_res.status_code}): {err_msg}")
                _cloud_stt_disabled = True
        except Exception as exc:
            print(f"[cloud-stt] fallback to faster-whisper: {exc}")

    # 2. Fallback to local faster-whisper
    model = load_whisper_model()
    if model is not None:
        try:
            t0 = time.time()
            segments, _ = model.transcribe(
                io.BytesIO(wav_bytes),
                language="en",
                beam_size=1,
                vad_filter=True,
            )
            transcript = " ".join(seg.text.strip() for seg in segments).strip()
            if transcript:
                print(f"🗣️ Whisper ({time.time() - t0:.2f}s): {transcript}")
                res = requests.post(
                    f"{HUB_URL}/api/assistant/ask",
                    json={"message": transcript},
                    timeout=30,
                )
                res.raise_for_status()
                return res.json()
        except Exception as exc:
            print(f"[whisper] fallback to audio upload: {exc}")

    res = requests.post(
        f"{HUB_URL}/api/assistant/ask-audio",
        json={"audioBase64": b64, "mimeType": "audio/wav"},
        timeout=30,
    )
    res.raise_for_status()
    return res.json()


def load_wakeword_model():
    if Path(WAKE_WORD).exists():
        print(f"✨ Loading custom wake-word model: {WAKE_WORD}")
        return Model(wakeword_models=[WAKE_WORD], inference_framework="onnx")

    print(f"✨ Ensuring built-in openWakeWord model '{WAKE_WORD}' is downloaded...")
    openwakeword.utils.download_models([WAKE_WORD])
    return Model(wakeword_models=[WAKE_WORD], inference_framework="onnx")


def main():
    device_index = int(MIC_DEVICE) if MIC_DEVICE.isdigit() else (MIC_DEVICE or None)
    model = load_wakeword_model()
    load_whisper_model()
    print(f"🎙️ Listening locally for '{WAKE_WORD}' (threshold={WAKE_THRESHOLD}) -> {HUB_URL}")
    print("   Press Ctrl+C to stop.")

    cooldown_until = 0.0

    with sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,
        dtype="int16",
        blocksize=CHUNK_SAMPLES,
        device=device_index,
    ) as stream:
        while True:
            data, _ = stream.read(CHUNK_SAMPLES)
            pcm = data[:, 0]
            prediction = model.predict(pcm)

            now = time.time()
            if now < cooldown_until:
                continue

            triggered = any(score >= WAKE_THRESHOLD for score in prediction.values())
            if triggered:
                print("\n✨ Wake word detected! Listening for your request...")
                stream.stop()
                set_voice_active(True)
                try:
                    turn = 0
                    while True:
                        play_chime(rising=True)
                        wait_sec = 5.0 if turn == 0 else FOLLOWUP_WAIT_SECONDS
                        wav_bytes = record_until_silence(device_index, wait_for_speech_seconds=wait_sec)
                        if not wav_bytes:
                            if turn == 0:
                                print("   (No speech detected)")
                                play_chime(rising=False)
                            else:
                                print("   (Conversation ended)")
                                speak_goodbye()
                            break

                        play_chime(rising=False)
                        try:
                            result = send_audio_to_hub(wav_bytes)
                            reply = result.get("reply", "")
                            actions = result.get("actions", [])
                            print(f"💬 Reply: {reply}")
                            for a in actions:
                                print(f"   ✅ {a.get('summary')}")
                            speak_reply(reply)
                            if result.get("endConversation"):
                                print("   (User said goodbye — ending conversation)")
                                break
                        except Exception as exc:
                            print(f"❌ Hub request failed: {exc}")
                            break

                        turn += 1
                        print(f"👂 Listening for follow-up ({FOLLOWUP_WAIT_SECONDS:.0f}s)...")
                finally:
                    set_voice_active(False)

                model.reset()
                cooldown_until = time.time() + 1.5
                stream.start()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nStopped wake-word listener.")
        sys.exit(0)
