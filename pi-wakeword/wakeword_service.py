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

SAMPLE_RATE = 16000
CHUNK_SAMPLES = 1280  # 80ms frame expected by openWakeWord

HUB_URL = os.getenv("HUB_URL", "http://localhost:3000").rstrip("/")
WAKE_WORD = os.getenv("WAKE_WORD", "hey_jarvis")  # Built-in name OR path to custom .onnx file
WAKE_THRESHOLD = float(os.getenv("WAKE_THRESHOLD", "0.55"))
SILENCE_SECONDS = float(os.getenv("SILENCE_SECONDS", "2.6"))
MAX_RECORD_SECONDS = float(os.getenv("MAX_RECORD_SECONDS", "18.0"))
RMS_SILENCE_THRESHOLD = float(os.getenv("RMS_SILENCE_THRESHOLD", "380"))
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


def speak_reply(text: str):
    """Speak reply using Family Hub Google Cloud TTS (Penny's voice) first, else Piper/espeak/Windows SAPI."""
    if not text:
        return

    # 1. Prefer Family Hub's configured Google Cloud TTS voice
    try:
        res = requests.post(
            f"{HUB_URL}/api/assistant/tts",
            json={"text": text},
            timeout=10,
        )
        if res.ok:
            audio_b64 = res.json().get("audioContent")
            if audio_b64:
                audio_bytes = base64.b64decode(audio_b64)
                with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
                    tf.write(audio_bytes)
                    mp3_path = tf.name
                try:
                    if sys.platform == "win32":
                        escaped = mp3_path.replace("'", "''")
                        ps_play = (
                            "Add-Type -AssemblyName presentationCore; "
                            "$p = New-Object System.Windows.Media.MediaPlayer; "
                            f"$p.Open([uri]'{escaped}'); "
                            "$t = 0; while (-not $p.NaturalDuration.HasTimeSpan -and $t -lt 30) { Start-Sleep -Milliseconds 50; $t++ }; "
                            "$dur = if ($p.NaturalDuration.HasTimeSpan) { [math]::Ceiling($p.NaturalDuration.TimeSpan.TotalMilliseconds) } else { 4000 }; "
                            "$p.Play(); Start-Sleep -Milliseconds ($dur + 150); $p.Close()"
                        )
                        subprocess.run(["powershell", "-NoProfile", "-Command", ps_play], check=False)
                        return
                    elif shutil.which("mpg123"):
                        subprocess.run(["mpg123", "-q", mp3_path], check=False)
                        return
                    elif shutil.which("ffplay"):
                        subprocess.run(["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", mp3_path], check=False)
                        return
                finally:
                    try:
                        os.remove(mp3_path)
                    except OSError:
                        pass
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


def record_until_silence(device_index):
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
            elif now - start_time >= 5.0:
                # No speech within 5 seconds of wake word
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


def send_audio_to_hub(wav_bytes: bytes):
    b64 = base64.b64encode(wav_bytes).decode("ascii")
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
                play_chime(rising=True)
                wav_bytes = record_until_silence(device_index)
                play_chime(rising=False)

                if wav_bytes:
                    try:
                        result = send_audio_to_hub(wav_bytes)
                        reply = result.get("reply", "")
                        actions = result.get("actions", [])
                        print(f"💬 Reply: {reply}")
                        for a in actions:
                            print(f"   ✅ {a.get('summary')}")
                        speak_reply(reply)
                    except Exception as exc:
                        print(f"❌ Hub request failed: {exc}")
                else:
                    print("   (No speech detected)")

                model.reset()
                cooldown_until = time.time() + 1.5
                stream.start()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nStopped wake-word listener.")
        sys.exit(0)
