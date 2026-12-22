# Training a Custom Wake Word (`Hey Penny`, etc.) with openWakeWord

Everything is already installed and pinned in your WSL2 Ubuntu environment at `~/oww-train`.

## One-Command Retraining (Future Wake Words)
Open **Ubuntu** from the Start menu and run:
```bash
export PATH="$HOME/.local/bin:$PATH"
source ~/oww-train/.venv/bin/activate
export PYTHONPATH=~/oww-train/piper-sample-generator
cd ~/oww-train/openWakeWord

# Replace "hey_penny" / "hey penny" with any new phrase:
cp examples/custom_model.yml ../custom_wake.yml
sed -i 's/my_model/hey_penny/g; s/hey jarvis/hey penny/g; s|./piper-sample-generator|../piper-sample-generator|g; s/n_samples: 10000/n_samples: 2000/g; s/steps: 50000/steps: 10000/g' ../custom_wake.yml

python3 openwakeword/train.py --training_config ../custom_wake.yml --generate_clips
python3 openwakeword/train.py --training_config ../custom_wake.yml --augment_clips
python3 openwakeword/train.py --training_config ../custom_wake.yml --train_model

# Copy the finished .onnx straight into Family Hub:
cp my_custom_model/*.onnx /mnt/c/Users/Kiddi/Desktop/Family-Hub/pi-wakeword/
```

## Exact Working Dependency Versions (If Setting Up Fresh)
- Python **3.11** (via `uv venv --python 3.11 .venv`)
- `numpy<2`, `scipy==1.14.1`, `torch==2.5.1`, `torchaudio==2.5.1`
- `webrtcvad-wheels`, `piper-sample-generator` checked out at tag **`v2.0.0`** (`--no-deps`)
- `openwakeword`, `onnxruntime`, `onnx`, `onnxscript`, `piper-tts`, `piper-phonemize`, `mutagen==1.47.0`, `pronouncing`, `datasets`, `deep-phonemizer`, `torchinfo`, `torchmetrics`, `speechbrain`, `audiomentations`, `torch-audiomentations`, `acoustics`
