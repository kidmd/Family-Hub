# Connecting Reinsvold Hockey League (Bubble Hockey) to Family Hub

This guide explains how your **Reinsvold Hockey League (RHL)** Bubble Hockey table sends **live scores** and **final game results** (last 5 games + 7-game series standings) to your Family Hub over your home LAN.

---

## How It Works
1. Your Bubble Hockey table sends a quick, non-blocking HTTP `POST` to your Family Hub server (`http://<FAMILY-HUB-IP>:3000/api/sports/bubble-hockey`) whenever a game starts, a goal is scored, a period changes, or a game ends.
2. Family Hub stores the game in SQLite (`bubble_hockey_games`), keeps the **last 5 completed games** (plus any active **`● LIVE`** game), and immediately pushes a live SSE refresh to the kitchen screen.
3. **Where it appears automatically:**
   - **Home Overview → Reinsvold Sports & Game Day:** Shows the active live game or latest RHL final score.
   - **The Reinsvold Family Gazette:** Automatically adds a dedicated **🏒 Reinsvold Hockey League** page to the right-hand auto-flipping pages (red **`● LIVE ON THE TABLE`** box during live games + **Last 5 Games** with 7-game series standings!).

---

## Ready-to-Paste Prompt for Your `bubblehockey` Project
When you open your **bubblehockey** project in Antigravity, paste this prompt:

> Connect this Reinsvold Hockey League bubble hockey project to our Family Hub wall calendar on the home network so live scores and the last 5 completed games automatically show up on The Reinsvold Family Gazette.
>
> **Requirements:**
> 1. Add a configurable Family Hub webhook URL (e.g., `FAMILY_HUB_URL` env var or config setting, defaulting to `http://<N100-OR-LAPTOP-IP>:3000/api/sports/bubble-hockey` — currently `http://192.168.1.60:3000/api/sports/bubble-hockey`, easy to switch to the N100 IP once moved).
> 2. Generate a unique `gameId` (e.g., timestamp or UUID) when each new game starts, and also keep a local history of the last 5 completed games if we don’t already.
> 3. Send a **non-blocking** (background thread / async with a short 2–3 second timeout — never freezing or crashing the game if the Family Hub is offline!) HTTP `POST` with `Content-Type: application/json` to `FAMILY_HUB_URL` whenever:
>    - A new game starts, a goal is scored, or a period changes (`"status": "live"`).
>    - A game finishes (`"status": "final"`).
> 4. Use this exact JSON schema:
> ```json
> {
>   "gameId": "rhl-2026-12-06-001",
>   "homeTeam": "USA",
>   "awayTeam": "USSR",
>   "homeScore": 5,
>   "awayScore": 3,
>   "status": "live",
>   "period": "2nd",
>   "clock": "1:42",
>   "series": "USA leads 2-1",
>   "note": ""
> }
> ```
> *(Leave `series` as `""` for single games, or pass the current 7-game series standing like `"USA leads 2-1"`, `"Series tied 2-2"`, or `"USA wins series 4-2"`. Use `"status": "final"` and optional `"note": "OT"` or `"Final"` when the game ends.)*

---

## API Reference (Family Hub Side)

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/sports/bubble-hockey` | `GET` | Returns `{ leagueName, liveGame, recentGames }` (up to last 5 completed games). |
| `/api/sports/bubble-hockey` | `POST` | Upserts a live or final game by `gameId`, clears stale live games on `final`, and refreshes the Gazette immediately. |
| `/api/sports/bubble-hockey` | `DELETE` | Clears all stored Bubble Hockey games (handy after running test scores). |

### JSON Fields Accepted by `POST /api/sports/bubble-hockey`
- **`gameId`** *(string, recommended)* — Unique ID per game so live goal updates overwrite the same game and transition cleanly from `live` → `final`.
- **`homeTeam`** *(string, required)* — e.g. `"USA"` or `"Dad"`
- **`awayTeam`** *(string, required)* — e.g. `"USSR"` or `"Joe"`
- **`homeScore`** *(number)* — Home team goals
- **`awayScore`** *(number)* — Away team goals
- **`status`** *(`"live"` | `"final"`)* — `"live"` shows the red **`● LIVE ON THE TABLE`** banner; `"final"` moves it into the **Last 5 Games** list.
- **`period`** *(string, optional)* — e.g. `"1st"`, `"2nd"`, `"3rd"`, `"OT"`
- **`clock`** *(string, optional)* — e.g. `"1:42"`
- **`series`** *(string, optional)* — 7-game series status, e.g. `"USA leads 2-1"`
- **`note`** *(string, optional)* — e.g. `"OT Winner!"`, `"Shutout"`, `"Final"`

---

## Quick 5-Second Test Commands

### Test from Linux / Raspberry Pi (`curl`)
```bash
# Send a live score update
curl -X POST http://<FAMILY-HUB-IP>:3000/api/sports/bubble-hockey \
  -H "Content-Type: application/json" \
  -d '{"gameId":"test-1","homeTeam":"USA","awayTeam":"USSR","homeScore":3,"awayScore":2,"status":"live","period":"2nd","clock":"1:15","series":"USA leads 2-1"}'

# Mark the game final
curl -X POST http://<FAMILY-HUB-IP>:3000/api/sports/bubble-hockey \
  -H "Content-Type: application/json" \
  -d '{"gameId":"test-1","homeTeam":"USA","awayTeam":"USSR","homeScore":5,"awayScore":3,"status":"final","series":"USA leads 3-1","note":"Final"}'

# Clear test games afterward
curl -X DELETE http://<FAMILY-HUB-IP>:3000/api/sports/bubble-hockey
```

### Test from Windows PowerShell
```powershell
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/sports/bubble-hockey" -ContentType "application/json" -Body '{"gameId":"test-1","homeTeam":"USA","awayTeam":"USSR","homeScore":5,"awayScore":3,"status":"final","series":"USA leads 3-1","note":"OT Winner!"}'
```
