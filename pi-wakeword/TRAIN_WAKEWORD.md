# Training a Custom `Hey Penny` Wake Word (openWakeWord)

This guide walks through creating a dedicated `hey_penny.onnx` neural wake-word model for `pi-wakeword/wakeword_service.py` (no paid accounts or work email required).

---

## Option A: Local / Docker Trainer (Most Reliable)

The original 2023 Google Colab notebook often breaks due to newer Colab Python/PyTorch versions. Running inside a pinned Linux container (via Docker Desktop on Windows or WSL2 Ubuntu) avoids all dependency mismatches.

### 1. Prerequisites
- **Docker Desktop** (or **WSL2 Ubuntu** on Windows)
- ~5 GB free disk space (for synthetic speech datasets & Piper TTS)

### 2. Clone & Prepare the Training Environment
In WSL2 Ubuntu (or a Linux terminal):

```bash
mkdir -p ~/oww-train && cd ~/oww-train
python3 -m venv .venv
source .venv/bin/activate

# Install pinned compatible versions
pip install "numpy<2" torch torchaudio onnxruntime openwakeword piper-tts piper-phonemize mutagen==1.47.0 scipy scikit-learn tqdm pyyaml
```

### 3. Configure `hey_penny.yml`
Create a config file `hey_penny.yml`:

```yaml
model_name: "hey_penny"
target_phrase:
  - "hey penny"
custom_negative_phrases:
  - "hey benny"
  - "hey jenny"
  - "penny"
n_samples: 5000
n_samples_val: 1000
tts_batch_size: 50
augmentation_batch_size: 16
steps: 10000
max_negative_weight: 1500
target_false_positives_per_hour: 0.2
output_dir: "./output"
```

### 4. Generate Synthetic Samples & Train
```bash
git clone https://github.com/dscripka/openWakeWord.git
cd openWakeWord
python3 openwakeword/train.py --training_config ../hey_penny.yml --generate_clips
python3 openwakeword/train.py --training_config ../hey_penny.yml --augment_clips
python3 openwakeword/train.py --training_config ../hey_penny.yml --train_model
```

When finished, your trained model will be at:
```text
output/hey_penny.onnx
```

---

## Option B: Pre-Trained Community Models (Fastest)
If you want an instant `.onnx` without training:
1. Browse [`fwartner/home-assistant-wakewords-collection`](https://github.com/fwartner/home-assistant-wakewords-collection/tree/main/en).
2. Download any `.onnx` file you like (e.g., `hey_jarvis.onnx` or another English wake word).

---

## Activating `hey_penny.onnx` in Family Hub

1. Copy `hey_penny.onnx` into:
   ```text
   C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword\hey_penny.onnx
   ```
2. Set the `WAKE_WORD` environment variable (or update the default in `pi-wakeword/wakeword_service.py`):
   ```powershell
   $env:WAKE_WORD = "C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword\hey_penny.onnx"
   & "C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword\.venv\Scripts\python.exe" -u "C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword\wakeword_service.py"
   ```
3. *(Optional)* Tune `WAKE_THRESHOLD` (default `0.55`) lower (e.g., `0.45`) for easier triggers or higher (e.g., `0.65`) to reduce false positives.
