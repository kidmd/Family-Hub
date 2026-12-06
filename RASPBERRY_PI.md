# Moving Your Family Hub to a Raspberry Pi Wall Display

Because this app runs on **Node.js 22+** and uses Node's built-in SQLite (`node:sqlite`), moving it from your Windows PC to a Raspberry Pi takes about 10 minutes with zero code changes.

---

## 1. Install Node.js 22+ on the Raspberry Pi

On Raspberry Pi OS (64-bit recommended):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs cifs-utils
node -v   # Should print v22.x or newer
```

## 2. Copy the Project & Your Database

Copy the entire `Calendar` folder (including `data/family-hub.db` and `data/doodles/`) to `/home/pi/family-hub` (excluding `node_modules` and `dist`), then build it:

```bash
cd /home/pi/family-hub
npm install
npm run build
```

Test starting it:
```bash
npm start
# Open http://localhost:3000 in Chromium
```

## 3. Mount Your NAS Photo Folder on the Pi

Create a mount folder and mount your NAS SMB share:

```bash
sudo mkdir -p /mnt/nas/photos
sudo mount -t cifs //YOUR-NAS-IP/Photos /mnt/nas/photos -o username=YOUR_USER,password=YOUR_PASS,ro
```

To auto-mount on reboot, add this line to `/etc/fstab`:
```text
//YOUR-NAS-IP/Photos /mnt/nas/photos cifs username=YOUR_USER,password=YOUR_PASS,ro,_netdev,nofail 0 0
```

Then in the Family Hub **Settings → NAS Photo Folder Path**, enter `/mnt/nas/photos` and tap **Test**.

## 4. Auto-Start the Server on Boot (`systemd`)

Create `/etc/systemd/system/family-hub.service`:

```ini
[Unit]
Description=Family Hub Wall Calendar
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/family-hub
ExecStart=/usr/bin/npm start
Restart=always
Environment=PORT=3000

[Install]
WantedBy=multi-user.target
```

Enable and start it:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now family-hub
```

## 5. Launch Full-Screen Touchscreen Kiosk Mode

Add Chromium kiosk startup to your Raspberry Pi desktop autostart (`~/.config/wayfire.ini` or `~/.config/lxsession/LXDE-pi/autostart`):

```bash
chromium-browser --kiosk --noerrdialogs --disable-infobars --check-for-update-interval=31536000 http://localhost:3000
```

Your wall display will boot directly into your Family Hub, auto-dim during Night Sleep Mode, and stream photos from your NAS when idle!

## 6. Hands-Free Wake Word Satellite (Optional — Monitor Mic + Speakers)

If your touchscreen monitor has a built-in microphone and speakers (like the **ASUS BE24ECSBT**), you can enable always-on hands-free voice control:

```bash
sudo apt install -y python3-venv libportaudio2 espeak-ng
cd /home/pi/family-hub/pi-wakeword
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create `/etc/systemd/system/family-hub-wakeword.service`:

```ini
[Unit]
Description=Family Hub Hands-Free Wake Word Listener
After=family-hub.service sound.target

[Service]
Type=simple
User=pi
WorkingDirectory=/home/pi/family-hub/pi-wakeword
ExecStart=/home/pi/family-hub/pi-wakeword/.venv/bin/python wakeword_service.py
Restart=always
Environment=HUB_URL=http://localhost:3000
Environment=WAKE_WORD=hey_jarvis
Environment=SILENCE_SECONDS=2.6

[Install]
WantedBy=multi-user.target
```

Enable and start it:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now family-hub-wakeword
```

See [pi-wakeword/README.md](./pi-wakeword/README.md) to swap in a custom wake word like **"Hey Gemini"** or **"Hey Reinsvold"** and optional **Piper** neural voice replies.
