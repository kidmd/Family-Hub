# 🎙️ Hands-Free Wake Word Satellite (`pi-wakeword`)

This lightweight Python service runs locally on your **Raspberry Pi 5** (or Windows PC) alongside your Family Hub. It listens **100% locally** for your wake word using [openWakeWord](https://github.com/dscripka/openWakeWord) — zero audio leaves your home until the wake word is spoken.

Once triggered:
1. Plays a gentle chime on your monitor's speakers.
2. Records your spoken request until you pause (default **2.6 seconds** so you can read off long Hy-Vee lists comfortably!).
3. Sends the audio straight to `POST http://localhost:3000/api/assistant/ask-audio` (Google Gemini natively understands the audio, adds items to Hy-Vee/Target/Menards/Amazon, schedules events, or answers your question!).
4. Wakes your wall screen automatically, shows a live banner, and speaks the reply back through your monitor's speakers.

---

## Setup on Raspberry Pi 5

```bash
sudo apt install -y python3-venv libportaudio2 espeak-ng
cd /home/pi/family-hub/pi-wakeword
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Make sure you've saved your free **Google Gemini API Key** in the Family Hub **Settings** tab, then test it:

```bash
python wakeword_service.py
```

Say **"Hey Jarvis"** (the default built-in wake word), wait for the chime, and say:
> *"Add milk, strawberries, and cheddar cheese to Hy-Vee"*

---

## Using a Custom Wake Word ("Hey Gemini" / "Hey Hub" / "Hey Reinsvold")

1. Open the free [openWakeWord Automatic Training Colab](https://colab.research.google.com/drive/1q1oe2zOyZp7UsB3jJiQ1IFn8z5YfjwEb) and type your phrase (e.g., `hey gemini` or `hey hub`).
2. Download the generated `.onnx` file into `pi-wakeword/models/hey_gemini.onnx`.
3. Set `WAKE_WORD=/home/pi/family-hub/pi-wakeword/models/hey_gemini.onnx` in your `systemd` service environment!

## Natural Local Voice Replies (Optional Piper TTS)

For super natural, non-robotic offline voice replies on the Pi 5, install **Piper TTS** (`pip install piper-tts`), download a voice like `en_US-amy-medium.onnx`, and set `PIPER_MODEL=/home/pi/family-hub/pi-wakeword/voices/en_US-amy-medium.onnx`.
