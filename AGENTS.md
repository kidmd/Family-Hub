---
description: Workspace rules for Family-Hub (auto-commit, push to GitHub, and N100 rebuild/restart).
---

# Family-Hub Workspace Rules

## 1. Auto-Commit & Push to GitHub After Changes
Whenever you finish making code, documentation, or configuration changes in this repository:
1. Run `git status` and review changed files — **never** stage or commit private/local files (`data/`, `.env`, `start-hub.bat`, `start-hub-hidden.vbs`, credentials, or database files).
2. Stage the intended changes, create a clear commit message summarizing what changed, and push to `origin main` automatically without waiting for the user to ask.
3. On Windows machines where `git` is not on `PATH` (e.g., GitHub Desktop only), use GitHub Desktop's bundled Git:
   ```powershell
   $git = (Get-ChildItem "$env:LOCALAPPDATA\GitHubDesktop\app-*\resources\app\git\cmd\git.exe" | Select-Object -First 1 -ExpandProperty FullName)
   ```

## 2. Rebuild & Restart on the N100 Server
When editing `client/` or `server/` on the N100 (`minipc`) where the production server runs 24/7:
1. Run `npm.cmd run build` (ensure `C:\Program Files\nodejs` is in `PATH`).
2. Stop the process listening on port `3000` and relaunch `wscript.exe "C:\Users\Kiddi\Desktop\Family-Hub\start-hub-hidden.vbs"` detached so the live server immediately serves the updated build with no terminal window popping up.
