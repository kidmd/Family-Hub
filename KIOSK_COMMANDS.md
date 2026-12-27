# Family Hub — Server, Wake Word & Kiosk Commands

## What Is Permanent vs. Per-Restart

| Item | Permanent across restarts? |
| --- | --- |
| **Disable Windows Edge Swipes** (`AllowEdgeSwipe = 0`) | **Yes** — one-time registry setting |
| **Turn off 3- & 4-finger touch gestures** | **Yes** — one-time Windows setting |
| **Disable Steam & Edge auto-start** | **Yes** — one-time startup setting *(note: Edge/Steam updates can occasionally re-add themselves)* |
| **Start Family Hub Server** | Per-restart *(unless added to Startup / Task Scheduler)* |
| **Start Hey Penny Wake Word** | Per-restart *(unless added to Startup / Task Scheduler)* |
| **Start Chrome in Kiosk Mode** | Per-restart *(unless added to Startup / Task Scheduler)* |

---

## Every-Time Startup Commands

### 0. Reconnect to the NAS Photo Folder (Do This First!)
After a Windows reboot or unplug/replug, reconnect the network share before starting anything else so all photos load fast:
- **Best (one-time) fix:** Open **Control Panel → Credential Manager → Windows Credentials → Add a Windows credential** with:
  - Internet or network address: `Pats_NAS`
  - User name: `Pats_NAS\<your_nas_username>`
  - Password: `<your_nas_password>`
- **Quick reconnect anytime (clears stale "Multiple connections" sessions):**
  ```powershell
  net use * /delete /y; Start-Process "\\Pats_NAS\photography"
  ```
  *(Or open **Pats_NAS** once in File Explorer under Network / This PC.)*

### 1. Start the Family Hub Server

**Background / hidden window (recommended for the N100):**
```powershell
wscript.exe "C:\Users\Kiddi\Desktop\Family-Hub\start-hub-hidden.vbs"
```

**Foreground (if you want to see live logs):**
```powershell
cd C:\Users\Kiddi\Desktop\Family-Hub; node dist/server/index.js
```

### 2. Start Hey Penny Wake Word

**PowerShell:**
```powershell
cd C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword; .\.venv\Scripts\python.exe -u wakeword_service.py
```

**CMD:**
```cmd
cd /d C:\Users\Kiddi\Desktop\Family-Hub\pi-wakeword && .venv\Scripts\python.exe -u wakeword_service.py
```

### 3. Start Chrome in Kiosk Mode

> **Important:** Open a **new PowerShell window or tab** (`+`) before running the Chrome command — the first PowerShell window must stay open running `wakeword_service.py` (pressing `Ctrl + C` there stops Hey Penny). You can also press **`Win + R`** and paste the CMD version directly.

**PowerShell:**
```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="C:\Users\Kiddi\Desktop\Family-Hub\data\chrome-kiosk" --kiosk --no-first-run --noerrdialogs --disable-infobars --disable-pinch --overscroll-history-navigation=0 --force-device-scale-factor=1.5 --unsafely-treat-insecure-origin-as-secure=http://localhost:3000 http://localhost:3000
```

**CMD / `Win + R`:**
```cmd
"C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="C:\Users\Kiddi\Desktop\Family-Hub\data\chrome-kiosk" --kiosk --no-first-run --noerrdialogs --disable-infobars --disable-pinch --overscroll-history-navigation=0 --force-device-scale-factor=1.5 --unsafely-treat-insecure-origin-as-secure=http://localhost:3000 http://localhost:3000
```

*(Uses a separate profile folder so `--kiosk` always works even if another Chrome window is already open. Press `Alt + F4` to exit Chrome kiosk mode.)*

---

## One-Time Windows Kiosk Lockdown (Survives Restarts)

### 1. Disable Windows Edge Swipes (**PowerShell as Administrator**)
```powershell
New-Item -Path "HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI" -Force | Out-Null
New-ItemProperty -Path "HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI" -Name "AllowEdgeSwipe" -Value 0 -PropertyType DWord -Force
```
*(Reboot or sign out/in once for this to take effect.)*

### 2. Turn Off Multi-Finger Touch Gestures
Open **Settings → Bluetooth & devices → Touch** and turn **Off**:
- **Three- and four-finger touch gestures**

Or run this in PowerShell (no admin needed):
```powershell
New-ItemProperty -Path "HKCU:\Control Panel\Desktop" -Name "TouchGestureSetting" -Value 0 -PropertyType DWord -Force
```
*(Reboot or sign out/in once for this to take effect.)*

### 3. Stop Steam & Microsoft Edge from Auto-Starting
```powershell
Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name "Steam","MicrosoftEdgeAutoLaunch_88206ED0D8EF4D6E61EF08249AB84089" -ErrorAction SilentlyContinue
```
*(Or disable both in **Task Manager → Startup apps**.)*
