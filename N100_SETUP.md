# Running Reinsvold Family Hub on Your Intel N100 Mini PC

This guide walks through moving your **Family Hub** server onto your 24/7 **Intel N100 Mini PC** (right alongside Emby) so it serves your kitchen **Raspberry Pi 4 touchscreen**, your **Reinsvold Hockey League (Bubble Hockey)** table over LAN, and your **wife’s phone** privately over **Tailscale**.

---

## 1. Prerequisites on the N100
1. **Node.js 22 LTS** *(required for built-in `node:sqlite`)* — download from [nodejs.org](https://nodejs.org/).
2. **GitHub Desktop** (or Git) + **Antigravity** (optional, if you want to edit directly on the N100).
3. **Tailscale** — signed into your existing tailnet.

---

## 2. Clone the Repository
In **GitHub Desktop** (or terminal):
```bash
git clone https://github.com/kidmd/Family-Hub.git
cd Family-Hub
```

---

## 3. Copy Your Private `data/` Folder Once
Your `/data/` folder is excluded from GitHub for privacy. Copy it **once** from your Windows laptop (`c:\Users\Kiddi\Desktop\Calendar\data\`) into `Family-Hub/data/` on the N100 (via USB stick or your Synology NAS).

This transfers **everything** automatically with zero re-setup:
- `family-hub.db` (Google Calendar OAuth tokens, Gemini API key, Disney Sheet URL, family members, Hy-Vee lists, to-dos, meals, countdowns, puzzle history, and RHL scores)
- `doodles/` (including `.archived/` version backups!)

> **NAS Photo Path Note:**
> - **If N100 runs Windows:** `\\pats-nas\photography` works immediately (just make sure Windows has saved credentials for `\\pats-nas`).
> - **If N100 runs Linux:** Mount `\\pats-nas\photography` (e.g. at `/mnt/nas/photography` via `/etc/fstab`) and update **Settings → NAS Photo Folder** to `/mnt/nas/photography`.

---

## 4. Install, Build & Start the Server
*(On Windows PowerShell, use `npm.cmd` if PowerShell blocks `npm.ps1`.)*

```bash
npm install
npm run build
npm start
```

Verify it’s running by opening:
- Local on the N100: `http://localhost:3000`
- From any device on home Wi-Fi: `http://<N100-LAN-IP>:3000`

*(Port `3000` does not conflict with Emby on port `8096`.)*

---

## 5. Auto-Start on Boot (24/7 Operation)

### Option A: Windows N100 (Startup Folder or Task Scheduler)
Create a tiny `start-hub.bat` inside `Family-Hub\`:
```bat
@echo off
cd /d "%~dp0"
node dist/server/index.js
```
Press `Win + R`, type `shell:startup`, and drop a shortcut to `start-hub.bat` inside (or create a Task Scheduler task set to **At startup** so it runs even before login).

### Option B: Linux N100 (`systemd` service)
Create `/etc/systemd/system/family-hub.service`:
```ini
[Unit]
Description=Reinsvold Family Hub Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=<your-linux-username>
WorkingDirectory=/home/<your-linux-username>/Family-Hub
ExecStart=/usr/bin/node dist/server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```
Enable and start it:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now family-hub
```

---

## 6. Private Remote Access via Tailscale (Safe — Zero Public Exposure!)
Do **not** add a Synology Reverse Proxy rule or router port-forward for port `3000`, and do **not** use `tailscale funnel`.

Instead, run **Tailscale Serve** (private tailnet HTTPS only):
```bash
tailscale serve --bg 3000
```
This gives you an automatic private HTTPS URL like `https://<n100-name>.<your-tailnet>.ts.net` (unlocks PWA **Add to Home Screen**, offline caching, and phone microphone dictation!).

To share **only** the N100 with your wife’s phone:
1. Install **Tailscale** on her phone and sign in with **her own** free Apple/Google account.
2. Open [login.tailscale.com/admin/machines](https://login.tailscale.com/admin/machines) → click `...` next to your N100 → **Share...** → accept the invite on her phone and enable **VPN On Demand**.
3. Open `https://<n100-name>.<your-tailnet>.ts.net` on her phone and tap **Add to Home Screen**.

---

## 7. Connecting Your Kitchen Pi 4 & Bubble Hockey Table

### Kitchen Raspberry Pi 4 (Display + Mic/Speakers)
Point Chromium fullscreen kiosk on the Pi 4 at your N100:
```bash
chromium-browser --kiosk --noerrdialogs --disable-infobars \
  --unsafely-treat-insecure-origin-as-secure=http://<N100-LAN-IP>:3000 \
  http://<N100-LAN-IP>:3000
```
*(Or simply open your Tailscale `https://` URL — no special Chromium flag needed for mic access!)*

If you also run the hands-free wake-word listener (`pi-wakeword/wakeword_service.py`) on the kitchen Pi 4, set:
```bash
export HUB_URL="http://<N100-LAN-IP>:3000"
```

### Reinsvold Hockey League (Bubble Hockey Table)
Point your Bubble Hockey webhook URL to:
```
http://<N100-LAN-IP>:3000/api/sports/bubble-hockey
```
Live goals and the last 5 completed games will appear automatically on the Home Sports card and the Gazette’s dedicated **🏒 Reinsvold Hockey League** page!

---

## 8. Updating Later (Syncing Between Laptop & N100)
1. On whichever computer you edit with Antigravity: **Commit & Push** to `main`.
2. On the N100: **Pull** in GitHub Desktop (or `git pull`), then run:
   ```bash
   npm run build
   ```
   and restart the server!
